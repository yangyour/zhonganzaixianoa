import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import { AlertTriangle, BarChart3, CheckCircle2, Edit3, FileSignature, Lock, Plus, ShieldCheck } from 'lucide-react';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { KpiCard } from '@/components/common/KpiCard';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Modal } from '@/components/common/Modal';
import { Drawer } from '@/components/common/Drawer';
import { ProjectFormDrawer } from '@/components/forms/ProjectFormDrawer';
import {
  AvatarChip,
  FilterPillGroup,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  AmountCell,
  SortableTh,
  TableEmptyState,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import type { ProjectRecord } from '@/types/oa';

const PROJECT_STAGES: ProjectRecord['stage'][] = [
  '线索挖掘',
  '需求挖掘',
  '方案评估',
  '标书评审',
  '商务谈判',
  '合同签约',
  '赢单交付',
];

const RISK_OPTIONS: ProjectRecord['riskType'][] = ['无风险', '客情风险', '商务风险', '技术风险'];

export const SalesProjectBoardPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    projects,
    updateProject,
    updateProjectStrategy,
    advanceProjectStage,
    isProjectPriceApproved,
    openStartWorkflow,
  } = useOAStore();
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  const [brandFilter, setBrandFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<ProjectRecord | null>(null);
  const [planDraft, setPlanDraft] = useState('');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [detailStrategy, setDetailStrategy] = useState('');
  const [gateAlert, setGateAlert] = useState<string | null>(null);
  const [sortState, setSortState] = useState<SortState | null>(null);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
  }, [searchParams]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  const activePriceApproved = activeProject ? isProjectPriceApproved(activeProject.id) : false;

  const launchProjectWorkflow = (project: ProjectRecord, code: 'wf_price_approval' | 'wf_sales_contract') => {
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === code) || WORKFLOW_TEMPLATES[0];
    setActiveProjectId(null);
    setGateAlert(null);
    openStartWorkflow(tpl, {
      title: `${project.name}${code === 'wf_price_approval' ? '特价审批' : '销售合同'}`,
      customerName: project.customerName,
      amount: project.expectedAmount,
      linkedProjectId: project.id,
      remark: project.strategyPlan || '',
    });
  };

  const filtered = useMemo(() => {
    const base = projects.filter((p) => {
      if (brandFilter && p.brand !== brandFilter) return false;
      if (keyword && !p.name.toLowerCase().includes(keyword.toLowerCase()) && !p.customerName.toLowerCase().includes(keyword.toLowerCase())) {
        return false;
      }
      return true;
    });
    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) => {
      if (key === 'expectedAmount') {
        return dir === 'asc' ? a.expectedAmount - b.expectedAmount : b.expectedAmount - a.expectedAmount;
      }
      return dir === 'asc'
        ? String(a[key as keyof ProjectRecord] ?? '').localeCompare(String(b[key as keyof ProjectRecord] ?? ''), 'zh-CN')
        : String(b[key as keyof ProjectRecord] ?? '').localeCompare(String(a[key as keyof ProjectRecord] ?? ''), 'zh-CN');
    });
  }, [projects, keyword, brandFilter, sortState]);

  const groups: { title: '必签' | '可控' | '参与'; label: string; weight: number; topBorder: string }[] = [
    { title: '必签', label: '必签项目', weight: 0.9, topBorder: 'border-t-2 border-t-[#0F8A5F]' },
    { title: '可控', label: '可控项目', weight: 0.6, topBorder: 'border-t-2 border-t-[#2356D8]' },
    { title: '参与', label: '参与项目', weight: 0.3, topBorder: 'border-t-2 border-t-[#D97706]' },
  ];

  const totalWeighted = useMemo(() => {
    return projects.reduce((sum, p) => {
      const w = p.winStatus === '必签' ? 0.9 : p.winStatus === '可控' ? 0.6 : 0.3;
      return sum + p.expectedAmount * w;
    }, 0);
  }, [projects]);

  const rhythmOption: EChartsOption = useMemo(() => {
    const mustSign = [420, 560, 793, 380, 290, 210];
    const control = [180, 240, 310, 508, 340, 280];
    const join = [90, 120, 140, 210, 180, 278];
    const totals = mustSign.map((v, i) => v + control[i] + join[i]);

    return {
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex ?? 0;
          const rawTotal = totals[idx] ?? 0;
          const weighted = Math.round(
            (mustSign[idx] ?? 0) * 0.9 + (control[idx] ?? 0) * 0.6 + (join[idx] ?? 0) * 0.3
          );
          return `<div style="space-y:2px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
              <span style="color:#64748B;">月度商机总盘</span>
              <span style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">¥${rawTotal.toLocaleString('zh-CN')}万</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:3px;">
              <span style="color:#64748B;">加权预估签约</span>
              <span style="font-weight:700;color:#2356D8;font-variant-numeric:tabular-nums;">¥${weighted.toLocaleString('zh-CN')}万</span>
            </div>
          </div>`;
        },
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 8, right: 16, top: 24, bottom: 30, containLabel: true },
      xAxis: { type: 'category', data: ['10月', '11月', '12月', '1月', '2月', '3月'], axisLine: { show: false } },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: '{value}万', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '必签',
          type: 'bar',
          stack: 'q',
          barMaxWidth: 26,
          data: mustSign,
          itemStyle: {
            color: vGradient('#0F8A5F', '#2DB887'),
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
            borderRadius: [0, 0, 3, 3],
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '可控',
          type: 'bar',
          stack: 'q',
          barMaxWidth: 26,
          data: control,
          itemStyle: {
            color: vGradient('#2356D8', '#5280F5'),
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
          },
          emphasis: { focus: 'series' },
        },
        {
          name: '参与',
          type: 'bar',
          stack: 'q',
          barMaxWidth: 26,
          data: join,
          itemStyle: {
            color: '#CBD5E1',
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
            borderRadius: [5, 5, 0, 0],
          },
          label: {
            show: true,
            position: 'top',
            distance: 5,
            formatter: (params: { dataIndex: number }) => `${totals[params.dataIndex]}万`,
            color: '#475569',
            fontSize: 10.5,
            fontWeight: 600,
          },
          emphasis: { focus: 'series' },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            label: {
              position: 'insideEndTop',
              formatter: '月目标 1,000万',
              color: '#1D46B8',
              backgroundColor: '#EEF3FF',
              borderColor: '#C7D8FE',
              borderWidth: 1,
              borderRadius: 99,
              padding: [2, 7],
              fontSize: 10,
              fontWeight: 600,
            },
            lineStyle: { color: '#94A3B8', type: 'dashed', width: 1 },
            data: [{ yAxis: 1000 }],
          },
        },
      ],
    };
  }, []);

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <FilterPillGroup
          layoutId="proj-brand-filter"
          value={brandFilter || '全部'}
          onChange={(v) => setBrandFilter(v === '全部' ? '' : v)}
          options={['全部', '华为', '深信服', 'IPG', '文亭'].map((b) => ({ value: b, label: b }))}
        />

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={(val) => {
              setKeyword(val);
              if (searchParams.has('q')) setSearchParams({}, { replace: true });
            }}
            placeholder="搜索项目或客户"
            widthClass="w-52"
          />
          <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建项目
          </button>
        </div>
      </FilterToolbar>

      <div className="px-6 pt-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="grid grid-cols-2 gap-3.5 lg:col-span-5">
            <KpiCard label="季度目标" value="2,000" unit="万" subLabel="全年 6,200 万" accent="blue" sparkline={[1200, 1450, 1620, 1780, 1900, 2000]} />
            <KpiCard label="预估加权" value={Math.round(totalWeighted / 10000).toLocaleString()} unit="万" trend="覆盖 116%" accent="emerald" sparkline={[1420, 1680, 1850, 2040, 2190, Math.round(totalWeighted / 10000)]} />
            <KpiCard
              label="重点项目"
              value={projects.length}
              unit="个"
              subLabel={`必签 ${projects.filter((p) => p.winStatus === '必签').length} 个`}
              accent="violet"
            />
            <KpiCard
              label="商机总额"
              value={Math.round(projects.reduce((s, p) => s + p.expectedAmount, 0) / 10000).toLocaleString()}
              unit="万"
              subLabel="自产占比 80%"
              accent="amber"
            />
          </div>
          <SurfaceCard
            title="季度签约节奏"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className="lg:col-span-7"
          >
            <EChart option={rhythmOption} height={192} />
          </SurfaceCard>
        </div>
      </div>

      {/* 必签 / 可控 / 参与 分组表 */}
      <div className="space-y-4 p-6 pt-4">
        {groups.map((grp) => {
          const list = filtered.filter((p) => p.winStatus === grp.title);
          const grpSum = list.reduce((s, p) => s + p.expectedAmount, 0);
          return (
            <div key={grp.title} className={`overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-card ${grp.topBorder}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC]/80 px-5 py-3">
                <div className="flex items-center gap-2">
                  <StatusBadge value={grp.title} />
                  <span className="text-[13.5px] font-semibold text-slate-900">{grp.label}</span>
                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
                    {list.length}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs tabular-nums text-slate-500">
                  <span>小计 <strong className="text-slate-900">¥{(grpSum / 10000).toFixed(1)}万</strong></span>
                  <span className="h-3 w-px bg-slate-200" />
                  <span>加权 <strong className="text-[#2356D8]">¥{((grpSum * grp.weight) / 10000).toFixed(1)}万</strong></span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="oa-table min-w-[900px] text-xs">
                  <thead>
                    <tr>
                      <th className="px-5 py-2.5">项目与客户</th>
                      <th className="whitespace-nowrap px-3 py-2.5">品牌</th>
                      <th className="whitespace-nowrap px-3 py-2.5">阶段</th>
                      <th className="whitespace-nowrap px-3 py-2.5">风险</th>
                      <SortableTh
                        label="预签金额"
                        sortKey="expectedAmount"
                        sortState={sortState}
                        onSort={(k) => setSortState((p) => cycleSort(p, k))}
                        align="right"
                        className="px-3"
                      />
                      <SortableTh
                        label="预签日期"
                        sortKey="expectedSignDate"
                        sortState={sortState}
                        onSort={(k) => setSortState((p) => cycleSort(p, k))}
                        className="px-3"
                      />
                      <th className="whitespace-nowrap px-3 py-2.5">负责人</th>
                      <th className="px-5 py-2.5">策略计划</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.length === 0 ? (
                      <TableEmptyState colSpan={8} title="该分组暂无匹配项目" />
                    ) : (
                      list.map((p) => {
                        const stageStep = PROJECT_STAGES.indexOf(p.stage) + 1;
                        const priceOk = isProjectPriceApproved(p.id);
                        return (
                          <tr
                            key={p.id}
                            onClick={() => {
                              setActiveProjectId(p.id);
                              setDetailStrategy(p.strategyPlan || '');
                              setGateAlert(null);
                            }}
                            className="oa-row group cursor-pointer"
                          >
                            <td className="max-w-[260px] px-5 py-3">
                              <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">{p.name}</div>
                              <div className="truncate text-[11px] text-slate-400">{p.customerName}</div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={p.brand} /></td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <div className="flex flex-col gap-1">
                                <span className="inline-flex items-center gap-1.5 text-slate-700">
                                  {stageStep > 0 && (
                                    <span className="rounded bg-[#F1F5F9] px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                                      {stageStep}/{PROJECT_STAGES.length}
                                    </span>
                                  )}
                                  <span>{p.stage}</span>
                                </span>
                                {stageStep >= 3 && (
                                  <span
                                    className={`inline-flex w-fit items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                      priceOk
                                        ? 'bg-emerald-50 text-[#0F8A5F]'
                                        : 'bg-amber-50 text-[#B45309]'
                                    }`}
                                  >
                                    {priceOk ? <CheckCircle2 className="h-2.5 w-2.5" /> : <Lock className="h-2.5 w-2.5" />}
                                    {priceOk ? '价格已过审' : '待价格审批'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={p.riskType} /></td>
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              <AmountCell value={Number((p.expectedAmount / 10000).toFixed(1))} unit="万" decimals={1} />
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 tabular-nums text-slate-400">
                              {p.expectedSignDate}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <AvatarChip name={p.salesOwner} showName />
                            </td>
                            <td
                              className="max-w-[260px] px-5 py-3"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="line-clamp-2 text-[11px] text-slate-500">
                                  {p.strategyPlan || '-'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPlan(p);
                                    setPlanDraft(p.strategyPlan || '');
                                  }}
                                  className="shrink-0 rounded-md p-1 text-slate-400 opacity-60 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] group-hover:opacity-100"
                                  title="编辑策略"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {list.length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan={4} className="px-5 py-2.5 text-slate-500">
                          {grp.label}合计（{list.length} 个 · 权重 {Math.round(grp.weight * 100)}%）
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <AmountCell value={Number((grpSum / 10000).toFixed(1))} unit="万" decimals={1} />
                        </td>
                        <td colSpan={3} className="px-3 py-2.5 text-slate-500">
                          加权预估{' '}
                          <AmountCell
                            value={Number(((grpSum * grp.weight) / 10000).toFixed(1))}
                            unit="万"
                            decimals={1}
                            tone="brand"
                            className="ml-1"
                          />
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          );
        })}
      </div>

      {/* 项目详情与实时阶段门禁抽屉 */}
      <Drawer
        open={Boolean(activeProject)}
        onClose={() => {
          setActiveProjectId(null);
          setGateAlert(null);
        }}
        title={activeProject?.name || ''}
        subtitle={activeProject ? `${activeProject.code} · ${activeProject.customerName}` : ''}
        widthClass="max-w-xl"
        footer={
          activeProject ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {!activePriceApproved ? (
                  <button
                    type="button"
                    onClick={() => launchProjectWorkflow(activeProject, 'wf_price_approval')}
                    className="oa-btn-subtle text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    发起价格审批
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => launchProjectWorkflow(activeProject, 'wf_sales_contract')}
                    className="oa-btn-subtle text-xs"
                  >
                    <FileSignature className="h-3.5 w-3.5" />
                    发起销售合同
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  updateProjectStrategy(activeProject.id, detailStrategy);
                  setGateAlert(null);
                }}
                className="oa-btn-brand text-xs"
              >
                保存策略
              </button>
            </div>
          ) : null
        }
      >
        {activeProject && (
          <div className="space-y-5 text-xs">
            {/* 价格门禁状态横幅 */}
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                activePriceApproved
                  ? 'border-emerald-200 bg-emerald-50/70 text-[#0F8A5F]'
                  : 'border-amber-200 bg-amber-50/70 text-[#92400E]'
              }`}
            >
              <div className="flex items-center gap-2">
                {activePriceApproved ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span className="font-medium">
                  {activePriceApproved
                    ? '价格审批门禁已通过，允许推进至「合同签约」与「赢单交付」'
                    : '七步法门禁：推进至「合同签约」前须先通过「项目价格审批」'}
                </span>
              </div>
              {!activePriceApproved && (
                <button
                  type="button"
                  onClick={() => launchProjectWorkflow(activeProject, 'wf_price_approval')}
                  className="shrink-0 rounded-full bg-[#D97706] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#B45309]"
                >
                  去发起审批
                </button>
              )}
            </div>

            {gateAlert && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-[#BE123C]">
                {gateAlert}
              </div>
            )}

            {/* 实时切换赢单状态：立即刷新分组与加权业绩 */}
            <div>
              <div className="mb-2 font-medium text-slate-500">赢单状态</div>
              <div className="grid grid-cols-3 gap-2">
                {(['必签', '可控', '参与'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => updateProject(activeProject.id, { winStatus: st })}
                    className={`rounded-lg border py-2 text-xs font-medium transition ${
                      activeProject.winStatus === st
                        ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                        : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#C7D8FE] hover:text-[#2356D8]'
                    }`}
                  >
                    {st}（{st === '必签' ? '90%' : st === '可控' ? '60%' : '30%'}）
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5 border-y border-[#EDF2F7] py-4">
              <div>
                <label className="mb-1.5 block text-slate-500">项目阶段（含门禁校验）</label>
                <select
                  value={activeProject.stage}
                  onChange={(e) => {
                    const nextStage = e.target.value as ProjectRecord['stage'];
                    const res = advanceProjectStage(activeProject.id, nextStage);
                    if (!res.ok) {
                      setGateAlert(res.message || '阶段推进未满足前置门禁条件');
                    } else {
                      setGateAlert(null);
                    }
                  }}
                  className="oa-input h-8 py-1 text-xs"
                >
                  {PROJECT_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                      {(s === '合同签约' || s === '赢单交付') && !activePriceApproved ? '（需价格审批）' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-slate-500">风险评估</label>
                <select
                  value={activeProject.riskType}
                  onChange={(e) =>
                    updateProject(activeProject.id, { riskType: e.target.value as ProjectRecord['riskType'] })
                  }
                  className="oa-input h-8 py-1 text-xs"
                >
                  {RISK_OPTIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="text-slate-400">预签金额</div>
                <div className="mt-1 text-sm font-bold tabular-nums text-[#2356D8]">
                  ¥{activeProject.expectedAmount.toLocaleString('zh-CN')}
                </div>
              </div>
              <div>
                <div className="text-slate-400">销售 / 售前</div>
                <div className="mt-1 font-medium text-slate-800">
                  {activeProject.salesOwner} / {activeProject.preSalesOwner}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">推进策略</label>
              <textarea
                rows={4}
                value={detailStrategy}
                onChange={(e) => setDetailStrategy(e.target.value)}
                placeholder="填写下一步推进策略（进入方案评估及后续阶段必填）..."
                className="oa-input"
              />
            </div>
          </div>
        )}
      </Drawer>

      <ProjectFormDrawer open={createOpen} onClose={() => setCreateOpen(false)} />

      <Modal
        open={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title="策略计划"
        subtitle={editingPlan?.name}
        footer={
          <button
            type="button"
            onClick={() => {
              if (editingPlan) {
                updateProjectStrategy(editingPlan.id, planDraft);
                setEditingPlan(null);
              }
            }}
            className="oa-btn-brand text-xs"
          >
            保存
          </button>
        }
      >
        <textarea
          rows={4}
          value={planDraft}
          onChange={(e) => setPlanDraft(e.target.value)}
          placeholder="填写下一步推进策略..."
          className="oa-input"
        />
      </Modal>
    </PageShell>
  );
};
