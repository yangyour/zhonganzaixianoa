import React, { useEffect, useMemo, useRef, useState } from 'react';
import { copyText } from '@/utils/copyText';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { INITIAL_AI_PLATFORM_CONFIG } from '@/config/aiAgents';
import { sendAiChat } from '@/services/api/aiAssistant.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type {
  CommandScreenScene,
  CommandScreenSnapshot,
} from '@/services/api/commandScreen.api';
import {
  useScreenDialog,
  SCREEN_EASE,
  ScreenButton,
  formatWan,
  tonePillClass,
  type DrilldownPayload,
  type ScreenTokens,
} from '../screenTheme';

interface AiBriefDrawerProps {
  open: boolean;
  snap: CommandScreenSnapshot;
  tokens: ScreenTokens;
  onClose: () => void;
  onSwitchScene: (scene: CommandScreenScene) => void;
  onDrilldown: (payload: DrilldownPayload) => void;
}

interface BriefBullet {
  id: string;
  title: string;
  detail: string;
  anchorLabel: string;
  onAnchor: () => void;
}

export const AiBriefDrawer: React.FC<AiBriefDrawerProps> = ({
  open,
  snap,
  tokens,
  onClose,
  onSwitchScene,
  onDrilldown,
}) => {
  const { darkMode } = tokens;
  const {
    pushToast,
    user,
    tasks,
    customers,
    visibleCustomers,
    visibleProjects,
    visibleAssets,
    visibleSalesTargets,
    dailyReports,
    hubData,
    articles,
    methodologyConfig,
    aiPlatformConfig,
  } = useOAStore();
  const [aiNarrative, setAiNarrative] = useState<string>('');
  const [aiSource, setAiSource] = useState<string>('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string>('');
  const [copied, setCopied] = useState(false);
const dialogRef = useScreenDialog<HTMLElement>(open);
const requestId = useRef(0);
const copyTimer = useRef<number | null>(null);
useEffect(() => {
  setAiLoading(false);
  setAiNotice('');
  setAiNarrative('');
  setAiSource('');
  setCopied(false);
  return () => {
    requestId.current++;
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  };
}, [open, snap.activeRegion, snap.year, snap.period]);

  // 基于当前大屏真实快照生成的确定性结构化研判（零编造数字，每条附可点击数据锚点）
  const structured = useMemo(() => {
    const highlights: BriefBullet[] = [];
    const risks: BriefBullet[] = [];
    const actions: BriefBullet[] = [];

    const pacingDiff = Number((snap.achieveRate - snap.timePacingPct).toFixed(1));
    highlights.push({
      id: 'hl-total',
      title: `累计签约 ¥${formatWan(snap.grandTotalWan)}万（达成 ${snap.achieveRate.toFixed(1)}%）`,
      detail:
        pacingDiff >= 0
          ? `超前当前时间序时基准 +${pacingDiff}%，整体节奏稳健。`
          : `较当前时间序时基准（${snap.timePacingPct.toFixed(1)}%）滞后 ${Math.abs(pacingDiff)}%。`,
      anchorLabel: '看经营总览',
      onAnchor: () => {
        onSwitchScene('overview');
        onClose();
      },
    });

    if (snap.regionRanking.length > 0 && snap.regionRanking[0].amountWan > 0) {
      const topR = snap.regionRanking[0];
      highlights.push({
        id: 'hl-region',
        title: `${topR.region}领跑全盘 · ¥${formatWan(topR.amountWan)}万`,
        detail: `直签 ¥${formatWan(topR.directWan)}万${snap.channelEnabled ? `，渠道 ¥${formatWan(topR.channelWan)}万` : ''}，目标达成 ${topR.achieveRate.toFixed(1)}%。`,
        anchorLabel: '穿透该大区',
        onAnchor: () => {
          onClose();
          onDrilldown({
            type: 'region',
            item: topR,
            contracts: snap.recentContracts.filter((c) => c.region === topR.region),
          });
        },
      });
    }

    if (snap.brandStats.length > 0) {
      const topB = snap.brandStats[0];
      highlights.push({
        id: 'hl-brand',
        title: `${topB.brand}居厂家产出首位 · ¥${formatWan(topB.signedWan)}万`,
        detail: `覆盖 ${topB.clientCount} 家客户，在途商机管道 ¥${formatWan(topB.pipelineWan)}万。`,
        anchorLabel: '查看品牌详情',
        onAnchor: () => {
          onClose();
          onDrilldown({
            type: 'brand',
            item: topB,
            contracts: snap.recentContracts.filter((c) => c.brand === topB.brand),
          });
        },
      });
    }

    if (snap.overdueCount > 0) {
      risks.push({
        id: 'rk-overdue',
        title: `${snap.overdueCount} 笔合同存在逾期尾款 · 共 ¥${formatWan(snap.overdueWan)}万`,
        detail: `当前合同整体回款率 ${snap.collectRate.toFixed(1)}%，待收尾款合计 ¥${formatWan(snap.uncollectedWan)}万。`,
        anchorLabel: '查看逾期项',
        onAnchor: () => {
          const item = snap.riskAlerts.find((r) => r.module === 'contract');
          onClose();
          if (item) onDrilldown({ type: 'risk', item });
        },
      });
    }

    if (snap.isCoverageAlert) {
      risks.push({
        id: 'rk-cov',
        title: `必签商机覆盖倍数仅 ${snap.mustWinCoverage.toFixed(2)}x（低于 1.50x）`,
        detail: `当前剩余缺口 ¥${formatWan(snap.gapWan)}万，在途必签仅 ¥${formatWan(snap.mustWinWan)}万，需加快商机转化。`,
        anchorLabel: '切至销售战情',
        onAnchor: () => {
          onSwitchScene('sales');
          onClose();
        },
      });
    }

    if (snap.service.overdueCount > 0 || snap.delivery.checklistReadyRate < 85) {
      risks.push({
        id: 'rk-del',
        title:
          snap.service.overdueCount > 0
            ? `${snap.service.overdueCount} 单 400 / 企微工单超 SLA`
            : `交付验收四件套齐套率 ${snap.delivery.checklistReadyRate.toFixed(1)}%`,
        detail: `在途 PMP 交付 ${snap.delivery.activeCount} 项，服务 SLA 达成率 ${snap.service.slaRate.toFixed(1)}%。`,
        anchorLabel: '切至交付态势',
        onAnchor: () => {
          onSwitchScene('delivery');
          onClose();
        },
      });
    }

    // 优先动作建议
    if (snap.riskAlerts[0]) {
      actions.push({
        id: 'act-1',
        title: `优先处置：${snap.riskAlerts[0].name}`,
        detail: `${snap.riskAlerts[0].status}${snap.riskAlerts[0].owner ? `（责任人：${snap.riskAlerts[0].owner}）` : ''}`,
        anchorLabel: '立即查证',
        onAnchor: () => {
          onClose();
          onDrilldown({ type: 'risk', item: snap.riskAlerts[0] });
        },
      });
    }
    const alertOwner = snap.ownerRanking.find((o) => o.isCoverageAlert);
    if (alertOwner) {
      actions.push({
        id: 'act-2',
        title: `约谈补单：${alertOwner.owner}（覆盖 ${alertOwner.mustWinCoverage.toFixed(2)}x）`,
        detail: `目标缺口 ¥${formatWan(alertOwner.gapWan)}万，建议本周复盘高赢率商机并锁定签约节点。`,
        anchorLabel: '查看个人达成',
        onAnchor: () => {
          onClose();
          onDrilldown({ type: 'owner', item: alertOwner });
        },
      });
    }
    if (snap.renewal.dueSoonCount > 0) {
      actions.push({
        id: 'act-3',
        title: `提前锁定 ${snap.renewal.dueSoonCount} 项 30 天内到期续费`,
        detail: `当前续费转化率 ${snap.renewal.renewalRate.toFixed(1)}%，提前介入可稳固高毛利存量收入。`,
        anchorLabel: '查看续费态势',
        onAnchor: () => {
          onSwitchScene('delivery');
          onClose();
        },
      });
    }

    return { highlights, risks, actions };
  }, [onClose, onDrilldown, onSwitchScene, snap]);

  const runDeepAnalysis = async () => {
    if (aiLoading) return;
    const id = ++requestId.current;
    setAiLoading(true);
    setAiNotice('');
    try {
      const prompt = [
        `请基于以下企业经营大屏实时快照（${snap.year}年 / ${snap.activeRegion}），用 3 句极简中文给出经营研判与行动建议，不要编造任何未提供的数字：`,
        `累计签约 ¥${formatWan(snap.grandTotalWan)}万，目标 ¥${formatWan(snap.targetTotalWan)}万，达成率 ${snap.achieveRate}%，序时基准 ${snap.timePacingPct}%；`,
        `合同回款率 ${snap.collectRate}%，逾期 ${snap.overdueCount} 笔共 ¥${formatWan(snap.overdueWan)}万；`,
        `必签商机 ¥${formatWan(snap.mustWinWan)}万，缺口 ¥${formatWan(snap.gapWan)}万，覆盖倍数 ${snap.mustWinCoverage}x；`,
        `在途交付 ${snap.delivery.activeCount} 项（验收齐套 ${snap.delivery.checklistReadyRate}%），400工单超时 ${snap.service.overdueCount} 单。`,
      ].join('');

      if (API_MODE !== 'remote') {
        setAiNarrative(
          `当前${snap.activeRegion}累计签约 ¥${formatWan(snap.grandTotalWan)}万（目标达成 ${snap.achieveRate.toFixed(
            1
          )}%），${
            snap.achieveRate >= snap.timePacingPct ? '领先' : '落后'
          }时间序时 ${Math.abs(snap.achieveRate - snap.timePacingPct).toFixed(1)} 个百分点。${
            snap.isCoverageAlert
              ? `必签覆盖倍数 ${snap.mustWinCoverage.toFixed(2)}x 低于 1.5x 安全线，建议立即针对缺口集中区推进商机定级。`
              : `必签储备倍数达 ${snap.mustWinCoverage.toFixed(2)}x，可支撑后续目标冲刺。`
          }${
            snap.overdueCount > 0
              ? `同时需优先催收 ${snap.overdueCount} 笔共 ¥${formatWan(snap.overdueWan)}万逾期回款，保障现金流健康。`
              : '现金回款节奏正常，建议继续紧盯重点在途交付验收。'
          }`
        );
        setAiSource('经营指标');
        return;
      }

      const agents = aiPlatformConfig.agents.length > 0 ? aiPlatformConfig.agents : INITIAL_AI_PLATFORM_CONFIG.agents;
      const personalAgent = agents[0];
      const res = await sendAiChat({
        agent: personalAgent,
        allAgents: agents,
        question: prompt,
        liveContext: {
          user,
          tasks,
          customers,
          visibleCustomers,
          visibleProjects,
          visibleAssets,
          visibleSalesTargets,
          dailyReports,
          hubData,
          articles,
          methodologyConfig,
        },
        llm: aiPlatformConfig.llm,
      });
      if (requestId.current !== id) return;
      setAiNarrative(res.data.content);
      setAiSource(res.data.sourceTag || 'AI 网关');
    } catch {
      if (requestId.current === id) setAiNotice('研判暂不可用，请稍后重试');
    } finally {
      if (requestId.current === id) setAiLoading(false);
    }
  };

  const handleCopyBrief = async () => {
    const lines: string[] = [
      `【经营指挥速报｜${snap.year}年 · ${snap.activeRegion}】`,
      `同步时间：${snap.syncedAt}`,
      '',
      `核心指标：累计签约 ¥${formatWan(snap.grandTotalWan)}万（目标 ¥${formatWan(snap.targetTotalWan)}万，达成 ${snap.achieveRate.toFixed(1)}%，序时基准 ${snap.timePacingPct.toFixed(1)}%）；回款率 ${snap.collectRate.toFixed(1)}%；必签覆盖 ${snap.mustWinCoverage.toFixed(2)}x；交付验收齐套 ${snap.delivery.checklistReadyRate.toFixed(1)}%；400 SLA ${snap.service.slaRate.toFixed(1)}%。`,
    ];
    if (aiNarrative) {
      lines.push('', '一、高层研判', aiNarrative);
    }
    if (structured.highlights.length > 0) {
      lines.push('', '二、核心亮点', ...structured.highlights.map((h) => `- ${h.title}：${h.detail}`));
    }
    if (structured.risks.length > 0) {
      lines.push('', '三、风险关注', ...structured.risks.map((r) => `- ${r.title}：${r.detail}`));
    }
    if (structured.actions.length > 0) {
      lines.push('', '四、优先动作', ...structured.actions.map((a) => `- ${a.title}（${a.detail}）`));
    }
    const text = lines.join('\n');
    try {
      await copyText(text);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      pushToast('复制失败，请手动复制速报', 'warning');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px]"
          />
          <motion.aside
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="AI 经营速报"
            tabIndex={-1}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.24, ease: [0.24, 1, 0.4, 1] }}
            className={`fixed inset-y-0 right-0 z-50 flex h-[100dvh] w-full flex-col border-l pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-w-[440px] ${
              darkMode
                ? 'border-white/[0.10] bg-[#050C1B]/95 text-slate-100 backdrop-blur-2xl'
                : 'border-[#DCE3EE] bg-white/95 text-slate-900 backdrop-blur-2xl'
            }`}
          >
            <div className={`flex shrink-0 items-center justify-between gap-2.5 border-b px-4 py-3 sm:px-5 sm:py-3.5 ${tokens.dividerClass}`}>
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2356D8] text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold leading-tight">AI 经营速报</h2>
                  <div className={`text-[10.5px] ${tokens.mutedTextClass}`}>
                    {snap.activeRegion} · {snap.year} · 数据同步 {snap.syncedAt.slice(11, 16) || '实时'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <ScreenButton
                  variant={copied ? 'success' : 'glass'}
                  size="sm"
                  darkMode={darkMode}
                  onClick={handleCopyBrief}
                  title="复制经营速报"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={copied ? 'copied' : 'copy'}
                      initial={{ opacity: 0, scale: 0.6 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.6 }}
                      transition={{ duration: 0.14, ease: SCREEN_EASE }}
                      className="inline-flex"
                    >
                      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </motion.span>
                  </AnimatePresence>
                  <span>{copied ? '已复制' : '复制速报'}</span>
                </ScreenButton>
                <ScreenButton
                  variant="glass"
                  size="sm"
                  iconOnly
                  darkMode={darkMode}
                  ariaLabel="关闭 AI 经营速报"
                  onClick={onClose}
                >
                  <X className="h-4 w-4 transition-transform duration-200 group-hover/btn:rotate-90" />
                </ScreenButton>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
              {/* 顶部 AI 深度研判卡片 */}
              <div
                className={`rounded-xl border p-3.5 ${
                  darkMode
                    ? 'border-sky-400/25 bg-[#0C1E3C]/90'
                    : 'border-[#C7D8FE] bg-[#EEF3FF]/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">高层一句话研判</span>
                  <ScreenButton
                    variant="primary"
                    size="xs"
                    darkMode={darkMode}
                    disabled={aiLoading}
                    onClick={runDeepAnalysis}
                    className="px-2.5"
                  >
                    {aiLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3 transition-transform duration-200 group-hover/btn:rotate-12" />
                    )}
                    <span>{aiNarrative ? '重新生成' : '深度研判'}</span>
                  </ScreenButton>
                </div>
                {aiNarrative ? (
                  <div className="mt-2.5 space-y-1.5">
                    <p className={`whitespace-pre-line text-xs leading-relaxed ${tokens.subTextClass}`}>
                      {aiNarrative}
                    </p>
                    {aiSource && (
                      <div className={`text-[10px] ${tokens.mutedTextClass}`}>数据依据：{aiSource}</div>
                    )}
                  </div>
                ) : (
                  <p className={`mt-2 text-xs leading-relaxed ${tokens.mutedTextClass}`}>
                    {aiNotice || '点击右上角“深度研判”，结合当前实时业务数据生成管理层摘要。'}
                  </p>
                )}
              </div>

              {/* 经营亮点 */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <TrendingUp className={`h-3.5 w-3.5 ${darkMode ? 'text-emerald-400' : 'text-[#0F8A5F]'}`} />
                  <span>核心经营亮点</span>
                </div>
                {structured.highlights.map((item) => (
                  <div key={item.id} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                    <div className="text-xs font-semibold">{item.title}</div>
                    <p className={`mt-1 text-[11px] leading-relaxed ${tokens.mutedTextClass}`}>{item.detail}</p>
                    <button
                      type="button"
                      onClick={item.onAnchor}
                      className={`group/anc mt-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 -ml-1.5 text-[11px] font-semibold transition ${
                        darkMode
                          ? 'text-sky-300 hover:bg-sky-400/15 hover:text-sky-200'
                          : 'text-[#2356D8] hover:bg-[#EEF3FF] hover:text-[#1B44B0]'
                      }`}
                    >
                      <span>{item.anchorLabel}</span>
                      <ArrowRight className="h-3 w-3 transition-transform duration-150 group-hover/anc:translate-x-0.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* 风险提示 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <AlertTriangle className={`h-3.5 w-3.5 ${darkMode ? 'text-amber-400' : 'text-[#D97706]'}`} />
                    <span>风险归因提示</span>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tonePillClass(structured.risks.length > 0 ? 'rose' : 'emerald', darkMode)}`}>
                    {structured.risks.length > 0 ? `${structured.risks.length} 项关注` : '暂无风险'}
                  </span>
                </div>
                {structured.risks.length === 0 ? (
                  <div className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${tokens.innerRowClass} ${tokens.mutedTextClass}`}>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span>当前周期未检测到显著异常风险</span>
                  </div>
                ) : (
                  structured.risks.map((item) => (
                    <div key={item.id} className={`rounded-xl border p-3 ${tokens.innerRowClass}`}>
                      <div className="text-xs font-semibold">{item.title}</div>
                      <p className={`mt-1 text-[11px] leading-relaxed ${tokens.mutedTextClass}`}>{item.detail}</p>
                      <button
                        type="button"
                        onClick={item.onAnchor}
                        className={`group/anc mt-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 -ml-1.5 text-[11px] font-semibold transition ${
                          darkMode
                            ? 'text-amber-300 hover:bg-amber-400/15 hover:text-amber-200'
                            : 'text-[#B45309] hover:bg-amber-50 hover:text-[#92400E]'
                        }`}
                      >
                        <span>{item.anchorLabel}</span>
                        <ArrowRight className="h-3 w-3 transition-transform duration-150 group-hover/anc:translate-x-0.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* 建议动作 */}
              {structured.actions.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold">建议优先动作</div>
                  {structured.actions.map((item) => (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{ scale: 0.985 }}
                      onClick={item.onAnchor}
                      className={`group/act flex w-full items-center justify-between gap-2 rounded-xl border p-3 text-left transition ${tokens.innerRowClass} ${tokens.innerRowHoverClass}`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold">{item.title}</div>
                        <div className={`mt-0.5 truncate text-[11px] ${tokens.mutedTextClass}`}>{item.detail}</div>
                      </div>
                      <ArrowRight className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover/act:translate-x-0.5 ${darkMode ? 'text-sky-300' : 'text-[#2356D8]'}`} />
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
