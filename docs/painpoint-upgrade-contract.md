# 痛点根治与十倍提效升级 — 权威全栈接口契约与零冲突文件分工规范

> 本契约由总指挥会话统一制定，作为 **5 个独立新开前端会话（`Gemini Neon High`）** 与 **4 个后端 Codex 轨道（`gpt-6.3-astra` high + fast）** 以及最终 **Codex 全栈联调验收** 的唯一对齐基准。
>
> **协同与防冲突最高红线**：
> 1. **与既有 `config-platform-contract.md`（迁移 `052 ~ 056`）完全零冲突且无缝复用**：本批次独占迁移 **`057 ~ 060`**；直接复用 `GET /api/v1/org/staff-options`（`src/services/api/staffDirectory.api.ts`）、`sys_notifications`、`sys_work_calendar_days` 与 `srv_tickets_400` SLA 列，不重复建设、不抢改同批配置化页面文件。
> 2. **严禁越界改文件**：每个会话/轨道严格只写各自白名单文件；共享入口（`src/App.tsx`、`server/cmd/server/main.go`）由后端/联调阶段统一安全接入，前端 5 会话严禁修改 `src/App.tsx`。
> 3. **严格遵守根目录 `AGENTS.md` UI 规范**：
>    - 严禁业务页顶部大号 `<h1>` 标题横幅与解释性废话副标题；主次按钮统一并入单行 `FilterToolbar` 右侧；
>    - 统一商务蓝铂体系（`#F3F6FA` 导航壳、`#F7F9FC` 画布、`#FFFFFF` 单层白卡、`#E2E8F0`/`#EDF2F7` 细线、`#2356D8` 钴蓝主色、森绿 `#0F8A5F` / 琥珀 `#D97706` / 绯红 `#DC2626` / 青蓝 `#0E7490`），全站数字金额强制 `tabular-nums`，严禁卡片套卡片、严禁原始 Unicode 符号（`★`/`✓`/`○`）、严禁工程师/PRD 腔文案；
>    - 原厂品牌统一用 `VendorLogo.tsx`，状态与徽章统一用 `StatusBadge.tsx` / `VisualBadges.tsx`，组件复用 `StripeKit` / `TableKit` / `Drawer` / `Modal`，全页面保持桌面/平板/手机三端响应式。
> 4. **统一响应格式与双模兼容**：Go 后端统一 `response.OK(c, data)`（`{ code: 0, message: "ok", data }`），JSON 字段严格 **camelCase**；前端 API 层支持 `API_MODE === 'remote'` 直连真实接口，并在 `API_MODE === 'mock'` 提供完整可交互本地兜底。
> 5. **严禁碰触 `10005` 演示环境**：任何联调与发布仅限本地构建或 `10008` 测试站，绝不改动 `10005`。

---

## 一、全局底座与跨模块共享接口（Backend P4 + Frontend F1）

### 1.1 `GET /api/v1/search/palette?q=<kw>&limit=5`（⌘K 全局受控检索）
- 鉴权：已登录用户，每张表强制经过 `ApplyDataScope` 与 `FeatureGate` 过滤。
- 响应 `data`：
```ts
export interface GlobalPaletteSearchResult {
  customers: Array<{ id: string; code: string; name: string; tier: string; salesOwner: string }>;
  projects: Array<{ id: string; code: string; name: string; customerName: string; winStatus: string; expectedAmount: number; stage: string }>;
  contracts: Array<{ id: string; contractNo: string; title: string; customerName: string; totalAmount: number }>;
  tickets: Array<{ id: string; ticketNo: string; title: string; customerName: string; status: string }>;
}
```

### 1.2 `GET /api/v1/hr/employees/oa-metrics`（人事员工实绩批量聚合）
- 响应 `data`：`Record<string, { clientCount: number; channelCount: number; projectCount: number; signedWan: number; presalesProjects: number; deliveryCount: number; ticketCount: number; onsiteDays: number }>`

### 1.3 个人常用筛选视图（`sys_user_saved_views`，迁移 `060`）
- `GET /api/v1/user-preferences/saved-views?pageCode=<code >` -> `SavedViewItem[]`
- `POST /api/v1/user-preferences/saved-views` -> Body `{ pageCode: string; viewName: string; filters: Record<string, unknown>; isDefault?: boolean }`
- `DELETE /api/v1/user-preferences/saved-views/:id`
```ts
export interface SavedViewItem {
  id: string;
  pageCode: string;
  viewName: string;
  filters: Record<string, unknown>;
  isDefault: boolean;
  createdAt: string;
}
```

---

## 二、销售合同四态履约、非标归档、1 销拆 N 采与分期里程碑（Backend P1 `057` + Frontend F2）

### 2.1 数据库迁移 `057_contract_fulfillment_and_milestones.sql`
- `com_sales_contracts` 新增：`fulfillment_mode VARCHAR(24) DEFAULT 'warehouse'`（`warehouse` | `direct_ship` | `software_license` | `pure_service`）、`contract_template_mode VARCHAR(24) DEFAULT 'standard'`（`standard` | `party_a_custom`）、`clause_preset VARCHAR(24) DEFAULT 'hardware'`、`draft_file_key VARCHAR(255)`、`countersigned_pdf_key VARCHAR(255)`、`legal_checklist_json JSONB`、`collection_owner_id VARCHAR(64)`。
- `com_sales_contract_items` 补齐：`brand, product_id, model, spec, unit, cost_price NUMERIC(18,2), tax_rate NUMERIC(8,4), is_strategic BOOL, warranty_months INT, purchased_qty INT, delivered_qty INT`。
- `crm_customers` 补齐：`tax_no, bank_name, bank_account, billing_phone, billing_address, invoice_email, health_score INT DEFAULT 85`。
- 新建 `com_contract_payment_milestones(id, contract_id, seq_no, stage_name, ratio_pct, planned_amount, trigger_event, grace_days, triggered_at, due_date, verified_amount, status, updated_at)`。

### 2.2 核心接口契约
- **四态交付接口**：
  - `POST /api/v1/commerce/sales-contracts/:id/direct-ship`：Body `{ purchaseOrderId?: string; vendorDeliveryNo: string; snCodes?: string[]; warrantyYears: number; remark?: string; idempotencyKey: string }`
  - `POST /api/v1/commerce/sales-contracts/:id/license-deliver`：Body `{ brand: string; productName: string; licenseKey: string; dongleNo?: string; seatCount: number; serviceStart: string; warrantyYears: number; remark?: string; idempotencyKey: string }`
  - `POST /api/v1/commerce/outbound/validate-sns`：Body `{ contractId: string; snCodes: string[] }` -> `{ valid: string[]; duplicatesInBatch: string[]; alreadyInAssets: string[] }`
- **1 销拆 N 采**：
  - `POST /api/v1/commerce/sales-contracts/:id/split-purchases`：Body `{ groups: Array<{ supplierId: string; expiryDate?: string; items: Array<{ salesItemId: string; qty: number; unitCost: number }> }>; idempotencyKey: string }`
- **甲方非标双章归档**：
  - `POST /api/v1/commerce/sales-contracts/:id/custom-archive`（`multipart/form-data`，字段 `file` + `legalChecklist` JSON）
  - `GET /api/v1/commerce/sales-contracts/:id/custom-archive/download`
- **多期收款里程碑（`3-4-2-1`）**：
  - `GET /api/v1/commerce/sales-contracts/:id/milestones` -> `ContractMilestoneItem[]`
  - `PUT /api/v1/commerce/sales-contracts/:id/milestones` -> Body `{ items: Array<{ seqNo: number; stageName: string; ratioPct: number; plannedAmount: number; triggerEvent: 'on_sign'|'on_full_outbound'|'on_pmp_initial'|'on_pmp_final'|'on_warranty_end'; graceDays: number }> }`
  - `POST /api/v1/commerce/sales-contracts/:id/milestones/:seq/trigger`（精英版关 PMP 时手动触发）

---

## 三、独立财务水单池、数电解析、提成核算与日常协同减负（Backend P3 `059` + Frontend F3）

### 3.1 数据库迁移 `059_finance_pool_and_commission.sql`
- `fin_bank_receipt_pool(id, bank_flow_no UNIQUE, payer_name, bank_account_name, total_amount, allocated_amount, trade_date, summary, status, imported_by, created_at)`
- `fin_commission_statements(id, period_month, employee_id, employee_name, role_track, collected_amount, realized_net_profit, commission_rate, commission_amount, status, evidence_json, locked_by, locked_at)`
- `syn_daily_reports` 增 `customer_id`, `expense_claimed_id`；`syn_work_plans` 增 `collaborator_ids JSONB`, `source_plan_id`。

### 3.2 核心接口契约
- **公户水单池与一拆多核销**：
  - `GET /api/v1/finance/bank-pool?status=&keyword=` / `POST /api/v1/finance/bank-pool`（支持单条与批量导入）
  - `POST /api/v1/finance/bank-pool/:id/allocate`：Body `{ allocations: Array<{ contractId: string; amount: number; remark?: string }>; idempotencyKey: string }`
- **数电发票原生解析、全局发票总账、催款函与金蝶/用友凭证**：
  - `POST /api/v1/finance/invoices/parse-einvoice`（`multipart/form-data` 上传 `.pdf`/`.xml`）-> `{ invoiceNo, issueDate, buyerName, buyerTaxNo, sellerName, taxRate, amountExclTax, taxAmount, totalAmount }`
  - `GET /api/v1/finance/invoices/ledger?month=&direction=sales|purchase`
  - `GET /api/v1/finance/ar-aging` & `GET /api/v1/finance/ar-aging/:contractId/dunning-pdf`
  - `GET /api/v1/finance/vouchers/export-erp?month=&template=kingdee|yonyou`
- **回款净毛利提成台**：
  - `GET /api/v1/finance/commissions?month=`
  - `POST /api/v1/finance/commissions/generate`：Body `{ month: string }`
  - `POST /api/v1/finance/commissions/:id/sync-payroll`
- **日常协同减负 & 粘贴工商文本**：
  - `GET /api/v1/synergy/daily-reports/reimbursable?month=` -> 可转报销外勤日报列表
  - `POST /api/v1/synergy/expenses/from-daily-reports`：Body `{ reportIds: string[]; projectId?: string; items: Array<{ reportId: string; category: string; amount: number; remark: string }> }`
  - `POST /api/v1/synergy/field-memo/extract`：Body `{ rawText: string }` -> `{ dailyReportDraft, customerFollowDraft, projectPatch }`
  - `POST /api/v1/synergy/field-memo/commit`：单事务同步写日报 + 客户跟进 + 项目跟进/三环
  - `POST /api/v1/customers/parse-license-text`：Body `{ text: string }` -> `{ name, creditCode, address, industry1, scale, legalRep }`

---

## 四、价格锚点、报销冲减毛利、报价 Excel/Diff、招投标保证金与周例会滑坡复盘（Backend P2 `058` + Frontend F4）

### 4.1 数据库迁移 `058_pricing_anchor_expense_bidding.sql`
- `sal_price_vouchers` 增 `valid_until DATE`；`syn_expense_accounts` 增 `project_id`, `customer_id`, `source_report_ids JSONB`。
- 新建 `sal_quote_versions(id, project_id, version_no, version_label, total_sales_amount, total_cost_amount, gross_margin_pct, items_json, created_by, created_at)`。
- 新建 `sal_project_biddings(project_id PK, tender_no, agency_name, signup_deadline, bid_open_at, auth_letters_json, updated_at)`。
- 新建 `fin_bid_deposits(id, project_id, deposit_type, payee_agency, amount, paid_date, expected_refund_date, refunded_amount, status, remark, created_by, created_at)`。

### 4.2 核心接口契约
- `POST /api/v1/sales/price-approvals/historical-anchors`：Body `{ items: Array<{ brand: string; model: string; productName: string }> }` -> `Record<string, { sampleCount: number; avgUnitPrice: number; minUnitPrice: number; lastSignedAt?: string }>`
- `GET /api/v1/sales/projects/:id/expense-budget-summary` -> `{ approvedExpenseBudget, actualReimbursedTotal, pendingReimbursedTotal, budgetUsagePct, approvedGrossMarginPct, realizedNetMarginPct, voucherExpiringWarnings }`
- `POST /api/v1/sales/projects/:id/quotes/parse-xlsx`（上传原厂 `.xlsx` 报价单返回匹配后的 `EquipmentLineItem[]`）
- `GET/POST /api/v1/sales/projects/:id/quotes/versions`（多版本快照与 Diff）
- `GET/PUT /api/v1/sales/projects/:id/bidding`、`GET/POST /api/v1/finance/bid-deposits`、`POST /api/v1/finance/bid-deposits/:id/refund`
- `GET /api/v1/sales/projects/:id/sow-export`（导出《项目实施工作说明书 SOW》）
- `GET /api/v1/sales/projects/weekly-delta?compareWeek=` -> `{ compareWeek, newProjects, stageAdvanced, wonDeals, slippedSignDates, shrunkAmounts, lostDeals }`
- `POST /api/v1/ai/knowledge/ingest-case` & `POST /api/v1/ai/knowledge/recommend`（赢单方案与排障案例 `pgvector` 推荐）

---

## 五、离职 7 维资产清算、外部客户扫码微门户、续费 Co-terming 与年度服务报告（Backend P4 `060` + Frontend F5）

### 5.1 数据库迁移 `060_handover_portal_coterm_delta_rag.sql`
- `crm_customer_transfer_logs` 增 `synced_contract_count, synced_renewal_count, synced_task_count, synced_channel_count, synced_wecom_count`。
- 新建 `pub_portal_tokens(token_hash PK, scene, biz_id, customer_id, contact_phone_tail, expires_at, used_at, signer_name, signature_pdf_key, created_by, created_at)`。
- 新建 `op_renewal_merge_records(id, customer_id, target_align_date, source_renewal_ids, prorated_lines_json, merged_total_amount, generated_contract_id, created_by, created_at)`；`op_renewal_projects` 增 `lost_reason`, `merged_into_id`。
- 新建 `sal_project_weekly_snapshots`, `sys_user_saved_views`, `ai_knowledge_chunks`（`pgvector`）与 `crm_public_sea_policies`。

### 5.2 核心接口契约
- `GET /api/v1/hr/employees/:id/handover-preview` -> `{ customerCount, projectCount, unpaidContractCount, unpaidContractAmount, renewalCount, pendingTaskCount, channelCount, wecomGroupCount }`
- `POST /api/v1/hr/employees/:id/offboard-atomic`：Body `{ successorId, taskSuccessorId?, syncScopes: string[], reason: string }`
- `POST /api/v1/hr/employees/:id/probation-convert`（远程试用期转正申请）
- `POST /api/v1/sales/leads/collision-check`：Body `{ companyName: string; creditCode?: string }`
- `POST /api/v1/public-tokens`（生成外部扫码短链） & `GET/POST /api/v1/public/portal/:token`（公开免登录协同：手写电子签收/终验/五维评价/扫码报修）
- `POST /api/v1/operations/renewals/coterm-preview` & `coterm-merge`（拉齐合并续签） & `POST /api/v1/operations/renewals/:id/mark-lost`
- `GET /api/v1/customers/:id/annual-service-report-pdf`（一键生成《客户年度安全运维履约价值报告 PDF》）

---

## 六、零冲突独占文件分工矩阵（严禁越界）

| 执行轨道 | 独占修改/新建文件白名单 |
| :--- | :--- |
| **前端 `[痛点提效-F1]` (Neon High)** | `src/services/http.ts`, `src/hooks/useOrgDirectory.ts`, `src/hooks/useFormDraft.ts`, `src/components/ui/SavedViewBar.tsx`, `src/components/common/CommandPalette.tsx`, `src/components/forms/ProjectFormDrawer.tsx`, `src/pages/crm/CustomerAssetLedgerPage.tsx`, `src/store/HRStoreContext.tsx`, `src/index.css`, `vite.config.ts` |
| **前端 `[痛点提效-F2]` (Neon High)** | `src/services/api/commerceUpgrade.api.ts`, `src/components/commerce/ContractFulfillmentModePanel.tsx`, `src/components/commerce/SplitPurchaseOrdersModal.tsx`, `src/components/commerce/NonStandardContractPanel.tsx`, `src/components/commerce/ContractMilestoneRail.tsx`, `src/components/commerce/SnBarcodeScannerInput.tsx`, `src/components/commerce/ContractApprovalModal.tsx`, `src/pages/commerce/SalesContractBoardPage.tsx`, `src/pages/commerce/PurchaseContractBoardPage.tsx` |
| **前端 `[痛点提效-F3]` (Neon High)** | `src/services/api/financeWorkspace.api.ts`, `src/pages/commerce/FinanceWorkspacePage.tsx`, `src/components/synergy/ReimburseFromReportsDrawer.tsx`, `src/components/synergy/FieldQuickMemoDrawer.tsx`, `src/pages/synergy/WorkReportDashboardPage.tsx`, `src/components/forms/CustomerFormDrawer.tsx`, `src/pages/GenericModulePage.tsx` |
| **前端 `[痛点提效-F4]` (Neon High)** | `src/services/api/salesUpgrade.api.ts`, `src/components/workflow/PriceApprovalDecisionPanel.tsx`, `src/components/crm/QuoteBomImporterAndDiff.tsx`, `src/components/crm/ProjectBiddingDepositCard.tsx`, `src/components/crm/WeeklyPipelineDeltaView.tsx`, `src/components/ai/InlineCaseRecommendCard.tsx`, `src/components/crm/ProjectLifecycleDrawer.tsx`, `src/pages/crm/SalesProjectBoardPage.tsx` |
| **前端 `[痛点提效-F5]` (Neon High)** | `src/services/api/portalRenewUpgrade.api.ts`, `src/components/common/QrMatrixSvg.tsx`, `src/pages/public/CustomerCollaborationPage.tsx`, `src/components/operation/CotermMergeModal.tsx`, `src/pages/operation/RenewProjectBoardPage.tsx`, `src/components/crm/Customer360Drawer.tsx`, `src/pages/crm/CustomerArchivePage.tsx`, `src/components/hr/Employee360Drawer.tsx` |
| **后端 Codex `P1 ~ P4` (`gpt-6.3-astra` high fast)** | 迁移 `057 ~ 060` + `server/internal/modules/{commerce,methodology,sales,synergy,customer,operation,delivery,serviceticket,hrai}/` 对应新增文件与路由注册（等 `config-upgrade` 的 `codex_b1~b4` 退出后立即并发执行，零写冲突！） |
| **Codex 最终全栈联调与集成** | 补齐 `src/App.tsx` (`/p/:token` 路由)、`PmpDeliveryBoardPage.tsx` 替换真二维码 `QrMatrixSvg`、`server/cmd/server/main.go` 钩子挂载，跑通 `npm run typecheck && npm run build` + `go vet ./... && go test ./...` 全部绿灯！ |
