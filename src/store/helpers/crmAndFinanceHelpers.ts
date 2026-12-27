import { getNowMinuteStr, getTodayStr } from '@/utils/date';
import type { CustomerTransferRecord, GenericRow } from '@/types/oa';
import { prependLiveEvent } from './storePersistence';
import type { PersistedState } from './storeTypes';

export function applyCustomerClaimDecision(
  prev: PersistedState,
  requestId: string,
  decision: '已同意' | '已驳回',
  operator: string
): PersistedState {
  const now = getNowMinuteStr();
  const req = (prev.customerClaimRequests || []).find((r) => r.id === requestId);
  if (!req || req.status !== '待审批') return prev;
  const nextReqs = prev.customerClaimRequests.map((r) =>
    r.id === requestId ? { ...r, status: decision, handledAt: now } : r
  );
  const nextTasks = req.linkedTaskId
    ? prev.tasks.map((t) =>
        t.id === req.linkedTaskId
          ? {
              ...t,
              result: decision === '已同意' ? ('同意' as const) : ('驳回' as const),
              workflowStatus: decision === '已同意' ? ('已完成' as const) : ('已作废' as const),
              taskState: '已完成' as const,
              handledAt: now,
            }
          : t
      )
    : prev.tasks;

  if (decision === '已驳回') {
    return { ...prev, customerClaimRequests: nextReqs, tasks: nextTasks };
  }

  const nextCustomers = prev.customers.map((c) =>
    c.id === req.customerId ? { ...c, salesOwner: req.applicant, lastVisitAt: getTodayStr() } : c
  );
  const transferRec: CustomerTransferRecord = {
    id: `ctr-${Date.now()}`,
    customerId: req.customerId,
    customerName: req.customerName,
    fromOwner: req.currentOwner,
    toOwner: req.applicant,
    reasonType: '归属申请通过',
    syncedProjectCount: 0,
    remark: `${req.reasonType}：${req.relationDesc}`,
    operator,
    transferredAt: now,
  };
  return {
    ...prev,
    customers: nextCustomers,
    customerClaimRequests: nextReqs,
    customerTransfers: [transferRec, ...(prev.customerTransfers || [])],
    tasks: nextTasks,
  };
}

export interface HandoverCustomersPayload {
  customerIds: string[];
  fromOwner: string;
  toOwner: string;
  reasonType: CustomerTransferRecord['reasonType'];
  syncActiveProjects: boolean;
  remark: string;
}

export function applyHandoverCustomers(
  prev: PersistedState,
  payload: HandoverCustomersPayload,
  operator: string
): PersistedState {
  const now = getNowMinuteStr();
  const idSet = new Set(payload.customerIds);
  const targets = prev.customers.filter((c) => idSet.has(c.id));
  const targetNameSet = new Set(targets.map((c) => c.name));
  let syncedProjectsTotal = 0;

  const nextProjects = payload.syncActiveProjects
    ? prev.projects.map((p) => {
        if (targetNameSet.has(p.customerName) && p.projectStatus === '跟单中') {
          syncedProjectsTotal += 1;
          return { ...p, salesOwner: payload.toOwner };
        }
        return p;
      })
    : prev.projects;

  const nextCustomers = prev.customers.map((c) =>
    idSet.has(c.id) ? { ...c, salesOwner: payload.toOwner } : c
  );

  const newTransfers: CustomerTransferRecord[] = targets.map((c, idx) => ({
    id: `ctr-${Date.now()}-${idx}`,
    customerId: c.id,
    customerName: c.name,
    fromOwner: c.salesOwner || payload.fromOwner,
    toOwner: payload.toOwner,
    reasonType: payload.reasonType,
    syncedProjectCount: payload.syncActiveProjects
      ? prev.projects.filter((p) => p.customerName === c.name && p.projectStatus === '跟单中').length
      : 0,
    remark: payload.remark.trim() || `${payload.reasonType}移交至 ${payload.toOwner}`,
    operator,
    transferredAt: now,
  }));

  const nextEvents = prependLiveEvent(
    prev.liveEvents,
    '立项',
    `${payload.reasonType}：${targets.length} 家客户已交接给 ${payload.toOwner}${
      syncedProjectsTotal > 0 ? `（含 ${syncedProjectsTotal} 个在跟项目）` : ''
    }`,
    'sky'
  );

  return {
    ...prev,
    customers: nextCustomers,
    projects: nextProjects,
    customerTransfers: [...newTransfers, ...(prev.customerTransfers || [])],
    liveEvents: nextEvents,
  };
}

export function applyContractPaymentState(
  prev: PersistedState,
  contractId: string,
  actualPay: number,
  nextReceived: number,
  nextProgress: number,
  isFullyPaid: boolean,
  total: number,
  checkDocNo: string,
  operator: string,
  remark?: string
): PersistedState {
  const today = getTodayStr();
  const contract = prev.hubData.salesContracts.find((c) => c.id === contractId);
  if (!contract) return prev;

  const nextContracts = prev.hubData.salesContracts.map((c) =>
    c.id === contractId
      ? {
          ...c,
          receivedAmount: nextReceived,
          invoiceAmount: Math.max(c.invoiceAmount || 0, nextReceived),
          progress: nextProgress,
          status: isFullyPaid ? '已完成' : '进行中',
          subGroup: isFullyPaid ? '总览' : c.subGroup,
          extra: isFullyPaid
            ? '已全额核销'
            : `已回款 ${nextProgress}% · 待收 ¥${(total - nextReceived).toLocaleString('zh-CN')}`,
        }
      : c
  );

  const newReceiptRow: GenericRow = {
    id: `rcp-${Date.now()}`,
    accountName: '企业基本户（招行深圳）',
    counterparty: contract.customer,
    contractNo: contract.code,
    tradeDate: today,
    credit: actualPay,
    debit: 0,
    verifier: operator,
    summary: remark?.trim() || `${contract.title} 回款核销入账`,
  };

  const newCheckRow: GenericRow = {
    id: `rch-${Date.now()}`,
    docNo: checkDocNo,
    title: `${contract.title} 收款核销单`,
    amount: actualPay,
    creator: operator,
    createdAt: today,
    status: '已完成',
  };

  return {
    ...prev,
    hubData: { ...prev.hubData, salesContracts: nextContracts },
    genericData: {
      ...prev.genericData,
      lx_receipt_list: [newReceiptRow, ...(prev.genericData.lx_receipt_list || [])],
      lx_receipt_check_list: [newCheckRow, ...(prev.genericData.lx_receipt_check_list || [])],
    },
    liveEvents: prependLiveEvent(
      prev.liveEvents,
      '回款',
      `${contract.customer} 回款核销入账 ¥${(actualPay / 10000).toFixed(2)}万（累计回款率 ${nextProgress}%）`,
      'sky'
    ),
  };
}
