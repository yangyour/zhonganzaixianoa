import type { ChannelPartnerRecord } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

export const CHANNEL_MOCK_STORAGE_KEY = 'zhonganoa_channel_workspace_v2';

export interface ChannelCustomDictItem {
  id: string;
  dictionaryCode: 'chn_coop_stage' | 'chn_coop_level' | 'chn_ops_tier';
  code: string;
  name: string;
  sortOrder: number;
  status: '有效' | '停用';
}

export interface ChannelCustomDictBundle {
  coopStages: ChannelCustomDictItem[];
  coopLevels: ChannelCustomDictItem[];
  opsTiers: ChannelCustomDictItem[];
}

export interface ChannelPartnerExtRecord extends ChannelPartnerRecord {
  level: string;
  coopStage: string;
  tierGroup: string;
  vendorLiaison: string;
  opsOwnerName: string;
  serviceSpecialistId: string;
  serviceSpecialistName: string;
  presalesOwnerName: string;
  upstreamChannel: string;
  employeeScale: string;
  industry: string;
  mainBusiness: string;
  regAddress: string;
  officeAddress: string;
  isPublicSea: boolean;
  seaEnteredAt: string;
  seaReason: string;
  assignedBy: string;
  assignedAt: string;
  signStatus: string;
  erpCode: string;
  creditLimitWan: number;
  customerCount: number;
  oppCount: number;
  renewalOppCount: number;
  oppTarget: number;
  oppActual: number;
  newSignTarget: number;
  devGoalNote: string;
  workPlanNote: string;
  yoyGrowthPct: number;
  lastYearActual: number;
  coopYears: number;
  qTargets: { Q1: number; Q2: number; Q3: number; Q4: number };
  qActuals: { Q1: number; Q2: number; Q3: number; Q4: number };
  monthlyActuals: number[];
}

export interface ChannelContractLineItem {
  id: string;
  productLine: string;
  productModel: string;
  qty: number;
  taxTotalPrice: number;
  serviceMode: string;
}

export interface ChannelCustomerContractRecord {
  id: string;
  contractNo: string;
  partnerId: string;
  customerId: string;
  customerName: string;
  brand: string;
  contractType: string;
  projectType: string;
  serviceType: string;
  amount: number;
  signDate: string;
  year: number;
  serviceEnd: string;
  isRenewed: boolean;
  convertedRenewal?: boolean;
  ownerName: string;
  items: ChannelContractLineItem[];
}

export interface ChannelRelatedCustomerRecord {
  customerId: string;
  customerName: string;
  industry: string;
  region: string;
  sales2024: number;
  sales2025: number;
  sales2026: number;
  yoyGrowthPct: number;
  continuous3Years: boolean;
  relationStrength: '战略深度' | '核心稳固' | '常规合作' | '待加强';
  opsStatus: '在营' | '重点攻坚' | '维保续费' | '流失预警';
  onsiteVisitCount: number;
  contractCount: number;
  remark: string;
}

export interface ChannelContactRecord {
  id: string;
  name: string;
  title: string;
  department: string;
  phone: string;
  email: string;
  roleTag: string;
  isPrimary: boolean;
}

export interface ChannelBriefingRecord {
  id: string;
  briefingNo: string;
  partnerId: string;
  reporterName: string;
  senderName: string;
  senderTitle: string;
  reportTime: string;
  targetAmount: number;
  completedAmount: number;
  oppPipelineAmount: number;
  renewalPipelineAmount: number;
  lostCustomerCount: number;
  sendStatus: '已发送' | '已批复' | '待发送';
  managerReply: string;
  repliedBy: string;
}

export interface ChannelTabItemRecord {
  id: string;
  code: string;
  title: string;
  customerName: string;
  brand: string;
  amount: number;
  stage: string;
  ownerName: string;
  date: string;
  extra?: string;
  subType?: string;
  presalesName?: string;
  loanStatus?: string;
  plannedStart?: string;
  plannedEnd?: string;
  actualStart?: string;
  actualEnd?: string;
  plannedManDays?: number;
  actualManDays?: number;
  serviceMode?: string;
  sourcePlatform?: string;
  testResult?: string;
  overdueDays?: number;
  mailSent?: boolean;
  expiryBucket?: '30d' | '60d' | '90d' | 'future' | 'history';
  productLine?: string;
  contactName?: string;
}

export interface LifecycleMatrixRule {
  id: string;
  dimensionCode: 'time' | 'finance' | 'industry' | 'customer' | 'product' | 'tech' | 'relation';
  dimensionName: string;
  weightPct: number;
  introCriteria: string;
  matureCriteria: string;
  transformCriteria: string;
  sortOrder: number;
}

export interface LifecycleDimensionScore {
  dimensionCode: string;
  dimensionName: string;
  score: number;
  stageHint: '引入期' | '成熟期' | '转型期';
  weightPct: number;
  evidence: string;
}

export interface ChannelAiLifecycleReport {
  id: string;
  partnerId: string;
  lifecycleStage: '引入期' | '成熟期' | '转型期';
  healthScore: number;
  cooperationIntensity: string;
  yoyGrowthPct: number;
  yearlySales: { year: number; amount: number }[];
  dimensionScores: LifecycleDimensionScore[];
  executiveSummary: string;
  actionSuggestions: string[];
  generatedBy: string;
  createdAt: string;
}

export interface ChannelWorkspaceMockState {
  dicts: ChannelCustomDictBundle;
  partners: ChannelPartnerExtRecord[];
  contracts: ChannelCustomerContractRecord[];
  customerRelations: Record<string, {
    relationStrength: ChannelRelatedCustomerRecord['relationStrength'];
    opsStatus: ChannelRelatedCustomerRecord['opsStatus'];
    onsiteVisitCount: number;
    remark: string;
  }>;
  extraCustomerLinks: Record<string, { customerId: string; customerName: string; industry: string; region: string }[]>;
  contacts: Record<string, ChannelContactRecord[]>;
  briefings: Record<string, ChannelBriefingRecord[]>;
  renewals: Record<string, ChannelTabItemRecord[]>;
  supports?: Record<string, ChannelTabItemRecord[]>;
  followedPartnerIds?: string[];
  matrixRules: LifecycleMatrixRule[];
  aiReports: Record<string, ChannelAiLifecycleReport>;
}

export const DEFAULT_CHANNEL_DICTS: ChannelCustomDictBundle = {
  coopStages: [
    { id: 'di:cs:1', dictionaryCode: 'chn_coop_stage', code: '合作运营', name: '合作运营', sortOrder: 1, status: '有效' },
    { id: 'di:cs:2', dictionaryCode: 'chn_coop_stage', code: '合作孵化', name: '合作孵化', sortOrder: 2, status: '有效' },
    { id: 'di:cs:3', dictionaryCode: 'chn_coop_stage', code: '合作项目', name: '合作项目', sortOrder: 3, status: '有效' },
    { id: 'di:cs:4', dictionaryCode: 'chn_coop_stage', code: '合作探索', name: '合作探索', sortOrder: 4, status: '有效' },
    { id: 'di:cs:5', dictionaryCode: 'chn_coop_stage', code: '成交过渠道', name: '成交过渠道', sortOrder: 5, status: '有效' },
    { id: 'di:cs:6', dictionaryCode: 'chn_coop_stage', code: '原厂渠道', name: '原厂渠道', sortOrder: 6, status: '有效' },
    { id: 'di:cs:7', dictionaryCode: 'chn_coop_stage', code: '未激活渠道', name: '未激活渠道', sortOrder: 7, status: '有效' },
    { id: 'di:cs:8', dictionaryCode: 'chn_coop_stage', code: '公海渠道', name: '公海渠道', sortOrder: 8, status: '有效' },
  ],
  coopLevels: [
    { id: 'di:cl:1', dictionaryCode: 'chn_coop_level', code: '原厂-钻石', name: '原厂-钻石', sortOrder: 1, status: '有效' },
    { id: 'di:cl:2', dictionaryCode: 'chn_coop_level', code: '原厂-铂金', name: '原厂-铂金', sortOrder: 2, status: '有效' },
    { id: 'di:cl:3', dictionaryCode: 'chn_coop_level', code: '众安-铂金', name: '众安-铂金', sortOrder: 3, status: '有效' },
    { id: 'di:cl:4', dictionaryCode: 'chn_coop_level', code: '众安-金牌', name: '众安-金牌', sortOrder: 4, status: '有效' },
    { id: 'di:cl:5', dictionaryCode: 'chn_coop_level', code: '金牌总代', name: '金牌总代', sortOrder: 5, status: '有效' },
    { id: 'di:cl:6', dictionaryCode: 'chn_coop_level', code: '核心银牌', name: '核心银牌', sortOrder: 6, status: '有效' },
    { id: 'di:cl:7', dictionaryCode: 'chn_coop_level', code: '认证伙伴', name: '认证伙伴', sortOrder: 7, status: '有效' },
  ],
  opsTiers: [
    { id: 'di:ot:1', dictionaryCode: 'chn_ops_tier', code: '基本盘渠道', name: '基本盘渠道', sortOrder: 1, status: '有效' },
    { id: 'di:ot:2', dictionaryCode: 'chn_ops_tier', code: '高价值渠道', name: '高价值渠道', sortOrder: 2, status: '有效' },
    { id: 'di:ot:3', dictionaryCode: 'chn_ops_tier', code: '待转化渠道', name: '待转化渠道', sortOrder: 3, status: '有效' },
    { id: 'di:ot:4', dictionaryCode: 'chn_ops_tier', code: '普通运营', name: '普通运营', sortOrder: 4, status: '有效' },
    { id: 'di:ot:5', dictionaryCode: 'chn_ops_tier', code: '普通渠道', name: '普通渠道', sortOrder: 5, status: '有效' },
    { id: 'di:ot:6', dictionaryCode: 'chn_ops_tier', code: '公海渠道', name: '公海渠道', sortOrder: 6, status: '有效' },
  ],
};

export const DEFAULT_LIFECYCLE_MATRIX_RULES: LifecycleMatrixRule[] = [
  { id: 'cmr:1', dimensionCode: 'time', dimensionName: '时间', weightPct: 10, introCriteria: '合作 1 年以内', matureCriteria: '合作 1 年以上且持续出单', transformCriteria: '合作 1 年以上并进入结构调整周期', sortOrder: 1 },
  { id: 'cmr:2', dimensionCode: 'finance', dimensionName: '经营', weightPct: 20, introCriteria: '营收起步增长或前期投入阶段', matureCriteria: '营收持续增长且增长率、毛利率稳定', transformCriteria: '增长率明显放缓，或销售额与利润率承压', sortOrder: 2 },
  { id: 'cmr:3', dimensionCode: 'industry', dimensionName: '行业', weightPct: 10, introCriteria: '主攻行业快速增长、需求明确', matureCriteria: '主攻行业稳定、具备拓展纵深', transformCriteria: '主攻行业受周期或政策影响出现收缩', sortOrder: 3 },
  { id: 'cmr:4', dimensionCode: 'customer', dimensionName: '客户', weightPct: 20, introCriteria: '客户类型单一，核心客户尚在积累', matureCriteria: '客户结构多元，复购与细分行业拓展稳健', transformCriteria: '老客流失加快或大客户需求大幅缩减', sortOrder: 4 },
  { id: 'cmr:5', dimensionCode: 'product', dimensionName: '产品', weightPct: 15, introCriteria: '成交产品单一、客单价偏低', matureCriteria: '刚需产品稳定出货，战略新产品持续突破', transformCriteria: '需借战略新品稳固老客或切入新场景', sortOrder: 5 },
  { id: 'cmr:6', dimensionCode: 'tech', dimensionName: '技术', weightPct: 10, introCriteria: '对总代与原厂售前交付依赖较高', matureCriteria: '具备独立交付能力，常规项目自主闭环', transformCriteria: '传统产品可自交付，新品方案需总代赋能', sortOrder: 6 },
  { id: 'cmr:7', dimensionCode: 'relation', dimensionName: '关系', weightPct: 15, introCriteria: '合作磨合阶段，双方持续对齐规则', matureCriteria: '高层互信稳固，联合拓展预期清晰', transformCriteria: '关系存续但需重塑利益机制与联合打法', sortOrder: 7 },
];

function mkPartner(
  partial: Partial<ChannelPartnerExtRecord> & {
    id: string;
    code: string;
    name: string;
    tier: ChannelPartnerRecord['tier'];
    level: string;
    coopStage: string;
    tierGroup: string;
    region: ChannelPartnerRecord['region'];
    owner: string;
    annualTarget: number;
    actualAmount: number;
    brands: string[];
  }
): ChannelPartnerExtRecord {
  const target = partial.annualTarget;
  const actual = partial.actualAmount;
  const lastYear = partial.lastYearActual ?? Math.round(actual * 0.84);
  const yoy = lastYear > 0 ? Number((((actual - lastYear) / lastYear) * 100).toFixed(1)) : 0;
  const qTargets = partial.qTargets ?? {
    Q1: Math.round(target * 0.2),
    Q2: Math.round(target * 0.24),
    Q3: Math.round(target * 0.26),
    Q4: Math.max(0, target - Math.round(target * 0.7)),
  };
  const qActuals = partial.qActuals ?? {
    Q1: Math.round(actual * 0.19),
    Q2: Math.round(actual * 0.25),
    Q3: Math.round(actual * 0.27),
    Q4: Math.max(0, actual - Math.round(actual * 0.71)),
  };
  const monthlyActuals = partial.monthlyActuals ?? [
    Math.round(qActuals.Q1 * 0.3), Math.round(qActuals.Q1 * 0.32), Math.round(qActuals.Q1 * 0.38),
    Math.round(qActuals.Q2 * 0.31), Math.round(qActuals.Q2 * 0.33), Math.round(qActuals.Q2 * 0.36),
    Math.round(qActuals.Q3 * 0.3), Math.round(qActuals.Q3 * 0.34), Math.round(qActuals.Q3 * 0.36),
    Math.round(qActuals.Q4 * 0.32), Math.round(qActuals.Q4 * 0.34), Math.round(qActuals.Q4 * 0.34),
  ];
  return {
    status: '合作中',
    rebateRate: partial.tier === '金牌总代' ? '6.0%' : partial.tier === '核心银牌' ? '5.0%' : '4.0%',
    activeCustomers: 12,
    contractCount: 8,
    overdueFollowDays: 5,
    lastFollowAt: '2026-12-20',
    contactName: '林致远',
    contactPhone: '13823118890',
    creditLevel: partial.tier === '金牌总代' ? 'AAA' : partial.tier === '核心银牌' ? 'AA' : 'A',
    followLogs: [
      { id: `fl-${partial.id}-1`, date: '2026-12-20', operator: partial.owner, content: '完成季度业绩核对与重点客户续费排期确认。' },
    ],
    vendorLiaison: '张伟（原厂区域渠道经理）',
    opsOwnerName: partial.owner,
    serviceSpecialistId: 'emp-s1',
    serviceSpecialistName: '吴思琪',
    presalesOwnerName: '方明',
    upstreamChannel: '华南直供中心',
    employeeScale: '100-299人',
    industry: '政企与高端制造集成',
    mainBusiness: '网络安全集成、数据防泄密与云桌面运维服务',
    regAddress: '深圳市南山区高新南一道创维大厦 A 座 16 层',
    officeAddress: '深圳市南山区高新南一道创维大厦 A 座 16 层',
    isPublicSea: false,
    seaEnteredAt: '',
    seaReason: '',
    assignedBy: '向望俊',
    assignedAt: '2026-01-12',
    signStatus: '已签约',
    erpCode: `ERP-${partial.code}`,
    creditLimitWan: partial.tier === '金牌总代' ? 600 : partial.tier === '核心银牌' ? 260 : 100,
    customerCount: partial.activeCustomers ?? 12,
    oppCount: 7,
    renewalOppCount: 4,
    oppTarget: Math.round(target * 1.35),
    oppActual: Math.round(actual * 1.25),
    newSignTarget: Math.round(target * 0.32),
    devGoalNote: '巩固基本盘续费率 92%+，突破 2 家以上制造集团战略新品。',
    workPlanNote: '每月联合高层回访 1 次，Q4 冲刺终端安全与零信任批量替换。',
    yoyGrowthPct: yoy,
    lastYearActual: lastYear,
    coopYears: 4,
    qTargets,
    qActuals,
    monthlyActuals,
    ...partial,
  };
}

export const INITIAL_CHANNEL_PARTNERS: ChannelPartnerExtRecord[] = [
  mkPartner({
    id: 'ch0', code: 'QD-2026-000', name: '深圳市众志天成科技有限公司',
    tier: '金牌总代', level: '原厂-钻石', coopStage: '合作运营', tierGroup: '高价值渠道',
    region: '华南大区', status: '合作中', owner: '向望俊', serviceSpecialistName: '吴思琪',
    annualTarget: 2200, actualAmount: 2480, lastYearActual: 1960, rebateRate: '6.8%',
    activeCustomers: 34, customerCount: 34, contractCount: 24, oppCount: 16, renewalOppCount: 11,
    overdueFollowDays: 2, lastFollowAt: '2026-12-26', brands: ['深信服', '华为', 'IP-guard', '文亭'],
    contactName: '周明辉', contactPhone: '13802298866', creditLevel: 'AAA', creditLimitWan: 900,
    employeeScale: '300-499人', industry: '医疗制造与金融政企安全集成', coopYears: 6,
    devGoalNote: '年度总业绩冲刺 2,600 万，医疗与新能源制造联合方案复制 8 家标杆。',
    workPlanNote: '周度联合商机复盘，12 月底完成迈瑞与比亚迪续费锁单。',
    followLogs: [
      { id: 'fl-ch0-1', date: '2026-12-26', operator: '向望俊', content: '与周总敲定 2027 年深信服 + IP-guard 联合激励框架，确认 Q4 两笔千万级大单收口时间。' },
      { id: 'fl-ch0-2', date: '2026-12-14', operator: '吴思琪', content: '完成 11 家核心续费客户的维保清单核对，已全部转入营销商机跟踪。' },
    ],
  }),
  mkPartner({
    id: 'ch1', code: 'QD-2026-001', name: '神州数码（深圳）系统集成有限公司',
    tier: '金牌总代', level: '原厂-钻石', coopStage: '合作运营', tierGroup: '基本盘渠道',
    region: '华南大区', status: '合作中', owner: '陈志远', serviceSpecialistName: '吴思琪',
    annualTarget: 1800, actualAmount: 1965, lastYearActual: 1680, rebateRate: '6.5%',
    activeCustomers: 28, customerCount: 28, contractCount: 19, oppCount: 14, renewalOppCount: 9,
    overdueFollowDays: 3, lastFollowAt: '2026-12-25', brands: ['华为', '深信服', 'IP-guard'],
    contactName: '梁志强', contactPhone: '13823118890', creditLevel: 'AAA', creditLimitWan: 750, coopYears: 5,
    followLogs: [
      { id: 'fl1', date: '2026-12-25', operator: '陈志远', content: '确认 Q4 华为核心交换机冲刺返点政策，下周补签 2 笔制造大单。' },
      { id: 'fl2', date: '2026-12-08', operator: '陈志远', content: '联合完成华南制造业客户安全架构技术沙龙，新增 6 条高意向商机。' },
    ],
  }),
  mkPartner({
    id: 'ch2', code: 'QD-2026-002', name: '广州云帆数科信息技术有限公司',
    tier: '核心银牌', level: '众安-铂金', coopStage: '合作项目', tierGroup: '基本盘渠道',
    region: '华南大区', status: '预警跟进', owner: '王海洋', serviceSpecialistName: '孙晓梅',
    annualTarget: 1100, actualAmount: 842, lastYearActual: 980, rebateRate: '5.0%',
    activeCustomers: 16, customerCount: 16, contractCount: 11, oppCount: 8, renewalOppCount: 5,
    overdueFollowDays: 21, lastFollowAt: '2026-12-07', brands: ['深信服', 'IP-guard'],
    contactName: '周文博', contactPhone: '13922456712', creditLevel: 'AA', creditLimitWan: 320, coopYears: 4,
    devGoalNote: '遏制华南金融客户流失，Q4 追回 240 万缺口。',
    workPlanNote: '下周联合原厂上门拜访核心老客，推进国产化替换测试。',
  }),
  mkPartner({
    id: 'ch3', code: 'QD-2026-003', name: '上海华信智联网络科技有限公司',
    tier: '金牌总代', level: '原厂-铂金', coopStage: '合作运营', tierGroup: '高价值渠道',
    region: '华东大区', status: '合作中', owner: '刘思远', serviceSpecialistName: '吴思琪',
    annualTarget: 1500, actualAmount: 1620, lastYearActual: 1320, rebateRate: '6.0%',
    activeCustomers: 23, customerCount: 23, contractCount: 15, oppCount: 12, renewalOppCount: 7,
    overdueFollowDays: 5, lastFollowAt: '2026-12-23', brands: ['华为', '文亭', '长亭'],
    contactName: '徐晓明', contactPhone: '13661890234', creditLevel: 'AAA', creditLimitWan: 580, coopYears: 5,
  }),
  mkPartner({
    id: 'ch4', code: 'QD-2026-004', name: '北京中科安盾系统工程有限公司',
    tier: '核心银牌', level: '众安-铂金', coopStage: '合作运营', tierGroup: '高价值渠道',
    region: '华北大区', status: '合作中', owner: '陈志远', serviceSpecialistName: '孙晓梅',
    annualTarget: 950, actualAmount: 1015, lastYearActual: 820, rebateRate: '5.5%',
    activeCustomers: 14, customerCount: 14, contractCount: 9, oppCount: 9, renewalOppCount: 5,
    overdueFollowDays: 8, lastFollowAt: '2026-12-20', brands: ['深信服', '文亭', '天融信'],
    contactName: '赵宇轩', contactPhone: '13501287761', creditLevel: 'AA', creditLimitWan: 360, coopYears: 3,
  }),
  mkPartner({
    id: 'ch5', code: 'QD-2026-005', name: '成都锦程数安科技有限公司',
    tier: '认证伙伴', level: '众安-金牌', coopStage: '合作孵化', tierGroup: '待转化渠道',
    region: '西南大区', status: '预警跟进', owner: '林小燕', serviceSpecialistName: '孙晓梅',
    annualTarget: 620, actualAmount: 385, lastYearActual: 450, rebateRate: '4.5%',
    activeCustomers: 9, customerCount: 9, contractCount: 5, oppCount: 6, renewalOppCount: 2,
    overdueFollowDays: 34, lastFollowAt: '2026-11-24', brands: ['IP-guard', '深信服'],
    contactName: '唐建华', contactPhone: '13880912345', creditLevel: 'A', creditLimitWan: 140, coopYears: 2,
  }),
  mkPartner({
    id: 'ch6', code: 'QD-2026-006', name: '杭州星河云网科技股份有限公司',
    tier: '核心银牌', level: '众安-金牌', coopStage: '合作孵化', tierGroup: '待转化渠道',
    region: '华东大区', status: '准入审核', owner: '刘思远', serviceSpecialistName: '吴思琪',
    annualTarget: 800, actualAmount: 690, lastYearActual: 490, rebateRate: '5.0%',
    activeCustomers: 11, customerCount: 11, contractCount: 7, oppCount: 10, renewalOppCount: 3,
    overdueFollowDays: 2, lastFollowAt: '2026-12-26', brands: ['华为', 'IP-guard', '安恒'],
    contactName: '沈佳妮', contactPhone: '13758129903', creditLevel: 'AA', creditLimitWan: 240, coopYears: 1,
  }),
  mkPartner({
    id: 'ch7', code: 'QD-2026-007', name: '东莞宏达信息安全服务有限公司',
    tier: '核心银牌', level: '众安-铂金', coopStage: '合作运营', tierGroup: '基本盘渠道',
    region: '华南大区', status: '合作中', owner: '向望俊', serviceSpecialistName: '吴思琪',
    annualTarget: 1200, actualAmount: 1140, lastYearActual: 1030, rebateRate: '5.5%',
    activeCustomers: 19, customerCount: 19, contractCount: 13, oppCount: 8, renewalOppCount: 6,
    overdueFollowDays: 6, lastFollowAt: '2026-12-22', brands: ['深信服', 'IP-guard', '华三'],
    contactName: '黄志伟', contactPhone: '13925884410', creditLevel: 'AA', creditLimitWan: 380, coopYears: 4,
  }),
  mkPartner({
    id: 'ch8', code: 'QD-2026-008', name: '苏州工业园区智盾网安科技有限公司',
    tier: '金牌总代', level: '原厂-铂金', coopStage: '合作运营', tierGroup: '基本盘渠道',
    region: '华东大区', status: '合作中', owner: '刘思远', serviceSpecialistName: '张敏',
    annualTarget: 1350, actualAmount: 1410, lastYearActual: 1180, rebateRate: '6.2%',
    activeCustomers: 21, customerCount: 21, contractCount: 14, oppCount: 11, renewalOppCount: 8,
    overdueFollowDays: 4, lastFollowAt: '2026-12-24', brands: ['华为', '深信服', '腾讯云'],
    contactName: '顾明德', contactPhone: '13913125501', creditLevel: 'AAA', creditLimitWan: 520, coopYears: 5,
  }),
  mkPartner({
    id: 'ch9', code: 'QD-2026-009', name: '南京金陵数联系统集成有限公司',
    tier: '核心银牌', level: '核心银牌', coopStage: '合作项目', tierGroup: '普通运营',
    region: '华东大区', status: '合作中', owner: '王海洋', serviceSpecialistName: '张敏',
    annualTarget: 760, actualAmount: 650, lastYearActual: 610, rebateRate: '5.0%',
    activeCustomers: 10, customerCount: 10, contractCount: 7, oppCount: 5, renewalOppCount: 3,
    overdueFollowDays: 11, lastFollowAt: '2026-12-17', brands: ['华为', '华三'],
    contactName: '钱学森', contactPhone: '13851449012', creditLevel: 'AA', creditLimitWan: 200, coopYears: 3,
  }),
  mkPartner({
    id: 'ch10', code: 'QD-2026-010', name: '天津海河网信安全技术有限公司',
    tier: '核心银牌', level: '众安-金牌', coopStage: '合作项目', tierGroup: '普通运营',
    region: '华北大区', status: '合作中', owner: '陈志远', serviceSpecialistName: '孙晓梅',
    annualTarget: 680, actualAmount: 580, lastYearActual: 520, rebateRate: '5.0%',
    activeCustomers: 9, customerCount: 9, contractCount: 6, oppCount: 6, renewalOppCount: 3,
    overdueFollowDays: 9, lastFollowAt: '2026-12-19', brands: ['深信服', '天融信'],
    contactName: '高启明', contactPhone: '13820113456', creditLevel: 'AA', creditLimitWan: 180, coopYears: 2,
  }),
  mkPartner({
    id: 'ch11', code: 'QD-2026-011', name: '重庆山城云盾信息技术有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '合作探索', tierGroup: '待转化渠道',
    region: '西南大区', status: '合作中', owner: '林小燕', serviceSpecialistName: '张敏',
    annualTarget: 420, actualAmount: 295, lastYearActual: 180, rebateRate: '4.0%',
    activeCustomers: 6, customerCount: 6, contractCount: 4, oppCount: 5, renewalOppCount: 1,
    overdueFollowDays: 7, lastFollowAt: '2026-12-21', brands: ['深信服', '阿里云'],
    contactName: '罗志远', contactPhone: '13983221109', creditLevel: 'A', creditLimitWan: 100, coopYears: 1,
  }),
  mkPartner({
    id: 'ch12', code: 'QD-2026-012', name: '武汉光谷信创系统工程有限公司',
    tier: '金牌总代', level: '金牌总代', coopStage: '原厂渠道', tierGroup: '高价值渠道',
    region: '华南大区', status: '合作中', owner: '向望俊', serviceSpecialistName: '吴思琪',
    annualTarget: 1400, actualAmount: 1490, lastYearActual: 1210, rebateRate: '6.0%',
    activeCustomers: 18, customerCount: 18, contractCount: 12, oppCount: 10, renewalOppCount: 6,
    overdueFollowDays: 4, lastFollowAt: '2026-12-24', brands: ['华为', '深信服', '文亭'],
    contactName: '彭建军', contactPhone: '13871002298', creditLevel: 'AAA', creditLimitWan: 500, coopYears: 4,
  }),
  mkPartner({
    id: 'ch13', code: 'QD-2026-013', name: '佛山智造云网科技有限公司',
    tier: '核心银牌', level: '核心银牌', coopStage: '成交过渠道', tierGroup: '普通渠道',
    region: '华南大区', status: '合作中', owner: '王海洋', serviceSpecialistName: '吴思琪',
    annualTarget: 520, actualAmount: 435, lastYearActual: 390, rebateRate: '4.8%',
    activeCustomers: 8, customerCount: 8, contractCount: 5, oppCount: 4, renewalOppCount: 2,
    overdueFollowDays: 13, lastFollowAt: '2026-12-15', brands: ['IP-guard', '华为'],
    contactName: '何家辉', contactPhone: '13928651123', creditLevel: 'AA', creditLimitWan: 160, coopYears: 3,
  }),
  mkPartner({
    id: 'ch14', code: 'QD-2026-014', name: '青岛海蓝数字安全科技有限公司',
    tier: '核心银牌', level: '原厂-铂金', coopStage: '原厂渠道', tierGroup: '基本盘渠道',
    region: '华北大区', status: '合作中', owner: '陈志远', serviceSpecialistName: '张敏',
    annualTarget: 880, actualAmount: 810, lastYearActual: 750, rebateRate: '5.5%',
    activeCustomers: 13, customerCount: 13, contractCount: 8, oppCount: 7, renewalOppCount: 4,
    overdueFollowDays: 10, lastFollowAt: '2026-12-18', brands: ['华为', '长亭', '深信服'],
    contactName: '孙海涛', contactPhone: '13853218876', creditLevel: 'AA', creditLimitWan: 280, coopYears: 3,
  }),
  mkPartner({
    id: 'ch15', code: 'QD-2026-015', name: '厦门鹭岛网络安全有限公司',
    tier: '认证伙伴', level: '众安-金牌', coopStage: '合作孵化', tierGroup: '待转化渠道',
    region: '华南大区', status: '合作中', owner: '向望俊', serviceSpecialistName: '孙晓梅',
    annualTarget: 460, actualAmount: 360, lastYearActual: 240, rebateRate: '4.5%',
    activeCustomers: 7, customerCount: 7, contractCount: 4, oppCount: 6, renewalOppCount: 2,
    overdueFollowDays: 5, lastFollowAt: '2026-12-23', brands: ['深信服', '文亭'],
    contactName: '蔡明珠', contactPhone: '13859216670', creditLevel: 'A', creditLimitWan: 120, coopYears: 1,
  }),
  mkPartner({
    id: 'ch16', code: 'QD-2026-016', name: '西安秦盾信安科技有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '成交过渠道', tierGroup: '普通渠道',
    region: '西南大区', status: '预警跟进', owner: '林小燕', serviceSpecialistName: '孙晓梅',
    annualTarget: 380, actualAmount: 215, lastYearActual: 310, rebateRate: '4.0%',
    activeCustomers: 5, customerCount: 5, contractCount: 3, oppCount: 2, renewalOppCount: 1,
    overdueFollowDays: 26, lastFollowAt: '2026-12-02', brands: ['天融信', '深信服'],
    contactName: '马志强', contactPhone: '13709213344', creditLevel: 'A', creditLimitWan: 90, coopYears: 3,
  }),
  mkPartner({
    id: 'ch17', code: 'QD-2026-017', name: '珠海横琴数科集成有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '合作探索', tierGroup: '普通渠道',
    region: '华南大区', status: '准入审核', owner: '王海洋', serviceSpecialistName: '吴思琪',
    annualTarget: 0, actualAmount: 65, lastYearActual: 0, rebateRate: '4.0%',
    activeCustomers: 2, customerCount: 2, contractCount: 1, oppCount: 3, renewalOppCount: 0,
    overdueFollowDays: 6, lastFollowAt: '2026-12-22', brands: ['IP-guard', '腾讯云'],
    contactName: '陈嘉铭', contactPhone: '13825607788', creditLevel: 'A', creditLimitWan: 60, coopYears: 1,
  }),
  mkPartner({
    id: 'ch18', code: 'QD-2026-018', name: '宁波港城数安信息有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '未激活渠道', tierGroup: '普通渠道',
    region: '华东大区', status: '预警跟进', owner: '刘思远', serviceSpecialistName: '张敏',
    annualTarget: 0, actualAmount: 0, lastYearActual: 85, rebateRate: '4.0%',
    activeCustomers: 1, customerCount: 1, contractCount: 0, oppCount: 1, renewalOppCount: 0,
    overdueFollowDays: 58, lastFollowAt: '2026-10-31', brands: ['华为'],
    contactName: '郑晓东', contactPhone: '13957401122', creditLevel: 'A', creditLimitWan: 50, coopYears: 2,
  }),
  mkPartner({
    id: 'ch19', code: 'QD-2026-019', name: '昆明云岭智网科技有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '公海渠道', tierGroup: '公海渠道',
    region: '西南大区', status: '已冻结', owner: '公海待认领', serviceSpecialistName: '未分配',
    annualTarget: 300, actualAmount: 90, lastYearActual: 160, rebateRate: '4.0%',
    activeCustomers: 3, customerCount: 3, contractCount: 2, oppCount: 1, renewalOppCount: 0,
    overdueFollowDays: 72, lastFollowAt: '2026-10-17', brands: ['深信服'],
    contactName: '杨志国', contactPhone: '13888120987', creditLevel: 'A', creditLimitWan: 80, coopYears: 2,
    isPublicSea: true, seaEnteredAt: '2026-11-15', seaReason: '连续 60 天无有效跟进，系统自动回收至渠道公海',
  }),
  mkPartner({
    id: 'ch20', code: 'QD-2026-020', name: '济南齐鲁安捷系统科技有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '公海渠道', tierGroup: '公海渠道',
    region: '华北大区', status: '已冻结', owner: '公海待认领', serviceSpecialistName: '未分配',
    annualTarget: 0, actualAmount: 45, lastYearActual: 110, rebateRate: '4.0%',
    activeCustomers: 2, customerCount: 2, contractCount: 1, oppCount: 0, renewalOppCount: 0,
    overdueFollowDays: 65, lastFollowAt: '2026-10-24', brands: ['IP-guard', '华三'],
    contactName: '李建波', contactPhone: '13953129900', creditLevel: 'A', creditLimitWan: 60, coopYears: 2,
    isPublicSea: true, seaEnteredAt: '2026-11-28', seaReason: '原负责接口人调岗释放至公海池',
  }),
  mkPartner({
    id: 'ch21', code: 'QD-2026-021', name: '惠州大亚湾网安数通有限公司',
    tier: '认证伙伴', level: '认证伙伴', coopStage: '公海渠道', tierGroup: '公海渠道',
    region: '华南大区', status: '已冻结', owner: '公海待认领', serviceSpecialistName: '未分配',
    annualTarget: 260, actualAmount: 110, lastYearActual: 140, rebateRate: '4.0%',
    activeCustomers: 4, customerCount: 4, contractCount: 2, oppCount: 2, renewalOppCount: 1,
    overdueFollowDays: 46, lastFollowAt: '2026-11-12', brands: ['华为', '深信服'],
    contactName: '叶文强', contactPhone: '13829914455', creditLevel: 'A', creditLimitWan: 80, coopYears: 2,
    isPublicSea: true, seaEnteredAt: '2026-12-05', seaReason: '主动退回公海重新统筹分配',
  }),
];

// 跨渠道多对多客户合同样本（同一终端客户如迈瑞医疗/比亚迪半导体同时在多家渠道有独立合同，严格按 partnerId 隔离）
export const INITIAL_CHANNEL_CONTRACTS: ChannelCustomerContractRecord[] = [
  // ch0 深圳市众志天成科技有限公司 — 迈瑞医疗（连续三年合作 2024/2025/2026）
  {
    id: 'cct-101', contractNo: 'XSHT-2024-0318', partnerId: 'ch0', customerId: 'cus-mindray',
    customerName: '深圳市迈瑞生物医疗电子股份有限公司', brand: '深信服',
    contractType: '销售合同', projectType: '边界与终端安全扩容', serviceType: '总代联合交付',
    amount: 286, signDate: '2024-05-18', year: 2024, serviceEnd: '2027-05-17', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-101-1', productLine: '下一代防火墙 AF', productModel: 'AF-1000-FH2800', qty: 4, taxTotalPrice: 176, serviceMode: '原厂+总代双保' },
      { id: 'li-101-2', productLine: '终端检测响应 EDR', productModel: 'EDR-EP-3500', qty: 3500, taxTotalPrice: 110, serviceMode: '渠道驻场巡检' },
    ],
  },
  {
    id: 'cct-102', contractNo: 'XSHT-2025-0642', partnerId: 'ch0', customerId: 'cus-mindray',
    customerName: '深圳市迈瑞生物医疗电子股份有限公司', brand: 'IP-guard',
    contractType: '销售合同', projectType: '研发文档透明加密升级', serviceType: '原厂标准维保',
    amount: 342, signDate: '2025-07-10', year: 2025, serviceEnd: '2028-07-09', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-102-1', productLine: '文档加密与防泄密', productModel: 'IPG-V4-ENC-5000', qty: 5000, taxTotalPrice: 268, serviceMode: '总代远程+季度巡检' },
      { id: 'li-102-2', productLine: '终端安全审计模块', productModel: 'IPG-V4-AUD-5000', qty: 1, taxTotalPrice: 74, serviceMode: '原厂标准支持' },
    ],
  },
  {
    id: 'cct-103', contractNo: 'XSHT-2026-0912', partnerId: 'ch0', customerId: 'cus-mindray',
    customerName: '深圳市迈瑞生物医疗电子股份有限公司', brand: '深信服',
    contractType: '框架增购合同', projectType: '零信任 aTrust 全球研发接入', serviceType: '7×24 托管响应',
    amount: 468, signDate: '2026-09-22', year: 2026, serviceEnd: '2029-09-21', isRenewed: false, ownerName: '向望俊',
    items: [
      { id: 'li-103-1', productLine: '零信任访问控制 aTrust', productModel: 'aTrust-2200-HA', qty: 2, taxTotalPrice: 288, serviceMode: '7×24 托管响应' },
      { id: 'li-103-2', productLine: '安全感知管理平台 SIP', productModel: 'SIP-5000-PRO', qty: 1, taxTotalPrice: 180, serviceMode: '总代原厂联调' },
    ],
  },
  // ch0 — 比亚迪半导体（连续三年合作 2024/2025/2026）
  {
    id: 'cct-104', contractNo: 'XSHT-2024-0811', partnerId: 'ch0', customerId: 'cus-bydsemi',
    customerName: '比亚迪半导体股份有限公司', brand: '华为',
    contractType: '销售合同', projectType: '园区核心网与安全联动', serviceType: '原厂维保',
    amount: 310, signDate: '2024-08-19', year: 2024, serviceEnd: '2027-08-18', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-104-1', productLine: '数据中心交换机', productModel: 'CE6865E-48S8CQ', qty: 8, taxTotalPrice: 224, serviceMode: '原厂备件先行' },
      { id: 'li-104-2', productLine: '乾坤安全网关', productModel: 'USG6655F-AC', qty: 2, taxTotalPrice: 86, serviceMode: '渠道部署交付' },
    ],
  },
  {
    id: 'cct-105', contractNo: 'XSHT-2025-1029', partnerId: 'ch0', customerId: 'cus-bydsemi',
    customerName: '比亚迪半导体股份有限公司', brand: '文亭',
    contractType: '销售合同', projectType: '工控车间数据安全隔离', serviceType: '渠道服务',
    amount: 395, signDate: '2025-10-12', year: 2025, serviceEnd: '2027-10-11', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-105-1', productLine: '工控安全隔离网闸', productModel: 'WT-GAP-4000G', qty: 6, taxTotalPrice: 255, serviceMode: '渠道驻场交付' },
      { id: 'li-105-2', productLine: '工控审计分析探针', productModel: 'WT-ICS-2600', qty: 4, taxTotalPrice: 140, serviceMode: '总代季度巡检' },
    ],
  },
  {
    id: 'cct-106', contractNo: 'XSHT-2026-1145', partnerId: 'ch0', customerId: 'cus-bydsemi',
    customerName: '比亚迪半导体股份有限公司', brand: '华为',
    contractType: '销售合同', projectType: '晶圆厂二期全闪存储与防火墙', serviceType: '总代联合交付',
    amount: 520, signDate: '2026-11-05', year: 2026, serviceEnd: '2029-11-04', isRenewed: false, ownerName: '向望俊',
    items: [
      { id: 'li-106-1', productLine: '高端防火墙 HiSecEngine', productModel: 'USG6715F-AC', qty: 4, taxTotalPrice: 312, serviceMode: '总代原厂联调' },
      { id: 'li-106-2', productLine: '数据防泄漏审计', productModel: 'HiSec-DLP-3000', qty: 2, taxTotalPrice: 208, serviceMode: '原厂标准维保' },
    ],
  },
  // ch0 — 顺丰速运（连续三年合作）
  {
    id: 'cct-107', contractNo: 'XSHT-2024-0422', partnerId: 'ch0', customerId: 'cus-sf',
    customerName: '顺丰速运集团信息中心', brand: '深信服',
    contractType: '维保续费合同', projectType: '全国分拨中心上网行为管理', serviceType: '渠道服务',
    amount: 190, signDate: '2024-04-09', year: 2024, serviceEnd: '2026-04-08', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-107-1', productLine: '全网行为管理 AC', productModel: 'AC-1000-F2600', qty: 12, taxTotalPrice: 190, serviceMode: '渠道季度巡检' },
    ],
  },
  {
    id: 'cct-108', contractNo: 'XSHT-2025-0519', partnerId: 'ch0', customerId: 'cus-sf',
    customerName: '顺丰速运集团信息中心', brand: '深信服',
    contractType: '维保续费合同', projectType: '分拨中心安全态势升级', serviceType: '渠道服务',
    amount: 245, signDate: '2025-05-14', year: 2025, serviceEnd: '2027-05-13', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-108-1', productLine: '安全感知平台 SIP', productModel: 'SIP-3000-STD', qty: 2, taxTotalPrice: 245, serviceMode: '原厂+渠道联合' },
    ],
  },
  {
    id: 'cct-109', contractNo: 'XSHT-2026-0731', partnerId: 'ch0', customerId: 'cus-sf',
    customerName: '顺丰速运集团信息中心', brand: 'IP-guard',
    contractType: '销售合同', projectType: '物流调度终端防泄密', serviceType: '原厂标准维保',
    amount: 298, signDate: '2026-07-22', year: 2026, serviceEnd: '2028-07-21', isRenewed: false, ownerName: '向望俊',
    items: [
      { id: 'li-109-1', productLine: '终端桌面管控', productModel: 'IPG-V4-DESK-4000', qty: 4000, taxTotalPrice: 298, serviceMode: '原厂远程支持' },
    ],
  },
  // ch0 — 招商银行数据中心（近两年合作，非三年持续）
  {
    id: 'cct-110', contractNo: 'XSHT-2025-0881', partnerId: 'ch0', customerId: 'cus-cmb',
    customerName: '招商银行股份有限公司数据中心', brand: '文亭',
    contractType: '销售合同', projectType: '金融数据分类分级', serviceType: '总代联合交付',
    amount: 260, signDate: '2025-08-29', year: 2025, serviceEnd: '2027-08-28', isRenewed: true, ownerName: '向望俊',
    items: [
      { id: 'li-110-1', productLine: '数据资产测绘平台', productModel: 'WT-DSM-8000', qty: 1, taxTotalPrice: 260, serviceMode: '驻场实施' },
    ],
  },
  {
    id: 'cct-111', contractNo: 'XSHT-2026-1018', partnerId: 'ch0', customerId: 'cus-cmb',
    customerName: '招商银行股份有限公司数据中心', brand: '深信服',
    contractType: '销售合同', projectType: '研发区云桌面二期', serviceType: '原厂标准维保',
    amount: 345, signDate: '2026-10-11', year: 2026, serviceEnd: '2029-10-10', isRenewed: false, ownerName: '向望俊',
    items: [
      { id: 'li-111-1', productLine: '桌面云 aDesk', productModel: 'aDesk-VDI-1200', qty: 1200, taxTotalPrice: 345, serviceMode: '原厂+总代双保' },
    ],
  },
  // ch1 神州数码（深圳）— 同样服务 迈瑞医疗 & 顺丰速运（体现“跟资产走、跟合同走”多对多隔离！）
  {
    id: 'cct-201', contractNo: 'XSHT-2024-0210', partnerId: 'ch1', customerId: 'cus-mindray',
    customerName: '深圳市迈瑞生物医疗电子股份有限公司', brand: '华为',
    contractType: '销售合同', projectType: '深圳总部骨干交换机更新', serviceType: '原厂维保',
    amount: 410, signDate: '2024-03-15', year: 2024, serviceEnd: '2027-03-14', isRenewed: true, ownerName: '陈志远',
    items: [
      { id: 'li-201-1', productLine: '框式核心交换机', productModel: 'CE16808-AC', qty: 2, taxTotalPrice: 410, serviceMode: '原厂金牌服务' },
    ],
  },
  {
    id: 'cct-202', contractNo: 'XSHT-2025-0419', partnerId: 'ch1', customerId: 'cus-mindray',
    customerName: '深圳市迈瑞生物医疗电子股份有限公司', brand: '华为',
    contractType: '销售合同', projectType: '光明基地无线 Wi-Fi 7 覆盖', serviceType: '渠道服务',
    amount: 495, signDate: '2025-06-20', year: 2025, serviceEnd: '2028-06-19', isRenewed: true, ownerName: '陈志远',
    items: [
      { id: 'li-202-1', productLine: '园区无线 AP', productModel: 'AirEngine-8771-X1T', qty: 120, taxTotalPrice: 335, serviceMode: '渠道部署' },
      { id: 'li-202-2', productLine: '无线控制器 AC', productModel: 'AC6805-HA', qty: 2, taxTotalPrice: 160, serviceMode: '原厂备件先行' },
    ],
  },
  {
    id: 'cct-203', contractNo: 'XSHT-2026-0833', partnerId: 'ch1', customerId: 'cus-mindray',
    customerName: '深圳市迈瑞生物医疗电子股份有限公司', brand: 'IP-guard',
    contractType: '销售合同', projectType: '海外分支终端准入统一管控', serviceType: '原厂标准维保',
    amount: 560, signDate: '2026-08-14', year: 2026, serviceEnd: '2029-08-13', isRenewed: false, ownerName: '陈志远',
    items: [
      { id: 'li-203-1', productLine: '网络准入控制 NAC', productModel: 'IPG-NAC-6000', qty: 2, taxTotalPrice: 560, serviceMode: '总代远程+巡检' },
    ],
  },
  {
    id: 'cct-204', contractNo: 'XSHT-2024-0901', partnerId: 'ch1', customerId: 'cus-dji',
    customerName: '深圳市大疆创新科技有限公司', brand: '深信服',
    contractType: '销售合同', projectType: '研发区超融合资源池扩容', serviceType: '总代联合交付',
    amount: 320, signDate: '2024-09-12', year: 2024, serviceEnd: '2027-09-11', isRenewed: true, ownerName: '陈志远',
    items: [
      { id: 'li-204-1', productLine: '超融合一体机 HCI', productModel: 'aServer-2205-G3', qty: 6, taxTotalPrice: 320, serviceMode: '原厂金牌服务' },
    ],
  },
  {
    id: 'cct-205', contractNo: 'XSHT-2025-1102', partnerId: 'ch1', customerId: 'cus-dji',
    customerName: '深圳市大疆创新科技有限公司', brand: '深信服',
    contractType: '销售合同', projectType: '核心代码库堡垒机替换', serviceType: '渠道服务',
    amount: 380, signDate: '2025-11-03', year: 2025, serviceEnd: '2028-11-02', isRenewed: true, ownerName: '陈志远',
    items: [
      { id: 'li-205-1', productLine: '运维安全管理系统 OSM', productModel: 'OSM-3000-HA', qty: 2, taxTotalPrice: 380, serviceMode: '渠道驻场巡检' },
    ],
  },
  {
    id: 'cct-206', contractNo: 'XSHT-2026-1190', partnerId: 'ch1', customerId: 'cus-dji',
    customerName: '深圳市大疆创新科技有限公司', brand: '华为',
    contractType: '销售合同', projectType: '智能工厂全光网络改造', serviceType: '总代联合交付',
    amount: 510, signDate: '2026-11-18', year: 2026, serviceEnd: '2029-11-17', isRenewed: false, ownerName: '陈志远',
    items: [
      { id: 'li-206-1', productLine: 'F5G 全光园区 OLT', productModel: 'EA5800-X7', qty: 4, taxTotalPrice: 510, serviceMode: '原厂+总代双保' },
    ],
  },
  // ch3 上海华信智联 — 华东客户（连续三年）
  {
    id: 'cct-301', contractNo: 'XSHT-2024-0612', partnerId: 'ch3', customerId: 'cus-saic',
    customerName: '上海汽车集团股份有限公司云计算中心', brand: '华为',
    contractType: '销售合同', projectType: '车联网安全边界一期', serviceType: '原厂维保',
    amount: 360, signDate: '2024-06-11', year: 2024, serviceEnd: '2027-06-10', isRenewed: true, ownerName: '刘思远',
    items: [
      { id: 'li-301-1', productLine: '数据中心防火墙', productModel: 'USG6725F-AC', qty: 4, taxTotalPrice: 360, serviceMode: '原厂维保' },
    ],
  },
  {
    id: 'cct-302', contractNo: 'XSHT-2025-0721', partnerId: 'ch3', customerId: 'cus-saic',
    customerName: '上海汽车集团股份有限公司云计算中心', brand: '文亭',
    contractType: '销售合同', projectType: '研发图纸防泄密审计', serviceType: '渠道服务',
    amount: 425, signDate: '2025-07-19', year: 2025, serviceEnd: '2028-07-18', isRenewed: true, ownerName: '刘思远',
    items: [
      { id: 'li-302-1', productLine: '数据防泄漏 DLP', productModel: 'WT-DLP-6000', qty: 2, taxTotalPrice: 425, serviceMode: '渠道部署' },
    ],
  },
  {
    id: 'cct-303', contractNo: 'XSHT-2026-0988', partnerId: 'ch3', customerId: 'cus-saic',
    customerName: '上海汽车集团股份有限公司云计算中心', brand: '长亭',
    contractType: '销售合同', projectType: 'API 网关安全防护二期', serviceType: '总代联合交付',
    amount: 540, signDate: '2026-09-09', year: 2026, serviceEnd: '2029-09-08', isRenewed: false, ownerName: '刘思远',
    items: [
      { id: 'li-303-1', productLine: '雷池下一代 WAF', productModel: 'SafeLine-X8000', qty: 4, taxTotalPrice: 540, serviceMode: '总代联合交付' },
    ],
  },
];

export const CUSTOMER_INDUSTRY_MAP: Record<string, { industry: string; region: string }> = {
  'cus-mindray': { industry: '高端医疗器械', region: '华南大区' },
  'cus-bydsemi': { industry: '新能源汽车与半导体', region: '华南大区' },
  'cus-sf': { industry: '智慧物流与供应链', region: '华南大区' },
  'cus-cmb': { industry: '银行业与金融科技', region: '华南大区' },
  'cus-dji': { industry: '智能硬件与无人机', region: '华南大区' },
  'cus-saic': { industry: '汽车制造与车联网', region: '华东大区' },
  'cus-huawei-eco': { industry: '政企与高端制造', region: '华南大区' },
  'cus-crland': { industry: '大型央企地产与商业', region: '华南大区' },
  'cus-midea': { industry: '智能家居与工业互联网', region: '华南大区' },
};

export const AVAILABLE_CUSTOMERS_POOL = [
  { customerId: 'cus-mindray', customerName: '深圳市迈瑞生物医疗电子股份有限公司', industry: '高端医疗器械', region: '华南大区' },
  { customerId: 'cus-bydsemi', customerName: '比亚迪半导体股份有限公司', industry: '新能源汽车与半导体', region: '华南大区' },
  { customerId: 'cus-sf', customerName: '顺丰速运集团信息中心', industry: '智慧物流与供应链', region: '华南大区' },
  { customerId: 'cus-cmb', customerName: '招商银行股份有限公司数据中心', industry: '银行业与金融科技', region: '华南大区' },
  { customerId: 'cus-dji', customerName: '深圳市大疆创新科技有限公司', industry: '智能硬件与无人机', region: '华南大区' },
  { customerId: 'cus-saic', customerName: '上海汽车集团股份有限公司云计算中心', industry: '汽车制造与车联网', region: '华东大区' },
  { customerId: 'cus-crland', customerName: '华润置地数字化研究院', industry: '大型央企地产与商业', region: '华南大区' },
  { customerId: 'cus-midea', customerName: '美的集团云网安全中心', industry: '智能家居与工业互联网', region: '华南大区' },
];

export function buildDefaultContractsForPartner(partner: ChannelPartnerExtRecord): ChannelCustomerContractRecord[] {
  const brand0 = partner.brands[0] || '深信服';
  const brand1 = partner.brands[1] || brand0;
  const baseAmt = Math.max(80, Math.round((partner.actualAmount || 180) * 0.34));
  const custAId = `cus-auto-${partner.id}-a`;
  const custBId = `cus-auto-${partner.id}-b`;
  const custAName = `${partner.region.slice(0, 2)}智造装备集团信息中心`;
  const custBName = `${partner.region.slice(0, 2)}数科医疗健康集团`;
  return [
    {
      id: `cct-auto-${partner.id}-1`, contractNo: `XSHT-2024-${partner.code.slice(-3)}1`, partnerId: partner.id,
      customerId: custAId, customerName: custAName, brand: brand0,
      contractType: '销售合同', projectType: '网络边界安全升级', serviceType: '原厂标准维保',
      amount: Math.round(baseAmt * 0.78), signDate: '2024-06-12', year: 2024, serviceEnd: '2027-06-11',
      isRenewed: true, ownerName: partner.owner,
      items: [{ id: `li-auto-${partner.id}-1`, productLine: '边界安全网关', productModel: `${brand0}-NGFW-2000`, qty: 2, taxTotalPrice: Math.round(baseAmt * 0.78), serviceMode: '原厂标准维保' }],
    },
    {
      id: `cct-auto-${partner.id}-2`, contractNo: `XSHT-2025-${partner.code.slice(-3)}2`, partnerId: partner.id,
      customerId: custAId, customerName: custAName, brand: brand1,
      contractType: '销售合同', projectType: '终端防泄密全覆盖', serviceType: '渠道服务',
      amount: Math.round(baseAmt * 0.92), signDate: '2025-08-19', year: 2025, serviceEnd: '2028-08-18',
      isRenewed: true, ownerName: partner.owner,
      items: [{ id: `li-auto-${partner.id}-2`, productLine: '终端安全加密', productModel: `${brand1}-EP-1800`, qty: 1800, taxTotalPrice: Math.round(baseAmt * 0.92), serviceMode: '渠道季度巡检' }],
    },
    {
      id: `cct-auto-${partner.id}-3`, contractNo: `XSHT-2026-${partner.code.slice(-3)}3`, partnerId: partner.id,
      customerId: custAId, customerName: custAName, brand: brand0,
      contractType: '维保续费合同', projectType: '零信任与态势感知二期', serviceType: '总代联合交付',
      amount: Math.round(baseAmt * 1.15), signDate: '2026-10-15', year: 2026, serviceEnd: '2029-10-14',
      isRenewed: false, ownerName: partner.owner,
      items: [{ id: `li-auto-${partner.id}-3`, productLine: '态势感知平台', productModel: `${brand0}-SIP-3200`, qty: 1, taxTotalPrice: Math.round(baseAmt * 1.15), serviceMode: '总代联合交付' }],
    },
    {
      id: `cct-auto-${partner.id}-4`, contractNo: `XSHT-2026-${partner.code.slice(-3)}4`, partnerId: partner.id,
      customerId: custBId, customerName: custBName, brand: brand1,
      contractType: '销售合同', projectType: '院区数据合规审计', serviceType: '原厂标准维保',
      amount: Math.round(baseAmt * 0.72), signDate: '2026-09-08', year: 2026, serviceEnd: '2028-09-07',
      isRenewed: false, ownerName: partner.owner,
      items: [{ id: `li-auto-${partner.id}-4`, productLine: '数据库审计系统', productModel: `${brand1}-DBA-1500`, qty: 2, taxTotalPrice: Math.round(baseAmt * 0.72), serviceMode: '原厂远程支持' }],
    },
  ];
}

export function createInitialChannelWorkspaceState(): ChannelWorkspaceMockState {
  const defaultContacts: Record<string, ChannelContactRecord[]> = {
    ch0: [
      { id: 'ct-0-1', name: '周明辉', title: '执行总裁', department: '总经办', phone: '13802298866', email: 'zhoumh@zztc.cn', roleTag: '高层决策', isPrimary: true },
      { id: 'ct-0-2', name: '林嘉诚', title: '安全事业部总监', department: '安全解决方案部', phone: '13923415502', email: 'linjc@zztc.cn', roleTag: '业务对接', isPrimary: false },
      { id: 'ct-0-3', name: '许静雅', title: '商务采买经理', department: '供应链商务部', phone: '13714559801', email: 'xujy@zztc.cn', roleTag: '商务结算', isPrimary: false },
    ],
    ch1: [
      { id: 'ct-1-1', name: '梁志强', title: '华南区总经理', department: '华南大区', phone: '13823118890', email: 'liangzq@dc-sz.cn', roleTag: '高层决策', isPrimary: true },
      { id: 'ct-1-2', name: '郭子昂', title: '华为产线主管', department: '华为事业部', phone: '13632551108', email: 'guoza@dc-sz.cn', roleTag: '业务对接', isPrimary: false },
    ],
  };

  const defaultBriefings: Record<string, ChannelBriefingRecord[]> = {
    ch0: [
      {
        id: 'brf-0-1', briefingNo: 'QDHB-2026-1208', partnerId: 'ch0',
        reporterName: '向望俊', senderName: '周明辉', senderTitle: '执行总裁',
        reportTime: '2026-12-22 16:30', targetAmount: 2200, completedAmount: 2480,
        oppPipelineAmount: 960, renewalPipelineAmount: 610, lostCustomerCount: 1,
        sendStatus: '已批复', managerReply: '已超额达成年度任务，Q1 优先倾斜医疗行业联合市场基金。', repliedBy: '副总裁·陈总',
      },
      {
        id: 'brf-0-2', briefingNo: 'QDHB-2026-1102', partnerId: 'ch0',
        reporterName: '吴思琪', senderName: '林嘉诚', senderTitle: '安全事业部总监',
        reportTime: '2026-11-18 14:15', targetAmount: 1850, completedAmount: 1940,
        oppPipelineAmount: 820, renewalPipelineAmount: 480, lostCustomerCount: 1,
        sendStatus: '已发送', managerReply: '', repliedBy: '',
      },
    ],
  };

  return {
    dicts: {
      coopStages: DEFAULT_CHANNEL_DICTS.coopStages.map((d) => ({ ...d })),
      coopLevels: DEFAULT_CHANNEL_DICTS.coopLevels.map((d) => ({ ...d })),
      opsTiers: DEFAULT_CHANNEL_DICTS.opsTiers.map((d) => ({ ...d })),
    },
    partners: INITIAL_CHANNEL_PARTNERS.map((p) => ({
      ...p,
      brands: [...p.brands],
      followLogs: p.followLogs.map((l) => ({ ...l })),
      qTargets: { ...p.qTargets },
      qActuals: { ...p.qActuals },
      monthlyActuals: [...p.monthlyActuals],
    })),
    contracts: INITIAL_CHANNEL_CONTRACTS.map((c) => ({
      ...c,
      items: c.items.map((it) => ({ ...it })),
    })),
    customerRelations: {
      'ch0::cus-mindray': { relationStrength: '战略深度', opsStatus: '在营', onsiteVisitCount: 14, remark: '高层季度互访，零信任与防泄密连续三年增购。' },
      'ch0::cus-bydsemi': { relationStrength: '战略深度', opsStatus: '重点攻坚', onsiteVisitCount: 11, remark: '晶圆厂二期安全建设主供渠道。' },
      'ch0::cus-sf': { relationStrength: '核心稳固', opsStatus: '维保续费', onsiteVisitCount: 7, remark: '2027 年分拨中心续保提前锁定。' },
      'ch0::cus-cmb': { relationStrength: '常规合作', opsStatus: '在营', onsiteVisitCount: 5, remark: '研发云桌面与数据分类双线并进。' },
      'ch1::cus-mindray': { relationStrength: '战略深度', opsStatus: '在营', onsiteVisitCount: 9, remark: '华为网络底座核心供货伙伴。' },
      'ch1::cus-dji': { relationStrength: '核心稳固', opsStatus: '在营', onsiteVisitCount: 8, remark: '智能工厂全光网标杆合作。' },
    },
    extraCustomerLinks: {},
    contacts: defaultContacts,
    briefings: defaultBriefings,
    renewals: {},
    matrixRules: DEFAULT_LIFECYCLE_MATRIX_RULES.map((r) => ({ ...r })),
    aiReports: {},
  };
}

let cachedState: ChannelWorkspaceMockState | null = null;

export function loadChannelWorkspaceState(): ChannelWorkspaceMockState {
  if (cachedState) return cachedState;
  try {
    const raw = localStorage.getItem(CHANNEL_MOCK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ChannelWorkspaceMockState>;
      if (parsed && Array.isArray(parsed.partners) && parsed.partners.length > 0 && parsed.dicts) {
        const init = createInitialChannelWorkspaceState();
        cachedState = {
          ...init,
          ...parsed,
          dicts: {
            coopStages: parsed.dicts.coopStages?.length ? parsed.dicts.coopStages : init.dicts.coopStages,
            coopLevels: parsed.dicts.coopLevels?.length ? parsed.dicts.coopLevels : init.dicts.coopLevels,
            opsTiers: parsed.dicts.opsTiers?.length ? parsed.dicts.opsTiers : init.dicts.opsTiers,
          },
          matrixRules: parsed.matrixRules?.length ? parsed.matrixRules : init.matrixRules,
        };
        return cachedState;
      }
    }
  } catch {
    // ignore storage read error
  }
  cachedState = createInitialChannelWorkspaceState();
  return cachedState;
}

export function saveChannelWorkspaceState(next: ChannelWorkspaceMockState): void {
  cachedState = next;
  try {
    localStorage.setItem(CHANNEL_MOCK_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota error
  }
}

export function computeAiLifecycleReport(
  partner: ChannelPartnerExtRecord,
  rules: LifecycleMatrixRule[],
  contracts: ChannelCustomerContractRecord[],
  generatedBy = '系统智能诊断'
): ChannelAiLifecycleReport {
  const actual2026 = Math.max(0, partner.actualAmount || 0);
  const actual2025 = Math.max(0, partner.lastYearActual || Math.round(actual2026 * 0.85));
  const actual2024 = Math.max(0, Math.round(actual2025 * (partner.yoyGrowthPct >= 0 ? 0.88 : 1.08)));
  const yoy = actual2025 > 0 ? Number((((actual2026 - actual2025) / actual2025) * 100).toFixed(1)) : 0;
  const targetRate = partner.annualTarget > 0 ? (actual2026 / partner.annualTarget) * 100 : 0;
  const brandCount = partner.brands.length;
  const renewedCnt = contracts.filter((c) => c.isRenewed).length;
  const renewalRatio = contracts.length > 0 ? Math.round((renewedCnt / contracts.length) * 100) : 65;

  const scoreByCode: Record<string, { score: number; stage: '引入期' | '成熟期' | '转型期'; evidence: string }> = {
    time: {
      score: partner.coopYears >= 3 ? 88 : partner.coopYears >= 2 ? 74 : 58,
      stage: partner.coopYears <= 1 ? '引入期' : yoy < -5 ? '转型期' : '成熟期',
      evidence: `已合作 ${partner.coopYears} 年，累计履约 ${partner.contractCount} 份合同`,
    },
    finance: {
      score: yoy >= 12 && targetRate >= 95 ? 92 : yoy >= 0 ? 78 : 54,
      stage: actual2026 < 350 && partner.coopYears <= 1 ? '引入期' : yoy < -5 ? '转型期' : '成熟期',
      evidence: `2026 年签约 ¥${actual2026} 万（同比 ${yoy >= 0 ? '+' : ''}${yoy}%），目标达成 ${Math.round(targetRate)}%`,
    },
    industry: {
      score: partner.tierGroup === '高价值渠道' || partner.tierGroup === '基本盘渠道' ? 86 : 72,
      stage: partner.coopYears <= 1 ? '引入期' : partner.overdueFollowDays > 25 ? '转型期' : '成熟期',
      evidence: `聚焦${partner.industry}，重点覆盖${partner.region}`,
    },
    customer: {
      score: partner.customerCount >= 18 ? 90 : partner.customerCount >= 8 ? 76 : 56,
      stage: partner.customerCount < 6 ? '引入期' : yoy < -5 ? '转型期' : '成熟期',
      evidence: `关联终端客户 ${partner.customerCount} 家，合同续费率 ${renewalRatio}%`,
    },
    product: {
      score: brandCount >= 3 ? 89 : brandCount === 2 ? 78 : 60,
      stage: brandCount <= 1 ? '引入期' : yoy < -8 ? '转型期' : '成熟期',
      evidence: `经营 ${brandCount} 条原厂产线（${partner.brands.join('、') || '待拓展'}）`,
    },
    tech: {
      score: partner.creditLevel === 'AAA' ? 88 : partner.creditLevel === 'AA' ? 77 : 64,
      stage: partner.coopYears <= 1 ? '引入期' : partner.creditLevel === 'A' ? '转型期' : '成熟期',
      evidence: `资信评级 ${partner.creditLevel}，具备${partner.creditLevel === 'AAA' ? '独立交付与联合售前' : '常规项目交付'}能力`,
    },
    relation: {
      score: partner.overdueFollowDays <= 7 ? 91 : partner.overdueFollowDays <= 14 ? 79 : 52,
      stage: partner.coopYears <= 1 ? '引入期' : partner.overdueFollowDays > 20 ? '转型期' : '成熟期',
      evidence: `近一次跟进 ${partner.lastFollowAt || '暂无'}（间隔 ${partner.overdueFollowDays} 天）`,
    },
  };

  const dimensionScores: LifecycleDimensionScore[] = rules.map((r) => {
    const calc = scoreByCode[r.dimensionCode] ?? { score: 75, stage: '成熟期' as const, evidence: '综合表现稳健' };
    return {
      dimensionCode: r.dimensionCode,
      dimensionName: r.dimensionName,
      score: calc.score,
      stageHint: calc.stage,
      weightPct: r.weightPct,
      evidence: calc.evidence,
    };
  });

  const totalWeight = dimensionScores.reduce((s, d) => s + d.weightPct, 0) || 100;
  const healthScore = Math.round(
    dimensionScores.reduce((s, d) => s + d.score * (d.weightPct / totalWeight), 0)
  );

  const lifecycleStage: '引入期' | '成熟期' | '转型期' =
    partner.coopYears <= 1 || actual2026 < 380
      ? '引入期'
      : yoy < -5 || partner.overdueFollowDays > 20 || targetRate < 72
      ? '转型期'
      : '成熟期';

  const cooperationIntensity =
    healthScore >= 85 ? '深度战略协同' : healthScore >= 72 ? '稳健核心协同' : healthScore >= 58 ? '重点帮扶激活' : '低频预警待唤醒';

  const executiveSummary =
    lifecycleStage === '成熟期'
      ? `「${partner.name}」处于成熟期（健康度 ${healthScore} 分），近三年业绩稳步爬坡，2026 年完成 ¥${actual2026} 万（同比 ${yoy >= 0 ? '+' : ''}${yoy}%），具备多品牌交叉销售与老客持续复购能力，建议持续扩大战略新品授信与联合标杆共建。`
      : lifecycleStage === '引入期'
      ? `「${partner.name}」处于引入期（健康度 ${healthScore} 分），当前客户覆盖 ${partner.customerCount} 家，正处于标杆首单与能力磨合阶段，建议安排售前与服务专员伴随式赋能，加速向核心银牌/基本盘转化。`
      : `「${partner.name}」已进入转型期（健康度 ${healthScore} 分），近期增长动能趋缓（同比 ${yoy >= 0 ? '+' : ''}${yoy}%，未访 ${partner.overdueFollowDays} 天），建议立即启动高层回访与存量续费盘点，借助战略新品切入存量老客稳住基本盘。`;

  const actionSuggestions =
    lifecycleStage === '成熟期'
      ? [
          `锁定 ${Math.max(3, Math.round(partner.customerCount * 0.35))} 家三年持续合作终端客户，提前 90 天启动 2027 年度维保续费与零信任增购。`,
          `基于 ${partner.creditLevel} 授信资质与 ${partner.rebateRate} 阶梯返点，制定 Q1 冲刺联合市场活动方案。`,
          `推动单产品线老客交叉引入 ${partner.brands.includes('IP-guard') ? '文亭数据安全' : 'IP-guard 终端防泄密'} 方案，提升单客产出。`,
        ]
      : lifecycleStage === '引入期'
      ? [
          '两周内完成原厂产线售前赋能培训与样机借测绿色通道对接，缩短首单交付周期。',
          '由业务接口人与服务专员联合筛选 3~5 家高潜终端客户，建立双周推进机制。',
          '明确季度保底商机与新签目标，达标后触发合作等级晋升通道。',
        ]
      : [
          `48 小时内安排渠道总监联合拜访，排查连续 ${partner.overdueFollowDays} 天未访及业绩承压根因。`,
          '全面盘点名下即将过保资产与合同，及时转为续费跟进止住存量流失。',
          '重新评估原厂授权产线与账期支持政策，必要时启动资源重配或协同护航。',
        ];

  return {
    id: `air-${partner.id}-${Date.now()}`,
    partnerId: partner.id,
    lifecycleStage,
    healthScore,
    cooperationIntensity,
    yoyGrowthPct: yoy,
    yearlySales: [
      { year: 2024, amount: actual2024 },
      { year: 2025, amount: actual2025 },
      { year: 2026, amount: actual2026 },
    ],
    dimensionScores,
    executiveSummary,
    actionSuggestions,
    generatedBy,
    createdAt: `${getTodayStr()} ${new Date().toTimeString().slice(0, 5)}`,
  };
}
