import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ContractApprovalModal } from '@/components/commerce/ContractApprovalModal';
import { createExpense } from '@/services/api/synergy.api';
import { getTodayStr } from '@/utils/date';
import { Select, Switch } from 'antd';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { AvatarChip } from '@/components/ui/StripeKit';
import { STANDARD_PRODUCT_CATALOG } from '@/mock/hubSeedData';
import { API_MODE } from '@/services/http';
import {
  generateIdempotencyKey,
  getCachedTemplateConfig,
  notifyWorkflowMutated,
  workflowApi,
  type WorkflowTemplateWithConfig,
} from '@/services/api/workflow.api';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { evaluateCondition, type WorkflowFormFieldConfig } from '@/services/api/workflowConfig.api';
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
    runtimeSettings,
    visibleCustomers: customers,
    visibleProjects: projects,
    pushToast,
    user,
  } = useOAStore();

  const navigate = useNavigate();
  const { staff: activeStaff } = useStaffDirectory(true);
  const expense = API_MODE === 'remote' && startTemplateModal?.code === 'wf_expense';
  const [expenseDate, setExpenseDate] = useState('');
  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [linkedProjectId, setLinkedProjectId] = useState('');
  const [amount, setAmount] = useState('');
  const [urgency, setUrgency] = useState('常规');
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [dynamicValues, setDynamicValues] = useState<Record<string, unknown>>({});
  const [selectedApprovers, setSelectedApprovers] = useState<Record<string, string[]>>({});
  const [ccUserIds, setCcUserIds] = useState<string[]>([]);
  const [hydratedConfig, setHydratedConfig] = useState<WorkflowTemplateWithConfig | null>(null);
  const [invalidKeys, setInvalidKeys] = useState<Record<string, boolean>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const focusField = (name: string) => {
    const field = Array.from(formRef.current?.querySelectorAll<HTMLElement>('[data-form-key]') ?? [])
      .find((item) => item.dataset.formKey === name);
    const control = field?.matches('input,textarea') ? field : field?.querySelector<HTMLElement>('input, textarea, button');
    control?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  };
  const submission = useRef<{ payload: string; key: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const redlinePct = runtimeSettings.defaultMarginRedlinePct;

  const resolvedTemplateConfig = useMemo<WorkflowTemplateWithConfig | null>(() => {
    if (!startTemplateModal) return null;
    const direct = startTemplateModal as WorkflowTemplateWithConfig;
    const cached = getCachedTemplateConfig(startTemplateModal.code);
    const hydrated = hydratedConfig?.code === startTemplateModal.code ? hydratedConfig : null;
    return {
      ...startTemplateModal,
      nodes: direct.nodes ?? hydrated?.nodes ?? cached?.nodes,
      formSchema: direct.formSchema ?? hydrated?.formSchema ?? cached?.formSchema ?? [],
      allowSelfSelectCc:
        direct.allowSelfSelectCc ?? hydrated?.allowSelfSelectCc ?? cached?.allowSelfSelectCc ?? true,
    };
  }, [startTemplateModal, hydratedConfig]);

  const formSchema: WorkflowFormFieldConfig[] = resolvedTemplateConfig?.formSchema || [];
  const allowSelfSelectCc = resolvedTemplateConfig?.allowSelfSelectCc !== false;

  const ccStaffOptions = useMemo(
    () =>
      activeStaff.map((emp) => ({
        value: emp.id,
        label: emp.name,
        dept: (emp.deptName || '').split('（')[0].split('/')[0].trim(),
        title: emp.title,
        searchText: `${emp.name} ${emp.username} ${emp.deptName} ${emp.title}`,
      })),
    [activeStaff]
  );

  useEffect(() => {
    if (!startTemplateModal) {
      setHydratedConfig(null);
      return;
    }
    const direct = startTemplateModal as WorkflowTemplateWithConfig;
    if (API_MODE !== 'remote' || direct.formSchema !== undefined || getCachedTemplateConfig(startTemplateModal.code)) {
      return;
    }
    let alive = true;
    workflowApi
      .listTemplates()
      .then((list) => {
        if (!alive) return;
        const found = list.find((t) => t.code === startTemplateModal.code) || null;
        if (found) setHydratedConfig(found);
      })
      .catch(() => {
        // ignore fallback hydration failure
      });
    return () => {
      alive = false;
    };
  }, [startTemplateModal]);

  const needsPricing = Boolean(
    startTemplateModal && PRICING_TEMPLATE_CODES.has(startTemplateModal.code)
  );
  const showCustomerBiz = isCustomerBizTemplate(startTemplateModal);
  const showAmountInput = needsAmountField(startTemplateModal) ||
    (!needsPricing && resolvedTemplateConfig?.nodes?.some(n => n.condition?.field === 'amount'));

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
    setSelectedApprovers({});
    setCcUserIds([]);
    const cachedCfg =
      (startTemplateModal as WorkflowTemplateWithConfig).formSchema ??
      getCachedTemplateConfig(startTemplateModal.code)?.formSchema ??
      [];
    const initDynamic: Record<string, unknown> = {};
    for (const f of cachedCfg) {
      if (f.type === 'switch') initDynamic[f.key] = false;
    }
    setDynamicValues(initDynamic);
    setInvalidKeys({});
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

  const isLowMargin = needsPricing && lines.length > 0 &&
    pricingSummary.marginRate < runtimeSettings.defaultMarginRedlinePct;
  const selectableNodes = (resolvedTemplateConfig?.nodes || []).flatMap((node, index) => {
    if (node.assigneeType !== 'INITIATOR_SELECT' || expense) return [];
    const { matched } = evaluateCondition(node.condition, {
      initiatorId: user?.id || '',
      amount: needsPricing ? pricingSummary.salesTotal : Number(amount || 0),
      urgent: urgency !== '常规',
      marginBelowRedline: needsPricing ? isLowMargin : Boolean(dynamicValues.marginBelowRedline),
    });
    return matched ? [{ key: node.id || String(index), label: node.label }] : [];
  });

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
    setInvalidKeys({});
    if (!title.trim()) {
      setInvalidKeys({ title: true });
      focusField('title');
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
      focusField('amount');
      pushToast('请填写有效金额', 'warning');
      return;
    }
    const effectiveCustomer = showCustomerBiz ? customerName || undefined : undefined;
    const effectiveProject = showCustomerBiz ? linkedProjectId || undefined : undefined;
    const fullRemark = urgency === '常规' ? remark : `[${urgency}] ${remark}`;

    // 校验动态表单必填字段
    for (const field of formSchema) {
      if (!field.required) continue;
      const val = dynamicValues[field.key];
      const empty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && !val.trim()) ||
        (field.type === 'number' && !Number.isFinite(Number(val)));
      if (empty) {
        setInvalidKeys({ [field.key]: true });
        focusField(`dynamic-${field.key}`);
        pushToast(`请填写「${field.label}」`, 'warning');
        return;
      }
    }

    const cleanedDynamicFormData: Record<string, unknown> = {};
    for (const field of formSchema) {
      const val = dynamicValues[field.key];
      if (val !== undefined && val !== '') {
        cleanedDynamicFormData[field.key] =
          field.type === 'number' ? Number(val) : val;
      }
    }

    if (needsPricing) cleanedDynamicFormData.marginBelowRedline = isLowMargin;
    if (selectableNodes.length) {
      const missing = selectableNodes.find(n => !selectedApprovers[n.key]?.length);
      if (missing) {
        focusField(`approver-${missing.key}`);
        pushToast(`请选择「${missing.label}」的处理人`, 'warning');
        return;
      }
      cleanedDynamicFormData.selectedApprovers = Object.fromEntries(
        selectableNodes.map(n => [n.key, selectedApprovers[n.key]])
      );
    }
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
        formData: Object.keys(cleanedDynamicFormData).length > 0 ? cleanedDynamicFormData : undefined,
        ccUserIds: allowSelfSelectCc && ccUserIds.length > 0 ? ccUserIds : undefined,
      };
      // 响应丢失时原样重试复用同一请求号，修改申请或重新打开抽屉才换号。
      const serialized = JSON.stringify(expense ? { ...payload, expenseDate, customerName } : payload);
      if (submission.current?.payload !== serialized) {
        submission.current = { payload: serialized, key: generateIdempotencyKey('start-' + startTemplateModal.code) };
      }
      if (expense) {
        if (!customerName.trim() || !expenseDate || !finalAmount || !/^\d+(\.\d{1,2})?$/.test(amount)) {
          focusField(!customerName.trim() ? 'customer' : !expenseDate ? 'expenseDate' : 'amount');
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



  return (
    <Drawer
      open={Boolean(startTemplateModal)}
      onClose={() => !submitting && openStartWorkflow(null)}
      title={startTemplateModal ? `发起 · ${startTemplateModal.name}` : ''}
      subtitle={
        startTemplateModal?.avgDays
          ? `平均耗时 ${startTemplateModal.avgDays}`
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
        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:pb-0">
          {needsPricing && lines.length > 0 ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs tabular-nums sm:w-auto sm:justify-start sm:gap-3">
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
        <form ref={formRef} aria-busy={submitting} onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
          <DrawerSection title="申请信息" icon={<FileText className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">{expense ? '报销类别' : '审批标题'} *</label>
                <input
                  aria-label={expense ? '报销类别' : '审批标题'}
                  data-form-key="title"
                  aria-invalid={!!invalidKeys.title}
                  required
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (invalidKeys.title) setInvalidKeys((prev) => ({ ...prev, title: false }));
                  }}
                  className={`oa-input ${invalidKeys.title ? 'oa-input-error' : ''}`}
                />
              </div>

              {expense && (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="space-y-1.5 font-medium text-slate-600">
                    <span>客户 *</span>
                    <input data-form-key="customer" className="oa-input" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                  </label>
                  <label className="space-y-1.5 font-medium text-slate-600">
                    <span>报销日期 *</span>
                    <input data-form-key="expenseDate" className="oa-input" required type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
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
                      aria-label="关联项目"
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
                      aria-label="客户"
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
                    data-form-key="amount"
                    aria-label={expense ? '报销金额（元）' : '涉及金额（元）'}
                    inputMode="decimal"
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
                  className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#E0E9FF]"
                >
                  <Plus className="h-3 w-3" />
                  添加明细行
                </button>
              }
            >
              {/* 手机端产品算价精工编辑列表 */}
              {lines.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFD] py-7 text-center">
                  <span className="text-xs text-slate-500">暂无产品报价明细</span>
                  <button
                    type="button"
                    onClick={() => setLines([makeDraftLine(0)])}
                    className="oa-btn-subtle h-8 px-3 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加第一条产品明细
                  </button>
                </div>
              ) : (
              <>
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
                          aria-label={`第 ${idx + 1} 行产品`}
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

                      <div className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[10.5px] font-medium text-slate-400">
                            数量 ({line.unit})
                          </label>
                          <input
                            aria-label={`第 ${idx + 1} 行数量`}
                            inputMode="numeric"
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
                              aria-label={`第 ${idx + 1} 行采购成本价`}
                              inputMode="decimal"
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
                              aria-label={`第 ${idx + 1} 行含税报价`}
                              inputMode="decimal"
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
                            className={rowMargin < redlinePct ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}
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
                    {lines.map((line, idx) => (
                      <tr key={line.id}>
                        <td className="px-2 py-2">
                          <Select
                            aria-label={`第 ${idx + 1} 行产品`}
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
                            aria-label={`第 ${idx + 1} 行数量`}
                            inputMode="numeric"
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
                            aria-label={`第 ${idx + 1} 行采购成本价`}
                            inputMode="decimal"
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
                            aria-label={`第 ${idx + 1} 行含税报价`}
                            inputMode="decimal"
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
                            aria-label={`删除第 ${idx + 1} 行明细`}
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
                  <div className="text-[10.5px] text-slate-400">综合毛利率（红线 {redlinePct}%）</div>
                  <div
                    className={`mt-0.5 font-bold tabular-nums ${
                      isLowMargin ? 'text-[#BE123C]' : 'text-[#0F8A5F]'
                    }`}
                  >
                    {pricingSummary.marginRate.toFixed(1)}% · {isLowMargin ? '低于红线' : '合规'}
                  </div>
                </div>
              </div>

              <AnimatePresence initial={false}>
                {isLowMargin && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, marginTop: 0 }}
                    animate={{ opacity: 1, height: 'auto', marginTop: 12 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-[#BE123C]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>当前报价综合毛利率低于 {redlinePct}%，提交后将流转分管总监复核。</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              </>
              )}
            </DrawerSection>
          )}

          {/* 动态配置表单字段 */}
          {formSchema.length > 0 && (
            <DrawerSection
              title="业务表单"
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              tone="indigo"
            >
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {formSchema.map((field) => {
                  const val = dynamicValues[field.key];
                  const isWide = field.type === 'textarea';
                  return (
                    <div key={field.key} data-form-key={`dynamic-${field.key}`} className={isWide ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
                      <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                        <span>
                          {field.label}
                          {field.required && <span className="ml-0.5 text-[#DC2626]">*</span>}
                        </span>
                        {field.unit && (
                          <span className="text-[11px] font-normal text-slate-400">
                            {field.unit}
                          </span>
                        )}
                      </label>

                      {field.type === 'text' && (
                        <input
                          aria-label={field.label}
                          aria-required={field.required}
                          aria-invalid={!!invalidKeys[field.key]}
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => {
                            setDynamicValues((prev) => ({ ...prev, [field.key]: e.target.value }));
                            if (invalidKeys[field.key]) setInvalidKeys((prev) => ({ ...prev, [field.key]: false }));
                          }}
                          placeholder={field.placeholder || `请输入${field.label}`}
                          className={`oa-input ${invalidKeys[field.key] ? 'oa-input-error' : ''}`}
                        />
                      )}

                      {field.type === 'textarea' && (
                        <textarea
                          aria-label={field.label}
                          aria-required={field.required}
                          aria-invalid={!!invalidKeys[field.key]}
                          rows={3}
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => {
                            setDynamicValues((prev) => ({ ...prev, [field.key]: e.target.value }));
                            if (invalidKeys[field.key]) setInvalidKeys((prev) => ({ ...prev, [field.key]: false }));
                          }}
                          placeholder={field.placeholder || `请输入${field.label}`}
                          className={`oa-input ${invalidKeys[field.key] ? 'oa-input-error' : ''}`}
                        />
                      )}

                      {field.type === 'number' && (
                        <div className="relative">
                          <input
                            aria-label={field.label}
                            aria-required={field.required}
                            aria-invalid={!!invalidKeys[field.key]}
                            type="number"
                            value={val !== undefined && val !== null ? String(val) : ''}
                            onChange={(e) => {
                              setDynamicValues((prev) => ({
                                ...prev,
                                [field.key]: e.target.value === '' ? '' : Number(e.target.value),
                              }));
                              if (invalidKeys[field.key]) setInvalidKeys((prev) => ({ ...prev, [field.key]: false }));
                            }}
                            placeholder={field.placeholder || '0'}
                            className={`oa-input tabular-nums ${field.unit ? 'pr-12' : ''} ${
                              invalidKeys[field.key] ? 'oa-input-error' : ''
                            }`}
                          />
                          {field.unit && (
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                              {field.unit}
                            </span>
                          )}
                        </div>
                      )}

                      {field.type === 'select' && (
                        <Select
                          aria-label={field.label}
                          aria-required={field.required}
                          aria-invalid={!!invalidKeys[field.key]}
                          status={invalidKeys[field.key] ? 'error' : undefined}
                          allowClear
                          className="w-full"
                          placeholder={field.placeholder || `请选择${field.label}`}
                          value={typeof val === 'string' && val ? val : undefined}
                          onChange={(nextVal) => {
                            setDynamicValues((prev) => ({ ...prev, [field.key]: nextVal ?? '' }));
                            if (invalidKeys[field.key]) setInvalidKeys((prev) => ({ ...prev, [field.key]: false }));
                          }}
                          options={(field.options || []).map((opt) => ({
                            value: opt,
                            label: opt,
                          }))}
                        />
                      )}

                      {field.type === 'date' && (
                        <input
                          aria-label={field.label}
                          aria-required={field.required}
                          aria-invalid={!!invalidKeys[field.key]}
                          type="date"
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => {
                            setDynamicValues((prev) => ({ ...prev, [field.key]: e.target.value }));
                            if (invalidKeys[field.key]) setInvalidKeys((prev) => ({ ...prev, [field.key]: false }));
                          }}
                          className={`oa-input tabular-nums ${invalidKeys[field.key] ? 'oa-input-error' : ''}`}
                        />
                      )}

                      {field.type === 'switch' && (
                        <div className="flex h-9 items-center">
                          <Switch
                            aria-label={field.label}
                            aria-required={field.required}
                            aria-invalid={!!invalidKeys[field.key]}
                            checked={Boolean(val)}
                            onChange={(checked) => {
                              setDynamicValues((prev) => ({ ...prev, [field.key]: checked }));
                              if (invalidKeys[field.key]) setInvalidKeys((prev) => ({ ...prev, [field.key]: false }));
                            }}
                          />
                        </div>
                      )}
                      {invalidKeys[field.key] && <p role="alert" className="mt-1 text-xs text-[#DC2626]">请填写{field.label}</p>}
                    </div>
                  );
                })}
              </div>
            </DrawerSection>
          )}

          <DrawerSection title="优先级与补充说明" icon={<CheckCircle2 className="h-3.5 w-3.5" />} tone="amber">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">紧急程度</label>
                <div className="flex gap-2">
                  {[
                    { lv: '常规', activeCls: 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm' },
                    { lv: '加急', activeCls: 'border-[#D97706] bg-[#D97706] text-white shadow-sm' },
                    { lv: '特急', activeCls: 'border-[#DC2626] bg-[#DC2626] text-white shadow-sm' },
                  ].map(({ lv, activeCls }) => (
                    <button
                      key={lv}
                      type="button"
                      aria-pressed={urgency === lv}
                      onClick={() => setUrgency(lv)}
                      className={`min-h-[36px] flex-1 rounded-full border px-3.5 py-1 text-xs font-medium transition active:scale-[0.98] sm:min-h-0 sm:flex-none ${
                        urgency === lv
                          ? activeCls
                          : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#C7D8FE] hover:text-[#2356D8]'
                      }`}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>

              {selectableNodes.map(({ key, label }) => (
                <div key={key} data-form-key={`approver-${key}`}>
                  <label className="mb-1.5 flex items-center gap-1.5 font-medium text-slate-600">
                    <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                    <span>
                      {label} <span className="text-[#DC2626]">*</span>
                    </span>
                  </label>
                  <Select
                    aria-label={label}
                    aria-required="true"
                    maxTagCount="responsive"
                    mode="multiple"
                    showSearch
                    allowClear
                    className="w-full"
                    placeholder="搜索并选择节点审批人"
                    optionFilterProp="searchText"
                    value={selectedApprovers[key] || []}
                    onChange={(ids: string[]) => setSelectedApprovers(prev => ({ ...prev, [key]: ids }))}
                    options={ccStaffOptions}
                    optionRender={(ori) => {
                      const data = ori.data as (typeof ccStaffOptions)[number];
                      return (
                        <div className="flex items-center justify-between gap-2 py-0.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <AvatarChip name={data.label} size="sm" />
                            <span className="truncate font-medium text-slate-900">{data.label}</span>
                          </div>
                          <span className="shrink-0 text-[10.5px] text-slate-400">
                            {data.dept} · {data.title}
                          </span>
                        </div>
                      );
                    }}
                  />
                </div>
              ))}
              {allowSelfSelectCc && (
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 font-medium text-slate-600">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    <span>抄送人（选填）</span>
                  </label>
                  <Select
                    mode="multiple"
                    showSearch
                    allowClear
                    className="w-full"
                    aria-label="抄送人"
                    placeholder="搜索并选择需要抄送的同事"
                    optionFilterProp="searchText"
                    value={ccUserIds}
                    onChange={(vals: string[]) => setCcUserIds(vals)}
                    options={ccStaffOptions}
                    optionRender={(ori) => {
                      const data = ori.data as (typeof ccStaffOptions)[number];
                      return (
                        <div className="flex items-center justify-between gap-2 py-0.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <AvatarChip name={data.label} size="sm" />
                            <span className="truncate font-medium text-slate-900">{data.label}</span>
                          </div>
                          <span className="shrink-0 text-[10.5px] text-slate-400">
                            {data.dept} · {data.title}
                          </span>
                        </div>
                      );
                    }}
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">申请说明</label>
                <textarea
                  rows={3}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  aria-label="补充说明"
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
