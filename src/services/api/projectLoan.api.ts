import { API_MODE, request } from '@/services/http';
import { getNowMinuteStr, getTodayStr } from '@/utils/date';
import {
  buildSeedLoans,
  buildSeedTestWorkorders,
  calcOverdueDays,
  makeStageCards,
  offsetDate,
  PROJECT_LOAN_STAGES,
  TEST_WORKORDER_STAGES,
  type CreateProjectLoanPayload,
  type CreateTestWorkorderPayload,
  type ListProjectLoansParams,
  type LoanCollabStageKey,
  type ProjectLoanItem,
  type ProjectLoanLedger,
  type ProjectLoanLedgerType,
  type ProjectLoanRecord,
  type ProjectLoanStage,
  type ProjectLoanTestStatus,
  type TechTestWorkorder,
  type TestWorkorderResult,
  type TestWorkorderStage,
} from '@/components/commerce/projectLoanSeedData';

export {
  LOAN_COLLAB_STAGES,
  PROJECT_LOAN_STAGES,
  TEST_WORKORDER_STAGES,
  type CreateProjectLoanPayload,
  type CreateTestWorkorderPayload,
  type ListProjectLoansParams,
  type LoanApprovalNode,
  type LoanCollabStageKey,
  type LoanStageCardState,
  type ProjectLoanApprovalStatus,
  type ProjectLoanItem,
  type ProjectLoanLedger,
  type ProjectLoanLedgerType,
  type ProjectLoanRecord,
  type ProjectLoanStage,
  type ProjectLoanTestStatus,
  type ProjectLoanType,
  type TechTestWorkorder,
  type TestWorkorderResult,
  type TestWorkorderStage,
} from '@/components/commerce/projectLoanSeedData';

const LOANS_KEY = 'zhonganoa_project_loans_v1';
const TEST_WO_KEY = 'zhonganoa_tech_test_workorders_v1';
const ENDPOINTS = {
  loans: '/commerce/loans',
  loanById: (id: string) => `/commerce/loans/${encodeURIComponent(id)}`,
  loanItems: '/commerce/loan-items',
  submitApproval: (id: string) => `/commerce/loans/${encodeURIComponent(id)}/submit-approval`,
  reviewApproval: (id: string) => `/commerce/loans/${encodeURIComponent(id)}/review-approval`,
  advanceStage: (id: string) => `/commerce/loans/${encodeURIComponent(id)}/advance-stage`,
  ledgers: (id: string) => `/commerce/loans/${encodeURIComponent(id)}/ledgers`,
  seal: (id: string) => `/commerce/loans/${encodeURIComponent(id)}/seal`,
  urge: (id: string) => `/commerce/loans/${encodeURIComponent(id)}/urge`,
  testWorkorders: '/delivery/test-workorders',
  testWorkorderStage: (id: string) => `/delivery/test-workorders/${encodeURIComponent(id)}/stage`,
};

function readLoans(): ProjectLoanRecord[] {
  try {
    const raw = localStorage.getItem(LOANS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProjectLoanRecord[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((r) => ({ ...r, overdueDays: calcOverdueDays(r.expectedReturnDate, r.isReturned) }));
      }
    }
  } catch { /* ignore */ }
  const seeded = buildSeedLoans();
  writeLoans(seeded);
  return seeded;
}
function writeLoans(list: ProjectLoanRecord[]) {
  try { localStorage.setItem(LOANS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}
function readWorkorders(): TechTestWorkorder[] {
  try {
    const raw = localStorage.getItem(TEST_WO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TechTestWorkorder[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((r) => {
          const overdueDays = calcOverdueDays(r.planEndDate, r.stage === '完成');
          return { ...r, overdueDays, isOverdue: overdueDays > 0 };
        });
      }
    }
  } catch { /* ignore */ }
  const seeded = buildSeedTestWorkorders();
  writeWorkorders(seeded);
  return seeded;
}
function writeWorkorders(list: TechTestWorkorder[]) {
  try { localStorage.setItem(TEST_WO_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

function buildLoanQuery(params: ListProjectLoansParams): string {
  const qs = new URLSearchParams();
  if (params.stage && params.stage !== '全部') qs.set('stage', params.stage);
  if (params.loanType && params.loanType !== '全部') qs.set('loanType', params.loanType);
  if (params.channelName && params.channelName !== '全部') qs.set('channelName', params.channelName);
  if (params.vendorBrand && params.vendorBrand !== '全部') qs.set('vendorBrand', params.vendorBrand);
  if (params.onlyOverdue) qs.set('onlyOverdue', '1');
  if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export async function listProjectLoans(params: ListProjectLoansParams = {}) {
  const all = API_MODE === 'remote'
    ? ((await request<ProjectLoanRecord[]>(`${ENDPOINTS.loans}${buildLoanQuery(params)}`, { method: 'GET' })).data ?? [])
    : readLoans();
  const stageCounts: Record<string, number> = { 全部: all.length };
  PROJECT_LOAN_STAGES.forEach((s) => { stageCounts[s] = all.filter((r) => r.stage === s).length; });
  const kw = (params.keyword || '').trim().toLowerCase();
  const items = all.filter((r) => {
    if (params.stage && params.stage !== '全部' && r.stage !== params.stage) return false;
    if (params.loanType && params.loanType !== '全部' && r.loanType !== params.loanType) return false;
    if (params.channelName && params.channelName !== '全部' && r.channelName !== params.channelName) return false;
    if (params.vendorBrand && params.vendorBrand !== '全部' && r.vendorBrand !== params.vendorBrand) return false;
    if (params.onlyOverdue && r.overdueDays <= 0) return false;
    if (kw && !`${r.loanNo} ${r.projectName} ${r.channelName} ${r.customerName} ${r.vendorBrand} ${r.ownerName}`.toLowerCase().includes(kw)) return false;
    return true;
  });
  return {
    items, allItems: all, stageCounts,
    overdueCount: all.filter((r) => r.overdueDays > 0).length,
    totalDepositHeld: all.reduce((s, r) => s + Math.max(0, r.depositReceived - r.depositRefunded), 0),
  };
}

export async function listProjectLoanItems(params: ListProjectLoansParams = {}): Promise<ProjectLoanItem[]> {
  if (API_MODE === 'remote') {
    return (await request<ProjectLoanItem[]>(`${ENDPOINTS.loanItems}${buildLoanQuery(params)}`, { method: 'GET' })).data ?? [];
  }
  const { items } = await listProjectLoans(params);
  return items.flatMap((loan) =>
    loan.items.map((it) => ({
      ...it, loanNo: loan.loanNo, projectName: loan.projectName, channelName: loan.channelName,
      customerName: loan.customerName, expectedReturnDate: loan.expectedReturnDate, overdueDays: loan.overdueDays,
    }))
  );
}

export async function getProjectLoanDetail(id: string): Promise<ProjectLoanRecord | null> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.loanById(id), { method: 'GET' })).data ?? null;
  return readLoans().find((r) => r.id === id) || null;
}

export async function createProjectLoan(payload: CreateProjectLoanPayload): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.loans, { method: 'POST', body: JSON.stringify(payload) })).data;
  const list = readLoans();
  const today = getTodayStr();
  const id = `loan-${Date.now()}`;
  const created: ProjectLoanRecord = {
    id, loanNo: `JC-${today.slice(0, 7).replace('-', '')}-${String(list.length + 1).padStart(3, '0')}`,
    loanType: payload.loanType, projectId: `pj-${Date.now().toString(36)}`, projectName: payload.projectName.trim(),
    channelId: `ch-${Date.now().toString(36)}`, channelName: payload.channelName.trim(),
    customerId: `cus-${Date.now().toString(36)}`, customerName: payload.customerName.trim(),
    vendorBrand: payload.vendorBrand, region: payload.region || '华南大区',
    ownerName: payload.ownerName || '陈志远', presalesName: payload.presalesName || '李嘉豪',
    commerceOwner: payload.commerceOwner || '周敏', aftersalesOwner: payload.aftersalesOwner || '何志伟',
    financeOwner: payload.financeOwner || '林芳', stage: '未开始', testStatus: '待测试',
    approvalStatus: '草稿', workflowId: '', depositRequired: Math.max(0, Number(payload.depositRequired) || 0),
    depositReceived: 0, depositRefunded: 0, loanDate: today, expectedReturnDate: payload.expectedReturnDate,
    isReturned: false, overdueDays: calcOverdueDays(payload.expectedReturnDate, false), sealed: false,
    stageCards: makeStageCards('未开始', { c: payload.commerceOwner || '周敏', a: payload.aftersalesOwner || '何志伟', f: payload.financeOwner || '林芳' }),
    items: payload.items.map((it, idx) => ({ ...it, id: `li-${Date.now()}-${idx}`, loanId: id, warehouseStatus: '待备货' })),
    ledgers: [],
    approvalTrail: [
      { step: 1, role: '借测申请人', approver: payload.ownerName || '陈志远', status: '已完成', time: getNowMinuteStr(), comment: '新建项目借测单' },
      { step: 2, role: '部门主管审批', approver: '陈志远', status: '待审批' },
      { step: 3, role: '售前技术确认', approver: payload.presalesName || '李嘉豪', status: '待审批' },
      { step: 4, role: '财务押金核销', approver: payload.financeOwner || '林芳', status: '待审批' },
    ],
    remark: payload.remark?.trim() || '', createdAt: getNowMinuteStr(),
  };
  writeLoans([created, ...list]);
  return created;
}

export async function submitProjectLoanApproval(id: string): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.submitApproval(id), { method: 'POST' })).data;
  const now = getNowMinuteStr();
  let updated: ProjectLoanRecord | null = null;
  const next = readLoans().map((r) => {
    if (r.id !== id) return r;
    const isPromoting = r.approvalStatus === '审批中';
    const nextStage: ProjectLoanStage = r.stage === '未开始' ? '设备准备' : r.stage;
    const cards = nextStage !== r.stage
      ? mergeStageCards(r.stageCards, nextStage, { c: r.commerceOwner, a: r.aftersalesOwner, f: r.financeOwner })
      : r.stageCards;
    updated = {
      ...r,
      approvalStatus: isPromoting ? '已通过' : '审批中',
      workflowId: r.workflowId || `WF-JC-${Date.now().toString().slice(-6)}`,
      stage: nextStage,
      stageCards: cards,
      approvalTrail: r.approvalTrail.map((n) =>
        isPromoting
          ? (n.step <= 3 ? { ...n, status: '已完成', time: n.time || now, comment: n.comment || '审批通过' } : n)
          : (n.step === 2 ? { ...n, status: '审批中', time: now, comment: '已提交审批' } : n.status === '已驳回' ? { ...n, status: '待审批', comment: undefined } : n)
      ),
    };
    return updated;
  });
  if (!updated) throw new Error('未找到对应借测单');
  writeLoans(next);
  return updated;
}

export async function reviewProjectLoanApproval(
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  comment?: string,
  operatorName?: string
): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') {
    return (
      await request<ProjectLoanRecord>(ENDPOINTS.reviewApproval(id), {
        method: 'POST',
        body: JSON.stringify({ decision, comment, operatorName }),
      })
    ).data;
  }
  const now = getNowMinuteStr();
  let updated: ProjectLoanRecord | null = null;
  const next = readLoans().map((r) => {
    if (r.id !== id) return r;
    if (decision === 'APPROVED') {
      const nextStage: ProjectLoanStage = r.stage === '未开始' ? '设备准备' : r.stage;
      updated = {
        ...r,
        approvalStatus: '已通过',
        stage: nextStage,
        stageCards: mergeStageCards(r.stageCards, nextStage, { c: r.commerceOwner, a: r.aftersalesOwner, f: r.financeOwner }),
        approvalTrail: r.approvalTrail.map((n) =>
          n.step <= 3
            ? { ...n, status: '已完成', time: n.time || now, comment: n.step === 2 ? (comment?.trim() || `${operatorName || '主管'}审批通过`) : (n.comment || '已确认') }
            : n
        ),
      };
    } else {
      updated = {
        ...r,
        approvalStatus: '已驳回',
        approvalTrail: r.approvalTrail.map((n) =>
          n.step === 2
            ? { ...n, status: '已驳回', time: now, comment: comment?.trim() || `${operatorName || '审批人'}已驳回，请修订后重提` }
            : n
        ),
      };
    }
    return updated;
  });
  if (!updated) throw new Error('未找到对应借测单');
  writeLoans(next);
  return updated;
}

function mergeStageCards(
  existing: ProjectLoanRecord['stageCards'],
  targetStage: ProjectLoanStage,
  owners: { c: string; a: string; f: string }
): ProjectLoanRecord['stageCards'] {
  const fresh = makeStageCards(targetStage, owners);
  const keys: LoanCollabStageKey[] = ['设备准备', '到货确认', '测试阶段', '退还阶段'];
  return keys.reduce((acc, k) => {
    const prev = existing?.[k];
    const nextCard = fresh[k];
    acc[k] = {
      ...nextCard,
      owners: prev?.owners || nextCard.owners,
      updatedAt: prev?.updatedAt || (nextCard.status === 'done' ? nextCard.updatedAt : undefined),
      updatedBy: prev?.updatedBy || (nextCard.status === 'done' ? nextCard.updatedBy : undefined),
      note: prev?.note || (nextCard.status === 'done' ? nextCard.note : undefined),
    };
    return acc;
  }, {} as ProjectLoanRecord['stageCards']);
}

export async function advanceProjectLoanStage(id: string, payload: { nextStage?: ProjectLoanStage; note?: string; operatorName?: string } = {}): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.advanceStage(id), { method: 'POST', body: JSON.stringify(payload) })).data;
  const now = getNowMinuteStr();
  let updated: ProjectLoanRecord | null = null;
  const next = readLoans().map((r) => {
    if (r.id !== id) return r;
    if (r.stage === '未开始' && (r.approvalStatus === '草稿' || r.approvalStatus === '已驳回')) {
      throw new Error('请先提交并完成借测审批后再推进阶段');
    }
    const curIdx = PROJECT_LOAN_STAGES.indexOf(r.stage as (typeof PROJECT_LOAN_STAGES)[number]);
    const targetStage = payload.nextStage || PROJECT_LOAN_STAGES[Math.min(PROJECT_LOAN_STAGES.length - 1, curIdx + 1)];
    const cards = mergeStageCards(r.stageCards, targetStage, { c: r.commerceOwner, a: r.aftersalesOwner, f: r.financeOwner });
    if (r.stage in cards) {
      cards[r.stage as LoanCollabStageKey] = {
        ...cards[r.stage as LoanCollabStageKey],
        status: 'done',
        updatedAt: now,
        updatedBy: payload.operatorName || r.commerceOwner,
        note: payload.note?.trim() || '协同节点确认通过',
      };
    }
    const isDone = targetStage === '完成';
    updated = { ...r, stage: targetStage, stageCards: cards, isReturned: isDone ? true : r.isReturned, actualReturnDate: isDone ? (r.actualReturnDate || getTodayStr()) : r.actualReturnDate, overdueDays: calcOverdueDays(r.expectedReturnDate, isDone || r.isReturned) };
    return updated;
  });
  if (!updated) throw new Error('未找到对应借测单');
  writeLoans(next);
  return updated;
}

export async function sealProjectLoan(id: string): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.seal(id), { method: 'POST' })).data;
  let updated: ProjectLoanRecord | null = null;
  const next = readLoans().map((r) => (r.id === id ? (updated = { ...r, sealed: true, sealedAt: getNowMinuteStr() }) : r));
  if (!updated) throw new Error('未找到对应借测单');
  writeLoans(next);
  return updated;
}

export async function urgeProjectLoan(id: string, note = '已向渠道与售后负责人发送归还催办通知'): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.urge(id), { method: 'POST', body: JSON.stringify({ note }) })).data;
  let updated: ProjectLoanRecord | null = null;
  const next = readLoans().map((r) => (r.id === id ? (updated = { ...r, urgedAt: getNowMinuteStr(), remark: note ? `${r.remark ? `${r.remark}；` : ''}[催办 ${getTodayStr()}] ${note}` : r.remark }) : r));
  if (!updated) throw new Error('未找到对应借测单');
  writeLoans(next);
  return updated;
}

export async function createProjectLoanLedger(loanId: string, payload: { ledgerType: ProjectLoanLedgerType; refNo?: string; amount?: number; snCodes?: string[]; operatorName?: string; note?: string }): Promise<ProjectLoanRecord> {
  if (API_MODE === 'remote') return (await request<ProjectLoanRecord>(ENDPOINTS.ledgers(loanId), { method: 'POST', body: JSON.stringify(payload) })).data;
  const amount = Math.max(0, Number(payload.amount) || 0);
  const cleanSnCodes = payload.snCodes?.map((s) => s.trim()).filter(Boolean) || [];
  const moneyRequiredTypes: ProjectLoanLedgerType[] = ['押金收款核销', '押金退还核销', '付款申请', '付款核销'];
  if (moneyRequiredTypes.includes(payload.ledgerType) && amount <= 0) {
    throw new Error(`${payload.ledgerType}需填写大于 0 的金额`);
  }
  if ((payload.ledgerType === '入库单' || payload.ledgerType === '出库单') && cleanSnCodes.length === 0) {
    throw new Error(`${payload.ledgerType}请填写关联设备 SN 码`);
  }
  const now = getNowMinuteStr();
  let updated: ProjectLoanRecord | null = null;
  const next = readLoans().map((r) => {
    if (r.id !== loanId) return r;
    if (payload.ledgerType === '押金退还核销' && r.depositRefunded + amount > r.depositReceived) {
      throw new Error(`退还金额不能超过待退押金余额（¥${(r.depositReceived - r.depositRefunded).toLocaleString()}）`);
    }
    const ledger: ProjectLoanLedger = { id: `lg-${Date.now()}`, loanId, ledgerType: payload.ledgerType, refNo: payload.refNo?.trim() || `${payload.ledgerType.slice(0, 2)}-${Date.now().toString().slice(-6)}`, amount, snCodes: cleanSnCodes, operatorName: payload.operatorName || r.commerceOwner, note: payload.note?.trim() || `${payload.ledgerType}已登记`, createdAt: now };
    const depositReceived = payload.ledgerType === '押金收款核销' ? r.depositReceived + amount : r.depositReceived;
    const depositRefunded = payload.ledgerType === '押金退还核销' ? r.depositRefunded + amount : r.depositRefunded;
    const whMap: Partial<Record<ProjectLoanLedgerType, ProjectLoanItem['warehouseStatus']>> = { 厂家借测单: '厂家借测中', 入库单: '已入库', 出库单: '已出库', 借测退还: '已退还入库', 采购退还: '已退还原厂' };
    const nextWh = whMap[payload.ledgerType];
    const items = nextWh
      ? r.items.map((it, idx) => ({
          ...it,
          warehouseStatus: nextWh,
          snCode: cleanSnCodes[idx] || (it.snCode && it.snCode !== '待原厂分配' ? it.snCode : cleanSnCodes[0] || it.snCode),
          returnedAt: nextWh.includes('退还') ? getTodayStr() : it.returnedAt,
        }))
      : r.items;
    const allReturned = items.length > 0 && items.every((it) => it.warehouseStatus === '已退还入库' || it.warehouseStatus === '已退还原厂');
    const isReturned = r.isReturned || allReturned;
    const depositSettled = (r.depositRequired === 0 || depositReceived >= r.depositRequired) && depositRefunded >= depositReceived;
    const stage: ProjectLoanStage = allReturned && depositSettled ? '完成' : r.stage;
    updated = {
      ...r, depositReceived, depositRefunded, items, isReturned,
      actualReturnDate: isReturned ? (r.actualReturnDate || getTodayStr()) : r.actualReturnDate,
      overdueDays: calcOverdueDays(r.expectedReturnDate, isReturned), stage,
      approvalTrail: r.approvalTrail.map((n) => (n.step === 4 && depositReceived >= r.depositRequired && r.depositRequired > 0 ? { ...n, status: '已完成', time: now, comment: '押金收款核销完成' } : n)),
      stageCards: stage === '完成' ? mergeStageCards(r.stageCards, '完成', { c: r.commerceOwner, a: r.aftersalesOwner, f: r.financeOwner }) : r.stageCards,
      ledgers: [ledger, ...r.ledgers],
    };
    return updated;
  });
  if (!updated) throw new Error('未找到对应借测单');
  writeLoans(next);
  return updated;
}

export async function listTestWorkorders(params: { stage?: TestWorkorderStage | '全部'; loanId?: string; keyword?: string; onlyOverdue?: boolean } = {}) {
  const qs = new URLSearchParams();
  if (params.stage && params.stage !== '全部') qs.set('stage', params.stage);
  if (params.loanId) qs.set('loanId', params.loanId);
  if (params.onlyOverdue) qs.set('onlyOverdue', '1');
  if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
  const qStr = qs.toString();
  const all = API_MODE === 'remote'
    ? ((await request<TechTestWorkorder[]>(`${ENDPOINTS.testWorkorders}${qStr ? `?${qStr}` : ''}`, { method: 'GET' })).data ?? [])
    : readWorkorders();
  const stageCounts: Record<string, number> = { 全部: all.length };
  TEST_WORKORDER_STAGES.forEach((s) => { stageCounts[s] = all.filter((r) => r.stage === s).length; });
  const kw = (params.keyword || '').trim().toLowerCase();
  const items = all.filter((r) => {
    if (params.stage && params.stage !== '全部' && r.stage !== params.stage) return false;
    if (params.loanId && r.loanId !== params.loanId) return false;
    if (params.onlyOverdue && !r.isOverdue) return false;
    if (kw && !`${r.code} ${r.projectName} ${r.channelName} ${r.customerName} ${r.productLine} ${r.pmName} ${r.techOwner}`.toLowerCase().includes(kw)) return false;
    return true;
  });
  return { items, allItems: all, stageCounts, overdueCount: all.filter((r) => r.isOverdue).length };
}

export async function createTestWorkorder(payload: CreateTestWorkorderPayload): Promise<TechTestWorkorder> {
  if (API_MODE === 'remote') return (await request<TechTestWorkorder>(ENDPOINTS.testWorkorders, { method: 'POST', body: JSON.stringify(payload) })).data;
  const list = readWorkorders();
  const today = getTodayStr();
  const created: TechTestWorkorder = {
    id: `tw-${Date.now()}`, code: `CS-${today.slice(0, 7).replace('-', '')}-${String(list.length + 1).padStart(3, '0')}`,
    loanId: payload.loanId, loanNo: payload.loanNo, projectName: payload.projectName.trim(),
    channelId: `ch-${Date.now().toString(36)}`, channelName: payload.channelName.trim(), customerName: payload.customerName.trim(),
    vendorBrand: payload.vendorBrand, productLine: payload.productLine.trim() || payload.vendorBrand,
    pmName: payload.pmName || '赵建国', techOwner: payload.techOwner || '何志伟',
    salesOwner: payload.salesOwner || '陈志远', presalesOwner: payload.presalesOwner || '李嘉豪',
    stage: '未开始', testResult: '进行中', planStartDate: payload.planStartDate || today,
    planEndDate: payload.planEndDate || offsetDate(10), plannedManDays: Math.max(0.5, Number(payload.plannedManDays) || 2),
    actualManDays: 0, overdueDays: 0, isOverdue: false, updatedAt: getNowMinuteStr(),
  };
  writeWorkorders([created, ...list]);
  if (payload.loanId) writeLoans(readLoans().map((l) => (l.id === payload.loanId ? { ...l, testStatus: '测试中' } : l)));
  return created;
}

export async function advanceTestWorkorderStage(id: string, payload: { nextStage?: TestWorkorderStage; testResult?: TestWorkorderResult; actualManDays?: number; actualStartDate?: string; actualEndDate?: string; reportSummary?: string; reportFileName?: string }): Promise<TechTestWorkorder> {
  if (API_MODE === 'remote') return (await request<TechTestWorkorder>(ENDPOINTS.testWorkorderStage(id), { method: 'PUT', body: JSON.stringify(payload) })).data;
  let updated: TechTestWorkorder | null = null;
  const next = readWorkorders().map((r) => {
    if (r.id !== id) return r;
    const curIdx = TEST_WORKORDER_STAGES.indexOf(r.stage);
    const stage = payload.nextStage || TEST_WORKORDER_STAGES[Math.min(TEST_WORKORDER_STAGES.length - 1, curIdx + 1)];
    const testResult = payload.testResult || (stage === '完成' && r.testResult === '进行中' ? '测试成功' : r.testResult);
    const overdueDays = calcOverdueDays(r.planEndDate, stage === '完成');
    updated = { ...r, stage, testResult, actualManDays: payload.actualManDays !== undefined ? Math.max(0, Number(payload.actualManDays) || 0) : r.actualManDays, actualStartDate: payload.actualStartDate ?? (r.actualStartDate || getTodayStr()), actualEndDate: payload.actualEndDate ?? (stage === '完成' ? getTodayStr() : r.actualEndDate), reportSummary: payload.reportSummary !== undefined ? payload.reportSummary : r.reportSummary, reportFileName: payload.reportFileName !== undefined ? payload.reportFileName : r.reportFileName, overdueDays, isOverdue: overdueDays > 0, updatedAt: getNowMinuteStr() };
    return updated;
  });
  if (!updated) throw new Error('未找到对应技术测试工单');
  writeWorkorders(next);
  const done = updated as TechTestWorkorder;
  if (done.loanId) {
    const mapped: ProjectLoanTestStatus = done.testResult === '测试成功' ? '测试成功' : done.testResult === '测试失败' ? '测试失败' : '测试中';
    writeLoans(readLoans().map((l) => (l.id === done.loanId ? { ...l, testStatus: mapped } : l)));
  }
  return done;
}
