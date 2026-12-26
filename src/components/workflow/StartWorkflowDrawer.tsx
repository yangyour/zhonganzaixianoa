import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ContractApprovalModal } from '@/components/commerce/ContractApprovalModal';
import { createExpense } from '@/services/api/synergy.api';
import { getTodayStr } from '@/utils/date';
import { Select } from 'antd';
import { AlertTriangle, Calculator, CheckCircle2, FileText, Loader2, Plus, Trash2 } from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { STANDARD_PRODUCT_CATALOG } from '@/mock/hubSeedData';
import { API_MODE } from '@/services/http';
import { generateIdempotencyKey, notifyWorkflowMutated, workflowApi } from '@/services/api/workflow.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { EquipmentLineItem, WorkflowTemplate } from '@/types/oa';

const PRICING_TEMPLATE_CODES = new Set([
  'wf_price_approval',
  'wf_sales_contract',
  'wf_purchase_contract',
  'wf_sales_loan',
]);

const CUSTOMER_BIZ_CATEGORIES = new Set([
  '客户档案',
  '销售管理',
  '商务管理',
  '经营管理',
  '交付服务',
]);

const CUSTOMER_BIZ_EXTRA_CODES = new Set(['wf_followup']);

const AMOUNT_CATEGORIES = new Set(['销售管理', '商务管理', '经营管理']);

const AMOUNT_EXTRA_CODES = new Set(['wf_expense', 'wf_delivery', 'wf_test', 'wf_hr_promote']);

function isCustomerBizTemplate(tpl: WorkflowTemplate | null): boolean {
  if (!tpl) return false;
  return CUSTOMER_BIZ_CATEGORIES.has(tpl.category) || CUSTOMER_BIZ_EXTRA_CODES.has(tpl.code);
}

function needsAmountField(tpl: WorkflowTemplate | null): boolean {
  if (!tpl || PRICING_TEMPLATE_CODES.has(tpl.code)) return false;
  return AMOUNT_CATEGORIES.has(tpl.category) || AMOUNT_EXTRA_CODES.has(tpl.code);
}

function getRemarkPlaceholder(tpl: WorkflowTemplate): string {
  switch (tpl.code) {
    case 'wf_info_release':
      return '填写发布内容要点、面向范围或补充说明';
    case 'wf_expense':
      return '填写费用明细、出差或招待事由及票据说明';
    case 'wf_training':
      return '填写培训主题、讲师安排、参训对象及课时计划';
    case 'wf_work_report':
    case 'wf_weekly':
      return '填写本期工作进展、关键成果与下阶段计划';
    case 'wf_task':
      return '填写任务目标、协同部门与期望完成时间';
    case 'wf_followup':
      return '填写客户沟通要点、推进事项及后续计划';
    case 'wf_kpi':
      return '填写考核周期、核心指标项及评分说明';
    case 'wf_hr_onboard':
    case 'wf_hr_promote':
      return '填写人员信息、评估结论及生效说明';
    case 'wf_price_approval':
      return '补充特价理由、折扣依据或原厂批复说明';
    case 'wf_sales_contract':
    case 'wf_purchase_contract':
      return '补充合同条款、账期说明或用印交付要求';
    case 'wf_pay_apply':
    case 'wf_receipt_flow':
    case 'wf_receipt_check':
    case 'wf_pay_check':
    case 'wf_cheque':
      return '填写收付款事由、对公账户核对或核销说明';
    default:
      break;
  }
  switch (tpl.category) {
    case '客户档案':
      return '填写客户变更原因、设备 SN 信息或交接说明';
    case '交付服务':
      return '填写实施范围、故障现象、巡检排期或验收说明';
    case '经营管理':
      return '填写维保周期、续费范围或客户经营计划说明';
    case '商务管理':
      return '补充借测周期、出入库或退换货处理说明';
    case '销售管理':
      return '补充项目背景、商务条件或审批要点';
    default:
      return '填写申请事由、使用范围或补充说明';
  }
}

interface DraftLine {
  id: string;
  catalogId: string;
  brand: string;
  productName: string;
  model: string;
  spec: string;
  unit: string;
  qty: number;
  costPrice: number;
  unitPrice: number;
  isStrategic: boolean;
}

function makeDraftLine(catalogIdx = 0): DraftLine {
  const cat = STANDARD_PRODUCT_CATALOG[catalogIdx % STANDARD_PRODUCT_CATALOG.length];
  return {
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    catalogId: cat.id,
    brand: cat.brand,
    productName: cat.productName,
    model: cat.model,
    spec: cat.spec,
    unit: cat.unit,
    qty: 2,
    costPrice: cat.costPrice,
    unitPrice: cat.listPrice,
    isStrategic: cat.isStrategic,
  };
}

export const StartWorkflowDrawer: React.FC = () => {
  const { isMobile } = useViewport();
  const {
    startTemplateModal,
    startWorkflowPreset,
    openStartWorkflow,
    startNewWorkflow,
    visibleCustomers: customers,
    visibleProjects: projects,
    pushToast,
    user,
  } = useOAStore();

  const navigate = useNavigate();
  const expense = API_MODE === 'remote' && startTemplateModal?.code === 'wf_expense';
  const [expenseDate, setExpenseDate] = useState('');
  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [linkedProjectId, setLinkedProjectId] = useState('');
  const [amount, setAmount] = useState('');
  const [urgency, setUrgency] = useState('常规');
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const submission = useRef<{ payload: string; key: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const needsPricing = Boolean(
    startTemplateModal && PRICING_TEMPLATE_CODES.has(startTemplateModal.code)
  );
  const showCustomerBiz = isCustomerBizTemplate(startTemplateModal);
  const showAmountInput = needsAmountField(startTemplateModal);

  // 报价和交付要从业务单据选择实际项目、产品和交付单。
  const businessPage = API_MODE === 'remote' && startTemplateModal
    ? ({ wf_price_approval: '/application/sales/priceApprovalAnalysis',
         wf_delivery: '/application/consign/projectDeliveryOverview' } as Record<string, string>)[startTemplateModal.code]
    : undefined;
  useEffect(() => {
    if (businessPage) {
      openStartWorkflow(null);
      navigate(businessPage);
    }
  }, [businessPage, navigate, openStartWorkflow]);

  useEffect(() => {
    submission.current = null;
    if (!startTemplateModal) return;
    const customerBiz = isCustomerBizTemplate(startTemplateModal);
    setExpenseDate(getTodayStr());
    setTitle(expense ? '' : startWorkflowPreset?.title || `${user?.name || '向望俊'}-${startTemplateModal.name}`);
    setCustomerName(
      startWorkflowPreset?.customerName || (customerBiz && API_MODE !== 'remote' ? customers[0]?.name || '' : '')
    );
    setLinkedProjectId(customerBiz ? startWorkflowPreset?.linkedProjectId || '' : '');
    setAmount(startWorkflowPreset?.amount ? String(startWorkflowPreset.amount) : '');
    setUrgency('常规');
    setRemark(startWorkflowPreset?.remark || '');
    setSubmitting(false);
    if (PRICING_TEMPLATE_CODES.has(startTemplateModal.code)) {
      setLines(API_MODE === 'remote' ? [] : [makeDraftLine(0), makeDraftLine(2)]);
    } else {
      setLines([]);
    }
  }, [startTemplateModal, startWorkflowPreset, user?.id]);

  const projectOptions = useMemo(
    () =>
      projects.map((p) => ({
        value: p.id,
        label: `[${p.code}] ${p.name}`,
        customerName: p.customerName,
        expectedAmount: p.expectedAmount,
        stage: p.stage,
        searchText: `${p.code} ${p.name} ${p.customerName}`,
      })),
    [projects]
  );

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: c.name,
        label: c.name,
        tier: c.tier,
        industry: c.industry1,
        searchText: `${c.name} ${c.shortName || ''} ${c.code} ${c.tier}`,
      })),
    [customers]
  );

  const catalogOptions = useMemo(
    () =>
      STANDARD_PRODUCT_CATALOG.map((c) => ({
        value: c.id,
        label: `[${c.brand}] ${c.productName} (${c.model})`,
        brand: c.brand,
        productName: c.productName,
        model: c.model,
        listPrice: c.listPrice,
        searchText: `${c.brand} ${c.productName} ${c.model} ${c.spec}`,
      })),
    []
  );

  const pricingSummary = useMemo(() => {
    const salesTotal = lines.reduce((s, l) => s + Math.max(0, l.qty) * Math.max(0, l.unitPrice), 0);
    const costTotal = lines.reduce((s, l) => s + Math.max(0, l.qty) * Math.max(0, l.costPrice), 0);
    const grossProfit = salesTotal - costTotal;
    const marginRate = salesTotal > 0 ? Number(((grossProfit / salesTotal) * 100).toFixed(1)) : 0;
    return { salesTotal, costTotal, grossProfit, marginRate };
  }, [lines]);

  const handleProjectChange = (pid: string | undefined) => {
    const nextPid = pid || '';
    setLinkedProjectId(nextPid);
    const prj = projects.find((p) => p.id === nextPid);
    if (prj) {
      setCustomerName(prj.customerName);
      if (!needsPricing || lines.length === 0) {
        setAmount(String(prj.expectedAmount));
      }
      if (startTemplateModal) {
        setTitle(`${prj.name} - ${startTemplateModal.name}`);
      }
    }
  };

  const updateLine = (id: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const changeLineCatalog = (id: string, catalogId: string) => {
    const cat = STANDARD_PRODUCT_CATALOG.find((c) => c.id === catalogId);
    if (!cat) return;
    updateLine(id, {
      catalogId: cat.id,
      brand: cat.brand,
      productName: cat.productName,
      model: cat.model,
      spec: cat.spec,
      unit: cat.unit,
      costPrice: cat.costPrice,
      unitPrice: cat.listPrice,
      isStrategic: cat.isStrategic,
    });
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!startTemplateModal || submitting) return;
    if (!title.trim()) {
      pushToast(expense ? '请填写报销类别' : '请填写审批标题', 'warning');
      return;
    }

    const equipmentItems: EquipmentLineItem[] | undefined =
      needsPricing && lines.length > 0
        ? lines.map((l) => ({
            id: l.id,
            brand: l.brand,
            productName: l.productName,
            invoiceName: `${l.brand}${l.productName.slice(0, 6)}`,
            model: l.model,
            spec: l.spec,
            unit: l.unit,
            qty: Math.max(1, l.qty),
            costPrice: Math.max(0, l.costPrice),
            unitPrice: Math.max(0, l.unitPrice),
            taxRate: 13,
            isStrategic: l.isStrategic,
            serviceType: '原厂3年维保',
            serviceYears: 3,
          }))
        : undefined;

    const finalAmount =
      equipmentItems && equipmentItems.length > 0
        ? pricingSummary.salesTotal
        : showAmountInput && amount
        ? Number(amount)
        : undefined;

    if (finalAmount !== undefined && (!Number.isFinite(finalAmount) || finalAmount < 0)) {
      pushToast('请填写有效金额', 'warning');
      return;
    }
    const effectiveCustomer = showCustomerBiz ? customerName || undefined : undefined;
    const effectiveProject = showCustomerBiz ? linkedProjectId || undefined : undefined;
    const fullRemark = urgency === '常规' ? remark : `[${urgency}] ${remark}`;

    setSubmitting(true);
    try {
      const payload = {
        templateId: startTemplateModal.id,
        templateCode: startTemplateModal.code,
        templateName: startTemplateModal.name,
        title: title.trim(),
        customerName: effectiveCustomer,
        amount: finalAmount,
        linkedProjectId: effectiveProject,
        marginRate: equipmentItems ? pricingSummary.marginRate : undefined,
        items: equipmentItems,
        urgency,
        remark: fullRemark,
      };
      // 响应丢失时原样重试复用同一请求号，修改申请或重新打开抽屉才换号。
      const serialized = JSON.stringify(expense ? { ...payload, expenseDate, customerName } : payload);
      if (submission.current?.payload !== serialized) {
        submission.current = { payload: serialized, key: generateIdempotencyKey('start-' + startTemplateModal.code) };
      }
      if (expense) {
        if (!customerName.trim() || !expenseDate || !finalAmount || !/^\d+(\.\d{1,2})?$/.test(amount)) {
          pushToast('请填写客户、日期和有效报销金额', 'warning');
          return;
        }
        const { data } = await createExpense({
          date: expenseDate, customer: customerName, category: title.trim(), applicant: user?.name || '',
          amount: finalAmount, remark: fullRemark, idempotencyKey: submission.current.key,
        });
        if (!data.workflowId) throw new Error('未确认审批结果，请核对报销单');
        notifyWorkflowMutated();
        openStartWorkflow(null);
        pushToast(`报销单 ${data.docNo} · ${data.status}`, 'success');
        return;
      }
      const created = await workflowApi.startInstance({
        ...payload,
        idempotencyKey: submission.current.key,
      });

      if (API_MODE === 'remote') {
        notifyWorkflowMutated();
        openStartWorkflow(null);
        pushToast(`已发起「${startTemplateModal.name}」${created.docNo ? `（${created.docNo}）` : ''}`, 'success');
      } else {
        startNewWorkflow({
          template: startTemplateModal,
          title: title.trim(),
          customerName: effectiveCustomer,
          amount: finalAmount,
          linkedProjectId: effectiveProject,
          marginRate: equipmentItems ? pricingSummary.marginRate : undefined,
          items: equipmentItems,
          remark: fullRemark,
        });
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '流程提交失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (businessPage) return null;
  if (API_MODE === 'remote' && (startTemplateModal?.code === 'wf_purchase_contract' ||
      (startTemplateModal?.code === 'wf_sales_contract' && !startWorkflowPreset))) {
    return (
      <ContractApprovalModal
        purchase={startTemplateModal.code === 'wf_purchase_contract'}
        onClose={() => openStartWorkflow(null)}
        onSubmitted={() => { notifyWorkflowMutated(); openStartWorkflow(null); }}
      />
    );
  }

  const isLowMargin = needsPricing && lines.length > 0 && pricingSummary.marginRate < 18;

  return (
    <Drawer
      open={Boolean(startTemplateModal)}
      onClose={() => !submitting && openStartWorkflow(null)}
      title={startTemplateModal ? `发起 · ${startTemplateModal.name}` : ''}
      subtitle={
        startTemplateModal
          ? `平均耗时 ${startTemplateModal.avgDays || '1.0天'}`
          : ''
      }
      badge={
        startTemplateModal ? (
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {startTemplateModal.category}
          </span>
        ) : undefined
      }
      tone={isLowMargin ? 'rose' : 'brand'}
      widthClass={needsPricing ? 'max-w-4xl' : 'max-w-xl'}
      allowFullscreen={!isMobile}
      bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
      footer={
        <div className="flex w-full flex-col gap-2.5 pb-[env(safe-area-inset-bottom)] sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:pb-0">
          {needsPricing && lines.length > 0 ? (
            <div className="flex w-full items-center justify-between gap-2 text-xs tabular-nums sm:w-auto sm:justify-start sm:gap-3">
              <span className="text-slate-500">
                含税合计{' '}
                <strong className="text-sm text-[#2356D8]">
                  ¥{pricingSummary.salesTotal.toLocaleString('zh-CN')}
                </strong>
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                  isLowMargin
                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                    : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                }`}
              >
                {isLowMargin ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                毛利率 {pricingSummary.marginRate.toFixed(1)}%
              </span>
            </div>
          ) : (
            <span className="hidden sm:inline" />
          )}
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              disabled={submitting}
              onClick={() => openStartWorkflow(null)}
              className="oa-btn-ghost h-10 flex-1 text-xs sm:h-8 sm:flex-none"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="oa-btn-brand h-10 flex-[1.5] text-xs sm:h-8 sm:flex-none"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {submitting ? '提交中' : '提交审批'}
            </button>
          </div>
        </div>
      }
    >
      {startTemplateModal && (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
          <DrawerSection title="申请信息" icon={<FileText className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">{expense ? '报销类别' : '审批标题'} *</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="oa-input"
                />
              </div>

              {expense && (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="space-y-1.5 font-medium text-slate-600">
                    <span>客户 *</span>
                    <input className="oa-input" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                  </label>
                  <label className="space-y-1.5 font-medium text-slate-600">
                    <span>报销日期 *</span>
                    <input className="oa-input" required type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
                  </label>
                </div>
              )}
              {showCustomerBiz && (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">关联商机项目</label>
                    <Select
                      allowClear
                      showSearch
                      className="w-full"
                      placeholder="搜索项目编号或名称"
                      value={linkedProjectId || undefined}
                      onChange={handleProjectChange}
                      optionFilterProp="searchText"
                      options={projectOptions}
                      optionRender={(oriOption) => {
                        const data = oriOption.data as (typeof projectOptions)[number];
                        return (
                          <div className="flex items-center justify-between gap-2 py-0.5">
                            <span className="truncate font-medium text-slate-800">{data.label}</span>
                            <span className="shrink-0 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] tabular-nums text-slate-500">
                              {data.stage}
                            </span>
                          </div>
                        );
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">关联客户</label>
                    <Select
                      allowClear
                      showSearch
                      className="w-full"
                      placeholder="搜索客户名称"
                      value={customerName || undefined}
                      onChange={(v) => setCustomerName(v || '')}
                      optionFilterProp="searchText"
                      options={customerOptions}
                      optionRender={(oriOption) => {
                        const data = oriOption.data as (typeof customerOptions)[number];
                        return (
                          <div className="flex items-center justify-between gap-2 py-0.5">
                            <span className="truncate font-medium text-slate-800">{data.label}</span>
                            <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                              {data.tier}
                            </span>
                          </div>
                        );
                      }}
                    />
                  </div>
                </div>
              )}

              {showAmountInput && (
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">
                    {startTemplateModal.code === 'wf_expense' ? '报销金额（元）' : '涉及金额（元）'}
                  </label>
                  <input
                    type="number"
                    min={expense ? 0.01 : 0}
                    step="0.01"
                    required={expense}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={expense ? '0.00' : '选填'}
                    className="oa-input tabular-nums"
                  />
                </div>
              )}
            </div>
          </DrawerSection>

          {/* 标准产品设备算价明细 */}
          {needsPricing && (
            <DrawerSection
              title="产品报价与毛利核算"
              icon={<Calculator className="h-3.5 w-3.5" />}
              tone={isLowMargin ? 'rose' : 'emerald'}
              extra={
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, makeDraftLine(prev.length)])}
                  className="inline-flex items-center gap-1 rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#E0E9FF]"
                >
                  <Plus className="h-3 w-3" />
                  添加明细行
                </button>
              }
            >
              {/* 手机端产品算价精工编辑列表 */}
              <div className="-mx-4 divide-y divide-[#EDF2F7] border-y border-[#EDF2F7] md:hidden">
                {lines.map((line, idx) => {
                  const rowTotal = Math.max(0, line.qty) * Math.max(0, line.unitPrice);
                  const rowCost = Math.max(0, line.qty) * Math.max(0, line.costPrice);
                  const rowMargin = rowTotal > 0 ? ((rowTotal - rowCost) / rowTotal) * 100 : 0;
                  return (
                    <div key={line.id} className="space-y-2.5 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] font-mono text-[11px] font-bold text-[#1D46B8]">
                          {idx + 1}
                        </span>
                        <Select
                          size="middle"
                          showSearch
                          popupMatchSelectWidth={false}
                          className="min-w-0 flex-1"
                          value={line.catalogId}
                          onChange={(val) => changeLineCatalog(line.id, val)}
                          optionFilterProp="searchText"
                          options={catalogOptions}
                        />
                        <button
                          type="button"
                          disabled={lines.length <= 1}
                          onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                          aria-label="删除明细行"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-slate-400">
                            数量 ({line.unit})
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={line.qty}
                            onChange={(e) =>
                              updateLine(line.id, { qty: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="h-9 w-full min-w-0 appearance-none rounded-lg border border-[#D8E0EB] bg-white px-2.5 text-right text-xs tabular-nums outline-none focus:border-[#2356D8] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-slate-400">
                            采购成本价
                          </label>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                              ¥
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={line.costPrice}
                              onChange={(e) =>
                                updateLine(line.id, { costPrice: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="h-9 w-full min-w-0 appearance-none rounded-lg border border-[#D8E0EB] bg-white pl-5 pr-2 text-right text-xs tabular-nums text-slate-600 outline-none focus:border-[#2356D8] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-slate-400">
                            含税报价
                          </label>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                              ¥
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateLine(line.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="h-9 w-full min-w-0 appearance-none rounded-lg border border-[#D8E0EB] bg-white pl-5 pr-2 text-right text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-[#2356D8] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] tabular-nums">
                        <span className="text-slate-500">
                          单行毛利{' '}
                          <strong
                            className={rowMargin < 18 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}
                          >
                            {rowMargin.toFixed(1)}%
                          </strong>
                        </span>
                        <span className="font-bold text-[#2356D8]">
                          小计 ¥{rowTotal.toLocaleString('zh-CN')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 平板与桌面端算价表格 */}
              <div className="hidden overflow-x-auto border-y border-[#EDF2F7] md:block">
                <table className="w-full min-w-[722px] table-fixed text-left text-[11.5px]">
                  <colgroup>
                    <col className="min-w-[260px]" />
                    <col className="w-[82px]" />
                    <col className="w-[116px]" />
                    <col className="w-[116px]" />
                    <col className="w-[104px]" />
                    <col className="w-[44px]" />
                  </colgroup>
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-2 py-2">标准产品 / 型号</th>
                      <th className="w-[82px] whitespace-nowrap px-2 py-2 text-right">数量</th>
                      <th className="w-[116px] whitespace-nowrap px-2 py-2 text-right">采购成本价</th>
                      <th className="w-[116px] whitespace-nowrap px-2 py-2 text-right">含税报价</th>
                      <th className="w-[104px] whitespace-nowrap px-2 py-2 text-right">行小计</th>
                      <th className="w-[44px] whitespace-nowrap px-1.5 py-2 text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {lines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-2 py-2">
                          <Select
                            size="small"
                            showSearch
                            popupMatchSelectWidth={false}
                            className="w-full"
                            value={line.catalogId}
                            onChange={(val) => changeLineCatalog(line.id, val)}
                            optionFilterProp="searchText"
                            options={catalogOptions}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={1}
                            value={line.qty}
                            onChange={(e) =>
                              updateLine(line.id, { qty: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-full min-w-0 appearance-none rounded border border-[#D8E0EB] px-2 py-1 text-right tabular-nums outline-none focus:border-[#2356D8] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            value={line.costPrice}
                            onChange={(e) =>
                              updateLine(line.id, { costPrice: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full min-w-0 appearance-none rounded border border-[#D8E0EB] px-2 py-1 text-right tabular-nums text-slate-500 outline-none focus:border-[#2356D8] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            value={line.unitPrice}
                            onChange={(e) =>
                              updateLine(line.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full min-w-0 appearance-none rounded border border-[#D8E0EB] px-2 py-1 text-right font-semibold tabular-nums text-slate-900 outline-none focus:border-[#2356D8] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-[#2356D8]">
                          ¥{(line.qty * line.unitPrice).toLocaleString('zh-CN')}
                        </td>
                        <td className="px-1.5 py-2 text-center">
                          <button
                            type="button"
                            disabled={lines.length <= 1}
                            onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                            className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-4 sm:gap-4">
                <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-2 sm:bg-transparent sm:p-0">
                  <div className="text-[10.5px] text-slate-400">含税销售总额</div>
                  <div className="mt-0.5 font-bold tabular-nums text-[#2356D8]">
                    ¥{pricingSummary.salesTotal.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-2 sm:bg-transparent sm:p-0">
                  <div className="text-[10.5px] text-slate-400">估算采购成本</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-slate-700">
                    ¥{pricingSummary.costTotal.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-2 sm:bg-transparent sm:p-0">
                  <div className="text-[10.5px] text-slate-400">预估毛利额</div>
                  <div className="mt-0.5 font-bold tabular-nums text-[#0F8A5F]">
                    ¥{pricingSummary.grossProfit.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-2 sm:bg-transparent sm:p-0">
                  <div className="text-[10.5px] text-slate-400">综合毛利率（红线 18%）</div>
                  <div
                    className={`mt-0.5 font-bold tabular-nums ${
                      isLowMargin ? 'text-[#BE123C]' : 'text-[#0F8A5F]'
                    }`}
                  >
                    {pricingSummary.marginRate.toFixed(1)}% · {isLowMargin ? '低于红线' : '合规'}
                  </div>
                </div>
              </div>

              {isLowMargin && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-[#BE123C]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>当前报价综合毛利率低于 18%，提交后将流转分管总监复核。</span>
                </div>
              )}
            </DrawerSection>
          )}

          <DrawerSection title="优先级与补充说明" icon={<CheckCircle2 className="h-3.5 w-3.5" />} tone="amber">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">紧急程度</label>
                <div className="flex gap-2">
                  {['常规', '加急', '特急'].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setUrgency(lv)}
                      className={`min-h-[36px] flex-1 rounded-full border px-3.5 py-1 text-xs font-medium transition sm:min-h-0 sm:flex-none ${
                        urgency === lv
                          ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                          : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#C7D8FE] hover:text-[#2356D8]'
                      }`}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">申请说明</label>
                <textarea
                  rows={3}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder={getRemarkPlaceholder(startTemplateModal)}
                  className="oa-input"
                />
              </div>
            </div>
          </DrawerSection>
        </form>
      )}
    </Drawer>
  );
};
