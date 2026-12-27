import { computeDeliveryGrade } from '@/config/salesSevenSteps';
import { getTodayStr } from '@/utils/date';
import type { ProjectRecord } from '@/types/oa';
import { PROJECT_STAGE_ORDER, prependLiveEvent } from './storePersistence';
import { checkProjectPriceApproved } from './workflowWriteBack';
import type { PersistedState, StageGateResult } from './storeTypes';

export function evaluateProjectStageGate(
  state: PersistedState,
  project: ProjectRecord,
  nextStage: ProjectRecord['stage']
): { result: StageGateResult; bypassedByEdition: boolean } {
  if (project.stageSwitchOpen === false || project.stage === '丢单/取消') {
    return {
      bypassedByEdition: false,
      result: {
        ok: false,
        reason: 'STAGE_CLOSED',
        message: '该项目阶段开关已关闭（丢单/取消），请先重新开启阶段开关后再推进！',
      },
    };
  }

  const curIdx = PROJECT_STAGE_ORDER.indexOf(project.stage);
  const nextIdx = PROJECT_STAGE_ORDER.indexOf(nextStage);
  if (nextStage === '丢单/取消' || nextIdx <= curIdx) {
    return { bypassedByEdition: false, result: { ok: true } };
  }

  if (project.followMode === '主导项目') {
    const stageCfg = state.methodologyConfig?.stages.find((s) => s.stageKey === project.stage);
    const missingRequired = (stageCfg?.checkpoints || []).filter(
      (cp) => cp.required && !project.stageChecks?.[cp.id]?.passed
    );
    if (missingRequired.length > 0) {
      const stageLabel = stageCfg ? `${stageCfg.code} ${stageCfg.title}` : project.stage;
      return {
        bypassedByEdition: false,
        result: {
          ok: false,
          reason: 'NEED_CHECKPOINTS',
          message: `请先在「${stageLabel}」确认必检要点「${missingRequired[0].title}」后再推进`,
        },
      };
    }
  }

  if (nextIdx >= 2 && (!project.strategyPlan?.trim() || project.expectedAmount <= 0)) {
    return {
      bypassedByEdition: false,
      result: {
        ok: false,
        reason: 'NEED_STRATEGY',
        message: '请先完善推进策略与预签金额，再进入立项阶段',
      },
    };
  }

  const ironEnabled = state.editionConfig.features['sales.ironTriangle'] !== false;
  const isIronProject = ironEnabled && project.operationMode === 'ironTriangle';
  if (
    isIronProject &&
    nextIdx >= 2 &&
    !project.pocMeetings?.signedReportUploaded &&
    !project.techApproved
  ) {
    return {
      bypassedByEdition: false,
      result: {
        ok: false,
        reason: 'NEED_POC_REPORT',
        message: '请先归档 POC 客户签字报告，再推进立项',
      },
    };
  }

  const priceGateEnabled = state.editionConfig.features['sales.priceApproval'];
  let bypassedByEdition = false;
  if (nextStage === '合同签约') {
    if (priceGateEnabled && !checkProjectPriceApproved(project, state.hubData, state.tasks)) {
      return {
        bypassedByEdition: false,
        result: {
          ok: false,
          reason: 'NEED_PRICE_APPROVAL',
          message: '请先完成价格审批，再推进签约',
        },
      };
    }
    if (isIronProject && !project.reviewGates?.handoverSigned) {
      return {
        bypassedByEdition: false,
        result: {
          ok: false,
          reason: 'NEED_HANDOVER',
          message: '请先完成三方交接确认，再推进签约',
        },
      };
    }
    if (!priceGateEnabled) {
      bypassedByEdition = true;
    }
  }

  return { bypassedByEdition, result: { ok: true, bypassedByEdition } };
}

export function applyProjectStageAdvance(
  prev: PersistedState,
  project: ProjectRecord,
  nextStage: ProjectRecord['stage']
): PersistedState {
  const today = getTodayStr();
  const contractEnabled = prev.editionConfig.features['commerce.salesContract'];
  const deliveryEnabled = prev.editionConfig.features['consign.pmpDelivery'];

  let nextHubData = { ...prev.hubData };
  let nextEvents = prev.liveEvents;
  let nextCustomers = prev.customers;

  const nextProjects = prev.projects.map((p) =>
    p.id === project.id
      ? {
          ...p,
          stage: nextStage,
          projectStatus: nextStage === '合同签约' ? ('签约' as const) : p.projectStatus,
          winStatus: nextStage === '合同签约' ? ('必签' as const) : p.winStatus,
          lastFollowAt: today,
          stagnantDays: 0,
          stageStayDays: 0,
          stageEnteredAt: today,
        }
      : p
  );

  if (nextStage === '合同签约') {
    if (contractEnabled) {
      const contracts = [...(nextHubData.salesContracts || [])];
      const exists = contracts.some(
        (c) =>
          c.linkedProjectId === project.id ||
          (c.customer === project.customerName && c.title.includes(project.name.slice(0, 6)))
      );
      if (!exists) {
        const cCode = `XSHT-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 210)}`;
        contracts.unshift({
          id: `sc-${Date.now()}`,
          code: cCode,
          title: `${project.name}销售合同`,
          customer: project.customerName,
          owner: project.salesOwner,
          amount: project.expectedAmount,
          purchaseAmount: Math.round(project.expectedAmount * 0.72),
          receivedAmount: 0,
          invoiceAmount: 0,
          status: '进行中',
          subGroup: '总览',
          brand: project.brand,
          contractStageNode: '待审批',
          progress: 10,
          date: today,
          linkedProjectId: project.id,
          extra: '由项目签约门禁自动生成 · 制式标准合同待审批',
        });
        nextHubData = { ...nextHubData, salesContracts: contracts };
      }
    }

    nextCustomers = prev.customers.map((c) =>
      c.name === project.customerName
        ? { ...c, coopCount: c.coopCount + 1, totalAmount: (c.totalAmount || 0) + project.expectedAmount }
        : c
    );

    if (deliveryEnabled && !contractEnabled) {
      const deliveries = [...(nextHubData.projectDelivery || [])];
      const deliveryOwner = project.afterSalesOwner || '何志伟';
      const isIronDel = Boolean(
        project.operationMode === 'ironTriangle' ||
          project.isKeyProject ||
          project.expectedAmount >= 500000
      );
      const deliveryGrade = computeDeliveryGrade(project.expectedAmount, isIronDel);
      deliveries.unshift({
        id: `pd-${Date.now()}`,
        code: `JF-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 210)}`,
        title: `${project.name}PMP交付`,
        customer: project.customerName,
        owner: deliveryOwner,
        pmpTechOwner: deliveryOwner,
        amount: project.expectedAmount,
        status: '启动',
        subGroup: '我司服务',
        progress: 15,
        date: today,
        linkedProjectId: project.id,
        isIronTriangle: isIronDel,
        deliveryGrade,
        ironTriangleCode: project.ironTriangleCode,
        kcpGates: { kcp1: false, kcp2: false, kcp3: false, kcp4: false },
        handoverSummary: {
          clientGoal: project.reviewGates?.handoverClientGoal || project.driver,
          solutionBoundary:
            project.reviewGates?.handoverSolutionBoundary || `按 ${project.brand} 配置清单实施与验收`,
          pocConclusion:
            project.reviewGates?.handoverPocConclusion || '技术方案已获客户签字确认',
          salesOwner: project.salesOwner,
          preSalesOwner: project.preSalesOwner,
          deliveryOwner,
          signedAt: today,
        },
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
        extra: `由项目签约自动生成交付任务 · 交付定级 ${deliveryGrade}`,
      });
      nextHubData = { ...nextHubData, projectDelivery: deliveries };
    }

    nextEvents = prependLiveEvent(
      nextEvents,
      '签约',
      `${project.customerName}「${project.name}」正式签约 · ¥${(project.expectedAmount / 10000).toFixed(1)}万`,
      'emerald'
    );
  }

  return {
    ...prev,
    projects: nextProjects,
    hubData: nextHubData,
    customers: nextCustomers,
    liveEvents: nextEvents,
  };
}
