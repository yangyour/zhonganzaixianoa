import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Phone, Users } from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import { maskPhone } from '@/components/common/PermissionGuard';

export interface DecisionContactNode {
  id: string;
  name: string;
  dept?: string;
  title?: string;
  phone?: string;
  authority?: string;
  decisionRole?: string;
  tendency?: string;
  stance?: string;
  status?: string;
  parentId?: string;
}

interface DecisionTreeOrgChartProps {
  contacts: DecisionContactNode[];
  canUnmaskPhone: boolean;
}

function getStanceMeta(stance?: string) {
  if (stance === '教练') {
    return {
      bar: 'bg-[#0F8A5F]',
      pill: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90',
      label: '教练',
    };
  }
  if (stance === '支持者') {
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
    label: stance || '中立',
  };
}

export const DecisionTreeOrgChart: React.FC<DecisionTreeOrgChartProps> = ({
  contacts,
  canUnmaskPhone,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  const childrenMap = useMemo(() => {
    const map = new Map<string, DecisionContactNode[]>();
    contacts.forEach((c) => {
      if (!c.parentId) return;
      const arr = map.get(c.parentId) || [];
      arr.push(c);
      map.set(c.parentId, arr);
    });
    return map;
  }, [contacts]);

  const roots = useMemo(() => {
    const idSet = new Set(contacts.map((c) => c.id));
    return contacts.filter((c) => !c.parentId || !idSet.has(c.parentId));
  }, [contacts]);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedId) ?? null,
    [contacts, selectedId]
  );

  const parentNameOf = (parentId?: string) =>
    parentId ? contacts.find((c) => c.id === parentId)?.name : undefined;

  const renderBranch = (node: DecisionContactNode, depth = 0): React.ReactNode => {
    const children = childrenMap.get(node.id) || [];
    const hasChildren = children.length > 0;
    const isCollapsed = Boolean(collapsedIds[node.id]);
    const stanceText = node.stance || node.tendency;
    const stance = getStanceMeta(stanceText);
    const roleLabel = node.decisionRole || node.authority || '关键人';
    const isSelected = selectedId === node.id;

    return (
      <div key={node.id} className="flex flex-col items-center">
        {/* 决策人节点卡片 */}
        <div
          onClick={() => setSelectedId((prev) => (prev === node.id ? null : node.id))}
          className={`relative w-[198px] cursor-pointer overflow-hidden rounded-xl border bg-white p-3 text-left shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgba(35,86,216,0.09)] ${
            isSelected
              ? 'border-[#2356D8] ring-2 ring-[#2356D8]/25'
              : depth === 0
              ? 'border-[#93B4FD]'
              : 'border-[#DCE3EE]'
          }`}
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
            <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              {roleLabel}
            </span>
            {hasChildren && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsedIds((prev) => ({ ...prev, [node.id]: !prev[node.id] }));
                }}
                className="inline-flex items-center gap-0.5 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF]"
              >
                <span>{children.length} 下级</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform duration-200 ${
                    isCollapsed ? '-rotate-90' : ''
                  }`}
                />
              </button>
            )}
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
              {/* 父节点向下的垂直主干 */}
              <div className="h-5 w-px bg-[#CBD5E1]" />

              {/* 子节点水平总线 + 各自垂线 */}
              <div className="flex items-start justify-center">
                {children.map((child, idx) => {
                  const isOnly = children.length === 1;
                  const isFirst = idx === 0;
                  const isLast = idx === children.length - 1;
                  return (
                    <div key={child.id} className="relative flex flex-col items-center px-2.5 pt-5">
                      {/* 水平连接母线 */}
                      {!isOnly && (
                        <div
                          aria-hidden="true"
                          className={`absolute top-0 h-px bg-[#CBD5E1] ${
                            isFirst ? 'left-1/2 right-0' : isLast ? 'left-0 right-1/2' : 'inset-x-0'
                          }`}
                        />
                      )}
                      {/* 垂直接入子节点顶部的分支线 */}
                      <div
                        aria-hidden="true"
                        className="absolute left-1/2 top-0 h-5 w-px -translate-x-1/2 bg-[#CBD5E1]"
                      />
                      {renderBranch(child, depth + 1)}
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
    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
      {/* 顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
            <Users className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold text-slate-900">决策链组织关系图</span>
          <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-500">
            {contacts.length} 位关键人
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
        </div>
      </div>

      {/* 点阵组织画布 */}
      <div
        className="overflow-x-auto px-5 py-6"
        style={{
          backgroundImage: 'radial-gradient(rgba(148,163,184,0.24) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      >
        <div className="flex min-w-max justify-center gap-8">
          {roots.map((root) => renderBranch(root, 0))}
        </div>
      </div>

      {/* 选中联系人速览条 */}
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
                    汇报给：{parentNameOf(selectedContact.parentId)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                {selectedContact.phone && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                    <Phone className="h-3 w-3 text-slate-400" />
                    {maskPhone(selectedContact.phone, canUnmaskPhone)}
                  </span>
                )}
                <StatusBadge value={selectedContact.status || '在职'} />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
