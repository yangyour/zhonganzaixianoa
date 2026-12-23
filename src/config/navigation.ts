/**
 * 完整 11 大应用 + 流程中心 + 后台管理 导航树定义
 * 对齐原系统全部 90+ 业务视图并完成信息架构去重（移除测试脏数据与重复价格审批入口）
 */

export interface NavLeafItem {
  key: string;
  label: string;
  path: string;
  icon?: string;
  badgeKey?: 'todoCount' | 'unreadCount';
  tag?: string;
}

export interface NavGroupItem {
  key: string;
  label: string;
  icon?: string;
  children: NavLeafItem[];
}

export type SidebarNode = NavLeafItem | NavGroupItem;

export interface AppModuleConfig {
  id: string;
  name: string;
  shortDesc: string;
  icon: string;
  color: string;
  inPrimaryNav: boolean;
  defaultPath: string;
  badgeKey?: 'todoCount';
  sidebar: SidebarNode[];
}

export function isNavGroup(node: SidebarNode): node is NavGroupItem {
  return 'children' in node;
}

export const APP_MODULES: AppModuleConfig[] = [
  {
    id: 'workflow-center',
    name: '流程中心',
    shortDesc: '待办审批、待阅传阅、33条业务流程发起与全链路跟踪',
    icon: 'GitPullRequestArrow',
    color: 'from-blue-500 to-blue-500',
    inPrimaryNav: true,
    defaultPath: '/workflow-center/my-unfinished-workitem',
    badgeKey: 'todoCount',
    sidebar: [
      { key: 'wf-todo', label: '我的待办', path: '/workflow-center/my-unfinished-workitem', icon: 'Inbox', badgeKey: 'todoCount' },
      { key: 'wf-unread', label: '我的待阅', path: '/workflow-center/my-unread-workitem', icon: 'Mail', badgeKey: 'unreadCount' },
      { key: 'wf-finished', label: '我的已办', path: '/workflow-center/my-finished-workitem', icon: 'CheckCircle2' },
      { key: 'wf-read', label: '我的已阅', path: '/workflow-center/my-read-workitem', icon: 'MailCheck' },
      { key: 'wf-mine', label: '我的流程', path: '/workflow-center/my-workflow', icon: 'GitBranch' },
      { key: 'wf-start', label: '发起流程', path: '/workflow-center/start-workflow', icon: 'Send', tag: '33' },
      { key: 'wf-delegation', label: '流程委托', path: '/workflow-center/delegation-workflow', icon: 'UserCheck' },
      {
        key: 'wf-query',
        label: '流程查询',
        icon: 'Search',
        children: [
          { key: 'wf-instance', label: '流程实例查询', path: '/workflow-center/query-instance', icon: 'FileSearch' },
          { key: 'wf-task', label: '任务查询', path: '/workflow-center/query-participant-workItem', icon: 'ListChecks' },
        ],
      },
    ],
  },
  {
    id: 'synergy',
    name: '协同办公',
    shortDesc: '企业门户、4大角色个人看板、日报矩阵、报销、知识库与信息发布',
    icon: 'LayoutDashboard',
    color: 'from-sky-500 to-sky-500',
    inPrimaryNav: true,
    defaultPath: '/application/synergy/enterprisePortal',
    sidebar: [
      {
        key: 'syn-portals',
        label: '门户与工作台',
        icon: 'LayoutGrid',
        children: [
          { key: 'enterprisePortal', label: '企业门户', path: '/application/synergy/enterprisePortal', icon: 'Home' },
          { key: 'workReportDashboard', label: '工作日报总览', path: '/application/synergy/workReportDashboard', icon: 'CalendarDays' },
          { key: 'salesPersonalPortal', label: '销售个人看板', path: '/application/synergy/salesPersonalPortal', icon: 'TrendingUp' },
          { key: 'preSalesPersonalPortal', label: '售前个人看板', path: '/application/synergy/preSalesPersonalPortal', icon: 'Compass' },
          { key: 'afterSalesPersonalPortal', label: '售后个人看板', path: '/application/synergy/afterSalesPersonalPortal', icon: 'Headphones' },
          { key: 'businessPersonalBoard', label: '商务个人看板', path: '/application/synergy/businessPersonalBoard', icon: 'Briefcase' },
        ],
      },
      {
        key: 'syn-daily',
        label: '日常协同与报销',
        icon: 'ClipboardList',
        children: [
          { key: 'lx_work_report', label: '工作报告', path: '/application/synergy/application-list/lx_work_report', icon: 'FileText' },
          { key: 'lx_weekly_report', label: '工作周报', path: '/application/synergy/application-list/lx_weekly_report', icon: 'CalendarRange' },
          { key: 'lx_work_plan', label: '工作计划', path: '/application/synergy/application-list/lx_work_plan', icon: 'ListTodo' },
          { key: 'lx_expense_account', label: '费用报销', path: '/application/synergy/application-list/lx_expense_account', icon: 'Receipt' },
          { key: 'lx_project_task', label: '工单任务', path: '/application/synergy/application-list/lx_project_task', icon: 'CheckSquare' },
          { key: 'lx_business_followUp', label: '业务跟进', path: '/application/synergy/application-list/lx_business_followUp', icon: 'MessageSquarePlus' },
        ],
      },
      {
        key: 'syn-culture',
        label: '培训、活动与资讯',
        icon: 'Sparkles',
        children: [
          { key: 'lx_info_release', label: '企业-信息发布', path: '/application/synergy/application-list/lx_info_release', icon: 'Megaphone' },
          { key: 'lx_business_cultivate', label: '业务培训', path: '/application/synergy/application-list/lx_business_cultivate', icon: 'GraduationCap' },
          { key: 'lx_market_activities', label: '市场活动', path: '/application/synergy/application-list/lx_market_activities', icon: 'Flag' },
          { key: 'lx_scan_card', label: '扫名片', path: '/application/synergy/application-list/lx_scan_card', icon: 'ScanLine' },
        ],
      },
    ],
  },
  {
    id: 'basics',
    name: '基础档案',
    shortDesc: '客户运营分层、客户档案、联系人、供应商、产品库与资产台账',
    icon: 'Database',
    color: 'from-emerald-500 to-emerald-500',
    inPrimaryNav: true,
    defaultPath: '/application/basics/CustomerOperationManage',
    sidebar: [
      { key: 'CustomerOperationManage', label: '客户运营管理', path: '/application/basics/CustomerOperationManage', icon: 'UsersRound' },
      { key: 'channelManage', label: '渠道档案', path: '/application/basics/channelManage', icon: 'GitMerge', tag: '渠道' },
      { key: 'lx_client_info', label: '客户档案', path: '/application/basics/application-list/lx_client_info', icon: 'Building2' },
      { key: 'lx_contacts_info', label: '联系人', path: '/application/basics/application-list/lx_contacts_info', icon: 'Contact' },
      { key: 'lx_supplier_info', label: '供应商', path: '/application/basics/application-list/lx_supplier_info', icon: 'Truck' },
      { key: 'lx_product_type', label: '品牌结构', path: '/application/basics/application-list/lx_product_type', icon: 'Tags' },
      { key: 'lx_product_info', label: '产品库-档案', path: '/application/basics/application-list/lx_product_info', icon: 'Package' },
      { key: 'lx_client_property', label: '客户资产台账', path: '/application/basics/application-list/lx_client_property', icon: 'HardDrive' },
      { key: 'lx_client_apply', label: '客户申请', path: '/application/basics/application-list/lx_client_apply', icon: 'UserPlus' },
    ],
  },
  {
    id: 'sales',
    name: '销售管理',
    shortDesc: '线索池、项目七步法管理、价格审批、漏斗进度与产品预警',
    icon: 'TrendingUp',
    color: 'from-violet-500 to-violet-500',
    inPrimaryNav: true,
    defaultPath: '/application/sales/projectManage',
    sidebar: [
      {
        key: 'sales-boards',
        label: '项目与漏斗',
        icon: 'BarChart2',
        children: [
          { key: 'projectClueManage', label: '线索管理', path: '/application/sales/projectClueManage', icon: 'Flame' },
          { key: 'projectManage', label: '项目管理', path: '/application/sales/projectManage', icon: 'FolderKanban' },
          { key: 'priceApprovalAnalysis', label: '价格审批总览', path: '/application/sales/priceApprovalAnalysis', icon: 'BadgePercent' },
          { key: 'projectTargetStep', label: '目标进度及项目阶段', path: '/application/sales/projectTargetStep', icon: 'Milestone' },
          { key: 'projectFeatureItem', label: '项目特征分项总览', path: '/application/sales/projectFeatureItem', icon: 'Layers' },
          { key: 'productDistributionWarn', label: '产品分布｜项目预警', path: '/application/sales/productDistributionWarn', icon: 'AlertTriangle' },
        ],
      },
      {
        key: 'sales-lists',
        label: '业务台账',
        icon: 'Table2',
        children: [
          { key: 'lx_project_clue', label: '项目线索', path: '/application/sales/application-list/lx_project_clue', icon: 'Lightbulb' },
          { key: 'lx_project_list', label: '项目列表', path: '/application/sales/application-list/lx_project_list', icon: 'FolderOpen' },
          { key: 'lx_project_need_scene', label: '需求场景', path: '/application/sales/application-list/lx_project_need_scene', icon: 'Boxes' },
          { key: 'lx_project_file', label: '需求文档', path: '/application/sales/application-list/lx_project_file', icon: 'FileCode2' },
        ],
      },
    ],
  },
  {
    id: 'commerce',
    name: '商务管理',
    shortDesc: '销售/采购合同、借测流转、出入库与财务收付核销开票支票',
    icon: 'BriefcaseBusiness',
    color: 'from-amber-500 to-amber-500',
    inPrimaryNav: true,
    defaultPath: '/application/commerce/contractsOverview',
    sidebar: [
      {
        key: 'com-overviews',
        label: '合同与借测总览',
        icon: 'PieChart',
        children: [
          { key: 'contractsOverview', label: '销售合同总览', path: '/application/commerce/contractsOverview', icon: 'FileBarChart2' },
          { key: 'purchaseContractsOverview', label: '采购合同总览', path: '/application/commerce/purchaseContractsOverview', icon: 'ShoppingBag' },
          { key: 'loanContractsOverview', label: '销售借测总览', path: '/application/commerce/loanContractsOverview', icon: 'ArrowLeftRight' },
        ],
      },
      {
        key: 'com-supply',
        label: '合同与出入库台账',
        icon: 'Warehouse',
        children: [
          { key: 'lx_za_sales_contract', label: '销售合同', path: '/application/commerce/application-list/lx_za_sales_contract', icon: 'FileSignature' },
          { key: 'lx__purchase_orders', label: '采购合同', path: '/application/commerce/application-list/lx__purchase_orders', icon: 'ShoppingCart' },
          { key: 'lx_project_loan', label: '销售借测', path: '/application/commerce/application-list/lx_project_loan', icon: 'PackageOpen' },
          { key: 'lx_loan_orders', label: '采购借测', path: '/application/commerce/application-list/lx_loan_orders', icon: 'Repeat' },
          { key: 'lx_sales_return', label: '销售退还', path: '/application/commerce/application-list/lx_sales_return', icon: 'Undo2' },
          { key: 'lx_purchase_refund', label: '采购退还', path: '/application/commerce/application-list/lx_purchase_refund', icon: 'RotateCcw' },
          { key: 'lx_inventory_info', label: '入库单', path: '/application/commerce/application-list/lx_inventory_info', icon: 'PackagePlus' },
          { key: 'lx_stock_out', label: '出库单', path: '/application/commerce/application-list/lx_stock_out', icon: 'PackageMinus' },
          { key: 'lx_address_updated', label: '合同地址变更', path: '/application/commerce/application-list/lx_address_updated', icon: 'MapPin' },
        ],
      },
      {
        key: 'com-finance',
        label: '财务管理',
        icon: 'Landmark',
        children: [
          { key: 'lx_receipt_list', label: '收付款流水单', path: '/application/commerce/application-list/lx_receipt_list', icon: 'ArrowUpDown' },
          { key: 'lx_receipt_check_list', label: '收款-核销单', path: '/application/commerce/application-list/lx_receipt_check_list', icon: 'Wallet' },
          { key: 'lx_pay_orders', label: '付款-核销单', path: '/application/commerce/application-list/lx_pay_orders', icon: 'CreditCard' },
          { key: 'lx_pay_apply', label: '付款申请', path: '/application/commerce/application-list/lx_pay_apply', icon: 'HandCoins' },
          { key: 'lx_invoice_list', label: '开票管理', path: '/application/commerce/application-list/lx_invoice_list', icon: 'FileCheck2' },
          { key: 'lx_cheque_list', label: '支票管理', path: '/application/commerce/application-list/lx_cheque_list', icon: 'Banknote' },
        ],
      },
    ],
  },
  {
    id: 'consign',
    name: '交付管理',
    shortDesc: '项目测试、交付执行、400问题工单、客户巡检与5星满意度评价',
    icon: 'PackageCheck',
    color: 'from-cyan-500 to-cyan-500',
    inPrimaryNav: true,
    defaultPath: '/application/consign/projectDeliveryOverview',
    sidebar: [
      {
        key: 'con-boards',
        label: '交付与服务总览',
        icon: 'Activity',
        children: [
          { key: 'projectDeliveryOverview', label: '项目交付总览', path: '/application/consign/projectDeliveryOverview', icon: 'Rocket' },
          { key: 'projectTestOverview', label: '项目测试总览', path: '/application/consign/projectTestOverview', icon: 'FlaskConical' },
          { key: 'serviceManagementOverview', label: '服务管理总览', path: '/application/consign/serviceManagementOverview', icon: 'LifeBuoy' },
          { key: 'projectServiceOverview', label: '交付服务总览', path: '/application/consign/projectServiceOverview', icon: 'Gauge' },
        ],
      },
      {
        key: 'con-lists',
        label: '交付工单台账',
        icon: 'Wrench',
        children: [
          { key: 'lx_project_deliver_list', label: '项目交付列表', path: '/application/consign/application-list/lx_project_deliver_list', icon: 'PackageCheck' },
          { key: 'lx_project_test', label: '项目测试列表', path: '/application/consign/application-list/lx_project_test', icon: 'ClipboardCheck' },
          { key: 'lx_problem_manage', label: '400问题工单', path: '/application/consign/application-list/lx_problem_manage', icon: 'ShieldAlert' },
          { key: 'lx_project_inspection', label: '巡检工单', path: '/application/consign/application-list/lx_project_inspection', icon: 'ScanSearch' },
          { key: 'lx_customer_reviews', label: '客户评价', path: '/application/consign/application-list/lx_customer_reviews', icon: 'Star' },
        ],
      },
    ],
  },
  {
    id: 'operation',
    name: '经营管理',
    shortDesc: '续费项目总览、客户商机漏斗经营、产品线运营与合并变更',
    icon: 'RefreshCw',
    color: 'from-rose-500 to-rose-500',
    inPrimaryNav: false,
    defaultPath: '/application/operation/renewProjectManage',
    sidebar: [
      { key: 'renewProjectManage', label: '续费项目总览', path: '/application/operation/renewProjectManage', icon: 'RefreshCcw' },
      { key: 'channelOperation', label: '渠道经营管理', path: '/application/operation/channelOperation', icon: 'GitBranch' },
      { key: 'customerManageOperation', label: '客户经营管理', path: '/application/operation/customerManageOperation', icon: 'HeartHandshake' },
      { key: 'productManagementOperations', label: '产品经营管理', path: '/application/operation/productManagementOperations', icon: 'Cpu' },
      { key: 'lx_renew_project_list', label: '续费项目列表', path: '/application/operation/application-list/lx_renew_project_list', icon: 'ClipboardList' },
      { key: 'lx_client_operation_list', label: '客户经营列表', path: '/application/operation/application-list/lx_client_operation_list', icon: 'Users' },
      { key: 'lx_renew_update_apply', label: '续费项目变更申请', path: '/application/operation/application-list/lx_renew_update_apply', icon: 'FilePenLine' },
      { key: 'lx_renew_merge_apply', label: '续费项目合并申请', path: '/application/operation/application-list/lx_renew_merge_apply', icon: 'GitMerge' },
    ],
  },
  {
    id: 'target',
    name: '目标管理',
    shortDesc: '销售业绩目标、客户业绩目标与Q1-Q4季度权重比例',
    icon: 'Target',
    color: 'from-orange-500 to-orange-500',
    inPrimaryNav: false,
    defaultPath: '/application/target/application-list/lx_sales_target',
    sidebar: [
      { key: 'lx_sales_target', label: '销售业绩目标', path: '/application/target/application-list/lx_sales_target', icon: 'Crosshair' },
      { key: 'lx_client_target', label: '客户业绩目标', path: '/application/target/application-list/lx_client_target', icon: 'Building' },
      { key: 'lx_target_ratio', label: '业绩分析比例', path: '/application/target/application-list/lx_target_ratio', icon: 'PieChart' },
    ],
  },
  {
    id: 'analysis',
    name: '经营分析',
    shortDesc: '销售/原厂/战略目标部门×品牌透视矩阵、客户与产品经营 BI',
    icon: 'BarChart3',
    color: 'from-indigo-500 to-indigo-500',
    inPrimaryNav: false,
    defaultPath: '/application/analysis/salesBoardQuarterlyStatistics',
    sidebar: [
      { key: 'realtimeProgress', label: '实时进度报表', path: '/application/analysis/realtimeProgress', icon: 'Activity', tag: 'LIVE' },
      { key: 'commandScreen', label: '经营指挥大屏', path: '/screen/command', icon: 'Gauge', tag: '大屏' },
      { key: 'channelAnalytics', label: '渠道经营分析', path: '/application/analysis/channelAnalytics', icon: 'PieChart' },
      { key: 'salesBoardQuarterlyStatistics', label: '销售目标业务分析', path: '/application/analysis/salesBoardQuarterlyStatistics', icon: 'BarChart3' },
      { key: 'originalTargetStatistics', label: '原厂目标业务分析', path: '/application/analysis/originalTargetStatistics', icon: 'Factory' },
      { key: 'strategicProductsStatistics', label: '战略目标业务分析', path: '/application/analysis/strategicProductsStatistics', icon: 'Gem' },
      { key: 'customerOperationPortal', label: '客户经营分析', path: '/application/analysis/customerOperationPortal', icon: 'LineChart' },
      { key: 'productOperation', label: '产品经营分析', path: '/application/analysis/productOperation', icon: 'AreaChart' },
    ],
  },
  {
    id: 'kpi',
    name: 'KPI管理',
    shortDesc: '员工绩效指标拟定、权重目标自动核算与考核模板库',
    icon: 'Award',
    color: 'from-fuchsia-500 to-fuchsia-500',
    inPrimaryNav: false,
    defaultPath: '/application/kpi/application-list/lx_performance_protocol',
    sidebar: [
      { key: 'lx_performance_protocol', label: '绩效拟定', path: '/application/kpi/application-list/lx_performance_protocol', icon: 'Award' },
      { key: 'lx_performance_model', label: '绩效模板', path: '/application/kpi/application-list/lx_performance_model', icon: 'FileSpreadsheet' },
    ],
  },
  {
    id: 'system',
    name: '基础配置',
    shortDesc: '工商信息、行业词典、七步法标准、外部服务对接与变更留痕',
    icon: 'SlidersHorizontal',
    color: 'from-slate-700 to-slate-700',
    inPrimaryNav: false,
    defaultPath: '/application/system/application-list/lx_configured',
    sidebar: [
      { key: 'lx_configured', label: '外部应用对接配置', path: '/application/system/application-list/lx_configured', icon: 'Plug' },
      { key: 'lx_business_info', label: '工商信息', path: '/application/system/application-list/lx_business_info', icon: 'Landmark' },
      { key: 'lx_info_release_catalog', label: '信息发布目录', path: '/application/system/application-list/lx_info_release_catalog', icon: 'FolderTree' },
      { key: 'lx_email_send_record', label: '邮件发送记录', path: '/application/system/application-list/lx_email_send_record', icon: 'Mail' },
      { key: 'lx_industry', label: '企业行业', path: '/application/system/application-list/lx_industry', icon: 'Briefcase' },
      { key: 'lx_project_step', label: '项目七步法-五要素', path: '/application/system/application-list/lx_project_step', icon: 'Workflow' },
      { key: 'lx_peiod', label: '付款周期', path: '/application/system/application-list/lx_peiod', icon: 'CalendarClock' },
      { key: 'lx_client_info_trace', label: '客户档案留痕', path: '/application/system/application-list/lx_client_info_trace', icon: 'History' },
      { key: 'lx_project_list_track', label: '项目列表留痕', path: '/application/system/application-list/lx_project_list_track', icon: 'FileClock' },
    ],
  },
];

export interface FlatRouteEntry {
  appId: string;
  appName: string;
  groupLabel?: string;
  label: string;
  path: string;
  key: string;
}

export function getAllFlatRoutes(): FlatRouteEntry[] {
  const result: FlatRouteEntry[] = [];
  for (const app of APP_MODULES) {
    for (const node of app.sidebar) {
      if (isNavGroup(node)) {
        for (const child of node.children) {
          result.push({
            appId: app.id,
            appName: app.name,
            groupLabel: node.label,
            label: child.label,
            path: child.path,
            key: child.key,
          });
        }
      } else {
        result.push({
          appId: app.id,
          appName: app.name,
          label: node.label,
          path: node.path,
          key: node.key,
        });
      }
    }
  }
  result.push(
    { appId: 'admin', appName: '管理后台', label: '组织与角色管理', path: '/admin/organization/orguser', key: 'admin-org' },
    { appId: 'admin', appName: '管理后台', label: '统一门户鉴权中心', path: '/admin/system/portal-auth', key: 'admin-auth' },
    { appId: 'admin', appName: '管理后台', label: '数据字典管理', path: '/admin/system/dataDictionary', key: 'admin-dict' },
    { appId: 'admin', appName: '管理后台', label: '通知与开放接口', path: '/admin/system/integration-setting', key: 'admin-connect' },
    { appId: 'admin', appName: '管理后台', label: '系统设置与审计日志', path: '/admin/system/common-setting', key: 'admin-sys' }
  );
  return result;
}

export function resolveActiveModule(pathname: string): AppModuleConfig {
  if (pathname.startsWith('/workflow-center')) {
    return APP_MODULES[0];
  }
  const match = pathname.match(/^\/application\/([^/]+)/);
  if (match) {
    const found = APP_MODULES.find((m) => m.id === match[1]);
    if (found) return found;
  }
  return APP_MODULES[0];
}
