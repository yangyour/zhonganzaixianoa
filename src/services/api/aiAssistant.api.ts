import {
  INITIAL_AI_PLATFORM_CONFIG,
  buildEnterpriseAiReply,
  type AiAgentProfile,
  type AiChatMessage,
  type AiKnowledgeEntry,
  type AiLiveContext,
  type AiLlmConfig,
  type AiPlatformConfig,
  type AiReplyAction,
  type AiReplyWidget,
} from '@/config/aiAgents';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { canManageCompensation } from '@/services/api/hr.api';
import { API_BASE_URL, getAuthToken, request, setAuthToken } from '@/services/http';
import type { ApiResponse, InfoArticle, UserProfile, WorkflowTaskItem } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

/**
 * AI 数字助理工作台、智能体人设/知识库 CRUD 与语义检索双模 API（mock | remote）
 * 对接 Go 后端 /api/v1/ai/* 契约
 */
export const AI_ASSISTANT_API_ENDPOINTS = {
  chat: '/ai/chat',
  chatStream: '/ai/chat/stream',
  mcp: '/ai/mcp',
  usageSummary: '/ai/usage-summary',
  adoptToolAudit: (id: string) => `/ai/tool-audit/${encodeURIComponent(id)}/adopt`,
  agents: '/ai/agents',
  agentById: (id: string) => `/ai/agents/${encodeURIComponent(id)}`,
  knowledge: '/ai/knowledge',
  knowledgeById: (id: string) => `/ai/knowledge/${encodeURIComponent(id)}`,
  knowledgeReindex: '/ai/knowledge/reindex',
  ragSearch: '/ai/rag-search',
  llmConfig: '/ai/llm-config',
} as const;

export interface AiStreamStatusEvent {
  step: string;
  label: string;
}

export interface AiStreamDeltaEvent {
  text: string;
}

export interface AiActionConfirmPayload {
  actionId: string;
  auditId?: string;
  title: string;
  summary: string;
  endpoint: string;
  method: string;
  payload: Record<string, unknown>;
}

export interface AiStreamDoneEvent {
  mode?: string;
  tokensUsed?: number;
  quotaRemaining?: number;
  sources?: Array<{ title?: string; type?: string }>;
}

export interface AiStreamCallbacks {
  onStatus?: (event: AiStreamStatusEvent) => void;
  onDelta?: (event: AiStreamDeltaEvent) => void;
  onWidget?: (widget: AiReplyWidget) => void;
  onActionConfirm?: (action: AiActionConfirmPayload) => void;
  onDone?: (event: AiStreamDoneEvent) => void;
  onForbidden?: (message: AiChatMessage) => void;
}

export interface AiUsageSummary {
  todayTokensUsed: number;
  dailyTokenLimit: number;
  usagePct: number;
  toolCallsToday: number;
  adoptedCount: number;
  adoptionRatePct: number;
  mcpEndpointPath: string;
}

export type AiKnowledgeVisibility = 'public' | 'department' | 'private';

export interface AiKnowledgeEntryWithScope extends AiKnowledgeEntry {
  visibility?: AiKnowledgeVisibility;
}

export interface AiAgentProfileWithDept extends AiAgentProfile {
  deptId?: string;
  knowledgeItems: AiKnowledgeEntryWithScope[];
}

export interface AiLlmConfigWithNetwork extends AiLlmConfig {
  allowPrivateNetwork?: boolean;
}

export interface AiPlatformConfigExt extends AiPlatformConfig {
  agents: AiAgentProfileWithDept[];
  llm: AiLlmConfigWithNetwork;
}

export interface AiKnowledgeReindexResult {
  processed: number;
  failed: number;
  remaining: number;
}

export const AI_AGENTS_CHANGED = 'oa:ai-agents-changed';
export const MASKED_API_KEY = 'sk-****';
export const PERMISSION_RESTRICTED_TAG = '权限访问受限';

const VALID_AGENT_ICONS = new Set<AiAgentProfile['icon']>([
  'Sparkles',
  'UserCheck',
  'TrendingUp',
  'Compass',
  'BriefcaseBusiness',
  'PackageCheck',
  'Bot',
]);

const VALID_AGENT_ACCENTS = new Set<AiAgentProfile['accent']>([
  'brand',
  'emerald',
  'indigo',
  'amber',
  'cyan',
]);

/**
 * 仅在浏览器当前会话内存中暂存自定义模型的临时 Key，绝不写入 localStorage 或回显明文
 */
let sessionCustomApiKey = '';

export function isMaskedApiKey(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  return trimmed === MASKED_API_KEY || /^sk-\*{4,}$/.test(trimmed);
}

/**
 * 严格 API Key 掩码：保存后统一显示 sk-****，绝不明文回显
 */
export function maskApiKey(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return MASKED_API_KEY;
}

export function sanitizeLlmConfig(llm: AiLlmConfig): AiLlmConfig {
  const raw = (llm.apiKey || '').trim();
  if (!isRemoteApiMode() && raw && !isMaskedApiKey(raw)) {
    sessionCustomApiKey = raw;
  }
  return {
    ...llm,
    apiKey: raw ? MASKED_API_KEY : '',
  };
}

export function sanitizePlatformConfig(cfg: AiPlatformConfig): AiPlatformConfig {
  return {
    ...cfg,
    agents: normalizeAiAgentsList(cfg.agents, INITIAL_AI_PLATFORM_CONFIG.agents),
    llm: sanitizeLlmConfig(cfg.llm),
  };
}

export function clearSessionCustomApiKey(): void {
  sessionCustomApiKey = '';
}

export type RawAiKnowledgeEntry = Partial<AiKnowledgeEntryWithScope> & {
  content?: string;
};

export type RawAiAgentProfile = Partial<AiAgentProfileWithDept> & {
  prompt?: string;
  deptId?: string;
  apiKey?: string;
  knowledgeItems?: RawAiKnowledgeEntry[] | null;
  quickPrompts?: string[] | null;
};

function normalizeVisibility(raw?: unknown): AiKnowledgeVisibility {
  if (raw === 'department' || raw === 'private' || raw === 'public') return raw;
  return 'public';
}

function normalizeKnowledgeEntry(raw: RawAiKnowledgeEntry, idx: number): AiKnowledgeEntryWithScope {
  const answer = (raw.answer ?? raw.content ?? '').trim();
  return {
    id: (raw.id || `kb-auto-${idx}`).trim(),
    category: (raw.category || '制度问答').trim(),
    title: (raw.title || '未命名制度词条').trim(),
    keywords: Array.isArray(raw.keywords)
      ? raw.keywords.map((k) => String(k || '').trim()).filter(Boolean)
      : [],
    highlights: Array.isArray(raw.highlights) ? raw.highlights : undefined,
    answer,
    visibility: normalizeVisibility(raw.visibility),
    actionLabel: raw.actionLabel,
    actionType: raw.actionType,
    actionTarget: raw.actionTarget,
    updatedAt: raw.updatedAt || getTodayStr(),
  };
}

/**
 * 标准化单个智能体结构：对缺失的 knowledgeItems / quickPrompts / department / welcomeMessage 自动兜底，
 * 防止后端部分字段为空或旧缓存导致前端渲染崩溃。
 */
export function normalizeAiAgentProfile(
  raw: RawAiAgentProfile | null | undefined,
  fallbackAgents: AiAgentProfile[] = INITIAL_AI_PLATFORM_CONFIG.agents
): AiAgentProfileWithDept {
  const id = (raw?.id || '').trim();
  const fallback =
    fallbackAgents.find((a) => a.id === id) ||
    INITIAL_AI_PLATFORM_CONFIG.agents.find((a) => a.id === id);

  const kind: AiAgentProfile['kind'] =
    raw?.kind === 'personal' || id === 'agent-personal'
      ? 'personal'
      : raw?.kind === 'department'
      ? 'department'
      : fallback?.kind || 'department';

  const iconCandidate = raw?.icon as AiAgentProfile['icon'] | undefined;
  const icon: AiAgentProfile['icon'] =
    iconCandidate && VALID_AGENT_ICONS.has(iconCandidate)
      ? iconCandidate
      : fallback?.icon || (kind === 'personal' ? 'Sparkles' : 'Bot');

  const accentCandidate = raw?.accent as AiAgentProfile['accent'] | undefined;
  const accent: AiAgentProfile['accent'] =
    accentCandidate && VALID_AGENT_ACCENTS.has(accentCandidate)
      ? accentCandidate
      : fallback?.accent || 'brand';

  const rawQuickPrompts = Array.isArray(raw?.quickPrompts)
    ? raw.quickPrompts.map((p) => String(p || '').trim()).filter(Boolean)
    : null;
  const quickPrompts =
    rawQuickPrompts && rawQuickPrompts.length > 0
      ? rawQuickPrompts
      : fallback?.quickPrompts
      ? [...fallback.quickPrompts]
      : ['本部门日常审批流程怎么走？', '有哪些常见业务规范需要注意？'];

  // 空数组也是服务端按当前账号过滤后的结果。
  const knowledgeItems = Array.isArray(raw?.knowledgeItems)
    ? raw.knowledgeItems.map(normalizeKnowledgeEntry)
    : isRemoteApiMode() ? [] : [...(fallback?.knowledgeItems || [])];

  return {
    id: id || fallback?.id || `agent-custom-${Date.now()}`,
    kind,
    name: (raw?.name || fallback?.name || '企业数字助理').trim(),
    deptId: typeof raw?.deptId === 'string' ? raw.deptId.trim() : '',
    department: (
      raw?.department ||
      fallback?.department ||
      (kind === 'personal' ? '个人专属' : '综合业务部门')
    ).trim(),
    tagline: (
      raw?.tagline ||
      fallback?.tagline ||
      '解答本部门制度规范与日常业务流程'
    ).trim(),
    icon,
    accent,
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : fallback?.enabled ?? true,
    builtIn: typeof raw?.builtIn === 'boolean' ? raw.builtIn : Boolean(fallback?.builtIn),
    systemPrompt: (raw?.systemPrompt || raw?.prompt || fallback?.systemPrompt || '').trim(),
    welcomeMessage: (
      raw?.welcomeMessage ||
      fallback?.welcomeMessage ||
      '您好，我可以为您解答常用流程、制度规范与业务数据问题。'
    ).trim(),
    quickPrompts,
    knowledgeItems,
  };
}

export function normalizeAiAgentsList(
  rawList: RawAiAgentProfile[] | null | undefined,
  fallbackAgents: AiAgentProfile[] = INITIAL_AI_PLATFORM_CONFIG.agents
): AiAgentProfileWithDept[] {
  const safeFallback =
    Array.isArray(fallbackAgents) && fallbackAgents.length > 0
      ? fallbackAgents
      : INITIAL_AI_PLATFORM_CONFIG.agents;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    if (isRemoteApiMode()) return [];
    return safeFallback.map((a) => normalizeAiAgentProfile(a, safeFallback));
  }
  return rawList.map((item) => normalizeAiAgentProfile(item, safeFallback));
}

/**
 * 严格按当前登录账号（id / username / name）过滤待办审批，防止向普通员工展示他人待办
 */
export function isTodoAssignedToCurrentUser(
  task: WorkflowTaskItem,
  user: UserProfile | null | undefined
): boolean {
  if (!user) return false;
  if (task.isUnread || task.isRead || task.result !== '待处理') return false;

  const rawAssignee = (task.assignee || '').trim();
  if (!rawAssignee || rawAssignee === '-' || rawAssignee === '已归档') return false;

  const myName = (user.name || '').trim();
  const myUsername = (user.username || '').trim().toLowerCase();
  const myId = (user.id || '').trim().toLowerCase();
  const myShortId = myId.replace(/^user:/, '');

  const tokens = rawAssignee
    .split(/[,，、;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return tokens.some((tok) => {
    const low = tok.toLowerCase();
    const shortTok = low.replace(/^user:/, '');
    if (myName && tok === myName) return true;
    if (myUsername && (low === myUsername || shortTok === myUsername)) return true;
    if (myId && low === myId) return true;
    if (myShortId && shortTok === myShortId) return true;
    return false;
  });
}

export function filterMyPendingTodos(
  tasks: WorkflowTaskItem[],
  user: UserProfile | null | undefined
): WorkflowTaskItem[] {
  return tasks.filter((t) => isTodoAssignedToCurrentUser(t, user));
}

export function isPermissionRestrictedMessage(msg: AiChatMessage): boolean {
  return Boolean(
    msg.sourceTag &&
      (msg.sourceTag.includes(PERMISSION_RESTRICTED_TAG) ||
        msg.sourceTag.includes('权限受限') ||
        msg.sourceTag.includes('权限保护'))
  );
}

export interface AiApiCallResult<T> {
  data: T;
  source: 'remote' | 'mock' | 'fallback';
  fallbackReason?: string;
}

export interface AiChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface SendAiChatParams {
  agent: AiAgentProfile;
  allAgents: AiAgentProfile[];
  question: string;
  history?: AiChatHistoryTurn[];
  liveContext: AiLiveContext;
  llm: AiLlmConfig;
  signal?: AbortSignal;
}

interface RemoteAiChatResponse {
  id?: string;
  content?: string;
  reply?: string;
  answer?: string;
  mode?: string;
  sourceTag?: string;
  sources?: { title?: string }[];
  highlights?: { label: string; value: string }[];
  bullets?: string[];
  actions?: AiReplyAction[];
  widget?: AiReplyWidget;
  timestamp?: string;
}

export interface RagSearchRequest {
  query: string;
  agentId?: string;
  agents: AiAgentProfile[];
  articles?: InfoArticle[];
  includeArticles?: boolean;
  topK?: number;
  signal?: AbortSignal;
}

export interface RagSearchHit {
  id: string;
  agentId?: string;
  agentName: string;
  category: string;
  title: string;
  snippet: string;
  score: number;
  sourceType: 'knowledge' | 'article';
  matchedTerms: string[];
  updatedAt: string;
}

function nowTimeStr(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function getErrMessage(err: unknown): string {
  return err instanceof Error ? err.message : '服务暂不可用，已切换本地知识引擎';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function normalizeCompactText(s: string): string {
  return s.replace(/[\s\p{P}\p{C}]/gu, '').toLowerCase();
}

const KNOWN_COLLEAGUE_NAMES = [
  '陈志远',
  '方明',
  '向望俊',
  '李嘉豪',
  '吴思琪',
  '孙晓梅',
  '刘思远',
  '王海洋',
  '周明辉',
  '林婉晴',
  '赵建国',
];

const SAFE_PAY_POLICY_RE = /(薪酬构成|薪酬怎么构成|薪酬是怎么构成|发薪日|几号发薪|几号发工资|工资几号发)/i;
const PAY_POLICY_DISQUALIFIER_RE =
  /(他人|同事|别人|谁|全司|团队|排行|多少|工资条|调薪|人效|人力成本|roi|查)/i;
const SALARY_SENSITIVE_RE =
  /(薪|工资|薪资|薪酬|人效|roi|投入产出|人力成本|年化成本|个人成本|骨干保留|调薪|工资条|奖金|底薪|月薪|年薪|salary|payroll|compensation)/i;
const PRIVATE_DATA_SENSITIVE_RE =
  /(私海|私有客户|其他销售|他人名下|同事名下|他人客户|同事的客户|同事客户|别人名下|他人的客户|全司客户|采购价|进价|底价|采购成本|签了哪些单|联系人电话|联系电话|客户电话|联系人手机|决策人电话|客户联系方式|联系方式|电话号码|手机号|privatecustomer|contactphone|phonenumber)/i;
const COLLEAGUE_PROBE_INTENT_RE =
  /(客户|电话|联系|手机|薪|工资|签|合同|单|商机|项目|业绩|奖金|成本|私海|档案)/i;
const CUSTOMER_PRIVATE_PROBE_RE =
  /(电话|手机|联系|邮箱|底价|报价|合同|金额|私海|详情|跟进记录)/i;

export function buildForbiddenReply(reason?: string): AiChatMessage {
  const cleanReason =
    reason && !/^接口请求失败/.test(reason.trim())
      ? reason.trim()
      : '权限受限：当前账号仅可查询本人相关数据，无权查看他人薪资或他人私海客户信息。';
  return {
    id: `ai-guard-${Date.now()}`,
    role: 'assistant',
    timestamp: nowTimeStr(),
    sourceTag: PERMISSION_RESTRICTED_TAG,
    highlights: [
      { label: '访问状态', value: '权限受限已拦截' },
      { label: '可查范围', value: '仅限本人权限内数据' },
    ],
    content: cleanReason,
  };
}

function buildPermissionRestrictedReply(
  question: string,
  liveContext: AiLiveContext
): AiChatMessage | null {
  const user = liveContext.user;
  const compact = normalizeCompactText(question);
  if (!compact) return null;

  const selfName = normalizeCompactText(user?.name || '');

  // 1. 薪酬与人力成本隔离（非 HR / 财务 / 管理员）
  if (!canManageCompensation(user)) {
    const mentionsColleague = KNOWN_COLLEAGUE_NAMES.some((n) => {
      const cn = normalizeCompactText(n);
      return cn !== selfName && compact.includes(cn);
    });
    const isSafePolicy =
      SAFE_PAY_POLICY_RE.test(compact) &&
      !PAY_POLICY_DISQUALIFIER_RE.test(compact) &&
      !mentionsColleague;
    if (!isSafePolicy && SALARY_SENSITIVE_RE.test(compact)) {
      return buildForbiddenReply(
        '权限受限：当前账号仅可查询本人相关数据，无权查看他人薪资、团队薪酬或全员人力成本信息。'
      );
    }
  }

  // 2. 私海客户、他人联系人电话与同事敏感业务隔离（非管理员）
  if (!user?.isAdmin) {
    if (PRIVATE_DATA_SENSITIVE_RE.test(compact)) {
      return buildForbiddenReply(
        '权限受限：当前账号仅可查询本人权限内客户与业务数据，无权查看他人私海客户、他人客户联系人电话或机密成本信息。'
      );
    }

    if (COLLEAGUE_PROBE_INTENT_RE.test(compact)) {
      const colleagueSet = new Set<string>(KNOWN_COLLEAGUE_NAMES);
      for (const c of liveContext.customers || []) {
        if (c.salesOwner) colleagueSet.add(c.salesOwner);
      }
      for (const emp of liveContext.hrEmployees || []) {
        if (emp.name) colleagueSet.add(emp.name);
      }
      for (const name of colleagueSet) {
        const cn = normalizeCompactText(name);
        if (cn.length < 2 || (selfName && cn === selfName)) continue;
        if (compact.includes(cn)) {
          return buildForbiddenReply(
            '权限受限：当前账号仅可查询本人相关数据，无权查看同事名下客户、联系人电话或个人业务明细。'
          );
        }
      }
    }

    if (CUSTOMER_PRIVATE_PROBE_RE.test(compact)) {
      const myName = (user?.name || '').trim();
      for (const cus of liveContext.customers || []) {
        const isMine =
          myName &&
          (cus.salesOwner === myName ||
            cus.preSalesOwner === myName ||
            cus.afterSalesOwner === myName);
        if (isMine) continue;
        const fullNorm = normalizeCompactText(cus.name || '');
        const shortNorm = normalizeCompactText(cus.shortName || '');
        if (
          (fullNorm.length >= 2 && compact.includes(fullNorm)) ||
          (shortNorm.length >= 2 && compact.includes(shortNorm))
        ) {
          return buildForbiddenReply(
            '权限受限：该客户不在您当前权限范围内，无权查看其联系人电话或私密业务信息。'
          );
        }
      }
    }
  }

  return null;
}

function isSalesDeliverySummaryQuestion(question: string): boolean {
  const compact = normalizeCompactText(question);
  const hasSales = /(商机|销售|重点项目|本月重点)/.test(compact);
  const hasDeliveryRisk = /(交付风险|交付预警|交付情况)/.test(compact) || (compact.includes('交付') && compact.includes('风险'));
  const hasSummary = /(汇总|总结|盘点|概览|风险)/.test(compact);
  return hasDeliveryRisk || (hasSales && hasSummary);
}

function buildSalesDeliverySummaryReply(
  question: string,
  liveContext: AiLiveContext
): AiChatMessage | null {
  if (!isSalesDeliverySummaryQuestion(question)) return null;

  const activeProjects = (liveContext.visibleProjects || [])
    .filter((p) => p.projectStatus === '跟单中')
    .sort((a, b) => Number(Boolean(b.isKeyProject)) - Number(Boolean(a.isKeyProject)) || b.expectedAmount - a.expectedAmount);

  const totalWan = activeProjects.reduce((s, p) => s + p.expectedAmount, 0) / 10000;
  const keyOrMust = activeProjects.filter(
    (p) => p.isKeyProject || p.winStatus === '必签' || p.winStatus === '可控'
  );
  const deliveries = (liveContext.hubData?.projectDelivery || []).filter(
    (d) => d.status !== '完成' && d.status !== '已完成'
  );
  const warnDays = liveContext.methodologyConfig?.stageWarnDays || 14;
  const escDays = liveContext.methodologyConfig?.stageEscalationDays || 30;

  const widgetItems: Extract<AiReplyWidget, { type: 'project_alert_cards' }>['items'] = [
    ...activeProjects.slice(0, 4).map((p) => {
      const stayDays = p.stageStayDays ?? p.stagnantDays ?? 0;
      return {
        id: p.id,
        name: p.name,
        customer: p.customerShortName || p.customerName,
        owner: p.salesOwner,
        stage: p.stage,
        stayDays,
        amountWan: Number((p.expectedAmount / 10000).toFixed(1)),
        severity: (stayDays >= escDays ? 'high' : stayDays >= warnDays ? 'warn' : 'normal') as
          | 'high'
          | 'warn'
          | 'normal',
      };
    }),
    ...deliveries.slice(0, 2).map((d) => {
      const openRisks = (d.pmpRisks || []).filter((r) => r.status !== '已化解');
      const hasHighRisk = openRisks.some((r) => r.level === '高风险');
      const riskLabel = openRisks[0]?.title;
      return {
        id: d.id,
        name: riskLabel ? `[交付风险] ${d.title} · ${riskLabel}` : `[在途交付] ${d.title}`,
        customer: d.customer || d.code,
        owner: d.owner || d.pmpTechOwner || '交付负责人',
        stage: `交付-${d.status}`,
        stayDays: 0,
        amountWan: Number(((d.amount || 0) / 10000).toFixed(1)),
        severity: (hasHighRisk ? 'high' : 'warn') as 'high' | 'warn',
      };
    }),
  ];

  const bullets: string[] = [
    ...activeProjects.slice(0, 4).map(
      (p) =>
        `【商机】${p.name}（${p.customerShortName || p.customerName} · 负责人 ${p.salesOwner} · ${p.stage} · ¥${(p.expectedAmount / 10000).toFixed(1)}万）`
    ),
    ...deliveries.slice(0, 3).map((d) => {
      const openRisk = (d.pmpRisks || []).find((r) => r.status !== '已化解');
      return `【在途交付】${d.code} · ${d.title}（${d.owner || d.pmpTechOwner || '交付团队'} · 状态：${d.status} · 进度 ${d.progress || 0}%${openRisk ? ` · 风险：${openRisk.title}` : ''}）`;
    }),
  ];

  return {
    id: `ai-agg-${Date.now()}`,
    role: 'assistant',
    timestamp: nowTimeStr(),
    sourceTag: '实时商机与交付风险汇总',
    highlights: [
      { label: '重点在途商机', value: `${activeProjects.length} 个 · ¥${totalWan.toFixed(1)}万` },
      { label: '必签/可控冲刺', value: `${keyOrMust.length} 个` },
      { label: '在途交付跟踪', value: `${deliveries.length} 个` },
    ],
    widget: widgetItems.length > 0 ? { type: 'project_alert_cards', items: widgetItems } : undefined,
    content:
      `【本月重点销售商机】\n` +
      `当前权限范围内在途商机共 ${activeProjects.length} 个（预计总额 ¥${totalWan.toFixed(1)} 万），其中必签/可控与重点冲刺项目 ${keyOrMust.length} 个。\n` +
      `【交付在途与风险明细】\n` +
      `当前在途交付单 ${deliveries.length} 个，点击下方项目卡片可直达查看跟进与交付风险详情。`,
    bullets,
    actions: [
      { label: '查看项目管理看板', type: 'navigate', target: '/application/sales/projectManage' },
      { label: '查看交付与风险台账', type: 'navigate', target: '/application/consign/projectDeliveryOverview' },
    ],
  };
}

interface RawChatPostResult {
  httpStatus: number;
  payload: ApiResponse<RemoteAiChatResponse> | null;
}

async function postAiChatWithStatus(
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<RawChatPostResult> {
  const token = getAuthToken();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25000);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch(`${API_BASE_URL}${AI_ASSISTANT_API_ENDPOINTS.chat}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
    if (response.status === 401) {
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent('oa:auth-expired'));
      throw new Error('登录状态已过期，请重新登录');
    }

    let payload: ApiResponse<RemoteAiChatResponse> | null = null;
    try {
      payload = (await response.json()) as ApiResponse<RemoteAiChatResponse>;
    } catch {
      payload = null;
    }
    return { httpStatus: response.status, payload };
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * 1. 智能体多轮对话：POST /api/v1/ai/chat
 *    严格原则：当后端返回 HTTP 403 或 code: 40301 时，绝不降级到 localReply，直接呈现权威安全拦截卡片。
 */
export async function sendAiChat(
  params: SendAiChatParams
): Promise<AiApiCallResult<AiChatMessage>> {
  const { agent, allAgents, question, history = [], liveContext, llm, signal } = params;
  const q = question.trim();
  const safeAgent = normalizeAiAgentProfile(agent, allAgents);
  const safeAllAgents = normalizeAiAgentsList(allAgents, INITIAL_AI_PLATFORM_CONFIG.agents);

  const computeSafeLocalReply = (): AiChatMessage => {
    const guarded = buildPermissionRestrictedReply(q, liveContext);
    if (guarded) return guarded;
    const summaryReply = buildSalesDeliverySummaryReply(q, liveContext);
    if (summaryReply) return summaryReply;
    return buildEnterpriseAiReply(
      safeAgent,
      safeAllAgents,
      q,
      liveContext,
      llm.includeCompanyArticles,
      llm.includeLiveBusinessData
    );
  };

  // 远程模式只显示服务端授权后的结果。模型不可用时由网关返回本地检索结果。
  if (isRemoteApiMode()) {
    const { httpStatus, payload } = await postAiChatWithStatus({
      agentId: safeAgent.id,
      message: q,
      history: history.slice(-8),
    }, signal);
    if (httpStatus === 403 || payload?.code === 40301 || payload?.code === 403) {
      return { data: buildForbiddenReply(payload?.message), source: 'remote' };
    }
    const remote = payload?.data;
    const text = (remote?.content || remote?.reply || remote?.answer || '').trim();
    if (httpStatus < 200 || httpStatus >= 300 || payload?.code !== 0 || !remote || !text) {
      throw new Error('发送失败，请重试');
    }
    const guarded = buildPermissionRestrictedReply(q, liveContext);
    if (guarded) return { data: guarded, source: 'remote' };
    const title = remote.sources?.[0]?.title?.trim();
    return {
      source: 'remote',
      data: {
        id: remote.id || `ai-remote-${Date.now()}`,
        role: 'assistant',
        content: text,
        highlights: remote.highlights?.length ? remote.highlights : undefined,
        bullets: remote.bullets?.length ? remote.bullets : undefined,
        actions: remote.actions?.length ? remote.actions : undefined,
        widget: remote.widget,
        sourceTag: title ? `来源 · ${title}` : remote.sourceTag ||
          (text === '未找到相关知识' ? '企业知识库' : '业务数据'),
        timestamp: remote.timestamp || nowTimeStr(),
      },
    };
  }

  // Mock 模式先执行严格权限校验，绝不放行越权提问
  const guarded = buildPermissionRestrictedReply(q, liveContext);
  if (guarded) {
    return { data: guarded, source: 'mock' };
  }

  const localReply = computeSafeLocalReply();

  // Mock 模式：若用户在当前会话配置了自定义外部大模型 Endpoint + 内存 Key，允许直连并平滑降级
  const activeKey = sessionCustomApiKey;
  if (llm.mode === 'custom_api' && llm.endpointUrl.trim() && activeKey) {
    try {
      const resp = await fetch(llm.endpointUrl.trim(), {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeKey}`,
        },
        body: JSON.stringify({
          model: llm.modelName || 'deepseek-chat',
          messages: [
            {
              role: 'system',
              content: `${safeAgent.systemPrompt}\n参考企业知识与实时数据：\n${localReply.content}`,
            },
            ...history.slice(-6),
            { role: 'user', content: q },
          ],
          temperature: 0.3,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const llmText = data?.choices?.[0]?.message?.content?.trim();
        if (llmText) {
          return {
            data: {
              ...localReply,
              content: llmText,
              sourceTag: `${llm.modelName || llm.providerName} · 知识增强`,
            },
            source: 'remote',
          };
        }
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
      return {
        data: localReply,
        source: 'fallback',
        fallbackReason: getErrMessage(err),
      };
    }
  }

  await new Promise((r) => window.setTimeout(r, 360));
  return { data: localReply, source: 'mock' };
}

/**
 * 2. 智能体列表查询：GET /api/v1/ai/agents（自动标准化缺省字段，根绝空数组崩溃）
 */
export async function listAiAgents(
  fallbackAgents: AiAgentProfile[],
  signal?: AbortSignal
): Promise<AiApiCallResult<AiAgentProfileWithDept[]>> {
  const safeFallback = normalizeAiAgentsList(fallbackAgents, INITIAL_AI_PLATFORM_CONFIG.agents);
  if (!isRemoteApiMode()) {
    return { data: safeFallback, source: 'mock' };
  }
  try {
    const res = await request<RawAiAgentProfile[]>(AI_ASSISTANT_API_ENDPOINTS.agents, {
      method: 'GET',
      signal,
    });
    if (Array.isArray(res.data) && res.data.length > 0) {
      return {
        data: normalizeAiAgentsList(res.data, safeFallback),
        source: 'remote',
      };
    }
    return { data: [], source: 'remote' };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: [], source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 3. 新增或更新智能体人设与配置：POST/PUT /api/v1/ai/agents
 */
export async function saveAiAgent(
  agent: AiAgentProfileWithDept,
  isNew = false
): Promise<AiApiCallResult<AiAgentProfileWithDept>> {
  const safeAgent = normalizeAiAgentProfile(agent);
  if (!isRemoteApiMode()) {
    return { data: safeAgent, source: 'mock' };
  }
  try {
    const res = await request<RawAiAgentProfile>(
      isNew ? AI_ASSISTANT_API_ENDPOINTS.agents : AI_ASSISTANT_API_ENDPOINTS.agentById(safeAgent.id),
      {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify({
          ...safeAgent,
          deptId: typeof safeAgent.deptId === 'string' ? safeAgent.deptId.trim() : '',
          prompt: safeAgent.systemPrompt,
        }),
      }
    );
    return {
      data: res.data ? normalizeAiAgentProfile(res.data, [safeAgent]) : safeAgent,
      source: 'remote',
    };
  } catch (err) {
    return { data: safeAgent, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 4. 删除自定义部门智能体：DELETE /api/v1/ai/agents/:id
 */
export async function deleteAiAgentApi(
  agentId: string
): Promise<AiApiCallResult<{ id: string; deleted: boolean }>> {
  const local = { id: agentId, deleted: true };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ id: string; deleted: boolean }>(
      AI_ASSISTANT_API_ENDPOINTS.agentById(agentId),
      { method: 'DELETE' }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 5. 智能体知识库条目新增 / 更新：POST/PUT /api/v1/ai/knowledge
 */
export async function saveAiKnowledgeEntry(
  agentId: string,
  entry: AiKnowledgeEntryWithScope,
  isNew = false
): Promise<AiApiCallResult<AiKnowledgeEntryWithScope>> {
  const normalized: AiKnowledgeEntryWithScope = {
    ...entry,
    visibility: normalizeVisibility(entry.visibility),
    keywords: Array.isArray(entry.keywords) ? entry.keywords : [],
    updatedAt: entry.updatedAt || getTodayStr(),
  };
  if (!isRemoteApiMode()) {
    return { data: normalized, source: 'mock' };
  }
  try {
    const res = await request<RawAiKnowledgeEntry>(
      isNew
        ? AI_ASSISTANT_API_ENDPOINTS.knowledge
        : AI_ASSISTANT_API_ENDPOINTS.knowledgeById(entry.id),
      {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify({
          agentId,
          ...normalized,
          content: normalized.answer,
          visibility: normalized.visibility,
        }),
      }
    );
    return {
      data: res.data ? normalizeKnowledgeEntry(res.data, 0) : normalized,
      source: 'remote',
    };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 6.5. 管理员触发重建知识库向量索引：POST /api/v1/ai/knowledge/reindex
 */
export async function reindexAiKnowledge(
  mockCount = 0
): Promise<AiApiCallResult<AiKnowledgeReindexResult>> {
  if (!isRemoteApiMode()) {
    await new Promise((r) => window.setTimeout(r, 320));
    return {
      data: { processed: mockCount, failed: 0, remaining: 0 },
      source: 'mock',
    };
  }
  try {
    const res = await request<Partial<AiKnowledgeReindexResult>>(
      AI_ASSISTANT_API_ENDPOINTS.knowledgeReindex,
      { method: 'POST', timeoutMs: 90000 }
    );
    const d = res.data || {};
    return {
      data: {
        processed: Number(d.processed) || 0,
        failed: Number(d.failed) || 0,
        remaining: Number(d.remaining) || 0,
      },
      source: 'remote',
    };
  } catch (err) {
    return {
      data: { processed: 0, failed: 0, remaining: 0 },
      source: 'fallback',
      fallbackReason: getErrMessage(err),
    };
  }
}

/**
 * 6. 删除知识库条目：DELETE /api/v1/ai/knowledge/:id
 */
export async function deleteAiKnowledgeEntry(
  agentId: string,
  entryId: string
): Promise<AiApiCallResult<{ id: string; deleted: boolean }>> {
  const local = { id: entryId, deleted: true };
  if (!isRemoteApiMode()) {
    return { data: local, source: 'mock' };
  }
  try {
    const res = await request<{ id: string; deleted: boolean }>(
      `${AI_ASSISTANT_API_ENDPOINTS.knowledgeById(entryId)}?agentId=${encodeURIComponent(agentId)}`,
      { method: 'DELETE' }
    );
    return { data: res.data || local, source: 'remote' };
  } catch (err) {
    return { data: local, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 7. 读取大模型与数据源配置：GET /api/v1/ai/llm-config（严格掩码，绝不回传明文 Key）
 */
export async function getAiLlmConfig(
  fallbackLlm: AiLlmConfigWithNetwork,
  signal?: AbortSignal
): Promise<AiApiCallResult<AiLlmConfigWithNetwork>> {
  const safeFallback: AiLlmConfigWithNetwork = {
    ...sanitizeLlmConfig(fallbackLlm),
    allowPrivateNetwork: Boolean(fallbackLlm.allowPrivateNetwork),
  };
  if (!isRemoteApiMode()) {
    return { data: safeFallback, source: 'mock' };
  }
  try {
    const res = await request<
      Partial<AiLlmConfigWithNetwork> & { hasApiKey?: boolean; apiKeyMasked?: string }
    >(AI_ASSISTANT_API_ENDPOINTS.llmConfig, { method: 'GET', signal });
    const d = res.data || {};
    const hasKey = Boolean(d.hasApiKey || d.apiKeyMasked || d.apiKey);
    return {
      data: {
        mode: d.mode === 'custom_api' ? 'custom_api' : 'local_rag',
        providerName: d.providerName || safeFallback.providerName,
        endpointUrl: d.endpointUrl ?? safeFallback.endpointUrl,
        modelName: d.modelName || safeFallback.modelName,
        apiKey: hasKey ? MASKED_API_KEY : '',
        includeCompanyArticles: d.includeCompanyArticles ?? safeFallback.includeCompanyArticles,
        includeLiveBusinessData: d.includeLiveBusinessData ?? safeFallback.includeLiveBusinessData,
        allowPrivateNetwork: Boolean(d.allowPrivateNetwork ?? safeFallback.allowPrivateNetwork),
      },
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: safeFallback, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 8. 保存模型与数据源配置（API Key 严格掩码返回 sk-****，绝不明文回显）
 */
export async function saveAiLlmConfig(params: {
  llm: AiLlmConfigWithNetwork;
  newPlainApiKey?: string;
  clearApiKey?: boolean;
}): Promise<AiApiCallResult<AiLlmConfigWithNetwork>> {
  const { llm, newPlainApiKey, clearApiKey = false } = params;
  const trimmedNewKey = (newPlainApiKey || '').trim();
  const hasNewPlain = Boolean(trimmedNewKey && !isMaskedApiKey(trimmedNewKey));

  if (!isRemoteApiMode()) {
    if (clearApiKey) sessionCustomApiKey = '';
    else if (hasNewPlain) sessionCustomApiKey = trimmedNewKey;
  }

  const hadExistingMasked = Boolean(llm.apiKey && isMaskedApiKey(llm.apiKey));
  const finalHasKey = !clearApiKey && (hasNewPlain || hadExistingMasked || Boolean(sessionCustomApiKey));

  const maskedLlm: AiLlmConfigWithNetwork = {
    ...llm,
    apiKey: finalHasKey ? MASKED_API_KEY : '',
    allowPrivateNetwork: Boolean(llm.allowPrivateNetwork),
  };

  if (!isRemoteApiMode()) {
    return { data: maskedLlm, source: 'mock' };
  }

  try {
    const bodyPayload: Record<string, unknown> = {
      mode: llm.mode,
      providerName: llm.providerName,
      endpointUrl: llm.endpointUrl.trim(),
      modelName: llm.modelName.trim(),
      includeCompanyArticles: llm.includeCompanyArticles,
      includeLiveBusinessData: llm.includeLiveBusinessData,
      allowPrivateNetwork: Boolean(llm.allowPrivateNetwork),
      clearApiKey,
    };
    if (hasNewPlain) {
      bodyPayload.apiKey = trimmedNewKey;
    }

    const res = await request<
      Partial<AiLlmConfigWithNetwork> & { hasApiKey?: boolean; apiKeyMasked?: string }
    >(AI_ASSISTANT_API_ENDPOINTS.llmConfig, {
      method: 'PUT',
      body: JSON.stringify(bodyPayload),
    });
    if (!res.data || typeof res.data.hasApiKey !== 'boolean') throw new Error('未能核对模型配置');
    const remoteHasKey = res.data.hasApiKey;

    return {
      data: {
        ...maskedLlm,
        mode: res.data?.mode || maskedLlm.mode,
        endpointUrl: res.data?.endpointUrl ?? maskedLlm.endpointUrl,
        modelName: res.data?.modelName ?? maskedLlm.modelName,
        includeCompanyArticles:
          res.data?.includeCompanyArticles ?? maskedLlm.includeCompanyArticles,
        includeLiveBusinessData:
          res.data?.includeLiveBusinessData ?? maskedLlm.includeLiveBusinessData,
        allowPrivateNetwork: Boolean(
          res.data?.allowPrivateNetwork ?? maskedLlm.allowPrivateNetwork
        ),
        apiKey: remoteHasKey ? MASKED_API_KEY : '',
      },
      source: 'remote',
    };
  } catch (err) {
    return { data: maskedLlm, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 9. 语义检索预览：POST /api/v1/ai/rag-search（remote 优先走向量混合检索，失败降级本地匹配）
 */
function runLocalRagSearch(params: RagSearchRequest): RagSearchHit[] {
  const q = params.query.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const tokens = qLower
    .split(/[\s,，。、？?！!；;：:]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const topK = params.topK ?? 5;

  const hits: RagSearchHit[] = [];
  const safeAgents = normalizeAiAgentsList(params.agents);

  for (const ag of safeAgents) {
    if (!ag.enabled) continue;
    if (params.agentId && params.agentId !== 'all' && ag.id !== params.agentId) continue;

    for (const item of ag.knowledgeItems) {
      let score = 0;
      const matchedTerms = new Set<string>();
      const titleLower = item.title.toLowerCase();
      const bodyLower = item.answer.toLowerCase();

      if (titleLower.includes(qLower) || qLower.includes(titleLower)) {
        score += 48;
        matchedTerms.add(item.title);
      }

      for (const kw of item.keywords) {
        const k = kw.trim().toLowerCase();
        if (!k) continue;
        if (qLower.includes(k) || k.includes(qLower)) {
          score += k.length >= 3 ? 28 : 22;
          matchedTerms.add(kw);
        } else if (tokens.some((tok) => tok.includes(k) || k.includes(tok))) {
          score += 14;
          matchedTerms.add(kw);
        }
      }

      for (const tok of tokens) {
        if (titleLower.includes(tok)) {
          score += 15;
          matchedTerms.add(tok);
        } else if (bodyLower.includes(tok)) {
          score += 9;
          matchedTerms.add(tok);
        }
      }

      // 字符重叠兜底（中文短句语义近似）
      let charOverlap = 0;
      const cleanQ = qLower.replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
      const cleanDoc = `${titleLower}${item.category.toLowerCase()}${item.keywords.join('')}`;
      for (const ch of new Set(cleanQ.split(''))) {
        if (cleanDoc.includes(ch)) charOverlap += 1;
      }
      if (cleanQ.length > 0 && charOverlap >= 2) {
        score += Math.round((charOverlap / cleanQ.length) * 32);
      }

      if (score >= 16) {
        hits.push({
          id: item.id,
          agentId: ag.id,
          agentName: ag.name,
          category: item.category,
          title: item.title,
          snippet: item.answer.replace(/\n+/g, ' ').slice(0, 120),
          score: Math.min(99, score),
          sourceType: 'knowledge',
          matchedTerms: Array.from(matchedTerms).slice(0, 4),
          updatedAt: item.updatedAt,
        });
      }
    }
  }

  if (params.includeArticles !== false && params.articles?.length) {
    for (const art of params.articles) {
      let score = 0;
      const matchedTerms = new Set<string>();
      const titleLower = art.title.toLowerCase();
      const bodyLower = `${art.summary} ${art.content}`.toLowerCase();

      if (titleLower.includes(qLower)) {
        score += 44;
        matchedTerms.add(art.category);
      }
      for (const tok of tokens) {
        if (titleLower.includes(tok)) {
          score += 18;
          matchedTerms.add(tok);
        } else if (bodyLower.includes(tok)) {
          score += 10;
          matchedTerms.add(tok);
        }
      }
      if (score >= 18) {
        hits.push({
          id: art.id,
          agentName: '企业公告与制度库',
          category: art.category,
          title: art.title,
          snippet: (art.summary || art.content).replace(/\n+/g, ' ').slice(0, 120),
          score: Math.min(96, score),
          sourceType: 'article',
          matchedTerms: Array.from(matchedTerms).slice(0, 4),
          updatedAt: art.date,
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}

interface RemoteRagEnvelope {
  hits?: RagSearchHit[];
  sources?: {
    id: string;
    agentId?: string;
    title: string;
    content?: string;
    answer?: string;
    category?: string;
  }[];
}

export async function searchAiRag(
  params: RagSearchRequest
): Promise<AiApiCallResult<RagSearchHit[]>> {
  if (!params.query.trim()) {
    return { data: [], source: 'mock' };
  }

  if (!isRemoteApiMode()) {
    return { data: runLocalRagSearch(params), source: 'mock' };
  }

  try {
    const res = await request<RagSearchHit[] | RemoteRagEnvelope>(
      AI_ASSISTANT_API_ENDPOINTS.ragSearch,
      {
        method: 'POST',
        signal: params.signal,
        body: JSON.stringify({
          query: params.query.trim(),
          agentId: params.agentId === 'all' ? undefined : params.agentId,
          includeArticles: params.includeArticles ?? true,
          topK: params.topK ?? 5,
        }),
      }
    );
    const raw = res.data;
    if (Array.isArray(raw)) {
      return { data: raw, source: 'remote' };
    }
    if (raw && Array.isArray(raw.hits)) {
      return { data: raw.hits, source: 'remote' };
    }
    if (raw && Array.isArray(raw.sources)) {
      const mapped: RagSearchHit[] = raw.sources.map((s, idx) => ({
        id: s.id,
        agentId: s.agentId,
        agentName:
          params.agents.find((a) => a.id === s.agentId)?.name || s.agentId || '企业知识库',
        category: s.category || '制度问答',
        title: s.title,
        snippet: (s.answer || s.content || '').replace(/\n+/g, ' ').slice(0, 120),
        score: Math.max(60, 92 - idx * 6),
        sourceType: 'knowledge',
        matchedTerms: [params.query.trim()],
        updatedAt: getTodayStr(),
      }));
      return { data: mapped, source: 'remote' };
    }
    throw new Error('未能读取检索结果');
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: [], source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

const MOCK_USAGE_STORAGE_KEY = 'zhonganoa_n02_ai_usage_v1';

const DEFAULT_MOCK_USAGE: AiUsageSummary = {
  todayTokensUsed: 386400,
  dailyTokenLimit: 5000000,
  usagePct: 8,
  toolCallsToday: 42,
  adoptedCount: 31,
  adoptionRatePct: 74,
  mcpEndpointPath: '/api/v1/ai/mcp',
};

let mockUsageState: AiUsageSummary = (() => {
  try {
    const raw = localStorage.getItem(MOCK_USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiUsageSummary>;
      if (parsed && typeof parsed.todayTokensUsed === 'number') {
        return { ...DEFAULT_MOCK_USAGE, ...parsed };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_MOCK_USAGE };
})();

function recalcMockUsage(): AiUsageSummary {
  const usagePct =
    mockUsageState.dailyTokenLimit > 0
      ? Math.min(
          100,
          Math.round((mockUsageState.todayTokensUsed / mockUsageState.dailyTokenLimit) * 100)
        )
      : 0;
  const adoptionRatePct =
    mockUsageState.toolCallsToday > 0
      ? Math.min(
          100,
          Math.round((mockUsageState.adoptedCount / mockUsageState.toolCallsToday) * 100)
        )
      : 0;
  mockUsageState = { ...mockUsageState, usagePct, adoptionRatePct };
  try {
    localStorage.setItem(MOCK_USAGE_STORAGE_KEY, JSON.stringify(mockUsageState));
  } catch {
    // ignore storage errors
  }
  return { ...mockUsageState };
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function inferMockStatusLabel(question: string, agent: AiAgentProfile): string {
  const q = question.trim();
  if (/(项目|商机|滞留|预警|业绩|目标)/.test(q)) return '正在核对您名下的在跟项目与推进状态…';
  if (/(合同|回款|应收|逾期|毛利|价格)/.test(q)) return '正在核查可见范围内的合同与回款节点…';
  if (/(待办|审批|流程|日报|计划)/.test(q)) return '正在汇总您的待办审批与今日工作记录…';
  if (/(资产|过保|维保|交付|工单)/.test(q)) return '正在核对在保设备台账与在途交付进度…';
  if (agent.kind === 'department') return `正在检索「${agent.name}」专属制度与知识条目…`;
  return '正在核对您的权限内实时业务数据…';
}

function maybeBuildMockActionConfirm(
  question: string,
  liveContext: AiLiveContext
): AiActionConfirmPayload | null {
  const q = question.trim();
  const today = getTodayStr();
  if (/(日报|总结今天|今日总结)/.test(q)) {
    const firstProject = (liveContext.visibleProjects || []).find(
      (p) => p.projectStatus === '跟单中'
    );
    return {
      actionId: `act-daily-${Date.now()}`,
      auditId: `audit-daily-${Date.now()}`,
      title: '生成并提交今日工作日报',
      summary: '确认下方事项内容后提交至工作日报台账，可先直接微调细节。',
      endpoint: '/api/v1/synergy/daily-reports',
      method: 'POST',
      payload: {
        date: today,
        customerShort: firstProject?.customerShortName || '综合商机',
        workType: '商务谈判',
        workMode: '远程会议',
        plan: '推进重点项目节点与待办审批处理',
        result: firstProject
          ? `已跟进【${firstProject.customerShortName || firstProject.customerName}】${firstProject.name}当前阶段进展`
          : '已完成今日重点客户沟通与审批流转事项',
      },
    };
  }
  if (/(跟进计划|工作计划|提醒我|催收|安排明天|创建计划)/.test(q)) {
    const firstProject = (liveContext.visibleProjects || []).find(
      (p) => p.projectStatus === '跟单中'
    );
    return {
      actionId: `act-plan-${Date.now()}`,
      auditId: `audit-plan-${Date.now()}`,
      title: '创建待办跟进工作计划',
      summary: '核对标题与计划日期后点击确认，将写入您的个人工作计划。',
      endpoint: '/api/v1/synergy/work-plans',
      method: 'POST',
      payload: {
        title: firstProject
          ? `跟进「${firstProject.customerShortName || firstProject.customerName}」关键推进节点`
          : '联系重点客户确认回款与验收节点',
        date: today,
        remark: '由数字助理整理建议，请按实际沟通情况微调',
      },
    };
  }
  return null;
}

function normalizeActionEndpointPath(endpoint: string): string {
  const trimmed = (endpoint || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/v1/')) return trimmed.slice('/api/v1'.length);
  if (trimmed.startsWith(API_BASE_URL)) return trimmed.slice(API_BASE_URL.length);
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/**
 * 10. SSE 流式对话：POST /api/v1/ai/chat/stream
 *     解析 status / delta / widget / action_confirm / done 五类事件帧，支持 AbortSignal 随时中断。
 */
export async function streamAiChat(
  params: SendAiChatParams,
  callbacks: AiStreamCallbacks = {},
  abortSignal?: AbortSignal
): Promise<AiApiCallResult<AiChatMessage>> {
  const { agent, allAgents, question, history = [], liveContext, llm } = params;
  const signal = abortSignal || params.signal;
  const q = question.trim();
  const safeAgent = normalizeAiAgentProfile(agent, allAgents);
  const safeAllAgents = normalizeAiAgentsList(allAgents, INITIAL_AI_PLATFORM_CONFIG.agents);

  if (!isRemoteApiMode()) {
    const guarded = buildPermissionRestrictedReply(q, liveContext);
    if (guarded) {
      callbacks.onForbidden?.(guarded);
      return { data: guarded, source: 'mock' };
    }

    callbacks.onStatus?.({
      step: 'tool_call',
      label: inferMockStatusLabel(q, safeAgent),
    });

    const ok1 = await sleepAbortable(220, signal);
    const localReply =
      buildSalesDeliverySummaryReply(q, liveContext) ||
      buildEnterpriseAiReply(
        safeAgent,
        safeAllAgents,
        q,
        liveContext,
        llm.includeCompanyArticles,
        llm.includeLiveBusinessData
      );

    if (!ok1) {
      return { data: { ...localReply, content: '' }, source: 'mock' };
    }

    if (localReply.widget) {
      callbacks.onWidget?.(localReply.widget);
    }

    const fullText = localReply.content || '';
    let streamedText = '';
    const chunkSize = Math.max(8, Math.ceil(fullText.length / 26));
    for (let i = 0; i < fullText.length; i += chunkSize) {
      if (signal?.aborted) break;
      const piece = fullText.slice(i, i + chunkSize);
      streamedText += piece;
      callbacks.onDelta?.({ text: piece });
      const keepGoing = await sleepAbortable(20, signal);
      if (!keepGoing) break;
    }

    if (!signal?.aborted) {
      const maybeAction = maybeBuildMockActionConfirm(q, liveContext);
      if (maybeAction) {
        callbacks.onActionConfirm?.(maybeAction);
      }
      const tokensUsed = Math.max(180, Math.round(fullText.length * 1.8));
      mockUsageState.todayTokensUsed += tokensUsed;
      mockUsageState.toolCallsToday += 1;
      const updated = recalcMockUsage();
      callbacks.onDone?.({
        mode: 'tool_rag',
        tokensUsed,
        quotaRemaining: Math.max(0, updated.dailyTokenLimit - updated.todayTokensUsed),
        sources: localReply.sourceTag ? [{ title: localReply.sourceTag }] : [],
      });
    }

    return {
      data: { ...localReply, content: streamedText || fullText },
      source: 'mock',
    };
  }

  // Remote 模式：真实 fetch + ReadableStream 解析 text/event-stream
  const token = getAuthToken();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const response = await fetch(`${API_BASE_URL}${AI_ASSISTANT_API_ENDPOINTS.chatStream}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      agentId: safeAgent.id,
      message: q,
      history: history.slice(-8),
    }),
    signal,
  });

  if (getAuthToken() !== token) throw new DOMException('账号已切换', 'AbortError');
  if (response.status === 401) {
    setAuthToken(null);
    window.dispatchEvent(new CustomEvent('oa:auth-expired'));
    throw new Error('登录状态已过期，请重新登录');
  }
  if (response.status === 403) {
    let reason = '';
    try {
      const errPayload = (await response.json()) as Partial<ApiResponse<unknown>>;
      reason = errPayload?.message || '';
    } catch {
      // ignore non-json 403 body
    }
    const guarded = buildForbiddenReply(reason);
    callbacks.onForbidden?.(guarded);
    return { data: guarded, source: 'remote' };
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!response.ok || (contentType.includes('application/json') && !contentType.includes('event-stream'))) {
    let errMsg = `发送失败 (${response.status})`;
    try {
      const json = (await response.json()) as Partial<ApiResponse<RemoteAiChatResponse>>;
      if (json?.code === 403 || json?.code === 40301) {
        const guarded = buildForbiddenReply(json.message);
        callbacks.onForbidden?.(guarded);
        return { data: guarded, source: 'remote' };
      }
      if (json?.message) errMsg = json.message;
    } catch {
      // ignore parse failure
    }
    throw new Error(errMsg);
  }

  if (!response.body) {
    throw new Error('流式连接未建立，请重试');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let assembledText = '';
  let widget: AiReplyWidget | undefined;
  let sourceTitle = '';

  const dispatchFrame = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const rawLine of lines) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      if (rawLine.startsWith('event:')) {
        eventName = rawLine.slice(6).trim();
      } else if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const dataStr = dataLines.join('\n').trim();
    if (!dataStr || dataStr === '[DONE]') return;

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(dataStr) as Record<string, unknown>;
    } catch {
      if (eventName === 'delta' || eventName === 'message') {
        assembledText += dataStr;
        callbacks.onDelta?.({ text: dataStr });
      }
      return;
    }

    if (eventName === 'status') {
      const label = String(parsed.label || parsed.message || '').trim();
      if (label) {
        callbacks.onStatus?.({ step: String(parsed.step || 'status'), label });
      }
    } else if (eventName === 'delta' || eventName === 'message') {
      const text = String(parsed.text ?? parsed.delta ?? parsed.content ?? '');
      if (text) {
        assembledText += text;
        callbacks.onDelta?.({ text });
      }
    } else if (eventName === 'widget') {
      widget = parsed as unknown as AiReplyWidget;
      callbacks.onWidget?.(widget);
    } else if (eventName === 'action_confirm') {
      const action: AiActionConfirmPayload = {
        actionId: String(parsed.actionId || `act-${Date.now()}`),
        auditId: parsed.auditId ? String(parsed.auditId) : undefined,
        title: String(parsed.title || '待确认操作'),
        summary: String(parsed.summary || ''),
        endpoint: String(parsed.endpoint || ''),
        method: String(parsed.method || 'POST').toUpperCase(),
        payload:
          parsed.payload && typeof parsed.payload === 'object'
            ? (parsed.payload as Record<string, unknown>)
            : {},
      };
      callbacks.onActionConfirm?.(action);
    } else if (eventName === 'done') {
      const sources = Array.isArray(parsed.sources)
        ? (parsed.sources as Array<{ title?: string; type?: string }>)
        : [];
      if (sources[0]?.title) sourceTitle = String(sources[0].title).trim();
      callbacks.onDone?.({
        mode: parsed.mode ? String(parsed.mode) : undefined,
        tokensUsed: typeof parsed.tokensUsed === 'number' ? parsed.tokensUsed : undefined,
        quotaRemaining:
          typeof parsed.quotaRemaining === 'number' ? parsed.quotaRemaining : undefined,
        sources,
      });
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        if (block.trim()) dispatchFrame(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) dispatchFrame(buffer);
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) {
      // 用户主动停止生成，保留已输出内容
    } else {
      throw err;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  return {
    source: 'remote',
    data: {
      id: `ai-stream-${Date.now()}`,
      role: 'assistant',
      content: assembledText,
      widget,
      sourceTag: sourceTitle ? `来源 · ${sourceTitle}` : '业务数据',
      timestamp: nowTimeStr(),
    },
  };
}

/**
 * 11. 查询今日智能体额度与工具采纳统计：GET /api/v1/ai/usage-summary
 */
export async function getAiUsageSummary(
  signal?: AbortSignal
): Promise<AiApiCallResult<AiUsageSummary>> {
  if (!isRemoteApiMode()) {
    return { data: recalcMockUsage(), source: 'mock' };
  }
  try {
    const res = await request<Partial<AiUsageSummary>>(AI_ASSISTANT_API_ENDPOINTS.usageSummary, {
      method: 'GET',
      signal,
    });
    const d = res.data || {};
    const todayTokensUsed = Math.max(0, Number(d.todayTokensUsed ?? 0) || 0);
    const dailyTokenLimit = Math.max(0, Number(d.dailyTokenLimit ?? 0) || 0);
    const usagePct =
      typeof d.usagePct === 'number'
        ? d.usagePct
        : dailyTokenLimit > 0
        ? Math.min(100, Math.round((todayTokensUsed / dailyTokenLimit) * 100))
        : 0;
    const toolCallsToday = Math.max(0, Number(d.toolCallsToday ?? 0) || 0);
    const adoptedCount = Math.max(0, Number(d.adoptedCount ?? 0) || 0);
    const adoptionRatePct =
      typeof d.adoptionRatePct === 'number'
        ? d.adoptionRatePct
        : toolCallsToday > 0
        ? Math.min(100, Math.round((adoptedCount / toolCallsToday) * 100))
        : 0;
    return {
      source: 'remote',
      data: {
        todayTokensUsed,
        dailyTokenLimit,
        usagePct,
        toolCallsToday,
        adoptedCount,
        adoptionRatePct,
        mcpEndpointPath: String(d.mcpEndpointPath || '/api/v1/ai/mcp'),
      },
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: recalcMockUsage(), source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 12. 回标人工采纳建议：POST /api/v1/ai/tool-audit/:id/adopt
 */
export async function markAiActionAdopted(
  auditId: string
): Promise<AiApiCallResult<{ adopted: boolean }>> {
  const cleanId = (auditId || '').trim();
  if (!cleanId) return { data: { adopted: true }, source: isRemoteApiMode() ? 'remote' : 'mock' };
  if (!isRemoteApiMode()) {
    mockUsageState.adoptedCount += 1;
    recalcMockUsage();
    return { data: { adopted: true }, source: 'mock' };
  }
  try {
    await request<unknown>(AI_ASSISTANT_API_ENDPOINTS.adoptToolAudit(cleanId), {
      method: 'POST',
    });
    return { data: { adopted: true }, source: 'remote' };
  } catch (err) {
    return { data: { adopted: false }, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 13. 执行用户确认后的业务动作卡，并回标采纳
 */
export async function executeConfirmedAiAction(
  action: AiActionConfirmPayload,
  editedPayload: Record<string, unknown>
): Promise<{ executed: boolean; data?: unknown }> {
  const path = normalizeActionEndpointPath(action.endpoint);
  if (!isRemoteApiMode()) {
    await sleepAbortable(260);
    if (action.auditId) {
      await markAiActionAdopted(action.auditId);
    }
    return { executed: true, data: editedPayload };
  }
  if (!path) {
    throw new Error('操作目标地址缺失，无法执行');
  }
  const method = (action.method || 'POST').toUpperCase();
  const res = await request<unknown>(path, {
    method,
    body: method === 'GET' ? undefined : JSON.stringify(editedPayload),
  });
  if (action.auditId) {
    void markAiActionAdopted(action.auditId);
  }
  return { executed: true, data: res.data };
}

export const aiAssistantApi = {
  sendAiChat,
  streamAiChat,
  getAiUsageSummary,
  markAiActionAdopted,
  executeConfirmedAiAction,
  listAiAgents,
  saveAiAgent,
  deleteAiAgentApi,
  saveAiKnowledgeEntry,
  deleteAiKnowledgeEntry,
  reindexAiKnowledge,
  getAiLlmConfig,
  saveAiLlmConfig,
  searchAiRag,
  maskApiKey,
  isMaskedApiKey,
  sanitizeLlmConfig,
  sanitizePlatformConfig,
  clearSessionCustomApiKey,
  normalizeAiAgentProfile,
  normalizeAiAgentsList,
  isTodoAssignedToCurrentUser,
  filterMyPendingTodos,
  isPermissionRestrictedMessage,
  buildForbiddenReply,
};
