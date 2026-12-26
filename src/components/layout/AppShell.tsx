import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  KeyRound,
  LayoutGrid,
  Loader2,
  LogOut,
  Monitor,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { EDITION_LIST, EDITION_PACKAGES, type EditionId } from '@/config/editions';
import {
  filterModulesByFeatures,
  getAllFlatRoutes,
  resolveActiveModule,
} from '@/config/navigation';
import { getModuleAccent, getNavIcon } from '@/config/navIcons';
import { filterMyPendingTodos } from '@/services/api/aiAssistant.api';
import { authApi } from '@/services/api/auth.api';
import { editionApi } from '@/services/api/edition.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { WorkspaceSidebar } from '@/components/layout/WorkspaceSidebar';
import { CommandPalette } from '@/components/common/CommandPalette';
import { ErrorBoundary, RouteFallback } from '@/components/common/ErrorBoundary';
import { OnboardingModal } from '@/components/common/OnboardingModal';
import { Modal } from '@/components/common/Modal';
import { ToastViewport } from '@/components/common/ToastViewport';
import { Watermark } from '@/components/common/Watermark';
import { WorkflowDetailDrawer } from '@/components/workflow/WorkflowDetailDrawer';
import { StartWorkflowDrawer } from '@/components/workflow/StartWorkflowDrawer';
import { AiAssistantDrawer } from '@/components/ai/AiAssistantDrawer';

export const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user,
    logout,
    switchPersona,
    editionConfig,
    switchEdition,
    refreshEditionConfig,
    syncEditionConfig,
    isFeatureEnabled,
    getCurrentDisabledMenus,
    watermarkEnabled,
    toggleWatermark,
    sidebarCollapsed,
    setSidebarCollapsed,
    setCommandOpen,
    aiDrawerOpen,
    openAiAssistant,
    onboardingOpen,
    setOnboardingOpen,
    todoCount,
    unreadCount,
    remotePendingTodos,
    refreshWorkflowBadges,
    tasks,
    openTaskDetail,
    pushToast,
  } = useOAStore();

  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [appMenuLeft, setAppMenuLeft] = useState<number>(240);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [editionSwitchingId, setEditionSwitchingId] = useState<EditionId | null>(null);
  const navSlotRef = useRef<HTMLDivElement | null>(null);
  const [navSlotWidth, setNavSlotWidth] = useState<number>(820);

  const disabledMenus = useMemo(() => getCurrentDisabledMenus(), [getCurrentDisabledMenus]);
  const enabledModules = useMemo(
    () => filterModulesByFeatures(editionConfig.features, disabledMenus),
    [editionConfig.features, disabledMenus]
  );
  const activeModule = useMemo(
    () => resolveActiveModule(location.pathname, enabledModules),
    [location.pathname, enabledModules]
  );
  const primaryModules = useMemo(() => enabledModules.filter((m) => m.inPrimaryNav), [enabledModules]);
  const ActiveModuleIcon = getNavIcon(activeModule.icon);
  const totalNoticeCount = todoCount + unreadCount;
  const activeEditionMeta = EDITION_PACKAGES[editionConfig.editionId];

  // Priority+ 响应式顶栏测宽：标准宽屏下全部 8 个核心域一行直达，零多余「更多」按钮；仅窄屏自动收纳溢出项
  useEffect(() => {
    const el = navSlotRef.current;
    if (!el) return;
    const measure = () => setNavSlotWidth(el.clientWidth || 860);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visiblePrimaryModules = useMemo(() => {
    const badgeExtra = todoCount > 0 ? 28 : 0;
    const itemWidth = 100;
    const neededAll = primaryModules.length * itemWidth + badgeExtra + 16;
    if (navSlotWidth >= neededAll) {
      return primaryModules;
    }
    const moreReserve = 116;
    const avail = Math.max(0, navSlotWidth - moreReserve - badgeExtra);
    const maxFit = Math.max(1, Math.floor(avail / itemWidth));
    return primaryModules.slice(0, Math.min(primaryModules.length, maxFit));
  }, [primaryModules, navSlotWidth, todoCount]);

  const overflowModules = useMemo(
    () => enabledModules.filter((m) => !visiblePrimaryModules.some((v) => v.id === m.id)),
    [enabledModules, visiblePrimaryModules]
  );
  const showOverflowTrigger = overflowModules.length > 0;
  const isCurrentHiddenInMore = overflowModules.some((m) => m.id === activeModule.id);

  useEffect(() => {
    const flat = getAllFlatRoutes(editionConfig.features, Boolean(user?.isAdmin), disabledMenus);
    const matched = flat.find((r) => r.path === location.pathname);
    document.title = matched
      ? `${matched.label} · ${BRAND_CONFIG.shortName}`
      : `${activeModule.name} · ${BRAND_CONFIG.shortName}`;
  }, [location.pathname, activeModule.name, editionConfig.features, user?.isAdmin, disabledMenus]);

  // 快捷键 Ctrl/Cmd + B 收起/展开侧边栏
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setSidebarCollapsed(!sidebarCollapsed);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarCollapsed, setSidebarCollapsed]);

  // AppShell 挂载在登录后的路由内，登录跳转或切换账号后立即同步最新流程待办/待阅角标与商业套餐配置
  useEffect(() => {
    refreshWorkflowBadges();
    void refreshEditionConfig();
  }, [
    user?.id,
    user?.username,
    user?.personaId,
    refreshWorkflowBadges,
    refreshEditionConfig,
  ]);

  const pendingTodos = useMemo(() => {
    const raw =
      API_MODE === 'remote'
        ? remotePendingTodos.slice(0, 6)
        : filterMyPendingTodos(tasks, user).slice(0, 6);
    return raw.map((t) => ({ ...t, title: t.title.replace(/POC(?:\s+POC)+/gi, 'POC') }));
  }, [remotePendingTodos, tasks, user]);

  const closePwdModal = () => {
    if (pwdSaving) return;
    setPwdModalOpen(false);
    setOldPwd('');
    setNewPwd('');
    setPwdError('');
  };

  const handleQuickSwitchEdition = async (editionId: EditionId) => {
    if (editionSwitchingId) return;
    if (editionId === editionConfig.editionId) {
      setUserMenuOpen(false);
      return;
    }
    if (API_MODE === 'remote' && !user?.isAdmin) {
      pushToast('仅系统管理员可切换商业套餐版本', 'warning');
      return;
    }
    if (API_MODE === 'remote' && user?.isAdmin) {
      setEditionSwitchingId(editionId);
      try {
        const res = await editionApi.switchEdition(editionId);
        syncEditionConfig(res.data);
        const pkg = EDITION_PACKAGES[res.data.editionId] || EDITION_PACKAGES[editionId];
        pushToast(`已切换至「${pkg.name}」套餐并保存`, 'success');
        setUserMenuOpen(false);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '商业套餐切换失败，请稍后重试', 'error');
      } finally {
        setEditionSwitchingId(null);
      }
      return;
    }
    switchEdition(editionId);
    setUserMenuOpen(false);
  };

  const handleChangePassword = async () => {
    if (pwdSaving) return;
    setPwdError('');
    if (!oldPwd.trim() || !newPwd.trim()) {
      const msg = '请填写当前密码与新密码';
      setPwdError(msg);
      pushToast(msg, 'warning');
      return;
    }
    if (newPwd.trim().length < 6) {
      const msg = '新密码长度至少 6 位字符';
      setPwdError(msg);
      pushToast(msg, 'warning');
      return;
    }
    if (oldPwd === newPwd) {
      const msg = '新密码不可与当前密码相同';
      setPwdError(msg);
      pushToast(msg, 'warning');
      return;
    }
    setPwdSaving(true);
    try {
      await authApi.changePassword({ oldPassword: oldPwd, newPassword: newPwd });
      setPwdModalOpen(false);
      setOldPwd('');
      setNewPwd('');
      setPwdError('');
      pushToast('密码修改成功', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '密码修改失败，请稍后重试';
      setPwdError(msg);
      pushToast(msg, 'error');
    } finally {
      setPwdSaving(false);
    }
  };

  const closeAllMenus = () => {
    setAppMenuOpen(false);
    setUserMenuOpen(false);
    setBellOpen(false);
  };

  const toggleAppMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    setUserMenuOpen(false);
    setBellOpen(false);
    const rect = e.currentTarget.getBoundingClientRect();
    const panelWidth = Math.min(520, window.innerWidth - 32);
    const preferredLeft = window.innerWidth >= 768 ? rect.right - panelWidth : rect.left;
    const clampedLeft = Math.max(16, Math.min(preferredLeft, window.innerWidth - panelWidth - 16));
    setAppMenuLeft(clampedLeft);
    setAppMenuOpen((v) => !v);
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#F7F9FC] text-slate-900">
      <Watermark enabled={watermarkEnabled} userName={user?.name || '演示人员'} />

      {/* 顶部一行：48px 商务蓝铂一级导航栏 */}
      <header className="relative z-40 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F3F6FA] px-3.5">
        <div className="flex h-full min-w-0 flex-1 items-center gap-2.5">
          {/* 单行品牌标识 */}
          <Link
            to="/application/synergy/enterprisePortal"
            onClick={closeAllMenus}
            className="group flex shrink-0 items-center gap-2 rounded-lg py-1 pr-1 transition hover:opacity-95"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#2356D8] text-white shadow-[0_2px_6px_rgba(35,86,216,0.28)] transition-transform duration-150 group-hover:scale-[1.03]">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.95" />
                <rect x="13" y="3.5" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.55" />
                <rect x="3.5" y="13" width="7.5" height="7.5" rx="2" fill="currentColor" fillOpacity="0.55" />
                <path
                  d="M14.2 16.75L16.3 18.85L20.1 14.65"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <span className="text-[14px] font-bold tracking-tight text-slate-900">
              {BRAND_CONFIG.shortName}
            </span>
          </Link>

          <div className="hidden h-4 w-px shrink-0 bg-[#D4DCE8] sm:block" />

          {/* 极窄屏 (< 768px) 应用切换触发 */}
          <button
            type="button"
            onClick={toggleAppMenu}
            className="flex h-7 items-center gap-1.5 rounded-lg border border-[#D8E0EB] bg-white px-2.5 text-xs font-semibold text-[#1D46B8] shadow-sm md:hidden"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>应用</span>
            <ChevronDown className={`h-3 w-3 transition-transform ${appMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* 一级菜单横向一行（Priority+ 测宽防半字裁切；超出自动收纳进右侧「更多」面板） */}
          <div ref={navSlotRef} className="hidden h-full min-w-0 flex-1 items-center gap-1 md:flex">
            <nav
              aria-label="主应用导航"
              className="flex h-full items-center gap-0.5 overflow-hidden"
            >
              {visiblePrimaryModules.map((mod) => {
                const isActive = activeModule.id === mod.id;
                const ModIcon = getNavIcon(mod.icon);
                const modAccent = getModuleAccent(mod.id);

                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      closeAllMenus();
                      navigate(mod.defaultPath);
                    }}
                    className={`group relative flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[12.5px] transition-colors duration-150 xl:px-2.5 ${
                      isActive
                        ? 'font-semibold text-[#1D46B8]'
                        : 'font-medium text-slate-600 hover:bg-white/80 hover:text-slate-900'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="stripe-top-nav-pill"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 rounded-[8px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]"
                      />
                    )}
                    <span
                      className={`relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] transition-colors ${
                        isActive ? 'bg-[#2356D8] text-white' : `${modAccent.softBg} ${modAccent.softText}`
                      }`}
                    >
                      <ModIcon className="h-3 w-3" strokeWidth={isActive ? 2.2 : 1.95} />
                    </span>
                    <span className="relative z-10">{mod.name}</span>
                    {mod.badgeKey === 'todoCount' && todoCount > 0 && (
                      <span
                        className={`relative z-10 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums ${
                          isActive ? 'bg-[#DC2626] text-white' : 'bg-rose-100 text-[#BE123C]'
                        }`}
                      >
                        {todoCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* 窄屏溢出时才展示「更多」收纳按钮；标准宽屏 8 核心域全显零多余入口 */}
            {showOverflowTrigger && (
              <button
                type="button"
                onClick={toggleAppMenu}
                className={`group relative flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[12.5px] transition-colors duration-150 lg:px-2.5 ${
                  isCurrentHiddenInMore
                    ? 'font-semibold text-[#1D46B8]'
                    : appMenuOpen
                    ? 'bg-white font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                    : 'font-medium text-slate-600 hover:bg-white/80 hover:text-slate-900'
                }`}
              >
                {isCurrentHiddenInMore && (
                  <motion.span
                    layoutId="stripe-top-nav-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                    className="absolute inset-0 rounded-[8px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]"
                  />
                )}
                <span
                  className={`relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] ${
                    isCurrentHiddenInMore
                      ? 'bg-[#2356D8] text-white'
                      : appMenuOpen
                      ? 'bg-[#EEF3FF] text-[#2356D8]'
                      : 'bg-[#E5EBF3] text-slate-500'
                  }`}
                >
                  {isCurrentHiddenInMore ? (
                    <ActiveModuleIcon className="h-3 w-3" strokeWidth={2.2} />
                  ) : (
                    <LayoutGrid className="h-3 w-3" strokeWidth={1.95} />
                  )}
                </span>
                <span className="relative z-10">
                  {isCurrentHiddenInMore ? activeModule.name : `更多 (${overflowModules.length})`}
                </span>
                <ChevronDown
                  className={`relative z-10 h-3 w-3 transition-transform duration-150 ${
                    appMenuOpen ? 'rotate-180 text-[#2356D8]' : 'text-slate-400'
                  }`}
                />
              </button>
            )}
          </div>

          {/* 窄屏与移动态应用切换面板 */}
          <AnimatePresence>
            {appMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAppMenuOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.14, ease: [0.24, 1, 0.4, 1] }}
                  style={{ left: appMenuLeft }}
                  className="fixed top-[52px] z-50 w-[520px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[12px] border border-[#DCE3EE] bg-white shadow-ax-high"
                >
                  <div className="flex items-center justify-between border-b border-[#E8EDF5] bg-[#F8FAFC] px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                      <span className="text-xs font-semibold text-slate-900">业务应用导航</span>
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] tabular-nums">
                        {enabledModules.length} 域 · {activeEditionMeta.name.split('（')[0]}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAppMenuOpen(false);
                        setCommandOpen(true);
                      }}
                      className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                    >
                      <Search className="h-3 w-3" />
                      <span>快速直达</span>
                      <kbd className="rounded bg-white px-1 py-0.5 text-[10px] text-slate-400 ring-1 ring-[#DCE3EE]">
                        ⌘K
                      </kbd>
                    </button>
                  </div>

                  <div className="p-3 space-y-3">
                    {overflowModules.length > 0 && (
                      <div>
                        <div className="mb-1.5 px-1 text-[10.5px] font-semibold tracking-wide text-slate-400">
                          更多业务模块
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {overflowModules.map((mod) => {
                            const Icon = getNavIcon(mod.icon);
                            const modAccent = getModuleAccent(mod.id);
                            const isCurrent = activeModule.id === mod.id;
                            return (
                              <button
                                key={mod.id}
                                type="button"
                                onClick={() => {
                                  setAppMenuOpen(false);
                                  navigate(mod.defaultPath);
                                }}
                                className={`group flex items-start gap-2.5 rounded-[10px] p-2 text-left transition ${
                                  isCurrent
                                    ? 'bg-[#EEF3FF] ring-1 ring-inset ring-[#C7D8FE]'
                                    : 'hover:bg-[#F3F6FA]'
                                }`}
                              >
                                <span
                                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] shadow-sm ${modAccent.solidBg}`}
                                >
                                  <Icon className="h-4 w-4" strokeWidth={2} />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`truncate text-xs font-semibold ${
                                        isCurrent ? 'text-[#1D46B8]' : 'text-slate-900'
                                      }`}
                                    >
                                      {mod.name}
                                    </span>
                                    {isCurrent && (
                                      <Check className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" strokeWidth={2.5} />
                                    )}
                                  </div>
                                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                                    {mod.shortDesc}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className={overflowModules.length > 0 ? 'border-t border-[#E8EDF5] pt-2.5' : ''}>
                      <div className="mb-1.5 px-1 text-[10.5px] font-semibold tracking-wide text-slate-400">
                        全部核心业务域
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {enabledModules.map((mod) => {
                          const Icon = getNavIcon(mod.icon);
                          const modAccent = getModuleAccent(mod.id);
                          const isCurrent = activeModule.id === mod.id;
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() => {
                                setAppMenuOpen(false);
                                navigate(mod.defaultPath);
                              }}
                              className={`flex items-center gap-2 rounded-[8px] px-2 py-1.5 text-left transition ${
                                isCurrent
                                  ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                                  : 'text-slate-700 hover:bg-[#F3F6FA]'
                              }`}
                            >
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] ${modAccent.solidBg}`}
                              >
                                <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                              </span>
                              <span className="truncate text-xs font-medium">{mod.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {user?.isAdmin && (
                    <div className="border-t border-[#E8EDF5] bg-[#F8FAFC] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAppMenuOpen(false);
                          navigate('/admin/organization/orguser');
                        }}
                        className="group flex w-full items-center justify-between rounded-[8px] px-2.5 py-1.5 text-left transition hover:bg-white hover:shadow-sm"
                      >
                        <span className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#2356D8] text-white">
                            <Settings className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-45" />
                          </span>
                          <span className="text-xs font-semibold text-slate-800">进入系统管理后台</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#2356D8]" />
                      </button>
                    </div>
                  )}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        {/* 右侧工具区 */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              setCommandOpen(true);
            }}
            className="group flex h-[30px] items-center gap-1.5 rounded-full border border-[#D8E0EB] bg-white px-2 text-xs text-slate-500 transition hover:border-[#2356D8]/45 hover:text-slate-800 2xl:w-40 2xl:justify-between 2xl:px-2.5"
            title="全局搜索 (⌘K)"
          >
            <span className="flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#2356D8]" />
              <span className="hidden 2xl:inline text-slate-400 group-hover:text-slate-600">
                搜索页面...
              </span>
            </span>
            <kbd className="hidden rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500 xl:inline">
              ⌘K
            </kbd>
          </button>

          {isFeatureEnabled('analysis.bi') && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                navigate('/screen/command');
              }}
              className="group inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-xs font-semibold text-[#1D46B8] shadow-[0_1px_2px_rgba(35,86,216,0.08)] transition hover:border-[#2356D8]/50 hover:bg-[#E0E9FF]"
              title="打开全屏经营指挥大屏"
            >
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0F8A5F] opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0F8A5F]" />
              </span>
              <Monitor className="h-3.5 w-3.5 transition-transform group-hover:scale-105" strokeWidth={2} />
              <span className="hidden xl:inline">大屏</span>
            </button>
          )}

          {isFeatureEnabled('sales.priceApproval') && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                navigate('/workflow-center/start-workflow');
              }}
              className="inline-flex h-[30px] items-center gap-1 whitespace-nowrap rounded-full bg-[#2356D8] px-3 text-xs font-semibold text-white shadow-[0_1px_4px_rgba(35,86,216,0.26)] transition hover:bg-[#1B44B0] active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.3} />
              <span className="hidden sm:inline">发起</span>
            </button>
          )}

          {/* 全局 AI 数字助理入口（个人助理 + 行政人事/各部门智能体，支持 ⌘J） */}
          <motion.button
            type="button"
            whileHover={{ y: -0.5 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              closeAllMenus();
              openAiAssistant();
            }}
            className={`group relative inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#2356D8] to-[#4338CA] px-2.5 text-xs font-semibold text-white transition ${
              aiDrawerOpen
                ? 'shadow-[0_2px_10px_rgba(35,86,216,0.38)] ring-2 ring-[#2356D8]/30'
                : 'shadow-[0_1px_5px_rgba(35,86,216,0.26)] hover:shadow-[0_3px_10px_rgba(35,86,216,0.34)]'
            }`}
            title="打开个人与部门 AI 数字助理 (Ctrl/⌘+J)"
          >
            <Bot
              className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-110"
              strokeWidth={2.1}
            />
            <span className="hidden sm:inline">AI 助理</span>
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-300" />
            </span>
          </motion.button>

          {/* 通知提醒 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAppMenuOpen(false);
                setUserMenuOpen(false);
                setBellOpen((v) => !v);
              }}
              className={`relative flex h-[30px] w-[30px] items-center justify-center rounded-full transition ${
                bellOpen
                  ? 'bg-white text-[#2356D8] shadow-sm ring-1 ring-[#C7D8FE]'
                  : 'text-slate-500 hover:bg-white hover:text-slate-900'
              }`}
              title="待办与提醒"
              aria-label="待办与提醒"
            >
              <Bell className="h-4 w-4" strokeWidth={1.9} />
              {totalNoticeCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[#F3F6FA] tabular-nums">
                  {totalNoticeCount > 99 ? '99+' : totalNoticeCount}
                </span>
              )}
            </button>

            <AnimatePresence>
              {bellOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setBellOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 top-full z-50 mt-2 w-[340px] overflow-hidden rounded-[12px] border border-[#DCE3EE] bg-white shadow-ax-high"
                  >
                    <div className="flex items-center justify-between border-b border-[#E8EDF5] bg-[#F8FAFC] px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900">待办提醒</span>
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#BE123C] ring-1 ring-rose-200/70 tabular-nums">
                          待办 {todoCount}
                        </span>
                        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] tabular-nums">
                          待阅 {unreadCount}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setBellOpen(false);
                          navigate('/workflow-center/my-unfinished-workitem');
                        }}
                        className="text-xs font-medium text-[#2356D8] hover:underline"
                      >
                        全部
                      </button>
                    </div>
                    <div className="max-h-72 divide-y divide-[#EEF2F7] overflow-y-auto">
                      {pendingTodos.length === 0 ? (
                        <div className="px-4 py-10 text-center text-xs text-slate-400">
                          当前暂无待处理审批事项
                        </div>
                      ) : (
                        pendingTodos.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setBellOpen(false);
                              openTaskDetail(t);
                            }}
                            className="group block w-full px-4 py-2.5 text-left transition hover:bg-[#F5F8FF]"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-medium text-slate-400">{t.templateName}</span>
                              {t.isOverdue ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#BE123C]">
                                  <Clock className="h-2.5 w-2.5" />
                                  已超时
                                </span>
                              ) : (
                                <span className="text-[10.5px] text-slate-400">{t.stayDuration}</span>
                              )}
                            </div>
                            <div className="mt-0.5 line-clamp-1 text-xs font-semibold text-slate-800 group-hover:text-[#2356D8]">
                              {t.title}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {t.initiator} · {t.currentNode}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

          {/* 用户账号 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAppMenuOpen(false);
                setBellOpen(false);
                setUserMenuOpen((v) => !v);
              }}
              className={`flex h-[30px] items-center gap-1.5 rounded-full pl-1 pr-2 transition ${
                userMenuOpen ? 'bg-white shadow-sm ring-1 ring-[#C7D8FE]' : 'hover:bg-white/80'
              }`}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2356D8] text-[11px] font-bold text-white shadow-sm">
                {user?.avatarText || '演'}
              </span>
              <span className="hidden max-w-[72px] truncate text-xs font-semibold text-slate-700 sm:inline">
                {user?.name || '演示人员'}
              </span>
              <ChevronDown
                className={`hidden h-3 w-3 text-slate-400 transition-transform sm:inline ${
                  userMenuOpen ? 'rotate-180 text-[#2356D8]' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {userMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-[12px] border border-[#DCE3EE] bg-white py-1.5 shadow-ax-high"
                  >
                    <div className="border-b border-[#EEF2F7] px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{user?.name || '—'}</span>
                        <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          {user?.authMethod || '账号密码'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {user?.role || '—'}
                      </div>
                      <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-400">
                        {user?.phone || ''}
                      </div>
                    </div>
                    <div className="border-b border-[#EEF2F7] bg-[#FAFBFD] px-2.5 py-2">
                      {API_MODE !== 'remote' && (<>
                      <div className="mb-1.5 flex items-center justify-between px-1 text-[10.5px] font-semibold text-slate-400">
                        <span className="flex items-center gap-1">
                          <UserCheck className="h-3 w-3 text-[#2356D8]" />
                          切换四层权限视角
                        </span>
                        <span className="text-[10px] font-medium text-[#1D46B8]">实时隔离</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {BRAND_CONFIG.demoPersonas.map((p) => {
                          const active = user?.personaId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                switchPersona(p.id);
                                setUserMenuOpen(false);
                              }}
                              title={p.summary}
                              className={`truncate rounded-md px-2 py-1 text-left text-[11px] font-medium transition ${
                                active
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-white text-slate-600 ring-1 ring-[#E2E8F0] hover:text-[#2356D8]'
                              }`}
                            >
                              {p.name} · {p.role.split('（')[0]}
                            </button>
                          );
                        })}
                      </div>
                      </>)}
                      <div className="mt-2 border-t border-[#E8EDF5] pt-2">
                        <div className="mb-1.5 flex items-center justify-between px-1 text-[10.5px] font-semibold text-slate-400">
                          <span>商业套餐版本（1全+3精简）</span>
                          <span className="text-[10px] text-[#0F8A5F]">不断链</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {EDITION_LIST.map((ed) => {
                            const active = editionConfig.editionId === ed.id;
                            const switching = editionSwitchingId === ed.id;
                            return (
                              <button
                                key={ed.id}
                                type="button"
                                disabled={editionSwitchingId !== null}
                                onClick={() => void handleQuickSwitchEdition(ed.id)}
                                className={`inline-flex items-center justify-between gap-1 rounded-md px-2 py-1 text-left text-[11px] font-medium transition disabled:opacity-60 ${
                                  active
                                    ? 'bg-[#0F8A5F] text-white'
                                    : 'bg-white text-slate-600 ring-1 ring-[#E2E8F0] hover:text-[#0F8A5F]'
                                }`}
                              >
                                <span className="truncate">{ed.name.split('（')[0]}</span>
                                {switching && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="p-1.5 text-xs space-y-0.5">
                      {user?.isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            navigate('/admin/organization/orguser');
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                        >
                          <Settings className="h-3.5 w-3.5 text-slate-400" />
                          <span>管理后台</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setOnboardingOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                      >
                        <Compass className="h-3.5 w-3.5 text-slate-400" />
                        <span>使用引导</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setPwdError('');
                          setOldPwd('');
                          setNewPwd('');
                          setPwdModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                        <span>修改密码</span>
                      </button>
                      <button
                        type="button"
                        onClick={toggleWatermark}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-[#F3F6FA]"
                      >
                        <span className="flex items-center gap-2">
                          <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                          <span>防泄密水印</span>
                        </span>
                        <span
                          className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                            watermarkEnabled ? 'bg-[#2356D8]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition-transform ${
                              watermarkEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                      </button>
                      <div className="my-1 border-t border-[#EEF2F7]" />
                      <button
                        type="button"
                        onClick={async () => {
                          setUserMenuOpen(false);
                          await logout();
                          navigate('/login');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-[#DC2626] transition hover:bg-rose-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>退出登录</span>
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* 下方横竖主工作区：左侧冷铂二/三级菜单 + 右侧淡青灰商务画布 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <WorkspaceSidebar
          activeModule={activeModule}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
          todoCount={todoCount}
          unreadCount={unreadCount}
          isAdmin={Boolean(user?.isAdmin)}
          onOpenCommand={() => setCommandOpen(true)}
        />

        <main className="relative min-w-0 flex-1 overflow-y-auto bg-[#F7F9FC]">
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<RouteFallback />}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, ease: [0.24, 1, 0.4, 1] }}
                className="min-h-full"
              >
                <Outlet />
              </motion.div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* 全局覆盖层 */}
      <CommandPalette />
      <OnboardingModal open={onboardingOpen} onClose={() => setOnboardingOpen(false)} />
      <WorkflowDetailDrawer />
      <StartWorkflowDrawer />

      <Modal
        open={pwdModalOpen}
        onClose={closePwdModal}
        title="修改密码"
        footer={
          <>
            <button
              type="button"
              disabled={pwdSaving}
              onClick={closePwdModal}
              className="oa-btn-ghost text-xs disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={pwdSaving}
              onClick={() => void handleChangePassword()}
              className="oa-btn-primary text-xs disabled:opacity-60"
            >
              {pwdSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {pwdSaving ? '保存中...' : '保存'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          {pwdError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-[#BE123C]">
              {pwdError}
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">当前密码</label>
            <input
              type="password"
              value={oldPwd}
              disabled={pwdSaving}
              onChange={(e) => {
                setOldPwd(e.target.value);
                if (pwdError) setPwdError('');
              }}
              placeholder="输入当前密码"
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">新密码</label>
            <input
              type="password"
              value={newPwd}
              disabled={pwdSaving}
              onChange={(e) => {
                setNewPwd(e.target.value);
                if (pwdError) setPwdError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleChangePassword();
                }
              }}
              placeholder="至少 6 位字符"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      <AiAssistantDrawer />
      <ToastViewport />
    </div>
  );
};
