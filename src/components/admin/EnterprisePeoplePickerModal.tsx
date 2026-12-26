import React, { useEffect, useMemo, useState } from 'react';
import { Empty } from 'antd';
import { Building2, Check, ChevronRight, Search, Users, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { HighlightMatchText, matchPinyinQuery } from '@/components/ui/OrgEnterprisePickers';
import { getAvatarTone } from '@/components/ui/StripeKit';
import {
  collectDescendantDeptIds,
  findDeptById,
  flattenDeptTree,
  type OrgDeptNode,
  type OrgUserItem,
} from '@/services/api/org.api';

export interface EnterprisePeoplePickerPanelProps {
  users: OrgUserItem[];
  depts: OrgDeptNode[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  onlyActive?: boolean;
  excludeUserIds?: string[];
  emptyRightText?: string;
  heightClass?: string;
}

/**
 * 飞书风格三段式组织选人面板（左部门筛选 + 中拼音点选 + 右已选胶囊池）
 * 彻底替代传统双栏 <Transfer> 穿梭框，支持角色分配与工作交接复用
 */
export const EnterprisePeoplePickerPanel: React.FC<EnterprisePeoplePickerPanelProps> = ({
  users,
  depts,
  selectedIds,
  onChange,
  onlyActive = true,
  excludeUserIds = [],
  emptyRightText = '点击中间同事即可快速加入',
  heightClass = 'h-[348px]',
}) => {
  const [activeDeptId, setActiveDeptId] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');
  const [hideEmptyDepts, setHideEmptyDepts] = useState(true);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const excludeSet = useMemo(() => new Set(excludeUserIds), [excludeUserIds]);

  const eligibleUsers = useMemo(
    () =>
      users.filter((u) => {
        if (excludeSet.has(u.id)) return false;
        if (onlyActive && u.status === 'resigned' && !selectedSet.has(u.id)) return false;
        return true;
      }),
    [users, excludeSet, onlyActive, selectedSet]
  );

  const deptList = useMemo(() => {
    const flat: { node: OrgDeptNode; depth: number }[] = [];
    const walk = (nodes: OrgDeptNode[], depth: number) => {
      for (const node of nodes) {
        flat.push({ node, depth });
        if (node.children?.length) walk(node.children, depth + 1);
      }
    };
    walk(depts, 0);
    if (hideEmptyDepts) {
      return flat.filter((item) => item.node.memberCount > 0 || item.depth === 0);
    }
    return flat;
  }, [depts, hideEmptyDepts]);

  const scopedDeptIds = useMemo(() => {
    if (activeDeptId === 'ALL') return null;
    return collectDescendantDeptIds(depts, activeDeptId);
  }, [depts, activeDeptId]);

  const candidates = useMemo(() => {
    const q = keyword.trim();
    return eligibleUsers.filter((u) => {
      if (scopedDeptIds && !scopedDeptIds.has(u.deptId)) return false;
      if (!q) return true;
      return matchPinyinQuery(u.name, q, [
        u.username,
        u.deptName,
        u.title,
        u.primaryRole,
        u.phone,
      ]).matched;
    });
  }, [eligibleUsers, scopedDeptIds, keyword]);

  const selectedUsers = useMemo(() => {
    const byId = new Map(users.map((u) => [u.id, u]));
    return selectedIds.map((id) => byId.get(id)).filter(Boolean) as OrgUserItem[];
  }, [users, selectedIds]);

  const toggleUser = (userId: string) => {
    if (selectedSet.has(userId)) {
      onChange(selectedIds.filter((id) => id !== userId));
    } else {
      onChange([...selectedIds, userId]);
    }
  };

  const allVisibleSelected =
    candidates.length > 0 && candidates.every((u) => selectedSet.has(u.id));

  const toggleSelectVisible = () => {
    if (allVisibleSelected) {
      const visibleIds = new Set(candidates.map((u) => u.id));
      onChange(selectedIds.filter((id) => !visibleIds.has(id)));
    } else {
      const next = new Set(selectedIds);
      candidates.forEach((u) => next.add(u.id));
      onChange(Array.from(next));
    }
  };

  const flatCount = useMemo(() => flattenDeptTree(depts).length, [depts]);

  // 移动端部门路径面包屑与当前层级子部门列表
  const deptBreadcrumbNodes = useMemo(() => {
    if (activeDeptId === 'ALL') return [] as OrgDeptNode[];
    const path: OrgDeptNode[] = [];
    const dfs = (nodes: OrgDeptNode[]): boolean => {
      for (const n of nodes) {
        if (n.id === activeDeptId) {
          path.push(n);
          return true;
        }
        if (n.children?.length && dfs(n.children)) {
          path.unshift(n);
          return true;
        }
      }
      return false;
    };
    dfs(depts);
    return path;
  }, [depts, activeDeptId]);

  const currentChildDepts = useMemo(() => {
    const raw =
      activeDeptId === 'ALL'
        ? depts
        : findDeptById(depts, activeDeptId)?.children || [];
    if (hideEmptyDepts) {
      return raw.filter((n) => n.memberCount > 0 || (n.children && n.children.length > 0));
    }
    return raw;
  }, [depts, activeDeptId, hideEmptyDepts]);

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:grid md:grid-cols-12 ${heightClass}`}
    >
      {/* Mobile Top: Department Path Breadcrumb + Child Dept Drilldown Strip */}
      <div className="shrink-0 border-b border-[#EDF2F7] bg-[#FAFBFD] md:hidden">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveDeptId('ALL')}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
              activeDeptId === 'ALL'
                ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                : 'text-slate-500 hover:bg-white hover:text-slate-900'
            }`}
          >
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span>全部部门</span>
          </button>
          {deptBreadcrumbNodes.map((node, idx) => {
            const isLast = idx === deptBreadcrumbNodes.length - 1;
            return (
              <React.Fragment key={node.id}>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                <button
                  type="button"
                  onClick={() => setActiveDeptId(node.id)}
                  className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 transition ${
                    isLast
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {node.name}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {currentChildDepts.length > 0 && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-[#EDF2F7]/80 px-3 py-1.5">
            {currentChildDepts.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => setActiveDeptId(child.id)}
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#DCE3EE] bg-white px-2.5 text-[11.5px] font-medium text-slate-700 transition active:scale-[0.98] hover:border-[#93B4FD] hover:text-[#1D46B8]"
              >
                <span>{child.name}</span>
                <span className="tabular-nums text-[10.5px] text-slate-400">
                  {child.memberCount}
                </span>
                {child.children && child.children.length > 0 && (
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Left: Department Rail (Tablet / Desktop) */}
      <div className="hidden flex-col overflow-hidden border-r border-[#EDF2F7] bg-[#FAFBFD] md:col-span-3 md:flex">
        <div className="flex items-center justify-between border-b border-[#EDF2F7] px-3 py-2 text-[11px]">
          <span className="font-semibold text-slate-600">按部门筛选</span>
          {flatCount > 6 && (
            <button
              type="button"
              onClick={() => setHideEmptyDepts((v) => !v)}
              className="font-medium text-[#2356D8] hover:underline"
            >
              {hideEmptyDepts ? '全部' : '仅有人'}
            </button>
          )}
        </div>
        <div className="sidebar-scroll flex-1 space-y-0.5 overflow-y-auto p-1.5 text-xs">
          <button
            type="button"
            onClick={() => setActiveDeptId('ALL')}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
              activeDeptId === 'ALL'
                ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                : 'font-medium text-slate-600 hover:bg-white hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              <Building2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span className="truncate">全部部门</span>
            </span>
            <span className="tabular-nums text-[11px] opacity-75">{eligibleUsers.length}</span>
          </button>

          {deptList.map(({ node, depth }) => {
            const active = activeDeptId === node.id;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setActiveDeptId(node.id)}
                style={{ paddingLeft: `${depth * 12 + 10}px` }}
                className={`flex w-full items-center justify-between gap-1 rounded-lg py-1.5 pr-2 text-left transition ${
                  active
                    ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                    : node.memberCount === 0
                    ? 'text-slate-400 hover:bg-white'
                    : 'font-medium text-slate-700 hover:bg-white hover:text-slate-900'
                }`}
              >
                <span className="truncate">{node.name}</span>
                <span className="shrink-0 tabular-nums text-[11px] opacity-70">
                  {node.memberCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Middle: Search + Click-to-Toggle Candidates */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:col-span-6 md:border-r md:border-[#EDF2F7]">
        <div className="flex items-center gap-2 border-b border-[#EDF2F7] px-3 py-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜姓名 / 拼音 / 账号 / 岗位"
              className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] pl-8 pr-7 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#2356D8] focus:bg-white md:h-7"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5 md:h-3 md:w-3" />
              </button>
            )}
          </div>
          {candidates.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectVisible}
              className="min-h-[34px] shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-medium text-[#2356D8] transition hover:bg-[#EEF3FF] md:min-h-0 md:px-2 md:text-[11px]"
            >
              {allVisibleSelected ? '取消全选' : '全选当前'}
            </button>
          )}
        </div>

        <div className="sidebar-scroll flex-1 space-y-1 overflow-y-auto p-2 pb-4">
          {candidates.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={<span className="text-xs text-slate-400">暂无匹配成员</span>}
              />
            </div>
          ) : (
            candidates.map((u) => {
              const checked = selectedSet.has(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleUser(u.id)}
                  className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition md:min-h-0 ${
                    checked
                      ? 'border-[#C7D8FE] bg-[#EEF3FF]/80'
                      : 'border-transparent bg-white hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex w-full min-w-0 items-center gap-2">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        checked
                          ? 'border-[#2356D8] bg-[#2356D8] text-white'
                          : 'border-[#CBD5E1] bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </span>
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${getAvatarTone(
                        u.name
                      )}`}
                    >
                      {u.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          <HighlightMatchText text={u.name} query={keyword} />
                        </span>
                        <span className="truncate font-mono text-[10.5px] text-slate-400">
                          {u.username}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 truncate text-[11px] text-slate-400"
                        title={[u.deptName, u.title].filter(Boolean).join(' · ')}
                      >
                        {[u.deptName, u.title].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {u.primaryRole && (
                      <span className="ml-auto shrink-0 rounded-md bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {u.primaryRole}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Mobile Bottom: Compact Horizontal Selected Capsules Strip */}
      <div className="shrink-0 border-t border-[#EDF2F7] bg-[#FAFBFD] px-3 py-2 md:hidden">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700">
            已选成员{' '}
            <span className="ml-1 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
              {selectedUsers.length}
            </span>
          </span>
          {selectedUsers.length > 0 ? (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-medium text-slate-400 transition hover:text-[#DC2626]"
            >
              清空已选
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">点击上方同事勾选</span>
          )}
        </div>
        {selectedUsers.length > 0 && (
          <div className="no-scrollbar mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {selectedUsers.map((u) => (
              <span
                key={u.id}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[#C7D8FE] bg-white pl-1 pr-2 text-xs font-medium text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${getAvatarTone(
                    u.name
                  )}`}
                >
                  {u.name.slice(0, 1)}
                </span>
                <span className="max-w-[76px] truncate">{u.name}</span>
                <button
                  type="button"
                  onClick={() => toggleUser(u.id)}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                  aria-label={`移除${u.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Right: Selected Avatar Chips Pool (Tablet / Desktop) */}
      <div className="hidden min-h-0 flex-col overflow-hidden bg-[#FAFBFD] md:col-span-3 md:flex">
        <div className="flex items-center justify-between border-b border-[#EDF2F7] px-3 py-2 text-xs">
          <span className="font-semibold text-slate-700">
            已选成员{' '}
            <span className="ml-1 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
              {selectedUsers.length}
            </span>
          </span>
          {selectedUsers.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-medium text-slate-400 transition hover:text-[#DC2626]"
            >
              清空
            </button>
          )}
        </div>

        <div className="sidebar-scroll flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {selectedUsers.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-slate-400">
              <Users className="h-5 w-5 text-slate-300" />
              <span>{emptyRightText}</span>
            </div>
          ) : (
            selectedUsers.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${getAvatarTone(
                      u.name
                    )}`}
                  >
                    {u.name.slice(0, 1)}
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="truncate text-xs font-medium text-slate-900">{u.name}</div>
                    <div className="truncate text-[10.5px] text-slate-400">{u.deptName}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleUser(u.id)}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                  aria-label={`移除${u.name}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export interface EnterprisePeoplePickerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  users: OrgUserItem[];
  depts: OrgDeptNode[];
  initialSelectedIds: string[];
  onConfirm: (nextIds: string[]) => Promise<void> | void;
  confirmLabel?: string;
}

export const EnterprisePeoplePickerModal: React.FC<EnterprisePeoplePickerModalProps> = ({
  open,
  onClose,
  title,
  users,
  depts,
  initialSelectedIds,
  onConfirm,
  confirmLabel = '确认保存',
}) => {
  const [draftIds, setDraftIds] = useState<string[]>(initialSelectedIds);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftIds(initialSelectedIds);
    }
  }, [open, initialSelectedIds]);

  const handleConfirm = async () => {
    setSaving(true);
    try {
      await onConfirm(draftIds);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={title}
      icon={<Users className="h-4 w-4" />}
      maxWidthClass="max-w-3xl"
      footerLeft={
        <span className="tabular-nums text-xs text-slate-500">已选 {draftIds.length} 人</span>
      }
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="oa-btn-ghost min-h-[36px] text-xs md:min-h-0"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleConfirm()}
            className="oa-btn-brand min-h-[36px] text-xs md:min-h-0"
          >
            {saving ? '保存中...' : confirmLabel}
          </button>
        </>
      }
    >
      <EnterprisePeoplePickerPanel
        users={users}
        depts={depts}
        selectedIds={draftIds}
        onChange={setDraftIds}
        heightClass="h-[min(56dvh,430px)] md:h-[348px]"
      />
    </Modal>
  );
};
