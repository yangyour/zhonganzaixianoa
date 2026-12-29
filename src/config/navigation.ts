/**
 * 精炼业务闭环导航架构（8 大核心业务域 · 46 项高频视图）
 * 严格对齐客户原始录屏与业务诉求：
 * 1. 按真实业务流从左到右排布：协同办公 → 流程中心 → 客户档案 → 销售管理 → 商务管理 → 交付服务 → 经营管理 → 目标分析；
 * 2. 彻底隐藏旧低代码重复裸表（项目列表/合同列表/交付列表/续费列表等）、客户明确裁剪项（销售/采购借测）、
 *    过时边缘表（扫名片/支票管理/需求场景）及原第 11 应用「基础配置」9 张系统裸表（统一收敛至 /admin 管理后台）；
 * 3. 原「目标管理 + 经营分析 + KPI 管理」三域收拢为统一高管决策工作台「目标分析」，让全部 8 个一级模块在标准桌面屏一行直达；
 * 4. 全程受单底座多版本特性开关（基础版/精英版/专业版/旗舰完整版）动态裁剪，关模块不断链。
 */
import {
  getEffectiveFeaturesForOrgMode,
  type EditionId,
  type FeatureFlagsMap,
  type FeatureKey,
} from '@/config/editions';

export interface NavLeafItem {
  key: string;
  label: string;
  path: string;
  icon?: string;
  badgeKey?: 'todoCount' | 'unreadCount';
  tag?: string;
  featureKey?: FeatureKey;
}

export interface NavGroupItem {
  key: string;
  label: string;
  icon?: string;
  featureKey?: FeatureKey;
  defaultCollapsed?: boolean;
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
  featureKey?: FeatureKey;
  sidebar: SidebarNode[];
}

export function isNavGroup(node: SidebarNode): node is NavGroupItem {
  return 'children' in node;
}

export const APP_MODULES: AppModuleConfig[] = [
  {
    id: 'synergy',
    name: '协同办公',
    shortDesc: '企业门户、团队日报热力矩阵、4 大角色看板与费用报销',
    icon: 'LayoutDashboard',
    color: 'from-sky-500 to-sky-500',
    inPrimaryNav: true,
    defaultPath: '/application/synergy/enterprisePortal',
    featureKey: 'synergy.portal',
    sidebar: [
      {
        key: 'syn-portals',
        label: '门户与看板',
        icon: 'LayoutGrid',
        children: [
          { key: 'enterprisePortal', label: '企业门户', path: '/application/synergy/enterprisePortal', icon: 'Home', featureKey: 'synergy.portal' },
          { key: 'aiAssistant', label: 'AI 数字助理', path: '/application/synergy/aiAssistant', icon: 'Bot', tag: 'AI', featureKey: 'synergy.portal' },
          { key: 'workReportDashboard', label: '工作日报总览', path: '/application/synergy/workReportDashboard', icon: 'CalendarDays', featureKey: 'synergy.dailyReport' },
          { key: 'salesPersonalPortal', label: '销售个人看板', path: '/application/synergy/salesPersonalPortal', icon: 'TrendingUp', featureKey: 'synergy.roleDashboards' },
          { key: 'preSalesPersonalPortal', label: '售前个人看板', path: '/application/synergy/preSalesPersonalPortal', icon: 'Compass', featureKey: 'synergy.roleDashboards' },
          { key: 'afterSalesPersonalPortal', label: '售后个人看板', path: '/application/synergy/afterSalesPersonalPortal', icon: 'Headphones', featureKey: 'synergy.roleDashboards' },
          { key: 'businessPersonalBoard', label: '商务个人看板', path: '/application/synergy/businessPersonalBoard', icon: 'Briefcase', featureKey: 'synergy.roleDashboards' },
        ],
      },
      {
        key: 'syn-daily',
        label: '日常协同',
        icon: 'ClipboardList',
        featureKey: 'synergy.expense',
        children: [
          { key: 'lx_expense_account', label: '费用报销', path: '/application/synergy/application-list/lx_expense_account', icon: 'Receipt' },
          { key: 'lx_info_release', label: '公告与知识库', path: '/application/synergy/application-list/lx_info_release', icon: 'Megaphone' },
          { key: 'lx_business_cultivate', label: '业务培训', path: '/application/synergy/application-list/lx_business_cultivate', icon: 'GraduationCap' },
        ],
      },
    ],
  },
  {
    id: 'workflow-center',
    name: '流程中心',
    shortDesc: '待办审批、待阅传阅、高频业务流程发起与委托查询',
    icon: 'GitPullRequestArrow',
    color: 'from-blue-500 to-blue-500',
    inPrimaryNav: true,
    defaultPath: '/workflow-center/my-unfinished-workitem',
    badgeKey: 'todoCount',
    featureKey: 'sales.priceApproval',
    sidebar: [
      {
        key: 'wf-core',
        label: '审批处理',
        icon: 'Inbox',
        children: [
          { key: 'wf-todo', label: '我的待办', path: '/workflow-center/my-unfinished-workitem', icon: 'Inbox', badgeKey: 'todoCount' },
          { key: 'wf-unread', label: '我的待阅', path: '/workflow-center/my-unread-workitem', icon: 'Mail', badgeKey: 'unreadCount' },
          { key: 'wf-finished', label: '我的已办', path: '/workflow-center/my-finished-workitem', icon: 'CheckCircle2' },
          { key: 'wf-read', label: '我的已阅', path: '/workflow-center/my-read-workitem', icon: 'MailCheck' },
          { key: 'wf-mine', label: '我的流程', path: '/workflow-center/my-workflow', icon: 'GitBranch' },
          { key: 'wf-start', label: '发起流程', path: '/workflow-center/start-workflow', icon: 'Send' },
        ],
      },
      {
        key: 'wf-manage',
        label: '委托与查询',
        icon: 'Search',
        defaultCollapsed: true,
        children: [
          { key: 'wf-delegation', label: '流程委托', path: '/workflow-center/delegation-workflow', icon: 'UserCheck' },
          { key: 'wf-instance', label: '流程实例查询', path: '/workflow-center/query-instance', icon: 'FileSearch' },
          { key: 'wf-task-query', label: '任务查询', path: '/workflow-center/query-participant-workItem', icon: 'ListChecks' },
        ],
      },
    ],
  },
  {
    id: 'basics',
    name: '客户档案',
    shortDesc: '客户四级分层与 360° 全景、渠道伙伴、在保资产与产品库',
    icon: 'Database',
    color: 'from-emerald-500 to-emerald-500',
    inPrimaryNav: true,
    defaultPath: '/application/basics/CustomerOperationManage',
    featureKey: 'basics.customer',
    sidebar: [
      {
        key: 'bas-crm',
        label: '客户管理',
        icon: 'UsersRound',
        children: [
          { key: 'CustomerOperationManage', label: '客户运营与 360°', path: '/application/basics/CustomerOperationManage', icon: 'UsersRound', featureKey: 'basics.customerOp' },
          { key: 'clientArchive', label: '客户档案', path: '/application/basics/clientArchive', icon: 'Building2', featureKey: 'basics.customer' },
          { key: 'channelManage', label: '渠道档案', path: '/application/basics/channelManage', icon: 'HeartHandshake', featureKey: 'basics.channel' },
          { key: 'lx_client_property', label: '客户资产台账', path: '/application/basics/application-list/lx_client_property', icon: 'HardDrive', featureKey: 'basics.asset' },
        ],
      },
      {
        key: 'bas-master',
        label: '供应链主数据',
        icon: 'Package',
        children: [
          { key: 'lx_supplier_info', label: '供应商档案', path: '/application/basics/application-list/lx_supplier_info', icon: 'Truck', featureKey: 'commerce.purchase' },
          { key: 'lx_product_info', label: '产品库档案', path: '/application/basics/application-list/lx_product_info', icon: 'Package', featureKey: 'basics.customer' },
        ],
      },
    ],
  },
  {
    id: 'sales',
    name: '销售管理',
    shortDesc: '三栏手风琴项目七步法、线索池转化、毛利红线审批与商机预警',
    icon: 'TrendingUp',
    color: 'from-violet-500 to-violet-500',
    inPrimaryNav: true,
    defaultPath: '/application/sales/projectManage',
    featureKey: 'sales.projects',
    sidebar: [
      {
        key: 'sales-core',
        label: '打单工作台',
        icon: 'FolderKanban',
        children: [
          { key: 'projectManage', label: '项目管理', path: '/application/sales/projectManage', icon: 'FolderKanban', featureKey: 'sales.projects' },
          { key: 'projectClueManage', label: '线索管理', path: '/application/sales/projectClueManage', icon: 'Flame', featureKey: 'sales.leads' },
          { key: 'priceApprovalAnalysis', label: '价格审批', path: '/application/sales/priceApprovalAnalysis', icon: 'BadgePercent', featureKey: 'sales.priceApproval' },
          { key: 'salesLoanShortcut', label: '项目借测', path: '/application/commerce/loanContractsOverview', icon: 'ArrowLeftRight', featureKey: 'commerce.loan' },
          { key: 'salesTestShortcut', label: '技术测试工单', path: '/application/consign/projectTestOverview', icon: 'FlaskConical', featureKey: 'consign.pmpDelivery' },
        ],
      },
      {
        key: 'sales-insight',
        label: '管道洞察',
        icon: 'BarChart2',
        children: [
          { key: 'projectTargetStep', label: '阶段与目标进度', path: '/application/sales/projectTargetStep', icon: 'Milestone', featureKey: 'sales.projects' },
          { key: 'productDistributionWarn', label: '产品分布与预警', path: '/application/sales/productDistributionWarn', icon: 'AlertTriangle', featureKey: 'sales.projects' },
        ],
      },
    ],
  },
  {
    id: 'commerce',
    name: '商务管理',
    shortDesc: '销售合同 9 联履约与制式签章、上游采购订单及财务核销开票',
    icon: 'BriefcaseBusiness',
    color: 'from-amber-500 to-amber-500',
    inPrimaryNav: true,
    defaultPath: '/application/commerce/contractsOverview',
    featureKey: 'commerce.salesContract',
    sidebar: [
      {
        key: 'com-contracts',
        label: '合同履约',
        icon: 'FileSignature',
        children: [
          { key: 'contractsOverview', label: '销售合同', path: '/application/commerce/contractsOverview', icon: 'FileBarChart2', featureKey: 'commerce.salesContract' },
          { key: 'purchaseContractsOverview', label: '采购合同', path: '/application/commerce/purchaseContractsOverview', icon: 'ShoppingBag', featureKey: 'commerce.purchase' },
          { key: 'loanContractsOverview', label: '销售借测', path: '/application/commerce/loanContractsOverview', icon: 'ArrowLeftRight', featureKey: 'commerce.loan' },
        ],
      },
      {
        key: 'com-finance',
        label: '资金与开票',
        icon: 'Landmark',
        featureKey: 'commerce.finance',
        children: [
          { key: 'lx_receipt_list', label: '收付款流水', path: '/application/commerce/application-list/lx_receipt_list', icon: 'ArrowUpDown' },
          { key: 'lx_receipt_check_list', label: '收款核销', path: '/application/commerce/application-list/lx_receipt_check_list', icon: 'Wallet' },
          { key: 'lx_pay_orders', label: '付款核销', path: '/application/commerce/application-list/lx_pay_orders', icon: 'CreditCard' },
          { key: 'lx_invoice_list', label: '开票管理', path: '/application/commerce/application-list/lx_invoice_list', icon: 'FileCheck2' },
        ],
      },
    ],
  },
  {
    id: 'consign',
    name: '交付服务',
    shortDesc: 'PMP 7 步极简交付与测试、企微截图 400 工单及 MSP 技服打通',
    icon: 'PackageCheck',
    color: 'from-cyan-500 to-cyan-500',
    inPrimaryNav: true,
    defaultPath: '/application/consign/projectDeliveryOverview',
    featureKey: 'consign.pmpDelivery',
    sidebar: [
      { key: 'projectDeliveryOverview', label: '项目交付', path: '/application/consign/projectDeliveryOverview', icon: 'Rocket', featureKey: 'consign.pmpDelivery' },
      { key: 'projectTestOverview', label: '项目测试', path: '/application/consign/projectTestOverview', icon: 'FlaskConical', featureKey: 'consign.pmpDelivery' },
      { key: 'serviceManagementOverview', label: '400 与 MSP 服务', path: '/application/consign/serviceManagementOverview', icon: 'LifeBuoy', tag: 'MSP', featureKey: 'consign.ticket400' },
      { key: 'projectServiceOverview', label: '交付服务分析', path: '/application/consign/projectServiceOverview', icon: 'Gauge', featureKey: 'consign.pmpDelivery' },
    ],
  },
  {
    id: 'operation',
    name: '经营管理',
    shortDesc: '维保过保续费三栏追踪、2×10 上游原厂矩阵、客户与渠道经营',
    icon: 'RefreshCw',
    color: 'from-rose-500 to-rose-500',
    inPrimaryNav: true,
    defaultPath: '/application/operation/renewProjectManage',
    featureKey: 'operation.renewal',
    sidebar: [
      { key: 'renewProjectManage', label: '续费项目', path: '/application/operation/renewProjectManage', icon: 'RefreshCcw', featureKey: 'operation.renewal' },
      { key: 'productManagementOperations', label: '产品原厂矩阵', path: '/application/operation/productManagementOperations', icon: 'Cpu', tag: '原厂', featureKey: 'operation.brandMatrix' },
      { key: 'customerManageOperation', label: '客户经营', path: '/application/operation/customerManageOperation', icon: 'HeartHandshake', featureKey: 'operation.brandMatrix' },
      { key: 'channelOperation', label: '渠道经营', path: '/application/operation/channelOperation', icon: 'GitBranch', featureKey: 'basics.channel' },
    ],
  },
  {
    id: 'analysis',
    name: '目标分析',
    shortDesc: '销售与 KA 目标倒推沙盘、三级透视经营报表与 KPI 行为自动考核',
    icon: 'BarChart3',
    color: 'from-indigo-500 to-indigo-500',
    inPrimaryNav: true,
    defaultPath: '/application/target/application-list/lx_sales_target',
    sidebar: [
      {
        key: 'dec-target',
        label: '目标倒推',
        icon: 'Target',
        featureKey: 'target.management',
        children: [
          { key: 'lx_sales_target', label: '销售业绩目标', path: '/application/target/application-list/lx_sales_target', icon: 'Crosshair' },
          { key: 'lx_client_target', label: 'KA 客户目标', path: '/application/target/application-list/lx_client_target', icon: 'Building' },
          { key: 'lx_target_ratio', label: '季度权重比例', path: '/application/target/application-list/lx_target_ratio', icon: 'PieChart' },
        ],
      },
      {
        key: 'dec-bi',
        label: '经营分析',
        icon: 'BarChart3',
        featureKey: 'analysis.bi',
        children: [
          { key: 'realtimeProgress', label: '实时进度报表', path: '/application/analysis/realtimeProgress', icon: 'Activity', tag: 'LIVE' },
          { key: 'salesBoardQuarterlyStatistics', label: '销售目标分析', path: '/application/analysis/salesBoardQuarterlyStatistics', icon: 'BarChart3' },
          { key: 'originalTargetStatistics', label: '原厂目标分析', path: '/application/analysis/originalTargetStatistics', icon: 'Factory' },
          { key: 'strategicProductsStatistics', label: '战略目标分析', path: '/application/analysis/strategicProductsStatistics', icon: 'Gem' },
          { key: 'customerOperationPortal', label: '客户经营分析', path: '/application/analysis/customerOperationPortal', icon: 'LineChart' },
          { key: 'productOperation', label: '产品经营分析', path: '/application/analysis/productOperation', icon: 'AreaChart' },
          { key: 'channelAnalytics', label: '渠道经营分析', path: '/application/analysis/channelAnalytics', icon: 'PieChart', featureKey: 'basics.channel' },
        ],
      },
      {
        key: 'dec-kpi',
        label: 'KPI 绩效',
        icon: 'Award',
        featureKey: 'kpi.builder',
        children: [
          { key: 'lx_performance_protocol', label: '绩效考核与取数', path: '/application/kpi/application-list/lx_performance_protocol', icon: 'Award' },
          { key: 'lx_performance_model', label: 'KPI 指标库组装', path: '/application/kpi/application-list/lx_performance_model', icon: 'FileSpreadsheet' },
        ],
      },
    ],
  },
  {
    id: 'hr',
    name: '人事人才',
    shortDesc: '员工入离全周期档案、证书薪绩荣誉留底、多维能力贡献测评、九宫格盘点与岗位人才画像',
    icon: 'Users',
    color: 'from-teal-500 to-teal-500',
    inPrimaryNav: true,
    defaultPath: '/application/hr/employeeArchive',
    sidebar: [
      {
        key: 'hr-org-group',
        label: '组织与假勤薪酬',
        icon: 'Contact',
        featureKey: 'hr.core',
        children: [
          { key: 'hrEmployeeArchive', label: '员工全周期档案', path: '/application/hr/employeeArchive', icon: 'Contact', featureKey: 'hr.core' },
          { key: 'hrRecruitment', label: '招聘与画像选才', path: '/application/hr/recruitment', icon: 'UserPlus', featureKey: 'hr.core' },
          { key: 'hrAttendance', label: '假勤管理', path: '/application/hr/attendance', icon: 'CalendarClock', featureKey: 'hr.core' },
          { key: 'hrCompensation', label: '薪酬与调薪', path: '/application/hr/compensation', icon: 'Wallet', featureKey: 'hr.core' },
        ],
      },
      {
        key: 'hr-talent-group',
        label: '测评与盘点画像',
        icon: 'Sparkles',
        featureKey: 'hr.talent',
        children: [
          { key: 'hrPerformance', label: '绩效考核', path: '/application/hr/performance', icon: 'Award', featureKey: 'hr.talent' },
          { key: 'hrCompetency', label: '能力与贡献评估', path: '/application/hr/competency', icon: 'Compass', tag: '测评', featureKey: 'hr.talent' },
          { key: 'hrTalentReview', label: '盘点与人才画像', path: '/application/hr/talentReview', icon: 'Sparkles', tag: '九宫格', featureKey: 'hr.talent' },
        ],
      },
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
  featureKey?: FeatureKey;
}

export function filterModulesByFeatures(
  features?: FeatureFlagsMap,
  disabledMenuKeys?: string[],
  orgMode?: 'distributor' | 'reseller',
  editionId?: EditionId
): AppModuleConfig[] {
  const effectiveFeatures = features
    ? getEffectiveFeaturesForOrgMode(features, orgMode, editionId)
    : undefined;
  const result: AppModuleConfig[] = [];
  const deniedSet = disabledMenuKeys && disabledMenuKeys.length ? new Set(disabledMenuKeys) : null;

  for (const mod of APP_MODULES) {
    if (effectiveFeatures && mod.featureKey && !effectiveFeatures[mod.featureKey]) continue;
    if (deniedSet && deniedSet.has(mod.id)) continue;

    // 当客户运营管理已开启时，自动隐藏重复的「客户台账」兜底入口；基础版关闭 customerOp 时才自动显示「客户台账」不断链！
    const hideClientFallback = !effectiveFeatures || Boolean(effectiveFeatures['basics.customerOp']);

    const filteredSidebar: SidebarNode[] = [];
    for (const node of mod.sidebar) {
      if (effectiveFeatures && node.featureKey && !effectiveFeatures[node.featureKey]) continue;
      if (deniedSet && deniedSet.has(node.key)) continue;
      if (isNavGroup(node)) {
        const children = node.children.filter((c) => {
          if (c.key === 'lx_client_info_fallback' && hideClientFallback) return false;
          if (effectiveFeatures && c.featureKey && !effectiveFeatures[c.featureKey]) return false;
          if (deniedSet && deniedSet.has(c.key)) return false;
          return true;
        });
        if (children.length > 0) {
          filteredSidebar.push({ ...node, children });
        }
      } else {
        if (node.key === 'lx_client_info_fallback' && hideClientFallback) continue;
        filteredSidebar.push(node);
      }
    }

    if (filteredSidebar.length === 0) continue;

    // 计算安全的默认落点，避免模块内的默认首页被关闭导致死链
    const firstLeaf = isNavGroup(filteredSidebar[0])
      ? filteredSidebar[0].children[0]
      : filteredSidebar[0];
    const allPaths = filteredSidebar.flatMap((n) => (isNavGroup(n) ? n.children.map((c) => c.path) : [n.path]));
    const safeDefault = allPaths.includes(mod.defaultPath) ? mod.defaultPath : firstLeaf.path;

    result.push({
      ...mod,
      defaultPath: safeDefault,
      sidebar: filteredSidebar,
    });
  }
  return result;
}

export function getAllFlatRoutes(
  features?: FeatureFlagsMap,
  includeAdmin = true,
  disabledMenuKeys?: string[]
): FlatRouteEntry[] {
  const modules = filterModulesByFeatures(features, disabledMenuKeys);
  const result: FlatRouteEntry[] = [];
  for (const app of modules) {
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
            featureKey: child.featureKey,
          });
        }
      } else {
        result.push({
          appId: app.id,
          appName: app.name,
          label: node.label,
          path: node.path,
          key: node.key,
          featureKey: node.featureKey,
        });
      }
    }
  }
  if (includeAdmin) {
    result.push(
      { appId: 'admin', appName: '管理后台', label: '组织与角色管理', path: '/admin/organization/orguser', key: 'admin-org' },
      { appId: 'admin', appName: '管理后台', label: '岗位管理', path: '/admin/organization/post', key: 'admin-post' },
      { appId: 'admin', appName: '管理后台', label: '菜单管理', path: '/admin/system/menu-manage', key: 'admin-menu' },
      { appId: 'admin', appName: '管理后台', label: '套餐开关与统一鉴权', path: '/admin/system/portal-auth', key: 'admin-auth' },
      { appId: 'admin', appName: '管理后台', label: '业务规则配置中心', path: '/admin/system/business-rules', key: 'admin-business-rules' },
      { appId: 'admin', appName: '管理后台', label: '流程配置中心', path: '/admin/system/workflow-studio', key: 'admin-workflow-studio' },
      { appId: 'admin', appName: '管理后台', label: '销售方法论与流程配置', path: '/admin/system/sales-methodology', key: 'admin-methodology' },
      { appId: 'admin', appName: '管理后台', label: 'AI 智能体与知识库配置', path: '/admin/system/ai-agents', key: 'admin-ai-agents' },
      { appId: 'admin', appName: '管理后台', label: '数据字典管理', path: '/admin/system/dataDictionary', key: 'admin-dict' },
      { appId: 'admin', appName: '管理后台', label: '通知与开放接口', path: '/admin/system/integration-setting', key: 'admin-connect' },
      { appId: 'admin', appName: '管理后台', label: '授权与版本升级', path: '/admin/system/license', key: 'admin-license' },
      { appId: 'admin', appName: '管理后台', label: '系统设置与审计日志', path: '/admin/system/common-setting', key: 'admin-sys' },
      { appId: 'admin', appName: '管理后台', label: '参数配置', path: '/admin/system/param-config', key: 'admin-param-config' }
    );
  }
  return result;
}

export function resolveActiveModule(pathname: string, modules: AppModuleConfig[] = APP_MODULES): AppModuleConfig {
  if (pathname.startsWith('/workflow-center')) {
    return modules.find((m) => m.id === 'workflow-center') || modules[0] || APP_MODULES[0];
  }
  const match = pathname.match(/^\/application\/([^/]+)/);
  if (match) {
    const seg = match[1];
    // 目标管理 / 经营分析 / KPI 绩效统一归口至「目标分析」决策域
    if (seg === 'target' || seg === 'analysis' || seg === 'kpi') {
      return modules.find((m) => m.id === 'analysis') || modules[0] || APP_MODULES[0];
    }
    const found = modules.find((m) => m.id === seg);
    if (found) return found;
  }
  return modules[0] || APP_MODULES[0];
}
