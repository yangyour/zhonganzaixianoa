import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquareText,
  UserCheck,
} from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import type { ApprovalLogEntry, WorkflowNode } from '@/types/oa';

interface WorkflowFlowchartProps {
  nodes: WorkflowNode[];
  logs?: ApprovalLogEntry[];
}

const NODE_THEME = {
  done: {
    bar: 'bg-[#0F8A5F]',
    border: 'border-emerald-200/90 hover:border-emerald-300',
    ring: 'ring-[#0F8A5F]/20',
    badge: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
    iconBg: 'bg-[#0F8A5F] text-white',
    label: '已办',
  },
  active: {
    bar: 'bg-[#2356D8]',
    border: 'border-[#93B4FD] hover:border-[#2356D8]',
    ring: 'ring-[#2356D8]/20',
    badge: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    iconBg: 'bg-[#2356D8] text-white',
    label: '进行中',
  },
  error: {
    bar: 'bg-[#DC2626]',
    border: 'border-rose-200 hover:border-rose-300',
    ring: 'ring-rose-500/20',
    badge: 'bg-rose-50 text-[#DC2626] ring-rose-200/80',
    iconBg: 'bg-[#DC2626] text-white',
    label: '异常',
  },
  pending: {
    bar: 'bg-slate-300',
    border: 'border-[#E2E8F0] hover:border-[#CBD5E1]',
    ring: 'ring-slate-300/30',
    badge: 'bg-slate-100 text-slate-500 ring-slate-200/80',
    iconBg: 'bg-white text-slate-400 ring-1 ring-[#CBD5E1]',
    label: '未开始',
  },
} as const;

function splitAssignees(assignee?: string): string[] {
  if (!assignee) return [];
  return assignee
    .split(/[,，、]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const WorkflowFlowchart: React.FC<WorkflowFlowchartProps> = ({ nodes, logs = [] }) => {
  const defaultId = useMemo(() => {
    const active = nodes.find((n) => n.status === 'active' || n.status === 'error');
    if (active) return active.id;
    const lastDone = [...nodes].reverse().find((n) => n.status === 'done');
    return lastDone?.id ?? nodes[0]?.id ?? null;
  }, [nodes]);

  const [selectedId, setSelectedId] = useState<string | null>(defaultId);
  const trackRef = useRef<HTMLDivElement>(null);

  // 切换流程任务时同步焦点至新流程的当前节点
  useEffect(() => {
    setSelectedId(defaultId);
  }, [defaultId]);

  const doneCount = useMemo(() => nodes.filter((n) => n.status === 'done').length, [nodes]);
  const progressPct = nodes.length > 0 ? Math.round((doneCount / nodes.length) * 100) : 0;

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? nodes[0] ?? null,
    [nodes, selectedId]
  );

  useEffect(() => {
    const track = trackRef.current;
    const current = track?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (!track || !current || !track.clientWidth) return;
    const offset = current.getBoundingClientRect().left - track.getBoundingClientRect().left;
    track.scrollTo({
      left: track.scrollLeft + offset - (track.clientWidth - current.offsetWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [selectedNode?.id]);

  const matchingLogs = useMemo(() => {
    if (!selectedNode) return [];
    const names = splitAssignees(selectedNode.assignee);
    return logs.filter(
      (l) => l.nodeName === selectedNode.label || (names.length > 0 && names.includes(l.operator))
    );
  }, [logs, selectedNode]);

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      {/* 进度摘要与状态图例 */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-slate-900">审批节点流转</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
              {doneCount} / {nodes.length} · {progressPct}%
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 sm:text-[11.5px]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
              已办
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2356D8] opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#2356D8]" />
              </span>
              进行中
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
              异常
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-300" />
              未开始
            </span>
          </div>
        </div>

        {/* 移动端顶部极细进度条 */}
        <div role="progressbar" aria-label="流程进度" aria-valuenow={progressPct} className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF5] md:hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="h-full rounded-full bg-gradient-to-r from-[#0F8A5F] to-[#2356D8]"
          />
        </div>
      </div>

      {/* 手机端（<768px）：清晰纵向时间轴流程图 + 连续无断层连线 + 就地展开审批意见 */}
      <div className="md:hidden">
        <div className="relative">
          {nodes.map((node, idx) => {
            const isLast = idx === nodes.length - 1;
            const nextNode = !isLast ? nodes[idx + 1] : null;
            const theme = NODE_THEME[node.status];
            const isSelected = selectedId === node.id;
            const assignees = splitAssignees(node.assignee);
            const nodeLogs = logs.filter(
              (l) => l.nodeName === node.label || (assignees.length > 0 && assignees.includes(l.operator))
            );
            const connectorDone = node.status === 'done';
            const connectorActive = node.status === 'done' && nextNode?.status === 'active';

            return (
              <div key={node.id} className="relative flex items-stretch gap-3">
                {/* 左侧纵向时间轴节点与无缝连续连线 */}
                <div className="relative flex w-7 shrink-0 flex-col items-center">
                  <span
                    className={`relative z-10 mt-2.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-all ${
                      theme.iconBg
                    } ${
                      node.status === 'active'
                        ? 'shadow-[0_0_0_4px_rgba(35,86,216,0.16)]'
                        : node.status === 'done'
                        ? 'shadow-[0_2px_6px_rgba(15,138,95,0.22)]'
                        : ''
                    }`}
                  >
                    {node.status === 'done' ? (
                      <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                    ) : node.status === 'active' ? (
                      <Clock className="h-3.5 w-3.5" />
                    ) : node.status === 'error' ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className={`-mb-2.5 w-[2px] flex-1 ${
                        connectorActive
                          ? 'bg-gradient-to-b from-[#0F8A5F] to-[#2356D8]'
                          : connectorDone
                          ? 'bg-[#0F8A5F]/65'
                          : 'border-l-2 border-dashed border-[#CBD5E1] bg-transparent'
                      }`}
                    />
                  )}
                </div>

                {/* 右侧单层白卡节点与手风琴意见明细 */}
                <div className={`min-w-0 flex-1 ${isLast ? 'pb-0' : 'pb-2.5'}`}>
                  <div
                    className={`relative overflow-hidden rounded-xl border bg-white transition-all ${
                      theme.border
                    } ${
                      isSelected
                        ? node.status === 'active'
                          ? 'border-[#2356D8] shadow-[0_4px_14px_rgba(35,86,216,0.1)] ring-1 ring-[#2356D8]/25'
                          : node.status === 'done'
                          ? 'border-[#0F8A5F]/70 shadow-[0_3px_10px_rgba(15,138,95,0.08)]'
                          : 'border-[#93B4FD] shadow-[0_3px_10px_rgba(35,86,216,0.08)]'
                        : 'shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                    } ${node.status === 'pending' ? 'opacity-85' : ''}`}
                  >
                    <span className={`absolute inset-y-0 left-0 w-[3px] ${theme.bar}`} />

                    <button
                      type="button"
                      aria-expanded={isSelected}
                      onClick={() => setSelectedId((prev) => (prev === node.id ? null : node.id))}
                      className="flex w-full focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-[#2356D8] flex-col gap-2 py-2.5 pl-3.5 pr-3 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span
                              className={`text-[13px] font-semibold leading-snug ${
                                node.status === 'pending' ? 'text-slate-500' : 'text-slate-900'
                              }`}
                            >
                              {node.label}
                            </span>
                            <span className="text-[11px] text-slate-400">· {node.role}</span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${theme.badge}`}
                          >
                            {node.status === 'active' && (
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2356D8]" />
                            )}
                            {theme.label}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                              isSelected ? 'rotate-180 text-[#2356D8]' : ''
                            }`}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {assignees.length > 0 ? (
                          <div className="flex min-w-0 items-center gap-1.5">
                            <div className="flex -space-x-1.5">
                              {assignees.slice(0, 2).map((person) => (
                                <AvatarChip key={person} name={person} size="sm" />
                              ))}
                            </div>
                            <span className="truncate text-[11.5px] font-medium text-slate-700">
                              {assignees.join('、')}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">待分配处理人</span>
                        )}

                        <div className="flex shrink-0 items-center gap-2 text-[10.5px] tabular-nums text-slate-400">
                          {nodeLogs.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-[#2356D8]">
                              <MessageSquareText className="h-3 w-3" />
                              {nodeLogs.length}
                            </span>
                          )}
                          {node.completedAt && (
                            <span className="font-mono">{node.completedAt.slice(5)}</span>
                          )}
                        </div>
                      </div>
                    </button>

                    <AnimatePresence initial={false}>
                      {isSelected && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="border-t border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                            {nodeLogs.length > 0 ? (
                              <div className="divide-y divide-[#EDF2F7]">
                                {nodeLogs.map((log) => (
                                  <div key={log.id} className="space-y-1 py-2 first:pt-0 last:pb-0">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <div className="flex items-center gap-1.5">
                                        <AvatarChip name={log.operator} showName size="sm" />
                                        <StatusBadge value={log.action} />
                                      </div>
                                      <span className="font-mono text-[10px] tabular-nums text-slate-400">
                                        {log.timestamp}
                                      </span>
                                    </div>
                                    <p className="whitespace-pre-wrap pl-7 text-[11.5px] leading-relaxed text-slate-600">
                                      {log.comment || '未填写意见'}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="text-[11.5px] text-slate-400">
                                {node.status === 'active'
                                  ? '该节点正在审批处理中'
                                  : node.status === 'pending'
                                  ? '尚未流转至当前节点'
                                  : node.completedAt
                                  ? `已于 ${node.completedAt} 完成处理`
                                  : '暂无节点审批意见'}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 平板及桌面端（>=768px）：横向点阵流转画布 + 底部意见速览 */}
      <div className="hidden space-y-4 md:block">
        <div
          ref={trackRef}
          role="group"
          aria-label="流程节点"
          className="overflow-x-auto overscroll-x-contain rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-5 py-6"
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
            const index = buttons.findIndex((button) => button === event.target);
            if (index < 0) return;
            const next = event.key === 'ArrowLeft' ? index - 1 : event.key === 'ArrowRight' ? index + 1
              : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null;
            if (next === null || !buttons[next]) return;
            event.preventDefault();
            buttons[next].focus({ preventScroll: true });
            setSelectedId(nodes[next].id);
          }}
          style={{
            backgroundImage: 'radial-gradient(rgba(148,163,184,0.28) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
          }}
        >
          <div className="flex min-w-max items-center">
            {nodes.map((node, idx) => {
              const isLast = idx === nodes.length - 1;
              const nextNode = !isLast ? nodes[idx + 1] : null;
              const theme = NODE_THEME[node.status];
              const isSelected = selectedNode?.id === node.id;
              const assignees = splitAssignees(node.assignee);
              const nodeLogs = logs.filter((l) => l.nodeName === node.label);

              const connectorDone = node.status === 'done';
              const connectorActive = node.status === 'done' && nextNode?.status === 'active';

              return (
                <React.Fragment key={node.id}>
                  <motion.button
                    type="button"
                    aria-pressed={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.99 }}
                    onClick={() => setSelectedId(node.id)}
                    className={`relative focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2356D8] w-[168px] shrink-0 overflow-hidden rounded-xl border bg-white p-3 text-left shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all ${
                      theme.border
                    } ${
                      isSelected
                        ? `ring-2 ${
                            node.status === 'active'
                              ? 'border-[#2356D8] ring-[#2356D8]/35'
                              : node.status === 'done'
                              ? 'border-[#0F8A5F] ring-[#0F8A5F]/30'
                              : node.status === 'error'
                              ? 'border-[#DC2626] ring-[#DC2626]/30'
                              : 'border-[#93B4FD] ring-[#2356D8]/25'
                          } shadow-[0_6px_18px_rgba(35,86,216,0.1)]`
                        : ''
                    } ${node.status === 'pending' ? 'opacity-80' : ''}`}
                  >
                    <span className={`absolute inset-x-0 top-0 h-[3px] ${theme.bar}`} />

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold ${theme.iconBg}`}
                      >
                        {node.status === 'done' ? (
                          <Check className="h-3 w-3" />
                        ) : node.status === 'active' ? (
                          <Clock className="h-3 w-3" />
                        ) : node.status === 'error' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${theme.badge}`}
                      >
                        {node.status === 'active' && (
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2356D8]" />
                        )}
                        {theme.label}
                      </span>
                    </div>

                    <div className="mt-2.5">
                      <div
                        className={`line-clamp-2 text-xs font-semibold ${
                          node.status === 'pending' ? 'text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {node.label}
                      </div>
                      <div className="mt-0.5 break-words text-[10.5px] text-slate-400">{node.role}</div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-2">
                      {assignees.length > 0 ? (
                        <div className="flex min-w-0 items-center gap-1.5" title={assignees.join('、')}>
                          <div className="flex -space-x-1.5">
                            {assignees.slice(0, 2).map((person) => (
                              <AvatarChip key={person} name={person} size="sm" />
                            ))}
                          </div>
                          <span className="truncate text-[11px] font-medium text-slate-700">
                            {assignees.length > 1 ? `${assignees[0]} 等${assignees.length}人` : assignees[0]}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">待分配</span>
                      )}
                      {nodeLogs.length > 0 && (
                        <span
                          title={`${nodeLogs.length} 条审批意见`}
                          className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-[#2356D8]"
                        >
                          <MessageSquareText className="h-3 w-3" />
                          {nodeLogs.length}
                        </span>
                      )}
                    </div>

                    {node.completedAt && (
                      <div className="mt-1.5 truncate font-mono text-[10px] tabular-nums text-slate-400">
                        {node.completedAt}
                      </div>
                    )}
                  </motion.button>

                  {!isLast && (
                    <div className="flex w-10 shrink-0 items-center justify-center px-1">
                      <div className="relative flex w-full items-center">
                        <div
                          className={`h-[2px] flex-1 rounded-full ${
                            connectorActive
                              ? 'bg-gradient-to-r from-[#0F8A5F] to-[#2356D8]'
                              : connectorDone
                              ? 'bg-[#0F8A5F]/65'
                              : 'border-t border-dashed border-[#CBD5E1] bg-transparent'
                          }`}
                        />
                        <ChevronRight
                          className={`-ml-1.5 h-3.5 w-3.5 shrink-0 ${
                            connectorActive
                              ? 'text-[#2356D8]'
                              : connectorDone
                              ? 'text-[#0F8A5F]/80'
                              : 'text-slate-300'
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* 节点审批意见速览（采用细分割线，避免抽屉内卡片套卡片） */}
        <AnimatePresence mode="wait">
          {selectedNode && (
            <motion.div
              key={selectedNode.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="border-t border-[#EDF2F7] pt-3.5"
            >
              <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span className="text-xs font-semibold text-slate-900">{selectedNode.label}</span>
                  <span className="text-[11px] text-slate-400">· {selectedNode.role}</span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px]">
                  {selectedNode.assignee && (
                    <span className="text-slate-600">处理人：{selectedNode.assignee}</span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                      NODE_THEME[selectedNode.status].badge
                    }`}
                  >
                    {NODE_THEME[selectedNode.status].label}
                  </span>
                </div>
              </div>

              {matchingLogs.length > 0 ? (
                <div className="divide-y divide-[#EDF2F7]">
                  {matchingLogs.map((log) => (
                    <div key={log.id} className="flex flex-col gap-1 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AvatarChip name={log.operator} showName size="sm" />
                          <StatusBadge value={log.action} />
                        </div>
                        <span className="font-mono text-[10.5px] tabular-nums text-slate-400">
                          {log.timestamp}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap pl-8 leading-relaxed text-slate-600">{log.comment || '未填写意见'}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-1 text-xs text-slate-400">
                  {selectedNode.status === 'active'
                    ? '该节点正在审批处理中'
                    : selectedNode.status === 'pending'
                    ? '尚未流转至当前节点'
                    : selectedNode.completedAt
                    ? `已于 ${selectedNode.completedAt} 完成处理`
                    : '暂无节点审批意见'}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
