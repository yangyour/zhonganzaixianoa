import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Input, InputNumber, Select } from 'antd';
import { AlertCircle, CalendarDays, CheckSquare, Loader2, ReceiptText, ShieldCheck, Square } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { EmptyState } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import { API_MODE } from '@/services/http';
import {
  createExpenseFromDailyReports,
  listReimbursableDailyReports,
  type ReimbursableDailyReportItem,
} from '@/services/api/financeWorkspace.api';
import { getTodayStr } from '@/utils/date';

interface ReimburseFromReportsDrawerProps {
  open: boolean;
  onClose: () => void;
  month: string;
  onSubmitted?: (count: number, totalAmount: number) => void;
}

interface DraftExpenseLine {
  checked: boolean;
  category: string;
  amount: number;
  remark: string;
}

const EXPENSE_CATEGORIES = ['市内交通费', '差旅住宿费', '业务招待费', '现场材料费', '其他外勤费'];

export const ReimburseFromReportsDrawer: React.FC<ReimburseFromReportsDrawerProps> = ({
  open,
  onClose,
  month,
  onSubmitted,
}) => {
  const { visibleDailyReports, visibleProjects, user, addGenericRecord, pushToast } = useOAStore();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [reports, setReports] = useState<ReimbursableDailyReportItem[]>([]);
  const [projectId, setProjectId] = useState<string | undefined>(undefined);
  const [lines, setLines] = useState<Record<string, DraftExpenseLine>>({});

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setFailed(false);
    setLoading(true);
    setReports([]);
    setLines({});
    setProjectId(undefined);
    listReimbursableDailyReports(month, visibleDailyReports, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setReports(res.data);
        const initLines: Record<string, DraftExpenseLine> = {};
        for (const r of res.data) {
          initLines[r.id] = {
            checked: true,
            category: r.suggestedCategory || '市内交通费',
            amount: r.suggestedAmount,
            remark: `${r.date} ${r.customerShort}（${r.workMode}）`,
          };
        }
        setLines(initLines);
        setProjectId(res.data.find((r) => r.projectId)?.projectId);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setFailed(true);
          pushToast(err instanceof Error ? err.message : '读取可报销外勤日报失败', 'error');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, month, retry, visibleDailyReports, pushToast]);

  const checkedList = useMemo(() => reports.filter((r) => lines[r.id]?.checked), [lines, reports]);
  const totalAmount = useMemo(
    () => Number(checkedList.reduce((sum, r) => sum + Number(lines[r.id]?.amount || 0), 0).toFixed(2)),
    [checkedList, lines]
  );
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of checkedList) {
      const cat = lines[r.id]?.category || '市内交通费';
      map.set(cat, Number(((map.get(cat) || 0) + Number(lines[r.id]?.amount || 0)).toFixed(2)));
    }
    return Array.from(map.entries());
  }, [checkedList, lines]);
  const invalidCount = useMemo(
    () =>
      checkedList.filter((r) => {
        const amt = Number(lines[r.id]?.amount || 0);
        return !Number.isFinite(amt) || amt <= 0;
      }).length,
    [checkedList, lines]
  );
  const allChecked = reports.length > 0 && checkedList.length === reports.length;

  const toggleAll = () => {
    const nextVal = !allChecked;
    setLines((prev) => {
      const next: Record<string, DraftExpenseLine> = {};
      for (const r of reports) {
        const cur = prev[r.id] || {
          checked: nextVal,
          category: r.suggestedCategory || '市内交通费',
          amount: r.suggestedAmount,
          remark: `${r.date} ${r.customerShort}`,
        };
        next[r.id] = { ...cur, checked: nextVal };
      }
      return next;
    });
  };

  const patchLine = (id: string, patch: Partial<DraftExpenseLine>) => {
    setLines((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { checked: true, category: '市内交通费', amount: 0, remark: '' }), ...patch },
    }));
  };

  const handleSubmit = async () => {
    if (checkedList.length === 0) {
      pushToast('请先勾选至少一条外勤日报', 'warning');
      return;
    }
    const items = checkedList.map((r) => {
      const line = lines[r.id];
      return {
        reportId: r.id,
        category: line?.category || '市内交通费',
        amount: Number(line?.amount || 0),
        remark: (line?.remark || '').trim() || `${r.date} ${r.customerShort}`,
      };
    });
    if (items.some((it) => !Number.isFinite(it.amount) || it.amount <= 0)) {
      pushToast('请为每条勾选日报填写大于 0 的报销金额', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createExpenseFromDailyReports({
        reportIds: checkedList.map((r) => r.id),
        projectId,
        items,
      });

      if (API_MODE !== 'remote') {
        const linkedProject = visibleProjects.find((p) => p.id === projectId);
        addGenericRecord('lx_expense_account', {
          docNo: res.data.docNo,
          date: getTodayStr(),
          applicant: user?.name || '王海洋',
          customer: linkedProject?.customerName || checkedList[0]?.customerShort || '外勤客户',
          category: items.length === 1 ? items[0].category : '外勤合并报销',
          amount: totalAmount,
          status: '审批中',
          remark: items.map((it) => `${it.category} ¥${it.amount}（${it.remark}）`).join('；'),
        });
      }

      pushToast(
        `已生成报销单 ${res.data.docNo}，合计 ¥${totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
        'success'
      );
      onSubmitted?.(checkedList.length, totalAmount);
      onClose();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '生成报销单失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={() => !submitting && onClose()}
      title="外勤日报转报销"
      badge={
        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#1D46B8]">
          {month}
        </span>
      }
      tone="emerald"
      widthClass="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div role="status" className="flex items-center gap-3 text-xs text-slate-600">
            <span>
              已选 <strong className="tabular-nums text-slate-900">{checkedList.length}</strong> 条外勤
            </span>
            <span>
              合计{' '}
              <strong className="font-mono text-sm tabular-nums text-[#1D46B8]">
                ¥{totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
              </strong>
            </span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost h-10 text-xs sm:h-8">
              取消
            </button>
            <button
              type="button"
              disabled={loading || submitting || checkedList.length === 0 || invalidCount > 0}
              onClick={() => void handleSubmit()}
              className="oa-btn-brand h-10 text-xs sm:h-8 active:scale-[0.98] disabled:opacity-45"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ReceiptText className="h-3.5 w-3.5" />}
              <span>{submitting ? '生成中...' : '生成报销单'}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <DrawerSection title="归属项目（选填）" icon={<CalendarDays className="h-3.5 w-3.5" />} tone="brand">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            className="w-full"
            aria-label="归属项目"
            disabled={loading || failed || submitting}
            placeholder="选择归属项目"
            value={projectId}
            onChange={(val) => setProjectId(val)}
            options={visibleProjects.map((p) => ({
              value: p.id,
              label: `${p.code} · ${p.name}（${p.customerName}）`,
            }))}
          />
        </DrawerSection>

        <DrawerSection
          title="本月未报销现场外勤"
          icon={<ReceiptText className="h-3.5 w-3.5" />}
          tone="emerald"
          noPadding
          badge={
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#0F8A5F]">
              {reports.length} 条
            </span>
          }
          extra={
            reports.length > 0 ? (
              <button type="button" disabled={submitting} aria-pressed={allChecked} onClick={toggleAll} className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-[#2356D8] hover:underline">
                {allChecked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
                <span>{allChecked ? '取消全选' : '全选'}</span>
              </button>
            ) : null
          }
        >
          {loading ? (
            <div className="divide-y divide-[#EDF2F7]" aria-busy="true" aria-label="加载外勤记录">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="oa-skeleton h-4 w-4 rounded" />
                    <span className="oa-skeleton h-3.5 w-20 rounded" />
                    <span className="oa-skeleton h-3.5 w-28 rounded" />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pl-6">
                    <span className="oa-skeleton h-7 rounded-md" />
                    <span className="oa-skeleton h-7 rounded-md" />
                    <span className="oa-skeleton h-7 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          ) : failed ? (
            <EmptyState
              title="外勤记录加载失败"
              action={<button className="oa-btn-ghost h-9" type="button" onClick={() => setRetry((n) => n + 1)}>重试</button>}
            />
          ) : reports.length === 0 ? (
            <div className="py-4">
              <EmptyState
                icon={<ReceiptText className="h-5 w-5 text-[#0F8A5F]" />}
                title={`${month} 暂无未报销现场外勤`}

                action={
                  <button type="button" onClick={onClose} className="oa-btn-ghost h-8 px-3 text-xs">
                    返回日报
                  </button>
                }
              />
            </div>
          ) : (
            <>
              {/* 勾选汇总与费用分类小计条 */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {categoryBreakdown.length > 0 ? (
                    categoryBreakdown.map(([cat, amt]) => (
                      <span
                        key={cat}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-white px-2 py-0.5 text-slate-600"
                      >
                        <span>{cat}</span>
                        <strong className="font-mono tabular-nums text-slate-900">
                          ¥{amt.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                        </strong>
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400">勾选下方外勤记录计入本次报销</span>
                  )}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#0F8A5F]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  已报销记录自动排除
                </span>
              </div>

              <div className="divide-y divide-[#EDF2F7]">
                {reports.map((r) => {
                  const line = lines[r.id] || {
                    checked: false,
                    category: r.suggestedCategory,
                    amount: r.suggestedAmount,
                    remark: '',
                  };
                  const amountInvalid = line.checked && (!Number.isFinite(line.amount) || line.amount <= 0);
                  return (
                    <div
                      key={r.id}
                      className={`px-4 py-3 text-xs transition-colors ${line.checked ? 'bg-[#F8FAFF]/80' : 'bg-white'}`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <button
                            type="button"
                            aria-pressed={line.checked}
                            disabled={submitting}
                            onClick={() => patchLine(r.id, { checked: !line.checked })}
                            className="-m-2 shrink-0 rounded-lg p-2 text-[#2356D8] hover:bg-[#EEF3FF] focus-visible:outline-[#2356D8] active:scale-95"
                            aria-label={`选择 ${r.customerShort}`}
                          >
                            {line.checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-300" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] tabular-nums text-slate-500">{r.date}</span>
                              <span className="truncate font-semibold text-slate-900">{r.customerShort}</span>
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-medium text-[#0F8A5F]">
                                {r.workMode}
                              </span>
                              <span className="text-[11px] text-slate-400">{r.workType}</span>
                            </div>
                            <div className="mt-1 line-clamp-1 text-[11.5px] text-slate-500">{r.result || r.plan}</div>
                          </div>
                        </div>
                        {line.checked && (
                          <span
                            className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                              amountInvalid ? 'text-[#DC2626]' : 'text-[#1D46B8]'
                            }`}
                          >
                            ¥{Number(line.amount || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                          </span>
                        )}
                      </div>

                      <AnimatePresence initial={false}>
                        {line.checked && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                          >
                            <div className="grid grid-cols-1 gap-2 pt-2.5 sm:grid-cols-12 sm:pl-6">
                              <div className="sm:col-span-4">
                                <Select
                                  aria-label={`${r.customerShort} 费用类别`}
                                  disabled={submitting}
                                  className="w-full"
                                  value={line.category}
                                  onChange={(val) => patchLine(r.id, { category: val })}
                                  options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <InputNumber
                                  aria-label={`${r.customerShort} 报销金额`}
                                  disabled={submitting}
                                  min={0}
                                  precision={2}
                                  prefix="¥"
                                  status={amountInvalid ? 'error' : undefined}
                                  className="w-full tabular-nums"
                                  value={line.amount}
                                  onChange={(val) => patchLine(r.id, { amount: Number(val || 0) })}
                                />
                              </div>
                              <div className="sm:col-span-5">
                                <Input
                                  aria-label={`${r.customerShort} 费用说明`}
                                  disabled={submitting}
                                  value={line.remark}
                                  onChange={(e) => patchLine(r.id, { remark: e.target.value })}
                                  placeholder="交通 / 住宿明细说明"
                                />
                              </div>
                            </div>
                            {amountInvalid && (
                              <div className="mt-1.5 flex items-center gap-1 pl-6 text-[11px] font-medium text-[#DC2626]">
                                <AlertCircle className="h-3 w-3" />
                                请填写大于 0 的报销金额
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </DrawerSection>
      </div>
    </Drawer>
  );
};
