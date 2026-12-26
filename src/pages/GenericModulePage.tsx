import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRightLeft, Lock } from 'lucide-react';
import { EDITION_PACKAGES, FEATURE_META_LIST, type FeatureKey } from '@/config/editions';
import { MODULE_SCHEMAS, type ModuleSchema } from '@/mock/schemas';
import { useOAStore } from '@/store/OAStoreContext';
import { SmartDataPage } from '@/components/data/SmartDataPage';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { ProjectFormDrawer } from '@/components/forms/ProjectFormDrawer';
import { InfoReleasePage } from '@/pages/synergy/InfoReleasePage';
import { TargetRatioPage } from '@/pages/analytics/TargetRatioPage';
import { KpiManagePage } from '@/pages/analytics/KpiManagePage';
import { SalesTargetBoardPage } from '@/pages/analytics/SalesTargetBoardPage';
import { KaClientTargetPage } from '@/pages/analytics/KaClientTargetPage';
import { CustomerAssetLedgerPage } from '@/pages/crm/CustomerAssetLedgerPage';
import { ExternalConfigPage } from '@/pages/admin/ExternalConfigPage';

const CUSTOMER_SCHEMA: ModuleSchema = {
  code: 'lx_client_info',
  title: '客户档案',
  subtitle: '全量 77 家核心企业客户 17 维度档案，支持多角色责任人、启信工商查验与转客户运营',
  apiEndpoint: '/api/v1/customers',
  statusTabs: ['全部', '明星客户', '金牛客户', '潜力客户', '常规客户'],
  statusKey: 'tier',
  columns: [
    { key: 'name', label: '客户名称' },
    { key: 'tier', label: '客户等级', type: 'badge' },
    { key: 'industry1', label: '一级行业' },
    { key: 'industry2', label: '二级行业' },
    { key: 'salesOwner', label: '销售负责人' },
    { key: 'projectOwner', label: '项目负责人' },
    { key: 'preSalesOwner', label: '售前负责人' },
    { key: 'afterSalesOwner', label: '售后负责人' },
    { key: 'operationOwner', label: '经营负责人' },
    { key: 'operationStatus', label: '经营状态', type: 'badge' },
    { key: 'coopCount', label: '合作次数' },
    { key: 'visitCount', label: '拜访次数' },
    { key: 'deliveryCount', label: '交付次数' },
    { key: 'isListed', label: '上市' },
    { key: 'projectCount', label: '项目数' },
    { key: 'lastVisitAt', label: '最近拜访', type: 'date' },
  ],
  filters: [
    { key: 'name', label: '客户名称', type: 'text' },
    { key: 'salesOwner', label: '销售负责人', type: 'text' },
    { key: 'operationStatus', label: '经营状态', type: 'select', options: ['待经营', '经营中', '运行中'] },
    { key: 'industry1', label: '一级行业', type: 'select', options: ['先进制造', '医疗健康', '新能源与汽车', '金融证券', '能源电力', '现代物流'] },
  ],
  formFields: [],
  rows: [],
};

const PROJECT_SCHEMA: ModuleSchema = {
  code: 'lx_project_list',
  title: '项目列表',
  subtitle: '全量 254 个商机与签约项目 17 维度台账，新建支持产品设备清单自动汇总预签金额',
  apiEndpoint: '/api/v1/sales/projects',
  statusTabs: ['全部', '必签', '可控', '参与'],
  statusKey: 'winStatus',
  columns: [
    { key: 'code', label: '项目编号' },
    { key: 'name', label: '项目名称' },
    { key: 'customerName', label: '客户名称' },
    { key: 'winStatus', label: '赢单状态', type: 'badge' },
    { key: 'projectStatus', label: '项目状态', type: 'badge' },
    { key: 'brand', label: '品牌', type: 'badge' },
    { key: 'riskType', label: '风险类型', type: 'badge' },
    { key: 'projectType', label: '项目类型', type: 'badge' },
    { key: 'followMode', label: '跟进方式' },
    { key: 'expectedSignDate', label: '预签日期', type: 'date' },
    { key: 'expectedAmount', label: '预签金额', type: 'currency' },
    { key: 'salesOwner', label: '销售负责人' },
    { key: 'preSalesOwner', label: '售前负责人' },
    { key: 'stage', label: '项目阶段', type: 'badge' },
    { key: 'loanStatus', label: '借测状态', type: 'badge' },
    { key: 'lastFollowAt', label: '最近跟进', type: 'date' },
  ],
  filters: [
    { key: 'customerName', label: '客户名称', type: 'text' },
    { key: 'salesOwner', label: '销售负责人', type: 'text' },
    { key: 'brand', label: '品牌', type: 'select', options: ['华为', '深信服', 'IPG', '文亭'] },
    { key: 'riskType', label: '风险类型', type: 'select', options: ['无风险', '客情风险', '商务风险', '技术风险'] },
  ],
  formFields: [],
  rows: [],
};

const GENERIC_FEATURE_MAP: Record<string, FeatureKey> = {
  lx_client_property: 'basics.asset',
  lx_sales_target: 'target.management',
  lx_client_target: 'target.management',
  lx_target_ratio: 'target.management',
  lx_performance_protocol: 'kpi.builder',
  lx_performance_model: 'kpi.builder',
  lx_expense_account: 'synergy.expense',
  lx_business_cultivate: 'synergy.expense',
  lx_receipt_list: 'commerce.finance',
  lx_receipt_check_list: 'commerce.finance',
  lx_pay_orders: 'commerce.finance',
  lx_invoice_list: 'commerce.finance',
  lx_supplier_info: 'commerce.purchase',
};

export const GenericModulePage: React.FC = () => {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const {
    user,
    editionConfig,
    isFeatureEnabled,
    canViewRecord,
    visibleCustomers,
    updateCustomer,
    deleteCustomers,
    visibleProjects,
    updateProject,
    genericData,
    addGenericRecord,
    updateGenericRecord,
    deleteGenericRecords,
    pushToast,
  } = useOAStore();

  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false);
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false);

  const requiredFeature = GENERIC_FEATURE_MAP[code];
  if (requiredFeature && !isFeatureEnabled(requiredFeature)) {
    const meta = FEATURE_META_LIST.find((f) => f.key === requiredFeature);
    const ed = EDITION_PACKAGES[editionConfig.editionId];
    return (
      <div className="flex min-h-[420px] items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-[#DCE3EE] bg-white p-7 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900">
            {meta?.label || '该业务台账'}在当前版本未启用
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            当前运行套餐：<strong className="text-slate-800">{ed.name}</strong>。关闭此模块不影响其余已开启业务闭环。
          </p>
          <div className="mt-5 flex items-center justify-center gap-2">
            <button type="button" onClick={() => navigate('/application/synergy/enterprisePortal')} className="oa-btn-ghost text-xs">
              返回企业门户
            </button>
            {user?.isAdmin && (
              <button type="button" onClick={() => navigate('/admin/system/portal-auth')} className="oa-btn-brand text-xs">
                前往套餐开关开启
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 专属增强业务页分派
  if (code === 'lx_info_release') return <InfoReleasePage />;
  if (code === 'lx_client_property') return <CustomerAssetLedgerPage />;
  if (code === 'lx_sales_target') return <SalesTargetBoardPage />;
  if (code === 'lx_client_target') return <KaClientTargetPage />;
  if (code === 'lx_target_ratio') return <TargetRatioPage />;
  if (code === 'lx_performance_protocol') return <KpiManagePage defaultTab="execute" />;
  if (code === 'lx_performance_model') return <KpiManagePage defaultTab="builder" />;
  if (code === 'lx_configured') return <ExternalConfigPage />;

  if (code === 'lx_client_info') {
    return (
      <>
        <SmartDataPage
          schema={CUSTOMER_SCHEMA}
          rows={visibleCustomers}
          onUpdate={(id, patch) => updateCustomer(id, patch)}
          onDelete={deleteCustomers}
          customCreateAction={() => setCustomerDrawerOpen(true)}
          extraToolbarActions={
            <button
              type="button"
              onClick={() => {
                const target = visibleCustomers.find((c) => c.operationStatus === '待经营');
                if (!target) {
                  pushToast('全部可见客户已在经营中', 'info');
                  return;
                }
                updateCustomer(target.id, { operationStatus: '经营中' });
              }}
              className="oa-btn-ghost h-8 text-xs"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              转运营
            </button>
          }
        />
        <CustomerFormDrawer open={customerDrawerOpen} onClose={() => setCustomerDrawerOpen(false)} />
      </>
    );
  }

  if (code === 'lx_project_list') {
    return (
      <>
        <SmartDataPage
          schema={PROJECT_SCHEMA}
          rows={visibleProjects}
          onUpdate={(id, patch) => updateProject(id, patch)}
          customCreateAction={() => setProjectDrawerOpen(true)}
        />
        <ProjectFormDrawer open={projectDrawerOpen} onClose={() => setProjectDrawerOpen(false)} />
      </>
    );
  }

  const schema = MODULE_SCHEMAS[code];
  if (!schema) {
    return (
      <div className="m-6 rounded-xl border border-[#E2E8F0] bg-white p-12 text-center text-sm text-slate-500 shadow-card">
        未找到业务模型编码：<code className="rounded bg-[#EEF3FF] px-2 py-0.5 font-mono text-[#1D46B8] ring-1 ring-[#C7D8FE]">{code}</code>
      </div>
    );
  }

  const rawRows = genericData[code] || schema.rows;
  const scopedRows = rawRows.filter((row) => {
    const owner = String(row.owner || row.salesOwner || row.creator || row.applicant || '');
    if (!owner) return true;
    return canViewRecord({ owner });
  });

  return (
    <SmartDataPage
      schema={schema}
      rows={scopedRows}
      onAdd={(row) => addGenericRecord(code, row)}
      onUpdate={(id, patch) => updateGenericRecord(code, id, patch)}
      onDelete={(ids) => deleteGenericRecords(code, ids)}
    />
  );
};
