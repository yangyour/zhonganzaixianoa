import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Ban,
  Check,
  ChevronDown,
  LayoutGrid,
  ShieldCheck,
  Sliders,
  Users,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { APP_MODULES, isNavGroup } from '@/config/navigation';
import { AvatarChip } from '@/components/ui/StripeKit';
import type { DataScopeMode, PermissionCode, RolePersonaId, UserActionOverride } from '@/types/oa';

interface PermissionGroup {
  id: string;
  label: string;
  items: { code: PermissionCode; label: string }[];
}

const PERM_GROUPS: PermissionGroup[] = [
  {
    id: 'gov',
    label: '系统治理',
    items: [
      { code: 'admin:access', label: '管理后台' },
      { code: 'workflow:batchApprove', label: '批量审批' },
      { code: 'kpi:manage', label: 'KPI配置' },
    ],
  },
  {
    id: 'data',
    label: '数据动作',
    items: [
      { code: 'data:export', label: '导出数据' },
      { code: 'data:download', label: '文件下载' },
      { code: 'data:batchDelete', label: '批量删除' },
    ],
  },
  {
    id: 'field',
    label: '字段明文',
    items: [
      { code: 'field:unmaskPhone', label: '手机明文' },
      { code: 'field:unmaskAmount', label: '金额明文' },
    ],
  },
];

const FLAT_PERMS = PERM_GROUPS.flatMap((g) => g.items);

const SCOPE_OPTIONS: {
  value: DataScopeMode;
  short: string;
  desc: string;
  pillCls: string;
  dotCls: string;
}[] = [
  {
    value: 'ALL',
    short: '全公司数据',
    desc: '可查看全公司全部业务记录',
    pillCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    dotCls: 'bg-[#2356D8]',
  },
  {
    value: 'DEPT_AND_SUB',
    short: '本部门及下属',
    desc: '主管可见本部门与下级成员记录',
    pillCls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90',
    dotCls: 'bg-[#0F8A5F]',
  },
  {
    value: 'SELF_ONLY',
    short: '仅本人可见',
    desc: '同级之间严格隔离，仅看本人数据',
    pillCls: 'bg-amber-50 text-[#B45309] ring-amber-200/90',
    dotCls: 'bg-[#D97706]',
  },
  {
    value: 'BUSINESS_RELATED',
    short: '按业务关联',
    desc: '仅查看参与协同的客户与项目',
    pillCls: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/90',
    dotCls: 'bg-[#4338CA]',
  },
];

interface ScopePickerProps {
  value: DataScopeMode;
  disabled?: boolean;
  onChange: (next: DataScopeMode) => void;
}

const ScopePicker: React.FC<ScopePickerProps> = ({ value, disabled, onChange }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; placeAbove: boolean } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = SCOPE_OPTIONS.find((s) => s.value === value) || SCOPE_OPTIONS[2];

  useEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const rect = btnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuW = 232;
      const placeAbove = vh - rect.bottom < 228 && rect.top > 228;
      setPos({
        left: Math.max(12, Math.min(vw - menuW - 12, rect.left)),
        top: placeAbove ? rect.top - 6 : rect.bottom + 6,
        placeAbove,
      });
    };
    updatePos();

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', updatePos);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [open]);

  if (disabled) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${active.pillCls}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${active.dotCls}`} />
        {active.short}
      </span>
    );
  }

  return (
    <div className="relative inline-block">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset transition hover:brightness-95 ${active.pillCls}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${active.dotCls}`} />
        <span>{active.short}</span>
        <ChevronDown className={`h-3 w-3 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, y: pos.placeAbove ? 4 : -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.placeAbove ? 4 : -4, scale: 0.98 }}
                transition={{ duration: 0.13 }}
                style={{
                  position: 'fixed',
                  left: pos.left,
                  top: pos.top,
                  width: 232,
                  transform: pos.placeAbove ? 'translateY(-100%)' : 'none',
                  zIndex: 95,
                }}
                className="overflow-hidden rounded-xl border border-[#DCE3EE] bg-white p-1.5 shadow-[0_14px_32px_rgba(15,23,42,0.14)]"
              >
                {SCOPE_OPTIONS.map((opt) => {
                  const selected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                        selected ? 'bg-[#EEF3FF]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${opt.dotCls}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              selected ? 'text-[#1D46B8]' : 'text-slate-800'
                            }`}
                          >
                            {opt.short}
                          </span>
                          {selected && <Check className="h-3.5 w-3.5 text-[#2356D8]" />}
                        </div>
                        <div className="mt-0.5 text-[10.5px] leading-snug text-slate-400">{opt.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};

interface PermissionMatrixStudioProps {
  currentPersonaId?: RolePersonaId;
  roleDataScopes: Record<string, DataScopeMode>;
  userActionOverrides: UserActionOverride[];
  roleDeniedMenus: Record<string, string[]>;
  onSetRoleDataScope: (personaId: RolePersonaId, scope: DataScopeMode) => void;
  onSetUserActionOverride: (
    userId: string,
    userName: string,
    permission: PermissionCode,
    effect: 'ALLOW' | 'DENY',
    reason?: string
  ) => void;
  onSwitchPersona: (personaId: RolePersonaId) => void;
  onToggleRoleMenuAccess: (roleId: string, menuKey: string) => void;
}

export const PermissionMatrixStudio: React.FC<PermissionMatrixStudioProps> = ({
  currentPersonaId,
  roleDataScopes,
  userActionOverrides,
  roleDeniedMenus,
  onSetRoleDataScope,
  onSetUserActionOverride,
  onSwitchPersona,
  onToggleRoleMenuAccess,
}) => {
  const configurablePersonas = useMemo(
    () => BRAND_CONFIG.demoPersonas.filter((p) => !p.isAdmin),
    []
  );
  const [menuRoleId, setMenuRoleId] = useState<string>(configurablePersonas[0]?.id || 'sales');
  const [activeModId, setActiveModId] = useState<string>(APP_MODULES[0]?.id || '');

  const getOverrideEffect = (personaId: string, name: string, perm: PermissionCode) => {
    const found = userActionOverrides.find(
      (o) => (o.userId === `u-${personaId}` || o.userName === name) && o.permission === perm
    );
    return found?.effect || null;
  };

  const activeModule = useMemo(
    () => APP_MODULES.find((m) => m.id === activeModId) || APP_MODULES[0],
    [activeModId]
  );

  const deniedForRole = roleDeniedMenus[menuRoleId] || [];

  return (
    <div className="space-y-4">
      {/* 1. 分组三态角色权限与个人微调矩阵 */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
              <Users className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13.5px] font-semibold text-slate-900">角色权限与个人微调</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-md bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                <Check className="h-2.5 w-2.5" />
              </span>
              已授权
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-md bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200">
                <Ban className="h-2.5 w-2.5" />
              </span>
              个人禁控
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
              默认未授
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="oa-table min-w-[960px] text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#F8FAFC] text-[10.5px] font-semibold text-slate-400">
                <th className="w-[230px] px-5 py-1.5 text-left" />
                <th className="w-[164px] border-r border-[#EDF2F7] px-3 py-1.5 text-left" />
                {PERM_GROUPS.map((g, gIdx) => (
                  <th
                    key={g.id}
                    colSpan={g.items.length}
                    className={`px-2 py-1.5 text-center tracking-wide text-slate-500 ${
                      gIdx < PERM_GROUPS.length - 1 ? 'border-r border-[#EDF2F7]' : ''
                    }`}
                  >
                    {g.label}
                  </th>
                ))}
                <th className="w-[104px] border-l border-[#EDF2F7] px-4 py-1.5 text-right" />
              </tr>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBFD] text-[11px] font-semibold text-slate-600">
                <th className="px-5 py-2 text-left">人员与岗位</th>
                <th className="border-r border-[#EDF2F7] px-3 py-2 text-left">数据范围</th>
                {FLAT_PERMS.map((p, idx) => {
                  const isGroupEnd = idx === 2 || idx === 5;
                  return (
                    <th
                      key={p.code}
                      className={`px-2 py-2 text-center font-medium text-slate-500 ${
                        isGroupEnd ? 'border-r border-[#EDF2F7]' : ''
                      }`}
                    >
                      {p.label}
                    </th>
                  );
                })}
                <th className="border-l border-[#EDF2F7] px-4 py-2 text-right">体验视角</th>
              </tr>
            </thead>
            <tbody>
              {BRAND_CONFIG.demoPersonas.map((persona) => {
                const isCurrent = currentPersonaId === persona.id;
                const effectiveScope = (roleDataScopes[persona.id] || persona.dataScope) as DataScopeMode;

                return (
                  <tr key={persona.id} className={isCurrent ? 'oa-row-selected' : 'oa-row'}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <AvatarChip name={persona.name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-slate-900">
                              {persona.name}
                            </span>
                            <span className="truncate text-[11px] font-medium text-slate-500">
                              {persona.role.split('（')[0]}
                            </span>
                          </div>
                          <div className="truncate text-[10.5px] text-slate-400">
                            {persona.department}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="border-r border-[#EDF2F7] px-3 py-3">
                      <ScopePicker
                        value={effectiveScope}
                        disabled={persona.isAdmin}
                        onChange={(next) => onSetRoleDataScope(persona.id, next)}
                      />
                    </td>

                    {FLAT_PERMS.map((perm, idx) => {
                      const ov = getOverrideEffect(persona.id, persona.name, perm.code);
                      const roleDefault = persona.isAdmin || persona.permissions.includes(perm.code);
                      const effective = ov ? ov === 'ALLOW' : roleDefault;
                      const isOverridden = Boolean(ov && !persona.isAdmin);
                      const isGroupEnd = idx === 2 || idx === 5;

                      return (
                        <td
                          key={perm.code}
                          className={`px-2 py-3 text-center ${
                            isGroupEnd ? 'border-r border-[#EDF2F7]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            disabled={persona.isAdmin}
                            onClick={() => {
                              const nextEffect = effective ? 'DENY' : 'ALLOW';
                              onSetUserActionOverride(
                                `u-${persona.id}`,
                                persona.name,
                                perm.code,
                                nextEffect,
                                `后台单击微调「${perm.label}」`
                              );
                            }}
                            title={
                              persona.isAdmin
                                ? '系统管理员全权限'
                                : `${persona.name} · ${perm.label}（${
                                    effective ? '已授权' : ov === 'DENY' ? '个人禁控' : '未授权'
                                  }，点击切换）`
                            }
                            className={`group/perm relative inline-flex h-7 w-7 items-center justify-center rounded-lg transition-all ${
                              persona.isAdmin
                                ? 'cursor-default'
                                : 'cursor-pointer hover:scale-105 active:scale-95'
                            } ${
                              effective
                                ? isOverridden
                                  ? 'bg-[#0F8A5F] text-white shadow-sm'
                                  : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90 hover:bg-emerald-100'
                                : ov === 'DENY'
                                ? 'bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-300/90 hover:bg-rose-100'
                                : 'hover:bg-[#EEF3FF] hover:ring-1 hover:ring-[#C7D8FE]'
                            }`}
                          >
                            {effective ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : ov === 'DENY' ? (
                              <Ban className="h-3.5 w-3.5" />
                            ) : (
                              <span className="h-1.5 w-1.5 rounded-full bg-slate-300 transition-colors group-hover/perm:bg-[#2356D8]" />
                            )}
                            {isOverridden && (
                              <span
                                aria-hidden="true"
                                className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-white ${
                                  ov === 'DENY' ? 'bg-[#DC2626]' : 'bg-[#2356D8]'
                                }`}
                              />
                            )}
                          </button>
                        </td>
                      );
                    })}

                    <td className="border-l border-[#EDF2F7] px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={isCurrent}
                        onClick={() => onSwitchPersona(persona.id)}
                        className={
                          isCurrent
                            ? 'oa-btn-subtle h-7 px-2.5 text-[11px]'
                            : 'oa-btn-ghost h-7 px-2.5 text-[11px]'
                        }
                      >
                        {isCurrent ? '当前视角' : '切换体验'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. 主从分栏角色菜单访问控制工作台（全量展示无截断、无嵌套虚线盒） */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/70">
              <Sliders className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13.5px] font-semibold text-slate-900">角色功能菜单配置</h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {configurablePersonas.map((p) => {
              const active = menuRoleId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setMenuRoleId(p.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#2356D8] text-white shadow-sm'
                      : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E5EBF3] hover:text-slate-900'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className={active ? 'text-white/75' : 'text-slate-400'}>
                    {p.role.split('（')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] md:grid-cols-[248px_1fr] md:divide-x md:divide-y-0">
          {/* 左侧：一级模块轨道 + 总开关 */}
          <div className="bg-[#FAFBFD]/60 p-2.5">
            <div className="space-y-1">
              {APP_MODULES.map((mod) => {
                const modEnabled = !deniedForRole.includes(mod.id);
                const allLeaves = mod.sidebar.flatMap((n) => (isNavGroup(n) ? n.children : [n]));
                const openLeafCount = modEnabled
                  ? allLeaves.filter((lf) => !deniedForRole.includes(lf.key)).length
                  : 0;
                const isSelected = activeModule?.id === mod.id;

                return (
                  <div
                    key={mod.id}
                    onClick={() => setActiveModId(mod.id)}
                    className={`relative flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs transition ${
                      isSelected
                        ? 'bg-white font-semibold text-[#1D46B8] shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]'
                        : 'text-slate-700 hover:bg-white/80'
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full bg-[#2356D8]" />
                    )}
                    <div className="min-w-0 flex-1 pl-0.5">
                      <div className="truncate">{mod.name}</div>
                      <div className="mt-0.5 text-[10.5px] font-normal tabular-nums text-slate-400">
                        {modEnabled ? `已开 ${openLeafCount} / ${allLeaves.length}` : '模块已隐藏'}
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={modEnabled}
                      aria-label={`切换 ${mod.name} 访问权限`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleRoleMenuAccess(menuRoleId, mod.id);
                      }}
                      className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors ${
                        modEnabled ? 'bg-[#2356D8]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                          modEnabled ? 'translate-x-[15px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 右侧：当前模块全量子菜单分组开关面板 */}
          {activeModule && (() => {
            const modEnabled = !deniedForRole.includes(activeModule.id);
            const allLeaves = activeModule.sidebar.flatMap((n) =>
              isNavGroup(n) ? n.children : [n]
            );
            const openCount = modEnabled
              ? allLeaves.filter((lf) => !deniedForRole.includes(lf.key)).length
              : 0;

            return (
              <div className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
                  <div className="flex items-center gap-2">
                    <LayoutGrid className="h-4 w-4 text-[#2356D8]" />
                    <span className="text-sm font-semibold text-slate-900">
                      {activeModule.name}
                    </span>
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
                      {openCount} / {allLeaves.length} 项可用
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                      modEnabled
                        ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                        : 'bg-slate-100 text-slate-500 ring-slate-200/80'
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {modEnabled ? '模块已开放' : '模块已整体隐藏'}
                  </span>
                </div>

                <div className="mt-4 space-y-4">
                  {activeModule.sidebar.map((entry) => {
                    if (isNavGroup(entry)) {
                      return (
                        <div key={entry.key}>
                          <div className="mb-2 text-[11px] font-semibold text-slate-400">
                            {entry.label}
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {entry.children.map((lf) => {
                              const leafOn = modEnabled && !deniedForRole.includes(lf.key);
                              return (
                                <button
                                  key={lf.key}
                                  type="button"
                                  disabled={!modEnabled}
                                  onClick={() => onToggleRoleMenuAccess(menuRoleId, lf.key)}
                                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                                    !modEnabled
                                      ? 'cursor-not-allowed border-[#EDF2F7] bg-[#FAFBFD] text-slate-400 opacity-60'
                                      : leafOn
                                      ? 'border-[#C7D8FE] bg-[#F8FAFF] font-medium text-slate-900 hover:border-[#93B4FD]'
                                      : 'border-[#E2E8F0] bg-white text-slate-500 hover:border-[#CBD5E1] hover:bg-[#FAFBFD]'
                                  }`}
                                >
                                  <span className="truncate">{lf.label}</span>
                                  <span
                                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                                      leafOn
                                        ? 'bg-[#2356D8] text-white'
                                        : 'border border-slate-300 bg-white'
                                    }`}
                                  >
                                    {leafOn && <Check className="h-2.5 w-2.5" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    const leafOn = modEnabled && !deniedForRole.includes(entry.key);
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        disabled={!modEnabled}
                        onClick={() => onToggleRoleMenuAccess(menuRoleId, entry.key)}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                          !modEnabled
                            ? 'cursor-not-allowed border-[#EDF2F7] bg-[#FAFBFD] text-slate-400 opacity-60'
                            : leafOn
                            ? 'border-[#C7D8FE] bg-[#F8FAFF] font-medium text-slate-900'
                            : 'border-[#E2E8F0] bg-white text-slate-500 hover:bg-[#FAFBFD]'
                        }`}
                      >
                        <span>{entry.label}</span>
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${
                            leafOn ? 'bg-[#2356D8] text-white' : 'border border-slate-300 bg-white'
                          }`}
                        >
                          {leafOn && <Check className="h-2.5 w-2.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      </section>
    </div>
  );
};
