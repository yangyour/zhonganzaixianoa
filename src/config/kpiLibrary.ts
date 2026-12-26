/**
 * 标准化原子 KPI 指标库（17 项绑定系统真实业务单据的考核原子项）
 * 管理者可勾选组装不同岗位与周期的 KPI 模板，考核实绩由系统自动汇总，原始实绩锁定只读。
 */

export type KpiCategory = '业绩结果类' | '过程行为类' | '售前价值类' | '交付技服类' | '存量经营类';

export const KPI_CATEGORIES: readonly KpiCategory[] = [
  '业绩结果类',
  '过程行为类',
  '售前价值类',
  '交付技服类',
  '存量经营类',
] as const;

export interface KpiMetricDefinition {
  code: string;
  category: KpiCategory;
  name: string;
  unit: string;
  defaultWeight: number;
  defaultBaseline: number;
  defaultTarget: number;
  defaultCapped: boolean;
  behaviorSourceLabel: string;
  behaviorSourceTable: string;
  desc: string;
}

export const KPI_METRIC_LIBRARY: KpiMetricDefinition[] = [
  {
    code: 'KPI_SALES_SIGN',
    category: '业绩结果类',
    name: '周期新签合同总额',
    unit: '万',
    defaultWeight: 35,
    defaultBaseline: 200,
    defaultTarget: 450,
    defaultCapped: false,
    behaviorSourceLabel: '取自已生效销售合同总额',
    behaviorSourceTable: 'salesContracts',
    desc: '按考核周期汇总本人负责的已生效销售合同含税总额',
  },
  {
    code: 'KPI_STRATEGIC_SIGN',
    category: '业绩结果类',
    name: '战略产品线签约额',
    unit: '万',
    defaultWeight: 20,
    defaultBaseline: 120,
    defaultTarget: 260,
    defaultCapped: false,
    behaviorSourceLabel: '取自华为/深信服/IP-guard 战略线合同',
    behaviorSourceTable: 'salesContracts',
    desc: '汇总华为、深信服、IP-guard 等战略产品线签约合同总额',
  },
  {
    code: 'KPI_CASH_COLLECT',
    category: '业绩结果类',
    name: '销售回款核销达成率',
    unit: '%',
    defaultWeight: 20,
    defaultBaseline: 70,
    defaultTarget: 90,
    defaultCapped: true,
    behaviorSourceLabel: '取自财务收款核销记录',
    behaviorSourceTable: 'salesContracts',
    desc: '期内已核销实收金额占应回款销售合同总额的比例',
  },
  {
    code: 'KPI_GROSS_PROFIT',
    category: '业绩结果类',
    name: '签约项目平均毛利率',
    unit: '%',
    defaultWeight: 10,
    defaultBaseline: 18,
    defaultTarget: 24,
    defaultCapped: true,
    behaviorSourceLabel: '取自价格审批毛利核算记录',
    behaviorSourceTable: 'priceApproval',
    desc: '统计周期内价格审批与合同平均毛利率，对照 18% 毛利线',
  },
  {
    code: 'KPI_VISIT_ONSITE',
    category: '过程行为类',
    name: '客户现场上门拜访量',
    unit: '次',
    defaultWeight: 10,
    defaultBaseline: 6,
    defaultTarget: 12,
    defaultCapped: true,
    behaviorSourceLabel: '取自工作日报「现场上门」记录',
    behaviorSourceTable: 'dailyReports',
    desc: '统计周期内工作方式为现场上门的有效客户拜访次数',
  },
  {
    code: 'KPI_EFFECTIVE_FOLLOW',
    category: '过程行为类',
    name: '商机有效业务跟进次数',
    unit: '次',
    defaultWeight: 10,
    defaultBaseline: 15,
    defaultTarget: 30,
    defaultCapped: true,
    behaviorSourceLabel: '取自销售项目跟进记录',
    behaviorSourceTable: 'projects',
    desc: '统计在途商机项目提交的有效阶段推进与跟进次数',
  },
  {
    code: 'KPI_NEW_PROJECTS',
    category: '过程行为类',
    name: '新增有效立项商机数',
    unit: '个',
    defaultWeight: 10,
    defaultBaseline: 3,
    defaultTarget: 6,
    defaultCapped: false,
    behaviorSourceLabel: '取自项目管理立项台账',
    behaviorSourceTable: 'projects',
    desc: '统计周期内新建并进入有效跟单的商机项目数量',
  },
  {
    code: 'KPI_REPORT_ONTIME',
    category: '过程行为类',
    name: '工作日报按时填报与批复率',
    unit: '%',
    defaultWeight: 5,
    defaultBaseline: 85,
    defaultTarget: 100,
    defaultCapped: true,
    behaviorSourceLabel: '取自工作日报填报与批复台账',
    behaviorSourceTable: 'dailyReports',
    desc: '工作日日报按时提交与主管批复的综合完成比例',
  },
  {
    code: 'KPI_PRESALES_TECH_OK',
    category: '售前价值类',
    name: '方案评估技术认可达成率',
    unit: '%',
    defaultWeight: 35,
    defaultBaseline: 60,
    defaultTarget: 85,
    defaultCapped: true,
    behaviorSourceLabel: '取自参与项目技术认可状态',
    behaviorSourceTable: 'projects',
    desc: '担任售前负责人的项目中获得客户技术认可的比例',
  },
  {
    code: 'KPI_PRESALES_DOC',
    category: '售前价值类',
    name: '标准化方案输出归档数',
    unit: '个',
    defaultWeight: 25,
    defaultBaseline: 4,
    defaultTarget: 8,
    defaultCapped: false,
    behaviorSourceLabel: '取自项目方案附件归档记录',
    behaviorSourceTable: 'projects',
    desc: '已完成方案文档与配置清单归档的项目数量',
  },
  {
    code: 'KPI_PRESALES_WIN_AMT',
    category: '售前价值类',
    name: '售前支持项目赢单金额',
    unit: '万',
    defaultWeight: 25,
    defaultBaseline: 300,
    defaultTarget: 600,
    defaultCapped: false,
    behaviorSourceLabel: '取自担任售前的已签约与必签项目',
    behaviorSourceTable: 'projects',
    desc: '统计担任售前支持的已签约与必签项目总金额',
  },
  {
    code: 'KPI_PRESALES_TRAIN',
    category: '售前价值类',
    name: '内部与渠道赋能培训场次',
    unit: '场',
    defaultWeight: 15,
    defaultBaseline: 2,
    defaultTarget: 4,
    defaultCapped: true,
    behaviorSourceLabel: '取自业务培训台账记录',
    behaviorSourceTable: 'genericData',
    desc: '周期内主讲产品方案与技术赋能培训的场次',
  },
  {
    code: 'KPI_DELIVERY_ONTIME',
    category: '交付技服类',
    name: 'PMP 项目按期交付验收率',
    unit: '%',
    defaultWeight: 35,
    defaultBaseline: 80,
    defaultTarget: 95,
    defaultCapped: true,
    behaviorSourceLabel: '取自项目交付进度与验收单',
    behaviorSourceTable: 'projectDelivery',
    desc: '负责交付项目的平均按期推进与终验达成率',
  },
  {
    code: 'KPI_TICKET_CLOSED',
    category: '交付技服类',
    name: '400 与 MSP 技服工单闭环量',
    unit: '单',
    defaultWeight: 35,
    defaultBaseline: 8,
    defaultTarget: 15,
    defaultCapped: false,
    behaviorSourceLabel: '取自 400 工单与 MSP 工单台账',
    behaviorSourceTable: 'serviceManage',
    desc: '周期内独立响应并闭环的 400 售后与 MSP 技服工单数',
  },
  {
    code: 'KPI_CLIENT_CSAT',
    category: '交付技服类',
    name: '客户五维服务评价均分',
    unit: '分',
    defaultWeight: 30,
    defaultBaseline: 4.3,
    defaultTarget: 4.8,
    defaultCapped: true,
    behaviorSourceLabel: '取自客户档案服务评分记录',
    behaviorSourceTable: 'customers',
    desc: '及时性、态度、技能、解决问题与推荐度五维综合均分',
  },
  {
    code: 'KPI_RENEWAL_RATE',
    category: '存量经营类',
    name: '到期维保项目按期续签率',
    unit: '%',
    defaultWeight: 25,
    defaultBaseline: 75,
    defaultTarget: 92,
    defaultCapped: true,
    behaviorSourceLabel: '取自续费项目台账',
    behaviorSourceTable: 'renewProject',
    desc: '到期维保商机中进入必签或已续签项目的占比',
  },
  {
    code: 'KPI_KA_OUTPUT',
    category: '存量经营类',
    name: 'KA 铁三角客户目标达成率',
    unit: '%',
    defaultWeight: 25,
    defaultBaseline: 70,
    defaultTarget: 100,
    defaultCapped: false,
    behaviorSourceLabel: '取自 KA 客户产值目标与签约台账',
    behaviorSourceTable: 'customers',
    desc: '负责的 KA 客户年度实际产值占设定年度目标的比例',
  },
];

export const KPI_METRIC_MAP: Record<string, KpiMetricDefinition> = Object.fromEntries(
  KPI_METRIC_LIBRARY.map((m) => [m.code, m])
);

/**
 * 计算单项 KPI 指标达成率与加权得分（严格防除零与 NaN）
 */
export function computeKpiItemScore(params: {
  actual: number;
  target: number;
  weight: number;
  capped: boolean;
  maxUncappedRate?: number;
}): { rawRate: number; effectiveRate: number; score: number } {
  const actual = Number.isFinite(params.actual) ? Math.max(0, params.actual) : 0;
  const target = Number.isFinite(params.target) ? params.target : 0;
  const weight = Number.isFinite(params.weight) ? Math.max(0, params.weight) : 0;
  const capLimit = params.capped ? 100 : params.maxUncappedRate ?? 130;

  if (target <= 0) {
    return { rawRate: 0, effectiveRate: 0, score: 0 };
  }
  const rawRate = Number(((actual / target) * 100).toFixed(1));
  const effectiveRate = Math.min(capLimit, rawRate);
  const score = Number((((effectiveRate / 100) * weight)).toFixed(2));
  return { rawRate, effectiveRate, score };
}
