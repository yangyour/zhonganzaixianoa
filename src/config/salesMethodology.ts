/**
 * 可自定义销售方法论与流程配置引擎
 * 核心定位：系统提供方法论骨架与流程能力，每家公司可按自身管理模式自定义
 * 阶段名称、推进要点、项目诊断提示语、项目分析维度/要素/引导话术及业务选项。
 */
import type { ProjectStageName } from '@/config/salesSevenSteps';

export type StageGroupKind = '线索' | '商机' | '项目' | '签约';

export interface CustomStageCheckpoint {
  id: string;
  /** 简短要点标题（展示在阶段条下方与检查卡顶部，如「客户需求明确」） */
  title: string;
  /** 核查问题说明 */
  question: string;
  guideTitle: string;
  guideBullets: string[];
  quickTags: string[];
  required: boolean;
}

export interface CustomSalesStageConfig {
  /** 内部阶段稳定键（与数据流/漏斗/签约联动保持一致） */
  stageKey: Exclude<ProjectStageName, '丢单/取消'>;
  /** 所属大类（线索 / 商机 / 项目 / 签约） */
  groupLabel: StageGroupKind;
  /** 阶段编号，如 1-1 / 2-1 / 3-3 */
  code: string;
  /** 可自定义的阶段标题，如「需求识别」「价值认可」「合同签约」 */
  title: string;
  /** 兼容别名（如 需求挖掘） */
  legacyLabel: string;
  /** 赢率权重（0-100） */
  winRate: number;
  /** 简要目标说明 */
  shortDesc: string;
  /** 第 7 步「合同签约」默认锁定为签约闭环终点 */
  locked?: boolean;
  /** 可自定义的推进要点清单 */
  checkpoints: CustomStageCheckpoint[];
}

export interface CustomAnalysisItem {
  id: string;
  /** 所属三环组：elements=左环(C+6要素)，winForce=中环(3F+1W)，strategy=右环(S策略) */
  section: 'elements' | 'winForce' | 'strategy';
  /** 是否属于该环中心核（如 C Coach / 1W 最高决策人 / S 策略总纲） */
  isCenterCore?: boolean;
  /** 维度代号，如 C / 6 / 3(F) / 1(W) / S */
  dimensionCode: string;
  /** 维度名称，如 Coach / 理清要素 / 趋赢力 / 决定力 / Strategy */
  dimensionLabel: string;
  /** 要素全称，如 高质量教练 / 项目流程 / 关系 / 风险 */
  factorName: string;
  /** 环形图扇区短标签，如 流程 / 需求 / 决策链 */
  ringLabel: string;
  /** 引导问题清单（每条逐行展示，支持企业改写为自己的语言） */
  guideQuestions: string[];
  /** 输入框提示语 */
  placeholder: string;
  /** 是否启用该要素 */
  enabled: boolean;
}

export interface CustomDiagnosisPrompts {
  backgroundHint: string;
  riskHint: string;
  strategyHint: string;
  nextPlanHint: string;
}

export interface CustomBusinessOptions {
  riskTypes: string[];
  lossReasons: string[];
  productLineGroups: string[];
  salesScenes: string[];
  customerSources: string[];
}

export type MethodologyPresetId = 'c631s' | 'meddpicc' | 'agile';

export interface CustomTierLabels {
  明星客户: string;
  金牛客户: string;
  潜力客户: string;
  常规客户: string;
}

export interface SalesMethodologyConfig {
  presetId: MethodologyPresetId;
  /** 配置版本号（服务端保存递增） */
  version?: number;
  /** 企业自定义方法论名称（显示在项目分析页顶栏） */
  methodologyName: string;
  /** 阶段停留预警天数（默认 14 天分析会 / 30 天平台会，可自定义） */
  stageWarnDays: number;
  stageEscalationDays: number;
  /** 第 1 板块名称（要素分析） */
  elementsSectionTitle: string;
  /** 第 2 板块名称（趋赢力判断） */
  winForceSectionTitle: string;
  /** 第 3 板块名称（策略制定及下一步计划） */
  strategySectionTitle: string;
  /** 三个环形图中心文案 */
  leftRingCenter: { code: string; label: string };
  midRingCenter: { code: string; label: string };
  rightRingCenter: { code: string; label: string };
  /** 客户分层自定义展示别名（默认沿用 明星/金牛/潜力/常规，企业可改为 S/A/B/C 等） */
  tierLabels?: CustomTierLabels;
  /** 7 步阶段定义（前 6 步可自由自定义，第 7 步合同签约保持不变） */
  stages: CustomSalesStageConfig[];
  /** 项目分析 3 大板块明细要素（可按公司语言自定义） */
  analysisItems: CustomAnalysisItem[];
  /** 项目背景与项目诊断提示语 */
  diagnosisPrompts: CustomDiagnosisPrompts;
  /** 常用销售枚举字典 */
  options: CustomBusinessOptions;
  updatedAt: string;
}

const BASE_OPTIONS: CustomBusinessOptions = {
  riskTypes: ['无风险', '技术风险', '商务风险', '客情风险', '时间风险', '资金风险', '流程风险', '竞争风险'],
  lossReasons: [
    '客户无预算 / 预算冻结取消',
    '价格未达成一致（竞品低价中标）',
    '技术选型未通过 / 方案认可不足',
    '客户已购买竞品或存量扩容',
    '无有效决策链关系 / 缺乏内部教练',
    '项目冲突 - 其他渠道已先报备',
    '账期/付款条件风险过高主动放弃',
    '项目延期超 1 年暂取消跟进',
  ],
  productLineGroups: ['网络安全', '云与超融合', '终端与数据安全', '数通基础架构', '安全服务与托管', '行业应用'],
  salesScenes: ['等保合规建设', '老旧设备替换', '数据中心扩容', '零信任远程办公', '终端防泄密', '维保续费升级'],
  customerSources: ['原厂生态协同', '老客户转介绍', '自主拓展', '市场活动', '公开招投标', '400咨询'],
};

const BASE_DIAGNOSIS_PROMPTS: CustomDiagnosisPrompts = {
  backgroundHint: '摸清需求来源、竞争格局与采购规则，找准影响赢单的关键因素',
  riskHint: '识别项目核心风险，提前布局应对策略，避免项目在关键节点失控',
  strategyHint: '以高价值赢单为核心目标，规划项目推进方向与关键人打法',
  nextPlanHint: '拆解为可执行的时间节点与里程碑成果，明确责任人与交付结果',
};

/**
 * 默认预设 1：大客户实战推进法（1-1 ~ 3-3 + 合同签约 + C631S 赢单分析）
 */
export const C631S_PRESET_CONFIG: SalesMethodologyConfig = {
  presetId: 'c631s',
  methodologyName: 'C631S 赢单分析',
  stageWarnDays: 14,
  stageEscalationDays: 30,
  elementsSectionTitle: '1、要素分析',
  winForceSectionTitle: '2、趋赢力判断',
  strategySectionTitle: '3、策略制定及下一步计划',
  leftRingCenter: { code: 'C', label: 'Coach' },
  midRingCenter: { code: '最高', label: '决策人' },
  rightRingCenter: { code: 'S', label: 'Strategy' },
  tierLabels: {
    明星客户: '明星客户',
    金牛客户: '金牛客户',
    潜力客户: '潜力客户',
    常规客户: '常规客户',
  },
  stages: [
    {
      stageKey: '需求挖掘',
      groupLabel: '线索',
      code: '1-1',
      title: '需求识别',
      legacyLabel: '需求挖掘',
      winRate: 20,
      shortDesc: '锁定真实痛点、时间窗口与资金来源',
      checkpoints: [
        {
          id: 's1-pain',
          title: '客户需求明确',
          question: '已明确客户核心业务痛点、驱动力及对应需求场景？',
          guideTitle: '现场提问方向',
          guideBullets: [
            '明确触发动因：合规要求、老旧替换、业务扩容还是突发事件倒逼',
            '核实痛点对应具体业务部门及不解决时的实际影响',
          ],
          quickTags: ['监管合规驱动', '核心扩容刚需', '老旧设备替换', '安全隐患整改'],
          required: true,
        },
        {
          id: 's1-time',
          title: '时间规划清晰',
          question: '已探明项目建设节奏与预期上线/采购时间窗口？',
          guideTitle: '节奏确认要点',
          guideBullets: [
            '确认预计招标/采购季度及关键节点倒排时间',
            '避免投入精力在无明确排期的伪需求上',
          ],
          quickTags: ['本季度采购', '下季度预算', '已纳入年度规划'],
          required: true,
        },
        {
          id: 's1-budget',
          title: '资金来源清楚',
          question: '已初步核实预算量级与资金出处？',
          guideTitle: '预算核实方向',
          guideBullets: [
            '区分自有资金、集团专项、财政预算或总包配资',
            '初步评估预算与方案量级的匹配度',
          ],
          quickTags: ['客户自有预算', '专项资金到位', '总包配套预算'],
          required: false,
        },
      ],
    },
    {
      stageKey: '方案评估',
      groupLabel: '商机',
      code: '2-1',
      title: '价值认可',
      legacyLabel: '方案评估',
      winRate: 30,
      shortDesc: '放大痛点构建差异化优势，通过 POC 与样板点获得关键人支持',
      checkpoints: [
        {
          id: 's2-advantage',
          title: '放大痛点构建优势',
          question: '已针对核心痛点输出差异化方案并建立技术壁垒？',
          guideTitle: '方案打磨要点',
          guideBullets: [
            '将我方核心能力与客户业务目标绑定，而非单纯堆参数',
            '提前规避对手强项，在关键指标建立对比优势',
          ],
          quickTags: ['差异化架构确认', '核心参数领先', '方案 PPT 已提交'],
          required: true,
        },
        {
          id: 's2-tech',
          title: 'POC / 总部 / 样板点',
          question: '已完成 POC 测试验证、高层参观或标杆样板点交流？',
          guideTitle: '价值验证动作',
          guideBullets: [
            '测试用例以我方优势场景为主导，形成客户签认结论',
            '借力同行业标杆案例与现场参观强化信任',
          ],
          quickTags: ['POC 测试达标', '样板点参观完成', '配置清单已确认'],
          required: true,
        },
        {
          id: 's2-keyman',
          title: '获得关键人支持',
          question: '已获得客户技术或业务关键人的明确认可与支持？',
          guideTitle: '支持信号核查',
          guideBullets: [
            '关键人主动协助推进内部评审或分享选型反馈',
            '明确技术侧认可依据（纪要、邮件或签字报告）',
          ],
          quickTags: ['技术负责人力挺', '业务主管认可', '愿意引荐高层'],
          required: false,
        },
      ],
    },
    {
      stageKey: '项目立项',
      groupLabel: '商机',
      code: '2-2',
      title: '推动立项',
      legacyLabel: '项目立项',
      winRate: 50,
      shortDesc: '理清内部审批链路，协助客户完成正式立项与资金落位',
      checkpoints: [
        {
          id: 's3-flow',
          title: '分析决策 / 审批流程',
          question: '已理清客户内部立项评审路径与核心签字节点？',
          guideTitle: '决策流程摸排',
          guideBullets: [
            '明确立项上会周期、参与部门及每位决策人的关注焦点',
            '预判可能卡壳的审批环节并提前做沟通铺垫',
          ],
          quickTags: ['审批链路已画清', '上会时间已定', '关键审批人已拜访'],
          required: true,
        },
        {
          id: 's3-org',
          title: '获得组织认可 / 支持',
          question: '已向高层或立项决策机构汇报并获得组织层面支持？',
          guideTitle: '组织支持判定',
          guideBullets: [
            '不止基层认可，分管领导或委员会已认同建设必要性',
            '交付团队同步评估预算可覆盖服务与实施成本',
          ],
          quickTags: ['高层汇报通过', '教练确认支持', '交付成本评估通过'],
          required: true,
        },
        {
          id: 's3-approve',
          title: '协助客户立项',
          question: '已协助输出立项材料并确认项目正式立项批复？',
          guideTitle: '转项目标志',
          guideBullets: [
            '协助编写可研报告、立项申请或预算拆解说明',
            '确认预算已正式锁入项目科目',
          ],
          quickTags: ['已正式立项', '预算科目已批', '立项文档已协助交付'],
          required: true,
        },
      ],
    },
    {
      stageKey: '采购准备',
      groupLabel: '项目',
      code: '3-1',
      title: '引导采购方式及标准',
      legacyLabel: '采购准备',
      winRate: 60,
      shortDesc: '制定赢单策略、分析竞合格局并推动有利采购标准落地',
      checkpoints: [
        {
          id: 's4-chain',
          title: '赢单策略 / 引导采购方式',
          question: '已梳理完整决策链并引导形成对我方有利的采购方式？',
          guideTitle: '采购路径与决策链',
          guideBullets: [
            '明确公开招标、邀标比价或单一来源采购及评标规则',
            '同步完善决策链 6 类角色与 4 类立场，锁定内部教练',
          ],
          quickTags: ['单一来源/直签', '邀标比价有利', '决策链已全覆盖'],
          required: true,
        },
        {
          id: 's4-coach',
          title: '厂商 / 渠道竞合分析',
          question: '已摸清友商与渠道格局，并发展可靠内部教练共享信息？',
          guideTitle: '竞合与教练核查',
          guideBullets: [
            '明确竞品绑定的集成商、价格底线与薄弱环节',
            '通过教练 5 条标准检验内线真实度并持续互信',
          ],
          quickTags: ['竞品格局已摸清', '原厂支持已锁定', '有效教练已建立'],
          required: true,
        },
        {
          id: 's4-spec',
          title: '设计采购文件 / 推动挂标',
          question: '已协助设计采购技术参数并推动正式挂标/发标？',
          guideTitle: '标准引导要点',
          guideBullets: [
            '将我方核心优势项或服务资质写入技术规范与评分细则',
            '交付团队前置审核 SLA 与服务承诺，防止过度承诺',
          ],
          quickTags: ['关键参数已入标', 'SLA 前置审核通过', '预计挂标时间明确'],
          required: true,
        },
      ],
    },
    {
      stageKey: '采购执行',
      groupLabel: '项目',
      code: '3-2',
      title: '制定投标策略',
      legacyLabel: '采购执行',
      winRate: 70,
      shortDesc: '研读标书消除废标风险，完成报价策略与评委沟通准备',
      checkpoints: [
        {
          id: 's5-bid',
          title: '招标文件及分析',
          question: '已完成招标文件逐条研读、控标项分析与报价测算？',
          guideTitle: '标书分析重点',
          guideBullets: [
            '逐项核对废标红线、资质要求、付款账期与技术偏离项',
            '完成原厂项目报备与价格/毛利底线测算',
          ],
          quickTags: ['原厂报备成功', '废标项逐条排查', '报价毛利测算完成'],
          required: true,
        },
        {
          id: 's5-rehearsal',
          title: '标书检查及投标预演',
          question: '已完成标书交叉检查、讲标演练与答疑预案？',
          guideTitle: '投标前检视',
          guideBullets: [
            '检查商务/技术分册一致性与盖章资质完整性',
            '针对对手可能质疑点提前演练应答口径',
          ],
          quickTags: ['标书终审通过', '讲标预演完成', '低毛利已走价审'],
          required: true,
        },
        {
          id: 's5-judge',
          title: '获得评委认可和支持',
          question: '已争取甲方评标代表及关键商务决策人认同？',
          guideTitle: '评标前沟通',
          guideBullets: [
            '向甲方代表清晰传递全生命周期 TCO 与本地服务保障优势',
            '确认评标现场应答与澄清配合机制',
          ],
          quickTags: ['甲方代表认同', '商务条款一致', '澄清应对预案就绪'],
          required: false,
        },
      ],
    },
    {
      stageKey: '项目中标',
      groupLabel: '项目',
      code: '3-3',
      title: '项目中标',
      legacyLabel: '项目中标',
      winRate: 90,
      shortDesc: '确认定标结果、供货回款细节并完成合同签审与订单准备',
      checkpoints: [
        {
          id: 's6-award',
          title: '确认供货回款细节',
          question: '已获取中标通知书并敲定供货清单、毛利与回款账期？',
          guideTitle: '定标与风控复核',
          guideBullets: [
            '留存中标通知书或书面定标确认凭证',
            '核对最终供货成本、毛利红线及 3-6-1 / 分期回款条款',
          ],
          quickTags: ['已获中标通知书', '供货成本已锁价', '价格审批已通过'],
          required: true,
        },
        {
          id: 's6-contract',
          title: '完成合同链签约',
          question: '已完成销售合同法务/财务/交付会签及三方交接准备？',
          guideTitle: '合同链协同',
          guideBullets: [
            '复核技术附件、设备配置清单与验收标准，杜绝漏项',
            '重点项目同步完成销售/售前/交付三方交接确认',
          ],
          quickTags: ['技术附件已复核', '合同会签完成', '三方交接已确认'],
          required: true,
        },
        {
          id: 's6-order',
          title: '完成发货确认订单',
          question: '已同步上游备货排期与收货地址/交付启动条件？',
          guideTitle: '履约前置准备',
          guideBullets: [
            '确认采购订单下单窗口与关键长周期物料交期',
            '确认客户机房收货联系人及进场排期',
          ],
          quickTags: ['上游备货已对齐', '收货地址已确认', '交付排期就绪'],
          required: false,
        },
      ],
    },
    {
      stageKey: '合同签约',
      groupLabel: '签约',
      code: '4-0',
      title: '合同签约',
      legacyLabel: '合同签约',
      winRate: 100,
      shortDesc: '完成双章合同归档，自动触发合同履约、采购与交付闭环',
      locked: true,
      checkpoints: [
        {
          id: 's7-sign',
          title: '双章签约归档',
          question: '双方已完成正式合同用印归档并确认生效日期？',
          guideTitle: '签约闭环确认',
          guideBullets: [
            '确认进入本阶段后，系统自动生成销售合同台账并计入签约实绩',
          ],
          quickTags: ['双章合同归档', '已启动采购备货'],
          required: true,
        },
      ],
    },
  ],
  analysisItems: [
    // 1、要素分析 (C + 6)
    {
      id: 'an-coach',
      section: 'elements',
      isCenterCore: true,
      dimensionCode: 'C',
      dimensionLabel: 'Coach',
      factorName: '高质量教练',
      ringLabel: 'Coach',
      guideQuestions: [
        '1. 你的教练是谁——客户内部信息灵通人士，还是外部专业顾问？',
        '2. 他在决策链处于什么位置——核心信息枢纽还是边缘？能否触达最高决策者？',
        '3. 他提供的信息，哪些已与官方文件或第二信源交叉验证？哪些尚未核实？',
        '4. 我方给了他什么价值支撑，他为什么愿意持续协助我们？',
      ],
      placeholder: '请录入教练角色、信息可靠度及互信动作...',
      enabled: true,
    },
    {
      id: 'an-process',
      section: 'elements',
      dimensionCode: '6',
      dimensionLabel: '理清要素',
      factorName: '项目流程',
      ringLabel: '流程',
      guideQuestions: [
        '1. 项目流程（需求发起→建设规划→招采→运维）目前走到哪一步？下个审批节点是谁、何时落地？',
        '2. 招采方式（公开招标/竞争性谈判/询价/直签）和评标权重确定了吗？对我方是否有利？',
        '3. 资金来源是自有、财政、专项还是总包出资？预算目前处于申报、上会还是已批复状态？',
        '4. 以上信息哪些有文件/纪要佐证，哪些仅停留在口头了解？',
      ],
      placeholder: '请录入项目关键流程节点、采购规则与资金落位情况...',
      enabled: true,
    },
    {
      id: 'an-need',
      section: 'elements',
      dimensionCode: '6',
      dimensionLabel: '理清要素',
      factorName: '项目需求',
      ringLabel: '需求',
      guideQuestions: [
        '1. 客户立项的真实原因是什么——解决谁的什么痛点？期望何时看到效果？',
        '2. 显性需求（功能范围、技术标准、部署规模）是什么？',
        '3. 隐性需求是什么——决策层真正看重的目标（绩效亮点、合规兜底、稳定运行、降本）？',
      ],
      placeholder: '请录入显性业务需求与决策层核心隐性诉求...',
      enabled: true,
    },
    {
      id: 'an-decision',
      section: 'elements',
      dimensionCode: '6',
      dimensionLabel: '理清要素',
      factorName: '决策链',
      ringLabel: '决策链',
      guideQuestions: [
        '1. 完整决策链是谁→谁→谁？明确到具体姓名与岗位，而不只是部门。',
        '2. 每位关键人的核心关注点（业务/技术/预算/风险）及对我方态度（反对/中立/支持/同盟）是什么？依据何在？',
        '3. 我方是否针对每个层级匹配了对应高层或专家对接，而非销售单点突破？',
      ],
      placeholder: '请录入决策链人物谱系、态度判断及我方匹配对接人...',
      enabled: true,
    },
    {
      id: 'an-tech',
      section: 'elements',
      dimensionCode: '6',
      dimensionLabel: '理清要素',
      factorName: '技术认可',
      ringLabel: '技术认可',
      guideQuestions: [
        '1. 技术各层级（工程师/部门经理/分管领导）对我方方案态度如何？有何实证（测试配合、引荐高层、书面认同）？',
        '2. POC 测试排名与评估表现如何？核心测试用例是否以我方优势为主？',
        '3. 是否通过样板点参观、演示或关键指标对比，让决策者直观看到我方差异化价值？',
      ],
      placeholder: '请录入技术交流、POC 验证表现与差异化认同依据...',
      enabled: true,
    },
    {
      id: 'an-competitor',
      section: 'elements',
      dimensionCode: '6',
      dimensionLabel: '理清要素',
      factorName: '竞争对手',
      ringLabel: '竞争对手',
      guideQuestions: [
        '1. 目前有哪些竞争对手参与、各自争夺哪块份额？还有哪些潜在入局者？',
        '2. 每个对手的核心优势与短板是什么？客户高/中/基层对他们态度如何？',
        '3. 谁可能发起低价冲击？其关系突破口在哪里、我方如何应对？',
      ],
      placeholder: '请录入主要竞品格局、关系分布及反制要点...',
      enabled: true,
    },
    {
      id: 'an-partner',
      section: 'elements',
      dimensionCode: '6',
      dimensionLabel: '理清要素',
      factorName: '合作伙伴',
      ringLabel: '合作伙伴',
      guideQuestions: [
        '1. 项目涉及哪些上游原厂、总包或生态集成商？各自诉求与合作深度如何？',
        '2. 原厂报备、特价授权及联合交付支持是否已锁定我方唯一或优先地位？',
        '3. 合作伙伴是否存在利益冲突或倒戈风险？如何绑定共赢？',
      ],
      placeholder: '请录入原厂报备状态、渠道伙伴协作格局及绑定策略...',
      enabled: true,
    },

    // 2、趋赢力判断 (3F + 1W)
    {
      id: 'an-f-relation',
      section: 'winForce',
      dimensionCode: '3(F)',
      dimensionLabel: '趋赢力',
      factorName: '关系',
      ringLabel: '关系',
      guideQuestions: [
        '1. 关键人（技术/采购/业务使用方）对我方价值认可度如何？判断依据是什么言行？',
        '2. 是否有关键人主动为我们做过实质动作（主动协调资源、公开肯定、引荐高层、参与参观研讨）？',
        '3. 当前关系短板在哪一层，会给赢单带来什么具体风险？',
      ],
      placeholder: '请录入关键人关系深度、主动支持行为及短板分析...',
      enabled: true,
    },
    {
      id: 'an-f-tech',
      section: 'winForce',
      dimensionCode: '3(F)',
      dimensionLabel: '趋赢力',
      factorName: '技术',
      ringLabel: '技术',
      guideQuestions: [
        '1. 测试用例、立项方案、采购文件三份关键文档，目前采用的是谁的标准？',
        '2. 其中是否包含我方的核心必备项或加分项？通过什么方式落地的？',
        '3. 尚未纳入的部分，计划在哪个节点、通过哪位关键人推动优化？',
      ],
      placeholder: '请录入技术标准引导情况与核心优势写入进度...',
      enabled: true,
    },
    {
      id: 'an-f-business',
      section: 'winForce',
      dimensionCode: '3(F)',
      dimensionLabel: '趋赢力',
      factorName: '商务',
      ringLabel: '商务',
      guideQuestions: [
        '1. 招采文件中的技术与商务评分规则、价格权重对我方是否有利？',
        '2. 甲方商务代表与评标专家对我方态度如何？是否具备顺畅沟通通道？',
        '3. 若遭遇竞争对手质疑，客户方是否愿意协同我方共同应对？',
      ],
      placeholder: '请录入商务评分优劣势、价格策略及采购沟通状态...',
      enabled: true,
    },
    {
      id: 'an-w-decision',
      section: 'winForce',
      isCenterCore: true,
      dimensionCode: '1(W)',
      dimensionLabel: '决定力',
      factorName: '项目决定力',
      ringLabel: '最高决策人',
      guideQuestions: [
        '1. 最高决策者是谁（可能多位）？当前态度是反对、中立、支持还是深度同盟？',
        '2. 是否有正式支持信号（会议决议、邮件批复、资源倾斜或明确意向）？',
        '3. 我方是否已建立高层直连通路？计划何时安排双方高层互访？',
      ],
      placeholder: '请录入最高决策人态度、正式支持信号及高层拜访安排...',
      enabled: true,
    },

    // 3、策略制定及下一步计划 (S)
    {
      id: 'an-s-risk',
      section: 'strategy',
      dimensionCode: 'S',
      dimensionLabel: 'Strategy',
      factorName: '风险',
      ringLabel: '风险',
      guideQuestions: [
        '1. 对照上方要素与趋赢力逐项检查，将未达标项和未知项转化为明确风险点（竞争/时间/资金/流程/技术）。',
        '2. 识别当前最大风险：若涉及资金、流程、技术短板，重点关注风险解除信号。',
        '3. 若为时间或竞争风险，聚焦冲刺动作，配套赢单打法与下步计划。',
      ],
      placeholder: '明确列出影响本项目目标达成的具体风险点及严重程度...',
      enabled: true,
    },
    {
      id: 'an-s-strategy',
      section: 'strategy',
      dimensionCode: 'S',
      dimensionLabel: 'Strategy',
      factorName: '赢单策略',
      ringLabel: '赢单策略',
      guideQuestions: [
        '先回答三问：客户为什么选我们？能否有合理利润地选我们？如何落地做到？',
        '1. 一句话主打打法：放大我方哪项优势、规避哪项短板、针对对手哪个弱点？',
        '2. 赢单核心目标是什么——成交价值、毛利水平与标杆影响力如何平衡？',
        '3. 重点攻坚哪位或哪几位关键人？',
      ],
      placeholder: '围绕高价值赢单目标，写清核心打法与资源配置思路...',
      enabled: true,
    },
    {
      id: 'an-s-plan',
      section: 'strategy',
      dimensionCode: 'S',
      dimensionLabel: 'Strategy',
      factorName: '下一步计划',
      ringLabel: '下步计划',
      guideQuestions: [
        '1. 按时间节点列出：关键动作 + 责任人 + 可验证结果（如拿到确认函/完成高层会面/锁定参数）。',
        '2. 每条计划对应哪条策略、消除哪个风险点？确保计划紧扣赢单目标。',
        '3. 哪些节点需要主管、售前专家或公司高层出面协同？具体时间是什么？',
      ],
      placeholder: '按时间/里程碑拆解具体行动项、责任人与预期成果（可一键同步至日报）...',
      enabled: true,
    },
  ],
  diagnosisPrompts: { ...BASE_DIAGNOSIS_PROMPTS },
  options: { ...BASE_OPTIONS },
  version: 1,
  updatedAt: '2026-12-25',
};

/**
 * 第 7 步「合同签约 (100%)」锁定快照：全系统签约闭环终点，不可删除或改写核心定义
 */
export const LOCKED_SIGNING_STAGE: CustomSalesStageConfig = JSON.parse(
  JSON.stringify(
    C631S_PRESET_CONFIG.stages.find((s) => s.stageKey === '合同签约') ||
      C631S_PRESET_CONFIG.stages[C631S_PRESET_CONFIG.stages.length - 1]
  )
) as CustomSalesStageConfig;

const MEDDPICC_STAGE_META: Record<
  Exclude<ProjectStageName, '丢单/取消' | '合同签约'>,
  { code: string; title: string; shortDesc: string }
> = {
  需求挖掘: {
    code: 'M1',
    title: '痛点与指标识别',
    shortDesc: '明确客户核心痛点（Pain）与可量化业务成效指标（Metrics）',
  },
  方案评估: {
    code: 'M2',
    title: '决策标准验证',
    shortDesc: '对齐技术与业务选型标准（Criteria），通过验证赢得内部支持者',
  },
  项目立项: {
    code: 'M3',
    title: '经济决策立项',
    shortDesc: '触达经济决策人（EB），确认项目预算立项与投入产出闭环',
  },
  采购准备: {
    code: 'M4',
    title: '决策与纸面流程',
    shortDesc: '摸清审批链（Decision Process）与法务合规周期（Paper Process）',
  },
  采购执行: {
    code: 'M5',
    title: '竞争攻坚与报价',
    shortDesc: '制定差异化竞争策略（Competition）并完成商务报价评审',
  },
  项目中标: {
    code: 'M6',
    title: '定标与合同确认',
    shortDesc: '取得定标确认，敲定商务条款、毛利底线与交付承诺',
  },
};

const AGILE_STAGE_META: Record<
  Exclude<ProjectStageName, '丢单/取消' | '合同签约'>,
  { code: string; title: string; shortDesc: string }
> = {
  需求挖掘: {
    code: 'A1',
    title: '线索快筛',
    shortDesc: '快速确认需求真实性、预算量级与采购窗口',
  },
  方案评估: {
    code: 'A2',
    title: '方案演示',
    shortDesc: '输出标准方案清单并完成快速演示验证',
  },
  项目立项: {
    code: 'A3',
    title: '预算确认',
    shortDesc: '确认客户预算落地与关键拍板人意向',
  },
  采购准备: {
    code: 'A4',
    title: '采购对齐',
    shortDesc: '确认采购方式、交付周期与核心商务条款',
  },
  采购执行: {
    code: 'A5',
    title: '报价冲刺',
    shortDesc: '提交最终报价并完成内部毛利确认',
  },
  项目中标: {
    code: 'A6',
    title: '成交定标',
    shortDesc: '确认成交结果与回款条件，准备合同用印',
  },
};

/**
 * 预设 2：通用 B2B 解决方案销售法（MEDDPICC 定制版）
 */
export const MEDDPICC_PRESET_CONFIG: SalesMethodologyConfig = {
  ...C631S_PRESET_CONFIG,
  presetId: 'meddpicc',
  methodologyName: 'MEDDPICC 商机评估',
  elementsSectionTitle: '1、商机资格要素（MEDDPC）',
  winForceSectionTitle: '2、关键赢单把握（3F + EB）',
  strategySectionTitle: '3、破局策略与行动计划',
  leftRingCenter: { code: 'C', label: 'Champion' },
  midRingCenter: { code: 'EB', label: '经济决策人' },
  rightRingCenter: { code: 'ACT', label: '行动方案' },
  stages: C631S_PRESET_CONFIG.stages.map((st) => {
    if (st.stageKey === '合同签约') {
      return JSON.parse(JSON.stringify(LOCKED_SIGNING_STAGE)) as CustomSalesStageConfig;
    }
    const meta = MEDDPICC_STAGE_META[st.stageKey];
    return {
      ...st,
      code: meta.code,
      title: meta.title,
      shortDesc: meta.shortDesc,
      checkpoints: st.checkpoints.map((cp) => ({ ...cp, guideBullets: [...cp.guideBullets], quickTags: [...cp.quickTags] })),
    };
  }),
  analysisItems: [
    {
      id: 'an-coach',
      section: 'elements',
      isCenterCore: true,
      dimensionCode: 'C',
      dimensionLabel: 'Champion',
      factorName: '内部支持者（Champion）',
      ringLabel: '内线',
      guideQuestions: [
        '1. 谁在客户内部有影响力且因本项目的成功直接受益？',
        '2. 他是否愿意代表我方在内部推动立项并替我方发声？',
      ],
      placeholder: '请录入内部支持者身份、诉求与影响力验证...',
      enabled: true,
    },
    {
      id: 'an-process',
      section: 'elements',
      dimensionCode: 'M',
      dimensionLabel: '量化指标',
      factorName: '业务量化指标（Metrics）',
      ringLabel: '指标',
      guideQuestions: [
        '1. 客户期望通过本项目达成哪些可量化成效（降本%、提效%、合规达标）？',
        '2. 这些指标是否已获得业务与财务部门共同认可？',
      ],
      placeholder: '请录入 ROI 与量化收益测算...',
      enabled: true,
    },
    {
      id: 'an-need',
      section: 'elements',
      dimensionCode: 'I',
      dimensionLabel: '痛点识别',
      factorName: '核心痛点（Identify Pain）',
      ringLabel: '痛点',
      guideQuestions: [
        '1. 不解决当前痛点会产生多大业务或合规代价？',
        '2. 是否有明确的硬性截止事件（Compelling Event）？',
      ],
      placeholder: '请录入核心业务痛点与迫切性事件...',
      enabled: true,
    },
    {
      id: 'an-decision',
      section: 'elements',
      dimensionCode: 'DP',
      dimensionLabel: '决策流程',
      factorName: '决策与采购流程（Process）',
      ringLabel: '决策流',
      guideQuestions: [
        '1. 从技术评估、法务审核到采购签约的完整审批清单与时间线是什么？',
      ],
      placeholder: '请录入各审批环节负责人与预计耗时...',
      enabled: true,
    },
    {
      id: 'an-tech',
      section: 'elements',
      dimensionCode: 'DC',
      dimensionLabel: '决策标准',
      factorName: '决策标准（Criteria）',
      ringLabel: '标准',
      guideQuestions: [
        '1. 客户选型打分看重哪些维度（功能/集成/服务/价格）？我方是否参与制定？',
      ],
      placeholder: '请录入技术、安全与商务选型标准...',
      enabled: true,
    },
    {
      id: 'an-competitor',
      section: 'elements',
      dimensionCode: 'CO',
      dimensionLabel: '竞争态势',
      factorName: '竞争分析（Competition）',
      ringLabel: '竞争',
      guideQuestions: [
        '1. 竞争对手与客户自研替代方案分别是什么？我方差异化优势在哪？',
      ],
      placeholder: '请录入对手优劣势对比与差异化应对...',
      enabled: true,
    },
    {
      id: 'an-partner',
      section: 'elements',
      dimensionCode: 'PP',
      dimensionLabel: '纸面流程',
      factorName: '法务与合规流程（Paper）',
      ringLabel: '合规',
      guideQuestions: [
        '1. 合同模板、供应商入库、安全合规审核需要预留多少周？',
      ],
      placeholder: '请录入供应商准入与合同法务周期...',
      enabled: true,
    },
    ...C631S_PRESET_CONFIG.analysisItems.filter((it) => it.section !== 'elements'),
  ],
  updatedAt: '2026-12-25',
};

/**
 * 预设 3：敏捷标准成单法（适合短周期/高频成交团队）
 */
export const AGILE_PRESET_CONFIG: SalesMethodologyConfig = {
  ...C631S_PRESET_CONFIG,
  presetId: 'agile',
  methodologyName: '敏捷赢单评估',
  stageWarnDays: 7,
  stageEscalationDays: 15,
  elementsSectionTitle: '1、商机核心四要素',
  winForceSectionTitle: '2、成交把握度评估',
  strategySectionTitle: '3、风险与推进计划',
  leftRingCenter: { code: 'KEY', label: '核心人' },
  midRingCenter: { code: '拍板', label: '决策人' },
  rightRingCenter: { code: 'GO', label: '冲刺' },
  stages: C631S_PRESET_CONFIG.stages.map((st) => {
    if (st.stageKey === '合同签约') {
      return JSON.parse(JSON.stringify(LOCKED_SIGNING_STAGE)) as CustomSalesStageConfig;
    }
    const meta = AGILE_STAGE_META[st.stageKey];
    return {
      ...st,
      code: meta.code,
      title: meta.title,
      shortDesc: meta.shortDesc,
      checkpoints: st.checkpoints.slice(0, 2).map((cp, idx) => ({
        ...cp,
        guideBullets: [...cp.guideBullets],
        quickTags: [...cp.quickTags],
        required: idx === 0,
      })),
    };
  }),
  analysisItems: C631S_PRESET_CONFIG.analysisItems.map((it) => ({
    ...it,
    enabled: !['an-partner', 'an-competitor'].includes(it.id),
  })),
  version: 1,
  updatedAt: '2026-12-25',
};

export const METHODOLOGY_PRESETS: Record<
  MethodologyPresetId,
  { id: MethodologyPresetId; name: string; tag: string; summary: string; config: SalesMethodologyConfig }
> = {
  c631s: {
    id: 'c631s',
    name: 'C631S 大客户实战法',
    tag: '推荐 · 铁三角',
    summary: '1-1~3-3 + 合同签约 7 步法，配套 C631S 三环量化赢单模型',
    config: C631S_PRESET_CONFIG,
  },
  meddpicc: {
    id: 'meddpicc',
    name: 'MEDDPICC 解决方案法',
    tag: '中大型 B2B',
    summary: '强调量化指标、经济决策人、决策标准与采购纸面流程',
    config: MEDDPICC_PRESET_CONFIG,
  },
  agile: {
    id: 'agile',
    name: '敏捷快速成单法',
    tag: '轻量短周期',
    summary: '精简必检要点与分析要素，缩短预警周期，适合高频快单',
    config: AGILE_PRESET_CONFIG,
  },
};

/** 风险分类硬性映射：资金 / 流程 / 技术 = 高风险，时间 / 竞争 = 冲刺 */
export const HIGH_RISK_TYPES = ['资金风险', '流程风险', '技术风险'] as const;
export const SPRINT_RISK_TYPES = ['时间风险', '竞争风险'] as const;
export const WATCH_RISK_TYPES = ['商务风险', '客情风险'] as const;

export type ProjectRiskCategory = 'high_risk' | 'sprint' | 'watch' | 'normal' | 'signed' | 'lost';

export interface ProjectRiskClassification {
  category: ProjectRiskCategory;
  tagLabel: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
}

/**
 * 统一风险归类计算：
 * - 资金风险 / 流程风险 / 技术风险 -> 高风险项目
 * - 时间风险 / 竞争风险 -> 冲刺项目
 * - 商务风险 / 客情风险 -> 重点关注
 */
export function classifyProjectRisk(
  riskType: string,
  projectStatus?: string,
  opts?: { winStatus?: string; wScore?: number; fScore?: number }
): ProjectRiskClassification {
  if (projectStatus === '签约') {
    return {
      category: 'signed',
      tagLabel: '已签约项目',
      shortLabel: '已签约',
      badgeClass: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200',
      dotClass: 'bg-[#0F8A5F]',
    };
  }
  if (projectStatus === '丢单') {
    return {
      category: 'lost',
      tagLabel: '已丢单归档',
      shortLabel: '已丢单',
      badgeClass: 'bg-slate-100 text-slate-500 ring-slate-200',
      dotClass: 'bg-slate-400',
    };
  }
  if ((HIGH_RISK_TYPES as readonly string[]).includes(riskType)) {
    return {
      category: 'high_risk',
      tagLabel: '高风险项目',
      shortLabel: '高风险',
      badgeClass: 'bg-rose-50 text-[#DC2626] ring-rose-200',
      dotClass: 'bg-[#DC2626]',
    };
  }
  if ((SPRINT_RISK_TYPES as readonly string[]).includes(riskType)) {
    return {
      category: 'sprint',
      tagLabel: '冲刺项目',
      shortLabel: '冲刺',
      badgeClass: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
      dotClass: 'bg-[#2356D8]',
    };
  }
  if ((WATCH_RISK_TYPES as readonly string[]).includes(riskType)) {
    return {
      category: 'watch',
      tagLabel: '重点关注',
      shortLabel: '关注',
      badgeClass: 'bg-amber-50 text-[#B45309] ring-amber-200',
      dotClass: 'bg-[#D97706]',
    };
  }
  if (opts?.winStatus === '必签' || (opts?.wScore !== undefined && opts.wScore >= 1)) {
    return {
      category: 'sprint',
      tagLabel: '冲刺项目',
      shortLabel: '冲刺',
      badgeClass: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
      dotClass: 'bg-[#2356D8]',
    };
  }
  return {
    category: 'normal',
    tagLabel: '正常推进',
    shortLabel: '正常',
    badgeClass: 'bg-slate-100 text-slate-600 ring-slate-200',
    dotClass: 'bg-slate-400',
  };
}

export interface AnalysisWinScoreResult {
  wScore: number;
  fScore: number;
  scoreLabel: string;
  totalDone: number;
  totalCount: number;
  sectionProgress: {
    elements: { done: number; total: number };
    winForce: { done: number; total: number };
    strategy: { done: number; total: number };
  };
  winLevel: {
    code: 'high' | 'medium' | 'low';
    label: '高赢率' | '中赢率' | '低赢率';
    cls: string;
  };
}

/**
 * 统一计算三环量化得分（xWyF）与赢率等级
 */
export function computeAnalysisWinScore(
  config: SalesMethodologyConfig,
  entries: Record<string, { content?: string; achieved?: boolean }> = {}
): AnalysisWinScoreResult {
  const enabled = config.analysisItems.filter((it) => it.enabled);
  const elements = enabled.filter((it) => it.section === 'elements');
  const winForce = enabled.filter((it) => it.section === 'winForce');
  const strategy = enabled.filter((it) => it.section === 'strategy');

  const achieved = (id: string) => Boolean(entries[id]?.achieved);
  const wScore = winForce.filter((it) => it.isCenterCore && achieved(it.id)).length;
  const fScore = winForce.filter((it) => !it.isCenterCore && achieved(it.id)).length;
  const totalDone = enabled.filter((it) => achieved(it.id)).length;

  const winLevel: AnalysisWinScoreResult['winLevel'] =
    wScore >= 1 && fScore >= 2
      ? { code: 'high', label: '高赢率', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200' }
      : wScore >= 1 || fScore >= 2
      ? { code: 'medium', label: '中赢率', cls: 'bg-amber-50 text-[#B45309] ring-amber-200' }
      : { code: 'low', label: '低赢率', cls: 'bg-rose-50 text-[#DC2626] ring-rose-200' };

  return {
    wScore,
    fScore,
    scoreLabel: `${wScore}W${fScore}F`,
    totalDone,
    totalCount: enabled.length,
    sectionProgress: {
      elements: { done: elements.filter((it) => achieved(it.id)).length, total: elements.length },
      winForce: { done: winForce.filter((it) => achieved(it.id)).length, total: winForce.length },
      strategy: { done: strategy.filter((it) => achieved(it.id)).length, total: strategy.length },
    },
    winLevel,
  };
}

export function cloneMethodologyConfig(cfg: SalesMethodologyConfig): SalesMethodologyConfig {
  return JSON.parse(JSON.stringify(cfg)) as SalesMethodologyConfig;
}

const CANONICAL_STAGE_ORDER: Exclude<ProjectStageName, '丢单/取消'>[] = [
  '需求挖掘',
  '方案评估',
  '项目立项',
  '采购准备',
  '采购执行',
  '项目中标',
  '合同签约',
];

/**
 * 强约束守卫：确保 7 个阶段顺序完整，且第 7 步「合同签约 (100%)」始终锁定不可删改
 */
export function enforceLockedSigningStage(cfg: SalesMethodologyConfig): SalesMethodologyConfig {
  const cloned = cloneMethodologyConfig(cfg);
  const stageMap = new Map<string, CustomSalesStageConfig>();
  (cloned.stages || []).forEach((st) => stageMap.set(st.stageKey, st));

  cloned.stages = CANONICAL_STAGE_ORDER.map((key) => {
    if (key === '合同签约') {
      return JSON.parse(JSON.stringify(LOCKED_SIGNING_STAGE)) as CustomSalesStageConfig;
    }
    const existing = stageMap.get(key);
    const fallback = C631S_PRESET_CONFIG.stages.find((s) => s.stageKey === key)!;
    if (!existing) {
      return JSON.parse(JSON.stringify(fallback)) as CustomSalesStageConfig;
    }
    return {
      ...existing,
      stageKey: key,
      locked: false,
      title: existing.title?.trim() || fallback.title,
      code: existing.code?.trim() || fallback.code,
      winRate: Math.min(99, Math.max(0, Number(existing.winRate) || fallback.winRate)),
      checkpoints:
        Array.isArray(existing.checkpoints) && existing.checkpoints.length > 0
          ? existing.checkpoints
          : JSON.parse(JSON.stringify(fallback.checkpoints)),
    };
  });

  cloned.stageWarnDays = Math.max(1, Number(cloned.stageWarnDays) || 14);
  cloned.stageEscalationDays = Math.max(
    cloned.stageWarnDays,
    Number(cloned.stageEscalationDays) || 30
  );
  return cloned;
}

export function getStageDisplayMeta(
  config: SalesMethodologyConfig,
  stageKey: ProjectStageName
): CustomSalesStageConfig | undefined {
  if (stageKey === '丢单/取消') return undefined;
  return config.stages.find((s) => s.stageKey === stageKey);
}

export function formatStageLabel(
  config: SalesMethodologyConfig,
  stageKey: ProjectStageName
): string {
  if (stageKey === '丢单/取消') return '丢单/取消';
  const meta = getStageDisplayMeta(config, stageKey);
  if (!meta) return stageKey;
  return meta.locked ? meta.title : `${meta.code} ${meta.title}`;
}
