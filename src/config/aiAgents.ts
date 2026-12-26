/**
 * 企业级 AI 数字助理与部门智能体引擎（支持按公司自定义人设、部门智能体、专属制度知识库与可选外部模型接入）
 * 默认内置：
 * 1. 个人专属数字助理（实时感知当前登录员工角色、待办、商机、客户与日报）
 * 2. 行政人事智能体（薪酬构成、试用期转正条件与流程、新员工30天指引、考勤请假、费用报销、用印资产）
 * 3. 销售部 / 售前部 / 商务财务 / 交付技服 四大部门数字助理（实时联动 OA 业务数据与自定义销售方法论）
 */
import type { SalesMethodologyConfig } from '@/config/salesMethodology';
import type { DailyReportRow } from '@/mock/businessData';
import {
  INITIAL_HR_ATTENDANCE,
  INITIAL_HR_CANDIDATES,
  INITIAL_HR_EMPLOYEES,
  INITIAL_HR_PAYROLL,
  INITIAL_ROLE_PORTRAIT_MOLDS,
  INITIAL_SALARY_HONOR_LOGS,
  calcPortraitMatchScore,
} from '@/mock/hrSeedData';
import type {
  HrAttendanceSummary,
  HrCandidateRecord,
  HrEmployeeArchive,
  HrRolePortraitMold,
  HrSalaryHonorLog,
  PortraitTrackKey,
} from '@/types/hr';
import type {
  CustomerAssetItem,
  CustomerRecord,
  HubRow,
  InfoArticle,
  OverviewHubType,
  ProjectRecord,
  SalesTargetRecord,
  UserProfile,
  WorkflowTaskItem,
} from '@/types/oa';
import {
  auditOrgCredentials,
  computeOrgTalentRoi,
  computeRetentionAndMeritPlan,
} from '@/utils/hrAiEngine';

export interface AiKnowledgeEntry {
  id: string;
  category: string;
  title: string;
  keywords: string[];
  /** 核心要点摘要卡片（可选，展示在回复顶部高亮条） */
  highlights?: { label: string; value: string }[];
  /** 正文回答（支持多行段落与要点列表） */
  answer: string;
  /** 可选直达操作 */
  actionLabel?: string;
  actionType?: 'navigate' | 'start_hr_conversion' | 'sync_daily_report';
  actionTarget?: string;
  updatedAt: string;
}

export interface AiAgentProfile {
  id: string;
  kind: 'personal' | 'department';
  name: string;
  department: string;
  tagline: string;
  icon: 'Sparkles' | 'UserCheck' | 'TrendingUp' | 'Compass' | 'BriefcaseBusiness' | 'PackageCheck' | 'Bot';
  accent: 'brand' | 'emerald' | 'indigo' | 'amber' | 'cyan';
  enabled: boolean;
  builtIn?: boolean;
  systemPrompt: string;
  welcomeMessage: string;
  quickPrompts: string[];
  knowledgeItems: AiKnowledgeEntry[];
}

export interface AiLlmConfig {
  mode: 'local_rag' | 'custom_api';
  providerName: string;
  endpointUrl: string;
  modelName: string;
  apiKey: string;
  includeCompanyArticles: boolean;
  includeLiveBusinessData: boolean;
}

export interface AiPlatformConfig {
  assistantBrandName: string;
  agents: AiAgentProfile[];
  llm: AiLlmConfig;
  updatedAt: string;
}

export interface AiReplyAction {
  label: string;
  type: 'navigate' | 'start_hr_conversion' | 'sync_daily_report' | 'open_config';
  target?: string;
  payload?: string;
}

export type AiReplyWidget =
  | { type: 'salary_breakdown' }
  | { type: 'probation_readiness' }
  | {
      type: 'sales_target_gauge';
      targetWan: number;
      signedWan: number;
      pipelineWan: number;
      pct: number;
    }
  | {
      type: 'project_alert_cards';
      items: {
        id: string;
        name: string;
        customer: string;
        owner: string;
        stage: string;
        stayDays: number;
        amountWan: number;
        severity: 'high' | 'warn' | 'normal';
      }[];
    }
  | {
      type: 'asset_warranty_cards';
      items: {
        id: string;
        customerName: string;
        productName: string;
        brand: string;
        contractCode: string;
        serviceEnd: string;
        status: string;
      }[];
    }
  | {
      type: 'todo_tasks_list';
      items: {
        id: string;
        title: string;
        templateName: string;
        initiator: string;
        receivedAt: string;
        status: string;
      }[];
    };

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  highlights?: { label: string; value: string }[];
  bullets?: string[];
  sourceTag?: string;
  actions?: AiReplyAction[];
  widget?: AiReplyWidget;
  timestamp: string;
}

export interface AiLiveContext {
  user: UserProfile | null;
  tasks: WorkflowTaskItem[];
  customers: CustomerRecord[];
  visibleCustomers: CustomerRecord[];
  visibleProjects: ProjectRecord[];
  visibleAssets: CustomerAssetItem[];
  visibleSalesTargets: SalesTargetRecord[];
  dailyReports: DailyReportRow[];
  hubData: Record<OverviewHubType, HubRow[]>;
  articles: InfoArticle[];
  methodologyConfig: SalesMethodologyConfig;
  hrEmployees?: HrEmployeeArchive[];
  hrCandidates?: HrCandidateRecord[];
  hrAttendance?: HrAttendanceSummary[];
  hrSalaryLogs?: HrSalaryHonorLog[];
  hrPortraitMolds?: Record<PortraitTrackKey, HrRolePortraitMold>;
}

export const INITIAL_AI_PLATFORM_CONFIG: AiPlatformConfig = {
  assistantBrandName: '智企 AI 数字助理',
  llm: {
    mode: 'local_rag',
    providerName: '企业内置知识库与实时数据引擎',
    endpointUrl: '',
    modelName: 'deepseek-chat / qwen-max',
    apiKey: '',
    includeCompanyArticles: true,
    includeLiveBusinessData: true,
  },
  updatedAt: '2026-12-25',
  agents: [
    {
      id: 'agent-personal',
      kind: 'personal',
      name: '我的个人助理',
      department: '个人专属',
      tagline: '汇总今日待办、重点商机、目标缺口与日报草稿',
      icon: 'Sparkles',
      accent: 'brand',
      enabled: true,
      builtIn: true,
      systemPrompt:
        '你是当前登录员工的个人工作助理，结合其真实待办审批、名下客户与跟单项目，输出简洁可执行的日常工作建议。',
      welcomeMessage: '已同步您的实时待办、商机进度与日报数据。可直接让我汇总今日重点、生成日报草稿或盘点业绩缺口。',
      quickPrompts: [
        '我今天有哪些待办审批和重点跟进项目？',
        '帮我整理今天的日报草稿',
        '我的业绩目标达成怎么样？还差多少？',
        '哪些项目停留超期需要提前预警？',
      ],
      knowledgeItems: [],
    },
    {
      id: 'agent-hr-admin',
      kind: 'department',
      name: '行政人事智能体',
      department: '人力与行政部',
      tagline: '原厂资质巡检、骨干保留与调薪参考、招聘画像盘点、薪酬转正制度',
      icon: 'UserCheck',
      accent: 'emerald',
      enabled: true,
      builtIn: true,
      systemPrompt:
        '你是公司行政人事智能体，既能实时盘点在岗员工原厂资质效期、核心骨干保留与调薪优先级、招聘画像契合度，也能准确解答薪酬结构、试用期转正与考勤报销制度。',
      welcomeMessage:
        '行政人事智能体已连接实时人才档案库！您可以直接让我盘点即将到期的原厂证书、核心骨干保留与调薪建议、在途候选人画像匹配度，或咨询薪酬、转正与考勤制度。',
      quickPrompts: [
        '盘点一下哪些原厂认证快到期了、哪些骨干需重点保留？',
        '目前在途招聘候选人的画像契合度怎么样？',
        '我的薪酬是怎么构成的？每月几号发薪？',
        '我如何转正？转正需要哪几个条件？',
      ],
      knowledgeItems: [
        {
          id: 'hr-salary',
          category: '薪酬福利',
          title: '员工薪酬构成与发放说明',
          keywords: ['薪酬', '工资', '薪资', '构成', '结构', '发薪', '几号发', '绩效', '提成', '五险一金', '年终奖', '补贴'],
          highlights: [
            { label: '发薪日期', value: '每月 10 日 · 遇节提前' },
            { label: '固定 + 浮动', value: '基本薪资 + 绩效提成' },
            { label: '五险一金', value: '入职当月全额缴纳' },
          ],
          answer:
            '公司薪酬由「固定薪酬 + 浮动绩效/提成 + 补贴福利 + 年度激励」四部分组成：\n' +
            '1. 基本工资（固定部分）：按入职 Offer 核定的职级薪档发放；试用期薪资一般为转正薪资的 80%–100%（以录用通知书为准）。\n' +
            '2. 岗位绩效 / 业务提成（浮动部分）：职能与交付岗位按月/季度 KPI 得分核发绩效奖金；销售岗位按合同签约与回款实绩核算项目毛利提成。\n' +
            '3. 常规补贴：包含餐补（按出勤工作日计发）、通讯补贴及外勤/出差交通补贴。\n' +
            '4. 五险一金与年终激励：入职当月起依法缴纳养老、医疗、失业、工伤、生育保险及住房公积金；年度结合公司经营达成及个人年度绩效发放年终奖（13 薪起）。\n' +
            '说明：发薪日、薪资比例与补贴标准支持按贵司实际制度自定义。',
          actionLabel: '查看公司制度公告',
          actionType: 'navigate',
          actionTarget: '/application/synergy/application-list/lx_info_release',
          updatedAt: '2026-12-25',
        },
        {
          id: 'hr-probation',
          category: '入转调离',
          title: '新员工试用期转正条件与办理流程',
          keywords: ['转正', '试用期', '转正条件', '如何转正', '怎么转正', '提前转正', '述职', '答辩'],
          highlights: [
            { label: '试用周期', value: '常规 3 个月 · 核心 6 个月' },
            { label: '发起时点', value: '到期前 15 个工作日' },
            { label: '转正门槛', value: '满足 4 项硬性条件' },
          ],
          answer:
            '新员工办理转正需满足以下 4 个核心条件，并按 4 步完成线上审批：\n' +
            '【转正必备 4 项条件】\n' +
            '1. 文化与制度通关：完成新员工入职培训，公司制度与信息安全保密测验成绩 ≥ 80 分。\n' +
            '2. 试用期业务达标：完成入职时与直属主管确认的《试用期目标任务书》（销售岗须完成目标客户建档/商机立项或规定拜访量；技术/交付岗须独立承接至少 1 个项目模块或工单闭环）。\n' +
            '3. 考勤与日报合规：试用期内无旷工、无重大考勤违规，工作日报按时提交率 ≥ 90%。\n' +
            '4. 导师与主管评估通过：入职导师辅导评价合格，直属主管与部门负责人综合评定达到「胜任（B 级及以上）」。\n' +
            '【线上转正 4 步流程】\n' +
            '① 到期前 15 天提交《试用期转正申请》并附《试用期工作总结》 → ② 部门内部 15 分钟转正述职（核心岗位） → ③ 直属主管 → 部门负责人 → HRBP 线上会签 → ④ 审批通过后次月起按转正薪资与正式福利标准执行（业绩特别突出者可由部门负责人提名申请提前转正）。',
          actionLabel: '一键发起试用期转正申请',
          actionType: 'start_hr_conversion',
          updatedAt: '2026-12-25',
        },
        {
          id: 'hr-onboarding',
          category: '新员工指南',
          title: '新员工入职前 30 天通关清单',
          keywords: ['新来', '新员工', '新人', '入职', '第一天', '30天', '上手', '导师', '账号'],
          highlights: [
            { label: '第 1 周', value: '账号开通 · 导师结对' },
            { label: '第 2 周', value: '熟悉客户流程与日报' },
            { label: '第 3–4 周', value: '对齐目标 · 启动首战' },
          ],
          answer:
            '欢迎加入团队！建议新员工按以下 30 天节奏快速融入：\n' +
            '1. 第 1–3 天（基础就绪）：开通 OA、企业微信与企业邮箱；领取电脑并签署保密协议；与 HRBP 确认社保公积金及工资卡信息。\n' +
            '2. 第 1–2 周（业务与系统上手）：在「公告与知识库」完成必读制度学习；每天下班前在「工作日报总览」提交当日工作记录；销售/售前同学需熟悉「客户档案」查重与归属申请规范，避免撞单。\n' +
            '3. 第 3–4 周（目标对齐与首战）：与直属主管签署《试用期目标任务书》，明确转正考核指标与阶段性交付物，按周与导师复盘。',
          actionLabel: '前往工作日报总览',
          actionType: 'navigate',
          actionTarget: '/application/synergy/workReportDashboard',
          updatedAt: '2026-12-25',
        },
        {
          id: 'hr-leave-expense',
          category: '考勤报销',
          title: '请假考勤、出差与费用报销规范',
          keywords: ['请假', '年假', '病假', '考勤', '打卡', '加班', '调休', '报销', '差旅', '发票', '住宿'],
          highlights: [
            { label: '考勤时段', value: '09:00–18:00 · 弹性 15 分' },
            { label: '报销时效', value: '30 天内凭电子票报销' },
            { label: '审批链路', value: '主管 → 财务 → 出纳' },
          ],
          answer:
            '日常考勤休假与费用报销按以下标准执行：\n' +
            '1. 请假规则：事假/调休 1 天内由直属主管审批，2 天及以上加签部门负责人；病假需上传二级及以上医院诊断证明；入职满 1 年享受 5 天带薪年假。\n' +
            '2. 差旅与招待报销：市内交通、高铁机票、差旅住宿及客户招待费用需在「费用报销」模块关联对应客户/项目并上传电子发票；超标准费用需事前在流程中心发起特批。\n' +
            '3. 打款周期：每周三前完成财务终审的报销单，统一于当周五发放至工资卡。',
          actionLabel: '前往费用报销',
          actionType: 'navigate',
          actionTarget: '/application/synergy/application-list/lx_expense_account',
          updatedAt: '2026-12-25',
        },
        {
          id: 'hr-seal',
          category: '行政事务',
          title: '合同用印、公章借用与固定资产申领',
          keywords: ['用印', '盖章', '公章', '合同章', '办公用品', '电脑', '领用', '行政'],
          highlights: [
            { label: '用印前提', value: '合同须先通过商务与法务终审' },
            { label: '审批时效', value: '常规用印 4 个工作小时内办结' },
          ],
          answer:
            '行政用印与资产办理指引：\n' +
            '1. 合同用印：销售合同在「商务管理」完成价格审批与合同会签后，可直接生成标准制式电子章或线下加盖合同专用章。\n' +
            '2. 非合同公章/营业执照复印件：在「流程中心 → 发起流程」提交用印申请，注明用途、份数与外带归还时间。\n' +
            '3. 办公设备/耗材：新设备申领或故障更换联系行政 IT 并在 OA 提交领用单。',
          actionLabel: '前往发起流程',
          actionType: 'navigate',
          actionTarget: '/workflow-center/start-workflow',
          updatedAt: '2026-12-25',
        },
      ],
    },
    {
      id: 'agent-sales',
      kind: 'department',
      name: '销售部数字助理',
      department: '销售管理部',
      tagline: '查客户归属防撞单、诊断商机滞留、解读赢单方法论',
      icon: 'TrendingUp',
      accent: 'indigo',
      enabled: true,
      builtIn: true,
      systemPrompt:
        '你是销售部数字助理，精通本司自定义销售方法论、客户归属与交接规范，可实时排查商机滞留与赢单短板。',
      welcomeMessage:
        '销售部数字助理已就绪。您可以直接问我某家客户目前由谁跟进、哪些项目停滞超期，或当前公司赢单方法论怎么打。',
      quickPrompts: [
        '哪些项目停留超期需要开分析会？',
        '思乐数据目前是谁在跟进？想跟进怎么申请？',
        '当前公司销售推进 7 步法和赢单分析怎么用？',
        '离职员工名下客户怎么交接？',
      ],
      knowledgeItems: [
        {
          id: 'sales-claim',
          category: '客户规范',
          title: '客户查重、归属申请与离职交接指引',
          keywords: ['撞单', '归属', '申请', '交接', '离职', '客户档案', '转移', '划转'],
          highlights: [
            { label: '公开查重', value: '全司可查归属与状态' },
            { label: '划转审批', value: '一键提交主管审批' },
            { label: '离职交接', value: '按负责人整批移交' },
          ],
          answer:
            '客户查重与归属流转操作指引：\n' +
            '1. 查归属防撞单：进入「客户档案 → 客户档案」，输入公司全称即可查看当前归属人、所在部门、最近跟进时间与在跟项目数。\n' +
            '2. 申请划转到自己名下：若客户在他人名下但您具备关键人关系（或原负责人超 30 天未跟进），点击行尾「申请归属」，系统自动匹配对方主管审批，同意后自动划转。\n' +
            '3. 离职/调岗交接：点击顶部「客户交接」，选择「按原负责人一键全选」即可将其名下全部客户及跟单中项目一次性移交至新销售。',
          actionLabel: '前往客户档案',
          actionType: 'navigate',
          actionTarget: '/application/basics/clientArchive',
          updatedAt: '2026-12-25',
        },
      ],
    },
    {
      id: 'agent-presales',
      kind: 'department',
      name: '技术售前助理',
      department: '技术售前与解决方案部',
      tagline: 'POC 三会标准、方案输出要点与原厂品牌选型参考',
      icon: 'Compass',
      accent: 'cyan',
      enabled: true,
      builtIn: true,
      systemPrompt:
        '你是技术售前部门助理，协助售前工程师把控价值 POC 三会、技术壁垒构建与原厂配置方案输出。',
      welcomeMessage:
        '售前数字助理已就绪。可查询当前处于「价值认可/方案评估」阶段的项目、POC 签字要求或主流原厂产品选型建议。',
      quickPrompts: [
        '当前有哪些项目处于方案评估 / POC 阶段？',
        '价值 POC 三会与客户签字报告有什么要求？',
        '方案评估阶段怎么提高技术认可度？',
      ],
      knowledgeItems: [
        {
          id: 'pre-poc',
          category: 'POC 规范',
          title: '价值 POC 三会与客户签字规范',
          keywords: ['POC', 'poc', '测试', '方案', '三会', '签字', '技术认可'],
          highlights: [
            { label: 'POC 三会', value: '启动会 → 中期评审 → 价值汇报' },
            { label: '准出硬门槛', value: '客户签字确认的 POC 测试报告' },
          ],
          answer:
            '铁三角重点项目在「2-1 价值认可（方案评估）」阶段需落实价值 POC 闭环：\n' +
            '1. POC 启动会：与客户技术负责人对齐测试用例与成功标准，优先将我方差异化指标纳入必测项。\n' +
            '2. POC 中期评审：及时关闭性能或兼容性疑问，避免测试拖延。\n' +
            '3. 价值汇报与签字：向技术及业务决策人汇报测试成效，取得客户签字确认的 POC 报告并在项目详情中归档，作为进入立项的凭证。',
          actionLabel: '前往项目管理查看 POC',
          actionType: 'navigate',
          actionTarget: '/application/sales/projectManage',
          updatedAt: '2026-12-25',
        },
      ],
    },
    {
      id: 'agent-commerce',
      kind: 'department',
      name: '商务与财务助理',
      department: '商务与财务部',
      tagline: '18% 毛利红线、特价审批、销售合同履约与回款开票',
      icon: 'BriefcaseBusiness',
      accent: 'amber',
      enabled: true,
      builtIn: true,
      systemPrompt:
        '你是商务与财务数字助理，帮助员工快速核算毛利红线、查询在途报价审批、合同回款进度与开票政策。',
      welcomeMessage:
        '商务与财务助理已就绪。可随时查询在途价格审批、毛利红线政策、待回款合同或开票流程。',
      quickPrompts: [
        '公司价格审批与毛利红线是多少？',
        '目前有哪些待处理的价格审批单？',
        '销售合同的回款和开票进度如何？',
      ],
      knowledgeItems: [
        {
          id: 'com-margin',
          category: '定价风控',
          title: '价格审批与 18% 毛利红线规则',
          keywords: ['毛利', '红线', '特价', '价格审批', '折扣', '报价', '账期'],
          highlights: [
            { label: '公司毛利红线', value: '18%（低于红线须走特批）' },
            { label: '推荐回款条款', value: '3-6-1 分期或全款发货' },
          ],
          answer:
            '商务定价与签约门禁规则：\n' +
            '1. 标准毛利要求：常规项目综合毛利率原则上不低于 18%；如遇强竞争或特价单低于红线，须提前发起《项目价格审批》（同步完成 ATB 投标评审）。\n' +
            '2. 账期把控：优先争取 30% 预付 + 60% 到货/初验 + 10% 终验质保金，超长账期须商务总监复核资金成本。\n' +
            '3. 合同闭环：价格审批通过后进入「合同签约」，系统自动生成销售合同台账并衔接采购与财务开票核销。',
          actionLabel: '前往价格审批',
          actionType: 'navigate',
          actionTarget: '/application/sales/priceApprovalAnalysis',
          updatedAt: '2026-12-25',
        },
      ],
    },
    {
      id: 'agent-delivery',
      kind: 'department',
      name: '交付与技服助理',
      department: '交付工程与售后服务中心',
      tagline: 'PMP 交付节点、客户临期过保资产预警与 MSP/400 工单',
      icon: 'PackageCheck',
      accent: 'cyan',
      enabled: true,
      builtIn: true,
      systemPrompt:
        '你是交付与技术服务助理，聚焦 PMP 交付 KCP 节点把关、客户资产维保到期预警与 400/MSP 工单排查。',
      welcomeMessage:
        '交付与技服助理已就绪。可以帮您快速排查临期/过保客户资产、在途交付单进度或三方交接标准。',
      quickPrompts: [
        '哪些客户设备即将过保或已过保？',
        '大项目三方交接和交付 KCP1–KCP4 有哪些要求？',
        '目前在途交付项目进展如何？',
      ],
      knowledgeItems: [
        {
          id: 'del-kcp',
          category: '交付规范',
          title: '三方交接与交付 KCP1–KCP4 质量把关',
          keywords: ['交付', 'PMP', 'KCP', '交接', '三方', '验收', '上线'],
          highlights: [
            { label: '转交付准入', value: '销售 + 售前 + 交付三方交接签认' },
            { label: '四大质量关', value: 'KCP1 启动 / KCP2 HLD / KCP3 自检 / KCP4 终验' },
          ],
          answer:
            '重点项目签约转交付遵循「三方交接 + 四大 KCP 节点」标准：\n' +
            '1. 签约前三方交接：明确客户核心目标、方案实施边界与 POC 结论，杜绝销售过度承诺。\n' +
            '2. KCP1 立项启动：项目定级并召开内外部启动会，建立保障群。\n' +
            '3. KCP2 HLD 方案评审：冻结详细实施方案与验收标准。\n' +
            '4. KCP3 上线成效自检 & KCP4 终验移交：割接平稳运行后输出成效报告，1 个月内完成客户终验签字并移交运维/MSP。',
          actionLabel: '前往项目交付',
          actionType: 'navigate',
          actionTarget: '/application/consign/projectDeliveryOverview',
          updatedAt: '2026-12-25',
        },
      ],
    },
  ],
};

export function cloneAiPlatformConfig(cfg: AiPlatformConfig): AiPlatformConfig {
  return JSON.parse(JSON.stringify(cfg)) as AiPlatformConfig;
}

function nowTimeStr(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * 本地实时业务 RAG + 可自定义企业知识库推理引擎
 * 优先解析实时 OA 业务数据意图，其次精准匹配当前智能体及跨部门自定义知识条目与企业制度公告库
 */
export function buildEnterpriseAiReply(
  agent: AiAgentProfile,
  allAgents: AiAgentProfile[],
  question: string,
  ctx: AiLiveContext,
  includeArticles = true,
  includeLiveData = true
): AiChatMessage {
  const q = question.trim();
  const qLower = q.toLowerCase();
  const me = ctx.user?.name || '向望俊';
  const warnDays = ctx.methodologyConfig.stageWarnDays || 14;
  const escDays = ctx.methodologyConfig.stageEscalationDays || 30;
  const id = `ai-msg-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  if (includeLiveData) {
    // 1. 个人待办与重点工作盘点
    if (/(待办|今日重点|今天.*做什么|审批|todo)/i.test(qLower)) {
      const myTodos = ctx.tasks.filter((t) => !t.isUnread && !t.isRead && t.result === '待处理');
      const activePrjs = ctx.visibleProjects.filter((p) => p.projectStatus === '跟单中');
      const keyPrjs = activePrjs.filter((p) => p.winStatus === '必签' || p.isKeyProject);
      const stagnant = activePrjs.filter((p) => (p.stageStayDays ?? p.stagnantDays ?? 0) >= warnDays);
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: `实时数据 · ${me} 个人工作台`,
        highlights: [
          { label: '待处理审批', value: `${myTodos.length} 项` },
          { label: '必签/重点跟单', value: `${keyPrjs.length} 个` },
          { label: `滞留≥${warnDays}天`, value: `${stagnant.length} 个` },
        ],
        content: `您好 ${me}，已为您实时汇总当前工作优先级：`,
        widget: {
          type: 'todo_tasks_list',
          items: myTodos.slice(0, 4).map((t) => ({
            id: t.id,
            title: t.title,
            templateName: t.templateName,
            initiator: t.initiator,
            receivedAt: t.receivedAt,
            status: t.result,
          })),
        },
        bullets: [
          myTodos.length > 0
            ? `待办审批：优先处理「${myTodos[0].title}」${myTodos.length > 1 ? `等 ${myTodos.length} 项流程` : ''}。`
            : '待办审批：当前待办已全部清零。',
          keyPrjs.length > 0
            ? `重点冲刺商机：重点紧盯「${keyPrjs
                .slice(0, 2)
                .map((p) => `${p.name}（${p.stage} · ¥${(p.expectedAmount / 10000).toFixed(1)}万）`)
                .join('」「')}」。`
            : '重点商机：当前暂无必签级在跟项目。',
          stagnant.length > 0
            ? `滞留风险提醒：「${stagnant[0].name}」已在当前阶段停留 ${stagnant[0].stageStayDays ?? stagnant[0].stagnantDays} 天，建议尽快推进或召开分析会。`
            : `阶段推进健康：暂无超过 ${warnDays} 天的滞留项目。`,
        ],
        actions: [
          { label: '前往处理待办', type: 'navigate', target: '/workflow-center/my-unfinished-workitem' },
          { label: '进入项目管理', type: 'navigate', target: '/application/sales/projectManage' },
        ],
      };
    }

    // 2. 自动生成今日日报草稿（支持一键写入工作日报）
    if (/(日报|总结今天|写.*报告|工作汇报)/i.test(qLower)) {
      const topPrjs = ctx.visibleProjects.filter((p) => p.projectStatus === '跟单中').slice(0, 2);
      const draftText =
        topPrjs.length > 0
          ? `今日重点推进：${topPrjs
              .map((p) => `【${p.customerShortName || p.customerName.slice(0, 6)}】${p.name}（${p.stage}）— ${p.nextPlan || p.strategyPlan || '推进关键人沟通与方案确认'}`)
              .join('；')}。`
          : '今日完成日常客户维护、待办审批处理及团队协同事项跟进。';
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '实时商机聚合 · AI 日报助手',
        highlights: [
          { label: '关联在跟项目', value: `${topPrjs.length} 个` },
          { label: '提报人', value: me },
        ],
        content: `已根据您当前跟进中的重点项目生成今日日报草稿，您可以直接点击下方按钮一键写入工作日报：\n\n${draftText}`,
        actions: [
          { label: '一键写入今日日报', type: 'sync_daily_report', payload: draftText },
          { label: '前往工作日报总览', type: 'navigate', target: '/application/synergy/workReportDashboard' },
        ],
      };
    }

    // 3. 业绩目标达成与缺口测算
    if (/(目标|业绩|达成|还差多少|缺口|完成率)/i.test(qLower)) {
      const targetWan =
        ctx.visibleSalesTargets.reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0) || 1200;
      const signedWan =
        ctx.visibleProjects
          .filter((p) => p.projectStatus === '签约')
          .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
      const pipeWan =
        ctx.visibleProjects
          .filter((p) => p.projectStatus === '跟单中')
          .reduce((s, p) => s + p.expectedAmount, 0) / 10000;
      const gapWan = Math.max(0, targetWan - signedWan);
      const pct = Math.round((signedWan / Math.max(1, targetWan)) * 100);
      const cover = gapWan > 0 ? (pipeWan / gapWan).toFixed(1) : '已满额';
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '实时业绩与管道联动',
        highlights: [
          { label: '年度目标', value: `¥${targetWan.toFixed(0)}万` },
          { label: '已签约实绩', value: `¥${signedWan.toFixed(1)}万 (${pct}%)` },
          { label: '在途管道覆盖', value: `${cover}${gapWan > 0 ? ' 倍' : ''}` },
        ],
        widget: {
          type: 'sales_target_gauge',
          targetWan,
          signedWan,
          pipelineWan: pipeWan,
          pct,
        },
        content: `当前可见范围内的业绩达成情况如下：\n` +
          `• 剩余目标缺口：¥${gapWan.toFixed(1)} 万；当前在途商机总额 ¥${pipeWan.toFixed(1)} 万。\n` +
          `• 建议优先推动处于「3-3 项目中标」和「3-2 制定投标策略」的高把握度必签单尽早落章。`,
        actions: [
          { label: '查看目标倒推看板', type: 'navigate', target: '/application/target/application-list/lx_sales_target' },
          { label: '打开项目管理', type: 'navigate', target: '/application/sales/projectManage' },
        ],
      };
    }

    // 4. 滞留超期项目排查（实时读取自定义 stageWarnDays / stageEscalationDays）
    if (/(滞留|超期|停滞|分析会|平台会|预警项目)/i.test(qLower)) {
      const active = ctx.visibleProjects.filter((p) => p.projectStatus === '跟单中');
      const overEsc = active.filter((p) => (p.stageStayDays ?? p.stagnantDays ?? 0) >= escDays);
      const overWarn = active.filter((p) => {
        const d = p.stageStayDays ?? p.stagnantDays ?? 0;
        return d >= warnDays && d < escDays;
      });
      const list = [...overEsc, ...overWarn];
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: `自定义预警阈值：${warnDays}天 / ${escDays}天`,
        highlights: [
          { label: `≥${escDays}天 平台会`, value: `${overEsc.length} 个` },
          { label: `${warnDays}–${escDays - 1}天 分析会`, value: `${overWarn.length} 个` },
        ],
        content:
          list.length > 0
            ? `共检测到 ${list.length} 个阶段停留超期项目，点击项目行可直达排查卡点：`
            : `当前所有在跟项目停留均在 ${warnDays} 天内，推进节奏健康。`,
        widget:
          list.length > 0
            ? {
                type: 'project_alert_cards',
                items: list.slice(0, 5).map((p) => {
                  const d = p.stageStayDays ?? p.stagnantDays ?? 0;
                  return {
                    id: p.id,
                    name: p.name,
                    customer: p.customerShortName || p.customerName,
                    owner: p.salesOwner,
                    stage: p.stage,
                    stayDays: d,
                    amountWan: p.expectedAmount / 10000,
                    severity: d >= escDays ? 'high' : 'warn',
                  };
                }),
              }
            : undefined,
        actions: [
          { label: '前往项目管理排查', type: 'navigate', target: '/application/sales/projectManage' },
        ],
      };
    }

    // 5. 客户归属即时查询（如“思乐数据是谁在跟进”、“查一下迈瑞医疗归属”）
    const matchedCus = ctx.customers.find(
      (c) =>
        q.includes(c.name) ||
        (c.shortName && c.shortName.length >= 2 && q.includes(c.shortName))
    );
    if (matchedCus && /(谁|跟进|归属|负责|联系|申请|情况)/i.test(qLower)) {
      const activeCnt = ctx.visibleProjects.filter(
        (p) => p.customerName === matchedCus.name && p.projectStatus === '跟单中'
      ).length;
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '全公司客户档案实时查重',
        highlights: [
          { label: '当前负责人', value: matchedCus.salesOwner },
          { label: '最近拜访', value: `${matchedCus.lastVisitAt} (${matchedCus.unfollowedDays ?? 0}天前)` },
          { label: '在跟项目', value: `${activeCnt} 个` },
        ],
        content:
          `「${matchedCus.name}」目前由「${matchedCus.salesOwner}」负责跟进（客户层级：${matchedCus.tier}，行业：${matchedCus.industry1}）。\n` +
          (matchedCus.salesOwner === me
            ? '该客户已在您名下，可直接前往客户运营查看 360° 档案与推进计划。'
            : '如您在该客户处具备直接关键人关系，可前往「客户档案」点击「申请归属」，向对方主管发起线上划转审批。'),
        actions: [
          { label: '前往客户档案查重/申请', type: 'navigate', target: '/application/basics/clientArchive' },
          { label: '打开客户运营与 360°', type: 'navigate', target: `/application/basics/CustomerOperationManage?q=${encodeURIComponent(matchedCus.shortName || matchedCus.name)}` },
        ],
      };
    }

    // 6. 当前公司自定义销售方法论查询
    if (/(七步|7步|方法论|c631s|meddpicc|赢单分析|推进阶段)/i.test(qLower)) {
      const stageSummary = ctx.methodologyConfig.stages
        .map((s) => `${s.locked ? s.title : `${s.code} ${s.title}`}（${s.winRate}%）：${s.checkpoints.map((c) => c.title).join(' / ')}`)
        .join('\n');
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: `当前方法论：${ctx.methodologyConfig.methodologyName}`,
        highlights: [
          { label: '当前方法论', value: ctx.methodologyConfig.methodologyName },
          { label: '推进阶段数', value: `${ctx.methodologyConfig.stages.length} 步` },
          { label: '分析要素数', value: `${ctx.methodologyConfig.analysisItems.filter((i) => i.enabled).length} 项` },
        ],
        content: `公司当前启用的销售方法论为「${ctx.methodologyConfig.methodologyName}」，各阶段推进要点如下：\n${stageSummary}`,
        actions: [
          { label: '前往自定义方法论', type: 'navigate', target: '/admin/system/sales-methodology' },
          { label: '打开项目管理实操', type: 'navigate', target: '/application/sales/projectManage' },
        ],
      };
    }

    // 7. 方案评估 / POC 阶段项目查询（售前）
    if (/(哪些项目.*(方案|poc)|处于方案评估|poc.*项目)/i.test(qLower)) {
      const pocPrjs = ctx.visibleProjects.filter(
        (p) => p.projectStatus === '跟单中' && (p.stage === '方案评估' || p.stage === '需求挖掘')
      );
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '实时售前项目管道',
        highlights: [
          { label: '待方案/POC 项目', value: `${pocPrjs.length} 个` },
          { label: '涉及总额', value: `¥${(pocPrjs.reduce((s, p) => s + p.expectedAmount, 0) / 10000).toFixed(1)}万` },
        ],
        content:
          pocPrjs.length > 0
            ? '当前处于需求识别与方案评估（价值认可）阶段的项目如下：'
            : '当前暂无处于方案评估阶段的在跟项目。',
        widget:
          pocPrjs.length > 0
            ? {
                type: 'project_alert_cards',
                items: pocPrjs.slice(0, 5).map((p) => ({
                  id: p.id,
                  name: p.name,
                  customer: p.customerShortName || p.customerName,
                  owner: p.preSalesOwner || p.salesOwner,
                  stage: p.stage,
                  stayDays: p.stageStayDays ?? p.stagnantDays ?? 0,
                  amountWan: p.expectedAmount / 10000,
                  severity: 'normal',
                })),
              }
            : undefined,
        actions: [{ label: '前往项目管理', type: 'navigate', target: '/application/sales/projectManage' }],
      };
    }

    // 8. 临期/过保客户资产查询（交付与续费）
    if (/(过保|临期|到期|资产|维保)/i.test(qLower)) {
      const expiring = ctx.visibleAssets.filter(
        (a) => a.status === '即将过保' || a.status === '已过保'
      );
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '客户资产台账实时监测',
        highlights: [
          { label: '在档设备总数', value: `${ctx.visibleAssets.length} 项` },
          { label: '临期/已过保', value: `${expiring.length} 项` },
        ],
        content:
          expiring.length > 0
            ? `以下 ${expiring.length} 项客户合同设备已过保或即将到期，建议提前启动续费与巡检：`
            : '当前所有在档客户资产均处于健康在保状态。',
        widget:
          expiring.length > 0
            ? {
                type: 'asset_warranty_cards',
                items: expiring.slice(0, 5).map((a) => ({
                  id: a.id,
                  customerName: a.customerName,
                  productName: a.productName,
                  brand: a.brand,
                  contractCode: a.contractCode,
                  serviceEnd: a.serviceEnd,
                  status: a.status,
                })),
              }
            : undefined,
        actions: [
          { label: '查看客户资产台账', type: 'navigate', target: '/application/basics/application-list/lx_client_property' },
          { label: '前往续费项目', type: 'navigate', target: '/application/operation/renewProjectManage' },
        ],
      };
    }

    // 9. 待处理价格审批 / 销售合同回款查询（商务财务）
    if (/(待处理.*价格|有哪些.*价格审批|回款|开票|合同进度)/i.test(qLower)) {
      const prices = ctx.hubData.priceApproval || [];
      const pendingPrices = prices.filter((r) => r.status !== '已通过' && r.status !== '已完成');
      const contracts = ctx.hubData.salesContracts || [];
      const totalAmt = contracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000;
      const recAmt = contracts.reduce((s, c) => s + (c.receivedAmount || 0), 0) / 10000;
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '商务合同与价审实时数据',
        highlights: [
          { label: '待审价格单', value: `${pendingPrices.length} 份` },
          { label: '合同总额', value: `¥${totalAmt.toFixed(1)}万` },
          { label: '已回款金额', value: `¥${recAmt.toFixed(1)}万` },
        ],
        content: `当前商务履约概览：在途价格审批 ${pendingPrices.length} 份；销售合同累计 ¥${totalAmt.toFixed(1)} 万，已核销回款 ¥${recAmt.toFixed(1)} 万。`,
        bullets: pendingPrices.slice(0, 4).map(
          (p) => `${p.code} · ${p.title}（¥${((p.amount || 0) / 10000).toFixed(1)}万 · 毛利率 ${p.marginRate ?? 20}% · ${p.status}）`
        ),
        actions: [
          { label: '查看价格审批', type: 'navigate', target: '/application/sales/priceApprovalAnalysis' },
          { label: '查看销售合同', type: 'navigate', target: '/application/commerce/contractsOverview' },
        ],
      };
    }

    // 10. 在途交付项目查询
    if (/(在途交付|交付项目|交付进展)/i.test(qLower)) {
      const dels = ctx.hubData.projectDelivery || [];
      const activeDels = dels.filter((d) => d.status !== '完成');
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: 'PMP 交付实时进度',
        highlights: [
          { label: '在途交付单', value: `${activeDels.length} 个` },
          { label: '总交付台账', value: `${dels.length} 个` },
        ],
        content: `当前有 ${activeDels.length} 个在途交付项目正在推进：`,
        bullets: activeDels.slice(0, 4).map(
          (d) => `${d.code} · ${d.title}（${d.owner} · 状态：${d.status} · 进度 ${d.progress || 0}%）`
        ),
        actions: [{ label: '前往项目交付', type: 'navigate', target: '/application/consign/projectDeliveryOverview' }],
      };
    }

    // 10.5 人事人才实时盘点：原厂资质到期巡检 & 核心骨干保留/调薪优先级
    if (/(原厂认证|证书.*到期|资质巡检|骨干保留|流失风险|调薪建议|重保负荷)/i.test(qLower)) {
      const emps = ctx.hrEmployees || INITIAL_HR_EMPLOYEES;
      const molds = ctx.hrPortraitMolds || INITIAL_ROLE_PORTRAIT_MOLDS;
      const attList = ctx.hrAttendance || INITIAL_HR_ATTENDANCE;
      const salLogs = ctx.hrSalaryLogs || INITIAL_SALARY_HONOR_LOGS;

      const { expiringCerts } = auditOrgCredentials(emps, molds);
      const activeEmps = emps.filter((e) => e.status !== '已离职');
      const retentionWatch = activeEmps
        .map((e) =>
          computeRetentionAndMeritPlan(e, activeEmps, salLogs, attList, {
            clientCount: 0,
            channelCount: 0,
            projectCount: 0,
            signedWan: 0,
            presalesProjects: 0,
            deliveryCount: 0,
            ticketCount: 0,
            onsiteDays: e.track === '交付售后' ? 14 : 9,
            contributionPoints: e.contributions.reduce((s, c) => s + c.points, 0),
            competencyComposite: 88,
          })
        )
        .filter((p) => p.retentionLevel !== '状态稳健');

      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '实时人才档案 · 资质与保留巡检',
        highlights: [
          { label: '在岗员工', value: `${activeEmps.length} 人` },
          { label: '120天内临期证书', value: `${expiringCerts.length} 张` },
          { label: '保留与调薪关注', value: `${retentionWatch.length} 人` },
        ],
        content: '已完成在岗团队原厂资质效期与核心骨干保留状态实时扫描：',
        bullets: [
          expiringCerts.length > 0
            ? `临期证书提醒：${expiringCerts
                .slice(0, 3)
                .map((c) => `${c.empName}「${c.cert.name}」（剩 ${c.daysLeft} 天）`)
                .join('；')}，建议及时安排续期。`
            : '原厂资质状态：全部在档证书均处于安全有效期内。',
          retentionWatch.length > 0
            ? `骨干保留与调薪关注：${retentionWatch
                .slice(0, 3)
                .map(
                  (p) =>
                    `${p.empName}（${p.retentionLevel} · 同序列分位 ${p.compaRatioPct}%，建议调薪 +${p.suggestedMinPct}%~+${p.suggestedMaxPct}%）`
                )
                .join('；')}。`
            : '骨干保留状态：核心绩优团队薪酬分位与负荷均衡。',
        ],
        actions: [
          { label: '打开员工档案巡检', type: 'navigate', target: '/application/hr/employeeArchive' },
          { label: '前往薪酬分位与调薪', type: 'navigate', target: '/application/hr/compensation' },
        ],
      };
    }

    // 10.6 在途招聘候选人与岗位画像匹配度盘点
    if (/(候选人|招聘进度|在途招聘|画像契合|面试辅助)/i.test(qLower)) {
      const cands = ctx.hrCandidates || INITIAL_HR_CANDIDATES;
      const molds = ctx.hrPortraitMolds || INITIAL_ROLE_PORTRAIT_MOLDS;
      const activeCands = cands.filter((c) => c.stage !== '已入职');
      const scored = activeCands.map((c) => {
        const key: PortraitTrackKey = c.track === '商务职能' ? '销售序列' : c.track;
        return {
          cand: c,
          score: calcPortraitMatchScore(c.candScores, molds[key].benchmarkScores),
        };
      });
      const highMatch = scored.filter((s) => s.score >= 85);

      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '实时招聘漏斗与岗位画像模具',
        highlights: [
          { label: '在途候选人', value: `${activeCands.length} 人` },
          { label: '高契合(≥85%)', value: `${highMatch.length} 人` },
          { label: 'Offer待入职', value: `${cands.filter((c) => c.stage === 'Offer待入职').length} 人` },
        ],
        content: '当前在途候选人与各序列标杆画像模具匹配概况如下：',
        bullets: scored.slice(0, 4).map(
          ({ cand, score }) =>
            `${cand.name}（应聘${cand.applyTitle} · ${cand.stage}）：画像契合度 ${score}%，持有 ${
              cand.vendorCerts.length ? cand.vendorCerts.join('/') : '基础学历'
            }，主面官 ${cand.interviewer}。`
        ),
        actions: [
          { label: '进入招聘与面试辅助', type: 'navigate', target: '/application/hr/recruitment' },
          { label: '查看九宫格与画像模具', type: 'navigate', target: '/application/hr/talentReview' },
        ],
      };
    }

    // 10.7 业财人一体化：组织人效 ROI 与投入产出盘点
    if (/(人效|roi|投入产出|人均产值|人力成本)/i.test(qLower)) {
      const emps = ctx.hrEmployees || INITIAL_HR_EMPLOYEES;
      const roi = computeOrgTalentRoi({
        employees: emps,
        payrollSlips: INITIAL_HR_PAYROLL,
        projects: ctx.visibleProjects,
        getLiveOaMetrics: (e) => ({
          clientCount: ctx.customers.filter((c) => c.salesOwner === e.name).length,
          channelCount: 1,
          projectCount: ctx.visibleProjects.filter((p) => p.salesOwner === e.name || p.preSalesOwner === e.name).length,
          signedWan:
            ctx.visibleProjects
              .filter((p) => p.salesOwner === e.name && p.projectStatus === '签约')
              .reduce((s, p) => s + p.expectedAmount, 0) / 10000,
          presalesProjects: ctx.visibleProjects.filter((p) => p.preSalesOwner === e.name).length,
          deliveryCount: 3,
          ticketCount: 6,
          onsiteDays: 10,
          contributionPoints: e.contributions.reduce((s, c) => s + c.points, 0),
          competencyComposite: 88,
        }),
      });
      const valuePool = roi.rows.filter((r) => r.quadrant === '高产低薪洼地');

      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: '业财人实时穿透 · 组织人效 ROI',
        highlights: [
          { label: '年化人力总包', value: `¥${roi.totalAnnualCostWan}万` },
          { label: '折算业务产出', value: `¥${roi.totalAttributedWan}万` },
          { label: '平均投入产出比', value: `${roi.avgRoiMultiple}x` },
        ],
        content: '已穿透核算在岗团队薪酬综合成本与 OA 业务实绩产出：',
        bullets: [
          `人效领航 TOP3：${roi.rows
            .slice(0, 3)
            .map((r) => `${r.name}（${r.track} · ${r.roiMultiple}x）`)
            .join('、')}。`,
          valuePool.length > 0
            ? `高产低薪价值洼地（建议优先激励保留）：${valuePool
                .map((r) => `${r.name}（产出 ¥${r.attributedOutputWan}万 / 成本 ¥${r.annualCostWan}万）`)
                .join('、')}。`
            : '各序列薪酬投入与产出结构整体均衡。',
        ],
        actions: [
          { label: '打开薪酬与人效 ROI', type: 'navigate', target: '/application/hr/compensation' },
          { label: '查看人才盘点九宫格', type: 'navigate', target: '/application/hr/talentReview' },
        ],
      };
    }
  }

  // 11. 精准检索当前智能体 + 全公司智能体自定义知识库 QA（支持跨助理命中行政人事等通用问答）
  const scoreEntry = (entry: AiKnowledgeEntry, sameAgentBonus: number) => {
    let score = 0;
    entry.keywords.forEach((kw) => {
      const k = kw.trim().toLowerCase();
      if (k && qLower.includes(k)) score += k.length >= 3 ? 6 : 4;
    });
    if (qLower.includes(entry.title.toLowerCase())) score += 10;
    const titleChars = entry.title.replace(/[，。、！？\s]/g, '');
    let overlap = 0;
    for (const ch of qLower) {
      if (ch.trim() && titleChars.toLowerCase().includes(ch)) overlap += 1;
    }
    if (overlap >= 3) score += overlap;
    return score > 0 ? score + sameAgentBonus : 0;
  };

  let bestMatch: { agent: AiAgentProfile; entry: AiKnowledgeEntry; score: number } | null = null;
  for (const ag of allAgents.filter((a) => a.enabled)) {
    const bonus = ag.id === agent.id ? 5 : 0;
    for (const entry of ag.knowledgeItems) {
      const sc = scoreEntry(entry, bonus);
      if (sc > 0 && (!bestMatch || sc > bestMatch.score)) {
        bestMatch = { agent: ag, entry, score: sc };
      }
    }
  }

  if (bestMatch && bestMatch.score >= 4) {
    const { entry, agent: matchedAgent } = bestMatch;
    const actions: AiReplyAction[] = [];
    if (entry.actionLabel && entry.actionType) {
      actions.push({
        label: entry.actionLabel,
        type: entry.actionType,
        target: entry.actionTarget,
      });
    }
    const knowledgeWidget: AiReplyWidget | undefined =
      entry.id === 'hr-salary'
        ? { type: 'salary_breakdown' }
        : entry.id === 'hr-probation'
        ? { type: 'probation_readiness' }
        : undefined;

    return {
      id,
      role: 'assistant',
      timestamp: nowTimeStr(),
      sourceTag:
        matchedAgent.id === agent.id
          ? `${entry.category} · 制度知识`
          : `${matchedAgent.name} · ${entry.category}`,
      highlights: entry.highlights,
      widget: knowledgeWidget,
      content: entry.answer,
      actions: actions.length > 0 ? actions : undefined,
    };
  }

  // 12. 检索企业「公告与知识库」文章
  if (includeArticles && ctx.articles.length > 0) {
    const matchedArticle = ctx.articles.find(
      (a) =>
        a.title.toLowerCase().includes(qLower) ||
        a.summary.toLowerCase().includes(qLower) ||
        qLower.split(/\s+/).some((tok) => tok.length >= 2 && (a.title.includes(tok) || a.content.includes(tok)))
    );
    if (matchedArticle) {
      return {
        id,
        role: 'assistant',
        timestamp: nowTimeStr(),
        sourceTag: `企业公告与知识库 · ${matchedArticle.category}`,
        highlights: [
          { label: '制度版本', value: matchedArticle.version },
          { label: '发布日期', value: matchedArticle.date },
        ],
        content: `为您检索到相关公司文档《${matchedArticle.title}》：\n${matchedArticle.summary}\n\n${matchedArticle.content.slice(0, 220)}${matchedArticle.content.length > 220 ? '...' : ''}`,
        actions: [
          { label: '前往公告与知识库阅读全文', type: 'navigate', target: '/application/synergy/application-list/lx_info_release' },
        ],
      };
    }
  }

  // 13. 智能兜底引导（不胡编乱造，直接给出该助理可解答的高频主题并引导管理员补充自定义知识库）
  return {
    id,
    role: 'assistant',
    timestamp: nowTimeStr(),
    sourceTag: `${agent.name} · ${agent.department}`,
    content:
      `暂未在「${agent.name}」的当前知识库中检索到与「${q}」完全匹配的制度条目。\n` +
      `您可以尝试直接点击下方的常用提问，或由管理员在「AI 智能体配置」中将贵司对应制度补充进知识库，保存后即可实时问答。`,
    bullets: agent.quickPrompts.slice(0, 4),
    actions: [
      { label: '补充企业自定义知识库', type: 'open_config' },
      { label: '查看公告与知识库', type: 'navigate', target: '/application/synergy/application-list/lx_info_release' },
    ],
  };
}
