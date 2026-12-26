-- 019 | 管理后台菜单、角色授权、岗位与运行参数
CREATE TABLE IF NOT EXISTS sys_menus (
    id text PRIMARY KEY,
    parent_id text REFERENCES sys_menus(id) ON DELETE RESTRICT,
    menu_key text NOT NULL UNIQUE,
    menu_type text NOT NULL CHECK (menu_type IN ('M', 'C', 'F')),
    title text NOT NULL,
    path text NOT NULL DEFAULT '',
    component text NOT NULL DEFAULT '',
    icon text NOT NULL DEFAULT '',
    perms text NOT NULL DEFAULT '',
    feature_key text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0,
    visible boolean NOT NULL DEFAULT true,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    is_system boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (parent_id <> id)
);
CREATE INDEX IF NOT EXISTS sys_menus_parent_sort_idx ON sys_menus(parent_id, sort_order);

CREATE TABLE IF NOT EXISTS sys_role_menus (
    role_id text NOT NULL REFERENCES sys_roles(id) ON DELETE CASCADE,
    menu_id text NOT NULL REFERENCES sys_menus(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, menu_id)
);
CREATE INDEX IF NOT EXISTS sys_role_menus_menu_idx ON sys_role_menus(menu_id);

CREATE TABLE IF NOT EXISTS sys_posts (
    id text PRIMARY KEY,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    category text NOT NULL,
    level_band text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    remark text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sys_configs (
    id text PRIMARY KEY,
    config_key text NOT NULL UNIQUE,
    config_name text NOT NULL,
    config_group text NOT NULL,
    config_value text NOT NULL,
    value_type text NOT NULL DEFAULT 'string' CHECK (value_type IN ('string', 'number', 'boolean', 'json')),
    is_builtin boolean NOT NULL DEFAULT false,
    remark text NOT NULL DEFAULT '',
    updated_by text NOT NULL DEFAULT 'system',
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 迁移先于 org.SeedFromLegacyJSON。仅空库预置完整的 20 个归档角色，避免只插入
-- 002 的七个权限主体导致组织模块跳过其余角色。保留旧库角色的 ID、编码和数据范围。
WITH archive(id, code, name, data_scope, sort_order) AS (
    VALUES
        ('role:admin', 'SYS260311113151789', '总经理', 'ALL', 1),
        ('SYS260311113944039', 'SYS260311113944039', '出纳职员', 'SELF_ONLY', 2),
        ('SYS251229094036366', 'SYS251229094036366', '技术开发', 'SELF_ONLY', 3),
        ('role:sales', 'SYS251229094245263', '销售职员', 'SELF_ONLY', 4),
        ('role:delivery', 'SYS251229094309375', '售后职员', 'SELF_ONLY', 5),
        ('role:presales', 'SYS251229094329422', '售前职员', 'BUSINESS_RELATED', 6),
        ('role:business-finance', 'SYS251229094341309', '商务职员', 'SELF_ONLY', 7),
        ('role:finance', 'SYS251229094351813', '财务职员', 'SELF_ONLY', 8),
        ('SYS251229094405243', 'SYS251229094405243', '采购职员', 'SELF_ONLY', 9),
        ('SYS251229094535017', 'SYS251229094535017', '销售组长', 'DEPT_AND_SUB', 10),
        ('SYS251229094557197', 'SYS251229094557197', '销售经理', 'DEPT_AND_SUB', 11),
        ('role:director', 'SYS251229094609408', '销售总监', 'DEPT_AND_SUB', 12),
        ('SYS251229094630307', 'SYS251229094630307', '售前组长', 'DEPT_AND_SUB', 13),
        ('SYS251229094645828', 'SYS251229094645828', '售前经理', 'DEPT_AND_SUB', 14),
        ('SYS251229094708954', 'SYS251229094708954', '售后组长', 'DEPT_AND_SUB', 15),
        ('SYS251229094723585', 'SYS251229094723585', '售后经理', 'DEPT_AND_SUB', 16),
        ('SYS251229094735785', 'SYS251229094735785', '续费专员', 'SELF_ONLY', 17),
        ('SYS251229094802332', 'SYS251229094802332', '商务经理', 'DEPT_AND_SUB', 18),
        ('SYS251229094838133', 'SYS251229094838133', '财务组长', 'DEPT_AND_SUB', 19),
        ('SYS251229094846850', 'SYS251229094846850', '财务经理', 'DEPT_AND_SUB', 20)
)
INSERT INTO sys_roles (id, code, name, group_name, data_scope, sort_order)
SELECT id, code, name, '龙讯智算', data_scope, sort_order
FROM archive
WHERE NOT EXISTS (SELECT 1 FROM sys_roles)
ON CONFLICT DO NOTHING;

-- 一级目录使用 APP_MODULES.id。二级页面使用导航叶节点的原始 key，保留大小写。
WITH directories(menu_key, title, icon, feature_key, sort_order) AS (
    VALUES
        ('synergy', '协同办公', 'LayoutDashboard', 'synergy.portal', 10),
        ('workflow-center', '流程中心', 'GitPullRequestArrow', 'sales.priceApproval', 20),
        ('basics', '客户档案', 'Database', 'basics.customer', 30),
        ('sales', '销售管理', 'TrendingUp', 'sales.projects', 40),
        ('commerce', '商务管理', 'BriefcaseBusiness', 'commerce.salesContract', 50),
        ('consign', '交付服务', 'PackageCheck', 'consign.pmpDelivery', 60),
        ('operation', '经营管理', 'RefreshCw', 'operation.renewal', 70),
        ('analysis', '目标分析', 'BarChart3', '', 80),
        ('hr', '人事人才', 'Users', '', 90),
        ('admin', '管理后台', 'Settings', '', 100)
)
INSERT INTO sys_menus (id, menu_key, menu_type, title, icon, feature_key, sort_order, is_system)
SELECT 'menu:' || menu_key, menu_key, 'M', title, icon, feature_key, sort_order, true
FROM directories
ON CONFLICT DO NOTHING;

-- 将侧栏分组的套餐开关下放到页面。渠道和借测保留路由，但不展示、不授权。
WITH pages(directory, menu_key, title, path, component, icon, feature_key, sort_order) AS (
    VALUES
        ('synergy', 'enterprisePortal', '企业门户', '/application/synergy/enterprisePortal',
         'pages/synergy/EnterprisePortalPage', 'Home', 'synergy.portal', 10),
        ('synergy', 'aiAssistant', 'AI 数字助理', '/application/synergy/aiAssistant',
         'pages/synergy/AiAssistantPage', 'Bot', 'synergy.portal', 20),
        ('synergy', 'workReportDashboard', '工作日报总览', '/application/synergy/workReportDashboard',
         'pages/synergy/WorkReportDashboardPage', 'CalendarDays', 'synergy.dailyReport', 30),
        ('synergy', 'salesPersonalPortal', '销售个人看板', '/application/synergy/salesPersonalPortal',
         'pages/synergy/RoleDashboardPage', 'TrendingUp', 'synergy.roleDashboards', 40),
        ('synergy', 'preSalesPersonalPortal', '售前个人看板', '/application/synergy/preSalesPersonalPortal',
         'pages/synergy/RoleDashboardPage', 'Compass', 'synergy.roleDashboards', 50),
        ('synergy', 'afterSalesPersonalPortal', '售后个人看板', '/application/synergy/afterSalesPersonalPortal',
         'pages/synergy/RoleDashboardPage', 'Headphones', 'synergy.roleDashboards', 60),
        ('synergy', 'businessPersonalBoard', '商务个人看板', '/application/synergy/businessPersonalBoard',
         'pages/synergy/RoleDashboardPage', 'Briefcase', 'synergy.roleDashboards', 70),
        ('synergy', 'lx_expense_account', '费用报销', '/application/synergy/application-list/lx_expense_account',
         'pages/GenericModulePage', 'Receipt', 'synergy.expense', 80),
        ('synergy', 'lx_info_release', '公告与知识库', '/application/synergy/application-list/lx_info_release',
         'pages/GenericModulePage', 'Megaphone', 'synergy.expense', 90),
        ('synergy', 'lx_business_cultivate', '业务培训', '/application/synergy/application-list/lx_business_cultivate',
         'pages/GenericModulePage', 'GraduationCap', 'synergy.expense', 100),

        ('workflow-center', 'wf-todo', '我的待办', '/workflow-center/my-unfinished-workitem',
         'pages/workflow/WorkflowCenterPage', 'Inbox', 'sales.priceApproval', 10),
        ('workflow-center', 'wf-unread', '我的待阅', '/workflow-center/my-unread-workitem',
         'pages/workflow/WorkflowCenterPage', 'Mail', 'sales.priceApproval', 20),
        ('workflow-center', 'wf-finished', '我的已办', '/workflow-center/my-finished-workitem',
         'pages/workflow/WorkflowCenterPage', 'CheckCircle2', 'sales.priceApproval', 30),
        ('workflow-center', 'wf-read', '我的已阅', '/workflow-center/my-read-workitem',
         'pages/workflow/WorkflowCenterPage', 'MailCheck', 'sales.priceApproval', 40),
        ('workflow-center', 'wf-mine', '我的流程', '/workflow-center/my-workflow',
         'pages/workflow/WorkflowCenterPage', 'GitBranch', 'sales.priceApproval', 50),
        ('workflow-center', 'wf-start', '发起流程', '/workflow-center/start-workflow',
         'pages/workflow/StartWorkflowPage', 'Send', 'sales.priceApproval', 60),
        ('workflow-center', 'wf-delegation', '流程委托', '/workflow-center/delegation-workflow',
         'pages/workflow/WorkflowCenterPage', 'UserCheck', 'sales.priceApproval', 70),
        ('workflow-center', 'wf-instance', '流程实例查询', '/workflow-center/query-instance',
         'pages/workflow/WorkflowCenterPage', 'FileSearch', 'sales.priceApproval', 80),
        ('workflow-center', 'wf-task-query', '任务查询', '/workflow-center/query-participant-workItem',
         'pages/workflow/WorkflowCenterPage', 'ListChecks', 'sales.priceApproval', 90),

        ('basics', 'CustomerOperationManage', '客户运营与 360°', '/application/basics/CustomerOperationManage',
         'pages/crm/CustomerOperationPage', 'UsersRound', 'basics.customerOp', 10),
        ('basics', 'clientArchive', '客户档案', '/application/basics/clientArchive',
         'pages/crm/CustomerArchivePage', 'Building2', 'basics.customer', 20),
        ('basics', 'channelManage', '渠道档案', '/application/basics/channelManage',
         'pages/channel/ChannelManagePage', 'HeartHandshake', 'basics.channel', 30),
        ('basics', 'lx_client_property', '客户资产台账', '/application/basics/application-list/lx_client_property',
         'pages/GenericModulePage', 'HardDrive', 'basics.asset', 40),
        ('basics', 'lx_supplier_info', '供应商档案', '/application/basics/application-list/lx_supplier_info',
         'pages/GenericModulePage', 'Truck', 'commerce.purchase', 50),
        ('basics', 'lx_product_info', '产品库档案', '/application/basics/application-list/lx_product_info',
         'pages/GenericModulePage', 'Package', 'basics.customer', 60),

        ('sales', 'projectManage', '项目管理', '/application/sales/projectManage',
         'pages/crm/SalesProjectBoardPage', 'FolderKanban', 'sales.projects', 10),
        ('sales', 'projectClueManage', '线索管理', '/application/sales/projectClueManage',
         'pages/crm/SalesLeadsPage', 'Flame', 'sales.leads', 20),
        ('sales', 'priceApprovalAnalysis', '价格审批', '/application/sales/priceApprovalAnalysis',
         'pages/crm/OverviewHubPage', 'BadgePercent', 'sales.priceApproval', 30),
        ('sales', 'projectTargetStep', '阶段与目标进度', '/application/sales/projectTargetStep',
         'pages/crm/SalesAnalyticsPages', 'Milestone', 'sales.projects', 40),
        ('sales', 'productDistributionWarn', '产品分布与预警', '/application/sales/productDistributionWarn',
         'pages/crm/SalesAnalyticsPages', 'AlertTriangle', 'sales.projects', 50),

        ('commerce', 'contractsOverview', '销售合同', '/application/commerce/contractsOverview',
         'pages/commerce/SalesContractBoardPage', 'FileBarChart2', 'commerce.salesContract', 10),
        ('commerce', 'purchaseContractsOverview', '采购合同', '/application/commerce/purchaseContractsOverview',
         'pages/commerce/PurchaseContractBoardPage', 'ShoppingBag', 'commerce.purchase', 20),
        ('commerce', 'loanContractsOverview', '销售借测', '/application/commerce/loanContractsOverview',
         'pages/crm/OverviewHubPage', 'ArrowLeftRight', 'commerce.loan', 30),
        ('commerce', 'lx_receipt_list', '收付款流水', '/application/commerce/application-list/lx_receipt_list',
         'pages/GenericModulePage', 'ArrowUpDown', 'commerce.finance', 40),
        ('commerce', 'lx_receipt_check_list', '收款核销', '/application/commerce/application-list/lx_receipt_check_list',
         'pages/GenericModulePage', 'Wallet', 'commerce.finance', 50),
        ('commerce', 'lx_pay_orders', '付款核销', '/application/commerce/application-list/lx_pay_orders',
         'pages/GenericModulePage', 'CreditCard', 'commerce.finance', 60),
        ('commerce', 'lx_invoice_list', '开票管理', '/application/commerce/application-list/lx_invoice_list',
         'pages/GenericModulePage', 'FileCheck2', 'commerce.finance', 70),

        ('consign', 'projectDeliveryOverview', '项目交付', '/application/consign/projectDeliveryOverview',
         'pages/consign/PmpDeliveryBoardPage', 'Rocket', 'consign.pmpDelivery', 10),
        ('consign', 'projectTestOverview', '项目测试', '/application/consign/projectTestOverview',
         'pages/consign/PmpDeliveryBoardPage', 'FlaskConical', 'consign.pmpDelivery', 20),
        ('consign', 'serviceManagementOverview', '400 与 MSP 服务', '/application/consign/serviceManagementOverview',
         'pages/consign/ServiceTicketHubPage', 'LifeBuoy', 'consign.ticket400', 30),
        ('consign', 'projectServiceOverview', '交付服务分析', '/application/consign/projectServiceOverview',
         'pages/analytics/DeliveryServiceAnalyticsPage', 'Gauge', 'consign.pmpDelivery', 40),

        ('operation', 'renewProjectManage', '续费项目', '/application/operation/renewProjectManage',
         'pages/operation/RenewProjectBoardPage', 'RefreshCcw', 'operation.renewal', 10),
        ('operation', 'productManagementOperations', '产品原厂矩阵', '/application/operation/productManagementOperations',
         'pages/operation/ProductBrandOperationPage', 'Cpu', 'operation.brandMatrix', 20),
        ('operation', 'customerManageOperation', '客户经营', '/application/operation/customerManageOperation',
         'pages/crm/OverviewHubPage', 'HeartHandshake', 'operation.brandMatrix', 30),
        ('operation', 'channelOperation', '渠道经营', '/application/operation/channelOperation',
         'pages/channel/ChannelManagePage', 'GitBranch', 'basics.channel', 40),

        ('analysis', 'lx_sales_target', '销售业绩目标', '/application/target/application-list/lx_sales_target',
         'pages/GenericModulePage', 'Crosshair', 'target.management', 10),
        ('analysis', 'lx_client_target', 'KA 客户目标', '/application/target/application-list/lx_client_target',
         'pages/GenericModulePage', 'Building', 'target.management', 20),
        ('analysis', 'lx_target_ratio', '季度权重比例', '/application/target/application-list/lx_target_ratio',
         'pages/GenericModulePage', 'PieChart', 'target.management', 30),
        ('analysis', 'realtimeProgress', '实时进度报表', '/application/analysis/realtimeProgress',
         'pages/analytics/RealtimeProgressReportPage', 'Activity', 'analysis.bi', 40),
        ('analysis', 'salesBoardQuarterlyStatistics', '销售目标分析', '/application/analysis/salesBoardQuarterlyStatistics',
         'pages/analytics/BusinessAnalyticsPage', 'BarChart3', 'analysis.bi', 50),
        ('analysis', 'originalTargetStatistics', '原厂目标分析', '/application/analysis/originalTargetStatistics',
         'pages/analytics/BusinessAnalyticsPage', 'Factory', 'analysis.bi', 60),
        ('analysis', 'strategicProductsStatistics', '战略目标分析', '/application/analysis/strategicProductsStatistics',
         'pages/analytics/BusinessAnalyticsPage', 'Gem', 'analysis.bi', 70),
        ('analysis', 'customerOperationPortal', '客户经营分析', '/application/analysis/customerOperationPortal',
         'pages/analytics/BusinessAnalyticsPage', 'LineChart', 'analysis.bi', 80),
        ('analysis', 'productOperation', '产品经营分析', '/application/analysis/productOperation',
         'pages/analytics/BusinessAnalyticsPage', 'AreaChart', 'analysis.bi', 90),
        ('analysis', 'channelAnalytics', '渠道经营分析', '/application/analysis/channelAnalytics',
         'pages/channel/ChannelAnalyticsPage', 'PieChart', 'basics.channel', 100),
        ('analysis', 'lx_performance_protocol', '绩效考核与取数', '/application/kpi/application-list/lx_performance_protocol',
         'pages/GenericModulePage', 'Award', 'kpi.builder', 110),
        ('analysis', 'lx_performance_model', 'KPI 指标库组装', '/application/kpi/application-list/lx_performance_model',
         'pages/GenericModulePage', 'FileSpreadsheet', 'kpi.builder', 120),

        ('hr', 'hrEmployeeArchive', '员工全周期档案', '/application/hr/employeeArchive',
         'pages/hr/HrCoreOperationsPages', 'Contact', 'hr.core', 10),
        ('hr', 'hrRecruitment', '招聘与画像选才', '/application/hr/recruitment',
         'pages/hr/HrCoreOperationsPages', 'UserPlus', 'hr.core', 20),
        ('hr', 'hrAttendance', '假勤管理', '/application/hr/attendance',
         'pages/hr/HrCoreOperationsPages', 'CalendarClock', 'hr.core', 30),
        ('hr', 'hrCompensation', '薪酬与调薪', '/application/hr/compensation',
         'pages/hr/HrCoreOperationsPages', 'Wallet', 'hr.core', 40),
        ('hr', 'hrPerformance', '绩效考核', '/application/hr/performance',
         'pages/hr/HrPerformanceAndCompetencyPages', 'Award', 'hr.talent', 50),
        ('hr', 'hrCompetency', '能力与贡献评估', '/application/hr/competency',
         'pages/hr/HrPerformanceAndCompetencyPages', 'Compass', 'hr.talent', 60),
        ('hr', 'hrTalentReview', '盘点与人才画像', '/application/hr/talentReview',
         'pages/hr/TalentReviewPortraitPage', 'Sparkles', 'hr.talent', 70),

        ('admin', 'admin-org', '组织与角色管理', '/admin/organization/orguser',
         'pages/admin/AdminOrgPage', 'Users', '', 10),
        ('admin', 'admin-post', '岗位管理', '/admin/organization/post',
         'pages/admin/AdminPostManagePage', 'Contact', '', 20),
        ('admin', 'admin-menu', '菜单管理', '/admin/system/menu-manage',
         'pages/admin/AdminMenuManagePage', 'FolderTree', '', 30),
        ('admin', 'admin-auth', '套餐开关与统一鉴权', '/admin/system/portal-auth',
         'pages/admin/AdminSystemPage', 'KeyRound', '', 40),
        ('admin', 'admin-methodology', '销售方法论与流程配置', '/admin/system/sales-methodology',
         'pages/admin/AdminSystemPage', 'Compass', '', 50),
        ('admin', 'admin-ai-agents', 'AI 智能体与知识库配置', '/admin/system/ai-agents',
         'pages/admin/AdminSystemPage', 'Bot', '', 60),
        ('admin', 'admin-dict', '数据字典管理', '/admin/system/dataDictionary',
         'pages/admin/AdminSystemPage', 'BookOpen', '', 70),
        ('admin', 'admin-connect', '通知与开放接口', '/admin/system/integration-setting',
         'pages/admin/AdminSystemPage', 'Cable', '', 80),
        ('admin', 'admin-sys', '系统设置与审计日志', '/admin/system/common-setting',
         'pages/admin/AdminSystemPage', 'SlidersHorizontal', '', 90),
        ('admin', 'admin-param-config', '参数配置', '/admin/system/param-config',
         'pages/admin/AdminConfigManagePage', 'Settings', '', 100)
)
INSERT INTO sys_menus (id, parent_id, menu_key, menu_type, title, path, component, icon,
                       feature_key, sort_order, visible, status, is_system)
SELECT 'menu:' || p.menu_key, d.id, p.menu_key, 'C', p.title, p.path, p.component, p.icon,
       p.feature_key, p.sort_order, p.feature_key NOT IN ('basics.channel', 'commerce.loan'),
       CASE WHEN p.feature_key IN ('basics.channel', 'commerce.loan') THEN 'disabled' ELSE 'active' END, true
FROM pages p
JOIN sys_menus d ON d.menu_key = p.directory AND d.menu_type = 'M' AND d.is_system
ON CONFLICT DO NOTHING;

-- 页面动作沿用 Casbin 的 resource:action。共享权限指定完整标识，其余使用页面资源名。
-- 侧栏分组仅用于继承已有的拒绝设置，不在 M → C → F 之间增加额外层级。
WITH action_types(action_key, title, shared_perm) AS (
    VALUES
        ('view', '查看', ''),
        ('edit', '新建/编辑', ''),
        ('create', '新建', ''),
        ('update', '编辑', ''),
        ('delete', '删除', ''),
        ('export', '导出', 'data:export'),
        ('download', '下载', 'data:download'),
        ('batchDelete', '批量删除', 'data:batchDelete'),
        ('phone', '客户手机明文', 'field:unmaskPhone'),
        ('amount', '底价毛利明文', 'field:unmaskAmount'),
        ('screen', '指挥大屏', 'screen:view'),
        ('chat', '发起对话', ''),
        ('publish', '发布公告', 'synergy:publish'),
        ('approve', '审批', ''),
        ('reject', '驳回', ''),
        ('transfer', '转办', ''),
        ('batchApprove', '批量审批', 'workflow:batchApprove'),
        ('read', '标为已阅', ''),
        ('withdraw', '撤回', ''),
        ('urge', '催办', ''),
        ('manage', '渠道管理', 'channel:manage'),
        ('advance', '推进阶段', ''),
        ('review', '铁三角评审', 'sales:reviewIronTriangle'),
        ('claim', '认领', ''),
        ('comment', '跟进', ''),
        ('release', '退回公海', ''),
        ('convert', '转立项', ''),
        ('submitPrice', '发起价格审批', 'sales.projects:update'),
        ('sign', '签章', ''),
        ('stockIn', '入库', ''),
        ('stockOut', '出库', ''),
        ('return', '退货', ''),
        ('verify', '核销', ''),
        ('issue', '开票', ''),
        ('assign', '指派', 'delivery:assign'),
        ('kcp', 'KCP评审', ''),
        ('accept', '验收', ''),
        ('assignTicket', '派单', 'consign.ticket400:assign'),
        ('close', '关单', ''),
        ('inspect', '巡检', ''),
        ('confirm', '确认赢单', ''),
        ('convertBrand', '发起经营动作', 'operation.brandMatrix:convert'),
        ('kpi', '目标与绩效管理', 'kpi:manage'),
        ('hire', '办理入职', ''),
        ('apply', '提交申请', ''),
        ('calculate', '薪酬核算', ''),
        ('pay', '发薪', ''),
        ('calibrate', '绩效校准', ''),
        ('assess', '能力测评', ''),
        ('access', '进入管理后台', 'admin:access'),
        ('grant', '角色授权', ''),
        ('edition', '套餐管理', 'edition:manage'),
        ('handover', '批量交接', '')
), page_rules(menu_key, sidebar_group, audiences, resource, actions) AS (
    VALUES
        ('enterprisePortal', 'syn-portals', '{all}', 'synergy.portal', '{view,screen}'),
        ('aiAssistant', 'syn-portals', '{all}', 'ai.assistant', '{view,chat}'),
        ('workReportDashboard', 'syn-portals', '{all}', 'synergy.dailyReport', '{view,edit,approve,export}'),
        ('salesPersonalPortal', 'syn-portals', '{sales,director}', 'synergy.salesBoard', '{view,export}'),
        ('preSalesPersonalPortal', 'syn-portals', '{presales}', 'synergy.presalesBoard', '{view,export}'),
        ('afterSalesPersonalPortal', 'syn-portals', '{delivery}', 'synergy.deliveryBoard', '{view,export}'),
        ('businessPersonalBoard', 'syn-portals', '{business,finance}', 'synergy.businessBoard', '{view,export}'),
        ('lx_expense_account', 'syn-daily', '{all}', 'synergy.expense', '{view,edit,delete,export,download}'),
        ('lx_info_release', 'syn-daily', '{all}', 'synergy.article', '{view,publish,delete,download}'),
        ('lx_business_cultivate', 'syn-daily', '{all}', 'synergy.training', '{view,edit,delete,download}'),

        ('wf-todo', 'wf-core', '{all}', 'workflow.todo', '{view,approve,reject,transfer,batchApprove,download}'),
        ('wf-unread', 'wf-core', '{all}', 'workflow.unread', '{view,read,download}'),
        ('wf-finished', 'wf-core', '{all}', 'workflow.finished', '{view,export,download}'),
        ('wf-read', 'wf-core', '{all}', 'workflow.read', '{view,download}'),
        ('wf-mine', 'wf-core', '{all}', 'workflow.mine', '{view,withdraw,urge,export}'),
        ('wf-start', 'wf-core', '{all}', 'workflow.start', '{view,create}'),
        ('wf-delegation', 'wf-manage', '{all}', 'workflow.delegation', '{view,edit,delete}'),
        ('wf-instance', 'wf-manage', '{director,finance}', 'workflow.instance', '{view,export}'),
        ('wf-task-query', 'wf-manage', '{director,finance}', 'workflow.task', '{view,export}'),

        ('CustomerOperationManage', 'bas-crm', '{sales,director,presales,delivery,renewal}', 'customer', '{view,create,edit,delete,handover,export,download,phone,amount}'),
        ('clientArchive', 'bas-crm', '{sales,director,presales,delivery,renewal}', 'customer.archive', '{view,edit,delete,export,phone}'),
        ('channelManage', 'bas-crm', '{}', 'channel', '{view,manage,export,phone}'),
        ('lx_client_property', 'bas-crm', '{sales,director,presales,delivery,renewal}', 'basics.asset', '{view,edit,delete,export,download}'),
        ('lx_supplier_info', 'bas-master', '{business,finance,purchase}', 'commerce.supplier', '{view,edit,delete,export,phone}'),
        ('lx_product_info', 'bas-master', '{sales,director,presales,delivery,business,purchase,renewal}', 'commerce.product', '{view,edit,delete,export,amount}'),

        ('projectManage', 'sales-core', '{sales,director,presales,delivery}', 'sales.projects', '{view,create,update,delete,advance,review,export,download,phone,amount}'),
        ('projectClueManage', 'sales-core', '{sales,director}', 'sales.leads', '{view,create,update,claim,comment,release,convert,delete,export,phone}'),
        ('priceApprovalAnalysis', 'sales-core', '{sales,director,finance}', 'sales.priceApproval', '{view,submitPrice,approve,export,download,amount}'),
        ('projectTargetStep', 'sales-insight', '{sales,director,presales,delivery}', 'sales.progress', '{view,export}'),
        ('productDistributionWarn', 'sales-insight', '{sales,director}', 'sales.warnings', '{view,export}'),

        ('contractsOverview', 'com-contracts', '{sales,director,business,finance,renewal}', 'commerce.salesContract', '{view,edit,delete,sign,export,download,amount}'),
        ('purchaseContractsOverview', 'com-contracts', '{business,finance,purchase}', 'commerce.purchase', '{view,edit,delete,stockIn,stockOut,return,export,download,amount}'),
        ('loanContractsOverview', 'com-contracts', '{}', 'commerce.loan', '{view,edit,delete,export}'),
        ('lx_receipt_list', 'com-finance', '{business,finance}', 'commerce.receipt', '{view,edit,delete,export,download,amount}'),
        ('lx_receipt_check_list', 'com-finance', '{business,finance}', 'commerce.receivable', '{view,verify,export,amount}'),
        ('lx_pay_orders', 'com-finance', '{business,finance}', 'commerce.payment', '{view,verify,export,amount}'),
        ('lx_invoice_list', 'com-finance', '{business,finance}', 'commerce.invoice', '{view,edit,issue,export,download,amount}'),

        ('projectDeliveryOverview', '', '{sales,director,delivery}', 'consign.pmpDelivery', '{view,edit,assign,advance,kcp,accept,export,download}'),
        ('projectTestOverview', '', '{sales,director,presales,delivery}', 'consign.poc', '{view,edit,assign,advance,kcp,accept,export,download}'),
        ('serviceManagementOverview', '', '{sales,director,delivery}', 'consign.ticket400', '{view,create,assignTicket,update,close,inspect,export,download}'),
        ('projectServiceOverview', '', '{director,delivery}', 'consign.serviceReport', '{view,export}'),

        ('renewProjectManage', '', '{sales,director,renewal}', 'operation.renewal', '{view,create,update,confirm,export,phone,amount}'),
        ('productManagementOperations', '', '{sales,director,renewal,business}', 'operation.vendor', '{view,convertBrand,export,amount}'),
        ('customerManageOperation', '', '{sales,director,renewal}', 'operation.brandMatrix', '{view,create,update,export,phone}'),
        ('channelOperation', '', '{}', 'channel.operation', '{view,manage,export}'),

        ('lx_sales_target', 'dec-target', '{sales,director}', 'target.sales', '{view,kpi,export}'),
        ('lx_client_target', 'dec-target', '{sales,director}', 'target.ka', '{view,kpi,export}'),
        ('lx_target_ratio', 'dec-target', '{director}', 'target.ratio', '{view,kpi}'),
        ('realtimeProgress', 'dec-bi', '{sales,director,presales,delivery,finance}', 'analysis.progress', '{view,export,amount}'),
        ('salesBoardQuarterlyStatistics', 'dec-bi', '{sales,director,finance}', 'analysis.sales', '{view,export,amount}'),
        ('originalTargetStatistics', 'dec-bi', '{director,finance}', 'analysis.vendor', '{view,export,amount}'),
        ('strategicProductsStatistics', 'dec-bi', '{director,finance}', 'analysis.strategic', '{view,export,amount}'),
        ('customerOperationPortal', 'dec-bi', '{director,finance}', 'analysis.customer', '{view,export,amount}'),
        ('productOperation', 'dec-bi', '{director,finance}', 'analysis.product', '{view,export,amount}'),
        ('channelAnalytics', 'dec-bi', '{}', 'channel.analytics', '{view,export}'),
        ('lx_performance_protocol', 'dec-kpi', '{all}', 'kpi.evaluation', '{view,kpi,export,download}'),
        ('lx_performance_model', 'dec-kpi', '{director}', 'kpi.template', '{view,kpi,delete,export}'),

        ('hrEmployeeArchive', 'hr-org-group', '{all}', 'hr.employee', '{view,edit,delete,export,download}'),
        ('hrRecruitment', 'hr-org-group', '{}', 'hr.recruitment', '{view,edit,delete,hire,export}'),
        ('hrAttendance', 'hr-org-group', '{all}', 'hr.attendance', '{view,apply,approve,export}'),
        ('hrCompensation', 'hr-org-group', '{all}', 'hr.compensation', '{view,calculate,pay,export,download}'),
        ('hrPerformance', 'hr-talent-group', '{all}', 'hr.performance', '{view,edit,calibrate,export}'),
        ('hrCompetency', 'hr-talent-group', '{all}', 'hr.competency', '{view,edit,assess,export}'),
        ('hrTalentReview', 'hr-talent-group', '{}', 'hr.talent', '{view,edit,delete,export}'),

        ('admin-org', '', '{}', 'admin.org', '{view,access,edit,delete,batchDelete,export}'),
        ('admin-post', '', '{}', 'admin.post', '{view,edit,delete}'),
        ('admin-menu', '', '{}', 'admin.menu', '{view,edit,delete}'),
        ('admin-auth', '', '{}', 'admin.auth', '{view,grant,edition}'),
        ('admin-methodology', '', '{}', 'admin.methodology', '{view,edit}'),
        ('admin-ai-agents', '', '{}', 'admin.ai', '{view,edit,delete}'),
        ('admin-dict', '', '{}', 'admin.dictionary', '{view,edit,delete}'),
        ('admin-connect', '', '{}', 'admin.integration', '{view,edit,delete}'),
        ('admin-sys', '', '{}', 'admin.settings', '{view,edit,export}'),
        ('admin-param-config', '', '{}', 'admin.config', '{view,edit,delete}')
), pages AS (
    SELECT p.id, p.parent_id, p.menu_key, p.feature_key, p.status, p.visible, d.menu_key AS directory,
           r.sidebar_group, r.audiences::text[] AS audiences, r.resource, r.actions::text[] AS actions
    FROM page_rules r
    JOIN sys_menus p ON p.menu_key = r.menu_key AND p.menu_type = 'C' AND p.is_system
    JOIN sys_menus d ON d.id = p.parent_id AND d.menu_type = 'M' AND d.is_system
    WHERE d.status = 'active' AND d.visible
), buttons AS (
    INSERT INTO sys_menus (id, parent_id, menu_key, menu_type, title, perms, feature_key,
                           sort_order, visible, status, is_system)
    SELECT p.id || ':' || a.action_key, p.id, p.menu_key || '.' || a.action_key, 'F', a.title,
           COALESCE(NULLIF(a.shared_perm, ''), p.resource || ':' || a.action_key),
           p.feature_key, step.ord::integer * 10, p.visible, p.status, true
    FROM pages p
    CROSS JOIN LATERAL unnest(p.actions) WITH ORDINALITY AS step(action_key, ord)
    JOIN action_types a ON a.action_key = step.action_key
    ON CONFLICT DO NOTHING
    RETURNING id, parent_id, menu_key, perms
), profiles(role_id, audience) AS (
    VALUES
        ('role:admin', 'admin'), -- 总经理
        ('SYS260311113944039', 'finance'), -- 出纳职员
        ('SYS251229094036366', 'technical'), -- 技术开发
        ('role:sales', 'sales'), -- 销售职员
        ('role:delivery', 'delivery'), -- 售后职员
        ('role:presales', 'presales'), -- 售前职员
        ('role:business-finance', 'business'), -- 商务职员
        ('role:finance', 'finance'), -- 财务职员
        ('SYS251229094405243', 'purchase'), -- 采购职员
        ('SYS251229094535017', 'sales'), -- 销售组长
        ('SYS251229094557197', 'sales'), -- 销售经理
        ('role:director', 'director'), -- 销售总监
        ('SYS251229094630307', 'presales'), -- 售前组长
        ('SYS251229094645828', 'presales'), -- 售前经理
        ('SYS251229094708954', 'delivery'), -- 售后组长
        ('SYS251229094723585', 'delivery'), -- 售后经理
        ('SYS251229094735785', 'renewal'), -- 续费专员
        ('SYS251229094802332', 'business'), -- 商务经理
        ('SYS251229094838133', 'finance'), -- 财务组长
        ('SYS251229094846850', 'finance') -- 财务经理
), role_pages AS (
    -- 限定归档角色，绝不按可编辑的角色名称授予管理员权限。
    SELECT r.id AS role_id, p.id AS page_id, p.parent_id AS directory_id, p.menu_key,
           f.audience = 'admin' AS is_admin, rp.default_actions, rp.denied_menu_keys
    FROM profiles f
    JOIN sys_roles r ON r.id = f.role_id
    LEFT JOIN sys_role_permissions rp ON rp.role_id = r.id
    JOIN pages p ON f.audience = 'admin' OR 'all' = ANY(p.audiences) OR f.audience = ANY(p.audiences)
    WHERE p.status = 'active' AND p.visible
      AND NOT COALESCE(jsonb_exists_any(rp.denied_menu_keys,
          ARRAY[p.directory, p.sidebar_group, p.menu_key]), false)
), grants AS (
    -- 只为本次新建的按钮初始化授权，重跑时不会恢复已撤销的菜单或按钮。
    -- 已受 Casbin 校验的查看动作也须有原授权，防止保存菜单时恢复已收回的权限。
    SELECT p.role_id, p.directory_id, p.page_id, b.id AS button_id,
           CASE
               WHEN jsonb_exists(p.denied_menu_keys, b.menu_key) THEN false
               WHEN p.is_admin THEN true
               WHEN p.menu_key = 'hrCompensation' THEN b.perms = 'hr.compensation:view'
               WHEN jsonb_exists(p.default_actions, b.perms) THEN true
               ELSE b.menu_key = p.menu_key || '.view'
                    AND b.perms NOT IN ('sales.projects:view', 'sales.leads:view',
                                        'operation.renewal:view', 'operation.brandMatrix:view')
           END AS allowed
    FROM role_pages p
    JOIN buttons b ON b.parent_id = p.page_id
)
INSERT INTO sys_role_menus (role_id, menu_id)
SELECT role_id, directory_id FROM grants
UNION
SELECT role_id, page_id FROM grants
UNION
SELECT role_id, button_id FROM grants WHERE allowed
ON CONFLICT DO NOTHING;

-- 岗位名称与 sys_users.title 对齐，人数由接口实时统计。
WITH posts(code, name, category, level_band, sort_order, remark) AS (
    VALUES
        ('POST_GM', '总经理', '管理序列', 'M2–M3', 10, '统筹公司经营与重大事项审批'),
        ('POST_ADMIN', '系统管理员', '管理序列', 'P6–P8', 20, '维护组织、权限与系统配置'),
        ('POST_SALES_DIRECTOR', '销售总监', '销售序列', 'M2–M3', 30, '分解团队目标并审核重点项目'),
        ('POST_SALES_KA', '高级客户经理', '销售序列', 'P6–P8', 40, '负责重点客户经营与项目签约'),
        ('POST_SALES', '客户经理', '销售序列', 'P5–P7', 50, '跟进线索、商机与客户回款'),
        ('POST_PRESALES', '售前架构师', '技术售前', 'P7–P9', 60, '负责技术方案与项目测试'),
        ('POST_DELIVERY', '交付工程师', '交付售后', 'P5–P7', 70, '负责项目实施与验收'),
        ('POST_SERVICE', '售后工程师', '交付售后', 'P5–P7', 80, '处理服务工单与客户巡检'),
        ('POST_FINANCE', '商务财务主管', '商务财务', 'M1–M2', 90, '审核收付款与合同履约'),
        ('POST_BUSINESS', '商务财务专员', '商务财务', 'P4–P5', 100, '办理采购、开票与收付款核销')
)
INSERT INTO sys_posts (id, code, name, category, level_band, sort_order, remark)
SELECT 'post:' || code, code, name, category, level_band, sort_order, remark FROM posts
ON CONFLICT DO NOTHING;

-- 参数值按前端契约统一存为文本。水印与会话时长优先取现有安全设置。
WITH configs(config_key, config_name, config_group, config_value, value_type, remark) AS (
    VALUES
        ('sales.margin.redline_pct', '销售报价毛利红线', '业务红线', '18', 'number', '毛利率下限，单位为百分比'),
        ('sales.pool.recycle_days', '公海回收天数', '业务红线', '30', 'number', '连续未跟进天数'),
        ('operation.renewal.notice_days', '续费提醒天数', '业务红线', '90', 'number', '维保到期前的提醒天数'),
        ('workflow.default_sla_hours', '默认审批时限', '合同与流程', '24', 'number', '未单独设定时限的流程，单位为小时'),
        ('commerce.contract.prefix', '销售合同编号前缀', '合同与流程', 'ZA-XS', 'string', '销售合同编号的固定前缀'),
        ('consign.kcp.required_grades', 'KCP 必填级别', '合同与流程', '["SS","S","A"]', 'json', '须完成 KCP 评审的项目级别'),
        ('security.watermark.enabled', '暗水印', '安全策略',
         COALESCE((SELECT watermark_enabled::text FROM sys_settings WHERE id = 1), 'false'), 'boolean', '页面防泄密水印'),
        ('security.session.timeout_minutes', '会话超时', '安全策略',
         COALESCE((SELECT general #>> '{security,sessionTimeoutMinutes}' FROM sys_settings WHERE id = 1), '120'),
         'number', '登录会话超时时长，单位为分钟'),
        ('ai.default_model', '默认 AI 模型', 'AI 与集成', 'deepseek-chat', 'string', '数字助理默认对话模型'),
        ('ai.embedding_model', '知识库向量模型', 'AI 与集成', 'qwen3-embedding:0.6b', 'string', '知识库检索使用的向量模型')
)
INSERT INTO sys_configs (id, config_key, config_name, config_group, config_value, value_type, is_builtin, remark)
SELECT 'config:' || config_key, config_key, config_name, config_group, config_value, value_type, true, remark
FROM configs
ON CONFLICT DO NOTHING;
