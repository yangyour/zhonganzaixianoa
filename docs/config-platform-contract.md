# 全系统配置化升级 — 权威全栈接口契约与文件分工规范

> 本契约由指挥官会话统一制定，作为 **后端 Codex (`gpt-6.3-astra` high fast)** 与 **5 个前端独立新会话 (`gemini-4-neon-high`)** 的唯一对齐基准。
> **最高红线**：
> 1. **严禁越界改文件**：每个会话/轨道仅允许修改自己名下的独占文件；
> 2. **严格遵守根目录 `AGENTS.md`**：前端严禁顶部大号 `<h1>` 标题横幅与废话副标题，操作按钮并入单行 `FilterToolbar` 右侧，复用 `StripeKit`（`MetricBand`/`FilterToolbar`/`SegmentedTabs`/`SurfaceCard`/`DataTableCard`/`Drawer`/`Modal`），统一商务钴蓝 `#2356D8` 与冷铂色系 `#F3F6FA`/`#F7F9FC`/`#FFFFFF`，严禁卡片套卡片、严禁 PRD/研发腔文案；
> 3. **后端响应格式统一**：Go 后端统一通过 `response.OK(c, data)` 返回 `{ code: 0, message: "ok", data }`，错误用 `response.BadRequest`/`Forbidden`/`NotFound`/`ServerError`，所有 JSON 字段统一 **camelCase**；
> 4. **双模式兼容**：前端 API 层在 `API_MODE === 'remote'` 时走真实 Go 接口，在 `API_MODE === 'mock'` 时提供真实可交互的本地兜底状态，严禁空壳或报错；
> 5. **SQL 迁移编号严格独占**：`052` (Track B1)、`053` (Track B2)、`054` (Track B3)、`055` & `056` (Track B4)，全部使用 `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` 保证可重入幂等。

---

## 一、全站共享接口与通用数据模型

### 1.1 全员只读通讯录选项（Track B2 实现，全站前端 `src/services/api/staffDirectory.api.ts` 消费）
- `GET /api/v1/org/staff-options?keyword=&deptId=&onlyActive=true`
- **鉴权**：任意已登录用户（不要求管理员）
- **响应 `data`**：`StaffOptionItem[]`
```ts
export interface StaffOptionItem {
  id: string;        // e.g. "user:admin"
  username: string;
  name: string;
  deptId: string;
  deptName: string;
  title: string;     // 岗位/职位
  roleName: string;
  isDeptLead: boolean;
  active: boolean;
}
```

### 1.2 全员只读运行时配置 / 字典 / 菜单（Track B2 实现，Session 2 接入 `OAStoreContext`/`AppShell`）
- `GET /api/v1/runtime/dictionaries?codes=code1,code2`（不传 `codes` 则返回全部启用的常用字典）
  - **响应 `data`**：`Record<string, RuntimeDictItem[]>`
  ```ts
  export interface RuntimeDictItem {
    code: string;
    label: string;
    value: string;
    sortOrder: number;
    tagColor?: string;
  }
  ```
- `GET /api/v1/runtime/menus`
  - **响应 `data`**：`RuntimeMenuItem[]`（来自 `sys_menus` 中 `status = 'enabled'`，按 `sort_order` 升序）
  ```ts
  export interface RuntimeMenuItem {
    id: string;
    parentId: string | null;
    menuKey: string;   // 对应 navigation.ts 中 module.id / group.key / leaf.key 或 perms 标识
    name: string;      // 后台改名后的最新名称
    path: string;
    icon: string;
    sortOrder: number;
    visible: boolean;
    menuType: 'M' | 'C' | 'F';
  }
  ```
- `GET /api/v1/runtime/settings`
  - **响应 `data`**：
  ```ts
  export interface RuntimePublicSettings {
    watermarkEnabled: boolean;
    companyName: string;
    maxFileSizeMb: number;
    renewalNoticeDays: number;
    defaultMarginRedlinePct: number;
    kcpRequiredGrades: string[];
    contractPrefix: string;
    defaultWorkflowSlaHours: number;
    poolRecycleDays: number;
  }
  ```
- **同时升级 `GET /api/v1/auth/me` 与 `POST /api/v1/auth/login`**：返回体顶层及 `user` 附带 `watermarkEnabled: boolean`（来自 `sys_settings.watermark_enabled`）。

### 1.3 站内通知收件箱（Track B2 实现，迁移 `053`，Session 2 接入顶栏铃铛）
- `GET /api/v1/notifications?category=&unreadOnly=false&limit=50`
  - `category`: `'' | 'workflow' | 'urge' | 'alert' | 'system'`
  - **响应 `data`**：
  ```ts
  export interface NotificationListResponse {
    unreadCount: number;
    items: NotificationItem[];
  }
  export interface NotificationItem {
    id: string;
    category: 'workflow' | 'urge' | 'alert' | 'system';
    title: string;
    content: string;
    bizType: string;
    bizId: string;
    linkPath: string;
    isRead: boolean;
    createdAt: string;
  }
  ```
- `POST /api/v1/notifications/:id/read`
- `POST /api/v1/notifications/read-all`

### 1.4 队列与后台运维监控（Track B2 + 复用现有 `hrai` ERP Outbox，Session 2 接入 `IntegrationMonitorPage`）
- 复用已有：
  - `GET /api/v1/integrations/erp/outbox?status=`
  - `POST /api/v1/integrations/erp/retry/:id`
- 新增（Track B2，`admin` 权限）：
  - `GET /api/v1/admin/monitor/events?limit=80`（汇总 `wf_event_outbox` + `sys_notification_deliveries` 最近投递记录与统计）
  - `POST /api/v1/admin/monitor/workflow-events/:instanceId/retry`（调用流程事件重推）
  - `GET /api/v1/admin/configs/binding-status`（返回每个 `sys_configs.config_key` 的实时消费模块列表与是否生效状态 `bound: boolean`, `consumers: string[]`）

---

## 二、Stream 1 — 流程配置中心（Track B1 后端 `052` + Session 1 前端）

### 2.1 数据库扩展（`server/migrations/052_workflow_designer.sql`）
- 扩展 `wf_templates`：
  - `enabled boolean NOT NULL DEFAULT true`
  - `hidden boolean NOT NULL DEFAULT false`
  - `is_builtin boolean NOT NULL DEFAULT true`
  - `version int NOT NULL DEFAULT 1`
  - `form_schema jsonb NOT NULL DEFAULT '[]'`
  - `allow_self_select_cc boolean NOT NULL DEFAULT true`
  - `timeout_action text NOT NULL DEFAULT 'remind'` (`'none' | 'remind' | 'auto_escalate'`)
  - `updated_by text NOT NULL DEFAULT ''`
  - `updated_at timestamptz NOT NULL DEFAULT now()`
- 扩展 `wf_templates.nodes_json` 单节点向后兼容结构：
```ts
export type WorkflowAssigneeType =
  | 'USER'           // 指定成员 (assignees[])
  | 'ROLE'           // 指定角色 (roleIds[])
  | 'POST'           // 指定岗位 (postNames[])
  | 'DEPT_LEAD'      // 发起人部门负责人
  | 'DIRECT_MANAGER' // 发起人直属上级
  | 'INITIATOR_SELECT'; // 发起人自选

export interface WorkflowNodeCondition {
  field: 'amount' | 'marginBelowRedline' | 'urgent';
  operator: '>=' | '>' | '<=' | '<' | '==' ;
  value: number | boolean | string;
}

export interface WorkflowNodeConfig {
  id?: string;
  label: string;
  role?: string;
  type: 'START' | 'SUBMIT' | 'APPROVE' | 'CC' | 'END';
  assigneeType?: WorkflowAssigneeType; // 默认 USER（兼容旧数据）
  assignees?: Array<{ id: string; name: string }>;
  roleIds?: string[];
  postNames?: string[];
  signMode?: 'AND' | 'OR';             // 默认 AND 会签；OR 或签一人通过即推进
  condition?: WorkflowNodeCondition | null; // 可选触发条件，不满足则自动跳过该节点
  slaHours?: number;                   // 可选节点级时限，缺省用模板/全局
}

export interface WorkflowFormFieldConfig {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'date' | 'switch';
  required?: boolean;
  placeholder?: string;
  options?: string[];
  unit?: string;
}

export interface WorkflowTemplateAdminDTO {
  code: string;
  name: string;
  category: string;
  description: string;
  slaHours: number;
  isHot: boolean;
  sortOrder: number;
  featureKey: string;
  enabled: boolean;
  hidden: boolean;
  isBuiltin: boolean;
  version: number;
  allowSelfSelectCc: boolean;
  timeoutAction: 'none' | 'remind' | 'auto_escalate';
  nodes: WorkflowNodeConfig[];
  formSchema: WorkflowFormFieldConfig[];
  instanceCount?: number;
  runningCount?: number;
  updatedBy?: string;
  updatedAt?: string;
}
```

### 2.2 流程配置管理接口（Track B1，需管理员权限）
- `GET /api/v1/admin/workflows/templates` — 返回全部 `WorkflowTemplateAdminDTO[]`（含已停用/隐藏、统计实例数与运行中数量）
- `POST /api/v1/admin/workflows/templates` — 新建流程模板（校验 `code` 唯一、至少含 START/SUBMIT/END 且至少 1 个 APPROVE 节点）
- `PUT /api/v1/admin/workflows/templates/:code` — 更新模板元信息/节点拓扑/动态表单/启停/隐藏/超时策略，自动 `version = version + 1` 并记录审计日志
- `DELETE /api/v1/admin/workflows/templates/:code` — 仅非内置且无运行中实例可删除，内置模板请改 `enabled=false`
- `POST /api/v1/admin/workflows/templates/:code/clone` — 克隆模板为自定义模板
- `POST /api/v1/admin/workflows/templates/:code/preview-route` — 路由仿真接口：
  - 请求：`{ initiatorId: string, amount?: number, marginBelowRedline?: boolean, urgent?: boolean }`
  - 响应：`{ matchedNodes: Array<{ index: number, label: string, type: string, signMode: string, skipped: boolean, skipReason?: string, resolvedAssignees: Array<{ id: string, name: string }> }> }`
- **同步升级运行时接口**：
  - `GET /api/v1/workflows/templates`：过滤 `enabled = true AND hidden = false`，并把 `formSchema`、`allowSelfSelectCc`、`nodes` 返回给前端。
  - `POST /api/v1/workflows/instances`：动态解析 `assigneeType`（`USER`/`ROLE`/`POST`/`DEPT_LEAD`/`DIRECT_MANAGER`/`INITIATOR_SELECT`）、评估 `condition` 自动跳过不满足节点、支持 `OR` 或签（一人审批同意即取消同节点其他待办并推进）、支持发起人自选 `ccUserIds`、模板 `sla_hours <= 0` 时回落读取 `sys_configs['workflow.default_sla_hours']`。
  - 后台定时 SLA 扫描（每 5 分钟检查超时未处理 `wf_tasks`，写入 `sys_notifications` 催办提醒，幂等去重）。

---

## 三、Stream 3 — 业务规则中心（Track B3 后端 `054` + Session 3 前端）

### 3.1 通用业务规则存储表（`054_business_rules_center.sql`）
- `sys_business_rule_sets(rule_key text PRIMARY KEY, rule_name text, payload jsonb NOT NULL, version int NOT NULL DEFAULT 1, updated_by text, updated_at timestamptz)`
- 统一读写接口：
  - `GET /api/v1/admin/rules/sets/:key` / `PUT /api/v1/admin/rules/sets/:key`（管理员读写，`key` ∈ `pricing` / `commerce` / `delivery` / `serviceticket` / `crm` / `calendar` / `hr` / `kpi`）
  - `GET /api/v1/rules/public/:key`（已登录全员只读，用于前端业务表单消费最新规则！）

### 3.2 毛利红线矩阵 & 报价规则（Track B3）
- 复用已有表 `sys_margin_redlines(id, product_line, vendor_brand, min_margin_rate, enabled, remark, updated_at)`：
  - `GET /api/v1/admin/rules/margin-redlines` -> `MarginRedlineItem[]`
  - `POST /api/v1/admin/rules/margin-redlines`
  - `PUT /api/v1/admin/rules/margin-redlines/:id`
  - `DELETE /api/v1/admin/rules/margin-redlines/:id`
  - `GET /api/v1/sales/margin-redlines`（已登录全员只读，供报价单计算页消费）
  ```ts
  export interface MarginRedlineItem {
    id: string;
    productLine: string;   // '' 表示全产品线默认
    vendorBrand: string;   // '' 表示全品牌默认
    minMarginPct: number;  // 百分比，如 18 表示 18%（后端换算 0.1800）
    enabled: boolean;
    remark: string;
    updatedAt?: string;
  }
  ```
- `rule_key = 'pricing'` 载荷结构：
  ```ts
  export interface PricingRuleSet {
    defaultMarginRedlinePct: number;      // 默认 18（同步写 sys_configs.sales.margin.redline_pct）
    specialDiscountThresholdPct: number;  // 默认 80（8折触发特价）
    defaultTaxRate: number;               // 默认 13
    taxRateOptions: number[];             // 默认 [13, 9, 6, 0]
    requireVoucherForSpecial: boolean;    // 特价是否必传原厂批文
    businessTypeOptions: string[];        // ['自产','过单']
    serviceTypeOptions: string[];         // ['我司服务','原厂服务','总代服务','第三方服务','无服务']
    paymentTermPresets: string[];         // ['30%预付/60%到货/10%验收','货到30天全款','100%预付']
  }
  ```

### 3.3 全局单号编码规则引擎（Track B3，表 `sys_numbering_rules`）
- `GET /api/v1/admin/rules/numbering` -> `NumberingRuleItem[]`
- `PUT /api/v1/admin/rules/numbering/:bizType`
- `POST /api/v1/admin/rules/numbering/:bizType/preview` -> `{ sample: string }`
```ts
export interface NumberingRuleItem {
  bizType: string;     // sales_contract | purchase_contract | renewal_contract | price_approval | delivery_order | test_order | ticket_400 | workflow | employee_no
  bizName: string;
  prefix: string;      // e.g. "ZA-XS"
  dateFormat: string;  // "YYYYMMDD" | "YYYYMM" | "YYYY" | "NONE"
  separator: string;   // "-" | "" | "_"
  seqDigits: number;   // 4..8
  samplePreview: string;
  updatedAt?: string;
}
```

### 3.4 合同模板与商务财务规则（Track B3，表 `sys_contract_templates` + `rule_key = 'commerce'`）
- `GET /api/v1/admin/rules/contract-templates` -> `ContractTemplateItem[]`
- `POST /api/v1/admin/rules/contract-templates`
- `PUT /api/v1/admin/rules/contract-templates/:id`
- `DELETE /api/v1/admin/rules/contract-templates/:id`
- `GET /api/v1/commerce/contract-templates`（已登录全员只读，供 `StandardContractPreviewModal` 消费）
```ts
export interface ContractTemplateItem {
  id: string;
  code: string;              // 'sales' | 'service' | custom
  name: string;
  templateType: 'sales' | 'service' | 'custom';
  isDefault: boolean;
  enabled: boolean;
  companyName: string;       // 我方签约主体
  taxNo: string;             // 统一社会信用代码/税号
  bankName: string;          // 开户行
  bankAccount: string;       // 银行账号
  sealText: string;          // 印章文字
  sealCode: string;          // 防伪编码
  paymentMilestones: Array<{ name: string; ratio: number; trigger: string }>;
  clauses: Array<{ title: string; content: string }>;
  updatedAt?: string;
}
export interface CommerceRuleSet {
  overdueWarningDays: number;           // 默认 7
  purchaseOverdueWarningDays: number;   // 默认 7
  defaultInvoiceType: string;           // '数电专票 13%'
  invoiceTypeOptions: Array<{ label: string; taxRate: number }>;
  warehouseOptions: string[];           // ['深圳总部主仓','华东分仓','项目直发仓']
  warrantyYearOptions: number[];        // [1, 2, 3, 5]
}
```

### 3.5 原厂品牌与保级门槛主数据（Track B3，复用表 `sys_upstream_vendors`）
- `GET /api/v1/admin/rules/vendors` -> `VendorMasterItem[]`
- `POST /api/v1/admin/rules/vendors`
- `PUT /api/v1/admin/rules/vendors/:code`
- `DELETE /api/v1/admin/rules/vendors/:code`
- `GET /api/v1/rules/public/vendors`（全员只读，供目标/资产/项目下拉统一消费）
```ts
export interface VendorMasterItem {
  vendorCode: string;
  displayName: string;
  aliases: string[];
  tierTargetAmount: number;    // 代理保级产值门槛（元）
  requiredCertsCount: number;  // 代理持证人数门槛
  isStrategic: boolean;
  sortOrder: number;
  enabled: boolean;
}
```

---

## 四、Stream 4 — 交付 PMP / 400·MSP SLA / CRM 规则（Track B4 后端 `055` + Session 4 前端）

- `rule_key = 'delivery'`（`GET/PUT /api/v1/admin/rules/sets/delivery` & `/api/v1/rules/public/delivery`）：
  ```ts
  export interface DeliveryRuleSet {
    kcpRequiredGrades: string[];            // 默认 ['SS','S','A']，同步 sys_configs
    gradeThresholdsWan: { ss: number; s: number; a: number }; // 默认 200 / 100 / 50
    requireReviewApprovalBeforePush: boolean; // 复核前是否强制走 wf_delivery
    riskNoticeTitles: string[];             // 高/阻塞风险自动传阅岗位列表
    deliveryChecklist: Array<{ key: string; stage: '启动'|'执行'|'收尾'; label: string; required: boolean }>;
    testChecklist: Array<{ key: string; stage: '启动'|'执行'|'收尾'; label: string; required: boolean }>;
  }
  ```
- `rule_key = 'serviceticket'`（`GET/PUT /api/v1/admin/rules/sets/serviceticket` & `/api/v1/rules/public/serviceticket`）：
  ```ts
  export interface ServiceTicketRuleSet {
    slaByPriority: Array<{
      priority: '紧急' | '高优' | '常规';
      responseMinutes: number;  // e.g. 15 / 30 / 120
      resolveHours: number;     // e.g. 4 / 8 / 24
    }>;
    categories: string[];
    mspCategories: string[];
    quickReplies: string[];
    defaultAssigneeId: string;
    defaultAssigneeName: string;
    warrantyNoticeDays: number; // 默认 90
  }
  ```
  - 后端 `055` 迁移给 `srv_tickets_400` 补充 `response_deadline_at timestamptz`、`resolve_deadline_at timestamptz`、`first_responded_at timestamptz`，列表/详情响应增加 `responseDeadlineAt`、`resolveDeadlineAt`、`firstRespondedAt`、`slaStatus` (`'NORMAL'|'WARNING'|'OVERDUE'|'MET'`)、`slaRemainingMinutes`！
- `rule_key = 'crm'`（`GET/PUT /api/v1/admin/rules/sets/crm` & `/api/v1/rules/public/crm`）：
  ```ts
  export interface CrmChannelRuleSet {
    customerSilenceDays: number;     // 沉默客户预警天数，默认 30
    leadRecycleDays: number;         // 线索超期提醒/回收天数，默认 30（同步 sys_configs.sales.pool.recycle_days）
    channelInactiveWarnDays: number; // 渠道未回访预警，默认 14
    channelRebateRates: Array<{ level: string; rebatePct: number; defaultTargetWan: number; creditDays: number }>;
  }
  ```

---

## 五、Stream 5 — 通用工作日历 / HR / KPI 规则 + AI 智能体闭环（Track B4 后端 `056` + Session 5 前端）

- **通用工作日历（迁移 `056`，表 `sys_work_calendar_days`）**：
  - `GET /api/v1/rules/public/calendar?year=2026` -> `WorkCalendarPayload`
  - `PUT /api/v1/admin/rules/calendar`（管理员保存整年节假日/调休工作日 + 日报规则）
  ```ts
  export interface WorkCalendarDay {
    date: string;      // YYYY-MM-DD
    dayType: 'HOLIDAY' | 'WORKDAY'; // HOLIDAY=法定节假日(调休放假), WORKDAY=周末调休上班
    label: string;     // 如 "元旦"、"春节调休"
  }
  export interface WorkCalendarPayload {
    year: number;
    days: WorkCalendarDay[];
    dailyReportDeadline: string;      // 如 "20:00"
    dailyReportBackfillDays: number;  // 允许补填天数，默认 7（0=不限制）
    autoRemindMissingReport: boolean;
  }
  ```
- `rule_key = 'hr'`（`GET/PUT /api/v1/admin/rules/sets/hr` & `/api/v1/rules/public/hr`）：
  ```ts
  export interface HrRuleSet {
    probationMonthsDefault: number;       // 默认 3
    certExpiryWarnDays: number;           // 证书临期预警天数，默认 120
    certExpiryCriticalDays: number;       // 紧急预警天数，默认 30
    annualLeaveTiers: Array<{ minYears: number; days: number }>; // [{0,5},{10,10},{20,15}]
    perfGradeThresholds: Array<{ grade: string; minScore: number; targetRatioPct: number }>;
    nineBoxCutoffs: { compHigh: number; compMid: number; perfHighGrades: string[]; perfMidGrades: string[] };
    competencyWeights: number[];          // 5 项权重和为 100，默认 [20,20,20,20,20]
  }
  ```
- `rule_key = 'kpi'`（`GET/PUT /api/v1/admin/rules/sets/kpi` & `/api/v1/rules/public/kpi`）：
  ```ts
  export interface KpiRuleSet {
    maxUncappedRatePct: number;           // 不封顶上限，默认 130
    coverageAlertMultiplier: number;      // 必签覆盖预警线，默认 1.5
    enforceBaselineFloor: boolean;        // 是否对所有配置了 baseline 的指标启用基线归零
    gradeBands: Array<{ grade: string; minScore: number; color: string }>; // S>=100, A>=90, B+>=80, B>=70, C<70
  }
  ```
- **AI 智能体补齐（Track B4 `hrai/`）**：
  - `POST /api/v1/ai/knowledge/reindex`（管理员触发全量重建缺失向量，返回 `{ processed, failed, remaining }`）
  - `PUT/POST /api/v1/ai/agents` 支持读写 `deptId`；`POST/PUT /api/v1/ai/knowledge` 支持读写 `visibility` (`'public' | 'department' | 'private'`)；
  - `PUT /api/v1/ai/llm-config` 支持 `allowPrivateNetwork: boolean`（允许管理员显式开启内网私有化模型接入）；
  - `/api/v1/ai/chat` 真实读取并应用 `ai_agent_profiles.prompt`（系统提示词）并支持外部 LLM 结合脱敏上下文做真实问答生成！

---

## 六、前端 5 会话与后端 4 轨道文件独占矩阵（严禁越界）

| 执行单元 | 独占可改目录/文件 |
| :--- | :--- |
| **前端会话 1 (Neon High)** | `src/services/api/workflowConfig.api.ts`, `src/pages/admin/WorkflowConfigStudioPage.tsx`, `src/components/workflow/WorkflowNodeEditor.tsx`, `src/services/api/workflow.api.ts`, `src/pages/workflow/WorkflowCenterPage.tsx`, `src/components/workflow/WorkflowDetailDrawer.tsx`, `src/components/workflow/StartWorkflowDrawer.tsx` |
| **前端会话 2 (Neon High)** | `src/services/api/runtimeConfig.api.ts`, `src/pages/admin/IntegrationMonitorPage.tsx`, `src/pages/admin/AdminConfigManagePage.tsx`, `src/pages/admin/AdminMenuManagePage.tsx`, `src/components/common/NotificationInboxDrawer.tsx`, `src/components/layout/AppShell.tsx`, `src/store/OAStoreContext.tsx`, `src/pages/synergy/InfoReleasePage.tsx` |
| **前端会话 3 (Neon High)** | `src/services/api/businessRules.api.ts`, `src/pages/admin/BusinessRulesCenterPage.tsx`, `src/components/admin/rules/MarginPricingRulesTab.tsx`, `src/components/admin/rules/NumberingRulesTab.tsx`, `src/components/admin/rules/ContractCommerceRulesTab.tsx`, `src/components/admin/rules/VendorMatrixRulesTab.tsx`, `src/services/api/pricing.api.ts`, `src/components/commerce/StandardContractPreviewModal.tsx` |
| **前端会话 4 (Neon High)** | `src/components/admin/rules/DeliverySlaRulesTab.tsx`, `src/services/api/delivery.api.ts`, `src/pages/consign/PmpDeliveryBoardPage.tsx`, `src/services/api/serviceTicket.api.ts`, `src/pages/consign/ServiceTicketHubPage.tsx`, `src/pages/crm/SalesLeadsPage.tsx`, `src/pages/channel/ChannelManagePage.tsx` |
| **前端会话 5 (Neon High)** | `src/components/admin/rules/WorkCalendarRulesTab.tsx`, `src/components/ai/AiAgentConfigPanel.tsx`, `src/services/api/aiAssistant.api.ts`, `src/services/api/analyticsKpi.api.ts`, `src/pages/analytics/KpiManagePage.tsx`, `src/pages/analytics/SalesTargetBoardPage.tsx`, `src/pages/analytics/KaClientTargetPage.tsx`, `src/pages/hr/HrCoreOperationsPages.tsx`, `src/pages/hr/TalentReviewPortraitPage.tsx` |
| **后端 Codex B1** | `server/migrations/052_workflow_designer.sql`, `server/internal/modules/workflow/*` |
| **后端 Codex B2** | `server/migrations/053_runtime_config_bridge.sql`, `server/internal/modules/org/*`, `server/internal/modules/auth/*`, `server/internal/modules/synergy/*`, `server/internal/worker/*`, `server/cmd/server/main.go` |
| **后端 Codex B3** | `server/migrations/054_business_rules_center.sql`, `server/internal/modules/methodology/*`, `server/internal/modules/commerce/*`, `server/internal/modules/operation/*`, `server/internal/modules/assetchannel/*`, `server/internal/modules/customer/*`, `server/internal/modules/sales/*` |
| **后端 Codex B4** | `server/migrations/055_delivery_sla_crm_rules.sql`, `server/migrations/056_calendar_kpi_hr_ai_config.sql`, `server/internal/modules/delivery/*`, `server/internal/modules/serviceticket/*`, `server/internal/modules/analytics/*`, `server/internal/modules/hrai/*` |
