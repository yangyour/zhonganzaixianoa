import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Popconfirm } from 'antd';
import {
  Award,
  Building2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Star,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { SpringSwitch, TactileStepper } from '@/components/admin/AdminCraftKit';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  ActionPill,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  MetricBand,
  MetricTile,
  SearchPillInput,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import {
  createVendor,
  deleteVendor,
  listVendors,
  updateVendor,
  type UpsertVendorMasterPayload,
  type VendorMasterItem,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

function formatTierWan(amount: number): string {
  if (!amount || amount <= 0) return '未设门槛';
  if (amount >= 10000) {
    const wan = amount / 10000;
    return `¥${Number.isInteger(wan) ? wan.toLocaleString('zh-CN') : wan.toFixed(1)} 万`;
  }
  return `¥${amount.toLocaleString('zh-CN')}`;
}

export const VendorMatrixRulesTab: React.FC = () => {
  const { pushToast } = useOAStore();

  const [vendors, setVendors] = useState<VendorMasterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'strategic' | 'standard' | 'disabled'>('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<VendorMasterItem | null>(null);
  const [draft, setDraft] = useState<UpsertVendorMasterPayload>({
    vendorCode: '',
    displayName: '',
    aliases: [],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 21,
    enabled: true,
  });
  const [aliasInput, setAliasInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [updating, setUpdating] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadVendors = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listVendors();
      setVendors(list);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载原厂矩阵失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadVendors();
  }, [loadVendors]);

  const stats = useMemo(() => {
    const enabled = vendors.filter((v) => v.enabled);
    const strategic = enabled.filter((v) => v.isStrategic);
    const totalTargetWan = Math.round(
      enabled.reduce((sum, v) => sum + Math.max(0, v.tierTargetAmount || 0), 0) / 10000
    );
    const totalCerts = enabled.reduce((sum, v) => sum + Math.max(0, v.requiredCertsCount || 0), 0);
    return {
      total: vendors.length,
      enabledCount: enabled.length,
      strategicCount: strategic.length,
      standardCount: enabled.length - strategic.length,
      disabledCount: vendors.length - enabled.length,
      totalTargetWan,
      totalCerts,
    };
  }, [vendors]);

  const filteredVendors = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return vendors.filter((v) => {
      if (filterMode === 'strategic' && (!v.enabled || !v.isStrategic)) return false;
      if (filterMode === 'standard' && (!v.enabled || v.isStrategic)) return false;
      if (filterMode === 'disabled' && v.enabled) return false;
      if (!q) return true;
      return (
        v.displayName.toLowerCase().includes(q) ||
        v.vendorCode.toLowerCase().includes(q) ||
        v.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [vendors, keyword, filterMode]);

  const openCreateDrawer = () => {
    setEditingVendor(null);
    const maxOrder = vendors.reduce((m, v) => Math.max(m, v.sortOrder || 0), 0);
    setDraft({
      vendorCode: '',
      displayName: '',
      aliases: [],
      tierTargetAmount: 0,
      requiredCertsCount: 0,
      isStrategic: false,
      sortOrder: maxOrder + 1,
      enabled: true,
    });
    setAliasInput('');
    setDrawerOpen(true);
  };

  const openEditDrawer = (item: VendorMasterItem) => {
    setEditingVendor(item);
    setDraft({
      ...item,
      aliases: [...item.aliases],
    });
    setAliasInput('');
    setDrawerOpen(true);
  };

  const handleQuickPatch = async (
    item: VendorMasterItem,
    patch: Partial<VendorMasterItem>,
    okMsg: string
  ) => {
    if (updating) return;
    setUpdating(true);
    const nextItem: VendorMasterItem = { ...item, ...patch };
    setVendors((prev) => prev.map((v) => (v.vendorCode === item.vendorCode ? nextItem : v)));
    try {
      const updated = await updateVendor(item.vendorCode, nextItem);
      setVendors((prev) => prev.map((v) => (v.vendorCode === item.vendorCode ? updated : v)));
      pushToast(okMsg, 'success');
    } catch (err) {
      setVendors((prev) => prev.map((v) => (v.vendorCode === item.vendorCode ? item : v)));
      pushToast(err instanceof Error ? err.message : '更新原厂配置失败', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteVendor = async (item: VendorMasterItem) => {
    try {
      await deleteVendor(item.vendorCode);
      setVendors((prev) => prev.filter((v) => v.vendorCode !== item.vendorCode));
      pushToast(`已删除原厂「${item.displayName}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除原厂失败', 'error');
    }
  };

  const commitAlias = () => {
    const val = aliasInput.trim();
    if (!val) return;
    if (!draft.aliases.includes(val)) {
      setDraft((prev) => ({ ...prev, aliases: [...prev.aliases, val] }));
    }
    setAliasInput('');
  };

  const handleSubmit = async () => {
    if (submitting) return;
    const code = draft.vendorCode.trim().toLowerCase();
    const displayName = draft.displayName.trim();
    if (!code || !/^[a-z0-9_-]{2,32}$/.test(code)) {
      document.getElementById('vendor-code')?.focus();
      pushToast('原厂编码支持 2–32 位小写字母、数字、下划线或短横线', 'warning');
      return;
    }
    if (!displayName) {
      document.getElementById('vendor-name')?.focus();
      pushToast('请填写品牌显示名称', 'warning');
      return;
    }
    const payload: UpsertVendorMasterPayload = {
      ...draft,
      vendorCode: code,
      displayName,
      tierTargetAmount: Math.max(0, Number(draft.tierTargetAmount) || 0),
      requiredCertsCount: Math.max(0, Math.round(Number(draft.requiredCertsCount) || 0)),
      sortOrder: Math.max(0, Math.round(Number(draft.sortOrder) || 0)),
    };

    setSubmitting(true);
    try {
      if (editingVendor) {
        const updated = await updateVendor(editingVendor.vendorCode, payload);
        setVendors((prev) =>
          prev
            .map((v) => (v.vendorCode === editingVendor.vendorCode ? updated : v))
            .sort((a, b) => a.sortOrder - b.sortOrder)
        );
        pushToast(`原厂「${displayName}」已更新`, 'success');
      } else {
        const created = await createVendor(payload);
        setVendors((prev) => [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder));
        pushToast(`已新增原厂「${displayName}」`, 'success');
      }
      setDrawerOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存原厂失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        原厂矩阵加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" disabled={loading || updating} onClick={() => void loadVendors()}>重新加载</button>
      </div>
    );
  }

  return (
    <div className="pb-6">
      <MetricBand cols={4}>
        <MetricTile
          label="原厂品牌数"
          value={`${stats.enabledCount}/${stats.total}`}
          tone="brand"
          icon={<Building2 />}
          meta="启用 / 总计"
          highlight
        />
        <MetricTile
          label="战略合作品牌"
          value={stats.strategicCount}
          unit="家"
          tone="amber"
          icon={<Star />}
        />
        <MetricTile
          label="保级产值总门槛"
          value={`¥${stats.totalTargetWan.toLocaleString('zh-CN')}`}
          unit="万"
          tone="emerald"
          icon={<TrendingUp />}
        />
        <MetricTile
          label="代理持证总要求"
          value={stats.totalCerts}
          unit="人"
          tone="violet"
          icon={<Award />}
        />
      </MetricBand>

      <DataTableCard>
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索品牌名、编码、别名..."
              widthClass="w-48 sm:w-60"
            />
            <FilterPillGroup
              value={filterMode}
              onChange={(v) =>
                setFilterMode(v as 'all' | 'strategic' | 'standard' | 'disabled')
              }
              layoutId="vendor-matrix-filter"
              options={[
                { value: 'all', label: '全部', count: stats.total },
                { value: 'strategic', label: '战略品牌', count: stats.strategicCount },
                { value: 'standard', label: '普通品牌', count: stats.standardCount },
                { value: 'disabled', label: '已停用', count: stats.disabledCount },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || updating} onClick={() => void loadVendors()}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={openCreateDrawer}
              className="oa-btn-brand h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增原厂
            </button>
          </div>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                <th className="py-2.5 pl-5 pr-3">原厂品牌</th>
                <th className="px-3 py-2.5">别名标签</th>
                <th className="px-3 py-2.5 text-center">战略品牌</th>
                <th className="px-3 py-2.5 text-right">保级产值门槛</th>
                <th className="px-3 py-2.5 text-right">持证人数门槛</th>
                <th className="px-3 py-2.5 text-right">排序</th>
                <th className="px-3 py-2.5 text-center">状态</th>
                <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeletonRows cols={8} rows={6} />
              ) : filteredVendors.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon={<Building2 className="h-5 w-5 text-[#2356D8]" />}
                      title="暂无匹配的原厂品牌"
                      action={
                        keyword || filterMode !== 'all' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setKeyword('');
                              setFilterMode('all');
                            }}
                            className="oa-btn-ghost h-8 px-3 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            重置筛选
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={openCreateDrawer}
                            className="oa-btn-brand h-8 px-3.5 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            新增原厂
                          </button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredVendors.map((v) => (
                  <tr
                    key={v.vendorCode}
                    className="border-b border-[#EDF2F7] transition-colors last:border-b-0 hover:bg-[#F8FAFF]"
                  >
                    <td className="py-2.5 pl-5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <VendorLogo brand={v.displayName} size="sm" variant="tile" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{v.displayName}</span>
                            {v.isStrategic && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                                战略
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5">
                            <CodeChip value={v.vendorCode} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[220px] px-3 py-2.5">
                      {v.aliases.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {v.aliases.slice(0, 4).map((alias) => (
                            <span
                              key={alias}
                              className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[11px] text-slate-600"
                            >
                              {alias}
                            </span>
                          ))}
                          {v.aliases.length > 4 && (
                            <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[11px] text-slate-400">
                              +{v.aliases.length - 4}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <SpringSwitch
                        disabled={updating} checked={v.isStrategic}
                        onChange={(checked) =>
                          void handleQuickPatch(
                            v,
                            { isStrategic: checked },
                            checked
                              ? `已将「${v.displayName}」设为战略品牌`
                              : `已取消「${v.displayName}」战略标识`
                          )
                        }
                        ariaLabel={`切换 ${v.displayName} 战略品牌`}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-800">
                      {v.tierTargetAmount > 0 ? (
                        <div>
                          <div>{formatTierWan(v.tierTargetAmount)}</div>
                          <div className="text-[10.5px] font-normal text-slate-400">
                            ¥{v.tierTargetAmount.toLocaleString('zh-CN')}
                          </div>
                        </div>
                      ) : (
                        <span className="font-normal text-slate-400">未设门槛</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-800">
                      {v.requiredCertsCount > 0 ? (
                        <span>{v.requiredCertsCount} 人</span>
                      ) : (
                        <span className="font-normal text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                      {v.sortOrder}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="inline-flex items-center gap-2">
                        <SpringSwitch
                          disabled={updating} checked={v.enabled}
                          onChange={(checked) =>
                            void handleQuickPatch(
                              v,
                              { enabled: checked },
                              checked ? `已启用「${v.displayName}」` : `已停用「${v.displayName}」`
                            )
                          }
                          ariaLabel={`切换 ${v.displayName} 状态`}
                        />
                        <StatusBadge value={v.enabled ? '已启用' : '已停用'} />
                      </div>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <ActionPill variant="neutral" disabled={updating} onClick={() => openEditDrawer(v)}>
                          编辑
                        </ActionPill>
                        <Popconfirm
                          title={`确认删除原厂「${v.displayName}」？`}
                          okText="删除"
                          cancelText="取消"
                          okButtonProps={{ danger: true }}
                          disabled={updating} onConfirm={() => handleDeleteVendor(v)}
                        >
                          <button
                            type="button"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            title="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Popconfirm>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 手机端原厂矩阵卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {loading ? (
            [1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 p-3.5">
                <span className="oa-skeleton h-8 w-8 shrink-0 rounded-lg" />
                <div className="flex-1 space-y-1.5">
                  <span className="oa-skeleton block h-4 w-28 rounded" />
                  <span className="oa-skeleton block h-3 w-40 rounded" />
                </div>
              </div>
            ))
          ) : filteredVendors.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5 text-[#2356D8]" />}
              title="暂无匹配的原厂品牌"
              action={keyword || filterMode !== 'all' ? (
                  <button type="button" onClick={() => { setKeyword(''); setFilterMode('all'); }} className="oa-btn-ghost h-9 px-3 text-xs">重置筛选</button>
                ) : (
                  <button type="button" onClick={openCreateDrawer} className="oa-btn-brand h-9 px-3.5 text-xs">新增原厂</button>
                )
              }
            />
          ) : (
            filteredVendors.map((v) => (
              <div key={v.vendorCode} className="space-y-2.5 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <VendorLogo brand={v.displayName} size="sm" variant="tile" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-slate-900">{v.displayName}</span>
                        {v.isStrategic && (
                          <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                            战略
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-slate-400">
                        {formatTierWan(v.tierTargetAmount)} · 持证 {v.requiredCertsCount > 0 ? `${v.requiredCertsCount}人` : '不限'}
                      </div>
                    </div>
                  </div>
                  <StatusBadge value={v.enabled ? '已启用' : '已停用'} />
                </div>
                <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                  <div className="inline-flex items-center gap-2 text-[11px] text-slate-500">
                    <span>启用</span>
                    <SpringSwitch
                      disabled={updating} checked={v.enabled}
                      onChange={(checked) =>
                        void handleQuickPatch(
                          v,
                          { enabled: checked },
                          checked ? `已启用「${v.displayName}」` : `已停用「${v.displayName}」`
                        )
                      }
                      ariaLabel={`切换 ${v.displayName} 状态`}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                      <Popconfirm
                        title={`确认删除原厂「${v.displayName}」？`}
                        okText="删除" cancelText="取消" okButtonProps={{ danger: true }}
                        onConfirm={() => handleDeleteVendor(v)}
                      >
                        <button type="button" disabled={updating} aria-label={`删除${v.displayName}`} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-[#DC2626]">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </Popconfirm>
                      <button type="button" disabled={updating} onClick={() => openEditDrawer(v)} className="oa-btn-subtle h-9 px-3 text-xs">编辑</button>
                    </div>
                </div>
              </div>
            ))
          )}
        </div>
      </DataTableCard>

      <Drawer
        open={drawerOpen}
        onClose={() => !submitting && setDrawerOpen(false)}
        title={editingVendor ? `编辑原厂 · ${editingVendor.displayName}` : '新增原厂品牌'}
        widthClass="max-w-lg"
        footer={
          <>
            <span className="text-xs tabular-nums text-slate-500">
              {draft.tierTargetAmount > 0
                ? `保级门槛 ${formatTierWan(draft.tierTargetAmount)}`
                : '未设保级门槛'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost h-8 px-3 text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="oa-btn-brand h-8 px-4 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {submitting ? '保存中...' : '保存'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          {/* 品牌标识实时预览 */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE4F0] bg-white px-4 py-3">
            <VendorLogo
              brand={draft.displayName || draft.vendorCode || '新原厂'}
              size="md"
              variant="tile"
              showName
            />
            <div className="flex items-center gap-1.5">
              {draft.isStrategic && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                  <ShieldCheck className="h-3 w-3" />
                  战略品牌
                </span>
              )}
              <StatusBadge value={draft.enabled ? '已启用' : '已停用'} />
            </div>
          </div>

          <DrawerSection title="品牌基础信息" icon={<Building2 className="h-3.5 w-3.5" />}>
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">原厂编码</span>
                  <input
                    type="text"
                    disabled={Boolean(editingVendor)}
                    id="vendor-code" autoFocus={!editingVendor} aria-required="true" value={draft.vendorCode}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, vendorCode: e.target.value.toLowerCase() }))
                    }
                    placeholder="如 sangfor"
                    className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-xs text-slate-900 outline-none focus:border-[#2356D8] disabled:bg-[#F3F6FA] disabled:text-slate-500"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">品牌显示名称</span>
                  <input
                    type="text"
                    id="vendor-name" autoFocus={Boolean(editingVendor)} aria-required="true" value={draft.displayName}
                    onChange={(e) => setDraft((p) => ({ ...p, displayName: e.target.value }))}
                    placeholder="如 深信服"
                    className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">别名标签</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {draft.aliases.map((alias) => (
                    <span
                      key={alias}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-[#F8FAFC] px-2 py-1 text-xs text-slate-700"
                    >
                      <span>{alias}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            aliases: p.aliases.filter((a) => a !== alias),
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600"
                        aria-label={`移除别名 ${alias}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="text"
                      value={aliasInput}
                      onChange={(e) => setAliasInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          commitAlias();
                        }
                      }}
                      placeholder="输入别名后回车"
                      className="h-7 w-32 rounded-md border border-dashed border-[#CBD5E1] bg-white px-2 text-xs text-slate-800 outline-none focus:border-[#2356D8]"
                    />
                    <button
                      type="button"
                      disabled={!aliasInput.trim()} onClick={commitAlias}
                      className="inline-flex h-7 items-center gap-0.5 rounded-md border border-[#D8E1EE] bg-white px-2 text-xs font-medium text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]"
                    >
                      <Plus className="h-3 w-3" />
                      添加
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                  <span className="text-xs font-medium text-slate-700">战略合作品牌</span>
                  <SpringSwitch
                    checked={draft.isStrategic}
                    onChange={(checked) => setDraft((p) => ({ ...p, isStrategic: checked }))}
                    ariaLabel="战略合作品牌"
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                  <span className="text-xs font-medium text-slate-700">启用状态</span>
                  <SpringSwitch
                    checked={draft.enabled}
                    onChange={(checked) => setDraft((p) => ({ ...p, enabled: checked }))}
                    ariaLabel="启用状态"
                  />
                </div>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection title="代理保级门槛与排序" icon={<Award className="h-3.5 w-3.5" />}>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">代理保级产值门槛（元）</span>
                  <span className="text-[11px] font-semibold tabular-nums text-[#2356D8]">
                    {formatTierWan(draft.tierTargetAmount)}
                  </span>
                </div>
                <input
                  type="number"
                  min={0}
                  step={100000}
                  value={draft.tierTargetAmount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      tierTargetAmount: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">代理持证人数门槛（人）</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={draft.requiredCertsCount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      requiredCertsCount: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">显示排序</label>
                <TactileStepper
                  value={draft.sortOrder}
                  min={0}
                  max={999}
                  step={1}
                  onChange={(next) => setDraft((p) => ({ ...p, sortOrder: next }))}
                  className="h-9"
                />
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </div>
  );
};
