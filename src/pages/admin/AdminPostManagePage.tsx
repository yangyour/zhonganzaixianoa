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
import {
  ActionPill,
  DataTableCard,
  FilterPillGroup,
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

  const [posts, setPosts] = useState<SysPostItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'disabled'>('ALL');
  const [keyword, setKeyword] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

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
      onCountChange?.(items.length);
    } catch (err) {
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
    if (!formCode.trim()) {
      pushToast('请输入岗位编码', 'warning');
      return;
    }
    if (!formName.trim()) {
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
        width: 192,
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
        width: 158,
        sorter: (a, b) => a.name.localeCompare(b.name, 'zh-CN'),
        render: (val: string) => (
          <span className="text-[12.5px] font-semibold text-slate-900">{val}</span>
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
        width: 88,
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
              loading={togglingId === record.id}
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
        width: 132,
        fixed: 'right',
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
    [handleDeletePost, handleToggleStatus, openDrawer, pushToast, togglingId]
  );

  const hasFilter = categoryFilter !== 'ALL' || statusFilter !== 'ALL' || keyword.trim().length > 0;

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5 xl:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-2 xl:flex-nowrap">
          <FilterPillGroup
            layoutId="admin-post-category"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: 'ALL', label: '全部' },
              ...categoryChoices.map((cat) => ({ value: cat, label: cat })),
            ]}
          />

          <SegmentedTabs
            layoutId="admin-post-status"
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
            widthClass="w-48"
          />

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPosts()}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
            title="刷新岗位列表"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>

          <button
            type="button"
            onClick={() => openDrawer(null)}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建岗位</span>
          </button>
        </div>
      </FilterToolbar>

      <DataTableCard className="[&_.ant-table-thead_th::before]:!hidden [&_.ant-table-cell-fix-right]:!bg-white [&_.ant-table-thead_.ant-table-cell-fix-right]:!bg-[#F8FAFC] [&_.ant-table-row:hover>td.ant-table-cell-fix-right]:!bg-[#F8FAFC]">
        <Table<SysPostItem>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={filteredPosts}
          scroll={{ x: 1060 }}
          pagination={{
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
                      <div className="text-xs text-slate-500">暂无匹配岗位</div>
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
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-slate-400">
              {editingPost ? `当前在岗 ${editingPost.memberCount} 人` : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePost()}
                className="oa-btn-brand text-xs"
              >
                {saving ? '保存中...' : editingPost ? '保存修改' : '创建岗位'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <DrawerSection title="岗位信息" icon={<Briefcase className="h-3.5 w-3.5" />}>
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">岗位编码 *</label>
                  <input
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="如：POST_SALES_KA"
                    className="oa-input font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">岗位名称 *</label>
                  <input
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="如：大客户销售经理"
                    className="oa-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">职位序列 *</label>
                  <Select
                    className="w-full"
                    value={formCategory}
                    onChange={setFormCategory}
                    options={categoryChoices.map((c) => ({ value: c, label: c }))}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">排序号</label>
                  <InputNumber
                    min={0}
                    max={9999}
                    value={formSortOrder}
                    onChange={(v) => setFormSortOrder(Number(v ?? 0))}
                    className="w-full tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">职级带</label>
                <input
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
                    checked={formStatus === 'active'}
                    onChange={(checked) => setFormStatus(checked ? 'active' : 'disabled')}
                  />
                  <StatusBadge value={formStatus === 'active' ? '生效中' : '已停用'} />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">备注</label>
                <textarea
                  rows={3}
                  value={formRemark}
                  onChange={(e) => setFormRemark(e.target.value)}
                  placeholder="岗位职责或任职说明"
                  className="oa-input resize-none"
                />
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </PageShell>
  );
};
