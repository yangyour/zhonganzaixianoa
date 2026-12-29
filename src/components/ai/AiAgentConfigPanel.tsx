import { copyText } from '@/utils/copyText';
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Copy,
  Cpu,
  Database,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Drawer } from '@/components/common/Drawer';
import { ProgressBar, SegmentedTabs, STRIPE_TONE_CHIP, SurfaceCard } from '@/components/ui/StripeKit';
import {
  INITIAL_AI_PLATFORM_CONFIG,
  cloneAiPlatformConfig,
  type AiAgentProfile,
  type AiPlatformConfig,
} from '@/config/aiAgents';
import {
  AI_AGENTS_CHANGED,
  MASKED_API_KEY,
  aiAssistantApi,
  sanitizePlatformConfig,
  type AiAgentProfileWithDept,
  type AiKnowledgeEntryWithScope,
  type AiKnowledgeVisibility,
  type AiLlmConfigWithNetwork,
  type AiPlatformConfigExt,
  type AiUsageSummary,
  type RagSearchHit,
} from '@/services/api/aiAssistant.api';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { useOAStore } from '@/store/OAStoreContext';
import { getTodayStr } from '@/utils/date';

const STUDIO_ICON_MAP = {
  Sparkles,
  UserCheck,
  TrendingUp,
  Compass,
  BriefcaseBusiness,
  PackageCheck,
  Bot,
};

const STUDIO_ACCENT_BADGE: Record<
  AiAgentProfile['accent'],
  { soft: string; active: string }
> = {
  brand: { soft: 'bg-[#EEF3FF] text-[#2356D8]', active: 'bg-gradient-to-br from-[#2356D8] to-[#4338CA] text-white' },
  emerald: { soft: 'bg-emerald-50 text-[#0F8A5F]', active: 'bg-gradient-to-br from-[#0F8A5F] to-[#0E7490] text-white' },
  indigo: { soft: 'bg-indigo-50 text-[#3730A3]', active: 'bg-gradient-to-br from-[#4338CA] to-[#2356D8] text-white' },
  amber: { soft: 'bg-amber-50 text-[#B45309]', active: 'bg-gradient-to-br from-[#D97706] to-[#B45309] text-white' },
  cyan: { soft: 'bg-cyan-50 text-[#0E7490]', active: 'bg-gradient-to-br from-[#0E7490] to-[#2356D8] text-white' },
};

const LEGACY_COMPOSITE_MODEL = 'deepseek-chat / qwen-max';

function normalizeLlmModelName(modelName?: string): string {
  const trimmed = (modelName || '').trim();
  if (!trimmed || trimmed === LEGACY_COMPOSITE_MODEL) {
    return 'deepseek-chat';
  }
  return trimmed;
}

const VISIBILITY_META: Record<
  AiKnowledgeVisibility,
  { label: string; cls: string; icon: React.ReactNode }
> = {
  public: {
    label: '全司公开',
    cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
    icon: <Globe className="h-2.5 w-2.5 shrink-0" />,
  },
  department: {
    label: '部门可见',
    cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    icon: <Building2 className="h-2.5 w-2.5 shrink-0" />,
  },
  private: {
    label: '仅本人',
    cls: 'bg-slate-100 text-slate-600 ring-slate-200',
    icon: <Lock className="h-2.5 w-2.5 shrink-0" />,
  },
};

function sanitizeDraftConfig(cfg: AiPlatformConfig): AiPlatformConfigExt {
  const sanitized = sanitizePlatformConfig(cfg);
  const rawLlm = cfg.llm as AiLlmConfigWithNetwork;
  return {
    ...sanitized,
    agents: sanitized.agents as AiAgentProfileWithDept[],
    llm: {
      ...sanitized.llm,
      modelName: normalizeLlmModelName(sanitized.llm.modelName),
      allowPrivateNetwork: Boolean(rawLlm?.allowPrivateNetwork),
    },
  };
}

interface AiAgentConfigPanelProps {
  initialAgentId?: string;
  compact?: boolean;
  onSaved?: () => void;
}

export const AiAgentConfigPanel: React.FC<AiAgentConfigPanelProps> = ({
  initialAgentId,
  compact = false,
  onSaved,
}) => {
  const { articles, aiPlatformConfig, updateAiPlatformConfig, resetAiPlatformConfig, pushToast } =
    useOAStore();

  const { staff } = useStaffDirectory(true);
  const deptOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staff) {
      if (s.deptId && s.deptName) map.set(s.deptId, s.deptName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [staff]);

  const [draft, setDraft] = useState<AiPlatformConfigExt>(() =>
    sanitizeDraftConfig(cloneAiPlatformConfig(aiPlatformConfig))
  );
  const [saved, setSaved] = useState<AiPlatformConfigExt>(draft);
  const [reindexing, setReindexing] = useState(false);
  const [reindexFeedback, setReindexFeedback] = useState<{
    status: 'running' | 'done' | 'error';
    progress: number;
    processed: number;
    failed: number;
    remaining: number;
    total: number;
    message: string;
  } | null>(null);
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | AiKnowledgeVisibility>('all');
  const [loadStatus, setLoadStatus] = useState(isRemoteApiMode() ? 'loading' : 'ready');
  const [reload, setReload] = useState(0);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    initialAgentId || aiPlatformConfig.agents[1]?.id || aiPlatformConfig.agents[0]?.id || ''
  );
  const [tab, setTab] = useState<'knowledge' | 'profile' | 'llm'>('knowledge');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saving, setSaving] = useState(false);

  // API Key 严格掩码态：输入框永不回显明文，仅在用户主动输入新 Key 时提交更新
  const [newApiKeyInput, setNewApiKeyInput] = useState('');
  const [clearApiKeyFlag, setClearApiKeyFlag] = useState(false);

  // 语义检索预览（/api/v1/ai/rag-search）
  const [ragQuery, setRagQuery] = useState('');
  const [ragScope, setRagScope] = useState<'current' | 'all'>('current');
  const [ragLoading, setRagLoading] = useState(false);
  const [ragHits, setRagHits] = useState<RagSearchHit[] | null>(null);
  const [ragSourceLabel, setRagSourceLabel] = useState<string>('');
  const [usageSummary, setUsageSummary] = useState<AiUsageSummary | null>(null);
  const [toolEndpointCopied, setToolEndpointCopied] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'entry' | 'agent'; id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const searchSeq = React.useRef(0);
  const entryTitle = React.useRef<HTMLInputElement>(null);
  const ragInput = React.useRef<HTMLInputElement>(null);
  const clearPreview = () => {
    ++searchSeq.current;
    setRagLoading(false);
    setRagHits(null);
    setRagSourceLabel('');
  };
  useEffect(clearPreview, [selectedAgentId, ragScope]);

  useEffect(() => {
    const controller = new AbortController();
    void aiAssistantApi
      .getAiUsageSummary(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setUsageSummary(res.data);
      })
      .catch(() => {
        // ignore optional summary failure
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!isRemoteApiMode()) {
      setDraft(sanitizeDraftConfig(cloneAiPlatformConfig(aiPlatformConfig)));
      return;
    }
    const controller = new AbortController();
    setLoadStatus('loading');
    void Promise.all([
      aiAssistantApi.listAiAgents(INITIAL_AI_PLATFORM_CONFIG.agents, controller.signal),
      aiAssistantApi.getAiLlmConfig(INITIAL_AI_PLATFORM_CONFIG.llm, controller.signal),
    ]).then(([agents, llm]) => {
      if (controller.signal.aborted) return;
      if (agents.source !== 'remote' || llm.source !== 'remote') throw new Error();
      const loaded = sanitizeDraftConfig({
        ...cloneAiPlatformConfig(INITIAL_AI_PLATFORM_CONFIG),
        agents: agents.data,
        llm: llm.data,
      });
      setSaved(loaded);
      setDraft(loaded);
      setLoadStatus('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setLoadStatus('error');
    });
    return () => controller.abort();
  }, [reload, aiPlatformConfig]);

  useEffect(() => {
    if (initialAgentId) setSelectedAgentId(initialAgentId);
  }, [initialAgentId]);

  const activeAgent =
    draft.agents.find((a) => a.id === selectedAgentId) || draft.agents[0];
  const activeKnowledgeItems = Array.isArray(activeAgent?.knowledgeItems)
    ? activeAgent.knowledgeItems
    : [];
  const activeQuickPrompts = Array.isArray(activeAgent?.quickPrompts)
    ? activeAgent.quickPrompts
    : [];
  const hasSavedApiKey = Boolean(draft.llm.apiKey) && !clearApiKeyFlag &&
    draft.llm.endpointUrl.trim() === saved.llm.endpointUrl.trim();
  const hasNewKey = newApiKeyInput.trim() && !aiAssistantApi.isMaskedApiKey(newApiKeyInput);
  const modelError = draft.llm.mode !== 'custom_api' ? ''
    : !draft.llm.endpointUrl.trim() || !(hasSavedApiKey || hasNewKey) ? '请填写接口地址和密钥'
    : !draft.llm.modelName.trim() ? '请填写模型名称' : '';

  const updateAgent = (agentId: string, patch: Partial<AiAgentProfileWithDept>) => {
    setDraft((prev) => ({
      ...prev,
      agents: prev.agents.map((a) => (a.id === agentId ? { ...a, ...patch } : a)),
    }));
  };

  const addDepartmentAgent = () => {
    const id = `agent-custom-${Date.now()}`;
    const newAgent: AiAgentProfileWithDept = {
      id,
      kind: 'department',
      name: `自定义部门助理 ${draft.agents.length}`,
      deptId: '',
      department: '自定义部门',
      tagline: '解答本部门制度规范与日常业务流程',
      icon: 'Bot',
      accent: 'brand',
      enabled: true,
      builtIn: false,
      systemPrompt: '你是该部门专属数字助理，请按公司制度简洁准确地回答员工问题。',
      welcomeMessage: '您好，我可以为您解答本部门常用流程与管理规范。',
      quickPrompts: ['本部门日常审批流程怎么走？', '有哪些常见业务规范需要注意？'],
      knowledgeItems: [
        {
          id: `kb-${Date.now()}`,
          category: '部门规范',
          title: '部门核心协作与审批指引',
          keywords: ['流程', '规范', '审批', '部门'],
          answer: '请在此维护本部门的具体制度、标准话术或操作指引，保存后即刻生效。',
          visibility: 'public',
          updatedAt: getTodayStr(),
        },
      ],
    };
    setDraft((prev) => ({ ...prev, agents: [...prev.agents, newAgent] }));
    setSelectedAgentId(id);
    setTab('profile');
  };

  const removeAgent = async (agentId: string) => {
    const target = draft.agents.find((a) => a.id === agentId);
    if (!target || target.builtIn) return false;
    if (saved.agents.some((a) => a.id === agentId)) {
      const res = await aiAssistantApi.deleteAiAgentApi(agentId);
      if (res.source === 'fallback') {
        pushToast('删除失败，请重试', 'error');
        return false;
      }
      if (isRemoteApiMode()) {
        setSaved((prev) => ({ ...prev, agents: prev.agents.filter((a) => a.id !== agentId) }));
        window.dispatchEvent(new Event(AI_AGENTS_CHANGED));
      }
    }
    const nextAgents = draft.agents.filter((a) => a.id !== agentId || a.builtIn);
    setDraft((prev) => ({ ...prev, agents: nextAgents }));
    if (selectedAgentId === agentId) {
      setSelectedAgentId(nextAgents[0]?.id || '');
    }
    return true;
  };

  const addKnowledgeEntry = () => {
    if (!activeAgent) return;
    const entry: AiKnowledgeEntryWithScope = {
      id: `kb-${Date.now()}`,
      category: '制度问答',
      title: '新增自定义制度问答',
      keywords: ['制度', '规定'],
      answer: '请输入详细解答内容，支持分点换行展示...',
      visibility: 'public',
      updatedAt: getTodayStr(),
    };
    updateAgent(activeAgent.id, {
      knowledgeItems: [entry, ...activeKnowledgeItems],
    });
    setVisibilityFilter('all');
    setEditingEntryId(entry.id);
  };

  const updateKnowledgeEntry = (entryId: string, patch: Partial<AiKnowledgeEntryWithScope>) => {
    if (!activeAgent) return;
    updateAgent(activeAgent.id, {
      knowledgeItems: activeKnowledgeItems.map((k) =>
        k.id === entryId ? { ...k, ...patch, updatedAt: getTodayStr() } : k
      ),
    });
  };

  const handleReindexKnowledge = async () => {
    if (reindexing) return;
    const totalCount = draft.agents.reduce(
      (s, a) => s + (Array.isArray(a.knowledgeItems) ? a.knowledgeItems.length : 0),
      0
    );
    setReindexing(true);
    setReindexFeedback({
      status: 'running',
      progress: 18,
      processed: 0,
      failed: 0,
      remaining: totalCount,
      total: totalCount,
      message: `正在为全部 ${totalCount} 条知识生成向量索引...`,
    });
    const timer = window.setInterval(() => {
      setReindexFeedback((prev) =>
        prev && prev.status === 'running'
          ? { ...prev, progress: Math.min(90, prev.progress + 12) }
          : prev
      );
    }, 280);
    try {
      const res = await aiAssistantApi.reindexAiKnowledge(totalCount);
      window.clearInterval(timer);
      if (res.source === 'fallback') {
        const msg = res.fallbackReason || '重建向量索引失败，请重试';
        setReindexFeedback({
          status: 'error',
          progress: 100,
          processed: 0,
          failed: totalCount,
          remaining: totalCount,
          total: totalCount,
          message: msg,
        });
        pushToast(msg, 'error');
        return;
      }
      const { processed, failed, remaining } = res.data;
      const suffix =
        failed > 0 || remaining > 0 ? `（失败 ${failed} 条，剩余 ${remaining} 条）` : '';
      const msg = `向量索引重建完成，已处理 ${processed} 条${suffix}`;
      setReindexFeedback({
        status: failed > 0 ? 'error' : 'done',
        progress: 100,
        processed,
        failed,
        remaining,
        total: totalCount,
        message: msg,
      });
      pushToast(msg, failed > 0 ? 'warning' : 'success');
    } finally {
      window.clearInterval(timer);
      setReindexing(false);
    }
  };

  const deleteKnowledgeEntry = async (entryId: string) => {
    if (!activeAgent) return false;
    if (saved.agents.find((a) => a.id === activeAgent.id)?.knowledgeItems.some((k) => k.id === entryId)) {
      const res = await aiAssistantApi.deleteAiKnowledgeEntry(activeAgent.id, entryId);
      if (res.source === 'fallback') {
        pushToast('删除失败，请重试', 'error');
        return false;
      }
      if (isRemoteApiMode()) {
        setSaved((prev) => ({
          ...prev,
          agents: prev.agents.map((a) => a.id !== activeAgent.id ? a
            : { ...a, knowledgeItems: a.knowledgeItems.filter((k) => k.id !== entryId) }),
        }));
        window.dispatchEvent(new Event(AI_AGENTS_CHANGED));
      }
    }
    updateAgent(activeAgent.id, {
      knowledgeItems: activeKnowledgeItems.filter((k) => k.id !== entryId),
    });
    if (editingEntryId === entryId) setEditingEntryId(null);
    return true;
  };

  const runRagPreview = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? ragQuery).trim();
    if (ragLoading) return;
    if (!q) {
      setRagHits(null);
      return;
    }
    if (overrideQuery !== undefined) setRagQuery(overrideQuery);
    const request = ++searchSeq.current;
    setRagLoading(true);
    try {
      const res = await aiAssistantApi.searchAiRag({
        query: q,
        agentId: ragScope === 'current' ? activeAgent?.id : 'all',
        agents: draft.agents,
        articles,
        includeArticles: draft.llm.includeCompanyArticles,
        topK: 4,
      });
      if (request !== searchSeq.current) return;
      if (res.source === 'fallback') {
        setRagHits(null);
        setRagSourceLabel('');
        pushToast('检索失败，请重试', 'error');
        return;
      }
      setRagHits(res.data);
      setRagSourceLabel(
        res.source === 'remote' ? '知识库检索' : '本地知识匹配'
      );
    } catch {
      if (request === searchSeq.current) {
        setRagHits(null);
        setRagSourceLabel('');
        pushToast('检索失败，请重试', 'error');
      }
    } finally {
      if (request === searchSeq.current) setRagLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting || saving) return;
    setDeleting(true);
    try {
      const removed = deleteTarget.kind === 'agent'
        ? await removeAgent(deleteTarget.id)
        : await deleteKnowledgeEntry(deleteTarget.id);
      if (removed) {
        setDeleteTarget(null);
        clearPreview();
        pushToast('已删除', 'success');
      }
    } catch {
      pushToast('删除失败，请重试', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleSave = async () => {
    if (saving || modelError || loadStatus !== 'ready') return;
    setSaving(true);
    setSavedFlash(false);
    // 保留已成功写入的部分，重试时只提交仍有差异的内容。
    const baseline = cloneAiPlatformConfig(saved);
    const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    try {
      if (changed(draft.llm, saved.llm) || newApiKeyInput.trim() || clearApiKeyFlag) {
        const result = await aiAssistantApi.saveAiLlmConfig({
          llm: draft.llm,
          newPlainApiKey: newApiKeyInput,
          clearApiKey: clearApiKeyFlag,
        });
        if (result.source === 'fallback') throw new Error();
        baseline.llm = result.data;
        setDraft((prev) => ({ ...prev, llm: result.data }));
        setNewApiKeyInput('');
        setClearApiKeyFlag(false);
      }
      const agents: AiAgentProfileWithDept[] = [];
      for (const agent of draft.agents) {
        let previous = baseline.agents.find((a) => a.id === agent.id) as AiAgentProfileWithDept | undefined;
        const { knowledgeItems, ...profile } = agent;
        const previousProfile = previous && { ...previous, knowledgeItems: undefined };
        if (!previous || changed(profile, previousProfile)) {
          const result = await aiAssistantApi.saveAiAgent(agent, !previous);
          if (result.source === 'fallback') throw new Error();
          if (!previous) {
            previous = { ...result.data, knowledgeItems: [] };
            baseline.agents.push(previous);
          } else {
            Object.assign(previous, profile);
          }
        }
        const items: AiKnowledgeEntryWithScope[] = [];
        for (const entry of knowledgeItems) {
          const old = previous.knowledgeItems.find((k) => k.id === entry.id);
          if (!changed(entry, old)) {
            items.push(entry);
            continue;
          }
          const result = await aiAssistantApi.saveAiKnowledgeEntry(previous.id, entry, !old);
          if (result.source === 'fallback') throw new Error();
          if (old) Object.assign(old, result.data);
          else previous.knowledgeItems.push(result.data);
          items.push(result.data);
        }
        agents.push({ ...previous, knowledgeItems: items });
      }
      const finalConfig: AiPlatformConfigExt = { ...draft, agents, llm: baseline.llm, updatedAt: getTodayStr() };
      setSaved(finalConfig);
      setDraft(finalConfig);
      if (isRemoteApiMode()) window.dispatchEvent(new Event(AI_AGENTS_CHANGED));
      else updateAiPlatformConfig(() => finalConfig, { silent: true });
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1600);
      pushToast('配置已保存', 'success');
      onSaved?.();
    } catch {
      setSaved(baseline as AiPlatformConfigExt);
      pushToast('部分配置未保存，请重试', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toolEndpointUrl = useMemo(() => {
    const path = usageSummary?.mcpEndpointPath || '/api/v1/ai/mcp';
    if (/^https?:\/\//i.test(path)) return path;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
  }, [usageSummary?.mcpEndpointPath]);

  if (loadStatus !== 'ready') {
    if (loadStatus === 'error') {
      return (
        <div
          role="status"
          className="m-4 rounded-xl border border-[#E2E8F0] bg-white px-5 py-10 text-center text-xs"
        >
          <div className="text-sm font-semibold text-slate-800">AI 智能体配置加载失败</div>
          <div className="mt-1 text-slate-400">请稍后重试刷新配置</div>
          <button
            type="button"
            className="oa-btn-brand mt-4 h-8 text-xs active:scale-[0.98]"
            onClick={() => setReload((v) => v + 1)}
          >
            重新加载
          </button>
        </div>
      );
    }
    return (
      <div className={compact ? 'space-y-3.5' : 'space-y-4 p-3.5 sm:p-5 lg:p-6'} role="status" aria-busy="true">
        <div className="oa-skeleton h-12 rounded-xl border border-[#E2E8F0]" />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="oa-skeleton h-16 rounded-xl border border-[#E2E8F0]" />
          ))}
        </div>
        <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="oa-skeleton h-10 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  const visibilityCounts = {
    all: activeKnowledgeItems.length,
    public: activeKnowledgeItems.filter((k) => (k.visibility || 'public') === 'public').length,
    department: activeKnowledgeItems.filter((k) => k.visibility === 'department').length,
    private: activeKnowledgeItems.filter((k) => k.visibility === 'private').length,
  };

  const filteredKnowledgeItems =
    visibilityFilter === 'all'
      ? activeKnowledgeItems
      : activeKnowledgeItems.filter((k) => (k.visibility || 'public') === visibilityFilter);

  const formatQuotaUnit = (val: number) =>
    val >= 10000 ? `${(val / 10000).toFixed(val % 10000 === 0 ? 0 : 1)} 万` : val.toLocaleString('zh-CN');

  const handleCopyToolEndpoint = () => {
    copyText(toolEndpointUrl)
      .then(() => {
        setToolEndpointCopied(true);
        pushToast('已复制受控工具接入地址', 'info');
        window.setTimeout(() => setToolEndpointCopied(false), 1800);
      })
      .catch(() => {
        pushToast('复制失败，请检查剪贴板权限', 'error');
      });
  };

  return (
    <div className={compact ? 'space-y-3.5 text-xs' : 'space-y-4 p-3.5 text-xs sm:p-5 lg:p-6'}>
      <Modal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'agent' ? '删除助理' : '删除知识问答'}
        onClose={() => !deleting && setDeleteTarget(null)}
        tone="rose"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button type="button" autoFocus className="oa-btn-ghost text-xs" disabled={deleting} onClick={() => setDeleteTarget(null)}>取消</button>
            <button type="button" className="oa-btn-destroy text-xs" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <p className="break-words text-[13px] leading-relaxed">确认删除「{deleteTarget?.name}」？删除后无法恢复。</p>
      </Modal>
      {modelError && tab !== 'llm' && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {modelError}
          <button type="button" className="oa-btn-ghost h-8 px-3" onClick={() => setTab('llm')}>检查模型配置</button>
        </div>
      )}
      {/* 顶部保存与切换工具条 */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
        <div className="sidebar-scroll min-w-0 max-w-full overflow-x-auto py-0.5">
          <SegmentedTabs
            layoutId={compact ? 'ai-cfg-drawer-tab' : 'ai-cfg-admin-tab'}
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            className="w-max !flex-nowrap"
            options={[
              {
                value: 'knowledge',
                label: '专属知识问答',
                count: activeKnowledgeItems.length,
              },
              { value: 'profile', label: '人设与快捷提问' },
              { value: 'llm', label: '模型与数据接入' },
            ]}
          />
        </div>

        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          <button
            type="button"
            onClick={addDepartmentAgent}
            className="oa-btn-subtle min-h-[34px] px-2.5 text-xs sm:h-8 sm:min-h-0"
          >
            <Plus className="h-3.5 w-3.5" />
            新建部门助理
          </button>
          <button
            type="button"
            onClick={() => {
              aiAssistantApi.clearSessionCustomApiKey();
              if (isRemoteApiMode()) setDraft(sanitizeDraftConfig(cloneAiPlatformConfig(saved)));
              else {
                resetAiPlatformConfig();
                setDraft(sanitizeDraftConfig(cloneAiPlatformConfig(INITIAL_AI_PLATFORM_CONFIG)));
              }
              setNewApiKeyInput('');
              setClearApiKeyFlag(false);
            }}
            className="oa-btn-ghost min-h-[34px] px-2.5 text-xs sm:h-8 sm:min-h-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {isRemoteApiMode() ? '撤销编辑' : '恢复默认'}
          </button>
          <motion.button
            type="button"
            disabled={saving || Boolean(modelError)}
            whileTap={{ scale: 0.97 }}
            onClick={() => void handleSave()}
            className="oa-btn-brand ml-auto min-h-[34px] px-3.5 text-xs disabled:opacity-60 sm:ml-0 sm:h-8 sm:min-h-0"
          >
            {savedFlash ? (
              <>
                <Check className="h-3.5 w-3.5" />
                已保存生效
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存并生效'}
              </>
            )}
          </motion.button>
        </div>
      </div>

      {/* 今日智能体额度余量与受控工具接入地址（单层轻量白卡） */}
      {usageSummary && (
        <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03),inset_0_1px_0_#FFFFFF] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <div className="flex flex-col justify-center gap-2 px-3.5 py-3 sm:px-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${STRIPE_TONE_CHIP.brand}`}>
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <span className="font-semibold text-slate-900">今日智能体额度余量</span>
                <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#1D46B8]">
                  剩余 {formatQuotaUnit(Math.max(0, usageSummary.dailyTokenLimit - usageSummary.todayTokensUsed))}
                </span>
              </div>
              <span className="text-[11px] tabular-nums text-slate-500">
                已用 <strong className="font-semibold text-slate-700">{formatQuotaUnit(usageSummary.todayTokensUsed)}</strong> / 上限{' '}
                {formatQuotaUnit(usageSummary.dailyTokenLimit)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ProgressBar
                value={usageSummary.usagePct}
                widthClass="w-32 sm:w-44"
                tone={
                  usageSummary.usagePct >= 90
                    ? 'rose'
                    : usageSummary.usagePct >= 75
                    ? 'amber'
                    : 'brand'
                }
              />
              <span className="text-[11px] tabular-nums text-slate-500">
                今日业务核查 <strong className="font-semibold text-slate-700">{usageSummary.toolCallsToday}</strong> 次 · 采纳率{' '}
                <strong className="font-semibold text-[#0F8A5F]">{Number(usageSummary.adoptionRatePct.toFixed(1))}%</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-col justify-center gap-2 bg-[#FAFBFD]/60 px-3.5 py-3 sm:px-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-900">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${STRIPE_TONE_CHIP.emerald}`}>
                  <Link2 className="h-3.5 w-3.5" />
                </span>
                受控工具接入地址
              </span>
              {usageSummary.adoptedCount > 0 ? (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                  累计采纳 {usageSummary.adoptedCount} 项
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <code
                title={toolEndpointUrl}
                className="min-w-0 flex-1 truncate rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 font-mono text-[11px] text-slate-700"
              >
                {toolEndpointUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyToolEndpoint}
                className="oa-btn-ghost h-7 shrink-0 px-2.5 text-[11px]"
              >
                {toolEndpointCopied ? (
                  <>
                    <Check className="h-3 w-3 text-[#0F8A5F]" />
                    <span className="text-[#0F8A5F]">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>复制地址</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 智能体横向选择器（与对话工作台完全一致的语义图标与状态指示） */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {draft.agents.map((ag) => {
          const active = ag.id === activeAgent?.id;
          const Icon = STUDIO_ICON_MAP[ag.icon] || Bot;
          const badge = STUDIO_ACCENT_BADGE[ag.accent] || STUDIO_ACCENT_BADGE.brand;
          return (
            <motion.button
              key={ag.id}
              aria-pressed={active}
              type="button"
              whileHover={{ y: -1.5 }}
              whileTap={{ scale: 0.985 }}
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              onClick={() => {
                setSelectedAgentId(ag.id);
                setVisibilityFilter('all');
                setEditingEntryId(null);
              }}
              className={`relative overflow-hidden rounded-xl border p-2.5 text-left transition-colors ${
                active
                  ? 'border-[#2356D8] bg-[#EEF3FF]/65'
                  : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD] hover:shadow-[0_4px_12px_rgba(35,86,216,0.06)]'
              } ${!ag.enabled ? 'opacity-55' : ''}`}
            >
              {active && (
                <motion.span
                  layoutId={compact ? 'ai-cfg-drawer-agent-ring' : 'ai-cfg-admin-agent-ring'}
                  transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-[#2356D8]"
                />
              )}
              {active && (
                <motion.span
                  layoutId={compact ? 'ai-cfg-drawer-agent-bar' : 'ai-cfg-admin-agent-bar'}
                  transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#2356D8] to-[#4338CA]"
                />
              )}
              <div className="relative flex items-center gap-2">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg shadow-xs ${
                    active ? badge.active : badge.soft
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className={`min-w-0 flex-1 truncate font-bold ${active ? 'text-[#1D46B8]' : 'text-slate-900'}`}>
                  {ag.name}
                </span>
                {!ag.enabled && (
                  <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9.5px] font-medium text-slate-400">
                    停用
                  </span>
                )}
              </div>
              <div className="relative mt-2 flex items-center justify-between gap-2 text-[10.5px] text-slate-400">
                <span className="min-w-0 truncate">{ag.department}</span>
                <span className="shrink-0 rounded-full bg-[#F1F5F9] px-1.5 py-0.5 font-medium tabular-nums text-slate-500 ring-1 ring-inset ring-slate-200/70">
                  {(Array.isArray(ag.knowledgeItems) ? ag.knowledgeItems : []).length} 条
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Tab 内容区：空间连续过渡 */}
      <AnimatePresence mode="wait">
      {/* Tab 1：专属知识问答维护（薪酬构成、转正条件、报销标准等按公司自由改写） */}
      {tab === 'knowledge' && activeAgent && (
        <motion.div
          key={`knowledge-${activeAgent.id}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
        <SurfaceCard
          title={`${activeAgent.name} · 企业专属知识库`}
          icon={<BookOpen className="h-3.5 w-3.5" />}
          tone="brand"
          badge={`${activeKnowledgeItems.length} 条`}
          noPadding
          extra={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={reindexing}
                onClick={() => void handleReindexKnowledge()}
                className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98] disabled:opacity-60"
              >
                {reindexing ? (
                  <RefreshCw className="h-3 w-3 animate-spin text-[#2356D8]" />
                ) : (
                  <Database className="h-3 w-3 text-[#2356D8]" />
                )}
                {reindexing ? '重建索引中...' : '全量重建向量'}
              </button>
              <button
                type="button"
                onClick={addKnowledgeEntry}
                className="oa-btn-brand h-7 px-2.5 text-[11px] active:scale-[0.98]"
              >
                <Plus className="h-3 w-3" />
                新增知识问答
              </button>
            </div>
          }
        >
          {/* 全量向量重建实时进度反馈条 */}
          <AnimatePresence initial={false}>
            {reindexFeedback && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden border-b border-[#EDF2F7]"
              >
                <div
                  className={`px-3.5 py-2.5 sm:px-5 ${
                    reindexFeedback.status === 'done'
                      ? 'bg-emerald-50/55'
                      : reindexFeedback.status === 'error'
                      ? 'bg-amber-50/60'
                      : 'bg-[#F4F7FF]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-800">
                      {reindexFeedback.status === 'running' ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2356D8]" />
                      ) : reindexFeedback.status === 'done' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                      )}
                      <span className="truncate">{reindexFeedback.message}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-500">
                        {reindexFeedback.progress}%
                      </span>
                      {reindexFeedback.status !== 'running' && (
                        <button
                          type="button"
                          onClick={() => setReindexFeedback(null)}
                          className="rounded p-0.5 text-slate-400 hover:bg-white/80 hover:text-slate-700"
                          aria-label="关闭重建提示"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/90">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${reindexFeedback.progress}%` }}
                      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                      className={`h-full rounded-full ${
                        reindexFeedback.status === 'done'
                          ? 'bg-[#0F8A5F]'
                          : reindexFeedback.status === 'error'
                          ? 'bg-[#D97706]'
                          : 'bg-[#2356D8]'
                      }`}
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 可见范围快速筛选条 */}
          {activeKnowledgeItems.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD]/70 px-3.5 py-2 sm:px-5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400">可见范围</span>
                {(
                  [
                    { key: 'all', label: '全部', count: visibilityCounts.all },
                    { key: 'public', label: '全司公开', count: visibilityCounts.public },
                    { key: 'department', label: '部门可见', count: visibilityCounts.department },
                    { key: 'private', label: '仅本人', count: visibilityCounts.private },
                  ] as const
                ).map((item) => {
                  const active = visibilityFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={visibilityFilter === item.key} onClick={() => setVisibilityFilter(item.key)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition active:scale-[0.97] ${
                        active
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'bg-white text-slate-600 ring-1 ring-inset ring-[#E2E8F0] hover:text-slate-900'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="font-mono text-[10px] opacity-75 tabular-nums">{item.count}</span>
                    </button>
                  );
                })}
              </div>
              {visibilityFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setVisibilityFilter('all')}
                  className="text-[11px] font-medium text-[#2356D8] hover:underline"
                >
                  显示全部
                </button>
              )}
            </div>
          )}

          {filteredKnowledgeItems.length === 0 ? (
            <div className="px-5 py-8 text-center text-slate-400">
              {activeKnowledgeItems.length > 0
                ? '当前可见范围下暂无知识条目'
                : activeAgent.kind === 'personal'
                ? '个人助理默认实时联动个人待办、客户与商机，可按需补充常用话术知识。'
                : '暂无知识条目，点击右上角「新增知识问答」补充本部门制度。'}
            </div>
          ) : (
            <div className="divide-y divide-[#EDF2F7]">
              {filteredKnowledgeItems.map((entry) => {
                const expanded = editingEntryId === entry.id || filteredKnowledgeItems.length <= 2;
                const entryKeywords = Array.isArray(entry.keywords) ? entry.keywords : [];
                return (
                  <div
                    key={entry.id}
                    className={`transition-colors ${expanded ? 'bg-[#FAFBFD]/70' : 'hover:bg-[#FAFBFD]'}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 sm:px-5">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() =>
                          setEditingEntryId((cur) => (cur === entry.id ? null : entry.id))
                        }
                        className="group flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                            expanded ? 'rotate-180 text-[#2356D8]' : 'group-hover:text-slate-600'
                          }`}
                        />
                        <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                          {entry.category}
                        </span>
                        <span className="truncate text-[13px] font-bold text-slate-900 transition-colors group-hover:text-[#2356D8]">
                          {entry.title}
                        </span>
                      </button>

                      <div className="flex items-center gap-2">
                        {(() => {
                          const vis: AiKnowledgeVisibility = entry.visibility || 'public';
                          const meta = VISIBILITY_META[vis];
                          return (
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${meta.cls}`}
                            >
                              {meta.icon}
                              <span>{meta.label}</span>
                            </span>
                          );
                        })()}
                        <span className="hidden shrink-0 items-center rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-500 ring-1 ring-inset ring-slate-200/80 sm:inline-flex">
                          {entryKeywords.length} 个关键词
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingEntryId((cur) => (cur === entry.id ? null : entry.id))
                          }
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#EEF3FF]"
                        >
                          {expanded ? '收起' : '编辑'}
                        </button>
                        <button
                          type="button"
                          disabled={saving || deleting} onClick={() => setDeleteTarget({ kind: 'entry', id: entry.id, name: entry.title })}
                          className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          aria-label={`删除知识问答 ${entry.title}`} title="删除条目"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 收起态呈现一行规则摘要与触发关键词，方便一眼扫读 */}
                    {!expanded && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-3 pt-0 sm:px-11">
                        <p className="min-w-0 flex-1 truncate text-[11.5px] text-slate-500">
                          {(entry.answer || '').replace(/\n+/g, ' ')}
                        </p>
                        {entryKeywords.length > 0 && (
                          <div className="hidden shrink-0 items-center gap-1 md:flex">
                            {entryKeywords.slice(0, 4).map((kw) => (
                              <span
                                key={kw}
                                className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] text-slate-500"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="grid grid-cols-1 gap-3 border-t border-[#EDF2F7] bg-white px-3.5 py-4 sm:grid-cols-4 sm:px-5">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                知识标题
                              </label>
                              <input
                                ref={entryTitle}
                                autoFocus
                                onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest' })}
                                aria-label="问题标题" value={entry.title}
                                onChange={(e) =>
                                  updateKnowledgeEntry(entry.id, { title: e.target.value })
                                }
                                className="oa-input h-8 py-1"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                分类标签
                              </label>
                              <input
                                aria-label="分类" value={entry.category}
                                onChange={(e) =>
                                  updateKnowledgeEntry(entry.id, { category: e.target.value })
                                }
                                className="oa-input h-8 py-1"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                可见范围
                              </label>
                              <select
                                value={entry.visibility || 'public'}
                                onChange={(e) =>
                                  updateKnowledgeEntry(entry.id, {
                                    visibility: e.target.value as AiKnowledgeVisibility,
                                  })
                                }
                                className="oa-input h-8 py-1"
                              >
                                <option value="public">全司公开</option>
                                <option value="department">部门可见</option>
                                <option value="private">仅本人可见</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                触发关键词（逗号分隔）
                              </label>
                              <input
                                value={entryKeywords.join('，')}
                                onChange={(e) =>
                                  updateKnowledgeEntry(entry.id, {
                                    keywords: e.target.value
                                      .split(/[,，]/)
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  })
                                }
                                className="oa-input h-8 py-1"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                标准答复内容
                              </label>
                              <textarea
                                rows={5}
                                aria-label="回答" value={entry.answer}
                                onChange={(e) =>
                                  updateKnowledgeEntry(entry.id, { answer: e.target.value })
                                }
                                className="oa-input py-2 leading-relaxed"
                              />
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>

        {/* 知识问答命中测试 */}
        <div className="mt-4">
          <SurfaceCard
            title="知识问答命中测试"
            icon={<Search className="h-3.5 w-3.5" />}
            tone="emerald"
            badge={ragSourceLabel || undefined}
            extra={
              <div className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-0.5 text-[11px]">
                <button
                  type="button"
                  aria-pressed={ragScope === 'current'} onClick={() => setRagScope('current')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    ragScope === 'current'
                      ? 'bg-white text-[#1D46B8] shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  当前助理
                </button>
                <button
                  type="button"
                  aria-pressed={ragScope === 'all'} onClick={() => setRagScope('all')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    ragScope === 'all'
                      ? 'bg-white text-[#1D46B8] shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  全部
                </button>
              </div>
            }
          >
            <div className="space-y-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runRagPreview();
                }}
                className="flex flex-nowrap items-center gap-2"
              >
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={ragQuery}
                    ref={ragInput}
                    aria-label="测试知识检索"
                    onChange={(e) => { setRagQuery(e.target.value); clearPreview(); }}
                    placeholder="输入常见问法测试命中，如：转正条件..."
                    className="oa-input h-9 w-full pl-8 pr-7 text-xs sm:h-8"
                  />
                  {ragQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setRagQuery('');
                        clearPreview();
                        ragInput.current?.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!ragQuery.trim() || ragLoading}
                  className="oa-btn-brand min-h-[36px] shrink-0 whitespace-nowrap px-3 text-xs active:scale-[0.98] disabled:border-transparent disabled:bg-slate-200 disabled:bg-none disabled:text-slate-500 disabled:shadow-none disabled:opacity-100 sm:h-8 sm:min-h-0"
                >
                  {ragLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {ragLoading ? '检索中...' : '测试检索'}
                </button>
              </form>
              <div className="flex flex-wrap items-center gap-1.5">
                {['转正条件', '发薪日', '毛利红线', 'KCP验收'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    disabled={ragLoading}
                    onClick={() => void runRagPreview(sample)}
                    className="rounded-full border border-[#DCE3EE] bg-[#FAFBFD] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-[#2356D8] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {ragHits !== null && (
                ragHits.length === 0 ? (
                  <div className="border-t border-[#EDF2F7] py-5 text-center text-xs text-slate-400">
                    未命中匹配制度条目，建议补充对应知识问答或关键词
                  </div>
                ) : (
                  <div className="-mx-3.5 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] sm:-mx-5">
                    {ragHits.map((hit) => (
                      <div
                        key={`${hit.sourceType}-${hit.id}`}
                        className="flex flex-col items-start justify-between gap-2.5 px-3.5 py-2.5 transition hover:bg-[#FAFBFD] sm:flex-row sm:gap-3 sm:px-5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                hit.sourceType === 'knowledge'
                                  ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'bg-emerald-50 text-[#0F8A5F]'
                              }`}
                            >
                              {hit.sourceType === 'knowledge' ? hit.agentName : '企业公告库'}
                            </span>
                            <span className="text-xs font-bold text-slate-900">{hit.title}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-slate-500">
                            {hit.snippet}
                          </p>
                          {hit.matchedTerms.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {hit.matchedTerms.map((term) => (
                                <span
                                  key={term}
                                  className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] text-slate-500"
                                >
                                  命中：{term}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#0F8A5F] tabular-nums ring-1 ring-inset ring-emerald-200/80">
                            相关度 {hit.score}%
                          </span>
                          {hit.sourceType === 'knowledge' && hit.agentId && (
                            <button
                              type="button"
                              onClick={() => {
                                setVisibilityFilter('all');
                              setSelectedAgentId(hit.agentId!);
                                setEditingEntryId(hit.id);
                              }}
                              className="text-[11px] font-semibold text-[#2356D8] hover:underline"
                            >
                              定位编辑
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </SurfaceCard>
        </div>
        </motion.div>
      )}

      {/* Tab 2：人设、部门定位与推荐提问自定义 */}
      {tab === 'profile' && activeAgent && (
        <motion.div
          key={`profile-${activeAgent.id}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
        <SurfaceCard
          title={`${activeAgent.name} · 人设与快捷提问`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={activeAgent.enabled}
                onClick={() => updateAgent(activeAgent.id, { enabled: !activeAgent.enabled })}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                  activeAgent.enabled
                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {activeAgent.enabled && <Check className="h-3 w-3" />}
                {activeAgent.enabled ? '已启用' : '已停用'}
              </button>
              {!activeAgent.builtIn && (
                <button
                  type="button"
                  disabled={saving || deleting} onClick={() => setDeleteTarget({ kind: 'agent', id: activeAgent.id, name: activeAgent.name })}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626] transition hover:bg-rose-100"
                >
                  删除助理
                </button>
              )}
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">数字助理名称</label>
              <input
                aria-label="助理名称" value={activeAgent.name}
                onChange={(e) => updateAgent(activeAgent.id, { name: e.target.value })}
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">归属部门（权限范围）</label>
              <select
                value={activeAgent.deptId || ''}
                onChange={(e) => {
                  const nextDeptId = e.target.value;
                  const matched = deptOptions.find((d) => d.id === nextDeptId);
                  updateAgent(activeAgent.id, {
                    deptId: nextDeptId,
                    ...(matched && (!activeAgent.department || activeAgent.department === '自定义部门')
                      ? { department: matched.name }
                      : {}),
                  });
                }}
                className="oa-input"
              >
                <option value="">全司通用（不限部门）</option>
                {activeAgent.deptId &&
                  !deptOptions.some((d) => d.id === activeAgent.deptId) && (
                    <option value={activeAgent.deptId}>{activeAgent.deptId}</option>
                  )}
                {deptOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">部门展示标签</label>
              <input
                aria-label="部门标签" value={activeAgent.department}
                onChange={(e) => updateAgent(activeAgent.id, { department: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block font-medium text-slate-600">职责一句话简介</label>
              <input
                aria-label="职责简介" value={activeAgent.tagline}
                onChange={(e) => updateAgent(activeAgent.id, { tagline: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block font-medium text-slate-600">欢迎开场白</label>
              <textarea
                rows={2}
                aria-label="欢迎语" value={activeAgent.welcomeMessage}
                onChange={(e) => updateAgent(activeAgent.id, { welcomeMessage: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="font-medium text-slate-600">角色人设提示词</label>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                  <Check className="h-2.5 w-2.5" />
                  对话实时生效
                </span>
              </div>
              <textarea
                rows={3}
                aria-label="人设提示词" value={activeAgent.systemPrompt}
                onChange={(e) => updateAgent(activeAgent.id, { systemPrompt: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block font-medium text-slate-600">
                快捷推荐提问（每行一条）
              </label>
              <textarea
                rows={4}
                value={activeQuickPrompts.join('\n')}
                onChange={(e) =>
                  updateAgent(activeAgent.id, {
                    quickPrompts: e.target.value
                      .split('\n')
                      .map((l) => l.trim())
                      .filter(Boolean),
                  })
                }
                className="oa-input"
              />
            </div>
          </div>
        </SurfaceCard>
        </motion.div>
      )}

      {/* Tab 3：大模型接口与企业数据源开关 */}
      {tab === 'llm' && (
        <motion.div
          key="llm-settings"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
        <SurfaceCard title="推理模式与模型接口配置" icon={<Cpu className="h-3.5 w-3.5" />} tone="brand">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.99 }}
                onClick={() =>
                  setDraft((p) => ({ ...p, llm: { ...p.llm, mode: 'local_rag' } }))
                }
                className={`rounded-xl border p-3.5 text-left transition ${
                  draft.llm.mode === 'local_rag'
                    ? 'border-[#2356D8] bg-[#EEF3FF]/65 ring-1 ring-[#2356D8]'
                    : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
                }`}
              >
                <div className="font-bold text-slate-900">企业内置知识与业务引擎（默认）</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  直连企业自定义知识库、公告制度与实时 OA 业务数据
                </div>
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.99 }}
                onClick={() =>
                  setDraft((p) => ({ ...p, llm: { ...p.llm, mode: 'custom_api' } }))
                }
                className={`rounded-xl border p-3.5 text-left transition ${
                  draft.llm.mode === 'custom_api'
                    ? 'border-[#2356D8] bg-[#EEF3FF]/65 ring-1 ring-[#2356D8]'
                    : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
                }`}
              >
                <div className="font-bold text-slate-900">对接外部 / 私有化大模型 API</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  支持 OpenAI 兼容协议（DeepSeek / 通义千问 / 私有化部署模型）
                </div>
              </motion.button>
            </div>

            <AnimatePresence initial={false}>
              {draft.llm.mode === 'custom_api' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  {modelError && (
                    <div
                      role="status"
                      className="mb-2.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#B45309]"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{modelError}</span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3.5 pt-1 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">接口地址</label>
                      <input
                        aria-label="接口地址" value={draft.llm.endpointUrl}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, llm: { ...p.llm, endpointUrl: e.target.value } }))
                        }
                        placeholder="请输入模型接口地址"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">模型名称</label>
                      <input
                        aria-label="模型名称" value={draft.llm.modelName}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, llm: { ...p.llm, modelName: e.target.value } }))
                        }
                        placeholder="如 deepseek-chat / qwen-max"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label className="font-medium text-slate-600">API Key</label>
                        {hasSavedApiKey && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                            <Lock className="h-2.5 w-2.5" />
                            已保存 {MASKED_API_KEY}
                            <button
                              type="button"
                              onClick={() => {
                                setClearApiKeyFlag(true);
                                setNewApiKeyInput('');
                              }}
                              aria-label="清除已保存密钥" title="清除已保存密钥"
                              className="ml-0.5 rounded-full text-emerald-700 hover:text-[#DC2626]"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="password"
                          autoComplete="new-password"
                          aria-label="API Key" value={newApiKeyInput}
                          onChange={(e) => {
                            setNewApiKeyInput(e.target.value);
                            if (clearApiKeyFlag) setClearApiKeyFlag(false);
                          }}
                          placeholder={
                            hasSavedApiKey
                              ? `已配置 ${MASKED_API_KEY}，输入新密钥可覆盖`
                              : '请输入密钥'
                          }
                          className="oa-input pl-8 font-mono"
                        />
                      </div>
                      {clearApiKeyFlag && (
                        <div role="status" className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
                          保存后将清除密钥
                          <button type="button" className="font-medium text-[#2356D8]" onClick={() => setClearApiKeyFlag(false)}>撤销清除</button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#EDF2F7] pt-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">允许内网私有化地址</div>
                      <div className="text-[11px] text-slate-400">
                        开启后允许连接局域网或本机部署的模型服务（如 10.x / 192.168.x / 127.0.0.1）
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="允许内网私有化地址" aria-checked={Boolean(draft.llm.allowPrivateNetwork)}
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          llm: { ...p.llm, allowPrivateNetwork: !p.llm.allowPrivateNetwork },
                        }))
                      }
                      className={`relative flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                        draft.llm.allowPrivateNetwork ? 'justify-end bg-[#2356D8]' : 'justify-start bg-slate-300'
                      }`}
                    >
                      <motion.span
                        layout
                        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                        className="h-4 w-4 rounded-full bg-white shadow-sm"
                      />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">自动检索公司「公告与知识库」</div>
                  <div className="text-[11px] text-slate-400">新发布的行政/人事/业务制度自动纳入问答范围</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="自动检索公告与知识库" aria-checked={Boolean(draft.llm.includeCompanyArticles)}
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      llm: { ...p.llm, includeCompanyArticles: !p.llm.includeCompanyArticles },
                    }))
                  }
                  className={`relative flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                    draft.llm.includeCompanyArticles ? 'justify-end bg-[#2356D8]' : 'justify-start bg-slate-300'
                  }`}
                >
                  <motion.span
                    layout
                    transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                    className="h-4 w-4 rounded-full bg-white shadow-sm"
                  />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">授权读取个人与部门实时业务数据</div>
                  <div className="text-[11px] text-slate-400">按账号权限汇总待办审批、项目进度、客户与资产</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="读取实时业务数据" aria-checked={Boolean(draft.llm.includeLiveBusinessData)}
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      llm: { ...p.llm, includeLiveBusinessData: !p.llm.includeLiveBusinessData },
                    }))
                  }
                  className={`relative flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                    draft.llm.includeLiveBusinessData ? 'justify-end bg-[#2356D8]' : 'justify-start bg-slate-300'
                  }`}
                >
                  <motion.span
                    layout
                    transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                    className="h-4 w-4 rounded-full bg-white shadow-sm"
                  />
                </button>
              </div>
            </div>
          </div>
        </SurfaceCard>
        </motion.div>
      )}
      </AnimatePresence>

      {/* 手机端吸底快捷保存栏（全宽齐平，避免与顶部按钮重复） */}
      <div className="sticky bottom-0 z-20 -mx-4 mt-4 flex items-center gap-2 border-t border-[#E2E8F0] bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-4px_14px_rgba(15,23,42,0.06)] backdrop-blur-md sm:hidden">
        <button
          type="button"
          onClick={() => {
            aiAssistantApi.clearSessionCustomApiKey();
            if (isRemoteApiMode()) setDraft(sanitizeDraftConfig(cloneAiPlatformConfig(saved)));
            else {
              resetAiPlatformConfig();
              setDraft(sanitizeDraftConfig(cloneAiPlatformConfig(INITIAL_AI_PLATFORM_CONFIG)));
            }
            setNewApiKeyInput('');
            setClearApiKeyFlag(false);
          }}
          title={isRemoteApiMode() ? '撤销编辑' : '恢复默认'}
          aria-label={isRemoteApiMode() ? '撤销编辑' : '恢复默认'}
          className="oa-btn-ghost flex h-9 w-9 shrink-0 items-center justify-center p-0 text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={addDepartmentAgent}
          className="oa-btn-subtle min-h-[36px] shrink-0 px-3 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          新建助理
        </button>
        <motion.button
          type="button"
          disabled={saving || Boolean(modelError)}
          whileTap={{ scale: 0.97 }}
          onClick={() => void handleSave()}
          className="oa-btn-brand min-h-[36px] flex-1 justify-center px-4 text-xs disabled:opacity-60"
        >
          {savedFlash ? (
            <>
              <Check className="h-3.5 w-3.5" />
              已保存生效
            </>
          ) : (
            <>
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中...' : '保存并生效'}
            </>
          )}
        </motion.button>
      </div>
    </div>
  );
};

interface AiAgentConfigDrawerProps {
  open: boolean;
  onClose: () => void;
  initialAgentId?: string;
}

export const AiAgentConfigDrawer: React.FC<AiAgentConfigDrawerProps> = ({
  open,
  onClose,
  initialAgentId,
}) => (
  <Drawer
    open={open}
    onClose={onClose}
    title="AI 数字助理与知识库配置"
    badge={
      <span className="hidden items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] sm:inline-flex">
        <Bot className="h-3 w-3" />
        自定义制度问答
      </span>
    }
    tone="brand"
    widthClass="max-w-5xl"
  >
    <AiAgentConfigPanel initialAgentId={initialAgentId} compact onSaved={onClose} />
  </Drawer>
);
