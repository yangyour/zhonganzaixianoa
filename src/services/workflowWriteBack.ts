import type { FeatureKey } from '@/config/editions';
import { computeDeliveryGrade } from '@/config/salesSevenSteps';
import { getNowDateTimeStr, getTodayStr } from '@/utils/date';
import type {
  CustomerRecord,
  EditionStateConfig,
  HubRow,
  LiveActivityEvent,
  OverviewHubType,
  ProjectRecord,
  WorkflowTaskItem,
} from '@/types/oa';

/**
 * 审批终审回写协调器所需的最小状态切片
 * 与 OAStoreContext.PersistedState 结构兼容，便于独立单测与跨模块解耦复用。
 */
export interface WorkflowWriteBackState {
  editionConfig?: EditionStateConfig;
  hubData: Record<OverviewHubType, HubRow[]>;
  projects: ProjectRecord[];
  customers: CustomerRecord[];
  liveEvents: LiveActivityEvent[];
}

export type FeatureGateChecker = (key: FeatureKey) => boolean;

export type WriteBackDomain =
  | 'priceApproval'
  | 'salesContracts'
  | 'receiptReconcile'
  | 'paymentReconcile'
  | 'purchaseContracts'
  | 'loanContracts'
  | 'projectDelivery'
  | 'projectTest'
  | 'serviceManage'
  | 'renewProject'
  | 'customerOp'
  | 'generic';

export type WriteBackEffectType =
  | 'PRICE_APPROVAL_UNLOCKED'
  | 'SALES_CONTRACT_ACTIVATED'
  | 'DELIVERY_DERIVED'
  | 'DELIVERY_BYPASSED_BY_FEATURE_GATE'
  | 'RECEIPT_RECONCILED'
  | 'PAYMENT_RECONCILED'
  | 'PURCHASE_CONTRACT_ACTIVATED'
  | 'LOAN_CONTRACT_APPROVED'
  | 'DELIVERY_TASK_STARTED'
  | 'RENEWAL_APPROVED'
  | 'GENERIC_ARCHIVED'
  | 'BYPASSED_BY_FEATURE_GATE'
  | 'IDEMPOTENT_SKIPPED';

export interface WriteBackEffect {
  type: WriteBackEffectType;
  targetHub?: OverviewHubType;
  targetId?: string;
  bypassedFeature?: FeatureKey;
  message: string;
}

export interface WorkflowWriteBackOptions {
  today?: string;
  nowTimeStr?: string;
  isFeatureEnabled?: FeatureGateChecker;
  /** 外部幂等去重集合，防止同一任务或同一幂等键重复派生下游单据 */
  processedKeys?: Set<string>;
  idempotencyKey?: string;
}

export interface WorkflowWriteBackResult<TState extends WorkflowWriteBackState = WorkflowWriteBackState> {
  nextState: TState;
  notice?: string;
  domain: WriteBackDomain;
  effects: WriteBackEffect[];
  bypassedFeatures: FeatureKey[];
  skippedDuplicate: boolean;
}

/**
 * 将流程模板编码或名称映射至对应业务台账 Hub
 */
export function mapTemplateToHub(templateCode: string, templateName: string): OverviewHubType | null {
  if (templateCode === 'wf_price_approval' || templateName.includes('价格审批')) return 'priceApproval';
  if (templateCode === 'wf_sales_contract' || templateName.includes('销售合同')) return 'salesContracts';
  if (templateCode === 'wf_purchase_contract' || templateName.includes('采购合同')) return 'purchaseContracts';
  if (templateCode === 'wf_sales_loan' || templateCode === 'wf_purchase_loan' || templateName.includes('借测')) {
    return 'loanContracts';
  }
  if (templateCode === 'wf_test' || templateName.includes('测试')) return 'projectTest';
  if (templateCode === 'wf_delivery' || templateName.includes('交付')) return 'projectDelivery';
  if (
    templateCode === 'wf_400' ||
    templateCode === 'wf_inspection' ||
    templateName.includes('400') ||
    templateName.includes('巡检')
  ) {
    return 'serviceManage';
  }
  if (templateCode === 'wf_renew' || templateName.includes('续费')) return 'renewProject';
  if (templateCode === 'wf_client_op' || templateName.includes('客户经营')) return 'customerOp';
  return null;
}

/**
 * 识别终审任务对应的领域回写处理器
 */
export function resolveWriteBackDomain(
  task: Pick<WorkflowTaskItem, 'templateName' | 'linkedHub' | 'docNo'>
): WriteBackDomain {
  const name = task.templateName || '';
  if (name.includes('收款核销') || name.includes('收付款流水')) return 'receiptReconcile';
  if (name.includes('付款核销') || name.includes('付款申请') || name.includes('对公付款')) {
    return 'paymentReconcile';
  }
  const hub = task.linkedHub?.hub || mapTemplateToHub('', name);
  if (!hub || hub === 'productOp') return 'generic';
  return hub;
}

/**
 * 判定指定 FeatureKey 在当前运行版本下是否开启（未显式关闭时默认视为开启）
 */
export function isFeatureGateOpen(
  state: Pick<WorkflowWriteBackState, 'editionConfig'>,
  key: FeatureKey,
  checker?: FeatureGateChecker
): boolean {
  if (checker) return checker(key);
  const flag = state.editionConfig?.features?.[key];
  return flag !== false;
}

/**
 * 校验销售项目是否已完成价格审批门禁
 */
export function checkProjectPriceApproved(
  project: ProjectRecord,
  hubData: Record<OverviewHubType, HubRow[]>,
  tasks: WorkflowTaskItem[]
): boolean {
  const hubMatch = (hubData.priceApproval || []).some(
    (row) =>
      row.status === '审批完成' &&
      (row.linkedProjectId === project.id ||
        row.customer === project.customerName ||
        (project.customerName && row.customer.includes(project.customerName.slice(0, 4))))
  );
  if (hubMatch) return true;
  return tasks.some(
    (t) =>
      t.templateName.includes('价格审批') &&
      t.workflowStatus === '已完成' &&
      (t.linkedProjectId === project.id || t.customerName === project.customerName)
  );
}

function prependEvent(
  events: LiveActivityEvent[],
  tag: LiveActivityEvent['tag'],
  text: string,
  tone: LiveActivityEvent['tone'],
  nowTimeStr?: string
): LiveActivityEvent[] {
  const timeStr = (nowTimeStr || getNowDateTimeStr()).slice(11, 16);
  return [
    {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: timeStr,
      tag,
      region: '华南大区',
      text,
      tone,
    },
    ...(events || []).slice(0, 29),
  ];
}

function safeHubList(hubData: Record<OverviewHubType, HubRow[]> | undefined, hub: OverviewHubType): HubRow[] {
  return [...(hubData?.[hub] || [])];
}

function findMatchingRowIndex(list: HubRow[], task: WorkflowTaskItem): number {
  return list.findIndex(
    (r) =>
      (task.linkedHub?.rowId && r.id === task.linkedHub.rowId) ||
      r.code === task.docNo ||
      (task.linkedProjectId && r.linkedProjectId === task.linkedProjectId && r.status !== '审批完成' && r.status !== '已完成') ||
      (task.customerName && r.customer === task.customerName && r.status !== '审批完成' && r.status !== '已完成')
  );
}

/**
 * 纯函数审批终审回写协调器：
 * 1. 按业务域执行跨模块状态联动（价格审批解锁项目签约、销售合同生效并按 FeatureGate 派生交付单、收付款核销更新合同实收/实付等）；
 * 2. 当任意下游模块在当前版本套餐中关闭时，自动优雅旁路并记录 bypassedFeatures，绝不抛出异常或生成脏数据；
 * 3. 支持基于 idempotencyKey / task.id 的幂等防重，避免重复提交造成双份下游单据。
 */
export function applyWorkflowWriteBack<TState extends WorkflowWriteBackState>(
  prev: TState,
  task: WorkflowTaskItem,
  options: WorkflowWriteBackOptions = {}
): WorkflowWriteBackResult<TState> {
  const domain = resolveWriteBackDomain(task);
  const dedupeKey = options.idempotencyKey || `${task.instanceId}:${task.id}:${domain}`;

  if (options.processedKeys?.has(dedupeKey)) {
    return {
      nextState: prev,
      domain,
      effects: [
        {
          type: 'IDEMPOTENT_SKIPPED',
          targetId: task.id,
          message: `已跳过重复回写（${task.docNo}）`,
        },
      ],
      bypassedFeatures: [],
      skippedDuplicate: true,
    };
  }

  const today = options.today || getTodayStr();
  const checker = options.isFeatureEnabled;
  const isOpen = (key: FeatureKey) => isFeatureGateOpen(prev, key, checker);

  let nextHubData: Record<OverviewHubType, HubRow[]> = { ...prev.hubData };
  let nextProjects = prev.projects || [];
  let nextCustomers = prev.customers || [];
  let nextEvents = prev.liveEvents || [];
  const effects: WriteBackEffect[] = [];
  const bypassedFeatures: FeatureKey[] = [];
  let notice: string | undefined;

  const markBypassed = (feature: FeatureKey, message: string, targetHub?: OverviewHubType) => {
    if (!bypassedFeatures.includes(feature)) {
      bypassedFeatures.push(feature);
    }
    effects.push({
      type: targetHub === 'projectDelivery' ? 'DELIVERY_BYPASSED_BY_FEATURE_GATE' : 'BYPASSED_BY_FEATURE_GATE',
      targetHub,
      bypassedFeature: feature,
      message,
    });
  };

  if (domain === 'priceApproval') {
    if (!isOpen('sales.priceApproval')) {
      markBypassed('sales.priceApproval', '价格审批模块未启用，已完成归档记录', 'priceApproval');
      nextEvents = prependEvent(
        nextEvents,
        '审批',
        `「${task.templateName}」${task.title} 审批通过归档`,
        'sky',
        options.nowTimeStr
      );
      notice = '价格审批单已归档';
    } else {
      const list = safeHubList(nextHubData, 'priceApproval');
      const matchIdx = findMatchingRowIndex(list, task);
      const rowId = matchIdx >= 0 ? list[matchIdx].id : `pa-${Date.now()}`;
      if (matchIdx >= 0) {
        list[matchIdx] = {
          ...list[matchIdx],
          status: '审批完成',
          progress: 100,
          marginRate: task.marginRate ?? list[matchIdx].marginRate,
          extra: `终审通过${task.marginRate !== undefined ? ` · 毛利率 ${task.marginRate.toFixed(1)}%` : ''} · 已解锁签约`,
        };
      } else {
        list.unshift({
          id: rowId,
          code: task.docNo,
          title: task.title,
          customer: task.customerName || '关联客户',
          owner: task.initiator,
          amount: task.summaryAmount,
          marginRate: task.marginRate ?? 24.5,
          status: '审批完成',
          progress: 100,
          date: today,
          linkedProjectId: task.linkedProjectId,
          extra: `终审通过${task.marginRate !== undefined ? ` · 毛利率 ${task.marginRate.toFixed(1)}%` : ''} · 已解锁签约`,
        });
      }
      nextHubData = { ...nextHubData, priceApproval: list };

      if (isOpen('sales.projects')) {
        nextProjects = nextProjects.map((p) => {
          if (
            (task.linkedProjectId && p.id === task.linkedProjectId) ||
            (task.customerName && p.customerName === task.customerName && p.projectStatus === '跟单中')
          ) {
            return {
              ...p,
              reviewGates: {
                ati: p.reviewGates?.ati || '未触发',
                atb: '已通过',
                handoverSigned: Boolean(p.reviewGates?.handoverSigned),
                handoverClientGoal: p.reviewGates?.handoverClientGoal,
                handoverSolutionBoundary: p.reviewGates?.handoverSolutionBoundary,
                handoverPocConclusion: p.reviewGates?.handoverPocConclusion,
              },
              evidenceFiles: { ...(p.evidenceFiles || {}), ev_5_atb_price: true },
            };
          }
          return p;
        });
      } else {
        markBypassed('sales.projects', '项目管理模块未启用，跳过项目签约阶段回写');
      }

      effects.push({
        type: 'PRICE_APPROVAL_UNLOCKED',
        targetHub: 'priceApproval',
        targetId: rowId,
        message: '价格审批已完成，关联项目签约条件已解锁',
      });
      nextEvents = prependEvent(
        nextEvents,
        '审批',
        `${task.customerName || task.title} 价格毛利审批通过${task.summaryAmount ? ` · ¥${(task.summaryAmount / 10000).toFixed(1)}万` : ''}`,
        'emerald',
        options.nowTimeStr
      );
      notice = '价格审批已完成，关联项目已解锁签约';
    }
  } else if (domain === 'salesContracts') {
    const amount = task.summaryAmount || 0;
    const contractEnabled = isOpen('commerce.salesContract');
    let contractCode = task.docNo;
    let effectiveAmount = amount;
    let isNewContract = true;

    if (contractEnabled) {
      const list = safeHubList(nextHubData, 'salesContracts');
      const matchIdx = findMatchingRowIndex(list, task);
      if (matchIdx >= 0) {
        isNewContract = false;
        const existing = list[matchIdx];
        contractCode = existing.code;
        effectiveAmount = amount || existing.amount || 0;
        const received =
          existing.receivedAmount ?? Math.round(((existing.amount || 0) * (existing.progress || 0)) / 100);
        const pct = effectiveAmount
          ? Math.min(100, Math.round((received / effectiveAmount) * 100))
          : existing.progress || 15;
        list[matchIdx] = {
          ...existing,
          status: pct >= 100 ? '已完成' : '进行中',
          progress: Math.max(pct, 15),
          contractStageNode: pct >= 100 ? '已完成' : '待采购',
          extra: pct >= 100 ? '已全额核销' : '审批生效 · 待履约回款',
        };
      } else {
        list.unshift({
          id: `sc-${Date.now()}`,
          code: task.docNo,
          title: task.title,
          customer: task.customerName || '签约客户',
          owner: task.initiator,
          amount: effectiveAmount,
          receivedAmount: 0,
          invoiceAmount: 0,
          status: '进行中',
          subGroup: '总览',
          contractStageNode: '待采购',
          progress: 15,
          date: today,
          linkedProjectId: task.linkedProjectId,
          extra: '审批生效 · 待首付回款',
        });
      }
      nextHubData = { ...nextHubData, salesContracts: list };
      effects.push({
        type: 'SALES_CONTRACT_ACTIVATED',
        targetHub: 'salesContracts',
        targetId: contractCode,
        message: `销售合同 ${contractCode} 已生效`,
      });
    } else {
      markBypassed('commerce.salesContract', '销售合同模块未启用，仅归档审批单', 'salesContracts');
    }

    // 仅当交付模块开启时自动派生交付单，关闭时优雅旁路零报错
    const deliveryEnabled = isOpen('consign.pmpDelivery');
    if (deliveryEnabled && contractEnabled) {
      const deliveryList = safeHubList(nextHubData, 'projectDelivery');
      const hasDelivery = deliveryList.some(
        (d) =>
          d.linkedContractCode === contractCode ||
          (task.customerName && task.title.length >= 6 && d.title.includes(task.title.slice(0, 6)))
      );
      if (!hasDelivery) {
        const linkedPrj = nextProjects.find(
          (p) =>
            (task.linkedProjectId && p.id === task.linkedProjectId) ||
            (task.customerName && p.customerName === task.customerName)
        );
        const isIronDelivery = Boolean(
          linkedPrj?.operationMode === 'ironTriangle' || linkedPrj?.isKeyProject || effectiveAmount >= 500000
        );
        const deliveryGrade = computeDeliveryGrade(effectiveAmount, isIronDelivery);
        const deliveryOwner = linkedPrj?.afterSalesOwner || '何志伟';
        const deliveryId = `pd-${Date.now()}`;
        const deliveryCode = `JF-${today.replace(/-/g, '').slice(0, 6)}-${Math.floor(Math.random() * 700 + 200)}`;
        deliveryList.unshift({
          id: deliveryId,
          code: deliveryCode,
          title: `${task.title.replace(/销售合同|合同/g, '')}项目交付`,
          customer: task.customerName || '签约客户',
          owner: deliveryOwner,
          pmpTechOwner: deliveryOwner,
          amount: effectiveAmount,
          status: '启动',
          subGroup: '我司服务',
          progress: 15,
          date: today,
          linkedProjectId: task.linkedProjectId || linkedPrj?.id,
          linkedContractCode: contractCode,
          isIronTriangle: isIronDelivery,
          deliveryGrade,
          ironTriangleCode: linkedPrj?.ironTriangleCode,
          kcpGates: { kcp1: false, kcp2: false, kcp3: false, kcp4: false },
          handoverSummary: linkedPrj
            ? {
                clientGoal:
                  linkedPrj.reviewGates?.handoverClientGoal ||
                  linkedPrj.driver ||
                  '按客户建设目标平稳上线并兑现业务价值',
                solutionBoundary:
                  linkedPrj.reviewGates?.handoverSolutionBoundary ||
                  `按合同配置清单（${linkedPrj.brand}）实施与验收，不含范围外定制改造`,
                pocConclusion:
                  linkedPrj.reviewGates?.handoverPocConclusion ||
                  (linkedPrj.pocMeetings?.signedReportUploaded
                    ? 'POC 价值验证报告已获客户签字认可'
                    : '技术方案与核心参数已通过客户评审确认'),
                salesOwner: linkedPrj.salesOwner,
                preSalesOwner: linkedPrj.preSalesOwner,
                deliveryOwner,
                signedAt: today,
              }
            : undefined,
          deliveryChecks: [false, false, false, false],
          pmpChecks: {
            kickoffMeeting: false,
            stakeholderNotified: false,
            hldReviewed: false,
            hardwareArrived: false,
            envReady: false,
            configBaseline: false,
            cutoverVerified: false,
            outcomeSelfCheck: false,
            completionReport: false,
            acceptanceSigned: false,
          },
          extra: `由销售合同 ${contractCode} 派生交付 · 定级 ${deliveryGrade}`,
        });
        nextHubData = { ...nextHubData, projectDelivery: deliveryList };
        effects.push({
          type: 'DELIVERY_DERIVED',
          targetHub: 'projectDelivery',
          targetId: deliveryCode,
          message: `已生成交付单 ${deliveryCode}`,
        });
      }
    } else if (!deliveryEnabled) {
      markBypassed('consign.pmpDelivery', '交付模块未启用，未派生交付单', 'projectDelivery');
    }

    if (isOpen('sales.projects')) {
      nextProjects = nextProjects.map((p) => {
        if (
          (task.linkedProjectId && p.id === task.linkedProjectId) ||
          (task.customerName &&
            p.customerName === task.customerName &&
            p.stage !== '合同签约' &&
            p.stage !== '丢单/取消')
        ) {
          return {
            ...p,
            stage: '合同签约',
            projectStatus: '签约',
            winStatus: '必签',
            lastFollowAt: today,
            stagnantDays: 0,
            stageStayDays: 0,
            stageEnteredAt: today,
          };
        }
        return p;
      });
    } else {
      markBypassed('sales.projects', '项目管理模块未启用，跳过项目签约阶段同步');
    }

    if (isOpen('basics.customer') && task.customerName && isNewContract) {
      nextCustomers = nextCustomers.map((c) =>
        c.name === task.customerName
          ? { ...c, coopCount: c.coopCount + 1, totalAmount: (c.totalAmount || 0) + effectiveAmount }
          : c
      );
    }

    nextEvents = prependEvent(
      nextEvents,
      '签约',
      `${task.customerName || task.title} 销售合同已生效${deliveryEnabled && contractEnabled ? '并派发交付' : ''}${effectiveAmount ? ` · ¥${(effectiveAmount / 10000).toFixed(1)}万` : ''}`,
      'emerald',
      options.nowTimeStr
    );
    notice =
      deliveryEnabled && contractEnabled
        ? '销售合同已生效，项目阶段与交付单已同步更新'
        : '销售合同已生效，项目签约状态已更新';
  } else if (domain === 'receiptReconcile') {
    const financeOpen = isOpen('commerce.finance');
    const contractOpen = isOpen('commerce.salesContract');
    if (!financeOpen || !contractOpen) {
      if (!financeOpen) markBypassed('commerce.finance', '财务核销模块未启用，已完成审批归档');
      if (!contractOpen) markBypassed('commerce.salesContract', '销售合同模块未启用，跳过实收累计');
      nextEvents = prependEvent(
        nextEvents,
        '回款',
        `「${task.templateName}」${task.title} 审批通过归档`,
        'emerald',
        options.nowTimeStr
      );
      notice = '收款核销审批已归档';
    } else {
      const reconcileAmount = Math.max(0, task.summaryAmount || 0);
      const list = safeHubList(nextHubData, 'salesContracts');
      const targetIdx = list.findIndex(
        (r) =>
          (task.linkedHub?.rowId && r.id === task.linkedHub.rowId) ||
          (task.linkedProjectId && r.linkedProjectId === task.linkedProjectId) ||
          (task.customerName && r.customer === task.customerName && r.status !== '已完成')
      );
      if (targetIdx >= 0 && reconcileAmount > 0) {
        const contract = list[targetIdx];
        const totalAmt = contract.amount || reconcileAmount;
        const nextReceived = Math.min(totalAmt, (contract.receivedAmount || 0) + reconcileAmount);
        const pct = totalAmt > 0 ? Math.min(100, Math.round((nextReceived / totalAmt) * 100)) : 100;
        const done = pct >= 100;
        list[targetIdx] = {
          ...contract,
          receivedAmount: nextReceived,
          progress: pct,
          status: done ? '已完成' : contract.status === '未启动' ? '进行中' : contract.status,
          contractStageNode: done ? '已完成' : contract.contractStageNode,
          financeSynced: true,
          extra: done
            ? `已全额回款 ¥${nextReceived.toLocaleString('zh-CN')}`
            : `已核销回款 ¥${nextReceived.toLocaleString('zh-CN')}（${pct}%）`,
        };
        nextHubData = { ...nextHubData, salesContracts: list };
        effects.push({
          type: 'RECEIPT_RECONCILED',
          targetHub: 'salesContracts',
          targetId: contract.code,
          message: `合同 ${contract.code} 实收回款更新为 ¥${nextReceived.toLocaleString('zh-CN')}`,
        });
        notice = `收款核销已完成，合同 ${contract.code} 实收已更新`;
      } else {
        notice = '收款核销审批已通过';
      }
      nextEvents = prependEvent(
        nextEvents,
        '回款',
        `${task.customerName || task.title} 收款核销通过${reconcileAmount ? ` · ¥${(reconcileAmount / 10000).toFixed(1)}万` : ''}`,
        'emerald',
        options.nowTimeStr
      );
    }
  } else if (domain === 'paymentReconcile') {
    const financeOpen = isOpen('commerce.finance');
    const purchaseOpen = isOpen('commerce.purchase');
    if (!financeOpen || !purchaseOpen) {
      if (!financeOpen) markBypassed('commerce.finance', '财务核销模块未启用，已完成审批归档');
      if (!purchaseOpen) markBypassed('commerce.purchase', '采购合同模块未启用，跳过实付累计');
      nextEvents = prependEvent(
        nextEvents,
        '审批',
        `「${task.templateName}」${task.title} 审批通过归档`,
        'sky',
        options.nowTimeStr
      );
      notice = '付款审批已归档';
    } else {
      const payAmount = Math.max(0, task.summaryAmount || 0);
      const list = safeHubList(nextHubData, 'purchaseContracts');
      const targetIdx = list.findIndex(
        (r) =>
          (task.linkedHub?.rowId && r.id === task.linkedHub.rowId) ||
          (task.customerName && r.customer === task.customerName && r.status !== '已完成')
      );
      if (targetIdx >= 0 && payAmount > 0) {
        const purchase = list[targetIdx];
        const totalAmt = purchase.amount || payAmount;
        const nextPaid = Math.min(totalAmt, (purchase.receivedAmount || 0) + payAmount);
        const pct = totalAmt > 0 ? Math.min(100, Math.round((nextPaid / totalAmt) * 100)) : 100;
        list[targetIdx] = {
          ...purchase,
          receivedAmount: nextPaid,
          progress: pct,
          status: pct >= 100 ? '已完成' : '进行中',
          financeSynced: true,
          extra: `累计已付 ¥${nextPaid.toLocaleString('zh-CN')}（${pct}%）`,
        };
        nextHubData = { ...nextHubData, purchaseContracts: list };
        effects.push({
          type: 'PAYMENT_RECONCILED',
          targetHub: 'purchaseContracts',
          targetId: purchase.code,
          message: `采购合同 ${purchase.code} 实付更新为 ¥${nextPaid.toLocaleString('zh-CN')}`,
        });
        notice = `付款核销已完成，采购合同 ${purchase.code} 已更新`;
      } else {
        notice = '付款审批已通过';
      }
      nextEvents = prependEvent(
        nextEvents,
        '审批',
        `${task.customerName || task.title} 付款审批通过${payAmount ? ` · ¥${(payAmount / 10000).toFixed(1)}万` : ''}`,
        'sky',
        options.nowTimeStr
      );
    }
  } else if (domain === 'purchaseContracts') {
    if (!isOpen('commerce.purchase')) {
      markBypassed('commerce.purchase', '采购模块未启用，已完成审批归档', 'purchaseContracts');
      notice = '采购审批单已归档';
    } else {
      const list = safeHubList(nextHubData, 'purchaseContracts');
      const matchIdx = findMatchingRowIndex(list, task);
      if (matchIdx >= 0) {
        list[matchIdx] = {
          ...list[matchIdx],
          status: '进行中',
          progress: Math.max(list[matchIdx].progress || 0, 50),
          extra: '审批通过 · 已下发供应商备货',
        };
      } else {
        list.unshift({
          id: `pc-${Date.now()}`,
          code: task.docNo,
          title: task.title,
          customer: task.customerName || '上游供应商',
          owner: task.initiator,
          amount: task.summaryAmount,
          status: '进行中',
          progress: 50,
          date: today,
          extra: '审批通过 · 已下发备货',
        });
      }
      nextHubData = { ...nextHubData, purchaseContracts: list };
      effects.push({
        type: 'PURCHASE_CONTRACT_ACTIVATED',
        targetHub: 'purchaseContracts',
        targetId: task.docNo,
        message: `采购合同 ${task.docNo} 已进入备货`,
      });
      nextEvents = prependEvent(nextEvents, '审批', `采购合同 ${task.docNo} 审批通过并进入备货`, 'sky', options.nowTimeStr);
      notice = '采购合同已更新为进行中';
    }
  } else if (domain === 'loanContracts') {
    if (!isOpen('commerce.loan')) {
      markBypassed('commerce.loan', '借测模块未启用，已完成审批归档', 'loanContracts');
      notice = '借测审批单已归档';
    } else {
      const list = safeHubList(nextHubData, 'loanContracts');
      const matchIdx = findMatchingRowIndex(list, task);
      if (matchIdx >= 0) {
        list[matchIdx] = {
          ...list[matchIdx],
          status: '设备准备',
          progress: Math.max(list[matchIdx].progress || 0, 35),
          extra: '审批通过 · 仓库备货中',
        };
      } else {
        list.unshift({
          id: `lc-${Date.now()}`,
          code: task.docNo,
          title: task.title,
          customer: task.customerName || '借测客户',
          owner: task.initiator,
          amount: task.summaryAmount,
          status: '设备准备',
          progress: 35,
          date: today,
          linkedProjectId: task.linkedProjectId,
          extra: '审批通过 · 仓库备货中',
        });
      }
      nextHubData = { ...nextHubData, loanContracts: list };
      if (isOpen('sales.projects') && (task.linkedProjectId || task.customerName)) {
        nextProjects = nextProjects.map((p) =>
          (task.linkedProjectId && p.id === task.linkedProjectId) ||
          (task.customerName && p.customerName === task.customerName)
            ? { ...p, loanStatus: '借测中' }
            : p
        );
      }
      effects.push({
        type: 'LOAN_CONTRACT_APPROVED',
        targetHub: 'loanContracts',
        targetId: task.docNo,
        message: `借测单 ${task.docNo} 已进入设备准备`,
      });
      nextEvents = prependEvent(nextEvents, '审批', `借测申请 ${task.docNo} 已通过`, 'indigo', options.nowTimeStr);
      notice = '借测申请已进入设备准备';
    }
  } else if (domain === 'projectDelivery') {
    if (!isOpen('consign.pmpDelivery')) {
      markBypassed('consign.pmpDelivery', '交付模块未启用，已完成审批归档', 'projectDelivery');
      notice = '交付审批单已归档';
    } else {
      const list = safeHubList(nextHubData, 'projectDelivery');
      const matchIdx = findMatchingRowIndex(list, task);
      if (matchIdx >= 0) {
        list[matchIdx] = {
          ...list[matchIdx],
          status: '执行',
          progress: Math.max(list[matchIdx].progress || 0, 40),
          extra: '交付派单已审批，现场实施中',
        };
      } else {
        list.unshift({
          id: `pd-${Date.now()}`,
          code: task.docNo,
          title: task.title,
          customer: task.customerName || '交付客户',
          owner: task.initiator,
          amount: task.summaryAmount,
          status: '执行',
          subGroup: '我司服务',
          progress: 40,
          date: today,
          deliveryChecks: [true, false, false, false],
          extra: '交付派单过审，开工确认已归档',
        });
      }
      nextHubData = { ...nextHubData, projectDelivery: list };
      effects.push({
        type: 'DELIVERY_TASK_STARTED',
        targetHub: 'projectDelivery',
        targetId: task.docNo,
        message: `交付单 ${task.docNo} 已转入执行`,
      });
      nextEvents = prependEvent(nextEvents, '交付', `${task.title} 交付派单审批通过`, 'sky', options.nowTimeStr);
      notice = '项目交付已推进至执行阶段';
    }
  } else if (domain === 'renewProject') {
    if (!isOpen('operation.renewal')) {
      markBypassed('operation.renewal', '续费管理模块未启用，已完成审批归档', 'renewProject');
      notice = '续费审批单已归档';
    } else {
      const list = safeHubList(nextHubData, 'renewProject');
      const matchIdx = findMatchingRowIndex(list, task);
      if (matchIdx >= 0) {
        list[matchIdx] = {
          ...list[matchIdx],
          status: '必签',
          progress: Math.max(list[matchIdx].progress || 0, 80),
          extra: '续费审批通过 · 待终签',
        };
      } else {
        list.unshift({
          id: `rp-${Date.now()}`,
          code: task.docNo,
          title: task.title,
          customer: task.customerName || '续费客户',
          owner: task.initiator,
          amount: task.summaryAmount,
          status: '必签',
          progress: 80,
          date: today,
          renewalChecks: [true, false],
          extra: '续费立项审批通过',
        });
      }
      nextHubData = { ...nextHubData, renewProject: list };
      effects.push({
        type: 'RENEWAL_APPROVED',
        targetHub: 'renewProject',
        targetId: task.docNo,
        message: `续费项目 ${task.docNo} 审批通过`,
      });
      nextEvents = prependEvent(
        nextEvents,
        '续费',
        `${task.customerName || task.title} 续费审批通过${task.summaryAmount ? ` · ¥${(task.summaryAmount / 10000).toFixed(1)}万` : ''}`,
        'sky',
        options.nowTimeStr
      );
      notice = '续费项目状态已更新';
    }
  } else {
    const targetHub =
      domain === 'projectTest' || domain === 'serviceManage' || domain === 'customerOp' ? domain : null;
    const gateMap: Partial<Record<OverviewHubType, FeatureKey>> = {
      projectTest: 'consign.pmpDelivery',
      serviceManage: 'consign.ticket400',
      customerOp: 'operation.brandMatrix',
    };
    if (targetHub) {
      const requiredGate = gateMap[targetHub];
      if (requiredGate && !isOpen(requiredGate)) {
        markBypassed(requiredGate, '关联业务模块未启用，已完成审批归档', targetHub);
      } else {
        const list = safeHubList(nextHubData, targetHub);
        const matchIdx = findMatchingRowIndex(list, task);
        if (matchIdx >= 0) {
          list[matchIdx] = { ...list[matchIdx], status: '执行', progress: Math.max(list[matchIdx].progress || 0, 50) };
          nextHubData = { ...nextHubData, [targetHub]: list };
        }
      }
    }
    effects.push({
      type: 'GENERIC_ARCHIVED',
      targetHub: targetHub || undefined,
      targetId: task.docNo,
      message: `「${task.templateName}」审批通过归档`,
    });
    nextEvents = prependEvent(
      nextEvents,
      '审批',
      `「${task.templateName}」${task.title} 已审批通过`,
      'sky',
      options.nowTimeStr
    );
  }

  options.processedKeys?.add(dedupeKey);

  return {
    nextState: {
      ...prev,
      hubData: nextHubData,
      projects: nextProjects,
      customers: nextCustomers,
      liveEvents: nextEvents,
    },
    notice,
    domain,
    effects,
    bypassedFeatures,
    skippedDuplicate: false,
  };
}

/**
 * 创建带幂等记忆的回写协调器实例，适用于单会话或批量审批防重场景
 */
export function createWriteBackCoordinator(defaultOptions: Omit<WorkflowWriteBackOptions, 'processedKeys'> = {}) {
  const processedKeys = new Set<string>();
  return {
    apply<TState extends WorkflowWriteBackState>(
      prev: TState,
      task: WorkflowTaskItem,
      overrides?: Omit<WorkflowWriteBackOptions, 'processedKeys'>
    ): WorkflowWriteBackResult<TState> {
      return applyWorkflowWriteBack(prev, task, {
        ...defaultOptions,
        ...overrides,
        processedKeys,
      });
    },
    hasProcessed(key: string): boolean {
      return processedKeys.has(key);
    },
    reset(): void {
      processedKeys.clear();
    },
  };
}
