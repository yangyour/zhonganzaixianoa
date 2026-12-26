import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Shield,
  ShieldCheck,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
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
  ProgressBar,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import {
  COVERAGE_ALERT_THRESHOLD,
  computeKaClientTargets,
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
    ]
  );

  const kaCtxRef = useRef({
    customers: visibleCustomers,
    projects: visibleProjects,
    salesContracts: visibleSalesContracts,
    deliveries: visibleDeliveries,
    contractModuleEnabled: contractEnabled,
  });
  kaCtxRef.current = {
    customers: visibleCustomers,
    projects: visibleProjects,
    salesContracts: visibleSalesContracts,
    deliveries: visibleDeliveries,
    contractModuleEnabled: contractEnabled,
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
    return <PageShell>
      <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600" role="status">
        {failed ? '客户目标加载失败' : '正在读取客户目标'}
        {failed && <button type="button" className="oa-btn-ghost" onClick={() => reload(n => n + 1)}>重新加载</button>}
      </div>
    </PageShell>;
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
    if (!canManage || savingId || !validDraft) return;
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
    } finally {
      setSavingId(null);
    }
  };

  return (
    <PageShell>
      {/* 四联目标倒推沙盘：KA 总目标 / 已签约实绩 / 待冲刺缺口 / 必签商机缺口覆盖倍数 */}
      <MetricBand cols={4}>
        <MetricTile
          label="KA 年度总目标"
          value={`¥${summary.totalTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}`}
          unit={`万 · ${rows.length} 家`}
          subLabel={`Q4 目标合计 ¥${summary.totalQuarterTargetWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}万`}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="已签约实绩"
          value={`¥${summary.totalSignedWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}`}
          unit={`万 · 达成 ${summary.achievePct.toFixed(1)}%`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={summary.achievePct}
        />
        <MetricTile
          label="待冲刺缺口"
          value={`¥${summary.totalGapWan.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}`}
          unit={summary.totalGapWan > 0 ? '万待补齐' : '已达标'}
          subLabel={
            summary.lagCount > 0
              ? `滞后预警 ${summary.lagCount} 家 · 铁三角 ${summary.ironCount} 家`
              : `铁三角 KA ${summary.ironCount} 家`
          }
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone={summary.totalGapWan > 0 ? 'amber' : 'emerald'}
        />
        <MetricTile
          label="必签商机缺口覆盖倍数"
          value={
            summary.mustWinCoverage === null
              ? '已达标'
              : `${summary.mustWinCoverage.toFixed(2)}x`
          }
          unit={
            summary.mustWinCoverage === null
              ? '缺口已清零'
              : summary.isCoverageAlert
              ? `低于 ${COVERAGE_ALERT_THRESHOLD}x 预警`
              : `必签 ¥${summary.totalMustWinWan}万`
          }
          subLabel={
            summary.alertCount > 0
              ? `${summary.alertCount} 家客户覆盖低于 ${COVERAGE_ALERT_THRESHOLD}x · 在途 ¥${summary.totalPipelineWan}万`
              : `在途商机合计 ¥${summary.totalPipelineWan}万`
          }
          icon={
            summary.isCoverageAlert ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )
          }
          tone={summary.isCoverageAlert ? 'rose' : 'emerald'}
        />
      </MetricBand>

      {/* 单行筛选工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <FilterPillGroup
            layoutId="ka-tier-pills"
            value={tierFilter}
            onChange={setTierFilter}
            options={['全部', '明星客户', '金牛客户', '潜力客户', '常规客户'].map((t) => ({
              value: t,
              label: t,
            }))}
          />
          {ironEnabled && (
            <button
              type="button"
              onClick={() => setOnlyIron((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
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

        <SearchPillInput
          value={keyword}
          onChange={setKeyword}
          placeholder="搜索客户、行业或负责人"
          widthClass="w-60"
        />
      </FilterToolbar>

      {/* KA 客户年度产出目标主表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[820px] text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap pl-4 pr-2 py-2.5">KA 客户与等级</th>
                <th className="whitespace-nowrap px-2 py-2.5">协同团队</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">年 / Q4 目标</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">已签约 / 缺口</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">必签 / 覆盖倍数</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">达成率</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <TableEmptyState colSpan={7} title="暂无匹配的 KA 客户目标记录" />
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
                      <td className="max-w-[200px] pl-4 pr-2 py-2.5">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <span className="truncate" title={c.name}>
                            {c.name}
                          </span>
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
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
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
                              min={0} step={0.000001}
                              value={annualDraft} disabled={savingId !== null}
                              onChange={(e) => setAnnualDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitInlineEdit(c.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              title="年度目标（万）"
                              className="oa-input h-7 w-24 px-1.5 py-0 text-right font-bold tabular-nums"
                            />
                            <span className="text-slate-300">/</span>
                            <input
                              type="number"
                              min={0} step={0.000001}
                              value={quarterDraft} disabled={savingId !== null}
                              onChange={(e) => setQuarterDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitInlineEdit(c.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              title="Q4 目标（万）"
                              className="oa-input h-7 w-24 px-1.5 py-0 text-right tabular-nums"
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
                      <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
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
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <ProgressBar
                            value={Math.min(100, row.achievePct)}
                            showLabel={false}
                            widthClass="w-10"
                            tone={
                              row.achievePct >= 100
                                ? 'emerald'
                                : row.isLagging
                                ? 'rose'
                                : 'brand'
                            }
                          />
                          <span className="w-11 text-right font-semibold tabular-nums text-slate-700">
                            {row.achievePct.toFixed(1)}%
                          </span>
                          {row.isLagging && (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626] ring-1 ring-rose-200">
                              滞后
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!canManage ? null : isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!validDraft || savingId !== null}
                              onClick={() => commitInlineEdit(c.id)}
                              className="oa-btn-brand h-7 px-2.5 text-[11px] disabled:opacity-60"
                            >
                              <Check className="h-3 w-3" />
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
                          <ActionPill
                            onClick={() => {
                              setEditingId(c.id);
                              setAnnualDraft(String(row.annualTargetWan));
                              setQuarterDraft(String(row.quarterTargetWan));
                            }}
                          >
                            <Edit3 className="h-3 w-3" />
                            调目标
                          </ActionPill>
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
                  <td className="pl-4 pr-2 py-2.5">合计（{rows.length} 家）</td>
                  <td className="px-2 py-2.5 text-[11px] font-normal text-slate-500">
                    铁三角 {summary.ironCount} 家
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
                    ¥{summary.totalTargetWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 })}万
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#0F8A5F]">
                    ¥{summary.totalSignedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 6 })}万
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">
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
                  <td className="pl-2 pr-4 py-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <TableFooter total={rows.length} />
      </DataTableCard>

      <Customer360Drawer customerId={activeCustomerId} onClose={() => setActiveCustomerId(null)} />
    </PageShell>
  );
};
