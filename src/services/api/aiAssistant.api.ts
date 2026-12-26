import {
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
import { request } from '@/services/http';
import type { InfoArticle } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

/**
 * AI 数字助理工作台、智能体人设/知识库 CRUD 与语义检索双模 API（mock | remote）
 * 对接 Go 后端 /api/v1/ai/* 契约
 */
export const AI_ASSISTANT_API_ENDPOINTS = {
  chat: '/ai/chat',
  agents: '/ai/agents',
  agentById: (id: string) => `/ai/agents/${encodeURIComponent(id)}`,
  knowledge: '/ai/knowledge',
  knowledgeById: (id: string) => `/ai/knowledge/${encodeURIComponent(id)}`,
  ragSearch: '/ai/rag-search',
  llmConfig: '/ai/llm-config',
} as const;

export const MASKED_API_KEY = 'sk-****';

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
  if (raw && !isMaskedApiKey(raw)) {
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
    llm: sanitizeLlmConfig(cfg.llm),
  };
}

export function clearSessionCustomApiKey(): void {
  sessionCustomApiKey = '';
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
  sourceTag?: string;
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
  return err instanceof Error ? err.message : '远程推理暂不可用，已切换本地知识引擎';
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

const RESTRICTED_TEAM_COMP_QUERY =
  /(人效|roi|投入产出|人力成本|全员.*薪|团队.*薪|他人.*薪|骨干保留|调薪建议|调薪优先级|工资多少)/i;

function buildSalaryRestrictedReply(question: string): AiChatMessage | null {
  if (!RESTRICTED_TEAM_COMP_QUERY.test(question)) return null;
  if (/我的薪酬|薪酬.*构成|发薪|几号发/.test(question)) return null;
  return {
    id: `ai-guard-${Date.now()}`,
    role: 'assistant',
    timestamp: nowTimeStr(),
    sourceTag: '薪酬权限保护 · 仅本人及 HR/高管可见',
    highlights: [
      { label: '权限范围', value: '仅限本人薪资' },
      { label: '受控数据', value: '团队薪酬与个人成本' },
    ],
    content:
      '团队薪酬分位、他人调薪明细及全员人效成本仅向人事、财务管理员及公司高管开放。\n' +
      '您可以直接查询个人薪酬构成与发薪日，或前往「薪酬管理」核对本人电子工资条。',
    actions: [
      { label: '查看本人电子工资条', type: 'navigate', target: '/application/hr/compensation' },
    ],
  };
}

/**
 * 1. 智能体多轮对话：POST /api/v1/ai/chat（remote 优先，异常平滑降级至企业内置引擎）
 */
export async function sendAiChat(
  params: SendAiChatParams
): Promise<AiApiCallResult<AiChatMessage>> {
  const { agent, allAgents, question, history = [], liveContext, llm, signal } = params;
  const q = question.trim();

  // 非 HR/高管提问他人薪资或全员人效成本时直接保护，避免泄露他人薪资
  if (!canManageCompensation(liveContext.user)) {
    const guarded = buildSalaryRestrictedReply(q);
    if (guarded) {
      return { data: guarded, source: isRemoteApiMode() ? 'fallback' : 'mock' };
    }
  }

  const localReply = buildEnterpriseAiReply(
    agent,
    allAgents,
    q,
    liveContext,
    llm.includeCompanyArticles,
    llm.includeLiveBusinessData
  );

  // Remote 模式优先走 Go 后端统一 /api/v1/ai/chat 网关
  if (isRemoteApiMode()) {
    try {
      const res = await request<RemoteAiChatResponse>(AI_ASSISTANT_API_ENDPOINTS.chat, {
        method: 'POST',
        signal,
        timeoutMs: 25000,
        body: JSON.stringify({
          agentId: agent.id,
          agentName: agent.name,
          department: agent.department,
          message: q,
          history: history.slice(-8),
          includeCompanyArticles: llm.includeCompanyArticles,
          includeLiveBusinessData: llm.includeLiveBusinessData,
          localReference: {
            sourceTag: localReply.sourceTag,
            highlights: localReply.highlights,
          },
        }),
      });
      const remote = res.data;
      const text = (remote?.content || remote?.reply || remote?.answer || '').trim();
      if (text) {
        const merged: AiChatMessage = {
          id: remote.id || localReply.id,
          role: 'assistant',
          content: text,
          highlights: remote.highlights?.length ? remote.highlights : localReply.highlights,
          bullets: remote.bullets?.length ? remote.bullets : localReply.bullets,
          actions: remote.actions?.length ? remote.actions : localReply.actions,
          widget: remote.widget || localReply.widget,
          sourceTag: remote.sourceTag || `${agent.name} · 云端知识增强`,
          timestamp: remote.timestamp || nowTimeStr(),
        };
        return { data: merged, source: 'remote' };
      }
      return { data: localReply, source: 'fallback', fallbackReason: '服务端返回内容为空，已切回本地引擎' };
    } catch (err) {
      if (isAbortError(err)) throw err;
      return {
        data: {
          ...localReply,
          sourceTag: localReply.sourceTag
            ? `${localReply.sourceTag} · 本地引擎`
            : `${agent.name} · 本地引擎`,
        },
        source: 'fallback',
        fallbackReason: getErrMessage(err),
      };
    }
  }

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
              content: `${agent.systemPrompt}\n参考企业知识与实时数据：\n${localReply.content}`,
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
 * 2. 智能体列表查询：GET /api/v1/ai/agents
 */
export async function listAiAgents(
  fallbackAgents: AiAgentProfile[],
  signal?: AbortSignal
): Promise<AiApiCallResult<AiAgentProfile[]>> {
  if (!isRemoteApiMode()) {
    return { data: fallbackAgents, source: 'mock' };
  }
  try {
    const res = await request<AiAgentProfile[]>(AI_ASSISTANT_API_ENDPOINTS.agents, {
      method: 'GET',
      signal,
    });
    return {
      data: Array.isArray(res.data) && res.data.length > 0 ? res.data : fallbackAgents,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: fallbackAgents, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 3. 新增或更新智能体人设与配置：POST/PUT /api/v1/ai/agents
 */
export async function saveAiAgent(
  agent: AiAgentProfile,
  isNew = false
): Promise<AiApiCallResult<AiAgentProfile>> {
  if (!isRemoteApiMode()) {
    return { data: agent, source: 'mock' };
  }
  try {
    const res = await request<AiAgentProfile>(
      isNew ? AI_ASSISTANT_API_ENDPOINTS.agents : AI_ASSISTANT_API_ENDPOINTS.agentById(agent.id),
      {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify(agent),
      }
    );
    return { data: res.data || agent, source: 'remote' };
  } catch (err) {
    return { data: agent, source: 'fallback', fallbackReason: getErrMessage(err) };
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
  entry: AiKnowledgeEntry,
  isNew = false
): Promise<AiApiCallResult<AiKnowledgeEntry>> {
  const normalized: AiKnowledgeEntry = {
    ...entry,
    updatedAt: entry.updatedAt || getTodayStr(),
  };
  if (!isRemoteApiMode()) {
    return { data: normalized, source: 'mock' };
  }
  try {
    const res = await request<AiKnowledgeEntry>(
      isNew
        ? AI_ASSISTANT_API_ENDPOINTS.knowledge
        : AI_ASSISTANT_API_ENDPOINTS.knowledgeById(entry.id),
      {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify({ agentId, ...normalized }),
      }
    );
    return { data: res.data || normalized, source: 'remote' };
  } catch (err) {
    return { data: normalized, source: 'fallback', fallbackReason: getErrMessage(err) };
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
 * 7. 保存模型与数据源配置（API Key 严格掩码返回 sk-****，绝不明文回显）
 */
export async function saveAiLlmConfig(params: {
  llm: AiLlmConfig;
  newPlainApiKey?: string;
  clearApiKey?: boolean;
}): Promise<AiApiCallResult<AiLlmConfig>> {
  const { llm, newPlainApiKey, clearApiKey = false } = params;
  const trimmedNewKey = (newPlainApiKey || '').trim();
  const hasNewPlain = Boolean(trimmedNewKey && !isMaskedApiKey(trimmedNewKey));

  if (clearApiKey) {
    sessionCustomApiKey = '';
  } else if (hasNewPlain) {
    sessionCustomApiKey = trimmedNewKey;
  }

  const hadExistingMasked = Boolean(llm.apiKey && isMaskedApiKey(llm.apiKey));
  const finalHasKey = !clearApiKey && (hasNewPlain || hadExistingMasked || Boolean(sessionCustomApiKey));

  const maskedLlm: AiLlmConfig = {
    ...llm,
    apiKey: finalHasKey ? MASKED_API_KEY : '',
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
      clearApiKey,
    };
    if (hasNewPlain) {
      bodyPayload.apiKey = trimmedNewKey;
    }

    const res = await request<Partial<AiLlmConfig> & { hasApiKey?: boolean; apiKeyMasked?: string }>(
      AI_ASSISTANT_API_ENDPOINTS.llmConfig,
      {
        method: 'PUT',
        body: JSON.stringify(bodyPayload),
      }
    );
    const remoteHasKey =
      res.data?.hasApiKey ??
      Boolean(res.data?.apiKeyMasked || res.data?.apiKey || finalHasKey);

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
        apiKey: remoteHasKey ? MASKED_API_KEY : '',
      },
      source: 'remote',
    };
  } catch (err) {
    return { data: maskedLlm, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

/**
 * 8. 语义检索预览：POST /api/v1/ai/rag-search（remote 优先走向量混合检索，失败降级本地匹配）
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

  for (const ag of params.agents) {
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

export async function searchAiRag(
  params: RagSearchRequest
): Promise<AiApiCallResult<RagSearchHit[]>> {
  const localHits = runLocalRagSearch(params);
  if (!params.query.trim()) {
    return { data: [], source: 'mock' };
  }

  if (!isRemoteApiMode()) {
    return { data: localHits, source: 'mock' };
  }

  try {
    const res = await request<RagSearchHit[]>(AI_ASSISTANT_API_ENDPOINTS.ragSearch, {
      method: 'POST',
      signal: params.signal,
      body: JSON.stringify({
        query: params.query.trim(),
        agentId: params.agentId === 'all' ? undefined : params.agentId,
        includeArticles: params.includeArticles ?? true,
        topK: params.topK ?? 5,
      }),
    });
    return {
      data: Array.isArray(res.data) ? res.data : localHits,
      source: 'remote',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { data: localHits, source: 'fallback', fallbackReason: getErrMessage(err) };
  }
}

export const aiAssistantApi = {
  sendAiChat,
  listAiAgents,
  saveAiAgent,
  deleteAiAgentApi,
  saveAiKnowledgeEntry,
  deleteAiKnowledgeEntry,
  saveAiLlmConfig,
  searchAiRag,
  maskApiKey,
  isMaskedApiKey,
  sanitizeLlmConfig,
  sanitizePlatformConfig,
  clearSessionCustomApiKey,
};
