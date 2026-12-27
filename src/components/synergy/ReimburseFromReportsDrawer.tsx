import React, { useEffect, useMemo, useState } from 'react';
import { Input, InputNumber, Select } from 'antd';
import { CalendarDays, CheckSquare, Loader2, ReceiptText, Square } from 'lucide-react';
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
  const [submitting, setSubmitting] = useState(false);
  const [reports, setReports] = useState<ReimbursableDailyReportItem[]>([]);
  const [projectId, setProjectId] = useState<string | undefined>(undefined);
  const [lines, setLines] = useState<Record<string, DraftExpenseLine>>({});

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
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
          pushToast(err instanceof Error ? err.message : '读取可报销外勤日报失败', 'error');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, month, visibleDailyReports, pushToast]);

  const checkedList = useMemo(() => reports.filter((r) => lines[r.id]?.checked), [lines, reports]);
  const totalAmount = useMemo(
    () => Number(checkedList.reduce((sum, r) => sum + Number(lines[r.id]?.amount || 0), 0).toFixed(2)),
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
      [id]: { ...(prev[id] || { checked: true, category: '市内交通费', amount: 80, remark: '' }), ...patch },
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
          <div className="flex items-center gap-3 text-xs text-slate-600">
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
          <div className="flex items-center gap-2">
            <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost h-8 text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={loading || submitting || checkedList.length === 0}
              onClick={() => void handleSubmit()}
              className="oa-btn-brand h-8 text-xs disabled:opacity-45"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ReceiptText className="h-3.5 w-3.5" />}
              <span>{submitting ? '生成中...' : '一键生成报销单'}</span>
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
            placeholder="选择归属商机或项目，便于核算项目净毛利"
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
              <button type="button" onClick={toggleAll} className="inline-flex items-center gap-1 text-xs font-medium text-[#2356D8] hover:underline">
                {allChecked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
                <span>{allChecked ? '取消全选' : '全选'}</span>
              </button>
            ) : null
          }
        >
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#2356D8]" />
              <span>正在拉取外勤记录...</span>
            </div>
          ) : reports.length === 0 ? (
            <div className="py-6">
              <EmptyState icon={<ReceiptText className="h-5 w-5" />} title={`${month} 暂无未报销现场上门日报`} />
            </div>
          ) : (
            <div className="divide-y divide-[#EDF2F7]">
              {reports.map((r) => {
                const line = lines[r.id] || {
                  checked: false,
                  category: r.suggestedCategory,
                  amount: r.suggestedAmount,
                  remark: '',
                };
                return (
                  <div key={r.id} className={`space-y-2.5 px-4 py-3 text-xs transition ${line.checked ? 'bg-[#F8FAFF]' : 'bg-white'}`}>
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => patchLine(r.id, { checked: !line.checked })}
                        className="mt-0.5 shrink-0 text-[#2356D8]"
                        aria-label={`选择 ${r.customerShort}`}
                      >
                        {line.checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-300" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] tabular-nums text-slate-500">{r.date}</span>
                          <span className="font-semibold text-slate-900">{r.customerShort}</span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-medium text-[#0F8A5F]">{r.workMode}</span>
                          <span className="text-[11px] text-slate-400">{r.workType}</span>
                        </div>
                        <div className="mt-1 line-clamp-1 text-[11.5px] text-slate-500">{r.result || r.plan}</div>
                      </div>
                    </div>

                    {line.checked && (
                      <div className="grid grid-cols-1 gap-2 pl-6 sm:grid-cols-12">
                        <div className="sm:col-span-4">
                          <Select
                            size="small"
                            className="w-full"
                            value={line.category}
                            onChange={(val) => patchLine(r.id, { category: val })}
                            options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <InputNumber
                            size="small"
                            min={0}
                            precision={2}
                            prefix="¥"
                            className="w-full tabular-nums"
                            value={line.amount}
                            onChange={(val) => patchLine(r.id, { amount: Number(val || 0) })}
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <Input
                            size="small"
                            value={line.remark}
                            onChange={(e) => patchLine(r.id, { remark: e.target.value })}
                            placeholder="交通/住宿明细说明"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </DrawerSection>
      </div>
    </Drawer>
  );
};
