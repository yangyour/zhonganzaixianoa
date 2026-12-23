import React, { useMemo, useState } from 'react';
import { CalendarDays, Check, CheckCircle2, ClipboardList, Plus } from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer } from '@/components/common/Drawer';
import { CategoryBar } from '@/components/ui/DataVizKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
} from '@/components/ui/StripeKit';
import {
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import type { DailyReportRow } from '@/mock/businessData';
import { getMonthCalendarDays } from '@/utils/date';

const WORK_TYPE_STYLE: Record<string, string> = {
  客户拜访: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  方案交流: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
  商务谈判: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
  项目交付: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  内部协同: 'bg-slate-100 text-slate-600 ring-slate-200/80',
};

export const WorkReportDashboardPage: React.FC = () => {
  const { dailyReports, addDailyReport, reviewDailyReport, toggleDailyReportStatus, user } = useOAStore();
  const [selectedMonth, setSelectedMonth] = useState('2026-12');
  const [selectedOwner, setSelectedOwner] = useState('全部人员');
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDay, setCreateDay] = useState(22);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [sortState, setSortState] = useState<SortState | null>(null);

  const [workType, setWorkType] = useState<DailyReportRow['workType']>('客户拜访');
  const [workMode, setWorkMode] = useState<DailyReportRow['workMode']>('现场上门');
  const [customerShort, setCustomerShort] = useState('华强智造');
  const [plan, setPlan] = useState('');
  const [result, setResult] = useState('');

  const owners = useMemo(
    () => ['全部人员', ...Array.from(new Set(dailyReports.map((d) => d.owner)))],
    [dailyReports]
  );

  const monthDays = useMemo(() => getMonthCalendarDays(selectedMonth), [selectedMonth]);

  const dayStatusMap = useMemo(() => {
    const map: Record<number, 'closed' | 'open' | 'missing' | 'weekend'> = {};
    for (const cell of monthDays) {
      if (cell.isWeekend || cell.isFuture) {
        map[cell.day] = 'weekend';
        continue;
      }
      const list = dailyReports.filter(
        (r) => r.day === cell.day && (selectedOwner === '全部人员' || r.owner === selectedOwner)
      );
      if (list.some((r) => r.status === '存在未闭环')) map[cell.day] = 'open';
      else if (list.length > 0) map[cell.day] = 'closed';
      else map[cell.day] = cell.day % 5 === 0 ? 'missing' : 'closed';
    }
    return map;
  }, [dailyReports, selectedOwner, monthDays]);

  const filteredRows = useMemo(() => {
    const base = dailyReports.filter((r) => {
      if (selectedOwner !== '全部人员' && r.owner !== selectedOwner) return false;
      if (selectedDay !== null && r.day !== selectedDay) return false;
      return true;
    });
    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) =>
      dir === 'asc'
        ? String(a[key as keyof DailyReportRow] ?? '').localeCompare(String(b[key as keyof DailyReportRow] ?? ''), 'zh-CN')
        : String(b[key as keyof DailyReportRow] ?? '').localeCompare(String(a[key as keyof DailyReportRow] ?? ''), 'zh-CN')
    );
  }, [dailyReports, selectedOwner, selectedDay, sortState]);

  const activeReport = useMemo(
    () => dailyReports.find((r) => r.id === activeReportId) || null,
    [dailyReports, activeReportId]
  );

  const openCreateForDay = (day = 22) => {
    setCreateDay(day);
    setCreateOpen(true);
  };

  const reviewedCount = filteredRows.filter((r) => r.reviewed).length;
  const closedCount = filteredRows.filter((r) => r.status === '已闭环').length;

  const calendarSummary = useMemo(() => {
    let closed = 0;
    let open = 0;
    let missing = 0;
    Object.values(dayStatusMap).forEach((st) => {
      if (st === 'closed') closed += 1;
      else if (st === 'open') open += 1;
      else if (st === 'missing') missing += 1;
    });
    return { closed, open, missing };
  }, [dayStatusMap]);

  return (
    <PageShell>
      <MetricBand cols={3}>
        <MetricTile
          label="当前筛选日报"
          value={filteredRows.length}
          unit={`共 ${dailyReports.length} 条`}
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="已闭环事项"
          value={closedCount}
          unit="项已完成"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          sparkline={[4, 6, 5, 7, 8, Math.max(closedCount, 2)]}
          highlight
        />
        <MetricTile
          label="主管批阅覆盖率"
          value={`${filteredRows.length ? Math.round((reviewedCount / filteredRows.length) * 100) : 0}%`}
          icon={<ClipboardList className="h-3.5 w-3.5" />}
          tone="amber"
          progress={filteredRows.length ? Math.round((reviewedCount / filteredRows.length) * 100) : 0}
        />
      </MetricBand>

      {/* 工具筛选条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          />
          <select
            value={selectedOwner}
            onChange={(e) => setSelectedOwner(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          {selectedDay !== null && (
            <button type="button" onClick={() => setSelectedDay(null)} className="oa-btn-ghost h-8 text-xs">
              全部日期
            </button>
          )}
          <div className="ml-2 hidden items-center gap-3 text-[11px] text-slate-500 sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" /> 已完成
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#D97706]" /> 跟进中
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#DC2626]" /> 未填
            </span>
          </div>
        </div>
        <button type="button" onClick={() => openCreateForDay(selectedDay ?? 22)} className="oa-btn-brand h-8 px-3.5 text-xs">
          <Plus className="h-3.5 w-3.5" />
          新增日报
        </button>
      </FilterToolbar>

      {/* 商业化浮卡 31 天日历矩阵 + 月度闭环分布条 */}
      <div className="mx-6 mt-4 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-card">
        <CategoryBar
          className="mb-3.5"
          height={6}
          unit="天"
          segments={[
            { label: '已完成', value: calendarSummary.closed, color: '#0F8A5F' },
            { label: '跟进中', value: calendarSummary.open, color: '#D97706' },
            { label: '未填报', value: calendarSummary.missing, color: '#DC2626' },
          ]}
        />
        <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-11 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
          {monthDays.map(({ day }) => {
            const st = dayStatusMap[day];
            const isSelected = selectedDay === day;
            const dotColor = {
              closed: 'bg-[#0F8A5F]',
              open: 'bg-[#D97706]',
              missing: 'bg-[#DC2626]',
              weekend: 'bg-transparent',
            }[st];
            const cellStyle = isSelected
              ? 'border-[#2356D8] bg-[#2356D8] font-semibold text-white shadow-sm'
              : st === 'weekend'
              ? 'border-transparent bg-[#F1F5F9]/80 text-slate-300'
              : st === 'closed'
              ? 'border-emerald-200/70 bg-emerald-50/40 font-medium text-slate-700 hover:border-[#2356D8] hover:bg-[#EEF3FF]/60 hover:text-[#1D46B8]'
              : st === 'open'
              ? 'border-amber-200/80 bg-amber-50/55 font-medium text-amber-900 hover:border-[#2356D8]'
              : 'border-rose-200/80 bg-rose-50/55 font-medium text-rose-800 hover:border-[#2356D8]';

            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(isSelected ? null : day)}
                className={`flex flex-col items-center justify-center rounded-[8px] border py-1.5 text-xs tabular-nums transition ${cellStyle}`}
              >
                <span>{String(day).padStart(2, '0')}</span>
                <span className={`mt-1 h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : dotColor}`} />
              </button>
            );
          })}
        </div>
      </div>

      {/* 浮卡日报明细表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[860px] text-[13px]">
            <thead>
              <tr>
                <SortableTh
                  label="日期 / 填报人"
                  sortKey="date"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-5 pr-3"
                />
                <SortableTh
                  label="类型"
                  sortKey="workType"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">方式</th>
                <th className="whitespace-nowrap px-3 py-2.5">客户</th>
                <th className="px-3 py-2.5">工作计划</th>
                <th className="px-3 py-2.5">完成结果</th>
                <SortableTh
                  label="状态"
                  sortKey="status"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">批阅</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title={selectedDay ? `${selectedMonth}-${String(selectedDay).padStart(2, '0')} 暂无日报记录` : '暂无日报记录'}
                  onReset={selectedDay !== null ? () => setSelectedDay(null) : undefined}
                  resetLabel="查看全部日期"
                  action={
                    selectedDay ? (
                      <button
                        type="button"
                        onClick={() => openCreateForDay(selectedDay)}
                        className="oa-btn-brand h-7 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        补填当日日报
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                filteredRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setActiveReportId(row.id)}
                    className="oa-row group cursor-pointer"
                  >
                    <td className="pl-5 pr-3 py-3">
                      <div className="flex items-center gap-2">
                        <AvatarChip name={row.owner} />
                        <div>
                          <div className="font-semibold text-slate-900 group-hover:text-[#2356D8]">{row.owner}</div>
                          <div className="text-[11px] tabular-nums text-slate-400">{row.date}</div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                          WORK_TYPE_STYLE[row.workType] || 'bg-slate-100 text-slate-600 ring-slate-200/80'
                        }`}
                      >
                        {row.workType}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">{row.workMode}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-slate-800">{row.customerShort}</td>
                    <td className="max-w-[220px] truncate px-3 py-3 text-xs text-slate-600" title={row.plan}>
                      {row.plan}
                    </td>
                    <td className="max-w-[240px] truncate px-3 py-3 text-xs text-slate-800" title={row.result}>
                      {row.result}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <StatusBadge value={row.status === '已闭环' ? '已完成' : '跟进中'} />
                    </td>
                    <td
                      className="whitespace-nowrap pl-3 pr-5 py-3 text-right text-xs"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {row.reviewed ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                          <Check className="h-3 w-3" /> 已阅
                        </span>
                      ) : (
                        <ActionPill onClick={() => reviewDailyReport(row.id)}>批阅</ActionPill>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={dailyReports.length}
          filteredTotal={filteredRows.length}
          summaryMetrics={[
            { label: '已闭环', value: `${closedCount} 项`, tone: 'emerald' },
            { label: '已批阅', value: `${reviewedCount} / ${filteredRows.length}`, tone: 'brand' },
          ]}
        />
      </DataTableCard>

      {/* 日报详情与实时批阅抽屉 */}
      <Drawer
        open={Boolean(activeReport)}
        onClose={() => setActiveReportId(null)}
        title={activeReport ? `${activeReport.owner} · 工作日报` : ''}
        subtitle={activeReport ? `${activeReport.date} · ${activeReport.dept} · ${activeReport.code}` : ''}
        widthClass="max-w-lg"
        footer={
          activeReport ? (
            <div className="flex w-full items-center justify-between">
              <button
                type="button"
                onClick={() => toggleDailyReportStatus(activeReport.id)}
                className="oa-btn-ghost text-xs"
              >
                {activeReport.status === '已闭环' ? '标为跟进中' : '标为已完成'}
              </button>
              {activeReport.reviewed ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F8A5F]">
                  <Check className="h-3.5 w-3.5" /> 已批阅
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => reviewDailyReport(activeReport.id)}
                  className="oa-btn-brand text-xs"
                >
                  标记已阅
                </button>
              )}
            </div>
          ) : null
        }
      >
        {activeReport && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3 border-b border-[#EDF2F7] pb-3.5">
              <div>
                <div className="text-slate-400">客户</div>
                <div className="mt-1 font-semibold text-slate-900">{activeReport.customerShort}</div>
              </div>
              <div>
                <div className="text-slate-400">类型 / 方式</div>
                <div className="mt-1 font-medium text-slate-800">
                  {activeReport.workType} · {activeReport.workMode}
                </div>
              </div>
              <div>
                <div className="text-slate-400">状态</div>
                <div className="mt-1">
                  <StatusBadge value={activeReport.status === '已闭环' ? '已完成' : '跟进中'} />
                </div>
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400">工作计划</div>
              <p className="mt-1.5 leading-relaxed text-slate-700">{activeReport.plan}</p>
            </div>
            <div className="border-t border-[#EDF2F7] pt-3.5">
              <div className="text-[11px] font-medium text-slate-400">完成结果</div>
              <p className="mt-1.5 leading-relaxed text-slate-900">{activeReport.result}</p>
            </div>
          </div>
        )}
      </Drawer>

      {/* 新增日报抽屉 */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增日报"
        subtitle={`${selectedMonth}-${String(createDay).padStart(2, '0')}`}
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!plan.trim() || !result.trim()) return;
                addDailyReport({
                  day: createDay,
                  date: `${selectedMonth}-${String(createDay).padStart(2, '0')}`,
                  owner: user?.name || '向望俊',
                  dept: user?.department || '总经办',
                  workType,
                  workMode,
                  customerShort,
                  plan,
                  result,
                  status: '已闭环',
                  reviewed: false,
                });
                setPlan('');
                setResult('');
                setCreateOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              提交
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">工作类型</label>
              <select value={workType} onChange={(e) => setWorkType(e.target.value as DailyReportRow['workType'])} className="oa-input">
                <option>客户拜访</option>
                <option>方案交流</option>
                <option>商务谈判</option>
                <option>项目交付</option>
                <option>内部协同</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">方式</label>
              <select value={workMode} onChange={(e) => setWorkMode(e.target.value as DailyReportRow['workMode'])} className="oa-input">
                <option>现场上门</option>
                <option>远程会议</option>
                <option>电话沟通</option>
                <option>驻场实施</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">客户</label>
            <input value={customerShort} onChange={(e) => setCustomerShort(e.target.value)} className="oa-input" />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">今日计划 *</label>
            <textarea rows={3} value={plan} onChange={(e) => setPlan(e.target.value)} className="oa-input" />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">完成结果 *</label>
            <textarea rows={3} value={result} onChange={(e) => setResult(e.target.value)} className="oa-input" />
          </div>
        </div>
      </Drawer>
    </PageShell>
  );
};
