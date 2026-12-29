import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { InputNumber, Select } from 'antd';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Clock,
  Filter,
  Flag,
  GitBranch,
  Mail,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  WorkflowAssigneeType,
  WorkflowNodeCondition,
  WorkflowNodeConfig,
} from '@/services/api/workflowConfig.api';
import type { StaffOptionItem } from '@/services/api/staffDirectory.api';
import type { OrgRoleItem } from '@/services/api/org.api';
import type { SysPostItem } from '@/services/api/adminFoundation.api';
import { AvatarChip } from '@/components/ui/StripeKit';

interface WorkflowNodeEditorProps {
  nodes: WorkflowNodeConfig[];
  onChange: (nextNodes: WorkflowNodeConfig[]) => void;
  staff: StaffOptionItem[];
  roles: OrgRoleItem[];
  posts: SysPostItem[];
  onNotify?: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const ASSIGNEE_TYPE_OPTIONS: Array<{ value: WorkflowAssigneeType; label: string }> = [
  { value: 'USER', label: '指定成员' },
  { value: 'ROLE', label: '指定角色' },
  { value: 'POST', label: '指定岗位' },
  { value: 'DEPT_LEAD', label: '部门负责人' },
  { value: 'DIRECT_MANAGER', label: '直属上级' },
  { value: 'INITIATOR_SELECT', label: '发起人自选' },
];

const CONDITION_PRESETS = [
  { value: 'none', label: '无条件（默认经过）' },
  { value: 'amount', label: '金额满足条件' },
  { value: 'marginBelowRedline', label: '毛利低于红线' },
  { value: 'discountBelowPct', label: '综合折扣低于阈值' },
  { value: 'isAbnormal', label: '异常合同触发' },
  { value: 'urgent', label: '紧急单触发' },
] as const;

const AMOUNT_OPERATORS: Array<{ value: WorkflowNodeCondition['operator']; label: string }> = [
  { value: '>=', label: '≥ 大于等于' },
  { value: '>', label: '> 大于' },
  { value: '<=', label: '≤ 小于等于' },
  { value: '<', label: '< 小于' },
  { value: '==', label: '= 等于' },
];

function shortDept(dept: string): string {
  return (dept || '').split('（')[0].split('/')[0].trim();
}

function summarizeAssignee(
  node: WorkflowNodeConfig,
  roleMap: Map<string, string>
): string {
  switch (node.assigneeType || 'USER') {
    case 'USER': {
      const names = (node.assignees || []).map((a) => a.name).filter(Boolean);
      return names.length > 0 ? `指定成员 · ${names.join('、')}` : '待指定审批人';
    }
    case 'ROLE': {
      const labels = (node.roleIds || []).map((id) => roleMap.get(id) || id).filter(Boolean);
      return labels.length > 0 ? `指定角色 · ${labels.join('、')}` : '待选择角色';
    }
    case 'POST': {
      const list = (node.postNames || []).filter(Boolean);
      return list.length > 0 ? `指定岗位 · ${list.join('、')}` : '待选择岗位';
    }
    case 'DEPT_LEAD':
      return '发起人部门负责人';
    case 'DIRECT_MANAGER':
      return '发起人直属上级';
    case 'INITIATOR_SELECT':
      return '发起人提交时自选';
    default:
      return '待配置';
  }
}

function summarizeCondition(cond: WorkflowNodeCondition | null | undefined): string | null {
  if (!cond) return null;
  if (cond.field === 'amount') {
    const val = Number(cond.value ?? 0);
    return `金额 ${cond.operator} ¥${val.toLocaleString('zh-CN')}`;
  }
  if (cond.field === 'marginBelowRedline') {
    return cond.value ? '毛利低于红线' : '毛利高于红线';
  }
  if (cond.field === 'discountBelowPct') {
    return `综合折扣 ${cond.operator} ${Number(cond.value ?? 80)}%`;
  }
  if (cond.field === 'isAbnormal') {
    return cond.value ? '异常合同' : '常规合同';
  }
  if (cond.field === 'urgent') {
    return cond.value ? '紧急单' : '非紧急单';
  }
  return null;
}

function isAssigneeIncomplete(node: WorkflowNodeConfig): boolean {
  if (node.type !== 'APPROVE' && node.type !== 'CC') return false;
  const kind = node.assigneeType || 'USER';
  if (kind === 'USER') return !node.assignees || node.assignees.length === 0;
  if (kind === 'ROLE') return !node.roleIds || node.roleIds.length === 0;
  if (kind === 'POST') return !node.postNames || node.postNames.length === 0;
  return false;
}

function createEditableNode(type: 'APPROVE' | 'CC', seq: number): WorkflowNodeConfig {
  const uid = `node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  if (type === 'CC') {
    return {
      id: uid,
      label: `抄送节点 ${seq}`,
      role: '协同知会',
      type: 'CC',
      assigneeType: 'USER',
      assignees: [],
      condition: null,
    };
  }
  return {
    id: uid,
    label: `审批节点 ${seq}`,
    role: '业务审批',
    type: 'APPROVE',
    assigneeType: 'DEPT_LEAD',
    assignees: [],
    signMode: 'AND',
    condition: null,
  };
}

export const WorkflowNodeEditor: React.FC<WorkflowNodeEditorProps> = ({
  nodes,
  onChange,
  staff,
  roles,
  posts,
  onNotify,
}) => {
  const firstEditableIndex = useMemo(
    () => nodes.findIndex((n) => n.type === 'APPROVE' || n.type === 'CC'),
    [nodes]
  );
  const [selectedIndex, setSelectedIndex] = useState<number>(
    firstEditableIndex >= 0 ? firstEditableIndex : -1
  );
  const [insertOpenAt, setInsertOpenAt] = useState<number | null>(null);
  const properties = React.useRef<HTMLDivElement>(null);
  const insertTrigger = React.useRef<HTMLButtonElement | null>(null);

  const focusProperties = () => {
    properties.current?.scrollIntoView({ block: 'nearest' });
    properties.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (selectedIndex < 0 || selectedIndex >= nodes.length) {
      setSelectedIndex(firstEditableIndex >= 0 ? firstEditableIndex : -1);
      return;
    }
    const cur = nodes[selectedIndex];
    if (cur && cur.type !== 'APPROVE' && cur.type !== 'CC') {
      setSelectedIndex(firstEditableIndex >= 0 ? firstEditableIndex : -1);
    }
  }, [nodes, selectedIndex, firstEditableIndex]);

  useEffect(() => {
    if (insertOpenAt === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      setInsertOpenAt(null);
      insertTrigger.current?.focus({ preventScroll: true });
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-node-insert-popover="true"]')) {
        setInsertOpenAt(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [insertOpenAt]);

  const roleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of roles) {
      map.set(r.id, r.name);
      map.set(r.code, r.name);
      map.set(r.name, r.name);
    }
    return map;
  }, [roles]);

  const staffOptions = useMemo(
    () =>
      staff.map((emp) => ({
        value: emp.id,
        label: emp.name,
        dept: shortDept(emp.deptName),
        title: emp.title,
        searchText: `${emp.name} ${emp.username} ${emp.deptName} ${emp.title}`,
      })),
    [staff]
  );

  const roleOptions = useMemo(
    () =>
      roles.map((r) => ({
        value: r.id,
        label: r.name,
        code: r.code,
        count: r.memberCount,
      })),
    [roles]
  );

  const postOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of posts) {
      if (p.name) names.add(p.name);
    }
    for (const s of staff) {
      if (s.title) names.add(s.title);
    }
    return Array.from(names).map((name) => ({ value: name, label: name }));
  }, [posts, staff]);

  const approveCount = useMemo(
    () => nodes.filter((n) => n.type === 'APPROVE').length,
    [nodes]
  );

  const editableStartIdx = useMemo(() => {
    const submitIdx = nodes.findIndex((n) => n.type === 'SUBMIT');
    if (submitIdx >= 0) return submitIdx + 1;
    const startIdx = nodes.findIndex((n) => n.type === 'START');
    return startIdx >= 0 ? startIdx + 1 : 0;
  }, [nodes]);

  const editableEndIdx = useMemo(() => {
    const endIdx = nodes.findIndex((n) => n.type === 'END');
    return endIdx >= 0 ? endIdx : nodes.length;
  }, [nodes]);

  const selectedNode =
    selectedIndex >= 0 && selectedIndex < nodes.length ? nodes[selectedIndex] : null;

  const updateSelectedNode = (patch: Partial<WorkflowNodeConfig>) => {
    if (selectedIndex < 0 || selectedIndex >= nodes.length) return;
    const next = nodes.map((n, i) => (i === selectedIndex ? { ...n, ...patch } : n));
    onChange(next);
  };

  const handleInsertAt = (insertIdx: number, type: 'APPROVE' | 'CC') => {
    const countOfType = nodes.filter((n) => n.type === type).length;
    const created = createEditableNode(type, countOfType + 1);
    const next = [...nodes.slice(0, insertIdx), created, ...nodes.slice(insertIdx)];
    onChange(next);
    setSelectedIndex(insertIdx);
    window.requestAnimationFrame(focusProperties);
    setInsertOpenAt(null);
  };

  const handleMove = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < editableStartIdx || targetIdx >= editableEndIdx) return;
    const next = [...nodes];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    onChange(next);
    if (selectedIndex === idx) {
      setSelectedIndex(targetIdx);
    } else if (selectedIndex === targetIdx) {
      setSelectedIndex(idx);
    }
  };

  const handleDelete = (idx: number) => {
    const target = nodes[idx];
    if (!target) return;
    if (target.type === 'APPROVE' && approveCount <= 1) {
      onNotify?.('流程至少需要保留 1 个审批节点', 'warning');
      return;
    }
    const next = nodes.filter((_, i) => i !== idx);
    onChange(next);
    if (selectedIndex === idx) {
      const fallback = next.findIndex((n) => n.type === 'APPROVE' || n.type === 'CC');
      setSelectedIndex(fallback);
    } else if (selectedIndex > idx) {
      setSelectedIndex(selectedIndex - 1);
    }
  };

  const conditionKind:
    | 'none'
    | 'amount'
    | 'marginBelowRedline'
    | 'discountBelowPct'
    | 'isAbnormal'
    | 'urgent' = selectedNode?.condition?.field || 'none';

  const handleConditionKindChange = (kind: typeof conditionKind) => {
    if (kind === 'none') {
      updateSelectedNode({ condition: null });
      return;
    }
    if (kind === 'amount') {
      updateSelectedNode({
        condition: { field: 'amount', operator: '>=', value: 100000 },
      });
      return;
    }
    if (kind === 'marginBelowRedline') {
      updateSelectedNode({
        condition: { field: 'marginBelowRedline', operator: '==', value: true },
      });
      return;
    }
    if (kind === 'discountBelowPct') {
      updateSelectedNode({
        condition: { field: 'discountBelowPct', operator: '<=', value: 75 },
      });
      return;
    }
    if (kind === 'isAbnormal') {
      updateSelectedNode({
        condition: { field: 'isAbnormal', operator: '==', value: true },
      });
      return;
    }
    updateSelectedNode({
      condition: { field: 'urgent', operator: '==', value: true },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:h-full xl:grid-cols-12 xl:grid-rows-1">
      {/* 左侧：纵向空间连续流程图画布 */}
      <div className="xl:col-span-7 xl:flex xl:flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span className="font-semibold text-slate-800">审批顺序</span>
            <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
              {approveCount} 审批
            </span>
            <span className="rounded bg-cyan-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#0E7490]">
              {nodes.filter((n) => n.type === 'CC').length} 抄送
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleInsertAt(editableEndIdx, 'APPROVE')}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#E1EBFF] active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />
              审批节点
            </button>
            <button
              type="button"
              onClick={() => handleInsertAt(editableEndIdx, 'CC')}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50/80 px-2.5 text-xs font-semibold text-[#0E7490] transition hover:bg-cyan-100/70 active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />
              抄送节点
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] px-4 py-5 sm:px-6 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          <div className="mx-auto flex max-w-md flex-col items-center">
            <AnimatePresence initial={false}>
              {nodes.map((node, idx) => {
                const isFixed = node.type === 'START' || node.type === 'SUBMIT' || node.type === 'END';
                const isApprove = node.type === 'APPROVE';
                const isCc = node.type === 'CC';
                const isSelected = idx === selectedIndex;
                const canInsertAfter = idx >= editableStartIdx - 1 && idx < editableEndIdx;
                const canMoveUp = !isFixed && idx > editableStartIdx;
                const canMoveDown = !isFixed && idx < editableEndIdx - 1;
                const condLabel = summarizeCondition(node.condition);
                const incomplete = isAssigneeIncomplete(node);
                const editableSeq = !isFixed
                  ? nodes.slice(0, idx + 1).filter((n) => n.type === 'APPROVE' || n.type === 'CC').length
                  : 0;

                return (
                  <motion.div
                    key={node.id || `${node.type}-${idx}`}
                    layout
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="flex w-full flex-col items-center"
                  >
                    {/* 固定起止节点（START / SUBMIT / END） */}
                    {isFixed ? (
                      <div
                        className={`flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                          node.type === 'START'
                            ? 'border-[#C7D8FE] bg-white text-[#1D46B8]'
                            : node.type === 'SUBMIT'
                            ? 'border-[#D8E1EE] bg-white text-slate-700'
                            : 'border-emerald-200 bg-white text-[#0F8A5F]'
                        }`}
                      >
                        {node.type === 'START' ? (
                          <Play className="h-3 w-3 fill-current" />
                        ) : node.type === 'SUBMIT' ? (
                          <Send className="h-3 w-3 text-[#2356D8]" />
                        ) : (
                          <Flag className="h-3 w-3" />
                        )}
                        <span>{node.label}</span>
                        {node.type === 'SUBMIT' && (
                          <span className="text-[11px] font-normal text-slate-400">发起人</span>
                        )}
                      </div>
                    ) : (
                      /* 可编辑节点卡片（审批 / 抄送） */
                      <div
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedIndex(idx);
                          if (window.matchMedia('(max-width: 1279px)').matches) focusProperties();
                        }}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedIndex(idx);
                            focusProperties();
                          }
                        }}
                        className={`group relative w-full cursor-pointer overflow-hidden rounded-xl border bg-white text-left transition-all ${
                          isSelected
                            ? isApprove
                              ? 'border-[#2356D8] shadow-[0_4px_16px_rgba(35,86,216,0.12)] ring-2 ring-[#2356D8]/15'
                              : 'border-[#0E7490] shadow-[0_4px_16px_rgba(14,116,144,0.12)] ring-2 ring-[#0E7490]/15'
                            : 'border-[#DCE4F0] shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-[#93B4FD]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute inset-y-0 left-0 w-[3px] ${
                            isApprove ? 'bg-[#2356D8]' : 'bg-[#0E7490]'
                          }`}
                        />

                        <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 pl-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10.5px] font-semibold tabular-nums text-slate-400">
                                {String(editableSeq).padStart(2, '0')}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                                  isApprove
                                    ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                    : 'bg-cyan-50 text-[#0E7490]'
                                }`}
                              >
                                {isApprove ? (
                                  <UserCheck className="h-3 w-3" />
                                ) : (
                                  <Mail className="h-3 w-3" />
                                )}
                                {isApprove ? '审批' : '抄送'}
                              </span>
                              <span className="truncate text-[13px] font-semibold text-slate-900">
                                {node.label || '未命名节点'}
                              </span>
                              {isApprove && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600">
                                  {node.signMode === 'OR' ? '或签' : '会签'}
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-slate-600">
                              <span className={`truncate ${incomplete ? 'font-medium text-[#B45309]' : ''}`}>
                                {summarizeAssignee(node, roleMap)}
                              </span>
                            </div>

                            {(condLabel || node.slaHours || incomplete) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {incomplete && (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                    <AlertCircle className="h-2.5 w-2.5" />
                                    待完善处理人
                                  </span>
                                )}
                                {condLabel && (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/70">
                                    <Filter className="h-2.5 w-2.5" />
                                    {condLabel}
                                  </span>
                                )}
                                {node.slaHours && (
                                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600">
                                    <Clock className="h-2.5 w-2.5" />
                                    {node.slaHours}h 时限
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* 节点排序与删除控制 */}
                          <div
                            className="flex shrink-0 items-center gap-0.5 opacity-80 transition group-hover:opacity-100"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={!canMoveUp}
                              onClick={() => handleMove(idx, -1)}
                              title="上移"
                              className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canMoveDown}
                              onClick={() => handleMove(idx, 1)}
                              title="下移"
                              className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isApprove && approveCount <= 1}
                              onClick={() => handleDelete(idx)}
                              title={isApprove && approveCount <= 1 ? '至少保留一个审批节点' : '删除节点'}
                              className="rounded-md p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-25"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 节点间连线 + 就地插入按钮 */}
                    {idx < nodes.length - 1 && (
                      <div className="relative flex flex-col items-center py-0.5">
                        <span
                          className={`h-3 w-[1.5px] transition-colors ${
                            isSelected ? 'bg-[#2356D8]/60' : 'bg-[#CBD5E1]'
                          }`}
                        />
                        {canInsertAfter ? (
                          <div
                            data-node-insert-popover="true"
                            className="relative flex items-center justify-center"
                          >
                            <button
                              type="button"
                              aria-label="在此处插入节点"
                              aria-expanded={insertOpenAt === idx + 1}
                              onClick={(event) => {
                                insertTrigger.current = event.currentTarget;
                                setInsertOpenAt((prev) => prev === idx + 1 ? null : idx + 1);
                              }}
                              title="在此处插入节点"
                              className={`flex h-7 w-7 items-center justify-center rounded-full border transition active:scale-95 ${
                                insertOpenAt === idx + 1
                                  ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-[0_2px_6px_rgba(35,86,216,0.3)]'
                                  : 'border-[#CBD5E1] bg-white text-slate-400 hover:border-[#2356D8] hover:text-[#2356D8]'
                              }`}
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            <AnimatePresence>
                              {insertOpenAt === idx + 1 && (
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.94, y: -4 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.94, y: -4 }}
                                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                  className="absolute left-1/2 top-7 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-[#DCE4F0] bg-white p-1 shadow-[0_8px_24px_rgba(15,23,42,0.12)] sm:left-7 sm:top-1/2 sm:translate-x-0 sm:-translate-y-1/2"
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleInsertAt(idx + 1, 'APPROVE')}
                                    className="inline-flex whitespace-nowrap items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#EEF3FF] active:scale-[0.98]"
                                  >
                                    <UserCheck className="h-3 w-3" />
                                    审批
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleInsertAt(idx + 1, 'CC')}
                                    className="inline-flex whitespace-nowrap items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[#0E7490] transition hover:bg-cyan-50 active:scale-[0.98]"
                                  >
                                    <Mail className="h-3 w-3" />
                                    抄送
                                  </button>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        ) : null}
                        <span
                          className={`h-2.5 w-[1.5px] transition-colors ${
                            isSelected ? 'bg-[#2356D8]/60' : 'bg-[#CBD5E1]'
                          }`}
                        />
                        <ChevronDown
                          className={`-mt-1.5 h-3.5 w-3.5 transition-colors ${
                            isSelected ? 'text-[#2356D8]' : 'text-[#94A3B8]'
                          }`}
                          strokeWidth={2.2}
                        />
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* 右侧：当前选中节点属性配置 */}
      <div ref={properties} tabIndex={-1} aria-label="节点属性" className="min-w-0 scroll-mt-4 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/35 xl:col-span-5 xl:overflow-y-auto">
        <div className="rounded-xl border border-[#E2E8F0] bg-white">
          <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <GitBranch className="h-3.5 w-3.5 text-[#2356D8]" />
              <span className="text-xs font-semibold text-slate-900">节点属性</span>
            </div>
            {selectedNode && (
              <span className="text-[11px] tabular-nums text-slate-400">
                第 {selectedIndex + 1} 步
              </span>
            )}
          </div>

          {!selectedNode ? (
            <div className="px-4 py-12 text-center text-xs text-slate-400">
              点击左侧审批或抄送节点进行配置
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selectedNode.id || selectedIndex}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-3.5 p-4 text-xs"
              >
              {isAssigneeIncomplete(selectedNode) && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11.5px] font-medium text-[#B45309]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>当前节点尚未指定具体处理对象，请在下方补全。</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">节点名称 *</label>
                  <input
                    aria-label="节点名称" aria-required="true"
                    value={selectedNode.label}
                    onChange={(e) => updateSelectedNode({ label: e.target.value })}
                    placeholder="如：商务主管审批"
                    className="oa-input h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">节点类型</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['APPROVE', 'CC'] as const).map((t) => {
                      const active = selectedNode.type === t;
                      const disabled = t === 'CC' && selectedNode.type === 'APPROVE' && approveCount <= 1;
                      return (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={active}
                          disabled={disabled}
                          onClick={() =>
                            updateSelectedNode({
                              type: t,
                              signMode: t === 'APPROVE' ? selectedNode.signMode || 'AND' : undefined,
                            })
                          }
                          className={`h-8 rounded-lg border text-xs font-semibold transition disabled:opacity-40 ${
                            active
                              ? t === 'APPROVE'
                                ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                                : 'border-[#0E7490] bg-cyan-50 text-[#0E7490]'
                              : 'border-[#D8E0EB] bg-white text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          {t === 'APPROVE' ? '审批节点' : '抄送节点'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-600">
                  {selectedNode.type === 'CC' ? '抄送人来源' : '审批人来源'}
                </label>
                <Select
                  className="w-full"
                  aria-label="处理人来源" value={selectedNode.assigneeType || 'USER'}
                  onChange={(val: WorkflowAssigneeType) =>
                    updateSelectedNode({
                      assigneeType: val,
                      assignees: val === 'USER' ? selectedNode.assignees || [] : [],
                      roleIds: val === 'ROLE' ? selectedNode.roleIds || [] : [],
                      postNames: val === 'POST' ? selectedNode.postNames || [] : [],
                    })
                  }
                  options={ASSIGNEE_TYPE_OPTIONS}
                />
              </div>

              {(selectedNode.assigneeType || 'USER') === 'USER' && (
                <div>
                  <label className="mb-1 block font-medium text-slate-600">选择成员</label>
                  <Select
                    mode="multiple"
                    showSearch
                    allowClear
                    className="w-full"
                    placeholder="搜索姓名、部门或岗位"
                    optionFilterProp="searchText"
                    value={(selectedNode.assignees || []).map((a) => a.id)}
                    onChange={(ids: string[]) => {
                      const nextAssignees = ids.map((id) => {
                        const found = staff.find((s) => s.id === id);
                        const existing = (selectedNode.assignees || []).find((a) => a.id === id);
                        return { id, name: found?.name || existing?.name || id };
                      });
                      updateSelectedNode({ assignees: nextAssignees });
                    }}
                    options={staffOptions}
                    optionRender={(ori) => {
                      const data = ori.data as (typeof staffOptions)[number];
                      return (
                        <div className="flex items-center justify-between gap-2 py-0.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <AvatarChip name={data.label} size="sm" />
                            <span className="truncate font-medium text-slate-900">{data.label}</span>
                          </div>
                          <span className="shrink-0 text-[10.5px] text-slate-400">
                            {data.dept} · {data.title}
                          </span>
                        </div>
                      );
                    }}
                  />
                </div>
              )}

              {selectedNode.assigneeType === 'ROLE' && (
                <div>
                  <label className="mb-1 block font-medium text-slate-600">选择角色</label>
                  <Select
                    mode="multiple"
                    showSearch
                    allowClear
                    className="w-full"
                    placeholder="选择审批角色"
                    optionFilterProp="label"
                    value={selectedNode.roleIds || []}
                    onChange={(vals: string[]) => updateSelectedNode({ roleIds: vals })}
                    options={roleOptions}
                    optionRender={(ori) => {
                      const data = ori.data as (typeof roleOptions)[number];
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                            <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                            {data.label}
                          </span>
                          <span className="text-[11px] tabular-nums text-slate-400">{data.count} 人</span>
                        </div>
                      );
                    }}
                  />
                </div>
              )}

              {selectedNode.assigneeType === 'POST' && (
                <div>
                  <label className="mb-1 block font-medium text-slate-600">选择岗位</label>
                  <Select
                    mode="tags"
                    showSearch
                    allowClear
                    className="w-full"
                    placeholder="选择或输入岗位名称"
                    value={selectedNode.postNames || []}
                    onChange={(vals: string[]) => updateSelectedNode({ postNames: vals })}
                    options={postOptions}
                    optionRender={(ori) => {
                      const data = ori.data as { label: string };
                      return (
                        <span className="inline-flex items-center gap-1.5 text-slate-800">
                          <Briefcase className="h-3 w-3 text-slate-400" />
                          {data.label}
                        </span>
                      );
                    }}
                  />
                </div>
              )}

              {selectedNode.type === 'APPROVE' && (
                <div>
                  <label className="mb-1 block font-medium text-slate-600">多人审批方式</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={(selectedNode.signMode || 'AND') === 'AND'} onClick={() => updateSelectedNode({ signMode: 'AND' })}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                        (selectedNode.signMode || 'AND') === 'AND'
                          ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                          : 'border-[#D8E0EB] bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      会签（全员同意）
                    </button>
                    <button
                      type="button"
                      aria-pressed={selectedNode.signMode === 'OR'} onClick={() => updateSelectedNode({ signMode: 'OR' })}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                        selectedNode.signMode === 'OR'
                          ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                          : 'border-[#D8E0EB] bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      或签（一人通过）
                    </button>
                  </div>
                </div>
              )}

              <div className="border-t border-[#EDF2F7] pt-3">
                <label className="mb-1 block font-medium text-slate-600">触发条件</label>
                <Select
                  className="w-full"
                  aria-label="触发条件" value={conditionKind}
                  onChange={handleConditionKindChange}
                  options={CONDITION_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
                />

                {conditionKind === 'amount' && selectedNode.condition && (
                  <div className="mt-2 grid grid-cols-5 gap-2">
                    <div className="col-span-2">
                      <Select
                        className="w-full"
                        aria-label="比较方式" value={selectedNode.condition.operator}
                        onChange={(op: WorkflowNodeCondition['operator']) =>
                          updateSelectedNode({
                            condition: { ...selectedNode.condition!, operator: op },
                          })
                        }
                        options={AMOUNT_OPERATORS}
                      />
                    </div>
                    <div className="col-span-3">
                      <InputNumber
                        className="w-full"
                        min={0}
                        step={10000}
                        prefix="¥"
                        value={Number(selectedNode.condition.value ?? 0)}
                        onChange={(val) =>
                          updateSelectedNode({
                            condition: {
                              ...selectedNode.condition!,
                              value: typeof val === 'number' ? val : 0,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {conditionKind === 'discountBelowPct' && selectedNode.condition && (
                  <div className="mt-2 grid grid-cols-5 gap-2">
                    <div className="col-span-2">
                      <Select
                        className="w-full"
                        aria-label="比较方式" value={selectedNode.condition.operator}
                        onChange={(op: WorkflowNodeCondition['operator']) =>
                          updateSelectedNode({
                            condition: { ...selectedNode.condition!, operator: op },
                          })
                        }
                        options={AMOUNT_OPERATORS}
                      />
                    </div>
                    <div className="col-span-3">
                      <InputNumber
                        className="w-full"
                        min={1}
                        max={100}
                        suffix="%"
                        value={Number(selectedNode.condition.value ?? 75)}
                        onChange={(val) =>
                          updateSelectedNode({
                            condition: {
                              ...selectedNode.condition!,
                              value: typeof val === 'number' ? val : 75,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#EDF2F7] pt-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">节点独立时限（小时）</label>
                  <InputNumber
                    className="w-full"
                    min={1}
                    max={720}
                    placeholder="默认跟随模板"
                    value={selectedNode.slaHours ?? null}
                    onChange={(val) =>
                      updateSelectedNode({
                        slaHours: typeof val === 'number' && val > 0 ? val : undefined,
                      })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">职责标签</label>
                  <input
                    value={selectedNode.role || ''}
                    onChange={(e) => updateSelectedNode({ role: e.target.value })}
                    placeholder="如：商务审核"
                    className="oa-input h-8 text-xs"
                  />
                </div>
              </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
};
