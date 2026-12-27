# 下一代 AI 深度赋能与商业化升级（`N01 ~ N10`）— 权威全栈接口契约与零冲突文件分工规范

> 本契约由总指挥会话统一制定，作为 **5 个独立新开前端会话（`NF1 ~ NF5`，`gemini-4-neon-high`）**、**4 条并发后端 Codex 轨道（`NB1 ~ NB4`，`gpt-6.3-astra` high + fast）** 以及最终 **Codex 全栈联调与 `10008` 实机部署验收** 的唯一对齐基准。
> 详细业务背景、DDL 细则与验证标准见 [`docs/竞品对标与下一代AI深度赋能分步开发实施文档.md`](./竞品对标与下一代AI深度赋能分步开发实施文档.md)。

---

## 一、协同防冲突与 UI 最高红线（所有轨道一票否决）

1. **严禁越界修改文件**：每个会话/轨道严格仅读写各自独占白名单文件；`src/App.tsx`、`src/components/layout/AppShell.tsx`、`src/types/oa.ts`、`server/cmd/server/main.go` **统一留给最终 Codex 联调阶段接线**，各并发开发轨道严禁触碰！
2. **严格遵守根目录 [`AGENTS.md`](../AGENTS.md) 前端 UI 与文案硬性规范**：
   - **零顶部大标题横幅**：业务页面严禁出现 `<h1>` 大标题横幅、独立 `PageHeader` 或废话解释性副标题；主次操作按钮统一收纳于单行 `FilterToolbar`（`44px~48px`）右侧；
   - **商务蓝铂统一色板**：导航壳 `#F3F6FA`、画布 `#F7F9FC`、单层纯白卡 `#FFFFFF`（严禁卡片套卡片多层边框嵌套）、结构细线 `#E2E8F0` / `#EDF2F7`、商务钴蓝主色 `#2356D8`（悬停 `#1B44B0`、浅底 `#EEF3FF`、浅框 `#C7D8FE`）、语义辅色森绿 `#0F8A5F` / 琥珀 `#D97706` / 绯红 `#DC2626` / 青蓝 `#0E7490`；严禁使用 `#F7F5F0`、`#635BFF`、`stone-*`、`#3370FF`；全站数字/金额/比率/编号强制 `tabular-nums`；
   - **矢量图标与人话文案**：原厂品牌统一用 `VendorLogo.tsx`，状态/风险/关键条款徽章统一用 `StatusBadge.tsx` / `VisualBadges.tsx`（**严禁在 UI 裸渲染 `★`、`✓`、`○` 等原始 Unicode 符号**）；界面严禁出现 `MCP 协议`、`RAG 召回`、`RLS 隔离`、`AIOps 滑动窗口`、`Token 熔断`、`Mock` 等工程师术语，全部使用平实人话业务词；
   - **三端响应式与自然动效**：新增抽屉、弹窗、工作台在 `390px / 768px / 1440px` 下零横向溢出。
3. **统一响应格式、双模兼容与 `Human-in-the-Loop`**：
   - Go 后端统一 `response.OK(c, data)`（`{ code: 0, message: "ok", data }`），JSON 字段严格 **camelCase**；金额字段数据库统一 `NUMERIC(18,2)`，**所有金额/毛利/人天/返点/账龄计算 100% 由 Go 确定性代码完成，严禁大模型心算**；
   - 所有新接口必须执行四层权限校验（`tenant_id` + `ApplyDataScope` + `FeatureGate` + `MaskAmount/MaskPhone`），且关闭可选模块（`hr.core`、`commerce.purchase`、`consign.pmpDelivery`、`consign.ticket400`）时 100% 优雅旁路不断链；
   - 前端每个新 API 服务同时支持 `API_MODE === 'remote'` 与 `API_MODE === 'mock'`，严禁破坏离线演示；
   - 严禁触碰 `10005` 演示站，所有实机部署仅限 `10008` 且必留备份。

---

## 二、后端 4 轨道 × 前端 5 会话零冲突独占分工矩阵

| 轨道 / 会话 | 负责单元 | 独占数据库迁移 / 文件白名单（严禁越界） |
| :--- | :--- | :--- |
| **后端 `NB1`** (`gpt-6.3-astra` high fast) | `N01` 多租户底座 + `N02` AI 网关二代(SSE/Tool/MCP)与 `docparse` | **迁移**：`061_multi_tenant_foundation_and_quotas.sql`、`062_ai_token_metering_and_tool_audit.sql`<br>**包**：`server/internal/shared/`、`server/internal/database/`、`server/internal/docparse/`、`server/internal/modules/auth/`、`server/internal/modules/org/`、`server/internal/modules/hrai/` |
| **后端 `NB2`** (`gpt-6.3-astra` high fast) | `N03` 招标书 RFP AI 拆标排雷 + `N07` 商机客观行为验真教练 | **迁移**：`063_bidding_rfp_ai_reviews.sql`、`067_deal_truthfulness_signals.sql`<br>**包**：`server/internal/modules/sales/`（内置轻量自包含纯 Go 文本抽取助手，联调期可收敛至 `docparse`） |
| **后端 `NB3`** (`gpt-6.3-astra` high fast) | `N04` 非标合同 AI 法务红线 + `N05` 人天成本真净利 + `N06` 原厂返点与总代授信 | **迁移**：`064_contract_ai_redline_reviews.sql`、`065_labor_cost_rates_and_true_margin.sql`、`066_vendor_rebates_and_distributor_credit.sql`<br>**包**：`server/internal/modules/commerce/`、`server/internal/modules/operation/`、`server/internal/modules/delivery/`（仅人天预算/实投接口） |
| **后端 `NB4`** (`gpt-6.3-astra` high fast) | `N08` MSP 服务包权益账本 + `N09` 告警风暴收敛 + `N10` KA 客户长效服务空间 | **迁移**：`068_msp_service_entitlements.sql`、`069_aiops_alert_dedup_and_runbooks.sql`、`070_ka_client_space_sessions_and_inquiries.sql`<br>**包**：`server/internal/modules/serviceticket/`、`server/internal/modules/customer/` |
| **前端 `NF1`** (`gemini-4-neon-high`) | `N01` 企业租户配额 + `N02` AI 流式对话与确认卡 | **新建**：`src/services/api/tenant.api.ts`, `src/components/admin/TenantQuotaPanel.tsx`, `src/components/ai/AiActionConfirmCard.tsx`<br>**修改**：`src/pages/LoginPage.tsx`, `src/pages/admin/AdminSystemPage.tsx`, `src/services/api/aiAssistant.api.ts`, `src/components/ai/AiAssistantWorkspace.tsx`, `src/components/ai/AiAgentConfigPanel.tsx` |
| **前端 `NF2`** (`gemini-4-neon-high`) | `N03` 标书排雷与技术偏离表 + `N07` 商机验真与赢单教练 | **新建**：`src/components/crm/TenderRfpAiAnalyzerModal.tsx`, `src/components/crm/DealTruthCoachPanel.tsx`<br>**修改**：`src/services/api/salesUpgrade.api.ts`, `src/components/crm/ProjectBiddingDepositCard.tsx`, `src/components/crm/WeeklyPipelineDeltaView.tsx`, `src/pages/crm/SalesProjectBoardPage.tsx` |
| **前端 `NF3`** (`gemini-4-neon-high`) | `N04` 非标合同法务审阅 + `N05` 三层含工时真净利与规则配置 | **新建**：`src/components/commerce/ContractAiRedlineDrawer.tsx`, `src/components/commerce/TrueMarginWaterfallCard.tsx`<br>**修改**：`src/services/api/commerceUpgrade.api.ts`, `src/services/api/businessRules.api.ts`, `src/services/api/delivery.api.ts`, `src/components/commerce/NonStandardContractPanel.tsx`, `src/components/workflow/PriceApprovalDecisionPanel.tsx`, `src/components/admin/rules/MarginPricingRulesTab.tsx`, `src/pages/admin/BusinessRulesCenterPage.tsx`, `src/pages/commerce/SalesContractBoardPage.tsx`, `src/pages/consign/PmpDeliveryBoardPage.tsx` |
| **前端 `NF4`** (`gemini-4-neon-high`) | `N06` 原厂返点与总代授信 + `N08` MSP 服务包余量 + `N09` 合并告警与排障卡 | **新建**：`src/services/api/vendorRebate.api.ts`, `src/components/operation/VendorRebateAndCreditDrawer.tsx`, `src/components/consign/ServiceEntitlementPanel.tsx`, `src/components/consign/TicketRunbookAndAlertBar.tsx`<br>**修改**：`src/pages/operation/ProductBrandOperationPage.tsx`, `src/pages/commerce/PurchaseContractBoardPage.tsx`, `src/services/api/serviceTicket.api.ts`, `src/pages/consign/ServiceTicketHubPage.tsx` |
| **前端 `NF5`** (`gemini-4-neon-high`) | `N10` KA 客户服务空间 + 地下机房离线队列 + 巨石组件瘦身拆解 | **新建**：`src/services/api/clientSpace.api.ts`, `src/pages/public/ClientServiceSpacePage.tsx`, `src/utils/offlineFieldQueue.ts`, `src/components/common/OfflineSyncPill.tsx`, `src/components/crm/project-drawer/*`, `src/store/helpers/*`<br>**修改**：`src/components/crm/Customer360Drawer.tsx`, `src/components/crm/ProjectLifecycleDrawer.tsx`, `src/store/OAStoreContext.tsx` |
| **Codex 最终全栈联调** (`gpt-6.3-astra` high fast) | 全局接线 + 契约核对 + 全量单测/构建 + `10008` 实机部署验收 | 接线 `src/App.tsx` (`/client-space/:spaceToken` 独立懒加载路由)、`AppShell.tsx` (`<OfflineSyncPill />`)、`ProjectLifecycleDrawer` 挂载 `DealTruthCoachPanel`、`server/cmd/server/main.go` 公开路由与日志脱敏、统一 `docparse` 复用，全栈联调上线 `10008` 并留验收报告！ |

---

## 三、前后端精准接口路径与字段契约速查（100% 必须对齐）

### 3.1 `N01` 多租户与配额（`NB1` ↔ `NF1`）
- `POST /api/v1/auth/login`：可选 Body `tenantCode?: string`（默认 `'default'`）；`data.user` 含 `tenantId`, `tenantName`。
- `GET /api/v1/admin/tenant-usage` -> `{ tenantId, code, name, editionId, status, activeSeats, maxSeats, todayAiTokensUsed, dailyAiTokenLimit, storageUsedMb, storageQuotaMb, expireDate }`
- `GET /api/v1/admin/tenants` -> `TenantSummary[]`；`POST /api/v1/admin/tenants` -> `{ code, name, editionId, maxSeats, dailyAiTokenLimit, adminUsername, adminName, adminPassword }`；`PUT /api/v1/admin/tenants/:id` -> 更新套餐/状态/限额。

### 3.2 `N02` AI 网关二代 SSE / Tool-Calling / MCP（`NB1` ↔ `NF1`）
- `POST /api/v1/ai/chat/stream`（`text/event-stream`，响应头 `X-Accel-Buffering: no`）：
  - Body：`{ agentId: string; message: string; history?: Array<{ role: 'user'|'assistant'; content: string }> }`
  - SSE 事件：`status` (`{ step, label }`), `delta` (`{ text }`), `widget` (`AiReplyWidget`), `action_confirm` (`{ actionId, auditId, title, summary, endpoint, method, payload }`), `done` (`{ mode, tokensUsed, quotaRemaining, sources }`)。
- `POST /api/v1/ai/mcp`（JSON-RPC 2.0）：支持 `initialize`, `tools/list`, `tools/call`。
- `GET /api/v1/ai/usage-summary` -> `{ todayTokensUsed, dailyTokenLimit, usagePct, toolCallsToday, adoptedCount, adoptionRatePct, mcpEndpointPath }`
- `POST /api/v1/ai/tool-audit/:id/adopt` -> 标记人工确认采纳。

### 3.3 `N03` 招标书 RFP AI 拆标排雷（`NB2` ↔ `NF2`）
- `POST /api/v1/sales/projects/:id/rfp-analyze`：`multipart/form-data`（字段 `file`）或 JSON `{ rawText, fileName? }` -> `RfpReviewRecord`（含 `id, projectId, fileName, tendencyBrand, tendencyConfidence, tendencyReason, disqualifyRisks, certMatches, deviationRows, confirmedBy, confirmedAt, createdAt`）。
- `GET /api/v1/sales/projects/:id/rfp-reviews/latest` -> `RfpReviewRecord | null`
- `PUT /api/v1/sales/projects/:id/rfp-reviews/:reviewId` -> Body `{ deviationRows, disqualifyRisks?, syncToAuthLetters?: boolean, confirm?: boolean }`
- `GET /api/v1/sales/projects/:id/rfp-reviews/:reviewId/export` -> 可打印 HTML 偏离表下载。

### 3.4 `N04` 非标合同 AI 法务红线（`NB3` ↔ `NF3`）
- `POST /api/v1/commerce/sales-contracts/:id/redline-review`：`multipart/form-data`（`file`）或 JSON `{ rawText, fileName? }` -> `ContractRedlineReview`（含 `id, contractId, draftFileName, overallRiskLevel, highRiskCount, mediumRiskCount, findings: Array<{ ruleCode, ruleName, severity, locator, matchedExcerpt, riskExplain, suggestedClause }>, autoChecklist, humanAckNote, acknowledgedBy, acknowledgedAt`）。
- `GET /api/v1/commerce/sales-contracts/:id/redline-reviews/latest` -> `ContractRedlineReview | null`
- `POST /api/v1/commerce/sales-contracts/:id/redline-reviews/:reviewId/ack` -> Body `{ ackNote: string; syncChecklist?: boolean }`
- `GET/PUT /api/v1/rules/legal_redlines` -> 后台 8 大法务红线规则集配置。

### 3.5 `N05` 零填表工程师人天成本与三层真净利（`NB3` ↔ `NF3`）
- `GET /api/v1/commerce/sales-contracts/:id/true-profitability` & `GET /api/v1/sales/projects/:id/true-profitability` -> `{ targetId, revenueExclTax, purchaseCostExclTax, grossProfit, grossMarginPct, reimbursedExpense, afterExpenseProfit, afterExpenseMarginPct, laborSummary: { presalesDays, deliveryDays, afterSalesTicketDays, totalManDays, budgetManDays, manDayOverrunWarning, totalLaborCost }, trueOperatingProfit, trueOperatingMarginPct, masked: boolean }`
- `GET/PUT /api/v1/rules/labor-cost-rates` -> `LaborCostRateItem[]`（`id, roleTrack, gradeLevel, dailyCostYuan, hourlyCostYuan, remark`）。
- `PUT /api/v1/delivery/orders/:id/man-days` -> Body `{ budgetManDays: number; actualManDays: number }`。

### 3.6 `N06` 20 家原厂阶梯返点与总代授信水位（`NB3` ↔ `NF4`）
- `GET /api/v1/operation/vendor-rebates/overview?period=2026-Annual` -> `VendorRebateOverviewItem[]`（`vendorCode, brand, signedAmount, currentTierPct, estimatedRebateAmount, nextTierThreshold, nextTierPct, nextTierGapAmount, nextTierExtraGain, availableVoucherBalance, masked`）
- `PUT /api/v1/operation/vendor-rebates/policies` -> 保存某原厂阶梯返点策略。
- `GET/POST /api/v1/operation/vendor-rebates/vouchers` -> 查询/登记原厂返点抵扣券。
- `POST /api/v1/commerce/purchase-orders/:id/apply-rebate` -> Body `{ voucherId: string; deductAmount: number; idempotencyKey: string }`
- `GET /api/v1/commerce/suppliers/credit-waterline` -> `SupplierCreditWaterline[]`（`supplierId, supplierName, creditLimit, interestFreeDays, occupiedUnpaidAmount, availableCredit, utilizationPct, expiringIn7DaysAmount`）。

### 3.7 `N07` 商机客观行为验真与赢单教练（`NB2` ↔ `NF2`）
- `GET /api/v1/sales/projects/truthfulness-audit?winStatus=&onlyRisky=` -> `Record<string, DealTruthAuditItem>`（`projectId, truthScore, slipCount, signals: Array<{ code, label, severity, evidence }>, coachActions: string[]`）
- `POST /api/v1/sales/projects/:id/coach-review` -> Body `{ actionTitle?: string; dueDate?: string; dismissSignalCode?: string; managerNote?: string }`。

### 3.8 `N08` MSP 服务包权益账本（`NB4` ↔ `NF4`）
- `GET /api/v1/service-tickets/entitlements?customerId=&status=` -> `ServiceEntitlement[]`（含 `usages: EntitlementUsage[]`）
- `POST /api/v1/service-tickets/entitlements` -> 新建服务包权益项。
- `POST /api/v1/service-tickets/entitlements/:id/consume` -> `{ sourceType, sourceBizId, deductQty, remark }`
- `POST /api/v1/service-tickets/entitlements/:id/convert-upsell` -> `{ leadId, leadNo }`。

### 3.9 `N09` 监控告警风暴收敛（`NB4` ↔ `NF4`）
- `POST /api/v1/service-tickets/alerts/webhook`（公开 HMAC 验签，统一网关可在签名正文内指定 tenantId，缺省为 default） & `POST /api/v1/service-tickets/alerts/simulate`（登录态演练）：
  - Body：`{ snCode?, gatewayId?, customerName?, vendorBrand?, alertCode, severity, title, detail?, status: 'firing'|'resolved' }`
  - 响应：`{ action: 'created'|'merged'|'auto_recovered'|'ignored_resolved', ticketId, ticketNo, mergedAlertCount }`。
- `GET /api/v1/service-tickets/400` 列表新增透出：`mergedAlertCount`, `lastAlertAt`, `autoRecovered`, `aiRunbookJson`。

### 3.10 `N10` KA 客户长效服务空间（`NB4` ↔ `NF5`）
- `POST /api/v1/customers/:id/client-space-grant` -> `{ grantId, token, url, accessPin, contactPhoneTail, expiresAt }`；`GET /api/v1/customers/:id/client-space-grants`；`DELETE /api/v1/customers/:id/client-space-grants/:grantId`。
- `POST /api/v1/public/client-space/:spaceToken/verify` -> Body `{ phoneTail: string; accessPin: string }` -> `{ sessionToken, customerName, expiresAt }`。
- `GET /api/v1/public/client-space/overview`（Header `X-Client-Space-Token`）-> `{ customerName, serviceManagerName, activeDeliveries, coveredAssets, entitlements, recentTickets }`（**递归校验 0 金额/成本/毛利字段**）。
- `POST /api/v1/public/client-space/inquiries`（Header `X-Client-Space-Token`）-> Body `{ inquiryType: 'renewal'|'expansion'|'new_service', assetIds?: string[], contactName: string, requirementNote: string }` -> `{ inquiryId, submittedAt }`。
