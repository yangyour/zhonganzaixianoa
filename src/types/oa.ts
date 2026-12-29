/**
 * 面向 Go 后端（Gin / Fiber + GORM）的标准领域模型与接口信封定义
 */
import type { EditionId, FeatureFlagsMap, FeatureKey } from '@/config/editions';
import type { ProjectStageName } from '@/config/salesSevenSteps';

export interface ApiMeta {
  page: number;
  pageSize: number;
  total: number;
}

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  meta?: ApiMeta;
}

export type PermissionCode =
  | 'admin:access'
  | 'data:export'
  | 'data:download'
  | 'data:batchDelete'
  | 'field:unmaskPhone'
  | 'field:unmaskAmount'
  | 'workflow:batchApprove'
  | 'screen:view'
  | 'channel:manage'
  | 'kpi:manage'
  | 'edition:manage';

export type DataScopeMode = 'ALL' | 'DEPT_AND_SUB' | 'SELF_ONLY' | 'BUSINESS_RELATED';

export type RolePersonaId =
  | 'admin'
  | 'director'
  | 'sales'
  | 'sales_peer'
  | 'presales'
  | 'delivery'
  | 'aftersales'
  | 'finance'
  | 'operation'
  | 'hr';

export interface UserActionOverride {
  userId: string;
  userName: string;
  permission: PermissionCode;
  effect: 'ALLOW' | 'DENY';
  reason?: string;
}

export type OrgMode = 'distributor' | 'reseller';

export interface UserOrgPosting {
  id: string;
  userId: string;
  orgMode: OrgMode;
  deptId: string;
  deptName: string;
  postTitle: string;
  roleIds: string[];
  roleName: string;
  managerId?: string | null;
  managerName?: string;
  isDeptLead?: boolean;
  dataScope: DataScopeMode;
  isPrimary: boolean;
  status: 'active' | 'disabled';
}

export interface OrgSharingPolicy {
  defaultOrgMode: OrgMode;
  enableDualOrg: boolean;
  shareProducts: boolean;
  shareCustomers: boolean;
  shareSuppliers: boolean;
  shareKnowledgeBase: boolean;
  distributorLabel: string;
  resellerLabel: string;
  updatedBy?: string;
  updatedAt?: string;
}

export type LicenseDegradationStage = 0 | 1 | 2 | 3 | 4;

export type LicenseEditionCode = EditionId | 'distributor';

export interface LicenseStatus {
  licenseId: string;
  customerName: string;
  instanceFingerprint: string;
  editionId: LicenseEditionCode;
  editionName: string;
  maxSeats: number;
  activeSeats?: number;
  issuedAt: string;
  expiresAt: string;
  remainingDays: number;
  degradationStage: LicenseDegradationStage;
  throttleDelayMs: number;
  allowBatchExport: boolean;
  allowCreatePrimaryDoc: boolean;
  allowCloudUpgrade: boolean;
  clockRollbackDetected: boolean;
  upgradeChannel?: 'stable' | 'preview';
  signatureValid?: boolean;
  activatedBy?: string;
  updatedAt?: string;
}

export type LocalUpgradeJobState =
  | 'IDLE'
  | 'QUEUED'
  | 'DOWNLOADING'
  | 'BACKING_UP'
  | 'MIGRATING'
  | 'SWITCHING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'ROLLED_BACK'
  | 'FAILED';

export interface LocalUpgradeHistoryItem {
  id: string;
  fromEdition: LicenseEditionCode;
  targetEdition: LicenseEditionCode;
  fromVersion: string;
  targetVersion: string;
  licenseId: string;
  state: LocalUpgradeJobState;
  backupFile?: string;
  triggeredBy: string;
  createdAt: string;
  completedAt?: string;
  note?: string;
}

export interface LocalUpdateStatus {
  currentVersion: string;
  latestVersion: string;
  currentEdition: LicenseEditionCode;
  targetEdition: LicenseEditionCode;
  hasUpdate: boolean;
  releaseNotes: string[];
  packageSizeMb: number;
  state: LocalUpgradeJobState;
  activeJobId?: string;
  progressPct: number;
  stepMessage: string;
  backupFile?: string;
  errorDetail?: string;
  history: LocalUpgradeHistoryItem[];
}

export interface UserProfile {
  tenantName?: string;
  id: string;
  username: string;
  name: string;
  phone: string;
  email: string;
  department: string;
  role: string;
  avatarText: string;
  tenantId?: string;
  isAdmin: boolean;
  personaId?: RolePersonaId;
  dataScope?: DataScopeMode;
  managerName?: string;
  authMethod?: '账号密码' | '企业微信 SSO' | '钉钉统一认证' | 'LDAP 域控' | '手机验证码';
  permissions?: PermissionCode[];
  activeOrgMode?: OrgMode;
  availablePostings?: UserOrgPosting[];
  orgSharingPolicy?: OrgSharingPolicy;
}

export interface EditionStateConfig {
  deniedMenuKeys?: string[];
  editionId: EditionId;
  features: FeatureFlagsMap;
}

export type WorkflowStatus = '进行中' | '已完成' | '已作废' | '流程异常' | '审批草稿';
export type WorkItemResult = '待处理' | '同意' | '驳回' | '转办' | '被取消';
export type TaskState = '未打开' | '处理中' | '已完成' | '被取消';

export interface WorkflowNode {
  id: string;
  label: string;
  role: string;
  assignee?: string;
  status: 'done' | 'active' | 'pending' | 'error';
  completedAt?: string;
}

export interface ApprovalLogEntry {
  id: string;
  nodeName: string;
  operator: string;
  department: string;
  action: '发起申请' | '同意' | '驳回' | '转办' | '加签' | '传阅' | '评论' | '催办' | '撤回' | '批量同意';
  comment: string;
  timestamp: string;
}

export interface EquipmentLineItem {
  id: string;
  brand: string;
  productName: string;
  invoiceName: string;
  model: string;
  spec: string;
  unit: string;
  qty: number;
  ownQty?: number;
  listPrice?: number;
  costPrice?: number;
  unitPrice: number;
  taxRate: number;
  isStrategic: boolean;
  isGift?: boolean;
  serviceType?: string;
  serviceYears?: number;
  serviceStartDate?: string;
  serviceEndDate?: string;
  snCode?: string;
  gatewayId?: string;
}

export interface PurchasePaymentLine {
  validUntil?: string;
  id: string;
  supplierName: string;
  supplierContact: string;
  supplierPhone: string;
  brandLine: string;
  paymentCycle: string;
  isSpecialPurchase: boolean;
  purchaseDiscountRate: number;
  purchaseAmount: number;
  vendorApprovalNo?: string;
  customOrderNo?: string;
}

export interface PriceApprovalFinancials {
  projectType: '新签销售' | '续费维保';
  salesStandardPriceTotal: number;
  salesAmount: number;
  salesDiscountRate: number;
  isSpecialPrice: '特价单' | '正价单';
  purchaseTotalAmount: number;
  avgPurchaseDiscountRate: number;
  estimatedExpenseAmount: number;
  grossProfitAmount: number;
  grossMarginRate: number;
  companyMarginRedline: number;
  customerTier: string;
  customerPaymentHabit: string;
  salesPaymentCycle: string;
  serviceType: '我司服务' | '原厂服务' | '总代服务' | '第三方服务' | '无服务';
  applyReason: string;
  purchaseLines: PurchasePaymentLine[];
}

export interface WorkflowTaskItem {
  id: string;
  instanceId: string;
  docNo: string;
  title: string;
  templateName: string;
  category: string;
  currentNode: string;
  stayDuration: string;
  isOverdue: boolean;
  dueDate: string;
  initiator: string;
  initiatorOrg: string;
  assignee: string;
  source?: '正常流转' | '系统转办' | '传阅';
  receivedAt: string;
  handledAt?: string;
  result: WorkItemResult;
  workflowStatus: WorkflowStatus;
  taskState: TaskState;
  isUnread?: boolean;
  isRead?: boolean;
  isMyInitiated?: boolean;
  summaryAmount?: number;
  customerName?: string;
  linkedProjectId?: string;
  linkedHub?: { hub: OverviewHubType; rowId: string };
  marginRate?: number;
  version?: string;
  priceApprovalFinancials?: PriceApprovalFinancials;
  contractDetails?: {
    salesType: string;
    contractType: string;
    projectType: string;
    projectName: string;
    customerName: string;
    contactName: string;
    contactPhone: string;
    specialPrice: string;
    discountRate: string;
    salesAmount: number;
    hasCreditTerm: string;
    paymentCycle: string;
    signDate: string;
    serviceType: string;
    needVendorApproval: string;
    customContractNo: string;
    needPurchase: string;
    needOutbound: string;
    needInvoice: string;
    businessOwner: string;
    salesOwner: string;
    preSalesOwner: string;
    operationOwner: string;
    purchaseOwner: string;
    serviceEndDate: string;
    downPayment: number;
    balancePayment: number;
    balanceDueDate: string;
    receivedAmount: number;
    unreceivedAmount: number;
    overdueDays: number;
    contractRemark: string;
    approvalRemark: string;
    items: EquipmentLineItem[];
    paymentPlan: { stage: string; ratio: string; amount: number; dueDate: string; status: string }[];
    attachments: { name: string; size: string; uploadedAt: string }[];
  };
  nodes: WorkflowNode[];
  logs: ApprovalLogEntry[];
}

export interface WorkflowTemplate {
  id: string;
  code: string;
  name: string;
  category: string;
  subCategory?: string;
  description: string;
  iconColor: string;
  avgDays: string;
  frequent?: boolean;
  featureKey?: FeatureKey;
  hidden?: boolean;
}

export interface WorkflowDelegation {
  id: string;
  delegator: string;
  delegatee: string;
  type: '流程审批委托' | '全权代理委托' | '指定模板委托';
  startDate: string;
  endDate: string;
  status: '生效中' | '已到期' | '已停用';
  scope: string;
}

export interface InfoArticle {
  id: string;
  category:
    | '公司公告'
    | '公司制度'
    | '行政服务'
    | '公司文化与员工文采'
    | '业务流程'
    | '行业信息资讯'
    | '公司案例集'
    | '知识库';
  title: string;
  author: string;
  targetAudience: string;
  version: string;
  date: string;
  unread?: boolean;
  pinned?: boolean;
  summary: string;
  content: string;
  views: number;
}

export interface CustomerContactItem {
  id: string;
  name: string;
  gender: string;
  dept: string;
  title: string;
  tendency: string;
  authority: string;
  phone: string;
  email: string;
  status?: '在职' | '离职';
  parentId?: string;
  stance?: '教练' | '支持者' | '中立者' | '反对者';
  decisionRole?: '最终决策' | '商务决策' | '选型决策' | '商务评估' | '选型评估' | '普通参与';
}

export interface CustomerRecord {
  id: string;
  code?: string;
  name: string;
  shortName?: string;
  tier: '明星客户' | '金牛客户' | '潜力客户' | '常规客户';
  industry1: string;
  industry2: string;
  industryPosition?: '领头羊' | '挑战者' | '追随者' | '新势力' | '参与者';
  customerAgeType?: '老客户' | '新客户';
  purchasePreference?: string[];
  relationshipLevel?: '有教练有合作' | '有教练无合作' | '无教练有合作' | '无教练无合作';
  paymentHabit?: '准时兑付' | '偶有逾期' | '长期欠款';
  lifecycleStatus?: '初始' | '激活' | '成长' | '成熟' | '繁荣' | '沉默' | '流失';
  salesOwner: string;
  projectOwner: string;
  preSalesOwner: string;
  afterSalesOwner: string;
  operationOwner: string;
  coopCount: number;
  visitCount: number;
  deliveryCount: number;
  operationStatus: '待经营' | '经营中' | '运行中';
  satisfaction: number;
  isListed: '是' | '否';
  lastVisitAt: string;
  unfollowedDays?: number;
  profileCompleteness?: number;
  projectCount: number;
  source?: string;
  scale?: string;
  address?: string;
  activeStatus?: '高活跃' | '正常' | '低活跃';
  totalAmount?: number;
  isIronTriangle?: boolean;
  ironTriangleAdmissionNote?: string;
  isMspClient?: boolean;
  mspTenantCode?: string;
  annualTargetWan?: number;
  quarterTargetWan?: number;
  workPlanSummary?: string;
  followed?: boolean;
  revenueHistory?: {
    y2024: number;
    y2025: number;
    y2026: number;
    yoyRate: number;
  };
  contacts?: CustomerContactItem[];
}

export interface StageCheckRecord {
  passed: boolean;
  note: string;
  selectedTags?: string[];
}

export interface ProjectFollowLog {
  id: string;
  date: string;
  operator: string;
  stage: ProjectStageName;
  strategy?: string;
  plan?: string;
  content: string;
  syncDailyReport?: boolean;
}

export interface ProjectProductLine {
  id: string;
  ownerGroup: string;
  productLine: string;
  brand?: string;
  amountWan: number;
  salesScene: string;
}

export interface ProjectAnalysisEntry {
  content: string;
  achieved: boolean;
  updatedAt?: string;
}

export interface ProjectAttachmentItem {
  id: string;
  name: string;
  size: string;
  uploadedAt: string;
  uploader?: string;
}

export interface ProjectClosingSummary {
  result: 'win' | 'loss';
  statusDesc: string;
  actualSignAmountWan?: number;
  actualSignDate?: string;
  lossReason?: string;
  remark: string;
  updatedAt?: string;
}

export interface CustomerClaimRequest {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  currentOwner: string;
  applicant: string;
  applicantDept: string;
  approver: string;
  reasonType: '已有关键人关系' | '原负责人长期未跟进' | '区域/行业协同划分' | '客户主动指定对接';
  relationDesc: string;
  status: '待审批' | '已同意' | '已驳回';
  createdAt: string;
  handledAt?: string;
  linkedTaskId?: string;
}

export interface CustomerTransferRecord {
  id: string;
  customerId: string;
  customerName: string;
  fromOwner: string;
  toOwner: string;
  reasonType: '员工离职交接' | '调岗交接' | '归属申请通过' | '主管统筹调整';
  syncedProjectCount: number;
  remark: string;
  operator: string;
  transferredAt: string;
}

export type IronTriangleAdmissionType = '金额阈值准入' | '战略标杆特批' | 'KA客户主导';

export type DeliveryGradeLevel = 'SS' | 'S' | 'A' | '标准';

export interface ProjectPocMeetings {
  kickoff: boolean;
  midterm: boolean;
  report: boolean;
  signedReportUploaded: boolean;
}

export interface ProjectDeliveryPreReviews {
  siteSurvey: boolean;
  costCoverage: boolean;
  slaPreAudit: boolean;
}

export interface ProjectReviewGates {
  ati: '未触发' | '待评审' | '已通过';
  atb: '未触发' | '待评审' | '已通过';
  handoverSigned: boolean;
  handoverClientGoal?: string;
  handoverSolutionBoundary?: string;
  handoverPocConclusion?: string;
}

export interface DeliveryKcpGates {
  kcp1: boolean;
  kcp2: boolean;
  kcp3: boolean;
  kcp4: boolean;
}

export interface DeliveryHandoverSummary {
  clientGoal: string;
  solutionBoundary: string;
  pocConclusion: string;
  salesOwner: string;
  preSalesOwner: string;
  deliveryOwner: string;
  signedAt?: string;
}

export interface IronTriangleValueSummary {
  coachCount: number;
  productLinesCovered: number;
  techWinRateBoost: string;
  annualOutputWan: number;
  milestoneSummary: string;
}

export interface ProjectRecord {
  id: string;
  code: string;
  name: string;
  customerName: string;
  customerShortName?: string;
  winStatus: '必签' | '可控' | '参与';
  projectStatus: '跟单中' | '签约' | '丢单';
  riskType: '无风险' | '客情风险' | '商务风险' | '技术风险' | '时间风险';
  projectType: '自产' | '过单';
  followMode: '主导项目' | '选型报价' | '配合跟进';
  driver: string;
  expectedSignDate: string;
  expectedAmount: number;
  salesOwner: string;
  preSalesOwner: string;
  afterSalesOwner?: string;
  stage: ProjectStageName;
  source: string;
  loanStatus: '无借测' | '借测中' | '已退库';
  followCount: number;
  lastFollowAt: string;
  brand: string;
  /** 未跟进天数（填写日常跟进即清零） */
  stagnantDays?: number;
  /** 当前阶段停留天数（仅阶段推进清零；>=14天项目分析会，>=30天区域管理平台会） */
  stageStayDays?: number;
  stageEnteredAt?: string;
  strategyPlan?: string;
  isKeyProject?: boolean;
  operationMode?: 'standard' | 'ironTriangle';
  ironTriangleCode?: string;
  admissionType?: IronTriangleAdmissionType;
  stageSwitchOpen?: boolean;
  lossReason?: string;
  techApproved?: boolean;
  hasProposalFile?: boolean;
  proposalFileName?: string;
  forecastMonth?: string;
  forecastBucket?: '本月冲刺' | '本季必保' | '下季储备';
  forecastAmountWan?: number;
  decisionChainSelection?: { role: string; stance: string; contactName?: string }[];
  stageChecks?: Record<string, StageCheckRecord>;
  coachCriteriaChecks?: boolean[];
  winAnalysis?: Record<string, string>;
  followLogs?: ProjectFollowLog[];
  pocMeetings?: ProjectPocMeetings;
  deliveryPreReviews?: ProjectDeliveryPreReviews;
  reviewGates?: ProjectReviewGates;
  evidenceFiles?: Record<string, boolean>;
  ironTriangleValue?: IronTriangleValueSummary;
  items?: EquipmentLineItem[];
  /** 结构化项目背景（图 5） */
  background?: string;
  /** 结构化项目风险详述（图 5） */
  riskDetail?: string;
  /** 结构化下一步计划（图 5，可一键同步日报） */
  nextPlan?: string;
  /** 多产品线拆分与预签金额明细（图 6） */
  productLines?: ProjectProductLine[];
  /** 可自定义项目分析录入与达成开关（图 7–10） */
  analysisEntries?: Record<string, ProjectAnalysisEntry>;
  /** 项目分析附件清单（图 10） */
  analysisAttachments?: ProjectAttachmentItem[];
  /** 赢单/丢单结项总结（图 6） */
  closingSummary?: ProjectClosingSummary;
}

export interface ChannelPartnerRecord {
  id: string;
  code: string;
  name: string;
  tier: '金牌总代' | '核心银牌' | '认证伙伴';
  region: '华南大区' | '华东大区' | '华北大区' | '西南大区';
  status: '合作中' | '预警跟进' | '准入审核' | '已冻结';
  owner: string;
  annualTarget: number;
  actualAmount: number;
  rebateRate: string;
  activeCustomers: number;
  contractCount: number;
  overdueFollowDays: number;
  lastFollowAt: string;
  brands: string[];
  contactName: string;
  contactPhone: string;
  creditLevel: 'AAA' | 'AA' | 'A';
  followLogs: { id: string; date: string; operator: string; content: string }[];
}

export type OverviewHubType =
  | 'priceApproval'
  | 'salesContracts'
  | 'purchaseContracts'
  | 'loanContracts'
  | 'projectTest'
  | 'projectDelivery'
  | 'serviceManage'
  | 'renewProject'
  | 'customerOp'
  | 'productOp';

export interface LeadItem {
  id: string;
  code: string;
  customer: string;
  source: string;
  status: '待认领' | '跟进中' | '已转项目';
  owner: string;
  salesOwner: string;
  createdAt: string;
  claimedAt: string;
  linkedProjectCode?: string;
  comments: string[];
}

export interface PmpRiskLog {
  id: string;
  level: '高风险' | '中风险' | '一般关注';
  title: string;
  impactDays: number;
  owner: string;
  status: '跟进中' | '已化解';
  createdAt: string;
}

export interface PmpStakeholder {
  id: string;
  role: string;
  side: '内部' | '客户';
  name: string;
  title: string;
  phone: string;
  email: string;
  notified: boolean;
}

export interface ContractExecRecord {
  id: string;
  kind: 'inbound' | 'outbound' | 'invoice' | 'return' | 'address';
  code: string;
  date: string;
  amount?: number;
  snCodes?: string[];
  address?: string;
  remark: string;
  operator: string;
}

export interface WecomReplyItem {
  id: string;
  sender: string;
  time: string;
  text: string;
  side: 'customer' | 'oa';
}

export interface WecomGroupBinding {
  id: string;
  groupName: string;
  channelName: string;
  customerName: string;
  productLine: string;
  autoCreate: boolean;
}

export interface KpiDispatchRecord {
  id: string;
  empName: string;
  templateId: string;
  templateName: string;
  cycle: string;
  period: string;
  status: '考核中' | '待确认' | '已完成';
  autoScore: number;
  calibratedScore?: number;
  calibrationNote?: string;
  dispatchedAt: string;
}

export interface HubRow {
  id: string;
  code: string;
  title: string;
  customer: string;
  owner: string;
  amount?: number;
  purchaseAmount?: number;
  receivedAmount?: number;
  invoiceAmount?: number;
  marginRate?: number;
  salesDiscountRate?: number;
  purchaseDiscountRate?: number;
  isSpecialPrice?: boolean;
  businessType?: '自产' | '过单';
  serviceType?: string;
  deliveryAddress?: string;
  contractExecRecords?: ContractExecRecord[];
  status: string;
  subGroup?: string;
  brand?: string;
  progress?: number;
  date: string;
  expiryDate?: string;
  daysToExpiry?: number;
  snCode?: string;
  extra?: string;
  linkedProjectId?: string;
  linkedContractCode?: string;
  linkedPurchaseCode?: string;
  erpSynced?: boolean;
  financeSynced?: boolean;
  contractStageNode?: '待审批' | '待采购' | '待入库' | '待出库' | '待交付' | '待核销' | '已完成';
  deliveryChecks?: boolean[];
  isIronTriangle?: boolean;
  deliveryGrade?: DeliveryGradeLevel;
  ironTriangleCode?: string;
  kcpGates?: DeliveryKcpGates;
  handoverSummary?: DeliveryHandoverSummary;
  valueConfirmedAt?: string;
  pmpChecks?: Record<string, boolean>;
  pmpRisks?: PmpRiskLog[];
  pmpStakeholders?: PmpStakeholder[];
  pmpMeetingMode?: '现场会议' | '视频会议' | '电话沟通';
  pmpMeetingLocation?: string;
  pmpStartDate?: string;
  pmpEndDate?: string;
  pmpTopologyFile?: string;
  pmpPlanFile?: string;
  pmpExecSwitches?: {
    rackMounted?: boolean;
    reqDelivered?: boolean;
    bizVerified?: boolean;
    clientTrained?: boolean;
    supportNotified?: boolean;
    reviewApproved?: boolean;
    emailSentAt?: string;
  };
  pmpActualDays?: number;
  pmpFollowLogs?: { id: string; date: string; operator: string; content: string }[];
  pmpClosureFiles?: {
    completion?: string;
    acceptance?: string;
    archive?: string;
    signDate?: string;
  };
  pmpReviewScores?: { label: string; score: number }[];
  pmpTechOwner?: string;
  pmpReviewScore?: number;
  renewalChecks?: boolean[];
  lastYearPremium?: number;
  renewCount?: number;
  ticketSource?: '400热线' | '企业微信群截图' | 'MSP平台联动' | '主动巡检';
  wecomGroupName?: string;
  wecomChannelName?: string;
  wecomIssuePoint?: string;
  wecomScreenshotNote?: string;
  wecomImageDataUrl?: string;
  wecomReplies?: WecomReplyItem[];
  mspTicketNo?: string;
  mspWorkHours?: number;
}

export interface MspSyncedTicket {
  id: string;
  mspTicketNo: string;
  customerName: string;
  customerCode: string;
  title: string;
  category: '威胁处置' | '漏洞修复' | '驻场/远程巡检' | '安全策略变更' | '重保值守';
  severity: '紧急' | '高危' | '中危' | '常规';
  status: '待响应' | '处理中' | '已闭环';
  engineer: string;
  workHours: number;
  createdAt: string;
  resolvedAt?: string;
}

export interface CustomerAssetItem {
  id: string;
  customerName: string;
  brand: string;
  productName: string;
  spec: string;
  snCode: string;
  gatewayId: string;
  qty: number;
  serviceStart: string;
  serviceEnd: string;
  contractCode: string;
  contractName?: string;
  status: '在使用' | '即将过保' | '已过保';
}

export interface KpiTemplateItem {
  metricCode: string;
  weight: number;
  baseline: number;
  target: number;
  capped: boolean;
}

export interface KpiTemplateConfig {
  id: string;
  name: string;
  targetRole: string;
  cycle: '月度' | '季度' | '年度';
  items: KpiTemplateItem[];
  updatedAt: string;
}

export interface SalesTargetRecord {
  ownerId?: string;
  id: string;
  owner: string;
  dept: string;
  leader: string;
  year: number;
  productTargetWan: number;
  renewTargetWan: number;
  strategicTargetWan: number;
  brandTargets: { brand: string; targetWan: number; isStrategic: boolean }[];
}

export interface LiveActivityEvent {
  id: string;
  time: string;
  tag: '签约' | '回款' | '渠道' | '交付' | '预警' | '续费' | '审批' | '立项';
  region: '华南大区' | '华东大区' | '华北大区' | '西南大区';
  text: string;
  tone: 'emerald' | 'sky' | 'indigo' | 'amber';
}

export interface StartWorkflowPreset {
  title?: string;
  customerName?: string;
  amount?: number;
  linkedProjectId?: string;
  remark?: string;
}

export interface GenericRow {
  id: string;
  [key: string]: unknown;
}
