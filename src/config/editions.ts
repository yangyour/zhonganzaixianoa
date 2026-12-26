/**
 * 单底座多版本商业化套餐与特性开关引擎（1 套旗舰完整版 + 3 套精简阉割版）
 * 核心红线：关闭任意外围/进阶模块后，剩余开启的模块在导航、路由、详情页签及跨模块门禁上必须 100% 自洽畅通，绝不断链卡死。
 */

export type EditionId = 'basic' | 'elite' | 'pro' | 'enterprise';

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
  { key: 'synergy.portal', group: '协同与门户', label: '企业门户与公告知识', desc: '公司经营目标公示、排名榜、公告制度与知识库' },
  { key: 'synergy.dailyReport', group: '协同与门户', label: '工作日报与批复', desc: '团队月度日报一览、下钻明细与主管行内批复' },
  { key: 'synergy.roleDashboards', group: '协同与门户', label: '销售/售前/售后/商务个人看板', desc: '按岗位角色聚焦的核心业绩、管道、账款与效能工作台' },
  { key: 'synergy.expense', group: '协同与门户', label: '费用报销与日常协同台账', desc: '费用报销、周报、工单任务、培训与市场活动' },

  { key: 'basics.customer', group: '客户与档案', label: '客户档案、联系人与产品库', desc: '客户 360° 全景档案、联系人决策树、品牌结构与产品库' },
  { key: 'basics.customerOp', group: '客户与档案', label: '客户四级分层运营', desc: '明星/金牛/潜力/常规分层目标看板与近 3 年产值同比' },
  { key: 'basics.channel', group: '客户与档案', label: '渠道伙伴管理体系', desc: '渠道档案、渠道经营与渠道分析' },
  { key: 'basics.asset', group: '客户与档案', label: '客户资产台账', desc: 'SN 码、网关 ID、维保周期复合表头资产清单' },

  { key: 'sales.leads', group: '销售打单', label: '线索池与认领转化', desc: '线索池公海认领、跟进评论与一键转项目立项' },
  { key: 'sales.projects', group: '销售打单', label: '项目管理三栏看板与七步法', desc: '必签/可控/参与三栏手风琴、12 维筛选、七步法引导卡与同源漏斗' },
  { key: 'sales.ironTriangle', group: '销售打单', label: 'KA 客户铁三角运营模板', desc: '销/售前/售后固定协同模板、重点醒目标识与价值产出看板' },
  {
    key: 'sales.priceApproval',
    group: '销售打单',
    label: '价格审批与毛利红线门禁',
    desc: '特价/低毛利决策舱与签约前毛利审核门禁',
    bypassNote: '关闭后，项目可直接推进至合同签约，无需额外走价格审批',
  },

  {
    key: 'commerce.salesContract',
    group: '商务与业财',
    label: '销售合同与固定制式签章',
    desc: '在途订单 6 节点进度看板、标准制式合同电子盖章与履约清单',
    bypassNote: '关闭后：项目赢单金额直接计入销售实绩，不强依赖合同单据流转',
  },
  { key: 'commerce.purchase', group: '商务与业财', label: '上游采购合同与出入库', desc: '向原厂/总代下发采购订单、入库单、出库单与退还' },
  { key: 'commerce.finance', group: '商务与业财', label: '财务收付款核销与开票', desc: '收付款流水、收/付款核销、付款申请、开票与支票管理' },
  {
    key: 'commerce.loan',
    group: '商务与业财',
    label: '销售/采购借测（二期可选）',
    desc: '按最新业务要求本期默认关闭，需要时可在后台一键启用',
    bypassNote: '默认关闭：自动隐藏借测导航与详情页签，不影响商机与合同主链路',
  },

  {
    key: 'consign.pmpDelivery',
    group: '交付与技服',
    label: 'PMP 7 步项目交付与测试',
    desc: '极简完成度看板、启动会干系人通知、执行风险上报与 5 维评价',
    bypassNote: '关闭后：销售合同生效后不再强制派发交付单，合同独立闭环',
  },
  { key: 'consign.ticket400', group: '交付与技服', label: '400 售后工单与客户巡检', desc: '400 问题工单、SN 码反查合同与客户定期健康巡检' },

  { key: 'operation.renewal', group: '经营·目标·KPI', label: '过保到期续费三栏工作台', desc: '30/60/90 天维保到期预警与自动派生续费商机' },
  { key: 'operation.brandMatrix', group: '经营·目标·KPI', label: '客户经营与上游原厂矩阵', desc: '存量客户机会转化评估与 2×10 上游原厂合作伙伴销量矩阵' },
  { key: 'target.management', group: '经营·目标·KPI', label: '目标倒推看板与 KA 产值目标', desc: '销售月/季/年目标缺口覆盖倍数倒推、KA 年度产值目标与权重比例' },
  { key: 'analysis.bi', group: '经营·目标·KPI', label: '经营分析透视表与指挥大屏', desc: '部门→小组→个人三级折叠透视报表、实时进度报表与经营大屏' },
  { key: 'kpi.builder', group: '经营·目标·KPI', label: 'KPI 指标库与行为自动取数', desc: '16 项原子 KPI 库、勾选组装模板配置器与系统行为实绩自动聚合' },

  {
    key: 'hr.core',
    group: '人事与人才',
    label: '智能组织人事、画像选才与跨业务协同',
    desc: '简历/证书智能解析、STAR 面试辅助、原厂代理保级持证巡检、铁三角智能组队、交付负荷均衡派工、离职客户零流失接棒及薪酬分位沙盘',
    bypassNote: '关闭后：组织成员仍由后台部门与账号维护，业务表单自动隐藏智能配阵与持证推荐条，不影响单据流转',
  },
  {
    key: 'hr.talent',
    group: '人事与人才',
    label: '实绩证据链绩效、九宫格 IDP 与组织人效 ROI',
    desc: 'OA 实绩贡献自动发现、绩效偏差校准、五维行为锚定、九宫格盘点、30-60-90 天导师 IDP、高绩标杆反推画像及业财人投入产出 ROI 驾驶舱',
    bypassNote: '关闭后：不影响目标分析与业务 KPI 考核独立运行',
  },

  { key: 'integration.erpFinance', group: '外部集成', label: '内部 ERP 与财务 API 双向打通', desc: '合同/采购订单推送 ERP，自动回写财务收付款核销与开票状态' },
  { key: 'integration.msp', group: '外部集成', label: '外部 MSP 平台技服工单打通', desc: 'MSP 托管客户工单、服务次数与服务工时穿透至交付与客户 360° 档案' },
  { key: 'integration.wecomTicket', group: '外部集成', label: '企业微信群截图智能建 400 工单', desc: '企微群发送故障截图自动识别渠道、客户与问题点建单归类' },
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

function buildFlags(enabled: FeatureKey[]): FeatureFlagsMap {
  const map = {} as FeatureFlagsMap;
  for (const item of FEATURE_META_LIST) {
    map[item.key] = enabled.includes(item.key);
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
  'basics.channel',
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

// 旗舰完整版：开启除「借测（本期按客户指令暂不做）」外的全部模块与外部集成
const ENTERPRISE_KEYS: FeatureKey[] = [
  ...PRO_KEYS,
  'kpi.builder',
  'hr.talent',
  'integration.erpFinance',
  'integration.msp',
  'integration.wecomTicket',
];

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
    summary: '增开岗位看板、价格毛利审批、制式合同与业绩目标',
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
    summary: '业财人服全链路 AI 闭环（铁三角配阵/原厂保级/人效 ROI）及 ERP / MSP / 企微集成',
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
  return Object.values(flags).filter(Boolean).length;
}
