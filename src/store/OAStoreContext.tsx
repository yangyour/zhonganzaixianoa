import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_CONFIG } from '@/config/brand';
import {
  EDITION_PACKAGES,
  type EditionId,
  type FeatureFlagsMap,
  type FeatureKey,
} from '@/config/editions';
import {
  ACTIVE_PROJECT_STAGES,
  IRON_DELIVERY_KCP_LIST,
  STAGE_WIN_RATE,
  computeDeliveryGrade,
  type ProjectStageName,
} from '@/config/salesSevenSteps';
import {
  C631S_PRESET_CONFIG,
  METHODOLOGY_PRESETS,
  cloneMethodologyConfig,
  type MethodologyPresetId,
  type SalesMethodologyConfig,
} from '@/config/salesMethodology';
import {
  INITIAL_AI_PLATFORM_CONFIG,
  cloneAiPlatformConfig,
  type AiAgentProfile,
  type AiKnowledgeEntry,
  type AiPlatformConfig,
} from '@/config/aiAgents';
import type { KpiMetricDefinition } from '@/config/kpiLibrary';
import {
  INITIAL_CUSTOMERS,
  INITIAL_DAILY_REPORTS,
  INITIAL_INFO_ARTICLES,
  INITIAL_PROJECTS,
  ORG_EMPLOYEES,
  type DailyReportRow,
} from '@/mock/businessData';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import {
  INITIAL_CUSTOMER_ASSETS,
  INITIAL_KPI_TEMPLATES,
  INITIAL_MSP_TICKETS,
  INITIAL_SALES_TARGETS,
  INITIAL_USER_ACTION_OVERRIDES,
} from '@/mock/enhancedSeedData';
import {
  DELIVERY_CHECK_LABELS,
  INITIAL_HUB_DATA,
  INITIAL_LEADS,
  INITIAL_LIVE_EVENTS,
  RENEWAL_CHECK_LABELS,
} from '@/mock/hubSeedData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import {
  INITIAL_DELEGATIONS,
  INITIAL_WORKFLOW_TASKS,
  WORKFLOW_TEMPLATES,
} from '@/mock/workflows';
import { API_MODE, getAuthToken, setAuthToken } from '@/services/http';
import { authApi } from '@/services/api/auth.api';
import { editionApi } from '@/services/api/edition.api';
import {
  DEFAULT_RUNTIME_SETTINGS,
  getRuntimeMenus,
  getRuntimeSettings,
  type RuntimeMenuItem,
  type RuntimePublicSettings,
} from '@/services/api/runtimeConfig.api';
import { isTodoAssignedToCurrentUser } from '@/services/api/aiAssistant.api';
import {
  WORKFLOW_MUTATED_EVENT,
  generateIdempotencyKey,
  notifyWorkflowMutated,
  workflowApi,
} from '@/services/api/workflow.api';
import { getNowDateTimeStr, getNowMinuteStr, getTodayStr } from '@/utils/date';
import type {
  ChannelPartnerRecord,
  ContractExecRecord,
  CustomerAssetItem,
  CustomerClaimRequest,
  CustomerContactItem,
  CustomerRecord,
  CustomerTransferRecord,
  DataScopeMode,
  DeliveryKcpGates,
  EditionStateConfig,
  EquipmentLineItem,
  GenericRow,
  HubRow,
  InfoArticle,
  KpiDispatchRecord,
  KpiTemplateConfig,
  LeadItem,
  LiveActivityEvent,
  MspSyncedTicket,
  OverviewHubType,
  PermissionCode,
  PmpRiskLog,
  ProjectAnalysisEntry,
  ProjectClosingSummary,
  ProjectDeliveryPreReviews,
  ProjectPocMeetings,
  ProjectRecord,
  ProjectReviewGates,
  RolePersonaId,
  SalesTargetRecord,
  StartWorkflowPreset,
  UserActionOverride,
  UserProfile,
  WecomGroupBinding,
  WorkflowDelegation,
  WorkflowTaskItem,
  WorkflowTemplate,
} from '@/types/oa';

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  text: string;
}

export interface TargetRatioState {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
}

export interface StageGateResult {
  ok: boolean;
  bypassedByEdition?: boolean;
  reason?:
    | 'NEED_STRATEGY'
    | 'NEED_CHECKPOINTS'
    | 'NEED_PRICE_APPROVAL'
    | 'STAGE_CLOSED'
    | 'NEED_POC_REPORT'
    | 'NEED_HANDOVER';
  message?: string;
}

export interface SalesFunnelStageMetric {
  stage: Exclude<ProjectStageName, '丢单/取消'>;
  winRate: number;
  count: number;
  amountWan: number;
  weightedAmountWan: number;
}

interface PersistedState {
  schemaVersion?: number;
  user: UserProfile | null;
  watermarkEnabled: boolean;
  editionConfig: EditionStateConfig;
  userActionOverrides: UserActionOverride[];
  roleDeniedMenus: Record<string, string[]>;
  roleDataScopes: Record<string, DataScopeMode>;
  customKpiMetrics: KpiMetricDefinition[];
  kpiDispatches: KpiDispatchRecord[];
  wecomBindings: WecomGroupBinding[];
  tasks: WorkflowTaskItem[];
  delegations: WorkflowDelegation[];
  customers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  leads: LeadItem[];
  hubData: Record<OverviewHubType, HubRow[]>;
  mspTickets: MspSyncedTicket[];
  customerAssets: CustomerAssetItem[];
  salesTargets: SalesTargetRecord[];
  kpiTemplates: KpiTemplateConfig[];
  liveEvents: LiveActivityEvent[];
  articles: InfoArticle[];
  dailyReports: DailyReportRow[];
  genericData: Record<string, GenericRow[]>;
  targetRatios: TargetRatioState;
  methodologyConfig: SalesMethodologyConfig;
  aiPlatformConfig: AiPlatformConfig;
  customerClaimRequests: CustomerClaimRequest[];
  customerTransfers: CustomerTransferRecord[];
}

const STORAGE_KEY = 'zhonganoa_refined_state_v13';
const SCHEMA_VERSION = 13;

const INITIAL_CUSTOMER_CLAIMS: CustomerClaimRequest[] = [
  {
    id: 'ccr-1',
    code: 'KHGS-202612-001',
    customerId: 'cus-12',
    customerName: '立讯精密工业股份有限公司',
    currentOwner: '王海洋',
    applicant: '刘思远',
    applicantDept: '销售二部（金融与大客户）',
    approver: '陈志远',
    reasonType: '已有关键人关系',
    relationDesc: '已与客户东莞园区 IT 总监建立直接联系，对方近期计划启动产线隔离安全项目，原跟进已停滞超 30 天。',
    status: '待审批',
    createdAt: '2026-12-23 15:20',
  },
];

const INITIAL_CUSTOMER_TRANSFERS: CustomerTransferRecord[] = [
  {
    id: 'ctr-1',
    customerId: 'cus-09',
    customerName: '深圳市元征科技股份有限公司',
    fromOwner: '张晓明',
    toOwner: '方明',
    reasonType: '员工离职交接',
    syncedProjectCount: 1,
    remark: '张晓明离职前完成存量维保与在跟项目交接',
    operator: '陈志远',
    transferredAt: '2026-12-10 10:30',
  },
];

const INITIAL_WECOM_BINDINGS: WecomGroupBinding[] = [
  {
    id: 'wb-1',
    groupName: '【思乐数据】众安 MSP 安全托管群',
    channelName: '企微群-MSP托管通道',
    customerName: '深圳市思乐数据技术有限公司',
    productLine: '深信服 AF/EDR',
    autoCreate: true,
  },
  {
    id: 'wb-2',
    groupName: '【迈瑞医疗】零信任网关运维支持群',
    channelName: '企微群-医疗大客 VIP',
    customerName: '深圳迈瑞生物医疗电子股份有限公司',
    productLine: '深信服 aTrust',
    autoCreate: true,
  },
  {
    id: 'wb-3',
    groupName: '【比亚迪精密】研发图纸防泄密保障群',
    channelName: '企微群-新能源制造通道',
    customerName: '比亚迪精密制造有限公司',
    productLine: 'IP-guard DLP',
    autoCreate: true,
  },
];

const DEFAULT_ROLE_DATA_SCOPES: Record<string, DataScopeMode> = Object.fromEntries(
  BRAND_CONFIG.demoPersonas.map((p) => [p.id, p.dataScope])
);

const DEFAULT_ROLE_DENIED_MENUS: Record<string, string[]> = {
  admin: [],
  director: [],
  sales: ['consign', 'commerce'],
  sales_peer: ['consign', 'commerce'],
  presales: ['commerce', 'operation'],
  finance: ['sales', 'consign'],
};

const DEFAULT_PERSONA = BRAND_CONFIG.demoPersonas[0];

const PROJECT_STAGE_ORDER: ProjectRecord['stage'][] = [...ACTIVE_PROJECT_STAGES];

function buildUserFromPersona(
  personaId: RolePersonaId,
  authMethod: UserProfile['authMethod'] = '账号密码'
): UserProfile {
  const persona = BRAND_CONFIG.demoPersonas.find((p) => p.id === personaId) || DEFAULT_PERSONA;
  return {
    id: `u-${persona.id}`,
    username: persona.username,
    name: persona.name,
    phone: persona.phone,
    email: persona.email,
    department: persona.department,
    role: persona.role,
    avatarText: persona.avatarText,
    isAdmin: persona.isAdmin,
    personaId: persona.id,
    dataScope: persona.dataScope,
    managerName: persona.managerName,
    authMethod,
    permissions: [...persona.permissions],
  };
}

function buildInitialGenericData(): Record<string, GenericRow[]> {
  const map: Record<string, GenericRow[]> = {};
  for (const [key, schema] of Object.entries(MODULE_SCHEMAS)) {
    map[key] = schema.rows;
  }
  return map;
}

const LEGACY_COMPOSITE_LLM_MODEL = 'deepseek-chat / qwen-max';

function normalizeAiPlatformLlm(cfg: AiPlatformConfig): AiPlatformConfig {
  const modelName = (cfg.llm?.modelName || '').trim();
  if (!modelName || modelName === LEGACY_COMPOSITE_LLM_MODEL) {
    return {
      ...cfg,
      llm: {
        ...cfg.llm,
        modelName: 'deepseek-chat',
      },
    };
  }
  return cfg;
}

function getDefaultState(): PersistedState {
  return {
    schemaVersion: SCHEMA_VERSION,
    user: null,
    watermarkEnabled: BRAND_CONFIG.defaultWatermarkEnabled,
    editionConfig: {
      editionId: 'enterprise',
      features: { ...EDITION_PACKAGES.enterprise.features },
    },
    userActionOverrides: INITIAL_USER_ACTION_OVERRIDES,
    roleDeniedMenus: { ...DEFAULT_ROLE_DENIED_MENUS },
    roleDataScopes: { ...DEFAULT_ROLE_DATA_SCOPES },
    customKpiMetrics: [],
    kpiDispatches: [
      {
        id: 'kd-1',
        empName: '陈志远',
        templateId: 'tpl-sales',
        templateName: '大客户销售季度绩效模板',
        cycle: '季度',
        period: '2026 Q4',
        status: '考核中',
        autoScore: 93.4,
        dispatchedAt: '2026-12-01',
      },
      {
        id: 'kd-2',
        empName: '王海洋',
        templateId: 'tpl-sales',
        templateName: '大客户销售季度绩效模板',
        cycle: '季度',
        period: '2026 Q4',
        status: '待确认',
        autoScore: 86.2,
        dispatchedAt: '2026-12-01',
      },
    ],
    wecomBindings: INITIAL_WECOM_BINDINGS,
    tasks: INITIAL_WORKFLOW_TASKS,
    delegations: INITIAL_DELEGATIONS,
    customers: INITIAL_CUSTOMERS,
    channels: INITIAL_CHANNELS,
    projects: INITIAL_PROJECTS,
    leads: INITIAL_LEADS,
    hubData: INITIAL_HUB_DATA,
    mspTickets: INITIAL_MSP_TICKETS,
    customerAssets: INITIAL_CUSTOMER_ASSETS,
    salesTargets: INITIAL_SALES_TARGETS,
    kpiTemplates: INITIAL_KPI_TEMPLATES,
    liveEvents: INITIAL_LIVE_EVENTS,
    articles: INITIAL_INFO_ARTICLES,
    dailyReports: INITIAL_DAILY_REPORTS,
    genericData: buildInitialGenericData(),
    targetRatios: { q1: 15, q2: 15, q3: 30, q4: 40 },
    methodologyConfig: cloneMethodologyConfig(C631S_PRESET_CONFIG),
    aiPlatformConfig: normalizeAiPlatformLlm(cloneAiPlatformConfig(INITIAL_AI_PLATFORM_CONFIG)),
    customerClaimRequests: INITIAL_CUSTOMER_CLAIMS,
    customerTransfers: INITIAL_CUSTOMER_TRANSFERS,
  };
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const defaults = getDefaultState();
    if (API_MODE === 'remote' && (!getAuthToken() || parsed.user?.id === `u-${parsed.user?.personaId}`)) {
      // 旧会话只缓存了演示身份，重新登录后使用实际员工编号。
      return defaults;
    }
    if (parsed.schemaVersion !== SCHEMA_VERSION) {
      return { ...defaults, user: parsed.user || null };
    }
    return {
      ...defaults,
      ...parsed,
      schemaVersion: SCHEMA_VERSION,
      editionConfig: parsed.editionConfig
        ? {
            editionId: parsed.editionConfig.editionId,
            features: {
              ...(EDITION_PACKAGES[parsed.editionConfig.editionId]?.features ||
                defaults.editionConfig.features),
              ...(parsed.editionConfig.features || {}),
            },
          }
        : defaults.editionConfig,
      userActionOverrides: parsed.userActionOverrides || defaults.userActionOverrides,
      channels: parsed.channels && parsed.channels.length ? parsed.channels : defaults.channels,
      leads: parsed.leads && parsed.leads.length ? parsed.leads : defaults.leads,
      mspTickets: parsed.mspTickets && parsed.mspTickets.length ? parsed.mspTickets : defaults.mspTickets,
      customerAssets: parsed.customerAssets && parsed.customerAssets.length ? parsed.customerAssets : defaults.customerAssets,
      salesTargets: parsed.salesTargets && parsed.salesTargets.length ? parsed.salesTargets : defaults.salesTargets,
      kpiTemplates: parsed.kpiTemplates && parsed.kpiTemplates.length ? parsed.kpiTemplates : defaults.kpiTemplates,
      liveEvents: parsed.liveEvents && parsed.liveEvents.length ? parsed.liveEvents : defaults.liveEvents,
      hubData: {
        ...defaults.hubData,
        ...(parsed.hubData || {}),
      },
      genericData: {
        ...defaults.genericData,
        ...(parsed.genericData || {}),
      },
      methodologyConfig: parsed.methodologyConfig || defaults.methodologyConfig,
      aiPlatformConfig: normalizeAiPlatformLlm(parsed.aiPlatformConfig || defaults.aiPlatformConfig),
      customerClaimRequests: parsed.customerClaimRequests || defaults.customerClaimRequests,
      customerTransfers: parsed.customerTransfers || defaults.customerTransfers,
    };
  } catch {
    return getDefaultState();
  }
}

function prependLiveEvent(
  events: LiveActivityEvent[],
  tag: LiveActivityEvent['tag'],
  text: string,
  tone: LiveActivityEvent['tone'],
  region: LiveActivityEvent['region'] = '华南大区'
): LiveActivityEvent[] {
  const ev: LiveActivityEvent = {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    time: getNowDateTimeStr().slice(11),
    tag,
    region,
    text,
    tone,
  };
  return [ev, ...events].slice(0, 30);
}

function mapTemplateToHub(templateCode: string, templateName: string): OverviewHubType | null {
  if (templateCode === 'wf_price_approval' || templateName.includes('价格审批')) return 'priceApproval';
  if (templateCode === 'wf_sales_contract' || templateName.includes('销售合同')) return 'salesContracts';
  if (templateCode === 'wf_purchase_contract' || templateName.includes('采购合同')) return 'purchaseContracts';
  if (templateCode === 'wf_sales_loan' || templateName.includes('借测')) return 'loanContracts';
  if (templateCode === 'wf_test' || templateName.includes('测试')) return 'projectTest';
  if (templateCode === 'wf_delivery' || templateName.includes('交付')) return 'projectDelivery';
  if (templateCode === 'wf_400' || templateCode === 'wf_inspection' || templateName.includes('400') || templateName.includes('巡检')) {
    return 'serviceManage';
  }
  if (templateCode === 'wf_renew' || templateName.includes('续费')) return 'renewProject';
  if (templateCode === 'wf_client_op' || templateName.includes('客户经营')) return 'customerOp';
  return null;
}

function checkProjectPriceApproved(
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
function applyWorkflowWriteBack(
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
      (task.customerName && r.customer === task.customerName && r.status !== '审批完成' && r.status !== '已完成')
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
    // ATB 评审与价格毛利审批合并闭环：价格终审通过自动回写关联项目 ATB 状态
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
      const received = existing.receivedAmount ?? Math.round(((existing.amount || 0) * (existing.progress || 0)) / 100);
      const pct = existing.amount ? Math.min(100, Math.round((received / existing.amount) * 100)) : existing.progress || 15;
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

    // 自动联动生成项目交付任务（仅当套餐开启了交付模块且尚未存在时）
    const deliveryList = [...(nextHubData.projectDelivery || [])];
    const deliveryEnabled = prev.editionConfig?.features?.['consign.pmpDelivery'] !== false;
    const hasDelivery = deliveryList.some(
      (d) => d.linkedContractCode === contractCode || (task.customerName && d.title.includes(task.title.slice(0, 6)))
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

    // 同步推进关联销售项目进入「合同签约」
    nextProjects = prev.projects.map((p) => {
      if (
        (task.linkedProjectId && p.id === task.linkedProjectId) ||
        (task.customerName && p.customerName === task.customerName && p.stage !== '合同签约' && p.stage !== '丢单/取消')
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

    // 同步增加客户累计合作额与合作次数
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
      list[matchIdx] = { ...list[matchIdx], status: '进行中', progress: Math.max(list[matchIdx].progress || 0, 50), extra: '审批通过 · 已下发供应商备货' };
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
      list[matchIdx] = { ...list[matchIdx], status: '设备准备', progress: Math.max(list[matchIdx].progress || 0, 35), extra: '审批通过 · 仓库备货中' };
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
        (task.linkedProjectId && p.id === task.linkedProjectId) || (task.customerName && p.customerName === task.customerName)
          ? { ...p, loanStatus: '借测中' }
          : p
      );
    }
    nextEvents = prependLiveEvent(nextEvents, '审批', `借测申请 ${task.docNo} 过审，项目已标记为借测中`, 'indigo');
    notice = '销售借测单已进入「设备准备」，关联项目借测状态已联动更新';
  } else if (targetHub === 'projectDelivery') {
    if (matchIdx >= 0) {
      list[matchIdx] = { ...list[matchIdx], status: '执行', progress: Math.max(list[matchIdx].progress || 0, 40), extra: '交付派单已审批，现场实施中' };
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
      list[matchIdx] = { ...list[matchIdx], status: '必签', progress: Math.max(list[matchIdx].progress || 0, 80), extra: '续费审批通过 · 待终签' };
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
    nextEvents = prependLiveEvent(nextEvents, '续费', `${task.customerName || task.title} 续费审批通过 · ¥${((task.summaryAmount || 0) / 10000).toFixed(1)}万`, 'sky');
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

interface OAStoreValue {
  user: UserProfile | null;
  watermarkEnabled: boolean;
  editionConfig: EditionStateConfig;
  userActionOverrides: UserActionOverride[];
  roleDeniedMenus: Record<string, string[]>;
  roleDataScopes: Record<string, DataScopeMode>;
  customKpiMetrics: KpiMetricDefinition[];
  kpiDispatches: KpiDispatchRecord[];
  wecomBindings: WecomGroupBinding[];
  sidebarCollapsed: boolean;
  commandOpen: boolean;
  onboardingOpen: boolean;
  activeTaskModal: WorkflowTaskItem | null;
  startTemplateModal: WorkflowTemplate | null;
  startWorkflowPreset: StartWorkflowPreset | null;
  toasts: ToastMessage[];
  tasks: WorkflowTaskItem[];
  delegations: WorkflowDelegation[];
  customers: CustomerRecord[];
  visibleCustomers: CustomerRecord[];
  channels: ChannelPartnerRecord[];
  projects: ProjectRecord[];
  visibleProjects: ProjectRecord[];
  leads: LeadItem[];
  visibleLeads: LeadItem[];
  hubData: Record<OverviewHubType, HubRow[]>;
  getVisibleHubRows: (hub: OverviewHubType) => HubRow[];
  mspTickets: MspSyncedTicket[];
  visibleMspTickets: MspSyncedTicket[];
  customerAssets: CustomerAssetItem[];
  visibleAssets: CustomerAssetItem[];
  salesTargets: SalesTargetRecord[];
  visibleSalesTargets: SalesTargetRecord[];
  kpiTemplates: KpiTemplateConfig[];
  liveEvents: LiveActivityEvent[];
  articles: InfoArticle[];
  dailyReports: DailyReportRow[];
  visibleDailyReports: DailyReportRow[];
  genericData: Record<string, GenericRow[]>;
  targetRatios: TargetRatioState;
  methodologyConfig: SalesMethodologyConfig;
  aiPlatformConfig: AiPlatformConfig;
  aiDrawerOpen: boolean;
  activeAiAgentId: string;
  aiPrefillPrompt: string | null;
  customerClaimRequests: CustomerClaimRequest[];
  customerTransfers: CustomerTransferRecord[];
  todoCount: number;
  unreadCount: number;
  remotePendingTodos: WorkflowTaskItem[];
  refreshWorkflowBadges: () => void;
  editionReady: boolean;
  runtimeSettings: RuntimePublicSettings;
  runtimeMenus: RuntimeMenuItem[];
  refreshRuntimeConfig: () => Promise<void>;
  refreshEditionConfig: () => Promise<void>;
  refreshRemoteWatermark: () => Promise<void>;
  syncEditionConfig: (config: EditionStateConfig) => void;

  // AI Digital Assistants & Department Agents
  setAiDrawerOpen: (v: boolean) => void;
  setActiveAiAgentId: (id: string) => void;
  clearAiPrefillPrompt: () => void;
  openAiAssistant: (agentId?: string, prefillPrompt?: string) => void;
  updateAiPlatformConfig: (
    updater: (prev: AiPlatformConfig) => AiPlatformConfig,
    options?: { silent?: boolean }
  ) => void;
  upsertAiAgent: (agent: AiAgentProfile) => void;
  deleteAiAgent: (agentId: string) => void;
  upsertAgentKnowledge: (agentId: string, entry: AiKnowledgeEntry) => void;
  deleteAgentKnowledge: (agentId: string, entryId: string) => void;
  resetAiPlatformConfig: () => void;
  launchHrConversionWorkflow: () => Promise<void>;

  // Sales Methodology & Process Customization
  updateMethodologyConfig: (updater: (prev: SalesMethodologyConfig) => SalesMethodologyConfig) => void;
  applyMethodologyPreset: (presetId: MethodologyPresetId) => void;
  resetMethodologyConfig: () => void;

  // Customer Archive Claim & Handover
  requestCustomerClaim: (payload: {
    customerId: string;
    reasonType: CustomerClaimRequest['reasonType'];
    relationDesc: string;
  }) => void;
  handleCustomerClaim: (requestId: string, decision: '已同意' | '已驳回') => void;
  handoverCustomers: (payload: {
    customerIds: string[];
    fromOwner: string;
    toOwner: string;
    reasonType: CustomerTransferRecord['reasonType'];
    syncActiveProjects: boolean;
    remark: string;
  }) => void;

  // Edition & FeatureGate & 4-Layer Permission
  isFeatureEnabled: (key: FeatureKey) => boolean;
  switchEdition: (editionId: EditionId) => void;
  toggleFeature: (key: FeatureKey) => void;
  setUserActionOverride: (
    userId: string,
    userName: string,
    permission: PermissionCode,
    effect: 'ALLOW' | 'DENY' | 'CLEAR',
    reason?: string
  ) => void;
  toggleRoleMenuAccess: (personaId: string, menuKey: string) => void;
  setRoleDataScope: (personaId: string, scope: DataScopeMode) => void;
  getCurrentDisabledMenus: () => string[];
  canViewRecord: (record: {
    owner?: string;
    salesOwner?: string;
    preSalesOwner?: string;
    afterSalesOwner?: string;
    dept?: string;
  }) => boolean;
  getSalesFunnelMetrics: (sourceProjects?: ProjectRecord[]) => SalesFunnelStageMetric[];

  login: (username: string, password: string) => boolean;
  loginWithSSO: (method: NonNullable<UserProfile['authMethod']>, identity: UserProfile | RolePersonaId) => void;
  switchPersona: (personaId: RolePersonaId) => void;
  hasPermission: (code: PermissionCode) => boolean;
  logout: () => Promise<void>;
  toggleWatermark: () => void;
  setWatermarkEnabled: (enabled: boolean) => void;
  setSidebarCollapsed: (v: boolean) => void;
  setCommandOpen: (v: boolean) => void;
  setOnboardingOpen: (v: boolean) => void;
  openTaskDetail: (task: WorkflowTaskItem | null) => void;
  openStartWorkflow: (template: WorkflowTemplate | null, preset?: StartWorkflowPreset | null) => void;
  pushToast: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;
  resetDemoData: () => void;

  // Workflow mutations
  handleTaskAction: (
    taskId: string,
    action: '同意' | '驳回' | '转办' | '暂存',
    comment: string,
    transferTo?: string,
    rejectNodeName?: string
  ) => void;
  forceCompleteWorkflow: (taskId: string, comment?: string) => void;
  batchApproveTasks: (taskIds: string[], action: '同意' | '转办', transferTo?: string) => void;
  addSignTask: (taskId: string, signer: string, comment: string) => void;
  urgeTask: (taskId: string) => void;
  withdrawTask: (taskId: string) => void;
  forwardReadTask: (taskId: string, targetUser: string, comment: string) => void;
  markUnreadAsRead: (taskIds: string[]) => void;
  startNewWorkflow: (payload: {
    template: WorkflowTemplate;
    title: string;
    customerName?: string;
    amount?: number;
    linkedProjectId?: string;
    marginRate?: number;
    items?: EquipmentLineItem[];
    remark: string;
  }) => void;
  addDelegation: (item: Omit<WorkflowDelegation, 'id'>) => void;
  deleteDelegation: (id: string) => void;

  // Lead mutations
  addLead: (customer: string, source: string, note?: string) => void;
  claimLead: (id: string) => void;
  commentLead: (id: string, comment: string) => void;
  convertLeadToProject: (
    leadId: string,
    payload: {
      projectName: string;
      brand: ProjectRecord['brand'];
      expectedAmount: number;
    }
  ) => void;

  // Project mutations & 7-step stage gate & Win analysis & Iron Triangle
  addProject: (project: Omit<ProjectRecord, 'id' | 'code'>) => void;
  updateProject: (id: string, patch: Partial<ProjectRecord>) => void;
  updateProjectStrategy: (id: string, strategyPlan: string) => void;
  updateProjectCheckpoint: (
    projectId: string,
    checkpointId: string,
    passed: boolean,
    note?: string,
    selectedTags?: string[]
  ) => void;
  toggleProjectCoachCriteria: (projectId: string, index: number) => void;
  saveProjectWinAnalysis: (projectId: string, winAnalysis: Record<string, string>) => void;
  updateProjectAnalysisEntry: (
    projectId: string,
    itemId: string,
    patch: Partial<ProjectAnalysisEntry>
  ) => void;
  syncProjectNextPlanToDailyReport: (projectId: string, planText: string) => void;
  saveProjectClosingSummary: (projectId: string, summary: ProjectClosingSummary) => void;
  addProjectFollowLog: (
    projectId: string,
    content: string,
    syncDailyReport?: boolean,
    extra?: { strategy?: string; plan?: string }
  ) => void;
  closeProjectStageSwitch: (projectId: string, lossReason: string, remark?: string) => void;
  reopenProjectStageSwitch: (projectId: string) => void;
  advanceProjectStage: (projectId: string, nextStage: ProjectRecord['stage']) => StageGateResult;
  isProjectPriceApproved: (projectId: string) => boolean;
  toggleProjectEvidence: (projectId: string, evidenceKey: string) => void;
  updateProjectPocMeetings: (projectId: string, patch: Partial<ProjectPocMeetings>) => void;
  updateProjectDeliveryPreReview: (projectId: string, patch: Partial<ProjectDeliveryPreReviews>) => void;
  updateProjectReviewGate: (projectId: string, patch: Partial<ProjectReviewGates>) => void;
  toggleDeliveryKcp: (rowId: string, kcpKey: keyof DeliveryKcpGates) => void;
  promoteCustomersToIronTriangle: (
    customerIds: string[],
    payload: {
      salesOwner?: string;
      preSalesOwner: string;
      afterSalesOwner: string;
      annualTargetWan?: number;
      admissionNote: string;
    }
  ) => void;

  // Hub / ERP / PMP / WeCom / MSP mutations
  updateHubRow: (hub: OverviewHubType, rowId: string, patch: Partial<HubRow>) => void;
  advanceHubStage: (hub: OverviewHubType, rowId: string, linearStages: string[]) => boolean;
  syncContractToErp: (contractId: string, hub?: 'salesContracts' | 'purchaseContracts') => void;
  addPmpRisk: (
    hub: 'projectDelivery' | 'projectTest',
    rowId: string,
    risk: Omit<PmpRiskLog, 'id' | 'createdAt' | 'status'>
  ) => void;
  togglePmpCheck: (hub: 'projectDelivery' | 'projectTest', rowId: string, checkKey: string) => void;
  notifyPmpStakeholders: (hub: 'projectDelivery' | 'projectTest', rowId: string) => void;
  simulateWecomScreenshotTicket: (payload: {
    customerName: string;
    channelName: string;
    groupName: string;
    issuePoint: string;
    note: string;
    imageDataUrl?: string;
  }) => void;
  dispatchMspTicket: (payload: {
    customerName: string;
    customerCode: string;
    title: string;
    category: MspSyncedTicket['category'];
    severity: MspSyncedTicket['severity'];
  }) => void;
  toggleDeliveryCheck: (rowId: string, index: number) => void;
  toggleRenewalCheck: (rowId: string, index: number) => void;
  confirmRenewalWin: (rowId: string) => boolean;
  recordContractPayment: (contractId: string, payAmount: number, remark?: string) => boolean;
  convertOpToLead: (opRowId: string) => void;
  advanceRealtimeProgress: (
    sourceType: 'project' | 'delivery' | 'contract' | 'channel',
    sourceId: string,
    delta: number
  ) => void;

  // Channel / Customer / Asset / Target / KPI / Daily Report / Generic mutations
  addChannel: (channel: Omit<ChannelPartnerRecord, 'id' | 'code' | 'followLogs'>) => void;
  updateChannel: (id: string, patch: Partial<ChannelPartnerRecord>) => void;
  handoverChannels: (ids: string[], newOwner: string) => void;
  addChannelFollowUp: (id: string, content: string) => void;
  addCustomer: (customer: Omit<CustomerRecord, 'id'>) => void;
  updateCustomer: (id: string, patch: Partial<CustomerRecord>) => void;
  deleteCustomers: (ids: string[]) => void;
  addCustomerContact: (customerId: string, contact: Omit<CustomerContactItem, 'id'>) => void;
  toggleCustomerFollow: (customerId: string) => void;
  syncDecisionChainToCustomer: (
    projectId: string,
    selection: { role: string; stance: string; contactName?: string }[]
  ) => void;
  addCustomerAsset: (asset: Omit<CustomerAssetItem, 'id'>) => void;
  updateCustomerAssetsOwner: (ids: string[], newOwner: string) => void;
  addContractExecRecord: (
    hub: 'salesContracts' | 'purchaseContracts',
    contractId: string,
    record: Omit<ContractExecRecord, 'id' | 'operator'>
  ) => boolean;
  recordPurchasePayment: (poId: string, payAmount: number, remark?: string) => boolean;
  addPmpFollowLog: (hub: 'projectDelivery' | 'projectTest', rowId: string, content: string) => void;
  submitPmpReview: (
    hub: 'projectDelivery' | 'projectTest',
    rowId: string,
    scores: { label: string; score: number }[]
  ) => void;
  replyWecomTicket: (rowId: string, text: string) => void;
  create400Ticket: (payload: {
    customer: string;
    title: string;
    snCode?: string;
    owner?: string;
    extra?: string;
    ticketSource?: HubRow['ticketSource'];
  }) => void;
  upsertWecomBinding: (binding: Omit<WecomGroupBinding, 'id'> & { id?: string }) => void;
  autoGenerateExpiringRenewals: () => number;
  addCustomKpiMetric: (metric: KpiMetricDefinition) => void;
  dispatchKpiEvaluations: (templateId: string, empNames: string[], period: string) => void;
  calibrateKpiEvaluation: (dispatchId: string, score: number, note: string) => void;
  saveKpiTemplate: (template: KpiTemplateConfig) => void;
  upsertSalesTarget: (target: SalesTargetRecord) => void;
  updateKaClientTarget: (customerId: string, annualTargetWan: number, quarterTargetWan?: number) => void;
  addArticle: (article: Omit<InfoArticle, 'id' | 'views'>) => void;
  updateArticle: (id: string, patch: Partial<Omit<InfoArticle, 'id'>>) => void;
  deleteArticle: (id: string) => void;
  markArticleRead: (id: string) => void;
  addDailyReport: (row: Omit<DailyReportRow, 'id' | 'code'> & { id?: string; code?: string }) => void;
  reviewDailyReport: (id: string, comment?: string) => void;
  markDailyReportRead: (id: string) => void;
  toggleDailyReportStatus: (id: string) => void;
  addGenericRecord: (moduleCode: string, row: Record<string, unknown>) => void;
  updateGenericRecord: (moduleCode: string, id: string, patch: Record<string, unknown>) => void;
  deleteGenericRecords: (moduleCode: string, ids: string[]) => void;
  updateTargetRatios: (ratios: TargetRatioState) => void;
}

const EMPTY_HUB_ROWS: HubRow[] = [];

function sanitizeWorkflowTitle(title: string): string {
  return title.replace(/POC(?:\s+POC)+/gi, 'POC');
}

function isSameEditionConfig(
  a: EditionStateConfig | undefined,
  b: EditionStateConfig
): boolean {
  if (!a || a.editionId !== b.editionId) return false;
  if (a.deniedMenuKeys?.join('\n') !== b.deniedMenuKeys?.join('\n')) return false;
  const aKeys = Object.keys(a.features || {}) as FeatureKey[];
  const bKeys = Object.keys(b.features || {}) as FeatureKey[];
  if (aKeys.length !== bKeys.length) return false;
  for (const key of bKeys) {
    if (Boolean(a.features[key]) !== Boolean(b.features[key])) return false;
  }
  return true;
}

const OAStoreContext = createContext<OAStoreValue | null>(null);

export const OAStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(loadState);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [activeAiAgentId, setActiveAiAgentId] = useState('agent-personal');
  const [aiPrefillPrompt, setAiPrefillPrompt] = useState<string | null>(null);
  const [activeTaskModal, setActiveTaskModal] = useState<WorkflowTaskItem | null>(null);
  const [startTemplateModal, setStartTemplateModal] = useState<WorkflowTemplate | null>(null);
  const [startWorkflowPreset, setStartWorkflowPreset] = useState<StartWorkflowPreset | null>(null);
  const [remoteBadgeCounts, setRemoteBadgeCounts] = useState<{ todo: number; unread: number } | null>(null);
  const [remotePendingTodos, setRemotePendingTodos] = useState<WorkflowTaskItem[]>([]);
  const badgeFetchSeqRef = useRef(0);
  const [editionUserId, setEditionUserId] = useState<string | null>(null);
  const editionFetchSeqRef = useRef(0);
  const editionFetchingKeyRef = useRef<string | null>(null);
  const [runtimeSettings, setRuntimeSettings] = useState<RuntimePublicSettings>(() => ({
    ...DEFAULT_RUNTIME_SETTINGS,
    watermarkEnabled: state.watermarkEnabled,
  }));
  const [runtimeMenus, setRuntimeMenus] = useState<RuntimeMenuItem[]>([]);
  const runtimeConfigSeqRef = useRef(0);
  const watermarkFetchSeqRef = useRef(0);
  const watermarkFetchingKeyRef = useRef<string | null>(null);
  const loggingOutRef = useRef(false);
  const hrConvBusyRef = useRef(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (API_MODE === 'remote') {
      // 身份变更与登录结果一同生效，不等待业务快照的防抖计时器。
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const cached = raw ? JSON.parse(raw) : {};
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cached, user: state.user }));
      } catch {
        // 浏览器禁用存储时仅保留本次会话。
      }
    }
  }, [state.user]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // 存储配额满时静默降级至内存态
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((handle) => window.clearTimeout(handle));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      badgeFetchSeqRef.current += 1;
      runtimeConfigSeqRef.current += 1;
      watermarkFetchSeqRef.current += 1;
      watermarkFetchingKeyRef.current = null;
      setRemoteBadgeCounts(null);
      setRemotePendingTodos([]);
      setRuntimeMenus([]);
      setRuntimeSettings({ ...DEFAULT_RUNTIME_SETTINGS });
      setEditionUserId(null);
      setState((prev) => ({ ...prev, user: null }));
    };
    window.addEventListener('oa:auth-expired', onExpired);
    return () => window.removeEventListener('oa:auth-expired', onExpired);
  }, []);

  const refreshWorkflowBadges = useCallback(() => {
    if (API_MODE !== 'remote') return;
    const token = getAuthToken()?.trim();
    const hasValidToken = Boolean(
      token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-')
    );
    const onLoginPage =
      typeof window !== 'undefined' &&
      (window.location.pathname === '/login' || window.location.pathname.startsWith('/login/'));
    if (!state.user?.id || !hasValidToken || onLoginPage) {
      badgeFetchSeqRef.current += 1;
      setRemoteBadgeCounts(null);
      setRemotePendingTodos([]);
      return;
    }

    const seq = ++badgeFetchSeqRef.current;
    const currentUserName = state.user.name;
    void Promise.all([
      workflowApi.listTasks('todo', { page: 1, pageSize: 6 }, { currentUserName }),
      workflowApi.listTasks('unread', { page: 1, pageSize: 1 }, { currentUserName }),
    ])
      .then(([todoRes, unreadRes]) => {
        if (badgeFetchSeqRef.current !== seq) return;
        setRemoteBadgeCounts({
          todo: todoRes.meta.total,
          unread: unreadRes.meta.total,
        });
        setRemotePendingTodos(
          Array.isArray(todoRes.items)
            ? todoRes.items.map((item) => ({ ...item, title: sanitizeWorkflowTitle(item.title) }))
            : []
        );
      })
      .catch(() => {
        if (badgeFetchSeqRef.current !== seq) return;
        setRemoteBadgeCounts({ todo: 0, unread: 0 });
        setRemotePendingTodos([]);
      });
  }, [state.user?.id, state.user?.username, state.user?.name]);

  const syncEditionConfig = useCallback((config: EditionStateConfig) => {
    const editionId: EditionId =
      config?.editionId && EDITION_PACKAGES[config.editionId] ? config.editionId : 'enterprise';
    const normalized: EditionStateConfig = {
      editionId,
      features: {
        ...EDITION_PACKAGES[editionId].features,
        ...(config?.features || {}),
      },
    };
    editionFetchSeqRef.current += 1;
    setState((prev) =>
      isSameEditionConfig(prev.editionConfig, normalized)
        ? prev
        : { ...prev, editionConfig: normalized }
    );
  }, []);

  const refreshEditionConfig = useCallback(async () => {
    if (API_MODE !== 'remote') return;
    const token = getAuthToken()?.trim();
    const hasValidToken = Boolean(
      token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-')
    );
    const onLoginPage =
      typeof window !== 'undefined' &&
      (window.location.pathname === '/login' || window.location.pathname.startsWith('/login/'));
    if (!state.user?.id || !hasValidToken || onLoginPage) {
      return;
    }

    const fetchKey = `${state.user.id}:${token}`;
    if (editionFetchingKeyRef.current === fetchKey) {
      return;
    }
    editionFetchingKeyRef.current = fetchKey;
    const seq = ++editionFetchSeqRef.current;

    try {
      const res = await editionApi.getEditionState();
      if (editionFetchSeqRef.current !== seq) return;
      const remoteEdition = res.data;
      if (!remoteEdition) return;
      setEditionUserId(state.user.id);
      const editionId: EditionId =
        remoteEdition.editionId && EDITION_PACKAGES[remoteEdition.editionId]
          ? remoteEdition.editionId
          : 'enterprise';
      const normalized: EditionStateConfig = {
        editionId,
        deniedMenuKeys: remoteEdition.deniedMenuKeys,
        features: {
          ...EDITION_PACKAGES[editionId].features,
          ...(remoteEdition.features || {}),
        },
      };
      setState((prev) =>
        isSameEditionConfig(prev.editionConfig, normalized)
          ? prev
          : { ...prev, editionConfig: normalized }
      );
    } catch {
      // 后端未就绪或网络抖动时保留当前套餐配置
    } finally {
      if (editionFetchingKeyRef.current === fetchKey) {
        editionFetchingKeyRef.current = null;
      }
    }
  }, [state.user?.id, state.user?.username, state.user?.personaId]);

  const refreshRuntimeConfig = useCallback(async () => {
    if (API_MODE === 'remote') {
      const token = getAuthToken()?.trim();
      const hasValidToken = Boolean(
        token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-')
      );
      const onLoginPage =
        typeof window !== 'undefined' &&
        (window.location.pathname === '/login' || window.location.pathname.startsWith('/login/'));
      if (!state.user?.id || !hasValidToken || onLoginPage) {
        return;
      }
    } else if (!state.user?.id) {
      return;
    }

    const seq = ++runtimeConfigSeqRef.current;
    const [settingsRes, menusRes] = await Promise.allSettled([
      getRuntimeSettings(),
      getRuntimeMenus(),
    ]);
    if (runtimeConfigSeqRef.current !== seq) return;

    if (settingsRes.status === 'fulfilled') {
      const nextSettings = settingsRes.value;
      setRuntimeSettings(nextSettings);
      const enabled = Boolean(nextSettings.watermarkEnabled);
      setState((prev) =>
        prev.watermarkEnabled === enabled ? prev : { ...prev, watermarkEnabled: enabled }
      );
    }

    if (menusRes.status === 'fulfilled') {
      setRuntimeMenus(menusRes.value);
    }
  }, [state.user?.id, state.user?.username, state.user?.personaId]);

  const refreshRemoteWatermark = useCallback(async () => {
    await refreshRuntimeConfig();
  }, [refreshRuntimeConfig]);

  // 远程与本地模式下同步待办/套餐/运行时菜单与设置（全员生效，不限于管理员）
  useEffect(() => {
    badgeFetchSeqRef.current += 1;
    setRemoteBadgeCounts(null);
    setRemotePendingTodos([]);
    void refreshRuntimeConfig();
    if (API_MODE !== 'remote') return;

    refreshWorkflowBadges();
    void refreshEditionConfig();
    window.addEventListener(WORKFLOW_MUTATED_EVENT, refreshWorkflowBadges);
    return () => {
      badgeFetchSeqRef.current += 1;
      window.removeEventListener(WORKFLOW_MUTATED_EVENT, refreshWorkflowBadges);
    };
  }, [
    state.user?.id,
    state.user?.username,
    state.user?.personaId,
    refreshWorkflowBadges,
    refreshEditionConfig,
    refreshRuntimeConfig,
  ]);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    const handle = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
    toastTimersRef.current.set(id, handle);
  }, []);

  const openStartWorkflow = useCallback(
    (template: WorkflowTemplate | null, preset?: StartWorkflowPreset | null) => {
      setStartTemplateModal(template);
      setStartWorkflowPreset(template ? preset || null : null);
    },
    []
  );

  const login = useCallback(
    (username: string, password: string): boolean => {
      const normalizedUser = username.trim().toLowerCase();
      const matchedPersona = BRAND_CONFIG.demoPersonas.find((p) => p.username === normalizedUser);
      const validDemoPwd = password === '123' || password === 'zazx@2026' || password === '123456';
      if (!matchedPersona || !validDemoPwd) {
        pushToast('账号或密码错误，请核对后重新输入', 'error');
        return false;
      }
      const nextUser = buildUserFromPersona(matchedPersona.id, '账号密码');
      badgeFetchSeqRef.current += 1;
      setRemoteBadgeCounts(null);
      setRemotePendingTodos([]);
      setState((prev) => ({ ...prev, user: nextUser }));
      if (!localStorage.getItem('zhonganoa_onboarding_seen')) {
        localStorage.setItem('zhonganoa_onboarding_seen', '1');
        setOnboardingOpen(true);
      }
      pushToast(`统一身份认证通过，欢迎 ${nextUser.name}（${nextUser.role}）`, 'success');
      return true;
    },
    [pushToast]
  );

  const loginWithSSO = useCallback(
    (method: NonNullable<UserProfile['authMethod']>, identity: UserProfile | RolePersonaId) => {
      if (API_MODE === 'remote' && typeof identity === 'string') return;
      const nextUser = typeof identity === 'string' ? buildUserFromPersona(identity, method) : identity;
      setEditionUserId(null);
      badgeFetchSeqRef.current += 1;
      setRemoteBadgeCounts(null);
      setRemotePendingTodos([]);
      setState((prev) => ({ ...prev, user: nextUser }));
      pushToast('已登录', 'success');
    },
    [pushToast]
  );

  const switchPersona = useCallback(
    (personaId: RolePersonaId) => {
      if (API_MODE === 'remote') return;
      badgeFetchSeqRef.current += 1;
      setRemoteBadgeCounts(null);
      setRemotePendingTodos([]);
      setState((prev) => {
        const nextUser = buildUserFromPersona(personaId, prev.user?.authMethod || '账号密码');
        return { ...prev, user: nextUser };
      });
      const target = BRAND_CONFIG.demoPersonas.find((p) => p.id === personaId);
      if (target) {
        pushToast(`已切换权限视角：${target.name}（${target.role}）`, 'info');
      }
    },
    [pushToast]
  );

  const isFeatureEnabled = useCallback(
    (key: FeatureKey): boolean => {
      return Boolean(state.editionConfig?.features?.[key]);
    },
    [state.editionConfig]
  );

  const switchEdition = useCallback(
    (editionId: EditionId) => {
      const pkg = EDITION_PACKAGES[editionId];
      if (!pkg) return;
      editionFetchSeqRef.current += 1;
      setState((prev) => ({
        ...prev,
        editionConfig: {
          editionId,
          features: { ...pkg.features },
        },
      }));
      pushToast(`已切换至「${pkg.name}」`, 'success');
    },
    [pushToast]
  );

  const toggleFeature = useCallback(
    (key: FeatureKey) => {
      editionFetchSeqRef.current += 1;
      setState((prev) => ({
        ...prev,
        editionConfig: {
          ...prev.editionConfig,
          features: {
            ...prev.editionConfig.features,
            [key]: !prev.editionConfig.features[key],
          },
        },
      }));
    },
    []
  );

  const setUserActionOverride = useCallback(
    (
      userId: string,
      userName: string,
      permission: PermissionCode,
      effect: 'ALLOW' | 'DENY' | 'CLEAR',
      reason?: string
    ) => {
      setState((prev) => {
        const filtered = prev.userActionOverrides.filter(
          (o) => !((o.userId === userId || o.userName === userName) && o.permission === permission)
        );
        if (effect === 'CLEAR') {
          return { ...prev, userActionOverrides: filtered };
        }
        return {
          ...prev,
          userActionOverrides: [
            { userId, userName, permission, effect, reason },
            ...filtered,
          ],
        };
      });
      pushToast(
        effect === 'CLEAR'
          ? `已恢复 ${userName} 的默认角色权限`
          : `已为 ${userName} 设置个人级动作权限：${effect === 'DENY' ? '禁止' : '允许'}`,
        'success'
      );
    },
    [pushToast]
  );

  const hasPermission = useCallback(
    (code: PermissionCode): boolean => {
      if (!state.user) return false;
      if (API_MODE === 'remote') return Boolean(state.user.permissions?.includes(code));
      // 优先级 1：个人级动作权限覆盖（允许同级两人差异化：如王海洋可下载、方明禁止下载）
      const override = state.userActionOverrides.find(
        (o) =>
          (o.userId === state.user?.id || o.userName === state.user?.name) &&
          o.permission === code
      );
      if (override) return override.effect === 'ALLOW';
      if (state.user.isAdmin) return true;
      return Boolean(state.user.permissions?.includes(code));
    },
    [state.user, state.userActionOverrides]
  );

  const toggleRoleMenuAccess = useCallback(
    (personaId: string, menuKey: string) => {
      setState((prev) => {
        const cur = prev.roleDeniedMenus?.[personaId] || [];
        const exists = cur.includes(menuKey);
        const next = exists ? cur.filter((k) => k !== menuKey) : [...cur, menuKey];
        return {
          ...prev,
          roleDeniedMenus: { ...(prev.roleDeniedMenus || {}), [personaId]: next },
        };
      });
      pushToast('已更新该角色的菜单可见范围', 'success');
    },
    [pushToast]
  );

  const setRoleDataScope = useCallback(
    (personaId: string, scope: DataScopeMode) => {
      setState((prev) => ({
        ...prev,
        roleDataScopes: { ...(prev.roleDataScopes || {}), [personaId]: scope },
        user:
          prev.user && prev.user.personaId === personaId
            ? { ...prev.user, dataScope: scope }
            : prev.user,
      }));
      pushToast('角色行级数据隔离策略已保存并实时生效', 'success');
    },
    [pushToast]
  );

  const getCurrentDisabledMenus = useCallback((): string[] => {
    if (API_MODE === 'remote') return state.editionConfig.deniedMenuKeys ?? [];
    const pid = state.user?.personaId;
    if (!pid || state.user?.isAdmin) return [];
    return state.roleDeniedMenus?.[pid] || [];
  }, [state.user, state.roleDeniedMenus, state.editionConfig.deniedMenuKeys]);

  const canViewRecord = useCallback(
    (record: {
      owner?: string;
      salesOwner?: string;
      preSalesOwner?: string;
      afterSalesOwner?: string;
      dept?: string;
    }): boolean => {
      const me = state.user;
      if (!me) return false;
      const pid = me.personaId || '';
      const scope =
        (API_MODE !== 'remote' && pid && state.roleDataScopes?.[pid]) ||
        me.dataScope ||
        (me.isAdmin ? 'ALL' : 'SELF_ONLY');
      if (scope === 'ALL' || me.isAdmin) return true;

      const primaryOwner = record.salesOwner || record.owner || '';
      if (scope === 'DEPT_AND_SUB') {
        if (primaryOwner === me.name) return true;
        // 严格上下级穿透：仅部门主管/直接上级可看下属，禁止同级平权穿透或越级看上级
        const isLeader =
          pid === 'director' ||
          ORG_EMPLOYEES.some((emp) => emp.manager === me.name);
        if (!isLeader) return false;
        const subordinates = ORG_EMPLOYEES.filter(
          (emp) =>
            emp.manager === me.name ||
            (emp.dept === me.department && emp.name !== me.name && emp.manager !== '向望俊')
        ).map((e) => e.name);
        return subordinates.includes(primaryOwner);
      }

      if (scope === 'BUSINESS_RELATED') {
        // 售前/售后按业务关联度：只看与自己有关的记录，无关的一条都不看
        return (
          record.preSalesOwner === me.name ||
          record.afterSalesOwner === me.name ||
          primaryOwner === me.name
        );
      }

      // SELF_ONLY：同级之间严格互不可见，下属不可看上级
      return primaryOwner === me.name;
    },
    [state.user, state.roleDataScopes]
  );

  const visibleCustomers = useMemo(
    () => state.customers.filter((c) => canViewRecord(c)),
    [state.customers, canViewRecord]
  );

  const visibleProjects = useMemo(
    () => state.projects.filter((p) => canViewRecord(p)),
    [state.projects, canViewRecord]
  );

  const visibleDailyReports = useMemo(
    () => state.dailyReports.filter((r) => canViewRecord({ owner: r.owner, dept: r.dept })),
    [state.dailyReports, canViewRecord]
  );

  const visibleLeads = useMemo(
    () =>
      state.leads.filter(
        (l) => l.status === '待认领' || canViewRecord({ owner: l.owner, salesOwner: l.salesOwner })
      ),
    [state.leads, canViewRecord]
  );

  const visibleCustomerNameSet = useMemo(
    () => new Set(visibleCustomers.map((c) => c.name)),
    [visibleCustomers]
  );

  const visibleAssets = useMemo(
    () =>
      state.customerAssets.filter((a) => {
        if (
          state.user?.isAdmin ||
          (state.user?.personaId && state.roleDataScopes?.[state.user.personaId] === 'ALL')
        ) {
          return true;
        }
        return visibleCustomerNameSet.has(a.customerName);
      }),
    [state.customerAssets, state.user, state.roleDataScopes, visibleCustomerNameSet]
  );

  const visibleMspTickets = useMemo(
    () =>
      state.mspTickets.filter((t) => {
        if (state.user?.isAdmin) return true;
        return (
          canViewRecord({ owner: t.engineer, afterSalesOwner: t.engineer }) ||
          visibleCustomerNameSet.has(t.customerName)
        );
      }),
    [state.mspTickets, state.user, canViewRecord, visibleCustomerNameSet]
  );

  const visibleSalesTargets = useMemo(
    () => state.salesTargets.filter((t) => canViewRecord({ owner: t.owner, dept: t.dept })),
    [state.salesTargets, canViewRecord]
  );

  const visibleHubData = useMemo(() => {
    if (state.user?.isAdmin) {
      return state.hubData;
    }
    const result = {} as Record<OverviewHubType, HubRow[]>;
    (Object.keys(state.hubData) as OverviewHubType[]).forEach((hub) => {
      const list = state.hubData[hub] || [];
      result[hub] = list.filter(
        (r) =>
          canViewRecord({
            owner: r.owner,
            afterSalesOwner: r.pmpTechOwner,
          }) || visibleCustomerNameSet.has(r.customer)
      );
    });
    return result;
  }, [state.hubData, state.user?.isAdmin, canViewRecord, visibleCustomerNameSet]);

  const getVisibleHubRows = useCallback(
    (hub: OverviewHubType): HubRow[] => {
      return visibleHubData[hub] ?? EMPTY_HUB_ROWS;
    },
    [visibleHubData]
  );

  const getSalesFunnelMetrics = useCallback(
    (sourceProjects?: ProjectRecord[]): SalesFunnelStageMetric[] => {
      const list = (sourceProjects || visibleProjects).filter(
        (p) => p.projectStatus !== '丢单' && p.stage !== '丢单/取消'
      );
      return ACTIVE_PROJECT_STAGES.map((stage) => {
        const matched = list.filter((p) => p.stage === stage);
        const amountWan = Number(
          (matched.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000).toFixed(2)
        );
        const customStage = state.methodologyConfig?.stages.find((s) => s.stageKey === stage);
        const winRate = customStage ? customStage.winRate : STAGE_WIN_RATE[stage];
        return {
          stage,
          winRate,
          count: matched.length,
          amountWan,
          weightedAmountWan: Number(((amountWan * winRate) / 100).toFixed(2)),
        };
      });
    },
    [visibleProjects, state.methodologyConfig]
  );

  const logout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      await authApi.logout();
    } finally {
      setAuthToken(null);
      badgeFetchSeqRef.current += 1;
      editionFetchSeqRef.current += 1;
      editionFetchingKeyRef.current = null;
      runtimeConfigSeqRef.current += 1;
      watermarkFetchSeqRef.current += 1;
      watermarkFetchingKeyRef.current = null;
      setRemoteBadgeCounts(null);
      setRemotePendingTodos([]);
      setRuntimeMenus([]);
      setRuntimeSettings({ ...DEFAULT_RUNTIME_SETTINGS });
      setEditionUserId(null);
      setState((prev) => ({ ...prev, user: null }));
      pushToast('已安全退出系统', 'info');
      loggingOutRef.current = false;
    }
  }, [pushToast]);

  const toggleWatermark = useCallback(() => {
    watermarkFetchSeqRef.current += 1;
    setState((prev) => {
      const next = !prev.watermarkEnabled;
      setRuntimeSettings((curr) =>
        curr.watermarkEnabled === next ? curr : { ...curr, watermarkEnabled: next }
      );
      return { ...prev, watermarkEnabled: next };
    });
  }, []);

  const setWatermarkEnabled = useCallback((enabled: boolean) => {
    const next = Boolean(enabled);
    watermarkFetchSeqRef.current += 1;
    setRuntimeSettings((curr) =>
      curr.watermarkEnabled === next ? curr : { ...curr, watermarkEnabled: next }
    );
    setState((prev) =>
      prev.watermarkEnabled === next ? prev : { ...prev, watermarkEnabled: next }
    );
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh = getDefaultState();
    setState(fresh);
    localStorage.removeItem(STORAGE_KEY);
    pushToast('已重置全部演示数据至初始状态', 'info');
  }, [pushToast]);

  const handleTaskAction = useCallback(
    (
      taskId: string,
      action: '同意' | '驳回' | '转办' | '暂存',
      comment: string,
      transferTo?: string,
      rejectNodeName?: string
    ) => {
      const ts = getNowMinuteStr();

      if (action === '暂存') {
        pushToast('审批意见已暂存草稿', 'info');
        return;
      }

      let feedbackMsg = '';
      let feedbackType: ToastMessage['type'] = action === '驳回' ? 'warning' : 'success';

      setState((prev) => {
        const target = prev.tasks.find((t) => t.id === taskId);
        if (!target) return prev;

        const nextLogs = [
          ...target.logs,
          {
            id: `log-${Date.now()}`,
            nodeName: target.currentNode,
            operator: prev.user?.name || '向望俊',
            department: prev.user?.department || '总经办',
            action,
            comment:
              comment.trim() ||
              (action === '同意'
                ? '同意，已核验条款与毛利，准予推进。'
                : action === '驳回'
                ? `已退回至「${rejectNodeName || '发起节点'}」，请补充核实后重新提报。`
                : `转交 ${transferTo || '周明辉'} 继续办理。`),
            timestamp: ts,
          },
        ];

        if (action === '转办') {
          feedbackMsg = `已成功转办给 ${transferTo || '周明辉'}`;
          return {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId
                ? { ...t, assignee: transferTo || '周明辉', source: '系统转办', logs: nextLogs }
                : t
            ),
          };
        }

        if (action === '驳回') {
          const targetIdx = rejectNodeName
            ? target.nodes.findIndex((n) => n.label === rejectNodeName)
            : -1;
          const nextNodes = target.nodes.map((node, idx) => {
            if (targetIdx >= 0) {
              if (idx < targetIdx) return { ...node, status: 'done' as const };
              if (idx === targetIdx) return { ...node, status: 'active' as const };
              return { ...node, status: 'pending' as const };
            }
            if (node.status === 'active') return { ...node, status: 'error' as const, completedAt: ts };
            return node;
          });

          const updatedTask: WorkflowTaskItem = {
            ...target,
            currentNode: rejectNodeName || target.currentNode,
            result: '驳回',
            handledAt: ts,
            workflowStatus: rejectNodeName ? '进行中' : '已作废',
            taskState: '已完成',
            nodes: nextNodes,
            logs: nextLogs,
          };

          // 若为价格审批被退回，同步将价格审批台账置为草稿避免误放行
          let nextHubData = prev.hubData;
          if (target.templateName.includes('价格审批')) {
            nextHubData = {
              ...prev.hubData,
              priceApproval: prev.hubData.priceApproval.map((r) =>
                r.code === target.docNo || (target.linkedHub?.rowId && r.id === target.linkedHub.rowId)
                  ? { ...r, status: '审批草稿', extra: `已退回至「${rejectNodeName || '发起节点'}」修订` }
                  : r
              ),
            };
          }

          feedbackMsg = `已退回至「${rejectNodeName || '发起节点'}」并同步更新关联单据`;
          return {
            ...prev,
            hubData: nextHubData,
            tasks: prev.tasks.map((t) => (t.id === taskId ? updatedTask : t)),
          };
        }

        // action === '同意'
        const activeIdx = target.nodes.findIndex((n) => n.status === 'active');
        const nextIdx = activeIdx >= 0 ? activeIdx + 1 : -1;
        const nextNode = nextIdx >= 0 && nextIdx < target.nodes.length ? target.nodes[nextIdx] : null;
        const isTerminalNext =
          !nextNode ||
          nextIdx === target.nodes.length - 1 ||
          nextNode.role === '系统' ||
          nextNode.label.includes('结束') ||
          nextNode.label.includes('归档');
        // 管理员或业务总监具备终审放行权限；普通角色流转至下一节点
        const canExecutiveFinish =
          isTerminalNext || prev.user?.isAdmin || prev.user?.personaId === 'director';

        let updatedTask: WorkflowTaskItem;
        if (canExecutiveFinish) {
          const completedNodes = target.nodes.map((node) => ({
            ...node,
            status: 'done' as const,
            completedAt: node.completedAt || ts,
          }));
          updatedTask = {
            ...target,
            currentNode: '已归档完成',
            result: '同意',
            handledAt: ts,
            workflowStatus: '已完成',
            taskState: '已完成',
            nodes: completedNodes,
            logs: nextLogs,
          };
          const intermediateState: PersistedState = {
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === taskId ? updatedTask : t)),
          };
          const { nextState, notice } = applyWorkflowWriteBack(intermediateState, updatedTask);
          feedbackMsg = notice || '流程已终审归档，关联业务状态已自动同步';
          return nextState;
        }

        // 中间节点正常流转
        const nextNodes = target.nodes.map((node, idx) => {
          if (idx === activeIdx) return { ...node, status: 'done' as const, completedAt: ts };
          if (idx === nextIdx) return { ...node, status: 'active' as const };
          return node;
        });
        updatedTask = {
          ...target,
          currentNode: nextNode?.label || target.currentNode,
          assignee: nextNode?.assignee || target.assignee,
          result: '同意',
          handledAt: ts,
          workflowStatus: '进行中',
          taskState: '已完成',
          nodes: nextNodes,
          logs: nextLogs,
        };
        feedbackMsg = `节点已同意，流转至下一节点「${updatedTask.currentNode}」（${updatedTask.assignee}）`;
        return {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? updatedTask : t)),
        };
      });

      setActiveTaskModal(null);
      if (feedbackMsg) {
        pushToast(feedbackMsg, feedbackType);
      }
    },
    [pushToast]
  );

  const forceCompleteWorkflow = useCallback(
    (taskId: string, comment = '管理终审放行，归档生效。') => {
      const ts = getNowMinuteStr();
      let noticeText = '已完成终审归档并同步关联单据';
      setState((prev) => {
        const target = prev.tasks.find((t) => t.id === taskId);
        if (!target || target.workflowStatus === '已完成') return prev;
        const updatedTask: WorkflowTaskItem = {
          ...target,
          currentNode: '已归档完成',
          result: '同意',
          handledAt: ts,
          workflowStatus: '已完成',
          taskState: '已完成',
          nodes: target.nodes.map((n) => ({ ...n, status: 'done' as const, completedAt: n.completedAt || ts })),
          logs: [
            ...target.logs,
            {
              id: `log-fin-${Date.now()}`,
              nodeName: target.currentNode,
              operator: prev.user?.name || '向望俊',
              department: prev.user?.department || '总经办',
              action: '同意',
              comment,
              timestamp: ts,
            },
          ],
        };
        const base: PersistedState = {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? updatedTask : t)),
        };
        const res = applyWorkflowWriteBack(base, updatedTask);
        if (res.notice) noticeText = res.notice;
        return res.nextState;
      });
      setActiveTaskModal(null);
      pushToast(noticeText, 'success');
    },
    [pushToast]
  );

  const batchApproveTasks = useCallback(
    (taskIds: string[], action: '同意' | '转办', transferTo?: string) => {
      if (!taskIds.length) return;
      const ts = getNowMinuteStr();
      setState((prev) => {
        let working = { ...prev };
        working.tasks = prev.tasks.map((task) => {
          if (!taskIds.includes(task.id)) return task;
          const entry = {
            id: `log-batch-${Date.now()}-${task.id}`,
            nodeName: task.currentNode,
            operator: prev.user?.name || '向望俊',
            department: prev.user?.department || '总经办',
            action: action === '同意' ? ('批量同意' as const) : ('转办' as const),
            comment:
              action === '同意'
                ? '批量审批终审同意，业务台账同步归档。'
                : `批量转办至 ${transferTo || '周明辉'} 办理。`,
            timestamp: ts,
          };
          if (action === '转办') {
            return { ...task, assignee: transferTo || '周明辉', source: '系统转办', logs: [...task.logs, entry] };
          }
          return {
            ...task,
            currentNode: '已归档完成',
            result: '同意',
            handledAt: ts,
            workflowStatus: '已完成',
            taskState: '已完成',
            nodes: task.nodes.map((n) => ({ ...n, status: 'done' as const, completedAt: n.completedAt || ts })),
            logs: [...task.logs, entry],
          };
        });

        if (action === '同意') {
          const completed = working.tasks.filter((t) => taskIds.includes(t.id) && t.workflowStatus === '已完成');
          for (const task of completed) {
            working = applyWorkflowWriteBack(working, task).nextState;
          }
        }
        return working;
      });
      pushToast(
        action === '同意'
          ? `已批量终审通过 ${taskIds.length} 条待办并自动回写业务台账`
          : `已批量转办 ${taskIds.length} 条待办给 ${transferTo || '周明辉'}`,
        'success'
      );
    },
    [pushToast]
  );

  const addSignTask = useCallback(
    (taskId: string, signer: string, comment: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                logs: [
                  ...t.logs,
                  {
                    id: `log-sign-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '加签',
                    comment: `已加签「${signer}」共同会签：${comment || '请协助复核本单据。'}`,
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      pushToast(`已加签「${signer}」参与会签`, 'success');
    },
    [pushToast]
  );

  const urgeTask = useCallback(
    (taskId: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                logs: [
                  ...t.logs,
                  {
                    id: `log-urge-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '催办',
                    comment: `已向当前处理人「${t.assignee}」发送站内与消息催办提醒。`,
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      pushToast('已向当前节点处理人发送催办提醒', 'info');
    },
    [pushToast]
  );

  const withdrawTask = useCallback(
    (taskId: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                workflowStatus: '已作废',
                result: '被取消',
                taskState: '被取消',
                handledAt: ts,
                logs: [
                  ...t.logs,
                  {
                    id: `log-wd-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '撤回',
                    comment: '发起人主动撤回流程实例。',
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      setActiveTaskModal(null);
      pushToast('已撤回该流程实例', 'warning');
    },
    [pushToast]
  );

  const forwardReadTask = useCallback(
    (taskId: string, targetUser: string, comment: string) => {
      const ts = getNowMinuteStr();
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                logs: [
                  ...t.logs,
                  {
                    id: `log-fwd-${Date.now()}`,
                    nodeName: t.currentNode,
                    operator: prev.user?.name || '向望俊',
                    department: prev.user?.department || '总经办',
                    action: '传阅',
                    comment: `二次传阅给「${targetUser}」：${comment || '请查阅并同步跟进。'}`,
                    timestamp: ts,
                  },
                ],
              }
            : t
        ),
      }));
      pushToast(`已二次传阅给 ${targetUser}`, 'success');
    },
    [pushToast]
  );

  const markUnreadAsRead = useCallback(
    (taskIds: string[]) => {
      if (!taskIds.length) return;
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          taskIds.includes(t.id) ? { ...t, isUnread: false, isRead: true, taskState: '已完成' } : t
        ),
      }));
      pushToast(`已将 ${taskIds.length} 条待阅标记为已阅`, 'success');
    },
    [pushToast]
  );

  const startNewWorkflow = useCallback(
    (payload: {
      template: WorkflowTemplate;
      title: string;
      customerName?: string;
      amount?: number;
      linkedProjectId?: string;
      marginRate?: number;
      items?: EquipmentLineItem[];
      remark: string;
    }) => {
      const today = getTodayStr();
      const stamp = today.slice(0, 7).replace('-', '');
      const ts = getNowMinuteStr();
      const seq = String(Math.floor(Math.random() * 900) + 100);
      const docNo = `${payload.template.code.slice(3, 7).toUpperCase()}-${stamp}-0${seq}`;
      const me = state.user?.name || '向望俊';
      const targetHub = mapTemplateToHub(payload.template.code, payload.template.name);
      const linkedRowId = targetHub ? `${targetHub}-${Date.now()}` : undefined;

      const items = payload.items && payload.items.length > 0 ? payload.items : undefined;
      const computedAmount =
        items && items.length > 0
          ? items.reduce((s, it) => s + it.qty * it.unitPrice, 0)
          : payload.amount;

      const newTask: WorkflowTaskItem = {
        id: `wf-new-${Date.now()}`,
        instanceId: `INS-${stamp}-${seq}`,
        docNo,
        title: payload.title,
        templateName: payload.template.name,
        category: payload.template.category,
        currentNode: '部门/商务审核',
        stayDuration: '刚刚发起',
        isOverdue: false,
        dueDate: `${today} 18:00`,
        initiator: me,
        initiatorOrg: state.user?.department || '总经办',
        assignee: me,
        source: '正常流转',
        receivedAt: ts,
        result: '待处理',
        workflowStatus: '进行中',
        taskState: '处理中',
        isMyInitiated: true,
        summaryAmount: computedAmount,
        customerName: payload.customerName,
        linkedProjectId: payload.linkedProjectId,
        linkedHub: targetHub && linkedRowId ? { hub: targetHub, rowId: linkedRowId } : undefined,
        marginRate: payload.marginRate,
        contractDetails:
          items && items.length > 0
            ? {
                salesType: '新购扩容',
                contractType: payload.template.name,
                projectType: '自产',
                projectName: payload.title,
                customerName: payload.customerName || '关联客户',
                contactName: '信息部负责人',
                contactPhone: '13800138000',
                specialPrice: payload.marginRate !== undefined && payload.marginRate < 22 ? '是（特价报备）' : '标准目录价',
                discountRate: payload.marginRate !== undefined ? `毛利 ${payload.marginRate.toFixed(1)}%` : '标准折扣',
                salesAmount: computedAmount || 0,
                hasCreditTerm: '有账期',
                paymentCycle: '3-6-1（预付30% / 到货60% / 质保10%）',
                signDate: today,
                serviceType: '原厂+我司联合服务（3年）',
                needVendorApproval: '是',
                customContractNo: docNo,
                needPurchase: '是',
                needOutbound: '是',
                needInvoice: '专票（13%设备 + 6%服务）',
                businessOwner: '林婉晴',
                salesOwner: me,
                preSalesOwner: '李嘉豪',
                operationOwner: '吴思琪',
                purchaseOwner: '张敏',
                serviceEndDate: `${Number(today.slice(0, 4)) + 3}${today.slice(4)}`,
                downPayment: Math.round((computedAmount || 0) * 0.3),
                balancePayment: Math.round((computedAmount || 0) * 0.7),
                balanceDueDate: today,
                receivedAmount: 0,
                unreceivedAmount: computedAmount || 0,
                overdueDays: 0,
                contractRemark: payload.remark || '通过标准产品设备算价子表自动生成单据明细。',
                approvalRemark:
                  payload.marginRate !== undefined
                    ? `系统测算综合毛利率 ${payload.marginRate.toFixed(1)}%${payload.marginRate < 18 ? '（低于 18% 红线，请重点复核）' : '（符合毛利红线）'}`
                    : '按流程节点核验审批。',
                items,
                paymentPlan: [
                  { stage: '合同预付款（30%）', ratio: '30%', amount: Math.round((computedAmount || 0) * 0.3), dueDate: today, status: '待核销' },
                  { stage: '到货初验款（60%）', ratio: '60%', amount: Math.round((computedAmount || 0) * 0.6), dueDate: today, status: '未到期' },
                  { stage: '质保尾款（10%）', ratio: '10%', amount: Math.round((computedAmount || 0) * 0.1), dueDate: today, status: '未到期' },
                ],
                attachments: [{ name: `${docNo}_设备配置报价清单.xlsx`, size: '148 KB', uploadedAt: today }],
              }
            : undefined,
        nodes: [
          { id: 'n-1', label: '开始', role: '系统', status: 'done', completedAt: ts },
          { id: 'n-2', label: '提交申请', role: '发起人', assignee: me, status: 'done', completedAt: ts },
          { id: 'n-3', label: '部门/商务审核', role: '审批节点', assignee: `${me}, 周明辉`, status: 'active' },
          { id: 'n-4', label: '归档结束', role: '系统', status: 'pending' },
        ],
        logs: [
          {
            id: `log-${Date.now()}`,
            nodeName: '提交申请',
            operator: me,
            department: state.user?.department || '总经办',
            action: '发起申请',
            comment: payload.remark || '新建业务流程审批单，请相关负责人及时处理。',
            timestamp: ts,
          },
        ],
      };

      setState((prev) => {
        let nextHubData = prev.hubData;
        if (targetHub && linkedRowId) {
          const initialStatusMap: Record<OverviewHubType, string> = {
            priceApproval: '审批中',
            salesContracts: '未启动',
            purchaseContracts: '草稿',
            loanContracts: '待执行',
            projectTest: '启动',
            projectDelivery: '启动',
            serviceManage: '启动',
            renewProject: '可控',
            customerOp: '机会分析',
            productOp: '待挖掘',
          };
          const newHubRow: HubRow = {
            id: linkedRowId,
            code: docNo,
            title: payload.title,
            customer: payload.customerName || '内部关联事项',
            owner: me,
            amount: computedAmount,
            receivedAmount: targetHub === 'salesContracts' ? 0 : undefined,
            invoiceAmount: targetHub === 'salesContracts' ? 0 : undefined,
            marginRate: payload.marginRate,
            status: initialStatusMap[targetHub],
            subGroup: targetHub === 'salesContracts' ? '总览' : targetHub === 'projectDelivery' ? '我司服务' : undefined,
            progress: targetHub === 'priceApproval' ? 50 : 10,
            date: today,
            linkedProjectId: payload.linkedProjectId,
            deliveryChecks: targetHub === 'projectDelivery' ? [false, false, false, false] : undefined,
            renewalChecks: targetHub === 'renewProject' ? [false, false] : undefined,
            extra:
              payload.marginRate !== undefined
                ? `审批中 · 毛利率 ${payload.marginRate.toFixed(1)}%`
                : `关联审批单 ${docNo} 待审核`,
          };
          nextHubData = {
            ...prev.hubData,
            [targetHub]: [newHubRow, ...(prev.hubData[targetHub] || [])],
          };
        }

        return {
          ...prev,
          tasks: [newTask, ...prev.tasks],
          hubData: nextHubData,
          liveEvents: prependLiveEvent(
            prev.liveEvents,
            '审批',
            `${me} 发起「${payload.template.name}」${payload.title}${computedAmount ? ` · ¥${(computedAmount / 10000).toFixed(1)}万` : ''}`,
            'sky'
          ),
        };
      });

      setStartTemplateModal(null);
      setStartWorkflowPreset(null);
      pushToast(
        `已发起「${payload.template.name}」(${docNo})${targetHub ? '，已同步写入对应业务台账' : ''}`,
        'success'
      );
    },
    [pushToast, state.user]
  );

  const addDelegation = useCallback(
    (item: Omit<WorkflowDelegation, 'id'>) => {
      setState((prev) => ({
        ...prev,
        delegations: [{ ...item, id: `del-${Date.now()}` }, ...prev.delegations],
      }));
      pushToast('已新增流程委托规则', 'success');
    },
    [pushToast]
  );

  const deleteDelegation = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        delegations: prev.delegations.filter((d) => d.id !== id),
      }));
      pushToast('已移除委托规则', 'info');
    },
    [pushToast]
  );

  // ================= 线索生命周期（持久化 + 自动立项联动） =================
  const addLead = useCallback(
    (customer: string, source: string, note?: string) => {
      const today = getTodayStr();
      const code = `XS-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 800 + 185)}`;
      const item: LeadItem = {
        id: `ld-${Date.now()}`,
        code,
        customer: customer.trim(),
        source,
        status: '待认领',
        owner: '-',
        salesOwner: '-',
        createdAt: today,
        claimedAt: '-',
        comments: note?.trim() ? [note.trim()] : [],
      };
      setState((prev) => ({ ...prev, leads: [item, ...prev.leads] }));
      pushToast(`已新增线索 ${code}`, 'success');
    },
    [pushToast]
  );

  const claimLead = useCallback(
    (id: string) => {
      const me = state.user?.name || '向望俊';
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        leads: prev.leads.map((l) =>
          l.id === id ? { ...l, status: '跟进中', owner: me, salesOwner: me, claimedAt: today } : l
        ),
      }));
      pushToast('已认领线索，进入跟进中', 'success');
    },
    [pushToast, state.user]
  );

  const commentLead = useCallback((id: string, comment: string) => {
    if (!comment.trim()) return;
    setState((prev) => {
      const me = prev.user?.name || '向望俊';
      const entry = `${me}（${getTodayStr()}）：${comment.trim()}`;
      return {
        ...prev,
        leads: prev.leads.map((l) => (l.id === id ? { ...l, comments: [...l.comments, entry] } : l)),
      };
    });
  }, []);

  const convertLeadToProject = useCallback(
    (
      leadId: string,
      payload: {
        projectName: string;
        brand: ProjectRecord['brand'];
        expectedAmount: number;
      }
    ) => {
      const today = getTodayStr();
      const code = `PRJ-${today.slice(0, 4)}-0${Math.floor(Math.random() * 700 + 260)}`;
      setState((prev) => {
        const lead = prev.leads.find((l) => l.id === leadId);
        if (!lead) return prev;
        const owner = lead.owner !== '-' ? lead.owner : prev.user?.name || '向望俊';
        const newProject: ProjectRecord = {
          id: `prj-${Date.now()}`,
          code,
          name: payload.projectName.trim(),
          customerName: lead.customer,
          brand: payload.brand,
          winStatus: '可控',
          projectStatus: '跟单中',
          riskType: '无风险',
          projectType: '自产',
          followMode: '主导项目',
          expectedSignDate: `${Number(today.slice(0, 4)) + 1}-03-30`,
          expectedAmount: payload.expectedAmount || 500000,
          salesOwner: owner,
          preSalesOwner: '李嘉豪',
          stage: '需求挖掘',
          loanStatus: '无借测',
          source: lead.source,
          driver: '线索转化',
          followCount: 1,
          lastFollowAt: today,
          stagnantDays: 0,
          strategyPlan: lead.comments[0] || '由线索转化立项，安排首次需求调研与架构梳理。',
        };

        const existingCus = prev.customers.find((c) => c.name === lead.customer);
        const nextCustomers = existingCus
          ? prev.customers.map((c) =>
              c.id === existingCus.id ? { ...c, projectCount: c.projectCount + 1, lastVisitAt: today } : c
            )
          : [
              {
                id: `cus-${Date.now()}`,
                name: lead.customer,
                tier: '潜力客户' as const,
                industry1: '高新技术',
                industry2: '政企客户',
                salesOwner: owner,
                projectOwner: owner,
                preSalesOwner: '李嘉豪',
                afterSalesOwner: '赵建国',
                operationOwner: '吴思琪',
                coopCount: 0,
                visitCount: 1,
                deliveryCount: 0,
                operationStatus: '经营中' as const,
                satisfaction: 4.8,
                isListed: '否' as const,
                lastVisitAt: today,
                projectCount: 1,
                source: lead.source,
                address: '深圳市南山区高新科技园',
                totalAmount: 0,
              },
              ...prev.customers,
            ];

        return {
          ...prev,
          leads: prev.leads.map((l) =>
            l.id === leadId ? { ...l, status: '已转项目', linkedProjectCode: code } : l
          ),
          projects: [newProject, ...prev.projects],
          customers: nextCustomers,
          liveEvents: prependLiveEvent(
            prev.liveEvents,
            '立项',
            `${lead.customer} 线索转立项「${newProject.name}」· 预签 ¥${(newProject.expectedAmount / 10000).toFixed(1)}万`,
            'indigo'
          ),
        };
      });
      pushToast(`已转立项 ${code}，同步写入项目看板与实时进度报表`, 'success');
    },
    [pushToast]
  );

  // ================= 销售项目 7 步法阶段门禁 =================
  const isProjectPriceApproved = useCallback(
    (projectId: string): boolean => {
      const project = state.projects.find((p) => p.id === projectId);
      if (!project) return false;
      return checkProjectPriceApproved(project, state.hubData, state.tasks);
    },
    [state.projects, state.hubData, state.tasks]
  );

  const advanceProjectStage = useCallback(
    (projectId: string, nextStage: ProjectRecord['stage']): StageGateResult => {
      const project = state.projects.find((p) => p.id === projectId);
      if (!project) return { ok: false };

      if (project.stageSwitchOpen === false || project.stage === '丢单/取消') {
        const msg = '该项目阶段开关已关闭（丢单/取消），请先重新开启阶段开关后再推进！';
        pushToast(msg, 'warning');
        return { ok: false, reason: 'STAGE_CLOSED', message: msg };
      }

      if (nextStage === '丢单/取消') {
        setState((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? { ...p, stage: '丢单/取消', projectStatus: '丢单', stageSwitchOpen: false, lastFollowAt: getTodayStr() }
              : p
          ),
        }));
        pushToast('项目已标记为丢单/取消并锁定阶段轴', 'warning');
        return { ok: true };
      }

      const curIdx = PROJECT_STAGE_ORDER.indexOf(project.stage);
      const nextIdx = PROJECT_STAGE_ORDER.indexOf(nextStage);
      if (nextIdx <= curIdx) {
        setState((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, stage: nextStage, lastFollowAt: getTodayStr() } : p
          ),
        }));
        pushToast(`项目阶段已调整为「${nextStage}」`, 'info');
        return { ok: true };
      }

      // 门禁 0：主导项目推进前校验当前阶段必检项（动态读取企业自定义方法论配置）
      if (project.followMode === '主导项目') {
        const stageCfg = state.methodologyConfig?.stages.find((s) => s.stageKey === project.stage);
        const missingRequired = (stageCfg?.checkpoints || []).filter(
          (cp) => cp.required && !project.stageChecks?.[cp.id]?.passed
        );
        if (missingRequired.length > 0) {
          const stageLabel = stageCfg ? `${stageCfg.code} ${stageCfg.title}` : project.stage;
          const msg = `请先在「${stageLabel}」确认必检要点「${missingRequired[0].title}」后再推进`;
          pushToast(msg, 'warning');
          return { ok: false, reason: 'NEED_CHECKPOINTS', message: msg };
        }
      }

      // 门禁 1：进入「项目立项」及之后须具备预签金额与推进策略计划
      if (nextIdx >= 2 && (!project.strategyPlan?.trim() || project.expectedAmount <= 0)) {
        const msg = '请先完善推进策略与预签金额，再进入立项阶段';
        pushToast(msg, 'warning');
        return { ok: false, reason: 'NEED_STRATEGY', message: msg };
      }

      // 门禁 1B（铁三角重点项目 · 2-1 价值认可留证）：须完成 POC 签字报告或技术认可
      const ironEnabled = state.editionConfig.features['sales.ironTriangle'] !== false;
      const isIronProject = ironEnabled && project.operationMode === 'ironTriangle';
      if (
        isIronProject &&
        nextIdx >= 2 &&
        !project.pocMeetings?.signedReportUploaded &&
        !project.techApproved
      ) {
        const msg = '请先归档 POC 客户签字报告，再推进立项';
        pushToast(msg, 'warning');
        return { ok: false, reason: 'NEED_POC_REPORT', message: msg };
      }

      // 门禁 2（松耦合套餐感知）：进入「合同签约」前校验价格审批（含 ATB）；若套餐关闭价格审批则自动旁路！
      const priceGateEnabled = state.editionConfig.features['sales.priceApproval'];
      let bypassedByEdition = false;
      if (nextStage === '合同签约') {
        if (priceGateEnabled && !checkProjectPriceApproved(project, state.hubData, state.tasks)) {
          const msg = '请先完成价格审批，再推进签约';
          pushToast(msg, 'warning');
          return { ok: false, reason: 'NEED_PRICE_APPROVAL', message: msg };
        }
        if (isIronProject && !project.reviewGates?.handoverSigned) {
          const msg = '请先完成三方交接确认，再推进签约';
          pushToast(msg, 'warning');
          return { ok: false, reason: 'NEED_HANDOVER', message: msg };
        }
        if (!priceGateEnabled) {
          bypassedByEdition = true;
        }
      }

      const today = getTodayStr();
      const contractEnabled = state.editionConfig.features['commerce.salesContract'];
      const deliveryEnabled = state.editionConfig.features['consign.pmpDelivery'];

      setState((prev) => {
        let nextHubData = { ...prev.hubData };
        let nextEvents = prev.liveEvents;
        let nextCustomers = prev.customers;

        const nextProjects = prev.projects.map((p) =>
          p.id === projectId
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
                c.linkedProjectId === projectId ||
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
                linkedProjectId: projectId,
                extra: '由项目签约门禁自动生成 · 制式标准合同待审批',
              });
              nextHubData = { ...nextHubData, salesContracts: contracts };
            }
          }
          // 无论合同模块是否开启，均同步客户合作产值以保证基础版全链路自洽
          nextCustomers = prev.customers.map((c) =>
            c.name === project.customerName
              ? { ...c, coopCount: c.coopCount + 1, totalAmount: (c.totalAmount || 0) + project.expectedAmount }
              : c
          );
          if (deliveryEnabled && !contractEnabled) {
            const deliveries = [...(nextHubData.projectDelivery || [])];
            const deliveryOwner = project.afterSalesOwner || '何志伟';
            const isIronDel = Boolean(
              project.operationMode === 'ironTriangle' || project.isKeyProject || project.expectedAmount >= 500000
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
              linkedProjectId: projectId,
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
              extra: `由签约赢单自动派发 PMP 交付单 · 定级 ${deliveryGrade}`,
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
      });

      pushToast(
        nextStage === '合同签约'
          ? contractEnabled
            ? '项目已签约，销售合同已生成'
            : '项目已签约'
          : `已推进至「${nextStage}」`,
        'success'
      );
      return { ok: true, bypassedByEdition };
    },
    [pushToast, state.projects, state.hubData, state.tasks, state.editionConfig, state.methodologyConfig]
  );

  const updateProjectCheckpoint = useCallback(
    (
      projectId: string,
      checkpointId: string,
      passed: boolean,
      note?: string,
      selectedTags?: string[]
    ) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          const prevChecks = p.stageChecks || {};
          const existing = prevChecks[checkpointId] || { passed: false, note: '', selectedTags: [] };
          const nextChecks = {
            ...prevChecks,
            [checkpointId]: {
              passed,
              note: note !== undefined ? note : existing.note,
              selectedTags: selectedTags !== undefined ? selectedTags : existing.selectedTags,
            },
          };
          return {
            ...p,
            stageChecks: nextChecks,
            techApproved: checkpointId === 's2-tech' ? passed : p.techApproved,
            lastFollowAt: getTodayStr(),
          };
        }),
      }));
    },
    []
  );

  const toggleProjectCoachCriteria = useCallback((projectId: string, index: number) => {
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== projectId) return p;
        const arr = [...(p.coachCriteriaChecks || [false, false, false, false, false])];
        arr[index] = !arr[index];
        return { ...p, coachCriteriaChecks: arr };
      }),
    }));
  }, []);

  const saveProjectWinAnalysis = useCallback(
    (projectId: string, winAnalysis: Record<string, string>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === projectId ? { ...p, winAnalysis, lastFollowAt: getTodayStr() } : p
        ),
      }));
      pushToast('项目分析已保存', 'success');
    },
    [pushToast]
  );

  const updateProjectAnalysisEntry = useCallback(
    (projectId: string, itemId: string, patch: Partial<ProjectAnalysisEntry>) => {
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          const prevMap = p.analysisEntries || {};
          const cur = prevMap[itemId] || { content: '', achieved: false };
          return {
            ...p,
            lastFollowAt: today,
            analysisEntries: {
              ...prevMap,
              [itemId]: {
                ...cur,
                ...patch,
                updatedAt: today,
              },
            },
          };
        }),
      }));
    },
    []
  );

  const syncProjectNextPlanToDailyReport = useCallback(
    (projectId: string, planText: string) => {
      const trimmed = planText.trim();
      if (!trimmed) {
        pushToast('请先填写下一步计划再同步至日报', 'warning');
        return;
      }
      const today = getTodayStr();
      const me = state.user?.name || '向望俊';
      const dept = state.user?.department || '销售一部（政企与制造）';
      setState((prev) => {
        const target = prev.projects.find((p) => p.id === projectId);
        if (!target) return prev;
        const report = {
          id: `dr-plan-${Date.now()}`,
          day: Number(today.slice(8, 10)) || 25,
          date: today,
          code: `RB-${today.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
          owner: me,
          dept,
          workType: '商务谈判' as const,
          workMode: '远程会议' as const,
          customerShort: target.customerShortName || target.customerName.slice(0, 6),
          plan: `[${target.name}] ${trimmed}`,
          result: `已同步项目下一步计划（阶段：${target.stage}）`,
          status: '存在未闭环' as const,
          reviewed: false,
          readByOwner: false,
        };
        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, nextPlan: trimmed, lastFollowAt: today, stagnantDays: 0 } : p
          ),
          dailyReports: [report, ...prev.dailyReports],
        };
      });
      pushToast('下一步计划已同步至今日工作日报', 'success');
    },
    [pushToast, state.user]
  );

  const saveProjectClosingSummary = useCallback(
    (projectId: string, summary: ProjectClosingSummary) => {
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          if (summary.result === 'win') {
            return {
              ...p,
              closingSummary: { ...summary, updatedAt: today },
              projectStatus: summary.statusDesc === '已签约' ? '签约' : p.projectStatus,
              stage: summary.statusDesc === '已签约' ? '合同签约' : p.stage,
              expectedAmount:
                summary.actualSignAmountWan && summary.actualSignAmountWan > 0
                  ? Math.round(summary.actualSignAmountWan * 10000)
                  : p.expectedAmount,
              expectedSignDate: summary.actualSignDate || p.expectedSignDate,
              lastFollowAt: today,
              stagnantDays: 0,
            };
          }
          return {
            ...p,
            closingSummary: { ...summary, updatedAt: today },
            projectStatus: '丢单',
            stage: '丢单/取消',
            stageSwitchOpen: false,
            lossReason: summary.lossReason || p.lossReason || '客户取消项目',
            lastFollowAt: today,
          };
        }),
      }));
      pushToast(
        summary.result === 'win' ? '赢单总结已保存并同步项目结果' : '丢单总结已保存并归档项目',
        summary.result === 'win' ? 'success' : 'warning'
      );
    },
    [pushToast]
  );

  const updateMethodologyConfig = useCallback(
    (updater: (prev: SalesMethodologyConfig) => SalesMethodologyConfig) => {
      setState((prev) => ({
        ...prev,
        methodologyConfig: {
          ...updater(prev.methodologyConfig),
          updatedAt: getTodayStr(),
        },
      }));
      pushToast('销售方法论配置已保存并全站生效', 'success');
    },
    [pushToast]
  );

  const applyMethodologyPreset = useCallback(
    (presetId: MethodologyPresetId) => {
      const preset = METHODOLOGY_PRESETS[presetId];
      if (!preset) return;
      setState((prev) => ({
        ...prev,
        methodologyConfig: {
          ...cloneMethodologyConfig(preset.config),
          updatedAt: getTodayStr(),
        },
      }));
      pushToast(`已切换至「${preset.name}」模板，可继续按公司习惯自定义修改`, 'success');
    },
    [pushToast]
  );

  const resetMethodologyConfig = useCallback(() => {
    setState((prev) => ({
      ...prev,
      methodologyConfig: {
        ...cloneMethodologyConfig(C631S_PRESET_CONFIG),
        updatedAt: getTodayStr(),
      },
    }));
    pushToast('已恢复默认 C631S 销售方法论配置', 'info');
  }, [pushToast]);

  const openAiAssistant = useCallback((agentId?: string, prefillPrompt?: string) => {
    if (agentId) setActiveAiAgentId(agentId);
    if (prefillPrompt) setAiPrefillPrompt(prefillPrompt);
    setAiDrawerOpen(true);
  }, []);

  const clearAiPrefillPrompt = useCallback(() => {
    setAiPrefillPrompt(null);
  }, []);

  const updateAiPlatformConfig = useCallback(
    (
      updater: (prev: AiPlatformConfig) => AiPlatformConfig,
      options?: { silent?: boolean }
    ) => {
      setState((prev) => ({
        ...prev,
        aiPlatformConfig: {
          ...updater(prev.aiPlatformConfig),
          updatedAt: getTodayStr(),
        },
      }));
      if (!options?.silent) {
        pushToast('AI 智能体与知识库配置已保存生效', 'success');
      }
    },
    [pushToast]
  );

  const upsertAiAgent = useCallback(
    (agent: AiAgentProfile) => {
      setState((prev) => {
        const exists = prev.aiPlatformConfig.agents.some((a) => a.id === agent.id);
        const agents = exists
          ? prev.aiPlatformConfig.agents.map((a) => (a.id === agent.id ? agent : a))
          : [...prev.aiPlatformConfig.agents, agent];
        return {
          ...prev,
          aiPlatformConfig: {
            ...prev.aiPlatformConfig,
            agents,
            updatedAt: getTodayStr(),
          },
        };
      });
      pushToast(`已保存智能体「${agent.name}」`, 'success');
    },
    [pushToast]
  );

  const deleteAiAgent = useCallback(
    (agentId: string) => {
      setState((prev) => ({
        ...prev,
        aiPlatformConfig: {
          ...prev.aiPlatformConfig,
          agents: prev.aiPlatformConfig.agents.filter((a) => a.id !== agentId || a.builtIn),
          updatedAt: getTodayStr(),
        },
      }));
      pushToast('已移除自定义部门智能体', 'info');
    },
    [pushToast]
  );

  const upsertAgentKnowledge = useCallback(
    (agentId: string, entry: AiKnowledgeEntry) => {
      setState((prev) => ({
        ...prev,
        aiPlatformConfig: {
          ...prev.aiPlatformConfig,
          updatedAt: getTodayStr(),
          agents: prev.aiPlatformConfig.agents.map((ag) => {
            if (ag.id !== agentId) return ag;
            const exists = ag.knowledgeItems.some((k) => k.id === entry.id);
            const items = exists
              ? ag.knowledgeItems.map((k) => (k.id === entry.id ? entry : k))
              : [entry, ...ag.knowledgeItems];
            return { ...ag, knowledgeItems: items };
          }),
        },
      }));
      pushToast(`知识条目「${entry.title}」已保存并生效`, 'success');
    },
    [pushToast]
  );

  const deleteAgentKnowledge = useCallback(
    (agentId: string, entryId: string) => {
      setState((prev) => ({
        ...prev,
        aiPlatformConfig: {
          ...prev.aiPlatformConfig,
          updatedAt: getTodayStr(),
          agents: prev.aiPlatformConfig.agents.map((ag) =>
            ag.id === agentId
              ? { ...ag, knowledgeItems: ag.knowledgeItems.filter((k) => k.id !== entryId) }
              : ag
          ),
        },
      }));
      pushToast('已删除知识条目', 'info');
    },
    [pushToast]
  );

  const resetAiPlatformConfig = useCallback(() => {
    setState((prev) => ({
      ...prev,
      aiPlatformConfig: {
        ...normalizeAiPlatformLlm(cloneAiPlatformConfig(INITIAL_AI_PLATFORM_CONFIG)),
        updatedAt: getTodayStr(),
      },
    }));
    pushToast('已恢复默认 AI 数字助理与行政人事知识库', 'info');
  }, [pushToast]);

  const launchHrConversionWorkflow = useCallback(async () => {
    if (hrConvBusyRef.current) return;
    hrConvBusyRef.current = true;
    const me = state.user?.name || '向望俊';
    const meDept = state.user?.department || '销售一部（政企与制造）';
    const approver = state.user?.managerName || '陈志远';
    const now = getNowMinuteStr();
    const today = getTodayStr();
    const title = `新员工试用期转正申请（${me} · ${meDept}）`;
    const remark = '通过行政人事智能体一键发起试用期转正申请，已核对 4 项转正条件。';

    let id = `wf-hr-conv-${Date.now()}`;
    let instanceId = `inst-hr-${Date.now()}`;
    let docNo = `HRZZ-${today.slice(0, 7).replace('-', '')}-${String(Math.floor(Math.random() * 899 + 100))}`;

    try {
      const token = getAuthToken()?.trim();
      const hasValidToken = Boolean(
        token && token !== 'null' && token !== 'undefined' && !token.startsWith('local-session-')
      );
      if (API_MODE === 'remote' && hasValidToken) {
        const res = await workflowApi.startInstance({
          templateCode: 'wf_work_report',
          templateName: '试用期转正申请',
          title,
          remark,
          idempotencyKey: generateIdempotencyKey('hr-conv'),
        });
        if (res.id) id = res.id;
        if (res.instanceId) instanceId = res.instanceId;
        if (res.docNo) docNo = res.docNo;
        notifyWorkflowMutated();
      }

      const wfTask: WorkflowTaskItem = {
        id,
        instanceId,
        docNo,
        title,
        templateName: '试用期转正申请',
        category: '人事行政',
        currentNode: '直属主管评估',
        stayDuration: '刚刚',
        isOverdue: false,
        dueDate: today,
        initiator: me,
        initiatorOrg: meDept,
        assignee: approver,
        receivedAt: now,
        result: '待处理',
        workflowStatus: '进行中',
        taskState: '未打开',
        isMyInitiated: true,
        nodes: [
          { id: 'n1', label: '提交转正申请与述职总结', role: '申请人', assignee: me, status: 'done', completedAt: now },
          { id: 'n2', label: '直属主管评估', role: '直属主管', assignee: approver, status: 'active' },
          { id: 'n3', label: 'HRBP 复核归档', role: '人力与行政部', assignee: '吴思琪', status: 'pending' },
        ],
        logs: [
          {
            id: `l-hr-${Date.now()}`,
            nodeName: '提交转正申请与述职总结',
            operator: me,
            department: meDept,
            action: '发起申请',
            comment: remark,
            timestamp: now,
          },
        ],
      };

      setState((prev) => ({
        ...prev,
        tasks: [wfTask, ...prev.tasks],
      }));
      pushToast(`已发起《试用期转正申请》（${docNo}），待 ${approver} 评估`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '发起试用期转正申请失败，请稍后重试', 'error');
    } finally {
      hrConvBusyRef.current = false;
    }
  }, [pushToast, state.user]);

  const requestCustomerClaim = useCallback(
    (payload: {
      customerId: string;
      reasonType: CustomerClaimRequest['reasonType'];
      relationDesc: string;
    }) => {
      const cus = state.customers.find((c) => c.id === payload.customerId);
      if (!cus) return;
      const now = getNowMinuteStr();
      const me = state.user?.name || '向望俊';
      const meDept = state.user?.department || '销售一部（政企与制造）';
      const ownerEmp = ORG_EMPLOYEES.find((e) => e.name === cus.salesOwner);
      const approver = ownerEmp?.manager && ownerEmp.manager !== '-' ? ownerEmp.manager : '陈志远';
      const taskId = `wf-claim-${Date.now()}`;
      const code = `KHGS-${getTodayStr().slice(0, 7).replace('-', '')}-${String(Math.floor(Math.random() * 899 + 100))}`;

      const reqItem: CustomerClaimRequest = {
        id: `ccr-${Date.now()}`,
        code,
        customerId: cus.id,
        customerName: cus.name,
        currentOwner: cus.salesOwner,
        applicant: me,
        applicantDept: meDept,
        approver,
        reasonType: payload.reasonType,
        relationDesc: payload.relationDesc.trim() || payload.reasonType,
        status: '待审批',
        createdAt: now,
        linkedTaskId: taskId,
      };

      const wfTask: WorkflowTaskItem = {
        id: taskId,
        instanceId: `inst-${Date.now()}`,
        docNo: code,
        title: `客户归属划转申请：${cus.name}（${cus.salesOwner} → ${me}）`,
        templateName: '客户归属划转申请',
        category: '客户管理',
        currentNode: '销售主管审批',
        stayDuration: '刚刚',
        isOverdue: false,
        dueDate: getTodayStr(),
        initiator: me,
        initiatorOrg: meDept,
        assignee: approver,
        receivedAt: now,
        result: '待处理',
        workflowStatus: '进行中',
        taskState: '未打开',
        isMyInitiated: true,
        customerName: cus.name,
        nodes: [
          { id: 'n1', label: '发起申请', role: '申请人', assignee: me, status: 'done', completedAt: now },
          { id: 'n2', label: '销售主管审批', role: '部门主管', assignee: approver, status: 'active' },
          { id: 'n3', label: '归属生效', role: '系统自动', status: 'pending' },
        ],
        logs: [
          {
            id: `l-${Date.now()}`,
            nodeName: '发起申请',
            operator: me,
            department: meDept,
            action: '发起申请',
            comment: `申请将「${cus.name}」从 ${cus.salesOwner} 划转至本人名下：${payload.reasonType} — ${payload.relationDesc}`,
            timestamp: now,
          },
        ],
      };

      setState((prev) => ({
        ...prev,
        customerClaimRequests: [reqItem, ...(prev.customerClaimRequests || [])],
        tasks: [wfTask, ...prev.tasks],
      }));
      pushToast(`已向 ${approver} 发起「${cus.shortName || cus.name}」客户归属申请`, 'success');
    },
    [pushToast, state.customers, state.user]
  );

  const handleCustomerClaim = useCallback(
    (requestId: string, decision: '已同意' | '已驳回') => {
      const now = getNowMinuteStr();
      const operator = state.user?.name || '向望俊';
      setState((prev) => {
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
      });
      pushToast(
        decision === '已同意' ? '归属申请已通过，客户已划转至申请人名下' : '已驳回该客户归属申请',
        decision === '已同意' ? 'success' : 'info'
      );
    },
    [pushToast, state.user]
  );

  const handoverCustomers = useCallback(
    (payload: {
      customerIds: string[];
      fromOwner: string;
      toOwner: string;
      reasonType: CustomerTransferRecord['reasonType'];
      syncActiveProjects: boolean;
      remark: string;
    }) => {
      if (payload.customerIds.length === 0 || !payload.toOwner.trim()) return;
      const now = getNowMinuteStr();
      const operator = state.user?.name || '向望俊';
      const idSet = new Set(payload.customerIds);

      setState((prev) => {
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
      });

      pushToast(
        `已完成 ${payload.customerIds.length} 家客户交接至「${payload.toOwner}」`,
        'success'
      );
    },
    [pushToast, state.user]
  );

  const addProjectFollowLog = useCallback(
    (
      projectId: string,
      content: string,
      syncDailyReport = false,
      extra?: { strategy?: string; plan?: string }
    ) => {
      if (!content.trim() && !extra?.strategy?.trim() && !extra?.plan?.trim()) return;
      const today = getTodayStr();
      const me = state.user?.name || '向望俊';
      const dept = state.user?.department || '销售一部（政企与制造）';
      const displayContent = content.trim() || extra?.plan?.trim() || extra?.strategy?.trim() || '';
      setState((prev) => {
        const target = prev.projects.find((p) => p.id === projectId);
        if (!target) return prev;
        const log = {
          id: `pfl-${Date.now()}`,
          date: today,
          operator: me,
          stage: target.stage,
          strategy: extra?.strategy?.trim() || target.strategyPlan || '',
          plan: extra?.plan?.trim() || target.nextPlan || '',
          content: displayContent,
          syncDailyReport,
        };
        const nextDailyReports = syncDailyReport
          ? [
              {
                id: `dr-pf-${Date.now()}`,
                day: Number(today.slice(8, 10)) || 25,
                date: today,
                code: `RB-${today.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
                owner: me,
                dept,
                workType: '商务谈判' as const,
                workMode: '现场上门' as const,
                customerShort: target.customerShortName || target.customerName.slice(0, 6),
                plan: extra?.plan?.trim() || `项目「${target.name}」${target.stage}阶段推进`,
                result: displayContent,
                status: '已闭环' as const,
                reviewed: false,
                readByOwner: false,
              },
              ...prev.dailyReports,
            ]
          : prev.dailyReports;

        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  followCount: p.followCount + 1,
                  lastFollowAt: today,
                  stagnantDays: 0,
                  strategyPlan: extra?.strategy?.trim() ? extra.strategy.trim() : p.strategyPlan,
                  nextPlan: extra?.plan?.trim() ? extra.plan.trim() : p.nextPlan,
                  followLogs: [log, ...(p.followLogs || [])],
                }
              : p
          ),
          dailyReports: nextDailyReports,
        };
      });
      pushToast(syncDailyReport ? '跟进已记录并同步生成今日工作日报' : '项目跟踪记录已保存', 'success');
    },
    [pushToast, state.user]
  );

  const closeProjectStageSwitch = useCallback(
    (projectId: string, lossReason: string, remark?: string) => {
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === projectId
            ? {
                ...p,
                stage: '丢单/取消',
                projectStatus: '丢单',
                stageSwitchOpen: false,
                lossReason,
                strategyPlan: remark ? `[丢单复盘] ${lossReason}：${remark}` : p.strategyPlan,
                lastFollowAt: today,
              }
            : p
        ),
      }));
      pushToast('已关闭阶段开关，项目已归档至丢单/取消并锁定阶段轴', 'warning');
    },
    [pushToast]
  );

  const reopenProjectStageSwitch = useCallback(
    (projectId: string) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === projectId
            ? {
                ...p,
                stage: '需求挖掘',
                projectStatus: '跟单中',
                stageSwitchOpen: true,
                lastFollowAt: getTodayStr(),
              }
            : p
        ),
      }));
      pushToast('已重新开启阶段开关，项目恢复至「需求挖掘」跟进态', 'info');
    },
    [pushToast]
  );

  // ================= 总览业务台账（持久化 + 验收门禁 + 回款核销联动） =================
  const updateHubRow = useCallback(
    (hub: OverviewHubType, rowId: string, patch: Partial<HubRow>) => {
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: (prev.hubData[hub] || []).map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
        },
      }));
      pushToast('单据进展已保存', 'success');
    },
    [pushToast]
  );

  const toggleDeliveryCheck = useCallback((rowId: string, index: number) => {
    setState((prev) => ({
      ...prev,
      hubData: {
        ...prev.hubData,
        projectDelivery: prev.hubData.projectDelivery.map((row) => {
          if (row.id !== rowId) return row;
          const checks = [...(row.deliveryChecks || [false, false, false, false])];
          checks[index] = !checks[index];
          const checkedCount = checks.filter(Boolean).length;
          const nextPct = row.status === '完成' ? 100 : Math.min(98, 20 + checkedCount * 19);
          return {
            ...row,
            deliveryChecks: checks,
            progress: nextPct,
            extra:
              checkedCount === DELIVERY_CHECK_LABELS.length
                ? '4 项阶段验收文档已全部核验齐备，可结项归档'
                : `已完成 ${checkedCount}/${DELIVERY_CHECK_LABELS.length} 项验收文档核对`,
          };
        }),
      },
    }));
  }, []);

  const toggleRenewalCheck = useCallback((rowId: string, index: number) => {
    setState((prev) => ({
      ...prev,
      hubData: {
        ...prev.hubData,
        renewProject: prev.hubData.renewProject.map((row) => {
          if (row.id !== rowId) return row;
          const checks = [...(row.renewalChecks || [false, false])];
          checks[index] = !checks[index];
          return { ...row, renewalChecks: checks };
        }),
      },
    }));
  }, []);

  const confirmRenewalWin = useCallback(
    (rowId: string): boolean => {
      const row = state.hubData.renewProject.find((r) => r.id === rowId);
      if (!row) return false;
      const checks = row.renewalChecks || [false, false];
      if (!checks.every(Boolean)) {
        const missing = RENEWAL_CHECK_LABELS.filter((_, i) => !checks[i]);
        pushToast(`请先核实「${missing[0]}」，再确认续签`, 'warning');
        return false;
      }
      const today = getTodayStr();
      setState((prev) => {
        const nextRenew = prev.hubData.renewProject.map((r) =>
          r.id === rowId
            ? { ...r, status: '必签', progress: 100, extra: '防虚报双项核验通过 · 已确认续约成单' }
            : r
        );
        const cCode = `XSHT-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 600 + 300)}`;
        const hasContract = prev.hubData.salesContracts.some((c) => c.title.includes(row.title));
        const nextContracts = hasContract
          ? prev.hubData.salesContracts
          : [
              {
                id: `sc-rn-${Date.now()}`,
                code: cCode,
                title: `${row.title}续约合同`,
                customer: row.customer,
                owner: row.owner,
                amount: row.amount || 0,
                receivedAmount: 0,
                invoiceAmount: 0,
                status: '进行中',
                subGroup: '总览',
                progress: 15,
                date: today,
                extra: `由续费单 ${row.code} 核验赢单自动生成`,
              },
              ...prev.hubData.salesContracts,
            ];
        return {
          ...prev,
          hubData: { ...prev.hubData, renewProject: nextRenew, salesContracts: nextContracts },
          liveEvents: prependLiveEvent(
            prev.liveEvents,
            '续费',
            `${row.customer} 续费项目核验赢单并转入续约合同 · ¥${((row.amount || 0) / 10000).toFixed(1)}万`,
            'emerald'
          ),
        };
      });
      pushToast('续费防虚报核验通过，已自动生成对应续约销售合同！', 'success');
      return true;
    },
    [pushToast, state.hubData.renewProject]
  );

  const advanceHubStage = useCallback(
    (hub: OverviewHubType, rowId: string, linearStages: string[]): boolean => {
      const row = (state.hubData[hub] || []).find((r) => r.id === rowId);
      if (!row) return false;
      const idx = linearStages.indexOf(row.status);
      if (idx < 0 || idx >= linearStages.length - 1) return false;
      const nextStatus = linearStages[idx + 1];
      const isFinal = idx + 1 === linearStages.length - 1;

      // 重点项目交付 KCP1~KCP4 刚性必过门禁（仅对铁三角/大项目生效，受 FeatureGate 控制）
      if (
        hub === 'projectDelivery' &&
        row.isIronTriangle &&
        state.editionConfig.features['sales.ironTriangle'] !== false
      ) {
        const requiredKcp = IRON_DELIVERY_KCP_LIST.find((k) => k.pmpGateBeforeStage === nextStatus);
        if (requiredKcp && !row.kcpGates?.[requiredKcp.key]) {
          pushToast(`请先通过 ${requiredKcp.code}（${requiredKcp.title}），再推进至「${nextStatus}」`, 'warning');
          return false;
        }
      }

      // 项目交付终验结项门禁：必须勾选全部 4 项验收文档
      if (hub === 'projectDelivery' && nextStatus === '完成') {
        const checks = row.deliveryChecks || [false, false, false, false];
        if (!checks.every(Boolean)) {
          const missing = DELIVERY_CHECK_LABELS.filter((_, i) => !checks[i]);
          pushToast(`还缺 ${missing.join('、')}，补齐后可终验结项`, 'warning');
          return false;
        }
      }

      // 销售合同完成门禁：存在未收回余额时引导使用回款核销
      if (hub === 'salesContracts' && nextStatus === '已完成') {
        const total = row.amount || 0;
        const received = row.receivedAmount ?? Math.round((total * (row.progress || 0)) / 100);
        if (total > 0 && received < total) {
          pushToast(
            `回款门禁提示：尚有待收余额 ¥${(total - received).toLocaleString('zh-CN')}，请通过下方「登记回款核销」入账结清！`,
            'warning'
          );
          return false;
        }
      }

      const computedPct = Math.round(((idx + 2) / linearStages.length) * 100);
      const nextProgress = isFinal ? 100 : Math.min(95, Math.max((row.progress ?? 0) + 10, computedPct));

      setState((prev) => {
        let nextEvents = prev.liveEvents;
        let nextCustomers = prev.customers;
        let nextHubData = {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) =>
            r.id === rowId
              ? {
                  ...r,
                  status: nextStatus,
                  progress: nextProgress,
                  extra:
                    hub === 'projectDelivery' && nextStatus === '完成'
                      ? '4 项终验文档已齐备归档 · 已触发合同尾款催收提醒'
                      : hub === 'priceApproval' && nextStatus === '审批完成'
                      ? `${r.extra || ''} · 已解锁签约门禁`.replace(/^ · /, '')
                      : r.extra,
                }
              : r
          ),
        };

        if (hub === 'projectDelivery' && nextStatus === '完成') {
          nextCustomers = prev.customers.map((c) =>
            c.name === row.customer ? { ...c, deliveryCount: c.deliveryCount + 1 } : c
          );
          if (row.linkedContractCode) {
            nextHubData = {
              ...nextHubData,
              salesContracts: nextHubData.salesContracts.map((sc) =>
                sc.code === row.linkedContractCode && sc.status !== '已完成'
                  ? { ...sc, extra: '项目已终验闭环 · 请及时跟进尾款核销' }
                  : sc
              ),
            };
          }
          nextEvents = prependLiveEvent(
            nextEvents,
            '交付',
            `${row.customer}「${row.title}」4 项验收齐备结项，已同步触发回款提醒`,
            'emerald'
          );
        } else if (hub === 'priceApproval' && nextStatus === '审批完成') {
          nextEvents = prependLiveEvent(
            nextEvents,
            '审批',
            `${row.customer} 价格审批单 ${row.code} 已完成，项目签约门禁已解锁`,
            'emerald'
          );
        }

        return {
          ...prev,
          hubData: nextHubData,
          customers: nextCustomers,
          liveEvents: nextEvents,
        };
      });

      pushToast(
        hub === 'projectDelivery' && nextStatus === '完成'
          ? '终验结项成功！已同步更新客户交付次数并提醒财务跟进尾款'
          : `已推进至「${nextStatus}」`,
        'success'
      );
      return true;
    },
    [pushToast, state.hubData, state.editionConfig]
  );

  const recordContractPayment = useCallback(
    (contractId: string, payAmount: number, remark?: string): boolean => {
      const contract = state.hubData.salesContracts.find((c) => c.id === contractId);
      if (!contract) return false;
      const total = contract.amount || 0;
      const currentReceived = contract.receivedAmount ?? Math.round((total * (contract.progress || 0)) / 100);
      const remaining = Math.max(0, total - currentReceived);
      if (!Number.isFinite(payAmount) || payAmount <= 0) {
        pushToast('请输入大于 0 的本次回款核销金额', 'warning');
        return false;
      }
      if (remaining <= 0) {
        pushToast('该合同已全额回款核销完毕', 'info');
        return false;
      }
      const actualPay = Math.min(payAmount, remaining);
      const nextReceived = currentReceived + actualPay;
      const nextProgress = total > 0 ? Math.min(100, Math.round((nextReceived / total) * 100)) : 100;
      const isFullyPaid = nextReceived >= total;
      const today = getTodayStr();
      const me = state.user?.name || '孙晓梅';
      const checkDocNo = `SKHX-${today.slice(0, 7).replace('-', '')}-${String(Math.floor(Math.random() * 890 + 100))}`;

      setState((prev) => {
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
          verifier: me,
          summary: remark?.trim() || `${contract.title} 回款核销入账`,
        };

        const newCheckRow: GenericRow = {
          id: `rch-${Date.now()}`,
          docNo: checkDocNo,
          title: `${contract.title} 收款核销单`,
          amount: actualPay,
          creator: me,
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
      });

      pushToast(
        `回款核销成功 ¥${actualPay.toLocaleString('zh-CN')}！已自动生成收款流水与核销凭证 ${checkDocNo}`,
        'success'
      );
      return true;
    },
    [pushToast, state.hubData.salesContracts, state.user]
  );

  const convertOpToLead = useCallback(
    (opRowId: string) => {
      const op = state.hubData.customerOp.find((r) => r.id === opRowId);
      if (!op) return;
      const today = getTodayStr();
      const leadCode = `XS-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 220)}`;
      setState((prev) => ({
        ...prev,
        leads: [
          {
            id: `ld-op-${Date.now()}`,
            code: leadCode,
            customer: op.customer,
            source: '老客转介绍',
            status: '跟进中',
            owner: prev.user?.name || op.owner,
            salesOwner: op.owner,
            createdAt: today,
            claimedAt: today,
            comments: [`由存量客户经营机会「${op.title}」(${op.code}) 一键转化，预估 ¥${((op.amount || 0) / 10000).toFixed(1)}万`],
          },
          ...prev.leads,
        ],
        hubData: {
          ...prev.hubData,
          customerOp: prev.hubData.customerOp.map((r) =>
            r.id === opRowId ? { ...r, status: '机会跟进', progress: Math.max(r.progress || 0, 70), extra: `已转销售线索 ${leadCode}` } : r
          ),
        },
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '立项',
          `存量客户「${op.customer}」二次商机转为销售线索 ${leadCode}`,
          'indigo'
        ),
      }));
      pushToast(`已转入销售线索池（${leadCode}），可直接进入线索池转立项！`, 'success');
    },
    [pushToast, state.hubData.customerOp]
  );

  const advanceRealtimeProgress = useCallback(
    (sourceType: 'project' | 'delivery' | 'contract' | 'channel', sourceId: string, delta: number) => {
      if (sourceType === 'project') {
        const prj = state.projects.find((p) => p.id === sourceId);
        if (!prj) return;
        const curIdx = PROJECT_STAGE_ORDER.indexOf(prj.stage);
        const targetIdx = delta >= 100 ? PROJECT_STAGE_ORDER.length - 1 : Math.min(PROJECT_STAGE_ORDER.length - 1, curIdx + 1);
        advanceProjectStage(sourceId, PROJECT_STAGE_ORDER[targetIdx]);
        return;
      }

      if (sourceType === 'delivery') {
        const row = state.hubData.projectDelivery.find((r) => r.id === sourceId);
        if (!row) return;
        if (delta >= 100) {
          const checks = row.deliveryChecks || [false, false, false, false];
          if (!checks.every(Boolean)) {
            pushToast('终验门禁拦截：请先在「项目交付总览」勾选核验全部 4 项验收文档后再结项！', 'warning');
            return;
          }
          advanceHubStage('projectDelivery', sourceId, ['启动', '执行', '收尾', '复核', '评价', '完成']);
          return;
        }
        const nextPct = Math.min(95, (row.progress || 0) + delta);
        updateHubRow('projectDelivery', sourceId, { progress: nextPct });
        return;
      }

      if (sourceType === 'contract') {
        const sc = state.hubData.salesContracts.find((c) => c.id === sourceId);
        if (!sc) return;
        const total = sc.amount || 0;
        const currentRec = sc.receivedAmount ?? Math.round((total * (sc.progress || 0)) / 100);
        const remaining = Math.max(0, total - currentRec);
        const pay = delta >= 100 ? remaining : Math.min(remaining, Math.round(total * (delta / 100)));
        if (pay > 0) {
          recordContractPayment(sourceId, pay, '通过实时进度报表快捷登记回款核销');
        }
        return;
      }

      if (sourceType === 'channel') {
        const ch = state.channels.find((c) => c.id === sourceId);
        if (!ch) return;
        const bump = delta >= 100 ? Math.max(0, ch.annualTarget - ch.actualAmount) : Math.round(ch.annualTarget * 0.1);
        setState((prev) => ({
          ...prev,
          channels: prev.channels.map((c) =>
            c.id === sourceId ? { ...c, actualAmount: c.actualAmount + bump, overdueFollowDays: 0, lastFollowAt: getTodayStr() } : c
          ),
          liveEvents: prependLiveEvent(prev.liveEvents, '渠道', `渠道伙伴「${ch.name}」业绩新增入账 ¥${bump}万`, 'indigo'),
        }));
        pushToast(`已同步更新渠道「${ch.name}」签约进度 (+¥${bump}万)`, 'success');
      }
    },
    [state.projects, state.hubData, state.channels, advanceProjectStage, advanceHubStage, updateHubRow, recordContractPayment, pushToast]
  );

  // ================= 客户 / 项目 / 资讯 / 日报 / 渠道 / 通用 =================
  const addCustomer = useCallback(
    (customer: Omit<CustomerRecord, 'id'>) => {
      setState((prev) => ({
        ...prev,
        customers: [{ ...customer, id: `cus-${Date.now()}` }, ...prev.customers],
      }));
      pushToast(`已创建客户「${customer.name}」`, 'success');
    },
    [pushToast]
  );

  const updateCustomer = useCallback(
    (id: string, patch: Partial<CustomerRecord>) => {
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
      pushToast('客户信息已更新', 'success');
    },
    [pushToast]
  );

  const deleteCustomers = useCallback(
    (ids: string[]) => {
      setState((prev) => ({
        ...prev,
        customers: prev.customers.filter((c) => !ids.includes(c.id)),
      }));
      pushToast(`已删除 ${ids.length} 条客户记录`, 'info');
    },
    [pushToast]
  );

  const addProject = useCallback(
    (project: Omit<ProjectRecord, 'id' | 'code'>) => {
      const today = getTodayStr();
      const code = `PRJ-${today.slice(0, 4)}-0${Math.floor(Math.random() * 700 + 260)}`;
      setState((prev) => ({
        ...prev,
        projects: [{ ...project, id: `prj-${Date.now()}`, code }, ...prev.projects],
        customers: prev.customers.map((c) =>
          c.name === project.customerName ? { ...c, projectCount: c.projectCount + 1 } : c
        ),
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '立项',
          `${project.customerName} 新建商机项目「${project.name}」· ¥${(project.expectedAmount / 10000).toFixed(1)}万`,
          'indigo'
        ),
      }));
      pushToast(`已成功新建项目「${project.name}」(${code})`, 'success');
    },
    [pushToast]
  );

  const updateProject = useCallback(
    (id: string, patch: Partial<ProjectRecord>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      pushToast('项目已更新', 'success');
    },
    [pushToast]
  );

  const updateProjectStrategy = useCallback(
    (id: string, strategyPlan: string) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === id ? { ...p, strategyPlan, lastFollowAt: getTodayStr() } : p)),
      }));
      pushToast('项目策略计划已更新', 'success');
    },
    [pushToast]
  );

  const addArticle = useCallback(
    (article: Omit<InfoArticle, 'id' | 'views'>) => {
      setState((prev) => ({
        ...prev,
        articles: [{ ...article, id: `art-${Date.now()}`, views: 1 }, ...prev.articles],
      }));
      pushToast(`已发布资讯「${article.title}」`, 'success');
    },
    [pushToast]
  );

  const updateArticle = useCallback(
    (id: string, patch: Partial<Omit<InfoArticle, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        articles: prev.articles.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }));
    },
    []
  );

  const deleteArticle = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        articles: prev.articles.filter((a) => a.id !== id),
      }));
    },
    []
  );

  const markArticleRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      articles: prev.articles.map((a) => (a.id === id ? { ...a, unread: false, views: a.views + 1 } : a)),
    }));
  }, []);

  const addDailyReport = useCallback(
    (row: Omit<DailyReportRow, 'id' | 'code'> & { id?: string; code?: string }) => {
      const id = row.id || `dr-${Date.now()}`;
      const code =
        row.code ||
        `RB-${row.date.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`;
      const nextRow: DailyReportRow = { ...row, id, code };
      setState((prev) => {
        const kw = row.customerShort?.trim();
        const nextCustomers = kw
          ? prev.customers.map((c) =>
              c.name.includes(kw) || kw.includes(c.name.slice(0, 4))
                ? { ...c, visitCount: c.visitCount + 1, lastVisitAt: row.date }
                : c
            )
          : prev.customers;
        const exists = prev.dailyReports.some((item) => item.id === id);
        return {
          ...prev,
          dailyReports: exists
            ? prev.dailyReports.map((item) => (item.id === id ? nextRow : item))
            : [nextRow, ...prev.dailyReports],
          customers: nextCustomers,
        };
      });
      pushToast('工作日报已提交保存', 'success');
    },
    [pushToast]
  );

  const syncContractToErp = useCallback(
    (contractId: string, hub: 'salesContracts' | 'purchaseContracts' = 'salesContracts') => {
      const target = (state.hubData[hub] || []).find((c) => c.id === contractId);
      if (!target) return;
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) =>
            r.id === contractId
              ? {
                  ...r,
                  erpSynced: true,
                  financeSynced: true,
                  extra: `${r.extra ? `${r.extra} · ` : ''}已实时推送 ERP 与财务立账`,
                }
              : r
          ),
        },
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '审批',
          `单据 ${target.code} 已双向同步至内部 ERP 订单系统与财务账套`,
          'sky'
        ),
      }));
      pushToast(`单据 ${target.code} 已成功推送至内部 ERP 与财务系统`, 'success');
    },
    [pushToast, state.hubData]
  );

  const addPmpRisk = useCallback(
    (
      hub: 'projectDelivery' | 'projectTest',
      rowId: string,
      risk: Omit<PmpRiskLog, 'id' | 'createdAt' | 'status'>
    ) => {
      const today = getTodayStr();
      const newRisk: PmpRiskLog = {
        ...risk,
        id: `risk-${Date.now()}`,
        status: '跟进中',
        createdAt: today,
      };
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) =>
            r.id === rowId ? { ...r, pmpRisks: [newRisk, ...(r.pmpRisks || [])] } : r
          ),
        },
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '预警',
          `PMP 交付上报「${risk.level}」：${risk.title}（影响 ${risk.impactDays} 天）`,
          'amber'
        ),
      }));
      pushToast(`已上报 PMP 风险「${risk.title}」并同步通知交付总监`, 'warning');
    },
    [pushToast]
  );

  const togglePmpCheck = useCallback(
    (hub: 'projectDelivery' | 'projectTest', rowId: string, checkKey: string) => {
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) => {
            if (r.id !== rowId) return r;
            const nextVal = !(r.pmpChecks || {})[checkKey];
            const checks = { ...(r.pmpChecks || {}), [checkKey]: nextVal };
            const doneCount = Object.values(checks).filter(Boolean).length;
            const totalItems = Math.max(10, Object.keys(checks).length);
            const pct = Math.min(98, Math.max(15, Math.round((doneCount / totalItems) * 100)));
            // 与 KCP1~KCP4 双向同步，杜绝状态分裂
            const nextKcp = r.kcpGates ? { ...r.kcpGates } : { kcp1: false, kcp2: false, kcp3: false, kcp4: false };
            if (checkKey === 'kickoffMeeting') nextKcp.kcp1 = nextVal;
            if (checkKey === 'hldReviewed') nextKcp.kcp2 = nextVal;
            if (checkKey === 'outcomeSelfCheck') nextKcp.kcp3 = nextVal;
            if (checkKey === 'acceptanceSigned') nextKcp.kcp4 = nextVal;
            const nextDeliveryChecks = [...(r.deliveryChecks || [false, false, false, false])];
            if (checkKey === 'acceptanceSigned') nextDeliveryChecks[3] = nextVal;
            return {
              ...r,
              pmpChecks: checks,
              kcpGates: hub === 'projectDelivery' ? nextKcp : r.kcpGates,
              deliveryChecks: hub === 'projectDelivery' ? nextDeliveryChecks : r.deliveryChecks,
              valueConfirmedAt:
                hub === 'projectDelivery' && checkKey === 'outcomeSelfCheck' && nextVal
                  ? getTodayStr()
                  : r.valueConfirmedAt,
              progress: r.status === '完成' ? 100 : pct,
            };
          }),
        },
      }));
    },
    []
  );

  const notifyPmpStakeholders = useCallback(
    (hub: 'projectDelivery' | 'projectTest', rowId: string) => {
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) =>
            r.id === rowId
              ? {
                  ...r,
                  pmpStakeholders: (r.pmpStakeholders || []).map((st) => ({ ...st, notified: true })),
                  pmpChecks: { ...(r.pmpChecks || {}), kickoffNotified: true },
                }
              : r
          ),
        },
      }));
      pushToast('已向全部内外部项目启动会干系人发送邮件/日程通知', 'success');
    },
    [pushToast]
  );

  const simulateWecomScreenshotTicket = useCallback(
    (payload: {
      customerName: string;
      channelName: string;
      groupName: string;
      issuePoint: string;
      note: string;
      imageDataUrl?: string;
    }) => {
      const today = getTodayStr();
      const code = `PM-${today.slice(0, 4)}-${Math.floor(Math.random() * 8000 + 1000)}`;
      const newRow: HubRow = {
        id: `sm-wc-${Date.now()}`,
        code,
        title: `${payload.customerName.slice(0, 6)} · ${payload.issuePoint}`,
        customer: payload.customerName,
        owner: '何志伟',
        status: '执行',
        subGroup: '400工单问题',
        brand: '深信服',
        progress: 35,
        date: today,
        ticketSource: '企业微信群截图',
        wecomGroupName: payload.groupName,
        wecomChannelName: payload.channelName,
        wecomIssuePoint: payload.issuePoint,
        wecomScreenshotNote: payload.note,
        wecomImageDataUrl: payload.imageDataUrl,
        extra: `企微群「${payload.groupName}」截图自动建单 · 渠道：${payload.channelName}`,
      };
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          serviceManage: [newRow, ...(prev.hubData.serviceManage || [])],
        },
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '交付',
          `企微群截图智能建单 ${code}：自动归类至 ${payload.customerName}（${payload.issuePoint}）`,
          'sky'
        ),
      }));
      pushToast(`企微群截图已自动识别并归类建单 ${code}！`, 'success');
    },
    [pushToast]
  );

  const dispatchMspTicket = useCallback(
    (payload: {
      customerName: string;
      customerCode: string;
      title: string;
      category: MspSyncedTicket['category'];
      severity: MspSyncedTicket['severity'];
    }) => {
      const now = getNowMinuteStr();
      const mspTicketNo = `MSP-${now.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 8000 + 1000)}`;
      const newTicket: MspSyncedTicket = {
        id: `msp-${Date.now()}`,
        mspTicketNo,
        customerName: payload.customerName,
        customerCode: payload.customerCode,
        title: payload.title,
        category: payload.category,
        severity: payload.severity,
        status: '处理中',
        engineer: '何志伟',
        workHours: 0.5,
        createdAt: now,
      };
      setState((prev) => ({
        ...prev,
        mspTickets: [newTicket, ...prev.mspTickets],
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '交付',
          `MSP 平台联动派单 ${mspTicketNo}：${payload.customerName} · ${payload.title}`,
          'indigo'
        ),
      }));
      pushToast(`已双向派发至外部 MSP 技服工单系统（${mspTicketNo}）`, 'success');
    },
    [pushToast]
  );

  const addCustomerAsset = useCallback(
    (asset: Omit<CustomerAssetItem, 'id'>) => {
      setState((prev) => ({
        ...prev,
        customerAssets: [{ ...asset, id: `ast-${Date.now()}` }, ...prev.customerAssets],
      }));
      pushToast(`已登记客户资产 SN: ${asset.snCode}`, 'success');
    },
    [pushToast]
  );

  const saveKpiTemplate = useCallback(
    (template: KpiTemplateConfig) => {
      setState((prev) => {
        const exists = prev.kpiTemplates.some((t) => t.id === template.id);
        return {
          ...prev,
          kpiTemplates: exists
            ? prev.kpiTemplates.map((t) => (t.id === template.id ? template : t))
            : [template, ...prev.kpiTemplates],
        };
      });
      pushToast(`KPI 绩效模板「${template.name}」已保存生效`, 'success');
    },
    [pushToast]
  );

  const upsertSalesTarget = useCallback(
    (target: SalesTargetRecord) => {
      setState((prev) => {
        const exists = prev.salesTargets.some((t) => t.id === target.id);
        return {
          ...prev,
          salesTargets: exists
            ? prev.salesTargets.map((t) => (t.id === target.id ? target : t))
            : [target, ...prev.salesTargets],
        };
      });
      pushToast(`已更新 ${target.owner} 的 ${target.year} 年度业绩目标`, 'success');
    },
    [pushToast]
  );

  const toggleProjectEvidence = useCallback((projectId: string, evidenceKey: string) => {
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== projectId) return p;
        const nextVal = !(p.evidenceFiles || {})[evidenceKey];
        return {
          ...p,
          evidenceFiles: { ...(p.evidenceFiles || {}), [evidenceKey]: nextVal },
        };
      }),
    }));
  }, []);

  const updateProjectPocMeetings = useCallback(
    (projectId: string, patch: Partial<ProjectPocMeetings>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          const nextPoc: ProjectPocMeetings = {
            kickoff: p.pocMeetings?.kickoff ?? false,
            midterm: p.pocMeetings?.midterm ?? false,
            report: p.pocMeetings?.report ?? false,
            signedReportUploaded: p.pocMeetings?.signedReportUploaded ?? false,
            ...patch,
          };
          return {
            ...p,
            pocMeetings: nextPoc,
            techApproved: nextPoc.signedReportUploaded ? true : p.techApproved,
            evidenceFiles: {
              ...(p.evidenceFiles || {}),
              ev_2_poc_signed: nextPoc.signedReportUploaded,
            },
          };
        }),
      }));
    },
    []
  );

  const updateProjectDeliveryPreReview = useCallback(
    (projectId: string, patch: Partial<ProjectDeliveryPreReviews>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          const nextPre: ProjectDeliveryPreReviews = {
            siteSurvey: p.deliveryPreReviews?.siteSurvey ?? false,
            costCoverage: p.deliveryPreReviews?.costCoverage ?? false,
            slaPreAudit: p.deliveryPreReviews?.slaPreAudit ?? false,
            ...patch,
          };
          return {
            ...p,
            deliveryPreReviews: nextPre,
            evidenceFiles: {
              ...(p.evidenceFiles || {}),
              ev_1_site_survey: nextPre.siteSurvey,
              ev_4_sla_audit: nextPre.slaPreAudit,
            },
          };
        }),
      }));
    },
    []
  );

  const updateProjectReviewGate = useCallback(
    (projectId: string, patch: Partial<ProjectReviewGates>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          const nextGate: ProjectReviewGates = {
            ati: p.reviewGates?.ati || '未触发',
            atb: p.reviewGates?.atb || '未触发',
            handoverSigned: p.reviewGates?.handoverSigned ?? false,
            handoverClientGoal: p.reviewGates?.handoverClientGoal,
            handoverSolutionBoundary: p.reviewGates?.handoverSolutionBoundary,
            handoverPocConclusion: p.reviewGates?.handoverPocConclusion,
            ...patch,
          };
          return {
            ...p,
            reviewGates: nextGate,
            evidenceFiles: {
              ...(p.evidenceFiles || {}),
              ev_7_tri_handover: nextGate.handoverSigned,
              ...(nextGate.atb === '已通过' ? { ev_5_atb_price: true } : {}),
            },
          };
        }),
      }));
      if (patch.handoverSigned) {
        pushToast('三方交接清单已签认归档，客户目标、方案边界与 POC 结论将直通交付团队', 'success');
      }
    },
    [pushToast]
  );

  const toggleDeliveryKcp = useCallback(
    (rowId: string, kcpKey: keyof DeliveryKcpGates) => {
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          projectDelivery: prev.hubData.projectDelivery.map((row) => {
            if (row.id !== rowId) return row;
            const nextKcp: DeliveryKcpGates = {
              kcp1: row.kcpGates?.kcp1 ?? false,
              kcp2: row.kcpGates?.kcp2 ?? false,
              kcp3: row.kcpGates?.kcp3 ?? false,
              kcp4: row.kcpGates?.kcp4 ?? false,
              [kcpKey]: !(row.kcpGates?.[kcpKey] ?? false),
            };
            const nextPmp = { ...(row.pmpChecks || {}) };
            if (kcpKey === 'kcp1') nextPmp.kickoffMeeting = nextKcp.kcp1;
            if (kcpKey === 'kcp2') nextPmp.hldReviewed = nextKcp.kcp2;
            if (kcpKey === 'kcp3') nextPmp.outcomeSelfCheck = nextKcp.kcp3;
            if (kcpKey === 'kcp4') nextPmp.acceptanceSigned = nextKcp.kcp4;
            const nextChecks = [...(row.deliveryChecks || [false, false, false, false])];
            if (kcpKey === 'kcp4' && nextKcp.kcp4) {
              nextChecks[3] = true;
            }
            return {
              ...row,
              kcpGates: nextKcp,
              pmpChecks: nextPmp,
              deliveryChecks: nextChecks,
              valueConfirmedAt: kcpKey === 'kcp3' && nextKcp.kcp3 ? getTodayStr() : row.valueConfirmedAt,
            };
          }),
        },
      }));
      pushToast(`已更新重点项目交付关卡 ${kcpKey.toUpperCase()} 状态`, 'success');
    },
    [pushToast]
  );

  const promoteCustomersToIronTriangle = useCallback(
    (
      customerIds: string[],
      payload: {
        salesOwner?: string;
        preSalesOwner: string;
        afterSalesOwner: string;
        annualTargetWan?: number;
        admissionNote: string;
      }
    ) => {
      if (customerIds.length === 0) return;
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          customerIds.includes(c.id)
            ? {
                ...c,
                isIronTriangle: true,
                operationStatus: '经营中' as const,
                salesOwner: payload.salesOwner || c.salesOwner,
                preSalesOwner: payload.preSalesOwner,
                afterSalesOwner: payload.afterSalesOwner,
                annualTargetWan: payload.annualTargetWan ?? c.annualTargetWan,
                quarterTargetWan:
                  payload.annualTargetWan !== undefined
                    ? Math.round(payload.annualTargetWan * 0.35)
                    : c.quarterTargetWan,
                ironTriangleAdmissionNote: payload.admissionNote,
              }
            : c
        ),
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '立项',
          `已将 ${customerIds.length} 家客户纳入 KA 铁三角运营池（售前 ${payload.preSalesOwner} / 交付 ${payload.afterSalesOwner}）`,
          'indigo'
        ),
      }));
      pushToast(`已将 ${customerIds.length} 家重点客户正式纳入 KA 铁三角运营池并绑定三方团队`, 'success');
    },
    [pushToast]
  );

  const updateKaClientTarget = useCallback(
    (customerId: string, annualTargetWan: number, quarterTargetWan?: number) => {
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId
            ? {
                ...c,
                annualTargetWan,
                quarterTargetWan: quarterTargetWan ?? Math.round(annualTargetWan * 0.4),
              }
            : c
        ),
      }));
      pushToast('KA 客户年度产值目标已同步更新', 'success');
    },
    [pushToast]
  );

  const reviewDailyReport = useCallback(
    (id: string, comment?: string) => {
      const reviewer = state.user?.name || '陈志远';
      setState((prev) => ({
        ...prev,
        dailyReports: prev.dailyReports.map((r) =>
          r.id === id
            ? {
                ...r,
                reviewed: true,
                reviewer,
                reviewComment: comment?.trim() || r.reviewComment || '已阅，按计划推进并及时反馈客户进展。',
                readByOwner: false,
              }
            : r
        ),
      }));
      pushToast('批复已提交', 'success');
    },
    [pushToast, state.user]
  );

  const toggleDailyReportStatus = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        dailyReports: prev.dailyReports.map((r) =>
          r.id === id ? { ...r, status: r.status === '已闭环' ? '存在未闭环' : '已闭环' } : r
        ),
      }));
      pushToast('跟进状态已更新', 'info');
    },
    [pushToast]
  );

  const addChannel = useCallback(
    (channel: Omit<ChannelPartnerRecord, 'id' | 'code' | 'followLogs'>) => {
      const seq = String(state.channels.length + 1).padStart(3, '0');
      const today = getTodayStr();
      const created: ChannelPartnerRecord = {
        ...channel,
        id: `ch-${Date.now()}`,
        code: `QD-${today.slice(0, 4)}-${seq}`,
        lastFollowAt: today,
        overdueFollowDays: 0,
        followLogs: [
          {
            id: `fl-${Date.now()}`,
            date: today,
            operator: state.user?.name || '向望俊',
            content: '完成新渠道伙伴建档与初步合作意向录入。',
          },
        ],
      };
      setState((prev) => ({
        ...prev,
        channels: [created, ...prev.channels],
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '渠道',
          `新签${channel.tier}渠道伙伴「${channel.name}」（年度目标 ¥${channel.annualTarget}万）`,
          'indigo',
          channel.region
        ),
      }));
      pushToast(`已新增渠道伙伴「${channel.name}」`, 'success');
    },
    [pushToast, state.channels.length, state.user]
  );

  const updateChannel = useCallback(
    (id: string, patch: Partial<ChannelPartnerRecord>) => {
      setState((prev) => ({
        ...prev,
        channels: prev.channels.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
      pushToast('渠道档案已更新', 'success');
    },
    [pushToast]
  );

  const handoverChannels = useCallback(
    (ids: string[], newOwner: string) => {
      if (!ids.length) return;
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        channels: prev.channels.map((c) =>
          ids.includes(c.id)
            ? {
                ...c,
                owner: newOwner,
                followLogs: [
                  {
                    id: `fl-ho-${Date.now()}-${c.id}`,
                    date: today,
                    operator: prev.user?.name || '向望俊',
                    content: `渠道负责人工作交接：已由 ${c.owner} 移交至 ${newOwner}。`,
                  },
                  ...c.followLogs,
                ],
              }
            : c
        ),
      }));
      pushToast(`已将 ${ids.length} 家渠道伙伴交接给 ${newOwner}`, 'success');
    },
    [pushToast]
  );

  const addChannelFollowUp = useCallback(
    (id: string, content: string) => {
      if (!content.trim()) return;
      const today = getTodayStr();
      setState((prev) => {
        const ch = prev.channels.find((c) => c.id === id);
        return {
          ...prev,
          channels: prev.channels.map((c) =>
            c.id === id
              ? {
                  ...c,
                  lastFollowAt: today,
                  overdueFollowDays: 0,
                  status: c.status === '预警跟进' ? '合作中' : c.status,
                  followLogs: [
                    {
                      id: `fl-${Date.now()}`,
                      date: today,
                      operator: prev.user?.name || '向望俊',
                      content: content.trim(),
                    },
                    ...c.followLogs,
                  ],
                }
              : c
          ),
          liveEvents: ch
            ? prependLiveEvent(prev.liveEvents, '渠道', `${ch.name} 跟进更新：${content.trim().slice(0, 32)}`, 'indigo', ch.region)
            : prev.liveEvents,
        };
      });
      pushToast('渠道跟进记录已保存，超期预警已自动消除并同步大屏', 'success');
    },
    [pushToast]
  );

  const addGenericRecord = useCallback(
    (moduleCode: string, row: Record<string, unknown>) => {
      const nowStr = getTodayStr();
      const newRow: GenericRow = {
        id: `${moduleCode}-${Date.now()}`,
        docNo: `DOC-${Date.now().toString().slice(-6)}`,
        code: `NO-${Date.now().toString().slice(-6)}`,
        creator: state.user?.name || '向望俊',
        createdAt: nowStr,
        status: '进行中',
        ...row,
      };
      setState((prev) => ({
        ...prev,
        genericData: {
          ...prev.genericData,
          [moduleCode]: [newRow, ...(prev.genericData[moduleCode] || [])],
        },
      }));
      pushToast('新记录已保存', 'success');
    },
    [pushToast, state.user]
  );

  const updateGenericRecord = useCallback(
    (moduleCode: string, id: string, patch: Record<string, unknown>) => {
      setState((prev) => ({
        ...prev,
        genericData: {
          ...prev.genericData,
          [moduleCode]: (prev.genericData[moduleCode] || []).map((r) =>
            r.id === id ? { ...r, ...patch } : r
          ),
        },
      }));
      pushToast('修改已保存', 'success');
    },
    [pushToast]
  );

  const deleteGenericRecords = useCallback(
    (moduleCode: string, ids: string[]) => {
      setState((prev) => ({
        ...prev,
        genericData: {
          ...prev.genericData,
          [moduleCode]: (prev.genericData[moduleCode] || []).filter((r) => !ids.includes(r.id)),
        },
      }));
      pushToast(`已删除 ${ids.length} 条记录`, 'info');
    },
    [pushToast]
  );

  const updateTargetRatios = useCallback(
    (ratios: TargetRatioState) => {
      setState((prev) => ({ ...prev, targetRatios: ratios }));
      pushToast('季度业绩分析比例已更新生效', 'success');
    },
    [pushToast]
  );

  const markDailyReportRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      dailyReports: prev.dailyReports.map((r) =>
        r.id === id ? { ...r, readByOwner: true } : r
      ),
    }));
  }, []);

  const addCustomerContact = useCallback(
    (customerId: string, contact: Omit<CustomerContactItem, 'id'>) => {
      const nextContact: CustomerContactItem = {
        ...contact,
        id: `ct-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        status: contact.status || '在职',
      };
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId ? { ...c, contacts: [nextContact, ...(c.contacts || [])] } : c
        ),
      }));
      pushToast(`已新增客户联系人「${contact.name}」并挂入决策关系树`, 'success');
    },
    [pushToast]
  );

  const toggleCustomerFollow = useCallback((customerId: string) => {
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === customerId ? { ...c, followed: !c.followed } : c
      ),
    }));
  }, []);

  const syncDecisionChainToCustomer = useCallback(
    (projectId: string, selection: { role: string; stance: string; contactName?: string }[]) => {
      const prj = state.projects.find((p) => p.id === projectId);
      if (!prj) return;
      setState((prev) => {
        const nextProjects = prev.projects.map((p) =>
          p.id === projectId ? { ...p, decisionChainSelection: selection } : p
        );
        const nextCustomers = prev.customers.map((c) => {
          if (c.name !== prj.customerName) return c;
          const existing = [...(c.contacts || [])];
          selection.forEach((sel, idx) => {
            const cname = sel.contactName?.trim() || `${sel.role}负责人`;
            const matchIdx = existing.findIndex(
              (ct) => ct.decisionRole === sel.role || ct.name === cname
            );
            if (matchIdx >= 0) {
              existing[matchIdx] = {
                ...existing[matchIdx],
                stance: sel.stance as CustomerContactItem['stance'],
                decisionRole: sel.role as CustomerContactItem['decisionRole'],
              };
            } else {
              existing.push({
                id: `ct-sync-${Date.now()}-${idx}`,
                name: cname,
                gender: '男',
                dept: '信息与采购部',
                title: sel.role,
                tendency: sel.stance,
                authority: sel.role,
                phone: '13800138000',
                email: 'contact@client.cn',
                status: '在职',
                parentId: existing[0]?.id,
                stance: sel.stance as CustomerContactItem['stance'],
                decisionRole: sel.role as CustomerContactItem['decisionRole'],
              });
            }
          });
          return { ...c, contacts: existing };
        });
        return { ...prev, projects: nextProjects, customers: nextCustomers };
      });
      pushToast(`已将 ${selection.length} 项决策链画像同步至客户 360° 联系人决策树`, 'success');
    },
    [state.projects, pushToast]
  );

  const updateCustomerAssetsOwner = useCallback(
    (ids: string[], newOwner: string) => {
      if (!ids.length || !newOwner.trim()) return;
      setState((prev) => {
        const affectedCustomers = new Set(
          prev.customerAssets.filter((a) => ids.includes(a.id)).map((a) => a.customerName)
        );
        return {
          ...prev,
          customers: prev.customers.map((c) =>
            affectedCustomers.has(c.name) ? { ...c, salesOwner: newOwner.trim() } : c
          ),
        };
      });
      pushToast(`已将所选 ${ids.length} 条资产归属客户接口人变更为 ${newOwner}`, 'success');
    },
    [pushToast]
  );

  const addContractExecRecord = useCallback(
    (
      hub: 'salesContracts' | 'purchaseContracts',
      contractId: string,
      record: Omit<ContractExecRecord, 'id' | 'operator'>
    ): boolean => {
      const row = (state.hubData[hub] || []).find((r) => r.id === contractId);
      if (!row) return false;
      if (
        record.kind === 'address' &&
        row.contractStageNode &&
        row.contractStageNode !== '待审批' &&
        row.contractStageNode !== '待采购'
      ) {
        pushToast('地址变更门禁拦截：仅「待采购」之前节点允许变更收货地址！', 'warning');
        return false;
      }
      const today = record.date || getTodayStr();
      const rec: ContractExecRecord = {
        ...record,
        id: `cer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        date: today,
        operator: state.user?.name || '向望俊',
      };
      setState((prev) => {
        const nextRows = prev.hubData[hub].map((r) => {
          if (r.id !== contractId) return r;
          const nextInvoice =
            record.kind === 'invoice'
              ? (r.invoiceAmount || 0) + (record.amount || 0)
              : r.invoiceAmount;
          const nextStage =
            record.kind === 'inbound' && r.contractStageNode === '待入库'
              ? '待出库'
              : record.kind === 'outbound' && r.contractStageNode === '待出库'
              ? '待交付'
              : r.contractStageNode;
          return {
            ...r,
            invoiceAmount: nextInvoice,
            deliveryAddress: record.kind === 'address' && record.address ? record.address : r.deliveryAddress,
            contractStageNode: nextStage,
            contractExecRecords: [rec, ...(r.contractExecRecords || [])],
          };
        });

        let nextAssets = prev.customerAssets;
        if (record.kind === 'inbound' && record.snCodes && record.snCodes.length > 0) {
          const targetCustomer =
            hub === 'purchaseContracts' && row.linkedContractCode
              ? prev.hubData.salesContracts.find((sc) => sc.code === row.linkedContractCode)?.customer || row.customer
              : row.customer;
          const endYear = Number(today.slice(0, 4)) + 1;
          const serviceEnd = `${endYear}${today.slice(4)}`;
          const addedAssets: CustomerAssetItem[] = record.snCodes.map((sn, i) => ({
            id: `ast-in-${Date.now()}-${i}`,
            customerName: targetCustomer,
            brand: row.brand || '深信服',
            productName: row.title.slice(0, 18),
            spec: '采购入库自动建档设备',
            snCode: sn.trim(),
            gatewayId: `GW-${sn.trim().slice(-6)}`,
            qty: 1,
            serviceStart: today,
            serviceEnd,
            contractCode: row.linkedContractCode || row.code,
            status: '在使用',
          }));
          nextAssets = [...addedAssets, ...prev.customerAssets];
        }

        return {
          ...prev,
          hubData: { ...prev.hubData, [hub]: nextRows },
          customerAssets: nextAssets,
        };
      });
      pushToast(
        record.kind === 'inbound' && record.snCodes?.length
          ? `入库单已登记，${record.snCodes.length} 台设备 SN 已自动沉淀至客户资产台账`
          : '合同履约单据已登记保存',
        'success'
      );
      return true;
    },
    [state.hubData, state.user, pushToast]
  );

  const recordPurchasePayment = useCallback(
    (poId: string, payAmount: number, remark?: string): boolean => {
      const po = (state.hubData.purchaseContracts || []).find((r) => r.id === poId);
      if (!po || !payAmount || payAmount <= 0) {
        pushToast('请输入有效付款核销金额', 'warning');
        return false;
      }
      const total = po.amount || 0;
      const paid = po.receivedAmount || 0;
      const nextPaid = Math.min(total || paid + payAmount, paid + payAmount);
      const pct = total > 0 ? Math.min(100, Math.round((nextPaid / total) * 100)) : 100;
      const today = getTodayStr();
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          purchaseContracts: prev.hubData.purchaseContracts.map((r) =>
            r.id === poId
              ? {
                  ...r,
                  receivedAmount: nextPaid,
                  progress: pct,
                  status: pct >= 100 ? '已完成' : '执行中',
                  extra: `${today} 已登记供应商付款 ¥${payAmount.toLocaleString('zh-CN')}${remark ? `（${remark}）` : ''}`,
                }
              : r
          ),
        },
      }));
      pushToast(`已登记采购付款核销 ¥${payAmount.toLocaleString('zh-CN')}`, 'success');
      return true;
    },
    [state.hubData.purchaseContracts, pushToast]
  );

  const addPmpFollowLog = useCallback(
    (hub: 'projectDelivery' | 'projectTest', rowId: string, content: string) => {
      if (!content.trim()) return;
      const log = {
        id: `pmpf-${Date.now()}`,
        date: getNowMinuteStr(),
        operator: state.user?.name || '何志伟',
        content: content.trim(),
      };
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) =>
            r.id === rowId
              ? { ...r, pmpFollowLogs: [log, ...(r.pmpFollowLogs || [])] }
              : r
          ),
        },
      }));
      pushToast('今日实施跟进进展已记录', 'success');
    },
    [state.user, pushToast]
  );

  const submitPmpReview = useCallback(
    (
      hub: 'projectDelivery' | 'projectTest',
      rowId: string,
      scores: { label: string; score: number }[]
    ) => {
      const avg =
        scores.length > 0
          ? Number((scores.reduce((s, it) => s + it.score, 0) / scores.length).toFixed(2))
          : 4.8;
      const row = (state.hubData[hub] || []).find((r) => r.id === rowId);
      const today = getTodayStr();
      const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          [hub]: prev.hubData[hub].map((r) =>
            r.id === rowId ? { ...r, pmpReviewScores: scores, pmpReviewScore: avg } : r
          ),
        },
        customerAssets: row
          ? prev.customerAssets.map((a) =>
              a.customerName === row.customer &&
              (!row.linkedContractCode || a.contractCode === row.linkedContractCode)
                ? { ...a, serviceStart: today, serviceEnd: nextYear, status: '在使用' }
                : a
            )
          : prev.customerAssets,
      }));
      pushToast(`五维满意度评价（${avg} 分）已回写，并已自动刷新客户资产维保有效期至 ${nextYear}`, 'success');
    },
    [state.hubData, pushToast]
  );

  const replyWecomTicket = useCallback(
    (rowId: string, text: string) => {
      if (!text.trim()) return;
      const reply = {
        id: `wr-${Date.now()}`,
        sender: state.user?.name || '何志伟',
        time: getNowMinuteStr(),
        text: text.trim(),
        side: 'oa' as const,
      };
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          serviceManage: prev.hubData.serviceManage.map((r) =>
            r.id === rowId
              ? {
                  ...r,
                  wecomReplies: [...(r.wecomReplies || []), reply],
                  extra: `已回推原企微群：${text.trim()}`,
                }
              : r
          ),
        },
      }));
      pushToast('处置回复已实时推送回原企业微信群', 'success');
    },
    [state.user, pushToast]
  );

  const create400Ticket = useCallback(
    (payload: {
      customer: string;
      title: string;
      snCode?: string;
      owner?: string;
      extra?: string;
      ticketSource?: HubRow['ticketSource'];
    }) => {
      const today = getTodayStr();
      const code = `PM-${today.slice(0, 7).replace('-', '')}-${Math.floor(Math.random() * 700 + 200)}`;
      const nextRow: HubRow = {
        id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        code,
        title: payload.title,
        customer: payload.customer,
        owner: payload.owner || state.user?.name || '何志伟',
        status: '启动',
        progress: 20,
        date: today,
        snCode: payload.snCode,
        ticketSource: payload.ticketSource || '400热线',
        extra: payload.extra || '已按 7×24 SLA 建单受理，等待工程师响应排查。',
      };
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          serviceManage: [nextRow, ...prev.hubData.serviceManage],
        },
      }));
      pushToast(`已创建 400 服务工单 ${code}`, 'success');
    },
    [state.user, pushToast]
  );

  const upsertWecomBinding = useCallback(
    (binding: Omit<WecomGroupBinding, 'id'> & { id?: string }) => {
      setState((prev) => {
        const list = prev.wecomBindings || [];
        if (binding.id && list.some((b) => b.id === binding.id)) {
          return {
            ...prev,
            wecomBindings: list.map((b) => (b.id === binding.id ? { ...b, ...binding, id: b.id } : b)),
          };
        }
        return {
          ...prev,
          wecomBindings: [{ ...binding, id: `wb-${Date.now()}` }, ...list],
        };
      });
      pushToast(`企微群「${binding.groupName}」已绑定至客户「${binding.customerName}」`, 'success');
    },
    [pushToast]
  );

  const autoGenerateExpiringRenewals = useCallback((): number => {
    const today = new Date('2026-12-24');
    const existing = state.hubData.renewProject || [];
    const created: HubRow[] = [];

    for (const asset of state.customerAssets) {
      const end = new Date(asset.serviceEnd);
      const diffDays = Math.round((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays > 90) continue;
      const alreadyExists = existing.some(
        (r) =>
          (r.snCode && r.snCode === asset.snCode) ||
          (r.customer === asset.customerName && r.title.includes(asset.productName.slice(0, 6)))
      );
      if (alreadyExists) continue;
      const cus = state.customers.find((c) => c.name === asset.customerName);
      const linkedSc = state.hubData.salesContracts.find((sc) => sc.code === asset.contractCode);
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

    if (created.length > 0) {
      setState((prev) => ({
        ...prev,
        hubData: {
          ...prev.hubData,
          renewProject: [...created, ...prev.hubData.renewProject],
        },
        liveEvents: prependLiveEvent(
          prev.liveEvents,
          '续费',
          `自动扫描 90 天内到期维保资产，新派生 ${created.length} 条续费商机`,
          'amber'
        ),
      }));
      pushToast(`扫描完成：已自动派生 ${created.length} 条 90 天内临期续费商机！`, 'success');
    } else {
      pushToast('扫描完成：全部 90 天内到期维保合同均已生成续费商机', 'info');
    }
    return created.length;
  }, [state.customerAssets, state.customers, state.hubData, pushToast]);

  const addCustomKpiMetric = useCallback(
    (metric: KpiMetricDefinition) => {
      setState((prev) => ({
        ...prev,
        customKpiMetrics: [metric, ...(prev.customKpiMetrics || [])],
      }));
      pushToast(`已向 KPI 指标库新增自定义指标「${metric.name}」`, 'success');
    },
    [pushToast]
  );

  const dispatchKpiEvaluations = useCallback(
    (templateId: string, empNames: string[], period: string) => {
      const tpl = state.kpiTemplates.find((t) => t.id === templateId);
      if (!tpl || !empNames.length) return;
      const today = getTodayStr();
      const added: KpiDispatchRecord[] = empNames.map((emp, idx) => ({
        id: `kd-${Date.now()}-${idx}`,
        empName: emp,
        templateId: tpl.id,
        templateName: tpl.name,
        cycle: tpl.cycle,
        period,
        status: '考核中',
        autoScore: 88,
        dispatchedAt: today,
      }));
      setState((prev) => ({
        ...prev,
        kpiDispatches: [...added, ...(prev.kpiDispatches || [])],
      }));
      pushToast(`已向 ${empNames.join('、')} 批量派发《${tpl.name}》（${period}）`, 'success');
    },
    [state.kpiTemplates, pushToast]
  );

  const calibrateKpiEvaluation = useCallback(
    (dispatchId: string, score: number, note: string) => {
      setState((prev) => ({
        ...prev,
        kpiDispatches: (prev.kpiDispatches || []).map((d) =>
          d.id === dispatchId
            ? { ...d, calibratedScore: score, calibrationNote: note, status: '已完成' }
            : d
        ),
      }));
      pushToast('主管复核校准评分已保存并归档', 'success');
    },
    [pushToast]
  );

  const todoCount = useMemo(() => {
    if (API_MODE === 'remote') return remoteBadgeCounts?.todo ?? 0;
    if (!state.user) return 0;
    return state.tasks.filter((t) => isTodoAssignedToCurrentUser(t, state.user)).length;
  }, [remoteBadgeCounts, state.tasks, state.user]);

  const unreadCount = useMemo(() => {
    if (API_MODE === 'remote') return remoteBadgeCounts?.unread ?? 0;
    if (!state.user) return 0;
    if (state.user.isAdmin) {
      return state.tasks.filter((t) => t.isUnread).length;
    }
    return state.tasks.filter(
      (t) =>
        t.isUnread &&
        ((t.assignee && t.assignee.includes(state.user!.name)) || t.initiator === state.user!.name)
    ).length;
  }, [remoteBadgeCounts, state.tasks, state.user]);

  const value: OAStoreValue = useMemo(
    () => ({
      user: state.user,
      watermarkEnabled: state.watermarkEnabled,
      editionConfig: state.editionConfig,
      editionReady: API_MODE !== 'remote' || (!!state.user && state.user.id === editionUserId),
      userActionOverrides: state.userActionOverrides,
      roleDeniedMenus: state.roleDeniedMenus || {},
      roleDataScopes: state.roleDataScopes || {},
      customKpiMetrics: state.customKpiMetrics || [],
      kpiDispatches: state.kpiDispatches || [],
      wecomBindings: state.wecomBindings || [],
      sidebarCollapsed,
      commandOpen,
      onboardingOpen,
      activeTaskModal,
      startTemplateModal,
      startWorkflowPreset,
      toasts,
      tasks: state.tasks,
      delegations: state.delegations,
      customers: state.customers,
      visibleCustomers,
      channels: state.channels,
      projects: state.projects,
      visibleProjects,
      leads: state.leads,
      visibleLeads,
      hubData: state.hubData,
      getVisibleHubRows,
      mspTickets: state.mspTickets,
      visibleMspTickets,
      customerAssets: state.customerAssets,
      visibleAssets,
      salesTargets: state.salesTargets,
      visibleSalesTargets,
      kpiTemplates: state.kpiTemplates,
      liveEvents: state.liveEvents,
      articles: state.articles,
      dailyReports: state.dailyReports,
      visibleDailyReports,
      genericData: state.genericData,
      targetRatios: state.targetRatios,
      methodologyConfig: state.methodologyConfig,
      aiPlatformConfig: state.aiPlatformConfig,
      aiDrawerOpen,
      activeAiAgentId,
      aiPrefillPrompt,
      customerClaimRequests: state.customerClaimRequests || [],
      customerTransfers: state.customerTransfers || [],
      todoCount,
      unreadCount,
      remotePendingTodos,
      refreshWorkflowBadges,
      runtimeSettings,
      runtimeMenus,
      refreshRuntimeConfig,
      refreshEditionConfig,
      refreshRemoteWatermark,
      syncEditionConfig,
      setAiDrawerOpen,
      setActiveAiAgentId,
      clearAiPrefillPrompt,
      openAiAssistant,
      updateAiPlatformConfig,
      upsertAiAgent,
      deleteAiAgent,
      upsertAgentKnowledge,
      deleteAgentKnowledge,
      resetAiPlatformConfig,
      launchHrConversionWorkflow,
      updateMethodologyConfig,
      applyMethodologyPreset,
      resetMethodologyConfig,
      requestCustomerClaim,
      handleCustomerClaim,
      handoverCustomers,
      isFeatureEnabled,
      switchEdition,
      toggleFeature,
      setUserActionOverride,
      toggleRoleMenuAccess,
      setRoleDataScope,
      getCurrentDisabledMenus,
      canViewRecord,
      getSalesFunnelMetrics,
      login,
      loginWithSSO,
      switchPersona,
      hasPermission,
      logout,
      toggleWatermark,
      setWatermarkEnabled,
      setSidebarCollapsed,
      setCommandOpen,
      setOnboardingOpen,
      openTaskDetail: setActiveTaskModal,
      openStartWorkflow,
      pushToast,
      dismissToast,
      resetDemoData,
      handleTaskAction,
      forceCompleteWorkflow,
      batchApproveTasks,
      addSignTask,
      urgeTask,
      withdrawTask,
      forwardReadTask,
      markUnreadAsRead,
      startNewWorkflow,
      addDelegation,
      deleteDelegation,
      addLead,
      claimLead,
      commentLead,
      convertLeadToProject,
      addProject,
      updateProject,
      updateProjectStrategy,
      updateProjectCheckpoint,
      toggleProjectCoachCriteria,
      saveProjectWinAnalysis,
      updateProjectAnalysisEntry,
      syncProjectNextPlanToDailyReport,
      saveProjectClosingSummary,
      addProjectFollowLog,
      closeProjectStageSwitch,
      reopenProjectStageSwitch,
      advanceProjectStage,
      isProjectPriceApproved,
      toggleProjectEvidence,
      updateProjectPocMeetings,
      updateProjectDeliveryPreReview,
      updateProjectReviewGate,
      toggleDeliveryKcp,
      promoteCustomersToIronTriangle,
      updateHubRow,
      advanceHubStage,
      syncContractToErp,
      addPmpRisk,
      togglePmpCheck,
      notifyPmpStakeholders,
      simulateWecomScreenshotTicket,
      dispatchMspTicket,
      toggleDeliveryCheck,
      toggleRenewalCheck,
      confirmRenewalWin,
      recordContractPayment,
      convertOpToLead,
      advanceRealtimeProgress,
      addChannel,
      updateChannel,
      handoverChannels,
      addChannelFollowUp,
      addCustomer,
      updateCustomer,
      deleteCustomers,
      addCustomerContact,
      toggleCustomerFollow,
      syncDecisionChainToCustomer,
      addCustomerAsset,
      updateCustomerAssetsOwner,
      addContractExecRecord,
      recordPurchasePayment,
      addPmpFollowLog,
      submitPmpReview,
      replyWecomTicket,
      create400Ticket,
      upsertWecomBinding,
      autoGenerateExpiringRenewals,
      addCustomKpiMetric,
      dispatchKpiEvaluations,
      calibrateKpiEvaluation,
      saveKpiTemplate,
      upsertSalesTarget,
      updateKaClientTarget,
      addArticle,
      updateArticle,
      deleteArticle,
      markArticleRead,
      addDailyReport,
      reviewDailyReport,
      markDailyReportRead,
      toggleDailyReportStatus,
      addGenericRecord,
      updateGenericRecord,
      deleteGenericRecords,
      updateTargetRatios,
    }),
    [
      state,
      visibleCustomers,
      visibleProjects,
      visibleDailyReports,
      visibleLeads,
      visibleAssets,
      visibleMspTickets,
      visibleSalesTargets,
      getVisibleHubRows,
      sidebarCollapsed,
      commandOpen,
      onboardingOpen,
      aiDrawerOpen,
      activeAiAgentId,
      aiPrefillPrompt,
      activeTaskModal,
      startTemplateModal,
      startWorkflowPreset,
      toasts,
      todoCount,
      unreadCount,
      remotePendingTodos,
      refreshWorkflowBadges,
      runtimeSettings,
      runtimeMenus,
      refreshRuntimeConfig,
      refreshEditionConfig,
      refreshRemoteWatermark,
      editionUserId,
      syncEditionConfig,
      isFeatureEnabled,
      switchEdition,
      toggleFeature,
      setUserActionOverride,
      toggleRoleMenuAccess,
      setRoleDataScope,
      getCurrentDisabledMenus,
      canViewRecord,
      getSalesFunnelMetrics,
      login,
      loginWithSSO,
      switchPersona,
      hasPermission,
      logout,
      toggleWatermark,
      setWatermarkEnabled,
      openStartWorkflow,
      pushToast,
      dismissToast,
      resetDemoData,
      handleTaskAction,
      forceCompleteWorkflow,
      batchApproveTasks,
      addSignTask,
      urgeTask,
      withdrawTask,
      forwardReadTask,
      markUnreadAsRead,
      startNewWorkflow,
      addDelegation,
      deleteDelegation,
      addLead,
      claimLead,
      commentLead,
      convertLeadToProject,
      addProject,
      updateProject,
      updateProjectStrategy,
      updateProjectCheckpoint,
      toggleProjectCoachCriteria,
      saveProjectWinAnalysis,
      updateProjectAnalysisEntry,
      syncProjectNextPlanToDailyReport,
      saveProjectClosingSummary,
      addProjectFollowLog,
      updateMethodologyConfig,
      applyMethodologyPreset,
      resetMethodologyConfig,
      openAiAssistant,
      clearAiPrefillPrompt,
      updateAiPlatformConfig,
      upsertAiAgent,
      deleteAiAgent,
      upsertAgentKnowledge,
      deleteAgentKnowledge,
      resetAiPlatformConfig,
      launchHrConversionWorkflow,
      requestCustomerClaim,
      handleCustomerClaim,
      handoverCustomers,
      closeProjectStageSwitch,
      reopenProjectStageSwitch,
      advanceProjectStage,
      isProjectPriceApproved,
      toggleProjectEvidence,
      updateProjectPocMeetings,
      updateProjectDeliveryPreReview,
      updateProjectReviewGate,
      toggleDeliveryKcp,
      promoteCustomersToIronTriangle,
      updateHubRow,
      advanceHubStage,
      syncContractToErp,
      addPmpRisk,
      togglePmpCheck,
      notifyPmpStakeholders,
      simulateWecomScreenshotTicket,
      dispatchMspTicket,
      toggleDeliveryCheck,
      toggleRenewalCheck,
      confirmRenewalWin,
      recordContractPayment,
      convertOpToLead,
      advanceRealtimeProgress,
      addChannel,
      updateChannel,
      handoverChannels,
      addChannelFollowUp,
      addCustomer,
      updateCustomer,
      deleteCustomers,
      addCustomerContact,
      toggleCustomerFollow,
      syncDecisionChainToCustomer,
      addCustomerAsset,
      updateCustomerAssetsOwner,
      addContractExecRecord,
      recordPurchasePayment,
      addPmpFollowLog,
      submitPmpReview,
      replyWecomTicket,
      create400Ticket,
      upsertWecomBinding,
      autoGenerateExpiringRenewals,
      addCustomKpiMetric,
      dispatchKpiEvaluations,
      calibrateKpiEvaluation,
      saveKpiTemplate,
      upsertSalesTarget,
      updateKaClientTarget,
      addArticle,
      updateArticle,
      deleteArticle,
      markArticleRead,
      addDailyReport,
      reviewDailyReport,
      markDailyReportRead,
      toggleDailyReportStatus,
      addGenericRecord,
      updateGenericRecord,
      deleteGenericRecords,
      updateTargetRatios,
    ]
  );

  return <OAStoreContext.Provider value={value}>{children}</OAStoreContext.Provider>;
};

export function useOAStore() {
  const ctx = useContext(OAStoreContext);
  if (!ctx) throw new Error('useOAStore must be used inside OAStoreProvider');
  return ctx;
}

export { WORKFLOW_TEMPLATES };
