/**
 * 面向 Go 后端（Gin / Fiber + GORM）的标准领域模型与接口信封定义
 */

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
  | 'data:batchDelete'
  | 'field:unmaskPhone'
  | 'field:unmaskAmount'
  | 'workflow:batchApprove'
  | 'screen:view'
  | 'channel:manage';

export type RolePersonaId = 'admin' | 'director' | 'sales' | 'finance';

export interface UserProfile {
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
  authMethod?: '账号密码' | '企业微信 SSO' | '钉钉统一认证' | 'LDAP 域控' | '手机验证码';
  permissions?: PermissionCode[];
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
  costPrice?: number;
  unitPrice: number;
  taxRate: number;
  isStrategic: boolean;
  isGift?: boolean;
  serviceType?: string;
  serviceYears?: number;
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

export interface CustomerRecord {
  id: string;
  name: string;
  tier: '明星客户' | '金牛客户' | '潜力客户' | '常规客户' | '一般客户';
  industry1: string;
  industry2: string;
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
  projectCount: number;
  source?: string;
  scale?: string;
  address?: string;
  activeStatus?: '高活跃' | '正常' | '低活跃';
  totalAmount?: number;
  contacts?: {
    id: string;
    name: string;
    gender: string;
    dept: string;
    title: string;
    tendency: string;
    authority: string;
    phone: string;
    email: string;
  }[];
}

export interface ProjectRecord {
  id: string;
  code: string;
  name: string;
  customerName: string;
  winStatus: '必签' | '可控' | '参与';
  projectStatus: '跟单中' | '签约' | '丢单';
  riskType: '无风险' | '客情风险' | '商务风险' | '技术风险';
  projectType: '自产' | '过单';
  followMode: '主导项目' | '选型报价' | '配合跟进';
  driver: string;
  expectedSignDate: string;
  expectedAmount: number;
  salesOwner: string;
  preSalesOwner: string;
  afterSalesOwner?: string;
  stage: '线索挖掘' | '需求挖掘' | '方案评估' | '商务谈判' | '标书评审' | '合同签约' | '赢单交付';
  source: string;
  loanStatus: '无借测' | '借测中' | '已退库';
  followCount: number;
  lastFollowAt: string;
  brand: '华为' | '深信服' | 'IPG' | '文亭';
  stagnantDays?: number;
  strategyPlan?: string;
  items?: EquipmentLineItem[];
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

export interface HubRow {
  id: string;
  code: string;
  title: string;
  customer: string;
  owner: string;
  amount?: number;
  receivedAmount?: number;
  invoiceAmount?: number;
  marginRate?: number;
  status: string;
  subGroup?: string;
  brand?: string;
  progress?: number;
  date: string;
  extra?: string;
  linkedProjectId?: string;
  linkedContractCode?: string;
  deliveryChecks?: boolean[];
  renewalChecks?: boolean[];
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
