/**
 * 业务规则中心统一 API 服务（双模 mock | remote）
 * 严格遵循 docs/config-platform-contract.md 第 3、4、5 节接口契约：
 * - 通用业务规则集：GET/PUT /admin/rules/sets/:key，只读 GET /rules/public/:key
 * - 毛利红线矩阵：CRUD /admin/rules/margin-redlines，只读 GET /sales/margin-redlines
 * - 全局单号引擎：GET/PUT /admin/rules/numbering，预览 POST /admin/rules/numbering/:bizType/preview
 * - 制式合同模板：CRUD /admin/rules/contract-templates，只读 GET /commerce/contract-templates
 * - 原厂品牌矩阵：CRUD /admin/rules/vendors，只读 GET /rules/public/vendors
 * - 通用工作日历：GET /rules/public/calendar?year=YYYY，PUT /admin/rules/calendar
 */
import { API_MODE, request } from '@/services/http';
import { getNowMinuteStr } from '@/utils/date';

export const BUSINESS_RULES_ENDPOINTS = {
  adminRuleSet: (key: string) => `/admin/rules/sets/${encodeURIComponent(key)}`,
  publicRuleSet: (key: string) => `/rules/public/${encodeURIComponent(key)}`,
  adminMarginRedlines: '/admin/rules/margin-redlines',
  adminMarginRedlineById: (id: string) => `/admin/rules/margin-redlines/${encodeURIComponent(id)}`,
  publicMarginRedlines: '/sales/margin-redlines',
  adminNumbering: '/admin/rules/numbering',
  adminNumberingByBiz: (bizType: string) => `/admin/rules/numbering/${encodeURIComponent(bizType)}`,
  adminNumberingPreview: (bizType: string) =>
    `/admin/rules/numbering/${encodeURIComponent(bizType)}/preview`,
  adminContractTemplates: '/admin/rules/contract-templates',
  adminContractTemplateById: (id: string) =>
    `/admin/rules/contract-templates/${encodeURIComponent(id)}`,
  publicContractTemplates: '/commerce/contract-templates',
  adminVendors: '/admin/rules/vendors',
  adminVendorByCode: (code: string) => `/admin/rules/vendors/${encodeURIComponent(code)}`,
  publicVendors: '/rules/public/vendors',
  publicCalendar: (year: number) => `/rules/public/calendar?year=${encodeURIComponent(String(year))}`,
  adminCalendar: '/admin/rules/calendar',
  legalRedlines: '/rules/legal_redlines',
  laborCostRates: '/rules/labor-cost-rates',
} as const;

export type BusinessRuleKey =
  | 'pricing'
  | 'commerce'
  | 'delivery'
  | 'serviceticket'
  | 'crm'
  | 'calendar'
  | 'hr'
  | 'kpi'
  | 'legal_redlines'
  | 'sales_renewal_ops'
  | 'custom_fields';

// ============================================================================
// 一、数据类型定义（契约第 3、4、5 节）
// ============================================================================

export interface MarginRedlineItem {
  id: string;
  productLine: string; // '' 表示全产品线默认
  vendorBrand: string; // '' 表示全品牌默认
  minMarginPct: number; // 百分比，如 18 表示 18%
  enabled: boolean;
  remark: string;
  updatedAt?: string;
}

export type UpsertMarginRedlinePayload = Omit<MarginRedlineItem, 'id' | 'updatedAt'>;

export interface PricingRuleSet {
  defaultMarginRedlinePct: number;
  specialDiscountThresholdPct: number;
  defaultTaxRate: number;
  taxRateOptions: number[];
  requireVoucherForSpecial: boolean;
  businessTypeOptions: string[];
  serviceTypeOptions: string[];
  paymentTermPresets: string[];
}

export interface NumberingRuleItem {
  bizType: string;
  bizName: string;
  prefix: string;
  dateFormat: string; // 'YYYYMMDD' | 'YYYYMM' | 'YYYY' | 'NONE'
  separator: string; // '-' | '' | '_'
  seqDigits: number; // 4..8
  samplePreview: string;
  updatedAt?: string;
}

export type UpdateNumberingRulePayload = Pick<
  NumberingRuleItem,
  'prefix' | 'dateFormat' | 'separator' | 'seqDigits'
> & { bizName?: string };

export interface ContractPaymentMilestone {
  name: string;
  ratio: number;
  trigger: string;
}

export interface ContractClauseItem {
  title: string;
  content: string;
}

export interface ContractTemplateItem {
  id: string;
  code: string;
  name: string;
  templateType: 'sales' | 'service' | 'custom';
  isDefault: boolean;
  enabled: boolean;
  companyName: string;
  taxNo: string;
  bankName: string;
  bankAccount: string;
  sealText: string;
  sealCode: string;
  paymentMilestones: ContractPaymentMilestone[];
  clauses: ContractClauseItem[];
  updatedAt?: string;
}

export type UpsertContractTemplatePayload = Omit<ContractTemplateItem, 'id' | 'updatedAt'>;

export interface CommerceRuleSet {
  overdueWarningDays: number;
  purchaseOverdueWarningDays: number;
  defaultInvoiceType: string;
  invoiceTypeOptions: Array<{ label: string; taxRate: number }>;
  warehouseOptions: string[];
  warrantyYearOptions: number[];
  discountAlertThresholdPct?: number;
  abnormalContractTypes?: string[];
  contractRejectCategories?: string[];
}

export interface VendorMasterItem {
  vendorCode: string;
  displayName: string;
  aliases: string[];
  tierTargetAmount: number; // 代理保级产值门槛（元）
  requiredCertsCount: number; // 代理持证人数门槛
  isStrategic: boolean;
  sortOrder: number;
  enabled: boolean;
}

export type UpsertVendorMasterPayload = VendorMasterItem;

export interface DeliveryRuleSet {
  kcpRequiredGrades: string[];
  gradeThresholdsWan: { ss: number; s: number; a: number };
  requireReviewApprovalBeforePush: boolean;
  riskNoticeTitles: string[];
  overdueRiskBucketsDays?: number[];
  deliveryChecklist: Array<{
    key: string;
    stage: '启动' | '执行' | '收尾';
    label: string;
    required: boolean;
  }>;
  testChecklist: Array<{
    key: string;
    stage: '启动' | '执行' | '收尾';
    label: string;
    required: boolean;
  }>;
}

export interface ServiceTicketRuleSet {
  slaByPriority: Array<{
    priority: '紧急' | '高优' | '常规';
    responseMinutes: number;
    resolveHours: number;
  }>;
  categories: string[];
  mspCategories: string[];
  quickReplies: string[];
  defaultAssigneeId: string;
  defaultAssigneeName: string;
  warrantyNoticeDays: number;
}

export interface CrmChannelRuleSet {
  customerSilenceDays: number;
  leadRecycleDays: number;
  channelInactiveWarnDays: number;
  channelRebateRates: Array<{
    level: string;
    rebatePct: number;
    defaultTargetWan: number;
    creditDays: number;
  }>;
}

export interface WorkCalendarDay {
  date: string; // YYYY-MM-DD
  dayType: 'HOLIDAY' | 'WORKDAY';
  label: string;
}

export interface WorkCalendarPayload {
  year: number;
  days: WorkCalendarDay[];
  dailyReportDeadline: string;
  dailyReportBackfillDays: number;
  autoRemindMissingReport: boolean;
}

export interface HrRuleSet {
  probationMonthsDefault: number;
  certExpiryWarnDays: number;
  certExpiryCriticalDays: number;
  annualLeaveTiers: Array<{ minYears: number; days: number }>;
  perfGradeThresholds: Array<{ grade: string; minScore: number; targetRatioPct: number }>;
  nineBoxCutoffs: {
    compHigh: number;
    compMid: number;
    perfHighGrades: string[];
    perfMidGrades: string[];
  };
  competencyWeights: number[];
}

export interface KpiRuleSet {
  maxUncappedRatePct: number;
  coverageAlertMultiplier: number;
  enforceBaselineFloor: boolean;
  gradeBands: Array<{ grade: string; minScore: number; color: string }>;
}

export interface SalesRenewalOpsRuleSet {
  weightedPoolWeights: {
    mustWin: number;
    controllable: number;
    participate: number;
    lead: number;
  };
  projectBizModes: string[];
  projectSourceModes: string[];
  projectStaleWarnDays: number;
  enableUrgeNotify: boolean;
  renewalExpiryWindows: number[];
  renewalAutoMailEnabled: boolean;
  renewalAutoMailLeadDays: number;
  renewalStaleWarnDays: number;
  renewalStagePcts: {
    coverage: number;
    quote: number;
    signed: number;
  };
  renewalLostReasons: string[];
  loanDefaultDays: number;
  loanOverdueWarnDays: number;
  loanDefaultDepositPct: number;
  loanRequirePresalesApproval: boolean;
  testWorkorderStages: Array<{
    code: string;
    label: string;
    slaDays: number;
  }>;
}

export type CustomFieldEntityKey =
  | 'customer'
  | 'channel'
  | 'project'
  | 'contract'
  | 'loan'
  | 'renewal'
  | 'delivery'
  | 'ticket';

export type CustomFieldControlType = 'text' | 'textarea' | 'number' | 'select' | 'date' | 'switch';

export interface CustomFieldDefinition {
  id: string;
  key: string;
  label: string;
  type: CustomFieldControlType;
  required: boolean;
  showInTable: boolean;
  enabled: boolean;
  placeholder?: string;
  unit?: string;
  options?: string[];
  sortOrder: number;
}

export interface CustomFieldSchemaRuleSet {
  entities: Record<CustomFieldEntityKey, CustomFieldDefinition[]>;
}

// ============================================================================
// 二、安全默认值与本地 Mock 初始数据
// ============================================================================

export const DEFAULT_PRICING_RULE_SET: PricingRuleSet = {
  defaultMarginRedlinePct: 18,
  specialDiscountThresholdPct: 80,
  defaultTaxRate: 13,
  taxRateOptions: [13, 9, 6, 0],
  requireVoucherForSpecial: true,
  businessTypeOptions: ['自产', '过单'],
  serviceTypeOptions: ['我司服务', '原厂服务', '总代服务', '第三方服务', '无服务'],
  paymentTermPresets: ['30%预付/60%到货/10%验收', '货到30天全款', '100%预付'],
};

export const DEFAULT_COMMERCE_RULE_SET: CommerceRuleSet = {
  overdueWarningDays: 7,
  purchaseOverdueWarningDays: 7,
  defaultInvoiceType: '数电专票 13%',
  invoiceTypeOptions: [
    { label: '数电专票 13%', taxRate: 13 },
    { label: '数电专票 6%', taxRate: 6 },
    { label: '数电普票 13%', taxRate: 13 },
    { label: '数电普票 6%', taxRate: 6 },
    { label: '免税发票 0%', taxRate: 0 },
  ],
  warehouseOptions: ['深圳总部主仓', '华东分仓', '项目直发仓'],
  warrantyYearOptions: [1, 2, 3, 5],
  discountAlertThresholdPct: 75,
  abnormalContractTypes: ['特价低折扣', '非标法务条款', '超长账期', '先货后款', '渠道主体变更'],
  contractRejectCategories: ['厂家原因', '商务原因', '渠道原因'],
};

export const DEFAULT_DELIVERY_RULE_SET: DeliveryRuleSet = {
  kcpRequiredGrades: ['SS', 'S', 'A'],
  gradeThresholdsWan: { ss: 200, s: 100, a: 50 },
  requireReviewApprovalBeforePush: true,
  riskNoticeTitles: ['交付总监', '技术总监', '销售经理'],
  overdueRiskBucketsDays: [3, 7, 15, 30],
  deliveryChecklist: [
    { key: 'dlv_kickoff', stage: '启动', label: '项目启动会纪要与干系人确认', required: true },
    { key: 'dlv_topology', stage: '启动', label: '现场网络拓扑与上架环境核查', required: true },
    { key: 'dlv_install', stage: '执行', label: '硬件上架通电与策略联调测试', required: true },
    { key: 'dlv_training', stage: '执行', label: '客户运维团队现场培训签到', required: false },
    { key: 'dlv_report', stage: '收尾', label: '终验报告客户盖章回传归档', required: true },
  ],
  testChecklist: [
    { key: 'tst_plan', stage: '启动', label: 'POC 测试方案与验收标准双方确认', required: true },
    { key: 'tst_env', stage: '执行', label: '测试样机部署与业务流量接入', required: true },
    { key: 'tst_summary', stage: '收尾', label: '测试总结报告签字及样机回收', required: true },
  ],
};

export const DEFAULT_SERVICE_TICKET_RULE_SET: ServiceTicketRuleSet = {
  slaByPriority: [
    { priority: '紧急', responseMinutes: 15, resolveHours: 4 },
    { priority: '高优', responseMinutes: 30, resolveHours: 8 },
    { priority: '常规', responseMinutes: 120, resolveHours: 24 },
  ],
  categories: ['网络中断', '安全告警', '硬件故障', '策略变更', '日常巡检', '账号权限'],
  mspCategories: ['安全监测告警', '主机防护异常', '防火墙策略调优', '定期漏洞扫描'],
  quickReplies: [
    '已收到工单，工程师正在接入排查，15 分钟内同步初步定位结果。',
    '已完成策略调整与连通性复测，请客户侧确认业务已恢复正常。',
    '备件已从总部主仓发出，顺丰单号随后补录，预计次日送达现场。',
  ],
  defaultAssigneeId: '',
  defaultAssigneeName: '值班工程师',
  warrantyNoticeDays: 90,
};

export const DEFAULT_CRM_RULE_SET: CrmChannelRuleSet = {
  customerSilenceDays: 30,
  leadRecycleDays: 30,
  channelInactiveWarnDays: 14,
  channelRebateRates: [
    { level: '核心总代', rebatePct: 8, defaultTargetWan: 500, creditDays: 45 },
    { level: '金牌代理', rebatePct: 6, defaultTargetWan: 200, creditDays: 30 },
    { level: '银牌代理', rebatePct: 4, defaultTargetWan: 80, creditDays: 15 },
    { level: '认证伙伴', rebatePct: 2, defaultTargetWan: 30, creditDays: 7 },
  ],
};

export const DEFAULT_HR_RULE_SET: HrRuleSet = {
  probationMonthsDefault: 3,
  certExpiryWarnDays: 120,
  certExpiryCriticalDays: 30,
  annualLeaveTiers: [
    { minYears: 0, days: 5 },
    { minYears: 10, days: 10 },
    { minYears: 20, days: 15 },
  ],
  perfGradeThresholds: [
    { grade: 'S', minScore: 95, targetRatioPct: 10 },
    { grade: 'A', minScore: 85, targetRatioPct: 25 },
    { grade: 'B+', minScore: 78, targetRatioPct: 35 },
    { grade: 'B', minScore: 70, targetRatioPct: 25 },
    { grade: 'C', minScore: 0, targetRatioPct: 5 },
  ],
  nineBoxCutoffs: {
    compHigh: 85,
    compMid: 72,
    perfHighGrades: ['S', 'A'],
    perfMidGrades: ['B+', 'B'],
  },
  competencyWeights: [20, 20, 20, 20, 20],
};

export const DEFAULT_KPI_RULE_SET: KpiRuleSet = {
  maxUncappedRatePct: 130,
  coverageAlertMultiplier: 1.5,
  enforceBaselineFloor: true,
  gradeBands: [
    { grade: 'S', minScore: 100, color: '#0F8A5F' },
    { grade: 'A', minScore: 90, color: '#2356D8' },
    { grade: 'B+', minScore: 80, color: '#0E7490' },
    { grade: 'B', minScore: 70, color: '#D97706' },
    { grade: 'C', minScore: 0, color: '#DC2626' },
  ],
};

export const DEFAULT_SALES_RENEWAL_OPS_RULE_SET: SalesRenewalOpsRuleSet = {
  weightedPoolWeights: {
    mustWin: 90,
    controllable: 60,
    participate: 30,
    lead: 10,
  },
  projectBizModes: ['自产', '支撑', '过单'],
  projectSourceModes: ['选型', '替换', '协同'],
  projectStaleWarnDays: 14,
  enableUrgeNotify: true,
  renewalExpiryWindows: [30, 60, 90, 120],
  renewalAutoMailEnabled: true,
  renewalAutoMailLeadDays: 90,
  renewalStaleWarnDays: 14,
  renewalStagePcts: {
    coverage: 20,
    quote: 50,
    signed: 100,
  },
  renewalLostReasons: ['价格偏高', '切换竞品', '客户停用设备', '预算取消', '原厂直签', '渠道流失'],
  loanDefaultDays: 30,
  loanOverdueWarnDays: 7,
  loanDefaultDepositPct: 30,
  loanRequirePresalesApproval: true,
  testWorkorderStages: [
    { code: 'not_started', label: '未开始', slaDays: 2 },
    { code: 'requirement', label: '需求/方案确认', slaDays: 3 },
    { code: 'testing', label: '技术测试', slaDays: 10 },
    { code: 'report', label: '测试报告', slaDays: 3 },
    { code: 'review', label: '测试复核', slaDays: 2 },
    { code: 'mail', label: '邮件推送', slaDays: 1 },
    { code: 'done', label: '完成', slaDays: 0 },
  ],
};

export const DEFAULT_CUSTOM_FIELD_SCHEMA: CustomFieldSchemaRuleSet = {
  entities: {
    customer: [
      { id: 'cf-cust-1', key: 'security_level', label: '等保级别', type: 'select', required: false, showInTable: true, enabled: true, options: ['等保二级', '等保三级', '关基单位', '常规企业'], sortOrder: 1 },
      { id: 'cf-cust-2', key: 'budget_cycle', label: '年度预算窗口', type: 'select', required: false, showInTable: false, enabled: true, options: ['Q1 立项', 'Q2 立项', 'Q3 预算编制', 'Q4 突击采购'], sortOrder: 2 },
    ],
    channel: [
      { id: 'cf-chn-1', key: 'core_region_coverage', label: '重点覆盖地市', type: 'text', required: false, showInTable: true, enabled: true, placeholder: '如 深圳、东莞、惠州', sortOrder: 1 },
      { id: 'cf-chn-2', key: 'vendor_auth_code', label: '原厂授权编号', type: 'text', required: false, showInTable: false, enabled: true, placeholder: '输入原厂伙伴识别码', sortOrder: 2 },
    ],
    project: [
      { id: 'cf-proj-1', key: 'bid_platform', label: '招采平台来源', type: 'select', required: false, showInTable: false, enabled: true, options: ['政采云', '深圳公共资源交易中心', '企业自采平台', '单一来源'], sortOrder: 1 },
      { id: 'cf-proj-2', key: 'competitor_brand', label: '主要竞争品牌', type: 'text', required: false, showInTable: true, enabled: true, placeholder: '如 奇安信 / 天融信 / 华三', sortOrder: 2 },
      { id: 'cf-proj-3', key: 'need_poc_loan', label: '是否需要借测样机', type: 'switch', required: false, showInTable: false, enabled: true, sortOrder: 3 },
    ],
    contract: [
      { id: 'cf-con-1', key: 'customer_po_no', label: '客户 PO 编号', type: 'text', required: false, showInTable: true, enabled: true, placeholder: '填写客户内部采购订单号', sortOrder: 1 },
      { id: 'cf-con-2', key: 'special_clause_note', label: '特殊履约备注', type: 'textarea', required: false, showInTable: false, enabled: true, placeholder: '记录验收或质保补充约定', sortOrder: 2 },
    ],
    loan: [
      { id: 'cf-loan-1', key: 'shipping_tracking_no', label: '物流快递单号', type: 'text', required: false, showInTable: true, enabled: true, placeholder: '顺丰 / 德邦单号', sortOrder: 1 },
    ],
    renewal: [
      { id: 'cf-ren-1', key: 'renew_decision_month', label: '预计续费立项月份', type: 'date', required: false, showInTable: false, enabled: true, sortOrder: 1 },
    ],
    delivery: [
      { id: 'cf-del-1', key: 'onsite_contact_phone', label: '机房现场联系人', type: 'text', required: false, showInTable: false, enabled: true, placeholder: '姓名及联系电话', sortOrder: 1 },
    ],
    ticket: [
      { id: 'cf-tkt-1', key: 'affected_device_count', label: '影响终端/设备数', type: 'number', required: false, showInTable: true, enabled: true, unit: '台', sortOrder: 1 },
    ],
  },
};

export const DEFAULT_WORK_CALENDAR_PAYLOAD = (year = new Date().getFullYear()): WorkCalendarPayload => ({
  year,
  days: [
    { date: `${year}-01-01`, dayType: 'HOLIDAY', label: '元旦' },
    { date: `${year}-05-01`, dayType: 'HOLIDAY', label: '劳动节' },
    { date: `${year}-10-01`, dayType: 'HOLIDAY', label: '国庆节' },
    { date: `${year}-10-02`, dayType: 'HOLIDAY', label: '国庆节' },
    { date: `${year}-10-03`, dayType: 'HOLIDAY', label: '国庆节' },
  ],
  dailyReportDeadline: '20:00',
  dailyReportBackfillDays: 7,
  autoRemindMissingReport: true,
});

export const DEFAULT_MARGIN_REDLINES: MarginRedlineItem[] = [
  {
    id: 'mr-global-default',
    productLine: '',
    vendorBrand: '',
    minMarginPct: 18,
    enabled: true,
    remark: '全司默认毛利红线基线',
    updatedAt: '2026-12-20 10:00',
  },
  {
    id: 'mr-sangfor-af',
    productLine: '下一代防火墙',
    vendorBrand: '深信服',
    minMarginPct: 20,
    enabled: true,
    remark: '深信服网关核心毛利线',
    updatedAt: '2026-12-21 14:20',
  },
  {
    id: 'mr-huawei-switch',
    productLine: '数通交换机',
    vendorBrand: '华为',
    minMarginPct: 15,
    enabled: true,
    remark: '华为硬件集采竞争红线',
    updatedAt: '2026-12-21 16:05',
  },
  {
    id: 'mr-ipg-dlp',
    productLine: '终端数据防泄密',
    vendorBrand: 'IP-guard',
    minMarginPct: 26,
    enabled: true,
    remark: '高毛利终端软件授权线',
    updatedAt: '2026-12-22 09:30',
  },
  {
    id: 'mr-security-svc',
    productLine: '安全维保服务',
    vendorBrand: '',
    minMarginPct: 35,
    enabled: true,
    remark: '自有技术交付与续保服务基线',
    updatedAt: '2026-12-22 11:15',
  },
];

export function buildNumberingSample(
  rule: Pick<NumberingRuleItem, 'prefix' | 'dateFormat' | 'separator' | 'seqDigits'>,
  date = new Date()
): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  let dateToken = '';
  switch (rule.dateFormat) {
    case 'YYYYMMDD':
      dateToken = `${yyyy}${mm}${dd}`;
      break;
    case 'YYYYMM':
      dateToken = `${yyyy}${mm}`;
      break;
    case 'YYYY':
      dateToken = yyyy;
      break;
    default:
      dateToken = '';
      break;
  }
  const digits = Math.max(4, Math.min(8, Math.round(Number(rule.seqDigits) || 4)));
  const seqToken = '1'.padStart(digits, '0');
  const sep = rule.separator ?? '-';
  return [rule.prefix.trim(), dateToken, seqToken].filter(Boolean).join(sep);
}

const RAW_DEFAULT_NUMBERING_RULES: Array<Omit<NumberingRuleItem, 'samplePreview'>> = [
  {
    bizType: 'sales_contract',
    bizName: '销售合同',
    prefix: 'ZA-XS',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'purchase_contract',
    bizName: '采购合同',
    prefix: 'ZA-CG',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'renewal_contract',
    bizName: '续费合同',
    prefix: 'ZA-XF',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'price_approval',
    bizName: '价格审批',
    prefix: 'JGSP',
    dateFormat: 'YYYYMM',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'delivery_order',
    bizName: '交付单',
    prefix: 'JF',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'test_order',
    bizName: '测试单',
    prefix: 'CS',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'ticket_400',
    bizName: '400工单',
    prefix: 'GD400',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'workflow',
    bizName: '通用流程',
    prefix: 'WF',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
  {
    bizType: 'employee_no',
    bizName: '员工工号',
    prefix: 'ZA',
    dateFormat: 'NONE',
    separator: '',
    seqDigits: 4,
    updatedAt: '2026-12-20 09:30',
  },
];

export const DEFAULT_NUMBERING_RULES: NumberingRuleItem[] = RAW_DEFAULT_NUMBERING_RULES.map((r) => ({
  ...r,
  samplePreview: buildNumberingSample(r),
}));

export const DEFAULT_CONTRACT_TEMPLATES: ContractTemplateItem[] = [
  {
    id: 'tpl-sales-standard',
    code: 'sales',
    name: '网络安全产品购销及技术服务合同',
    templateType: 'sales',
    isDefault: true,
    enabled: true,
    companyName: '深圳市众安信息技术有限公司',
    taxNo: '91440300MA5D88291X',
    bankName: '招商银行深圳高新园支行',
    bankAccount: '7559 3218 0910 801',
    sealText: '合同专用章',
    sealCode: '4403052026008912',
    paymentMilestones: [
      { name: '首付款', ratio: 30, trigger: '本合同生效后 5 个工作日内' },
      { name: '到货款', ratio: 60, trigger: '设备运抵指定机房并签收后 10 个工作日内' },
      { name: '验收尾款', ratio: 10, trigger: '终验合格且乙方开具全额增值税专用发票后' },
    ],
    clauses: [
      {
        title: '交付验收与质保服务',
        content:
          '乙方按约定工期完成设备供货、上架调试及验收文档移交；质保期内提供 7×24 小时 400 热线响应、故障备件先行置换及定期安全巡检服务。',
      },
      {
        title: '知识产权与原厂授权',
        content:
          '乙方保证所供软件及硬件产品均为原厂正版授权，不存在第三方知识产权纠纷；如因授权瑕疵造成甲方损失，由乙方承担相应责任。',
      },
      {
        title: '保密义务与生效条款',
        content:
          '双方对本合同所涉价格、网络拓扑及业务信息承担保密义务。本合同自双方盖章或电子用印之日起生效，电子签章文本与纸质原件具有同等法律效力。',
      },
    ],
    updatedAt: '2026-12-20 14:00',
  },
  {
    id: 'tpl-service-standard',
    code: 'service',
    name: '年度安全运维与技术维保服务合同',
    templateType: 'service',
    isDefault: true,
    enabled: true,
    companyName: '深圳市众安信息技术有限公司',
    taxNo: '91440300MA5D88291X',
    bankName: '招商银行深圳高新园支行',
    bankAccount: '7559 3218 0910 801',
    sealText: '合同专用章',
    sealCode: '4403052026008913',
    paymentMilestones: [
      { name: '服务启动款', ratio: 50, trigger: '合同生效后 7 个工作日内' },
      { name: '中期巡检款', ratio: 30, trigger: '完成半年度安全巡检并出具报告后 10 个工作日内' },
      { name: '年度结算款', ratio: 20, trigger: '服务期满终验合格且开具全额发票后 10 个工作日内' },
    ],
    clauses: [
      {
        title: '服务等级与响应承诺',
        content:
          '乙方提供 7×24 小时 400 热线及专属技术群支持，紧急故障 15 分钟内响应、4 小时内出具处置方案，保障核心安全设施稳定运行。',
      },
      {
        title: '定期巡检与报告交付',
        content:
          '乙方按季度对甲方纳入维保范围的安全设备开展健康检查、策略核查与版本加固，并向甲方提交书面巡检报告。',
      },
      {
        title: '保密义务与生效条款',
        content:
          '双方对本合同所涉网络资产清单、日志及配置信息承担保密义务。本合同自双方盖章或电子用印之日起生效，电子签章文本与纸质原件具有同等法律效力。',
      },
    ],
    updatedAt: '2026-12-20 14:05',
  },
];

export const DEFAULT_VENDORS: VendorMasterItem[] = [
  {
    vendorCode: 'sangfor',
    displayName: '深信服',
    aliases: ['sangfor', '深信服科技'],
    tierTargetAmount: 8_000_000,
    requiredCertsCount: 8,
    isStrategic: true,
    sortOrder: 1,
    enabled: true,
  },
  {
    vendorCode: 'huawei',
    displayName: '华为',
    aliases: ['huawei', '华为技术'],
    tierTargetAmount: 10_000_000,
    requiredCertsCount: 10,
    isStrategic: true,
    sortOrder: 2,
    enabled: true,
  },
  {
    vendorCode: 'tencentcloud',
    displayName: '腾讯云',
    aliases: ['tencentcloud', '腾讯', 'Tencent Cloud'],
    tierTargetAmount: 3_000_000,
    requiredCertsCount: 4,
    isStrategic: false,
    sortOrder: 3,
    enabled: true,
  },
  {
    vendorCode: 'aliyun',
    displayName: '阿里云',
    aliases: ['aliyun', '阿里', 'Alibaba Cloud'],
    tierTargetAmount: 3_000_000,
    requiredCertsCount: 4,
    isStrategic: false,
    sortOrder: 4,
    enabled: true,
  },
  {
    vendorCode: 'topsec',
    displayName: '天融信',
    aliases: ['topsec'],
    tierTargetAmount: 2_000_000,
    requiredCertsCount: 3,
    isStrategic: false,
    sortOrder: 5,
    enabled: true,
  },
  {
    vendorCode: 'anheng',
    displayName: '安恒',
    aliases: ['anheng', 'DBAppSecurity', '安恒信息'],
    tierTargetAmount: 2_000_000,
    requiredCertsCount: 3,
    isStrategic: false,
    sortOrder: 6,
    enabled: true,
  },
  {
    vendorCode: 'chaitin',
    displayName: '长亭',
    aliases: ['chaitin', '雷池', '长亭科技'],
    tierTargetAmount: 2_600_000,
    requiredCertsCount: 4,
    isStrategic: true,
    sortOrder: 7,
    enabled: true,
  },
  {
    vendorCode: 'qingteng',
    displayName: '青藤云',
    aliases: ['qingteng', '青藤'],
    tierTargetAmount: 1_500_000,
    requiredCertsCount: 2,
    isStrategic: false,
    sortOrder: 8,
    enabled: true,
  },
  {
    vendorCode: 'ipguard',
    displayName: 'IP-guard',
    aliases: ['ipguard', 'IPG', '溢信', 'IP Guard'],
    tierTargetAmount: 3_000_000,
    requiredCertsCount: 4,
    isStrategic: true,
    sortOrder: 9,
    enabled: true,
  },
  {
    vendorCode: 'h3c',
    displayName: '华三',
    aliases: ['h3c', '新华三'],
    tierTargetAmount: 2_000_000,
    requiredCertsCount: 3,
    isStrategic: false,
    sortOrder: 10,
    enabled: true,
  },
  {
    vendorCode: 'cisco',
    displayName: '思科',
    aliases: ['cisco'],
    tierTargetAmount: 1_500_000,
    requiredCertsCount: 2,
    isStrategic: false,
    sortOrder: 11,
    enabled: true,
  },
  {
    vendorCode: 'hillstone',
    displayName: '山石网科',
    aliases: ['hillstone', '山石'],
    tierTargetAmount: 1_200_000,
    requiredCertsCount: 2,
    isStrategic: false,
    sortOrder: 12,
    enabled: true,
  },
  {
    vendorCode: 'kstar',
    displayName: '科士达',
    aliases: ['kstar'],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 13,
    enabled: true,
  },
  {
    vendorCode: 'secsmart',
    displayName: '闪捷',
    aliases: ['secsmart'],
    tierTargetAmount: 1_000_000,
    requiredCertsCount: 2,
    isStrategic: false,
    sortOrder: 14,
    enabled: true,
  },
  {
    vendorCode: 'ankki',
    displayName: '昂楷',
    aliases: ['ankki'],
    tierTargetAmount: 800_000,
    requiredCertsCount: 1,
    isStrategic: false,
    sortOrder: 15,
    enabled: true,
  },
  {
    vendorCode: 'jit',
    displayName: '吉大正元',
    aliases: ['jit'],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 16,
    enabled: true,
  },
  {
    vendorCode: 'paraview',
    displayName: '派拉',
    aliases: ['paraview'],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 17,
    enabled: true,
  },
  {
    vendorCode: 'dji',
    displayName: '大疆',
    aliases: ['dji'],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 18,
    enabled: true,
  },
  {
    vendorCode: 'hanteyun',
    displayName: '瀚特云',
    aliases: ['hanteyun'],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 19,
    enabled: true,
  },
  {
    vendorCode: 'wenting',
    displayName: '文亭',
    aliases: ['wenting'],
    tierTargetAmount: 0,
    requiredCertsCount: 0,
    isStrategic: false,
    sortOrder: 20,
    enabled: true,
  },
];

// ============================================================================
// 三、Mock 持久化与公共读缓存
// ============================================================================

const STORAGE_PREFIX = 'zhonganoa_business_rules_v1_';
const PUBLIC_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  value: T;
  at: number;
}

const publicRuleCache = new Map<string, CacheEntry<unknown>>();
let publicRedlinesCache: CacheEntry<MarginRedlineItem[]> | null = null;
let publicTemplatesCache: CacheEntry<ContractTemplateItem[]> | null = null;
let publicVendorsCache: CacheEntry<VendorMasterItem[]> | null = null;

function notifyRuleUpdated(key: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('zhonganoa:rules-updated', { detail: { key } }));
  }
}

export function invalidateBusinessRulesCache(key?: string) {
  if (!key) {
    publicRuleCache.clear();
    publicRedlinesCache = null;
    publicTemplatesCache = null;
    publicVendorsCache = null;
    return;
  }
  publicRuleCache.delete(key);
  if (key === 'margin-redlines' || key === 'pricing') {
    publicRedlinesCache = null;
    publicRuleCache.delete('pricing');
  }
  if (key === 'contract-templates' || key === 'commerce') {
    publicTemplatesCache = null;
    publicRuleCache.delete('commerce');
  }
  if (key === 'vendors') {
    publicVendorsCache = null;
  }
}

function readMockStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return structuredCloneFallback(fallback);
    const parsed = JSON.parse(raw) as T;
    return parsed ?? structuredCloneFallback(fallback);
  } catch {
    return structuredCloneFallback(fallback);
  }
}

function writeMockStorage<T>(key: string, value: T) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function structuredCloneFallback<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function getDefaultRuleSetByKey(key: string): unknown {
  switch (key) {
    case 'pricing':
      return DEFAULT_PRICING_RULE_SET;
    case 'commerce':
      return DEFAULT_COMMERCE_RULE_SET;
    case 'delivery':
      return DEFAULT_DELIVERY_RULE_SET;
    case 'serviceticket':
      return DEFAULT_SERVICE_TICKET_RULE_SET;
    case 'crm':
      return DEFAULT_CRM_RULE_SET;
    case 'hr':
      return DEFAULT_HR_RULE_SET;
    case 'kpi':
      return DEFAULT_KPI_RULE_SET;
    case 'calendar':
      return DEFAULT_WORK_CALENDAR_PAYLOAD();
    case 'legal_redlines':
      return DEFAULT_LEGAL_REDLINE_RULE_SET;
    case 'sales_renewal_ops':
      return DEFAULT_SALES_RENEWAL_OPS_RULE_SET;
    case 'custom_fields':
      return DEFAULT_CUSTOM_FIELD_SCHEMA;
    default:
      return {};
  }
}

export function getSalesRenewalOpsRulesSync(): SalesRenewalOpsRuleSet {
  const stored = readMockStorage<SalesRenewalOpsRuleSet>('set_sales_renewal_ops', DEFAULT_SALES_RENEWAL_OPS_RULE_SET);
  return {
    ...DEFAULT_SALES_RENEWAL_OPS_RULE_SET,
    ...stored,
    weightedPoolWeights: {
      ...DEFAULT_SALES_RENEWAL_OPS_RULE_SET.weightedPoolWeights,
      ...(stored?.weightedPoolWeights || {}),
    },
    renewalStagePcts: {
      ...DEFAULT_SALES_RENEWAL_OPS_RULE_SET.renewalStagePcts,
      ...(stored?.renewalStagePcts || {}),
    },
  };
}

export function getCustomFieldsForEntitySync(entity: CustomFieldEntityKey): CustomFieldDefinition[] {
  const stored = readMockStorage<CustomFieldSchemaRuleSet>('set_custom_fields', DEFAULT_CUSTOM_FIELD_SCHEMA);
  const list = stored?.entities?.[entity] ?? DEFAULT_CUSTOM_FIELD_SCHEMA.entities[entity] ?? [];
  return [...list].filter((f) => f.enabled !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

function unwrapRulePayload<T>(raw: unknown, fallback?: T): T {
  const base =
    raw && typeof raw === 'object' && 'payload' in raw && (raw as { payload?: unknown }).payload && typeof (raw as { payload?: unknown }).payload === 'object'
      ? (raw as { payload: T }).payload
      : (raw as T);
  if (
    fallback &&
    typeof fallback === 'object' &&
    !Array.isArray(fallback) &&
    base &&
    typeof base === 'object' &&
    !Array.isArray(base)
  ) {
    return { ...fallback, ...base };
  }
  return (base ?? fallback) as T;
}

// ============================================================================
// 四、通用业务规则集读写 API
// ============================================================================

export async function getRuleSet<T>(key: BusinessRuleKey | string, fallback?: T): Promise<T> {
  const resolvedFallback = (fallback ?? getDefaultRuleSetByKey(key)) as T;
  if (API_MODE !== 'remote') {
    const stored = readMockStorage<T>(`set_${key}`, resolvedFallback);
    return unwrapRulePayload<T>(stored, resolvedFallback);
  }
  try {
    const res = await request<T | { payload: T }>(BUSINESS_RULES_ENDPOINTS.adminRuleSet(key), {
      method: 'GET',
    });
    const parsed = unwrapRulePayload<T>(res.data, resolvedFallback);
    writeMockStorage(`set_${key}`, parsed);
    return parsed;
  } catch {
    const stored = readMockStorage<T>(`set_${key}`, resolvedFallback);
    return unwrapRulePayload<T>(stored, resolvedFallback);
  }
}

export async function saveRuleSet<T>(key: BusinessRuleKey | string, payload: T): Promise<T> {
  if (API_MODE !== 'remote') {
    writeMockStorage(`set_${key}`, payload);
    invalidateBusinessRulesCache(key);
    notifyRuleUpdated(key);
    return structuredCloneFallback(payload);
  }
  try {
    const res = await request<T | { payload: T }>(BUSINESS_RULES_ENDPOINTS.adminRuleSet(key), {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const saved = unwrapRulePayload<T>(res.data, payload);
    writeMockStorage(`set_${key}`, saved);
    invalidateBusinessRulesCache(key);
    notifyRuleUpdated(key);
    return saved;
  } catch {
    writeMockStorage(`set_${key}`, payload);
    invalidateBusinessRulesCache(key);
    notifyRuleUpdated(key);
    return structuredCloneFallback(payload);
  }
}

export async function getPublicRuleSet<T>(
  key: BusinessRuleKey | string,
  options?: { fallback?: T; forceRefresh?: boolean; signal?: AbortSignal }
): Promise<T> {
  const resolvedFallback = (options?.fallback ?? getDefaultRuleSetByKey(key)) as T;
  const now = Date.now();
  const hit = publicRuleCache.get(key);
  if (!options?.forceRefresh && hit && now - hit.at < PUBLIC_CACHE_TTL_MS) {
    return hit.value as T;
  }

  if (API_MODE !== 'remote') {
    const stored = unwrapRulePayload<T>(
      readMockStorage<T>(`set_${key}`, resolvedFallback),
      resolvedFallback
    );
    publicRuleCache.set(key, { value: stored, at: now });
    return stored;
  }

  try {
    const res = await request<T | { payload: T }>(BUSINESS_RULES_ENDPOINTS.publicRuleSet(key), {
      method: 'GET',
      signal: options?.signal,
    });
    const parsed = unwrapRulePayload<T>(res.data, resolvedFallback);
    publicRuleCache.set(key, { value: parsed, at: Date.now() });
    return parsed;
  } catch {
    return hit ? (hit.value as T) : structuredCloneFallback(resolvedFallback);
  }
}

// ============================================================================
// 五、毛利红线矩阵 API
// ============================================================================

function normalizeMarginRedline(item: Partial<MarginRedlineItem> & Record<string, unknown>): MarginRedlineItem {
  const rawPct =
    item.minMarginPct !== undefined
      ? Number(item.minMarginPct)
      : item.redlineRate !== undefined
      ? Number(item.redlineRate) <= 1
        ? Number(item.redlineRate) * 100
        : Number(item.redlineRate)
      : 18;
  return {
    id: String(item.id || `${item.productLine || 'all'}__${item.vendorBrand || 'all'}`),
    productLine: String(item.productLine ?? '').trim(),
    vendorBrand: String(item.vendorBrand ?? '').trim(),
    minMarginPct: Number.isFinite(rawPct) ? Math.round(rawPct * 100) / 100 : 18,
    enabled: item.enabled !== false,
    remark: String(item.remark ?? ''),
    updatedAt: item.updatedAt ? String(item.updatedAt) : undefined,
  };
}

export async function listMarginRedlines(): Promise<MarginRedlineItem[]> {
  if (API_MODE !== 'remote') {
    return readMockStorage<MarginRedlineItem[]>('margin_redlines', DEFAULT_MARGIN_REDLINES);
  }
  const res = await request<MarginRedlineItem[]>(BUSINESS_RULES_ENDPOINTS.adminMarginRedlines, {
    method: 'GET',
  });
  return Array.isArray(res.data) ? res.data.map((r) => normalizeMarginRedline(r as unknown as Record<string, unknown>)) : [];
}

export async function listPublicMarginRedlines(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<MarginRedlineItem[]> {
  const now = Date.now();
  if (!options?.forceRefresh && publicRedlinesCache && now - publicRedlinesCache.at < PUBLIC_CACHE_TTL_MS) {
    return publicRedlinesCache.value;
  }

  if (API_MODE !== 'remote') {
    const list = readMockStorage<MarginRedlineItem[]>('margin_redlines', DEFAULT_MARGIN_REDLINES).filter(
      (r) => r.enabled
    );
    publicRedlinesCache = { value: list, at: now };
    return list;
  }

  try {
    const res = await request<MarginRedlineItem[]>(BUSINESS_RULES_ENDPOINTS.publicMarginRedlines, {
      method: 'GET',
      signal: options?.signal,
    });
    const list = Array.isArray(res.data)
      ? res.data.map((r) => normalizeMarginRedline(r as unknown as Record<string, unknown>))
      : [];
    publicRedlinesCache = { value: list, at: Date.now() };
    return list;
  } catch {
    return publicRedlinesCache ? publicRedlinesCache.value : [];
  }
}

export async function createMarginRedline(
  payload: UpsertMarginRedlinePayload
): Promise<MarginRedlineItem> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<MarginRedlineItem[]>('margin_redlines', DEFAULT_MARGIN_REDLINES);
    const created: MarginRedlineItem = {
      ...payload,
      productLine: payload.productLine.trim(),
      vendorBrand: payload.vendorBrand.trim(),
      id: `mr-${Date.now()}`,
      updatedAt: getNowMinuteStr(),
    };
    const next = [...list, created];
    writeMockStorage('margin_redlines', next);
    invalidateBusinessRulesCache('margin-redlines');
    notifyRuleUpdated('margin-redlines');
    return created;
  }
  const res = await request<MarginRedlineItem>(BUSINESS_RULES_ENDPOINTS.adminMarginRedlines, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  invalidateBusinessRulesCache('margin-redlines');
  notifyRuleUpdated('margin-redlines');
  return normalizeMarginRedline(res.data as unknown as Record<string, unknown>);
}

export async function updateMarginRedline(
  id: string,
  payload: UpsertMarginRedlinePayload
): Promise<MarginRedlineItem> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<MarginRedlineItem[]>('margin_redlines', DEFAULT_MARGIN_REDLINES);
    const updated: MarginRedlineItem = {
      ...payload,
      productLine: payload.productLine.trim(),
      vendorBrand: payload.vendorBrand.trim(),
      id,
      updatedAt: getNowMinuteStr(),
    };
    const next = list.map((item) => (item.id === id ? updated : item));
    writeMockStorage('margin_redlines', next);
    invalidateBusinessRulesCache('margin-redlines');
    notifyRuleUpdated('margin-redlines');
    return updated;
  }
  const res = await request<MarginRedlineItem>(BUSINESS_RULES_ENDPOINTS.adminMarginRedlineById(id), {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  invalidateBusinessRulesCache('margin-redlines');
  notifyRuleUpdated('margin-redlines');
  return normalizeMarginRedline(res.data as unknown as Record<string, unknown>);
}

export async function deleteMarginRedline(id: string): Promise<void> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<MarginRedlineItem[]>('margin_redlines', DEFAULT_MARGIN_REDLINES);
    writeMockStorage(
      'margin_redlines',
      list.filter((item) => item.id !== id)
    );
    invalidateBusinessRulesCache('margin-redlines');
    notifyRuleUpdated('margin-redlines');
    return;
  }
  await request<unknown>(BUSINESS_RULES_ENDPOINTS.adminMarginRedlineById(id), {
    method: 'DELETE',
  });
  invalidateBusinessRulesCache('margin-redlines');
  notifyRuleUpdated('margin-redlines');
}

// ============================================================================
// 六、全局单号编码规则引擎 API
// ============================================================================

export async function listNumberingRules(): Promise<NumberingRuleItem[]> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<NumberingRuleItem[]>('numbering_rules', DEFAULT_NUMBERING_RULES);
    return list.map((r) => ({ ...r, samplePreview: buildNumberingSample(r) }));
  }
  const res = await request<NumberingRuleItem[]>(BUSINESS_RULES_ENDPOINTS.adminNumbering, {
    method: 'GET',
  });
  const list = Array.isArray(res.data) ? res.data : [];
  return list.map((r) => ({
    ...r,
    samplePreview: r.samplePreview || buildNumberingSample(r),
  }));
}

export async function updateNumberingRule(
  bizType: string,
  payload: UpdateNumberingRulePayload
): Promise<NumberingRuleItem> {
  const samplePreview = buildNumberingSample(payload);
  if (API_MODE !== 'remote') {
    const list = readMockStorage<NumberingRuleItem[]>('numbering_rules', DEFAULT_NUMBERING_RULES);
    let updated: NumberingRuleItem | null = null;
    const next = list.map((item) => {
      if (item.bizType !== bizType) return item;
      updated = {
        ...item,
        ...payload,
        bizName: payload.bizName || item.bizName,
        samplePreview,
        updatedAt: getNowMinuteStr(),
      };
      return updated;
    });
    writeMockStorage('numbering_rules', next);
    notifyRuleUpdated('numbering');
    return (
      updated || {
        bizType,
        bizName: payload.bizName || bizType,
        ...payload,
        samplePreview,
        updatedAt: getNowMinuteStr(),
      }
    );
  }
  const res = await request<NumberingRuleItem>(
    BUSINESS_RULES_ENDPOINTS.adminNumberingByBiz(bizType),
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  notifyRuleUpdated('numbering');
  return {
    ...res.data,
    samplePreview: res.data?.samplePreview || samplePreview,
  };
}

export async function previewNumberingRule(
  bizType: string,
  draft?: Partial<UpdateNumberingRulePayload>
): Promise<{ sample: string }> {
  const localSample = draft
    ? buildNumberingSample({
        prefix: draft.prefix ?? '',
        dateFormat: draft.dateFormat ?? 'YYYYMMDD',
        separator: draft.separator ?? '-',
        seqDigits: draft.seqDigits ?? 4,
      })
    : '';
  if (API_MODE !== 'remote') {
    if (localSample) return { sample: localSample };
    const list = await listNumberingRules();
    const hit = list.find((r) => r.bizType === bizType);
    return { sample: hit ? buildNumberingSample(hit) : '' };
  }
  try {
    const res = await request<{ sample: string }>(
      BUSINESS_RULES_ENDPOINTS.adminNumberingPreview(bizType),
      {
        method: 'POST',
        body: JSON.stringify(draft || {}),
      }
    );
    return { sample: res.data?.sample || localSample };
  } catch {
    return { sample: localSample };
  }
}

// ============================================================================
// 七、制式合同模板 API
// ============================================================================

function normalizeContractTemplate(raw: Partial<ContractTemplateItem>): ContractTemplateItem {
  return {
    id: String(raw.id || `tpl-${Date.now()}`),
    code: String(raw.code || 'custom'),
    name: String(raw.name || '标准制式合同'),
    templateType:
      raw.templateType === 'service' || raw.templateType === 'custom' ? raw.templateType : 'sales',
    isDefault: Boolean(raw.isDefault),
    enabled: raw.enabled !== false,
    companyName: String(raw.companyName || '深圳市众安信息技术有限公司'),
    taxNo: String(raw.taxNo || ''),
    bankName: String(raw.bankName || ''),
    bankAccount: String(raw.bankAccount || ''),
    sealText: String(raw.sealText ?? '合同专用章'),
    sealCode: String(raw.sealCode || ''),
    paymentMilestones: Array.isArray(raw.paymentMilestones) ? raw.paymentMilestones : [],
    clauses: Array.isArray(raw.clauses) ? raw.clauses : [],
    updatedAt: raw.updatedAt,
  };
}

export async function listContractTemplates(): Promise<ContractTemplateItem[]> {
  if (API_MODE !== 'remote') {
    return readMockStorage<ContractTemplateItem[]>('contract_templates', DEFAULT_CONTRACT_TEMPLATES);
  }
  const res = await request<ContractTemplateItem[]>(
    BUSINESS_RULES_ENDPOINTS.adminContractTemplates,
    { method: 'GET' }
  );
  return Array.isArray(res.data) ? res.data.map(normalizeContractTemplate) : [];
}

export async function listPublicContractTemplates(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<ContractTemplateItem[]> {
  const now = Date.now();
  if (!options?.forceRefresh && publicTemplatesCache && now - publicTemplatesCache.at < PUBLIC_CACHE_TTL_MS) {
    return publicTemplatesCache.value;
  }

  if (API_MODE !== 'remote') {
    const list = readMockStorage<ContractTemplateItem[]>(
      'contract_templates',
      DEFAULT_CONTRACT_TEMPLATES
    ).filter((t) => t.enabled);
    const resolved = list.length > 0 ? list : DEFAULT_CONTRACT_TEMPLATES;
    publicTemplatesCache = { value: resolved, at: now };
    return resolved;
  }

  const res = await request<ContractTemplateItem[]>(
    BUSINESS_RULES_ENDPOINTS.publicContractTemplates,
    { method: 'GET', signal: options?.signal }
  );
  const list = Array.isArray(res.data) ? res.data.map(normalizeContractTemplate).filter(t => t.enabled) : [];
  publicTemplatesCache = { value: list, at: Date.now() };
  return list;
}

export async function createContractTemplate(
  payload: UpsertContractTemplatePayload
): Promise<ContractTemplateItem> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<ContractTemplateItem[]>(
      'contract_templates',
      DEFAULT_CONTRACT_TEMPLATES
    );
    const created: ContractTemplateItem = normalizeContractTemplate({
      ...payload,
      id: `tpl-${Date.now()}`,
      updatedAt: getNowMinuteStr(),
    });
    const next = list.map((item) =>
      created.isDefault && item.templateType === created.templateType
        ? { ...item, isDefault: false }
        : item
    );
    next.push(created);
    writeMockStorage('contract_templates', next);
    invalidateBusinessRulesCache('contract-templates');
    notifyRuleUpdated('contract-templates');
    return created;
  }
  const res = await request<ContractTemplateItem>(
    BUSINESS_RULES_ENDPOINTS.adminContractTemplates,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateBusinessRulesCache('contract-templates');
  notifyRuleUpdated('contract-templates');
  return normalizeContractTemplate(res.data);
}

export async function updateContractTemplate(
  id: string,
  payload: UpsertContractTemplatePayload
): Promise<ContractTemplateItem> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<ContractTemplateItem[]>(
      'contract_templates',
      DEFAULT_CONTRACT_TEMPLATES
    );
    const updated: ContractTemplateItem = normalizeContractTemplate({
      ...payload,
      id,
      updatedAt: getNowMinuteStr(),
    });
    const next = list.map((item) => {
      if (item.id === id) return updated;
      if (updated.isDefault && item.templateType === updated.templateType) {
        return { ...item, isDefault: false };
      }
      return item;
    });
    writeMockStorage('contract_templates', next);
    invalidateBusinessRulesCache('contract-templates');
    notifyRuleUpdated('contract-templates');
    return updated;
  }
  const res = await request<ContractTemplateItem>(
    BUSINESS_RULES_ENDPOINTS.adminContractTemplateById(id),
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  invalidateBusinessRulesCache('contract-templates');
  notifyRuleUpdated('contract-templates');
  return normalizeContractTemplate(res.data);
}

export async function deleteContractTemplate(id: string): Promise<void> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<ContractTemplateItem[]>(
      'contract_templates',
      DEFAULT_CONTRACT_TEMPLATES
    );
    writeMockStorage(
      'contract_templates',
      list.filter((item) => item.id !== id)
    );
    invalidateBusinessRulesCache('contract-templates');
    notifyRuleUpdated('contract-templates');
    return;
  }
  await request<unknown>(BUSINESS_RULES_ENDPOINTS.adminContractTemplateById(id), {
    method: 'DELETE',
  });
  invalidateBusinessRulesCache('contract-templates');
  notifyRuleUpdated('contract-templates');
}

// ============================================================================
// 八、原厂品牌与保级门槛主数据 API
// ============================================================================

function normalizeVendorItem(raw: Partial<VendorMasterItem>): VendorMasterItem {
  return {
    vendorCode: String(raw.vendorCode || '').trim(),
    displayName: String(raw.displayName || '').trim(),
    aliases: Array.isArray(raw.aliases) ? raw.aliases.map((a) => String(a).trim()).filter(Boolean) : [],
    tierTargetAmount: Number.isFinite(Number(raw.tierTargetAmount))
      ? Math.max(0, Number(raw.tierTargetAmount))
      : 0,
    requiredCertsCount: Number.isFinite(Number(raw.requiredCertsCount))
      ? Math.max(0, Math.round(Number(raw.requiredCertsCount)))
      : 0,
    isStrategic: Boolean(raw.isStrategic),
    sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Math.round(Number(raw.sortOrder)) : 99,
    enabled: raw.enabled !== false,
  };
}

export async function listVendors(): Promise<VendorMasterItem[]> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<VendorMasterItem[]>('vendors', DEFAULT_VENDORS);
    return [...list].sort((a, b) => a.sortOrder - b.sortOrder);
  }
  const res = await request<VendorMasterItem[]>(BUSINESS_RULES_ENDPOINTS.adminVendors, {
    method: 'GET',
  });
  return (Array.isArray(res.data) ? res.data.map(normalizeVendorItem) : []).sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
}

export async function listPublicVendors(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<VendorMasterItem[]> {
  const now = Date.now();
  if (!options?.forceRefresh && publicVendorsCache && now - publicVendorsCache.at < PUBLIC_CACHE_TTL_MS) {
    return publicVendorsCache.value;
  }

  if (API_MODE !== 'remote') {
    const list = readMockStorage<VendorMasterItem[]>('vendors', DEFAULT_VENDORS)
      .filter((v) => v.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    publicVendorsCache = { value: list, at: now };
    return list;
  }

  try {
    const res = await request<VendorMasterItem[]>(BUSINESS_RULES_ENDPOINTS.publicVendors, {
      method: 'GET',
      signal: options?.signal,
    });
    const list = (Array.isArray(res.data) ? res.data.map(normalizeVendorItem) : [])
      .filter((v) => v.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    publicVendorsCache = { value: list, at: Date.now() };
    return list;
  } catch {
    return publicVendorsCache ? publicVendorsCache.value : DEFAULT_VENDORS;
  }
}

export async function createVendor(payload: UpsertVendorMasterPayload): Promise<VendorMasterItem> {
  const normalized = normalizeVendorItem(payload);
  if (API_MODE !== 'remote') {
    const list = readMockStorage<VendorMasterItem[]>('vendors', DEFAULT_VENDORS);
    if (list.some((v) => v.vendorCode.toLowerCase() === normalized.vendorCode.toLowerCase())) {
      throw new Error(`原厂编码「${normalized.vendorCode}」已存在`);
    }
    const next = [...list, normalized].sort((a, b) => a.sortOrder - b.sortOrder);
    writeMockStorage('vendors', next);
    invalidateBusinessRulesCache('vendors');
    notifyRuleUpdated('vendors');
    return normalized;
  }
  const res = await request<VendorMasterItem>(BUSINESS_RULES_ENDPOINTS.adminVendors, {
    method: 'POST',
    body: JSON.stringify(normalized),
  });
  invalidateBusinessRulesCache('vendors');
  notifyRuleUpdated('vendors');
  return normalizeVendorItem(res.data);
}

export async function updateVendor(
  vendorCode: string,
  payload: UpsertVendorMasterPayload
): Promise<VendorMasterItem> {
  const normalized = normalizeVendorItem({ ...payload, vendorCode });
  if (API_MODE !== 'remote') {
    const list = readMockStorage<VendorMasterItem[]>('vendors', DEFAULT_VENDORS);
    const next = list
      .map((item) => (item.vendorCode === vendorCode ? normalized : item))
      .sort((a, b) => a.sortOrder - b.sortOrder);
    writeMockStorage('vendors', next);
    invalidateBusinessRulesCache('vendors');
    notifyRuleUpdated('vendors');
    return normalized;
  }
  const res = await request<VendorMasterItem>(
    BUSINESS_RULES_ENDPOINTS.adminVendorByCode(vendorCode),
    {
      method: 'PUT',
      body: JSON.stringify(normalized),
    }
  );
  invalidateBusinessRulesCache('vendors');
  notifyRuleUpdated('vendors');
  return normalizeVendorItem(res.data);
}

export async function deleteVendor(vendorCode: string): Promise<void> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<VendorMasterItem[]>('vendors', DEFAULT_VENDORS);
    writeMockStorage(
      'vendors',
      list.filter((item) => item.vendorCode !== vendorCode)
    );
    invalidateBusinessRulesCache('vendors');
    notifyRuleUpdated('vendors');
    return;
  }
  await request<unknown>(BUSINESS_RULES_ENDPOINTS.adminVendorByCode(vendorCode), {
    method: 'DELETE',
  });
  invalidateBusinessRulesCache('vendors');
  notifyRuleUpdated('vendors');
}

// ============================================================================
// 九、通用工作日历 API（供 F5 WorkCalendarRulesTab 消费）
// ============================================================================

export async function getWorkCalendar(year = new Date().getFullYear()): Promise<WorkCalendarPayload> {
  const fallback = DEFAULT_WORK_CALENDAR_PAYLOAD(year);
  if (API_MODE !== 'remote') {
    return readMockStorage<WorkCalendarPayload>(`calendar_${year}`, fallback);
  }
  try {
    const res = await request<WorkCalendarPayload>(BUSINESS_RULES_ENDPOINTS.publicCalendar(year), {
      method: 'GET',
    });
    return {
      ...fallback,
      ...(res.data || {}),
      year: res.data?.year || year,
      days: Array.isArray(res.data?.days) ? res.data.days : [],
    };
  } catch {
    return fallback;
  }
}

export async function saveWorkCalendar(payload: WorkCalendarPayload): Promise<WorkCalendarPayload> {
  if (API_MODE !== 'remote') {
    writeMockStorage(`calendar_${payload.year}`, payload);
    invalidateBusinessRulesCache('calendar');
    notifyRuleUpdated('calendar');
    return structuredCloneFallback(payload);
  }
  const res = await request<WorkCalendarPayload>(BUSINESS_RULES_ENDPOINTS.adminCalendar, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  invalidateBusinessRulesCache('calendar');
  notifyRuleUpdated('calendar');
  return res.data || payload;
}

// ============================================================================
// 十、非标合同法务 8 大红线规则集 & 技术岗位人天标准成本表（N04 / N05）
// ============================================================================

export type LegalRedlineSeverity = 'high' | 'medium' | 'low';

export interface LegalRedlineRuleItem {
  code: string;
  name: string;
  severity: LegalRedlineSeverity;
  enabled?: boolean;
  keywords: string[];
  mustAlsoContain?: string[];
  suggestion: string;
}

export interface LegalRedlineRuleSet {
  requireReviewBeforeCustomSeal: boolean;
  maxLiabilityCapPct: number;
  defaultSilentAcceptDays: number;
  rules: LegalRedlineRuleItem[];
}

export const DEFAULT_LEGAL_REDLINE_RULE_SET: LegalRedlineRuleSet = {
  requireReviewBeforeCustomSeal: false,
  maxLiabilityCapPct: 20,
  defaultSilentAcceptDays: 15,
  rules: [
    {
      code: 'BACK_TO_BACK_PAY',
      name: '背靠背付款陷阱',
      severity: 'high',
      enabled: true,
      keywords: ['收到业主', '最终用户付款后', '背靠背', '上级拨款后'],
      suggestion:
        '建议修改为明确固定账期（如到货或终验合格后 15 个工作日内付款），删除以第三方付款为前提的付款条件。',
    },
    {
      code: 'NO_SILENT_ACCEPT',
      name: '缺乏默示验收兜底',
      severity: 'high',
      enabled: true,
      keywords: ['验收合格后付款', '签署终验报告后'],
      mustAlsoContain: ['视为验收', '日内组织验收'],
      suggestion:
        '建议补充：甲方应在收到乙方验收申请后 10 个工作日内组织验收，逾期未验收且未提出书面实质性异议的，视为验收合格。',
    },
    {
      code: 'UNLIMITED_PENALTY',
      name: '违约金或赔偿无上限',
      severity: 'high',
      enabled: true,
      keywords: ['全部损失', '一切连带责任', '双倍赔偿', '千分之五'],
      mustAlsoContain: ['不超过合同总额'],
      suggestion:
        '建议增加责任封顶条款：任何一方因本合同承担的累计违约金及赔偿总额不超过本合同已收款项或合同总额的 10%~20%。',
    },
    {
      code: 'SECURITY_SLA_UNBOUNDED',
      name: '网络安全零事故绝对担保',
      severity: 'medium',
      enabled: true,
      keywords: ['确保绝对安全', '杜绝一切黑客', '任何安全事件均由乙方'],
      suggestion:
        '建议界定安全责任边界：在所供软硬件产品规格与约定托管服务范围内尽到行业专业勤勉义务，不含第三方未知漏洞或甲方违规操作。',
    },
    {
      code: 'IP_OWNERSHIP_TRAP',
      name: '原厂商业软件知识产权转移',
      severity: 'high',
      enabled: true,
      keywords: ['全部知识产权归甲方', '源代码移交甲方'],
      suggestion:
        '建议明确：第三方原厂标准软硬件及乙方既有工具的知识产权仍归原权利人所有，甲方获得约定范围内的使用许可。',
    },
    {
      code: 'ONSITE_SCOPE_CREEP',
      name: '无边界免费驻场要求',
      severity: 'medium',
      enabled: true,
      keywords: ['随时派员驻场', '免费提供长期驻场'],
      suggestion:
        '建议明确现场支持人天上限与响应级别，超出约定人天按标准人天单价另行签署增补协议。',
    },
    {
      code: 'JURISDICTION_CHECK',
      name: '异地诉讼或仲裁管辖',
      severity: 'low',
      enabled: true,
      keywords: ['甲方所在地人民法院', '仲裁委员会'],
      suggestion:
        '关注异地维权成本，大额合同优先协商原告所在地法院或深圳仲裁机构管辖。',
    },
    {
      code: 'INVOICE_BEFORE_ACCEPT',
      name: '先开全额专票且无付款期限',
      severity: 'medium',
      enabled: true,
      keywords: ['先开具全额增值税专用发票'],
      suggestion:
        '建议按付款里程碑分期等额开票，并明确甲方收票后不超过 15 个工作日完成支付。',
    },
  ],
};

function normalizeLegalRedlineRuleSet(raw: unknown): LegalRedlineRuleSet {
  const base = unwrapRulePayload<Partial<LegalRedlineRuleSet>>(raw, DEFAULT_LEGAL_REDLINE_RULE_SET);
  const rulesRaw = Array.isArray(base.rules) && base.rules.length > 0
    ? base.rules
    : DEFAULT_LEGAL_REDLINE_RULE_SET.rules;
  const rules: LegalRedlineRuleItem[] = rulesRaw.map((item, idx) => ({
    code: String(item.code || `CUSTOM_RULE_${idx + 1}`).trim(),
    name: String(item.name || '自定义红线条款').trim(),
    severity:
      item.severity === 'high' || item.severity === 'medium' || item.severity === 'low'
        ? item.severity
        : 'medium',
    enabled: item.enabled !== false,
    keywords: Array.isArray(item.keywords)
      ? item.keywords.map((k) => String(k).trim()).filter(Boolean)
      : [],
    mustAlsoContain: Array.isArray(item.mustAlsoContain)
      ? item.mustAlsoContain.map((k) => String(k).trim()).filter(Boolean)
      : undefined,
    suggestion: String(item.suggestion || '').trim(),
  }));

  return {
    requireReviewBeforeCustomSeal: Boolean(base.requireReviewBeforeCustomSeal),
    maxLiabilityCapPct: Number.isFinite(Number(base.maxLiabilityCapPct))
      ? Math.max(1, Math.min(100, Number(base.maxLiabilityCapPct)))
      : DEFAULT_LEGAL_REDLINE_RULE_SET.maxLiabilityCapPct,
    defaultSilentAcceptDays: Number.isFinite(Number(base.defaultSilentAcceptDays))
      ? Math.max(1, Math.min(90, Math.round(Number(base.defaultSilentAcceptDays))))
      : DEFAULT_LEGAL_REDLINE_RULE_SET.defaultSilentAcceptDays,
    rules,
  };
}

export async function getLegalRedlineRules(): Promise<LegalRedlineRuleSet> {
  if (API_MODE !== 'remote') {
    const stored = readMockStorage<LegalRedlineRuleSet>(
      'set_legal_redlines',
      DEFAULT_LEGAL_REDLINE_RULE_SET
    );
    return normalizeLegalRedlineRuleSet(stored);
  }
  const res = await request<LegalRedlineRuleSet | { payload: LegalRedlineRuleSet }>(
    BUSINESS_RULES_ENDPOINTS.legalRedlines,
    { method: 'GET' }
  );
  return normalizeLegalRedlineRuleSet(res.data);
}

export async function saveLegalRedlineRules(
  payload: LegalRedlineRuleSet
): Promise<LegalRedlineRuleSet> {
  const normalized = normalizeLegalRedlineRuleSet(payload);
  if (API_MODE !== 'remote') {
    writeMockStorage('set_legal_redlines', normalized);
    invalidateBusinessRulesCache('legal_redlines');
    notifyRuleUpdated('legal_redlines');
    return structuredCloneFallback(normalized);
  }
  const res = await request<LegalRedlineRuleSet | { payload: LegalRedlineRuleSet }>(
    BUSINESS_RULES_ENDPOINTS.legalRedlines,
    {
      method: 'PUT',
      body: JSON.stringify(normalized),
    }
  );
  const saved = normalizeLegalRedlineRuleSet(res.data ?? normalized);
  invalidateBusinessRulesCache('legal_redlines');
  notifyRuleUpdated('legal_redlines');
  return saved;
}

export interface LaborCostRateItem {
  id: string;
  roleTrack: string;
  gradeLevel: string;
  dailyCostYuan: number;
  hourlyCostYuan: number;
  remark: string;
  updatedAt?: string;
}

export const DEFAULT_LABOR_COST_RATES: LaborCostRateItem[] = [
  {
    id: 'lcr-pre-sr',
    roleTrack: '售前序列',
    gradeLevel: '专家/高级',
    dailyCostYuan: 1800,
    hourlyCostYuan: 225,
    remark: '高级售前解决方案架构师内部全包日成本',
  },
  {
    id: 'lcr-pre-std',
    roleTrack: '售前序列',
    gradeLevel: '标准',
    dailyCostYuan: 1200,
    hourlyCostYuan: 150,
    remark: '常规售前支持内部全包日成本',
  },
  {
    id: 'lcr-del-sr',
    roleTrack: '交付序列',
    gradeLevel: '专家/高级',
    dailyCostYuan: 1500,
    hourlyCostYuan: 187.5,
    remark: '高级项目经理或重保专家日成本',
  },
  {
    id: 'lcr-del-std',
    roleTrack: '交付序列',
    gradeLevel: '标准',
    dailyCostYuan: 1000,
    hourlyCostYuan: 125,
    remark: '实施交付工程师标准日成本',
  },
  {
    id: 'lcr-srv-std',
    roleTrack: '售后序列',
    gradeLevel: '标准',
    dailyCostYuan: 800,
    hourlyCostYuan: 100,
    remark: '400 与运维售后工程师标准日成本',
  },
];

function normalizeLaborCostRate(raw: Partial<LaborCostRateItem>, idx: number): LaborCostRateItem {
  const daily = Number.isFinite(Number(raw.dailyCostYuan))
    ? Math.max(0, Number(raw.dailyCostYuan))
    : 1000;
  const hourly = Number.isFinite(Number(raw.hourlyCostYuan))
    ? Math.max(0, Number(raw.hourlyCostYuan))
    : Number((daily / 8).toFixed(2));
  return {
    id: String(raw.id || `lcr-${Date.now()}-${idx}`),
    roleTrack: String(raw.roleTrack || '交付序列').trim(),
    gradeLevel: String(raw.gradeLevel || '标准').trim(),
    dailyCostYuan: Number(daily.toFixed(2)),
    hourlyCostYuan: Number((daily / 8).toFixed(2)) || hourly,
    remark: String(raw.remark || '').trim(),
    updatedAt: raw.updatedAt,
  };
}

export async function getLaborCostRates(): Promise<LaborCostRateItem[]> {
  if (API_MODE !== 'remote') {
    const list = readMockStorage<LaborCostRateItem[]>('labor_cost_rates', DEFAULT_LABOR_COST_RATES);
    return (Array.isArray(list) && list.length > 0 ? list : DEFAULT_LABOR_COST_RATES).map(
      normalizeLaborCostRate
    );
  }
  const res = await request<LaborCostRateItem[] | { items?: LaborCostRateItem[] }>(
    BUSINESS_RULES_ENDPOINTS.laborCostRates,
    { method: 'GET' }
  );
  const rawList = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === 'object' && Array.isArray(res.data.items)
    ? res.data.items
    : [];
  return rawList.map(normalizeLaborCostRate);
}

export async function saveLaborCostRates(
  items: LaborCostRateItem[]
): Promise<LaborCostRateItem[]> {
  const normalized = items.map((item, idx) => ({
    ...normalizeLaborCostRate(item, idx),
    updatedAt: getNowMinuteStr(),
  }));
  if (API_MODE !== 'remote') {
    writeMockStorage('labor_cost_rates', normalized);
    invalidateBusinessRulesCache('labor-cost-rates');
    notifyRuleUpdated('labor-cost-rates');
    return structuredCloneFallback(normalized);
  }
  const res = await request<LaborCostRateItem[] | { items?: LaborCostRateItem[] }>(
    BUSINESS_RULES_ENDPOINTS.laborCostRates,
    {
      method: 'PUT',
      body: JSON.stringify({ items: normalized }),
    }
  );
  const rawList = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === 'object' && Array.isArray(res.data.items)
    ? res.data.items
    : normalized;
  invalidateBusinessRulesCache('labor-cost-rates');
  notifyRuleUpdated('labor-cost-rates');
  return rawList.map(normalizeLaborCostRate);
}
