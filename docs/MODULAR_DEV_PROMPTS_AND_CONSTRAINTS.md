# 智企协同 OA 分模块单点开发实施说明书（现况基线 · 模块提示词 · 硬性约束全集）

> **文档版本**：v3.0（基于 `2026-12-26` 代码仓库实测基线编制）  
> **工程定位**：面向 ICT / 网络安全系统集成与技术服务企业的「OA 审批 + CRM 销售方法论 + 商务业财 + PMP 交付与 400/MSP 工单 + 经营目标 KPI + 轻量人事人才与跨系统 AI」一体化原生管理平台。  
> **开发范式**：**单模块单点闭环开发（One-Module-One-Point）**——将全系统拆解为 **16 个高内聚、低耦合的独立功能模块点（`M01 ~ M16`）**。每个模块均配备独立的**现况基线、前后端任务清单、硬性边界约束（Constraints）、可直接复制执行的 AI/研发提示词（Prompt）与量化验收标准**，支持单人逐点推进或多智能体/多工程师并行开发。

---

## 一、 工程现况全景评估（Current Baseline Audit）

### 1.1 已落地前端工程基线（`zhonganoa-web` · 完成度 95%+）

经全仓静态扫描与 `pnpm typecheck`（`tsc --noEmit` **0 Error**）实测核验，当前仓库前端已完成深度精修与响应式状态闭环：

1. **技术栈与视觉体系（100% 就绪）**：
   - 前端底座：`React 18.3 + TypeScript 5.7 + Vite 6 + Tailwind CSS 3.4 + ECharts 6.1 + Framer Motion 15 + Lucide React`。
   - 视觉语言：已全面对齐根目录 [`AGENTS.md`](../AGENTS.md) **商务蓝铂体系**（冷铂导航壳 `#F3F6FA`、淡青灰画布 `#F7F9FC`、纯白浮卡 `#FFFFFF`、商务钴蓝主色 `#2356D8`）；全站业务页已实现**零顶部重复 `<h1>` 标题横幅**（仅无侧栏独立登录页 [`src/pages/LoginPage.tsx`](../src/pages/LoginPage.tsx) 保留 `<h1>`），所有主次操作按钮统一收纳于单行 `FilterToolbar`；20 家上游原厂全部通过 [`src/components/common/VendorLogo.tsx`](../src/components/common/VendorLogo.tsx) 离线矢量渲染。
2. **业务域与最新 `1225` 需求落地现况（前端本地持久化已闭环）**：
   - **单底座 4 套商业版本与四层权限**：[`src/config/editions.ts`](../src/config/editions.ts) 已定义 `basic / elite / pro / enterprise` 4 套商业套餐与 **28 项 `FeatureKey`**；[`src/pages/admin/UnifiedAuthCenterPage.tsx`](../src/pages/admin/UnifiedAuthCenterPage.tsx) 已实现套餐切换、菜单开关、数据范围（`ALL / DEPT_AND_SUB / BUSINESS_RELATED / SELF_ONLY`）、个人级动作覆盖（`UserActionOverride`）及字段级脱敏（`unmaskPhone / unmaskAmount`）。
   - **9 大前台一级业务域 + 指挥大屏 + 原生 `/admin` 后台**：
     - `协同办公`（企业门户、AI 数字助理、团队日报 31 天批复热力矩阵、4 类岗位看板、报销/公告/培训）；
     - `流程中心`（8 大工作视图、33 条业务流程发起目录、价格审批损益决策面板、仪式感盖章抽屉）；
     - `客户档案`（全司客户总库［支持查归属、跨名下认领/划转申请、离职交接］、客户四级分层运营［支持部门+销售个人同频对焦］、客户 360° 九页签抽屉、按「客户公司→合同设备清单」一级聚合的客户资产维保台账、渠道档案、供应商与产品库）；
     - `销售管理`（线索池转化、必签/可控/参与三栏手风琴项目看板、12 维穿透筛选、`C631S` 可配置销售方法论［七步三要素门禁 + 项目诊断同步日报 + 产品同步报价单 + 赢丢单总结 + `C-3F1W-S` 三环转盘与 3 张自定义话术分析表］、KA 铁三角准入与 ATI/ATB 评审门禁）；
     - `商务管理`（销售合同 7 节点进度看板 + 9 页签履约工作台 + 固定制式合同电子签章预览、采购合同看板、收付款流水/核销/开票；借测模块 `commerce.loan` 已按指令默认关闭）；
     - `交付服务`（PMP 7 步项目交付与 POC 测试工作台［含 SS/S/A/标准定级与 `KCP1~KCP4` 门禁］、400 工单［企微群截图 OCR 智能建单 + SN 反查］、定期巡检、外部 MSP 技服工单双向穿透）；
     - `经营管理`（30/60/90 天维保续费三栏工作台、2×10 可翻页 20 家上游原厂销量矩阵与持证保级诊断、客户经营、渠道经营）；
     - `目标分析`（销售目标倒推与缺口覆盖倍数沙盘、KA 客户年度目标台、季度权重比例、实时进度报表、6 张三级折叠经营分析透视表、16+ 原子 KPI 库 + 模板组装器 + 系统行为自动取数核验，以及 `/screen/command` 经营指挥大屏）；
     - `人事人才`（员工全周期档案 + `Employee360Drawer`、招聘与画像选才、假勤管理、薪酬与调薪、绩效考核、五维能力与 OA 贡献自动发现、九宫格 IDP 与 4 套标杆画像反推，以及 [`src/utils/hrAiEngine.ts`](../src/utils/hrAiEngine.ts) 五大跨系统「业财人服」AI 引擎）。
3. **原始低代码元数据只读存档（100% 就绪）**：
   - [`docs/legacy-raw-data/`](legacy-raw-data/README.md) 已完整归档原 CloudPivot 平台 11 个应用、**62 张业务主表（1,966 个主表字段 + 50 张明细子表）**、**103 组系统数据字典**、**15 个部门与 20 个组织角色**、**15 个后端业务回调接口定义**，可直接作为 Go GORM 建模与 SQL DDL 权威基准。
4. **远程阿里云开发机与既有基础设施组件（100% 就绪 · 强制直接复用）**：
   - 宿主机基线：`Ubuntu 24.04.5 LTS`（`8 vCPU / 14 GiB RAM / 295 GiB Disk / Swap: 0B`，连接凭据保存在本地 `.gitignore` 忽略的 `远程.txt` 中）；
   - 已预装工具链：`/opt/mssp-dev/tools/go/bin/go`（**Go `1.26.12`**）、`/opt/mssp-dev/tools/bin/node`（**Node.js `v22.22.0`**）、`/usr/bin/python3`（**Python `3.12.3`**）、`/usr/bin/docker`（**Docker `29.9.3`**）；
   - 已运行共享中间件容器与服务：`mop-lan-postgres`（`127.0.0.1:12060` PostgreSQL + `pgvector`）、`mop-lan-redis`（`127.0.0.1:12070` Redis `7.4.9`）、`mop-lan-minio`（`127.0.0.1:19000/19001` MinIO S3）、`mop-lan-rabbitmq`（`127.0.0.1:5673/15673` RabbitMQ `4.3.2`）、`mop-kb-embedding.service`（`127.0.0.1:11434` `qwen3-embedding:0.6b`）以及当前前端生产容器 `zhonganoa-web-10005`（`0.0.0.0:10005 -> 80/tcp`，挂载 `/opt/zhonganoa-web/dist` 与 `/opt/zhonganoa-web/default.conf`）。

### 1.2 当前核心工程缺口与下一阶段分模块开发重点

| 缺口维度 | 现况实测诊断 | 分模块单点开发治理目标 |
| :--- | :--- | :--- |
| **1. 前端 API 服务层尚未接入** | [`src/services/http.ts`](../src/services/http.ts) 中的 `API_MODE` 与 `request<T>` 在整个 `src/` 业务层引用数为 **0**；全部业务读写耦合在 `localStorage` 单体状态机中。 | 按 `M01 ~ M16` 逐模块建立 `src/services/api/<module>.api.ts`，通过 `VITE_API_MODE=mock \| remote` 双模适配器解耦：既保留离线 `mock` 完整演示能力，又实现 `remote` 模式零改造直连 Go 后端。 |
| **2. 单体巨型 Store 与大组件膨胀风险** | [`src/store/OAStoreContext.tsx`](../src/store/OAStoreContext.tsx) 已达 **5,208 行**，[`src/components/crm/ProjectLifecycleDrawer.tsx`](../src/components/crm/ProjectLifecycleDrawer.tsx) **2,690 行**，[`src/components/crm/Customer360Drawer.tsx`](../src/components/crm/Customer360Drawer.tsx) **1,755 行**。 | 严禁继续往 `OAStoreContext.tsx` 堆砌新内联逻辑；按模块抽离独立 Domain Hook / API Service / 子面板组件，严格执行「模块文件白名单边界」。 |
| **3. Go 后端工程（`zhonganoa-server`）待在远程阿里云落地** | 当前尚未建立 Go 后端服务与 `zhonganoa` 独立库表；四层行级数据权限、审批状态机与 `FeatureGate` 旁路规则仅存在于前端内存。 | 直接在**远程阿里云机器** `/opt/zhonganoa-server` 建立 Go 工程，**100% 复用阿里云宿主机既有 Postgres(`12060`)/Redis(`12070`)/MinIO(`19000`)/RabbitMQ(`5673`)/Embedding(`11434`)/Nginx(`10005`)**，按 `M01 ~ M16` 依序交付。 |
| **4. 外部生态网关仍处于前端仿真态** | 内部 ERP/财务同步、外部 MSP 工单同步、企微群 Webhook 截图 OCR 建单、启信工商查验、AI 在线大模型连接目前均为前端本地仿真动作。 | 在对应业务模块（`M05 / M10 / M12 / M16`）的 Go 后端 `internal/integration/*` 中落地带签名校验、幂等去重、超时熔断与审计日志的真实外部网关适配器。 |
| **5. 存量 Schema 静态描述残留** | [`src/pages/GenericModulePage.tsx`](../src/pages/GenericModulePage.tsx) 与 [`src/mock/schemas.ts`](../src/mock/schemas.ts) 的部分 Schema 对象仍保留未渲染的工程师腔 `subtitle` 字段（如“全量 77 家…”）。 | 在触达对应通用台账模块时同步清理冗余 `subtitle` 字符串，确保代码与 UI 双重契合 [`AGENTS.md`](../AGENTS.md) 产品文案铁律。 |

---

## 二、 全局通用硬性约束宪章（Global Hard Constraints）

> **执行准则**：以下 8 条全局约束（`C-GLOBAL-01 ~ C-GLOBAL-08`）对 **所有 `M01 ~ M16` 模块** 具有一票否决权。任何单模块开发提示词执行时均默认继承本宪章，违反任意一条即判定该模块交付不合格。

### `C-GLOBAL-01` · 前端 UI 布局与商务蓝铂视觉红线（对齐 `AGENTS.md`）
1. **严禁顶部标题横幅与解释性副标题**：业务页面内容区顶部**严禁**出现 `<h1>` 大标题条、独立 `PageHeader` 组件（严禁在 `StripeKit.tsx` 中恢复 `PageHeader`）或“全量 XX 条 / 分层追踪…”等解释性废话文案；所有主次操作按钮（`+ 新建`、`导出`、`保存` 等）必须并入单行 `FilterToolbar`（`44px~48px`）右侧；无筛选条的纯看板页首屏直出 `MetricBand` 或 `SurfaceCard`。
2. **统一色板与排版**：固定采用横竖导航（顶栏 `48px #F3F6FA` + 左栏 `216px/58px #F3F6FA`）、工作区画布 `#F7F9FC`、单层白卡 `#FFFFFF`（结构边框 `#E2E8F0` / `#EDF2F7`，严禁卡片套卡片多层嵌套）、主色商务钴蓝 `#2356D8`（悬停 `#1B44B0`、浅底 `#EEF3FF`、浅框 `#C7D8FE`）、语义辅色森绿 `#0F8A5F` / 琥珀 `#D97706` / 绯红 `#DC2626` / 青蓝 `#0E7490` / 深靛 `#4338CA`；严禁回退使用 `#F7F5F0`、`#635BFF`、`stone-*` 或刺眼 `#3370FF`；全站金额、比率、编号、日期强制 `tabular-nums`。
3. **成套组件与矢量图标强制复用**：优先复用 [`src/components/ui/StripeKit.tsx`](../src/components/ui/StripeKit.tsx)、[`TableKit.tsx`](../src/components/ui/TableKit.tsx)、[`DataVizKit.tsx`](../src/components/ui/DataVizKit.tsx)、[`OverlayFormKit.tsx`](../src/components/ui/OverlayFormKit.tsx)；所有上游原厂标识统一走 [`VendorLogo.tsx`](../src/components/common/VendorLogo.tsx)，所有状态与重点/铁三角/MSP/KCP 徽章统一走 [`StatusBadge.tsx`](../src/components/common/StatusBadge.tsx) 与 [`VisualBadges.tsx`](../src/components/common/VisualBadges.tsx)，严禁出现原始 Unicode 符号（`★`、`✓`、`○`）。

### `C-GLOBAL-02` · 产品文案与交互动效红线
1. **零工程师腔 / 零 PRD 腔**：界面、按钮、占位符、Toast 与空状态中**严禁出现** `同源聚合`、`时间切片`、`熔断`、`门禁拦截`、`双向同步`、`自动回写`、`套餐自动旁路`、`模拟上传/模拟发送`、`Mock`、`Go Ready`、`API 契约` 等内部技术词；一句话只表达一个结果（如 `已保存`、`请先上传立项批复件`）。
2. **空间连续动效与按需展开**：侧滑抽屉、分段滑块（`layoutId`）、手风琴与弹窗须保持进入/退出方向一致的物理阻尼过渡；高级筛选、长检查卡、交接明细默认折叠或分页签按需呈现。

### `C-GLOBAL-03` · 单底座多版本松耦合与「关模块不断链」红线
1. 全系统只能维护**唯一一套代码底座**，通过 [`src/config/editions.ts`](../src/config/editions.ts) 与后端 `sys_edition_config` 的 **4 套版本（`basic / elite / pro / enterprise`）× 28 项 `FeatureKey`** 动态裁剪。
2. **跨模块依赖必须接入 `FeatureGate` 优雅旁路（Graceful Bypass）**：
   - 关闭 `sales.priceApproval` 时，项目推进至 `合同签约` 必须自动旁路价格审批门禁直接完结；
   - 关闭 `commerce.salesContract` 时，项目赢单签约额直接计入销售实绩，不阻塞目标与看板取数；
   - 关闭 `consign.pmpDelivery` 时，销售合同终审后直接进入履约态，不强派交付单；
   - 关闭 `hr.core` / `hr.talent` 时，新建项目、原厂矩阵、PMP 交付与客户交接中的人事智能推荐条自动静默隐藏；
   - 任何模块关闭后，一级导航、侧栏、`⌘K` 命令面板及客户/项目/合同详情关联子页签自动过滤隐藏，全站**零死链、零 404、零空报错面板**。

### `C-GLOBAL-04` · 四层数据权限、同级隔离与防越权红线
1. **前后端双重鉴权（禁止仅靠前端隐藏按钮）**：Go 后端所有查询与写操作必须经过统一中间件注入 GORM `ApplyDataScope` 与动作权限校验：
   - **第一层（模块/菜单开关）**：校验租户 `FeatureKey` 与角色 `roleDeniedMenus`；
   - **第二层（行级数据范围 `DataScopeMode`）**：
     - `ALL`：全司可见（高管/系统管理员）；
     - `DEPT_AND_SUB`：本部门及下级可见——**上级可穿透查看下属，下属严禁查看上级自有数据，同级销售之间（如王海洋与方明）严格互不可见**；
     - `BUSINESS_RELATED`：跨部门协同关联可见——**售前/交付/商务仅可见本人任主责、售前、售后或列入协同人名单的客户、商机与单据**，无关数据查询必须返回空；
     - `SELF_ONLY`：仅本人主责记录可见；
   - **第三层（个人级动作覆盖 `UserActionOverride`）**：鉴权优先级强制为 `个人级 Override (ALLOW / DENY) > 角色默认动作权限`（支撑同级两人中 A 可导出下载、B 禁止导出下载）；
   - **第四层（敏感字段脱敏）**：无 `field:unmaskPhone` 权限时后端响应直接掩码手机号中间 4 位；无 `field:unmaskAmount` 权限时后端与前端统一对合同底价/毛利敏感金额执行脱敏。

### `C-GLOBAL-05` · 接口契约、数值精度与防篡改审计红线
1. **统一 RESTful 响应信封**：所有 `/api/v1/*` 接口严格遵循 `{ "code": 0, "message": "ok", "data": ..., "meta": { "page": 1, "pageSize": 20, "total": 0 } }`，与 [`src/services/http.ts`](../src/services/http.ts) 及 [`src/types/oa.ts`](../src/types/oa.ts) `ApiResponse<T>` 完全一致。
2. **双模无损切换**：前端新增 `src/services/api/<module>.api.ts` 必须同时支持 `API_MODE === 'mock'`（读写本地持久化种子状态，响应结构包装为 `ApiResponse<T>`）与 `API_MODE === 'remote'`（调用 `request<T>` 请求 Go 后端），严禁在未启动后端时弄崩前端演示环境。
3. **金额精度与除零保护**：数据库金额统一采用 `NUMERIC(18,2)`（单位：元，前端万元展示统一精确换算），税率/折扣/权重采用 `NUMERIC(8,4)`；所有完成率、毛利率、覆盖倍数计算在分母 `<= 0` 时必须执行安全兜底，全站零 `NaN%` / `Infinity`。
4. **幂等与审计留痕**：审批流提交、合同生成、离职客户移交、外部 Webhook 回调必须支持 `Idempotency-Key` 或唯一业务单号防重；核心写操作追加写入只读审计表 `sys_audit_logs`（不随业务软删抹除）。

### `C-GLOBAL-06` · 模块文件边界与代码质量红线
1. **单点修改白名单机制**：开发任一模块 `Mxx` 时，仅允许新建/修改该模块说明书列出的**授权文件范围**；若需扩展全局类型（`src/types/oa.ts` / `hr.ts`），仅允许做**向后兼容的可选字段或新接口追加**，严禁重命名或删除其他模块在用的字段与方法签名。
2. **控制单文件体积**：新抽离的 `src/services/api/*.ts`、自定义 Hook 或拆分出的子组件单文件建议控制在 `<= 400` 行；禁止再向 `OAStoreContext.tsx`（5,208 行）新增超过 30 行的内联业务大函数（应抽至 `src/services/` 或 `src/utils/` 后在 Store 中薄封装调用）。
3. **零编译与运行错误门禁**：每个模块点开发完毕后，必须通过 `pnpm typecheck` 与 `pnpm build`（若含 Go 后端则同步通过 `go vet ./...` 与 `go test ./...`），浏览器控制台 `0 Error`。

### `C-GLOBAL-07` · AI 辅助功能与研发智能体安全红线
1. **Human-in-the-Loop（人机协同边界）**：所有 AI 能力（简历/证书解析、STAR 追问、铁三角组队推荐、交付派工推荐、绩效偏差提示、企微截图建单识别、数字助理问答）输出内容均须显式标识辅助属性，**必须经人工点击确认或提交后方可写入正式业务单据**；模型输出绝不直接作为权限变更、价格过审或工单自动结单的授权依据；关闭 AI 或大模型离线时，确定性规则引擎与主业务闭环必须 100% 正常可用。
2. **Office 文档读取防崩溃约束**：研发智能体查阅 `docs/` 下 `.docx` / `.doc` 文档时，**严禁直接调用 `read_file`**（防二进制注入导致 `HTTP 400 INVALID_ARGUMENT` 会话中断），必须统一使用脚本解析 `word/document.xml` 提取纯文本。

### `C-GLOBAL-08` · 远程阿里云实机开发与存量基础设施 100% 强制复用红线
1. **远程实机为唯一开发、构建与联调环境**：
   - 所有模块的前后端联调、Go 服务编译测试、数据库迁移与发布均在**远程阿里云机器**（`Ubuntu 24.04.5 LTS` · `8C14G` · **`Swap: 0B`**）上直接完成；前端源码与构建目录位于 `/opt/zhonganoa-web`（源码工作区 `/opt/zhonganoa/web`），Go 后端位于 `/opt/zhonganoa-server`（或 `/opt/zhonganoa/server`）。
   - **凭据零入库安全铁律**：SSH 主机与密码仅允许从本地 `.gitignore` 保护的 `远程.txt` 读取，远端数据库/Redis/MinIO/RabbitMQ 连接串仅通过服务器 `/opt/zhonganoa-server/.env`（权限 `0600`）注入，**严禁将任何明文 IP+密码、密钥写入代码库或 Markdown 文档**。
2. **远程阿里云存量组件 100% 复用与逻辑隔离清单（严禁重复安装或另起容器/进程）**：

   | 基础设施类别 | 阿里云宿主机既有实例（直接复用） | 内网连接端点 | 本项目专属逻辑隔离命名空间 | 绝对禁止红线（违反即事故） |
   | :--- | :--- | :--- | :--- | :--- |
   | **编译运行工具链** | `/opt/mssp-dev/tools/go/bin/go` (`1.26.12`)<br>`/opt/mssp-dev/tools/bin/node` (`v22.22.0`) | `export PATH=/opt/mssp-dev/tools/go/bin:/opt/mssp-dev/tools/bin:$PATH` | 独立 Go Module `zhonganoa-server` | 严禁在服务器重复下载安装第二套 Go / Node / NVM 工具链 |
   | **关系库 + 向量库** | Docker 容器 `mop-lan-postgres`<br>(`mop-ai-10005:postgres-vector`) | `127.0.0.1:12060` | 独立数据库 **`zhonganoa`**<br>独立最小权限角色 **`zhonganoa_app`** | 严禁另起 Postgres/MySQL 容器；严禁访问/修改 `mop*`、`mssp*`、`zabbix*` 库或重启该容器 |
   | **缓存与分布式锁** | Docker 容器 `mop-lan-redis`<br>(`redis:7.4.9-alpine`) | `127.0.0.1:12070` | 独立空闲逻辑库（如 **`DB 6`**）<br>强制全局 Key 前缀 **`zhonganoa:`** | 严禁另起 Redis 容器；**严禁执行 `FLUSHALL`、`FLUSHDB`、`KEYS *`** |
   | **对象存储 (S3)** | Docker 容器 `mop-lan-minio` | API `127.0.0.1:19000`<br>Console `127.0.0.1:19001` | 独立 Bucket **`zhonganoa-files`**<br>独立 AccessKey/Policy 仅限该桶 | 严禁另起 MinIO；严禁读写或删除其他系统的 Bucket |
   | **消息队列 (AMQP)** | Docker 容器 `mop-lan-rabbitmq`<br>(`rabbitmq:4.3.2-management`) | AMQP `127.0.0.1:5673`<br>UI `127.0.0.1:15673` | 独立 VHost **`/zhonganoa`**<br>交换机/队列前缀 **`zhonganoa.*`** | 严禁另起 MQ；严禁操作默认 `/` 或其他业务 VHost 的队列 |
   | **本地向量 Embedding** | Systemd `mop-kb-embedding.service`<br>(`llama-server` `qwen3-embedding:0.6b`) | `http://127.0.0.1:11434/v1/embeddings` | 仅在 `zhonganoa` 库的 `pgvector` 表存储向量 | 宿主机 `Swap: 0B`，**严禁另起 `ollama`、`llama-server` 或本地模型进程防 OOM** |
   | **Web 与反向代理** | Docker 容器 `zhonganoa-web-10005` + Systemd `zhonganoa-api.service` | 外网 `0.0.0.0:10005`<br>Go 后端 `127.0.0.1:18050` & `172.17.0.1:18050` | `/opt/zhonganoa-web/{dist,default.conf}` 反代 `/api/v1/` → `http://172.17.0.1:18050` | 严禁触碰 `80/443/10001/10010/10020/18010/18020~18022` 等同机已占端口；发版前必留 `dist_backup_*` |

---

## 三、 全系统 16 个功能模块拆解总表与依赖拓扑

### 3.1 模块化开发分层依赖图

```mermaid
flowchart TD
    subgraph L0["第一层：架构与鉴权底座 (P0 先行底座)"]
        M01["M01 应用外壳·四版本套餐·四层RBAC鉴权底座"]
    end

    subgraph L1["第二层：协同流转与主数据底座 (P0 核心主干)"]
        M02["M02 企业门户·公告知识·4大岗位个人看板"]
        M03["M03 团队日报31天5态批复热力矩阵与计划"]
        M04["M04 流程中心审批引擎与33条流程编排总线"]
        M05["M05 客户总库(认领/划转)·四级运营·客户360°"]
        M06["M06 客户资产聚合台账·渠道体系·供应链主数据"]
    end

    subgraph L2["第三层：打单·审批·业财·交付主链路 (P0 业务闭环)"]
        M07["M07 线索池转化·三栏手风琴项目驾驶舱·同源漏斗"]
        M08["M08 C631S可配置销售方法论·七步门禁·三环分析·KA铁三角"]
        M09["M09 价格审批毛利红线损益决策舱"]
        M10["M10 销售合同9联履约·制式签章·采购出入库·财务核销"]
        M11["M11 PMP 7步项目交付与POC测试工作台(含KCP1-4)"]
        M12["M12 400工单·企微群截图智能建单·巡检·MSP双向打通"]
    end

    subgraph L3["第四层：存量经营·目标倒推BI·业财人服AI与后台网关 (P1 增值壁垒)"]
        M13["M13 维保续费三栏工作台·客户经营·20家原厂生态矩阵"]
        M14["M14 销售/KA目标倒推·三级折叠BI·KPI组装器·指挥大屏"]
        M15["M15 轻量人事人才7大视图与全系统五大业财人服AI闭环"]
        M16["M16 AI数字助理工作台·原生管理后台治理·ERP/财务网关"]
    end

    M01 --> M02 & M03 & M04 & M05 & M06
    M04 & M05 --> M07
    M07 --> M08 --> M09 --> M10
    M10 --> M11 & M13
    M05 & M06 & M11 --> M12
    M03 & M07 & M10 & M11 & M12 & M13 --> M14
    M01 & M05 & M07 & M11 & M13 --> M15
    M01 & M04 & M10 & M15 --> M16
```

### 3.2 16 个原子功能模块（单点开发单元）总索引表

| 模块点 | 模块名称 | 优先级 | 绑定 `FeatureKey` | 前端现况 | 本轮单点开发核心交付物（前端服务化 + Go 后端） |
| :---: | :--- | :---: | :--- | :---: | :--- |
| **`M01`** | 应用外壳、四版本套餐与四层权限底座 | **P0** | 全局底座 | 已完成 UI/本地鉴权 | `auth.api.ts` + Go JWT/SSO、套餐开关表、四层 `RowScope` 中间件、个人按钮 `Override` 接口 |
| **`M02`** | 协同门户、公告知识库与 4 大角色看板 | **P0** | `synergy.portal` / `roleDashboards` / `expense` | 已完成 UI/聚合计算 | `synergy.api.ts` + 门户三率聚合接口、资讯已读回执表、4 角色实时指标接口、报销/培训 CRUD |
| **`M03`** | 团队工作日报 31 天批复矩阵与计划 | **P0** | `synergy.dailyReport` | 已完成矩阵与行内批复 | `dailyReport.api.ts` + 部门×成员×31天矩阵聚合 SQL、主管行内批复与已读回执接口、外勤统计源 |
| **`M04`** | 流程中心审批引擎与 33 条流程编排 | **P0** | `sales.priceApproval`（入口） | 已完成 8 视图与盖章抽屉 | `workflow.api.ts` + Go 状态机引擎（同意/驳回/转办/加签/传阅/委托）、业务单据事务回写总线 |
| **`M05`** | 客户总库、四级分层运营与客户 360° | **P0** | `basics.customer` / `customerOp` | 已完成 `1225` 认领与部门对焦 | `customer.api.ts` + 客户主表/联系人树、跨名下认领划转审批、客户交接事务、360° 聚合接口、启信代理 |
| **`M06`** | 客户资产维保台账、渠道与供应链主数据 | **P0** | `basics.asset` / `channel` / `commerce.purchase` | 已完成按公司一级聚合 | `assetChannel.api.ts` + 客户公司→设备清单复合台账接口、渠道档案与授信交接、供应商与产品库 API |
| **`M07`** | 线索池转化与三栏手风琴项目驾驶舱 | **P0** | `sales.leads` / `sales.projects` | 已完成三栏看板与 12 维筛选 | `salesProject.api.ts` + 线索认领转立项事务、三栏项目池查询、同源 7 阶漏斗接口、14/30 天停滞预警 |
| **`M08`** | `C631S` 可配置方法论、七步门禁与铁三角 | **P0** | `sales.projects` / `ironTriangle` | 已完成 `1225` 三环转盘与配置台 | `methodology.api.ts` + 企业自定义方法论 JSONB 配置、七步门禁校验、三环分析表、日报/报价联动、ATI/ATB |
| **`M09`** | 价格审批毛利红线损益决策舱 | **P0** | `sales.priceApproval` | 已完成四联损益决策面板 | `pricing.api.ts` + 毛利/双折扣/账期核算引擎、特价凭证存储、签约前置门禁与套餐关闭自动旁路守卫 |
| **`M10`** | 销售合同 9 联履约、制式签章与业财核销 | **P0** | `commerce.salesContract` / `purchase` / `finance` / `loan` | 已完成 7 节点看板与制式预览 | `commerce.api.ts` + 销售/采购合同主子表、标准合同 PDF 签章生成、出入库 SN 绑定、收付款核销与开票事务 |
| **`M11`** | PMP 7 步项目交付与 POC 测试工作台 | **P0** | `consign.pmpDelivery` | 已完成清单、定级与 KCP1-4 | `delivery.api.ts` + SS/S/A/标准自动定级、PMP 7 步与 KCP1~4 门禁接口、启动会邮件通知、风险升级、5 维评价 |
| **`M12`** | 400 工单、企微截图建单、巡检与 MSP 打通 | **P0** | `consign.ticket400` / `integration.wecomTicket` / `msp` | 已完成企微仿真与 MSP 视图 | `serviceTicket.api.ts` + 企微群 Webhook 接收与截图 OCR 归类建单、群消息回传、SN 保修反查、MSP 双向同步 |
| **`M13`** | 维保续费三栏、客户经营与 20 家原厂矩阵 | **P1** | `operation.renewal` / `brandMatrix` | 已完成三栏续费与 2×10 矩阵 | `operation.api.ts` + 资产到期 Cron 自动派生续费单、20 家原厂合同/商机/资产实时聚合 SQL、转线索/派单接口 |
| **`M14`** | 目标倒推、三级折叠 BI、KPI 组装与大屏 | **P1** | `target.management` / `analysis.bi` / `kpi.builder` | 已完成倒推沙盘、KPI 库与大屏 | `analyticsKpi.api.ts` + KA 目标物化视图（`<50ms`）、三级组织×品牌透视 SQL、16+ 行为自动取数引擎与大屏流 |
| **`M15`** | 轻量人事人才 7 视图与五大跨系统 AI 闭环 | **P1** | `hr.core` / `hr.talent` | 已完成 7 视图与 `hrAiEngine` | `hr.api.ts` + 员工 360/证书效期/招聘入职事务/假勤薪酬/九宫格 IDP 表、五大跨系统推荐与离职原子接棒 API |
| **`M16`** | AI 数字助理、原生管理后台治理与 ERP 网关 | **P1** | `synergy.portal` / `integration.erpFinance` | 已完成 6 智能体与后台 7 域 | `adminAi.api.ts` + 智能体知识库/可选在线 LLM 脱敏代理、组织字典/OAuth2/哈希链审计日志、ERP&财务双向网关 |

---

## 四、 逐模块单点开发说明书（提示词 Prompt & 硬性约束 Constraints）

> **使用方法**：以下每个模块点（`M01 ~ M16`）均为**自包含执行包**。开发某一模块时，直接复制该模块下的 **「单点开发提示词（Prompt）」** 发送给 AI 编程智能体（或作为研发工单说明书交付工程师），并以该模块的 **「硬性约束」** 与 **「单点验收清单」** 作为代码合入唯一标准。

---

### `M01` 应用外壳、单底座四版本套餐与四层权限鉴权底座

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0`（全系统地基模块，无前置依赖）
- **前端基线文件（已就绪）**：
  - 登录与外壳：[`src/pages/LoginPage.tsx`](../src/pages/LoginPage.tsx)、[`src/components/layout/AppShell.tsx`](../src/components/layout/AppShell.tsx)、[`src/components/layout/WorkspaceSidebar.tsx`](../src/components/layout/WorkspaceSidebar.tsx)、[`src/components/layout/AdminShell.tsx`](../src/components/layout/AdminShell.tsx)、[`src/components/common/CommandPalette.tsx`](../src/components/common/CommandPalette.tsx)、[`src/components/common/OnboardingModal.tsx`](../src/components/common/OnboardingModal.tsx)、[`src/components/common/Watermark.tsx`](../src/components/common/Watermark.tsx)
  - 套餐与鉴权：[`src/config/editions.ts`](../src/config/editions.ts)、[`src/config/navigation.ts`](../src/config/navigation.ts)、[`src/components/common/PermissionGuard.tsx`](../src/components/common/PermissionGuard.tsx)、[`src/components/ui/PermissionMatrixStudio.tsx`](../src/components/ui/PermissionMatrixStudio.tsx)、[`src/pages/admin/UnifiedAuthCenterPage.tsx`](../src/pages/admin/UnifiedAuthCenterPage.tsx)
  - HTTP 基础封装：[`src/services/http.ts`](../src/services/http.ts)
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/auth.api.ts` 与 `src/services/api/edition.api.ts`，封装登录/登出、当前用户权限快照（`/api/v1/auth/me`）、套餐切换与 `FeatureKey` 开关保存、角色菜单/数据范围配置、个人级动作覆盖（`UserActionOverride`）及在线会话强制下线接口，支持 `mock | remote` 双模无缝切换。
  2. **Go 后端初始化与鉴权底座**：初始化 `server/` Go 工程（`Gin + GORM + PostgreSQL + Redis`）、统一响应包 `pkg/response`、数据库迁移 `migrations/001_edition_and_rbac.sql`（`sys_edition_config`、`sys_org_depts`［含 `ancestors_path`］、`sys_users`、`sys_roles`、`sys_role_permissions`、`sys_user_action_overrides`、`sys_online_sessions`）。
  3. **四层权限核心中间件**：实现 `internal/featuregate/gate.go`（校验 `FeatureKey` 与旁路判定）及 `internal/perm/row_scope.go`（GORM `ApplyDataScope`：精准实现 `ALL`、`DEPT_AND_SUB` 上下级穿透+同级互不可见、`BUSINESS_RELATED` 售前/交付协同关联可见、`SELF_ONLY`，以及 `UserActionOverride` 优先级裁决与手机号/金额响应脱敏工具）。

#### 2. 模块专属硬性约束（Constraints）
- **UI 与交互约束**：除独立无侧栏的 `LoginPage.tsx` 外，`UnifiedAuthCenterPage.tsx` 及所有外壳子页面严禁新增顶部 `<h1>` 横幅；顶栏高度锁定 `48px` 冷铂 `#F3F6FA`，窄屏「更多」按钮固定在滚动区外侧不得裁切；`Ctrl+K / ⌘K` 命令面板必须自动过滤已关闭 `FeatureKey` 或当前角色禁用的路由。
- **文件修改边界**：前端仅允许新建 `src/services/api/{auth,edition}.api.ts` 并微调 `src/services/http.ts`、`UnifiedAuthCenterPage.tsx` 与 `OAStoreContext.tsx` 中的鉴权/套餐初始化读取逻辑；**严禁改动 `src/config/editions.ts` 现有的 4 套套餐 ID 与 28 个 `FeatureKey` 键名**。
- **安全与权限约束**：
  - 密码严禁明文落库（强制 `bcrypt` 哈希），JWT 失效或管理员点击「强制下线」后 Redis 会话黑名单须在 `< 1s` 内阻断该 Token 后续请求并返回 `401`；
  - `DEPT_AND_SUB` SQL 过滤必须同时满足：① 主管看本人 + 直属/下级部门全员；② 普通员工**看不到**上级主管数据；③ 同部门同级员工之间（如 `王海洋` 与 `方明`）**严格互不可见**；
  - 个人级 `UserActionOverride`（`DENY` / `ALLOW`）优先级必须高于角色默认按钮权限。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M01：应用外壳、单底座四版本套餐与四层权限鉴权底座】模块。

### 一、必读上下文文件
请先阅读以下文件掌握现有契约与规范（严禁猜测类型）：
1. `AGENTS.md`（全局 UI、色彩与文案最高红线）
2. `src/config/editions.ts`（4 套商业版本与 28 项 FeatureKey 定义）
3. `src/config/navigation.ts`（导航过滤 `filterModulesByFeatures` 与路由树）
4. `src/types/oa.ts`（`ApiResponse`、`PermissionCode`、`DataScopeMode`、`UserActionOverride`、`UserProfile`、`EditionStateConfig`）
5. `src/services/http.ts`、`src/components/common/PermissionGuard.tsx`、`src/pages/admin/UnifiedAuthCenterPage.tsx`

### 二、单点开发任务
1. **前端 API 双模服务化**：
   - 新建 `src/services/api/auth.api.ts` 与 `src/services/api/edition.api.ts`。
   - 当 `API_MODE === 'mock'` 时，保持与现有 `localStorage` 状态完全兼容；当 `API_MODE === 'remote'` 时，对接 `/api/v1/auth/{login,logout,me,password,sessions}` 与 `/api/v1/admin/rbac/{edition,features,roles,user-overrides}`。
   - 确保 `AppShell`、`CommandPalette` 与 `FeatureRouteGuard` 在切换套餐或禁用角色菜单后实时隐藏受限菜单与命令搜索项，零死链。
2. **Go 后端工程底座与四层权限引擎（`server/`）**：
   - 搭建 `server/` 标准分层结构（`cmd/server`、`internal/config`、`internal/middleware`、`internal/featuregate`、`internal/perm`、`pkg/response`）及 `migrations/001_edition_and_rbac.sql`（种子数据对齐 `docs/legacy-raw-data/04_organization_depts_users_roles.json` 与前端演示角色：向望俊/陈志远/王海洋/方明/李嘉豪）。
   - 实现 `FeatureGate` 中间件（模块关闭时接口返回明确业务码，并提供 `IsEnabled(key)` 供跨模块门禁优雅旁路调用）。
   - 实现通用 GORM Scope `ApplyDataScope(db, user, ScopeColumns)`，覆盖 `ALL`、`DEPT_AND_SUB`（利用 `ancestors_path` 与 `manager_id` 实现上级穿透下级、下级不可看上级、同级互不可见）、`BUSINESS_RELATED`（匹配 `sales_owner / pre_sales_owner / after_sales_owner / collaborators`）与 `SELF_ONLY`。
   - 实现 `HasActionPermission(user, resource, action)`（`sys_user_action_overrides` 优先于角色默认权限）与响应字段脱敏辅助函数 `MaskPhone` / `MaskAmount`。
   - 为 `ApplyDataScope` 与 `HasActionPermission` 编写表驱动单元测试 `internal/perm/perm_test.go`。

### 三、硬性约束（违反任一条即失败）
- **远程阿里云实机开发与组件复用**：全程在远程阿里云机器（凭据读本地 `远程.txt`，严禁入库）开发调试；直接使用 `/opt/mssp-dev/tools/go/bin/go` 与 `/opt/mssp-dev/tools/bin/node`；直接复用 `mop-lan-postgres`（`127.0.0.1:12060`）创建独立库 `zhonganoa` 与账号 `zhonganoa_app`，复用 `mop-lan-redis`（`127.0.0.1:12070`）独立逻辑库与强制前缀 `zhonganoa:`（严禁 `FLUSHDB/FLUSHALL` 或另启数据库/Redis 容器）；Go 服务部署为 `/opt/zhonganoa-server`（监听 `127.0.0.1:18050` 与 Docker 网桥 `172.17.0.1:18050`），复用现有 `zhonganoa-web-10005` 容器在 `/opt/zhonganoa-web/default.conf` 新增 `location ^~ /api/v1/ { proxy_pass http://172.17.0.1:18050; }` 反代。
- 严禁修改 `src/config/editions.ts` 中已有的 28 个 `FeatureKey` 字面量；严禁在任何业务页添加 `<h1>` 标题横幅或 `PageHeader`。
- 严禁破坏 `mock` 模式下的本地角色一键切换（演示视角切换器）与离线可运行性。
- 所有接口响应必须符合 `{ code: 0, message: "ok", data, meta }` 统一信封。

### 四、自检与交付验证
在远程阿里云机器上加载 `PATH=/opt/mssp-dev/tools/go/bin:/opt/mssp-dev/tools/bin:$PATH`，执行 `pnpm typecheck`、`pnpm build` 与 `cd /opt/zhonganoa-server && go test ./...`，通过 `zhonganoa-web-10005`（`:10005`）实测验证：① 切换 `basic/elite/pro/enterprise` 四套餐导航无死链；② 王海洋与方明同级互不可见、陈志远可看下属、李嘉豪仅看关联业务、方明单独禁用下载生效；③ 同机 `mop-lan-*` 与 `mssp-live-*` 服务零受影响。
````

#### 4. 单点独立验收标准
- [ ] `pnpm typecheck`、`pnpm build` 与 `go test ./internal/perm/... ./internal/featuregate/...` 全部 `0 Error`。
- [ ] 切换 4 套商业套餐时，顶部一级导航、左侧栏、`⌘K` 搜索索引同步裁剪且默认首页自动安全落位（零 404）。
- [ ] 单元测试与接口实测验证：同级销售互查返回 `0` 行、下级查上级返回 `0` 行、售前查非关联项目返回 `0` 行、`方明` 个人 `DENY data:download` 精准覆盖角色默认允许策略。
- [ ] 强制下线某在线会话后，持原 JWT 访问 `/api/v1/auth/me` 立即返回 `401` 并触发前端 `oa:auth-expired` 跳转登录页。

---

### `M02` 协同门户、公告知识库与 4 大岗位角色个人看板

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`
- **绑定 `FeatureKey`**：`synergy.portal`、`synergy.roleDashboards`、`synergy.expense`
- **前端基线文件（已就绪）**：
  - [`src/pages/synergy/EnterprisePortalPage.tsx`](../src/pages/synergy/EnterprisePortalPage.tsx)（目标三率卡、团队/个人均值对比排行榜、案例知识库与 6 栏企业资讯抽屉）
  - [`src/pages/synergy/RoleDashboardPage.tsx`](../src/pages/synergy/RoleDashboardPage.tsx)（销售/售前/售后/商务 4 类个人工作台）
  - [`src/pages/synergy/InfoReleasePage.tsx`](../src/pages/synergy/InfoReleasePage.tsx)（左树右表信息发布与阅读器）
  - [`src/pages/GenericModulePage.tsx`](../src/pages/GenericModulePage.tsx)（承载 `lx_expense_account` 费用报销、`lx_business_cultivate` 业务培训）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/synergy/{lx_info_release,lx_expense_account,lx_business_cultivate,lx_market_activities,lx_project_task}.json`、`system/lx_info_release_catalog.json`
- **本模块单点开发交付清单**：
  1. **前端服务化与细节清理**：新建 `src/services/api/synergy.api.ts`（封装门户仪表盘聚合、资讯目录与文章 CRUD/已读标记、4 类角色看板聚合指标、费用报销及培训台账 CRUD）；同步清理 `src/mock/schemas.ts` 中协同台账残留的冗余 `subtitle` 文案。
  2. **Go 后端表与聚合接口**：交付 `migrations/002_synergy_portal_office.sql`（`syn_info_catalogs`、`syn_info_articles`、`syn_article_reads`、`syn_expense_accounts` + 明细子表 `syn_expense_items`、`syn_business_trainings`）与 `/api/v1/synergy/*` 接口。
  3. **四角色看板后端实时计算器**：按当前登录人权限与角色实时聚合：
     - 销售看板：7 阶实时商机漏斗 + 加权预测额 + 客户家数（有商机/有产出）+ 跟进方式占比 + 电话/上门/新增立项排名；
     - 售前看板：支持项目数 + 单项目耗时三档（`<3天 / 3-5天 / >5天`）+ 赢单率 + **技术认可达成率** + 标准化方案输出排名；
     - 售后看板：负责交付单进度 + 400/MSP 工单 SLA 达标率 + 五维客户满意度均分 + 本月驻场/重保负荷；
     - 商务看板：销采合同状态双环 + **应收/应付 7 天将到期 vs 已超期（笔数 + 金额双柱）** + **自产 vs 过单**审核及时率与准确率。

#### 2. 模块专属硬性约束（Constraints）
- **UI 与图表约束**：`EnterprisePortalPage` 与 `RoleDashboardPage` 严禁出现深色大面积渐变宣传横幅或顶部页面标题白条；排行榜必须使用 `BenchmarkRankChart` / 单色商务蓝铂条形图并清晰标注团队均值线，严禁坐标轴文字与数值标签重叠；所有 ECharts 必须通过受控 [`EChart.tsx`](../src/components/common/EChart.tsx) 渲染，快速切页零 `setOption of null` 报错。
- **文件修改边界**：仅允许新建 `src/services/api/synergy.api.ts` 并修改 `EnterprisePortalPage.tsx`、`RoleDashboardPage.tsx`、`InfoReleasePage.tsx` 及 `src/mock/schemas.ts` 中 `synergy` 相关 Schema；严禁篡改销售项目或合同的底层数据结构。
- **计算口径与降级约束**：
  - 门户三大完成率（销售目标完成率、战略产品完成率、回款完成率）在目标分母为 `0` 或未配置时，必须安全返回 `0.0%` 并展示“待设定目标”轻量提示，严禁出现 `NaN%` 或 `Infinity%`；
  - 当套餐关闭 `commerce.salesContract`（如 `basic` 基础版）时，门户销售完成率自动降级读取已推进至 `合同签约` 阶段的项目签约金额汇总，确保基础版门户数据依然鲜活准确。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M02：协同门户、公告知识库与 4 大岗位角色个人看板】模块。

### 一、必读上下文文件
1. `AGENTS.md`（零顶部标题横幅、零解释性废话、商务蓝铂色彩与 ECharts 排版规范）
2. `src/pages/synergy/EnterprisePortalPage.tsx`
3. `src/pages/synergy/RoleDashboardPage.tsx`
4. `src/pages/synergy/InfoReleasePage.tsx`
5. `src/components/ui/BenchmarkRankChart.tsx`、`src/components/common/EChart.tsx`
6. `docs/legacy-raw-data/models/synergy/lx_info_release.json`、`lx_expense_account.json`、`lx_business_cultivate.json`

### 二、单点开发任务
1. **前端服务层解耦与口径加固**：
   - 新建 `src/services/api/synergy.api.ts`，提供 `getPortalOverview(period: 'year' | 'quarter')`、`getRoleDashboard(role: 'sales' | 'presales' | 'aftersales' | 'business')`、`listInfoArticles`、`markArticleRead`、`saveInfoArticle` 及费用报销/业务培训 CRUD（兼容 `VITE_API_MODE=mock | remote`）。
   - 检查并确保 `EnterprisePortalPage`（本年度/本季度切换、三率卡片点击下钻、资讯阅读抽屉上一篇/下一篇翻阅自动标已读）与 `RoleDashboardPage`（售前技术认可达成率 & 耗时三档、商务 7 天临期 vs 已超期应收应付双柱 & 自产/过单拆分）所有指标全部由同源业务数据驱动，零死写假数字。
   - 清理 `src/mock/schemas.ts` 中协同办公台账（报销/培训/周报等）的工程师腔 `subtitle` 字段。
2. **Go 后端接口与 SQL 落地（`server/`）**：
   - 编写 `migrations/002_synergy_portal_office.sql`，建立公告目录表、资讯知识库表、员工已读回执表、费用报销主子表与业务培训表。
   - 实现 `GET /api/v1/synergy/portal/overview`、`GET /api/v1/synergy/dashboards/:role`、`CRUD /api/v1/synergy/articles`、`POST /api/v1/synergy/articles/:id/read`、`CRUD /api/v1/synergy/expenses`、`CRUD /api/v1/synergy/trainings`。
   - 门户聚合接口须内建 `FeatureGate` 降级逻辑：若 `commerce.salesContract` 未启用，自动从 `sales_projects (stage='合同签约')` 聚合签约实绩。

### 三、硬性约束
- 4 类个人看板首屏直出指标带与图表，严禁在页面顶部渲染任何标题条或欢迎口号横幅。
- 全站比率计算强制除零保护（分母 `<=0` 时返回 `0`），金额与比率列全部启用 `tabular-nums`。
- 费用报销列表与详情必须严格经过 `M01` 的 `ApplyDataScope` 过滤（普通员工仅看本人报销，主管看本部门及下级，财务/管理员看全局）。
- **远程阿里云开发与组件复用**：直接在远程阿里云机器开发构建，复用 `/opt/mssp-dev/tools` 下的 Go/Node 工具链、`mop-lan-postgres`（`127.0.0.1:12060` 独立库 `zhonganoa`）、`mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:` 前缀缓存门户热点指标）及 `mop-lan-minio`（`127.0.0.1:19000` 独立桶 `zhonganoa-files` 存储资讯/报销票据附件），严禁另起中间件。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build`（备份 `dist_backup_*` 后同步至 `/opt/zhonganoa-web/dist`）与 `go test ./internal/domain/synergy/...`，通过 `:10005` 实测切换年度/季度与 4 类角色看板验证 ECharts 零警告、分母为 0 时无 `NaN%`、基础版关闭合同模块后门户实绩仍正常联动。
````

#### 4. 单点独立验收标准
- [ ] `EnterprisePortalPage` 与 `RoleDashboardPage`（4 角色）首屏无顶部标题白条，快速来回切换路由 10 次控制台 `0 Error`。
- [ ] 售前看板准确展示「技术认可达成率」与 `<3天 / 3-5天 / >5天` 耗时分布；商务看板准确拆分「7 天将到期 vs 已超期」及「自产 vs 过单」。
- [ ] 阅读任意企业资讯/案例后自动写入 `已读` 回执并支持抽屉内上一篇/下一篇连续翻阅；`basic` 套餐下门户业绩卡片正常取数无报错。

---

### `M03` 团队工作日报 31 天 5 态批复热力矩阵与工作计划

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`
- **绑定 `FeatureKey`**：`synergy.dailyReport`
- **前端基线文件（已就绪）**：
  - [`src/pages/synergy/WorkReportDashboardPage.tsx`](../src/pages/synergy/WorkReportDashboardPage.tsx)
  - [`src/components/ui/TeamReportMatrix.tsx`](../src/components/ui/TeamReportMatrix.tsx)
- **关联旧表 Schema**：`docs/legacy-raw-data/models/synergy/{lx_work_report,lx_weekly_report,lx_work_plan}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/dailyReport.api.ts`，封装月度「部门×成员×1~31日」二维矩阵查询、单日/单人明细查询、新增/补填工作日报、主管行内一键批复、员工查看批复自动标记 `已读`、工作计划 CRUD 接口。
  2. **Go 后端表与高性能矩阵聚合接口**：交付 `migrations/003_synergy_daily_reports.sql`（`syn_daily_reports`［含 `(report_month, owner_id, report_date)` 复合索引、`work_type`、`work_mode`（现场上门/远程电话/公司坐班）、`status`、`review_status`、`review_comment`、`reviewer_id`、`read_by_owner`、`source_project_id`］、`syn_work_plans`）及 `/api/v1/synergy/daily-reports/*` 接口。
  3. **跨模块标准联动槽位**：提供标准内部调用接口供 `M08`（项目下一步计划一键「同步至日报」）、`M14`（KPI `KPI_VISIT_ONSITE` 现场上门拜访次数与 `KPI_REPORT_ONTIME` 按时填报率自动取数）及 `M15`（假勤管理自动核对外勤上门人天）直接消费。

#### 2. 模块专属硬性约束（Constraints）
- **矩阵视觉与交互约束**：
  - 上半区必须维持「左侧冻结 `部门（可折叠+累计批复次数） | 成员（姓名+被批复次数）` + 右侧 `1~31 日`（上日期、下星期双层表头）」的紧凑瑞士网格矩阵；
  - 5 态单元格语义色克制清晰：**已批复（森绿底点）**、**已填待批复（绯红/琥珀提醒点，提示主管待阅批）**、**跟进中（钴蓝点）**、**工作日未填（浅灰空心/漏填态，点击可一键补填）**、**周末休假（极浅冷灰底）**；
  - 点击任意「人×日」单元格，同页下半区明细表即时聚焦该员工当日报告并支持主管就地批复（批复后红格即时转绿并计入批复次数，无需跳页）。
- **文件修改边界**：仅允许新建 `src/services/api/dailyReport.api.ts` 并修改 `WorkReportDashboardPage.tsx`、`TeamReportMatrix.tsx`；严禁破坏 `DailyReportRow` 对外暴露的字段契约。
- **数据权限约束**：普通员工打开日报总览仅展示本人一行 31 天矩阵；部门主管自动展示本部门及下级团队全员矩阵（严禁看到平级其他部门或上级领导日报）；高管/管理员可切换全公司各部门折叠查看；仅上级主管对下属日报拥有「批复」动作权限（本人不可批复自己）。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M03：团队工作日报 31 天 5 态批复热力矩阵与工作计划】模块。

### 一、必读上下文文件
1. `AGENTS.md`（单行 FilterToolbar、商务蓝铂语义色与人话文案规范）
2. `src/pages/synergy/WorkReportDashboardPage.tsx`
3. `src/components/ui/TeamReportMatrix.tsx`
4. `src/mock/businessData.ts`（`DailyReportRow` 与 `ORG_EMPLOYEES` 结构）
5. `docs/legacy-raw-data/models/synergy/lx_work_report.json`、`lx_work_plan.json`

### 二、单点开发任务
1. **前端服务层抽离与交互闭环核验**：
   - 新建 `src/services/api/dailyReport.api.ts`，提供 `getMonthlyMatrix(month, dept?, owner?)`、`createDailyReport`、`reviewDailyReport(id, comment)`、`markReviewRead(id)`、`toggleReportStatus(id)`、`listWorkPlans`、`createWorkPlan`（支持 `mock | remote` 双模）。
   - 确保：① 点击矩阵中未填日期单元格可直接预填该日期打开补填弹窗；② 主管点击下方明细「批复」保存后，上方矩阵对应红格立即转绿、部门与个人批复次数即时 `+1`；③ 员工本人点开已批复日报详情自动将批复回执更新为 `已读`。
2. **Go 后端接口与跨模块数据源落地（`server/`）**：
   - 编写 `migrations/003_synergy_daily_reports.sql`，建立 `syn_daily_reports` 与 `syn_work_plans` 表，为 `(report_date, owner_id)` 与 `(owner_id, work_mode, status)` 建立复合索引。
   - 实现 `GET /api/v1/synergy/daily-reports/matrix`（结合 `ApplyDataScope` 一次返回当前可见部门树、成员列表、31 天单元格聚合状态与批复计数，50 人×31 天查询响应 `< 40ms`）、`POST /api/v1/synergy/daily-reports`、`POST /api/v1/synergy/daily-reports/:id/review`（校验批复人必须为报告人的上级主管或管理员）、`POST /api/v1/synergy/daily-reports/:id/read-receipt`。
   - 暴露内部 Service 方法 `UpsertFromProjectPlan(...)`（供项目下一步计划一键同步日报）与 `CountOnsiteDays(userId, month)`（供 KPI 与假勤模块取数）。

### 三、硬性约束
- 状态文案必须使用自然人话（`已完成 / 跟进中 / 未填 / 已批复 / 待批复`），严禁出现技术术语。
- 严格执行 `ApplyDataScope`：普通销售登录后矩阵只能出现自己 1 行，同级成员日报 0 泄露；严禁员工自批自阅。
- 单行 `FilterToolbar` 整合视图切换（`工作日报总览 | 工作计划`）、月份、部门、成员筛选、状态快筛图例与 `+ 新增报告`，禁止双层顶栏。
- **远程阿里云开发与组件复用**：在远程阿里云机器上使用既有 `/opt/mssp-dev/tools` Go/Node 工具链开发，表与索引直接迁移至复用的 `mop-lan-postgres`（`127.0.0.1:12060` 独立库 `zhonganoa`），矩阵短期缓存复用 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:daily_matrix:*`），严禁新装数据库或缓存实例。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/dailyreport/...`，经 `:10005` 网关分别以普通销售（王海洋）和部门主管（陈志远）身份验证矩阵可见行数、行内批复红转绿联动及已读回执更新。
````

#### 4. 单点独立验收标准
- [ ] `50 人 × 31 天` 团队矩阵横向与纵向冻结表头滚动顺滑无错位，后端矩阵聚合接口 P99 `< 40ms`。
- [ ] 主管陈志远登录可见所辖销售团队全员矩阵，批复未批复日报后单元格即时由待批态转森绿已批态且批复次数 `+1`；王海洋登录仅见本人 1 行且无批复他人权限。
- [ ] `work_mode = '现场上门'` 的已完成日报数可被 KPI 与假勤接口精确读取，口径 100% 一致。

---

### `M04` 流程中心审批引擎与 33 条业务流程编排总线

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`
- **绑定 `FeatureKey`**：流程中心主导航默认随审批类特性（如 `sales.priceApproval` / `commerce.salesContract` / `synergy.expense`）开启；`basic` 纯轻量版无需重审批卡点。
- **前端基线文件（已就绪）**：
  - [`src/pages/workflow/WorkflowCenterPage.tsx`](../src/pages/workflow/WorkflowCenterPage.tsx)（8 大视图：我的待办/待阅/已办/已阅/我的流程/流程委托/流程实例查询/任务查询）
  - [`src/pages/workflow/StartWorkflowPage.tsx`](../src/pages/workflow/StartWorkflowPage.tsx) & [`src/components/workflow/StartWorkflowDrawer.tsx`](../src/components/workflow/StartWorkflowDrawer.tsx)（33 条核心业务流程分类检索与预填发起）
  - [`src/components/workflow/WorkflowDetailDrawer.tsx`](../src/components/workflow/WorkflowDetailDrawer.tsx)（表单/流程图/审批日志三合一侧滑抽屉、主子表渲染、附件摘要预览、电子签章与仪式感通过反馈）
  - [`src/components/workflow/WorkflowFlowchart.tsx`](../src/components/workflow/WorkflowFlowchart.tsx)（矢量节点流程图）
  - [`src/mock/workflows.ts`](../src/mock/workflows.ts) & [`src/store/OAStoreContext.tsx`](../src/store/OAStoreContext.tsx) 中的 `applyWorkflowWriteBack`（L445-L786）
- **关联旧表与回调存档**：`docs/legacy-raw-data/02_models_schemas_all_62.json`（各模型 `workflowCodes` 节点定义）、`05_integration_services_15_endpoints.json`（原 15 个审批完成业务回写接口）
- **本模块单点开发交付清单**：
  1. **前端服务化与写回逻辑模块化**：新建 `src/services/api/workflow.api.ts` 与 `src/services/workflowWriteBack.ts`（将 `OAStoreContext.tsx` 中 340+ 行的 `applyWorkflowWriteBack` 独立抽离为清晰、可单测的领域回写协调器），支持待办审批（同意/驳回/转办/加签/撤回/催办）、待阅批量已阅、33 条模板发起与流程委托 CRUD 的 `mock | remote` 双模调用。
  2. **Go 后端原生状态机审批引擎**：交付 `migrations/004_workflow_engine.sql`（`wf_templates`［预置清理测试垃圾后的 33 条正式流程模板与节点 DAG］、`wf_instances`、`wf_tasks`、`wf_approval_logs`、`wf_delegations`）与 `internal/workflow/engine.go`。
  3. **事务级业务回写总线（替代旧低代码 SCP 外部回调）**：在 Go `internal/workflow/writeback_bus.go` 中将原 `05_integration_services_15_endpoints.json` 的回调逻辑内聚为同库数据库事务钩子（如：《项目价格审批》终审通过自动解锁对应项目签约门禁；《销售合同》终审通过按 `FeatureGate` 自动激活合同履约并派发 PMP 交付单；《收款核销审批》通过自动累加合同实收回款额），并支持 `Idempotency-Key` 防止重复连点产生双份下游单据。

#### 2. 模块专属硬性约束（Constraints）
- **UI 与动效约束**：
  - `WorkflowCenterPage` 8 视图与 `StartWorkflowPage` 必须保持单行 `FilterToolbar` 通栏布局，严禁恢复彩虹渐变大图标卡片或多余功能说明文字；
  - `WorkflowDetailDrawer` 内部严禁卡片套灰框，使用细分割线与 `SegmentedTabs`（`layoutId` 滑块）切换「申请表单 / 流程跟踪图 / 审批记录」；点击「同意」保持克制优雅的完成反馈并即时扣减顶栏与侧栏 `todoCount` 角标；
  - 彻底剔除原旧系统 `测试应用` 下的垃圾流程模板（`test_test01`、`test_ceshi23` / `111`），正式目录锁定 33 条标准业务流程。
- **文件修改边界**：允许新建 `src/services/api/workflow.api.ts`、`src/services/workflowWriteBack.ts`，修改 `src/pages/workflow/*`、`src/components/workflow/{WorkflowDetailDrawer,WorkflowFlowchart,StartWorkflowDrawer}.tsx` 及 `OAStoreContext.tsx` 中工作流相关方法委托；严禁破坏 `openStartWorkflow(preset)` 供各业务页一键带参发起流程的调用签名。
- **事务与幂等安全约束**：
  - 审批动作接口 `POST /api/v1/workflows/tasks/:id/action` 必须校验当前登录人是否为该待办节点合法处理人（或处于有效期内 `wf_delegations` 的受托人），越权审批直接返回 `403`；
  - 同一 `task_id` 并发重复提交 `approve/reject` 时，数据库悲观锁/乐观锁 `version` 必须保证**仅首次提交生效且下游业务回写只触发 1 次**；
  - 委托规则创建时必须拦截循环委托（如 `A → B → A`）。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M04：流程中心审批引擎与 33 条业务流程编排总线】模块。

### 一、必读上下文文件
1. `AGENTS.md`（单行工具条、零容器套容器、空间连续动效与简洁文案规范）
2. `src/pages/workflow/WorkflowCenterPage.tsx`、`src/pages/workflow/StartWorkflowPage.tsx`
3. `src/components/workflow/WorkflowDetailDrawer.tsx`、`WorkflowFlowchart.tsx`、`StartWorkflowDrawer.tsx`
4. `src/mock/workflows.ts`、`src/store/OAStoreContext.tsx`（重点阅读 `applyWorkflowWriteBack` L445-L786 与 `openStartWorkflow`）
5. `docs/legacy-raw-data/05_integration_services_15_endpoints.json`

### 二、单点开发任务
1. **前端服务层抽离与 `OAStoreContext` 减重**：
   - 将 `OAStoreContext.tsx` 中的 `applyWorkflowWriteBack` 完整抽离至独立纯函数/协调器模块 `src/services/workflowWriteBack.ts`（确保在 `FeatureGate` 关闭下游模块时优雅旁路，绝不报错）。
   - 新建 `src/services/api/workflow.api.ts`，封装 8 类任务/实例查询、单条与批量审批（`approve / reject / transfer / addSign / withdraw / urge`）、批量标记已阅、发起流程实例、委托规则 CRUD（兼容 `mock | remote` 双模）。
   - 保持 `openStartWorkflow(preset)` 全局调用签名 100% 向后兼容，确保从项目、合同、交付、人事各页面一键拉起预填流程抽屉零回归问题。
2. **Go 后端状态机引擎与事务回写总线（`server/`）**：
   - 编写 `migrations/004_workflow_engine.sql`（含 33 条标准流程模板种子数据、SLA 时限配置、实例表、节点任务表、审批日志表、委托代理表）。
   - 实现 `internal/workflow/engine.go`：支持串行审批、多人会签、驳回至发起人/上一节点、转办、加签、抄送待阅、有效期内自动按 `wf_delegations` 路由受托人（并拦截循环委托）、SLA 超时状态计算。
   - 实现 `internal/workflow/writeback_bus.go`：在同一数据库事务中执行终审通过后的业务单据状态回写（价格审批解锁项目签约、销售合同生效并根据 `FeatureGate.IsEnabled("consign.pmpDelivery")` 决定是否自动派生交付单、收付款核销更新合同已收已付金额等）。
   - 编写并发幂等与循环委托拦截单元测试 `internal/workflow/engine_test.go`。

### 三、硬性约束
- 严禁引入任何低代码动态表单设计器或垃圾测试模板（仅保留 33 条纯净业务流程）。
- 审批按钮点击必须具备乐观防抖与服务端 `version` 乐观锁双重幂等保护，并发双击「同意」下游派生单据数恒为 `1`。
- 审批详情抽屉中若单据为《项目价格审批》，必须无缝挂载 `PriceApprovalDecisionPanel` 损益决策头部（与 `M09` 保持插槽契约稳定）。
- **远程阿里云开发与组件复用**：在远程阿里云机器上开发联调，复用 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库）承载审批状态机事务、复用 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:wf_lock:*`）做审批分布式防重锁、复用 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶）存储流程附件与电子签章、复用 `mop-lan-rabbitmq`（`127.0.0.1:5673` `/zhonganoa` vhost）异步投递催办与抄送通知。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/workflow/...`，验证：① 待办审批通过后角标即时 `-1`、转入我的已办且关联业务单据状态同步更新；② 待阅批量已阅生效；③ 循环委托被拦截；④ 并发重复提交任务返回幂等安全响应。
````

#### 4. 单点独立验收标准
- [ ] `OAStoreContext.tsx` 成功剥离 `applyWorkflowWriteBack` 大块内联代码，编译零错误且全站 33 条流程发起与审批回写 100% 正常。
- [ ] Go 状态机单测覆盖：正常流转、驳回重提、有效委托自动转交、`A→B→A` 循环委托拒绝、并发双击审批仅产生 `1` 条下游单据、非当前节点处理人越权审批返回 `403`。
- [ ] 关闭 `consign.pmpDelivery` 开关时，《销售合同》终审通过自动完成合同生效且不产生脏交付单、不抛异常。

---

### `M05` 客户总库（认领/划转/交接）、四级分层运营与客户 360° 全景档案

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M04`
- **绑定 `FeatureKey`**：`basics.customer`（基础版即开启）、`basics.customerOp`（专业版及以上开启；关闭时侧栏自动回退保留基础客户档案入口不断链）
- **前端基线文件（已就绪，含 `1225` 最新改造）**：
  - [`src/pages/crm/CustomerArchivePage.tsx`](../src/pages/crm/CustomerArchivePage.tsx)（独立全司客户总库：① 全员可查客户归属负责人与跟进状态防撞单；② 跨名下认领/划转申请；③ 离职/调岗客户批量交接）
  - [`src/pages/crm/CustomerOperationPage.tsx`](../src/pages/crm/CustomerOperationPage.tsx)（四级分层［明星/金牛/潜力/常规，支持自定义别名］+ **按部门 / 按销售个人同频对焦查询器**，实时联动顶部 3 张目标看板与下方 4 列组动态客户表）
  - [`src/components/crm/Customer360Drawer.tsx`](../src/components/crm/Customer360Drawer.tsx)（9 大关联页签、年/季/月核心指标带、`DecisionTreeOrgChart` 联系人决策关系树、新签项目 vs 续费项目［30/60/90天快筛］双子表、KA 铁三角准入升级）
  - [`src/components/forms/CustomerFormDrawer.tsx`](../src/components/forms/CustomerFormDrawer.tsx)（新建/编辑客户、启信工商信息一键补全）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/basics/{lx_client_info,lx_contacts_info,lx_client_apply}.json`、`system/{lx_business_info,lx_client_info_trace,lx_industry}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离与文案收敛**：新建 `src/services/api/customer.api.ts`（封装全司客户归属检索、受权限过滤的管户详情列表、客户 360° 聚合查询、新建客户与工商查验、联系人决策树节点 CRUD、跨名下认领/划转申请提交与审批、客户批量交接、KA 铁三角升级）；清理 `GenericModulePage.tsx` 中 `CUSTOMER_SCHEMA.subtitle` 冗余文案。
  2. **Go 后端客户主数据与双层可见性模型**：交付 `migrations/005_crm_customers_360.sql`（`crm_customers`、`crm_customer_contacts`［含 `parent_id`、决策角色、支持立场］、`crm_customer_claim_requests`、`crm_customer_transfer_logs`、`crm_qixin_cache`）。
  3. **核心权限区分机制（总库查重 vs 私海详情隔离）**：
     - `GET /api/v1/customers/directory`（全司查重总库目录）：对全体在职销售开放**脱敏摘要级可见**（仅返回客户名称、行业、当前归属销售负责人、跟进活跃状态、是否可申请划转，**严禁返回非本人名下客户的联系人手机号、合同金额与跟进私密详情**）；
     - `GET /api/v1/customers` & `GET /api/v1/customers/:id/360`（私海运营与 360° 档案）：严格套用 `M01` `ApplyDataScope`（同级销售互不可见详情，主管支持按部门/下属销售对焦穿透，售前按业务关联可见）。

#### 2. 模块专属硬性约束（Constraints）
- **UI 与业务口径约束**：
  - 客户分层严格锁定 **4 级**（`明星客户 / 金牛客户 / 潜力客户 / 常规客户`，显示文案读取 `methodologyConfig.tierLabels`），严禁回退出现第 5 级“一般客户”；
  - `CustomerOperationPage` 切换「部门 / 销售个人」选择器时，顶部三张看板（分层目标达成、目标推进、KA 覆盖）与下方客户宽表必须 **100% 同源同频刷新**，支撑主管与销售逐人复盘对盘；
  - `Customer360Drawer` 的 9 个子页签必须按 `FeatureKey` 动态裁剪（例如 `basic` 基础版自动隐藏 `销售合同 / 测试 / 交付 / 400与MSP服务 / 客户资产` 未启用页签，零空报错面板）。
- **文件修改边界**：仅允许新建 `src/services/api/customer.api.ts`，修改 `CustomerArchivePage.tsx`、`CustomerOperationPage.tsx`、`Customer360Drawer.tsx`、`CustomerFormDrawer.tsx`、`DecisionTreeOrgChart.tsx` 及 `GenericModulePage.tsx` 的 `CUSTOMER_SCHEMA`；严禁破坏 `onOpenProject` 或 `M15` 离职智能接棒对客户移交函数的调用契约。
- **数据安全与防撞单约束**：
  - 新建客户提交时后端必须对规范化企业全称与统一社会信用代码做 `UNIQUE` 唯一性校验，撞单时友好提示当前归属负责人并引导走「跨名下划转申请」；
  - 客户交接（`POST /api/v1/customers/transfer`）必须在单个数据库事务内同步移交名下客户主责人、可选在途商机并写入 `crm_customer_transfer_logs` 留痕表。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M05：客户总库（认领/划转/交接）、四级分层运营与客户 360° 全景档案】模块。

### 一、必读上下文文件
1. `AGENTS.md`（零顶部标题横幅、单行 FilterToolbar、商务蓝铂色彩与矢量徽章规范）
2. `src/pages/crm/CustomerArchivePage.tsx`（全司客户总库、归属查询、跨名下认领划转、离职交接）
3. `src/pages/crm/CustomerOperationPage.tsx`（四级分层运营、部门+销售个人同频对焦看板）
4. `src/components/crm/Customer360Drawer.tsx`、`src/components/ui/DecisionTreeOrgChart.tsx`、`src/components/forms/CustomerFormDrawer.tsx`
5. `docs/legacy-raw-data/models/basics/lx_client_info.json`、`lx_contacts_info.json`

### 二、单点开发任务
1. **前端服务层抽离与细节收敛**：
   - 新建 `src/services/api/customer.api.ts`，封装 `searchCustomerDirectory`（全司防撞单目录）、`listScopedCustomers`（支持部门/个人/分层/周期过滤）、`getCustomer360`、`createCustomer`、`queryQixinBusinessInfo`、`upsertContactNode`、`submitClaimOrTransferRequest`、`reviewClaimRequest`、`transferCustomers`、`promoteToIronTriangle`（支持 `mock | remote` 双模）。
   - 清理 `src/pages/GenericModulePage.tsx` 中 `CUSTOMER_SCHEMA` 的废话 `subtitle`。
   - 核验 `Customer360Drawer` 中各关联子页签均已接入 `isFeatureEnabled(...)` 动态过滤，且联系人电话与敏感产值均经过 `maskPhone` / `maskAmount` 权限控制。
2. **Go 后端接口与双层权限隔离落地（`server/`）**：
   - 编写 `migrations/005_crm_customers_360.sql`，建立客户主表（含统一信用代码唯一索引、四级分层、铁三角团队、近 3 年产值缓存列）、树形联系人表、认领/划转审批单表与变更留痕表。
   - 实现区分鉴权的双接口：`/api/v1/customers/directory`（全员可查客户归属负责人与跟进活跃度，物理剥离敏感联系方式与商业金额）与 `/api/v1/customers` + `/api/v1/customers/:id/360`（严格强制 `ApplyDataScope`，非本人/非下属/非协同客户访问 360° 直接返回 `403`）。
   - 实现跨名下划转审批通过及主动交接的事务接口（原子更新客户归属、同步可选在途商机归属、追加留痕审计）。

### 三、硬性约束
- 严禁在 `directory` 查重接口中泄露他人名下客户的联系人电话、报价、合同金额或跟进纪要。
- `CustomerOperationPage` 切换部门或销售个人时，顶部三张指标图表与下方表格数据必须 100% 同步重算，零静态假数据。
- 关闭 `basics.customerOp`（如 `basic` 套餐）时，客户档案列表与新建/360° 核心主信息必须独立顺畅可用。
- **远程阿里云开发与组件复用**：全程在远程阿里云机器开发联调，复用 `/opt/mssp-dev/tools` Go/Node 工具链、`mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库）、`mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:qixin:*` 缓存工商查验结果）与 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶存储客户拓扑与资信附件）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/customer/...`，经 `:10005` 实测验证：① 王海洋可在客户总库查到方明名下客户的归属人并发起划转申请，但无法点开方明客户的 360° 敏感详情；② 陈志远切换销售一部与具体销售人员时看板同频联动；③ 重名客户新建被唯一约束友好拦截。
````

#### 4. 单点独立验收标准
- [ ] 全司客户总库查重、跨名下认领/划转申请闭环、离职/调岗一键批量交接并写留痕全链路跑通。
- [ ] 同级销售直接请求他人客户 `GET /api/v1/customers/:id/360` 服务端返回 `403`，通过 `/directory` 仅能获知归属人与跟进活跃标签。
- [ ] `CustomerOperationPage` 部门+个人同频对焦切换响应即时，无 `NaN%`；`basic` 套餐下 `Customer360Drawer` 无死链子页签。

---

### `M06` 客户资产维保台账、渠道伙伴体系与供应链主数据

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M05`
- **绑定 `FeatureKey`**：`basics.asset`、`basics.channel`、`commerce.purchase`（供应商）、`basics.customer`（产品库）
- **前端基线文件（已就绪，含 `1225` 图 179 聚合改造）**：
  - [`src/pages/crm/CustomerAssetLedgerPage.tsx`](../src/pages/crm/CustomerAssetLedgerPage.tsx) & [`src/components/ui/AssetWarrantyLedger.tsx`](../src/components/ui/AssetWarrantyLedger.tsx)（**按「客户公司 → 合同设备清单」一级折叠聚合**，品牌置后；展开客户行汇总显示该公司采购的全部原厂品牌及合同设备［产品型号、SN 码/网关 ID、数量、维保起止生命周期与在保/临期/过保状态］，并支持按原厂品牌二次筛选）
  - [`src/pages/channel/ChannelManagePage.tsx`](../src/pages/channel/ChannelManagePage.tsx)（`archive` 渠道档案 / `operation` 渠道经营双模式：金牌总代/核心银牌/认证伙伴分层、授信额度、超期未访预警、7 页签渠道抽屉、批量交接）
  - [`src/pages/channel/ChannelAnalyticsPage.tsx`](../src/pages/channel/ChannelAnalyticsPage.tsx)（大区渠道产出、原厂分布与活跃度分析）
  - [`src/pages/GenericModulePage.tsx`](../src/pages/GenericModulePage.tsx)（承载 `lx_supplier_info` 供应商档案、`lx_product_info` 产品库档案）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/basics/{lx_client_property,lx_supplier_info,lx_product_type,lx_product_info}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/assetChannel.api.ts`，封装按客户聚合的资产维保台账查询、SN 码/网关 ID 精准反查、资产新增导入、渠道伙伴 CRUD/跟进登记/授信调整/批量交接、渠道分析聚合、供应商与标准产品库 CRUD（支持 `mock | remote` 双模）。
  2. **Go 后端表与资产聚合接口**：交付 `migrations/006_assets_channels_master.sql`（`crm_customer_assets`［含 `sn_code`、`gateway_id`、`service_start`、`service_end` 索引］、`chn_partners`、`chn_follow_logs`、`chn_handover_logs`、`bas_suppliers`、`bas_products`）及 `/api/v1/assets/*`、`/api/v1/channels/*`、`/api/v1/master/{suppliers,products}` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **资产台账聚合结构铁律（`1225` 硬性要求）**：客户资产台账**一级维度必须是「客户公司」**，展开客户公司展示其名下各合同采购的全部品牌设备与维保周期明细，工具栏提供原厂品牌筛选器过滤（严禁退回以品牌为一级分组或单层散乱流水表）；所有品牌标识必须通过 `VendorLogo.tsx` 渲染。
- **文件修改边界**：仅允许新建 `src/services/api/assetChannel.api.ts`，修改 `CustomerAssetLedgerPage.tsx`、`AssetWarrantyLedger.tsx`、`ChannelManagePage.tsx`、`ChannelAnalyticsPage.tsx` 及 `src/mock/schemas.ts` 中供应商/产品库配置；保持 `visibleAssets` 与 SN 反查接口兼容 `M12`（400 工单 SN 反查）与 `M13`（过保续费派生）。
- **权限与脱敏约束**：渠道联系人手机号受 `field:unmaskPhone` 控制，导出 CSV 受 `data:export`（含个人级 `Override`）控制；客户资产台账严格受 `ApplyDataScope` 隔离（销售仅见名下及所辖客户在保资产，售后/交付支持按 SN 码在授权范围内反查维保状态）。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M06：客户资产维保台账、渠道伙伴体系与供应链主数据】模块。

### 一、必读上下文文件
1. `AGENTS.md`（单行 FilterToolbar、VendorLogo 官方矢量图标、tabular-nums 规范）
2. `src/pages/crm/CustomerAssetLedgerPage.tsx`、`src/components/ui/AssetWarrantyLedger.tsx`
3. `src/pages/channel/ChannelManagePage.tsx`、`src/pages/channel/ChannelAnalyticsPage.tsx`
4. `src/components/common/VendorLogo.tsx`
5. `docs/legacy-raw-data/models/basics/lx_client_property.json`、`lx_supplier_info.json`、`lx_product_info.json`

### 二、单点开发任务
1. **前端服务层抽离**：
   - 新建 `src/services/api/assetChannel.api.ts`，封装 `listCustomerGroupedAssets(filters)`、`lookupAssetBySn(snOrGateway)`、`upsertCustomerAsset`、`listChannels`、`createChannel`、`addChannelFollowUp`、`handoverChannels`、`getChannelAnalytics`、`crudSuppliers`、`crudProducts`（兼容 `mock | remote` 双模）。
   - 核验客户资产台账一级折叠维度严格为「客户公司 → 合同与设备明细」，支持展开/收起、维保状态（在保/90天临期/已过保）高亮及按原厂品牌二次筛选。
2. **Go 后端接口与索引落地（`server/`）**：
   - 编写 `migrations/006_assets_channels_master.sql`，为 `crm_customer_assets(sn_code)`、`crm_customer_assets(customer_id, service_end)` 建立高效索引。
   - 实现 `GET /api/v1/assets/grouped-by-customer`（服务端按 `ApplyDataScope` 过滤并聚合每个客户的总设备台套数、涉及品牌集合、最近维保到期日与下辖设备清单）、`GET /api/v1/assets/sn-lookup?q=`、`CRUD /api/v1/channels`、`POST /api/v1/channels/handover`（事务移交并留痕）、`GET /api/v1/channels/analytics`、`CRUD /api/v1/master/{suppliers,products}`。

### 三、硬性约束
- 严禁把客户资产台账改回按品牌一级分组或扁平无聚合单表；所有原厂必须渲染 `VendorLogo`。
- 渠道手机号掩码与 CSV 导出按钮必须同时经过前端 `hasPermission` 与后端 `HasActionPermission`（含个人 `Override`）双重校验。
- 关闭 `basics.channel` 时，导航中的「渠道经营 / 渠道经营分析」同步自动隐藏且不影响客户与直销业务。
- **远程阿里云开发与组件复用**：在远程阿里云机器直接复用既有 Go/Node 工具链、`mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库）与 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶存储资产验收单与渠道代理资质扫描件），严禁另建存储组件。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/asset/... ./internal/domain/channel/...`，验证客户资产按公司折叠展开、品牌筛选、SN 秒级反查及渠道批量交接留痕全部通过。
````

#### 4. 单点独立验收标准
- [ ] 客户资产台账按「客户公司」一级聚合展示多品牌合同设备清单，维保剩余天数与在保/临期/过保状态计算零偏差。
- [ ] 输入任意有效 SN 码或网关 ID 可在 `< 30ms` 内反查关联合同、客户、原厂品牌与维保截止日。
- [ ] 渠道档案、渠道经营与渠道分析三视图数据同源，禁用 `data:export` 的账号无法调用渠道/资产导出接口（服务端返回 `403`）。

---

### `M07` 线索池公海转化与销售项目管理三栏手风琴驾驶舱

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M05`
- **绑定 `FeatureKey`**：`sales.leads`、`sales.projects`
- **前端基线文件（已就绪）**：
  - [`src/pages/crm/SalesLeadsPage.tsx`](../src/pages/crm/SalesLeadsPage.tsx)（公海线索池认领、我的线索跟进评论、一键转正式立项项目并带入客户/产品信息）
  - [`src/pages/crm/SalesProjectBoardPage.tsx`](../src/pages/crm/SalesProjectBoardPage.tsx)（顶部目标达成/本周下周本月签约节奏/商机梳理 3 卡 + 12 维组合穿透筛选 + **必签 / 可控 / 参与三栏同屏横向手风琴看板** + 单栏全屏弹窗 + 行内策略计划编辑 + `14天分析会 / 30天平台会` 停滞升级预警 + 重点/铁三角矢量徽标）
  - [`src/pages/crm/SalesAnalyticsPages.tsx`](../src/pages/crm/SalesAnalyticsPages.tsx)（`ProjectTargetStepPage` 阶段与目标进度同源漏斗、`ProjectFeatureItemPage` 项目特征分项、`ProductDistributionWarnPage` 产品分布与停滞红黑榜预警）
  - [`src/components/forms/ProjectFormDrawer.tsx`](../src/components/forms/ProjectFormDrawer.tsx)（选客户自动带出销售与标准命名、产品设备清单自动汇总预签金额、KA 铁三角协同责任人配置）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/sales/{lx_project_clue,lx_project_list}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/salesProject.api.ts`，封装线索池列表/认领/评论/转立项、三栏项目池 12 维组合查询、新建项目、行内更新赢单池（`必签/可控/参与`）/风险类型/下一步策略计划、全站唯一同源 7 阶商机漏斗聚合查询、阶段停留预警统计（支持 `mock | remote` 双模）；清理 `GenericModulePage.tsx` 中 `PROJECT_SCHEMA.subtitle`。
  2. **Go 后端线索与项目驾驶舱接口**：交付 `migrations/007_sales_leads_projects.sql`（`sal_leads`、`sal_lead_comments`、`sal_projects`［含 `win_status ('必签'|'可控'|'参与')`、`stage`、`stage_entered_at`、`risk_type`、`is_key_project`、`is_iron_triangle`、`expected_amount`、`expected_sign_date` 复合索引］、`sal_project_products`）及 `/api/v1/sales/{leads,projects,funnel,warnings}` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **同源漏斗与三栏交互铁律**：
  - 全站所有商机漏斗（`销售个人看板`、`项目管理`、`阶段与目标进度`、`客户 360°`）**必须 100% 由 `sal_projects` 的 7 个活跃阶段实时聚合产出**，严禁维护第二套静态漏斗数字；
  - `SalesProjectBoardPage` 必须保持**必签 / 可控 / 参与三栏横向并排手风琴**（点击任一栏平滑展开为主工作区、其余两栏折叠显示笔数与汇总金额，支持单栏全屏），严禁退回上下垂直堆叠三张长表；
  - 重点项目与铁三角项目统一使用 `VisualBadges.tsx` 中的 `KeyProjectBadge` / `EscalationBadge` 渲染，严禁出现原始 `★` 字符。
- **文件修改边界**：仅允许新建 `src/services/api/salesProject.api.ts`，修改 `SalesLeadsPage.tsx`、`SalesProjectBoardPage.tsx`、`SalesAnalyticsPages.tsx`、`ProjectFormDrawer.tsx` 及 `GenericModulePage.tsx` 的 `PROJECT_SCHEMA`；点击项目行打开 `ProjectLifecycleDrawer` 的 `projectId` 契约保持不变。
- **权限与并发约束**：公海线索「认领」接口 `POST /api/v1/sales/leads/:id/claim` 必须使用数据库原子条件更新 `WHERE owner_id IS NULL` 防止两人同时抢单冲突；项目查询严格执行 `ApplyDataScope`（同级销售互不可见，售前仅见本人任 `pre_sales_owner` 或协同参与的项目）。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M07：线索池公海转化与销售项目管理三栏手风琴驾驶舱】模块。

### 一、必读上下文文件
1. `AGENTS.md`（单行 FilterToolbar、三栏空间连续手风琴动效、VisualBadges 矢量图标规范）
2. `src/pages/crm/SalesLeadsPage.tsx`
3. `src/pages/crm/SalesProjectBoardPage.tsx`
4. `src/pages/crm/SalesAnalyticsPages.tsx`、`src/components/forms/ProjectFormDrawer.tsx`
5. `src/config/salesSevenSteps.ts`（7+1 标准阶段及默认赢率）
6. `docs/legacy-raw-data/models/sales/lx_project_clue.json`、`lx_project_list.json`

### 二、单点开发任务
1. **前端服务层抽离与同源核验**：
   - 新建 `src/services/api/salesProject.api.ts`，提供 `listLeads`、`claimLead`、`convertLeadToProject`、`queryProjectsBoard`（支持 12 维穿透参数与本周/下周/本月签约节奏桶过滤）、`createProject`、`quickUpdateProjectStrategy`、`getUnifiedSalesFunnel`、`getStageStagnationAlerts`（兼容 `mock | remote` 双模）。
   - 清理 `GenericModulePage.tsx` 中 `PROJECT_SCHEMA` 冗余 `subtitle`。
   - 确保新建项目添加多行产品设备明细时，预签总金额实时精确重算；当 `hr.core` 关闭时，`ProjectFormDrawer` 中的铁三角人事智能推荐条自动静默隐藏且不影响手动选人立项。
2. **Go 后端接口与原子抢单落地（`server/`）**：
   - 编写 `migrations/007_sales_leads_projects.sql`，建立线索表、项目主表、项目产品明细表与项目变更留痕表（对齐 `system/lx_project_list_track.json`）。
   - 实现原子认领接口 `POST /api/v1/sales/leads/:id/claim`（`UPDATE sal_leads SET owner_id = ? WHERE id = ? AND status = '公海待认领'`，并发抢单失败返回友好已被认领提示）及一键转立项事务接口 `POST /api/v1/sales/leads/:id/convert`。
   - 实现 `GET /api/v1/sales/projects/board`（一次返回顶部三卡指标 + 必签/可控/参与三池分组列表 + 阶段停留天数计算，按 `methodologyConfig` 的 `14天/30天` 阈值标记分析会/平台会升级标签）及 `GET /api/v1/sales/funnel` 同源聚合接口。

### 三、硬性约束
- 必签/可控/参与三栏必须维持同屏横向手风琴 + 单栏全屏交互，切换任意筛选项时三栏汇总金额、顶部三卡与漏斗图必须同源瞬时联动。
- 新建项目风险类型为必填项；所有金额统一保留规范精度并启用 `tabular-nums`。
- 严格执行 `ApplyDataScope`：售前登录仅可见本人参与支持的商机项目，同级销售项目 0 泄露。
- **远程阿里云开发与组件复用**：在远程阿里云机器上使用 `/opt/mssp-dev/tools` Go/Node 工具链开发，线索抢单与三栏项目池直接落库复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），漏斗聚合短期热点缓存复用 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:funnel:*`），严禁另建数据库或缓存。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/sales/...`，经 `:10005` 实测验证：① 并发线索认领仅 1 人成功；② 线索转立项无缝进入项目管理「需求挖掘」阶段；③ 12 维筛选与本周/下周/本月节奏桶过滤精准联动三栏手风琴。
````

#### 4. 单点独立验收标准
- [ ] 公海线索并发抢单无脏写，转立项后自动带入客户与设备预估金额并出现在三栏项目看板。
- [ ] 三栏横向手风琴展开/折叠、单栏全屏、行内修改策略计划、14/30 天停滞预警筛选全部流畅响应，0 控制台错误。
- [ ] 修改任一项目的阶段或预签金额，全站 4 处商机漏斗与加权预测额同步一致变化。

---

### `M08` 可配置销售方法论（C631S）、七步门禁、三环赢单分析与 KA 铁三角

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M03`、`M04`、`M07`
- **绑定 `FeatureKey`**：`sales.projects`、`sales.ironTriangle`（控制 KA 铁三角专属模板、角色分工与 ATI/ATB 门禁，关闭时普通项目七步法依然独立顺畅推进）
- **前端基线文件（已就绪，完整覆盖 `1225` 图 182~188 全套需求）**：
  - [`src/config/salesMethodology.ts`](../src/config/salesMethodology.ts)（`C631S / MEDDPICC / Agile` 三套预设、可自定义前 6 步阶段名与三要素推进要点、第 7 步 `合同签约` 锁定、可自定义三环分析维度与企业引导话术、风险/输单原因枚举）
  - [`src/config/salesSevenSteps.ts`](../src/config/salesSevenSteps.ts)（`1-1 ~ 3-3` 标准阶段定义、教练 5 条判断标准、决策链 6 角色×4 立场、铁三角销/售前/交付职责矩阵）
  - [`src/components/crm/MethodologyConfigPanel.tsx`](../src/components/crm/MethodologyConfigPanel.tsx)（后台 `/admin/system/sales-methodology` 与项目看板快捷配置抽屉）
  - [`src/components/crm/ProjectLifecycleDrawer.tsx`](../src/components/crm/ProjectLifecycleDrawer.tsx)（七步法明面三要素引导检查卡、**项目信息 / 项目分析 / 日报记录 / 历史项目**主视图切换、项目诊断［风险/策略/下一步计划 + **一键同步至日报**］、产品清单［**一键同步报价单价格**］、跟踪记录未更新天数告警、阶段红色暂停开关、赢单/丢单 1000 字复盘总结、KA 铁三角 ATI/ATB 与 POC 会议门禁）
  - [`src/components/crm/ProjectAnalysisView.tsx`](../src/components/crm/ProjectAnalysisView.tsx)（赢率等级、`xWyF` 量化得分、`C-3F1W-S` 三环递进交互转盘、表 1 要素分析 + 表 2 趋赢力判断 + 表 3 策略制定及下一步计划［均配「目标是否达成」开关］+ 附件上传）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/sales/{lx_project_list,lx_project_file,lx_project_need_scene}.json`、`system/lx_project_step.json`
- **本模块单点开发交付清单**：
  1. **前端服务化与超大抽屉子组件解耦**：
     - 新建 `src/services/api/methodology.api.ts`，封装企业自定义销售方法论配置读写、项目阶段检查点勾选与阶段推进门禁校验、项目 `C-3F1W-S` 三环分析表保存、下一步计划同步至日报、产品清单同步报价单价格、阶段启停开关、赢单/丢单总结提交、附件上传（兼容 `mock | remote` 双模）；
     - 为防止 `ProjectLifecycleDrawer.tsx`（2,690 行）继续膨胀，按子页签保持清晰职责边界，新增 API 调用统一经由 `methodology.api.ts`。
  2. **Go 后端方法论引擎与阶段门禁守卫**：交付 `migrations/008_sales_methodology_analysis.sql`（`sys_sales_methodology_configs`［JSONB 存储企业自定义阶段、检查点与三环引导话术，带版本号］、`sal_project_checkpoints`、`sal_project_analyses`［存储 `C / 6要素 / 3F / 1W / S` 结构化条目、达成开关与自动计算的 `w_count / f_count`］、`sal_project_follow_logs`、`sal_project_attachments`、`sal_project_closing_summaries`）及 `/api/v1/sales/methodology/*`、`/api/v1/sales/projects/:id/{advance-stage,checkpoints,analysis,sync-daily-report,sync-quotation,closing-summary}` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **七步门禁与可自定义铁律（`1225` 核心规范）**：
  - **第 7 步 `合同签约 (100%)` 锁定为签约闭环终点不可删改**；前 6 步（默认 `1-1 需求识别 20%` → `2-1 价值认可 30%` → `2-2 推动立项 50%` → `3-1 引导采购方式及标准 60%` → `3-2 制定投标策略 70%` → `3-3 项目中标 90%`）的阶段显示标题、每步三要素检查点以及三环分析表的引导提问话术**必须全部读取企业自定义配置 `SalesMethodologyConfig`**，严禁在 UI 组件中写死硬编码文案导致后台改了前台不变；
  - 风险分类严格对齐：`资金风险 / 流程风险 / 技术风险` 归入**高风险项目**预警，`时间风险 / 竞争风险` 归入**冲刺项目**关注。
- **跨模块松耦合门禁约束**：
  - 推进至下一阶段时，服务端必须校验当前阶段 `required === true` 的检查点已完成（若项目标记为 `isIronTriangle` 且 `sales.ironTriangle` 开启，还须校验铁三角必交物与可选 ATI/ATB 评审）；
  - 推进至第 7 步 `合同签约` 时，**仅当 `FeatureGate.IsEnabled("sales.priceApproval")` 为 `true` 且项目触发低毛利/特价条件时**才校验价格审批已通过；若套餐关闭 `sales.priceApproval`（如 `basic` 版），自动平滑放行直接完成赢单归档！
- **文件修改边界**：仅允许新建 `src/services/api/methodology.api.ts`，修改 `salesMethodology.ts`、`MethodologyConfigPanel.tsx`、`ProjectLifecycleDrawer.tsx`、`ProjectAnalysisView.tsx`；「同步至日报」统一调用 `M03` 标准接口，「同步报价单价格」统一读取 `M09` 最新已审/草稿报价明细。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M08：可配置销售方法论（C631S）、七步门禁、三环赢单分析与 KA 铁三角】模块。

### 一、必读上下文文件
1. `AGENTS.md`（零废话解释文案、按需折叠展开、空间连续动效规范）
2. `src/config/salesMethodology.ts`、`src/config/salesSevenSteps.ts`
3. `src/components/crm/MethodologyConfigPanel.tsx`
4. `src/components/crm/ProjectLifecycleDrawer.tsx`
5. `src/components/crm/ProjectAnalysisView.tsx`

### 二、单点开发任务
1. **前端服务层抽离与动态话术贯通核验**：
   - 新建 `src/services/api/methodology.api.ts`，封装 `getMethodologyConfig`、`saveMethodologyConfig`、`resetMethodologyPreset`、`toggleCheckpoint`、`advanceProjectStage`、`saveProjectAnalysis`、`syncNextPlanToDailyReport`、`syncPriceFromQuotation`、`toggleStageSwitch`、`submitClosingSummary`、`uploadProjectAttachment`（兼容 `mock | remote` 双模）。
   - 核验：① 管理员在 `MethodologyConfigPanel` 修改前 6 步名称、推进三要素或三环分析表引导话术后，`SalesProjectBoardPage`、`ProjectLifecycleDrawer` 与 `ProjectAnalysisView` 实时同步生效，且第 7 步「合同签约」锁定不可破坏；② 项目信息页「下一步计划 → 同步至日报」真实写入对应日期工作日报且在「日报记录」页签立即可见；③「产品信息 → 同步报价单价格」与当前 OA 价格审批单明细双向对齐。
2. **Go 后端方法论与阶段状态机接口落地（`server/`）**：
   - 编写 `migrations/008_sales_methodology_analysis.sql`，建立方法论版本化配置表、项目检查点状态表、C-3F1W-S 三环分析记录表（实时计算 `xWyF` 得分与赢率等级）、项目跟进记录表、附件表与赢丢单复盘表（说明上限 1000 字校验）。
   - 实现 `GET/PUT /api/v1/sales/methodology/config`（写审计日志并保留版本号）、`POST /api/v1/sales/projects/:id/advance-stage`（执行必填检查点校验 + KA 铁三角 ATI/ATB 门禁校验 + `FeatureGate` 感知的价格审批前置校验）、`PUT /api/v1/sales/projects/:id/analysis`、`POST /api/v1/sales/projects/:id/sync-daily-report`、`POST /api/v1/sales/projects/:id/closing-summary`。

### 三、硬性约束
- 禁止向 `ProjectLifecycleDrawer.tsx` 堆砌新的冗长内联数据处理逻辑（计算与请求全部下沉至 `methodology.api.ts`）。
- 阶段暂停开关关闭（红色冻结态）时，禁止推进阶段，直至重新开启或提交丢单/取消总结。
- 当 `sales.ironTriangle` 关闭时，自动隐藏铁三角专属 ATI/ATB 评审与角色分工卡；当 `sales.priceApproval` 关闭时，签约门禁自动旁路放行。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发联调，企业自定义方法论 JSONB 与三环分析表存储于复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），表 3 项目分析上传附件统一存入复用的 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶），严禁写本地临时盘或另起对象存储。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/methodology/...`，经 `:10005` 验证：① 自定义修改方法论话术前台即时呈现；② 未勾选必填要素时推进阶段给出清晰缺项提示；③ 三环转盘扇区点击与表1/表2/表3、`xWyF` 得分实时联动；④ 同步日报、附件上传 MinIO 与赢丢单归档全链路正常。
````

#### 4. 单点独立验收标准
- [ ] 切换 `C631S / MEDDPICC / Agile` 预设或自定义任意阶段标题/三环引导话术后，项目详情与项目分析三环转盘 100% 动态响应，第 7 步 `合同签约` 保持恒定。
- [ ] `ProjectAnalysisView` 准确计算 `xWyF` 量化得分、高风险（资金/流程/技术）与冲刺（时间/竞争）归类，表 3 三项「目标是否达成」开关及附件持久化正常。
- [ ] 「同步至日报」「同步报价单价格」与 `FeatureGate` 关闭价格审批时的无阻塞签约实测全部通过。

---

### `M09` 价格审批毛利红线损益决策舱

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M04`、`M07`、`M08`
- **绑定 `FeatureKey`**：`sales.priceApproval`（关闭后导航隐藏且项目签约门禁自动旁路）
- **前端基线文件（已就绪）**：
  - [`src/components/workflow/PriceApprovalDecisionPanel.tsx`](../src/components/workflow/PriceApprovalDecisionPanel.tsx)（管理层一屏决策头部：净赚毛利额、综合毛利率 vs 公司毛利红线预警、销售总额 vs 采购成本+预估报销费用瀑布条、销售折扣 vs 原厂采购折扣与付款账期对照、采购付款明细与原厂特价批文核验）
  - [`src/pages/crm/OverviewHubPage.tsx`](../src/pages/crm/OverviewHubPage.tsx)（`hub="priceApproval"` 价格审批总览台账）
  - [`src/components/workflow/WorkflowDetailDrawer.tsx`](../src/components/workflow/WorkflowDetailDrawer.tsx) & [`StartWorkflowDrawer.tsx`](../src/components/workflow/StartWorkflowDrawer.tsx)（价格审批单发起与审批内嵌决策面板）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/sales/lx_price_approval.json`（含子表 `lx_approval_product_info` 29 字段、`lx_purchase_pay_info` 11 字段）
- **本模块单点开发交付清单**：
  1. **前端服务层抽离与报价联动加固**：新建 `src/services/api/pricing.api.ts`，封装价格审批单创建（从项目一键带入产品清单自动算税后毛利）、毛利红线与双折扣实时试算器、价格审批台账列表查询、项目最新有效报价单拉取（供 `M08`「同步报价单价格」消费），兼容 `mock | remote` 双模。
  2. **Go 后端毛利核算与红线门禁服务**：交付 `migrations/009_sales_price_approvals.sql`（`sal_price_approvals`、`sal_price_approval_items`［含标准目录价、销售含税单价、销售折扣、上游原厂采购单价、采购折扣、税率、是否战略产品、是否赠送、服务年限］、`sal_price_purchase_payments`、`sys_margin_redlines`［按产品线/品牌配置公司毛利红线，默认如 `18%`］）及 `/api/v1/sales/price-approvals/*` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **一屏秒懂视觉约束**：管理层点开价格审批单首屏必须直出 `PriceApprovalDecisionPanel` 四联损益决策卡（**① 这单净赚多少毛利额；② 综合毛利率 vs 公司红线差值［低于红线绯红/琥珀醒目提示］；③ 销售含税总额 vs 上游采购成本 + 预估实施报销费用拆解；④ 对客销售折扣 vs 原厂特价采购折扣 & 收付款账期剪刀差**），严禁退回几十个输入框平铺的丑陋长表单，也严禁在卡片顶部加解释性废话副标题。
- **文件修改边界**：仅允许新建 `src/services/api/pricing.api.ts`，修改 `PriceApprovalDecisionPanel.tsx`、`OverviewHubPage.tsx`（仅 `priceApproval` 分支）及 `StartWorkflowDrawer.tsx` 中价格审批子表计算器；保持 `PriceApprovalFinancials`（[`src/types/oa.ts`](../src/types/oa.ts) L129-L147）接口兼容。
- **财务精度与脱敏约束**：
  - 赠送项（`isGift = true`）对客销售额记 `0`，但其采购成本**必须全额计入项目总成本**扣减净毛利，严禁漏算赠送硬件/服务成本导致虚高毛利；
  - 上游原厂采购底价、采购折扣与净毛利额属于核心商业机密，无 `field:unmaskAmount`（或非审批链节点人员/非本人主责授权范围）查询时服务端必须执行字段级脱敏拦截。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M09：价格审批毛利红线损益决策舱】模块。

### 一、必读上下文文件
1. `AGENTS.md`（高信息密度但层级清晰、tabular-nums、禁止容器套容器与废话文案）
2. `src/components/workflow/PriceApprovalDecisionPanel.tsx`
3. `src/types/oa.ts`（`EquipmentLineItem`、`PurchasePaymentLine`、`PriceApprovalFinancials`）
4. `src/pages/crm/OverviewHubPage.tsx`（`priceApproval` 视图）
5. `docs/legacy-raw-data/models/sales/lx_price_approval.json`

### 二、单点开发任务
1. **前端服务层抽离与损益精算**：
   - 新建 `src/services/api/pricing.api.ts`，提供确定性纯函数 `calculatePriceFinancials(items, payments, expenseEstimate, redlineRate)`（精确处理含税/不含税、战略产品占比、赠送项成本全额计入、双折扣率与账期对比）及接口方法 `listPriceApprovals`、`createPriceApproval`、`getLatestProjectQuotation`（支持 `mock | remote` 双模）。
   - 确保从 `ProjectLifecycleDrawer` 点击发起价格审批时自动带入项目产品清单；审批通过后自动调用 `M04` 回写总线将项目标记为价格已核准，并允许项目一键「同步报价单价格」。
2. **Go 后端核算引擎与门禁接口落地（`server/`）**：
   - 编写 `migrations/009_sales_price_approvals.sql`（全部金额列使用 `NUMERIC(18,2)`，折扣与税率使用 `NUMERIC(8,4)`）。
   - 实现服务端权威重算（严禁盲信前端传入的 `margin_amount / margin_rate`，入库前由 Go 后端根据产品明细行与赠送项成本强制复核重算）、毛利红线分级路由（低于公司红线自动追加总经理/商务总监会签节点）及 `CheckProjectPricingGate(projectId)`（当 `sales.priceApproval` 关闭时直接返回放行）。
   - 为含赠送项、多税率、零销售额除零边界编写表驱动单元测试 `internal/domain/pricing/calculator_test.go`。

### 三、硬性约束
- 严禁前端单方面计算毛利入库而后端不复核；赠送行采购成本必须 100% 计入成本扣减毛利。
- 采购底价与毛利率必须受 `field:unmaskAmount` 与审批干系人权限严格保护。
- 关闭 `sales.priceApproval` 特性开关后，价格审批菜单隐藏且项目推进至 `合同签约` 零阻碍放行。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发测试，报价明细高精度 `NUMERIC(18,2)` 表部署在复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），原厂特价批文扫描件存入复用的 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/pricing/...`，验证：① 含赠送设备与费用报销预估的报价单毛利计算分毫不差；② 低于红线自动高亮差值并追加高管审批节点；③ 审批通过即时解锁对应商机签约并支持一键同步报价回项目。
````

#### 4. 单点独立验收标准
- [ ] `PriceApprovalDecisionPanel` 首屏一屏完整呈现毛利额、毛利率 vs 红线、销采成本+报销瀑布、销售/采购双折扣与付款周期，无多层套盒。
- [ ] Go 单测验证：常规单、低毛利红线单、含免费赠送硬件单、销售额为 0 边界单的前后端计算结果误差 `0.00 元`。
- [ ] 价格审批驳回时项目签约门禁保持锁定；终审同意后即时解锁项目签约并可一键带入《销售合同》。

---

### `M10` 商务销售合同 9 联履约、制式电子签章、采购出入库与财务核销开票

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M04`、`M05`、`M06`、`M07`、`M09`
- **绑定 `FeatureKey`**：`commerce.salesContract`、`commerce.purchase`、`commerce.finance`、`commerce.loan`（**本期按客户指令默认 `false` 关闭**，可按需一键启用）
- **前端基线文件（已就绪）**：
  - [`src/pages/commerce/SalesContractBoardPage.tsx`](../src/pages/commerce/SalesContractBoardPage.tsx)（顶部在途订单 7 节点进度看板：`待审批 → 待采购 → 待入库 → 待出库 → 待交付 → 待核销 → 已完成`；`总览 / 账期合同 / 7天临期与超期预警` 切换；`自产 / 过单` 筛选；**9 页签履约工作台抽屉**：`主信息 / 价格审批 / 收款核销 / 采购订单 / 入库单 / 出库单 / 开票信息 / 销售退还 / 附件与地址变更`，自动标识已做/未做并支持一键催办）
  - [`src/components/commerce/StandardContractPreviewModal.tsx`](../src/components/commerce/StandardContractPreviewModal.tsx)（公司固定标准制式合同排版渲染、电子骑缝章/合同专用章无纸化签章预览与导出）
  - [`src/pages/commerce/PurchaseContractBoardPage.tsx`](../src/pages/commerce/PurchaseContractBoardPage.tsx)（上游原厂/总代采购合同、到货入库与付款联动工作台）
  - [`src/pages/GenericModulePage.tsx`](../src/pages/GenericModulePage.tsx)（承载 `lx_receipt_list` 收付款流水、`lx_receipt_check_list` 收款核销、`lx_pay_orders` 付款核销、`lx_invoice_list` 开票管理）
  - [`src/pages/crm/OverviewHubPage.tsx`](../src/pages/crm/OverviewHubPage.tsx)（承载默认隐藏的 `loanContracts` 借测兜底视图）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/commerce/{lx_za_sales_contract,lx__purchase_orders,lx_inventory_info,lx_stock_out,lx_sales_return,lx_purchase_refund,lx_address_updated,lx_receipt_list,lx_receipt_check_list,lx_pay_orders,lx_pay_apply,lx_invoice_list}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/commerce.api.ts`，封装销售合同 7 节点看板与 9 页签详情查询、固定制式合同签章确认与 PDF 下载、一键催办未完节点、关联采购订单生成、出入库 SN 码登记（出库完结自动同步写入 `M06` 客户资产维保台账）、收付款核销与开票登记（兼容 `mock | remote` 双模）。
  2. **Go 后端合同业财事务模型**：交付 `migrations/010_commerce_contracts_finance.sql`（`com_sales_contracts`、`com_sales_contract_items`、`com_purchase_orders`、`com_purchase_order_items`、`com_inbound_orders`、`com_outbound_orders`、`com_contract_returns`、`fin_cash_flows`、`fin_receipt_verifications`、`fin_payment_verifications`、`fin_invoices`）及 `/api/v1/commerce/*`、`/api/v1/finance/*` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **借测裁剪与模块解耦红线**：
  - `commerce.loan` 在全部 4 套预设套餐中默认均为 `false`：导航栏、`⌘K` 搜索、项目详情与合同详情中**严禁泄露任何「销售借测 / 采购借测」入口或字段依赖**；仅当管理员在后台手动开启 `commerce.loan` 时才动态显现；
  - 在 `elite` 套餐（开启 `commerce.salesContract`，关闭 `commerce.purchase` 与 `commerce.finance`）下，销售合同抽屉必须自动隐藏 `采购订单 / 入库单 / 出库单 / 收款核销 / 开票` 未开启子页签，合同自身可直接流转至完成态。
- **文件修改边界**：仅允许新建 `src/services/api/commerce.api.ts`，修改 `SalesContractBoardPage.tsx`、`PurchaseContractBoardPage.tsx`、`StandardContractPreviewModal.tsx` 及 `src/mock/schemas.ts` 中财务 4 台账 Schema。
- **业财金额一致性铁律**：
  - 同一张销售合同的累计收款核销金额严禁超过合同应收总额（除非存在显式变更增补单），累计开票金额严禁超过合同含税总额；
  - 出库单登记硬件 SN 码与维保年限提交时，必须在同事务内自动向 `crm_customer_assets`（`M06`）写入或更新客户在保设备资产，打通后续 400 保修反查与到期续费闭环。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M10：商务销售合同 9 联履约、制式电子签章、采购出入库与财务核销开票】模块。

### 一、必读上下文文件
1. `AGENTS.md`（单行 FilterToolbar、商务蓝铂色彩、tabular-nums、禁止容器套容器）
2. `src/pages/commerce/SalesContractBoardPage.tsx`
3. `src/components/commerce/StandardContractPreviewModal.tsx`
4. `src/pages/commerce/PurchaseContractBoardPage.tsx`
5. `docs/legacy-raw-data/models/commerce/lx_za_sales_contract.json`、`lx__purchase_orders.json`、`lx_receipt_check_list.json`、`lx_invoice_list.json`

### 二、单点开发任务
1. **前端服务层抽离与套餐页签自适应**：
   - 新建 `src/services/api/commerce.api.ts`，封装销售合同看板列表（含 7 节点统计、账期临期/超期预警、自产/过单过滤）、9 页签履约聚合详情、制式合同电子盖章与 PDF 下载、采购合同列表与下发、入库/出库 SN 登记、收付款流水核销与开票登记、未完节点催办通知（兼容 `mock | remote` 双模）。
   - 为 `SalesContractBoardPage` 的 9 个详情页签绑定 `FeatureKey` 动态过滤（如关闭 `commerce.purchase` 时自动隐藏采购/入库/出库页签，关闭 `commerce.finance` 时自动隐藏核销/开票页签）。
   - 清理 `src/mock/schemas.ts` 中收付款流水、核销单、开票台账的冗余 `subtitle`。
2. **Go 后端业财履约事务与 PDF 签章接口（`server/`）**：
   - 编写 `migrations/010_commerce_contracts_finance.sql`，建立销采合同主子表、出入库与 SN 明细表、收付款流水/核销表与开票表。
   - 实现销售合同 7 节点状态自动推演机（随审批通过 → 采购下单 → 到货入库 → 发货出库 → PMP 交付［受 `FeatureGate` 控制］→ 全额回款核销自动推进节点与百分比进度）、超额核销/超额开票数据库事务拦截、出库 SN 自动落库客户资产台账及制式合同电子签章快照生成接口。

### 三、硬性约束
- `commerce.loan` 默认关闭态下全站必须 0 借测入口残留，且合同/项目流转对借测状态 0 耦合。
- 财务核销与开票写操作必须加行级排他锁（`SELECT ... FOR UPDATE`），杜绝并发核销导致实收金额超合同总额。
- 合同采购成本与上游供应商底价受 `field:unmaskAmount` 与角色权限严格隔离。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发联调，销采合同与核销事务复用 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），制式电子签章生成的正式 PDF 与发票附件统一归档至复用的 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶），催办提醒异步投递复用 `mop-lan-rabbitmq`（`127.0.0.1:5673` `/zhonganoa` vhost）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/commerce/...`，经 `:10005` 验证：① 销售合同从签约生成→制式预览盖章落存 MinIO→采购→出入库（自动写入客户资产 SN）→收款核销→开票全链路贯通；② 超额核销被精准拦截；③ `elite` 套餐下合同抽屉无死链子页签。
````

#### 4. 单点独立验收标准
- [ ] 销售合同顶部 7 节点进度看板、账期 7 天临期/超期预警、9 页签已做/未做标识与一键催办全部实时准确。
- [ ] 固定标准制式合同在线预览排版工整、电子盖章状态持久化并支持导出；出库 SN 登记自动同步出现在客户资产维保台账。
- [ ] 并发或超额收款核销/开票在服务端被 `100%` 拦截，账实分毫不差；`commerce.loan` 默认关闭时无任何借测入口。

---

### `M11` PMP 7 步项目交付与 POC 测试极简工作台（含定级与 KCP1~KCP4 门禁）

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M04`、`M07`、`M10`
- **绑定 `FeatureKey`**：`consign.pmpDelivery`（关闭后销售合同生效不再派发交付单）；跨模块联动可选消费 `sales.ironTriangle`（KCP 门禁）与 `hr.core`（资质负荷均衡派工推荐）
- **前端基线文件（已就绪）**：
  - [`src/pages/consign/PmpDeliveryBoardPage.tsx`](../src/pages/consign/PmpDeliveryBoardPage.tsx)（双复用引擎：`hub="projectDelivery"` 14 项标准交付清单 & `hub="projectTest"` 10 项 POC 测试清单；`启动 → 执行 → 收尾 → 复核 → 推送 → 评价 → 完成` 7 步矢量轨道 `PmpStepTrack`；按原厂服务/我司服务/第三方服务分类；`SS / S / A / 标准` 自动定级徽章；铁三角项目 `KCP1 立项启动评审 / KCP2 HLD 方案评审 / KCP3 上线成效自检 / KCP4 终验与运维移交` 4 大关键控制点；启动会一键群发干系人邮件与建群；执行风险显式上报与升级弹窗；客户 5 维满意度星级评价；实施负责人智能派工推荐条）
  - [`src/pages/analytics/DeliveryServiceAnalyticsPage.tsx`](../src/pages/analytics/DeliveryServiceAnalyticsPage.tsx)（月度交付量矩阵、问题类型与产品线服务效能分析）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/consign/{lx_project_deliver_list,lx_project_test,lx_customer_reviews}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/delivery.api.ts`，封装项目交付单与 POC 测试单列表查询、PMP 检查项勾选、KCP1~KCP4 评审确认、阶段推进门禁校验、干系人启动会邮件通知发送、风险上报与消除、实施负责人指派、客户 5 维满意度提交及交付服务统计矩阵查询（支持 `mock | remote` 双模）。
  2. **Go 后端 PMP 交付与定级门禁引擎**：交付 `migrations/011_consign_pmp_delivery.sql`（`del_pmp_orders`［区分 `DELIVERY | POC_TEST`，含 `grade_level ('SS'|'S'|'A'|'标准')`、`pmp_stage`、`service_provider_type`、`checklist_json`、`kcp_gates_json`、`handover_summary_json`］、`del_pmp_stakeholders`、`del_pmp_risk_logs`、`del_customer_reviews`）及 `/api/v1/delivery/{projects,tests,reviews,analytics}` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **极简直观可视化铁律（客户原话红线）**：
  - 打开任意交付单或测试单抽屉，**首屏必须一眼看清「当前处于 PMP 第几步」以及「哪些检查项已完成、哪些未完成」**（采用 `PmpStepTrack` 矢量图标轨道 + 分阶段清晰勾选清单，严禁使用原始 `✓ / ○` Unicode 字符或冗长低代码嵌套子表）；
  - 定级规则前后端严格统一（对齐 `computeDeliveryGrade`）：`>= 200万` 为 `SS`、`>= 100万` 为 `S`、`>= 50万 或 铁三角项目` 为 `A`，其余为 `标准`。
- **KCP 门禁与松耦合降级约束**：
  - 当 `sales.ironTriangle` 开启且单据属于铁三角/A 级及以上重点项目时：进入 `执行` 前须通过 `KCP1`、进入 `收尾` 前须通过 `KCP2`、进入 `复核` 前须通过 `KCP3`、进入 `完成` 前须通过 `KCP4`；当 `sales.ironTriangle` 关闭或属普通标准小单时，仅校验基础 PMP 必做清单，不强制卡控重度 KCP 评审；
  - 当 `hr.core` 关闭时，抽屉内的「资质与重保负荷智能派工推荐条」自动静默隐藏，退回干净的人员下拉选择器。
- **文件修改边界**：仅允许新建 `src/services/api/delivery.api.ts`，修改 `PmpDeliveryBoardPage.tsx`、`DeliveryServiceAnalyticsPage.tsx`；客户评价提交后自动同步计入 `M14` KPI `KPI_CLIENT_CSAT` 数据源。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M11：PMP 7 步项目交付与 POC 测试极简工作台（含定级与 KCP1~KCP4 门禁）】模块。

### 一、必读上下文文件
1. `AGENTS.md`（极简层级、VisualBadges 语义矢量图标、禁止原始 Unicode 符号与工程师腔）
2. `src/pages/consign/PmpDeliveryBoardPage.tsx`
3. `src/pages/analytics/DeliveryServiceAnalyticsPage.tsx`
4. `src/config/salesSevenSteps.ts`（`IRON_DELIVERY_KCP_LIST` 与 `computeDeliveryGrade`）
5. `src/components/common/VisualBadges.tsx`（`PmpStepTrack`、`DeliveryGradeBadge`、`KcpProgressBadge`、`StarRatingChip`）
6. `docs/legacy-raw-data/models/consign/lx_project_deliver_list.json`、`lx_project_test.json`、`lx_customer_reviews.json`

### 二、单点开发任务
1. **前端服务层抽离与双开关解耦核验**：
   - 新建 `src/services/api/delivery.api.ts`，封装 `listPmpOrders(hub, filters)`、`toggleChecklistItem`、`toggleKcpGate`、`advancePmpStage`、`notifyStakeholders`、`reportPmpRisk`、`assignTechLead`、`submitCustomerReview`、`getDeliveryServiceAnalytics`（兼容 `mock | remote` 双模）。
   - 核验 `sales.ironTriangle` 与 `hr.core` 两个外围开关分别关闭时，KCP 评审卡与智能派工推荐条均优雅隐藏且交付/测试 7 步闭环 100% 顺畅跑通。
2. **Go 后端 PMP 状态机与风险升级接口（`server/`）**：
   - 编写 `migrations/011_consign_pmp_delivery.sql`，建立统一 PMP 交付/测试主表、干系人通知记录表、风险上报日志表与客户五维（及时性/推荐度/解决问题/专业技能/服务态度）评价表。
   - 实现服务端自动定级（`SS/S/A/标准`）、阶段推进门禁校验（校验当前阶段检查项与 `FeatureGate` 感知的 `KCP1~KCP4` 门禁）、启动会邮件通知异步队列（写入 `sys_email_send_records`）、高风险上报自动向交付总监与主责销售生成待阅预警，以及终验完成后自动更新客户合作交付次数。

### 三、硬性约束
- 保持「一屏看清已完成 / 未完成」的极简清单体验，严禁堆砌多余边框盒或使用 `✓/○/★` 原始字符。
- 存在未解除的 `高风险 / 阻塞风险` 且未填写应对措施时，推进至 `收尾` 阶段须给出明确风险确认提示。
- 严格执行 `ApplyDataScope`：交付/售前工程师在 `BUSINESS_RELATED` 策略下仅见本人负责或协同参与的交付/测试单。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发测试，PMP 状态机与五维评价表落于复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），现网拓扑图/HLD 方案/终验签字件存入复用的 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶），启动会干系人邮件群发队列复用 `mop-lan-rabbitmq`（`127.0.0.1:5673` `/zhonganoa` vhost）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/delivery/...`，验证项目交付（14 项 + KCP1~4）与项目测试（10 项）全流程推进、干系人队列通知、风险上报及五维星级评价闭环。
````

#### 4. 单点独立验收标准
- [ ] 项目交付与 POC 测试共用一套极简 PMP 7 步视觉架构，列表与抽屉清晰展示 `SS/S/A/标准` 定级、已完成/总项数进度及 `KCP1~4` 状态。
- [ ] 启动会通知群发、执行期显式风险上报、五维客户满意度评分写回及 `DeliveryServiceAnalyticsPage` 月度统计实时联动。
- [ ] 关闭 `sales.ironTriangle` 或 `hr.core` 时无任何报错或界面残影。

---

### `M12` 400 售后工单、企微群故障截图智能建单、客户巡检与外部 MSP 平台打通

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P0` / 依赖 `M01`、`M05`、`M06`、`M11`
- **绑定 `FeatureKey`**：`consign.ticket400`、`integration.wecomTicket`（企微群截图智能建单）、`integration.msp`（外部 MSP 平台双向同步）
- **前端基线文件（已就绪）**：
  - [`src/pages/consign/ServiceTicketHubPage.tsx`](../src/pages/consign/ServiceTicketHubPage.tsx)（三大分段视图：`400 售后工单 | MSP 托管技服工单 | 客户定期巡检`；企微群客户绑定配置、企微群故障截图 OCR 自动识别渠道/客户/SN/问题点建单、工单抽屉内直接回复并回传企微群、输入 SN 码反查在保合同快速建单、向外部 MSP 平台双向派发技服工单）
  - [`src/components/crm/Customer360Drawer.tsx`](../src/components/crm/Customer360Drawer.tsx)（`service` 服务页签实时穿透展示该客户 400 工单、巡检记录与外部 MSP 托管工单及累计消耗工时）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/consign/{lx_problem_manage,lx_project_inspection}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/serviceTicket.api.ts`，封装 400 工单/巡检工单列表与流转、企微群客户映射绑定、上传/粘贴故障截图 OCR 解析预览与人工确认建单、工单回复同步企微群、SN 码维保核验建单、MSP 托管工单列表同步与双向派单（兼容 `mock | remote` 双模）。
  2. **Go 后端 400 工单与企微 / MSP 双向集成适配器**：
     - 交付 `migrations/012_consign_tickets_wecom_msp.sql`（`srv_tickets_400`、`srv_ticket_wecom_replies`、`srv_wecom_group_bindings`、`srv_inspections`、`srv_msp_synced_tickets`、`srv_webhook_idempotency`）；
     - 实现 `internal/integration/wecom/webhook_handler.go`（企微群回调签名验签、`msg_id` 幂等去重、群 `chat_id` 匹配客户/渠道 + 截图 OCR 提取设备型号/SN/报错码生成结构化建单草稿或工单、客服回复经企微机器人/应用消息回推原群）；
     - 实现 `internal/integration/msp/sync_adapter.go`（废弃旧系统错误技服逻辑，通过 REST + Webhook 双向同步外部 MSP 平台托管客户［如思乐数据］的安全事件工单、处置状态、服务次数与工程师工时，自动挂载至客户 360°）。

#### 2. 模块专属硬性约束（Constraints）
- **外部集成开关与幂等安全约束**：
  - 当 `integration.wecomTicket` 关闭时，`ServiceTicketHubPage` 自动隐藏「企微群截图建单 / 群绑定」按钮，保留标准手工新建 400 工单与 SN 码反查建单；
  - 当 `integration.msp` 关闭时，自动隐藏 `MSP 托管技服工单` 分段页签及 `Customer360Drawer` 中的 MSP 托管卡片，绝不出现请求失败弹窗；
  - 企微群 Webhook 回调必须按企业微信 `msg_id` 做数据库唯一键幂等去重（重试推送产生重复 400 工单数恒为 `0`），且故障截图 OCR 识别结果须标注辅助识别来源、支持人工微调修正客户与问题分类。
- **文件修改边界**：仅允许新建 `src/services/api/serviceTicket.api.ts`，修改 `ServiceTicketHubPage.tsx`（及必要时在 `Customer360Drawer.tsx` 的 `service` 页签改走统一 API Hook）。
- **过保提醒约束**：通过 SN 码反查建 400 工单时，若关联 `M06` 资产维保已过期（`service_end < today`），界面须立即给出琥珀色「该设备维保已到期」提示并支持一键向经营部推送续费线索（不阻断紧急售后受理，但明确商务边界）。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M12：400 售后工单、企微群故障截图智能建单、客户巡检与外部 MSP 平台打通】模块。

### 一、必读上下文文件
1. `AGENTS.md`（单行 FilterToolbar、禁止“模拟发送/模拟挂载”字样、真实产品交互规范）
2. `src/pages/consign/ServiceTicketHubPage.tsx`
3. `src/types/oa.ts`（`WecomReplyItem`、`WecomGroupBinding`、`MspSyncedTicket`、`CustomerAssetItem`）
4. `docs/legacy-raw-data/models/consign/lx_problem_manage.json`、`lx_project_inspection.json`

### 二、单点开发任务
1. **前端服务层抽离与特性开关精细联动**：
   - 新建 `src/services/api/serviceTicket.api.ts`，提供 `list400Tickets`、`create400Ticket`、`parseWecomScreenshotAndCreate`、`replyTicketToWecom`、`listWecomBindings`、`upsertWecomBinding`、`listInspections`、`listMspTickets`、`dispatchMspTicket`（支持 `mock | remote` 双模）。
   - 根据 `isFeatureEnabled('integration.wecomTicket')` 与 `isFeatureEnabled('integration.msp')` 动态控制企微截图建单入口和 MSP 页签显隐；检视全页文案，确保无任何“模拟”字样。
2. **Go 后端工单中心与企微/MSP 适配器落地（`server/`）**：
   - 编写 `migrations/012_consign_tickets_wecom_msp.sql`，含 400 工单表、企微群映射表、消息幂等表、巡检工单表与 MSP 同步工单表。
   - 实现 `internal/integration/wecom`：接收企微群回调（验签 + `msg_id` 幂等防重）、依据 `chat_id` 匹配已绑定客户/渠道、调用可插拔 OCR 提取截图设备 SN 与故障特征建单，以及工单处理回复回推企微群。
   - 实现 `internal/integration/msp`：定时增量拉取 + Webhook 接收外部 MSP 平台技服工单与服务工时，支持从 OA 双向派发威胁处置/重保工单至 MSP 平台，并按 `customer_id` 聚合供客户 360° 与 KPI（`KPI_TICKET_CLOSED`）消费。

### 三、硬性约束
- 企微消息重复回调产生重复工单数必须为 `0`；跨客户群聊绑定必须校验客户存在性与操作人权限。
- SN 码反查若发现资产已过保，必须在建单界面明确提示维保到期日期并支持一键转续费提醒。
- 彻底废弃旧低代码错误技服计算逻辑，MSP 服务统计统一以 `srv_msp_synced_tickets` 权威同步表为准。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发联调，企微故障原图统一存入复用的 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶），Webhook 异步 OCR 解析与群回复重试队列复用 `mop-lan-rabbitmq`（`127.0.0.1:5673` `/zhonganoa` vhost），`msg_id` 短期防重锁结合 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:wecom_msg:*`）与 `zhonganoa` 库唯一索引；严禁触碰或干扰同机运行的 `mssp-live-*` 原有服务进程与数据库。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/serviceticket/... ./internal/integration/...`，验证：① 企微截图存入 MinIO、OCR 识别归类建单与群回复闭环；② 相同 `msg_id` 二次回调 0 重复建单；③ SN 反查在保/过保精准识别；④ MSP 工单在交付中心与客户 360° 同源展示。
````

#### 4. 单点独立验收标准
- [ ] 企微群绑定、截图识别自动提取客户/渠道/SN/故障点建 400 工单、抽屉内回复回传群聊全流程贯通，文案零“模拟”字样。
- [ ] 企微 Webhook 幂等单测通过（重复 `msg_id` 建单数恒为 `1`）；外部 MSP 技服工单双向派发与客户 360° 工时穿透一致。
- [ ] 单独关闭 `integration.wecomTicket` 或 `integration.msp` 时，400 基础工单与巡检主闭环 100% 正常可用。

---

### `M13` 存量维保续费三栏工作台、客户经营与 20 家上游原厂生态矩阵

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P1` / 依赖 `M01`、`M05`、`M06`、`M10`
- **绑定 `FeatureKey`**：`operation.renewal`、`operation.brandMatrix`（跨模块可选联动 `hr.core` 原厂代理保级持证雷达）
- **前端基线文件（已就绪）**：
  - [`src/pages/operation/RenewProjectBoardPage.tsx`](../src/pages/operation/RenewProjectBoardPage.tsx)（`30天 / 60天 / 90天 / 已过保` 到期预警快筛、设备 SN 与原合同号追溯、**必签 / 可控 / 参与三栏续费跟进工作台**、续费变更/合并申请发起）
  - [`src/pages/operation/ProductBrandOperationPage.tsx`](../src/pages/operation/ProductBrandOperationPage.tsx)（上半区 **2×10 可翻页共 20 家上游原厂合作伙伴实时销量矩阵**［深信服/华为/腾讯云/阿里云/天融信/安恒/长亭/青藤云/IP-guard/华三/思科/山石网科/科士达/闪捷/昂楷/吉大正元/派拉/大疆/瀚特云/文亭，100% 由实时生效销售合同、在途商机与在保资产聚合，零虚拟注水基数］；下半区品牌客户产品明细与批量「转线索 / 转客户运营 / 派 400 工单」；右上角联动原厂代理保级与持证诊断抽屉）
  - [`src/pages/crm/OverviewHubPage.tsx`](../src/pages/crm/OverviewHubPage.tsx)（`hub="customerOp"` 存量客户经营 5 阶段机会转化工作台）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/operation/{lx_renew_project_list,lx_client_operation_list,lx_renew_update_apply,lx_renew_merge_apply}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/operation.api.ts`，封装续费三栏看板查询、续费状态/阶段推进、续费合并/变更发起、20 家上游原厂矩阵实时聚合查询、品牌客户明细批量转线索/转运营/派 400 工单、存量客户经营 5 阶流转（兼容 `mock | remote` 双模）。
  2. **Go 后端续费自动派生调度器与原厂聚合引擎**：交付 `migrations/013_operation_renewal_brands.sql`（`op_renewal_projects`、`op_renewal_items`、`op_customer_operations`、`sys_upstream_vendors`［20 家标准原厂字典与代理保级产值/持证门槛配置］）、每日定时任务 `internal/cron/renewal_generator.go`（扫描 `M06` `crm_customer_assets` 距 `service_end <= 90 天` 且未建续费单的资产自动派生待跟进续费商机）及 `/api/v1/operations/*` 接口。

#### 2. 模块专属硬性约束（Constraints）
- **原厂矩阵真实同源与矢量图标铁律**：
  - 20 家原厂矩阵的签约额、在途商机额、覆盖客户数、在保设备数**必须 100% 从真实合同、项目与资产表实时聚合计算**（注意统一归一化别名如 `IPG -> IP-guard`），严禁硬编码虚假底数；
  - 全部 20 家原厂卡片必须通过 [`VendorLogo.tsx`](../src/components/common/VendorLogo.tsx) 渲染离线高清官方矢量/安全内联标识，严禁退回首字母圆圈或纯文字标签；
  - 当 `hr.core` 关闭时，`ProductBrandOperationPage` 中的「原厂代理保级持证状态条与诊断抽屉入口」自动隐藏，不影响 2×10 销量矩阵与批量转化操作。
- **文件修改边界**：仅允许新建 `src/services/api/operation.api.ts`，修改 `RenewProjectBoardPage.tsx`、`ProductBrandOperationPage.tsx` 与 `OverviewHubPage.tsx`（仅 `customerOp` 分支）。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M13：存量维保续费三栏工作台、客户经营与 20 家上游原厂生态矩阵】模块。

### 一、必读上下文文件
1. `AGENTS.md`（VendorLogo 矢量品牌规范、单行 FilterToolbar、tabular-nums 规范）
2. `src/pages/operation/RenewProjectBoardPage.tsx`
3. `src/pages/operation/ProductBrandOperationPage.tsx`
4. `src/components/common/VendorLogo.tsx`
5. `docs/legacy-raw-data/models/operation/lx_renew_project_list.json`、`lx_client_operation_list.json`

### 二、单点开发任务
1. **前端服务层抽离与别名归一化**：
   - 新建 `src/services/api/operation.api.ts`，提供 `listRenewalBoard`、`updateRenewalPoolOrStage`、`getUpstreamVendorMatrix`、`batchConvertBrandCustomers`（一键批量转销售线索 / 转客户运营中 / 派发 400 巡检服务单）、`listCustomerOperations`（兼容 `mock | remote` 双模）。
   - 确保品牌别名（如 `IPG` 与 `IP-guard`、`H3C` 与 `华三`）前后端统一归一化，点击 2×10 矩阵任一原厂卡片即时过滤下方客户与设备明细表。
2. **Go 后端续费派生 Cron 与原厂聚合接口（`server/`）**：
   - 编写 `migrations/013_operation_renewal_brands.sql`，建立续费商机主子表、客户经营表与 20 家上游原厂配置表。
   - 实现 `internal/cron/renewal_generator.go`（幂等扫描 90 天内即将过保的 `crm_customer_assets`，按 `asset_id + target_year` 唯一键防重自动生成续费项目并通知责任销售/经营专员）。
   - 实现 `GET /api/v1/operations/vendor-matrix`（结合 `ApplyDataScope` 单次聚合 20 家原厂的已签合同额、在途商机额、合作客户数与在保设备数）及批量转化事务接口 `POST /api/v1/operations/brand-actions`。

### 三、硬性约束
- 20 家原厂销量矩阵严禁掺入任何虚拟注水基数；所有原厂 Logo 统一由 `VendorLogo.tsx` 渲染。
- 续费 Cron 每日重复执行时，同一资产同一年度派生续费单数恒为 `1`（严格幂等）。
- 关闭 `hr.core` 时自动隐藏持证保级诊断入口，零报错。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发验证，续费派生定时调度器使用 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:cron:renewal_lock`）分布式锁防多实例重复跑批，20 家原厂矩阵聚合直接在复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库）单次 SQL 完成。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/operation/...`，验证：① 90 天临期资产幂等派生续费单并落入三栏工作台；② 新增一张深信服/IP-guard 销售合同后原厂矩阵签约额即时增长；③ 批量转线索/派工单真实落库。
````

#### 4. 单点独立验收标准
- [ ] 续费工作台 `30/60/90天/已过保` 快筛精准，三栏赢单池切换与续费合并/变更发起闭环流畅。
- [ ] 2×10 可翻页 20 家原厂矩阵图标清晰统一、数据 100% 源自实时合同/商机/资产且支持翻页、排序与点击下钻过滤。
- [ ] 下半区勾选记录执行「转线索 / 转运营 / 派 400 工单」后，目标模块立即可查到新生成的真实记录。

---

### `M14` 销售与 KA 目标倒推沙盘、三级折叠经营分析 BI、KPI 组装器与指挥大屏

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P1` / 依赖 `M01`、`M03`、`M07`、`M10`、`M11`、`M12`、`M13`
- **绑定 `FeatureKey`**：`target.management`（目标倒推与季度权重）、`analysis.bi`（实时进度、6 大透视表与指挥大屏）、`kpi.builder`（原子 KPI 库、组装器与行为自动取数）
- **前端基线文件（已就绪）**：
  - [`src/pages/analytics/SalesTargetBoardPage.tsx`](../src/pages/analytics/SalesTargetBoardPage.tsx)（目标倒推四联沙盘：当期总目标［新购+续费+战略］、已签约实绩、**待冲刺业绩缺口**、**在途必签商机缺口覆盖倍数 `<1.5x` 预警** + 产品线目标拆解抽屉）
  - [`src/pages/analytics/KaClientTargetPage.tsx`](../src/pages/analytics/KaClientTargetPage.tsx)（重点 KA 客户年度产值目标追踪台，与客户 360° 实时双向同步）
  - [`src/pages/analytics/TargetRatioPage.tsx`](../src/pages/analytics/TargetRatioPage.tsx)（`Q1~Q4` 季度权重滑块配置，强制校验合计 `100%`）
  - [`src/pages/analytics/BusinessAnalyticsPage.tsx`](../src/pages/analytics/BusinessAnalyticsPage.tsx) & [`src/components/ui/OrgPerformanceMatrix.tsx`](../src/components/ui/OrgPerformanceMatrix.tsx)（**部门 → 小组 → 个人三级折叠 × 原厂品牌**商务蓝铂金融级透视矩阵，驱动销售目标/原厂目标/战略目标/客户经营/产品经营 5 大报表，内置「更新目标比例」与 CSV 导出）
  - [`src/pages/analytics/RealtimeProgressReportPage.tsx`](../src/pages/analytics/RealtimeProgressReportPage.tsx)（实时进度战报）
  - [`src/config/kpiLibrary.ts`](../src/config/kpiLibrary.ts) & [`src/pages/analytics/KpiManagePage.tsx`](../src/pages/analytics/KpiManagePage.tsx)（① 16+ 原子 KPI 指标库；② 左池右画布权重 100% 绩效模板勾选组装器与批量派发；③ 员工绩效系统行为实绩自动取数与**点击数字滑出原始单据穿透核验抽屉** + 主管复核校准）
  - [`src/pages/screen/CommandScreenPage.tsx`](../src/pages/screen/CommandScreenPage.tsx)（`/screen/command` 暗色/亮色双模全屏实时经营指挥大屏）
- **关联旧表 Schema**：`docs/legacy-raw-data/models/target/{lx_sales_target,lx_client_target,lx_target_ratio}.json`、`kpi/{lx_performance_protocol,lx_performance_model}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/analyticsKpi.api.ts`，封装销售目标与产品线子表 CRUD、KA 年度产值目标 CRUD、季度权重保存、三级组织×品牌交叉透视报表查询、实时进度与指挥大屏聚合流、原子 KPI 库扩展、绩效模板组装保存与批量派发、员工行为实绩实时聚合及原始证据单据下钻查询（兼容 `mock | remote` 双模）。
  2. **Go 后端高性能物化视图与行为自动取数引擎**：
     - 交付 `migrations/014_targets_analytics_kpi.sql`（`tgt_sales_targets`、`tgt_sales_product_lines`、`tgt_ka_client_targets`、`tgt_quarter_ratios`、`kpi_metric_definitions`［预置 16 项标准原子指标］、`kpi_templates`、`kpi_template_items`、`kpi_evaluations`）；
     - 建立高性能聚合索引/物化视图 `v_ka_customer_annual_output`（彻底根除旧低代码系统 `客户业绩目标` 加载转圈 **35 秒**卡顿痛点，确保 P99 `< 50ms`）；
     - 实现 `internal/kpi/behavior_collector.go`：按被考核人与周期自动跨表实时提取合同签约额、战略签约额、回款核销额、净毛利额、上门拜访日报数、商机有效跟进数、新增立项数、日报按时率、售前技术认可率、方案归档数、培训场次、PMP 按期交付率、400&MSP 闭环工单数、客户五维均分、到期续签率、KA 产值达成率共 16 项客观行为数据及对应原始单据 ID 证据列表！

#### 2. 模块专属硬性约束（Constraints）
- **性能、精度与同源铁律**：
  - `KaClientTargetPage` 与 `BusinessAnalyticsPage` 后端接口严禁 `N+1` 循环查库，必须使用单次分组聚合 SQL 或物化视图，1,000+ 客户/项目规模下接口响应 `< 50ms`；
  - `TargetRatioPage` 与 `KpiManagePage`（模板组装器）的权重合计**前后端双重强制校验必须严格等于 `100%`**，不等于 `100%` 严禁保存或发布；
  - `KpiManagePage` 中系统行为类指标的实绩值**禁止员工手工篡改数字**（仅允许系统从真实业务表自动聚合，主管若有特殊调整须通过「校准评分 + 必填校准说明」单独留痕，保留系统原始实绩对照）；
  - `CommandScreenPage` 在 `basic` 等未启用合同模块的版本或空数据租户下须安全兼容除零计算。
- **文件修改边界**：仅允许新建 `src/services/api/analyticsKpi.api.ts`，修改 `src/pages/analytics/*`、`src/components/ui/OrgPerformanceMatrix.tsx`、`src/config/kpiLibrary.ts` 与 `src/pages/screen/CommandScreenPage.tsx`。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M14：销售与 KA 目标倒推沙盘、三级折叠经营分析 BI、KPI 组装器与指挥大屏】模块。

### 一、必读上下文文件
1. `AGENTS.md`（金融报表级商务蓝铂网格、右对齐 tabular-nums、零重复顶部标题、禁止工程师腔文案）
2. `src/pages/analytics/SalesTargetBoardPage.tsx`、`KaClientTargetPage.tsx`、`TargetRatioPage.tsx`
3. `src/pages/analytics/BusinessAnalyticsPage.tsx`、`RealtimeProgressReportPage.tsx`、`src/components/ui/OrgPerformanceMatrix.tsx`
4. `src/config/kpiLibrary.ts`、`src/pages/analytics/KpiManagePage.tsx`
5. `src/pages/screen/CommandScreenPage.tsx`

### 二、单点开发任务
1. **前端服务层抽离与穿透联动加固**：
   - 新建 `src/services/api/analyticsKpi.api.ts`，封装销售目标倒推沙盘、KA 客户目标、Q1-Q4 季度比例、6 类经营分析三级折叠透视矩阵、实时进度战报、经营指挥大屏实时流、KPI 指标库/模板组装器/行为取数与证据单据穿透接口（兼容 `mock | remote` 双模）。
   - 核验：① 调整 `Q1~Q4` 季度权重比例后，`SalesTargetBoardPage` 与 `BusinessAnalyticsPage` 的季度折算目标列即时重算；② 切换品牌下拉筛选真实过滤图表与透视品牌列；③ 在 `KpiManagePage` 点击任一行行为实绩数字，右侧抽屉准确列出构成该实绩的原始合同/日报/工单明细。
2. **Go 后端物化聚合与 KPI 行为采集器落地（`server/`）**：
   - 编写 `migrations/014_targets_analytics_kpi.sql`，含目标表、KPI 库与组装模板表，以及解决 35 秒慢查询的高性能聚合视图/索引。
   - 实现 `internal/kpi/behavior_collector.go`：针对 16 项内置指标按 `(user_id, period_start, period_end)` 批量执行 SQL 行为取数并返回 `{ actualValue, score, evidenceRecords[] }`；当某关联模块（如 `consign.ticket400`）在当前套餐未启用时，采集器自动跳过或安全记 0，绝不抛 SQL 异常。
   - 实现季度权重 `sum == 100` 与 KPI 模板权重 `sum == 100` 的服务端强校验，以及主管绩效校准留痕接口。

### 三、硬性约束
- `KaClientTargetPage` 与三级折叠 BI 透视接口严禁出现 `N+1` 查询，P99 延迟必须 `< 50ms`。
- 透视矩阵所有金额、目标、完成率列必须严格右对齐 `tabular-nums`，吸底固定全司合计行；严禁回退高饱和黄蓝拼色表头。
- 行为自动取数指标严禁开放人工手改原始实绩值，主管校准必须保留原始系统采集值与校准原因双轨审计。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发联调，KA 产值物化聚合视图直接建在复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），BI 透视与指挥大屏秒级热点快照复用 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:bi_cache:*`），大批量报表异步导出复用 `mop-lan-rabbitmq`（`/zhonganoa`）与 `mop-lan-minio`（`zhonganoa-files`）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/kpi/... ./internal/domain/analytics/...`，实测 `KaClientTargetPage` 接口响应 `< 50ms`、权重非 100% 保存被拦截、新签合同或上门日报后 KPI 考核台实绩与穿透抽屉证据链即时同步增加。
````

#### 4. 单点独立验收标准
- [ ] `SalesTargetBoardPage` 准确倒推待冲刺业绩缺口与在途商机覆盖倍数；`KaClientTargetPage` 接口响应 `< 50ms` 且与客户 360° 目标双向同步。
- [ ] `BusinessAnalyticsPage` 部门→小组→个人三级折叠、品牌多选联动、就地调整季度权重比例与 CSV 导出零误差。
- [ ] `KpiManagePage` 三大页签（指标库 / 权重 100% 模板组装器 / 行为自动取数与原始单据穿透抽屉）及 `/screen/command` 指挥大屏全链路闭环。

---

### `M15` 轻量人事人才 7 大视图与全系统「业财人服」五大 AI 联动引擎

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P1` / 依赖 `M01`、`M03`、`M05`、`M07`、`M10`、`M11`、`M13`
- **绑定 `FeatureKey`**：
  - `hr.core`（专业版与旗舰版默认开启）：控制员工全周期档案、招聘与画像选才、假勤管理、薪酬与调薪 4 大视图，以及跨业务侧的铁三角组队推荐、原厂保级持证雷达、交付智能派工与离职智能接棒；
  - `hr.talent`（旗舰版默认开启）：控制绩效考核、能力与贡献评估、盘点与人才画像 3 大视图及组织人效 ROI 驾驶舱；
  - **明确范围排除红线**：参考北森标杆裁剪，**明确不包含重度「在线学习系统（LMS）」**，严禁变相引入课程视频/题库考试系统。
- **前端基线文件（已全量落地并持久化于 `HRStoreContext`）**：
  - [`src/types/hr.ts`](../src/types/hr.ts)、[`src/mock/hrSeedData.ts`](../src/mock/hrSeedData.ts)、[`src/store/HRStoreContext.tsx`](../src/store/HRStoreContext.tsx)
  - [`src/pages/hr/HrCoreOperationsPages.tsx`](../src/pages/hr/HrCoreOperationsPages.tsx)（员工全周期档案、招聘与画像选才、假勤管理、薪酬与调薪）
  - [`src/pages/hr/HrPerformanceAndCompetencyPages.tsx`](../src/pages/hr/HrPerformanceAndCompetencyPages.tsx)（绩效考核校准、分序列五维能力与非纯业绩贡献评估）
  - [`src/pages/hr/TalentReviewPortraitPage.tsx`](../src/pages/hr/TalentReviewPortraitPage.tsx)（3×3 业绩×能力贡献九宫格盘点、销售/售前/售后/开发 4 套标杆人才画像模具）
  - [`src/components/hr/Employee360Drawer.tsx`](../src/components/hr/Employee360Drawer.tsx)、[`HrAiCopilotDrawers.tsx`](../src/components/hr/HrAiCopilotDrawers.tsx)、[`HrVisualMatrices.tsx`](../src/components/hr/HrVisualMatrices.tsx)、[`HrAdvancedCharts.tsx`](../src/components/hr/HrAdvancedCharts.tsx)、[`HrVizWidgets.tsx`](../src/components/hr/HrVizWidgets.tsx)
  - [`src/utils/hrAiEngine.ts`](../src/utils/hrAiEngine.ts)（五大跨系统 AI 协同与内部评估计算引擎，商业价值详见 [`docs/AI_HR_CROSS_SYSTEM_VALUE_PROPOSITION.md`](AI_HR_CROSS_SYSTEM_VALUE_PROPOSITION.md)）
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/hr.api.ts`，将 `HRStoreContext.tsx`（1,161 行）的数据读写解耦为双模 API 服务（覆盖员工档案与 360° 证书/成长轨迹、简历/证书解析、候选人漏斗与 Offer 一键转入职建档、假勤与排期冲突校验、工资条与 Compa-Ratio 调薪荣誉写回、绩效偏差校准、OA 突出贡献自动发现入账、九宫格 30-60-90 天导师 IDP、标杆反推画像及五大跨系统推荐接口）。
  2. **Go 后端轻量人事模型与跨域原子事务**：
     - 交付 `migrations/015_hr_talent_light.sql`（`hr_employee_archives`、`hr_employee_certificates`［含原厂品牌与 `expire_date` 120 天预警索引］、`hr_annual_growth_records`、`hr_lifecycle_milestones`、`hr_candidates`、`hr_attendance_monthly`、`hr_leave_requests`、`hr_payroll_slips`、`hr_salary_honor_logs`、`hr_competency_assessments`、`hr_contribution_records`、`hr_idp_plans`、`hr_role_portrait_molds`）；
     - 落地**两大关键原子事务接口**：
       ① **Offer 一键办理入职事务**（`POST /api/v1/hr/candidates/:id/onboard`）：同时创建系统登录账号（`sys_users`）、员工全周期档案、当月考勤初始化行与薪酬基线行；
       ② **离职留底与客户/商机零流失原子接棒事务**（`POST /api/v1/hr/employees/:id/offboard-handover`）：封存离职档案、清点并一键将名下客户（`crm_customers`）与在途商机（`sal_projects`）移交至选定接棒销售、同步冻结原登录会话并写入审计留痕！

#### 2. 模块专属硬性约束（Constraints）
- **范围与松耦合开关红线**：
  - **严禁引入在线学习/培训考试 LMS 模块**（这是客户明确划掉的范围边界）；
  - 当套餐关闭 `hr.core`（如 `basic / elite` 版本）时：前台一级导航「人事人才」隐藏，同时散布在销售新建项目（`ProjectFormDrawer`）、产品原厂矩阵（`ProductBrandOperationPage`）、PMP 交付（`PmpDeliveryBoardPage`）和客户交接（`CustomerArchivePage`）中的 4 处人事智能推荐入口**必须 100% 静默隐藏、零报错、零残影**。
- **薪酬与人事隐私最高隔离约束**：
  - 员工薪资明细（`hr_payroll_slips`）、调薪幅度、同序列薪酬分位（Compa-Ratio）与组织人效 ROI 中的个人年化成本属于**最高密级人事隐私**：除 HR 专员/HRD 与拥有全局人事财务授权的高管外，普通部门主管与同级员工请求他人薪资接口服务端必须严格返回 `403`（员工本人仅可查看自己的电子工资条）；
  - 所有 AI 评估输出（简历能力预估分、绩效偏差提示、调薪幅度建议、离职接棒推荐、铁三角推荐）必须遵循 `C-GLOBAL-07` **Human-in-the-Loop** 原则：仅作为辅助建议展示，必须经主管/HR 人工确认提交后方才生效，严禁后台静默自动改薪或自动定级。
- **文件修改边界**：仅允许新建 `src/services/api/hr.api.ts`，修改 `src/store/HRStoreContext.tsx`、`src/pages/hr/*`、`src/components/hr/*` 与 `src/utils/hrAiEngine.ts`。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M15：轻量人事人才 7 大视图与全系统「业财人服」五大 AI 联动引擎】模块。

### 一、必读上下文文件
1. `AGENTS.md`（零顶部重复标题、单行 FilterToolbar、VendorLogo 原厂证书渲染、禁止工程师腔文案）
2. `docs/AI_HR_CROSS_SYSTEM_VALUE_PROPOSITION.md`（五大跨系统商业卖点与内部 AI 辅助矩阵定义）
3. `src/types/hr.ts`、`src/store/HRStoreContext.tsx`、`src/utils/hrAiEngine.ts`
4. `src/pages/hr/HrCoreOperationsPages.tsx`、`HrPerformanceAndCompetencyPages.tsx`、`TalentReviewPortraitPage.tsx`
5. `src/components/hr/Employee360Drawer.tsx`、`HrAiCopilotDrawers.tsx`

### 二、单点开发任务
1. **前端服务层抽离与开关边界核验**：
   - 新建 `src/services/api/hr.api.ts`，封装 7 大视图全部 CRUD 与五大跨系统智能推荐 API（铁三角配阵推荐、20 家原厂持证保级诊断、PMP 交付资质负荷派工推荐、离职最佳接棒人匹配与原子移交、组织人效 ROI 四象限核算），完整兼容 `VITE_API_MODE=mock | remote`。
   - 核验关闭 `hr.core` 与 `hr.talent` 开关时，人事导航及业务侧 4 处嵌入式智能推荐条全部优雅隐藏且无死链。
2. **Go 后端轻量人事服务与跨模块事务落地（`server/`）**：
   - 编写 `migrations/015_hr_talent_light.sql`（13 张轻量人事与画像表，明确不含在线学习 LMS 表）。
   - 实现 `Offer 转入职` 原子事务（建账号 + 建档案 + 初始化考勤薪资）与 `离职留底并移交客户商机` 原子事务（封存离职档案 + 批量移交名下客户与在跟商机 + 吊销在线会话 + 写审计日志）。
   - 实现服务端 `internal/domain/hr/ai_advisor.go`：提供确定性评分解释链的铁三角推荐、120 天原厂证书临期预警、OA 实绩突出贡献自动扫描、绩效实绩偏差检测与组织人效 ROI 计算接口（所有建议附计算依据标签，严格经人工确认生效）。
   - 实施薪酬隐私强隔离中间件：非授权角色访问他人薪酬与 ROI 成本明细直接返回 `403`。

### 三、硬性约束
- 严禁引入任何在线学习、视频课程、题库考试等已被明确裁剪的模块。
- 所有原厂认证证书（华为/深信服/IP-guard/腾讯云/阿里云等）必须通过 `VendorLogo.tsx` 渲染矢量图标。
- 薪酬与个人人力成本接口必须独立强鉴权，严禁复用普通部门公开列表权限导致薪资外泄。
- **远程阿里云开发与组件复用**：在远程阿里云机器开发联调，13 张轻量人事表部署于复用的 `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库），候选人简历附件与原厂资质证书原件存入复用的 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶），离职员工会话即时吊销直接操作复用的 `mop-lan-redis`（`127.0.0.1:12070` `zhonganoa:session:*`）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/domain/hr/...`，验证：① 候选人一键入职自动出现在员工档案、假勤与薪酬列表；② 调薪与荣誉登记即时写入员工 360° 成长轨迹；③ 绩效与五维能力打分实时驱动九宫格位置；④ 办理销售离职时原子化移交全部名下客户与商机并即时吊销 Redis 会话；⑤ 普通账号越权查他人薪资返回 `403`。
````

#### 4. 单点独立验收标准
- [ ] 7 大人事视图全部遵守零顶部 `<h1>` 横幅与单行 `FilterToolbar` 规范，原厂认证 100% 使用 `VendorLogo` 渲染。
- [ ] 招聘转入职、调薪写回 360° 档案、绩效×能力驱动九宫格、高绩标杆反推画像模具同步招聘标准、离职归档一键移交客户商机 5 条闭环事务全部通过测试。
- [ ] 薪酬隐私越权测试命中 `0` 条泄露；`hr.core` / `hr.talent` 开关关闭后全站主业务流 100% 无感顺畅运行。

---

### `M16` AI 数字助理工作台、原生系统管理后台治理与外部 ERP/财务双向网关

#### 1. 模块现况与单点目标
- **优先级 / 前置依赖**：`P1` / 依赖 `M01`、`M04`、`M10`、`M15`
- **绑定 `FeatureKey`**：`synergy.portal`（AI 数字助理）、`integration.erpFinance`（内部 ERP 与财务系统 API 双向打通）、`/admin/*`（仅 `user.isAdmin` 系统管理员/分管管理员可访问）
- **前端基线文件（已就绪）**：
  - AI 数字助理域：[`src/pages/synergy/AiAssistantPage.tsx`](../src/pages/synergy/AiAssistantPage.tsx)、[`src/components/ai/AiAssistantWorkspace.tsx`](../src/components/ai/AiAssistantWorkspace.tsx)、[`AiAssistantDrawer.tsx`](../src/components/ai/AiAssistantDrawer.tsx)、[`AiAgentConfigPanel.tsx`](../src/components/ai/AiAgentConfigPanel.tsx)、[`AiRichWidgets.tsx`](../src/components/ai/AiRichWidgets.tsx)、[`AiContextInspector.tsx`](../src/components/ai/AiContextInspector.tsx)、[`src/config/aiAgents.ts`](../src/config/aiAgents.ts)（内置个人专属助理 + 行政人事/销售/售前/商务财务/交付技服 6 大智能体、结构化富组件回复卡片与一键直达动作）
  - 原生系统管理后台域（已 100% 剥离低代码设计器）：[`src/pages/admin/AdminOrgPage.tsx`](../src/pages/admin/AdminOrgPage.tsx)（部门树与在职/离职成员、密码重置与工作交接、20 项业务角色）、[`src/pages/admin/AdminSystemPage.tsx`](../src/pages/admin/AdminSystemPage.tsx)（全宽数据字典 103 组、通知与文件存储、OAuth2 开放接口凭证、常规设置与暗水印开关、分管管理员、登录与业务操作审计日志、运行状态）、[`src/pages/admin/ExternalConfigPage.tsx`](../src/pages/admin/ExternalConfigPage.tsx)
- **关联旧表与字典存档**：`docs/legacy-raw-data/03_data_dictionaries_all_103.json`、`04_organization_depts_users_roles.json`、`models/system/{lx_configured,lx_email_send_record,lx_peiod}.json`
- **本模块单点开发交付清单**：
  1. **前端服务层抽离**：新建 `src/services/api/adminAi.api.ts`，封装 AI 智能体对话问答（支持 `local_rag` 本地制度+实时权限内业务检索与 `custom_api` 后端代理大模型双模）、智能体人设与知识库配置保存、部门与成员维护、103 组数据字典键值在线增补、通知存储与 OAuth2 客户端凭证管理、审计日志检索导出、合同/采购单手动重推 ERP & 财务网关接口。
  2. **Go 后端管理治理、AI 安全网关与 ERP/财务双向适配器**：
     - 交付 `migrations/016_admin_ai_erp_gateway.sql`（`sys_dictionaries` & `sys_dictionary_items`［导入全部 103 组原始字典种子］、`sys_oauth_clients`、`sys_settings`、`sys_sub_admins`、`sys_login_logs`、`sys_audit_logs`［只追加 + `prev_hash / curr_hash` 防篡改哈希链］、`ai_agent_profiles`、`ai_knowledge_entries`、`ai_call_ledgers`、`int_erp_sync_outbox`）；
     - 实现 `internal/ai/gateway.go`：**AI 问答必须严格继承当前提问人的 `ApplyDataScope` 与薪酬/底价脱敏边界**（严禁普通员工通过向 AI 提问套出他人名下私海客户、合同采购底价或同事薪资！外发第三方在线 LLM API 前统一剔除明文密钥与高敏隐私字段，并记录 `ai_call_ledgers` 台账）；
     - 实现 `internal/integration/erp_finance/adapter.go`：基于事务 Outbox + 指数退避重试队列，将终审生效的《销售合同》《采购合同》推送至内部 ERP 订单系统，并接收内部财务系统的收付款核销/开票回执 Webhook（幂等回写 `M10` 合同 `erp_synced / finance_synced` 状态与实收金额）。

#### 2. 模块专属硬性约束（Constraints）
- **去低代码纯净度红线**：`/admin` 管理后台严禁恢复任何“应用中心、表单设计器、流程设计器、模型设计器、用户信息动态拓展表、SCP 低代码服务总线、流程引擎异常修复”等旧低代码残留概念；数据字典页保持**全宽无冗余内侧栏**高密度工作台。
- **AI 越权零容忍与防篡改审计红线**：
  - AI 数字助理检索实时业务上下文（`AiLiveContext`）时，服务端必须强制过滤为**当前登录用户有权查看的数据子集**（同级销售问“方明这个月签了哪些单”或“公司谁工资最高”必须被权限层拒绝或仅返回本人可见聚合口径，越权数据命中率必须为 `0`）；
  - API 密钥（如在线大模型 `apiKey`、钉钉/企微 `AppSecret`、OAuth2 `ClientSecret`、ERP 签名密钥）在数据库加密存储，前端回显一律掩码（`sk-****`），且**严禁写入任何日志表**；
  - `sys_audit_logs` 采用只追加机制（应用读写账号 `REVOKE UPDATE, DELETE`）并维护 SHA-256 前后哈希链，确保关键写操作（改权限、开关模块、改方法论、审批、交接、导出）100% 不可篡改留痕。
- **文件修改边界**：仅允许新建 `src/services/api/adminAi.api.ts`，修改 `src/pages/synergy/AiAssistantPage.tsx`、`src/components/ai/*`、`src/config/aiAgents.ts` 及 `src/pages/admin/{AdminOrgPage,AdminSystemPage,ExternalConfigPage}.tsx`、`src/mock/adminData.ts`。

#### 3. 单点开发提示词（Prompt · 可直接复制执行）
````markdown
你现在负责开发「智企协同 OA」的【M16：AI 数字助理工作台、原生系统管理后台治理与外部 ERP/财务双向网关】模块。

### 一、必读上下文文件
1. `AGENTS.md`（去低代码纯净后台、全宽数据字典、单行 FilterToolbar、安全合规准则）
2. `src/config/aiAgents.ts`、`src/pages/synergy/AiAssistantPage.tsx`、`src/components/ai/{AiAssistantWorkspace,AiAgentConfigPanel,AiRichWidgets}.tsx`
3. `src/pages/admin/AdminOrgPage.tsx`、`src/pages/admin/AdminSystemPage.tsx`、`src/pages/admin/ExternalConfigPage.tsx`
4. `docs/legacy-raw-data/03_data_dictionaries_all_103.json`、`04_organization_depts_users_roles.json`

### 二、单点开发任务
1. **前端服务层抽离与密钥掩码加固**：
   - 新建 `src/services/api/adminAi.api.ts`，封装 AI 智能体多轮问答、智能体与专属知识库 CRUD、组织部门/成员 CRUD 与密码重置、103 组数据字典键值维护、通知存储与 OAuth2 凭证管理、登录与操作审计日志查询、ERP/财务同步状态重推（兼容 `mock | remote` 双模）。
   - 确保后台配置中的 `AppSecret / API Key / ClientSecret` 保存后不回显明文；非管理员访问 `/admin/*` 统一由 `ProtectedAdminShell` 与后端管理员中间件双重拦截。
2. **Go 后端管理后台、权限感知 AI 网关与 ERP Outbox 落地（`server/`）**：
   - 编写 `migrations/016_admin_ai_erp_gateway.sql`，导入 `03_data_dictionaries_all_103.json` 全量 103 组字典与 `04_organization_depts_users_roles.json` 15 部门 20 角色种子数据；为 `sys_audit_logs` 增加防篡改哈希链字段与防修改触发器。
   - 实现 `internal/ai/gateway.go`：统一模型出口，注入经 `ApplyDataScope` 与脱敏过滤后的当前用户实时业务摘要 + 企业知识库检索片段；在线模型超时或关闭时自动平滑降级至内置确定性知识与数据卡片引擎，所有回复附带数据来源标签与直达操作按钮。
   - 实现 `internal/integration/erp_finance`：当 `FeatureGate.IsEnabled("integration.erpFinance")` 开启时，通过本地事务 Outbox 异步推送已生效销/采合同至 ERP 订单 API，并提供签名校验的财务核销/开票回执 Webhook 接口（关闭该开关时 Outbox 静置不发请求，合同在 OA 内部独立闭环）。

### 三、硬性约束
- 严禁 AI 数字助理绕过 `ApplyDataScope` 读取提问人无权访问的客户、项目、采购底价或员工薪酬数据（必须编写越权提问拦截单测）。
- 严禁明文凭据进入前端未掩码响应或 `sys_audit_logs / ai_call_ledgers`。
- `/admin` 必须保持纯粹企业原生治理形态，零低代码设计器残留。
- **远程阿里云开发与全组件复用（重点）**：全程在远程阿里云机器开发验证，**直接复用宿主机 `mop-kb-embedding.service`（`http://127.0.0.1:11434/v1/embeddings`，模型 `qwen3-embedding:0.6b`）+ `mop-lan-postgres`（`127.0.0.1:12060` `zhonganoa` 库已内置 `pgvector`）实现制度知识库向量检索**（宿主机 `Swap: 0B`，**绝对禁止另起 `ollama` / `llama-server` / 本地大模型进程防 OOM**！）；文件存储直接对齐 `mop-lan-minio`（`127.0.0.1:19000` `zhonganoa-files` 桶），ERP/财务 Outbox 异步重试消费者直接复用 `mop-lan-rabbitmq`（`127.0.0.1:5673` `/zhonganoa` vhost）。

### 四、自检与交付验证
在远程阿里云机器执行 `pnpm typecheck`、`pnpm build` 与 `go test ./internal/ai/... ./internal/domain/admin/... ./internal/integration/erp_finance/...`，验证：① 复用本机 `:11434` Embedding + `pgvector` 知识检索正常且零新增模型进程；② 普通销售向 AI 提问自身待办/商机可精准返回富组件卡片，提问同级同事私海或他人薪资被严格隔离；③ 103 组数据字典在线增补即时生效；④ 审计日志哈希链校验通过；⑤ ERP Outbox 经 RabbitMQ `/zhonganoa` 断网重试与幂等回写正常。
````

#### 4. 单点独立验收标准
- [ ] 6 大内置智能体及自定义部门智能体问答响应流畅，富组件卡片（目标仪表盘、停滞商机卡、维保资产卡、待办列表、转正核验卡）与一键跳转全部正常，越权数据泄露测试命中 `0` 次。
- [ ] 103 组数据字典、15 个部门与 20 类业务角色完整入库，在线维护、水印开关、OAuth2 凭证掩码与哈希链审计日志校验全部通过。
- [ ] ERP/财务 Outbox 推送与回执 Webhook 具备签名校验、失败退避重试与幂等保护；关闭 `integration.erpFinance` 时零外部出网调用且合同内部正常完结。

---

## 五、 分模块单点开发标准执行 SOP 与总回归验收矩阵

### 5.1 四批次并行推进排期路线（支持多工程师 / 多智能体并发）

得益于严格的模块边界白名单与统一 `src/services/api/<module>.api.ts` 契约，除 **`M01` 底座必须最先合入**外，其余 15 个模块可按 **4 个研发波次（Waves）** 高效并行开发，互不踩踏文件：

| 研发波次 | 包含模块点（同波次内文件零重叠，可 100% 并行开发） | 波次里程碑目标 |
| :---: | :--- | :--- |
| **Wave 0（先行地基）** | **`M01`**（应用外壳、四版本套餐、四层 `RowScope` 与个人 `Override` 鉴权底座） | 跑通 Go 工程骨架、JWT 鉴权、4 套餐开关与四层数据隔离中间件单测 |
| **Wave 1（协同与主数据并行）** | **`M02`**（门户与4角色看板） ∥ **`M03`**（31天日报热力矩阵） ∥ **`M04`**（流程审批引擎与回写总线） ∥ **`M05`**（客户总库与360°） ∥ **`M06`**（资产聚合台账与渠道主数据） | 完成日常办公流转、33 条审批流引擎及客户/资产/渠道三大核心主数据闭环 |
| **Wave 2（打单业财交付并行）** | **`M07`**（线索与三栏项目看板） → **`M08`**（C631S方法论与三环分析） → **`M09`**（价格审批损益舱） → **`M10`**（制式合同与业财核销） ∥ **`M11`**（PMP与KCP交付） ∥ **`M12`**（400/企微截图/MSP工单） | 打通从线索→立项七步法→毛利过审→制式合同签章→出入库核销→PMP交付→400/MSP售后的核心主干 |
| **Wave 3（经营BI与AI赋能并行）** | **`M13`**（续费与20家原厂矩阵） ∥ **`M14`**（目标倒推/三级BI/KPI行为取数/大屏） ∥ **`M15`**（轻量人事7视图与五大跨系统AI） ∥ **`M16`**（AI数字助理/管理后台/ERP网关） | 完成存量续费、老板目标倒推与自动 KPI 考核、业财人服 AI 护城河及 ERP/财务生产级集成 |

### 5.2 远程阿里云实机单模块点（One-Point）标准 5 步开发作业流

每次启动任意单模块 `Mxx` 开发时，严格在**远程阿里云机器**按以下 5 步闭环，不跳步、不跨模块越界、不新建重复中间件：

1. **Step 1 · 远端会话初始化与环境复用核验**：从本地未入库的 `远程.txt` 读取凭据连接远程阿里云服务器，加载既有工具链 `export PATH=/opt/mssp-dev/tools/go/bin:/opt/mssp-dev/tools/bin:$PATH`，切出模块分支（如 `feat/m05-customer-360`），仅阅读 [`AGENTS.md`](../AGENTS.md)（含第 8 条远程复用红线）与该模块提示词指定的必读文件，确认 `mop-lan-{postgres,redis,minio,rabbitmq}` 及 `zhonganoa-web-10005` 状态健康（严禁重启或改动其他容器）。
2. **Step 2 · 在既有 Postgres/中间件隔离空间落地后端服务**：在 `mop-lan-postgres`（`127.0.0.1:12060`）的独立库 **`zhonganoa`** 执行 `migrations/0XX_*.sql`，在 `/opt/zhonganoa-server` 实现 Go `Handler -> Service -> Repository`（统一复用 Redis `127.0.0.1:12070` `zhonganoa:` 前缀、MinIO `127.0.0.1:19000` `zhonganoa-files` 桶、RabbitMQ `127.0.0.1:5673` `/zhonganoa` vhost、本地 Embedding `127.0.0.1:11434`），强制挂载 `M01` 的 `ApplyDataScope`、`HasActionPermission` 与 `FeatureGate.IsEnabled` 旁路判断并跑通 `go test`。
3. **Step 3 · 抽离前端双模 API Service**：在 `src/services/api/<module>.api.ts` 实现 `mock | remote` 双模接口适配，将对应页面或 Store Action 切换至该 API Service，严格限制修改文件在本模块白名单内。
4. **Step 4 · 远端编译、备份与热更新发布**：在远程阿里云机器核查 `C-GLOBAL-01`（零顶部 `<h1>` 横幅、单行 `FilterToolbar`、商务蓝铂、`VendorLogo`、`tabular-nums`）与 `C-GLOBAL-02`（零工程师腔），执行 `pnpm typecheck && pnpm build` 与 `go test ./...` 直至 **0 Error**；先将现网 `/opt/zhonganoa-web/dist` 备份为 `dist_backup_YYYYMMDD_HHMMSS`，再同步新 `dist` 并平滑重启 `zhonganoa-api.service`（`18050`）。
5. **Step 5 · `:10005` 实机双模与四套餐不断链验收合入**：通过 `zhonganoa-web-10005`（`:10005`）实测本模块接口读写，在 `/admin/system/portal-auth` 切换 `basic / elite / pro / enterprise` 验证本模块开启/关闭时均无死链与报错，并确认同机 `mop-lan-*` / `mssp-live-*` 零受影响后合并主干。

### 5.3 四套商业版本（「1 全 + 3 精简版」）全链路不断链总验收矩阵

> **终极交付门禁**：全部 `M01 ~ M16` 合入后，必须在以下 4 套套餐配置下逐一走通端到端业务流，任何一套出现 `404`、控制台报错、空死链页签或流程卡死均不允许发版：

| 核心验收链路 | `basic` 基础版（5 项开启） | `elite` 精英版（10 项开启） | `pro` 专业版（21 项开启） | `enterprise` 旗舰完整版（27 项开启，借测默认关） |
| :--- | :--- | :--- | :--- | :--- |
| **导航与 `⌘K` 搜索纯净度** | 仅显协同(门户/日报)、客户档案、销售(线索/项目) | 增显流程中心、4角色看板、报销、销售合同、目标倒推 | 增显客户分层/渠道/资产、铁三角、采购/财务、PMP/400、续费/原厂矩阵、BI、基础人事 `hr.core` | 增显 KPI 组装器、人才测评九宫格 `hr.talent`、ERP/财务、MSP 与企微截图智能建单 |
| **立项 → 七步推进 → `100% 合同签约`** | **自动旁路价格审批与合同派单**，完成必填检查点直接赢单计入个人与门户实绩 | 低毛利单须过《价格审批》，签约自动生成《销售合同》（无采购/交付强依赖） | 合同生效后自动衔接采购出入库（SN 落资产表）并自动派发《PMP 项目交付单》 | 同专业版，且合同终审自动经 Outbox 推送内部 **ERP 订单系统与财务系统** |
| **跨系统「业财人服」AI 入口表现** | 全站静默隐藏全部人事推荐条，手工选人丝滑无残影 | 全站静默隐藏全部人事推荐条，手工选人丝滑无残影 | 自动激活铁三角配阵推荐、原厂保级持证诊断、PMP 负荷均衡派工、离职客户零流失接棒 | 完整激活上述 4 项 + OA 突出贡献自动发现、证据链绩效校准、九宫格导师 IDP 与组织人效 ROI 驾驶舱 |
| **四层权限与安全红线** | 同级严格互不可见、个人按钮 `Override` 生效、手机号/底价脱敏生效 | 同左，且审批越权拦截 `403`、并发双击审批幂等 | 同左，且售前/交付严格按 `BUSINESS_RELATED` 关联可见、薪酬隐私 `403` 强隔离 | 同左，且 AI 助理问答严格受 `ApplyDataScope` 约束、审计日志哈希链防篡改校验 100% 通过 |
