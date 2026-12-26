import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Bot,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  Compass,
  Cpu,
  PackageCheck,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { SegmentedTabs, SurfaceCard } from '@/components/ui/StripeKit';
import {
  INITIAL_AI_PLATFORM_CONFIG,
  cloneAiPlatformConfig,
  type AiAgentProfile,
  type AiKnowledgeEntry,
  type AiPlatformConfig,
} from '@/config/aiAgents';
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
  const { aiPlatformConfig, updateAiPlatformConfig, resetAiPlatformConfig } = useOAStore();

  const [draft, setDraft] = useState<AiPlatformConfig>(() =>
    cloneAiPlatformConfig(aiPlatformConfig)
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    initialAgentId || aiPlatformConfig.agents[1]?.id || aiPlatformConfig.agents[0]?.id || ''
  );
  const [tab, setTab] = useState<'knowledge' | 'profile' | 'llm'>('knowledge');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setDraft(cloneAiPlatformConfig(aiPlatformConfig));
  }, [aiPlatformConfig]);

  useEffect(() => {
    if (initialAgentId) setSelectedAgentId(initialAgentId);
  }, [initialAgentId]);

  const activeAgent =
    draft.agents.find((a) => a.id === selectedAgentId) || draft.agents[0];

  const updateAgent = (agentId: string, patch: Partial<AiAgentProfile>) => {
    setDraft((prev) => ({
      ...prev,
      agents: prev.agents.map((a) => (a.id === agentId ? { ...a, ...patch } : a)),
    }));
  };

  const addDepartmentAgent = () => {
    const id = `agent-custom-${Date.now()}`;
    const newAgent: AiAgentProfile = {
      id,
      kind: 'department',
      name: `自定义部门助理 ${draft.agents.length}`,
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
          answer: '请在此维护贵司该部门的具体制度、标准话术或操作指引，保存后员工提问即刻生效。',
          updatedAt: getTodayStr(),
        },
      ],
    };
    setDraft((prev) => ({ ...prev, agents: [...prev.agents, newAgent] }));
    setSelectedAgentId(id);
    setTab('profile');
  };

  const removeAgent = (agentId: string) => {
    const nextAgents = draft.agents.filter((a) => a.id !== agentId || a.builtIn);
    setDraft((prev) => ({ ...prev, agents: nextAgents }));
    if (selectedAgentId === agentId) {
      setSelectedAgentId(nextAgents[0]?.id || '');
    }
  };

  const addKnowledgeEntry = () => {
    if (!activeAgent) return;
    const entry: AiKnowledgeEntry = {
      id: `kb-${Date.now()}`,
      category: '制度问答',
      title: '新增自定义制度问答',
      keywords: ['制度', '规定'],
      answer: '请输入详细解答内容，支持分点换行展示...',
      updatedAt: getTodayStr(),
    };
    updateAgent(activeAgent.id, {
      knowledgeItems: [entry, ...activeAgent.knowledgeItems],
    });
    setEditingEntryId(entry.id);
  };

  const updateKnowledgeEntry = (entryId: string, patch: Partial<AiKnowledgeEntry>) => {
    if (!activeAgent) return;
    updateAgent(activeAgent.id, {
      knowledgeItems: activeAgent.knowledgeItems.map((k) =>
        k.id === entryId ? { ...k, ...patch, updatedAt: getTodayStr() } : k
      ),
    });
  };

  const deleteKnowledgeEntry = (entryId: string) => {
    if (!activeAgent) return;
    updateAgent(activeAgent.id, {
      knowledgeItems: activeAgent.knowledgeItems.filter((k) => k.id !== entryId),
    });
    if (editingEntryId === entryId) setEditingEntryId(null);
  };

  const handleSave = () => {
    updateAiPlatformConfig(() => cloneAiPlatformConfig(draft));
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1600);
    onSaved?.();
  };

  return (
    <div className={compact ? 'space-y-4 text-xs' : 'space-y-4 p-6 text-xs'}>
      {/* 顶部保存与切换工具条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <SegmentedTabs
          layoutId={compact ? 'ai-cfg-drawer-tab' : 'ai-cfg-admin-tab'}
          value={tab}
          onChange={(v) => setTab(v as typeof tab)}
          options={[
            {
              value: 'knowledge',
              label: '专属知识库 QA',
              count: activeAgent?.knowledgeItems.length || 0,
            },
            { value: 'profile', label: '人设与快捷提问' },
            { value: 'llm', label: '模型与数据接入' },
          ]}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addDepartmentAgent}
            className="oa-btn-subtle h-8 px-2.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新建部门助理
          </button>
          <button
            type="button"
            onClick={() => {
              resetAiPlatformConfig();
              setDraft(cloneAiPlatformConfig(INITIAL_AI_PLATFORM_CONFIG));
            }}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            恢复默认
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={handleSave}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            {savedFlash ? (
              <>
                <Check className="h-3.5 w-3.5" />
                已保存生效
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                保存并生效
              </>
            )}
          </motion.button>
        </div>
      </div>

      {/* 智能体横向选择器（与对话工作台完全一致的语义图标与状态指示） */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {draft.agents.map((ag) => {
          const active = ag.id === activeAgent?.id;
          const Icon = STUDIO_ICON_MAP[ag.icon] || Bot;
          const badge = STUDIO_ACCENT_BADGE[ag.accent] || STUDIO_ACCENT_BADGE.brand;
          return (
            <motion.button
              key={ag.id}
              type="button"
              whileHover={{ y: -1.5 }}
              whileTap={{ scale: 0.985 }}
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              onClick={() => {
                setSelectedAgentId(ag.id);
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
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                    ag.enabled ? 'bg-[#0F8A5F]' : 'bg-slate-300'
                  }`}
                />
              </div>
              <div className="relative mt-2 flex items-center justify-between text-[10.5px] text-slate-400">
                <span className="truncate">{ag.department}</span>
                <span className="shrink-0 rounded bg-[#F1F5F9] px-1.5 py-0.2 font-medium tabular-nums text-slate-500">
                  {ag.knowledgeItems.length}条
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Tab 内容区：空间连续过渡 */}
      <AnimatePresence mode="wait">
      {/* Tab 1：专属知识库 QA 维护（薪酬构成、转正条件、报销标准等按公司自由改写） */}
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
          badge={`${activeAgent.knowledgeItems.length} 条`}
          extra={
            <button
              type="button"
              onClick={addKnowledgeEntry}
              className="oa-btn-brand h-7 px-2.5 text-[11px]"
            >
              <Plus className="h-3 w-3" />
              新增知识问答
            </button>
          }
        >
          {activeAgent.knowledgeItems.length === 0 ? (
            <div className="py-8 text-center text-slate-400">
              {activeAgent.kind === 'personal'
                ? '个人助理默认实时联动个人待办、客户与商机，可按需补充常用话术知识。'
                : '暂无知识条目，点击右上角「新增知识问答」补充本部门制度。'}
            </div>
          ) : (
            <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
              {activeAgent.knowledgeItems.map((entry) => {
                const expanded = editingEntryId === entry.id || activeAgent.knowledgeItems.length <= 2;
                return (
                  <div
                    key={entry.id}
                    className={`transition-colors ${expanded ? 'bg-[#FAFBFD]/70' : 'hover:bg-[#FAFBFD]'}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
                      <button
                        type="button"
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
                        <span className="hidden text-[10.5px] text-slate-400 tabular-nums sm:inline">
                          {entry.keywords.length} 个关键词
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
                          onClick={() => deleteKnowledgeEntry(entry.id)}
                          className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          title="删除条目"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 收起态呈现一行规则摘要与触发关键词，方便一眼扫读 */}
                    {!expanded && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-9 pb-3 pt-0">
                        <p className="min-w-0 flex-1 truncate text-[11.5px] text-slate-500">
                          {entry.answer.replace(/\n+/g, ' ')}
                        </p>
                        {entry.keywords.length > 0 && (
                          <div className="hidden shrink-0 items-center gap-1 md:flex">
                            {entry.keywords.slice(0, 4).map((kw) => (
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
                          <div className="grid grid-cols-1 gap-3 border-t border-[#EDF2F7] bg-white px-4 py-3.5 sm:grid-cols-3">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                知识标题
                              </label>
                              <input
                                value={entry.title}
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
                                value={entry.category}
                                onChange={(e) =>
                                  updateKnowledgeEntry(entry.id, { category: e.target.value })
                                }
                                className="oa-input h-8 py-1"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                触发关键词（逗号分隔）
                              </label>
                              <input
                                value={entry.keywords.join('，')}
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
                            <div className="sm:col-span-3">
                              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                                标准答复内容
                              </label>
                              <textarea
                                rows={5}
                                value={entry.answer}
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
                  onClick={() => removeAgent(activeAgent.id)}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626] transition hover:bg-rose-100"
                >
                  删除助理
                </button>
              )}
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">数字助理名称</label>
              <input
                value={activeAgent.name}
                onChange={(e) => updateAgent(activeAgent.id, { name: e.target.value })}
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">归属部门</label>
              <input
                value={activeAgent.department}
                onChange={(e) => updateAgent(activeAgent.id, { department: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">职责一句话简介</label>
              <input
                value={activeAgent.tagline}
                onChange={(e) => updateAgent(activeAgent.id, { tagline: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">欢迎开场白</label>
              <textarea
                rows={2}
                value={activeAgent.welcomeMessage}
                onChange={(e) => updateAgent(activeAgent.id, { welcomeMessage: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">
                角色人设提示词（System Prompt）
              </label>
              <textarea
                rows={2}
                value={activeAgent.systemPrompt}
                onChange={(e) => updateAgent(activeAgent.id, { systemPrompt: e.target.value })}
                className="oa-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">
                快捷推荐提问（每行一条）
              </label>
              <textarea
                rows={4}
                value={activeAgent.quickPrompts.join('\n')}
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
                  <div className="grid grid-cols-1 gap-3.5 pt-1 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">接口地址（Endpoint）</label>
                      <input
                        value={draft.llm.endpointUrl}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, llm: { ...p.llm, endpointUrl: e.target.value } }))
                        }
                        placeholder="https://api.deepseek.com/v1/chat/completions"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">模型名称</label>
                      <input
                        value={draft.llm.modelName}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, llm: { ...p.llm, modelName: e.target.value } }))
                        }
                        placeholder="deepseek-chat"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">API Key</label>
                      <input
                        type="password"
                        value={draft.llm.apiKey}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, llm: { ...p.llm, apiKey: e.target.value } }))
                        }
                        placeholder="sk-..."
                        className="oa-input font-mono"
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] px-4">
              <div className="flex items-center justify-between py-3">
                <div>
                  <div className="font-semibold text-slate-900">自动检索公司「公告与知识库」</div>
                  <div className="text-[11px] text-slate-400">新发布的行政/人事/业务制度自动纳入问答范围</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      llm: { ...p.llm, includeCompanyArticles: !p.llm.includeCompanyArticles },
                    }))
                  }
                  className={`relative flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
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
              <div className="flex items-center justify-between py-3">
                <div>
                  <div className="font-semibold text-slate-900">授权读取个人与部门实时业务数据</div>
                  <div className="text-[11px] text-slate-400">按账号权限汇总待办审批、项目进度、客户与资产</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      llm: { ...p.llm, includeLiveBusinessData: !p.llm.includeLiveBusinessData },
                    }))
                  }
                  className={`relative flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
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
      <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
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
