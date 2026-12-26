import React, { useMemo, useState } from 'react';
import { Award, Check, Edit3, Shield, Target, TrendingUp } from 'lucide-react';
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
import { useOAStore } from '@/store/OAStoreContext';

export const KaClientTargetPage: React.FC = () => {
  const { visibleCustomers, visibleProjects, getVisibleHubRows, updateKaClientTarget, pushToast } = useOAStore();
  const visibleDeliveries = getVisibleHubRows('projectDelivery');
  const visibleSalesContracts = getVisibleHubRows('salesContracts');

  const [tierFilter, setTierFilter] = useState('全部');
  const [onlyIron, setOnlyIron] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [annualDraft, setAnnualDraft] = useState('');
  const [quarterDraft, setQuarterDraft] = useState('');
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);

  const getCustomerActualWan = (c: (typeof visibleCustomers)[number]) => {
    const liveContractWan = visibleSalesContracts
      .filter((sc) => sc.customer === c.name)
      .reduce((s, sc) => s + (sc.amount || 0) / 10000, 0);
    if (liveContractWan > 0) return Number(liveContractWan.toFixed(1));
    return c.revenueHistory?.y2026 ?? Number(((c.totalAmount || 0) / 10000).toFixed(1));
  };

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return visibleCustomers.filter((c) => {
      if (tierFilter !== '全部' && c.tier !== tierFilter) return false;
      if (onlyIron && !c.isIronTriangle) return false;
      if (
        kw &&
        !c.name.toLowerCase().includes(kw) &&
        !c.salesOwner.toLowerCase().includes(kw) &&
        !c.industry1.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleCustomers, tierFilter, onlyIron, keyword]);

  const metrics = useMemo(() => {
    const totalTarget = filtered.reduce((s, c) => s + (c.annualTargetWan || 0), 0);
    const totalActual = filtered.reduce((s, c) => s + getCustomerActualWan(c), 0);
    const totalGap = Math.max(0, totalTarget - totalActual);
    const lagCount = filtered.filter((c) => {
      const t = c.annualTargetWan || 0;
      return t > 0 && (getCustomerActualWan(c) / t) * 100 < 60;
    }).length;
    const pct = totalTarget > 0 ? Math.round((totalActual / totalTarget) * 100) : 0;
    const ironCount = filtered.filter((c) => c.isIronTriangle).length;
    const ironNames = new Set(filtered.filter((c) => c.isIronTriangle).map((c) => c.name));
    const ironProjects = visibleProjects.filter(
      (p) => ironNames.has(p.customerName) && p.operationMode === 'ironTriangle' && p.projectStatus === '跟单中'
    ).length;
    return { totalTarget, totalActual, totalGap, lagCount, pct, ironCount, ironProjects };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, visibleProjects, visibleSalesContracts]);

  const commitInlineEdit = (customerId: string) => {
    const ann = Math.max(0, Number(annualDraft) || 0);
    const qtr = Math.max(0, Number(quarterDraft) || Math.round(ann * 0.3));
    updateKaClientTarget(customerId, ann, qtr);
    setEditingId(null);
    pushToast('目标已保存', 'success');
  };

  return (
    <PageShell>
      {/* 顶部 3 栏 KA 客户产出目标指标带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="年度总目标"
          value={`¥${metrics.totalTarget.toFixed(0)}`}
          unit={`万 · ${filtered.length} 家`}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="2026 实际产出 / 缺口"
          value={`¥${metrics.totalActual.toFixed(1)}`}
          unit={`万 · 缺口 ¥${metrics.totalGap.toFixed(1)}万`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.pct}
        />
        <MetricTile
          label="铁三角 / 滞后预警"
          value={metrics.ironCount}
          unit={`家KA · 滞后预警 ${metrics.lagCount} 家`}
          icon={<Award className="h-3.5 w-3.5" />}
          tone={metrics.lagCount > 0 ? 'rose' : 'amber'}
        />
      </MetricBand>

      {/* 单行筛选控制条 */}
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
        </div>

        <SearchPillInput
          value={keyword}
          onChange={setKeyword}
          placeholder="搜索客户、行业或负责人"
          widthClass="w-56"
        />
      </FilterToolbar>

      {/* KA 客户年度产出目标主表（7 列紧致高密排版，兼容 1366px 及 125%-150% Windows 缩放零裁切） */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap pl-4 pr-2 py-2.5">KA 客户与等级</th>
                <th className="whitespace-nowrap px-2 py-2.5">铁三角团队</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">年 / Q4 目标</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">26实绩 / 缺口</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-right">在途/重点单</th>
                <th className="whitespace-nowrap px-2 py-2.5">达成与预警</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState colSpan={7} title="暂无匹配的 KA 客户目标记录" />
              ) : (
                filtered.map((c) => {
                  const actualWan = getCustomerActualWan(c);
                  const targetWan = c.annualTargetWan || 0;
                  const gapWan = Math.max(0, Number((targetWan - actualWan).toFixed(1)));
                  const pct = targetWan > 0 ? Math.round((actualWan / targetWan) * 100) : 0;
                  const isLagging = targetWan > 0 && pct < 60;
                  const cusActiveProjects = visibleProjects.filter(
                    (p) => p.customerName === c.name && p.projectStatus === '跟单中'
                  );
                  const pipelineWan = cusActiveProjects.reduce((s, p) => s + p.expectedAmount / 10000, 0);
                  const ironPrjCount = cusActiveProjects.filter((p) => p.operationMode === 'ironTriangle').length;
                  const activeDeliveries = visibleDeliveries.filter(
                    (d) => d.customer === c.name && d.status !== '完成'
                  ).length;
                  const isEditing = editingId === c.id;

                  return (
                    <tr
                      key={c.id}
                      onClick={() => !isEditing && setActiveCustomerId(c.id)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[185px] pl-4 pr-2 py-2.5">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <span className="truncate" title={c.name}>{c.name}</span>
                          {c.isIronTriangle && (
                            <IronTriangleBadge
                              compact
                              title={c.ironTriangleAdmissionNote || 'KA 铁三角协同'}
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
                              value={annualDraft}
                              onChange={(e) => setAnnualDraft(e.target.value)}
                              title="年度目标(万)"
                              className="oa-input h-7 w-14 px-1.5 py-0 text-right font-bold tabular-nums"
                            />
                            <span className="text-slate-300">/</span>
                            <input
                              type="number"
                              value={quarterDraft}
                              onChange={(e) => setQuarterDraft(e.target.value)}
                              title="Q4目标(万)"
                              className="oa-input h-7 w-14 px-1.5 py-0 text-right tabular-nums"
                            />
                          </div>
                        ) : (
                          <div>
                            <div className="font-bold text-slate-900">
                              {targetWan > 0 ? `¥${targetWan}万` : '未设'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-400">
                              Q4 {c.quarterTargetWan ? `¥${c.quarterTargetWan}万` : '—'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">
                        <div className="font-bold text-[#0F8A5F]">¥{actualWan.toFixed(1)}万</div>
                        <div className={`mt-0.5 text-[10px] ${gapWan > 0 ? 'text-[#B45309]' : 'text-slate-400'}`}>
                          {gapWan > 0 ? `缺口 ¥${gapWan}万` : '已达标'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                        <div>¥{pipelineWan.toFixed(1)}万</div>
                        <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                          重点{ironPrjCount} · 交付{activeDeliveries}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <ProgressBar
                            value={Math.min(100, pct)}
                            widthClass="w-10"
                            tone={pct >= 100 ? 'emerald' : isLagging ? 'rose' : 'brand'}
                          />
                          {isLagging && (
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
                        {isEditing ? (
                          <button
                            type="button"
                            onClick={() => commitInlineEdit(c.id)}
                            className="oa-btn-brand h-7 px-2.5 text-[11px]"
                          >
                            <Check className="h-3 w-3" />
                            保存
                          </button>
                        ) : (
                          <ActionPill
                            onClick={() => {
                              setEditingId(c.id);
                              setAnnualDraft(String(c.annualTargetWan || 0));
                              setQuarterDraft(String(c.quarterTargetWan || 0));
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
          </table>
        </div>
        <TableFooter total={filtered.length} />
      </DataTableCard>

      <Customer360Drawer customerId={activeCustomerId} onClose={() => setActiveCustomerId(null)} />
    </PageShell>
  );
};
