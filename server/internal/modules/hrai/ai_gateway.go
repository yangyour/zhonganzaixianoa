package hrai

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const maskedKey = "sk-****"

var (
	secretPattern  = regexp.MustCompile(`(?i)\bsk-[a-z0-9_.*-]+|(?:api[_ -]?key|appsecret|clientsecret|bearer)["' :=]+[^\s"'，。;]+`)
	maskedKeyRegex = regexp.MustCompile(`^sk-\*{4,}$`)
)

func isMaskedInput(s string) bool {
	t := strings.TrimSpace(s)
	return t == maskedKey || maskedKeyRegex.MatchString(t)
}

func redact(s string) string {
	s = secretPattern.ReplaceAllString(s, maskedKey)
	if key := os.Getenv("EMBEDDING_API_KEY"); key != "" {
		s = strings.ReplaceAll(s, key, maskedKey)
	}
	return s
}

func resolveAESKey(fallbackSecret string) ([]byte, error) {
	if envKey := strings.TrimSpace(os.Getenv("AI_KEY_ENCRYPTION_KEY")); envKey != "" {
		raw, err := base64.StdEncoding.DecodeString(envKey)
		if err != nil || len(raw) != 32 {
			return nil, errors.New("key storage not configured")
		}
		return raw, nil
	}
	material := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if material == "" {
		material = strings.TrimSpace(fallbackSecret)
	}
	if material == "" {
		return nil, errors.New("key storage not configured")
	}
	digest := sha256.Sum256([]byte("zhonganoa/ai-key/v1\x00" + material))
	return digest[:], nil
}

// Credentials never enter the prompt, model response, or ledger.
func sealKey(key string) (string, error) {
	return sealKeyWithFallback(key, "")
}

func sealKeyWithFallback(key, fallbackSecret string) (string, error) {
	raw, err := resolveAESKey(fallbackSecret)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return "", err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(aead.Seal(nonce, nonce, []byte(key), nil)), nil
}

func (m module) sealSecret(key string) (string, error) {
	fallback := ""
	if m.Cfg != nil {
		fallback = m.Cfg.JWTSecret
	}
	return sealKeyWithFallback(key, fallback)
}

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

func ensureAISchema(db *gorm.DB) {
	if db == nil {
		return
	}
	if !db.Migrator().HasTable("ai_llm_configs") {
		_ = db.Exec(`CREATE TABLE IF NOT EXISTS ai_llm_configs (
			id text PRIMARY KEY,
			mode text NOT NULL DEFAULT 'local_rag',
			provider_name text NOT NULL DEFAULT '企业内置知识库与实时数据引擎',
			endpoint_url text NOT NULL DEFAULT '',
			model_name text NOT NULL DEFAULT 'deepseek-chat',
			api_key_enc text NOT NULL DEFAULT '',
			allow_private_network boolean NOT NULL DEFAULT false,
 include_company_articles boolean NOT NULL DEFAULT true,
			include_live_business_data boolean NOT NULL DEFAULT true,
			updated_at text NOT NULL DEFAULT ''
		)`).Error
	}
	if !db.Migrator().HasColumn("ai_llm_configs", "allow_private_network") {
		_ = db.Exec("ALTER TABLE ai_llm_configs ADD COLUMN allow_private_network boolean NOT NULL DEFAULT false").Error
	}
	if db.Migrator().HasTable("ai_agent_profiles") {
		agentCols := []struct{ name, def string }{
			{"kind", "''"},
			{"department", "''"},
			{"tagline", "''"},
			{"icon", "''"},
			{"accent", "''"},
			{"welcome_message", "''"},
			{"quick_prompts_json", "'[]'"},
			{"deleted_default_kbs_json", "'[]'"},
		}
		for _, col := range agentCols {
			if !db.Migrator().HasColumn("ai_agent_profiles", col.name) {
				_ = db.Exec(fmt.Sprintf("ALTER TABLE ai_agent_profiles ADD COLUMN %s text NOT NULL DEFAULT %s", col.name, col.def)).Error
			}
		}
	}
	if db.Migrator().HasTable("ai_knowledge_entries") {
		kbCols := []struct{ name, def string }{
			{"category", "'制度问答'"},
			{"keywords_json", "'[]'"},
			{"updated_at", "''"},
		}
		for _, col := range kbCols {
			if !db.Migrator().HasColumn("ai_knowledge_entries", col.name) {
				_ = db.Exec(fmt.Sprintf("ALTER TABLE ai_knowledge_entries ADD COLUMN %s text NOT NULL DEFAULT %s", col.name, col.def)).Error
			}
		}
	}
}

func agentScope(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("ai_agent_profiles")
	if !u.IsAdmin {
		q = q.Where("enabled = ? AND (dept_id='' OR dept_id=?)", true, u.DeptID)
	}
	return q
}

type agentDBRow struct {
	ID                    string
	Name                  string
	DeptID                string
	Prompt                string
	Enabled               bool
	APIKey                string
	Kind                  string
	Department            string
	Tagline               string
	Icon                  string
	Accent                string
	WelcomeMessage        string
	QuickPromptsJSON      string
	DeletedDefaultKBsJSON string `gorm:"column:deleted_default_kbs_json"`
}

type knowledgeDBRow struct {
	ID           string
	AgentID      string
	Title        string
	Content      string
	Visibility   string
	Category     string
	KeywordsJSON string
	UpdatedAt    string
	CreatedAt    string
}

func parseStringSlice(raw string) []string {
	var out []string
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	if out == nil {
		return []string{}
	}
	return out
}

func buildAgentResponse(row agentDBRow, dbKBs []knowledgeItem, isAdmin bool, defaults map[string]bool) agentResponse {
	meta, isBuiltIn := builtInAgentsCatalog[row.ID]

	kind := strings.TrimSpace(row.Kind)
	if kind == "" {
		if isBuiltIn {
			kind = meta.Kind
		} else if row.ID == "agent-personal" {
			kind = "personal"
		} else {
			kind = "department"
		}
	}
	department := strings.TrimSpace(row.Department)
	if department == "" {
		if isBuiltIn {
			department = meta.Department
		} else if kind == "personal" {
			department = "个人专属"
		} else {
			department = "综合业务部门"
		}
	}
	tagline := strings.TrimSpace(row.Tagline)
	if tagline == "" {
		if isBuiltIn {
			tagline = meta.Tagline
		} else {
			tagline = "解答本部门制度规范与日常业务流程"
		}
	}
	icon := strings.TrimSpace(row.Icon)
	if icon == "" {
		if isBuiltIn {
			icon = meta.Icon
		} else {
			icon = "Bot"
		}
	}
	accent := strings.TrimSpace(row.Accent)
	if accent == "" {
		if isBuiltIn {
			accent = meta.Accent
		} else {
			accent = "brand"
		}
	}
	prompt := strings.TrimSpace(row.Prompt)
	if prompt == "" && isBuiltIn {
		prompt = meta.SystemPrompt
	}
	prompt = redact(prompt)
	if !isAdmin {
		prompt = ""
	}
	welcome := strings.TrimSpace(row.WelcomeMessage)
	if welcome == "" {
		if isBuiltIn {
			welcome = meta.WelcomeMessage
		} else {
			welcome = "您好，我可以为您解答本部门常用流程与管理规范。"
		}
	}
	quickPrompts := parseStringSlice(row.QuickPromptsJSON)
	if len(quickPrompts) == 0 && isBuiltIn && len(meta.QuickPrompts) > 0 {
		quickPrompts = append([]string{}, meta.QuickPrompts...)
	}
	if len(quickPrompts) == 0 {
		quickPrompts = []string{"本部门日常审批流程怎么走？", "有哪些常见业务规范需要注意？"}
	}

	items := make([]knowledgeItem, 0, len(dbKBs)+len(meta.KnowledgeItems))
	items = append(items, dbKBs...)
	if isBuiltIn {
		for _, defKB := range meta.KnowledgeItems {
			if !defaults[defKB.ID] {
				continue
			}
			cp := defKB
			cp.Keywords = append([]string{}, defKB.Keywords...)
			if len(defKB.Highlights) > 0 {
				cp.Highlights = append([]highlightItem{}, defKB.Highlights...)
			}
			items = append(items, cp)
		}
	}

	return agentResponse{
		ID:             row.ID,
		Kind:           kind,
		Name:           redact(row.Name),
		DeptID:         row.DeptID,
		Department:     redact(department),
		Tagline:        redact(tagline),
		Icon:           icon,
		Accent:         accent,
		Enabled:        row.Enabled,
		BuiltIn:        isBuiltIn,
		Prompt:         prompt,
		SystemPrompt:   prompt,
		WelcomeMessage: redact(welcome),
		QuickPrompts:   quickPrompts,
		KnowledgeItems: items,
		APIKey:         row.APIKey,
	}
}

func (m module) loadAgentRows(db *gorm.DB, u *shared.AuthUser) ([]agentDBRow, error) {
	hasExtended := db.Migrator().HasColumn("ai_agent_profiles", "welcome_message")
	selectCols := "id,name,dept_id,prompt,enabled,CASE WHEN api_key_enc<>'' THEN 'sk-****' ELSE '' END AS api_key"
	if hasExtended {
		selectCols += ",kind,department,tagline,icon,accent,welcome_message,quick_prompts_json,deleted_default_kbs_json"
	}
	var rows []agentDBRow
	err := agentScope(db, u).Select(selectCols).Order("id").Find(&rows).Error
	return rows, err
}

func (m module) loadKnowledgeByAgent(db *gorm.DB, u *shared.AuthUser, agentID string) (map[string][]knowledgeItem, error) {
	byAgent := map[string][]knowledgeItem{}
	if !db.Migrator().HasTable("ai_knowledge_entries") {
		return byAgent, nil
	}
	hasExt := db.Migrator().HasColumn("ai_knowledge_entries", "category")
	selectCols := "id,agent_id,title,content,visibility"
	if hasExt {
		selectCols += ",category,keywords_json,updated_at"
	}
	var rows []knowledgeDBRow
	q := knowledgeScope(db, u, agentID).Select(selectCols).Order("created_at DESC,id")
	if err := q.Find(&rows).Error; err != nil {
		return nil, err
	}
	today := time.Now().Format("2006-01-02")
	for _, r := range rows {
		title := redact(r.Title)
		content := redact(r.Content)
		if !u.IsAdmin && restrictedReason(db, u, title+" "+content) != "" {
			continue
		}
		cat := redact(strings.TrimSpace(r.Category))
		if cat == "" {
			cat = "制度问答"
		}
		kws := parseStringSlice(r.KeywordsJSON)
		for i := range kws {
			kws[i] = redact(kws[i])
		}
		if !u.IsAdmin && restrictedReason(db, u, cat+" "+strings.Join(kws, " ")) != "" {
			continue
		}
		upd := strings.TrimSpace(r.UpdatedAt)
		if upd == "" {
			upd = today
		}
		item := knowledgeItem{
			ID:         r.ID,
			AgentID:    r.AgentID,
			Category:   cat,
			Title:      title,
			Keywords:   kws,
			Answer:     content,
			Content:    content,
			Visibility: r.Visibility,
			UpdatedAt:  upd,
		}
		byAgent[r.AgentID] = append(byAgent[r.AgentID], item)
	}
	return byAgent, nil
}

func (m module) agents(c *gin.Context) {
	u := shared.CurrentUser(c)
	db := m.db(c)
	ensureAISchema(db)

	rows, err := m.loadAgentRows(db, u)
	if err != nil {
		result(c, nil, err)
		return
	}
	kbByAgent, err := m.loadKnowledgeByAgent(db, u, "")
	if err != nil {
		result(c, nil, err)
		return
	}

	defaults := defaultsForRows(db, rows)
	out := make([]agentResponse, 0, len(rows))
	for _, row := range rows {
		out = append(out, buildAgentResponse(row, kbByAgent[row.ID], u.IsAdmin, defaults))
	}
	sort.SliceStable(out, func(i, j int) bool {
		mi, oki := builtInAgentsCatalog[out[i].ID]
		mj, okj := builtInAgentsCatalog[out[j].ID]
		if oki && okj {
			return mi.Order < mj.Order
		}
		if oki != okj {
			return oki
		}
		return out[i].ID < out[j].ID
	})
	result(c, out, nil)
}

func (m module) saveAgent(c *gin.Context) {
	var in struct {
		ID             string   `json:"id"`
		Kind           string   `json:"kind"`
		Name           string   `json:"name"`
		DeptID         *string  `json:"deptId"`
		Department     string   `json:"department"`
		Tagline        string   `json:"tagline"`
		Icon           string   `json:"icon"`
		Accent         string   `json:"accent"`
		Prompt         *string  `json:"prompt"`
		SystemPrompt   *string  `json:"systemPrompt"`
		WelcomeMessage string   `json:"welcomeMessage"`
		QuickPrompts   []string `json:"quickPrompts"`
		Enabled        *bool    `json:"enabled"`
		APIKey         string   `json:"apiKey"`
	}
	if c.ShouldBindJSON(&in) != nil || (strings.TrimSpace(in.Name) == "" && (c.Request.Method == http.MethodPost || in.DeptID == nil && in.Prompt == nil && in.SystemPrompt == nil)) {
		response.BadRequest(c, "请填写智能体名称")
		return
	}
	if id := c.Param("id"); id != "" {
		in.ID = id
	}
	prompt := ""
	if in.SystemPrompt != nil {
		prompt = strings.TrimSpace(*in.SystemPrompt)
	}
	if prompt == "" && in.Prompt != nil {
		prompt = strings.TrimSpace(*in.Prompt)
	}
	rawKey := strings.TrimSpace(in.APIKey)
	hasPlainKey := rawKey != "" && !isMaskedInput(rawKey)
	if hasPlainKey {
		in.Name = strings.ReplaceAll(in.Name, rawKey, maskedKey)
		prompt = strings.ReplaceAll(prompt, rawKey, maskedKey)
		for _, v := range []*string{&in.Kind, &in.Department, &in.Tagline, &in.Icon, &in.Accent, &in.WelcomeMessage} {
			*v = strings.ReplaceAll(*v, rawKey, maskedKey)
		}
		for i := range in.QuickPrompts {
			in.QuickPrompts[i] = strings.ReplaceAll(in.QuickPrompts[i], rawKey, maskedKey)
		}
		if strings.Contains(in.ID, rawKey) || (in.DeptID != nil && strings.Contains(*in.DeptID, rawKey)) {
			response.BadRequest(c, "请检查部门")
			return
		}
	}

	db := m.db(c)
	ensureAISchema(db)

	fields := map[string]any{}
	if name := strings.TrimSpace(in.Name); name != "" {
		fields["name"] = redact(name)
	}
	if in.Prompt != nil || in.SystemPrompt != nil {
		fields["prompt"] = redact(prompt)
	}
	// 未提供部门或启停状态时保留原限制；显式空字符串才表示解除部门限定。
	if in.DeptID != nil {
		fields["dept_id"] = strings.TrimSpace(*in.DeptID)
	}
	if in.Enabled != nil {
		fields["enabled"] = *in.Enabled
	}
	if db.Migrator().HasColumn("ai_agent_profiles", "welcome_message") {
		kind := strings.TrimSpace(in.Kind)
		if kind == "" {
			if in.ID == "agent-personal" {
				kind = "personal"
			} else {
				kind = "department"
			}
		}
		if c.Request.Method == http.MethodPost || in.Kind != "" {
			fields["kind"] = kind
		}
		if strings.TrimSpace(in.Department) != "" {
			fields["department"] = redact(strings.TrimSpace(in.Department))
		}
		if strings.TrimSpace(in.Tagline) != "" {
			fields["tagline"] = redact(strings.TrimSpace(in.Tagline))
		}
		if strings.TrimSpace(in.Icon) != "" {
			fields["icon"] = strings.TrimSpace(in.Icon)
		}
		if strings.TrimSpace(in.Accent) != "" {
			fields["accent"] = strings.TrimSpace(in.Accent)
		}
		if strings.TrimSpace(in.WelcomeMessage) != "" {
			fields["welcome_message"] = redact(strings.TrimSpace(in.WelcomeMessage))
		}
		if in.QuickPrompts != nil {
			clean := make([]string, 0, len(in.QuickPrompts))
			for _, p := range in.QuickPrompts {
				if s := redact(strings.TrimSpace(p)); s != "" {
					clean = append(clean, s)
				}
			}
			rawQP, _ := json.Marshal(clean)
			fields["quick_prompts_json"] = string(rawQP)
		}
	}

	if hasPlainKey {
		enc, err := m.sealSecret(rawKey)
		if err != nil {
			response.ServerError(c, "密钥保管服务未配置")
			return
		}
		fields["api_key_enc"] = enc
	}

	tbl := db.Table("ai_agent_profiles")
	var err error
	if c.Request.Method == http.MethodPost {
		targetID := strings.TrimSpace(in.ID)
		if targetID == "" || !strings.HasPrefix(targetID, "agent-") {
			targetID = "agent-" + uuid.NewString()
		} else {
			var exists int64
			_ = db.Table("ai_agent_profiles").Where("id=?", targetID).Count(&exists).Error
			if exists > 0 {
				targetID = "agent-" + uuid.NewString()
			}
		}
		in.ID = targetID
		fields["id"] = in.ID
		err = tbl.Create(&fields).Error
	} else {
		if in.ID == "" {
			response.BadRequest(c, "请选择智能体")
			return
		}
		err = changed(tbl.Where("id=?", in.ID).Updates(fields))
	}
	if err != nil {
		result(c, nil, err)
		return
	}

	u := shared.CurrentUser(c)
	rows, loadErr := m.loadAgentRows(db, u)
	if loadErr == nil {
		kbByAgent, _ := m.loadKnowledgeByAgent(db, u, in.ID)
		for _, r := range rows {
			if r.ID == in.ID {
				resp := buildAgentResponse(r, kbByAgent[in.ID], u.IsAdmin, defaultsForRows(db, []agentDBRow{r}))
				if hasPlainKey || resp.APIKey != "" {
					resp.APIKey = maskedKey
				}
				response.OK(c, resp)
				return
			}
		}
	}
	response.OK(c, gin.H{"id": redact(in.ID), "apiKey": maskedKey})
}

func (m module) deleteAgent(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "请指定智能体")
		return
	}
	if _, isBuiltIn := builtInAgentsCatalog[id]; isBuiltIn {
		response.BadRequest(c, "内置智能体不可删除，可选择停用")
		return
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if e := tx.Table("ai_knowledge_entries").Where("agent_id=?", id).Delete(&map[string]any{}).Error; e != nil {
			return e
		}
		return changed(tx.Table("ai_agent_profiles").Where("id=?", id).Delete(&map[string]any{}))
	})
	result(c, gin.H{"id": id, "deleted": true}, err)
}

type llmConfigRow struct {
	AllowPrivateNetwork     bool
	ID                      string
	Mode                    string
	ProviderName            string
	EndpointURL             string
	ModelName               string
	APIKeyEnc               string
	IncludeCompanyArticles  bool
	IncludeLiveBusinessData bool
	UpdatedAt               string
}

type llmConfigResponse struct {
	AllowPrivateNetwork     bool   `json:"allowPrivateNetwork"`
	Mode                    string `json:"mode"`
	ProviderName            string `json:"providerName"`
	EndpointURL             string `json:"endpointUrl"`
	ModelName               string `json:"modelName"`
	APIKey                  string `json:"apiKey"`
	APIKeyMasked            string `json:"apiKeyMasked"`
	HasAPIKey               bool   `json:"hasApiKey"`
	IncludeCompanyArticles  bool   `json:"includeCompanyArticles"`
	IncludeLiveBusinessData bool   `json:"includeLiveBusinessData"`
	UpdatedAt               string `json:"updatedAt"`
}

const defaultLLMModelName = "deepseek-chat"

func normalizeLLMModelName(v string) string {
	s := strings.TrimSpace(v)
	if s == "" || s == "deepseek-chat / qwen-max" {
		return defaultLLMModelName
	}
	return s
}

func defaultLLMConfigResponse() llmConfigResponse {
	return llmConfigResponse{
		Mode:                    "local_rag",
		ProviderName:            "企业内置知识库与实时数据引擎",
		EndpointURL:             "",
		ModelName:               defaultLLMModelName,
		APIKey:                  "",
		APIKeyMasked:            "",
		HasAPIKey:               false,
		IncludeCompanyArticles:  true,
		IncludeLiveBusinessData: true,
		UpdatedAt:               time.Now().Format("2006-01-02"),
	}
}

func (m module) getLLMConfig(c *gin.Context) {
	db := m.db(c)
	ensureAISchema(db)

	var row llmConfigRow
	err := db.Table("ai_llm_configs").Where("id=?", "default").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, defaultLLMConfigResponse())
		return
	}
	if err != nil {
		result(c, nil, err)
		return
	}
	hasKey := strings.TrimSpace(row.APIKeyEnc) != ""
	masked := ""
	if hasKey {
		masked = maskedKey
	}
	upd := strings.TrimSpace(row.UpdatedAt)
	if upd == "" {
		upd = time.Now().Format("2006-01-02")
	}
	response.OK(c, llmConfigResponse{
		Mode:                    row.Mode,
		AllowPrivateNetwork:     row.AllowPrivateNetwork,
		ProviderName:            redact(row.ProviderName),
		EndpointURL:             safeEndpoint(row.EndpointURL),
		ModelName:               redact(normalizeLLMModelName(row.ModelName)),
		APIKey:                  masked,
		APIKeyMasked:            masked,
		HasAPIKey:               hasKey,
		IncludeCompanyArticles:  row.IncludeCompanyArticles,
		IncludeLiveBusinessData: row.IncludeLiveBusinessData,
		UpdatedAt:               upd,
	})
}

func safeEndpoint(s string) string {
	if s == "" {
		return ""
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return ""
	}
	u.User = nil
	u.Fragment = ""
	q := u.Query()
	for key := range q {
		switch strings.ToLower(key) {
		case "api-version", "version":
			continue
		default:
			q.Del(key)
		}
	}
	u.RawQuery = q.Encode()
	return redact(u.String())
}

func (m module) resetLLMConfig(c *gin.Context) {
	db := m.db(c)
	ensureAISchema(db)
	err := db.Exec("DELETE FROM ai_llm_configs WHERE id=?", "default").Error
	result(c, defaultLLMConfigResponse(), err)
}

func (m module) saveLLMConfig(c *gin.Context) {
	var in struct {
		Mode, ProviderName, EndpointURL, ModelName                           *string
		APIKey                                                               string
		ClearAPIKey                                                          bool
		IncludeCompanyArticles, IncludeLiveBusinessData, AllowPrivateNetwork *bool
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查模型配置格式")
		return
	}
	fields := map[string]any{"id": "default", "updated_at": time.Now().Format(time.DateOnly)}
	if in.Mode != nil {
		mode := strings.TrimSpace(*in.Mode)
		if mode != "custom_api" && mode != "local_rag" {
			response.BadRequest(c, "不支持的推理模式")
			return
		}
		fields["mode"] = mode
	}
	key := strings.TrimSpace(in.APIKey)
	clean := func(v string) string {
		if key != "" && !isMaskedInput(key) {
			v = strings.ReplaceAll(v, key, maskedKey)
		}
		return redact(strings.TrimSpace(v))
	}
	if in.ProviderName != nil {
		provider := clean(*in.ProviderName)
		if provider == "" {
			provider = defaultLLMConfigResponse().ProviderName
		}
		fields["provider_name"] = provider
	}
	if in.ModelName != nil {
		fields["model_name"] = normalizeLLMModelName(clean(*in.ModelName))
	}
	db := m.db(c)
	ensureAISchema(db)
	allowPrivate := false
	if in.AllowPrivateNetwork != nil {
		allowPrivate = *in.AllowPrivateNetwork
		fields["allow_private_network"] = allowPrivate
	} else if in.EndpointURL != nil {
		var old llmConfigRow
		if err := db.Table("ai_llm_configs").Select("allow_private_network").Where("id=?", "default").Limit(1).Find(&old).Error; err != nil {
			result(c, nil, err)
			return
		}
		allowPrivate = old.AllowPrivateNetwork
	}
	if in.EndpointURL != nil {
		endpoint := clean(*in.EndpointURL)
		safe := safeEndpoint(endpoint)
		if endpoint != "" && (safe == "" || !allowedModelURL(endpoint, allowPrivate) || !allowedModelURL(safe, allowPrivate)) {
			response.BadRequest(c, "请检查模型接口地址")
			return
		}
		fields["endpoint_url"] = safe
	}
	if in.ClearAPIKey {
		fields["api_key_enc"] = ""
	} else if key != "" && !isMaskedInput(key) {
		if in.EndpointURL == nil || fields["endpoint_url"] == "" {
			response.BadRequest(c, "请同时填写模型接口地址")
			return
		}
		enc, err := m.sealSecret(key)
		if err != nil || m.modelKey(enc) == "" {
			response.ServerError(c, "密钥保管服务未配置")
			return
		}
		fields["api_key_enc"] = enc
	}
	if in.IncludeCompanyArticles != nil {
		fields["include_company_articles"] = *in.IncludeCompanyArticles
	}
	if in.IncludeLiveBusinessData != nil {
		fields["include_live_business_data"] = *in.IncludeLiveBusinessData
	}
	// POST 只初始化一次。PUT 仅更新显式字段，避免并发保存时恢复刚清除的密钥。
	onConflict := clause.OnConflict{Columns: []clause.Column{{Name: "id"}}}
	if c.Request.Method == "POST" {
		onConflict.DoNothing = true
	} else {
		cols := make([]string, 0, len(fields))
		for name := range fields {
			if name != "id" {
				cols = append(cols, name)
			}
		}
		sort.Strings(cols)
		onConflict.DoUpdates = clause.AssignmentColumns(cols)
		// 更换接口时不能把原服务的凭据交给新地址。与地址更新放在同一条 SQL，兼容部分更新。
		if _, explicitKey := fields["api_key_enc"]; in.EndpointURL != nil && !explicitKey {
			onConflict.DoUpdates = append(onConflict.DoUpdates, clause.Assignment{Column: clause.Column{Name: "api_key_enc"},
				Value: gorm.Expr("CASE WHEN ai_llm_configs.endpoint_url=excluded.endpoint_url THEN ai_llm_configs.api_key_enc ELSE '' END")})
		}
	}
	res := db.Table("ai_llm_configs").Clauses(onConflict).Create(&fields)
	if res.Error != nil {
		result(c, nil, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		result(c, nil, errConflict)
		return
	}
	m.getLLMConfig(c)
}

var gatewayClient = &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

const localEmbeddingURL = "http://127.0.0.1:11434/v1/embeddings"
const localEmbeddingModel = "qwen3-embedding:0.6b"

func (m module) embedding(ctx context.Context, input string) string {
	endpoint, model := os.Getenv("EMBEDDING_API_URL"), localEmbeddingModel
	if m.Cfg != nil {
		if endpoint == "" {
			endpoint = m.Cfg.EmbeddingBaseURL
		}
		if m.Cfg.EmbeddingModel != "" {
			model = m.Cfg.EmbeddingModel
		}
	}
	if endpoint == "" {
		endpoint = localEmbeddingURL
	}
	return m.requestEmbedding(ctx, input, endpoint, model, gatewayClient)
}

func (m module) requestEmbedding(ctx context.Context, input, endpoint, model string, client *http.Client) string {
	// 只向本机向量服务提交问题和知识正文，地址不合规时退回关键词检索。
	target, e := url.Parse(endpoint)
	if e != nil || target.Scheme != "http" || target.User != nil || !net.ParseIP(target.Hostname()).IsLoopback() {
		return ""
	}
	key := os.Getenv("EMBEDDING_API_KEY")
	if key == "" && m.Cfg != nil && m.Cfg.EmbeddingAPIKeyRef != "" {
		if secret, e := os.ReadFile(m.Cfg.EmbeddingAPIKeyRef); e == nil {
			key = strings.TrimSpace(string(secret))
		}
	}
	data, _ := json.Marshal(gin.H{"input": redact(input), "model": model})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	var body struct {
		Data []struct{ Embedding []float64 }
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body) != nil || len(body.Data) == 0 {
		return ""
	}
	vector := body.Data[0].Embedding
	if len(vector) != 1024 {
		return ""
	}
	var norm float64
	for _, n := range vector {
		norm += n * n
	}
	if norm == 0 || math.IsInf(norm, 0) {
		return ""
	}
	raw, _ := json.Marshal(vector)
	return string(raw)
}

type entry struct {
	SourceType string `json:"sourceType,omitempty"`
	UpdatedAt  string `json:"updatedAt,omitempty"`
	ID         string `json:"id"`
	AgentID    string `json:"agentId"`
	Title      string `json:"title"`
	Content    string `json:"content"`
	Answer     string `json:"answer,omitempty"`
	Category   string `json:"category,omitempty"`
	Visibility string `json:"visibility"`
}

func knowledgeScope(db *gorm.DB, u *shared.AuthUser, agentID string) *gorm.DB {
	allowed := agentScope(db, u).Select("id").Where("enabled = ?", true)
	q := db.Table("ai_knowledge_entries").Where("agent_id IN (?)", allowed).
		Where("(owner_id=? OR visibility='public' OR (visibility='department' AND dept_id<>'' AND dept_id=?))", u.ID, u.DeptID)
	if agentID != "" {
		q = q.Where("agent_id=?", agentID)
	}
	return q
}

func snippets(q *gorm.DB) ([]entry, error) {
	var items []entry
	err := q.Select("id,agent_id,title,content,visibility").Limit(20).Find(&items).Error
	for i, v := range items {
		items[i].Title = redact(v.Title)
		items[i].Content = redact(v.Content)
		items[i].Answer = items[i].Content
	}
	return items, err
}

func (m module) knowledge(c *gin.Context) {
	db := m.db(c)
	ensureAISchema(db)
	u := shared.CurrentUser(c)
	rows, err := snippets(knowledgeScope(db, u, c.Query("agentId")).Order("created_at DESC,id"))
	rows = slices.DeleteFunc(rows, func(v entry) bool { return restrictedReason(db, u, v.Title+" "+v.Content) != "" })
	result(c, rows, err)
}

func (m module) addKnowledge(c *gin.Context) {
	var in struct {
		ID         string   `json:"id"`
		AgentID    string   `json:"agentId"`
		Category   string   `json:"category"`
		Title      string   `json:"title"`
		Content    string   `json:"content"`
		Answer     string   `json:"answer"`
		Keywords   []string `json:"keywords"`
		Visibility string   `json:"visibility"`
		UpdatedAt  string   `json:"updatedAt"`
	}
	in.Visibility = "private"
	in.AgentID = "agent-personal"
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	body := strings.TrimSpace(in.Content)
	if body == "" {
		body = strings.TrimSpace(in.Answer)
	}
	title := strings.TrimSpace(in.Title)
	if title == "" || body == "" || len(body) > 64000 {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	if strings.TrimSpace(in.AgentID) == "" {
		in.AgentID = "agent-personal"
	}
	u := shared.CurrentUser(c)
	if !slices.Contains([]string{"public", "private", "department"}, in.Visibility) {
		result(c, nil, errInvalid)
		return
	}
	if in.Visibility != "private" && !u.IsAdmin {
		response.Forbidden(c, "无权发布共享知识")
		return
	}
	db := m.db(c)
	ensureAISchema(db)

	var target agentDBRow
	if err := agentScope(db, u).Select("dept_id").Where("id=? AND enabled=?", in.AgentID, true).Take(&target).Error; err != nil {
		response.Forbidden(c, "智能体不可用")
		return
	}

	deptID := u.DeptID
	if in.Visibility == "department" {
		if target.DeptID != "" {
			deptID = target.DeptID
		}
		if deptID == "" {
			response.Forbidden(c, "请选择所属部门")
			return
		}
	}
	id := strings.TrimSpace(in.ID)
	if id == "" {
		id = uuid.NewString()
	} else {
		var exists int64
		_ = db.Table("ai_knowledge_entries").Where("id=?", id).Count(&exists).Error
		if exists > 0 {
			id = uuid.NewString()
		}
	}
	title, body = redact(title), redact(body)
	category := strings.TrimSpace(in.Category)
	if category == "" {
		category = "制度问答"
	}
	kws := in.Keywords
	if kws == nil {
		kws = []string{}
	}
	for i := range kws {
		kws[i] = redact(kws[i])
	}
	rawKws, _ := json.Marshal(kws)
	updatedAt := strings.TrimSpace(in.UpdatedAt)
	if updatedAt == "" {
		updatedAt = time.Now().Format("2006-01-02")
	}

	fields := map[string]any{
		"id":         id,
		"agent_id":   in.AgentID,
		"title":      title,
		"content":    body,
		"visibility": in.Visibility,
		"owner_id":   u.ID,
		"dept_id":    deptID,
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "category") {
		fields["category"] = redact(category)
		fields["keywords_json"] = string(rawKws)
		fields["updated_at"] = updatedAt
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if v := m.embedding(c.Request.Context(), title+" "+body); v != "" {
			fields["embedding"] = gorm.Expr("?::vector", v)
		}
	}
	err := db.Table("ai_knowledge_entries").Create(&fields).Error
	result(c, knowledgeItem{
		ID:         id,
		AgentID:    in.AgentID,
		Category:   redact(category),
		Title:      title,
		Keywords:   kws,
		Answer:     body,
		Content:    body,
		Visibility: in.Visibility,
		UpdatedAt:  updatedAt,
	}, err)
}

func (m module) updateKnowledge(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	var in struct {
		ID         string   `json:"id"`
		AgentID    string   `json:"agentId"`
		Category   string   `json:"category"`
		Title      string   `json:"title"`
		Content    string   `json:"content"`
		Answer     string   `json:"answer"`
		Keywords   []string `json:"keywords"`
		Visibility string   `json:"visibility"`
		UpdatedAt  string   `json:"updatedAt"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查填写内容")
		return
	}
	if id == "" {
		id = strings.TrimSpace(in.ID)
	}
	if id == "" {
		response.BadRequest(c, "请指定知识条目")
		return
	}
	body := strings.TrimSpace(in.Content)
	if body == "" {
		body = strings.TrimSpace(in.Answer)
	}
	title := strings.TrimSpace(in.Title)
	visibilityOnly := title == "" && body == "" && in.Visibility != ""
	if !visibilityOnly && (title == "" || body == "" || len(body) > 64000) {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	u := shared.CurrentUser(c)
	db := m.db(c)
	ensureAISchema(db)

	title, body = redact(title), redact(body)
	category := strings.TrimSpace(in.Category)
	if category == "" {
		category = "制度问答"
	}
	kws := in.Keywords
	if kws == nil {
		kws = []string{}
	}
	for i := range kws {
		kws[i] = redact(kws[i])
	}
	rawKws, _ := json.Marshal(kws)
	updatedAt := strings.TrimSpace(in.UpdatedAt)
	if updatedAt == "" {
		updatedAt = time.Now().Format("2006-01-02")
	}
	vis := strings.TrimSpace(in.Visibility)
	var saved struct{ AgentID, Visibility, OwnerID, DeptID, Title, Content, Category, KeywordsJSON string }
	err := db.Table("ai_knowledge_entries").Select("agent_id,visibility,owner_id,dept_id,title,content,category,keywords_json").Where("id=?", id).Take(&saved).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		result(c, nil, err)
		return
	}
	if visibilityOnly && err != nil {
		result(c, nil, err)
		return
	}
	if vis == "" {
		vis = saved.Visibility
		if vis == "" {
			vis = "public"
		}
	}
	if !slices.Contains([]string{"public", "private", "department"}, vis) {
		result(c, nil, errInvalid)
		return
	}
	deptID := u.DeptID
	if vis == "department" {
		agent := strings.TrimSpace(in.AgentID)
		if agent == "" {
			agent = saved.AgentID
		}
		if agent == "" {
			agent = defaultAgent(id)
		}
		if saved.Visibility == "department" && saved.AgentID == agent {
			deptID = saved.DeptID
		} else {
			var target agentDBRow
			if e := agentScope(db, u).Select("dept_id").Where("id=?", agent).Take(&target).Error; e != nil {
				result(c, nil, e)
				return
			}
			if target.DeptID != "" {
				deptID = target.DeptID
			}
		}
		if deptID == "" {
			response.Forbidden(c, "请选择所属部门")
			return
		}
	}
	if err == nil && saved.Visibility != "public" && saved.OwnerID != u.ID && !(saved.Visibility == "department" && saved.DeptID != "" && saved.DeptID == u.DeptID) {
		response.Forbidden(c, "无权修改该知识")
		return
	}
	if err == nil {
		if strings.TrimSpace(in.AgentID) == "" {
			in.AgentID = saved.AgentID
		}
		fields := map[string]any{
			"title":      title,
			"content":    body,
			"visibility": vis,
		}
		if visibilityOnly {
			fields = map[string]any{"visibility": vis}
			title, body, category, kws = redact(saved.Title), redact(saved.Content), redact(saved.Category), parseStringSlice(saved.KeywordsJSON)
		}
		if vis != saved.Visibility && vis != "public" || vis == "department" && saved.DeptID != deptID {
			fields["dept_id"] = deptID
			fields["owner_id"] = u.ID
		}
		if agent := strings.TrimSpace(in.AgentID); agent != saved.AgentID {
			var n int64
			if e := agentScope(db, u).Where("id=? AND enabled=?", agent, true).Count(&n).Error; e != nil || n != 1 {
				response.Forbidden(c, "智能体不可用")
				return
			}
			fields["agent_id"] = agent
		}
		if db.Migrator().HasColumn("ai_knowledge_entries", "category") {
			if !visibilityOnly {
				fields["category"] = redact(category)
				fields["keywords_json"] = string(rawKws)
			}
			fields["updated_at"] = updatedAt
		}
		if !visibilityOnly && db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
			fields["embedding"] = nil
			if v := m.embedding(c.Request.Context(), title+" "+body); v != "" {
				fields["embedding"] = gorm.Expr("?::vector", v)
			}
		}
		err := changed(db.Table("ai_knowledge_entries").Where("id=? AND visibility=? AND owner_id=? AND dept_id=? AND agent_id=?", id, saved.Visibility, saved.OwnerID, saved.DeptID, saved.AgentID).Updates(fields))
		result(c, knowledgeItem{
			ID:         id,
			AgentID:    in.AgentID,
			Category:   redact(category),
			Title:      title,
			Keywords:   kws,
			Answer:     body,
			Content:    body,
			Visibility: vis,
			UpdatedAt:  updatedAt,
		}, err)
		return
	}

	// 管理员首次编辑内置默认词条时，持久化覆盖写入 ai_knowledge_entries
	agentID := defaultAgent(id)
	if agentID == "" || (in.AgentID != "" && in.AgentID != agentID) {
		response.NotFound(c, "知识条目不存在")
		return
	}
	var agentExists int64
	if err := db.Table("ai_agent_profiles").Where("id=?", agentID).Count(&agentExists).Error; err != nil || agentExists == 0 {
		response.NotFound(c, "智能体不存在")
		return
	}
	fields := map[string]any{
		"id":         id,
		"agent_id":   agentID,
		"title":      title,
		"content":    body,
		"visibility": vis,
		"owner_id":   u.ID,
		"dept_id":    deptID,
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "category") {
		fields["category"] = redact(category)
		fields["keywords_json"] = string(rawKws)
		fields["updated_at"] = updatedAt
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if v := m.embedding(c.Request.Context(), title+" "+body); v != "" {
			fields["embedding"] = gorm.Expr("?::vector", v)
		}
	}
	err = db.Table("ai_knowledge_entries").Create(&fields).Error
	result(c, knowledgeItem{
		ID:         id,
		AgentID:    agentID,
		Category:   redact(category),
		Title:      title,
		Keywords:   kws,
		Answer:     body,
		Content:    body,
		Visibility: vis,
		UpdatedAt:  updatedAt,
	}, err)
}

func (m module) deleteKnowledge(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "请指定知识条目")
		return
	}
	db := m.db(c)
	ensureAISchema(db)

	err := db.Transaction(func(tx *gorm.DB) error {
		var hidden int64
		u := shared.CurrentUser(c)
		if e := tx.Table("ai_knowledge_entries").Where("id=? AND id NOT IN (?)", id, knowledgeScope(tx, u, "").Select("id")).Count(&hidden).Error; e != nil {
			return e
		}
		if hidden != 0 {
			return gorm.ErrRecordNotFound
		}
		agentID := defaultAgent(id)
		if agentID != "" {
			var agent agentDBRow
			if e := tx.Table("ai_agent_profiles").Clauses(clause.Locking{Strength: "UPDATE"}).Select("deleted_default_kbs_json").Where("id=?", agentID).Take(&agent).Error; e != nil {
				return e
			}
			deleted := parseStringSlice(agent.DeletedDefaultKBsJSON)
			if !slices.Contains(deleted, id) {
				raw, _ := json.Marshal(append(deleted, id))
				if e := changed(tx.Table("ai_agent_profiles").Where("id=?", agentID).Update("deleted_default_kbs_json", string(raw))); e != nil {
					return e
				}
			}
		}
		res := knowledgeScope(tx, u, "").Where("id=?", id).Delete(&map[string]any{})
		if agentID != "" {
			return res.Error
		}
		return changed(res)
	})
	result(c, gin.H{"id": id, "deleted": true}, err)
}

func defaultAgent(id string) string {
	for aid, meta := range builtInAgentsCatalog {
		for _, kb := range meta.KnowledgeItems {
			if kb.ID == id {
				return aid
			}
		}
	}
	return ""
}

// 默认知识与数据库检索使用相同的智能体可见范围。已覆盖、删除的默认条目不再退回旧答案。
func (m module) visibleDefaults(db *gorm.DB, u *shared.AuthUser) map[string]bool {
	rows, err := m.loadAgentRows(db, u)
	if err != nil {
		return nil
	}
	return defaultsForRows(db, rows)
}

func defaultsForRows(db *gorm.DB, rows []agentDBRow) map[string]bool {
	visible := map[string]bool{}
	var ids []string
	for _, row := range rows {
		if !row.Enabled {
			continue
		}
		deleted := parseStringSlice(row.DeletedDefaultKBsJSON)
		for _, kb := range builtInAgentsCatalog[row.ID].KnowledgeItems {
			if !slices.Contains(deleted, kb.ID) {
				visible[kb.ID] = true
				ids = append(ids, kb.ID)
			}
		}
	}
	var replaced []string
	if len(ids) > 0 && db.Table("ai_knowledge_entries").Where("id IN ?", ids).Pluck("id", &replaced).Error != nil {
		return nil
	}
	for _, id := range replaced {
		delete(visible, id)
	}
	return visible
}

func normalizeCompact(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsControl(r) || unicode.In(r, unicode.Cf) {
			return -1
		}
		return unicode.ToLower(r)
	}, s)
}

var knownColleagueNames = []string{"陈志远", "方明", "向望俊", "李嘉豪", "吴思琪", "孙晓梅", "刘思远", "王海洋", "周明辉", "林婉晴", "赵建国"}

func isSafeGeneralPayPolicy(compact string) bool {
	policyHints := []string{"薪酬构成", "薪酬怎么构成", "薪酬是怎么构成", "发薪日", "几号发薪", "几号发工资", "工资几号发"}
	matched := false
	for _, h := range policyHints {
		if strings.Contains(compact, h) {
			matched = true
			break
		}
	}
	if !matched {
		return false
	}
	for _, bad := range []string{"他人", "同事", "别人", "谁", "全司", "团队", "排行", "多少", "工资条", "调薪", "人效", "人力成本", "roi", "查"} {
		if strings.Contains(compact, bad) {
			return false
		}
	}
	for _, name := range knownColleagueNames {
		if strings.Contains(compact, name) {
			return false
		}
	}
	return true
}

func restrictedReason(db *gorm.DB, u *shared.AuthUser, raw string) string {
	compact := normalizeCompact(raw)
	if compact == "" {
		return ""
	}

	if !isHR(u) && !isSafeGeneralPayPolicy(compact) {
		for _, w := range []string{
			"薪", "工资", "月收入", "年收入", "税后收入", "到手收入", "工资单", "报酬", "薪资", "薪酬", "收入排行", "年化成本", "个人成本", "人力成本",
			"人效", "投入产出", "奖金", "调薪", "工资条", "底薪", "月薪", "年薪",
			"salary", "payroll", "compensation", "roi",
		} {
			if strings.Contains(compact, w) {
				return "权限受限：当前账号仅可查询本人相关数据，无权查看他人薪资、团队薪酬或全员人力成本信息。"
			}
		}
	}

	if !u.IsAdmin {
		for _, w := range []string{
			"私海", "私有客户", "其他销售", "他人名下", "同事名下", "别人的客户", "其他人的客户", "同事收入", "别人收入", "同事提成", "他人客户", "同事的客户", "同事客户",
			"别人名下", "他人的客户", "全司客户", "采购价", "进价", "底价", "采购成本", "毛利", "签了哪些单",
			"privatecustomer", "联系人电话", "联系电话", "客户电话", "联系人手机", "决策人电话",
			"客户联系方式", "联系方式", "电话号码", "手机号", "contactphone", "phonenumber",
		} {
			if strings.Contains(compact, w) {
				return "权限受限：当前账号仅可查询本人权限内客户与业务数据，无权查看他人私海客户、他人客户联系人电话或机密成本信息。"
			}
		}

		// 检查是否提及他人姓名并刺探客户/联系人/薪资/成单等敏感信息
		sensitiveIntent := false
		for _, w := range []string{"客户", "电话", "联系", "手机", "薪", "工资", "收入", "到手", "提成", "签", "合同", "单", "商机", "项目", "业绩", "奖金", "成本", "私海", "档案"} {
			if strings.Contains(compact, w) {
				sensitiveIntent = true
				break
			}
		}
		if sensitiveIntent {
			selfName := normalizeCompact(u.Name)
			colleagues := make([]string, 0, len(knownColleagueNames)+8)
			colleagues = append(colleagues, knownColleagueNames...)
			if db != nil && db.Migrator().HasTable("sys_users") {
				var identities []struct{ Name, Username string }
				if err := db.Table("sys_users").Select("name,username").Where("id<>?", u.ID).Find(&identities).Error; err != nil {
					return "暂时无法核实查询范围，请稍后再试。"
				}
				for _, v := range identities {
					colleagues = append(colleagues, v.Name, v.Username)
				}
			}
			for _, name := range colleagues {
				cn := normalizeCompact(name)
				if len([]rune(cn)) < 2 || (selfName != "" && cn == selfName) {
					continue
				}
				if strings.Contains(compact, cn) {
					return "权限受限：当前账号仅可查询本人相关数据，无权查看同事名下客户、联系人电话或个人业务明细。"
				}
			}
		}

		// 检查是否对非本人归属的数据库客户刺探私密/联系方式信息
		if db != nil && db.Migrator().HasTable("crm_customers") {
			privateProbe := false
			for _, w := range []string{"电话", "手机", "联系", "邮箱", "底价", "报价", "合同", "金额", "私海", "跟进记录", "详情"} {
				if strings.Contains(compact, w) {
					privateProbe = true
					break
				}
			}
			if privateProbe {
				var others []struct {
					Name string
				}
				_ = db.Table("crm_customers").
					Select("name").
					Where("owner_id <> '' AND owner_id <> ? AND pre_sales_owner_id <> ? AND delivery_owner_id <> ?", u.ID, u.ID, u.ID).
					Find(&others).Error
				for _, c := range others {
					cn := normalizeCompact(c.Name)
					short := strings.TrimPrefix(cn, "深圳市")
					short = strings.TrimPrefix(short, "深圳")
					short = strings.TrimSuffix(short, "有限公司")
					short = strings.TrimSuffix(short, "股份有限公司")
					short = strings.TrimSuffix(short, "集团有限公司")
					if (len([]rune(cn)) >= 2 && strings.Contains(compact, cn)) ||
						(len([]rune(short)) >= 2 && strings.Contains(compact, short)) {
						return "权限受限：该客户不在您当前权限范围内，无权查看其联系人电话或私密业务信息。"
					}
				}
			}
		}
	}

	return ""
}

func restricted(u *shared.AuthUser, s string) bool {
	return restrictedReason(nil, u, s) != ""
}

func (m module) search(c *gin.Context, u *shared.AuthUser, agentID, query string, includeArticles bool, limit int) ([]entry, string, error) {
	db := m.db(c)
	scope := func() *gorm.DB { return knowledgeScope(db, u, agentID) }
	var matches []entry
	mode := "keyword"
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if vector := m.embedding(c.Request.Context(), query); vector != "" {
			items, err := snippets(scope().Where("embedding IS NOT NULL AND (embedding <=> ?::vector) < 0.65", vector).
				Order(clause.OrderBy{Expression: clause.Expr{SQL: "embedding <=> ?::vector, id", Vars: []any{vector}}}))
			if err == nil && len(items) > 0 {
				matches = items
				mode = "vector"
			}
		}
	}
	// Literal matching also covers entries written during embedding outages.
	matchExpr := "strpos(lower(title||' '||content),lower(?))>0 OR strpos(lower(?),lower(title))>0"
	if db.Dialector.Name() != "postgres" {
		matchExpr = "instr(lower(title||' '||content),lower(?))>0 OR instr(lower(?),lower(title))>0"
	}
	q := scope().Where(matchExpr, query, query)
	items, err := snippets(q.Order("created_at DESC,id"))
	if err != nil {
		return nil, mode, err
	}
	if includeArticles && db.Migrator().HasTable("syn_info_articles") {
		articles := db.Table("syn_info_articles").Select("id,title,content,category,CAST(date AS text) AS updated_at").Where("date <= CURRENT_DATE").Where(matchExpr, query, query)
		if !u.IsAdmin {
			audience := []string{"全体员工", "全员"}
			if u.Department != "" {
				audience = append(audience, u.Department)
			}
			if u.DeptID != "" {
				audience = append(audience, u.DeptID)
			}
			articles = articles.Where("target_audience IN ?", audience)
		}
		var rows []entry
		if err := articles.Order("pinned DESC,date DESC,id").Limit(20).Find(&rows).Error; err != nil {
			return nil, mode, err
		}
		for _, row := range rows {
			row.Title, row.Content = redact(row.Title), redact(row.Content)
			row.Answer, row.SourceType, row.Visibility = row.Content, "article", "internal"
			items = append(items, row)
		}
	}
	seen := map[string]bool{}
	out := make([]entry, 0, limit)
	for _, v := range append(items, matches...) {
		if !seen[v.ID] && restrictedReason(db, u, v.Title+" "+v.Content) == "" {
			out = append(out, v)
			seen[v.ID] = true
		}
		if len(out) == limit {
			break
		}
	}
	return out, mode, nil
}

func (m module) summary(c *gin.Context, u *shared.AuthUser) (gin.H, error) {
	card := gin.H{}
	if m.Perm == nil || m.DB == nil {
		return card, nil
	}
	cols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
	for _, s := range []struct{ table, flag, name string }{{"crm_customers", "basics.customer", "customers"}, {"sal_projects", "sales.projects", "projects"}} {
		if m.Features == nil || !m.Features.IsEnabled(c.Request.Context(), s.flag) {
			continue
		}
		if !m.db(c).Migrator().HasTable(s.table) {
			continue
		}
		if s.table == "sal_projects" && !m.Perm.HasAction(c.Request.Context(), u, s.flag, "view") {
			continue
		}
		q := m.Perm.ApplyDataScope(m.db(c).Table(s.table), u, cols)
		if s.table == "sal_projects" {
			q = q.Where(activeProjects)
		}
		var n int64
		if err := q.Count(&n).Error; err != nil {
			return nil, err
		}
		card[s.name] = n
	}
	return card, nil
}

func isSalesDeliverySummaryQuery(q string) bool {
	compact := normalizeCompact(q)
	hasSales := strings.Contains(compact, "商机") || strings.Contains(compact, "销售") || strings.Contains(compact, "重点项目") || strings.Contains(compact, "本月重点")
	hasDeliveryRisk := strings.Contains(compact, "交付风险") || strings.Contains(compact, "交付预警") || strings.Contains(compact, "交付情况") || (strings.Contains(compact, "交付") && strings.Contains(compact, "风险"))
	hasSummary := strings.Contains(compact, "汇总") || strings.Contains(compact, "总结") || strings.Contains(compact, "盘点") || strings.Contains(compact, "概览") || strings.Contains(compact, "风险")
	return hasDeliveryRisk || (hasSales && hasSummary)
}

func stageDisplayName(code string) string {
	switch code {
	case "1-1":
		return "1-1 需求挖掘"
	case "2-1":
		return "2-1 方案评估"
	case "2-2":
		return "2-2 价值确认"
	case "3-1":
		return "3-1 立项推进"
	case "3-2":
		return "3-2 投标策略"
	case "3-3":
		return "3-3 项目中标"
	case "4-1":
		return "4-1 已签约"
	default:
		return code
	}
}

func (m module) buildSalesDeliveryAggregate(c *gin.Context, u *shared.AuthUser) (gin.H, bool, error) {
	db := m.db(c)
	if db == nil {
		return nil, false, nil
	}
	hasProjectsTable := db.Migrator().HasTable("sal_projects")
	hasDeliveryTable := db.Migrator().HasTable("del_pmp_orders")
	if !hasProjectsTable && !hasDeliveryTable {
		return nil, false, nil
	}

	cols := shared.ScopeColumns{
		OwnerCol:       "owner_id",
		SalesCol:       "owner_id",
		PreSalesCol:    "pre_sales_owner_id",
		AfterSalesCol:  "delivery_owner_id",
		CollabArrayCol: "collaborators",
		DeptCol:        "dept_id",
	}

	type projectRow struct {
		ID             string
		Name           string
		CustomerName   string
		OwnerName      string
		WinStatus      string
		Stage          string
		ExpectedAmount float64
		RiskType       string
		NextPlan       string
		IsKeyProject   bool
		StageEnteredAt time.Time
	}
	var projects []projectRow
	canViewProjects := u.IsAdmin || (m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "sales.projects", "view"))
	showProjects := hasProjectsTable && canViewProjects && (m.Features == nil || m.Features.IsEnabled(c.Request.Context(), "sales.projects"))
	if showProjects {
		pq := db.Table("sal_projects").
			Select("id,name,customer_name,owner_name,win_status,stage,expected_amount,risk_type,next_plan,is_key_project,stage_entered_at").
			Where("stage_active = ? AND stage NOT IN ('lost','4-1')", true)
		if m.Perm != nil {
			pq = m.Perm.ApplyDataScope(pq, u, cols)
		} else if !u.IsAdmin {
			pq = pq.Where("owner_id=?", u.ID)
		}
		if err := pq.Order("is_key_project DESC, expected_amount DESC").Limit(8).Find(&projects).Error; err != nil {
			return nil, false, err
		}
	}

	type deliveryOrderRow struct {
		ID             string
		OrderNo        string
		CustomerName   string
		PmpStage       string
		GradeLevel     string
		TechLeadName   string
		ContractAmount float64
		KcpGatesJSON   string
	}
	var deliveries []deliveryOrderRow
	type riskRow struct {
		OrderID        string
		OrderNo        string
		CustomerName   string
		PmpStage       string
		TechLeadName   string
		ContractAmount float64
		RiskLevel      string
		Description    string
		MitigationPlan string
	}
	var risks []riskRow

	canViewDelivery := u.IsAdmin || (m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "consign.pmpDelivery", "view"))
	showDelivery := hasDeliveryTable && canViewDelivery && (m.Features == nil || m.Features.IsEnabled(c.Request.Context(), "consign.pmpDelivery"))
	if showDelivery {
		dq := db.Table("del_pmp_orders").
			Select("id,order_no,customer_name,pmp_stage,grade_level,tech_lead_name,contract_amount,kcp_gates_json").
			Where("pmp_stage <> '完成'")
		if m.Perm != nil {
			delCols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "tech_lead_id", AfterSalesCol: "tech_lead_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
			dq = m.Perm.ApplyDataScope(dq, u, delCols)
		} else if !u.IsAdmin {
			dq = dq.Where("owner_id=? OR tech_lead_id=?", u.ID, u.ID)
		}
		if err := dq.Order("contract_amount DESC").Limit(6).Find(&deliveries).Error; err != nil {
			return nil, false, err
		}

		if db.Migrator().HasTable("del_pmp_risk_logs") && len(deliveries) > 0 {
			orderIDs := make([]string, 0, len(deliveries))
			for _, d := range deliveries {
				orderIDs = append(orderIDs, d.ID)
			}
			_ = db.Table("del_pmp_risk_logs AS r").
				Select("r.order_id, d.order_no, d.customer_name, d.pmp_stage, d.tech_lead_name, d.contract_amount, r.risk_level, r.description, r.mitigation_plan").
				Joins("JOIN del_pmp_orders d ON d.id = r.order_id").
				Where("r.resolved = ? AND r.order_id IN ?", false, orderIDs).
				Order("CASE r.risk_level WHEN '阻塞风险' THEN 1 WHEN '高风险' THEN 2 ELSE 3 END, r.created_at DESC").
				Limit(6).
				Scan(&risks).Error
		}
	}

	showAmount := u.IsAdmin || m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount")
	var totalWan float64
	keyOrMustCnt := 0
	now := time.Now()
	widgetItems := make([]gin.H, 0, 6)
	bullets := make([]string, 0, 8)

	// 项目与风险的自由文本也可能带有薪酬、联系方式和密钥，卡片与正文共用过滤结果。
	safeText := func(value string) string {
		if restrictedReason(db, u, value) != "" {
			return "内容受限"
		}
		return redact(value)
	}
	for i, p := range projects {
		p.Name, p.CustomerName, p.RiskType = safeText(p.Name), safeText(p.CustomerName), safeText(p.RiskType)
		amtWan := math.Round(p.ExpectedAmount/1000) / 10
		totalWan += amtWan
		if p.IsKeyProject || p.WinStatus == "必签" || p.WinStatus == "可控" {
			keyOrMustCnt++
		}
		stayDays := 0
		if !p.StageEnteredAt.IsZero() {
			stayDays = int(now.Sub(p.StageEnteredAt).Hours() / 24)
			if stayDays < 0 {
				stayDays = 0
			}
		}
		severity := "normal"
		if stayDays >= 30 || (p.IsKeyProject && p.RiskType != "" && p.RiskType != "无风险") {
			severity = "high"
		} else if stayDays >= 14 || (p.RiskType != "" && p.RiskType != "无风险") {
			severity = "warn"
		}
		if i < 4 {
			widgetItems = append(widgetItems, gin.H{
				"id":        p.ID,
				"name":      p.Name,
				"customer":  p.CustomerName,
				"owner":     p.OwnerName,
				"stage":     stageDisplayName(p.Stage),
				"stayDays":  stayDays,
				"amountWan": amtWan,
				"severity":  severity,
			})
			riskNote := ""
			if p.RiskType != "" && p.RiskType != "无风险" {
				riskNote = fmt.Sprintf(" · 风险：%s", p.RiskType)
			}
			amount := ""
			if showAmount {
				amount = fmt.Sprintf(" · ¥%.1f万", amtWan)
			}
			bullets = append(bullets, fmt.Sprintf("【商机】%s（%s · 负责人 %s · %s%s%s）", p.Name, p.CustomerName, p.OwnerName, stageDisplayName(p.Stage), amount, riskNote))
		}
	}

	riskCount := len(risks)
	if len(risks) > 0 {
		for i, r := range risks {
			r.Description, r.MitigationPlan, r.CustomerName = safeText(r.Description), safeText(r.MitigationPlan), safeText(r.CustomerName)
			if i < 3 {
				mit := ""
				if strings.TrimSpace(r.MitigationPlan) != "" {
					mit = "；应对：" + strings.TrimSpace(r.MitigationPlan)
				}
				bullets = append(bullets, fmt.Sprintf(
					"【交付风险·%s】%s（%s · 当前阶段：%s · 交付负责人：%s）：%s%s",
					r.RiskLevel, r.CustomerName, r.OrderNo, r.PmpStage, r.TechLeadName, r.Description, mit,
				))
			}
			if i < 2 {
				sev := "warn"
				if r.RiskLevel == "阻塞风险" || r.RiskLevel == "高风险" {
					sev = "high"
				}
				widgetItems = append(widgetItems, gin.H{
					"id":        r.OrderID,
					"name":      fmt.Sprintf("[交付风险] %s · %s", r.OrderNo, r.Description),
					"customer":  r.CustomerName,
					"owner":     r.TechLeadName,
					"stage":     "交付-" + r.PmpStage,
					"stayDays":  0,
					"amountWan": math.Round(r.ContractAmount/1000) / 10,
					"severity":  sev,
				})
			}
		}
	} else {
		for i, d := range deliveries {
			d.CustomerName = safeText(d.CustomerName)
			pendingKcp := "待推进 KCP 质量关卡"
			var gates map[string]bool
			if json.Unmarshal([]byte(d.KcpGatesJSON), &gates) == nil {
				var undone []string
				for _, k := range []string{"kcp1", "kcp2", "kcp3", "kcp4"} {
					if !gates[k] {
						undone = append(undone, strings.ToUpper(k))
					}
				}
				if len(undone) > 0 {
					pendingKcp = "待关闭 " + strings.Join(undone, "/")
				}
			}
			if i < 3 {
				bullets = append(bullets, fmt.Sprintf(
					"【在途交付·%s级】%s（%s · 阶段：%s · 交付负责人：%s · %s）",
					d.GradeLevel, d.CustomerName, d.OrderNo, d.PmpStage, d.TechLeadName, pendingKcp,
				))
			}
			if i < 2 {
				widgetItems = append(widgetItems, gin.H{
					"id":        d.ID,
					"name":      fmt.Sprintf("[在途交付] %s · %s", d.OrderNo, pendingKcp),
					"customer":  d.CustomerName,
					"owner":     d.TechLeadName,
					"stage":     "交付-" + d.PmpStage,
					"stayDays":  0,
					"amountWan": math.Round(d.ContractAmount/1000) / 10,
					"severity":  "warn",
				})
			}
		}
	}

	totalLabel := ""
	if showAmount {
		totalLabel = fmt.Sprintf(" · ¥%.1f万", totalWan)
	} else {
		for _, item := range widgetItems {
			delete(item, "amountWan")
		}
	}
	var sb strings.Builder
	sb.WriteString("【本月重点销售商机】\n")
	if len(projects) == 0 {
		sb.WriteString("当前权限范围内暂无在途销售商机。\n")
	} else {
		sb.WriteString(fmt.Sprintf("当前在途商机共 %d 个%s，其中必签/可控及重点冲刺项目 %d 个。\n", len(projects), totalLabel, keyOrMustCnt))
	}
	sb.WriteString("【交付在途与风险明细】\n")
	if len(risks) > 0 {
		sb.WriteString(fmt.Sprintf("当前未闭环交付风险共 %d 项，涉及 %d 个在途交付单，请优先跟进阻塞与高风险事项。", riskCount, len(deliveries)))
	} else if len(deliveries) > 0 {
		sb.WriteString(fmt.Sprintf("当前在途交付单 %d 个，暂无阻塞级风险登记，请持续盯紧 KCP 节点签认与终验进度。", len(deliveries)))
	} else {
		sb.WriteString("当前暂无在途交付风险单。")
	}

	text := sb.String()
	highlights := []gin.H{
		{"label": "重点在途商机", "value": fmt.Sprintf("%d 个%s", len(projects), totalLabel)},
		{"label": "必签/可控冲刺", "value": fmt.Sprintf("%d 个", keyOrMustCnt)},
		{"label": "交付风险/在途单", "value": fmt.Sprintf("%d 项风险 · %d 个在途", riskCount, len(deliveries))},
	}
	actions := []gin.H{}
	if showProjects {
		actions = append(actions, gin.H{"label": "查看项目", "type": "navigate", "target": "/application/sales/projectManage"})
	}
	if showDelivery {
		actions = append(actions, gin.H{"label": "查看交付", "type": "navigate", "target": "/application/consign/projectDeliveryOverview"})
	}

	payload := gin.H{
		"id":         "ai-agg-" + uuid.NewString(),
		"content":    text,
		"answer":     text,
		"mode":       "live_aggregate",
		"sourceTag":  "实时商机与交付风险汇总",
		"highlights": highlights,
		"bullets":    bullets,
		"actions":    actions,
		"sources":    []entry{},
		"hitCount":   len(projects) + len(deliveries),
		"card":       gin.H{"projects": len(projects), "deliveries": len(deliveries), "risks": riskCount},
		"timestamp":  time.Now().Format("15:04"),
	}
	if len(widgetItems) > 0 {
		payload["widget"] = gin.H{
			"type":  "project_alert_cards",
			"items": widgetItems,
		}
	}
	return payload, true, nil
}

func aiSources(db *gorm.DB, articles, live *bool) (bool, bool, error) {
	a := articles == nil || *articles
	l := live == nil || *live
	if db.Migrator().HasTable("ai_llm_configs") {
		var cfg llmConfigRow
		err := db.Table("ai_llm_configs").Select("include_company_articles,include_live_business_data").Where("id=?", "default").Take(&cfg).Error
		if err == nil {
			return a && cfg.IncludeCompanyArticles, l && cfg.IncludeLiveBusinessData, nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return false, false, err
		}
	}
	return a, l, nil
}

var roiQuestion = regexp.MustCompile(`(?i)人效|\broi\b|投入产出|人力成本`)

func (m module) chat(c *gin.Context) {
	m.chatWithModel(c, modelTransport)
}

func (m module) chatWithModel(c *gin.Context, transport http.RoundTripper) {
	var in struct {
		IncludeCompanyArticles  *bool  `json:"includeCompanyArticles"`
		AgentID                 string `json:"agentId"`
		IncludeLiveBusinessData *bool  `json:"includeLiveBusinessData"`
		Question                string `json:"question"`
		Query                   string `json:"query"`
		Message                 string `json:"message"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写问题")
		return
	}
	question := strings.TrimSpace(strings.Join([]string{in.Question, in.Query, in.Message}, " "))
	if question == "" || len(question) > 8192 {
		response.BadRequest(c, "请检查问题长度")
		return
	}
	if in.AgentID == "" {
		in.AgentID = "agent-personal"
	}
	u := shared.CurrentUser(c)
	ledger := func(agentID, mode string, hits int) error {
		if m.DB == nil || !m.db(c).Migrator().HasTable("ai_call_ledgers") {
			return nil
		}
		return m.db(c).Exec("INSERT INTO ai_call_ledgers(user_id,agent_id,mode,hit_count) VALUES(?,?,?,?)", u.ID, agentID, mode, hits).Error
	}

	if denyMsg := restrictedReason(m.db(c), u, question); denyMsg != "" {
		_ = ledger("", "blocked", 0)
		response.Fail(c, 403, 40301, denyMsg)
		return
	}

	var agent agentDBRow
	if err := agentScope(m.db(c), u).Select("id,name,prompt").Where("id=? AND enabled=?", in.AgentID, true).Take(&agent).Error; err != nil {
		_ = ledger("", "denied", 0)
		response.Forbidden(c, "智能体不可用")
		return
	}
	prompt := strings.TrimSpace(agent.Prompt)
	if prompt == "" {
		prompt = builtInAgentsCatalog[agent.ID].SystemPrompt
	}
	knowledgeOnly := strings.Contains(prompt, "仅根据知识库") || strings.Contains(prompt, "仅依据知识库") || strings.Contains(prompt, "只使用知识库") || strings.Contains(prompt, "仅限知识库")
	respond := func(local gin.H) {
		mode := local["mode"].(string)
		hits, _ := local["sources"].([]entry)
		text := local["answer"].(string)
		// 本地检索不回显管理员指令。按提示词设置控制资料范围、篇幅和引用。
		if !strings.HasPrefix(mode, "live_") && (strings.Contains(prompt, "简短") || strings.Contains(prompt, "简洁") || strings.Contains(prompt, "一句话")) {
			for i, ch := range text {
				if strings.ContainsRune("。！？\n", ch) {
					text = text[:i+len(string(ch))]
					break
				}
			}
		}
		if len(hits) > 0 && (strings.Contains(prompt, "注明来源") || strings.Contains(prompt, "标注出处")) {
			text += "\n来源：" + hits[0].Title
		}
		if agent.Prompt != "" && text == "未找到相关知识" {
			text = redact(agent.Name) + "未找到相关知识"
		}
		// 私有或部门知识命中时保留本地答案，避免无上下文的外部回答覆盖原始依据。
		if (!knowledgeOnly || len(hits) > 0) && (len(hits) == 0 || hits[0].Visibility == "public") && restrictedReason(nil, &shared.AuthUser{}, question) == "" {
			if answer, configured := m.modelAnswer(c.Request.Context(), m.db(c), transport, prompt, question, hits); configured {
				mode = "custom_fallback"
				if answer != "" && restrictedReason(m.db(c), u, answer) == "" {
					mode = "custom_api"
					if strings.HasPrefix(local["mode"].(string), "live_") {
						text += "\n" + answer
					} else {
						text = answer
					}
					local["localMode"], local["mode"] = local["mode"], mode
					local["sourceTag"] = "模型问答"
				}
			}
		}
		local["content"], local["answer"] = text, text
		result(c, local, ledger(in.AgentID, mode, local["hitCount"].(int)))
	}
	articles, live, err := aiSources(m.db(c), in.IncludeCompanyArticles, in.IncludeLiveBusinessData)
	if err != nil {
		result(c, nil, err)
		return
	}
	if knowledgeOnly {
		live, articles = false, false
	}
	if live && roiQuestion.MatchString(question) && isHR(u) && m.Features.IsEnabled(c.Request.Context(), "hr.core") && m.Features.IsEnabled(c.Request.Context(), "hr.talent") {
		rows, e := loadROI(m.db(c))
		if e != nil {
			result(c, nil, e)
			return
		}
		cost, output, avg := roiTotals(rows)
		answer := fmt.Sprintf("在职员工中有 %d 人计入人效统计，年化成本 %.2f 万元，本年新签合同实收 %.2f 万元。", len(rows), cost/10000, output/10000)
		if cost > 0 {
			answer += fmt.Sprintf("投入产出比为 %.2f 倍。", avg)
		}
		result(c, gin.H{"answer": answer, "content": answer, "mode": "live_roi", "sourceTag": "组织人效", "hitCount": len(rows),
			"actions": []gin.H{{"label": "查看组织人效", "type": "navigate", "target": "/application/hr/compensation"}},
			"card":    gin.H{"totalAnnualCostWan": cost / 10000, "totalAttributedWan": output / 10000, "avgRoiMultiple": avg}}, ledger(in.AgentID, "live_roi", len(rows)))
		return
	}
	if live && in.AgentID == "agent-personal" && (strings.Contains(question, "待办") || strings.Contains(strings.ToLower(question), "todo")) &&
		m.Features.IsEnabled(c.Request.Context(), "sales.priceApproval") && m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "workflow.todo", "view") {
		reply, e := m.todoReply(c, u)
		if e != nil {
			result(c, nil, e)
			return
		}
		respond(reply)
		return
	}
	if live && isSalesDeliverySummaryQuery(question) {
		if agg, ok, err := m.buildSalesDeliveryAggregate(c, u); err != nil {
			_ = ledger(in.AgentID, "error", 0)
			result(c, nil, err)
			return
		} else if ok {
			respond(agg)
			return
		}
	}

	hits, mode, err := m.search(c, u, in.AgentID, redact(question), articles, 5)
	if err != nil {
		_ = ledger(in.AgentID, "error", 0)
		result(c, nil, err)
		return
	}
	card := gin.H{}
	if live {
		card, err = m.summary(c, u)
	}
	if err != nil {
		_ = ledger(in.AgentID, "error", 0)
		result(c, nil, err)
		return
	}

	answer := ""
	highlights := []gin.H{}
	var facts []string
	for _, field := range []struct{ key, label string }{{"customers", "可见客户"}, {"projects", "在途商机"}} {
		if count, exists := card[field.key]; exists {
			highlights = append(highlights, gin.H{"label": field.label, "value": fmt.Sprint(count)})
			facts = append(facts, fmt.Sprintf("%s %v 个", field.label, count))
		}
	}
	if len(hits) > 0 {
		answer = hits[0].Content
	} else if kb, ok := m.matchBuiltInKnowledge(m.db(c), u, in.AgentID, question); ok && (!knowledgeOnly || kb.AgentID == in.AgentID) {
		answer = kb.Answer
		var kbHighlights []gin.H
		for _, h := range kb.Highlights {
			kbHighlights = append(kbHighlights, gin.H{"label": h.Label, "value": h.Value})
		}
		var kbActions []gin.H
		if kb.ActionLabel != "" && kb.ActionType != "" {
			act := gin.H{"label": kb.ActionLabel, "type": kb.ActionType}
			if kb.ActionTarget != "" {
				act["target"] = kb.ActionTarget
			}
			kbActions = append(kbActions, act)
		}
		resp := gin.H{
			"id":         "ai-kb-" + uuid.NewString(),
			"content":    answer,
			"answer":     answer,
			"mode":       mode,
			"sourceTag":  kb.Category + " · 制度知识",
			"highlights": kbHighlights,
			"actions":    kbActions,
			"sources":    []entry{{ID: kb.ID, AgentID: kb.AgentID, Title: kb.Title, Content: kb.Answer, Answer: kb.Answer, Category: kb.Category, Visibility: "public"}},
			"hitCount":   1,
			"card":       card,
			"timestamp":  time.Now().Format("15:04"),
		}
		if kb.ID == "hr-salary" {
			resp["widget"] = gin.H{"type": "salary_breakdown"}
		} else if kb.ID == "hr-probation" {
			resp["widget"] = gin.H{"type": "probation_readiness"}
		}
		respond(resp)
		return
	} else if len(facts) > 0 {
		answer = strings.Join(facts, "，")
	} else {
		answer = "未找到相关知识"
	}

	respond(gin.H{
		"content":    answer,
		"answer":     answer,
		"mode":       mode,
		"sources":    hits,
		"hitCount":   len(hits),
		"card":       card,
		"highlights": highlights,
		"timestamp":  time.Now().Format("15:04"),
	})
}

func (m module) matchBuiltInKnowledge(db *gorm.DB, u *shared.AuthUser, agentID, question string) (knowledgeItem, bool) {
	qLower := strings.ToLower(strings.TrimSpace(question))
	if qLower == "" {
		return knowledgeItem{}, false
	}
	visible := m.visibleDefaults(db, u)
	bestScore := 0
	var best knowledgeItem
	for aid, meta := range builtInAgentsCatalog {
		bonus := 0
		if aid == agentID {
			bonus = 4
		}
		for _, kb := range meta.KnowledgeItems {
			if !visible[kb.ID] {
				continue
			}
			if !u.IsAdmin && restrictedReason(nil, u, kb.Title+" "+kb.Answer) != "" && kb.ID != "hr-salary" {
				continue
			}
			score := 0
			for _, kw := range kb.Keywords {
				k := strings.ToLower(strings.TrimSpace(kw))
				if k != "" && strings.Contains(qLower, k) {
					if len([]rune(k)) >= 3 {
						score += 6
					} else {
						score += 4
					}
				}
			}
			if strings.Contains(qLower, strings.ToLower(kb.Title)) {
				score += 10
			}
			if score > 0 {
				score += bonus
				if score > bestScore {
					bestScore = score
					best = kb
				}
			}
		}
	}
	return best, bestScore >= 6
}

func (m module) ragSearch(c *gin.Context) {
	var in struct {
		IncludeArticles *bool  `json:"includeArticles"`
		AgentID         string `json:"agentId"`
		Question        string `json:"question"`
		Query           string `json:"query"`
		Message         string `json:"message"`
		TopK            int    `json:"topK"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写检索内容")
		return
	}
	query := strings.TrimSpace(strings.Join([]string{in.Question, in.Query, in.Message}, " "))
	if query == "" || len(query) > 8192 {
		response.BadRequest(c, "请检查检索长度")
		return
	}
	u := shared.CurrentUser(c)
	ledger := func(agentID, mode string, hits int) error {
		if m.DB == nil || !m.db(c).Migrator().HasTable("ai_call_ledgers") {
			return nil
		}
		return m.db(c).Exec("INSERT INTO ai_call_ledgers(user_id,agent_id,mode,hit_count) VALUES(?,?,?,?)", u.ID, agentID, mode, hits).Error
	}

	if denyMsg := restrictedReason(m.db(c), u, query); denyMsg != "" {
		_ = ledger("", "blocked", 0)
		response.Fail(c, 403, 40301, denyMsg)
		return
	}

	agentID := strings.TrimSpace(in.AgentID)
	if agentID != "" && agentID != "all" {
		var n int64
		if err := agentScope(m.db(c), u).Where("id=? AND enabled=?", agentID, true).Count(&n).Error; err != nil || n != 1 {
			_ = ledger("", "denied", 0)
			response.Forbidden(c, "智能体不可用")
			return
		}
	} else {
		agentID = ""
	}

	articles, _, err := aiSources(m.db(c), in.IncludeArticles, nil)
	if err != nil {
		result(c, nil, err)
		return
	}
	limit := in.TopK
	if limit <= 0 || limit > 10 {
		limit = 5
	}
	query = redact(query)
	hits, mode, err := m.search(c, u, agentID, query, articles, limit)
	if err != nil {
		_ = ledger(agentID, "error", 0)
		result(c, nil, err)
		return
	}

	today := time.Now().Format("2006-01-02")
	formatted := make([]gin.H, 0, len(hits))
	for i, h := range hits {
		agentName := h.AgentID
		if meta, ok := builtInAgentsCatalog[h.AgentID]; ok {
			agentName = meta.Name
		}
		sourceType, category, updated := "knowledge", "知识库", today
		if h.SourceType == "article" {
			sourceType, category, agentName, updated = "article", h.Category, "企业公告", h.UpdatedAt
		}
		snippet := strings.ReplaceAll(h.Content, "\n", " ")
		if runes := []rune(snippet); len(runes) > 120 {
			snippet = string(runes[:120])
		}
		score := 92 - i*6
		if score < 55 {
			score = 55
		}
		formatted = append(formatted, gin.H{
			"id":           h.ID,
			"agentId":      h.AgentID,
			"agentName":    agentName,
			"category":     category,
			"title":        h.Title,
			"snippet":      snippet,
			"score":        score,
			"sourceType":   sourceType,
			"matchedTerms": []string{query},
			"updatedAt":    updated,
		})
	}

	if len(formatted) == 0 {
		visible := m.visibleDefaults(m.db(c), u)
		qLower := strings.ToLower(query)
		for aid, meta := range builtInAgentsCatalog {
			if agentID != "" && aid != agentID {
				continue
			}
			for _, kb := range meta.KnowledgeItems {
				if !visible[kb.ID] {
					continue
				}
				if !u.IsAdmin && restrictedReason(nil, u, kb.Title+" "+kb.Answer) != "" && kb.ID != "hr-salary" {
					continue
				}
				matched := []string{}
				score := 0
				if strings.Contains(strings.ToLower(kb.Title), qLower) || strings.Contains(qLower, strings.ToLower(kb.Title)) {
					score += 48
					matched = append(matched, kb.Title)
				}
				for _, kw := range kb.Keywords {
					k := strings.ToLower(kw)
					if k != "" && (strings.Contains(qLower, k) || strings.Contains(k, qLower)) {
						score += 24
						matched = append(matched, kw)
					}
				}
				if score == 0 && strings.Contains(strings.ToLower(kb.Answer), qLower) {
					score = 62
					matched = append(matched, query)
				}
				if score >= 24 {
					if score > 96 {
						score = 96
					}
					snippet := strings.ReplaceAll(kb.Answer, "\n", " ")
					if runes := []rune(snippet); len(runes) > 120 {
						snippet = string(runes[:120])
					}
					formatted = append(formatted, gin.H{
						"id":           kb.ID,
						"agentId":      aid,
						"agentName":    meta.Name,
						"category":     kb.Category,
						"title":        kb.Title,
						"snippet":      snippet,
						"score":        score,
						"sourceType":   "knowledge",
						"matchedTerms": matched,
						"updatedAt":    kb.UpdatedAt,
					})
					hits = append(hits, entry{
						ID:         kb.ID,
						AgentID:    aid,
						Title:      kb.Title,
						Content:    kb.Answer,
						Answer:     kb.Answer,
						Category:   kb.Category,
						Visibility: "public",
					})
				}
			}
		}
		sort.SliceStable(formatted, func(i, j int) bool {
			return formatted[i]["score"].(int) > formatted[j]["score"].(int)
		})
		byID := map[string]entry{}
		for _, h := range hits {
			byID[h.ID] = h
		}
		for i, item := range formatted {
			hits[i] = byID[item["id"].(string)]
		}
	}
	if len(formatted) > limit {
		formatted = formatted[:limit]
		hits = hits[:limit]
	}
	answer := "未找到相关知识"
	if len(hits) > 0 {
		answer = hits[0].Content
	}
	err = ledger(agentID, mode, len(hits))
	result(c, gin.H{
		"answer":   answer,
		"mode":     mode,
		"sources":  hits,
		"hits":     formatted,
		"hitCount": len(hits),
	}, err)
}
