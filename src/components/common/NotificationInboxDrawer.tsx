import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  Clock,
  GitPullRequestArrow,
  Megaphone,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { DuoOrbitRefreshIcon } from '@/components/common/ArtisanIcons';
import { EmptyState, SegmentedTabs } from '@/components/ui/StripeKit';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationCategory,
  type NotificationItem,
} from '@/services/api/runtimeConfig.api';
import { useOAStore } from '@/store/OAStoreContext';

interface NotificationInboxDrawerProps {
  open: boolean;
  onClose: () => void;
  onUnreadCountChange?: (count: number) => void;
}

type CategoryTabValue = '' | 'workflow' | 'urge' | 'alert';

const CATEGORY_META: Record<
  NotificationCategory,
  { label: string; pillCls: string; icon: React.ReactNode }
> = {
  workflow: {
    label: '审批待办',
    pillCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
    icon: <GitPullRequestArrow className="h-3 w-3" />,
  },
  urge: {
    label: '催办与批复',
    pillCls: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80',
    icon: <Clock className="h-3 w-3" />,
  },
  alert: {
    label: '经营预警',
    pillCls: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/80',
    icon: <AlertTriangle className="h-3 w-3" />,
  },
  system: {
    label: '系统通知',
    pillCls: 'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80',
    icon: <Megaphone className="h-3 w-3" />,
  },
};

function formatNoticeTime(raw: string): string {
  const val = (raw || '').trim();
  if (!val) return '刚刚';
  const match = val.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/);
  if (match) return `${match[2]}-${match[3]} ${match[4]}`;
  return val;
}

function resolveNotificationPath(item: NotificationItem): string {
  if (item.linkPath && item.linkPath.startsWith('/')) {
    return item.linkPath;
  }
  const biz = (item.bizType || '').toLowerCase();
  if (biz.includes('workflow')) return '/workflow-center/my-unfinished-workitem';
  if (biz.includes('daily')) return '/application/synergy/workReportDashboard';
  if (biz.includes('renewal')) return '/application/operation/renewProjectManage';
  if (biz.includes('delivery')) return '/application/consign/projectDeliveryOverview';
  if (biz.includes('ticket')) return '/application/consign/serviceManagementOverview';
  if (biz.includes('article')) return '/application/synergy/application-list/lx_info_release';
  if (biz.includes('contract')) return '/application/commerce/contractsOverview';
  return '/workflow-center/my-unfinished-workitem';
}

export const NotificationInboxDrawer: React.FC<NotificationInboxDrawerProps> = ({
  open,
  onClose,
  onUnreadCountChange,
}) => {
  const navigate = useNavigate();
  const { pushToast } = useOAStore();

  const [category, setCategory] = useState<CategoryTabValue>('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [categoryUnread, setCategoryUnread] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const inboxRequest = useRef(0);
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const loadInbox = useCallback(
    async () => {
      const request = ++inboxRequest.current;
      setLoadFailed(false);
      setLoading(true);
      setItems([]);
      try {
        const res = await listNotifications({
          category,
          unreadOnly,
          limit: 60,
        });
        if (request !== inboxRequest.current) return;
        setItems(res.items);
        setUnreadCount(res.unreadCount);
        onUnreadCountChange?.(res.unreadCount);
        if (category === '') {
          const counts: Record<string, number> = {};
          for (const it of res.items) {
            if (!it.isRead) {
              counts[it.category] = (counts[it.category] || 0) + 1;
            }
          }
          setCategoryUnread(counts);
        }
      } catch {
        if (request === inboxRequest.current) {
          setLoadFailed(true);
        }
      } finally {
        if (request === inboxRequest.current) setLoading(false);
      }
    },
    [category, unreadOnly, onUnreadCountChange, pushToast]
  );

  useEffect(() => {
    if (!open) return;
    void loadInbox();
    return () => {
      inboxRequest.current++;
    };
  }, [open, loadInbox]);

  const handleMarkOneRead = async (
    item: NotificationItem,
    e?: React.MouseEvent
  ): Promise<void> => {
    e?.stopPropagation();
    if (item.isRead || markingId || markingAll) return;
    setMarkingId(item.id);
    try {
      await markNotificationRead(item.id);
      setItems((prev) =>
        unreadOnly
          ? prev.filter((x) => x.id !== item.id)
          : prev.map((x) => (x.id === item.id ? { ...x, isRead: true } : x))
      );
      setUnreadCount((prev) => {
        const next = Math.max(0, prev - 1);
        onUnreadCountChange?.(next);
        return next;
      });
      setCategoryUnread((prev) => ({
        ...prev,
        [item.category]: Math.max(0, (prev[item.category] || 0) - 1),
      }));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '标记已读失败', 'error');
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount <= 0 || markingAll || markingId || loading) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      setItems((prev) =>
        unreadOnly ? [] : prev.map((item) => ({ ...item, isRead: true }))
      );
      setUnreadCount(0);
      setCategoryUnread({});
      onUnreadCountChange?.(0);
      pushToast('全部通知已标为已读', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenItem = async (item: NotificationItem) => {
    if (!item.isRead) {
      void handleMarkOneRead(item);
    }
    const targetPath = resolveNotificationPath(item);
    onClose();
    navigate(targetPath);
  };

  const tabOptions = useMemo(
    () => [
      { value: '', label: '全部', count: unreadCount > 0 ? unreadCount : undefined },
      {
        value: 'workflow',
        label: '审批待办',
        count: (categoryUnread.workflow || 0) > 0 ? categoryUnread.workflow : undefined,
      },
      {
        value: 'urge',
        label: '催办与批复',
        count: (categoryUnread.urge || 0) > 0 ? categoryUnread.urge : undefined,
      },
      {
        value: 'alert',
        label: '经营预警',
        count: (categoryUnread.alert || 0) > 0 ? categoryUnread.alert : undefined,
      },
    ],
    [categoryUnread.alert, categoryUnread.urge, categoryUnread.workflow, unreadCount]
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="通知中心"
      tone="brand"
      widthClass="max-w-lg"
      allowFullscreen={false}
      badge={
        loading || loadFailed ? null : unreadCount > 0 ? (
          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
            未读 {unreadCount}
          </span>
        ) : (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
            全部已读
          </span>
        )
      }
      headerExtra={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={loading || loadFailed || unreadCount <= 0 || !!markingId || markingAll}
            onClick={() => void handleMarkAllRead()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#BFD5FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>{markingAll ? '处理中' : '全部已读'}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadInbox()}
            className="oa-btn-refresh h-8 w-8 p-0"
            title="刷新通知"
            aria-label="刷新通知"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
          </button>
        </div>
      }
      bodyClassName="!p-0"
      footer={
        <div className="flex w-full items-center justify-between gap-2 text-xs">
          <button
            type="button"
            aria-pressed={unreadOnly}
            onClick={() => setUnreadOnly((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-medium transition ${
              unreadOnly
                ? 'border-[#BFD5FE] bg-[#EEF3FF] text-[#1D46B8]'
                : 'border-[#DCE3EE] bg-white text-slate-600 hover:bg-[#F8FAFC]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                unreadOnly ? 'bg-[#2356D8]' : 'bg-slate-300'
              }`}
            />
            仅看未读
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate('/workflow-center/my-unfinished-workitem');
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
          >
            <span>前往流程中心</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      }
    >
      {/* 顶部单行分类筛选条 */}
      <div className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-white/95 px-4 py-2.5 backdrop-blur-sm">
        <div className="no-scrollbar overflow-x-auto">
          <SegmentedTabs
            layoutId="notification-inbox-category"
            value={category}
            onChange={(v) => setCategory(v as CategoryTabValue)}
            options={tabOptions}
          />
        </div>
        {loading && items.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[#EEF3FF]">
            <div className="oa-route-bar h-full w-1/2 bg-gradient-to-r from-[#0EA5E9] via-[#2356D8] to-[#4338CA]" />
          </div>
        )}
      </div>

      {/* 单层纯白通知列表（无卡片套卡片） */}
      <div className="p-3 sm:p-4">
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {loading && items.length === 0 ? (
            <div className="divide-y divide-[#EDF2F7]">
              {[1, 2, 3, 4].map((idx) => (
                <div key={idx} className="space-y-2 px-4 py-3.5">
                  <div className="flex items-center justify-between">
                    <span className="oa-skeleton h-4 w-20 rounded-full" />
                    <span className="oa-skeleton h-3 w-16 rounded" />
                  </div>
                  <span className="oa-skeleton block h-4 w-3/4 rounded" />
                  <span className="oa-skeleton block h-3 w-full rounded" />
                </div>
              ))}
            </div>
          ) : loadFailed ? (
            <EmptyState
              icon={<AlertTriangle className="h-5 w-5 text-amber-600" />}
              title="通知加载失败"
              action={<button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => void loadInbox()}>重试</button>}
            />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5 text-[#2356D8]" />}
              title={unreadOnly ? '当前分类暂无未读通知' : '暂无通知记录'}
              action={
                unreadOnly || category !== '' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCategory('');
                      setUnreadOnly(false);
                    }}
                    className="oa-btn-subtle h-8 px-3 text-xs"
                  >
                    查看全部通知
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-[#EDF2F7]">
              <AnimatePresence initial={false}>
                {items.map((item) => {
                  const meta = CATEGORY_META[item.category] || CATEGORY_META.system;
                  return (
                    <motion.div
                      key={item.id}
                      layout="position"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className={`group relative cursor-pointer px-4 py-3.5 outline-none transition-colors focus-visible:bg-[#EEF3FF]/70 ${
                        item.isRead
                          ? 'bg-white hover:bg-[#F8FAFC]'
                          : 'bg-[#F8FAFF]/80 shadow-[inset_3px_0_0_#2356D8] hover:bg-[#EEF3FF]/60'
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={`打开通知 ${item.title}`}
                        onClick={() => void handleOpenItem(item)}
                        className="absolute inset-0 z-[1] h-full w-full rounded-md"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {!item.isRead && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />
                          )}
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium ${meta.pillCls}`}
                          >
                            {meta.icon}
                            <span>{meta.label}</span>
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                          {formatNoticeTime(item.createdAt)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-start justify-between gap-2">
                        <div
                          className={`line-clamp-1 text-[13px] leading-snug transition-colors group-hover:text-[#2356D8] ${
                            item.isRead
                              ? 'font-medium text-slate-700'
                              : 'font-semibold text-slate-900'
                          }`}
                        >
                          {item.title}
                        </div>
                        <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                      </div>

                      {item.content && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                          {item.content}
                        </p>
                      )}

                      {!item.isRead && (
                        <div className="mt-2 flex items-center justify-end">
                          <button
                            type="button"
                            disabled={!!markingId || markingAll}
                            onClick={(e) => void handleMarkOneRead(item, e)}
                            className="relative z-10 inline-flex min-h-8 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-[#2356D8] transition hover:bg-white hover:ring-1 hover:ring-[#C7D8FE] active:scale-[0.98]"
                          >
                            <Check className="h-3 w-3" />
                            <span>{markingId === item.id ? '处理中' : '标为已读'}</span>
                          </button>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};
