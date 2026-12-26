import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  MessageSquareText,
  Plus,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { TeamReportMatrix, type MatrixSpotlight } from '@/components/ui/TeamReportMatrix';
import { TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { ORG_EMPLOYEES, type DailyReportRow } from '@/mock/businessData';
import { getMonthCalendarDays } from '@/utils/date';

const WORK_TYPE_STYLE: Record<string, string> = {
  客户拜访: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  方案交流: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
  商务谈判: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
  项目交付: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  客户经营: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
  内部协同: 'bg-slate-100 text-slate-600 ring-slate-200/80',
};

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

export const WorkReportDashboardPage: React.FC = () => {
  const {
    visibleDailyReports,
    addDailyReport,
    reviewDailyReport,
    toggleDailyReportStatus,
    markDailyReportRead,
    user,
    canViewRecord,
  } = useOAStore();

  const [viewMode, setViewMode] = useState<'matrix' | 'plan'>('matrix');
  const [selectedMonth, setSelectedMonth] = useState('2026-12');
  const [selectedDept, setSelectedDept] = useState('全部部门');
  const [selectedOwner, setSelectedOwner] = useState('全部成员');
  const [selectedCell, setSelectedCell] = useState<{ owner: string; day: number } | null>({
    owner: '王海洋',
    day: 23,
  });
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [spotlight, setSpotlight] = useState<MatrixSpotlight>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [createDay, setCreateDay] = useState(23);
  const [workType, setWorkType] = useState<DailyReportRow['workType']>('客户拜访');
  const [workMode, setWorkMode] = useState<DailyReportRow['workMode']>('现场上门');
  const [createStatus, setCreateStatus] = useState<DailyReportRow['status']>('已闭环');
  const [customerShort, setCustomerShort] = useState('华强智造');
  const [plan, setPlan] = useState('');
  const [result, setResult] = useState('');

  const [reviewTarget, setReviewTarget] = useState<DailyReportRow | null>(null);
  const [reviewDraft, setReviewDraft] = useState('');

  const monthDays = useMemo(() => {
    const raw = getMonthCalendarDays(selectedMonth);
    const [y, m] = selectedMonth.split('-').map(Number);
    return raw.map((c) => {
      const weekday = new Date(y || 2026, (m || 12) - 1, c.day).getDay();
      return { ...c, weekdayLabel: WEEKDAY_LABELS[weekday] };
    });
  }, [selectedMonth]);

  // 按所选月份、部门、成员联动过滤（全页矩阵、KPI 与明细同源）
  const monthScopedReports = useMemo(
    () =>
      visibleDailyReports.filter((r) => {
        if (!r.date.startsWith(selectedMonth)) return false;
        if (selectedDept !== '全部部门' && r.dept !== selectedDept) return false;
        if (selectedOwner !== '全部成员' && r.owner !== selectedOwner) return false;
        return true;
      }),
    [selectedDept, selectedMonth, selectedOwner, visibleDailyReports]
  );

  // 团队成员按部门分组（严格受当前登录人四层数据权限与筛选项控制）
  const visibleMemberPool = useMemo(() => {
    const visibleMembers = ORG_EMPLOYEES.filter((emp) =>
      canViewRecord({ owner: emp.name, dept: emp.dept })
    );
    return visibleMembers.length
      ? visibleMembers
      : ORG_EMPLOYEES.filter((emp) => emp.name === user?.name);
  }, [canViewRecord, user?.name]);

  const ownerOptions = useMemo(() => {
    const filtered =
      selectedDept === '全部部门'
        ? visibleMemberPool
        : visibleMemberPool.filter((e) => e.dept === selectedDept);
    return ['全部成员', ...filtered.map((e) => e.name)];
  }, [selectedDept, visibleMemberPool]);

  const deptGroups = useMemo(() => {
    const map = new Map<string, typeof ORG_EMPLOYEES>();
    for (const emp of visibleMemberPool) {
      if (selectedDept !== '全部部门' && emp.dept !== selectedDept) continue;
      if (selectedOwner !== '全部成员' && emp.name !== selectedOwner) continue;
      const group = map.get(emp.dept) || [];
      group.push(emp);
      map.set(emp.dept, group);
    }
    return Array.from(map.entries()).map(([deptName, members]) => {
      const deptReports = monthScopedReports.filter((r) => r.dept === deptName);
      const reviewedCount = deptReports.filter((r) => r.reviewed).length;
      const unreviewedCount = deptReports.length - reviewedCount;
      return {
        deptName,
        members,
        reviewedCount,
        unreviewedCount,
        totalCount: deptReports.length,
      };
    });
  }, [monthScopedReports, selectedDept, selectedOwner, visibleMemberPool]);

  const allDeptNames = useMemo(
    () => ['全部部门', ...Array.from(new Set(visibleMemberPool.map((e) => e.dept)))],
    [visibleMemberPool]
  );

  // 下半区联动日报明细
  const activeDetailRows = useMemo(() => {
    if (selectedCell) {
      return monthScopedReports.filter(
        (r) => r.owner === selectedCell.owner && r.day === selectedCell.day
      );
    }
    if (selectedDay !== null) {
      return monthScopedReports.filter((r) => r.day === selectedDay);
    }
    if (spotlight === 'unreviewed') {
      return monthScopedReports.filter((r) => !r.reviewed);
    }
    if (spotlight === 'reviewed') {
      return monthScopedReports.filter((r) => r.reviewed);
    }
    return monthScopedReports;
  }, [monthScopedReports, selectedCell, selectedDay, spotlight]);

  const unclosedPlans = useMemo(
    () => monthScopedReports.filter((r) => r.status === '存在未闭环'),
    [monthScopedReports]
  );

  const unreviewedTotal = monthScopedReports.filter((r) => !r.reviewed).length;
  const reviewedTotal = monthScopedReports.filter((r) => r.reviewed).length;
  const onsiteTotal = monthScopedReports.filter((r) => r.workMode === '现场上门').length;
  const onsitePct = monthScopedReports.length
    ? Math.round((onsiteTotal / monthScopedReports.length) * 100)
    : 0;
  const reviewRate = monthScopedReports.length
    ? Math.round((reviewedTotal / monthScopedReports.length) * 100)
    : 0;

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y || 2026, (m || 12) - 1 + delta, 1);
    const nextYm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(nextYm);
    setSelectedCell(null);
    setSelectedDay(null);
  };

  const shiftActiveDay = (delta: number) => {
    if (selectedCell) {
      const nextDay = Math.max(1, Math.min(monthDays.length, selectedCell.day + delta));
      setSelectedCell({ ...selectedCell, day: nextDay });
    } else if (selectedDay !== null) {
      const nextDay = Math.max(1, Math.min(monthDays.length, selectedDay + delta));
      setSelectedDay(nextDay);
    }
  };

  const openQuickFill = (day: number) => {
    setCreateDay(day);
    setCreateOpen(true);
  };

  const handleCreate = () => {
    if (!plan.trim() || !result.trim()) return;
    const dayStr = String(createDay).padStart(2, '0');
    addDailyReport({
      day: createDay,
      date: `${selectedMonth}-${dayStr}`,
      owner: user?.name || '王海洋',
      dept: user?.department || '销售一部（政企与制造）',
      workType,
      workMode,
      customerShort: customerShort.trim() || '内部事项',
      plan: plan.trim(),
      result: result.trim(),
      status: createStatus,
      reviewed: false,
      readByOwner: false,
    });
    setSelectedCell({ owner: user?.name || '王海洋', day: createDay });
    setPlan('');
    setResult('');
    setCreateStatus('已闭环');
    setCreateOpen(false);
  };

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="daily-report-mode"
            value={viewMode}
            onChange={(v) => setViewMode(v as 'matrix' | 'plan')}
            options={[
              { value: 'matrix', label: '工作日报总览', count: monthScopedReports.length },
              { value: 'plan', label: '待闭环计划', count: unclosedPlans.length },
            ]}
          />
          <div className="inline-flex items-center rounded-lg border border-[#CBD5E1] bg-white">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="上一月"
              className="flex h-8 w-7 items-center justify-center text-slate-400 transition hover:bg-[#F8FAFC] hover:text-slate-700"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                setSelectedCell(null);
                setSelectedDay(null);
              }}
              className="h-8 w-[126px] border-x border-[#EDF2F7] bg-transparent px-2 text-center text-xs font-medium text-slate-800 outline-none"
            />
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="下一月"
              className="flex h-8 w-7 items-center justify-center text-slate-400 transition hover:bg-[#F8FAFC] hover:text-slate-700"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <select
            value={selectedDept}
            onChange={(e) => {
              setSelectedDept(e.target.value);
              setSelectedOwner('全部成员');
              setSelectedCell(null);
            }}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {allDeptNames.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={selectedOwner}
            onChange={(e) => {
              setSelectedOwner(e.target.value);
              setSelectedCell(null);
            }}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {ownerOptions.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => openQuickFill(selectedCell?.day || selectedDay || 23)}
          className="oa-btn-brand h-8 px-3 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          新增报告
        </button>
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="当月累计日报"
          value={monthScopedReports.length}
          unit="条"
          subLabel={`共 ${deptGroups.reduce((s, g) => s + g.members.length, 0)} 名成员`}
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="待主管批复"
          value={unreviewedTotal}
          unit="条"
          subLabel={spotlight === 'unreviewed' ? '已筛选待批 · 再次点击恢复' : '点击定位待批复记录'}
          icon={<MessageSquareText className="h-3.5 w-3.5" />}
          tone={unreviewedTotal > 0 ? 'rose' : 'emerald'}
          highlight={spotlight === 'unreviewed'}
          onClick={() => {
            setSelectedCell(null);
            setSelectedDay(null);
            setSpotlight((prev) => (prev === 'unreviewed' ? 'all' : 'unreviewed'));
          }}
        />
        <MetricTile
          label="批复覆盖率"
          value={`${reviewRate}%`}
          progress={reviewRate}
          subLabel={`已批复 ${reviewedTotal} 条`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="现场上门拜访"
          value={onsiteTotal}
          unit="次"
          subLabel={monthScopedReports.length ? `占当月日报 ${onsitePct}%` : '当月暂无记录'}
          icon={<ClipboardList className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {viewMode === 'matrix' && (
        <div className="space-y-4 px-4 pb-6 lg:px-6">
          {/* 上半区：现代交互式团队日报月历热力矩阵 */}
          <TeamReportMatrix
            month={selectedMonth}
            days={monthDays}
            groups={deptGroups}
            reports={monthScopedReports}
            currentUserName={user?.name}
            selectedCell={selectedCell}
            selectedDay={selectedDay}
            spotlight={spotlight}
            onSpotlightChange={setSpotlight}
            onSelectCell={setSelectedCell}
            onSelectDay={setSelectedDay}
            onQuickFill={openQuickFill}
          />

          {/* 下半区：联动工作日报明细与行内批复 */}
          <SurfaceCard
            title={
              selectedCell
                ? `${selectedMonth}-${String(selectedCell.day).padStart(2, '0')} · ${selectedCell.owner} 日报明细`
                : selectedDay !== null
                ? `${selectedMonth}-${String(selectedDay).padStart(2, '0')} · 全员日报明细`
                : spotlight === 'unreviewed'
                ? '待批复日报明细'
                : spotlight === 'reviewed'
                ? '已批复日报明细'
                : '当月全部日报明细'
            }
            badge={`${activeDetailRows.length} 条`}
            icon={<ClipboardList className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              selectedCell || selectedDay !== null ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => shiftActiveDay(-1)}
                    className="oa-btn-ghost h-7 px-2 text-[11px]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    上一天
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftActiveDay(1)}
                    className="oa-btn-ghost h-7 px-2 text-[11px]"
                  >
                    下一天
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuickFill(selectedCell?.day ?? selectedDay ?? 23)}
                    className="oa-btn-brand h-7 px-2.5 text-[11px]"
                  >
                    <Plus className="h-3 w-3" />
                    当日补填
                  </button>
                </div>
              ) : spotlight !== 'all' ? (
                <button
                  type="button"
                  onClick={() => setSpotlight('all')}
                  className="text-xs font-medium text-[#2356D8] hover:underline"
                >
                  显示全部日报
                </button>
              ) : null
            }
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="oa-table min-w-[840px] text-xs">
                <thead>
                  <tr>
                    <th className="pl-5 pr-3 py-2.5">工作编码</th>
                    <th className="px-3 py-2.5">执行人</th>
                    <th className="px-3 py-2.5">工作类型</th>
                    <th className="px-3 py-2.5">工作方式</th>
                    <th className="px-3 py-2.5">客户简称</th>
                    <th className="px-3 py-2.5">工作计划</th>
                    <th className="px-3 py-2.5">工作结果与主管批复</th>
                    <th className="px-3 py-2.5">闭环状态</th>
                    <th className="px-3 py-2.5">批复状态</th>
                    <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDetailRows.length === 0 ? (
                    <TableEmptyState
                      colSpan={10}
                      title="当日暂无日报记录"
                    />
                  ) : (
                    activeDetailRows.map((row) => (
                      <tr key={row.id} className="oa-row">
                        <td className="whitespace-nowrap pl-5 pr-3 py-3 font-mono text-[11px] text-[#1D46B8]">
                          {row.code}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <AvatarChip name={row.owner} showName size="sm" />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                              WORK_TYPE_STYLE[row.workType] || WORK_TYPE_STYLE['内部协同']
                            }`}
                          >
                            {row.workType}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-600">{row.workMode}</td>
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-900">
                          {row.customerShort}
                        </td>
                        <td className="max-w-[200px] px-3 py-3 text-slate-600">{row.plan}</td>
                        <td className="max-w-[260px] px-3 py-3">
                          <div className="text-slate-800">{row.result}</div>
                          {row.reviewComment && (
                            <div className="mt-1 rounded bg-emerald-50/80 px-2 py-1 text-[11px] text-[#0F8A5F] ring-1 ring-emerald-200/70">
                              主管批复（{row.reviewer || '主管'}）：{row.reviewComment}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <button
                            type="button"
                            onClick={() => toggleDailyReportStatus(row.id)}
                            title="点击切换闭环状态"
                          >
                            <StatusBadge value={row.status} />
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge value={row.reviewed ? '已批复' : '未批复'} />
                            {row.reviewed &&
                              (row.readByOwner ? (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                  员工已阅
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => markDailyReportRead(row.id)}
                                  className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FF]"
                                >
                                  批复未读 · 确认已阅
                                </button>
                              ))}
                          </div>
                        </td>
                        <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                          <ActionPill
                            variant={row.reviewed ? 'neutral' : 'brand'}
                            onClick={() => {
                              setReviewTarget(row);
                              setReviewDraft(row.reviewComment || '');
                            }}
                          >
                            {row.reviewed ? '追加批复' : '立即批复'}
                          </ActionPill>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TableFooter total={activeDetailRows.length} />
          </SurfaceCard>
        </div>
      )}

      {viewMode === 'plan' && (
        <DataTableCard>
          <div className="overflow-x-auto">
            <table className="oa-table text-xs">
              <thead>
                <tr>
                  <th className="pl-5 pr-3 py-2.5">日期</th>
                  <th className="px-3 py-2.5">负责人</th>
                  <th className="px-3 py-2.5">客户</th>
                  <th className="px-3 py-2.5">待闭环计划内容</th>
                  <th className="px-3 py-2.5">当前进展</th>
                  <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {unclosedPlans.length === 0 ? (
                  <TableEmptyState
                    colSpan={6}
                    title="当前筛选月份与成员下暂无未闭环工作计划"
                  />
                ) : (
                  unclosedPlans.map((r) => (
                    <tr key={r.id} className="oa-row">
                      <td className="whitespace-nowrap pl-5 pr-3 py-3 tabular-nums text-slate-500">
                        {r.date}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <AvatarChip name={r.owner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-900">
                        {r.customerShort}
                      </td>
                      <td className="px-3 py-3 text-slate-700">{r.plan}</td>
                      <td className="px-3 py-3 text-slate-500">{r.result}</td>
                      <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                        <ActionPill variant="brand" onClick={() => toggleDailyReportStatus(r.id)}>
                          <Check className="h-3 w-3" />
                          标记闭环
                        </ActionPill>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TableFooter total={unclosedPlans.length} />
        </DataTableCard>
      )}

      {/* 主管行内批复弹窗 */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `批复日报 · ${reviewTarget.owner}（${reviewTarget.date}）` : ''}
        footer={
          <>
            <button type="button" onClick={() => setReviewTarget(null)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!reviewTarget) return;
                reviewDailyReport(reviewTarget.id, reviewDraft);
                setReviewTarget(null);
                setReviewDraft('');
              }}
              className="oa-btn-brand text-xs"
            >
              提交批复
            </button>
          </>
        }
      >
        {reviewTarget && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="font-semibold text-slate-900">
                {reviewTarget.customerShort} · {reviewTarget.workType}（{reviewTarget.workMode}）
              </div>
              <div className="mt-1 text-slate-600">计划：{reviewTarget.plan}</div>
              <div className="mt-1 text-slate-700">成果：{reviewTarget.result}</div>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">主管批复指导意见</label>
              <textarea
                rows={3}
                value={reviewDraft}
                onChange={(e) => setReviewDraft(e.target.value)}
                placeholder="输入具体指导建议，如：推进决策链关键人拜访、注意毛利红线..."
                className="oa-input"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* 新增日报抽屉 */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={`填报工作日报（${selectedMonth}-${String(createDay).padStart(2, '0')}）`}
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {workType}
          </span>
        }
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={handleCreate} className="oa-btn-brand text-xs">
              提交日报
            </button>
          </div>
        }
      >
        <DrawerSection title="当日工作与成果填报" icon={<ClipboardList className="h-3.5 w-3.5" />} tone="brand">
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">工作类型</label>
                <select
                  value={workType}
                  onChange={(e) => setWorkType(e.target.value as DailyReportRow['workType'])}
                  className="oa-input"
                >
                  <option value="客户拜访">客户拜访</option>
                  <option value="方案交流">方案交流</option>
                  <option value="商务谈判">商务谈判</option>
                  <option value="客户经营">客户经营</option>
                  <option value="项目交付">项目交付</option>
                  <option value="内部协同">内部协同</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">工作方式</label>
                <select
                  value={workMode}
                  onChange={(e) => setWorkMode(e.target.value as DailyReportRow['workMode'])}
                  className="oa-input"
                >
                  <option value="现场上门">现场上门</option>
                  <option value="远程会议">远程会议</option>
                  <option value="电话沟通">电话沟通</option>
                  <option value="驻场实施">驻场实施</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">关联客户简称</label>
                <input
                  value={customerShort}
                  onChange={(e) => setCustomerShort(e.target.value)}
                  placeholder="如：思乐数据 / 华强智造"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">闭环状态</label>
                <select
                  value={createStatus}
                  onChange={(e) => setCreateStatus(e.target.value as DailyReportRow['status'])}
                  className="oa-input"
                >
                  <option value="已闭环">已闭环</option>
                  <option value="存在未闭环">存在未闭环（转入待闭环计划）</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">当日工作计划 *</label>
              <textarea
                rows={2}
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                placeholder="明确当日拜访或推进目标"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">工作成果与结论 *</label>
              <textarea
                rows={3}
                value={result}
                onChange={(e) => setResult(e.target.value)}
                placeholder="填写客户反馈、达成的里程碑及下一步计划"
                className="oa-input"
              />
            </div>
          </div>
        </DrawerSection>
      </Drawer>
    </PageShell>
  );
};
