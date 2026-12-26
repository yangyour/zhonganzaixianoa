# 智企协同 OA · 手机版与平板版全面适配总规范（9.8+ 商业旗舰标准）

> **文档状态**：正式生效（供 S01 ~ S10 十个并行精修会话共同遵循）  
> **设计底线**：严格继承根目录 [`AGENTS.md`](../AGENTS.md) 全部视觉、交互与文案铁律——**UI 不好看就是 Bug，动画不优美、体验不自然就是 Bug**。  
> **交付目标**：全系统每一个业务页面、子视图、抽屉、弹窗与大屏，在 **手机版（Mobile）**、**平板竖/横版（Tablet）** 与 **桌面版（Desktop 零退化）** 下均必须达到 **≥ 9.8 / 10 分（百分制 ≥ 98 分）** 的商业旗舰级水准。

---

## 一、 目标视口矩阵与统一断点契约

全站统一使用 Tailwind 标准断点与预置 Hook [`src/hooks/useViewport.ts`](../src/hooks/useViewport.ts)（**只读共享契约，所有会话可直接导入使用，严禁修改其导出签名**）：

| 端型分级 | 宽度区间 | Tailwind 前缀 | `useViewport()` 标记 | 强制实测基准视口 |
| :--- | :--- | :--- | :--- | :--- |
| **手机端（Mobile）** | `< 768px` | 默认（无前缀） | `isMobile = true`、`isCompact = true` | `390 × 844`（主检）+ `375 × 812`（小屏极限检） |
| **平板竖屏（Tablet Portrait）** | `768px – 1023px` | `md:` | `isTablet = true`、`isCompact = true` | `768 × 1024`（iPad 竖屏） |
| **平板横屏（Tablet Landscape）** | `1024px – 1279px` | `lg:` | `isDesktop = true`（紧凑桌面/大平板横屏） | `1024 × 768`（iPad 横屏） |
| **桌面端（Desktop）** | `>= 1280px` | `xl:` / `2xl:` | `isDesktop = true` | `1440 × 900`（桌面零退化回归基线） |

---

## 二、 9.8+ 商业旗舰级多端设计铁律（六大核心模式）

### 1. 严守 `AGENTS.md` 商务蓝铂体系与零冗余文案
- **色板锁定**：冷铂壳 `#F3F6FA`、淡青灰画布 `#F7F9FC`、单层纯白浮卡 `#FFFFFF`、冷灰边框 `#E2E8F0`/`#DDE5F0`、商务钴蓝主色 `#2356D8`（悬停 `#1B44B0`、浅蓝底 `#EEF3FF`、浅蓝框 `#C7D8FE`）与克制语义色（森绿 `#0F8A5F`、琥珀 `#D97706`、绯红 `#DC2626`、青蓝 `#0E7490`、深靛 `#4338CA`）。
- **零重复标题条与废话副标题**：手机/平板端同样**严禁**在业务内容区顶部添加大号 `<h1>` 标题横幅或解释性副标题；当前页面上下文已由移动顶栏自动承接。
- **零卡片套卡片**：手机端卡片坚持「单层白卡 + `#EDF2F7` 极细分割线 + 精准留白」，严禁在窄屏里套两三层圆角边框盒子造成视觉窒息。
- **官方矢量与数字排版**：所有原厂品牌统一走 `VendorLogo`；所有状态与徽章统一走 `StatusBadge` / `VisualBadges`；全站金额、比率、编号、日期强制 `tabular-nums`。

### 2. 导航外壳与视口高度（由 S01 统一提供）
- **动态视口高度**：外层容器统一使用 `h-[100dvh]`（兼容回退 `h-screen`），彻底消除 iOS/Android 浏览器地址栏伸缩导致的底部遮挡。
- **安全区适配**：顶栏与底部导航、抽屉底栏、弹窗底栏完整兼容 `env(safe-area-inset-top)` 与 `env(safe-area-inset-bottom)`。
- **手机端（`<768px`）**：
  - 顶部精简 48px 上下文栏：左侧「菜单抽屉触发键（打开当前模块二/三级菜单）」+ 当前页面标题微标；右侧「搜索（⌘K）」「消息角标」「个人头像」。
  - 底部固定毛玻璃 5 槽导航栏（核心高频域直达 + 末槽「全部模块」上滑宫格抽屉），主内容区底部自动预留安全内边距避免被底栏遮挡。
- **平板端（`768px – 1023px`）**：
  - 顶栏保留核心域与「更多」溢出菜单；左侧栏默认收起为 `58px` 精致图标轨（或可滑出抽屉），为业务内容区保留 ≥ `700px` 宽裕操作空间。

### 3. 指标带（`MetricBand`）与 KPI 卡片
- **手机端严禁 4–5 张大卡单列竖排霸占超过一整屏**！
- 标准 2/3/4/5 列 `MetricBand` 在 `<640px` 下默认 **紧凑 2 列（`grid-cols-2`）**；若为奇数张（如 3 张或 5 张），首张核心指标或末张合计指标可按业务主次占满双列（`col-span-2 sm:col-span-1`）保持视觉矩形完整。
- 手机端主数值字号自适应（`text-[19px] sm:text-[22px] xl:text-[25px]`），加 `min-w-0` 防超长金额撑破网格；进度条、趋势徽标紧凑对齐不换行溢出。

### 4. 工具条（`FilterToolbar`）与筛选收敛
- **禁止在手机端堆出 4~5 行筛选高墙**！
- **手机端黄金双行法则**：
  - **第一行（高频直达）**：搜索框（`flex-1 min-w-0`）+ 主操作按钮（如 `+ 新建`，紧凑文案不折行）+「筛选」按钮（若存在高级筛选器，带已激活筛选数钴蓝角标，点击平滑展开筛选区或弹出底部筛选抽屉）。
  - **第二行（状态切分）**：`SegmentedTabs` / `FilterPillGroup` 采用 `flex-nowrap overflow-x-auto no-scrollbar -mx-1 px-1` 单行流畅横滑，确保切换状态单指即达、不折行挤爆高度。
- **平板端（`md:`）**：自适应单行或紧凑双行，所有控件高度统一、对齐严谨。

### 5. 宽表格 → 手机端「精工商业卡片流」+ 平板端「优先级列分层」
- **硬性红线**：凡列数 `>= 5` 的数据表格，在 `<768px` 手机端**严禁**直接渲染原始桌面 `<table>`（既不能挤压成竖排麻花字，也不能只套一个生硬 `overflow-x-auto` 敷衍了事）。
- **手机端（`md:hidden`）精工商业卡片流规范**：
  - 每条记录渲染为结构清晰的单层纯白卡片（或分组分割列表项），点击整卡直接进入详情抽屉：
    - **顶行**：主标题（客户名/项目名/单据名，`line-clamp-1` 或 `line-clamp-2` 清晰可读）+ `VendorLogo`（如有）+ 右侧 `StatusBadge` / 关键状态标签；下方紧贴单据编号 `CodeChip` 或 1 句核心摘要。
    - **中区（2~3 格核心数据微条）**：横向等分 2 或 3 格浅铂底（`bg-[#F8FAFC] rounded-lg px-2.5 py-1.5`），清晰展示最高优先级的金额/进度/日期/毛利率（强制 `tabular-nums`）。
    - **底行**：左侧责任人 `AvatarChip` + 关键日期/标签；右侧最多 1–2 个高频 `ActionPill`（触控高度 ≥ `34px`，热区不误触）。
  - 底部保留移动端友好分页器（精简「上一页 / 当前页码 / 下一页」+ 总条数汇总）。
- **平板端（`hidden md:block`）优先级列分层规范**：
  - `md`（768px–1023px）保留精炼表格体验，通过 `hidden lg:table-cell` / `hidden xl:table-cell` 隐藏低优先级辅助列，并将极宽表包裹在带柔和右缘滚动阴影提示的 `overflow-x-auto` 容器内，保证关键列绝不挤断。
- **桌面端（`>= 1024px / 1280px`）**：保持原有完整列与高密度商业扫视体验，零退化。

### 6. 复杂业务视图专项适配（看板 / 矩阵 / 图表 / 抽屉 / 弹窗 / 大屏）
- **多栏看板（如销售必签/可控/参与三栏、续费 30/60/90 天三栏、PMP 流程卡）**：
  - 手机端：顶部使用带数量角标的 `SegmentedTabs` 切换当前聚焦栏（单栏全宽流 + 平滑过渡动效），彻底消灭窄屏三栏挤压。
  - 平板竖屏：2 栏自适应或横向 `snap-x` 对齐轨道；平板横屏与桌面端恢复完整三栏。
- **高密度矩阵（31 天日报热力矩阵、组织绩效矩阵、2×10 原厂矩阵、九宫格盘点、权限矩阵）**：
  - 手机端必须做到「**可读、可点、可滑、不爆宽**」：
    - 数据矩阵：冻结左侧名称列（`sticky left-0 z-10 bg-white shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)]`）+ 横向惯性滚动 + 提供「按周/按分组快速切换」或「精简摘要卡切换」。
    - 2×10 原厂矩阵 / 九宫格：手机端改为 2 列精美品牌卡或单格聚焦下钻视图，支持点击直接查看详情。
- **ECharts / SVG 数据图表**：
  - 容器高度响应式（手机 `210px–250px`，平板 `250px–300px`，桌面保持原值），内置 `ResizeObserver` 即时重绘。
  - 强制开启 `tooltip: { confine: true }`，避免浮层溢出屏幕右侧被截断。
  - 手机端自动精简 `grid` 边距、调整 `xAxis.axisLabel`（防文字撞车重叠）、图例切换至底部紧凑横排或可翻页（`type: 'scroll'`）。
- **侧滑抽屉（`Drawer`）与模态弹窗（`Modal`）**：
  - 手机端抽屉自动全宽（`w-full max-w-none`），顶部与底栏精炼 `px-4 py-3`，隐藏冗余「全屏」按钮（已是全屏），底部操作栏支持 `flex-wrap` 与安全区留白；抽屉内多页签栏采用单行无滚动条横滑（`overflow-x-auto no-scrollbar`）。
  - 手机端弹窗优先呈现底部 Sheet 形态（`items-end sm:items-center`、`rounded-t-2xl sm:rounded-2xl`、`max-h-[92dvh]`），表单自动降为单列（`grid-cols-1 md:grid-cols-2`），输入框字号舒适防误触。
- **指挥大屏（`/screen/command`）**：
  - 手机/平板端同样打造 9.8+ 级「掌上经营指挥舱」：顶栏紧凑可切三场景与周期、KPI 2 列数字矩阵、图表纵向有序编排、支持点击聚焦缩放与下钻抽屉、绝不出现缩放成蚂蚁字的硬压缩大屏。

---

## 三、 9.8+ 量化验收评分表（每页强制逐项打分）

每个会话在提交前，必须对自己负责的**每一个页面/子视图**在真实无头浏览器（Chromium/Playwright）的 4 个视口（`390×844`、`768×1024`、`1024×768`、`1440×900`）下实测并逐项打分（每项满分 10 分，总分 100 分，折合 10 分制）：

| 编号 | 评审维度 | 满分 | 扣分一票红线（触发任一条直接 < 9.5 分，必须返工） |
| :---: | :--- | :---: | :--- |
| 1 | **零横向溢出与零裁切** | 10 | 任意视口 `scrollWidth > innerWidth + 1`；任意按钮/标签/数字被裁切或重叠 |
| 2 | **首屏信息密度与效率** | 10 | 手机首屏被 4+ 行筛选栏或单列长指标墙占满，看不到核心业务数据；出现重复 `<h1>` 或废话副标题 |
| 3 | **视觉体系与留白呼吸感** | 10 | 偏离商务蓝铂色阶；卡片多层嵌套；数字未用 `tabular-nums`；原厂未用 `VendorLogo` |
| 4 | **触控热区与手势自然度** | 10 | 手机端核心按钮/操作项 `< 36px` 难点击；相邻按钮挤贴误触；安全区遮挡 |
| 5 | **表格移动卡片化 / 平板列分层** | 10 | `<768px` 仍裸露 6+ 列桌面大表格；平板端表头折成 3 行竖字 |
| 6 | **复杂视图专项体验** | 10 | 看板/矩阵/图表/大屏在手机端挤压变碎、ECharts tooltip 被裁切或坐标轴撞字 |
| 7 | **抽屉、弹窗与表单适配** | 10 | 抽屉/弹窗超出视口宽度、底栏按钮溢出折断、双列表单在 390px 被压扁 |
| 8 | **动效连续性与交互反馈** | 10 | 面板/标签/手风琴生硬瞬切；点击无反馈；关闭/返回路径不顺手 |
| 9 | **桌面端零退化回归** | 10 | `1440×900` 下布局变松散、原有功能缺失或交互异常 |
| 10 | **工程零报错与实机验证** | 10 | 本模块 TS 编译报错、浏览器控制台出现 `console.error` / `pageerror`、未经真实浏览器多视口核验 |

> **收工门槛**：本模块负责的**所有页面**总分均须 **≥ 98 / 100（即 ≥ 9.8 / 10）** 且任意单项 **≥ 9.5 / 10**；如某页首次自检 < 9.8 分，必须继续迭代精修并复测，直至达标！

---

## 四、 10 个独立并行会话分工矩阵与防冲突铁律

### 4.1 严防多会话编辑冲突铁律（全体必守）
1. **严格文件白名单**：每个会话**仅允许修改下表分配给自己的文件**（可在自己所属子目录内新增辅助子组件，如 `src/components/<own>/...`），**绝对禁止修改白名单外的任何文件**（尤其是 `src/store/OAStoreContext.tsx`、`src/App.tsx`、`src/hooks/useViewport.ts` 以及其他会话的文件）。
2. **专属本地验证端口**：严禁占用默认 `5178` 端口；每个会话启动临时 Vite 服务做浏览器实测时，必须指定下表中的专属端口（`npx vite --host 127.0.0.1 --port <PORT> --strictPort`），并在验证结束后**立即终止自己的 Vite 进程**。
3. **无干扰类型校验**：使用 `npx tsc --noEmit` 验证类型安全；若并行期间偶现白名单外其他会话正在编辑中的瞬时错误，确保**本会话白名单内所有文件 0 Error** 即可。
4. **禁止擅自 Git 提交与远程发布**：所有会话均**严禁执行** `git commit`、`git reset`、`git checkout`、`git stash`，**严禁部署到阿里云 `10008` 或触碰冻结演示版 `10005`**；待 10 个模块全部完成 ≥ 9.8 分精修后，由统一总集成步骤进行全量构建联调与发版。

### 4.2 10 会话全量模块与文件白名单总表（100% 全覆盖 · 零重叠）

| 会话 | 模块名称 | 专属验证端口 | 严格独占文件白名单 |
| :---: | :--- | :---: | :--- |
| **S01** | 全局底座、导航外壳与共享 UI 套件 | `5181` | `index.html`, `src/index.css`, `src/pages/LoginPage.tsx`, `src/pages/GenericModulePage.tsx`, `src/components/layout/*`, `src/components/ui/StripeKit.tsx`, `src/components/ui/TableKit.tsx`, `src/components/ui/AntdThemeProvider.tsx`, `src/components/common/*`, `src/components/data/SmartDataPage.tsx` |
| **S02** | 协同办公与 AI 数字助理 | `5182` | `src/pages/synergy/*`, `src/components/ai/*`, `src/components/ui/TeamReportMatrix.tsx` |
| **S03** | 流程中心与审批流引擎 | `5183` | `src/pages/workflow/*`, `src/components/workflow/*` |
| **S04** | 客户档案、渠道体系与资产台账 | `5184` | `src/pages/crm/CustomerArchivePage.tsx`, `src/pages/crm/CustomerOperationPage.tsx`, `src/pages/crm/CustomerAssetLedgerPage.tsx`, `src/pages/channel/*`, `src/components/crm/Customer360Drawer.tsx`, `src/components/forms/CustomerFormDrawer.tsx`, `src/components/ui/AssetWarrantyLedger.tsx` |
| **S05** | 销售管理、C631S 方法论与商机总览 | `5185` | `src/pages/crm/SalesLeadsPage.tsx`, `src/pages/crm/SalesProjectBoardPage.tsx`, `src/pages/crm/SalesAnalyticsPages.tsx`, `src/pages/crm/OverviewHubPage.tsx`, `src/components/crm/ProjectLifecycleDrawer.tsx`, `src/components/crm/ProjectAnalysisView.tsx`, `src/components/crm/MethodologyConfigPanel.tsx`, `src/components/crm/PriceVoucher.tsx`, `src/components/crm/QuoteTerms.tsx`, `src/components/forms/ProjectFormDrawer.tsx` |
| **S06** | 商务管理、合同履约与制式签章 | `5186` | `src/pages/commerce/*`, `src/components/commerce/*` |
| **S07** | 交付服务（PMP/400/MSP）与经营管理（续费/原厂） | `5187` | `src/pages/consign/*`, `src/pages/operation/*`, `src/pages/analytics/DeliveryServiceAnalyticsPage.tsx` |
| **S08** | 目标分析、BI 透视、KPI 与深空指挥大屏 | `5188` | `src/pages/analytics/SalesTargetBoardPage.tsx`, `src/pages/analytics/KaClientTargetPage.tsx`, `src/pages/analytics/TargetRatioPage.tsx`, `src/pages/analytics/RealtimeProgressReportPage.tsx`, `src/pages/analytics/BusinessAnalyticsPage.tsx`, `src/pages/analytics/KpiManagePage.tsx`, `src/pages/screen/*`, `src/components/ui/BenchmarkRankChart.tsx`, `src/components/ui/OrgPerformanceMatrix.tsx`, `src/components/ui/DataVizKit.tsx` |
| **S09** | 人事人才全模块与员工 360° | `5189` | `src/pages/hr/*`, `src/components/hr/*`, `src/components/ui/DecisionTreeOrgChart.tsx` |
| **S10** | 系统管理后台（`/admin/*` 全 7 域） | `5190` | `src/pages/admin/*`, `src/components/admin/*`, `src/components/ui/PermissionMatrixStudio.tsx`, `src/components/ui/OrgEnterprisePickers.tsx`, `src/components/ui/OverlayFormKit.tsx` |
