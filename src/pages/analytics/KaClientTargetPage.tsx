import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Loader2,
  Shield,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { IronTriangleBadge } from '@/components/common/VisualBadges';
import { Customer360Drawer } from '@/components/crm/Customer360Drawer';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  PageSkeleton,
  ProgressBar,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import {
  COVERAGE_ALERT_THRESHOLD,
  computeKaClientTargets,
  deleteKaClientTarget as deleteKaClientTargetApi,
  getPublicKpiRules,
  listKaClientTargets,
  upsertKaClientTarget,
  type KaClientTargetsData,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

export const KaClientTargetPage: React.FC = () => {
  const {
    user,
    hasPermission,
    pushToast,
    visibleCustomers,
    visibleProjects,
    getVisibleHubRows,
    isFeatureEnabled,
    updateKaClientTarget,
  } = useOAStore();

  const canManage = API_MODE !== 'remote' || hasPermission('kpi:manage');
  const visibleDeliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);
  const visibleSalesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const ironEnabled = isFeatureEnabled('sales.ironTriangle');
  const contractEnabled = isFeatureEnabled('commerce.salesContract');

  const [tierFilter, setTierFilter] = useState('全部');
  const [onlyIron, setOnlyIron] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [revision, reload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [annualDraft, setAnnualDraft] = useState('');
  const [quarterDraft, setQuarterDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [remoteData, setRemoteData] = useState<KaClientTargetsData | null>(null);
  const [coverageThreshold, setCoverageThreshold] = useState<number>(COVERAGE_ALERT_THRESHOLD);
  const [deletingTarget, setDeletingTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    getPublicKpiRules(ac.signal)
      .then((res) => {
        if (!ac.signal.aborted && res.data.coverageAlertMultiplier > 0) {
          setCoverageThreshold(res.data.coverageAlertMultiplier);
        }
      })
      .catch(() => {});
    return () => ac.abort();
  }, [user?.id]);

  useEffect(() => {
    setEditingId(null);
    setActiveCustomerId(null);
  }, [user?.id]);

  const localData = useMemo(
    () =>
      computeKaClientTargets(
        { tier: tierFilter, onlyIron: ironEnabled && onlyIron, keyword },
        {
          customers: visibleCustomers,
          projects: visibleProjects,
          salesContracts: visibleSalesContracts,
          deliveries: visibleDeliveries,
          contractModuleEnabled: contractEnabled,
          coverageThreshold,
        }
      ),
    [
      tierFilter,
      ironEnabled,
      onlyIron,
      keyword,
      visibleCustomers,
      visibleProjects,
      visibleSalesContracts,
      visibleDeliveries,
      contractEnabled,
      coverageThreshold,
    ]
  );

  const kaCtxRef = useRef({
    customers: visibleCustomers,
    projects: visibleProjects,
    salesContracts: visibleSalesContracts,
    deliveries: visibleDeliveries,
    contractModuleEnabled: contractEnabled,
    coverageThreshold,
  });
  kaCtxRef.current = {
    customers: visibleCustomers,
    projects: visibleProjects,
    salesContracts: visibleSalesContracts,
    deliveries: visibleDeliveries,
    contractModuleEnabled: contractEnabled,
    coverageThreshold,
  };

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteData(null);
      return;
    }
    const ac = new AbortController();
    setFailed(false);
    setRemoteData(null);
    listKaClientTargets(
      { tier: tierFilter, onlyIron: ironEnabled && onlyIron, keyword },
      kaCtxRef.current,
      ac.signal
    )
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source === 'remote') setRemoteData(res.data);
        else setFailed(true);
      })
      .catch(() => { if (!ac.signal.aborted) setFailed(true); });
    return () => ac.abort();
  }, [tierFilter, ironEnabled, onlyIron, keyword, contractEnabled, user?.id, revision]);

  if (API_MODE === 'remote' && !remoteData) {
    return (
      <PageShell>
        {failed ? (
          <div
            className="mx-3 my-6 rounded-xl border border-[#E2E8F0] bg-white px-5 py-10 text-center sm:mx-4 lg:mx-6"
            role="status"
          >
            <div className="text-sm font-semibold text-slate-800">客户目标加载失败</div>
            <div className="mt-1 text-xs text-slate-400">请稍后重试刷新数据</div>
            <button
              type="button"
              className="oa-btn-brand mt-4 h-8 text-xs active:scale-[0.98]"
              onClick={() => reload((n) => n + 1)}
            >
              重新加载
            </button>
          </div>
        ) : (
          <PageSkeleton variant="table" />
        )}
      </PageShell>
    );
  }
  const data = remoteData ?? localData;
  const validDraft = [annualDraft, quarterDraft].every(value =>
    /^\d+(?:\.\d{1,6})?$/.test(value.trim()) && Number(value) < 1e10
  );
  const today = new Date();
  const year = today.getFullYear();
  const start = Date.UTC(year, 0, 1);
  const elapsedPct = 100 * (Date.UTC(year, today.getMonth(), today.getDate()) - start) /
    (Date.UTC(year + 1, 0, 1) - start);
  const rows = data.rows.map(row => ({
    ...row,
    isLagging: row.annualTargetWan > 0 && row.achievePct < elapsedPct,
  }));
  const summary = { ...data.summary, lagCount: rows.filter(row => row.isLagging).length };

  const commitInlineEdit = async (customerId: string) => {
    if (!canManage || savingId) return;
    if (!validDraft) {
      pushToast('请输入非负金额，最多 6 位小数', 'warning');
      return;
    }
    const ann = Number(annualDraft);
    const qtr = Number(quarterDraft);
    setSavingId(customerId);
    try {
      const res = await upsertKaClientTarget({
        customerId,
        annualTargetWan: ann,
        quarterTargetWan: qtr,
      });
      if (API_MODE === 'remote') {
        if (res.source !== 'remote') {
          pushToast('保存未确认，请刷新核对后重试', 'warning');
          return;
        }
        reload(n => n + 1);
        pushToast('客户目标已保存', 'success');
      } else {
        updateKaClientTarget(res.data.customerId, res.data.annualTargetWan, res.data.quarterTargetWan);
      }
      setEditingId(null);
    } catch {
      pushToast('目标保存失败，请重试', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleConfirmDeleteKaTarget = async () => {
    if (!deletingTarget || deletingBusy) return;
    setDeletingBusy(true);
    try {
      const res = await deleteKaClientTargetApi(deletingTarget.id, year);
      if (API_MODE === 'remote') {
        if (res.source !== 'remote') {
          pushToast(res.fallbackReason?.includes('403') ? '无权删除客户目标' : '删除失败，请重试', 'error');
          return;
        }
        reload((n) => n + 1);
      } else {
        updateKaClientTarget(deletingTarget.id, 0, 0);
      }
      pushToast(`已删除「${deletingTarget.name}」的 ${year} 年度目标`, 'success');
      setDeletingTarget(null);
    } catch {
      pushToast('删除失败，请重试', 'error');
    } finally {
      setDeletingBusy(false);
    }
  };

  const resetFilters = () => { setTierFilter('全部'); setOnlyIron(false); setKeyword(''); };
  const hasFilters = tierFilter !== '全部' || onlyIron || !!keyword.trim();

  return (
    <PageShell>
      {/* 四联目标倒推沙盘：KA 总目标 / 已签约实绩 / 待冲刺缺口 / 必签缺口覆盖 */}
      <MetricBand
        cols={4}
        className="max-sm:px-3 max-sm:py-2.5 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
      >
        <MetricTile
          label="KA 年度总目标"
          value={`¥${summary.totalTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
          unit="万"
          subLabel={`${rows.length} 家客户 · Q4 目标 ¥${summary.totalQuarterTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万`}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="已签约实绩"
          value={`¥${summary.totalSignedWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
          unit="万"
          subLabel={`目标达成 ${summary.achievePct.toFixed(1)}%`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={summary.achievePct}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="待冲刺缺口"
          value={`¥${summary.totalGapWan.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
          unit="万"
          subLabel={
            summary.lagCount > 0
              ? `滞后预警 ${summary.lagCount} 家 · 铁三角 ${summary.ironCount} 家`
              : `铁三角 KA ${summary.ironCount} 家`
          }
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone={summary.totalGapWan > 0 ? 'amber' : 'emerald'}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
        <MetricTile
          label="必签覆盖"
          value={
            summary.mustWinCoverage === null
              ? '已达标'
              : `${summary.mustWinCoverage.toFixed(2)}x`
          }
          badge={
            summary.mustWinCoverage !== null && summary.isCoverageAlert
              ? `低于 ${coverageThreshold}x`
              : undefined
          }
          badgeTone="rose"
          subLabel={
            summary.mustWinCoverage === null
              ? `在途商机合计 ¥${summary.totalPipelineWan}万`
              : summary.alertCount > 0
              ? `必签 ¥${summary.totalMustWinWan}万 · ${summary.alertCount} 家预警`
              : `必签 ¥${summary.totalMustWinWan}万 · 在途 ¥${summary.totalPipelineWan}万`
          }
          icon={
            summary.isCoverageAlert ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )
          }
          tone={summary.isCoverageAlert ? 'rose' : 'emerald'}
          highlight={summary.isCoverageAlert}
          className="min-w-0 max-sm:!px-3 max-sm:!py-2.5 max-sm:[&_span.text-\[23px\]]:!text-[18px]"
        />
      </MetricBand>

      {/* 单行/移动双行筛选工具条 */}
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2.5">
        <div className="order-2 flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 md:order-1">
          <FilterPillGroup
            layoutId="ka-tier-pills"
            value={tierFilter}
            onChange={setTierFilter}
            className="flex-nowrap shrink-0"
            options={['全部', '明星客户', '金牛客户', '潜力客户', '常规客户'].map((t) => ({
              value: t,
              label: t,
            }))}
          />
          {ironEnabled && (
            <button
              type="button"
              aria-pressed={onlyIron}
              onClick={() => setOnlyIron((v) => !v)}
              className={`hidden md:inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition ${
                onlyIron
                  ? 'border-indigo-300 bg-indigo-50 text-[#3730A3]'
                  : 'border-[#DCE3EE] bg-white text-slate-600 hover:bg-[#F8FAFC]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              仅看铁三角 KA
            </button>
          )}
        </div>

        <div className="order-1 flex items-center gap-2 md:order-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户、行业或负责人"
            widthClass="w-full md:w-60"
            className="min-w-0 flex-1 md:flex-none"
          />
          {ironEnabled && (
            <button
              type="button"
              aria-pressed={onlyIron}
              onClick={() => setOnlyIron((v) => !v)}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition md:hidden ${
                onlyIron
                  ? 'border-indigo-300 bg-indigo-50 text-[#3730A3]'
                  : 'border-[#DCE3EE] bg-white text-slate-600 hover:bg-[#F8FAFC]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              铁三角
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* KA 客户年度产出目标主表（手机端商业卡片流 / 平板优先列 / 桌面全列） */}
      <DataTableCard className="max-sm:mx-3">
        {/* 手机端卡片流 (<768px) */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {rows.length === 0 ? (
            <div role="status" className="py-12 text-center text-xs text-slate-500">
              <p>暂无匹配的 KA 客户目标记录</p>
              {hasFilters && <button type="button" className="oa-btn-ghost mt-3 h-9" onClick={resetFilters}>清空筛选</button>}
            </div>
          ) : (
            rows.map((row) => {
              const c = row.customer;
              const isEditing = editingId === c.id;
              return (
                <div
                  key={c.id}
                  onClick={() => !isEditing && setActiveCustomerId(c.id)}
                  className="space-y-2.5 px-3.5 py-3.5 transition active:bg-[#F8FAFF]"
                >
                  {/* 顶行：客户名 + 铁三角 + 等级/滞后状态 */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <button type="button" aria-haspopup="dialog" disabled={isEditing} className="truncate rounded text-left text-[13px] font-bold text-slate-900 focus-visible:ring-2 focus-visible:ring-brand-500">{c.name}</button>
                        {ironEnabled && c.isIronTriangle && (
                          <IronTriangleBadge
                            compact
                            title={c.ironTriangleAdmissionNote || 'KA 铁三角'}
                          />
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        <StatusBadge value={c.tier} />
                        <span className="truncate">{c.industry1}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {row.isLagging && (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626] ring-1 ring-rose-200">
                          滞后
                        </span>
                      )}
                      {row.mustWinCoverage === null ? (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-emerald-200">
                          达标
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ring-1 ring-inset ${
                            row.isCoverageAlert
                              ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                              : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                          }`}
                        >
                          {row.isCoverageAlert && <AlertTriangle className="h-2.5 w-2.5" />}
                          {row.mustWinCoverage.toFixed(2)}x
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 中区：三格核心数据微条 / 行内调目标编辑态 */}
                  {isEditing ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || savingId) return;
                          if (e.key === 'Escape') setEditingId(null);
                          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) void commitInlineEdit(c.id);
                        }}
                        className="space-y-2 rounded-lg bg-[#F8FAFC] p-2.5"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                            年度目标（万）
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={0.000001}
                            aria-label="年度目标（万）"
                            aria-invalid={!validDraft}
                            value={annualDraft}
                            disabled={savingId !== null}
                            onChange={(e) => setAnnualDraft(e.target.value)}
                            className="oa-input h-9 px-2 text-right font-bold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
                            Q4 目标（万）
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={0.000001}
                            aria-label="Q4 目标（万）"
                            aria-invalid={!validDraft}
                            value={quarterDraft}
                            disabled={savingId !== null}
                            onChange={(e) => setQuarterDraft(e.target.value)}
                            className="oa-input h-9 px-2 text-right font-bold tabular-nums"
                          />
                        </div>
                      </div>
                      {!validDraft && <p role="alert" className="text-xs text-rose-700">请输入非负金额，最多 6 位小数</p>}
                        <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          disabled={savingId !== null}
                          className="oa-btn-ghost h-9 px-3 text-xs"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={!validDraft || savingId !== null}
                          onClick={() => commitInlineEdit(c.id)}
                          className="oa-btn-brand h-9 px-3.5 text-xs disabled:opacity-60"
                        >
                          <Check className="h-3.5 w-3.5" />
                          保存目标
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2.5 tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-400">年 / Q4 目标</div>
                        <div className="mt-0.5 truncate text-[12.5px] font-bold text-slate-900">
                          {row.annualTargetWan > 0 ? `¥${row.annualTargetWan}万` : '未设'}
                        </div>
                        <div className="truncate text-[10px] text-slate-400">
                          Q4 ¥{row.quarterTargetWan}万
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-400">已签约 / 缺口</div>
                        <div className="mt-0.5 truncate text-[12.5px] font-bold text-[#0F8A5F]">
                          ¥{row.signedWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                        </div>
                        <div
                          className={`truncate text-[10px] ${
                            row.gapWan > 0 ? 'text-[#B45309]' : 'text-slate-400'
                          }`}
                        >
                          {row.gapWan > 0
                            ? `缺 ¥${row.gapWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万`
                            : '已达标'}
                        </div>
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[10px] text-slate-400">必签 / 在途</div>
                        <div className="mt-0.5 truncate text-[12.5px] font-bold text-[#2356D8]">
                          ¥{row.mustWinWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                        </div>
                        <div className="truncate text-[10px] text-slate-400">
                          在途 ¥{row.pipelineWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 进度与底行 */}
                  <div className="flex items-center gap-2">
                    <ProgressBar
                      value={Math.min(100, row.achievePct)}
                      showLabel={false}
                      widthClass="flex-1"
                      tone={
                        row.achievePct >= 100
                          ? 'emerald'
                          : row.isLagging
                          ? 'rose'
                          : 'brand'
                      }
                    />
                    <span className="shrink-0 text-xs font-bold tabular-nums text-slate-800">
                      {row.achievePct.toFixed(1)}%
                    </span>
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 pt-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex min-w-0 items-center gap-2 text-[11px] text-slate-500">
                      <AvatarChip name={c.salesOwner} showName size="sm" />
                      <span className="truncate text-slate-400">
                        · 交付 {row.activeDeliveryCount}
                      </span>
                    </div>
                    {canManage && !isEditing && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <ActionPill
                          className="min-h-[34px] shrink-0 whitespace-nowrap"
                          onClick={() => {
                            setEditingId(c.id);
                            setAnnualDraft(String(row.annualTargetWan));
                            setQuarterDraft(String(row.quarterTargetWan));
                          }}
                        >
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Edit3 className="h-3 w-3 shrink-0" />
                            <span>调目标</span>
                          </span>
                        </ActionPill>
                        {(row.annualTargetWan > 0 || row.quarterTargetWan > 0) && (
                          <button
                            type="button"
                            aria-label={`删除 ${c.name} 目标`}
                            onClick={() => setDeletingTarget({ id: c.id, name: c.name })}
                            className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 text-[#DC2626] transition hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F6F8FB] px-3.5 py-2.5 text-[11.5px] font-semibold tabular-nums text-slate-800">
              <span>合计 {rows.length} 家 · 达成 {summary.achievePct.toFixed(1)}%</span>
              <span className="text-[#0F8A5F]">
                签约 ¥{summary.totalSignedWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万 / 目标 ¥
                {summary.totalTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万
              </span>
            </div>
          )}
        </div>

        {/* 平板与桌面端表格 (>=768px) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table w-full lg:min-w-[820px] text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap pl-3 pr-2 py-2.5 lg:pl-4">KA 客户与等级</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">协同团队</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">年 / Q4 目标</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">已签约 / 缺口</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 text-right lg:table-cell">必签 / 覆盖倍数</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">达成率</th>
                <th className="whitespace-nowrap pl-1.5 pr-3 py-2.5 text-right lg:pl-2 lg:pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <TableEmptyState colSpan={7} title="暂无匹配的 KA 客户目标记录" onReset={hasFilters ? resetFilters : undefined} />
              ) : (
                rows.map((row) => {
                  const c = row.customer;
                  const isEditing = editingId === c.id;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => !isEditing && setActiveCustomerId(c.id)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[184px] pl-3 pr-2 py-2.5 lg:max-w-[200px] lg:pl-4">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <button type="button" aria-haspopup="dialog" disabled={isEditing} className="truncate rounded text-left hover:text-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500" title={c.name}>
                            {c.name}
                          </button>
                          {ironEnabled && c.isIronTriangle && (
                            <IronTriangleBadge
                              compact
                              title={c.ironTriangleAdmissionNote || 'KA 铁三角'}
                            />
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                          <StatusBadge value={c.tier} />
                          <span className="truncate">{c.industry1}</span>
                          <span className="shrink-0 lg:hidden">· {c.salesOwner}</span>
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">
                        <AvatarChip name={c.salesOwner} showName size="sm" />
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {c.preSalesOwner} / {c.afterSalesOwner}
                        </div>
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1">
                            <input
                              type="number"
                              autoFocus
                              min={0}
                              step={0.000001}
                              aria-label="年度目标（万）"
                              aria-invalid={!validDraft}
                              value={annualDraft}
                              disabled={savingId !== null}
                              onChange={(e) => setAnnualDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitInlineEdit(c.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              title="年度目标（万）"
                              className={`oa-input h-7 w-20 px-1.5 py-0 text-right font-bold tabular-nums lg:w-24 ${
                                !validDraft ? '!border-[#DC2626]' : ''
                              }`}
                            />
                            <span className="text-slate-300">/</span>
                            <input
                              type="number"
                              min={0}
                              step={0.000001}
                              aria-label="Q4 目标（万）"
                              aria-invalid={!validDraft}
                              value={quarterDraft}
                              disabled={savingId !== null}
                              onChange={(e) => setQuarterDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitInlineEdit(c.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              title="Q4 目标（万）"
                              className={`oa-input h-7 w-20 px-1.5 py-0 text-right tabular-nums lg:w-24 ${
                                !validDraft ? '!border-[#DC2626]' : ''
                              }`}
                            />
                          </div>
                        ) : (
                          <div>
                            <div className="font-bold text-slate-900">
                              {row.annualTargetWan > 0 ? `¥${row.annualTargetWan}万` : '未设'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-400">
                              Q4 ¥{row.quarterTargetWan}万
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                        <div className="font-bold text-[#0F8A5F]">¥{row.signedWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万</div>
                        <div
                          className={`mt-0.5 text-[10px] ${
                            row.gapWan > 0 ? 'text-[#B45309]' : 'text-slate-400'
                          }`}
                        >
                          {row.gapWan > 0 ? `缺口 ¥${row.gapWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万` : '已达标'}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-2.5 text-right tabular-nums lg:table-cell">
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="font-semibold text-[#2356D8]">
                            ¥{row.mustWinWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万
                          </span>
                          {row.mustWinCoverage === null ? (
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-emerald-200">
                              达标
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${
                                row.isCoverageAlert
                                  ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                  : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                              }`}
                            >
                              {row.isCoverageAlert && <AlertTriangle className="h-2.5 w-2.5" />}
                              {row.mustWinCoverage.toFixed(2)}x
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          在途 ¥{row.pipelineWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万 · 交付 {row.activeDeliveryCount}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <ProgressBar
                            value={Math.min(100, row.achievePct)}
                            showLabel={false}
                            widthClass="w-10 lg:w-14"
                            tone={
                              row.achievePct >= 100
                                ? 'emerald'
                                : row.isLagging
                                ? 'rose'
                                : 'brand'
                            }
                          />
                          <span
                            className={`w-12 text-right font-semibold tabular-nums ${
                              row.achievePct >= 100
                                ? 'text-[#0F8A5F]'
                                : row.isLagging
                                ? 'text-[#DC2626]'
                                : 'text-slate-700'
                            }`}
                          >
                            {row.achievePct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[10px] tabular-nums text-slate-400">
                          {row.isLagging ? (
                            <span className="font-semibold text-[#DC2626]">
                              低于时序 {elapsedPct.toFixed(0)}%
                            </span>
                          ) : (
                            <span className="lg:hidden">
                              {row.mustWinCoverage === null
                                ? '覆盖达标'
                                : `覆盖 ${row.mustWinCoverage.toFixed(2)}x`}
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="whitespace-nowrap pl-1.5 pr-3 py-2.5 text-right lg:pl-2 lg:pr-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!canManage ? null : isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!validDraft || savingId !== null}
                              onClick={() => commitInlineEdit(c.id)}
                              className="oa-btn-brand h-7 px-2.5 text-[11px] active:scale-[0.98] disabled:opacity-60"
                            >
                              {savingId === c.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="oa-btn-ghost h-7 w-7 justify-center px-0"
                              aria-label="取消" disabled={savingId !== null}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <ActionPill
                              className="whitespace-nowrap"
                              onClick={() => {
                                setEditingId(c.id);
                                setAnnualDraft(String(row.annualTargetWan));
                                setQuarterDraft(String(row.quarterTargetWan));
                              }}
                            >
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <Edit3 className="h-3 w-3 shrink-0" />
                                <span>调目标</span>
                              </span>
                            </ActionPill>
                            {(row.annualTargetWan > 0 || row.quarterTargetWan > 0) && (
                              <button
                                type="button"
                                title="删除目标"
                                onClick={() => setDeletingTarget({ id: c.id, name: c.name })}
                                className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t border-[#DCE3EE] bg-[#F6F8FB] font-bold text-slate-900">
                  <td className="pl-3 pr-2 py-2.5 lg:pl-4">合计（{rows.length} 家）</td>
                  <td className="hidden px-2 py-2.5 text-[11px] font-normal text-slate-500 lg:table-cell">
                    铁三角 {summary.ironCount} 家
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    ¥{summary.totalTargetWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 })}万
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#0F8A5F]">
                    ¥{summary.totalSignedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 })}万
                  </td>
                  <td className="hidden px-2 py-2.5 text-right tabular-nums lg:table-cell">
                    <span className={summary.isCoverageAlert ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}>
                      ¥{summary.totalMustWinWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 })}万 ·{' '}
                      {summary.mustWinCoverage === null
                        ? '达标'
                        : `${summary.mustWinCoverage.toFixed(2)}x`}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#2356D8]">
                    {summary.achievePct.toFixed(1)}%
                  </td>
                  <td className="pl-1.5 pr-3 py-2.5 lg:pl-2 lg:pr-4" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <TableFooter total={rows.length} />
      </DataTableCard>

      <Customer360Drawer customerId={activeCustomerId} onClose={() => setActiveCustomerId(null)} />

      <Modal
        open={Boolean(deletingTarget)}
        onClose={() => !deletingBusy && setDeletingTarget(null)}
        title="确认删除客户目标"
        icon={<Trash2 className="h-4 w-4" />}
        maxWidthClass="max-w-sm"
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => setDeletingTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => void handleConfirmDeleteKaTarget()}
              className="rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
            >
              {deletingBusy ? '删除中...' : '确认删除'}
            </button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          确定删除「<strong className="text-slate-900">{deletingTarget?.name}</strong>」的 {year} 年度产出目标？
        </p>
      </Modal>
    </PageShell>
  );
};
