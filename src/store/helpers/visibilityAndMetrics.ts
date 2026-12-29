import { ACTIVE_PROJECT_STAGES, STAGE_WIN_RATE } from '@/config/salesSevenSteps';
import type { SalesMethodologyConfig } from '@/config/salesMethodology';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { API_MODE } from '@/services/http';
import type {
  CustomerAssetItem,
  CustomerRecord,
  DataScopeMode,
  HubRow,
  OverviewHubType,
  ProjectRecord,
  UserProfile,
} from '@/types/oa';
import type { SalesFunnelStageMetric } from './storeTypes';

export interface ScopedRecordLike {
  owner?: string;
  salesOwner?: string;
  preSalesOwner?: string;
  afterSalesOwner?: string;
  projectOwner?: string;
  operationOwner?: string;
  dept?: string;
}

export function canViewRecordForUser(
  me: UserProfile | null,
  roleDataScopes: Record<string, DataScopeMode> | undefined,
  record: ScopedRecordLike
): boolean {
  if (!me) return false;
  const pid = me.personaId || '';
  const scope =
    (API_MODE !== 'remote' && pid && roleDataScopes?.[pid]) ||
    me.dataScope ||
    (me.isAdmin ? 'ALL' : 'SELF_ONLY');
  if (scope === 'ALL' || me.isAdmin) return true;

  const primaryOwner = record.salesOwner || record.owner || '';
  const relatedOwners = [
    primaryOwner,
    record.owner,
    record.preSalesOwner,
    record.afterSalesOwner,
    record.projectOwner,
    record.operationOwner,
  ].filter((v): v is string => Boolean(v));

  if (scope === 'DEPT_AND_SUB') {
    if (relatedOwners.includes(me.name)) return true;
    const isLeader =
      pid === 'director' ||
      pid === 'delivery' ||
      ORG_EMPLOYEES.some((emp) => emp.manager === me.name);
    if (!isLeader) return false;
    const subordinates = ORG_EMPLOYEES.filter(
      (emp) =>
        emp.manager === me.name ||
        (emp.dept === me.department && emp.name !== me.name && emp.manager !== '向望俊')
    ).map((e) => e.name);
    return relatedOwners.some((name) => subordinates.includes(name));
  }

  if (scope === 'BUSINESS_RELATED') {
    return relatedOwners.includes(me.name);
  }

  return primaryOwner === me.name;
}

export function computeVisibleHubData(
  hubData: Record<OverviewHubType, HubRow[]>,
  isAdmin: boolean | undefined,
  canViewRecord: (record: ScopedRecordLike) => boolean,
  visibleCustomerNameSet: Set<string>
): Record<OverviewHubType, HubRow[]> {
  if (isAdmin) return hubData;
  const result = {} as Record<OverviewHubType, HubRow[]>;
  (Object.keys(hubData) as OverviewHubType[]).forEach((hub) => {
    const list = hubData[hub] || [];
    result[hub] = list.filter(
      (r) =>
        canViewRecord({ owner: r.owner, afterSalesOwner: r.pmpTechOwner }) ||
        visibleCustomerNameSet.has(r.customer)
    );
  });
  return result;
}

export function computeSalesFunnelMetrics(
  projects: ProjectRecord[],
  methodologyConfig: SalesMethodologyConfig | undefined
): SalesFunnelStageMetric[] {
  const list = projects.filter((p) => p.projectStatus !== '丢单' && p.stage !== '丢单/取消');
  return ACTIVE_PROJECT_STAGES.map((stage) => {
    const matched = list.filter((p) => p.stage === stage);
    const amountWan = Number(
      (matched.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
    );
    const customStage = methodologyConfig?.stages.find((s) => s.stageKey === stage);
    const winRate = customStage ? customStage.winRate : STAGE_WIN_RATE[stage];
    return {
      stage,
      winRate,
      count: matched.length,
      amountWan,
      weightedAmountWan: Number(((amountWan * winRate) / 100).toFixed(2)),
    };
  });
}

export function buildExpiringRenewalRows(
  customerAssets: CustomerAssetItem[],
  customers: CustomerRecord[],
  hubData: Record<OverviewHubType, HubRow[]>
): HubRow[] {
  const today = new Date('2026-12-24');
  const existing = hubData.renewProject || [];
  const created: HubRow[] = [];

  for (const asset of customerAssets) {
    const end = new Date(asset.serviceEnd);
    const diffDays = Math.round((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays > 90) continue;
    const alreadyExists = existing.some(
      (r) =>
        (r.snCode && r.snCode === asset.snCode) ||
        (r.customer === asset.customerName && r.title.includes(asset.productName.slice(0, 6)))
    );
    if (alreadyExists) continue;
    const cus = customers.find((c) => c.name === asset.customerName);
    const linkedSc = hubData.salesContracts.find((sc) => sc.code === asset.contractCode);
    const lastPremium = linkedSc?.amount ? Math.round(linkedSc.amount * 0.18) : 120000;
    created.push({
      id: `rn-auto-${Date.now()}-${created.length}`,
      code: `RPL-202612-${810 + created.length}`,
      title: `${asset.customerName.slice(0, 4)} ${asset.brand} ${asset.productName} 维保续费`,
      customer: asset.customerName,
      owner: cus?.salesOwner || '林小燕',
      amount: Math.round(lastPremium * 1.05),
      lastYearPremium: lastPremium,
      renewCount: 2,
      brand: asset.brand,
      status: diffDays <= 30 ? '必签' : diffDays <= 60 ? '可控' : '参与',
      progress: diffDays <= 30 ? 60 : 30,
      date: '2026-12-24',
      expiryDate: asset.serviceEnd,
      daysToExpiry: diffDays,
      snCode: asset.snCode,
      renewalChecks: [false, false],
      extra: `系统自动扫描临期资产（${asset.serviceEnd} 到期）派生续费商机`,
    });
  }

  return created;
}
