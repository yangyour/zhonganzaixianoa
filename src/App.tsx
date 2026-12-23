import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { OAStoreProvider, useOAStore } from '@/store/OAStoreContext';
import { ErrorBoundary, ForbiddenPage, NotFoundPage } from '@/components/common/ErrorBoundary';
import { LoginPage } from '@/pages/LoginPage';

const AppShell = lazy(() => import('@/components/layout/AppShell').then((m) => ({ default: m.AppShell })));
const AdminShell = lazy(() => import('@/components/layout/AdminShell').then((m) => ({ default: m.AdminShell })));
const WorkflowCenterPage = lazy(() =>
  import('@/pages/workflow/WorkflowCenterPage').then((m) => ({ default: m.WorkflowCenterPage }))
);
const StartWorkflowPage = lazy(() =>
  import('@/pages/workflow/StartWorkflowPage').then((m) => ({ default: m.StartWorkflowPage }))
);
const EnterprisePortalPage = lazy(() =>
  import('@/pages/synergy/EnterprisePortalPage').then((m) => ({ default: m.EnterprisePortalPage }))
);
const WorkReportDashboardPage = lazy(() =>
  import('@/pages/synergy/WorkReportDashboardPage').then((m) => ({ default: m.WorkReportDashboardPage }))
);
const RoleDashboardPage = lazy(() =>
  import('@/pages/synergy/RoleDashboardPage').then((m) => ({ default: m.RoleDashboardPage }))
);
const CustomerOperationPage = lazy(() =>
  import('@/pages/crm/CustomerOperationPage').then((m) => ({ default: m.CustomerOperationPage }))
);
const ChannelManagePage = lazy(() =>
  import('@/pages/channel/ChannelManagePage').then((m) => ({ default: m.ChannelManagePage }))
);
const ChannelAnalyticsPage = lazy(() =>
  import('@/pages/channel/ChannelAnalyticsPage').then((m) => ({ default: m.ChannelAnalyticsPage }))
);
const SalesLeadsPage = lazy(() =>
  import('@/pages/crm/SalesLeadsPage').then((m) => ({ default: m.SalesLeadsPage }))
);
const SalesProjectBoardPage = lazy(() =>
  import('@/pages/crm/SalesProjectBoardPage').then((m) => ({ default: m.SalesProjectBoardPage }))
);
const ProjectTargetStepPage = lazy(() =>
  import('@/pages/crm/SalesAnalyticsPages').then((m) => ({ default: m.ProjectTargetStepPage }))
);
const ProjectFeatureItemPage = lazy(() =>
  import('@/pages/crm/SalesAnalyticsPages').then((m) => ({ default: m.ProjectFeatureItemPage }))
);
const ProductDistributionWarnPage = lazy(() =>
  import('@/pages/crm/SalesAnalyticsPages').then((m) => ({ default: m.ProductDistributionWarnPage }))
);
const OverviewHubPage = lazy(() =>
  import('@/pages/crm/OverviewHubPage').then((m) => ({ default: m.OverviewHubPage }))
);
const DeliveryServiceAnalyticsPage = lazy(() =>
  import('@/pages/analytics/DeliveryServiceAnalyticsPage').then((m) => ({
    default: m.DeliveryServiceAnalyticsPage,
  }))
);
const BusinessAnalyticsPage = lazy(() =>
  import('@/pages/analytics/BusinessAnalyticsPage').then((m) => ({ default: m.BusinessAnalyticsPage }))
);
const RealtimeProgressReportPage = lazy(() =>
  import('@/pages/analytics/RealtimeProgressReportPage').then((m) => ({
    default: m.RealtimeProgressReportPage,
  }))
);
const CommandScreenPage = lazy(() =>
  import('@/pages/screen/CommandScreenPage').then((m) => ({ default: m.CommandScreenPage }))
);
const AdminOrgPage = lazy(() =>
  import('@/pages/admin/AdminOrgPage').then((m) => ({ default: m.AdminOrgPage }))
);
const AdminSystemPage = lazy(() =>
  import('@/pages/admin/AdminSystemPage').then((m) => ({ default: m.AdminSystemPage }))
);
const GenericModulePage = lazy(() =>
  import('@/pages/GenericModulePage').then((m) => ({ default: m.GenericModulePage }))
);

const RouteFallback: React.FC = () => (
  <div className="flex min-h-[320px] w-full items-center justify-center bg-[#F7F9FC] p-8">
    <div className="flex items-center gap-2.5 rounded-full border border-[#DCE3EE] bg-white px-4 py-2 text-xs font-medium text-slate-600 shadow-sm">
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#2356D8]" />
      <span>正在按需加载功能模块...</span>
    </div>
  </div>
);

const ProtectedShell: React.FC = () => {
  const { user } = useOAStore();
  if (!user) return <Navigate to="/login" replace />;
  return <AppShell />;
};

const ProtectedAdminShell: React.FC = () => {
  const { user } = useOAStore();
  if (!user) return <Navigate to="/login" replace />;
  if (!user.isAdmin) return <ForbiddenPage requiredRole="系统管理员" />;
  return <AdminShell />;
};

const ProtectedScreen: React.FC = () => {
  const { user } = useOAStore();
  if (!user) return <Navigate to="/login" replace />;
  return <CommandScreenPage />;
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <OAStoreProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/screen/command" element={<ProtectedScreen />} />

              <Route element={<ProtectedShell />}>
                <Route index element={<Navigate to="/application/synergy/enterprisePortal" replace />} />

                {/* 1. 流程中心 (8视图 + 发起流程) */}
                <Route path="/workflow-center/my-unfinished-workitem" element={<WorkflowCenterPage mode="todo" />} />
                <Route path="/workflow-center/my-unread-workitem" element={<WorkflowCenterPage mode="unread" />} />
                <Route path="/workflow-center/my-finished-workitem" element={<WorkflowCenterPage mode="finished" />} />
                <Route path="/workflow-center/my-read-workitem" element={<WorkflowCenterPage mode="read" />} />
                <Route path="/workflow-center/my-workflow" element={<WorkflowCenterPage mode="mine" />} />
                <Route path="/workflow-center/delegation-workflow" element={<WorkflowCenterPage mode="delegation" />} />
                <Route path="/workflow-center/query-instance" element={<WorkflowCenterPage mode="query-instance" />} />
                <Route path="/workflow-center/query-participant-workItem" element={<WorkflowCenterPage mode="query-task" />} />
                <Route path="/workflow-center/start-workflow" element={<StartWorkflowPage />} />

                {/* 2. 协同办公定制看板 */}
                <Route path="/application/synergy/enterprisePortal" element={<EnterprisePortalPage />} />
                <Route path="/application/synergy/workReportDashboard" element={<WorkReportDashboardPage />} />
                <Route path="/application/synergy/salesPersonalPortal" element={<RoleDashboardPage role="sales" />} />
                <Route path="/application/synergy/preSalesPersonalPortal" element={<RoleDashboardPage role="presales" />} />
                <Route path="/application/synergy/afterSalesPersonalPortal" element={<RoleDashboardPage role="aftersales" />} />
                <Route path="/application/synergy/businessPersonalBoard" element={<RoleDashboardPage role="business" />} />

                {/* 3. 基础档案定制看板（含渠道档案） */}
                <Route path="/application/basics/CustomerOperationManage" element={<CustomerOperationPage />} />
                <Route path="/application/basics/channelManage" element={<ChannelManagePage mode="archive" />} />

                {/* 4. 销售管理定制驾驶舱 */}
                <Route path="/application/sales/projectClueManage" element={<SalesLeadsPage />} />
                <Route path="/application/sales/projectManage" element={<SalesProjectBoardPage />} />
                <Route path="/application/sales/priceApprovalAnalysis" element={<OverviewHubPage hub="priceApproval" />} />
                <Route path="/application/sales/projectTargetStep" element={<ProjectTargetStepPage />} />
                <Route path="/application/sales/projectFeatureItem" element={<ProjectFeatureItemPage />} />
                <Route path="/application/sales/productDistributionWarn" element={<ProductDistributionWarnPage />} />

                {/* 5. 商务管理总览 */}
                <Route path="/application/commerce/contractsOverview" element={<OverviewHubPage hub="salesContracts" />} />
                <Route path="/application/commerce/purchaseContractsOverview" element={<OverviewHubPage hub="purchaseContracts" />} />
                <Route path="/application/commerce/loanContractsOverview" element={<OverviewHubPage hub="loanContracts" />} />

                {/* 6. 交付管理总览与分析 */}
                <Route path="/application/consign/projectTestOverview" element={<OverviewHubPage hub="projectTest" />} />
                <Route path="/application/consign/projectDeliveryOverview" element={<OverviewHubPage hub="projectDelivery" />} />
                <Route path="/application/consign/serviceManagementOverview" element={<OverviewHubPage hub="serviceManage" />} />
                <Route path="/application/consign/projectServiceOverview" element={<DeliveryServiceAnalyticsPage />} />

                {/* 7. 经营管理总览（含渠道经营） */}
                <Route path="/application/operation/renewProjectManage" element={<OverviewHubPage hub="renewProject" />} />
                <Route path="/application/operation/channelOperation" element={<ChannelManagePage mode="operation" />} />
                <Route path="/application/operation/customerManageOperation" element={<OverviewHubPage hub="customerOp" />} />
                <Route path="/application/operation/productManagementOperations" element={<OverviewHubPage hub="productOp" />} />

                {/* 8. 经营分析（实时进度报表 + 渠道分析 + 5 大 BI 报表） */}
                <Route path="/application/analysis/realtimeProgress" element={<RealtimeProgressReportPage />} />
                <Route path="/application/analysis/channelAnalytics" element={<ChannelAnalyticsPage />} />
                <Route path="/application/analysis/salesBoardQuarterlyStatistics" element={<BusinessAnalyticsPage mode="salesTarget" />} />
                <Route path="/application/analysis/originalTargetStatistics" element={<BusinessAnalyticsPage mode="originalTarget" />} />
                <Route path="/application/analysis/strategicProductsStatistics" element={<BusinessAnalyticsPage mode="strategicTarget" />} />
                <Route path="/application/analysis/customerOperationPortal" element={<BusinessAnalyticsPage mode="customerOp" />} />
                <Route path="/application/analysis/productOperation" element={<BusinessAnalyticsPage mode="productOp" />} />

                {/* 9. 全应用标准台账与专项业务视图 */}
                <Route path="/application/:app/application-list/:code" element={<GenericModulePage />} />

                <Route path="*" element={<NotFoundPage />} />
              </Route>

              {/* 10. 系统管理后台 (/admin/*，严格校验管理员身份) */}
              <Route path="/admin" element={<ProtectedAdminShell />}>
                <Route index element={<Navigate to="/admin/organization/orguser" replace />} />
                <Route path="organization" element={<Navigate to="/admin/organization/orguser" replace />} />
                <Route path="organization/:sub" element={<AdminOrgPage />} />
                <Route path="system" element={<Navigate to="/admin/system/portal-auth" replace />} />
                <Route path="system/:sub" element={<AdminSystemPage />} />
                <Route path="*" element={<Navigate to="/admin/organization/orguser" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </OAStoreProvider>
    </ErrorBoundary>
  );
};

export default App;
