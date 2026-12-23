import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowRightLeft } from 'lucide-react';
import { MODULE_SCHEMAS, type ModuleSchema } from '@/mock/schemas';
import { useOAStore } from '@/store/OAStoreContext';
import { SmartDataPage } from '@/components/data/SmartDataPage';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { ProjectFormDrawer } from '@/components/forms/ProjectFormDrawer';
import { InfoReleasePage } from '@/pages/synergy/InfoReleasePage';
import { TargetRatioPage } from '@/pages/analytics/TargetRatioPage';
import { KpiManagePage } from '@/pages/analytics/KpiManagePage';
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

export const GenericModulePage: React.FC = () => {
  const { code = '' } = useParams();
  const {
    customers,
    updateCustomer,
    deleteCustomers,
    projects,
    updateProject,
    genericData,
    addGenericRecord,
    updateGenericRecord,
    deleteGenericRecords,
    pushToast,
  } = useOAStore();

  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false);
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false);

  // 专属增强业务页分派
  if (code === 'lx_info_release') return <InfoReleasePage />;
  if (code === 'lx_target_ratio') return <TargetRatioPage />;
  if (code === 'lx_performance_protocol') return <KpiManagePage />;
  if (code === 'lx_configured') return <ExternalConfigPage />;

  if (code === 'lx_client_info') {
    return (
      <>
        <SmartDataPage
          schema={CUSTOMER_SCHEMA}
          rows={customers}
          onUpdate={(id, patch) => updateCustomer(id, patch)}
          onDelete={deleteCustomers}
          customCreateAction={() => setCustomerDrawerOpen(true)}
          extraToolbarActions={
            <button
              type="button"
              onClick={() => {
                const target = customers.find((c) => c.operationStatus === '待经营');
                if (!target) {
                  pushToast('全部客户已在经营中', 'info');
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
          rows={projects}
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

  return (
    <SmartDataPage
      schema={schema}
      rows={genericData[code] || schema.rows}
      onAdd={(row) => addGenericRecord(code, row)}
      onUpdate={(id, patch) => updateGenericRecord(code, id, patch)}
      onDelete={(ids) => deleteGenericRecords(code, ids)}
    />
  );
};
