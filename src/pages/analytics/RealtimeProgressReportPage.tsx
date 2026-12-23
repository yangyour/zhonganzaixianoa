import React, { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Pause,
  Play,
  Printer,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  EChart,
  OA_CHART_COLORS,
  createDonutOption,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer } from '@/components/common/Drawer';
import {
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
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';
import { exportSafeCsv } from '@/utils/exportCsv';
import { maskAmount } from '@/components/common/PermissionGuard';

interface ProgressRow {
  id: string;
  sourceType: 'project' | 'delivery' | 'contract' | 'channel';
  sourceId: string;
  code: string;
  title: string;
  category: '销售商机' | '项目交付' | '合同回款' | '渠道合作';
  department: string;
  owner: string;
  stage: string;
  progress: number;
  amount: number;
  health: '正常推进' | '临期关注' | '风险预警' | '已完成';
  dueDate: string;
  updatedAt: string;
  milestoneNote: string;
}

const MILESTONE_STEPS = ['立项启动', '方案/备货', '执行推进', '复核验收', '回款闭环'];

function computeDueBadge(dueDate: string, done: boolean): { text: string; cls: string } {
  if (done) return { text: '已闭环', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80' };
  const today = new Date(getTodayStr());
  const due = new Date(dueDate);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (Number.isNaN(diffDays)) return { text: dueDate, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
  if (diffDays < 0) return { text: `逾期 ${Math.abs(diffDays)} 天`, cls: 'bg-rose-50 text-[#DC2626] ring-rose-200/80' };
  if (diffDays <= 7) return { text: `剩 ${diffDays} 天`, cls: 'bg-amber-50 text-[#B45309] ring-amber-200/80' };
  return { text: dueDate, cls: 'bg-[#F8FAFC] text-slate-500 ring-[#E2E8F0]' };
}

export const RealtimeProgressReportPage: React.FC = () => {
  const { projects, channels, hubData, advanceRealtimeProgress, hasPermission, pushToast } = useOAStore();
  const canUnmaskAmount = hasPermission('field:unmaskAmount');
  const canExport = hasPermission('data:export');

  const [categoryTab, setCategoryTab] = useState<'全部' | ProgressRow['category']>('全部');
  const [healthFilter, setHealthFilter] = useState<'全部' | ProgressRow['health']>('全部');
  const [deptFilter, setDeptFilter] = useState<string>('全部');
  const [keyword, setKeyword] = useState('');
  const debouncedKw = useDebouncedValue(keyword, 180);
  const [liveMode, setLiveMode] = useState(true);
  const [lastSynced, setLastSynced] = useState(() => getNowDateTimeStr());
  const [activeRowId, setActiveRowId] = useState<string | null>(null);

  useEffect(() => {
    if (!liveMode) return;
    const timer = window.setInterval(() => {
      setLastSynced(getNowDateTimeStr());
    }, 5000);
    return () => window.clearInterval(timer);
  }, [liveMode]);

  const rows: ProgressRow[] = useMemo(() => {
    const todayMs = new Date(getTodayStr()).getTime();
    const projectRows: ProgressRow[] = projects.slice(0, 8).map((p, idx) => {
      const stageMap: Record<string, number> = {
        线索挖掘: 15,
        需求挖掘: 30,
        方案评估: 48,
        标书评审: 62,
        商务谈判: 76,
        合同签约: 90,
        赢单交付: 100,
      };
      const pct = stageMap[p.stage] ?? 50;
      const health: ProgressRow['health'] =
        pct >= 100
          ? '已完成'
          : p.riskType !== '无风险' || (p.stagnantDays || 0) > 15
          ? '风险预警'
          : (p.stagnantDays || 0) > 7
          ? '临期关注'
          : '正常推进';
      return {
        id: `rp-prj-${p.id}`,
        sourceType: 'project',
        sourceId: p.id,
        code: p.code,
        title: p.name,
        category: '销售商机',
        department: idx % 2 === 0 ? '大客户销售部' : '销售一部',
        owner: p.salesOwner,
        stage: p.stage,
        progress: pct,
        amount: p.expectedAmount,
        health,
        dueDate: p.expectedSignDate,
        updatedAt: lastSynced.slice(11),
        milestoneNote: p.strategyPlan || '按七步法推进方案评审与报价确认。',
      };
    });

    const deliveryRows: ProgressRow[] = (hubData.projectDelivery || []).map((d) => {
      const pct = d.progress ?? 0;
      const done = d.status === '完成' || pct >= 100;
      const checked = (d.deliveryChecks || []).filter(Boolean).length;
      const dueDiff = Math.round((new Date(d.date).getTime() - todayMs) / (1000 * 60 * 60 * 24));
      const health: ProgressRow['health'] = done
        ? '已完成'
        : dueDiff < 0
        ? '风险预警'
        : dueDiff <= 7 || checked < 3
        ? '临期关注'
        : '正常推进';
      return {
        id: `rp-del-${d.id}`,
        sourceType: 'delivery',
        sourceId: d.id,
        code: d.code,
        title: d.title,
        category: '项目交付',
        department: '交付实施部',
        owner: d.owner,
        stage: `${d.status}（验收件 ${checked}/4）`,
        progress: done ? 100 : pct,
        amount: d.amount || 0,
        health,
        dueDate: d.date,
        updatedAt: lastSynced.slice(11),
        milestoneNote: d.extra || '按交付验收清单推进现场实施与终验签收。',
      };
    });

    const contractRows: ProgressRow[] = (hubData.salesContracts || []).map((sc) => {
      const total = sc.amount || 0;
      const received = sc.receivedAmount ?? Math.round((total * (sc.progress || 0)) / 100);
      const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : sc.progress ?? 0;
      const done = sc.status === '已完成' || pct >= 100;
      const dueDiff = Math.round((new Date(sc.date).getTime() - todayMs) / (1000 * 60 * 60 * 24));
      const health: ProgressRow['health'] = done
        ? '已完成'
        : dueDiff < 0 || sc.extra?.includes('逾期')
        ? '风险预警'
        : dueDiff <= 7 || sc.subGroup?.includes('预警')
        ? '临期关注'
        : '正常推进';
      return {
        id: `rp-con-${sc.id}`,
        sourceType: 'contract',
        sourceId: sc.id,
        code: sc.code,
        title: `${sc.title}（回款追踪）`,
        category: '合同回款',
        department: '商务与财务中心',
        owner: sc.owner,
        stage: done ? '全额核销' : `已收 ¥${(received / 10000).toFixed(1)}万`,
        progress: pct,
        amount: total,
        health,
        dueDate: sc.date,
        updatedAt: lastSynced.slice(11),
        milestoneNote: sc.extra || `合同总额 ¥${total.toLocaleString('zh-CN')}，尚待核销 ¥${Math.max(0, total - received).toLocaleString('zh-CN')}。`,
      };
    });

    const channelRows: ProgressRow[] = channels.slice(0, 4).map((ch) => {
      const pct = Math.min(100, Math.round((ch.actualAmount / Math.max(1, ch.annualTarget)) * 100));
      return {
        id: `rp-ch-${ch.id}`,
        sourceType: 'channel',
        sourceId: ch.id,
        code: ch.code,
        title: `${ch.name} 年度签约进度`,
        category: '渠道合作',
        department: ch.region,
        owner: ch.owner,
        stage: `${ch.tier} · ${ch.status}`,
        progress: pct,
        amount: ch.actualAmount * 10000,
        health: pct >= 100 ? '已完成' : ch.overdueFollowDays > 14 ? '风险预警' : '正常推进',
        dueDate: '2026-12-31',
        updatedAt: lastSynced.slice(11),
        milestoneNote: `已覆盖 ${ch.activeCustomers} 家终端客户，返点档位 ${ch.rebateRate}。`,
      };
    });

    return [...projectRows, ...deliveryRows, ...contractRows, ...channelRows];
  }, [projects, hubData.projectDelivery, hubData.salesContracts, channels, lastSynced]);

  const activeRow = useMemo(
    () => rows.find((r) => r.id === activeRowId) || null,
    [rows, activeRowId]
  );

  const filteredRows = useMemo(() => {
    const kw = debouncedKw.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryTab !== '全部' && r.category !== categoryTab) return false;
      if (healthFilter !== '全部' && r.health !== healthFilter) return false;
      if (deptFilter !== '全部' && r.department !== deptFilter) return false;
      if (
        kw &&
        !r.title.toLowerCase().includes(kw) &&
        !r.code.toLowerCase().includes(kw) &&
        !r.owner.toLowerCase().includes(kw) &&
        !r.department.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, categoryTab, healthFilter, deptFilter, debouncedKw]);

  const stats = useMemo(() => {
    const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length) : 0;
    const riskCount = rows.filter((r) => r.health === '风险预警').length;
    const warnCount = rows.filter((r) => r.health === '临期关注').length;
    const doneCount = rows.filter((r) => r.health === '已完成').length;
    return { avg, riskCount, warnCount, doneCount };
  }, [rows]);

  const deptBarOption: EChartsOption = useMemo(() => {
    const depts = ['大客户销售部', '销售一部', '交付实施部', '商务与财务中心', '华南大区', '华东大区'];
    const values = depts.map((d) => {
      const subset = rows.filter((r) => r.department === d);
      if (!subset.length) return 76;
      return Math.round(subset.reduce((s, r) => s + r.progress, 0) / subset.length);
    });
    return {
      tooltip: createRichAxisTooltip({ unit: '%', pointerType: 'shadow' }),
      grid: { left: 8, right: 16, top: 24, bottom: 16, containLabel: true },
      xAxis: { type: 'category', data: depts },
      yAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
      series: [
        {
          name: '平均完成进度',
          type: 'bar',
          barMaxWidth: 28,
          cursor: 'pointer',
          data: values.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: [6, 6, 0, 0],
              color:
                deptFilter === '全部' || deptFilter === depts[i]
                  ? vGradient('#2356D8', '#5280F5')
                  : '#CBD5E1',
            },
          })),
          label: { show: true, position: 'top', formatter: '{c}%', fontSize: 11, fontWeight: 700, color: '#1D46B8' },
        },
      ],
    };
  }, [rows, deptFilter]);

  const healthDonutOption: EChartsOption = useMemo(
    () =>
      createDonutOption({
        unit: '项',
        centerValue: `${stats.avg}%`,
        centerLabel: '综合进度',
        data: [
          { name: '正常推进', value: rows.filter((r) => r.health === '正常推进').length, color: OA_CHART_COLORS.cobalt },
          { name: '已完成', value: stats.doneCount, color: OA_CHART_COLORS.emerald },
          { name: '临期关注', value: stats.warnCount, color: OA_CHART_COLORS.amber },
          { name: '风险预警', value: stats.riskCount, color: OA_CHART_COLORS.crimson },
        ],
      }),
    [rows, stats]
  );

  const deptEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name) setDeptFilter((prev) => (prev === name ? '全部' : name));
      },
    }),
    []
  );

  const healthEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: ProgressRow['health'] })?.name;
        if (name) setHealthFilter((prev) => (prev === name ? '全部' : name));
      },
    }),
    []
  );

  const advanceProgress = (row: ProgressRow, delta: number) => {
    advanceRealtimeProgress(row.sourceType, row.sourceId, delta);
    setLastSynced(getNowDateTimeStr());
  };

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前角色未授予报表导出权限', 'warning');
      return;
    }
    exportSafeCsv(
      '实时经营进度报表',
      ['单据编号', '事项名称', '业务条线', '责任部门', '负责人', '当前阶段', '实时进度(%)', '涉及金额', '健康状态', '截止日期'],
      filteredRows.map((r) => [
        r.code,
        r.title,
        r.category,
        r.department,
        r.owner,
        r.stage,
        r.progress,
        canUnmaskAmount ? r.amount : '已脱敏',
        r.health,
        r.dueDate,
      ])
    );
    pushToast(`已安全导出 ${filteredRows.length} 条实时进度记录`, 'success');
  };

  return (
    <PageShell>
      <FilterToolbar className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedTabs
              layoutId="realtime-prog-cat"
              value={categoryTab}
              onChange={(v) => setCategoryTab(v as '全部' | ProgressRow['category'])}
              options={[
                { value: '全部', label: '全部', count: rows.length },
                { value: '销售商机', label: '销售商机' },
                { value: '项目交付', label: '项目交付' },
                { value: '合同回款', label: '合同回款' },
                { value: '渠道合作', label: '渠道合作' },
              ]}
            />
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索编号、事项、负责人..."
              className="w-48"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium tabular-nums text-slate-600">
              <span className={`h-2 w-2 rounded-full ${liveMode ? 'animate-pulse bg-[#0F8A5F]' : 'bg-slate-400'}`} />
              同步 {lastSynced.slice(11)}
            </span>
            <button
              type="button"
              onClick={() => setLiveMode((v) => !v)}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              {liveMode ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {liveMode ? '暂停轮询' : '开启实时'}
            </button>
            <button
              type="button"
              onClick={() => {
                setLastSynced(getNowDateTimeStr());
                pushToast('已与全局业务台账同步最新进度', 'info');
              }}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </button>
            <button type="button" onClick={() => window.print()} className="oa-btn-ghost h-8 px-2.5 text-xs">
              <Printer className="h-3.5 w-3.5" />
              打印
            </button>
            <button type="button" onClick={handleExport} className="oa-btn-primary h-8 px-3 text-xs">
              <Download className="h-3.5 w-3.5" />
              导出报表
            </button>
          </div>
        </div>

        {(healthFilter !== '全部' || deptFilter !== '全部') && (
          <div className="flex flex-wrap items-center gap-1.5">
            {deptFilter !== '全部' && (
              <span className="ax-filter-chip">
                部门：{deptFilter}
                <button type="button" onClick={() => setDeptFilter('全部')}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {healthFilter !== '全部' && (
              <span className="ax-filter-chip">
                健康度：{healthFilter}
                <button type="button" onClick={() => setHealthFilter('全部')}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="全链路综合进度"
          value={`${stats.avg}%`}
          trend="+4.2%"
          sparkline={[58, 62, 66, 69, 72, stats.avg]}
          tone="brand"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter('全部')}
        />
        <MetricTile
          label="已闭环达成事项"
          value={stats.doneCount}
          unit="项"
          tone="emerald"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter((p) => (p === '已完成' ? '全部' : '已完成'))}
        />
        <MetricTile
          label="临期关注（7天内）"
          value={stats.warnCount}
          unit="项"
          tone="amber"
          icon={<Clock className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter((p) => (p === '临期关注' ? '全部' : '临期关注'))}
        />
        <MetricTile
          label="高危风险预警"
          value={stats.riskCount}
          unit="项"
          tone="rose"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          onClick={() => setHealthFilter((p) => (p === '风险预警' ? '全部' : '风险预警'))}
        />
      </MetricBand>

      <div className="grid grid-cols-1 gap-4 px-6 lg:grid-cols-12">
        <SurfaceCard
          title="各业务部门实时推进进度（点击柱条筛选）"
          icon={<Activity className="h-3.5 w-3.5" />}
          tone="brand"
          className="lg:col-span-7"
        >
          <EChart option={deptBarOption} height={224} onEvents={deptEvents} />
        </SurfaceCard>
        <SurfaceCard
          title="实时健康度分布（点击环段筛选）"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          className="lg:col-span-5"
        >
          <EChart option={healthDonutOption} height={224} onEvents={healthEvents} />
        </SurfaceCard>
      </div>

      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[920px] text-xs">
            <thead>
              <tr>
                <th className="pl-5 pr-3 py-2.5">编号</th>
                <th className="px-3 py-2.5">业务事项名称</th>
                <th className="px-3 py-2.5">条线</th>
                <th className="px-3 py-2.5">责任部门 / 负责人</th>
                <th className="px-3 py-2.5">当前阶段</th>
                <th className="px-3 py-2.5 w-44">实时完成进度</th>
                <th className="px-3 py-2.5 text-right">涉及金额</th>
                <th className="px-3 py-2.5">健康状态</th>
                <th className="pl-3 pr-5 py-2.5 text-right">SLA 倒计时</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <TableEmptyState
                  colSpan={9}
                  title="当前筛选条件下暂无进度事项"
                  onReset={() => {
                    setCategoryTab('全部');
                    setHealthFilter('全部');
                    setDeptFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filteredRows.map((row) => {
                  const due = computeDueBadge(row.dueDate, row.progress >= 100);
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setActiveRowId(row.id)}
                      className={`group cursor-pointer ${row.health === '风险预警' ? 'oa-row-danger' : 'oa-row'}`}
                    >
                      <td className="pl-5 pr-3 py-3">
                        <CodeChip value={row.code} />
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {row.title}
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8]">
                          {row.category}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <AvatarChip name={row.owner} showName size="sm" />
                          <span className="text-slate-400">· {row.department}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-700">{row.stage}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <ProgressBar
                            value={row.progress}
                            tone={row.health === '风险预警' ? 'rose' : row.progress >= 90 ? 'emerald' : 'brand'}
                          />
                          <span className="w-9 text-right font-bold tabular-nums text-slate-700">
                            {row.progress}%
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-800">
                        {maskAmount(row.amount, canUnmaskAmount)}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge
                          value={
                            row.health === '风险预警'
                              ? '已超时'
                              : row.health === '临期关注'
                              ? '待处理'
                              : row.health === '已完成'
                              ? '已完成'
                              : '进行中'
                          }
                        />
                      </td>
                      <td className="pl-3 pr-5 py-3 text-right">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${due.cls}`}
                        >
                          {due.text}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={rows.length}
          filteredTotal={filteredRows.length}
          summaryMetrics={[
            { label: '综合进度', value: `${stats.avg}%`, tone: 'brand' },
            { label: '风险预警', value: `${stats.riskCount} 项`, tone: 'rose' },
          ]}
        />
      </DataTableCard>

      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRowId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.category} · 实时同步 ${activeRow.updatedAt}` : ''}
        widthClass="max-w-xl"
        footer={
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2">
              <button type="button" onClick={() => setActiveRowId(null)} className="oa-btn-ghost text-xs">
                关闭
              </button>
              {activeRow.progress < 100 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => advanceProgress(activeRow, 10)}
                    className="oa-btn-subtle text-xs"
                  >
                    推进进度 +10%
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceProgress(activeRow, 100)}
                    className="oa-btn-primary text-xs"
                  >
                    <span>标记已验收闭环</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ) : null
        }
      >
        {activeRow && (
          <div className="space-y-5 text-xs">
            {/* 5 阶段可视化里程碑进度节点 */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-semibold text-slate-700">里程碑推进轨迹</span>
                <span className="text-sm font-bold tabular-nums text-[#2356D8]">{activeRow.progress}%</span>
              </div>
              <div className="flex items-center justify-between">
                {MILESTONE_STEPS.map((step, idx) => {
                  const threshold = (idx + 1) * 20;
                  const done = activeRow.progress >= threshold;
                  const current = !done && activeRow.progress >= idx * 20;
                  return (
                    <React.Fragment key={step}>
                      <div className="flex flex-col items-center gap-1.5">
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition ${
                            done
                              ? 'bg-[#0F8A5F] text-white'
                              : current
                              ? 'bg-[#2356D8] text-white ring-4 ring-[#2356D8]/15'
                              : 'bg-[#E2E8F0] text-slate-500'
                          }`}
                        >
                          {done ? <Check className="h-3 w-3 stroke-[3]" /> : idx + 1}
                        </span>
                        <span className={`text-[10.5px] ${current ? 'font-semibold text-[#1D46B8]' : 'text-slate-500'}`}>
                          {step}
                        </span>
                      </div>
                      {idx < MILESTONE_STEPS.length - 1 && (
                        <div className={`mx-1 mb-5 h-0.5 flex-1 ${done ? 'bg-[#0F8A5F]/70' : 'bg-[#E2E8F0]'}`} />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
              <div>
                <div className="text-slate-400">责任部门</div>
                <div className="mt-1 font-semibold text-slate-900">{activeRow.department}</div>
              </div>
              <div>
                <div className="text-slate-400">第一责任人</div>
                <div className="mt-1 font-semibold text-slate-900">{activeRow.owner}</div>
              </div>
              <div>
                <div className="text-slate-400">当前阶段</div>
                <div className="mt-1 font-semibold text-[#1D46B8]">{activeRow.stage}</div>
              </div>
              <div>
                <div className="text-slate-400">涉及合同/商机金额</div>
                <div className="mt-1 font-bold tabular-nums text-slate-900">
                  {maskAmount(activeRow.amount, canUnmaskAmount)}
                </div>
              </div>
            </div>

            <SurfaceCard title="最新进展说明" tone="brand">
              <p className="leading-relaxed text-slate-600">{activeRow.milestoneNote}</p>
            </SurfaceCard>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
