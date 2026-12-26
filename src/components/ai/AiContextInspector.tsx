import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Check,
  FileCheck2,
  Loader2,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { SegmentedTabs } from '@/components/ui/StripeKit';
import { BarList, CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import type { AiAgentProfile } from '@/config/aiAgents';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { WorkflowTaskItem } from '@/types/oa';

const HR_CHECK_ITEMS = [
  { id: 'c1', label: '培训与保密测验 ≥ 80 分' },
  { id: 'c2', label: '试用期目标任务书达成' },
  { id: 'c3', label: '考勤合规 · 日报 ≥ 90%' },
  { id: 'c4', label: '导师与主管评定 B 级+' },
];

interface AiContextInspectorProps {
  activeAgent: AiAgentProfile;
  myTodos: WorkflowTaskItem[];
  todoCount?: number;
  todoError: boolean;
  probationChecked: string[];
  onToggleProbationCheck: (id: string) => void;
  onAskPrompt: (prompt: string) => void;
  onOpenConfig: () => void;
  mode?: 'sidebar' | 'drawer';
  onClose?: () => void;
}

export const AiContextInspector: React.FC<AiContextInspectorProps> = ({
  activeAgent,
  myTodos,
  todoCount,
  todoError,
  probationChecked,
  onToggleProbationCheck,
  onAskPrompt,
  onOpenConfig,
  mode = 'sidebar',
  onClose,
}) => {
  const navigate = useNavigate();
  const {
    user,
    visibleProjects,
    visibleAssets,
    visibleSalesTargets,
    channels,
    hubData,
    methodologyConfig,
    openTaskDetail,
    launchHrConversionWorkflow,
  } = useOAStore();

  const remote = isRemoteApiMode();
  const [tab, setTab] = useState<'overview' | 'knowledge'>('overview');
  const [kbQuery, setKbQuery] = useState('');
  const [hrLaunching, setHrLaunching] = useState(false);
  const hrChecked = probationChecked;
  const toggleHrCheck = onToggleProbationCheck;

  const targetMetrics = useMemo(() => {
    const targetWan =
      visibleSalesTargets.reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0);
    const contracts = hubData.salesContracts || [];
    const channelWan = channels.reduce((s, c) => s + (c.actualAmount || 0), 0);
    const signedWan =
      contracts.length > 0
        ? contracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000 + channelWan
        : visibleProjects
            .filter((p) => p.projectStatus === '签约')
            .reduce((s, p) => s + p.expectedAmount, 0) / 10000 + channelWan;
    const pct = targetWan > 0 ? Math.min(100, Math.round((signedWan / targetWan) * 100)) : 0;
    const rawPct = targetWan > 0 ? Number(((signedWan / targetWan) * 100).toFixed(1)) : 0;
    return { targetWan, signedWan, pct, rawPct };
  }, [visibleSalesTargets, visibleProjects, hubData.salesContracts, channels]);

  const stageBarItems = useMemo(() => {
    const map = new Map<string, { count: number; amountWan: number }>();
    visibleProjects
      .filter((p) => p.projectStatus === '跟单中')
      .forEach((p) => {
        const cur = map.get(p.stage) || { count: 0, amountWan: 0 };
        cur.count += 1;
        cur.amountWan += p.expectedAmount / 10000;
        map.set(p.stage, cur);
      });
    return Array.from(map.entries())
      .sort((a, b) => b[1].amountWan - a[1].amountWan)
      .slice(0, 5)
      .map(([stage, v]) => ({
        label: stage,
        value: v.amountWan,
        displayValue: `¥${v.amountWan.toFixed(0)}万`,
        badge: `${v.count}个`,
        color: '#2356D8',
      }));
  }, [visibleProjects]);

  const pocProjects = useMemo(
    () =>
      visibleProjects
        .filter((p) => p.projectStatus === '跟单中' && (p.stage === '方案评估' || p.stage === '需求挖掘'))
        .slice(0, 4),
    [visibleProjects]
  );

  const expiringAssetsAll = useMemo(
    () =>
      visibleAssets.filter((a) => a.status === '即将过保' || a.status === '已过保'),
    [visibleAssets]
  );

  const pendingPricesAll = useMemo(
    () =>
      (hubData.priceApproval || []).filter(
        (r) => r.status !== '已通过' && r.status !== '已完成'
      ),
    [hubData.priceApproval]
  );

  const knowledgeItems = useMemo(
    () => (Array.isArray(activeAgent.knowledgeItems) ? activeAgent.knowledgeItems : []),
    [activeAgent.knowledgeItems]
  );

  const filteredKnowledge = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    if (!q) return knowledgeItems;
    return knowledgeItems.filter(
      (k) =>
        (k.title || '').toLowerCase().includes(q) ||
        (k.category || '').toLowerCase().includes(q) ||
        (Array.isArray(k.keywords) ? k.keywords : []).some((kw) => kw.toLowerCase().includes(q))
    );
  }, [knowledgeItems, kbQuery]);

  const hrPct = Math.round((hrChecked.length / HR_CHECK_ITEMS.length) * 100);
  const isDrawer = mode === 'drawer';

  return (
    <motion.aside
      initial={isDrawer ? { x: '100%' } : { width: 0, opacity: 0 }}
      animate={isDrawer ? { x: 0 } : { width: 300, opacity: 1 }}
      exit={isDrawer ? { x: '100%' } : { width: 0, opacity: 0 }}
      transition={
        isDrawer
          ? { type: 'spring', stiffness: 430, damping: 38 }
          : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
      }
      className={
        isDrawer
          ? 'relative z-10 flex h-[100dvh] w-full max-w-[340px] shrink-0 flex-col overflow-hidden border-l border-[#DCE3EE] bg-[#FAFBFD] pt-[env(safe-area-inset-top)] shadow-[-14px_0_40px_rgba(15,23,42,0.16)]'
          : 'hidden h-full shrink-0 flex-col overflow-hidden border-l border-[#E2E8F0] bg-[#FAFBFD] xl:flex'
      }
    >
      {/* 顶部等高 50px 分段切换条 */}
      <div className="flex h-[50px] shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white/88 px-3 backdrop-blur-md">
        {activeAgent.kind === 'personal' && knowledgeItems.length === 0 ? (
          <span className="text-xs font-bold text-slate-900">实时业务速览</span>
        ) : (
          <SegmentedTabs
            layoutId={isDrawer ? 'ai-inspector-drawer-tab' : 'ai-inspector-tab'}
            value={tab}
            onChange={(v) => setTab(v as 'overview' | 'knowledge')}
            options={[
              { value: 'overview', label: remote && activeAgent.kind === 'department' && activeAgent.id !== 'agent-hr-admin' ? '常用提问' : '业务速览' },
              {
                value: 'knowledge',
                label: '制度词条',
                count: knowledgeItems.length,
              },
            ]}
          />
        )}
        {isDrawer && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭参考面板"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#F3F6FA] hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 内容区：单层白卡 + 细分割线，拒绝过度套娃 */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <AnimatePresence mode="wait">
          {tab === 'overview' ? (
            <motion.div
              key={`ov-${activeAgent.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="space-y-3"
            >
              {remote && activeAgent.kind !== 'personal' && activeAgent.id !== 'agent-hr-admin' && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900">{activeAgent.department}</div>
                  {activeAgent.quickPrompts.map((prompt) => (
                    <button key={prompt} type="button" onClick={() => onAskPrompt(prompt)}
                      className="block w-full rounded-lg border border-[#E2E8F0] bg-white p-3 text-left text-xs text-slate-700 hover:text-[#2356D8]">
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
              {/* 1. 行政人事智能体：转正自检环 + 薪酬占比 + 新人节奏 */}
              {activeAgent.id === 'agent-hr-admin' && (
                <>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">转正条件自检</span>
                      <span className="text-[10.5px] font-semibold tabular-nums text-[#0F8A5F]">
                        {hrChecked.length} / {HR_CHECK_ITEMS.length} 达标
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      <RingGauge
                        value={hrPct}
                        size={50}
                        strokeWidth={4.5}
                        color={hrPct === 100 ? '#0F8A5F' : '#2356D8'}
                        label={`${hrPct}%`}
                      />
                      <div className="min-w-0 flex-1 text-[11px] leading-relaxed text-slate-500">
                        {remote ? '请逐项核对转正条件' : '到期前 15 个工作日提交申请，全部达标即可发起线上审批。'}
                      </div>
                    </div>
                    <div className="mt-2.5 space-y-1.5">
                      {HR_CHECK_ITEMS.map((item) => {
                        const done = hrChecked.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleHrCheck(item.id)}
                            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                              done
                                ? 'bg-emerald-50/75 font-medium text-[#0F8A5F]'
                                : 'bg-[#F8FAFC] text-slate-600 hover:bg-[#EEF3FF]'
                            }`}
                          >
                            <span
                              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded ${
                                done ? 'bg-[#0F8A5F] text-white' : 'border border-slate-300 bg-white'
                              }`}
                            >
                              {done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={remote || hrLaunching || hrPct !== 100}
                      onClick={async () => {
                        if (hrLaunching) return;
                        setHrLaunching(true);
                        try {
                          await launchHrConversionWorkflow();
                        } finally {
                          setHrLaunching(false);
                        }
                      }}
                      className="oa-btn-brand mt-3 h-8 w-full justify-center text-[11.5px] disabled:opacity-60"
                    >
                      {hrLaunching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {remote ? '转正申请暂未开通' : hrLaunching ? '提交中...' : '发起试用期转正申请'}
                    </button>
                  </div>

                  {!remote && <>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">薪酬构成参考</span>
                      <button
                        type="button"
                        onClick={() => onAskPrompt('我的薪酬是怎么构成的？每月几号发薪？')}
                        className="text-[10.5px] font-semibold text-[#2356D8] hover:underline"
                      >
                        交互试算 →
                      </button>
                    </div>
                    <CategoryBar
                      height={8}
                      segments={[
                        { label: '固定薪资', value: 75, color: '#2356D8', displayValue: '' },
                        { label: '绩效/提成', value: 18, color: '#0F8A5F', displayValue: '' },
                        { label: '常规补贴', value: 7, color: '#0E7490', displayValue: '' },
                      ]}
                    />
                  </div>

                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <CalendarClock className="h-3.5 w-3.5 text-[#0F8A5F]" />
                      <span>人事常用速查</span>
                    </div>
                    <div className="divide-y divide-[#EDF2F7] text-[11.5px]">
                      {[
                        { k: '发薪日期', v: '每月 10 日', q: '我的薪酬是怎么构成的？每月几号发薪？' },
                        { k: '弹性考勤', v: '09:00–18:00', q: '请假、出差和费用报销怎么走流程？' },
                        { k: '新人 30 天', v: '3 阶段通关', q: '我是新来的员工，入职前 30 天要完成哪些事？' },
                        { k: '用印办理', v: '4 小时办结', q: '合同用印、公章借用怎么办理？' },
                      ].map((row) => (
                        <button
                          key={row.k}
                          type="button"
                          onClick={() => onAskPrompt(row.q)}
                          className="group flex w-full items-center justify-between py-2 text-left transition hover:text-[#2356D8]"
                        >
                          <span className="text-slate-500">{row.k}</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-800 group-hover:text-[#2356D8]">
                            {row.v}
                            <ArrowUpRight className="h-3 w-3 text-slate-300 group-hover:text-[#2356D8]" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  </>}
                </>
              )}

              {/* 2. 个人专属助理：实时业绩环 + 待办直达审批 */}
              {activeAgent.kind === 'personal' && (
                <>
                  {!remote && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">年度业绩达成</span>
                      <button
                        type="button"
                        onClick={() => onAskPrompt('我的业绩目标达成怎么样？还差多少？')}
                        className="text-[10.5px] font-semibold text-[#2356D8] hover:underline"
                      >
                        缺口分析 →
                      </button>
                    </div>
                    {!targetMetrics.targetWan ? <span className="text-xs text-slate-500">暂无年度目标</span> :
                    <div className="flex items-center gap-3.5">
                      <RingGauge
                        value={targetMetrics.pct}
                        size={56}
                        strokeWidth={5}
                        label={`${Math.round(targetMetrics.rawPct)}%`}
                        color={targetMetrics.rawPct >= 80 ? '#0F8A5F' : '#2356D8'}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[12.5px] font-bold tabular-nums text-slate-900">
                          ¥{targetMetrics.signedWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万
                        </div>
                        <div className="text-[11px] tabular-nums text-slate-400">
                          年度目标 ¥{targetMetrics.targetWan.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}万
                        </div>
                      </div>
                    </div>}
                  </div>

                  )}
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">我的待办审批</span>
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#DC2626]">
                        {todoCount == null ? '—' : todoCount + ' 项'}
                      </span>
                    </div>
                    {todoCount == null ? (
                      <div className="py-3 text-center text-[11px] text-slate-500">
                        {todoError ? '待办加载失败' : '正在加载待办…'}
                      </div>
                    ) : myTodos.length === 0 ? (
                      <div className="py-3 text-center text-[11px] text-slate-400">待办已全部清零</div>
                    ) : (
                      <div className="divide-y divide-[#EDF2F7]">
                        {myTodos.slice(0, 4).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => openTaskDetail(t)}
                            className="group flex min-h-[42px] w-full items-start gap-2 py-2 text-left transition hover:text-[#2356D8]"
                          >
                            <FileCheck2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[11.5px] font-semibold text-slate-800 group-hover:text-[#2356D8]">
                                {t.title}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {t.templateName} · {t.initiator}
                              </div>
                            </div>
                          </button>
                        ))}
                        {todoCount != null && todoCount > 4 && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose?.();
                              navigate('/workflow-center/my-unfinished-workitem');
                            }}
                            className="mt-1 flex min-h-[34px] w-full items-center justify-center gap-1 pt-2 text-[11.5px] font-semibold text-[#2356D8] hover:underline"
                          >
                            <span>查看全部 {todoCount} 项待办</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* 3. 销售部数字助理：商机阶段分布 BarList + 方法论摘要 */}
              {!remote && activeAgent.id === 'agent-sales' && (
                <>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">在跟商机阶段分布</span>
                      <button
                        type="button"
                        onClick={() => onAskPrompt('哪些项目停留超期需要开分析会？')}
                        className="text-[10.5px] font-semibold text-[#2356D8] hover:underline"
                      >
                        查滞留 →
                      </button>
                    </div>
                    {stageBarItems.length > 0 ? (
                      <BarList items={stageBarItems} />
                    ) : (
                      <div className="py-4 text-center text-[11px] text-slate-400">暂无在跟商机</div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="text-xs font-bold text-slate-900">当前销售方法论</div>
                    <div className="mt-2 space-y-1.5 text-[11.5px]">
                      <div className="flex justify-between">
                        <span className="text-slate-400">方法论体系</span>
                        <span className="font-semibold text-slate-800">
                          {methodologyConfig.methodologyName}
                        </span>
                      </div>
                      <div className="flex justify-between tabular-nums">
                        <span className="text-slate-400">阶段预警线</span>
                        <span className="font-semibold text-[#D97706]">
                          {methodologyConfig.stageWarnDays}天 / {methodologyConfig.stageEscalationDays}天
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAskPrompt('当前公司销售推进 7 步法和赢单分析怎么用？')}
                      className="oa-btn-subtle mt-3 h-7 w-full justify-center text-[11px]"
                    >
                      解读 7 步推进要点
                    </button>
                  </div>
                </>
              )}

              {/* 4. 技术售前助理：在途 POC 商机 */}
              {!remote && activeAgent.id === 'agent-presales' && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">待方案 / POC 项目</span>
                    <span className="text-[10.5px] font-semibold tabular-nums text-[#0E7490]">
                      {pocProjects.length} 个
                    </span>
                  </div>
                  <div className="divide-y divide-[#EDF2F7]">
                    {pocProjects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onAskPrompt('当前有哪些项目处于方案评估 / POC 阶段？')}
                        className="group w-full py-2 text-left"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-[11.5px] font-semibold text-slate-800 group-hover:text-[#2356D8]">
                            {p.name}
                          </span>
                          <StatusBadge value={p.stage} />
                        </div>
                        <div className="mt-0.5 flex justify-between text-[10px] text-slate-400 tabular-nums">
                          <span>{p.preSalesOwner || p.salesOwner}</span>
                          <span>¥{(p.expectedAmount / 10000).toFixed(1)}万</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 5. 商务与财务助理：毛利红线 + 待审价格单 */}
              {!remote && activeAgent.id === 'agent-commerce' && (
                <>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2 text-xs font-bold text-slate-900">标准回款节奏（3-6-1）</div>
                    <CategoryBar
                      height={8}
                      segments={[
                        { label: '预付', value: 30, color: '#2356D8', displayValue: '' },
                        { label: '到货初验', value: 60, color: '#0F8A5F', displayValue: '' },
                        { label: '终验质保', value: 10, color: '#D97706', displayValue: '' },
                      ]}
                    />
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">待审价格单</span>
                      <span className="text-[10.5px] font-semibold tabular-nums text-[#D97706]">
                        {pendingPricesAll.length} 份
                      </span>
                    </div>
                    <div className="divide-y divide-[#EDF2F7]">
                      {pendingPricesAll.slice(0, 4).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onAskPrompt('目前有哪些待处理的价格审批单？')}
                          className="group w-full py-2 text-left"
                        >
                          <div className="truncate text-[11.5px] font-semibold text-slate-800 group-hover:text-[#2356D8]">
                            {p.title}
                          </div>
                          <div className="mt-0.5 flex justify-between text-[10px] text-slate-400 tabular-nums">
                            <span>毛利 {p.marginRate ?? 20}%</span>
                            <span>¥{((p.amount || 0) / 10000).toFixed(1)}万</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* 6. 交付与技服助理：原厂临期/过保资产（复用 VendorLogo） */}
              {!remote && activeAgent.id === 'agent-delivery' && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                      <ShieldAlert className="h-3.5 w-3.5 text-[#D97706]" />
                      临期 / 过保资产
                    </span>
                    <span className="text-[10.5px] font-semibold tabular-nums text-[#DC2626]">
                      {expiringAssetsAll.length} 项
                    </span>
                  </div>
                  <div className="divide-y divide-[#EDF2F7]">
                    {expiringAssetsAll.slice(0, 4).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => onAskPrompt('哪些客户设备即将过保或已过保？')}
                        className="group w-full py-2 text-left"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <VendorLogo brand={a.brand} size="xs" showName />
                          <StatusBadge value={a.status} />
                        </div>
                        <div className="mt-1 truncate text-[11px] font-medium text-slate-700 group-hover:text-[#2356D8]">
                          {a.productName}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {a.customerName} · {a.serviceEnd}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 自定义部门助理通用概览卡 */}
              {!remote && !['agent-hr-admin', 'agent-sales', 'agent-presales', 'agent-commerce', 'agent-delivery'].includes(
                activeAgent.id
              ) &&
                activeAgent.kind !== 'personal' && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                      <span>{activeAgent.name}</span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                      {activeAgent.tagline}
                    </p>
                  </div>
                )}
            </motion.div>
          ) : (
            /* Tab 2：当前智能体专属制度词条索引 */
            <motion.div
              key={`kb-${activeAgent.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="space-y-2.5"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={kbQuery}
                  onChange={(e) => setKbQuery(e.target.value)}
                  placeholder="检索本助理制度词条..."
                  className="h-8 w-full rounded-lg border border-[#DCE3EE] bg-white pl-8 pr-2.5 text-[11.5px] text-slate-800 placeholder:text-slate-400 focus:border-[#2356D8] focus:outline-none"
                />
              </div>

              {filteredKnowledge.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DCE3EE] bg-white/60 px-3 py-6 text-center text-[11px] text-slate-400">
                  暂无匹配词条
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredKnowledge.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onAskPrompt(entry.title)}
                      className="group w-full rounded-xl border border-[#E2E8F0] bg-white p-3 text-left transition hover:border-[#9BB8FD] hover:shadow-[0_3px_10px_rgba(35,86,216,0.06)]"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          {entry.category}
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:text-[#2356D8]" />
                      </div>
                      <div className="mt-1.5 text-xs font-bold text-slate-900 group-hover:text-[#2356D8]">
                        {entry.title}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                        {entry.answer.replace(/\n+/g, ' ')}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {user?.isAdmin && <button
                type="button"
                onClick={onOpenConfig}
                className="oa-btn-ghost h-8 w-full justify-center text-[11.5px]"
              >
                <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
                维护 / 新增本部门制度
              </button>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 底部轻量知识来源提示 */}
      <div className="flex shrink-0 items-center justify-between border-t border-[#E8EDF5] bg-white/80 px-3.5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-[10.5px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <BookOpen className="h-3 w-3 text-[#2356D8]" />
          点击任意项即刻提问
        </span>
        <span className="tabular-nums">
          {activeAgent.kind === 'personal' && knowledgeItems.length === 0
            ? '实时数据同步'
            : `${knowledgeItems.length} 条制度`}
        </span>
      </div>
    </motion.aside>
  );
};
