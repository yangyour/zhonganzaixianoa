import { getTodayStr } from '@/utils/date';

export const PROJECT_LOAN_STAGES = ['未开始', '设备准备', '到货确认', '测试阶段', '退还阶段', '完成'] as const;
export type ProjectLoanStage = (typeof PROJECT_LOAN_STAGES)[number] | '已作废';
export type ProjectLoanType = '渠道借测' | '公司借测';
export type ProjectLoanTestStatus = '待测试' | '测试中' | '测试成功' | '测试失败';
export type ProjectLoanApprovalStatus = '草稿' | '审批中' | '已通过' | '已驳回';
export type ProjectLoanLedgerType =
  | '押金收款核销' | '付款申请' | '厂家借测单' | '付款核销'
  | '入库单' | '出库单' | '借测退还' | '押金退还核销' | '采购退还';
export type LoanCollabStageKey = '设备准备' | '到货确认' | '测试阶段' | '退还阶段';
export const LOAN_COLLAB_STAGES: readonly { key: LoanCollabStageKey; roles: string; summary: string }[] = [
  { key: '设备准备', roles: '销售 / 售前 / 采购', summary: '确认设备型号、押金条款并指定商务、售后与财务接口人' },
  { key: '到货确认', roles: '采购 / 商务 / 财务 / 售后', summary: '核对押金到账、厂家借测发货与样机入出库 SN 签收' },
  { key: '测试阶段', roles: '售后 / 采购 / 商务', summary: '派发技术测试工单并跟进现场测试结论与报告复核' },
  { key: '退还阶段', roles: '售后 / 采购 / 财务', summary: '确认样机归还入库或退还原厂，完成押金退还核销' },
];
export const TEST_WORKORDER_STAGES = ['未开始', '需求/方案确认', '技术测试', '测试报告', '测试复核', '邮件推送', '完成'] as const;
export type TestWorkorderStage = (typeof TEST_WORKORDER_STAGES)[number];
export type TestWorkorderResult = '进行中' | '测试成功' | '测试失败';

export interface ProjectLoanItem {
  id: string; loanId: string; loanNo?: string; projectName?: string; channelName?: string;
  customerName?: string; expectedReturnDate?: string; overdueDays?: number;
  vendorBrand: string; productLine: string; productName: string; productModel: string;
  snCode: string; licenseKey: string; quantity: number; unitDeposit: number;
  warehouseStatus: '待备货' | '厂家借测中' | '已入库' | '已出库' | '已退还入库' | '已退还原厂';
  returnedAt?: string;
}
export interface ProjectLoanLedger {
  id: string; loanId: string; ledgerType: ProjectLoanLedgerType; refNo: string;
  amount: number; snCodes: string[]; operatorName: string; note: string; createdAt: string;
}
export interface LoanStageCardState {
  status: 'pending' | 'active' | 'done'; updatedAt?: string; updatedBy?: string; note?: string; owners?: string;
}
export interface LoanApprovalNode {
  step: number; role: string; approver: string; status: '已完成' | '审批中' | '待审批' | '已驳回'; time?: string; comment?: string;
}
export interface ProjectLoanRecord {
  id: string; loanNo: string; loanType: ProjectLoanType; projectId: string; projectName: string;
  channelId: string; channelName: string; customerId: string; customerName: string;
  vendorBrand: string; region: string; ownerName: string; presalesName: string;
  commerceOwner: string; aftersalesOwner: string; financeOwner: string;
  stage: ProjectLoanStage; testStatus: ProjectLoanTestStatus; approvalStatus: ProjectLoanApprovalStatus;
  workflowId: string; depositRequired: number; depositReceived: number; depositRefunded: number;
  loanDate: string; expectedReturnDate: string; actualReturnDate?: string; isReturned: boolean;
  overdueDays: number; sealed: boolean; sealedAt?: string; urgedAt?: string;
  stageCards: Record<LoanCollabStageKey, LoanStageCardState>;
  items: ProjectLoanItem[]; ledgers: ProjectLoanLedger[]; approvalTrail: LoanApprovalNode[];
  remark: string; createdAt: string;
}
export interface TechTestWorkorder {
  id: string; code: string; loanId?: string; loanNo?: string; projectName: string;
  channelId: string; channelName: string; customerName: string; vendorBrand: string; productLine: string;
  pmName: string; techOwner: string; salesOwner: string; presalesOwner: string;
  stage: TestWorkorderStage; testResult: TestWorkorderResult; isOverdue: boolean; overdueDays: number;
  planStartDate: string; planEndDate: string; plannedManDays: number;
  actualStartDate?: string; actualEndDate?: string; actualManDays: number; reportSummary?: string; reportFileName?: string; updatedAt: string;
}
export interface ListProjectLoansParams {
  stage?: ProjectLoanStage | '全部'; loanType?: ProjectLoanType | '全部';
  channelName?: string; vendorBrand?: string; onlyOverdue?: boolean; keyword?: string;
}
export interface CreateProjectLoanPayload {
  loanType: ProjectLoanType; projectName: string; channelName: string; customerName: string;
  vendorBrand: string; region: string; ownerName: string; presalesName: string;
  commerceOwner: string; aftersalesOwner: string; financeOwner: string;
  depositRequired: number; expectedReturnDate: string; remark?: string;
  items: Omit<ProjectLoanItem, 'id' | 'loanId' | 'warehouseStatus'>[];
}
export interface CreateTestWorkorderPayload {
  loanId?: string; loanNo?: string; projectName: string; channelName: string; customerName: string;
  vendorBrand: string; productLine: string; pmName: string; techOwner: string;
  salesOwner?: string; presalesOwner?: string; planStartDate: string; planEndDate: string; plannedManDays: number;
}

export function offsetDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function calcOverdueDays(expectedReturnDate: string, isReturned: boolean): number {
  if (isReturned || !expectedReturnDate) return 0;
  const diff = Math.floor(
    (new Date(getTodayStr()).getTime() - new Date(expectedReturnDate).getTime()) / 86400000
  );
  return diff > 0 ? diff : 0;
}

export function makeStageCards(
  stage: ProjectLoanStage,
  owners: { c: string; a: string; f: string }
): Record<LoanCollabStageKey, LoanStageCardState> {
  const idxMap: Record<ProjectLoanStage, number> = {
    未开始: -1, 设备准备: 0, 到货确认: 1, 测试阶段: 2, 退还阶段: 3, 完成: 4, 已作废: -1,
  };
  const cur = idxMap[stage] ?? -1;
  const keys: LoanCollabStageKey[] = ['设备准备', '到货确认', '测试阶段', '退还阶段'];
  return keys.reduce((acc, k, i) => {
    acc[k] = {
      status: cur > i ? 'done' : cur === i ? 'active' : 'pending',
      owners: i === 0 ? `商务:${owners.c}` : i === 1 ? `商务:${owners.c} / 财务:${owners.f}` : i === 2 ? `售后:${owners.a}` : `售后:${owners.a} / 财务:${owners.f}`,
      updatedAt: cur > i ? offsetDate(-(4 - i) * 3) : undefined,
      updatedBy: cur > i ? (i === 2 ? owners.a : owners.c) : undefined,
      note: cur > i ? '该阶段协同节点已核验完成' : undefined,
    };
    return acc;
  }, {} as Record<LoanCollabStageKey, LoanStageCardState>);
}

export function buildSeedLoans(): ProjectLoanRecord[] {
  const base = [
    {
      id: 'loan-1', loanNo: 'JC-202612-001', loanType: '渠道借测' as ProjectLoanType, projectId: 'pj-mr2', projectName: '迈瑞医疗全球研发网零信任接入二期',
      channelId: 'ch1', channelName: '神州数码（深圳）系统集成有限公司', customerId: 'c2', customerName: '深圳迈瑞生物医疗电子股份有限公司', vendorBrand: '深信服', region: '华南大区',
      ownerName: '陈志远', presalesName: '李嘉豪', commerceOwner: '周敏', aftersalesOwner: '何志伟', financeOwner: '林芳',
      stage: '测试阶段' as ProjectLoanStage, testStatus: '测试中' as ProjectLoanTestStatus, approvalStatus: '已通过' as ProjectLoanApprovalStatus, workflowId: 'WF-JC-261201',
      depositRequired: 48000, depositReceived: 48000, depositRefunded: 0, loanDate: offsetDate(-26), expectedReturnDate: offsetDate(-9), isReturned: false, sealed: true, sealedAt: `${offsetDate(-24)} 14:20`,
      remark: '渠道借测 2 台 aTrust-2200 零信任网关进行高并发压测验证',
      items: [{ id: 'li-1', loanId: 'loan-1', vendorBrand: '深信服', productLine: '零信任 aTrust', productName: '零信任访问控制系统', productModel: 'aTrust-2200-A', snCode: 'AT2200-2026118801', licenseKey: 'LIC-AT-99210A', quantity: 2, unitDeposit: 24000, warehouseStatus: '已出库' as const }],
      ledgers: [
        { id: 'lg-1', loanId: 'loan-1', ledgerType: '押金收款核销' as ProjectLoanLedgerType, refNo: 'SK-202612-101', amount: 48000, snCodes: [], operatorName: '林芳', note: '神州数码对公保证金已到账核销', createdAt: `${offsetDate(-25)} 11:05` },
        { id: 'lg-2', loanId: 'loan-1', ledgerType: '厂家借测单' as ProjectLoanLedgerType, refNo: 'CJ-202612-018', amount: 0, snCodes: ['AT2200-2026118801'], operatorName: '周敏', note: '向深信服华南样机库申请调拨 2 台', createdAt: `${offsetDate(-25)} 15:40` },
        { id: 'lg-3', loanId: 'loan-1', ledgerType: '入库单' as ProjectLoanLedgerType, refNo: 'RK-202612-031', amount: 0, snCodes: ['AT2200-2026118801'], operatorName: '周敏', note: '深圳总仓验收开箱入库', createdAt: `${offsetDate(-23)} 10:15` },
        { id: 'lg-4', loanId: 'loan-1', ledgerType: '出库单' as ProjectLoanLedgerType, refNo: 'CK-202612-044', amount: 0, snCodes: ['AT2200-2026118801'], operatorName: '周敏', note: '顺丰发运至迈瑞研发中心机房', createdAt: `${offsetDate(-22)} 16:30` },
      ],
    },
    {
      id: 'loan-2', loanNo: 'JC-202612-002', loanType: '渠道借测' as ProjectLoanType, projectId: 'pj-hq', projectName: '华强智造核心产线双活网络改造',
      channelId: 'ch3', channelName: '上海华信智联网络科技有限公司', customerId: 'c1', customerName: '深圳华强智造集团有限公司', vendorBrand: '华为', region: '华东大区',
      ownerName: '刘思远', presalesName: '张明远', commerceOwner: '周敏', aftersalesOwner: '赵建国', financeOwner: '林芳',
      stage: '退还阶段' as ProjectLoanStage, testStatus: '测试成功' as ProjectLoanTestStatus, approvalStatus: '已通过' as ProjectLoanApprovalStatus, workflowId: 'WF-JC-261202',
      depositRequired: 65000, depositReceived: 65000, depositRefunded: 0, loanDate: offsetDate(-35), expectedReturnDate: offsetDate(-14), isReturned: false, sealed: true, sealedAt: `${offsetDate(-33)} 09:50`,
      remark: '测试已通过客户验收，待渠道寄回核心交换机样机并退还押金',
      items: [{ id: 'li-2', loanId: 'loan-2', vendorBrand: '华为', productLine: '数通核心交换', productName: 'CloudEngine 核心交换机', productModel: 'CE6881-48S6CQ', snCode: 'HW6881-2026094412', licenseKey: 'LIC-HW-6881C', quantity: 1, unitDeposit: 65000, warehouseStatus: '已出库' as const }],
      ledgers: [
        { id: 'lg-5', loanId: 'loan-2', ledgerType: '押金收款核销' as ProjectLoanLedgerType, refNo: 'SK-202611-208', amount: 65000, snCodes: [], operatorName: '林芳', note: '渠道押金全额到账', createdAt: `${offsetDate(-34)} 10:20` },
        { id: 'lg-6', loanId: 'loan-2', ledgerType: '出库单' as ProjectLoanLedgerType, refNo: 'CK-202611-119', amount: 0, snCodes: ['HW6881-2026094412'], operatorName: '周敏', note: '样机发运完成', createdAt: `${offsetDate(-32)} 14:10` },
      ],
    },
    {
      id: 'loan-3', loanNo: 'JC-202612-003', loanType: '公司借测' as ProjectLoanType, projectId: 'pj-byd', projectName: '比亚迪精密研发图纸加密防护试点',
      channelId: 'ch2', channelName: '广州云帆数科信息技术有限公司', customerId: 'c4', customerName: '比亚迪精密制造有限公司', vendorBrand: 'IP-guard', region: '华南大区',
      ownerName: '王海洋', presalesName: '李嘉豪', commerceOwner: '周敏', aftersalesOwner: '陈小龙', financeOwner: '林芳',
      stage: '到货确认' as ProjectLoanStage, testStatus: '待测试' as ProjectLoanTestStatus, approvalStatus: '已通过' as ProjectLoanApprovalStatus, workflowId: 'WF-JC-261203',
      depositRequired: 20000, depositReceived: 20000, depositRefunded: 0, loanDate: offsetDate(-8), expectedReturnDate: offsetDate(18), isReturned: false, sealed: false,
      remark: '含 200 点临时加密授权与加密网关硬件样机',
      items: [{ id: 'li-3', loanId: 'loan-3', vendorBrand: 'IP-guard', productLine: '终端防泄密 DLP', productName: '文档加密管理服务器', productModel: 'IPG-DLP-1000', snCode: 'IPG-2026120089', licenseKey: 'IPG-TMP-200U', quantity: 1, unitDeposit: 20000, warehouseStatus: '已入库' as const }],
      ledgers: [
        { id: 'lg-7', loanId: 'loan-3', ledgerType: '押金收款核销' as ProjectLoanLedgerType, refNo: 'SK-202612-165', amount: 20000, snCodes: [], operatorName: '林芳', note: '测试保证金到账', createdAt: `${offsetDate(-7)} 09:30` },
        { id: 'lg-8', loanId: 'loan-3', ledgerType: '入库单' as ProjectLoanLedgerType, refNo: 'RK-202612-082', amount: 0, snCodes: ['IPG-2026120089'], operatorName: '周敏', note: '原厂样机已到总仓', createdAt: `${offsetDate(-5)} 15:10` },
      ],
    },
    {
      id: 'loan-4', loanNo: 'JC-202612-004', loanType: '渠道借测' as ProjectLoanType, projectId: 'pj-gf', projectName: '广发证券互联网出口 WAF 容灾选型测试',
      channelId: 'ch4', channelName: '北京中科安盾系统工程有限公司', customerId: 'c5', customerName: '广发证券股份有限公司', vendorBrand: '长亭', region: '华北大区',
      ownerName: '陈志远', presalesName: '张明远', commerceOwner: '周敏', aftersalesOwner: '何志伟', financeOwner: '林芳',
      stage: '设备准备' as ProjectLoanStage, testStatus: '待测试' as ProjectLoanTestStatus, approvalStatus: '审批中' as ProjectLoanApprovalStatus, workflowId: 'WF-JC-261204',
      depositRequired: 36000, depositReceived: 0, depositRefunded: 0, loanDate: offsetDate(-3), expectedReturnDate: offsetDate(25), isReturned: false, sealed: false,
      remark: '双机主备测试，需配置万兆光模块',
      items: [{ id: 'li-4', loanId: 'loan-4', vendorBrand: '长亭', productLine: '雷池 WAF', productName: '雷池下一代 Web 应用防火墙', productModel: 'SafeLine-WAF-8000', snCode: 'CT-WAF-20261255', licenseKey: 'CT-POC-30D', quantity: 2, unitDeposit: 18000, warehouseStatus: '厂家借测中' as const }],
      ledgers: [{ id: 'lg-9', loanId: 'loan-4', ledgerType: '付款申请' as ProjectLoanLedgerType, refNo: 'FK-202612-022', amount: 15000, snCodes: [], operatorName: '周敏', note: '向原厂支付样机调拨保证金', createdAt: `${offsetDate(-2)} 14:00` }],
    },
    {
      id: 'loan-5', loanNo: 'JC-202612-005', loanType: '渠道借测' as ProjectLoanType, projectId: 'pj-sl', projectName: '思乐数据核心边界防火墙升级 POC',
      channelId: 'ch1', channelName: '神州数码（深圳）系统集成有限公司', customerId: 'c3', customerName: '深圳市思乐数据技术有限公司', vendorBrand: '深信服', region: '华南大区',
      ownerName: '王海洋', presalesName: '李嘉豪', commerceOwner: '周敏', aftersalesOwner: '何志伟', financeOwner: '林芳',
      stage: '完成' as ProjectLoanStage, testStatus: '测试成功' as ProjectLoanTestStatus, approvalStatus: '已通过' as ProjectLoanApprovalStatus, workflowId: 'WF-JC-261119',
      depositRequired: 30000, depositReceived: 30000, depositRefunded: 30000, loanDate: offsetDate(-48), expectedReturnDate: offsetDate(-18), actualReturnDate: offsetDate(-20), isReturned: true, sealed: true, sealedAt: `${offsetDate(-46)} 11:00`,
      remark: '已完成全部测试并转签正式合同，样机退库与押金退还闭环',
      items: [{ id: 'li-5', loanId: 'loan-5', vendorBrand: '深信服', productLine: '下一代防火墙 AF', productName: '下一代防火墙', productModel: 'AF-2000-FH2130B', snCode: 'AF2000-2026103109', licenseKey: 'AF-POC-OK', quantity: 1, unitDeposit: 30000, warehouseStatus: '已退还入库' as const, returnedAt: offsetDate(-20) }],
      ledgers: [
        { id: 'lg-10', loanId: 'loan-5', ledgerType: '押金收款核销' as ProjectLoanLedgerType, refNo: 'SK-202611-088', amount: 30000, snCodes: [], operatorName: '林芳', note: '保证金到账', createdAt: `${offsetDate(-47)} 10:15` },
        { id: 'lg-11', loanId: 'loan-5', ledgerType: '借测退还' as ProjectLoanLedgerType, refNo: 'TH-202612-012', amount: 0, snCodes: ['AF2000-2026103109'], operatorName: '何志伟', note: '样机完好验收入库', createdAt: `${offsetDate(-20)} 15:20` },
        { id: 'lg-12', loanId: 'loan-5', ledgerType: '押金退还核销' as ProjectLoanLedgerType, refNo: 'TK-202612-019', amount: 30000, snCodes: [], operatorName: '林芳', note: '原路退还渠道押金', createdAt: `${offsetDate(-19)} 16:40` },
      ],
    },
    {
      id: 'loan-6', loanNo: 'JC-202612-006', loanType: '公司借测' as ProjectLoanType, projectId: 'pj-wt', projectName: '锦程数安工业网闸合规验证',
      channelId: 'ch5', channelName: '成都锦程数安科技有限公司', customerId: 'c6', customerName: '西南新能源制造研究院', vendorBrand: '文亭', region: '西南大区',
      ownerName: '林小燕', presalesName: '张明远', commerceOwner: '周敏', aftersalesOwner: '陈小龙', financeOwner: '林芳',
      stage: '未开始' as ProjectLoanStage, testStatus: '待测试' as ProjectLoanTestStatus, approvalStatus: '草稿' as ProjectLoanApprovalStatus, workflowId: '',
      depositRequired: 18000, depositReceived: 0, depositRefunded: 0, loanDate: getTodayStr(), expectedReturnDate: offsetDate(30), isReturned: false, sealed: false,
      remark: '待提交审批后向原厂调拨工控隔离网闸样机',
      items: [{ id: 'li-6', loanId: 'loan-6', vendorBrand: '文亭', productLine: '工控安全隔离', productName: '工业安全隔离网闸', productModel: 'WT-GAP-3000', snCode: '待原厂分配', licenseKey: '待激活', quantity: 1, unitDeposit: 18000, warehouseStatus: '待备货' as const }],
      ledgers: [],
    },
  ];
  return base.map((b) => ({
    ...b,
    overdueDays: calcOverdueDays(b.expectedReturnDate, b.isReturned),
    stageCards: makeStageCards(b.stage, { c: b.commerceOwner, a: b.aftersalesOwner, f: b.financeOwner }),
    approvalTrail: [
      { step: 1, role: '借测申请人', approver: b.ownerName, status: '已完成', time: `${b.loanDate} 09:30`, comment: '发起项目借测申请' },
      { step: 2, role: '部门主管审批', approver: '陈志远', status: b.approvalStatus === '草稿' ? '待审批' : b.approvalStatus === '审批中' ? '审批中' : '已完成', time: b.approvalStatus === '已通过' ? `${b.loanDate} 14:15` : undefined, comment: b.approvalStatus === '已通过' ? '同意借测，严格控制归还周期' : undefined },
      { step: 3, role: '售前技术确认', approver: b.presalesName, status: b.approvalStatus === '已通过' ? '已完成' : '待审批', time: b.approvalStatus === '已通过' ? `${b.loanDate} 16:40` : undefined, comment: b.approvalStatus === '已通过' ? '配置型号与测试方案核对无误' : undefined },
      { step: 4, role: '财务押金核销', approver: b.financeOwner, status: b.depositReceived >= b.depositRequired && b.depositRequired > 0 ? '已完成' : '待审批', time: b.depositReceived > 0 ? `${b.loanDate} 17:20` : undefined },
    ],
    createdAt: `${b.loanDate} 09:30`,
  }));
}

export function buildSeedTestWorkorders(): TechTestWorkorder[] {
  const rows: Omit<TechTestWorkorder, 'isOverdue' | 'overdueDays'>[] = [
    { id: 'tw-1', code: 'CS-202612-001', loanId: 'loan-1', loanNo: 'JC-202612-001', projectName: '迈瑞医疗全球研发网零信任接入二期', channelId: 'ch1', channelName: '神州数码（深圳）系统集成有限公司', customerName: '深圳迈瑞生物医疗电子股份有限公司', vendorBrand: '深信服', productLine: '零信任 aTrust', pmName: '赵建国', techOwner: '何志伟', salesOwner: '陈志远', presalesOwner: '李嘉豪', stage: '技术测试', testResult: '进行中', planStartDate: offsetDate(-12), planEndDate: offsetDate(-3), plannedManDays: 4, actualStartDate: offsetDate(-11), actualManDays: 3.5, reportSummary: '已完成 2000 并发隧道压测，正在验证海外分支加速节点。', updatedAt: `${offsetDate(-1)} 16:40` },
    { id: 'tw-2', code: 'CS-202612-002', loanId: 'loan-2', loanNo: 'JC-202612-002', projectName: '华强智造核心产线双活网络改造', channelId: 'ch3', channelName: '上海华信智联网络科技有限公司', customerName: '深圳华强智造集团有限公司', vendorBrand: '华为', productLine: '数通核心交换', pmName: '赵建国', techOwner: '赵建国', salesOwner: '刘思远', presalesOwner: '张明远', stage: '完成', testResult: '测试成功', planStartDate: offsetDate(-28), planEndDate: offsetDate(-15), plannedManDays: 5, actualStartDate: offsetDate(-28), actualEndDate: offsetDate(-16), actualManDays: 4.5, reportSummary: '双活倒换时间 18ms，满足产线零中断要求，客户签字认可。', updatedAt: `${offsetDate(-16)} 17:10` },
    { id: 'tw-3', code: 'CS-202612-003', loanId: 'loan-3', loanNo: 'JC-202612-003', projectName: '比亚迪精密研发图纸加密防护试点', channelId: 'ch2', channelName: '广州云帆数科信息技术有限公司', customerName: '比亚迪精密制造有限公司', vendorBrand: 'IP-guard', productLine: '终端防泄密 DLP', pmName: '陈小龙', techOwner: '陈小龙', salesOwner: '王海洋', presalesOwner: '李嘉豪', stage: '需求/方案确认', testResult: '进行中', planStartDate: offsetDate(-2), planEndDate: offsetDate(10), plannedManDays: 3, actualStartDate: offsetDate(-1), actualManDays: 1.0, reportSummary: '已对齐 CAD 2026 插件受控进程白名单。', updatedAt: `${offsetDate(-1)} 11:20` },
    { id: 'tw-4', code: 'CS-202612-004', loanId: 'loan-4', loanNo: 'JC-202612-004', projectName: '广发证券互联网出口 WAF 容灾选型测试', channelId: 'ch4', channelName: '北京中科安盾系统工程有限公司', customerName: '广发证券股份有限公司', vendorBrand: '长亭', productLine: '雷池 WAF', pmName: '何志伟', techOwner: '何志伟', salesOwner: '陈志远', presalesOwner: '张明远', stage: '未开始', testResult: '进行中', planStartDate: offsetDate(2), planEndDate: offsetDate(14), plannedManDays: 3.5, actualManDays: 0, updatedAt: `${offsetDate(-1)} 10:00` },
    { id: 'tw-5', code: 'CS-202612-005', projectName: '邦彦技术堡垒机信创适配 POC', channelId: 'ch1', channelName: '神州数码（深圳）系统集成有限公司', customerName: '邦彦技术股份有限公司', vendorBrand: '深信服', productLine: '运维审计 DAS', pmName: '陈小龙', techOwner: '陈小龙', salesOwner: '王海洋', presalesOwner: '李嘉豪', stage: '测试报告', testResult: '进行中', planStartDate: offsetDate(-10), planEndDate: offsetDate(-1), plannedManDays: 2.5, actualStartDate: offsetDate(-10), actualManDays: 3.0, reportSummary: '麒麟 V10 客户端单点登录通过，正在整理对比报告。', updatedAt: `${getTodayStr()} 09:40` },
    { id: 'tw-6', code: 'CS-202612-006', projectName: '华东新能源工控审计试点测试', channelId: 'ch3', channelName: '上海华信智联网络科技有限公司', customerName: '华东电网能源科技有限公司', vendorBrand: '文亭', productLine: '工控安全审计', pmName: '赵建国', techOwner: '何志伟', salesOwner: '刘思远', presalesOwner: '张明远', stage: '测试复核', testResult: '测试成功', planStartDate: offsetDate(-14), planEndDate: offsetDate(2), plannedManDays: 3, actualStartDate: offsetDate(-13), actualManDays: 2.5, reportSummary: 'Modbus/IEC104 协议识别准确率 99.6%，待售前总监复核。', updatedAt: `${getTodayStr()} 11:10` },
    { id: 'tw-7', code: 'CS-202612-007', loanId: 'loan-5', loanNo: 'JC-202612-005', projectName: '思乐数据核心边界防火墙升级 POC', channelId: 'ch1', channelName: '神州数码（深圳）系统集成有限公司', customerName: '深圳市思乐数据技术有限公司', vendorBrand: '深信服', productLine: '下一代防火墙 AF', pmName: '何志伟', techOwner: '何志伟', salesOwner: '王海洋', presalesOwner: '李嘉豪', stage: '邮件推送', testResult: '测试成功', planStartDate: offsetDate(-20), planEndDate: offsetDate(-6), plannedManDays: 2, actualStartDate: offsetDate(-20), actualEndDate: offsetDate(-8), actualManDays: 2.0, reportSummary: '复核通过，正准备推送最终测试报告至渠道与客户接口人。', updatedAt: `${offsetDate(-2)} 15:00` },
  ];
  return rows.map((r) => {
    const overdueDays = calcOverdueDays(r.planEndDate, r.stage === '完成');
    return { ...r, overdueDays, isOverdue: overdueDays > 0 };
  });
}
