import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { registerOverlay } from '@/utils/overlayStack';
import { copyText } from '@/utils/copyText';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  CalendarCheck2,
  Check,
  ChevronDown,
  Compass,
  Copy,
  Cpu,
  Database,
  FastForward,
  Loader2,
  Maximize2,
  PackageCheck,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  INITIAL_AI_PLATFORM_CONFIG,
  type AiAgentProfile,
  type AiChatMessage,
  type AiReplyAction,
} from '@/config/aiAgents';
import { AiReplyWidgetRenderer } from '@/components/ai/AiRichWidgets';
import { AiContextInspector } from '@/components/ai/AiContextInspector';
import { AiActionConfirmCard } from '@/components/ai/AiActionConfirmCard';
import { isRemoteApiMode } from '@/services/api/auth.api';
import {
  AI_AGENTS_CHANGED,
  aiAssistantApi,
  filterMyPendingTodos,
  isPermissionRestrictedMessage,
  normalizeAiAgentsList,
  type AiActionConfirmPayload,
} from '@/services/api/aiAssistant.api';
import { dailyReportApi, type CreateDailyReportInput } from '@/services/api/dailyReport.api';
import { WORKFLOW_MUTATED_EVENT, listTasks } from '@/services/api/workflow.api';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import type { WorkflowTaskItem } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const AGENT_ICON_MAP = {
  Sparkles,
  UserCheck,
  TrendingUp,
  Compass,
  BriefcaseBusiness,
  PackageCheck,
  Bot,
};

const AGENT_ACCENT_MAP: Record<
  AiAgentProfile['accent'],
  {
    bg: string;
    text: string;
    ring: string;
    activeBg: string;
    gradient: string;
    dot: string;
    bar: string;
    ambient: string;
  }
> = {
  brand: {
    bg: 'bg-[#EEF3FF]',
    text: 'text-[#2356D8]',
    ring: 'ring-[#C7D8FE]',
    activeBg: 'bg-[#2356D8] text-white',
    gradient: 'from-[#2356D8] to-[#4338CA]',
    dot: 'bg-[#2356D8]',
    bar: 'bg-[#2356D8]',
    ambient: 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(35,86,216,0.065), transparent 72%)',
  },
  emerald: {
    bg: 'bg-emerald-50',
    text: 'text-[#0F8A5F]',
    ring: 'ring-emerald-200',
    activeBg: 'bg-[#0F8A5F] text-white',
    gradient: 'from-[#0F8A5F] to-[#0E7490]',
    dot: 'bg-[#0F8A5F]',
    bar: 'bg-[#0F8A5F]',
    ambient: 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(15,138,95,0.06), transparent 72%)',
  },
  indigo: {
    bg: 'bg-indigo-50',
    text: 'text-[#3730A3]',
    ring: 'ring-indigo-200',
    activeBg: 'bg-[#4338CA] text-white',
    gradient: 'from-[#4338CA] to-[#2356D8]',
    dot: 'bg-[#4338CA]',
    bar: 'bg-[#4338CA]',
    ambient: 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(67,56,202,0.06), transparent 72%)',
  },
  amber: {
    bg: 'bg-amber-50',
    text: 'text-[#B45309]',
    ring: 'ring-amber-200',
    activeBg: 'bg-[#D97706] text-white',
    gradient: 'from-[#D97706] to-[#B45309]',
    dot: 'bg-[#D97706]',
    bar: 'bg-[#D97706]',
    ambient: 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(217,119,6,0.055), transparent 72%)',
  },
  cyan: {
    bg: 'bg-cyan-50',
    text: 'text-[#0E7490]',
    ring: 'ring-cyan-200',
    activeBg: 'bg-[#0E7490] text-white',
    gradient: 'from-[#0E7490] to-[#2356D8]',
    dot: 'bg-[#0E7490]',
    bar: 'bg-[#0E7490]',
    ambient: 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(14,116,144,0.06), transparent 72%)',
  },
};

const SPRING_FAST = { type: 'spring' as const, stiffness: 460, damping: 36 };
const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function formatTaskTitle(title: string): string {
  return title.replace(/POC(?:\s+POC)+/gi, 'POC');
}

function formatPersonalRoleSubtitle(role?: string | null): string {
  const cleaned = (role || '')
    .replace(/[（(][^）)]*(?:可下载|禁下载|下载)[^）)]*[）)]/g, '')
    .trim();
  return cleaned || '个人专属工作助理';
}

function formatWelcomeSubtitle(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (
    trimmed ===
    '已同步您的实时待办、商机进度与日报数据。可直接让我汇总今日重点、生成日报草稿或盘点业绩缺口。'
  ) {
    return '已同步您的待办、商机与日报数据，可直接汇总今日重点、生成日报草稿或盘点业绩缺口。';
  }
  return trimmed;
}

/**
 * 轻量富文本内联高亮：温和突出「核心术语」与《文档名称》，提升扫读节奏
 */
function renderRichInline(text: string): React.ReactNode {
  const parts = text.split(/(「[^」]+」|《[^》]+》)/g);
  return parts.map((part, i) => {
    if ((part.startsWith('「') && part.endsWith('」')) || (part.startsWith('《') && part.endsWith('》'))) {
      return (
        <span key={i} className="font-semibold text-slate-900">
          {part}
        </span>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

/**
 * 将企业制度/业务回复文本解析为高质感排版结构：
 * - 【章节标题】语义导览条
 * - ① ... → ② ... → ③ ... → ④ ... 可视化连线步骤轨
 * - 1. 标题：正文 带序号徽章行
 * - • / - 项目符号行
 * - 说明：注脚提示（可直达自定义知识配置）
 */
const StructuredAiContent: React.FC<{
  text: string;
  accentBar: string;
  accentSoft: string;
  accentText: string;
  accentRing: string;
  isStreaming?: boolean;
  onOpenConfig?: () => void;
}> = ({ text, accentBar, accentSoft, accentText, accentRing, isStreaming, onOpenConfig }) => {
  const lines = text.split('\n').filter((l) => l.trim().length > 0);

  return (
    <div className="space-y-2.5 text-[12.5px] leading-relaxed text-slate-700">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        const isLast = idx === lines.length - 1;

        // 1. 章节标题：【转正必备 4 项条件】
        const secMatch = line.match(/^【(.+?)】(.*)$/);
        if (secMatch) {
          return (
            <div key={idx} className="pt-1.5 first:pt-0">
              <div className="inline-flex items-center gap-1.5 rounded-md bg-[#F3F6FA] px-2.5 py-1 text-[11.5px] font-bold text-slate-900">
                <span className={`h-3 w-1 rounded-full ${accentBar}`} />
                <span>{secMatch[1]}</span>
              </div>
              {secMatch[2].trim() && (
                <p className="mt-1.5 text-slate-600">{renderRichInline(secMatch[2].trim())}</p>
              )}
            </div>
          );
        }

        // 2. 流程步骤串：① ... → ② ... → ③ ... → ④ ... 自动渲染为可视化垂直连线步骤轨
        if (/^①/.test(line) && /②/.test(line)) {
          const steps = line
            .split(/\s*(?:→\s*)?(?=[①②③④⑤⑥])/)
            .map((s) => s.replace(/^[①②③④⑤⑥]\s*/, '').replace(/\s*→\s*$/, '').trim())
            .filter(Boolean);
          return (
            <div
              key={idx}
              className="rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-3"
            >
              <div className="space-y-2.5">
                {steps.map((st, sIdx) => {
                  const isFinalStep = sIdx === steps.length - 1;
                  return (
                    <div key={sIdx} className="relative flex items-start gap-2.5">
                      {!isFinalStep && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[9px] top-[20px] bottom-[-12px] w-px bg-[#DCE3EE]"
                        />
                      )}
                      <span
                        className={`relative z-10 mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ring-1 ring-inset ${accentSoft} ${accentText} ${accentRing}`}
                      >
                        {sIdx + 1}
                      </span>
                      <div className="min-w-0 flex-1 text-[12px] leading-relaxed text-slate-700">
                        {renderRichInline(st)}
                        {isStreaming && isLast && isFinalStep && (
                          <span className="ml-1 inline-block h-3.5 w-[2px] animate-pulse bg-[#2356D8] align-middle" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        // 3. 编号条目：1. 基本工资（固定部分）：...
        const numMatch = line.match(/^(\d+)\.\s*(.+)$/);
        if (numMatch) {
          const body = numMatch[2];
          const colonIdx = body.indexOf('：');
          const hasLead = colonIdx > 0 && colonIdx <= 24;
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span
                className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${accentSoft} ${accentText}`}
              >
                {numMatch[1]}
              </span>
              <div className="min-w-0 flex-1">
                {hasLead ? (
                  <>
                    <span className="font-semibold text-slate-900">
                      {body.slice(0, colonIdx + 1)}
                    </span>
                    <span className="text-slate-600">{renderRichInline(body.slice(colonIdx + 1))}</span>
                  </>
                ) : (
                  <span className="text-slate-700">{renderRichInline(body)}</span>
                )}
                {isStreaming && isLast && (
                  <span className="ml-1 inline-block h-3.5 w-[2px] animate-pulse bg-[#2356D8] align-middle" />
                )}
              </div>
            </div>
          );
        }

        // 4. 项目符号：• ...
        if (line.startsWith('•') || line.startsWith('- ')) {
          const body = line.replace(/^[•-]\s*/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${accentBar}`} />
              <span className="text-slate-600">
                {renderRichInline(body)}
                {isStreaming && isLast && (
                  <span className="ml-1 inline-block h-3.5 w-[2px] animate-pulse bg-[#2356D8] align-middle" />
                )}
              </span>
            </div>
          );
        }

        // 5. 说明注脚行（支持直达自定义规则）
        if (line.startsWith('说明：') || line.startsWith('注：')) {
          const canCustomize = Boolean(onOpenConfig && /自定义|管理后台|制度/.test(line));
          return (
            <div
              key={idx}
              className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-3 py-1.5 text-[11px] text-slate-500 ring-1 ring-inset ring-[#EDF2F7]"
            >
              <span>{line}</span>
              {canCustomize && (
                <button
                  type="button"
                  onClick={onOpenConfig}
                  className="shrink-0 font-semibold text-[#2356D8] transition hover:underline"
                >
                  去调整 →
                </button>
              )}
            </div>
          );
        }

        return (
          <p key={idx} className="text-slate-700">
            {renderRichInline(line)}
            {isStreaming && isLast && (
              <span className="ml-1 inline-block h-3.5 w-[2px] animate-pulse bg-[#2356D8] align-middle" />
            )}
          </p>
        );
      })}
    </div>
  );
};

type WorkspaceChatMessage = AiChatMessage & {
  isLiveStreaming?: boolean;
  streamStatusLabel?: string;
  actionConfirms?: AiActionConfirmPayload[];
  tokensUsed?: number;
  quotaRemaining?: number;
};

/**
 * 渐进流式展示的 AI 回复卡片（真实 SSE 逐字输出 + 实时工具核查状态 + 待确认操作卡 + 复制/反馈微交互）
 */
const AssistantReplyCard: React.FC<{
  msg: WorkspaceChatMessage;
  shouldStream: boolean;
  displayAgentTitle: string;
  ActiveIcon: React.ComponentType<{ className?: string }>;
  activeStyle: (typeof AGENT_ACCENT_MAP)['brand'];
  onAction: (act: AiReplyAction) => void;
  onActionConfirmSuccess?: (
    action: AiActionConfirmPayload,
    payload: Record<string, unknown>
  ) => void;
  onActionConfirmError?: (message: string) => void;
  busyActionType?: string | null;
  onCopied: (ok: boolean) => void;
  onRegenerate?: () => void;
  onOpenConfig?: () => void;
  probationChecked?: string[];
  onToggleProbationCheck?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onOpenTask?: (taskId: string) => void;
  onLaunchConversion?: () => void;
}> = ({
  msg,
  shouldStream,
  displayAgentTitle,
  ActiveIcon,
  activeStyle,
  onAction,
  onActionConfirmSuccess,
  onActionConfirmError,
  busyActionType,
  onCopied,
  onRegenerate,
  onOpenConfig,
  probationChecked,
  onToggleProbationCheck,
  onNavigate,
  onOpenTask,
  onLaunchConversion,
}) => {
  const [visibleChars, setVisibleChars] = useState(
    msg.isLiveStreaming
      ? msg.content.length
      : shouldStream
      ? Math.min(28, msg.content.length)
      : msg.content.length
  );
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  const [vote, setVote] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (msg.isLiveStreaming || !shouldStream) {
      setVisibleChars(msg.content.length);
      return;
    }
    if (visibleChars >= msg.content.length) return;
    const step = Math.max(9, Math.ceil(msg.content.length / 24));
    const timer = window.setTimeout(() => {
      setVisibleChars((c) => Math.min(msg.content.length, c + step));
    }, 18);
    return () => window.clearTimeout(timer);
  }, [msg.isLiveStreaming, shouldStream, visibleChars, msg.content.length]);

  const isStreaming = Boolean(msg.isLiveStreaming) || visibleChars < msg.content.length;
  const shownText = msg.isLiveStreaming
    ? msg.content
    : isStreaming
    ? msg.content.slice(0, visibleChars)
    : msg.content;
  const isRestricted = isPermissionRestrictedMessage(msg);
  const isLiveSource = Boolean(
    msg.sourceTag && /实时|待办|业绩|预警|查重|进度|云端/.test(msg.sourceTag)
  );
  const isAdvisoryReply = Boolean(
    !isRestricted && msg.sourceTag && /预警|巡检|人效|保留|调薪|画像|日报/.test(msg.sourceTag)
  );

  const handleCopy = () => {
    const full = [
      msg.content,
      ...(msg.bullets || []).map((b) => `• ${b}`),
    ].join('\n');
    copyText(full)
      .then(() => {
        setCopied(true);
        onCopied(true);
        window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {
        setCopied(false);
        onCopied(false);
      });
  };

  const handleVote = (dir: 'up' | 'down') => {
    setVote((prev) => prev === dir ? null : dir);

  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.992 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
      className={`group relative min-w-0 [overflow-wrap:anywhere] w-full overflow-hidden rounded-2xl border bg-white shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-[0_6px_20px_rgba(15,23,42,0.06)] ${
        isRestricted ? 'border-rose-200/90' : 'border-[#E2E8F0]'
      }`}
    >
      {/* 顶部细微语义色条 */}
      <div
        className={`h-[2px] w-full bg-gradient-to-r opacity-85 ${
          isRestricted ? 'from-[#DC2626] to-[#D97706]' : activeStyle.gradient
        }`}
      />

      <div className="p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-lg ring-1 ring-inset ${
                isRestricted
                  ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                  : `${activeStyle.bg} ${activeStyle.text} ${activeStyle.ring}`
              }`}
            >
              {isRestricted ? (
                <ShieldAlert className="h-3.5 w-3.5" />
              ) : (
                <ActiveIcon className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="text-xs font-bold text-slate-900">{displayAgentTitle}</span>
            {msg.sourceTag && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${
                  isRestricted
                    ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                    : 'bg-[#F3F6FA] text-slate-500 ring-[#E2E8F0]'
                }`}
              >
                {isRestricted ? (
                  <ShieldAlert className="h-2.5 w-2.5 text-[#DC2626]" />
                ) : isLiveSource ? (
                  <Database className="h-2.5 w-2.5 text-[#2356D8]" />
                ) : (
                  <BookOpen className="h-2.5 w-2.5 text-[#0F8A5F]" />
                )}
                <span className="break-all">{msg.sourceTag}</span>
              </span>
            )}
            {isAdvisoryReply && (
              <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                辅助建议
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {msg.isLiveStreaming ? (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 text-[10.5px] font-semibold text-[#1D46B8]">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>生成中</span>
              </span>
            ) : isStreaming ? (
              <button
                type="button"
                onClick={() => setVisibleChars(msg.content.length)}
                className="inline-flex h-6 items-center gap-1 rounded-full bg-[#EEF3FF] px-2 text-[10.5px] font-semibold text-[#1D46B8] transition hover:bg-[#E1EAFF]"
              >
                <FastForward className="h-3 w-3" />
                <span>立即展开</span>
              </button>
            ) : (
              <span className="text-[10.5px] tabular-nums text-slate-400">
                {msg.timestamp}
              </span>
            )}
          </div>
        </div>

        {/* 实时工具核查进度条 */}
        {msg.isLiveStreaming && msg.streamStatusLabel && (
          <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-[#DCE7FE] bg-[#F5F8FF] px-3 py-2 text-[11.5px] font-medium text-[#1D46B8]">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2356D8]" />
            <span className="truncate">{msg.streamStatusLabel}</span>
          </div>
        )}

        {/* 顶部关键指标摘要带（细线分栏，单行清晰对齐） */}
        {msg.highlights && msg.highlights.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: 0.04 }}
            className={`mb-3.5 grid grid-cols-1 divide-y divide-[#E2E8F0] overflow-hidden rounded-lg bg-[#F8FAFC] sm:divide-x sm:divide-y-0 ${
              msg.highlights.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
            }`}
          >
            {msg.highlights.map((h) => (
              <div key={h.label} className="px-3.5 py-2.5">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-400">
                  <span className={`h-1.5 w-1.5 rounded-full ${activeStyle.dot}`} />
                  <span>{h.label}</span>
                </div>
                <div className="mt-1 text-[12px] font-bold leading-snug text-slate-900 tabular-nums">
                  {h.value}
                </div>
              </div>
            ))}
          </motion.div>
        )}

        {/* 嵌入式可视化交互组件（权限拦截消息绝不渲染业务/试算组件） */}
        {!isRestricted && msg.widget && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.06 }}
          >
            <AiReplyWidgetRenderer
              widget={msg.widget}
              probationChecked={probationChecked}
              onToggleProbationCheck={onToggleProbationCheck}
              onNavigate={onNavigate}
              onOpenTask={onOpenTask}
              onLaunchConversion={onLaunchConversion}
            />
          </motion.div>
        )}

        {/* 结构化排版正文 */}
        {shownText ? (
          <StructuredAiContent
            text={shownText}
            accentBar={isRestricted ? 'bg-[#DC2626]' : activeStyle.bar}
            accentSoft={isRestricted ? 'bg-rose-50' : activeStyle.bg}
            accentText={isRestricted ? 'text-[#DC2626]' : activeStyle.text}
            accentRing={isRestricted ? 'ring-rose-200' : activeStyle.ring}
            isStreaming={isStreaming}
            onOpenConfig={isRestricted ? undefined : onOpenConfig}
          />
        ) : (
          msg.isLiveStreaming && (
            <div className="flex items-center gap-1.5 py-1 text-xs text-slate-400">
              <span>正在组织答复内容</span>
              <span className="inline-block h-3.5 w-[2px] animate-pulse bg-[#2356D8]" />
            </div>
          )
        )}

        {/* 人机协同待确认操作卡 */}
        {!isRestricted &&
          msg.actionConfirms &&
          msg.actionConfirms.length > 0 &&
          msg.actionConfirms.map((actConfirm) => (
            <AiActionConfirmCard
              key={actConfirm.actionId}
              action={actConfirm}
              onSuccess={onActionConfirmSuccess}
              onError={onActionConfirmError}
            />
          ))}

        {/* 要点列表（随流式完成后柔和浮入） */}
        {!isStreaming && msg.bullets && msg.bullets.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="mt-3 space-y-1.5 border-t border-[#EDF2F7] pt-3 text-xs text-slate-700"
          >
            {msg.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${activeStyle.dot}`} />
                <span className="leading-relaxed">{renderRichInline(b)}</span>
              </li>
            ))}
          </motion.ul>
        )}

        {/* 业务联动动作按钮（弹性浮入 + 微按压反馈） */}
        {!isStreaming && msg.actions && msg.actions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: 0.04 }}
            className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#EDF2F7] pt-3"
          >
            {msg.actions.map((act) => {
              const isActionBusy =
                busyActionType !== null &&
                busyActionType !== undefined &&
                busyActionType === act.type;
              return (
                <motion.button
                  key={act.label}
                  type="button"
                  disabled={isActionBusy || (isRemoteApiMode() && act.type === 'start_hr_conversion')}
                  whileHover={isActionBusy ? undefined : { y: -1 }}
                  whileTap={isActionBusy ? undefined : { scale: 0.97 }}
                  onClick={() => onAction(act)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold transition disabled:opacity-60 sm:h-8 sm:min-h-0 ${
                    act.type === 'start_hr_conversion' || act.type === 'sync_daily_report'
                      ? 'bg-[#2356D8] text-white shadow-[0_2px_8px_rgba(35,86,216,0.24)] hover:bg-[#1B44B0]'
                      : 'border border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8] hover:bg-[#E1EAFF]'
                  }`}
                >
                  {isActionBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    act.type === 'sync_daily_report' && <CalendarCheck2 className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isRemoteApiMode() && act.type === 'start_hr_conversion' ? '转正申请暂未开通'
                      : isActionBusy && act.type === 'sync_daily_report'
                      ? '写入中...'
                      : isActionBusy && act.type === 'start_hr_conversion'
                      ? '发起中...'
                      : act.label}
                  </span>
                  {act.type === 'navigate' && <ArrowUpRight className="h-3.5 w-3.5" />}
                </motion.button>
              );
            })}
          </motion.div>
        )}

        {/* 回复底栏：复制 / 重新生成 / 有帮助反馈 */}
        {!isStreaming && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-9 sm:h-7 items-center gap-1 rounded-md px-2 text-[11px] text-slate-400 transition hover:bg-[#F3F6FA] hover:text-slate-700"
                title="复制回答"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-[#0F8A5F]" />
                    <span className="text-[#0F8A5F]">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>复制</span>
                  </>
                )}
              </button>
              {onRegenerate && (
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="inline-flex h-9 sm:h-7 items-center gap-1 rounded-md px-2 text-[11px] text-slate-400 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                  title="重新生成"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>重写</span>
                </button>
              )}
              {typeof msg.tokensUsed === 'number' && msg.tokensUsed > 0 && (
                <span className="hidden pl-1 text-[10.5px] tabular-nums text-slate-300 sm:inline">
                  本次消耗 {msg.tokensUsed.toLocaleString('zh-CN')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">

              <button
                type="button"
                aria-label="有帮助"
                aria-pressed={vote === 'up'}
                onClick={() => handleVote('up')}
                className={`flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md transition active:scale-90 ${
                  vote === 'up'
                    ? 'bg-emerald-50 text-[#0F8A5F]'
                    : 'text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700'
                }`}
                title="有帮助"
              >
                <ThumbsUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label="待优化"
                aria-pressed={vote === 'down'}
                onClick={() => handleVote('down')}
                className={`flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md transition active:scale-90 ${
                  vote === 'down'
                    ? 'bg-rose-50 text-[#DC2626]'
                    : 'text-slate-400 hover:bg-[#F3F6FA] hover:text-slate-700'
                }`}
                title="待优化"
              >
                <ThumbsDown className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};

/**
 * 动态三柱声波 + 流光扫过思考指示器
 */
const AiThinkingIndicator: React.FC<{ accentBar: string; agentTitle: string }> = ({
  accentBar,
  agentTitle,
}) => {
  const [phase, setPhase] = useState(0);
  const phases = ['正在理解您的问题', '检索企业知识库与实时数据', '整理结构化答复'];

  useEffect(() => {
    const t1 = window.setTimeout(() => setPhase(1), 160);
    const t2 = window.setTimeout(() => setPhase(2), 340);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.18 }}
      className="relative inline-flex items-center gap-3 overflow-hidden rounded-2xl border border-[#DCE7FE] bg-white px-4 py-2.5 shadow-[0_2px_10px_rgba(35,86,216,0.06)]"
    >
      <motion.span
        aria-hidden="true"
        animate={{ x: ['-120%', '220%'] }}
        transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-[#EEF3FF]/80 to-transparent"
      />
      <div className="relative z-10 flex h-4 items-end gap-[3px]" aria-hidden="true">
        {[0, 1, 2].map((bar) => (
          <motion.span
            key={bar}
            animate={{ height: ['5px', '15px', '6px'] }}
            transition={{
              duration: 0.72,
              repeat: Infinity,
              delay: bar * 0.14,
              ease: 'easeInOut',
            }}
            className={`w-[3px] rounded-full ${accentBar}`}
          />
        ))}
      </div>
      <div className="relative z-10 flex items-center gap-1.5 text-xs">
        <span className="font-semibold text-slate-800">{agentTitle}</span>
        <span className="text-slate-300">·</span>
        <AnimatePresence mode="wait">
          <motion.span
            key={phase}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.14 }}
            className="text-slate-500"
          >
            {phases[phase]}...
          </motion.span>
        </AnimatePresence>
      </div>
    </motion.div>
  );
};

interface AiAssistantWorkspaceProps {
  mode: 'drawer' | 'page';
  initialPrompt?: string | null;
  onInitialPromptConsumed?: () => void;
  onCloseDrawer?: () => void;
  onOpenConfigDrawer?: (agentId: string) => void;
}

export const AiAssistantWorkspace: React.FC<AiAssistantWorkspaceProps> = ({
  mode,
  initialPrompt,
  onInitialPromptConsumed,
  onCloseDrawer,
  onOpenConfigDrawer,
}) => {
  const navigate = useNavigate();
  const {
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
    activeAiAgentId,
    setActiveAiAgentId,
    aiPrefillPrompt,
    clearAiPrefillPrompt,
    addDailyReport,
    launchHrConversionWorkflow,
    openTaskDetail,
    pushToast,
  } = useOAStore();

  const {
    employees: hrEmployees,
    candidates: hrCandidates,
    attendanceList: hrAttendance,
    salaryHonorLogs: hrSalaryLogs,
    portraitMolds: hrPortraitMolds,
  } = useHRStore();

  const [remoteAgents, setRemoteAgents] = useState<AiAgentProfile[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const normalizedAgents = useMemo(
    () => isRemoteApiMode() ? remoteAgents ?? [] : normalizeAiAgentsList(aiPlatformConfig.agents),
    [remoteAgents, aiPlatformConfig.agents]
  );

  const enabledAgents = useMemo(
    () => normalizedAgents.filter((a) => a.enabled),
    [normalizedAgents]
  );

  const activeAgent = useMemo(
    () => enabledAgents.find((a) => a.id === activeAiAgentId) || enabledAgents[0],
    [enabledAgents, activeAiAgentId]
  );

  const [histories, setHistories] = useState<Record<string, WorkspaceChatMessage[]>>({});
  const [remoteTodos, setRemoteTodos] = useState<{ items: WorkflowTaskItem[]; total: number } | null>(null);
  const [todoError, setTodoError] = useState(false);
  const [latestStreamId, setLatestStreamId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const inputText = activeAgent ? drafts[activeAgent.id] ?? '' : '';
  const setInputText = (text: string, agentId = activeAgent?.id) => {
    if (agentId) setDrafts((prev) => ({ ...prev, [agentId]: text }));
  };
  const [thinking, setThinking] = useState(false);
  const [activeStreamMsgId, setActiveStreamMsgId] = useState<string | null>(null);
  const [busyActionType, setBusyActionType] = useState<string | null>(null);
  const [replyChannel, setReplyChannel] = useState<'remote' | 'mock' | 'fallback'>(
    isRemoteApiMode() ? 'remote' : 'mock'
  );
  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [railSearch, setRailSearch] = useState('');
  const [probationChecked, setProbationChecked] = useState<string[]>(isRemoteApiMode() ? [] : ['c1', 'c3']);
  const chatAbortRef = useRef<AbortController | null>(null);
  const { width: viewportWidth } = useViewport();
  const isXlDesktop = viewportWidth >= 1280;
  const railHost = useRef<HTMLDivElement>(null);
  const inspectorHost = useRef<HTMLDivElement>(null);
  const overlayId = React.useId();
  useEffect(() => {
    if (isXlDesktop || !activeAgent || mode !== 'page') return;
    if (mobileRailOpen && railHost.current) {
      return registerOverlay(overlayId, railHost.current, () => setMobileRailOpen(false));
    }
    if (mobileInspectorOpen && inspectorHost.current) {
      return registerOverlay(overlayId, inspectorHost.current, () => setMobileInspectorOpen(false));
    }
  }, [isXlDesktop, mode, mobileRailOpen, mobileInspectorOpen, overlayId, activeAgent?.id]);

  useEffect(() => {
    if (isXlDesktop) {
      setMobileRailOpen(false);
      setMobileInspectorOpen(false);
    }
  }, [isXlDesktop]);

  useEffect(() => {
    if (!isRemoteApiMode()) return;
    const controller = new AbortController();
    const reload = () => setRevision((v) => v + 1);
    window.addEventListener(AI_AGENTS_CHANGED, reload);
    setLoadFailed(false);
    void aiAssistantApi.listAiAgents(INITIAL_AI_PLATFORM_CONFIG.agents, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setRemoteAgents(res.data);
        setLoadFailed(res.source !== 'remote');
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => {
      window.removeEventListener(AI_AGENTS_CHANGED, reload);
      controller.abort();
    };
  }, [revision, user?.id]);

  useEffect(() => {
    if (!isRemoteApiMode() || !user) {
      setRemoteTodos(null);
      return;
    }
    let sequence = 0;
    const loadRemoteTodos = () => {
      const current = ++sequence;
      setTodoError(false);
      void listTasks('todo', { pageSize: 20 }, { currentUserName: user.name })
        .then((res) => {
          if (current === sequence) {
            setRemoteTodos({ items: res.items, total: res.meta.total ?? res.items.length });
          }
        })
        .catch(() => {
          if (current === sequence) {
            setRemoteTodos(null);
            setTodoError(true);
          }
        });
    };
    loadRemoteTodos();
    window.addEventListener(WORKFLOW_MUTATED_EVENT, loadRemoteTodos);
    return () => {
      sequence++;
      window.removeEventListener(WORKFLOW_MUTATED_EVENT, loadRemoteTodos);
    };
  }, [user?.id, user?.username, user?.name]);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
    };
  }, []);

  const toggleProbationCheck = useCallback((id: string) => {
    setProbationChecked((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const streamObserver = useRef<ResizeObserver | null>(null);
  const [showLatest, setShowLatest] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pinnedBottomRef = useRef(true);

  const currentMessages = activeAgent ? histories[activeAgent.id] || [] : [];

  const handleScroll = useCallback(() => {
    const el = scrollAreaRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinnedBottomRef.current = distanceFromBottom < 84;
    setShowLatest(!pinnedBottomRef.current);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollAreaRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }, []);

  // 欢迎页切到对话时会替换内容节点，观察器也跟随新节点。
  const attachStreamContent = useCallback((node: HTMLDivElement | null) => {
    streamObserver.current?.disconnect();
    if (!node) return;
    streamObserver.current = new ResizeObserver(() => {
      if (pinnedBottomRef.current) scrollToBottom(false);
    });
    streamObserver.current.observe(node);
  }, [scrollToBottom]);

  useEffect(() => {
    pinnedBottomRef.current = true;
    setShowLatest(false);
  }, [activeAgent?.id]);

  useEffect(() => {
    if (!currentMessages.length || !pinnedBottomRef.current) return;
    const frame = window.requestAnimationFrame(() => scrollToBottom(false));
    return () => window.cancelAnimationFrame(frame);
  }, [currentMessages.length, activeAgent?.id, scrollToBottom]);

  // 自适应多行输入高度
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(112, Math.max(38, ta.scrollHeight))}px`;
  }, [inputText]);

  const myPendingTodos = useMemo(() => {
    // 服务端的本人待办包含有效委托，不能再按原处理人姓名删掉委托单。
    const source = isRemoteApiMode() ? remoteTodos?.items ?? [] : filterMyPendingTodos(tasks, user);
    return source.map((t) => ({
      ...t,
      title: formatTaskTitle(t.title),
    }));
  }, [remoteTodos, tasks, user]);

  // 实时个人状态微胶囊（用于个人助理零态快捷直达，待办数严格按本人过滤）
  const todoCount = isRemoteApiMode() ? remoteTodos?.total : myPendingTodos.length;
  const livePersonalBadges = useMemo(() => {
    const todoBadge: { label: string; prompt: string; dotCls?: string }[] =
      todoCount == null
        ? []
        : [{ label: `待办审批 ${todoCount} 项`, prompt: '我今天有哪些待办审批和重点跟进项目？' }];
    if (isRemoteApiMode()) return todoBadge;
    const activePrjCnt = visibleProjects.filter((p) => p.projectStatus === '跟单中').length;
    const warnDays = methodologyConfig.stageWarnDays || 14;
    const stagnantCnt = visibleProjects.filter(
      (p) => p.projectStatus === '跟单中' && (p.stageStayDays ?? p.stagnantDays ?? 0) >= warnDays
    ).length;
    return [
      ...todoBadge,
      { label: `在跟商机 ${activePrjCnt} 个`, prompt: '我的业绩目标达成怎么样？还差多少？' },
      {
        label: `滞留预警 ${stagnantCnt} 个`,
        prompt: '哪些项目停留超期需要提前预警？',
        dotCls: stagnantCnt > 0 ? 'bg-[#D97706]' : undefined,
      },
    ];
  }, [todoCount, visibleProjects, methodologyConfig.stageWarnDays]);

  const stopGeneration = useCallback(() => {
    const controller = chatAbortRef.current;
    if (!controller) return;
    controller.abort();
    chatAbortRef.current = null;
    setThinking(false);
    if (activeAgent && activeStreamMsgId) {
      setHistories((prev) => {
        const list = prev[activeAgent.id] || [];
        const nextList = list
          .map((m) =>
            m.id === activeStreamMsgId
              ? { ...m, isLiveStreaming: false, streamStatusLabel: undefined }
              : m
          )
          .filter(
            (m) =>
              m.id !== activeStreamMsgId ||
              Boolean(m.content.trim() || m.widget || m.actionConfirms?.length)
          );
        return { ...prev, [activeAgent.id]: nextList };
      });
    }
    setActiveStreamMsgId(null);
    pushToast('已停止生成', 'info');
  }, [activeAgent, activeStreamMsgId, pushToast]);

  const sendQuestion = async (rawQuestion: string, targetAgentOverride?: AiAgentProfile) => {
    const q = rawQuestion.trim();
    const targetAgent = targetAgentOverride || activeAgent;
    if (!q || !targetAgent) return;
    if (thinking || chatAbortRef.current) {
      pushToast('请等待当前回答完成，或停止生成', 'info');
      return;
    }

    if (targetAgentOverride && targetAgentOverride.id !== activeAgent?.id) {
      setActiveAiAgentId(targetAgentOverride.id);
    }

    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const userMsg: WorkspaceChatMessage = {
      id: `u-msg-${Date.now()}`,
      role: 'user',
      content: q,
      timestamp: ts,
    };
    const streamMsgId = `ai-live-${Date.now() + 1}`;
    const placeholderMsg: WorkspaceChatMessage = {
      id: streamMsgId,
      role: 'assistant',
      content: '',
      timestamp: ts,
      isLiveStreaming: true,
      streamStatusLabel: '正在理解您的问题并核对权限范围…',
      actionConfirms: [],
    };

    const agentId = targetAgent.id;
    const prevHistory = (histories[agentId] || []).map((m) => ({
      role: m.role,
      content: m.content,
    }));
    pinnedBottomRef.current = true;
    setShowLatest(false);
    setHistories((prev) => ({
      ...prev,
      [agentId]: [...(prev[agentId] || []), userMsg, placeholderMsg],
    }));
    if (drafts[agentId]?.trim() === q) setInputText('', agentId);
    setThinking(true);
    setActiveStreamMsgId(streamMsgId);

    const liveContext = {
      user,
      tasks: myPendingTodos,
      customers,
      visibleCustomers,
      visibleProjects,
      visibleAssets,
      visibleSalesTargets,
      dailyReports,
      hubData,
      articles,
      methodologyConfig,
      hrEmployees,
      hrCandidates,
      hrAttendance,
      hrSalaryLogs,
      hrPortraitMolds,
    };

    const controller = new AbortController();
    chatAbortRef.current = controller;
    let receivedAnyDelta = false;
    let wasForbidden = false;

    const patchStreamMsg = (
      updater: (msg: WorkspaceChatMessage) => WorkspaceChatMessage
    ) => {
      setHistories((prev) => ({
        ...prev,
        [agentId]: (prev[agentId] || []).map((m) =>
          m.id === streamMsgId ? updater(m) : m
        ),
      }));
    };

    try {
      const result = await aiAssistantApi.streamAiChat(
        {
          agent: targetAgent,
          allAgents: normalizedAgents,
          question: q,
          history: prevHistory,
          liveContext,
          llm: aiPlatformConfig.llm,
          signal: controller.signal,
        },
        {
          onStatus: (ev) => {
            if (controller.signal.aborted) return;
            patchStreamMsg((m) => ({ ...m, streamStatusLabel: ev.label }));
          },
          onDelta: (ev) => {
            if (controller.signal.aborted) return;
            receivedAnyDelta = true;
            patchStreamMsg((m) => ({
              ...m,
              content: m.content + ev.text,
              streamStatusLabel: undefined,
            }));
          },
          onWidget: (widget) => {
            if (controller.signal.aborted) return;
            patchStreamMsg((m) => ({ ...m, widget }));
          },
          onActionConfirm: (action) => {
            if (controller.signal.aborted) return;
            patchStreamMsg((m) => {
              const existing = m.actionConfirms || [];
              if (existing.some((a) => a.actionId === action.actionId)) return m;
              return { ...m, actionConfirms: [...existing, action] };
            });
          },
          onForbidden: (forbiddenMsg) => {
            wasForbidden = true;
            patchStreamMsg(() => ({
              ...forbiddenMsg,
              id: streamMsgId,
              isLiveStreaming: false,
              streamStatusLabel: undefined,
            }));
          },
          onDone: (doneEv) => {
            const firstSrc = doneEv.sources?.[0]?.title?.trim();
            patchStreamMsg((m) => ({
              ...m,
              isLiveStreaming: false,
              streamStatusLabel: undefined,
              sourceTag: firstSrc ? `来源 · ${firstSrc}` : m.sourceTag,
              tokensUsed: doneEv.tokensUsed,
              quotaRemaining: doneEv.quotaRemaining,
            }));
          },
        },
        controller.signal
      );

      setReplyChannel(result.source);
      if (wasForbidden) return;

      patchStreamMsg((m) => ({
        ...m,
        content: m.content || result.data.content,
        highlights: result.data.highlights ?? m.highlights,
        bullets: result.data.bullets ?? m.bullets,
        actions: result.data.actions ?? m.actions,
        widget: m.widget ?? result.data.widget,
        sourceTag: m.sourceTag || result.data.sourceTag,
        timestamp: result.data.timestamp || m.timestamp,
        isLiveStreaming: false,
        streamStatusLabel: undefined,
      }));
      setLatestStreamId(null);
    } catch {
      if (controller.signal.aborted) {
        patchStreamMsg((m) => ({
          ...m,
          isLiveStreaming: false,
          streamStatusLabel: undefined,
        }));
        return;
      }
      if (!receivedAnyDelta) {
        setHistories((prev) => ({
          ...prev,
          [agentId]: (prev[agentId] || []).filter(
            (msg) => msg.id !== userMsg.id && msg.id !== streamMsgId
          ),
        }));
        setDrafts((prev) => ({ ...prev, [agentId]: prev[agentId] || q }));
      } else {
        patchStreamMsg((m) => ({
          ...m,
          isLiveStreaming: false,
          streamStatusLabel: undefined,
        }));
      }
      pushToast('发送失败，请重试', 'warning');
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
        setThinking(false);
        setActiveStreamMsgId(null);
      }
    }
  };

  const chooseAgent = (id: string) => {

    setActiveAiAgentId(id);
  };

  const clearConversation = (agentId: string) => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setThinking(false);
    setActiveStreamMsgId(null);
    setLatestStreamId(null);
    setShowLatest(false);
    pinnedBottomRef.current = true;
    setInputText('', agentId);
    textareaRef.current?.focus({ preventScroll: true });
    setHistories((prev) => ({ ...prev, [agentId]: [] }));
  };

  const regenerateReply = async (assistantMsgId: string) => {
    if (!activeAgent || thinking) return;
    const list = histories[activeAgent.id] || [];
    const idx = list.findIndex((m) => m.id === assistantMsgId);
    if (idx <= 0) return;
    const prevUser = [...list.slice(0, idx)].reverse().find((m) => m.role === 'user');
    if (!prevUser) return;
    await sendQuestion(prevUser.content);
  };

  useEffect(() => {
    if (aiPrefillPrompt && activeAgent) {
      const prompt = aiPrefillPrompt;
      clearAiPrefillPrompt();
      void sendQuestion(prompt);
    }
  }, [aiPrefillPrompt, activeAgent?.id]);

  useEffect(() => {
    if (initialPrompt && activeAgent) {
      const prompt = initialPrompt;
      onInitialPromptConsumed?.();
      void sendQuestion(prompt);
    }
  }, [initialPrompt, activeAgent?.id]);

  const openAgentConfig = () => {
    if (!activeAgent || !user?.isAdmin) return;
    if (onOpenConfigDrawer) {
      onOpenConfigDrawer(activeAgent.id);
    } else {
      onCloseDrawer?.();
      navigate('/admin/system/ai-agents');
    }
  };

  const handleAction = async (act: AiReplyAction) => {
    if (act.type === 'navigate' && act.target) {
      onCloseDrawer?.();
      navigate(act.target);
      return;
    }
    if (act.type === 'start_hr_conversion') {
      // 共享发起函数当前绑定工作报告，不能冒充转正审批。
      if (isRemoteApiMode()) {
        pushToast('转正申请暂未开通', 'warning');
        return;
      }
      if (busyActionType) return;
      setBusyActionType('start_hr_conversion');
      try {
        await launchHrConversionWorkflow();
      } finally {
        setBusyActionType(null);
      }
      return;
    }
    if (act.type === 'sync_daily_report') {
      if (busyActionType) return;
      const today = getTodayStr();
      const resultText = (act.payload || '').trim() || '已完成今日客户与商机事项推进。';
      const customerMatch = resultText.match(/【([^】]{1,20})】/);
      const payload: CreateDailyReportInput = {
        day: Number(today.slice(8, 10)) || new Date().getDate(),
        date: today,
        owner: user?.name || '向望俊',
        dept: user?.department || '销售一部（政企与制造）',
        workType: '商务谈判',
        workMode: '远程会议',
        customerShort: customerMatch?.[1]?.trim() || '综合商机',
        plan: 'AI 助理整理今日重点工作推进',
        result: resultText,
        status: '已闭环',
      };
      setBusyActionType('sync_daily_report');
      try {
        const res = await dailyReportApi.createDailyReport(payload);
        if (isRemoteApiMode() && res.source === 'fallback') {
          pushToast(res.fallbackReason || '工作日报提交失败，请稍后重试', 'error');
          return;
        }
        const saved = res.data;
        addDailyReport({
          id: saved.id,
          code: saved.code,
          day: saved.day || payload.day,
          date: saved.date || payload.date,
          owner: saved.owner || payload.owner,
          dept: saved.dept || payload.dept,
          workType: saved.workType || payload.workType,
          workMode: saved.workMode || payload.workMode,
          customerShort: saved.customerShort || payload.customerShort,
          plan: saved.plan || payload.plan,
          result: saved.result || payload.result,
          status: saved.status || payload.status,
          reviewed: Boolean(saved.reviewed),
          readByOwner: Boolean(saved.readByOwner),
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '工作日报提交失败，请稍后重试', 'error');
      } finally {
        setBusyActionType(null);
      }
      return;
    }
    if (act.type === 'open_config') {
      openAgentConfig();
    }
  };

  if (!activeAgent) {
    return (
      <div role="status" className="flex items-center justify-center gap-3 p-8 text-sm text-slate-600">
        {loadFailed ? '助理加载失败' : isRemoteApiMode() && remoteAgents === null ? '正在加载助理…' : '暂无可用助理'}
        {isRemoteApiMode() && (loadFailed || remoteAgents !== null) && (
          <button className="oa-btn-ghost" type="button" onClick={() => setRevision((v) => v + 1)}>重新加载</button>
        )}
      </div>
    );
  }

  const ActiveIcon = AGENT_ICON_MAP[activeAgent.icon] || Bot;
  const activeStyle = AGENT_ACCENT_MAP[activeAgent.accent] || AGENT_ACCENT_MAP.brand;
  const personalAgents = enabledAgents.filter((a) => a.kind === 'personal');
  const deptAgents = enabledAgents.filter((a) => a.kind === 'department');
  const displayAgentTitle =
    activeAgent.kind === 'personal' && user?.name
      ? `${user.name}的个人助理`
      : activeAgent.name;
  const hasConversation = currentMessages.length > 0;

  // 未提问过的追问胶囊（点击后平滑淡出并补位，零裁切）
  const activeKnowledgeItems = Array.isArray(activeAgent.knowledgeItems)
    ? activeAgent.knowledgeItems
    : [];
  const activeQuickPrompts = Array.isArray(activeAgent.quickPrompts)
    ? activeAgent.quickPrompts
    : [];
  const askedSet = new Set(
    currentMessages.filter((m) => m.role === 'user').map((m) => m.content.trim())
  );
  const unaskedFollowUps = activeQuickPrompts
    .filter((p) => !askedSet.has(p.trim()))
    .slice(0, 2);

  const composerPlaceholder = (() => {
    if (activeAgent.kind === 'personal') return '询问今日待办、重点商机或生成日报...';
    if (activeAgent.id === 'agent-hr-admin') return '问问薪酬构成、转正条件或考勤报销...';
    if (activeAgent.id === 'agent-sales') return '查客户归属、滞留项目或赢单方法论...';
    if (activeAgent.id === 'agent-presales') return '查 POC 阶段项目、三会标准或方案要点...';
    if (activeAgent.id === 'agent-commerce') return '查价格审批、毛利红线或合同回款...';
    if (activeAgent.id === 'agent-delivery') return '查临期过保资产、在途交付或 KCP 节点...';
    return `向「${displayAgentTitle}」输入您的问题...`;
  })();

  const chatBody = (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC]">
      {/* 按当前智能体柔和切换的顶缘微环境光 */}
      <motion.div
        key={`ambient-${activeAgent.accent}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.45 }}
        style={{ background: activeStyle.ambient }}
        className="pointer-events-none absolute inset-x-0 top-0 h-60"
        aria-hidden="true"
      />

      {/* 顶部精炼单行状态条（手机/平板滑出抽屉选择器，宽屏桌面左右栏专注模式切换） */}
      <div className="relative z-10 flex h-[50px] shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0]/90 bg-white/88 px-3 backdrop-blur-md sm:px-4">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          {mode === 'page' && isXlDesktop && (
            <button
              type="button"
              aria-expanded={leftRailOpen}
              onClick={() => setLeftRailOpen((v) => !v)}
              title={leftRailOpen ? '收起智能体列表' : '展开智能体列表'}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                leftRailOpen
                  ? 'text-slate-500 hover:bg-[#F3F6FA] hover:text-slate-900'
                  : 'bg-[#EEF3FF] text-[#2356D8]'
              }`}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          {mode === 'page' && !isXlDesktop ? (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={mobileRailOpen}
              onClick={() => setMobileRailOpen(true)}
              aria-label="切换数字助理与历史会话"
              className="flex min-h-[36px] min-w-0 items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] pl-1.5 pr-2.5 transition hover:border-[#9BB8FD] hover:bg-white active:scale-[0.98]"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${activeStyle.gradient} text-white shadow-[0_2px_6px_rgba(35,86,216,0.2)]`}
              >
                <ActiveIcon className="h-3.5 w-3.5" />
              </span>
              <span className="truncate text-[13px] font-bold text-slate-900">
                {displayAgentTitle}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeAgent.id}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 6 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="flex min-w-0 items-center gap-2"
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${activeStyle.gradient} text-white shadow-[0_2px_6px_rgba(35,86,216,0.2)]`}
                >
                  <ActiveIcon className="h-3.5 w-3.5" />
                </span>
                <span className="truncate text-[13.5px] font-bold text-slate-900">
                  {displayAgentTitle}
                </span>
                <span className="hidden shrink-0 rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0] sm:inline">
                  {activeAgent.kind === 'personal'
                    ? user?.department || '个人专属'
                    : activeAgent.department}
                </span>
                <span className="hidden items-center gap-1.5 text-[11px] font-medium text-[#0F8A5F] md:inline-flex">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0F8A5F] opacity-50" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
                  </span>
                  在线
                </span>
              </motion.div>
            </AnimatePresence>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <AnimatePresence>
            {hasConversation && (
              <motion.button
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                type="button"
                onClick={() => clearConversation(activeAgent.id)}
                className="oa-btn-ghost min-h-[34px] px-2 text-[11px] sm:h-7 sm:min-h-0 sm:px-2.5"
                aria-label="新对话"
                title="新对话"
              >
                <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                <span className="hidden sm:inline">新对话</span>
              </motion.button>
            )}
          </AnimatePresence>
          {user?.isAdmin && (
            <button
              type="button"
              onClick={openAgentConfig}
              className="oa-btn-ghost min-h-[34px] px-2 text-[11px] sm:h-7 sm:min-h-0 sm:px-2.5"
              aria-label="自定义知识"
              title="自定义知识"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8] sm:h-3 sm:w-3" />
              <span className="hidden sm:inline">自定义知识</span>
              {activeKnowledgeItems.length > 0 && (
                <span className="hidden sm:inline rounded-full bg-[#EEF3FF] px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-[#1D46B8]">
                  {activeKnowledgeItems.length}
                </span>
              )}
            </button>
          )}
          {mode === 'page' && (
            <button
              type="button"
              onClick={() => {
                if (isXlDesktop) setRightPanelOpen((v) => !v);
                else setMobileInspectorOpen(true);
              }}
              title={
                isXlDesktop
                  ? rightPanelOpen
                    ? '收起实时参考面板'
                    : '展开实时参考面板'
                  : '打开业务速览与制度词条'
              }
              aria-expanded={isXlDesktop ? rightPanelOpen : mobileInspectorOpen}
              aria-label={isXlDesktop && rightPanelOpen ? '收起业务速览与制度词条' : '打开业务速览与制度词条'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition sm:h-7 sm:w-7 ${
                (isXlDesktop && rightPanelOpen) || (!isXlDesktop && mobileInspectorOpen)
                  ? 'bg-[#EEF3FF] text-[#2356D8]'
                  : 'text-slate-500 hover:bg-[#F3F6FA] hover:text-slate-900'
              }`}
            >
              <PanelRight className="h-4 w-4" />
            </button>
          )}
          {mode === 'drawer' && (
            <button
              type="button"
              onClick={() => {
                onCloseDrawer?.();
                navigate('/application/synergy/aiAssistant');
              }}
              className="oa-btn-ghost min-h-[32px] px-2 text-[11px] sm:h-7 sm:min-h-0"
              title="在全屏工作台打开"
            >
              <Maximize2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
            </button>
          )}
        </div>
      </div>

      {/* 主对话画布（零态居中欢迎 + 对话态沉浸流式卡片） */}
      <div
        ref={scrollAreaRef}
        aria-label="对话记录"
        role="region"
        tabIndex={0}
        onScroll={handleScroll}
        className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-[#2356D8] px-3 py-3.5 sm:px-5 sm:py-5"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeAgent.id}-${hasConversation ? 'chat' : 'welcome'}`}
            ref={hasConversation ? attachStreamContent : undefined}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className={`mx-auto max-w-3xl ${!hasConversation ? 'flex min-h-full flex-col justify-center' : ''}`}
          >
            {!hasConversation ? (
              /* 零态呼吸感欢迎画布 */
              <div
                className={`my-auto flex flex-col items-center text-center ${
                  mode === 'page' ? 'py-4 sm:py-6' : 'py-3 sm:py-4'
                }`}
              >
                <div className="relative mb-3.5 sm:mb-4">
                  <motion.span
                    animate={{ scale: [1, 1.16, 1], opacity: [0.22, 0.06, 0.22] }}
                    transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
                    className={`absolute -inset-2.5 rounded-2xl bg-gradient-to-br ${activeStyle.gradient}`}
                  />
                  <motion.div
                    initial={{ scale: 0.86, rotate: -6 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={SPRING_FAST}
                    className={`relative flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${activeStyle.gradient} text-white shadow-[0_8px_24px_rgba(35,86,216,0.22)]`}
                  >
                    <ActiveIcon className="h-6 w-6" />
                  </motion.div>
                </div>

                <h2 className="hidden text-[18px] font-bold tracking-tight text-slate-900 sm:block">
                  {displayAgentTitle}
                </h2>
                <p className="mt-1 max-w-lg text-xs leading-relaxed text-slate-500 [text-wrap:balance] sm:mt-1.5">
                  {formatWelcomeSubtitle(activeAgent.welcomeMessage)}
                </p>

                {/* 实时状态胶囊（个人助理）或专属知识主题胶囊（部门智能体） */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                  {activeAgent.kind === 'personal'
                    ? livePersonalBadges.map((b, i) => (
                        <motion.button
                          key={b.label}
                          type="button"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18, delay: 0.03 + i * 0.04 }}
                          whileHover={{ y: -1 }}
                          whileTap={{ scale: 0.97 }}
                          onClick={() => void sendQuestion(b.prompt)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE3EE] bg-white/90 px-3 py-1 text-[11px] font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#2356D8]/50 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${b.dotCls || activeStyle.dot}`} />
                          <span className="tabular-nums">{b.label}</span>
                        </motion.button>
                      ))
                    : activeKnowledgeItems.map((entry, i) => (
                        <motion.button
                          key={entry.id}
                          type="button"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18, delay: 0.03 + i * 0.035 }}
                          whileHover={{ y: -1 }}
                          whileTap={{ scale: 0.97 }}
                          onClick={() => void sendQuestion(entry.title)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE3EE] bg-white/90 px-3 py-1 text-[11px] font-medium text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#2356D8]/50 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${activeStyle.dot}`} />
                          <span>{entry.category}</span>
                        </motion.button>
                      ))}
                </div>

                {activeQuickPrompts.length > 0 && (
                  <div className="mt-5 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                    {activeQuickPrompts.map((prompt, idx) => (
                      <motion.button
                        key={prompt}
                        type="button"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22, delay: 0.06 + idx * 0.045, ease: EASE_OUT }}
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => void sendQuestion(prompt)}
                        className="group flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 text-left text-xs font-medium text-slate-700 shadow-[0_1px_3px_rgba(15,23,42,0.03)] transition-colors hover:border-[#2356D8]/50 hover:bg-[#FAFBFD] hover:text-[#1D46B8] hover:shadow-[0_6px_18px_rgba(35,86,216,0.08)] sm:px-4"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold tabular-nums ${activeStyle.bg} ${activeStyle.text}`}
                          >
                            0{idx + 1}
                          </span>
                          <span className="leading-snug">{prompt}</span>
                        </div>
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#F3F6FA] text-slate-400 transition group-hover:bg-[#EEF3FF] group-hover:text-[#2356D8]">
                          <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                        </span>
                      </motion.button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* 活跃对话消息流 */
              <div className="space-y-4 pb-2">
                {currentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'user' ? (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.18, ease: EASE_OUT }}
                        className="max-w-[88%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl rounded-tr-sm bg-gradient-to-br from-[#2356D8] to-[#1D46B8] px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-[0_4px_14px_rgba(35,86,216,0.22)] sm:max-w-[80%] sm:px-4 sm:text-[12.5px]"
                      >
                        {msg.content}
                      </motion.div>
                    ) : (
                      <AssistantReplyCard
                        msg={msg}
                        shouldStream={msg.id === latestStreamId}
                        displayAgentTitle={displayAgentTitle}
                        ActiveIcon={ActiveIcon}
                        activeStyle={activeStyle}
                        onAction={(act) => void handleAction(act)}
                        onActionConfirmSuccess={(confirmedAct, editedPayload) => {
                          pushToast(`已确认执行「${confirmedAct.title}」`, 'success');
                          if (
                            !isRemoteApiMode() &&
                            confirmedAct.endpoint.includes('daily-reports')
                          ) {
                            const today = getTodayStr();
                            const validWorkTypes: CreateDailyReportInput['workType'][] = [
                              '客户拜访',
                              '方案交流',
                              '项目交付',
                              '商务谈判',
                              '客户经营',
                              '内部协同',
                            ];
                            const validWorkModes: CreateDailyReportInput['workMode'][] = [
                              '电话沟通',
                              '现场上门',
                              '远程会议',
                              '驻场实施',
                            ];
                            const rawType = String(editedPayload.workType || '');
                            const rawMode = String(editedPayload.workMode || '');
                            const workType: CreateDailyReportInput['workType'] = validWorkTypes.includes(
                              rawType as CreateDailyReportInput['workType']
                            )
                              ? (rawType as CreateDailyReportInput['workType'])
                              : '商务谈判';
                            const workMode: CreateDailyReportInput['workMode'] = validWorkModes.includes(
                              rawMode as CreateDailyReportInput['workMode']
                            )
                              ? (rawMode as CreateDailyReportInput['workMode'])
                              : '远程会议';
                            addDailyReport({
                              id: `dr-ai-${Date.now()}`,
                              code: `RB-${today.replace(/-/g, '')}-${Math.floor(10 + Math.random() * 89)}`,
                              day: Number(today.slice(8, 10)) || new Date().getDate(),
                              date: String(editedPayload.date || today),
                              owner: user?.name || '向望俊',
                              dept: user?.department || '销售一部（政企与制造）',
                              workType,
                              workMode,
                              customerShort: String(editedPayload.customerShort || '综合商机'),
                              plan: String(editedPayload.plan || confirmedAct.title),
                              result: String(editedPayload.result || confirmedAct.summary),
                              status: '已闭环',
                              reviewed: false,
                              readByOwner: true,
                            });
                          } else if (
                            !isRemoteApiMode() &&
                            confirmedAct.endpoint.includes('work-plans')
                          ) {
                            const planDate = String(editedPayload.date || getTodayStr());
                            void dailyReportApi.createWorkPlan({
                              title: String(editedPayload.title || confirmedAct.title),
                              owner: user?.name || '向望俊',
                              dept: user?.department || '销售一部（政企与制造）',
                              progress: 10,
                              targetMonth: planDate.slice(0, 7),
                            });
                          }
                        }}
                        onActionConfirmError={(errMsg) => pushToast(errMsg, 'error')}
                        busyActionType={busyActionType}
                        onCopied={(ok) => pushToast(ok ? '已复制回复内容' : '复制失败，请手动复制', ok ? 'info' : 'error')}
                        onRegenerate={thinking ? undefined : () => void regenerateReply(msg.id)}
                        onOpenConfig={user?.isAdmin ? openAgentConfig : undefined}
                        probationChecked={probationChecked}
                        onToggleProbationCheck={toggleProbationCheck}
                        onNavigate={(path) => {
                          onCloseDrawer?.();
                          navigate(path);
                        }}
                        onOpenTask={(taskId) => {
                          onCloseDrawer?.();
                          const found =
                            myPendingTodos.find((t) => t.id === taskId) ||
                            (!isRemoteApiMode() && tasks.find((t) => t.id === taskId));
                          if (found) openTaskDetail(found);
                        }}
                        onLaunchConversion={isRemoteApiMode() ? undefined : () => void launchHrConversionWorkflow()}
                      />
                    )}
                  </div>
                ))}

                <AnimatePresence>
                  {thinking && !activeStreamMsgId && (
                    <AiThinkingIndicator
                      accentBar={activeStyle.bar}
                      agentTitle={displayAgentTitle}
                    />
                  )}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 底部悬浮感自适应多行输入舱 + 安全区留白 + 弹性追问建议胶囊 */}
      <div className="relative z-10 shrink-0 border-t border-[#E8EDF5] bg-gradient-to-t from-[#F7F9FC] via-[#F7F9FC] to-[#F7F9FC]/85 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-5 sm:pb-4 sm:pt-2.5">
        {showLatest && hasConversation && (
          <button
            type="button"
            onClick={() => {
              pinnedBottomRef.current = true;
              setShowLatest(false);
              scrollToBottom(false);
              textareaRef.current?.focus({ preventScroll: true });
            }}
            className="absolute bottom-full left-1/2 mb-2 inline-flex min-h-9 -translate-x-1/2 items-center gap-1 rounded-full border border-[#C7D8FE] bg-white px-3 text-xs font-medium text-[#2356D8] shadow-sm hover:bg-[#EEF3FF] focus-visible:outline-[#2356D8]"
          >
            <ChevronDown className="h-4 w-4" />回到最新
          </button>
        )}
        <div className="mx-auto max-w-3xl space-y-2">
          <AnimatePresence initial={false}>
            {hasConversation && !thinking && unaskedFollowUps.length > 0 && (
              <motion.div
                layout
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="relative"
              >
                <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pr-7 sm:flex-wrap sm:pr-0">
                  <AnimatePresence mode="popLayout">
                    {unaskedFollowUps.map((p) => (
                      <motion.button
                        key={p}
                        layout
                        type="button"
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        transition={{ duration: 0.16 }}
                        whileHover={{ y: -0.5 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => void sendQuestion(p)}
                        className="max-w-[85vw] shrink-0 truncate rounded-full border border-[#DCE3EE] bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition hover:border-[#2356D8]/50 hover:bg-[#EEF3FF] hover:text-[#1D46B8] sm:max-w-full sm:px-2.5 sm:py-1"
                      >
                        {p}
                      </motion.button>
                    ))}
                  </AnimatePresence>
                </div>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#F7F9FC] to-transparent sm:hidden"
                />
              </motion.div>
            )}
          </AnimatePresence>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(inputText);
            }}
            className="flex items-end gap-2 rounded-2xl border border-[#DCE3EE] bg-white p-1.5 pl-3.5 shadow-[0_4px_20px_rgba(15,23,42,0.06)] transition focus-within:border-[#2356D8] focus-within:ring-4 focus-within:ring-[#2356D8]/10 sm:pl-4"
          >
            <textarea
              ref={textareaRef}
              aria-label="向数字助理提问"
              rows={1}
              value={inputText}
              readOnly={thinking}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.repeat && !e.nativeEvent.isComposing && !thinking) {
                  e.preventDefault();
                  void sendQuestion(inputText);
                }
              }}
              placeholder={composerPlaceholder}
              className="max-h-[112px] min-h-[38px] min-w-0 flex-1 resize-none bg-transparent py-2 text-[13.5px] leading-5 text-slate-900 placeholder:text-slate-400 focus:outline-none sm:min-h-[36px] sm:text-xs"
            />
            {!inputText.trim() && !thinking && (
              <span className="mb-2.5 hidden shrink-0 select-none text-[10.5px] leading-none text-slate-300 xl:inline">
                Enter 发送
              </span>
            )}
            {thinking ? (
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.95 }}
                onClick={stopGeneration}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-[#DC2626] transition hover:bg-rose-100 sm:px-4"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>停止生成</span>
              </motion.button>
            ) : (
              <motion.button
                type="submit"
                disabled={!inputText.trim()}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.95 }}
                className="group inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2356D8] to-[#1D46B8] px-3.5 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(35,86,216,0.28)] transition hover:opacity-95 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none sm:px-4"
              >
                <Send className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                <span>发送</span>
              </motion.button>
            )}
          </form>
        </div>
      </div>
    </div>
  );

  // 抽屉模式：紧凑弹性滑块胶囊切换（全 6 项一屏完整可见，零隐藏滚动）
  const getDrawerShortLabel = (ag: AiAgentProfile) => {
    if (ag.kind === 'personal') return '个人助理';
    if (ag.id === 'agent-hr-admin') return '行政人事';
    if (ag.id === 'agent-sales') return '销售部';
    if (ag.id === 'agent-presales') return '技术售前';
    if (ag.id === 'agent-commerce') return '商务财务';
    if (ag.id === 'agent-delivery') return '交付技服';
    return ag.name.replace(/数字助理|智能体|助理/g, '').trim() || ag.name;
  };

  if (mode === 'drawer') {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <div className="relative shrink-0 border-b border-[#E2E8F0] bg-[#F3F6FA]">
          <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto px-3 py-2 pr-7 sm:flex-wrap sm:pr-3">
            {enabledAgents.map((ag) => {
              const Icon = AGENT_ICON_MAP[ag.icon] || Bot;
              const active = ag.id === activeAgent.id;
              return (
                <button
                  key={ag.id}
                  type="button"
                  disabled={thinking}
                  aria-pressed={active}
                  onClick={(event) => {
                    chooseAgent(ag.id);
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  }}
                  title={ag.name}
                  className={`relative inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors sm:min-h-0 ${
                    active
                      ? 'font-semibold text-white'
                      : 'bg-transparent text-slate-600 [@media(hover:hover)]:hover:bg-white/70 [@media(hover:hover)]:hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="ai-drawer-agent-pill"
                      transition={SPRING_FAST}
                      className="absolute inset-0 rounded-full bg-[#2356D8] shadow-[0_2px_8px_rgba(35,86,216,0.26)]"
                    />
                  )}
                  <Icon className="relative z-10 h-3 w-3" />
                  <span className="relative z-10">{getDrawerShortLabel(ag)}</span>
                </button>
              );
            })}
          </div>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#F3F6FA] to-transparent sm:hidden"
          />
        </div>
        {chatBody}
      </div>
    );
  }

  // 全屏工作台模式：左侧铂灰浮卡空间连续导航 + 最近会话预览 + 右侧对话区
  const renderAgentNavButton = (
    ag: AiAgentProfile,
    isPersonal: boolean,
    inOverlay = false
  ) => {
    const Icon = AGENT_ICON_MAP[ag.icon] || Bot;
    const active = ag.id === activeAgent.id;
    const st = AGENT_ACCENT_MAP[ag.accent] || AGENT_ACCENT_MAP.brand;
    const msgs = histories[ag.id] || [];
    const msgCnt = msgs.length;
    const lastUserQ = [...msgs].reverse().find((m) => m.role === 'user')?.content;

    return (
      <button
        key={ag.id}
        type="button"
        aria-pressed={active}
        disabled={thinking}
        onClick={() => {
          chooseAgent(ag.id);
          if (inOverlay) setMobileRailOpen(false);
        }}
        className={`group relative flex min-h-[46px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
          active ? 'text-[#1D46B8]' : 'text-slate-700 hover:bg-white/80'
        }`}
      >
        {active && (
          <motion.span
            layoutId={inOverlay ? 'ai-mobile-active-agent-bg' : 'ai-page-active-agent-bg'}
            transition={SPRING_FAST}
            className="absolute inset-0 rounded-xl bg-white shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]"
          />
        )}
        {active && (
          <motion.span
            layoutId={inOverlay ? 'ai-mobile-active-agent-bar' : 'ai-page-active-agent-bar'}
            transition={SPRING_FAST}
            className="absolute left-1 top-2.5 bottom-2.5 z-10 w-[3px] rounded-full bg-[#2356D8]"
          />
        )}
        <span
          className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-[1.04] ${
            active
              ? `bg-gradient-to-br ${st.gradient} text-white shadow-sm`
              : `${st.bg} ${st.text}`
          }`}
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="relative z-10 min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-xs font-bold text-slate-900">
              {isPersonal && user?.name ? `${user.name}的个人助理` : ag.name}
            </span>
            {msgCnt > 0 ? (
              <span className="shrink-0 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-[#2356D8]">
                {Math.ceil(msgCnt / 2)} 轮
              </span>
            ) : !isPersonal ? (
              <span className="shrink-0 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-slate-500">
                {(Array.isArray(ag.knowledgeItems) ? ag.knowledgeItems : []).length} 条
              </span>
            ) : null}
          </div>
          <div className="truncate text-[10.5px] text-slate-400">
            {lastUserQ || (isPersonal ? formatPersonalRoleSubtitle(user?.role) : ag.department)}
          </div>
        </div>
      </button>
    );
  };

  // 跨部门高频直达场景（消除左侧下方空白，提升高频任务一步触达效率）
  const quickScenarios = [
    {
      label: '薪酬试算',
      agentId: 'agent-hr-admin',
      prompt: '我的薪酬是怎么构成的？每月几号发薪？',
    },
    {
      label: '转正自检',
      agentId: 'agent-hr-admin',
      prompt: '我如何转正？转正需要哪几个条件？',
    },
    {
      label: '今日日报',
      agentId: 'agent-personal',
      prompt: '帮我整理今天的日报草稿',
    },
    {
      label: '临期资产',
      agentId: 'agent-delivery',
      prompt: '哪些客户设备即将过保或已过保？',
    },
  ];

  const railQ = railSearch.trim().toLowerCase();
  const filteredPersonalAgents = railQ
    ? personalAgents.filter(
        (a) =>
          a.name.toLowerCase().includes(railQ) ||
          a.tagline.toLowerCase().includes(railQ) ||
          (user?.name || '').toLowerCase().includes(railQ)
      )
    : personalAgents;

  const filteredDeptAgents = railQ
    ? deptAgents.filter(
        (a) =>
          a.name.toLowerCase().includes(railQ) ||
          a.department.toLowerCase().includes(railQ) ||
          a.tagline.toLowerCase().includes(railQ)
      )
    : deptAgents;

  const matchedGlobalKnowledge = railQ
    ? enabledAgents
        .flatMap((ag) =>
          (Array.isArray(ag.knowledgeItems) ? ag.knowledgeItems : [])
            .filter(
              (k) =>
                (k.title || '').toLowerCase().includes(railQ) ||
                (k.category || '').toLowerCase().includes(railQ) ||
                (Array.isArray(k.keywords) ? k.keywords : []).some((kw) =>
                  kw.toLowerCase().includes(railQ)
                )
            )
            .map((entry) => ({ agent: ag, entry }))
        )
        .slice(0, 6)
    : [];

  const renderLeftRailInner = (inOverlay: boolean) => (
    <>
      {/* 顶部 50px 搜索槽（与中栏/右栏 50px 顶栏严格平齐） */}
      <div className="flex h-[50px] shrink-0 items-center gap-2 border-b border-[#E2E8F0] bg-white/88 px-2.5 backdrop-blur-md">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="搜索助理或制度"
            value={railSearch}
            onChange={(e) => setRailSearch(e.target.value)}
            placeholder="搜索助理或制度..."
            className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-[#F7F9FC] pl-8 pr-2.5 text-[11.5px] text-slate-800 placeholder:text-slate-400 transition focus:border-[#2356D8] focus:bg-white focus:outline-none"
          />
        </div>
        {inOverlay && (
          <button
            type="button"
            onClick={() => setMobileRailOpen(false)}
            aria-label="关闭助理列表"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#F3F6FA] hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-2.5">
        {railQ && !filteredPersonalAgents.length && !filteredDeptAgents.length && !matchedGlobalKnowledge.length && (
          <div role="status" className="space-y-3 px-2 py-8 text-center text-xs text-slate-600">
            <p>未找到匹配的助理或制度</p>
            <button type="button" className="oa-btn-ghost h-9" onClick={() => setRailSearch('')}>清除搜索</button>
          </div>
        )}
        {filteredPersonalAgents.length > 0 && (
          <div>
            <div className="mb-1 px-2 text-[10.5px] font-semibold tracking-wide text-slate-400">
              个人数字助理
            </div>
            <div className="space-y-1">
              {filteredPersonalAgents.map((ag) => renderAgentNavButton(ag, true, inOverlay))}
            </div>
          </div>
        )}

        {filteredDeptAgents.length > 0 && (
          <div>
            <div className="mb-1 flex items-center justify-between px-2 text-[10.5px] font-semibold tracking-wide text-slate-400">
              <span>部门数字助理</span>
              <span className="tabular-nums">{filteredDeptAgents.length} 个</span>
            </div>
            <div className="space-y-1">
              {filteredDeptAgents.map((ag) => renderAgentNavButton(ag, false, inOverlay))}
            </div>
          </div>
        )}

        {/* 搜索时直出跨部门制度词条命中结果 */}
        {railQ && matchedGlobalKnowledge.length > 0 && (
          <div>
            <div className="mb-1 px-2 text-[10.5px] font-semibold tracking-wide text-slate-400">
              匹配制度 ({matchedGlobalKnowledge.length})
            </div>
            <div className="space-y-1">
              {matchedGlobalKnowledge.map(({ agent, entry }) => (
                <button
                  key={`${agent.id}-${entry.id}`}
                  disabled={thinking}
                  type="button"
                  onClick={() => {
                    setRailSearch('');
                    if (inOverlay) setMobileRailOpen(false);
                    void sendQuestion(entry.title, agent);
                  }}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-left transition hover:border-[#9BB8FD] hover:bg-[#EEF3FF]/40"
                >
                  <div className="truncate text-[11.5px] font-semibold text-slate-800">
                    {entry.title}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {agent.name} · {entry.category}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 常态下展示高频跨部门场景快捷入口 */}
        {!railQ && (
          <div className="border-t border-[#E8EDF5] pt-3">
            <div className="mb-1.5 flex items-center gap-1 px-2 text-[10.5px] font-semibold tracking-wide text-slate-400">
              <Zap className="h-3 w-3 text-[#2356D8]" />
              <span>高频场景直达</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {quickScenarios.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  disabled={thinking}
                  onClick={() => {
                    const target = enabledAgents.find((a) => a.id === sc.agentId);
                    if (inOverlay) setMobileRailOpen(false);
                    void sendQuestion(sc.prompt, target);
                  }}
                  className="min-h-[34px] rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-center text-[11px] font-medium text-slate-700 transition hover:border-[#2356D8]/50 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-[#E8EDF5] bg-white/85 p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between px-1 text-[10.5px] text-slate-400">
          <span className="inline-flex items-center gap-1 truncate">
            <Cpu className="h-3 w-3 shrink-0 text-[#2356D8]" />
            <span className="truncate">
              {replyChannel === 'remote'
                ? '企业数字助理'
                : aiPlatformConfig.llm.mode === 'custom_api'
                ? '外部模型接入'
                : '企业知识库'}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[#0F8A5F]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
            {replyChannel === 'fallback' ? '本地就绪' : '就绪'}
          </span>
        </div>
        {user?.isAdmin && (
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              if (inOverlay) setMobileRailOpen(false);
              openAgentConfig();
            }}
            className="oa-btn-ghost min-h-[36px] w-full justify-center text-[11.5px] sm:h-8 sm:min-h-0"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
            配置助理与知识库
          </motion.button>
        )}
      </div>
    </>
  );

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-[#F7F9FC]">
      {/* 宽屏桌面端（>=1280px）常驻可折叠左侧智能体轨道 */}
      <AnimatePresence initial={false}>
        {isXlDesktop && leftRailOpen && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 228, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="flex h-full shrink-0 flex-col overflow-hidden border-r border-[#E2E8F0] bg-[#FAFBFD]"
          >
            {renderLeftRailInner(false)}
          </motion.aside>
        )}
      </AnimatePresence>

      {chatBody}

      {/* 宽屏桌面端（>=1280px）可折叠右侧实时参考面板 */}
      <AnimatePresence initial={false}>
        {isXlDesktop && rightPanelOpen && (
          <AiContextInspector
            activeAgent={activeAgent}
            myTodos={myPendingTodos}
            todoCount={todoCount}
            todoError={todoError}
            probationChecked={probationChecked}
            onToggleProbationCheck={toggleProbationCheck}
            onAskPrompt={(prompt) => void sendQuestion(prompt)}
            onOpenConfig={openAgentConfig}
          />
        )}
      </AnimatePresence>

      {/* 手机 / 平板（<1280px）滑出式智能体与历史会话抽屉 */}
      {createPortal(<AnimatePresence>
        {!isXlDesktop && mobileRailOpen && (
          <div ref={railHost} className="fixed inset-0 z-[75] flex justify-start">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileRailOpen(false)}
              className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1.5px]"
            />
            <motion.aside
              role="dialog"
              tabIndex={-1}
              aria-modal="true"
              aria-label="选择数字助理"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 430, damping: 38 }}
              className="relative z-10 flex h-[100dvh] w-[min(296px,86vw)] shrink-0 flex-col overflow-hidden border-r border-[#DCE3EE] bg-[#FAFBFD] pt-[env(safe-area-inset-top)] shadow-[14px_0_40px_rgba(15,23,42,0.16)]"
            >
              {renderLeftRailInner(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>, document.body)}

      {/* 手机 / 平板（<1280px）滑出式业务速览与制度词条参考抽屉 */}
      {createPortal(<AnimatePresence>
        {!isXlDesktop && mobileInspectorOpen && (
          <div ref={inspectorHost} className="fixed inset-0 z-[75] flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileInspectorOpen(false)}
              className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1.5px]"
            />
            <div role="dialog" aria-modal="true" aria-label="业务速览与制度词条" tabIndex={-1} className="relative z-10 flex h-full w-full max-w-[340px]">
              <AiContextInspector
              mode="drawer"
              onClose={() => setMobileInspectorOpen(false)}
              activeAgent={activeAgent}
              myTodos={myPendingTodos}
              todoCount={todoCount}
              todoError={todoError}
              probationChecked={probationChecked}
              onToggleProbationCheck={toggleProbationCheck}
              onAskPrompt={(prompt) => {
                setMobileInspectorOpen(false);
                void sendQuestion(prompt);
              }}
              onOpenConfig={() => {
                setMobileInspectorOpen(false);
                openAgentConfig();
              }}
            />
          </div>
          </div>
        )}
      </AnimatePresence>, document.body)}
    </div>
  );
};
