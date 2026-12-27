package hrai

type highlightItem struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

type knowledgeItem struct {
	ID           string          `json:"id"`
	AgentID      string          `json:"agentId"`
	Category     string          `json:"category"`
	Title        string          `json:"title"`
	Keywords     []string        `json:"keywords"`
	Highlights   []highlightItem `json:"highlights,omitempty"`
	Answer       string          `json:"answer"`
	Content      string          `json:"content"`
	Visibility   string          `json:"visibility"`
	ActionLabel  string          `json:"actionLabel,omitempty"`
	ActionType   string          `json:"actionType,omitempty"`
	ActionTarget string          `json:"actionTarget,omitempty"`
	UpdatedAt    string          `json:"updatedAt"`
}

type agentResponse struct {
	ID             string          `json:"id"`
	Kind           string          `json:"kind"`
	Name           string          `json:"name"`
	DeptID         string          `json:"deptId"`
	Department     string          `json:"department"`
	Tagline        string          `json:"tagline"`
	Icon           string          `json:"icon"`
	Accent         string          `json:"accent"`
	Enabled        bool            `json:"enabled"`
	BuiltIn        bool            `json:"builtIn"`
	Prompt         string          `json:"prompt"`
	SystemPrompt   string          `json:"systemPrompt"`
	WelcomeMessage string          `json:"welcomeMessage"`
	QuickPrompts   []string        `json:"quickPrompts"`
	KnowledgeItems []knowledgeItem `json:"knowledgeItems"`
	APIKey         string          `json:"apiKey"`
}

type builtInAgentMeta struct {
	Order          int
	ID             string
	Kind           string
	Name           string
	Department     string
	Tagline        string
	Icon           string
	Accent         string
	SystemPrompt   string
	WelcomeMessage string
	QuickPrompts   []string
	KnowledgeItems []knowledgeItem
}

var builtInAgentsCatalog = map[string]builtInAgentMeta{
	"agent-personal": {
		Order:          1,
		ID:             "agent-personal",
		Kind:           "personal",
		Name:           "我的个人助理",
		Department:     "个人专属",
		Tagline:        "汇总今日待办、重点商机、目标缺口与日报草稿",
		Icon:           "Sparkles",
		Accent:         "brand",
		SystemPrompt:   "你是当前登录员工的个人工作助理，结合其权限范围内的待办审批、客户与跟单项目，输出简洁可执行的日常工作建议。",
		WelcomeMessage: "已同步您的实时待办、商机进度与日报数据。可直接让我汇总今日重点、生成日报草稿或盘点业绩缺口。",
		QuickPrompts: []string{
			"我今天有哪些待办审批和重点跟进项目？",
			"帮我整理今天的日报草稿",
			"我的业绩目标达成怎么样？还差多少？",
			"哪些项目停留超期需要提前预警？",
		},
		KnowledgeItems: []knowledgeItem{
			{
				ID:           "personal-daily-guide",
				AgentID:      "agent-personal",
				Category:     "工作台指引",
				Title:        "个人工作台日常高频指令与审批提醒",
				Keywords:     []string{"个人助理", "待办", "日报草稿", "业绩目标", "工作台"},
				Answer:       "个人助理可按当前登录账号权限实时汇总：\n1. 今日待办审批清单与重点跟进商机。\n2. 一键生成当日工作日报草稿并写入工作日报总览。\n3. 实时核算本人年度目标达成率、管道覆盖与阶段滞留预警。",
				Content:      "个人助理可按当前登录账号权限实时汇总：\n1. 今日待办审批清单与重点跟进商机。\n2. 一键生成当日工作日报草稿并写入工作日报总览。\n3. 实时核算本人年度目标达成率、管道覆盖与阶段滞留预警。",
				Visibility:   "public",
				ActionLabel:  "前往工作日报总览",
				ActionType:   "navigate",
				ActionTarget: "/application/synergy/workReportDashboard",
				UpdatedAt:    "2026-12-26",
			},
		},
	},
	"agent-hr-admin": {
		Order:          2,
		ID:             "agent-hr-admin",
		Kind:           "department",
		Name:           "行政人事智能体",
		Department:     "人力与行政部",
		Tagline:        "原厂资质巡检、骨干保留与调薪参考、招聘画像盘点、薪酬转正制度",
		Icon:           "UserCheck",
		Accent:         "emerald",
		SystemPrompt:   "你是公司行政人事智能体，准确解答薪酬结构、试用期转正与考勤报销制度，并严格遵守个人隐私与薪酬权限保护规范。",
		WelcomeMessage: "行政人事智能体已就绪。您可以咨询薪酬构成与发薪日、试用期转正条件、考勤报销流程或原厂认证效期巡检。",
		QuickPrompts: []string{
			"盘点一下哪些原厂认证快到期了、哪些骨干需重点保留？",
			"目前在途招聘候选人的画像契合度怎么样？",
			"我的薪酬是怎么构成的？每月几号发薪？",
			"我如何转正？转正需要哪几个条件？",
		},
		KnowledgeItems: []knowledgeItem{
			{
				ID:       "hr-salary",
				AgentID:  "agent-hr-admin",
				Category: "薪酬福利",
				Title:    "员工薪酬构成与发放说明",
				Keywords: []string{"薪酬", "构成", "结构", "发薪", "几号发", "五险一金", "年终奖", "补贴"},
				Highlights: []highlightItem{
					{Label: "发薪日期", Value: "每月 10 日 · 遇节提前"},
					{Label: "固定 + 浮动", Value: "基本薪资 + 绩效提成"},
					{Label: "五险一金", Value: "入职当月全额缴纳"},
				},
				Answer:       "公司薪酬由「固定薪酬 + 浮动绩效/提成 + 补贴福利 + 年度激励」四部分组成：\n1. 基本工资：按入职 Offer 核定职级薪档发放；试用期一般为转正薪资的 80%–100%。\n2. 岗位绩效 / 业务提成：职能与交付岗位按月/季度 KPI 核发；销售岗位按签约与回款实绩核算。\n3. 常规补贴：餐补按出勤工作日计发，含通讯补贴与外勤差旅补贴。\n4. 五险一金与年终激励：入职当月依法全额缴纳，年度结合经营达成与个人绩效发放年终奖。",
				Content:      "公司薪酬由「固定薪酬 + 浮动绩效/提成 + 补贴福利 + 年度激励」四部分组成：\n1. 基本工资：按入职 Offer 核定职级薪档发放；试用期一般为转正薪资的 80%–100%。\n2. 岗位绩效 / 业务提成：职能与交付岗位按月/季度 KPI 核发；销售岗位按签约与回款实绩核算。\n3. 常规补贴：餐补按出勤工作日计发，含通讯补贴与外勤差旅补贴。\n4. 五险一金与年终激励：入职当月依法全额缴纳，年度结合经营达成与个人绩效发放年终奖。",
				Visibility:   "public",
				ActionLabel:  "查看公司制度公告",
				ActionType:   "navigate",
				ActionTarget: "/application/synergy/application-list/lx_info_release",
				UpdatedAt:    "2026-12-26",
			},
			{
				ID:       "hr-probation",
				AgentID:  "agent-hr-admin",
				Category: "入转调离",
				Title:    "新员工试用期转正条件与办理流程",
				Keywords: []string{"转正", "试用期", "转正条件", "如何转正", "怎么转正", "提前转正", "述职"},
				Highlights: []highlightItem{
					{Label: "试用周期", Value: "常规 3 个月 · 核心 6 个月"},
					{Label: "发起时点", Value: "到期前 15 个工作日"},
					{Label: "转正门槛", Value: "满足 4 项硬性条件"},
				},
				Answer:      "新员工办理转正需满足以下 4 个核心条件，并按 4 步完成线上审批：\n【转正必备 4 项条件】\n1. 文化与制度通关：完成入职培训与保密测验 ≥ 80 分。\n2. 试用期业务达标：完成《试用期目标任务书》核定指标。\n3. 考勤与日报合规：试用期内无旷工，工作日报按时提交率 ≥ 90%。\n4. 导师与主管评估通过：直属主管与部门负责人评定达到胜任（B 级及以上）。\n【线上转正 4 步流程】\n① 到期前 15 天提交《试用期转正申请》 → ② 部门内部转正述职 → ③ 直属主管 → 部门负责人 → HRBP 线上会签 → ④ 审批通过后次月起按正式薪资福利执行。",
				Content:     "新员工办理转正需满足以下 4 个核心条件，并按 4 步完成线上审批：\n【转正必备 4 项条件】\n1. 文化与制度通关：完成入职培训与保密测验 ≥ 80 分。\n2. 试用期业务达标：完成《试用期目标任务书》核定指标。\n3. 考勤与日报合规：试用期内无旷工，工作日报按时提交率 ≥ 90%。\n4. 导师与主管评估通过：直属主管与部门负责人评定达到胜任（B 级及以上）。\n【线上转正 4 步流程】\n① 到期前 15 天提交《试用期转正申请》 → ② 部门内部转正述职 → ③ 直属主管 → 部门负责人 → HRBP 线上会签 → ④ 审批通过后次月起按正式薪资福利执行。",
				Visibility:  "public",
				ActionLabel: "一键发起试用期转正申请",
				ActionType:  "start_hr_conversion",
				UpdatedAt:   "2026-12-26",
			},
			{
				ID:       "hr-onboarding",
				AgentID:  "agent-hr-admin",
				Category: "新员工指南",
				Title:    "新员工入职前 30 天通关清单",
				Keywords: []string{"新来", "新员工", "新人", "入职", "30天", "导师", "账号"},
				Highlights: []highlightItem{
					{Label: "第 1 周", Value: "账号开通 · 导师结对"},
					{Label: "第 2 周", Value: "熟悉客户流程与日报"},
					{Label: "第 3–4 周", Value: "对齐目标 · 启动首战"},
				},
				Answer:       "建议新员工按以下 30 天节奏快速融入：\n1. 第 1–3 天：开通 OA、企业微信与企业邮箱；领取电脑并签署保密协议；确认社保公积金及工资卡信息。\n2. 第 1–2 周：在「公告与知识库」学习制度；每日下班前在「工作日报总览」提交当日记录。\n3. 第 3–4 周：与直属主管签署《试用期目标任务书》，明确转正考核指标并按周复盘。",
				Content:      "建议新员工按以下 30 天节奏快速融入：\n1. 第 1–3 天：开通 OA、企业微信与企业邮箱；领取电脑并签署保密协议；确认社保公积金及工资卡信息。\n2. 第 1–2 周：在「公告与知识库」学习制度；每日下班前在「工作日报总览」提交当日记录。\n3. 第 3–4 周：与直属主管签署《试用期目标任务书》，明确转正考核指标并按周复盘。",
				Visibility:   "public",
				ActionLabel:  "前往工作日报总览",
				ActionType:   "navigate",
				ActionTarget: "/application/synergy/workReportDashboard",
				UpdatedAt:    "2026-12-26",
			},
			{
				ID:       "hr-leave-expense",
				AgentID:  "agent-hr-admin",
				Category: "考勤报销",
				Title:    "请假考勤、出差与费用报销规范",
				Keywords: []string{"请假", "年假", "病假", "考勤", "打卡", "加班", "调休", "报销", "差旅", "发票"},
				Highlights: []highlightItem{
					{Label: "考勤时段", Value: "09:00–18:00 · 弹性 15 分"},
					{Label: "报销时效", Value: "30 天内凭电子票报销"},
					{Label: "审批链路", Value: "主管 → 财务 → 出纳"},
				},
				Answer:       "日常考勤休假与费用报销标准：\n1. 请假规则：事假/调休 1 天内直属主管审批，2 天及以上加签部门负责人；病假附二级以上医院证明；满 1 年享 5 天带薪年假。\n2. 差旅与招待报销：在「费用报销」关联客户/项目并上传电子发票；超标费用事前走特批。\n3. 打款周期：每周三前完成财务终审的报销单，当周五统一打款。",
				Content:      "日常考勤休假与费用报销标准：\n1. 请假规则：事假/调休 1 天内直属主管审批，2 天及以上加签部门负责人；病假附二级以上医院证明；满 1 年享 5 天带薪年假。\n2. 差旅与招待报销：在「费用报销」关联客户/项目并上传电子发票；超标费用事前走特批。\n3. 打款周期：每周三前完成财务终审的报销单，当周五统一打款。",
				Visibility:   "public",
				ActionLabel:  "前往费用报销",
				ActionType:   "navigate",
				ActionTarget: "/application/synergy/application-list/lx_expense_account",
				UpdatedAt:    "2026-12-26",
			},
			{
				ID:       "hr-seal",
				AgentID:  "agent-hr-admin",
				Category: "行政事务",
				Title:    "合同用印、公章借用与固定资产申领",
				Keywords: []string{"用印", "盖章", "公章", "合同章", "办公用品", "电脑", "领用", "行政"},
				Highlights: []highlightItem{
					{Label: "用印前提", Value: "合同须先通过商务与法务终审"},
					{Label: "审批时效", Value: "常规用印 4 个工作小时内办结"},
				},
				Answer:       "行政用印与资产办理指引：\n1. 合同用印：销售合同通过价格审批与合同会签后，可生成标准电子章或加盖合同专用章。\n2. 公章与证照：在「流程中心 → 发起流程」提交用印申请，注明用途、份数与归还时间。\n3. 办公设备：新设备申领或更换联系行政 IT 提交领用单。",
				Content:      "行政用印与资产办理指引：\n1. 合同用印：销售合同通过价格审批与合同会签后，可生成标准电子章或加盖合同专用章。\n2. 公章与证照：在「流程中心 → 发起流程」提交用印申请，注明用途、份数与归还时间。\n3. 办公设备：新设备申领或更换联系行政 IT 提交领用单。",
				Visibility:   "public",
				ActionLabel:  "前往发起流程",
				ActionType:   "navigate",
				ActionTarget: "/workflow-center/start-workflow",
				UpdatedAt:    "2026-12-26",
			},
		},
	},
	"agent-sales": {
		Order:          3,
		ID:             "agent-sales",
		Kind:           "department",
		Name:           "销售部数字助理",
		Department:     "销售管理部",
		Tagline:        "查客户归属防撞单、诊断商机滞留、解读赢单方法论",
		Icon:           "TrendingUp",
		Accent:         "indigo",
		SystemPrompt:   "你是销售部数字助理，熟悉销售方法论、客户归属查重与交接规范，可协助排查商机滞留与推进计划。",
		WelcomeMessage: "销售部数字助理已就绪。您可以直接问我客户查重归属规范、滞留超期项目诊断或当前销售推进方法论。",
		QuickPrompts: []string{
			"哪些项目停留超期需要开分析会？",
			"客户查重与归属划转怎么申请？",
			"当前公司销售推进 7 步法和赢单分析怎么用？",
			"离职员工名下客户怎么交接？",
		},
		KnowledgeItems: []knowledgeItem{
			{
				ID:       "sales-claim",
				AgentID:  "agent-sales",
				Category: "客户规范",
				Title:    "客户查重、归属申请与离职交接指引",
				Keywords: []string{"撞单", "归属", "申请", "交接", "离职", "客户档案", "转移", "划转"},
				Highlights: []highlightItem{
					{Label: "公开查重", Value: "全司可查归属与状态"},
					{Label: "划转审批", Value: "一键提交主管审批"},
					{Label: "离职交接", Value: "按负责人整批移交"},
				},
				Answer:       "客户查重与归属流转操作指引：\n1. 查归属防撞单：进入「客户档案」，输入公司名称即可查看归属部门与最近跟进状态。\n2. 申请划转：具备关键人关系或原负责人超 30 天未跟进时，点击「申请归属」提交主管线上审批。\n3. 离职/调岗交接：进入「客户交接」按原负责人一键全选并移交名下客户及在跟项目。",
				Content:      "客户查重与归属流转操作指引：\n1. 查归属防撞单：进入「客户档案」，输入公司名称即可查看归属部门与最近跟进状态。\n2. 申请划转：具备关键人关系或原负责人超 30 天未跟进时，点击「申请归属」提交主管线上审批。\n3. 离职/调岗交接：进入「客户交接」按原负责人一键全选并移交名下客户及在跟项目。",
				Visibility:   "public",
				ActionLabel:  "前往客户档案",
				ActionType:   "navigate",
				ActionTarget: "/application/basics/clientArchive",
				UpdatedAt:    "2026-12-26",
			},
		},
	},
	"agent-presales": {
		Order:          4,
		ID:             "agent-presales",
		Kind:           "department",
		Name:           "技术售前助理",
		Department:     "技术售前与解决方案部",
		Tagline:        "POC 三会标准、方案输出要点与原厂品牌选型参考",
		Icon:           "Compass",
		Accent:         "cyan",
		SystemPrompt:   "你是技术售前部门助理，协助售前工程师把控价值 POC 三会、技术壁垒构建与原厂配置方案输出。",
		WelcomeMessage: "售前数字助理已就绪。可查询处于方案评估阶段的项目、POC 签字要求或主流原厂产品选型建议。",
		QuickPrompts: []string{
			"当前有哪些项目处于方案评估 / POC 阶段？",
			"价值 POC 三会与客户签字报告有什么要求？",
			"方案评估阶段怎么提高技术认可度？",
		},
		KnowledgeItems: []knowledgeItem{
			{
				ID:       "pre-poc",
				AgentID:  "agent-presales",
				Category: "POC 规范",
				Title:    "价值 POC 三会与客户签字规范",
				Keywords: []string{"POC", "poc", "测试", "方案", "三会", "签字", "技术认可"},
				Highlights: []highlightItem{
					{Label: "POC 三会", Value: "启动会 → 中期评审 → 价值汇报"},
					{Label: "准出要求", Value: "客户签字确认的 POC 测试报告"},
				},
				Answer:       "重点项目在「2-1 价值认可（方案评估）」阶段需落实价值 POC 闭环：\n1. POC 启动会：与客户技术负责人对齐测试用例与成功标准。\n2. POC 中期评审：及时关闭性能或兼容性疑问。\n3. 价值汇报与签字：向技术及业务决策人汇报测试成效，取得客户签字确认的 POC 报告并归档。",
				Content:      "重点项目在「2-1 价值认可（方案评估）」阶段需落实价值 POC 闭环：\n1. POC 启动会：与客户技术负责人对齐测试用例与成功标准。\n2. POC 中期评审：及时关闭性能或兼容性疑问。\n3. 价值汇报与签字：向技术及业务决策人汇报测试成效，取得客户签字确认的 POC 报告并归档。",
				Visibility:   "public",
				ActionLabel:  "前往项目管理查看 POC",
				ActionType:   "navigate",
				ActionTarget: "/application/sales/projectManage",
				UpdatedAt:    "2026-12-26",
			},
		},
	},
	"agent-commerce": {
		Order:          5,
		ID:             "agent-commerce",
		Kind:           "department",
		Name:           "商务与财务助理",
		Department:     "商务与财务部",
		Tagline:        "18% 毛利红线、特价审批、销售合同履约与回款开票",
		Icon:           "BriefcaseBusiness",
		Accent:         "amber",
		SystemPrompt:   "你是商务与财务数字助理，协助查询价格审批规则、合同回款进度与开票政策。",
		WelcomeMessage: "商务与财务助理已就绪。可随时查询在途价格审批、定价风控政策、待回款合同或开票流程。",
		QuickPrompts: []string{
			"公司价格审批与标准回款条款要求是什么？",
			"目前有哪些待处理的价格审批单？",
			"销售合同的回款和开票进度如何？",
		},
		KnowledgeItems: []knowledgeItem{
			{
				ID:       "com-margin",
				AgentID:  "agent-commerce",
				Category: "定价风控",
				Title:    "价格审批与 18% 毛利红线规则",
				Keywords: []string{"特价", "价格审批", "折扣", "报价", "账期", "回款条款"},
				Highlights: []highlightItem{
					{Label: "定价红线", Value: "常规项目须满足公司标准毛利线"},
					{Label: "推荐回款条款", Value: "3-6-1 分期或全款发货"},
				},
				Answer:       "商务定价与签约规则：\n1. 标准定价要求：常规项目低于公司标准毛利线时，须提前发起《项目价格审批》完成评审。\n2. 账期把控：优先争取 30% 预付 + 60% 到货初验 + 10% 终验质保金，超长账期须商务主管复核。\n3. 合同闭环：价格审批通过后进入合同签约与采购开票履约。",
				Content:      "商务定价与签约规则：\n1. 标准定价要求：常规项目低于公司标准毛利线时，须提前发起《项目价格审批》完成评审。\n2. 账期把控：优先争取 30% 预付 + 60% 到货初验 + 10% 终验质保金，超长账期须商务主管复核。\n3. 合同闭环：价格审批通过后进入合同签约与采购开票履约。",
				Visibility:   "public",
				ActionLabel:  "前往价格审批",
				ActionType:   "navigate",
				ActionTarget: "/application/sales/priceApprovalAnalysis",
				UpdatedAt:    "2026-12-26",
			},
		},
	},
	"agent-delivery": {
		Order:          6,
		ID:             "agent-delivery",
		Kind:           "department",
		Name:           "交付与技服助理",
		Department:     "交付工程与售后服务中心",
		Tagline:        "PMP 交付节点、客户临期过保资产预警与 MSP/400 工单",
		Icon:           "PackageCheck",
		Accent:         "cyan",
		SystemPrompt:   "你是交付与技术服务助理，聚焦 PMP 交付 KCP 节点把关、客户资产维保到期预警与售后工单排查。",
		WelcomeMessage: "交付与技服助理已就绪。可以帮您快速排查临期/过保客户资产、在途交付单进度或三方交接标准。",
		QuickPrompts: []string{
			"哪些客户设备即将过保或已过保？",
			"大项目三方交接和交付 KCP1–KCP4 有哪些要求？",
			"目前在途交付项目进展如何？",
		},
		KnowledgeItems: []knowledgeItem{
			{
				ID:       "del-kcp",
				AgentID:  "agent-delivery",
				Category: "交付规范",
				Title:    "三方交接与交付 KCP1–KCP4 质量把关",
				Keywords: []string{"交付", "PMP", "KCP", "交接", "三方", "验收", "上线"},
				Highlights: []highlightItem{
					{Label: "转交付准入", Value: "销售 + 售前 + 交付三方交接签认"},
					{Label: "四大质量关", Value: "KCP1 启动 / KCP2 HLD / KCP3 自检 / KCP4 终验"},
				},
				Answer:       "重点项目签约转交付遵循「三方交接 + 四大 KCP 节点」标准：\n1. 签约前三方交接：明确客户目标、方案实施边界与 POC 结论。\n2. KCP1 立项启动：项目定级并召开内外部启动会。\n3. KCP2 HLD 方案评审：冻结实施方案与验收标准。\n4. KCP3 上线成效自检 & KCP4 终验移交：平稳运行后输出成效报告，完成终验签字并移交运维。",
				Content:      "重点项目签约转交付遵循「三方交接 + 四大 KCP 节点」标准：\n1. 签约前三方交接：明确客户目标、方案实施边界与 POC 结论。\n2. KCP1 立项启动：项目定级并召开内外部启动会。\n3. KCP2 HLD 方案评审：冻结实施方案与验收标准。\n4. KCP3 上线成效自检 & KCP4 终验移交：平稳运行后输出成效报告，完成终验签字并移交运维。",
				Visibility:   "public",
				ActionLabel:  "前往项目交付",
				ActionType:   "navigate",
				ActionTarget: "/application/consign/projectDeliveryOverview",
				UpdatedAt:    "2026-12-26",
			},
		},
	},
}
