import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Edit3,
  Plus,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import type { SalesTargetRecord } from '@/types/oa';

export const SalesTargetBoardPage: React.FC = () => {
  const {
    visibleSalesTargets,
    getVisibleHubRows,
    visibleProjects,
    targetRatios,
    upsertSalesTarget,
    pushToast,
  } = useOAStore();

  const [period, setPeriod] = useState<'YEAR' | 'Q4' | 'MONTH'>('YEAR');
  const [deptFilter, setDeptFilter] = useState('全部部门');
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState<SalesTargetRecord | null>(null);
  const [newBrandName, setNewBrandName] = useState('安恒');

  const periodFactor = period === 'YEAR' ? 1 : period === 'Q4' ? targetRatios.q4 / 100 : targetRatios.q4 / 300;
  const salesContracts = getVisibleHubRows('salesContracts');
  const deptOptions = useMemo(
    () => ['全部部门', ...Array.from(new Set(visibleSalesTargets.map((t) => t.dept)))],
    [visibleSalesTargets]
  );

  // 真实同源反推沙盘：目标 vs 真实签约合同实绩 vs 缺口 vs 在途商机覆盖倍数（零虚拟注水）
  const enrichedRows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return visibleSalesTargets
      .filter((t) => {
        if (deptFilter !== '全部部门' && t.dept !== deptFilter) return false;
        if (
          kw &&
          !t.owner.toLowerCase().includes(kw) &&
          !t.dept.toLowerCase().includes(kw) &&
          !t.brandTargets.some((b) => b.brand.toLowerCase().includes(kw))
        ) {
          return false;
        }
        return true;
      })
      .map((t) => {
        const totalTargetWan = Number(((t.productTargetWan + t.renewTargetWan) * periodFactor).toFixed(1));
        const signedWan = Number(
          (
            salesContracts
              .filter((sc) => sc.owner === t.owner)
              .reduce((s, sc) => s + (sc.amount || 0) / 10000, 0) * periodFactor
          ).toFixed(1)
        );
        const gapWan = Number(Math.max(0, totalTargetWan - signedWan).toFixed(1));

        const ownerActiveProjects = visibleProjects.filter(
          (p) => p.salesOwner === t.owner && p.projectStatus === '跟单中'
        );
        const pipelineWan = Number(
          ownerActiveProjects.reduce((s, p) => s + p.expectedAmount / 10000, 0).toFixed(1)
        );
        const mustWinWan = Number(
          ownerActiveProjects
            .filter((p) => p.winStatus === '必签')
            .reduce((s, p) => s + p.expectedAmount / 10000, 0)
            .toFixed(1)
        );
        const coverageRatio = gapWan > 0 ? Number((pipelineWan / gapWan).toFixed(2)) : 3.0;
        const achievePct = totalTargetWan > 0 ? Math.min(150, Math.round((signedWan / totalTargetWan) * 100)) : 0;

        return {
          record: t,
          totalTargetWan,
          signedWan,
          gapWan,
          pipelineWan,
          mustWinWan,
          coverageRatio,
          achievePct,
        };
      });
  }, [visibleSalesTargets, deptFilter, salesContracts, visibleProjects, periodFactor, keyword]);

  const summary = useMemo(() => {
    const totalTarget = enrichedRows.reduce((s, r) => s + r.totalTargetWan, 0);
    const totalSigned = enrichedRows.reduce((s, r) => s + r.signedWan, 0);
    const totalGap = Math.max(0, totalTarget - totalSigned);
    const totalPipeline = enrichedRows.reduce((s, r) => s + r.pipelineWan, 0);
    const overallCov = totalGap > 0 ? Number((totalPipeline / totalGap).toFixed(2)) : 3.0;
    const overallPct = totalTarget > 0 ? Math.round((totalSigned / totalTarget) * 100) : 0;
    return { totalTarget, totalSigned, totalGap, totalPipeline, overallCov, overallPct };
  }, [enrichedRows]);

  const targetCompareOption: EChartsOption = useMemo(() => {
    const names = enrichedRows.map((r) => r.record.owner);
    const maxCov = Math.max(3, ...enrichedRows.map((r) => r.coverageRatio));
    const covAxisMax = Math.ceil((maxCov + 1.2) / 2) * 2;
    return {
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v, name) => (name === '商机覆盖倍数' ? `${v}x` : `¥${v}万`),
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 10, right: 14, top: 28, bottom: 34, containLabel: true },
      xAxis: { type: 'category', data: names, axisLine: { show: false } },
      yAxis: [
        {
          type: 'value',
          axisLabel: { formatter: '{value}万', fontSize: 11, color: OA_CHART_COLORS.muted },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        {
          type: 'value',
          min: 0,
          max: covAxisMax,
          axisLabel: { formatter: '{value}x', fontSize: 10.5, color: OA_CHART_COLORS.muted },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '本期目标',
          type: 'bar',
          barMaxWidth: 22,
          barGap: '18%',
          data: enrichedRows.map((r) => r.totalTargetWan),
          itemStyle: { color: '#DCE6F9', borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '已签实绩',
          type: 'bar',
          barMaxWidth: 22,
          data: enrichedRows.map((r) => r.signedWan),
          itemStyle: { color: vGradient('#0F8A5F', '#2DB887'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '在途商机盘',
          type: 'bar',
          barMaxWidth: 22,
          data: enrichedRows.map((r) => r.pipelineWan),
          itemStyle: { color: vGradient('#2356D8', '#5280F5'), borderRadius: [5, 5, 0, 0] },
          emphasis: { focus: 'series' },
          blur: { itemStyle: { opacity: 0.25 } },
        },
        {
          name: '商机覆盖倍数',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 8,
          data: enrichedRows.map((r) => r.coverageRatio),
          lineStyle: { color: '#D97706', width: 2.3 },
          itemStyle: { color: '#D97706', borderColor: '#FFFFFF', borderWidth: 2 },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            lineStyle: { color: '#DC2626', type: 'dashed', width: 1.1 },
            label: { position: 'insideEndTop', formatter: '1.5x安全线', fontSize: 10, color: '#DC2626' },
            data: [{ yAxis: 1.5 }],
          },
        },
      ],
    };
  }, [enrichedRows]);

  const handleSave = () => {
    if (!editing) return;
    if (!editing.owner.trim()) {
      pushToast('请填写销售人员姓名', 'warning');
      return;
    }
    const strategicSum = editing.brandTargets
      .filter((b) => b.isStrategic)
      .reduce((s, b) => s + (Number(b.targetWan) || 0), 0);
    upsertSalesTarget({ ...editing, strategicTargetWan: strategicSum });
    setEditing(null);
  };

  const openCreateModal = () => {
    setEditing({
      id: `st-${Date.now()}`,
      owner: '',
      dept: '销售一部（政企与制造）',
      leader: '陈志远',
      year: 2026,
      productTargetWan: 600,
      renewTargetWan: 150,
      strategicTargetWan: 480,
      brandTargets: [
        { brand: '华为', targetWan: 260, isStrategic: true },
        { brand: '深信服', targetWan: 240, isStrategic: true },
        { brand: 'IP-guard', targetWan: 150, isStrategic: true },
        { brand: '长亭', targetWan: 100, isStrategic: false },
      ],
    });
  };

  return (
    <PageShell>
      {/* 顶部 4 栏目标反推缺口与商机覆盖倍数沙盘 */}
      <MetricBand cols={4}>
        <MetricTile
          label={period === 'YEAR' ? '2026 年度总目标' : period === 'Q4' ? 'Q4 冲刺目标' : '本月拆解目标'}
          value={`¥${summary.totalTarget.toFixed(0)}`}
          unit={`万 · 含新签与续费`}
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="已签合同实绩"
          value={`¥${summary.totalSigned.toFixed(0)}`}
          unit={`万 · 达成 ${summary.overallPct}%`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={summary.overallPct}
        />
        <MetricTile
          label="反推业绩缺口"
          value={`¥${summary.totalGap.toFixed(0)}`}
          unit="万待补齐"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone={summary.totalGap > 0 ? 'amber' : 'emerald'}
        />
        <MetricTile
          label="在途商机缺口覆盖倍数"
          value={`${summary.overallCov}x`}
          unit={summary.overallCov < 1.5 ? '低于 1.5x 警戒线！' : '商机池储备健康'}
          icon={summary.overallCov < 1.5 ? <AlertTriangle className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          tone={summary.overallCov < 1.5 ? 'rose' : 'emerald'}
        />
      </MetricBand>

      {/* 单行筛选与编辑工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          layoutId="sales-target-period"
          value={period}
          onChange={(v) => setPeriod(v as typeof period)}
          options={[
            { value: 'YEAR', label: '2026 全年反推' },
            { value: 'Q4', label: `Q4 季度 (${targetRatios.q4}%)` },
            { value: 'MONTH', label: '月度冲刺拆解' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {deptOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索销售姓名、部门或产品线..."
            widthClass="w-52"
          />
          <button type="button" onClick={openCreateModal} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新增销售目标
          </button>
        </div>
      </FilterToolbar>

      {/* 销售目标与在途商机覆盖倒推组合图 */}
      {enrichedRows.length > 0 && (
        <div className="px-4 pt-3 lg:px-6">
          <SurfaceCard
            title="个人目标 · 已签实绩 · 在途商机与 1.5x 覆盖安全线对照"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
          >
            <EChart option={targetCompareOption} height={224} />
          </SurfaceCard>
        </div>
      )}

      {/* 销售目标与产品线拆解主表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[840px] text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap pl-4 pr-2 py-2.5">销售人员 / 部门</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">本期总目标</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">已签实绩</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">业绩缺口</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">商机 / 覆盖倍</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">战略与产品线拆解</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">达成进度</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {enrichedRows.length === 0 ? (
                <TableEmptyState colSpan={8} title="暂无匹配的销售业绩目标记录" />
              ) : (
                enrichedRows.map(({ record, totalTargetWan, signedWan, gapWan, pipelineWan, coverageRatio, achievePct }) => (
                  <tr key={record.id} className="oa-row">
                    <td className="whitespace-nowrap pl-5 pr-3 py-3">
                      <AvatarChip name={record.owner} showName size="sm" />
                      <div className="mt-0.5 text-[10.5px] text-slate-400">{record.dept}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">
                      ¥{totalTargetWan.toFixed(0)}万
                      <div className="text-[10px] font-normal text-slate-400">
                        新签 {Math.round(record.productTargetWan * periodFactor)} / 续费 {Math.round(record.renewTargetWan * periodFactor)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-[#0F8A5F]">
                      ¥{signedWan.toFixed(1)}万
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">
                      <span className={gapWan > 0 ? 'text-[#D97706]' : 'text-[#0F8A5F]'}>
                        {gapWan > 0 ? `-¥${gapWan.toFixed(1)}万` : '已超额'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      <div className="font-semibold text-slate-800">¥{pipelineWan.toFixed(0)}万</div>
                      <span
                        className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          coverageRatio < 1.5
                            ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                            : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                        }`}
                      >
                        覆盖 {coverageRatio}x
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {record.brandTargets.map((bt) => (
                          <span
                            key={bt.brand}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] tabular-nums ring-1 ring-inset ${
                              bt.isStrategic
                                ? 'bg-white font-semibold text-[#1D46B8] ring-[#C7D8FE]'
                                : 'bg-[#F8FAFC] text-slate-600 ring-[#E2E8F0]'
                            }`}
                          >
                            <VendorLogo brand={bt.brand} size="xs" />
                            <span>{bt.brand}</span>
                            <span className="font-mono">{Math.round(bt.targetWan * periodFactor)}万</span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <ProgressBar
                        value={achievePct}
                        widthClass="w-16"
                        tone={achievePct >= 100 ? 'emerald' : achievePct >= 75 ? 'brand' : 'amber'}
                      />
                    </td>
                    <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                      <ActionPill onClick={() => setEditing({ ...record, brandTargets: record.brandTargets.map((b) => ({ ...b })) })}>
                        <Edit3 className="h-3 w-3" />
                        拆解编辑
                      </ActionPill>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter total={enrichedRows.length} />
      </DataTableCard>

      {/* 产品线目标拆解编辑弹窗 */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing?.owner ? `编辑业绩目标与产品线拆解 · ${editing.owner}` : '新增销售业绩目标'}
        subtitle="年度新签/续费/战略及分品牌目标实时生效"
        maxWidthClass="max-w-xl"
        footer={
          <button type="button" onClick={handleSave} className="oa-btn-brand text-xs">
            保存目标配置
          </button>
        }
      >
        {editing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium text-slate-700">销售姓名</label>
                <input
                  value={editing.owner}
                  onChange={(e) => setEditing({ ...editing, owner: e.target.value })}
                  className="oa-input"
                  placeholder="例如：陈志远"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">所属部门</label>
                <input
                  value={editing.dept}
                  onChange={(e) => setEditing({ ...editing, dept: e.target.value })}
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">年度新签产品目标（万）</label>
                <input
                  type="number"
                  value={editing.productTargetWan}
                  onChange={(e) => setEditing({ ...editing, productTargetWan: Number(e.target.value) || 0 })}
                  className="oa-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">年度续费目标（万）</label>
                <input
                  type="number"
                  value={editing.renewTargetWan}
                  onChange={(e) => setEditing({ ...editing, renewTargetWan: Number(e.target.value) || 0 })}
                  className="oa-input tabular-nums"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                <span>产品线目标拆解子表（万元 · 战略线自动汇总）</span>
                <span className="font-mono text-[#2356D8]">
                  合计 {editing.brandTargets.reduce((s, b) => s + b.targetWan, 0)} 万 · 战略线{' '}
                  {editing.brandTargets.filter((b) => b.isStrategic).reduce((s, b) => s + b.targetWan, 0)} 万
                </span>
              </div>
              <div className="space-y-2">
                {editing.brandTargets.map((bt, idx) => (
                  <div key={`${bt.brand}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-[#E2E8F0]">
                    <div className="flex items-center gap-2">
                      <StatusBadge value={bt.brand} />
                      <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-500">
                        <input
                          type="checkbox"
                          checked={bt.isStrategic}
                          onChange={(e) => {
                            const next = [...editing.brandTargets];
                            next[idx] = { ...next[idx], isStrategic: e.target.checked };
                            setEditing({ ...editing, brandTargets: next });
                          }}
                        />
                        战略线
                      </label>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        value={bt.targetWan}
                        onChange={(e) => {
                          const next = [...editing.brandTargets];
                          next[idx] = { ...next[idx], targetWan: Number(e.target.value) || 0 };
                          setEditing({ ...editing, brandTargets: next });
                        }}
                        className="oa-input h-7 w-24 py-0 text-right tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            brandTargets: editing.brandTargets.filter((_, i) => i !== idx),
                          })
                        }
                        className="rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                        title="移除该品牌行"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2.5 flex items-center gap-2 border-t border-[#E2E8F0] pt-2.5">
                <select
                  value={newBrandName}
                  onChange={(e) => setNewBrandName(e.target.value)}
                  className="oa-input h-7 flex-1 py-0 text-xs"
                >
                  {['华为', '深信服', 'IP-guard', '长亭', '安恒', '天融信', '青藤云', '腾讯云', '文亭', '山石网科'].map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (editing.brandTargets.some((b) => b.brand === newBrandName)) {
                      pushToast(`品牌「${newBrandName}」已在拆解表中`, 'warning');
                      return;
                    }
                    setEditing({
                      ...editing,
                      brandTargets: [...editing.brandTargets, { brand: newBrandName, targetWan: 100, isStrategic: false }],
                    });
                  }}
                  className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                >
                  + 添加品牌行
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </PageShell>
  );
};
