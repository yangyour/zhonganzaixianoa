import { computeDeliveryGrade } from '@/config/salesSevenSteps';
import { getTodayStr } from '@/utils/date';
import type { HubRow, OverviewHubType, ProjectRecord, WorkflowTaskItem } from '@/types/oa';
import { prependLiveEvent } from './storePersistence';
import type { PersistedState } from './storeTypes';

export function mapTemplateToHub(templateCode: string, templateName: string): OverviewHubType | null {
  if (templateCode === 'wf_price_approval' || templateName.includes('价格审批')) return 'priceApproval';
  if (templateCode === 'wf_sales_contract' || templateName.includes('销售合同')) return 'salesContracts';
  if (templateCode === 'wf_purchase_contract' || templateName.includes('采购合同')) return 'purchaseContracts';
  if (templateCode === 'wf_sales_loan' || templateName.includes('借测')) return 'loanContracts';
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

/**
 * 审批流终审通过后，自动回写关联业务台账、项目状态、客户档案与大屏实时播报流
 */
export function applyWorkflowWriteBack(
  prev: PersistedState,
  task: WorkflowTaskItem
): { nextState: PersistedState; notice?: string } {
  const today = getTodayStr();
  const targetHub = task.linkedHub?.hub || mapTemplateToHub('', task.templateName);
  if (!targetHub) {
    return {
      nextState: {
        ...prev,
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '审批',
          `「${task.templateName}」${task.title} 终审通过归档`,
          'sky'
        ),
      },
    };
  }

  let nextHubData = { ...prev.hubData };
  let nextProjects = prev.projects;
  let nextCustomers = prev.customers;
  let nextEvents = prev.liveEvents;
  let notice: string | undefined;

  const list = [...(nextHubData[targetHub] || [])];
  const matchIdx = list.findIndex(
    (r) =>
      (task.linkedHub?.rowId && r.id === task.linkedHub.rowId) ||
      r.code === task.docNo ||
      (task.customerName &&
        r.customer === task.customerName &&
        r.status !== '审批完成' &&
        r.status !== '已完成')
  );

  if (targetHub === 'priceApproval') {
    if (matchIdx >= 0) {
      list[matchIdx] = {
        ...list[matchIdx],
        status: '审批完成',
        progress: 100,
        marginRate: task.marginRate ?? list[matchIdx].marginRate,
        extra: `终审通过${task.marginRate !== undefined ? ` · 毛利率 ${task.marginRate.toFixed(1)}%` : ''} · 已解锁签约门禁`,
      };
    } else {
      list.unshift({
        id: `pa-${Date.now()}`,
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
        extra: `终审通过${task.marginRate !== undefined ? ` · 毛利率 ${task.marginRate.toFixed(1)}%` : ''} · 已解锁签约门禁`,
      });
    }
    nextHubData = { ...nextHubData, priceApproval: list };
    nextProjects = prev.projects.map((p) => {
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
    nextEvents = prependLiveEvent(
      nextEvents,
      '审批',
      `${task.customerName || task.title} 价格毛利审批（含 ATB）终审通过${task.summaryAmount ? ` · ¥${(task.summaryAmount / 10000).toFixed(1)}万` : ''}`,
      'emerald'
    );
    notice = '价格审批单已回写「审批完成」，关联项目 ATB 状态与签约门禁已自动解锁';
  } else if (targetHub === 'salesContracts') {
    const amount = task.summaryAmount || (matchIdx >= 0 ? list[matchIdx].amount || 0 : 0);
    let contractCode = task.docNo;
    if (matchIdx >= 0) {
      const existing = list[matchIdx];
      contractCode = existing.code;
      const received =
        existing.receivedAmount ?? Math.round(((existing.amount || 0) * (existing.progress || 0)) / 100);
      const pct = existing.amount
        ? Math.min(100, Math.round((received / existing.amount) * 100))
        : existing.progress || 15;
      list[matchIdx] = {
        ...existing,
        status: pct >= 100 ? '已完成' : '进行中',
        progress: Math.max(pct, 15),
        extra: pct >= 100 ? '已全额核销' : '审批用印生效 · 待履约回款',
      };
    } else {
      list.unshift({
        id: `sc-${Date.now()}`,
        code: task.docNo,
        title: task.title,
        customer: task.customerName || '签约客户',
        owner: task.initiator,
        amount,
        receivedAmount: 0,
        invoiceAmount: 0,
        status: '进行中',
        subGroup: '总览',
        progress: 15,
        date: today,
        linkedProjectId: task.linkedProjectId,
        extra: '审批用印生效 · 待首付回款',
      });
    }

    const deliveryList = [...(nextHubData.projectDelivery || [])];
    const deliveryEnabled = prev.editionConfig?.features?.['consign.pmpDelivery'] !== false;
    const hasDelivery = deliveryList.some(
      (d) =>
        d.linkedContractCode === contractCode ||
        (task.customerName && d.title.includes(task.title.slice(0, 6)))
    );
    if (deliveryEnabled && !hasDelivery) {
      const linkedPrj = prev.projects.find(
        (p) =>
          (task.linkedProjectId && p.id === task.linkedProjectId) ||
          (task.customerName && p.customerName === task.customerName)
      );
      const isIronDelivery = Boolean(
        linkedPrj?.operationMode === 'ironTriangle' || linkedPrj?.isKeyProject || amount >= 500000
      );
      const deliveryGrade = computeDeliveryGrade(amount, isIronDelivery);
      const deliveryOwner = linkedPrj?.afterSalesOwner || '何志伟';
      deliveryList.unshift({
        id: `pd-${Date.now()}`,
        code: `JF-${today.replace(/-/g, '').slice(0, 6)}-${Math.floor(Math.random() * 700 + 200)}`,
        title: `${task.title.replace(/销售合同|合同/g, '')}项目交付`,
        customer: task.customerName || '签约客户',
        owner: deliveryOwner,
        pmpTechOwner: deliveryOwner,
        amount,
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
        extra: `由销售合同 ${contractCode} 终审自动派发交付 · 交付定级 ${deliveryGrade}${deliveryGrade === 'SS' || deliveryGrade === 'S' ? '（纳入客服 PMO）' : ''}`,
      });
    }
    nextHubData = { ...nextHubData, salesContracts: list, projectDelivery: deliveryList };

    nextProjects = prev.projects.map((p) => {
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

    if (task.customerName && matchIdx < 0) {
      nextCustomers = prev.customers.map((c) =>
        c.name === task.customerName
          ? { ...c, coopCount: c.coopCount + 1, totalAmount: (c.totalAmount || 0) + amount }
          : c
      );
    }

    nextEvents = prependLiveEvent(
      nextEvents,
      '签约',
      `${task.customerName || task.title} 销售合同终审生效${deliveryEnabled ? '并自动派发交付' : ''} · ¥${(amount / 10000).toFixed(1)}万`,
      'emerald'
    );
    notice = deliveryEnabled
      ? '销售合同已生效入账，同步更新项目阶段并自动生成项目交付单'
      : '销售合同已生效入账，项目签约实绩已同步更新（交付模块未开启，自动旁路）';
  } else if (targetHub === 'purchaseContracts') {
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
    nextEvents = prependLiveEvent(nextEvents, '审批', `采购合同 ${task.docNo} 审批通过并进入备货`, 'sky');
    notice = '采购合同台账已同步更新为「进行中」';
  } else if (targetHub === 'loanContracts') {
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
    if (task.linkedProjectId || task.customerName) {
      nextProjects = prev.projects.map((p) =>
        (task.linkedProjectId && p.id === task.linkedProjectId) ||
        (task.customerName && p.customerName === task.customerName)
          ? { ...p, loanStatus: '借测中' }
          : p
      );
    }
    nextEvents = prependLiveEvent(nextEvents, '审批', `借测申请 ${task.docNo} 过审，项目已标记为借测中`, 'indigo');
    notice = '销售借测单已进入「设备准备」，关联项目借测状态已联动更新';
  } else if (targetHub === 'projectDelivery') {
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
    nextEvents = prependLiveEvent(nextEvents, '交付', `${task.title} 交付派单审批通过，已转入现场执行`, 'sky');
    notice = '项目交付总览已同步推进至「执行」';
  } else if (targetHub === 'renewProject') {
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
    nextEvents = prependLiveEvent(
      nextEvents,
      '续费',
      `${task.customerName || task.title} 续费审批通过 · ¥${((task.summaryAmount || 0) / 10000).toFixed(1)}万`,
      'sky'
    );
    notice = '续费项目总览已同步更新';
  } else {
    if (matchIdx >= 0) {
      list[matchIdx] = { ...list[matchIdx], status: '执行', progress: Math.max(list[matchIdx].progress || 0, 50) };
      nextHubData = { ...nextHubData, [targetHub]: list };
    }
    nextEvents = prependLiveEvent(nextEvents, '审批', `「${task.templateName}」${task.title} 终审通过`, 'sky');
  }

  return {
    nextState: {
      ...prev,
      hubData: nextHubData,
      projects: nextProjects,
      customers: nextCustomers,
      liveEvents: nextEvents,
    },
    notice,
  };
}
