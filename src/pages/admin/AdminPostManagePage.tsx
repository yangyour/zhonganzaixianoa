import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Empty,
  InputNumber,
  Popconfirm,
  Select,
  Switch,
  Table,
  Tooltip,
  type TableColumnsType,
} from 'antd';
import { Briefcase, Plus, RefreshCw } from 'lucide-react';
import {
  createAdminPost,
  deleteAdminPost,
  listAdminPosts,
  updateAdminPost,
  type SysPostItem,
  type UpsertSysPostPayload,
} from '@/services/api/adminFoundation.api';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoOrbitRefreshIcon, DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { MobilePaginationBar } from '@/components/admin/AdminMobilePrimitives';
import { useViewport } from '@/hooks/useViewport';
import {
  ActionPill,
  DataTableCard,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';

const STANDARD_POST_CATEGORIES = [
  '销售序列',
  '技术售前',
  '交付售后',
  '商务财务',
  '管理序列',
] as const;

const LEVEL_BAND_PRESETS = ['P4–P5', 'P5–P7', 'P6–P8', 'P7–P9', 'M1–M2', 'M2–M3'];

const CATEGORY_PILL_STYLE: Record<string, string> = {
  销售序列: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
  技术售前: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80',
  交付售后: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80',
  商务财务: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80',
  管理序列: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80',
};

interface AdminPostManagePageProps {
  onCountChange?: (count: number) => void;
}

export const AdminPostManagePage: React.FC<AdminPostManagePageProps> = ({ onCountChange }) => {
  const { pushToast } = useOAStore();
  const { width: viewportWidth } = useViewport();
  const isWideDesktop = viewportWidth >= 1280;

  const [posts, setPosts] = useState<SysPostItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'disabled'>('ALL');
  const [keyword, setKeyword] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [mobilePage, setMobilePage] = useState(1);
  const [page, setPage] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const mobileList = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPage(1);
    setMobilePage(1);
  }, [keyword, categoryFilter, statusFilter]);
  const MOBILE_PAGE_SIZE = 10;

  // 新建 / 编辑抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<SysPostItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<string>(STANDARD_POST_CATEGORIES[0]);
  const [formLevelBand, setFormLevelBand] = useState('P6–P8');
  const [formSortOrder, setFormSortOrder] = useState<number>(10);
  const [formStatus, setFormStatus] = useState<'active' | 'disabled'>('active');
  const [formRemark, setFormRemark] = useState('');

  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listAdminPosts();
      setPosts(items);
      setLoadFailed(false);
      onCountChange?.(items.length);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载岗位列表失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [onCountChange, pushToast]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const categoryChoices = useMemo(() => {
    const set = new Set<string>(STANDARD_POST_CATEGORIES);
    for (const item of posts) {
      if (item.category?.trim()) set.add(item.category.trim());
    }
    return Array.from(set);
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return [...posts]
      .filter((item) => {
        if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
        if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
        if (kw) {
          return (
            item.name.toLowerCase().includes(kw) ||
            item.code.toLowerCase().includes(kw) ||
            (item.levelBand || '').toLowerCase().includes(kw) ||
            (item.remark || '').toLowerCase().includes(kw)
          );
        }
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [posts, categoryFilter, statusFilter, keyword]);

  const openDrawer = useCallback(
    (post: SysPostItem | null) => {
      setEditingPost(post);
      if (post) {
        setFormCode(post.code);
        setFormName(post.name);
        setFormCategory(post.category || STANDARD_POST_CATEGORIES[0]);
        setFormLevelBand(post.levelBand || '');
        setFormSortOrder(post.sortOrder ?? 10);
        setFormStatus(post.status || 'active');
        setFormRemark(post.remark || '');
      } else {
        setFormCode('');
        setFormName('');
        setFormCategory(
          categoryFilter !== 'ALL' ? categoryFilter : STANDARD_POST_CATEGORIES[0]
        );
        setFormLevelBand('P6–P8');
        setFormSortOrder((posts.length + 1) * 10);
        setFormStatus('active');
        setFormRemark('');
      }
      setDrawerOpen(true);
    },
    [categoryFilter, posts.length]
  );

  const handleToggleStatus = useCallback(
    async (post: SysPostItem, checked: boolean) => {
      const nextStatus: 'active' | 'disabled' = checked ? 'active' : 'disabled';
      setTogglingId(post.id);
      try {
        await updateAdminPost(post.id, { status: nextStatus });
        setPosts((prev) =>
          prev.map((item) => (item.id === post.id ? { ...item, status: nextStatus } : item))
        );
        pushToast(`岗位「${post.name}」已${checked ? '启用' : '停用'}`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '更新状态失败', 'error');
      } finally {
        setTogglingId(null);
      }
    },
    [pushToast]
  );

  const handleDeletePost = useCallback(
    async (post: SysPostItem) => {
      try {
        await deleteAdminPost(post.id);
        pushToast(`已删除岗位「${post.name}」`, 'success');
        await loadPosts();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '删除岗位失败', 'error');
      }
    },
    [loadPosts, pushToast]
  );

  const handleSavePost = async () => {
    if (saving) return;
    if (!formCode.trim()) {
      document.getElementById('post-code')?.focus();
      pushToast('请输入岗位编码', 'warning');
      return;
    }
    if (!formName.trim()) {
      document.getElementById('post-name')?.focus();
      pushToast('请输入岗位名称', 'warning');
      return;
    }
    if (!formCategory.trim()) {
      pushToast('请选择职位序列', 'warning');
      return;
    }

    const payload: UpsertSysPostPayload = {
      code: formCode.trim(),
      name: formName.trim(),
      category: formCategory.trim(),
      levelBand: formLevelBand.trim(),
      sortOrder: Number(formSortOrder) || 0,
      status: formStatus,
      remark: formRemark.trim(),
    };

    setSaving(true);
    try {
      if (editingPost) {
        await updateAdminPost(editingPost.id, payload);
        pushToast(`已更新岗位「${payload.name}」`, 'success');
      } else {
        await createAdminPost(payload);
        pushToast(`已创建岗位「${payload.name}」`, 'success');
      }
      setDrawerOpen(false);
      await loadPosts();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存岗位失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumnsType<SysPostItem> = useMemo(
    () => [
      {
        title: '岗位编码',
        dataIndex: 'code',
        key: 'code',
        width: 164,
        responsive: ['xl'],
        sorter: (a, b) => a.code.localeCompare(b.code),
        render: (val: string) => (
          <Tooltip title={val}>
            <span className="inline-flex max-w-full align-middle" title={val}>
              <CodeChip
                value={val}
                className="max-w-full [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0"
                onCopied={(v) => pushToast(`已复制编码 ${v}`, 'info')}
              />
            </span>
          </Tooltip>
        ),
      },
      {
        title: '岗位名称',
        dataIndex: 'name',
        key: 'name',
        width: 148,
        sorter: (a, b) => a.name.localeCompare(b.name, 'zh-CN'),
        render: (val: string, record) => (
          <div className="min-w-0">
            <span className="block truncate text-[12.5px] font-semibold text-slate-900">{val}</span>
            <span className="block truncate font-mono text-[10.5px] text-slate-400 xl:hidden">
              {record.code}
            </span>
          </div>
        ),
      },
      {
        title: '职位序列',
        dataIndex: 'category',
        key: 'category',
        width: 106,
        sorter: (a, b) => a.category.localeCompare(b.category, 'zh-CN'),
        render: (val: string) => (
          <span
            className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${
              CATEGORY_PILL_STYLE[val] ||
              'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80'
            }`}
          >
            {val || '—'}
          </span>
        ),
      },
      {
        title: '职级带',
        dataIndex: 'levelBand',
        key: 'levelBand',
        width: 92,
        render: (val: string) =>
          val ? (
            <span className="inline-flex items-center rounded bg-[#F8FAFC] px-2 py-0.5 font-mono text-[11.5px] font-semibold text-slate-700 ring-1 ring-inset ring-[#E2E8F0]">
              {val}
            </span>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          ),
      },
      {
        title: '在岗人数',
        dataIndex: 'memberCount',
        key: 'memberCount',
        width: 98,
        align: 'right',
        sorter: (a, b) => a.memberCount - b.memberCount,
        render: (val: number) => (
          <span className="text-xs tabular-nums">
            <strong className="font-semibold text-slate-900">{val}</strong>
            <span className="ml-0.5 text-[11px] text-slate-400">人</span>
          </span>
        ),
      },
      {
        title: '排序',
        dataIndex: 'sortOrder',
        key: 'sortOrder',
        width: 66,
        align: 'center',
        responsive: ['xl'],
        sorter: (a, b) => a.sortOrder - b.sortOrder,
        render: (val: number) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">{val}</span>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 122,
        render: (status: 'active' | 'disabled', record) => (
          <div className="inline-flex items-center gap-1.5">
            <Switch
              size="small"
              checked={status === 'active'}
              disabled={Boolean(togglingId && togglingId !== record.id)} loading={togglingId === record.id}
              onChange={(checked) => void handleToggleStatus(record, checked)}
              aria-label={`${record.name}启停开关`}
            />
            <StatusBadge value={status === 'active' ? '生效中' : '已停用'} />
          </div>
        ),
      },
      {
        title: '备注',
        dataIndex: 'remark',
        key: 'remark',
        responsive: ['xl'],
        ellipsis: true,
        render: (val: string) =>
          val ? (
            <Tooltip title={val}>
              <span className="text-xs text-slate-500">{val}</span>
            </Tooltip>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          ),
      },
      {
        title: '操作',
        key: 'actions',
        fixed: 'right',
        width: 120,
        align: 'right',
        render: (_, record) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <ActionPill
              className="!px-2.5 !py-0.5 !text-[11.5px]"
              onClick={() => openDrawer(record)}
            >
              编辑
            </ActionPill>
            <Popconfirm
              title={`确认删除岗位「${record.name}」？`}
              description={
                record.memberCount > 0
                  ? `当前有 ${record.memberCount} 名在岗成员关联此岗位`
                  : undefined
              }
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => handleDeletePost(record)}
            >
              <span className="inline-flex">
                <ActionPill variant="danger" className="!px-2.5 !py-0.5 !text-[11.5px]">
                  删除
                </ActionPill>
              </span>
            </Popconfirm>
          </div>
        ),
      },
    ],
    [handleDeletePost, handleToggleStatus, isWideDesktop, openDrawer, pushToast, togglingId]
  );

  const hasFilter = categoryFilter !== 'ALL' || statusFilter !== 'ALL' || keyword.trim().length > 0;
  const safeMobilePage = Math.min(
    mobilePage,
    Math.max(1, Math.ceil(filteredPosts.length / MOBILE_PAGE_SIZE))
  );
  const mobilePagedPosts = useMemo(() => {
    const start = (safeMobilePage - 1) * MOBILE_PAGE_SIZE;
    return filteredPosts.slice(start, start + MOBILE_PAGE_SIZE);
  }, [filteredPosts, safeMobilePage]);

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 */}
      <FilterToolbar className="flex flex-col gap-2 md:hidden">
        <div className="flex w-full items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={(v) => {
              setKeyword(v);
              setMobilePage(1);
            }}
            placeholder="搜岗位名称或编码"
            className="flex-1"
            widthClass="w-full"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPosts()}
            className="oa-btn-refresh h-9 w-9 shrink-0 p-0"
            title="刷新岗位列表"
            aria-label="刷新岗位列表"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openDrawer(null)}
            className="oa-btn-create h-9 shrink-0 text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            <span>新建</span>
          </button>
        </div>

        <div className="no-scrollbar -mx-1 flex w-full items-center gap-2 overflow-x-auto px-1 pb-0.5">
          <Select
            aria-label="筛选职位序列"
            className="min-w-0 flex-1"
            value={categoryFilter}
            options={[{ value: 'ALL', label: '全部序列' }, ...categoryChoices.map((value) => ({ value, label: value }))]}
            onChange={setCategoryFilter}
          />
          <SegmentedTabs
            layoutId="admin-post-status-m"
            className="shrink-0 !flex-nowrap"
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v as 'ALL' | 'active' | 'disabled');
              setMobilePage(1);
            }}
            options={[
              { value: 'ALL', label: '全部' },
              { value: 'active', label: '启用' },
              { value: 'disabled', label: '停用' },
            ]}
          />
        </div>
      </FilterToolbar>

      {/* 平板与桌面端单行工具条 */}
      <FilterToolbar className="hidden items-center justify-between gap-2 md:flex">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Select
            aria-label="筛选职位序列"
            className="min-w-0 w-36 xl:w-44"
            value={categoryFilter}
            options={[{ value: 'ALL', label: '全部序列' }, ...categoryChoices.map((value) => ({ value, label: value }))]}
            onChange={setCategoryFilter}
          />
          <SegmentedTabs
            layoutId="admin-post-status"
            className="shrink-0 !flex-nowrap"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as 'ALL' | 'active' | 'disabled')}
            options={[
              { value: 'ALL', label: '全部' },
              { value: 'active', label: '启用' },
              { value: 'disabled', label: '停用' },
            ]}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜岗位名称或编码"
            widthClass="w-36 xl:w-48"
          />

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPosts()}
            className="oa-btn-refresh h-8 !w-auto px-2.5 text-xs"
            title="刷新岗位列表"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">刷新</span>
          </button>

          <button
            type="button"
            onClick={() => openDrawer(null)}
            className="oa-btn-create h-8 text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            <span>新建岗位</span>
          </button>
        </div>
      </FilterToolbar>

      {/* 手机端精工岗位商业卡片流 (<768px) */}
      {loadFailed && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <span>{posts.length ? '刷新失败，当前显示上次加载的岗位' : '岗位加载失败'}</span>
          <button type="button" className="oa-btn-ghost h-8 px-3" disabled={loading} onClick={() => void loadPosts()}>
            {loading ? '加载中…' : '重新加载'}
          </button>
        </div>
      )}
      <div ref={mobileList} aria-busy={loading} className="space-y-2.5 p-3 pb-5 md:hidden">
        {loading && !mobilePagedPosts.length ? (
          <div role="status" aria-label="加载岗位" className="space-y-3">
            {[0, 1, 2].map((key) => <div key={key} className="oa-skeleton h-28 rounded-xl" />)}
          </div>
        ) : mobilePagedPosts.length === 0 ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white py-10">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <div className="space-y-2">
                  <div className="text-xs text-slate-500">{loadFailed ? "暂时无法显示岗位" : hasFilter ? "暂无匹配岗位" : "暂无岗位"}</div>
                  {hasFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('ALL');
                        setStatusFilter('ALL');
                        setKeyword('');
                        setMobilePage(1);
                      }}
                      className="oa-btn-subtle h-8 px-3 text-xs"
                    >
                      清空筛选
                    </button>
                  )}
                </div>
              }
            />
          </div>
        ) : (
          <>
            {mobilePagedPosts.map((record) => (
              <div
                key={record.id}
                onClick={() => openDrawer(record)}
                className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.995]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-semibold text-slate-900">
                        {record.name}
                      </span>
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
                          CATEGORY_PILL_STYLE[record.category] ||
                          'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80'
                        }`}
                      >
                        {record.category || '—'}
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <CodeChip
                        value={record.code}
                        onCopied={(v) => pushToast(`已复制编码 ${v}`, 'info')}
                      />
                    </div>
                  </div>

                  <div
                    className="flex min-h-[36px] shrink-0 items-center gap-2 pl-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <StatusBadge value={record.status === 'active' ? '生效中' : '已停用'} />
                    <Switch
                      size="small"
                      checked={record.status === 'active'}
                      disabled={Boolean(togglingId && togglingId !== record.id)} loading={togglingId === record.id}
                      onChange={(checked) => void handleToggleStatus(record, checked)}
                      aria-label={`${record.name}启停开关`}
                    />
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-slate-400">职级带</div>
                    <div className="mt-0.5 truncate font-mono font-semibold text-slate-800">
                      {record.levelBand || '—'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-slate-400">在岗人数</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-slate-900">
                      {record.memberCount} <span className="font-normal text-slate-400">人</span>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-slate-400">排序号</div>
                    <div className="mt-0.5 font-mono tabular-nums text-slate-700">
                      {record.sortOrder}
                    </div>
                  </div>
                </div>

                {record.remark && (
                  <p className="mt-2 line-clamp-2 text-[11.5px] leading-relaxed text-slate-500">
                    {record.remark}
                  </p>
                )}

                <div
                  className="mt-2.5 flex items-center justify-end gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <ActionPill
                    className="min-h-[34px] !px-3.5"
                    onClick={() => openDrawer(record)}
                  >
                    编辑
                  </ActionPill>
                  <Popconfirm
                    title={`确认删除岗位「${record.name}」？`}
                    description={
                      record.memberCount > 0
                        ? `当前有 ${record.memberCount} 名在岗成员关联此岗位`
                        : undefined
                    }
                    okText="删除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => handleDeletePost(record)}
                  >
                    <span className="inline-flex">
                      <ActionPill variant="danger" className="min-h-[34px] !px-3.5">
                        删除
                      </ActionPill>
                    </span>
                  </Popconfirm>
                </div>
              </div>
            ))}

            <MobilePaginationBar
              className="rounded-xl border border-[#DCE4F0]"
              page={safeMobilePage}
              pageSize={MOBILE_PAGE_SIZE}
              total={filteredPosts.length}
              unitLabel="个岗位"
              onChange={(next) => {
                setMobilePage(next);
                mobileList.current?.scrollIntoView({ block: 'start' });
              }}
            />
          </>
        )}
      </div>

      {/* 平板与桌面端数据表 (>=768px) */}
      <DataTableCard className="hidden md:block [&_.ant-table-thead_th::before]:!hidden [&_.ant-table-cell-fix-right]:!bg-white [&_.ant-table-thead_.ant-table-cell-fix-right]:!bg-[#F8FAFC] [&_.ant-table-row:hover>td.ant-table-cell-fix-right]:!bg-[#F8FAFC]">
        <Table<SysPostItem>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={filteredPosts}
          scroll={{ x: isWideDesktop ? 1060 : 720 }}
          pagination={{
            current: page,
            onChange: setPage,
            defaultPageSize: 12,
            showSizeChanger: true,
            pageSizeOptions: ['12', '20', '50'],
            showTotal: (total) => (
              <span className="text-xs tabular-nums text-slate-500">
                共 <strong className="font-semibold text-slate-900">{total}</strong> 个岗位
              </span>
            ),
            style: { padding: '12px 16px', margin: 0, borderTop: '1px solid #EDF2F7' },
          }}
          locale={{
            emptyText: (
              <div className="py-10">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    <div className="space-y-2">
                      <div className="text-xs text-slate-500">{loadFailed ? "暂时无法显示岗位" : hasFilter ? "暂无匹配岗位" : "暂无岗位"}</div>
                      {hasFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setCategoryFilter('ALL');
                            setStatusFilter('ALL');
                            setKeyword('');
                          }}
                          className="oa-btn-subtle h-7 px-3 text-xs"
                        >
                          清空筛选
                        </button>
                      )}
                    </div>
                  }
                />
              </div>
            ),
          }}
        />
      </DataTableCard>

      {/* 新建 / 编辑岗位抽屉 */}
      <Drawer
        open={drawerOpen}
        onClose={() => !saving && setDrawerOpen(false)}
        title={editingPost ? `编辑岗位 · ${editingPost.name}` : '新建岗位'}
        badge={
          editingPost ? (
            <>
              <CodeChip value={editingPost.code} copyable={false} />
              <StatusBadge value={editingPost.status === 'active' ? '生效中' : '已停用'} />
            </>
          ) : undefined
        }
        widthClass="max-w-lg"
        allowFullscreen={false}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-slate-400">
              {editingPost ? `当前在岗 ${editingPost.memberCount} 人` : ''}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost min-h-[36px] text-xs md:min-h-0"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                form="admin-post-form"
                className="oa-btn-brand min-h-[36px] text-xs md:min-h-0"
              >
                {saving ? '保存中...' : editingPost ? '保存修改' : '创建岗位'}
              </button>
            </div>
          </div>
        }
      >
        <form
          id="admin-post-form"
          aria-busy={saving}
          onSubmit={(event) => {
            event.preventDefault();
            void handleSavePost();
          }}
          className="space-y-4 text-xs"
        >
          <DrawerSection title="岗位信息" icon={<Briefcase className="h-3.5 w-3.5" />}>
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="post-code" className="mb-1.5 block font-medium text-slate-600">岗位编码 *</label>
                  <input
                    id="post-code"
                    aria-required="true"
                    autoFocus
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="如：POST_SALES_KA"
                    className="oa-input font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="post-name" className="mb-1.5 block font-medium text-slate-600">岗位名称 *</label>
                  <input
                    id="post-name"
                    aria-required="true"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="如：大客户销售经理"
                    className="oa-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="post-category" className="mb-1.5 block font-medium text-slate-600">职位序列 *</label>
                  <Select
                    className="w-full"
                    id="post-category"
                    aria-required="true"
                    value={formCategory}
                    onChange={setFormCategory}
                    options={categoryChoices.map((c) => ({ value: c, label: c }))}
                  />
                </div>
                <div>
                  <label htmlFor="post-order" className="mb-1.5 block font-medium text-slate-600">排序号</label>
                  <InputNumber
                    min={0}
                    max={9999}
                    id="post-order"
                    value={formSortOrder}
                    onChange={(v) => setFormSortOrder(Number(v ?? 0))}
                    className="w-full tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="post-band" className="mb-1.5 block font-medium text-slate-600">职级带</label>
                <input
                  id="post-band"
                  value={formLevelBand}
                  onChange={(e) => setFormLevelBand(e.target.value)}
                  placeholder="如：P6–P8 / M2"
                  className="oa-input font-mono"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {LEVEL_BAND_PRESETS.map((band) => (
                    <button
                      key={band}
                      type="button"
                      aria-pressed={formLevelBand === band}
                      onClick={() => setFormLevelBand(band)}
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition ${
                        formLevelBand === band
                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'bg-[#F8FAFC] text-slate-500 ring-1 ring-inset ring-[#E2E8F0] hover:text-slate-900'
                      }`}
                    >
                      {band}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-3">
                <span className="font-medium text-slate-700">启用状态</span>
                <div className="inline-flex items-center gap-2">
                  <Switch
                    size="small"
                    aria-label="启用岗位"
                    checked={formStatus === 'active'}
                    onChange={(checked) => setFormStatus(checked ? 'active' : 'disabled')}
                  />
                  <StatusBadge value={formStatus === 'active' ? '生效中' : '已停用'} />
                </div>
              </div>

              <div>
                <label htmlFor="post-remark" className="mb-1.5 block font-medium text-slate-600">备注</label>
                <textarea
                  rows={3}
                  id="post-remark"
                  value={formRemark}
                  onChange={(e) => setFormRemark(e.target.value)}
                  placeholder="岗位职责或任职说明"
                  className="oa-input resize-none"
                />
              </div>
            </div>
          </DrawerSection>
        </form>
      </Drawer>
    </PageShell>
  );
};
