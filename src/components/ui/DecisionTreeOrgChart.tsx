import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Input, Popconfirm, Select, Tooltip } from 'antd';
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Pencil,
  Phone,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Modal } from '@/components/common/Modal';
import { maskPhone } from '@/components/common/PermissionGuard';

export interface DecisionContactNode {
  id: string;
  name: string;
  dept?: string;
  title?: string;
  phone?: string;
  email?: string;
  authority?: string;
  decisionRole?: '最终决策' | '商务决策' | '选型决策' | '商务评估' | '选型评估' | '普通参与' | string;
  tendency?: string;
  stance?: '教练' | '支持者' | '中立者' | '反对者' | string;
  status?: '在职' | '离职' | string;
  parentId?: string;
}

interface DecisionTreeOrgChartProps {
  contacts: DecisionContactNode[];
  canUnmaskPhone: boolean;
  onAddNode?: (payload: Omit<DecisionContactNode, 'id'>) => void | Promise<void>;
  onUpdateNode?: (id: string, patch: Partial<DecisionContactNode>) => void | Promise<void>;
  onDeleteNode?: (id: string) => void | Promise<void>;
}

const ROLE_OPTIONS = [
  { value: '最终决策', label: '最终决策' },
  { value: '商务决策', label: '商务决策' },
  { value: '选型决策', label: '选型决策' },
  { value: '商务评估', label: '商务评估' },
  { value: '选型评估', label: '选型评估' },
  { value: '普通参与', label: '普通参与' },
];

const STANCE_OPTIONS = [
  { value: '教练', label: '教练' },
  { value: '支持者', label: '支持者' },
  { value: '中立者', label: '中立者' },
  { value: '反对者', label: '反对者' },
];

const STATUS_OPTIONS = [
  { value: '在职', label: '在职' },
  { value: '离职', label: '离职' },
];

function getStanceMeta(stance?: string) {
  if (stance === '教练' || stance === '内部教练') {
    return {
      bar: 'bg-[#0F8A5F]',
      pill: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90',
      label: '教练',
    };
  }
  if (stance === '支持者' || stance === '倾向支持' || stance === '支持合作') {
    return {
      bar: 'bg-[#2356D8]',
      pill: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
      label: '支持者',
    };
  }
  if (stance === '反对者') {
    return {
      bar: 'bg-[#DC2626]',
      pill: 'bg-rose-50 text-[#DC2626] ring-rose-200/90',
      label: '反对者',
    };
  }
  return {
    bar: 'bg-slate-400',
    pill: 'bg-slate-100 text-slate-600 ring-slate-200/80',
    label: stance || '中立者',
  };
}

function collectDescendantIds(
  rootId: string,
  childrenMap: Map<string, DecisionContactNode[]>
): Set<string> {
  const result = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const kids = childrenMap.get(cur) || [];
    for (const child of kids) {
      if (!result.has(child.id)) {
        result.add(child.id);
        queue.push(child.id);
      }
    }
  }
  return result;
}

interface NodeEditorDraft {
  mode: 'create' | 'edit';
  editingId?: string;
  name: string;
  dept: string;
  title: string;
  decisionRole: string;
  stance: string;
  phone: string;
  phoneTouched: boolean;
  status: string;
  parentId: string;
}

const EMPTY_DRAFT: NodeEditorDraft = {
  mode: 'create',
  name: '',
  dept: '信息安全部',
  title: '部门经理',
  decisionRole: '选型决策',
  stance: '支持者',
  phone: '',
  phoneTouched: false,
  status: '在职',
  parentId: '',
};

export const DecisionTreeOrgChart: React.FC<DecisionTreeOrgChartProps> = ({
  contacts,
  canUnmaskPhone,
  onAddNode,
  onUpdateNode,
  onDeleteNode,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<NodeEditorDraft>(EMPTY_DRAFT);
  const [nameError, setNameError] = useState('');

  const canCreate = Boolean(onAddNode);
  const canEdit = Boolean(onUpdateNode);
  const canDelete = Boolean(onDeleteNode);

  const childrenMap = useMemo(() => {
    const map = new Map<string, DecisionContactNode[]>();
    contacts.forEach((c) => {
      if (!c.parentId || c.parentId === c.id) return;
      const arr = map.get(c.parentId) || [];
      arr.push(c);
      map.set(c.parentId, arr);
    });
    return map;
  }, [contacts]);

  // 选出全部根节点；若存在局部成环孤岛，自动补入根节点避免节点不可见
  const roots = useMemo(() => {
    const idSet = new Set(contacts.map((c) => c.id));
    const initialRoots = contacts.filter(
      (c) => !c.parentId || c.parentId === c.id || !idSet.has(c.parentId)
    );
    const reachable = new Set<string>();
    const dfs = (id: string) => {
      if (reachable.has(id)) return;
      reachable.add(id);
      (childrenMap.get(id) || []).forEach((k) => dfs(k.id));
    };
    initialRoots.forEach((r) => dfs(r.id));

    const orphans = contacts.filter((c) => !reachable.has(c.id));
    return [...initialRoots, ...orphans];
  }, [contacts, childrenMap]);

  const expandableIds = useMemo(
    () => contacts.filter((c) => (childrenMap.get(c.id)?.length || 0) > 0).map((c) => c.id),
    [contacts, childrenMap]
  );

  const anyCollapsed = expandableIds.some((id) => Boolean(collapsedIds[id]));

  const toggleExpandAll = () => {
    if (anyCollapsed) {
      setCollapsedIds({});
    } else {
      const next: Record<string, boolean> = {};
      expandableIds.forEach((id) => {
        next[id] = true;
      });
      setCollapsedIds(next);
    }
  };

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedId) ?? null,
    [contacts, selectedId]
  );

  const parentNameOf = (parentId?: string) =>
    parentId ? contacts.find((c) => c.id === parentId)?.name : undefined;

  const excludedParentIds = useMemo(() => {
    if (draft.mode !== 'edit' || !draft.editingId) return new Set<string>();
    return collectDescendantIds(draft.editingId, childrenMap);
  }, [draft.mode, draft.editingId, childrenMap]);

  const parentSelectOptions = useMemo(
    () =>
      contacts
        .filter((c) => !excludedParentIds.has(c.id))
        .map((c) => ({
          value: c.id,
          label: `${c.name}${c.title ? `（${c.title}）` : ''}`,
        })),
    [contacts, excludedParentIds]
  );

  const openCreateModal = (parentId = '') => {
    setNameError('');
    setDraft({
      ...EMPTY_DRAFT,
      parentId,
      decisionRole: parentId ? '选型决策' : '最终决策',
    });
    setEditorOpen(true);
  };

  const openEditModal = (node: DecisionContactNode) => {
    setNameError('');
    setDraft({
      mode: 'edit',
      editingId: node.id,
      name: node.name,
      dept: node.dept || '',
      title: node.title || '',
      decisionRole: node.decisionRole || node.authority || '选型决策',
      stance: node.stance || node.tendency || '支持者',
      phone: canUnmaskPhone ? node.phone || '' : '',
      phoneTouched: false,
      status: node.status || '在职',
      parentId: node.parentId || '',
    });
    setEditorOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!onDeleteNode) return;
    await onDeleteNode(id);
    if (selectedId === id) setSelectedId(null);
  };

  const handleSaveDraft = async () => {
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setNameError('请输入联系人姓名');
      return;
    }
    setSaving(true);
    try {
      if (draft.mode === 'create' && onAddNode) {
        await onAddNode({
          name: trimmedName,
          dept: draft.dept.trim() || '信息中心',
          title: draft.title.trim() || '负责人',
          decisionRole: draft.decisionRole,
          authority: draft.decisionRole,
          stance: draft.stance,
          tendency: draft.stance,
          phone: draft.phone.trim(),
          status: draft.status || '在职',
          parentId: draft.parentId || undefined,
        });
      } else if (draft.mode === 'edit' && draft.editingId && onUpdateNode) {
        const patch: Partial<DecisionContactNode> = {
          name: trimmedName,
          dept: draft.dept.trim() || '信息中心',
          title: draft.title.trim() || '负责人',
          decisionRole: draft.decisionRole,
          authority: draft.decisionRole,
          stance: draft.stance,
          tendency: draft.stance,
          status: draft.status || '在职',
          parentId: draft.parentId || undefined,
        };
        if (canUnmaskPhone || draft.phoneTouched) {
          patch.phone = draft.phone.trim();
        }
        await onUpdateNode(draft.editingId, patch);
      }
      setEditorOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const editingNode = useMemo(
    () => (draft.editingId ? contacts.find((c) => c.id === draft.editingId) : undefined),
    [contacts, draft.editingId]
  );

  const renderBranch = (
    node: DecisionContactNode,
    depth = 0,
    ancestors: Set<string> = new Set()
  ): React.ReactNode => {
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(node.id);

    const children = (childrenMap.get(node.id) || []).filter(
      (child) => !nextAncestors.has(child.id)
    );
    const hasChildren = children.length > 0;
    const isCollapsed = Boolean(collapsedIds[node.id]);
    const stanceText = node.stance || node.tendency;
    const stance = getStanceMeta(stanceText);
    const roleLabel = node.decisionRole || node.authority || '关键人';
    const isSelected = selectedId === node.id;
    const isResigned = node.status === '离职';

    return (
      <div key={node.id} className="flex flex-col items-center">
        {/* 决策人节点卡片 */}
        <div
          onClick={() => setSelectedId((prev) => (prev === node.id ? null : node.id))}
          className={`group/node relative w-[212px] cursor-pointer overflow-hidden rounded-xl border bg-white p-3 text-left shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgba(35,86,216,0.09)] ${
            isSelected
              ? 'border-[#2356D8] ring-2 ring-[#2356D8]/20'
              : depth === 0
              ? 'border-[#93B4FD]'
              : 'border-[#DCE3EE]'
          } ${isResigned ? 'opacity-75' : ''}`}
        >
          {/* 左侧立场色条 */}
          <span className={`absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-r-full ${stance.bar}`} />

          <div className="flex items-start gap-2 pl-1">
            <AvatarChip name={node.name} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-bold text-slate-900">{node.name}</span>
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset ${stance.pill}`}
                >
                  {stance.label}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[10.5px] text-slate-500">
                {[node.dept, node.title].filter(Boolean).join(' · ') || '客户联系人'}
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-[#F1F5F9] pl-1 pt-2">
            <div className="flex min-w-0 items-center gap-1">
              <span className="truncate rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                {roleLabel}
              </span>
              {isResigned && (
                <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9.5px] font-medium text-slate-500">
                  离职
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
              {(canCreate || canEdit || canDelete) && (
                <div
                  className={`items-center gap-0.5 ${
                    isSelected ? 'flex' : 'hidden group-hover/node:flex'
                  }`}
                >
                  {canCreate && (
                    <Tooltip title="添加下级">
                      <button
                        type="button"
                        onClick={() => openCreateModal(node.id)}
                        className="flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                        aria-label={`为${node.name}添加下级`}
                      >
                        <UserPlus className="h-3 w-3" />
                      </button>
                    </Tooltip>
                  )}
                  {canEdit && (
                    <Tooltip title="编辑节点">
                      <button
                        type="button"
                        onClick={() => openEditModal(node)}
                        className="flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                        aria-label={`编辑${node.name}`}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </Tooltip>
                  )}
                  {canDelete && (
                    <Popconfirm
                      title={`删除联系人「${node.name}」？`}
                      description={hasChildren ? '下级联系人将自动上移挂载' : undefined}
                      okText="删除"
                      cancelText="取消"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => handleDelete(node.id)}
                    >
                      <button
                        type="button"
                        className="flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                        aria-label={`删除${node.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </Popconfirm>
                  )}
                </div>
              )}

              {hasChildren && (
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedIds((prev) => ({ ...prev, [node.id]: !prev[node.id] }))
                  }
                  className="inline-flex items-center gap-0.5 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1D46B8] transition hover:bg-[#DCE7FF]"
                >
                  <span>{children.length}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform duration-200 ${
                      isCollapsed ? '-rotate-90' : ''
                    }`}
                  />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 正交分支连线与子节点 */}
        <AnimatePresence initial={false}>
          {hasChildren && !isCollapsed && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col items-center overflow-hidden"
            >
              <div className="h-5 w-px bg-[#CBD5E1]" />

              <div className="flex items-start justify-center">
                {children.map((child, idx) => {
                  const isOnly = children.length === 1;
                  const isFirst = idx === 0;
                  const isLast = idx === children.length - 1;
                  return (
                    <div key={child.id} className="relative flex flex-col items-center px-2.5 pt-5">
                      {!isOnly && (
                        <div
                          aria-hidden="true"
                          className={`absolute top-0 h-px bg-[#CBD5E1] ${
                            isFirst ? 'left-1/2 right-0' : isLast ? 'left-0 right-1/2' : 'inset-x-0'
                          }`}
                        />
                      )}
                      <div
                        aria-hidden="true"
                        className="absolute left-1/2 top-0 h-5 w-px -translate-x-1/2 bg-[#CBD5E1]"
                      />
                      {renderBranch(child, depth + 1, nextAncestors)}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {/* 顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
              <Users className="h-3.5 w-3.5" />
            </span>
            <span className="text-xs font-semibold text-slate-900">决策链关系图</span>
            <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-500">
              {contacts.length} 位
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
              教练
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
              支持者
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-slate-400" />
              中立
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
              反对者
            </span>

            {expandableIds.length > 0 && (
              <button
                type="button"
                onClick={toggleExpandAll}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-[#DCE3EE] bg-white px-2 text-[11px] font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#1D46B8]"
              >
                {anyCollapsed ? (
                  <>
                    <ChevronsUpDown className="h-3 w-3" />
                    <span>展开</span>
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="h-3 w-3" />
                    <span>收起</span>
                  </>
                )}
              </button>
            )}

            {canCreate && (
              <button
                type="button"
                onClick={() => openCreateModal('')}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-[#2356D8] px-2.5 text-[11px] font-medium text-white transition hover:bg-[#1B44B0]"
              >
                <Plus className="h-3 w-3" />
                <span>新增节点</span>
              </button>
            )}
          </div>
        </div>

        {/* 点阵组织画布 */}
        <div
          className="overflow-x-auto px-5 py-6"
          style={{
            backgroundImage: 'radial-gradient(rgba(148,163,184,0.22) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
          }}
        >
          {roots.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <div className="text-xs font-medium text-slate-500">暂无决策链联系人</div>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => openCreateModal('')}
                  className="oa-btn-brand mt-3 h-8 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加首位关键人
                </button>
              )}
            </div>
          ) : (
            <div className="flex min-w-max justify-center gap-8">
              {roots.map((root) => renderBranch(root, 0))}
            </div>
          )}
        </div>

        {/* 选中联系人速览与快捷操作条 */}
        <AnimatePresence>
          {selectedContact && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="overflow-hidden border-t border-[#EDF2F7] bg-[#F8FAFC]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <AvatarChip name={selectedContact.name} showName size="sm" />
                  <span className="text-slate-500">
                    {[selectedContact.dept, selectedContact.title].filter(Boolean).join(' · ')}
                  </span>
                  {parentNameOf(selectedContact.parentId) && (
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] text-slate-600 ring-1 ring-[#E2E8F0]">
                      上级：{parentNameOf(selectedContact.parentId)}
                    </span>
                  )}
                  {selectedContact.phone && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                      <Phone className="h-3 w-3 text-slate-400" />
                      {maskPhone(selectedContact.phone, canUnmaskPhone)}
                    </span>
                  )}
                  <StatusBadge value={selectedContact.status || '在职'} />
                </div>

                {(canCreate || canEdit || canDelete) && (
                  <div className="flex items-center gap-1.5">
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() => openCreateModal(selectedContact.id)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF]"
                      >
                        <UserPlus className="h-3 w-3" />
                        添加下级
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(selectedContact)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-medium text-slate-700 transition hover:border-[#2356D8] hover:text-[#1D46B8]"
                      >
                        <Pencil className="h-3 w-3" />
                        编辑
                      </button>
                    )}
                    {canDelete && (
                      <Popconfirm
                        title={`删除联系人「${selectedContact.name}」？`}
                        description="其直接下级将自动上移挂接"
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => handleDelete(selectedContact.id)}
                      >
                        <button
                          type="button"
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-medium text-[#DC2626] transition hover:bg-rose-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          删除
                        </button>
                      </Popconfirm>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 新增 / 编辑决策树节点弹窗 */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={draft.mode === 'create' ? '新增决策链节点' : `编辑联系人 · ${editingNode?.name || ''}`}
        icon={<Users className="h-4 w-4" />}
        tone="brand"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="oa-btn-brand text-xs"
            >
              {saving ? '保存中...' : '保存节点'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3.5 text-xs sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">姓名 *</label>
            <Input
              value={draft.name}
              onChange={(e) => {
                setNameError('');
                setDraft((prev) => ({ ...prev, name: e.target.value }));
              }}
              placeholder="联系人姓名"
              status={nameError ? 'error' : undefined}
            />
            {nameError && <div className="mt-1 text-[11px] text-[#DC2626]">{nameError}</div>}
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">部门</label>
            <Input
              value={draft.dept}
              onChange={(e) => setDraft((prev) => ({ ...prev, dept: e.target.value }))}
              placeholder="如：信息中心"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">职务</label>
            <Input
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="如：信息安全总监"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">手机号</label>
            <Input
              value={draft.phone}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, phone: e.target.value, phoneTouched: true }))
              }
              placeholder={
                draft.mode === 'edit' && !canUnmaskPhone && editingNode?.phone
                  ? `${maskPhone(editingNode.phone, false)}（输入新号码覆盖）`
                  : '11 位手机号'
              }
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">决策角色</label>
            <Select
              className="w-full"
              value={draft.decisionRole}
              onChange={(v) => setDraft((prev) => ({ ...prev, decisionRole: v }))}
              options={ROLE_OPTIONS}
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">立场倾向</label>
            <Select
              className="w-full"
              value={draft.stance}
              onChange={(v) => setDraft((prev) => ({ ...prev, stance: v }))}
              options={STANCE_OPTIONS}
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">在职状态</label>
            <Select
              className="w-full"
              value={draft.status}
              onChange={(v) => setDraft((prev) => ({ ...prev, status: v }))}
              options={STATUS_OPTIONS}
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">汇报上级</label>
            <Select
              className="w-full"
              allowClear
              showSearch
              optionFilterProp="label"
              value={draft.parentId || undefined}
              onChange={(v) => setDraft((prev) => ({ ...prev, parentId: v || '' }))}
              placeholder="无上级（根节点）"
              options={parentSelectOptions}
            />
          </div>
        </div>
      </Modal>
    </>
  );
};
