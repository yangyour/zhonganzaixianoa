import { copyTextToClipboard } from '@/utils/clipboard';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Tooltip } from 'antd';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  FileWarning,
  GitPullRequestArrow,
  Mail,
  RotateCw,
  Send,
  SkipForward,
  XCircle,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoOrbitRefreshIcon } from '@/components/common/ArtisanIcons';
import {
  ActionPill,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import {
  isMonitorEventFailed,
  isMonitorEventSuccess,
  listErpOutbox,
  listMonitorEvents,
  retryErpOutbox,
  retryWorkflowEvent,
  type ErpOutboxItem,
  type MonitorEventItem,
  type MonitorEventsSummary,
} from '@/services/api/runtimeConfig.api';
import { useOAStore } from '@/store/OAStoreContext';

type MonitorTabKey = 'erp' | 'events';
type ErpStatusFilter = 'all' | 'pending' | 'failed' | 'sent';
type EventStatusFilter = 'all' | 'success' | 'pending' | 'failed';

const BIZ_TYPE_LABELS: Record<string, { label: string; cls: string }> = {
  sales_contract: {
    label: '销售合同',
    cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
  },
  sales: {
    label: '销售合同',
    cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
  },
  purchase: {
    label: '采购订单',
    cls: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80',
  },
  purchase_order: {
    label: '采购订单',
    cls: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80',
  },
};

function formatDateTime(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '—';
  const match = val.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (match) return `${match[1]} ${match[2]}`;
  return val;
}

function renderErpStatusPill(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'sent') {
    return <StatusBadge value="已同步" />;
  }
  if (s === 'failed') {
    return (
      <span className="oa-gb oa-gb-rose">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span>同步失败</span>
      </span>
    );
  }
  return (
    <span className="oa-gb oa-gb-amber">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>待推送</span>
    </span>
  );
}

function isSkipped(status: string) {
  return status === 'discarded' || status === 'skipped';
}

function renderEventStatusPill(status: string) {
  if (status === 'discarded') {
    return (
      <span className="oa-gb oa-gb-silver">
        <Ban className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span>已停止</span>
      </span>
    );
  }
  if (status === 'skipped') {
    return (
      <span className="oa-gb oa-gb-silver">
        <SkipForward className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span>已跳过</span>
      </span>
    );
  }
  if (isMonitorEventSuccess(status)) {
    return (
      <span className="oa-gb oa-gb-emerald">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>已投递</span>
      </span>
    );
  }
  if (isMonitorEventFailed(status)) {
    return (
      <span className="oa-gb oa-gb-rose">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span>投递失败</span>
      </span>
    );
  }
  return (
    <span className="oa-gb oa-gb-amber">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>待投递</span>
    </span>
  );
}

export const IntegrationMonitorPage: React.FC = () => {
  const { pushToast } = useOAStore();

  const [activeTab, setActiveTab] = useState<MonitorTabKey>('erp');
  const [erpStatus, setErpStatus] = useState<ErpStatusFilter>('all');
  const [eventStatus, setEventStatus] = useState<EventStatusFilter>('all');
  const [keyword, setKeyword] = useState('');

  const [erpItems, setErpItems] = useState<ErpOutboxItem[]>([]);
  const [events, setEvents] = useState<MonitorEventItem[]>([]);
  const [eventSummary, setEventSummary] = useState<MonitorEventsSummary>({
    total: 0,
    successCount: 0,
    failedCount: 0,
    pendingCount: 0,
    successRate: 100,
  });

  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState({ erp: false, events: false });
  const loadVersion = React.useRef(0);
  const copyError = async (value: string, success: string) => {
    const ok = await copyTextToClipboard(value);
    pushToast(ok ? success : '复制失败，请手动复制', ok ? 'success' : 'warning');
  };
  const [retryingErpId, setRetryingErpId] = useState<string | null>(null);
  const [retryingInstanceId, setRetryingInstanceId] = useState<string | null>(null);

  const [detailErp, setDetailErp] = useState<ErpOutboxItem | null>(null);
  const [detailEvent, setDetailEvent] = useState<MonitorEventItem | null>(null);

  const loadAll = useCallback(
    async (opts?: { silent?: boolean }) => {
      const request = ++loadVersion.current;
      if (!opts?.silent) setLoading(true);
      try {
        const [erpRes, evtRes] = await Promise.allSettled([
          listErpOutbox(),
          listMonitorEvents(80),
        ]);
        if (request !== loadVersion.current) return;
        setLoadErrors({ erp: erpRes.status === 'rejected', events: evtRes.status === 'rejected' });
        if (erpRes.status === 'fulfilled') {
          setErpItems(erpRes.value);
          setDetailErp((current) => current ? erpRes.value.find((row) => row.id === current.id) ?? current : null);
        } else if (!opts?.silent) {
          pushToast(
            erpRes.reason instanceof Error ? erpRes.reason.message : '加载 ERP 同步队列失败',
            'error'
          );
        }
        if (evtRes.status === 'fulfilled') {
          setEvents(evtRes.value.items);
          setDetailEvent((current) => current ? evtRes.value.items.find((row) => row.id === current.id) ?? current : null);
          setEventSummary(evtRes.value.summary);
        } else if (!opts?.silent) {
          pushToast(
            evtRes.reason instanceof Error ? evtRes.reason.message : '加载事件投递日志失败',
            'error'
          );
        }
      } finally {
        if (request === loadVersion.current) setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const erpCounts = useMemo(() => {
    let pending = 0;
    let failed = 0;
    let sent = 0;
    for (const item of erpItems) {
      const s = item.status.toLowerCase();
      if (s === 'sent') sent += 1;
      else if (s === 'failed') failed += 1;
      else pending += 1;
    }
    return { total: erpItems.length, pending, failed, sent };
  }, [erpItems]);

  const filteredErp = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return erpItems.filter((item) => {
      const s = item.status.toLowerCase();
      if (erpStatus === 'pending' && s !== 'pending') return false;
      if (erpStatus === 'failed' && s !== 'failed') return false;
      if (erpStatus === 'sent' && s !== 'sent') return false;
      if (kw) {
        return (
          item.bizId.toLowerCase().includes(kw) ||
          item.bizType.toLowerCase().includes(kw) ||
          item.id.toLowerCase().includes(kw) ||
          item.lastError.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [erpItems, erpStatus, keyword]);

  const filteredEvents = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return events.filter((item) => {
      if (eventStatus === 'success' && !isMonitorEventSuccess(item.status)) return false;
      if (eventStatus === 'failed' && !isMonitorEventFailed(item.status)) return false;
      if (
        eventStatus === 'pending' &&
        (isSkipped(item.status) || isMonitorEventSuccess(item.status) || isMonitorEventFailed(item.status))
      ) {
        return false;
      }
      if (kw) {
        return (
          item.eventType.toLowerCase().includes(kw) ||
          item.channel.toLowerCase().includes(kw) ||
          item.target.toLowerCase().includes(kw) ||
          (item.instanceId || '').toLowerCase().includes(kw) ||
          (item.bizId || '').toLowerCase().includes(kw) ||
          item.lastError.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [events, eventStatus, keyword]);

  const handleRetryErp = async (item: ErpOutboxItem) => {
    if (retryingErpId) return;
    setRetryingErpId(item.id);
    try {
      const res = await retryErpOutbox(item.id);
      setErpItems((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                status: res.status || 'pending',
                retryCount: row.retryCount + 1,
                lastError: res.status === 'sent' ? '' : row.lastError,
              }
            : row
        )
      );
      if (detailErp?.id === item.id) {
        setDetailErp((prev) =>
          prev?.id === item.id
            ? {
                ...prev,
                status: res.status || 'pending',
                retryCount: prev.retryCount + 1,
                lastError: res.status === 'sent' ? '' : prev.lastError,
              }
            : prev
        );
      }
      pushToast(
        res.status === 'sent'
          ? `单据 ${item.bizId} 已重试同步成功`
          : `单据 ${item.bizId} 已重新进入推送队列`,
        'success'
      );
      void loadAll({ silent: true });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '重试推送失败', 'error');
    } finally {
      setRetryingErpId(null);
    }
  };

  const handleRetryWorkflow = async (item: MonitorEventItem) => {
    const instId = item.instanceId?.trim();
    if (!instId || retryingInstanceId) return;
    setRetryingInstanceId(instId);
    try {
      await retryWorkflowEvent(instId);
      setEvents((prev) =>
        prev.map((row) =>
          row.instanceId === instId
            ? { ...row, status: 'sent', retryCount: row.retryCount + 1, lastError: '' }
            : row
        )
      );
      if (detailEvent?.instanceId === instId) {
        setDetailEvent((prev) =>
          prev?.instanceId === instId ? { ...prev, status: 'sent', retryCount: prev.retryCount + 1, lastError: '' } : prev
        );
      }
      pushToast(`流程事件 ${instId} 已重发`, 'success');
      void loadAll({ silent: true });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '重发流程事件失败', 'error');
    } finally {
      setRetryingInstanceId(null);
    }
  };

  return (
    <PageShell>
      {/* 顶部直入核心运维指标带（严禁大号 H1 标题横幅） */}
      <MetricBand cols={4}>
        <MetricTile
          label="ERP 待推送"
          value={erpCounts.pending}
          unit="单"
          tone="amber"
          icon={<Clock className="h-4 w-4" />}
          active={activeTab === 'erp' && erpStatus === 'pending'}
          onClick={() => {
            setActiveTab('erp');
            setErpStatus((prev) => (prev === 'pending' ? 'all' : 'pending'));
          }}
        />
        <MetricTile
          label="ERP 同步失败"
          value={erpCounts.failed}
          unit="单"
          tone="rose"
          highlight={erpCounts.failed > 0}
          icon={<AlertTriangle className="h-4 w-4" />}
          active={activeTab === 'erp' && erpStatus === 'failed'}
          onClick={() => {
            setActiveTab('erp');
            setErpStatus((prev) => (prev === 'failed' ? 'all' : 'failed'));
          }}
        />
        <MetricTile
          label="ERP 已同步"
          value={erpCounts.sent}
          unit="单"
          tone="emerald"
          icon={<CheckCircle2 className="h-4 w-4" />}
          active={activeTab === 'erp' && erpStatus === 'sent'}
          onClick={() => {
            setActiveTab('erp');
            setErpStatus((prev) => (prev === 'sent' ? 'all' : 'sent'));
          }}
        />
        <MetricTile
          label="事件投递成功率"
          value={eventSummary.successRate}
          unit="%"
          subLabel={`成功 ${eventSummary.successCount} / 总计 ${eventSummary.total}`}
          tone="brand"
          progress={eventSummary.successRate}
          icon={<Activity className="h-4 w-4" />}
          active={activeTab === 'events'}
          onClick={() => setActiveTab('events')}
        />
      </MetricBand>

      {/* 单行筛选与切换工具条 */}
      <FilterToolbar className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 xl:flex-nowrap">
          <SegmentedTabs
            layoutId="integration-monitor-tab" className="!flex-nowrap shrink-0"
            value={activeTab}
            onChange={(v) => setActiveTab(v as MonitorTabKey)}
            options={[
              {
                value: 'erp',
                label: 'ERP 同步队列',
                count: erpCounts.total,
              },
              {
                value: 'events',
                label: '事件投递日志',
                count: eventSummary.total,
              },
            ]}
          />

          <div className="sidebar-scroll min-w-0 max-w-full overflow-x-auto py-1">
            {activeTab === 'erp' ? (
              <FilterPillGroup
                layoutId="erp-outbox-status-filter" className="!flex-nowrap"
                value={erpStatus}
                onChange={(v) => setErpStatus(v as ErpStatusFilter)}
                options={[
                  { value: 'all', label: '全部', count: erpCounts.total },
                  { value: 'pending', label: '待推送', count: erpCounts.pending },
                  { value: 'failed', label: '失败', count: erpCounts.failed },
                  { value: 'sent', label: '已同步', count: erpCounts.sent },
                ]}
              />
            ) : (
              <FilterPillGroup
                layoutId="monitor-events-status-filter" className="!flex-nowrap"
                value={eventStatus}
                onChange={(v) => setEventStatus(v as EventStatusFilter)}
                options={[
                  { value: 'all', label: '全部', count: eventSummary.total },
                  { value: 'success', label: '已投递', count: eventSummary.successCount },
                  { value: 'pending', label: '待投递', count: eventSummary.pendingCount },
                  { value: 'failed', label: '失败', count: eventSummary.failedCount },
                ]}
              />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder={
              activeTab === 'erp' ? '搜单号、类型或失败原因' : '搜事件类型、通道或对象'
            }
            className="flex-1" widthClass="w-full sm:w-52 lg:w-56"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="oa-btn-refresh h-8 !w-auto px-2.5 text-xs"
            title="刷新队列数据"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
            <span>刷新</span>
          </button>
        </div>
      </FilterToolbar>

      {loadErrors[activeTab] && (
        <div role="alert" className="flex items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {activeTab === 'erp' ? 'ERP 同步队列加载失败' : '事件投递日志加载失败'}
          <button type="button" className="oa-btn-ghost h-8 px-3" onClick={() => void loadAll()} disabled={loading}>重新加载</button>
        </div>
      )}
      {/* 主内容切换区 */}
      <div className="px-3 pb-6 pt-2.5 sm:px-4 lg:px-6">
        <AnimatePresence mode="wait">
          {activeTab === 'erp' ? (
            <motion.div
              key="tab-erp"
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* 移动端卡片列表 (<768px) */}
              <div className="space-y-2.5 md:hidden">
                {loading && erpItems.length === 0 ? (
                  [1, 2, 3].map((idx) => (
                    <div key={idx} className="space-y-2.5 rounded-xl border border-[#DCE4F0] bg-white p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="oa-skeleton h-5 w-40 rounded" />
                        <span className="oa-skeleton h-5 w-16 rounded-full" />
                      </div>
                      <span className="oa-skeleton block h-3 w-48 rounded" />
                      <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2.5">
                        <span className="oa-skeleton h-3 w-24 rounded" />
                        <span className="oa-skeleton h-7 w-20 rounded-lg" />
                      </div>
                    </div>
                  ))
                ) : filteredErp.length === 0 ? (
                  <DataTableCard>
                    <EmptyState
                      icon={<ArrowRightLeft className="h-5 w-5 text-[#2356D8]" />}
                      title="暂无匹配的 ERP 同步任务"
                      action={
                        erpStatus !== 'all' || keyword ? (
                          <button
                            type="button"
                            onClick={() => {
                              setErpStatus('all');
                              setKeyword('');
                            }}
                            className="oa-btn-subtle h-8 px-3 text-xs"
                          >
                            清空筛选
                          </button>
                        ) : undefined
                      }
                    />
                  </DataTableCard>
                ) : (
                  filteredErp.map((item) => {
                    const bizMeta = BIZ_TYPE_LABELS[item.bizType] || {
                      label: item.bizType || '业务单据',
                      cls: 'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80',
                    };
                    const canRetry = item.status.toLowerCase() !== 'sent';
                    return (
                      <div
                        key={item.id}
                        onClick={() => setDetailErp(item)}
                        className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-medium ${bizMeta.cls}`}
                              >
                                {bizMeta.label}
                              </span>
                              <span className="truncate font-mono text-xs font-semibold text-slate-900">
                                {item.bizId}
                              </span>
                            </div>
                            <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                              创建 {formatDateTime(item.createdAt)} · 重试 {item.retryCount} 次
                            </div>
                          </div>
                          {renderErpStatusPill(item.status)}
                        </div>

                        {item.lastError && (
                          <div className="mt-2.5 rounded-lg bg-rose-50/70 px-2.5 py-2 text-[11.5px] leading-relaxed text-[#BE123C] ring-1 ring-inset ring-rose-200/70">
                            {item.lastError}
                          </div>
                        )}

                        <div
                          className="mt-2.5 flex items-center justify-between border-t border-[#EDF2F7] pt-2.5 text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="font-mono text-[11px] tabular-nums text-slate-400">
                            {item.nextRetryAt ? `下次重试 ${formatDateTime(item.nextRetryAt)}` : '—'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <ActionPill onClick={() => setDetailErp(item)}>详情</ActionPill>
                            {canRetry && (
                              <ActionPill
                                variant="brand"
                                disabled={Boolean(retryingErpId)}
                                onClick={() => void handleRetryErp(item)}
                              >
                                {retryingErpId === item.id ? '重试中...' : '立即重试'}
                              </ActionPill>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* 桌面端表格 (>=768px) */}
              <DataTableCard className="hidden md:block">
                <div className="overflow-x-auto">
                  <table aria-label="ERP 同步队列" className="oa-table w-full min-w-[920px] text-[13px]">
                    <thead>
                      <tr>
                        <th className="w-[100px] pl-4 pr-2 py-2.5">单据类型</th>
                        <th className="w-[196px] px-2.5 py-2.5">业务单号</th>
                        <th className="w-[116px] px-2.5 py-2.5">同步状态</th>
                        <th className="w-[82px] px-2 py-2.5 text-right">重试次数</th>
                        <th className="w-[144px] px-2.5 py-2.5">下次重试 / 创建时间</th>
                        <th className="px-2.5 py-2.5">失败原因</th>
                        <th className="w-[148px] pl-2 pr-4 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading && erpItems.length === 0 ? (
                        <TableSkeletonRows cols={7} rows={5} />
                      ) : filteredErp.length === 0 ? (
                        <tr>
                          <td colSpan={7}>
                            <EmptyState
                              icon={<ArrowRightLeft className="h-5 w-5 text-[#2356D8]" />}
                              title="暂无匹配的 ERP 同步任务"
                              action={
                                erpStatus !== 'all' || keyword ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setErpStatus('all');
                                      setKeyword('');
                                    }}
                                    className="oa-btn-subtle h-8 px-3 text-xs"
                                  >
                                    清空筛选
                                  </button>
                                ) : undefined
                              }
                            />
                          </td>
                        </tr>
                      ) : (
                        filteredErp.map((item) => {
                          const bizMeta = BIZ_TYPE_LABELS[item.bizType] || {
                            label: item.bizType || '业务单据',
                            cls: 'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80',
                          };
                          const canRetry = item.status.toLowerCase() !== 'sent';
                          return (
                            <tr
                              key={item.id}
                              onClick={() => setDetailErp(item)}
                              className="oa-row cursor-pointer"
                            >
                              <td className="whitespace-nowrap pl-4 pr-2 py-3">
                                <span
                                  className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${bizMeta.cls}`}
                                >
                                  {bizMeta.label}
                                </span>
                              </td>
                              <td
                                className="whitespace-nowrap px-2.5 py-3"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <CodeChip
                                  value={item.bizId}
                                  onCopied={(v) => pushToast(`已复制单号 ${v}`, 'info')}
                                />
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-3">
                                {renderErpStatusPill(item.status)}
                              </td>
                              <td className="whitespace-nowrap px-2 py-3 text-right font-mono text-xs tabular-nums text-slate-600">
                                {item.retryCount} 次
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-3 font-mono text-[11.5px] tabular-nums text-slate-500">
                                <div>{formatDateTime(item.createdAt)}</div>
                                {item.nextRetryAt && canRetry && (
                                  <div className="text-[10.5px] text-amber-600">
                                    下次 {formatDateTime(item.nextRetryAt)}
                                  </div>
                                )}
                              </td>
                              <td className="max-w-[300px] px-2.5 py-3">
                                {item.lastError ? (
                                  <Tooltip title={item.lastError}>
                                    <span className="line-clamp-1 text-xs text-[#BE123C]">
                                      {item.lastError}
                                    </span>
                                  </Tooltip>
                                ) : (
                                  <span className="text-xs text-slate-300">—</span>
                                )}
                              </td>
                              <td
                                className="whitespace-nowrap pl-2 pr-4 py-3 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <ActionPill
                                    className="!px-2.5 !py-0.5 !text-[11.5px]"
                                    onClick={() => setDetailErp(item)}
                                  >
                                    详情
                                  </ActionPill>
                                  {canRetry && (
                                    <ActionPill
                                      variant="brand"
                                      disabled={Boolean(retryingErpId)}
                                      className="!px-2.5 !py-0.5 !text-[11.5px]"
                                      onClick={() => void handleRetryErp(item)}
                                    >
                                      <RotateCw
                                        className={`h-3 w-3 ${
                                          retryingErpId === item.id ? 'animate-spin' : ''
                                        }`}
                                      />
                                      <span>{retryingErpId === item.id ? '重试中' : '立即重试'}</span>
                                    </ActionPill>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </DataTableCard>
            </motion.div>
          ) : (
            <motion.div
              key="tab-events"
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* 移动端事件卡片 (<768px) */}
              <div className="space-y-2.5 md:hidden">
                {loading && events.length === 0 ? (
                  [1, 2, 3].map((idx) => (
                    <div key={idx} className="space-y-2.5 rounded-xl border border-[#DCE4F0] bg-white p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="oa-skeleton h-5 w-36 rounded" />
                        <span className="oa-skeleton h-5 w-16 rounded-full" />
                      </div>
                      <span className="oa-skeleton block h-3.5 w-48 rounded" />
                      <span className="oa-skeleton block h-3 w-32 rounded" />
                    </div>
                  ))
                ) : filteredEvents.length === 0 ? (
                  <DataTableCard>
                    <EmptyState
                      icon={<Send className="h-5 w-5 text-[#2356D8]" />}
                      title="暂无匹配的事件投递记录"
                      action={
                        eventStatus !== 'all' || keyword ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEventStatus('all');
                              setKeyword('');
                            }}
                            className="oa-btn-subtle h-8 px-3 text-xs"
                          >
                            清空筛选
                          </button>
                        ) : undefined
                      }
                    />
                  </DataTableCard>
                ) : (
                  filteredEvents.map((item) => {
                    const isWorkflow = item.source === 'workflow';
                    const canRetry =
                      isWorkflow &&
                      Boolean(item.instanceId) &&
                      !isSkipped(item.status) && !isMonitorEventSuccess(item.status);
                    return (
                      <div
                        key={item.id}
                        onClick={() => setDetailEvent(item)}
                        className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
                                  isWorkflow
                                    ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                    : 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80'
                                }`}
                              >
                                {isWorkflow ? (
                                  <GitPullRequestArrow className="h-3 w-3" />
                                ) : (
                                  <Mail className="h-3 w-3" />
                                )}
                                {isWorkflow ? '流程事件' : '消息投递'}
                              </span>
                              <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600">
                                {item.channel}
                              </span>
                            </div>
                            <div className="mt-1.5 truncate font-mono text-xs font-semibold text-slate-900">
                              {item.eventType}
                            </div>
                            <div className="mt-0.5 truncate text-xs text-slate-500">
                              {item.target}
                            </div>
                          </div>
                          {renderEventStatusPill(item.status)}
                        </div>

                        {item.lastError && (
                          <div className="mt-2.5 rounded-lg bg-rose-50/70 px-2.5 py-2 text-[11.5px] text-[#BE123C] ring-1 ring-inset ring-rose-200/70">
                            {item.lastError}
                          </div>
                        )}

                        <div
                          className="mt-2.5 flex items-center justify-between border-t border-[#EDF2F7] pt-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="font-mono text-[11px] tabular-nums text-slate-400">
                            {formatDateTime(item.createdAt)} · 重试 {item.retryCount} 次
                          </span>
                          <div className="flex items-center gap-1.5">
                            <ActionPill onClick={() => setDetailEvent(item)}>详情</ActionPill>
                            {canRetry && (
                              <ActionPill
                                variant="brand"
                                disabled={Boolean(retryingInstanceId)}
                                onClick={() => void handleRetryWorkflow(item)}
                              >
                                {retryingInstanceId === item.instanceId ? '重发中...' : '重发事件'}
                              </ActionPill>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* 桌面端事件日志表 (>=768px) */}
              <DataTableCard className="hidden md:block">
                <div className="overflow-x-auto">
                  <table aria-label="事件投递日志" className="oa-table w-full min-w-[1100px] text-[13px]">
                    <thead>
                      <tr>
                        <th className="w-[104px] pl-4 pr-2 py-2.5">来源</th>
                        <th className="w-[216px] px-2.5 py-2.5">事件类型</th>
                        <th className="w-[100px] px-2 py-2.5">投递通道</th>
                        <th className="w-[196px] px-2.5 py-2.5">目标对象</th>
                        <th className="w-[108px] px-2.5 py-2.5">结果</th>
                        <th className="w-[136px] px-2.5 py-2.5">时间 / 重试</th>
                        <th className="px-2.5 py-2.5">异常信息</th>
                        <th className="w-[144px] pl-2 pr-4 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading && events.length === 0 ? (
                        <TableSkeletonRows cols={8} rows={5} />
                      ) : filteredEvents.length === 0 ? (
                        <tr>
                          <td colSpan={8}>
                            <EmptyState
                              icon={<Send className="h-5 w-5 text-[#2356D8]" />}
                              title="暂无匹配的事件投递记录"
                              action={
                                eventStatus !== 'all' || keyword ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEventStatus('all');
                                      setKeyword('');
                                    }}
                                    className="oa-btn-subtle h-8 px-3 text-xs"
                                  >
                                    清空筛选
                                  </button>
                                ) : undefined
                              }
                            />
                          </td>
                        </tr>
                      ) : (
                        filteredEvents.map((item) => {
                          const isWorkflow = item.source === 'workflow';
                          const canRetry =
                            isWorkflow &&
                            Boolean(item.instanceId) &&
                            !isSkipped(item.status) && !isMonitorEventSuccess(item.status);
                          return (
                            <tr
                              key={item.id}
                              onClick={() => setDetailEvent(item)}
                              className="oa-row cursor-pointer"
                            >
                              <td className="whitespace-nowrap pl-4 pr-2 py-3">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                    isWorkflow
                                      ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                      : 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80'
                                  }`}
                                >
                                  {isWorkflow ? (
                                    <GitPullRequestArrow className="h-3 w-3" />
                                  ) : (
                                    <Mail className="h-3 w-3" />
                                  )}
                                  <span>{isWorkflow ? '流程事件' : '消息投递'}</span>
                                </span>
                              </td>
                              <td className="px-2.5 py-3">
                                <span className="font-mono text-xs font-medium text-slate-800">
                                  {item.eventType}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-2 py-3">
                                <span className="inline-flex rounded bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                                  {item.channel}
                                </span>
                              </td>
                              <td className="max-w-[196px] px-2.5 py-3">
                                <Tooltip title={item.target}>
                                  <span className="block truncate text-xs text-slate-700">
                                    {item.target}
                                  </span>
                                </Tooltip>
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-3">
                                {renderEventStatusPill(item.status)}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-3 font-mono text-[11.5px] tabular-nums text-slate-500">
                                <div>{formatDateTime(item.createdAt)}</div>
                                {item.retryCount > 0 && (
                                  <div className="text-[10.5px] text-slate-400">
                                    已重试 {item.retryCount} 次
                                  </div>
                                )}
                              </td>
                              <td className="max-w-[260px] px-2.5 py-3">
                                {item.lastError ? (
                                  <Tooltip title={item.lastError}>
                                    <span className="line-clamp-1 text-xs text-[#BE123C]">
                                      {item.lastError}
                                    </span>
                                  </Tooltip>
                                ) : (
                                  <span className="text-xs text-slate-300">—</span>
                                )}
                              </td>
                              <td
                                className="whitespace-nowrap pl-2 pr-4 py-3 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <ActionPill
                                    className="!px-2.5 !py-0.5 !text-[11.5px]"
                                    onClick={() => setDetailEvent(item)}
                                  >
                                    详情
                                  </ActionPill>
                                  {canRetry && (
                                    <ActionPill
                                      variant="brand"
                                      disabled={Boolean(retryingInstanceId)}
                                      className="!px-2.5 !py-0.5 !text-[11.5px]"
                                      onClick={() => void handleRetryWorkflow(item)}
                                    >
                                      <RotateCw
                                        className={`h-3 w-3 ${
                                          retryingInstanceId === item.instanceId
                                            ? 'animate-spin'
                                            : ''
                                        }`}
                                      />
                                      <span>
                                        {retryingInstanceId === item.instanceId
                                          ? '重发中'
                                          : '重发'}
                                      </span>
                                    </ActionPill>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </DataTableCard>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ERP 任务详情抽屉 */}
      <Drawer
        open={Boolean(detailErp)}
        onClose={() => setDetailErp(null)}
        title={detailErp ? `同步任务 · ${detailErp.bizId}` : '同步任务详情'}
        badge={detailErp ? renderErpStatusPill(detailErp.status) : undefined}
        widthClass="max-w-lg"
        allowFullscreen={false}
        footer={
          detailErp ? (
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDetailErp(null)}
                className="oa-btn-ghost text-xs"
              >
                关闭
              </button>
              {detailErp.status.toLowerCase() !== 'sent' && (
                <button
                  type="button"
                  disabled={Boolean(retryingErpId)}
                  onClick={() => void handleRetryErp(detailErp)}
                  className="oa-btn-brand text-xs"
                >
                  {retryingErpId === detailErp.id ? '重试中...' : '立即重试推送'}
                </button>
              )}
            </div>
          ) : undefined
        }
      >
        {detailErp && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="任务信息" icon={<ArrowRightLeft className="h-3.5 w-3.5" />}>
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-slate-400">任务编号</dt>
                  <dd className="mt-1 font-mono font-medium text-slate-800">{detailErp.id}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">单据类型</dt>
                  <dd className="mt-1 font-medium text-slate-800">
                    {BIZ_TYPE_LABELS[detailErp.bizType]?.label || detailErp.bizType}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">业务单号</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#1D46B8]">{detailErp.bizId}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">已重试次数</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-800">
                    {detailErp.retryCount} 次
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">创建时间</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {formatDateTime(detailErp.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">下次重试时间</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {formatDateTime(detailErp.nextRetryAt)}
                  </dd>
                </div>
              </dl>
            </DrawerSection>

            {detailErp.lastError && (
              <DrawerSection
                title="最近失败原因"
                icon={<FileWarning className="h-3.5 w-3.5" />}
                tone="rose"
                extra={
                  <button
                    type="button"
                    onClick={() => void copyError(detailErp.lastError || '', '已复制失败原因')}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>复制</span>
                  </button>
                }
              >
                <div className="whitespace-pre-wrap break-all font-mono text-[12px] leading-relaxed text-[#BE123C]">
                  {detailErp.lastError}
                </div>
              </DrawerSection>
            )}
          </div>
        )}
      </Drawer>

      {/* 事件投递详情抽屉 */}
      <Drawer
        open={Boolean(detailEvent)}
        onClose={() => setDetailEvent(null)}
        title={detailEvent ? detailEvent.eventType : '事件详情'}
        badge={detailEvent ? renderEventStatusPill(detailEvent.status) : undefined}
        widthClass="max-w-lg"
        allowFullscreen={false}
        footer={
          detailEvent ? (
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDetailEvent(null)}
                className="oa-btn-ghost text-xs"
              >
                关闭
              </button>
              {detailEvent.source === 'workflow' &&
                detailEvent.instanceId &&
                !isSkipped(detailEvent.status) && !isMonitorEventSuccess(detailEvent.status) && (
                  <button
                    type="button"
                    disabled={Boolean(retryingInstanceId)}
                    onClick={() => void handleRetryWorkflow(detailEvent)}
                    className="oa-btn-brand text-xs"
                  >
                    {retryingInstanceId === detailEvent.instanceId ? '重发中...' : '重发流程事件'}
                  </button>
                )}
            </div>
          ) : undefined
        }
      >
        {detailEvent && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="投递记录" icon={<Activity className="h-3.5 w-3.5" />}>
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-slate-400">事件来源</dt>
                  <dd className="mt-1 font-medium text-slate-800">
                    {detailEvent.source === 'workflow' ? '流程事件' : '消息投递'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">投递通道</dt>
                  <dd className="mt-1 font-medium text-slate-800">{detailEvent.channel}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-400">目标对象</dt>
                  <dd className="mt-1 font-medium text-slate-800">{detailEvent.target}</dd>
                </div>
                {detailEvent.instanceId && (
                  <div className="col-span-2">
                    <dt className="text-slate-400">流程实例 ID</dt>
                    <dd className="mt-1 font-mono text-slate-700">{detailEvent.instanceId}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-slate-400">发生时间</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {formatDateTime(detailEvent.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">重试次数</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {detailEvent.retryCount} 次
                  </dd>
                </div>
              </dl>
            </DrawerSection>

            {detailEvent.lastError && (
              <DrawerSection
                title="异常详情"
                icon={<FileWarning className="h-3.5 w-3.5" />}
                tone="rose"
                extra={
                  <button
                    type="button"
                    onClick={() => void copyError(detailEvent.lastError || '', '已复制异常详情')}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>复制</span>
                  </button>
                }
              >
                <div className="whitespace-pre-wrap break-all font-mono text-[12px] leading-relaxed text-[#BE123C]">
                  {detailEvent.lastError}
                </div>
              </DrawerSection>
            )}
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
