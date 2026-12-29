/**
 * 多版本商业化套餐与功能模块配置
 * 关闭任意可选模块后，其余已开启模块在导航、路由与业务流程中保持完整可用。
 * ECP 无渠道直客版在编译期强制锁闭 basics.channel 与 commerce.loan。
 */
import { IS_DMP, IS_ECP, isFeatureAllowedByProductLine } from '@/config/productLine';

export type EditionId = 'basic' | 'elite' | 'pro' | 'enterprise';
export type LicenseEditionId = EditionId | 'distributor';

export type FeatureKey =
  | 'synergy.portal'
  | 'synergy.dailyReport'
  | 'synergy.roleDashboards'
  | 'synergy.expense'
  | 'basics.customer'
  | 'basics.customerOp'
  | 'basics.channel'
  | 'basics.asset'
  | 'sales.leads'
  | 'sales.projects'
  | 'sales.ironTriangle'
  | 'sales.priceApproval'
  | 'commerce.salesContract'
  | 'commerce.purchase'
  | 'commerce.finance'
  | 'commerce.loan'
  | 'consign.pmpDelivery'
  | 'consign.ticket400'
  | 'operation.renewal'
  | 'operation.brandMatrix'
  | 'target.management'
  | 'analysis.bi'
  | 'kpi.builder'
  | 'hr.core'
  | 'hr.talent'
  | 'integration.erpFinance'
  | 'integration.msp'
  | 'integration.wecomTicket';

export type FeatureFlagsMap = Record<FeatureKey, boolean>;

export interface FeatureMetaItem {
  key: FeatureKey;
  group:
    | '协同与门户'
    | '客户与档案'
    | '销售打单'
    | '商务与业财'
    | '交付与技服'
    | '经营·目标·KPI'
    | '人事与人才'
    | '外部集成';
  label: string;
  desc: string;
  bypassNote?: string;
}

export const FEATURE_META_LIST: FeatureMetaItem[] = [
  { key: 'synergy.portal', group: '协同与门户', label: '企业门户与公告知识', desc: '目标公示、业绩排行、公告制度与知识库' },
  { key: 'synergy.dailyReport', group: '协同与门户', label: '工作日报与批复', desc: '团队月度日报总览、明细查看与主管批复' },
  { key: 'synergy.roleDashboards', group: '协同与门户', label: '岗位个人看板', desc: '销售、售前、售后与商务的个人业绩工作台' },
  { key: 'synergy.expense', group: '协同与门户', label: '费用报销与日常协同', desc: '费用报销、工作周报、任务协作与市场活动' },

  { key: 'basics.customer', group: '客户与档案', label: '客户档案与产品库', desc: '客户全景档案、联系人架构、品牌分布与产品库' },
  { key: 'basics.customerOp', group: '客户与档案', label: '客户分层运营', desc: '明星/金牛/潜力/常规客户目标与产值同比' },
  {
    key: 'basics.channel',
    group: '客户与档案',
    label: '渠道伙伴管理',
    desc: '渠道档案、渠道经营与合作分析，总代架构默认启用',
    bypassNote: '关闭后自动隐藏渠道入口，不影响直销客户与业务闭环',
  },
  { key: 'basics.asset', group: '客户与档案', label: '客户资产台账', desc: '设备序列号、网关 ID 与维保周期清单' },

  { key: 'sales.leads', group: '销售打单', label: '线索池与转化', desc: '公海认领、跟进记录与一键转项目立项' },
  { key: 'sales.projects', group: '销售打单', label: '项目管理与七步跟进', desc: '必签/可控/参与分组视图、多维筛选与商机漏斗' },
  { key: 'sales.ironTriangle', group: '销售打单', label: '重点客户铁三角协同', desc: '销售、售前、售后固定分工与价值产出看板' },
  {
    key: 'sales.priceApproval',
    group: '销售打单',
    label: '价格审批与毛利红线审核',
    desc: '特价与低毛利审批，签约前自动核查毛利红线',
    bypassNote: '关闭后，项目可直接推进至合同签约，无需额外审批',
  },

  {
    key: 'commerce.salesContract',
    group: '商务与业财',
    label: '销售合同与电子签章',
    desc: '订单进度跟踪、标准合同电子盖章与履约清单',
    bypassNote: '关闭后，项目赢单金额直接计入销售实绩',
  },
  { key: 'commerce.purchase', group: '商务与业财', label: '上游采购与出入库', desc: '原厂/总代采购订单、出入库与退还管理' },
  { key: 'commerce.finance', group: '商务与业财', label: '财务收付款与开票', desc: '收付款流水、核销对账、付款申请与开票管理' },
  {
    key: 'commerce.loan',
    group: '商务与业财',
    label: '销售与采购借测',
    desc: '设备借测申请、审批与归还记录，总代架构默认启用',
    bypassNote: '关闭后自动隐藏借测入口，不影响商机与合同流程',
  },

  {
    key: 'consign.pmpDelivery',
    group: '交付与技服',
    label: 'PMP 七步项目交付',
    desc: '交付进度看板、启动会通知、风险上报与客户评价',
    bypassNote: '关闭后，销售合同生效后不再自动派发交付单',
  },
  { key: 'consign.ticket400', group: '交付与技服', label: '400 售后工单与巡检', desc: '售后工单处理、序列号查合同与客户定期巡检' },

  { key: 'operation.renewal', group: '经营·目标·KPI', label: '到期续费工作台', desc: '30/60/90 天维保到期预警与续费商机跟进' },
  { key: 'operation.brandMatrix', group: '经营·目标·KPI', label: '客户经营与原厂矩阵', desc: '存量客户转化评估与上游原厂销量分布' },
  { key: 'target.management', group: '经营·目标·KPI', label: '业绩目标与 KA 产值', desc: '月/季/年目标缺口倒推与重点客户年度目标' },
  { key: 'analysis.bi', group: '经营·目标·KPI', label: '经营报表与指挥大屏', desc: '部门、小组、个人三级经营报表与实时指挥大屏' },
  { key: 'kpi.builder', group: '经营·目标·KPI', label: 'KPI 指标库与绩效核算', desc: '16 项标准指标库，自定义考核模板并汇总业务实绩' },

  {
    key: 'hr.core',
    group: '人事与人才',
    label: '组织人事与人才配置',
    desc: '简历证书解析、原厂资质巡检、铁三角配阵、交付派工与离职交接',
    bypassNote: '关闭后仅保留基础部门与成员账号维护',
  },
  {
    key: 'hr.talent',
    group: '人事与人才',
    label: '绩效校准、人才盘点与人效分析',
    desc: '实绩绩效校准、九宫格盘点、新人培养计划与组织人效分析',
    bypassNote: '关闭后不影响业绩目标与日常 KPI 考核',
  },

  { key: 'integration.erpFinance', group: '外部集成', label: 'ERP 与财务系统集成', desc: '合同与采购订单推送至 ERP，同步更新收付款核销与开票状态' },
  { key: 'integration.msp', group: '外部集成', label: 'MSP 技服工单集成', desc: '托管客户工单、服务次数与工时同步至交付与客户档案' },
  { key: 'integration.wecomTicket', group: '外部集成', label: '企业微信截图建单', desc: '识别企微群故障截图，自动匹配客户并创建 400 工单' },
];

export interface EditionPackageConfig {
  id: EditionId;
  name: string;
  badge: string;
  priceHint: string;
  teamScale: string;
  summary: string;
  features: FeatureFlagsMap;
}

export const ACTIVE_FEATURE_META_LIST: FeatureMetaItem[] = FEATURE_META_LIST.filter((item) =>
  isFeatureAllowedByProductLine(item.key)
);

export function applyProductLineFeatureLocks(flags: FeatureFlagsMap): FeatureFlagsMap {
  if (!IS_ECP) return flags;
  if (!flags['basics.channel'] && !flags['commerce.loan']) return flags;
  return {
    ...flags,
    'basics.channel': false,
    'commerce.loan': false,
  };
}

function buildFlags(enabled: FeatureKey[]): FeatureFlagsMap {
  const map = {} as FeatureFlagsMap;
  for (const item of FEATURE_META_LIST) {
    map[item.key] = isFeatureAllowedByProductLine(item.key) && enabled.includes(item.key);
  }
  return map;
}

const BASIC_KEYS: FeatureKey[] = [
  'synergy.portal',
  'synergy.dailyReport',
  'basics.customer',
  'sales.leads',
  'sales.projects',
];

const ELITE_KEYS: FeatureKey[] = [
  ...BASIC_KEYS,
  'synergy.roleDashboards',
  'synergy.expense',
  'sales.priceApproval',
  'commerce.salesContract',
  'target.management',
];

const PRO_KEYS: FeatureKey[] = [
  ...ELITE_KEYS,
  'basics.customerOp',
  'basics.asset',
  'sales.ironTriangle',
  'commerce.purchase',
  'commerce.finance',
  'consign.pmpDelivery',
  'consign.ticket400',
  'operation.renewal',
  'operation.brandMatrix',
  'analysis.bi',
  'hr.core',
];

// 旗舰版：DMP 默认点亮渠道管理与销售借测；ECP 强制锁闭渠道与借测，聚焦全功能直客企业协同
const ENTERPRISE_KEYS: FeatureKey[] = [
  ...PRO_KEYS,
  ...(IS_DMP ? (['basics.channel', 'commerce.loan'] as FeatureKey[]) : []),
  'kpi.builder',
  'hr.talent',
  'integration.erpFinance',
  'integration.msp',
  'integration.wecomTicket',
];

export const DISTRIBUTOR_FEATURE_KEYS: FeatureKey[] = [
  'basics.channel',
  'commerce.loan',
];

export const DISTRIBUTOR_EDITION_META = {
  id: 'distributor' as const,
  name: '总代旗舰版',
  badge: '总代专属',
  priceHint: '¥16,000 / 档',
  teamScale: '总代与多渠道体系',
  summary: '含全部旗舰能力、双组织兼岗、渠道分层运营与销售借测',
  features: buildFlags(ENTERPRISE_KEYS),
};

export const EDITION_PACKAGES: Record<EditionId, EditionPackageConfig> = {
  basic: {
    id: 'basic',
    name: '基础版',
    badge: '轻量起步',
    priceHint: '¥2,000 / 档',
    teamScale: '3–5 人团队',
    summary: '涵盖门户日报、客户档案与商机跟进核心流程',
    features: buildFlags(BASIC_KEYS),
  },
  elite: {
    id: 'elite',
    name: '精英版',
    badge: '销售增长',
    priceHint: '¥3,000 / 档',
    teamScale: '5–15 人销售团队',
    summary: '增开岗位看板、价格毛利审核、制式合同与业绩目标',
    features: buildFlags(ELITE_KEYS),
  },
  pro: {
    id: 'pro',
    name: '专业版',
    badge: '产销服一体',
    priceHint: '¥6,000 / 档',
    teamScale: '15–50 人集成商',
    summary: '覆盖铁三角项目、采销财务、交付工单、续费与品牌分析',
    features: buildFlags(PRO_KEYS),
  },
  enterprise: {
    id: 'enterprise',
    name: '旗舰版',
    badge: '全功能',
    priceHint: '¥10,000 / 档',
    teamScale: '50 人以上企业',
    summary: '覆盖全业务、人财模块、人效分析及外部集成',
    features: buildFlags(ENTERPRISE_KEYS),
  },
};

export const EDITION_LIST: EditionPackageConfig[] = [
  EDITION_PACKAGES.basic,
  EDITION_PACKAGES.elite,
  EDITION_PACKAGES.pro,
  EDITION_PACKAGES.enterprise,
];

export function countEnabledFeatures(flags: FeatureFlagsMap): number {
  return ACTIVE_FEATURE_META_LIST.filter((item) => Boolean(flags[item.key])).length;
}

export function normalizeEditionId(raw?: string | null): EditionId {
  if (raw === 'basic' || raw === 'elite' || raw === 'pro' || raw === 'enterprise') {
    return raw;
  }
  // 总代旗舰授权归口至全功能旗舰底座
  return 'enterprise';
}

export function getEffectiveFeaturesForOrgMode(
  flags: FeatureFlagsMap,
  orgMode?: 'distributor' | 'reseller',
  editionId?: EditionId
): FeatureFlagsMap {
  const locked = applyProductLineFeatureLocks(flags);
  if (IS_ECP) return locked;
  if (!orgMode) return locked;
  if (orgMode === 'reseller') {
    return {
      ...locked,
      'basics.channel': false,
      'commerce.loan': false,
    };
  }
  if (editionId === 'basic' || editionId === 'elite') {
    return locked;
  }
  return locked;
}
