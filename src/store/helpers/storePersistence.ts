import { BRAND_CONFIG } from '@/config/brand';
import {
  EDITION_PACKAGES,
  applyProductLineFeatureLocks,
  type FeatureKey,
} from '@/config/editions';
import { IS_ECP } from '@/config/productLine';
import { ACTIVE_PROJECT_STAGES } from '@/config/salesSevenSteps';
import { C631S_PRESET_CONFIG, cloneMethodologyConfig } from '@/config/salesMethodology';
import {
  INITIAL_AI_PLATFORM_CONFIG,
  cloneAiPlatformConfig,
  type AiPlatformConfig,
} from '@/config/aiAgents';
import {
  INITIAL_CUSTOMERS,
  INITIAL_DAILY_REPORTS,
  INITIAL_INFO_ARTICLES,
  INITIAL_PROJECTS,
} from '@/mock/businessData';
import { INITIAL_CHANNELS } from '@/mock/channelData';
import {
  INITIAL_CUSTOMER_ASSETS,
  INITIAL_KPI_TEMPLATES,
  INITIAL_MSP_TICKETS,
  INITIAL_SALES_TARGETS,
  INITIAL_USER_ACTION_OVERRIDES,
} from '@/mock/enhancedSeedData';
import { INITIAL_HUB_DATA, INITIAL_LEADS, INITIAL_LIVE_EVENTS } from '@/mock/hubSeedData';
import { MODULE_SCHEMAS } from '@/mock/schemas';
import { INITIAL_DELEGATIONS, INITIAL_WORKFLOW_TASKS } from '@/mock/workflows';
import { API_MODE, getAuthToken } from '@/services/http';
import { getNowDateTimeStr } from '@/utils/date';
import type {
  CustomerClaimRequest,
  CustomerTransferRecord,
  DataScopeMode,
  EditionStateConfig,
  GenericRow,
  HubRow,
  LiveActivityEvent,
  ProjectRecord,
  RolePersonaId,
  UserProfile,
  WecomGroupBinding,
} from '@/types/oa';
import type { PersistedState } from './storeTypes';

export const STORAGE_KEY = IS_ECP
  ? 'zhonganoa_ecp_refined_state_v13'
  : 'zhonganoa_refined_state_v13';
export const SCHEMA_VERSION = 13;
export const EMPTY_HUB_ROWS: HubRow[] = [];

export const INITIAL_CUSTOMER_CLAIMS: CustomerClaimRequest[] = [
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
    relationDesc:
      '已与客户东莞园区 IT 总监建立直接联系，对方近期计划启动产线隔离安全项目，原跟进已停滞超 30 天。',
    status: '待审批',
    createdAt: '2026-12-23 15:20',
  },
];

export const INITIAL_CUSTOMER_TRANSFERS: CustomerTransferRecord[] = [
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

export const INITIAL_WECOM_BINDINGS: WecomGroupBinding[] = [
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

export const DEFAULT_ROLE_DATA_SCOPES: Record<string, DataScopeMode> = Object.fromEntries(
  BRAND_CONFIG.demoPersonas.map((p) => [p.id, p.dataScope])
);

export const DEFAULT_ROLE_DENIED_MENUS: Record<string, string[]> = {
  admin: [],
  director: [],
  sales: ['consign', 'commerce'],
  sales_peer: ['consign', 'commerce'],
  presales: ['commerce', 'operation'],
  delivery: ['sales', 'commerce', 'operation'],
  aftersales: ['sales', 'commerce', 'operation', 'analysis'],
  finance: ['sales', 'consign'],
  operation: ['sales', 'commerce', 'consign', 'hr'],
  hr: ['basics', 'sales', 'commerce', 'consign', 'operation'],
};

export const DEFAULT_PERSONA = BRAND_CONFIG.demoPersonas[0];
export const PROJECT_STAGE_ORDER: ProjectRecord['stage'][] = [...ACTIVE_PROJECT_STAGES];

export function buildUserFromPersona(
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

export function buildInitialGenericData(): Record<string, GenericRow[]> {
  const map: Record<string, GenericRow[]> = {};
  for (const [key, schema] of Object.entries(MODULE_SCHEMAS)) {
    map[key] = schema.rows;
  }
  return map;
}

const LEGACY_COMPOSITE_LLM_MODEL = 'deepseek-chat / qwen-max';

export function normalizeAiPlatformLlm(cfg: AiPlatformConfig): AiPlatformConfig {
  const modelName = (cfg.llm?.modelName || '').trim();
  if (!modelName || modelName === LEGACY_COMPOSITE_LLM_MODEL) {
    return { ...cfg, llm: { ...cfg.llm, modelName: 'deepseek-chat' } };
  }
  return cfg;
}

export function getDefaultState(): PersistedState {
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

export function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const defaults = getDefaultState();
    if (API_MODE === 'remote' && (!getAuthToken() || parsed.user?.id === `u-${parsed.user?.personaId}`)) {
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
            features: applyProductLineFeatureLocks({
              ...(EDITION_PACKAGES[parsed.editionConfig.editionId]?.features ||
                defaults.editionConfig.features),
              ...(parsed.editionConfig.features || {}),
            }),
          }
        : defaults.editionConfig,
      userActionOverrides: parsed.userActionOverrides || defaults.userActionOverrides,
      roleDataScopes: {
        ...DEFAULT_ROLE_DATA_SCOPES,
        ...(parsed.roleDataScopes || {}),
      },
      roleDeniedMenus: {
        ...DEFAULT_ROLE_DENIED_MENUS,
        ...(parsed.roleDeniedMenus || {}),
      },
      channels: parsed.channels && parsed.channels.length ? parsed.channels : defaults.channels,
      leads: parsed.leads && parsed.leads.length ? parsed.leads : defaults.leads,
      mspTickets: parsed.mspTickets && parsed.mspTickets.length ? parsed.mspTickets : defaults.mspTickets,
      customerAssets: parsed.customerAssets && parsed.customerAssets.length ? parsed.customerAssets : defaults.customerAssets,
      salesTargets: parsed.salesTargets && parsed.salesTargets.length ? parsed.salesTargets : defaults.salesTargets,
      kpiTemplates: parsed.kpiTemplates && parsed.kpiTemplates.length ? parsed.kpiTemplates : defaults.kpiTemplates,
      liveEvents: parsed.liveEvents && parsed.liveEvents.length ? parsed.liveEvents : defaults.liveEvents,
      hubData: { ...defaults.hubData, ...(parsed.hubData || {}) },
      genericData: { ...defaults.genericData, ...(parsed.genericData || {}) },
      methodologyConfig: parsed.methodologyConfig || defaults.methodologyConfig,
      aiPlatformConfig: normalizeAiPlatformLlm(parsed.aiPlatformConfig || defaults.aiPlatformConfig),
      customerClaimRequests: parsed.customerClaimRequests || defaults.customerClaimRequests,
      customerTransfers: parsed.customerTransfers || defaults.customerTransfers,
    };
  } catch {
    return getDefaultState();
  }
}

export function prependLiveEvent(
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

export function sanitizeWorkflowTitle(title: string): string {
  return title.replace(/POC(?:\s+POC)+/gi, 'POC');
}

export function isSameEditionConfig(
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
