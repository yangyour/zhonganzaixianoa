/**
 * 项目销售七步法实战方法论（明面可视化引导检查卡）+ 五维赢单分析 + 输单标准原因
 * 彻底替代旧低代码隐藏在蓝色 `?` 悬浮框中的死板检查表，将决策链画像、教练 5 条判断标准、预算来源直接前置呈现在界面明面上。
 */

export type ProjectStageName =
  | '需求挖掘'
  | '方案评估'
  | '项目立项'
  | '采购准备'
  | '采购执行'
  | '项目中标'
  | '合同签约'
  | '丢单/取消';

export interface StageCheckpointDef {
  id: string;
  question: string;
  guideTitle: string;
  guideBullets: string[];
  quickTags?: string[];
  required: boolean;
}

export interface IronRoleDuty {
  isLead: boolean;
  tasks: string[];
}

export interface IronEvidenceDef {
  key: string;
  label: string;
  requiredForIron: boolean;
}

export interface SalesStageConfig {
  stage: Exclude<ProjectStageName, '丢单/取消'>;
  winRate: number;
  shortDesc: string;
  ironCode: string;
  ironTitle: string;
  leadRole: '销售' | '售前' | '销售+售前' | '销售+交付';
  roleMatrix: {
    sales: IronRoleDuty;
    presales: IronRoleDuty;
    delivery: IronRoleDuty;
  };
  passCriteria: string;
  evidences: IronEvidenceDef[];
  optionalGate?: {
    code: 'ATI' | 'ATB' | 'HANDOVER';
    label: string;
    hint: string;
  };
  deliverables?: { key: string; label: string; required: boolean }[];
  checkpoints: StageCheckpointDef[];
}

export const STAGE_STAY_THRESHOLDS = {
  analysisMeetingDays: 14,
  regionalPlatformDays: 30,
} as const;

export const IRON_DELIVERY_KCP_LIST: {
  key: 'kcp1' | 'kcp2' | 'kcp3' | 'kcp4';
  code: string;
  title: string;
  ironPhase: string;
  pmpGateBeforeStage: '执行' | '收尾' | '复核' | '完成';
  leadRole: string;
  criteria: string;
  evidence: string;
}[] = [
  {
    key: 'kcp1',
    code: 'KCP1',
    title: '立项启动评审',
    ironPhase: '4-1 售前移交与项目启动',
    pmpGateBeforeStage: '执行',
    leadRole: '售前 + 交付',
    criteria: '完成售前移交与项目定级，召开内外部启动会，对齐目标、范围、计划与资源并建保障群',
    evidence: '三方交接清单 · 启动会纪要',
  },
  {
    key: 'kcp2',
    code: 'KCP2',
    title: 'HLD 建设方案评审',
    ironPhase: '4-2 项目建设方案评审',
    pmpGateBeforeStage: '收尾',
    leadRole: '交付主责',
    criteria: '完成 HLD 详细建设方案评审，明确技术边界、实施方案与验收标准并闭环整改项',
    evidence: 'HLD 终版方案 · 评审闭环记录',
  },
  {
    key: 'kcp3',
    code: 'KCP3',
    title: '上线成效自检',
    ironPhase: '4-3 成效自检与终验',
    pmpGateBeforeStage: '复核',
    leadRole: '交付主责',
    criteria: '完成割接上线与核心业务平稳验证，输出成效自检报告并确认达成客户原始目标',
    evidence: '上线成效自检报告 · 竣工文档',
  },
  {
    key: 'kcp4',
    code: 'KCP4',
    title: '终验与运维移交',
    ironPhase: '项目成功 · 价值兑现',
    pmpGateBeforeStage: '完成',
    leadRole: '销售 + 交付',
    criteria: '价值认可后 1 个月内完成客户终验签字、运维承接移交与复盘归档',
    evidence: '客户终验签字件 · 运维移交单',
  },
];

export function computeDeliveryGrade(
  amountYuan = 0,
  isIronTriangle = false
): 'SS' | 'S' | 'A' | '标准' {
  const wan = amountYuan / 10000;
  if (wan >= 200) return 'SS';
  if (wan >= 100) return 'S';
  if (wan >= 50 || isIronTriangle) return 'A';
  return '标准';
}

export const ACTIVE_PROJECT_STAGES: Exclude<ProjectStageName, '丢单/取消'>[] = [
  '需求挖掘',
  '方案评估',
  '项目立项',
  '采购准备',
  '采购执行',
  '项目中标',
  '合同签约',
];

export const STAGE_WIN_RATE: Record<ProjectStageName, number> = {
  需求挖掘: 20,
  方案评估: 30,
  项目立项: 50,
  采购准备: 60,
  采购执行: 70,
  项目中标: 90,
  合同签约: 100,
  '丢单/取消': 0,
};

export const DECISION_CHAIN_ROLES = [
  '最终决策',
  '商务决策',
  '选型决策',
  '商务评估',
  '选型评估',
  '普通参与',
] as const;

export const DECISION_CHAIN_STANCES = ['教练', '支持者', '中立者', '反对者'] as const;

export const COACH_CRITERIA_ITEMS = [
  '晚上 9 点以后打电话或发消息仍会及时回复',
  '晚上能低成本约出来深入吃饭交流',
  '愿意共同商讨我方的下一步打单行动计划',
  '主动同我方分享涉及项目的内部秘密信息',
  '在内部公开表示我方方案或公司非常优秀',
] as const;

export const SALES_SEVEN_STEPS: SalesStageConfig[] = [
  {
    stage: '需求挖掘',
    winRate: 20,
    shortDesc: '锁定真实痛点、业务场景与初步预算窗口',
    ironCode: '1-1',
    ironTitle: '需求识别',
    leadRole: '销售',
    roleMatrix: {
      sales: {
        isLead: true,
        tasks: ['线索孵化与持续经营', '明确建设驱动力、建设规划与项目预算', '客户决策链梳理与教练/内线培育'],
      },
      presales: {
        isLead: false,
        tasks: ['技术匹配度及差异化优势初判', '友商竞争格局初步分析'],
      },
      delivery: {
        isLead: false,
        tasks: ['客户现网环境勘查', '可交付性初步评估'],
      },
    },
    passCriteria: '驱动力/计划/预算明确，决策链分析明晰；非标大项目按需通过 ATI 评审并统一编号建档',
    evidences: [
      { key: 'ev_1_need_comp', label: '需求与竞争分析记录', requiredForIron: true },
      { key: 'ev_1_site_survey', label: '交付现网勘查与可交付初评', requiredForIron: false },
    ],
    optionalGate: {
      code: 'ATI',
      label: 'ATI 立项前评审（按需）',
      hint: '非标需求 / 跨线复杂大项目按需发起，普通项目无需卡控',
    },
    deliverables: [{ key: 'needDoc', label: '需求调研文档 / 场景说明', required: false }],
    checkpoints: [
      {
        id: 's1-pain',
        question: '已明确客户核心业务痛点、驱动力及对应需求场景？',
        guideTitle: '现场提问方向',
        guideBullets: [
          '明确触发动因：等保/监管合规、老旧替换、新业务扩容还是安全事件倒逼？',
          '核实痛点对应具体业务部门及不解决时的业务损失',
        ],
        quickTags: ['监管合规驱动', '核心扩容刚需', '老旧设备替换', '安全隐患整改'],
        required: true,
      },
      {
        id: 's1-budget',
        question: '已初步探明预算量级及预期上线/采购时间窗口？',
        guideTitle: '核查要点',
        guideBullets: [
          '确认预计采购季度，避免陷入无预算的伪商机',
          '初步判断项目归属自产主导还是渠道配合',
        ],
        quickTags: ['本季度采购', '下季度预算', '已纳入年度规划'],
        required: true,
      },
    ],
  },
  {
    stage: '方案评估',
    winRate: 30,
    shortDesc: '售前主责输出方案配置与 POC 价值验证，获取技术认可',
    ironCode: '2-1',
    ironTitle: '价值认可',
    leadRole: '售前',
    roleMatrix: {
      sales: {
        isLead: false,
        tasks: ['协调客户资源与关键人参与', '预约高层/关键人汇报对象'],
      },
      presales: {
        isLead: true,
        tasks: ['设计差异化方案、构建技术壁垒', '组织总部参观 / 样板点参观', '落实价值 POC 三会（启动会 / 中期评审 / 价值汇报）'],
      },
      delivery: {
        isLead: false,
        tasks: ['POC 测试环境与实施支持', '提供服务优势方案、参与方案评审'],
      },
    },
    passCriteria: '优势引导测试用例，完成 POC 三会与价值汇报；POC 报告经客户签字确认并获得关键人支持',
    evidences: [
      { key: 'ev_2_poc_signed', label: 'POC 方案与客户签字报告', requiredForIron: true },
      { key: 'ev_2_visit_memo', label: '总部/样板点参观交流纪要', requiredForIron: false },
    ],
    deliverables: [
      { key: 'equipmentList', label: '产品设备配置清单（自动汇总品牌/含税总价）', required: true },
      { key: 'proposalPpt', label: '技术解决方案 PPT / 建议书附件', required: true },
    ],
    checkpoints: [
      {
        id: 's2-tech',
        question: '售前已完成方案交流/演示，且获得客户技术负责人明确认可？',
        guideTitle: '技术认可判定标准（同步计入售前绩效）',
        guideBullets: [
          '客户 IT/安全技术负责人认可我方架构可落地解决痛点',
          '我方核心差异化参数或 POC 测试报告已获技术团队签认',
        ],
        quickTags: ['架构演示通过', 'POC 测试达标', '核心参数已控标'],
        required: true,
      },
      {
        id: 's2-config',
        question: '已完成产品线选型配置并输出初步报价/方案文档？',
        guideTitle: '必备动作',
        guideBullets: [
          '核对品牌型号、数量、服务年限，避免后期漏项影响毛利',
        ],
        quickTags: ['配置清单已发客户', '方案 PPT 已提交'],
        required: true,
      },
    ],
  },
  {
    stage: '项目立项',
    winRate: 50,
    shortDesc: '确认高层立项批复、资金预算到位及交付成本覆盖度',
    ironCode: '2-2',
    ironTitle: '推动立项',
    leadRole: '销售',
    roleMatrix: {
      sales: {
        isLead: true,
        tasks: ['分析内部决策与审批流程', '协助客户正式立项、落实资金预算', '推动获得客户组织层面认可与支持'],
      },
      presales: {
        isLead: false,
        tasks: ['向技术决策人 / 项目决策人专项汇报', '逐项关闭决策人反馈意见'],
      },
      delivery: {
        isLead: false,
        tasks: ['评估客户预算对交付实施与服务成本的覆盖度'],
      },
    },
    passCriteria: '客户完成立项、预算明确，获得组织认可支持，且交付评估预算可覆盖服务成本',
    evidences: [
      { key: 'ev_3_approval_budget', label: '立项与预算确认记录', requiredForIron: true },
      { key: 'ev_3_decision_feedback', label: '决策人汇报反馈闭环记录', requiredForIron: false },
    ],
    checkpoints: [
      {
        id: 's3-approve',
        question: '客户最高决策者 / 机构已讨论通过或签字批准上该项目？',
        guideTitle: '如何验证真正立项',
        guideBullets: [
          '从支持者/教练或内部会议纪要确认该项目已正式立项',
          '客户已明确告知设备上线的大概时间与实施规划',
        ],
        quickTags: ['内线/教练确认已立项', '明确上线排期', '正式立项批文'],
        required: true,
      },
      {
        id: 's3-fund',
        question: '项目资金预算已正式到位？',
        guideTitle: '核清资金来源属性',
        guideBullets: [
          '确认资金出处：客户自有预算、政府财政预算、集团专项拨款还是运营商出资',
        ],
        quickTags: ['客户自有资金', '政府财政预算', '集团专项拨款', '总包/运营商出资'],
        required: true,
      },
      {
        id: 's3-convert',
        question: '已达到从线索/商机正式转为立项项目的双标志？',
        guideTitle: '转项目硬标准',
        guideBullets: ['同时满足「高层已立项」+「预算已到位」两项硬条件'],
        required: true,
      },
      {
        id: 's3-dist',
        question: '客户整体资金预算分布已摸清？',
        guideTitle: '关注整盘预算分布',
        guideBullets: [
          '不仅看我方单一设备，需摸清客户整个大项目的预算切分，预判后期商务议价空间',
        ],
        quickTags: ['总包预算占比明确', '单独设备预算可控'],
        required: false,
      },
    ],
  },
  {
    stage: '采购准备',
    winRate: 60,
    shortDesc: '引导采购方式及标准，交付前置审核服务承诺',
    ironCode: '3-1',
    ironTitle: '引导采购方式及标准',
    leadRole: '销售',
    roleMatrix: {
      sales: {
        isLead: true,
        tasks: ['制定赢单策略与内部教练协同打法', '引导采购方式（直签/邀标/公开）', '厂商与渠道竞合格局分析'],
      },
      presales: {
        isLead: false,
        tasks: ['协助设计采购文件与核心技术参数', '确保关键参数对我方有利或中性', '报价清单与配置匹配度校准'],
      },
      delivery: {
        isLead: false,
        tasks: ['服务标准与交付承诺前置审核（严防过度承诺）'],
      },
    },
    passCriteria: '采购方式与参数标准对我方有利或中性；报价清单预审通过；交付服务承诺前置审核通过',
    evidences: [
      { key: 'ev_4_proc_param', label: '采购方式与参数确认记录', requiredForIron: true },
      { key: 'ev_4_sla_audit', label: '交付服务承诺前置审核记录', requiredForIron: true },
    ],
    checkpoints: [
      {
        id: 's4-chain',
        question: '已摸清客户组织结构及完整决策链？',
        guideTitle: '决策链画像标准（须同步完善联系人决策树）',
        guideBullets: [
          '画出组织结构与决策链，标清 6 类职务属性：普通参与 / 选型评估 / 选型决策 / 商务评估 / 商务决策 / 最终决策',
          '标清 4 类立场属性：教练 / 支持者 / 中立者 / 反对者，以及内部派系圈子分布',
        ],
        quickTags: ['最终决策已触达', '商务/选型关键人明确', '内部派系已摸清'],
        required: true,
      },
      {
        id: 's4-coach',
        question: '该项目中已发展我方“教练或枪手”，并持续共享信息？',
        guideTitle: '5 条“真教练”实战检验标准（满足 ≥3 条即为有效教练）',
        guideBullets: [...COACH_CRITERIA_ITEMS],
        quickTags: ['晚9点后回复', '低成本约饭', '共商打单计划', '共享秘密信息', '公开力挺我方'],
        required: true,
      },
      {
        id: 's4-proc',
        question: '已了解客户的采购流程、招标方式与历史采购习惯？',
        guideTitle: '采购路径核查',
        guideBullets: [
          '能画出采购审批流程图并讲清每个签字节点的实际作用',
          '清楚客户习惯公开招标、邀标比价还是单一来源直签',
        ],
        quickTags: ['单一来源/直签', '三家比价邀标', '公开招投标'],
        required: true,
      },
      {
        id: 's4-mode',
        question: '最高决策者或关键人已认可我们的合作模式与方案优势？',
        guideTitle: '认可度确认',
        guideBullets: [
          '产品、服务交付模式及利益承诺符合客户预期，内部定调我方方案优于对手',
        ],
        required: true,
      },
      {
        id: 's4-biz',
        question: '已清楚客户背后的商务关系与常合作供应商格局？',
        guideTitle: '商务格局摸排',
        guideBullets: [
          '摸清客户高层推荐供应商名单、在该单位多次中标的渠道及内部关系矛盾',
        ],
        required: false,
      },
      {
        id: 's4-comp',
        question: '已清楚竞争对手情况及其绑定关系？',
        guideTitle: '竞品情报核查',
        guideBullets: [
          '竞品绑定了哪家集成商/供应商、搞定了客户哪个部门以及对评标的影响权重',
        ],
        required: false,
      },
    ],
  },
  {
    stage: '采购执行',
    winRate: 70,
    shortDesc: '制定投标策略、标书预演与 ATB/价格毛利评审',
    ironCode: '3-2',
    ironTitle: '制定投标策略',
    leadRole: '销售+售前',
    roleMatrix: {
      sales: {
        isLead: true,
        tasks: ['渠道选择与投标策略制定执行', '争取评委及商务决策关键人认可支持'],
      },
      presales: {
        isLead: true,
        tasks: ['招标文件研读与控标/废标项分析', '组织标书撰写、合规检查与投标预演'],
      },
      delivery: {
        isLead: false,
        tasks: ['提供标准化服务 / 交付 / 实施方案章节'],
      },
    },
    passCriteria: '完成标书研读与投标预演；低毛利/强竞争/非标项目通过 ATB（价格毛利审批）评审',
    evidences: [
      { key: 'ev_5_bid_check', label: '招标研读与投标检查记录', requiredForIron: true },
      { key: 'ev_5_atb_price', label: 'ATB 评审 / 价格毛利审批结论', requiredForIron: false },
    ],
    optionalGate: {
      code: 'ATB',
      label: 'ATB 投标前评审（与价格毛利审批合并）',
      hint: '强竞争 / 低于 18% 毛利红线 / 特价非标项目触发，一次审批双线闭环',
    },
    checkpoints: [
      {
        id: 's5-bid',
        question: '已完成投标/报价文件评审及原厂项目报备？',
        guideTitle: '招投标与原厂保护',
        guideBullets: [
          '核对原厂报备状态避免渠道撞单冲突，确认商务应答无废标风险',
        ],
        quickTags: ['原厂报备成功', '标书/报价终审完成'],
        required: true,
      },
      {
        id: 's5-terms',
        question: '已与客户采购确认付款周期、交付周期及验收条款？',
        guideTitle: '账期与风控确认',
        guideBullets: [
          '优先落实 3-6-1 或全款发货条件，避免超长账期拖累资金成本',
        ],
        quickTags: ['账期条款达成一致', '验收标准确认'],
        required: true,
      },
    ],
  },
  {
    stage: '项目中标',
    winRate: 90,
    shortDesc: '获取中标定标凭证，完成毛利与法务/财务/交付会签准备',
    ironCode: '3-3a',
    ironTitle: '项目中标与会签',
    leadRole: '销售+交付',
    roleMatrix: {
      sales: {
        isLead: true,
        tasks: ['获取正式中标通知书或成交定标邮件', '确认最终供货成本、毛利红线与回款账期条款'],
      },
      presales: {
        isLead: false,
        tasks: ['复核合同技术附件与产品设备配置清单，防止漏项'],
      },
      delivery: {
        isLead: true,
        tasks: ['参与合同交付条款会签', '预排大项目交付资源与定级（>50万定级）'],
      },
    },
    passCriteria: '取得中标通知/定标确认，毛利/价格审批过关，合同技术附件与交付条款会签完成',
    evidences: [
      { key: 'ev_6_award_notice', label: '中标通知书 / 客户定标确认', requiredForIron: true },
      { key: 'ev_6_tech_recheck', label: '合同技术附件与配置清单复核', requiredForIron: true },
    ],
    checkpoints: [
      {
        id: 's6-award',
        question: '已获取正式中标通知书或客户明确成交定标通知？',
        guideTitle: '定标凭证核验',
        guideBullets: [
          '留存中标通知书、采购确认邮件或商务定标纪要',
        ],
        quickTags: ['已获中标通知书', '客户书面确认成交'],
        required: true,
      },
      {
        id: 's6-margin',
        question: '已完成最终供货成本核对与公司毛利/特价审批确认？',
        guideTitle: '毛利红线门禁提示',
        guideBullets: [
          '若折扣低于标准或毛利率低于公司 18% 红线，须先完成《项目价格审批》方可签约',
        ],
        quickTags: ['毛利达标', '价格审批已提交/通过'],
        required: true,
      },
    ],
  },
  {
    stage: '合同签约',
    winRate: 100,
    shortDesc: '完成制式合同用印并完成三方交接清单签字，并行触发采购与交付',
    ironCode: '3-3b',
    ironTitle: '合同签约与三方交接',
    leadRole: '销售+交付',
    roleMatrix: {
      sales: {
        isLead: true,
        tasks: ['完成制式合同双章签约与回款计划确认', '组织售前与交付召开三方交接会'],
      },
      presales: {
        isLead: false,
        tasks: ['完整移交客户目标、方案边界与 POC 结论文档'],
      },
      delivery: {
        isLead: true,
        tasks: ['参加三方交接会并签字正式承接', '完成交付定级（>50万组长定级，S/SS 进客服 PMO），启动 4-1 交付'],
      },
    },
    passCriteria: '合同经法务/财务/交付会签归档；销售+售前+交付三方交接清单签字，并行启动采购与大项目交付',
    evidences: [
      { key: 'ev_7_contract_signed', label: '合同会签与双章归档件', requiredForIron: true },
      { key: 'ev_7_tri_handover', label: '三方交接清单签字件', requiredForIron: true },
    ],
    optionalGate: {
      code: 'HANDOVER',
      label: '3-3 三方交接确认（转交付准入）',
      hint: '重点项目签约转交付前须三方签认客户目标、方案边界与 POC 结论，杜绝承诺断层',
    },
    checkpoints: [
      {
        id: 's7-sign',
        question: '双方已完成制式合同定稿用印并确认生效日期？',
        guideTitle: '签约归档闭环',
        guideBullets: [
          '确认进入本阶段后，系统将自动创建对应《销售合同》台账并计入签约实绩',
        ],
        quickTags: ['双章合同归档', '已启动采购备货'],
        required: true,
      },
    ],
  },
];

export interface WinAnalysisDimensionDef {
  key: 'need' | 'tech' | 'decision' | 'partner' | 'competitor';
  step: number;
  label: string;
  items: { id: string; item: string; content: string; guidance: string }[];
}

export const WIN_ANALYSIS_DIMENSIONS: WinAnalysisDimensionDef[] = [
  {
    key: 'need',
    step: 1,
    label: '需求确认',
    items: [
      {
        id: 'wa-n1',
        item: '核心业务痛点',
        content: '客户面临的最紧迫安全/IT 风险与业务诉求是什么？',
        guidance: '区分“锦上添花”还是“必须解决的刚需”，明确项目优先级与紧迫度。',
      },
      {
        id: 'wa-n2',
        item: '预算与资金来源',
        content: '预算金额是否覆盖全量配置？资金是否已审批到位？',
        guidance: '核实总包预算占比，警惕客户先拿方案套预算但当年不采购。',
      },
    ],
  },
  {
    key: 'tech',
    step: 2,
    label: '技术认可',
    items: [
      {
        id: 'wa-t1',
        item: '方案匹配与差异化',
        content: '我方核心技术指标是否写入招标/选型基准？',
        guidance: '通过售前 POC 实测对比，让客户技术团队亲手验证核心优势指标。',
      },
      {
        id: 'wa-t2',
        item: '交付与维保能力背书',
        content: '客户是否认可我司本地交付团队及 MSP 托管/售后响应能力？',
        guidance: '出示同行业标杆案例（如迈瑞/华强/思乐）及 5 维服务满意度评分。',
      },
    ],
  },
  {
    key: 'decision',
    step: 3,
    label: '决策链',
    items: [
      {
        id: 'wa-d1',
        item: '关键决策人覆盖',
        content: '是否已触达最终拍板人（EB）与技术选型决策人（TB）？',
        guidance: '避免只停留在基层经办人层面，安排高层互访拉齐战略共识。',
      },
      {
        id: 'wa-d2',
        item: '内部教练可靠性',
        content: '项目内部是否有能共享底牌信息、帮我方说话的教练？',
        guidance: '对照教练 5 条实战标准逐项检验，若无教练须尽快制定发展策略。',
      },
    ],
  },
  {
    key: 'partner',
    step: 4,
    label: '合作伙伴',
    items: [
      {
        id: 'wa-p1',
        item: '原厂报备与特价支持',
        content: '华为/深信服/长亭/IPG 等原厂销售是否唯一支持我方并给足特价？',
        guidance: '提前锁定原厂唯一授权与特价批单，防范渠道恶性拼价。',
      },
    ],
  },
  {
    key: 'competitor',
    step: 5,
    label: '竞争对手',
    items: [
      {
        id: 'wa-c1',
        item: '对手优劣势与反制策略',
        content: '主要对手是谁？他们绑定了哪位客户干系人？价格底线如何？',
        guidance: '针对对手短板（交付服务、本地响应、全栈兼容）制定精准反制话术。',
      },
    ],
  },
];

export const PROJECT_LOSS_REASONS = [
  '客户无预算 / 预算冻结取消',
  '价格未达成一致（竞品低价中标）',
  '技术选型未通过 / 方案认可不足',
  '客户已购买竞品或存量扩容',
  '无有效决策链关系 / 缺乏内部教练',
  '项目冲突 - 其他渠道已先原厂报备',
  '账期/付款条件风险过高主动放弃',
  '项目延期超 1 年暂取消跟进',
] as const;
