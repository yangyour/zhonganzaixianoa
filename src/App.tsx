import React, { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { OAStoreProvider, useOAStore } from '@/store/OAStoreContext';
import { HRStoreProvider } from '@/store/HRStoreContext';
import { ErrorBoundary, ForbiddenPage, NotFoundPage, RouteFallback } from '@/components/common/ErrorBoundary';
import { AntdThemeProvider } from '@/components/ui/AntdThemeProvider';
import { LoginPage } from '@/pages/LoginPage';
import { EDITION_PACKAGES, FEATURE_META_LIST, type FeatureKey } from '@/config/editions';
import { lazyNamed } from '@/utils/lazyRetry';

const AppShell = lazyNamed(() => import('@/components/layout/AppShell'), 'AppShell');
const AdminShell = lazyNamed(() => import('@/components/layout/AdminShell'), 'AdminShell');
const WorkflowCenterPage = lazyNamed(() => import('@/pages/workflow/WorkflowCenterPage'), 'WorkflowCenterPage');
const StartWorkflowPage = lazyNamed(() => import('@/pages/workflow/StartWorkflowPage'), 'StartWorkflowPage');
const EnterprisePortalPage = lazyNamed(() => import('@/pages/synergy/EnterprisePortalPage'), 'EnterprisePortalPage');
const AiAssistantPage = lazyNamed(() => import('@/pages/synergy/AiAssistantPage'), 'AiAssistantPage');
const WorkReportDashboardPage = lazyNamed(() => import('@/pages/synergy/WorkReportDashboardPage'), 'WorkReportDashboardPage');
const RoleDashboardPage = lazyNamed(() => import('@/pages/synergy/RoleDashboardPage'), 'RoleDashboardPage');
const CustomerOperationPage = lazyNamed(() => import('@/pages/crm/CustomerOperationPage'), 'CustomerOperationPage');
const CustomerArchivePage = lazyNamed(() => import('@/pages/crm/CustomerArchivePage'), 'CustomerArchivePage');
const ChannelManagePage = lazyNamed(() => import('@/pages/channel/ChannelManagePage'), 'ChannelManagePage');
const ChannelAnalyticsPage = lazyNamed(() => import('@/pages/channel/ChannelAnalyticsPage'), 'ChannelAnalyticsPage');
const SalesLeadsPage = lazyNamed(() => import('@/pages/crm/SalesLeadsPage'), 'SalesLeadsPage');
const SalesProjectBoardPage = lazyNamed(() => import('@/pages/crm/SalesProjectBoardPage'), 'SalesProjectBoardPage');
const ProjectTargetStepPage = lazyNamed(() => import('@/pages/crm/SalesAnalyticsPages'), 'ProjectTargetStepPage');
const ProjectFeatureItemPage = lazyNamed(() => import('@/pages/crm/SalesAnalyticsPages'), 'ProjectFeatureItemPage');
const ProductDistributionWarnPage = lazyNamed(() => import('@/pages/crm/SalesAnalyticsPages'), 'ProductDistributionWarnPage');
const OverviewHubPage = lazyNamed(() => import('@/pages/crm/OverviewHubPage'), 'OverviewHubPage');
const SalesContractBoardPage = lazyNamed(() => import('@/pages/commerce/SalesContractBoardPage'), 'SalesContractBoardPage');
const PurchaseContractBoardPage = lazyNamed(() => import('@/pages/commerce/PurchaseContractBoardPage'), 'PurchaseContractBoardPage');
const PmpDeliveryBoardPage = lazyNamed(() => import('@/pages/consign/PmpDeliveryBoardPage'), 'PmpDeliveryBoardPage');
const ServiceTicketHubPage = lazyNamed(() => import('@/pages/consign/ServiceTicketHubPage'), 'ServiceTicketHubPage');
const RenewProjectBoardPage = lazyNamed(() => import('@/pages/operation/RenewProjectBoardPage'), 'RenewProjectBoardPage');
const ProductBrandOperationPage = lazyNamed(() => import('@/pages/operation/ProductBrandOperationPage'), 'ProductBrandOperationPage');
const DeliveryServiceAnalyticsPage = lazyNamed(() => import('@/pages/analytics/DeliveryServiceAnalyticsPage'), 'DeliveryServiceAnalyticsPage');
const BusinessAnalyticsPage = lazyNamed(() => import('@/pages/analytics/BusinessAnalyticsPage'), 'BusinessAnalyticsPage');
const RealtimeProgressReportPage = lazyNamed(() => import('@/pages/analytics/RealtimeProgressReportPage'), 'RealtimeProgressReportPage');
const CommandScreenPage = lazyNamed(() => import('@/pages/screen/CommandScreenPage'), 'CommandScreenPage');
const AdminOrgPage = lazyNamed(() => import('@/pages/admin/AdminOrgPage'), 'AdminOrgPage');
const AdminSystemPage = lazyNamed(() => import('@/pages/admin/AdminSystemPage'), 'AdminSystemPage');
const GenericModulePage = lazyNamed(() => import('@/pages/GenericModulePage'), 'GenericModulePage');
const EmployeeArchivePage = lazyNamed(() => import('@/pages/hr/HrCoreOperationsPages'), 'EmployeeArchivePage');
const RecruitmentPage = lazyNamed(() => import('@/pages/hr/HrCoreOperationsPages'), 'RecruitmentPage');
const AttendancePage = lazyNamed(() => import('@/pages/hr/HrCoreOperationsPages'), 'AttendancePage');
const CompensationPage = lazyNamed(() => import('@/pages/hr/HrCoreOperationsPages'), 'CompensationPage');
const HrPerformancePage = lazyNamed(() => import('@/pages/hr/HrPerformanceAndCompetencyPages'), 'HrPerformancePage');
const CompetencyAssessPage = lazyNamed(() => import('@/pages/hr/HrPerformanceAndCompetencyPages'), 'CompetencyAssessPage');
const TalentReviewPortraitPage = lazyNamed(() => import('@/pages/hr/TalentReviewPortraitPage'), 'TalentReviewPortraitPage');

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

const FeatureRouteGuard: React.FC<{ featureKey: FeatureKey; children: React.ReactElement }> = ({
  featureKey,
  children,
}) => {
  const { isFeatureEnabled, editionConfig, user } = useOAStore();
  const navigate = useNavigate();

  if (isFeatureEnabled(featureKey)) return children;

  const meta = FEATURE_META_LIST.find((f) => f.key === featureKey);
  const edition = EDITION_PACKAGES[editionConfig.editionId];

  return (
    <div className="flex min-h-[420px] items-center justify-center p-6">
      <div className="max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-7 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-bold text-slate-900">
          {meta?.label || '该功能模块'}在当前版本未启用
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          当前运行套餐：<strong className="text-slate-800">{edition.name}</strong>。
          {meta?.bypassNote || '关闭此模块不会影响其余已启用模块的业务闭环流转。'}
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-ghost text-xs"
          >
            返回企业门户
          </button>
          {user?.isAdmin && (
            <button
              type="button"
              onClick={() => navigate('/admin/system/portal-auth')}
              className="oa-btn-brand text-xs"
            >
              前往商业套餐与开关开启
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AntdThemeProvider>
    <ErrorBoundary>
      <OAStoreProvider>
        <HRStoreProvider>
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
                <Route path="/application/synergy/aiAssistant" element={<AiAssistantPage />} />
                <Route
                  path="/application/synergy/workReportDashboard"
                  element={
                    <FeatureRouteGuard featureKey="synergy.dailyReport">
                      <WorkReportDashboardPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/synergy/salesPersonalPortal"
                  element={
                    <FeatureRouteGuard featureKey="synergy.roleDashboards">
                      <RoleDashboardPage role="sales" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/synergy/preSalesPersonalPortal"
                  element={
                    <FeatureRouteGuard featureKey="synergy.roleDashboards">
                      <RoleDashboardPage role="presales" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/synergy/afterSalesPersonalPortal"
                  element={
                    <FeatureRouteGuard featureKey="synergy.roleDashboards">
                      <RoleDashboardPage role="aftersales" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/synergy/businessPersonalBoard"
                  element={
                    <FeatureRouteGuard featureKey="synergy.roleDashboards">
                      <RoleDashboardPage role="business" />
                    </FeatureRouteGuard>
                  }
                />

                {/* 3. 基础档案定制看板（含渠道档案） */}
                <Route
                  path="/application/basics/CustomerOperationManage"
                  element={
                    <FeatureRouteGuard featureKey="basics.customerOp">
                      <CustomerOperationPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/basics/clientArchive"
                  element={
                    <FeatureRouteGuard featureKey="basics.customer">
                      <CustomerArchivePage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/basics/channelManage"
                  element={
                    <FeatureRouteGuard featureKey="basics.channel">
                      <ChannelManagePage mode="archive" />
                    </FeatureRouteGuard>
                  }
                />

                {/* 4. 销售管理定制驾驶舱 */}
                <Route
                  path="/application/sales/projectClueManage"
                  element={
                    <FeatureRouteGuard featureKey="sales.leads">
                      <SalesLeadsPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/sales/projectManage"
                  element={
                    <FeatureRouteGuard featureKey="sales.projects">
                      <SalesProjectBoardPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/sales/priceApprovalAnalysis"
                  element={
                    <FeatureRouteGuard featureKey="sales.priceApproval">
                      <OverviewHubPage hub="priceApproval" />
                    </FeatureRouteGuard>
                  }
                />
                <Route path="/application/sales/projectTargetStep" element={<ProjectTargetStepPage />} />
                <Route path="/application/sales/projectFeatureItem" element={<ProjectFeatureItemPage />} />
                <Route path="/application/sales/productDistributionWarn" element={<ProductDistributionWarnPage />} />

                {/* 5. 商务管理总览（销售合同 6 节点执行看板 + 采购合同 + 默认关闭的借测模块） */}
                <Route
                  path="/application/commerce/contractsOverview"
                  element={
                    <FeatureRouteGuard featureKey="commerce.salesContract">
                      <SalesContractBoardPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/commerce/purchaseContractsOverview"
                  element={
                    <FeatureRouteGuard featureKey="commerce.purchase">
                      <PurchaseContractBoardPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/commerce/loanContractsOverview"
                  element={
                    <FeatureRouteGuard featureKey="commerce.loan">
                      <OverviewHubPage hub="loanContracts" />
                    </FeatureRouteGuard>
                  }
                />

                {/* 6. 交付管理总览与分析（PMP 7 步极简工作台 + 企微截图 400 / MSP 联动） */}
                <Route
                  path="/application/consign/projectTestOverview"
                  element={
                    <FeatureRouteGuard featureKey="consign.pmpDelivery">
                      <PmpDeliveryBoardPage hub="projectTest" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/consign/projectDeliveryOverview"
                  element={
                    <FeatureRouteGuard featureKey="consign.pmpDelivery">
                      <PmpDeliveryBoardPage hub="projectDelivery" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/consign/serviceManagementOverview"
                  element={
                    <FeatureRouteGuard featureKey="consign.ticket400">
                      <ServiceTicketHubPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route path="/application/consign/projectServiceOverview" element={<DeliveryServiceAnalyticsPage />} />

                {/* 7. 经营管理总览（续费三栏 + 渠道经营 + 客户经营 + 2×10 原厂矩阵） */}
                <Route
                  path="/application/operation/renewProjectManage"
                  element={
                    <FeatureRouteGuard featureKey="operation.renewal">
                      <RenewProjectBoardPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/operation/channelOperation"
                  element={
                    <FeatureRouteGuard featureKey="basics.channel">
                      <ChannelManagePage mode="operation" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/operation/customerManageOperation"
                  element={
                    <FeatureRouteGuard featureKey="operation.brandMatrix">
                      <OverviewHubPage hub="customerOp" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/operation/productManagementOperations"
                  element={
                    <FeatureRouteGuard featureKey="operation.brandMatrix">
                      <ProductBrandOperationPage />
                    </FeatureRouteGuard>
                  }
                />

                {/* 8. 经营分析（实时进度报表 + 渠道分析 + 5 大 BI 报表） */}
                <Route
                  path="/application/analysis/realtimeProgress"
                  element={
                    <FeatureRouteGuard featureKey="analysis.bi">
                      <RealtimeProgressReportPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/analysis/channelAnalytics"
                  element={
                    <FeatureRouteGuard featureKey="basics.channel">
                      <ChannelAnalyticsPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/analysis/salesBoardQuarterlyStatistics"
                  element={
                    <FeatureRouteGuard featureKey="analysis.bi">
                      <BusinessAnalyticsPage mode="salesTarget" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/analysis/originalTargetStatistics"
                  element={
                    <FeatureRouteGuard featureKey="analysis.bi">
                      <BusinessAnalyticsPage mode="originalTarget" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/analysis/strategicProductsStatistics"
                  element={
                    <FeatureRouteGuard featureKey="analysis.bi">
                      <BusinessAnalyticsPage mode="strategicTarget" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/analysis/customerOperationPortal"
                  element={
                    <FeatureRouteGuard featureKey="analysis.bi">
                      <BusinessAnalyticsPage mode="customerOp" />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/analysis/productOperation"
                  element={
                    <FeatureRouteGuard featureKey="analysis.bi">
                      <BusinessAnalyticsPage mode="productOp" />
                    </FeatureRouteGuard>
                  }
                />

                {/* 9. 轻量级人事与人才发展体系（对标北森裁剪在线学习后的 7 大轻量模块） */}
                <Route
                  path="/application/hr/employeeArchive"
                  element={
                    <FeatureRouteGuard featureKey="hr.core">
                      <EmployeeArchivePage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/hr/recruitment"
                  element={
                    <FeatureRouteGuard featureKey="hr.core">
                      <RecruitmentPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/hr/attendance"
                  element={
                    <FeatureRouteGuard featureKey="hr.core">
                      <AttendancePage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/hr/compensation"
                  element={
                    <FeatureRouteGuard featureKey="hr.core">
                      <CompensationPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/hr/performance"
                  element={
                    <FeatureRouteGuard featureKey="hr.talent">
                      <HrPerformancePage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/hr/competency"
                  element={
                    <FeatureRouteGuard featureKey="hr.talent">
                      <CompetencyAssessPage />
                    </FeatureRouteGuard>
                  }
                />
                <Route
                  path="/application/hr/talentReview"
                  element={
                    <FeatureRouteGuard featureKey="hr.talent">
                      <TalentReviewPortraitPage />
                    </FeatureRouteGuard>
                  }
                />

                {/* 10. 全应用标准台账与专项业务视图 */}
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
        </HRStoreProvider>
      </OAStoreProvider>
    </ErrorBoundary>
    </AntdThemeProvider>
  );
};

export default App;
