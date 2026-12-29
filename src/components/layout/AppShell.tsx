import { OfflineSyncPill } from '@/components/common/OfflineSyncPill';
import { registerOverlay } from '@/utils/overlayStack';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Loader2,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { BRAND_CONFIG, PERSONA_DIMENSION_ORDER } from '@/config/brand';
import { EDITION_LIST, EDITION_PACKAGES, type EditionId } from '@/config/editions';
import { DEFAULT_ROLE_DENIED_MENUS } from '@/store/helpers/storePersistence';
import type { RolePersonaId } from '@/types/oa';
import {
  filterModulesByFeatures,
  getAllFlatRoutes,
  isNavGroup,
  resolveActiveModule,
} from '@/config/navigation';
import { getModuleAccent, getNavIcon } from '@/config/navIcons';
import { useViewport } from '@/hooks/useViewport';
import { authApi } from '@/services/api/auth.api';
import { editionApi } from '@/services/api/edition.api';
import {
  applyRuntimeMenusToModules,
  listNotifications,
} from '@/services/api/runtimeConfig.api';
import { WORKFLOW_MUTATED_EVENT } from '@/services/api/workflow.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { WorkspaceSidebar } from '@/components/layout/WorkspaceSidebar';
import { OrgModeSwitcherPill } from '@/components/layout/OrgModeSwitcherPill';
import { LicenseAndUpdateBanner } from '@/components/layout/LicenseAndUpdateBanner';
import { useActiveOrgMode } from '@/utils/orgModeStore';
import { BrandGemPlaque, BrandLogoLockup } from '@/components/common/BrandCrest';
import { CommandPalette } from '@/components/common/CommandPalette';
import { ErrorBoundary, RouteFallback } from '@/components/common/ErrorBoundary';
import { NotificationInboxDrawer } from '@/components/common/NotificationInboxDrawer';
import { OnboardingModal } from '@/components/common/OnboardingModal';
import { Modal } from '@/components/common/Modal';
import { Watermark } from '@/components/common/Watermark';
import { WorkflowDetailDrawer } from '@/components/workflow/WorkflowDetailDrawer';
import { StartWorkflowDrawer } from '@/components/workflow/StartWorkflowDrawer';
import { AiAssistantDrawer } from '@/components/ai/AiAssistantDrawer';
import {
  DuoAiStarsIcon,
  DuoCockpitIcon,
  DuoPlusStarIcon,
} from '@/components/common/ArtisanIcons';

export const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isMobile, isTablet } = useViewport();
  const { orgMode: activeOrgMode } = useActiveOrgMode();
  const {
    user,
    logout,
    switchPersona,
    roleDeniedMenus,
    editionConfig,
    switchEdition,
    runtimeSettings,
    runtimeMenus,
    refreshRuntimeConfig,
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
    refreshWorkflowBadges,
    pushToast,
  } = useOAStore();

  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [appMenuLeft, setAppMenuLeft] = useState<number>(240);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [notificationUnreadCount, setNotificationUnreadCount] = useState<number>(0);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [allModulesOpen, setAllModulesOpen] = useState(false);
  const sidebarHost = useRef<HTMLDivElement>(null);
  const modulesHost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isMobile && mobileSidebarOpen && sidebarHost.current) {
      return registerOverlay('mobile-sidebar', sidebarHost.current, () => setMobileSidebarOpen(false));
    }
  }, [isMobile, mobileSidebarOpen]);
  useEffect(() => {
    if (isMobile && allModulesOpen && modulesHost.current) {
      return registerOverlay('mobile-modules', modulesHost.current, () => setAllModulesOpen(false));
    }
  }, [isMobile, allModulesOpen]);
  const [tabletSidebarOverlay, setTabletSidebarOverlay] = useState(false);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [showPwdText, setShowPwdText] = useState(false);
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [editionSwitchingId, setEditionSwitchingId] = useState<EditionId | null>(null);
  const searchShortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  const navSlotRef = useRef<HTMLDivElement | null>(null);
  const newPwdInputRef = useRef<HTMLInputElement | null>(null);
  const [navSlotWidth, setNavSlotWidth] = useState<number>(820);

  const handleSwitchDemoPersona = (personaId: RolePersonaId) => {
    const target = BRAND_CONFIG.demoPersonas.find((item) => item.id === personaId);
    switchPersona(personaId);
    setUserMenuOpen(false);
    if (!target || target.isAdmin) return;
    const denied = roleDeniedMenus[personaId] ?? DEFAULT_ROLE_DENIED_MENUS[personaId] ?? [];
    if (denied.includes(activeModule.id)) {
      navigate('/application/synergy/enterprisePortal', { replace: true });
    }
  };

  const disabledMenus = useMemo(() => getCurrentDisabledMenus(), [getCurrentDisabledMenus]);
  const enabledModules = useMemo(() => {
    const featureFiltered = filterModulesByFeatures(
      editionConfig.features,
      disabledMenus,
      activeOrgMode,
      editionConfig.editionId
    );
    return applyRuntimeMenusToModules(featureFiltered, runtimeMenus);
  }, [editionConfig.features, editionConfig.editionId, disabledMenus, runtimeMenus, activeOrgMode]);
  const activeModule = useMemo(
    () => resolveActiveModule(location.pathname, enabledModules),
    [location.pathname, enabledModules]
  );
  const primaryModules = useMemo(() => enabledModules.filter((m) => m.inPrimaryNav), [enabledModules]);
  const ActiveModuleIcon = getNavIcon(activeModule.icon);
  const activeModuleAccent = getModuleAccent(activeModule.id);
  const displayBrandName = runtimeSettings.companyName?.trim() || BRAND_CONFIG.shortName;
  const activeEditionMeta = EDITION_PACKAGES[editionConfig.editionId];

  // 手机端上下文顶栏显示当前页名微标
  const currentPageLabel = useMemo(() => {
    const normalize = (p: string) => p.replace(/\/+$/, '').toLowerCase();
    const cur = normalize(location.pathname);
    for (const node of activeModule.sidebar) {
      if (isNavGroup(node)) {
        const hit = node.children.find((c) => normalize(c.path) === cur);
        if (hit) return hit.label;
      } else if (normalize(node.path) === cur) {
        return node.label;
      }
    }
    return activeModule.name;
  }, [activeModule, location.pathname]);

  // 手机底部固定 5 槽（前 4 槽核心高频域 + 末槽「全部」）
  const mobileTabModules = useMemo(() => {
    const priorityOrder = [
      'synergy',
      'workflow-center',
      'sales',
      'commerce',
      'basics',
      'consign',
      'operation',
      'analysis',
      'hr',
    ];
    const picked = priorityOrder
      .map((id) => enabledModules.find((m) => m.id === id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m));
    const extras = enabledModules.filter((m) => !picked.some((p) => p.id === m.id));
    return [...picked, ...extras].slice(0, 4);
  }, [enabledModules]);

  const MOBILE_SHORT_LABELS: Record<string, string> = {
    synergy: '门户',
    'workflow-center': '流程',
    basics: '客户',
    sales: '销售',
    commerce: '商务',
    consign: '交付',
    operation: '经营',
    analysis: '分析',
    hr: '人事',
  };

  const isActiveInMobileTabs = mobileTabModules.some((m) => m.id === activeModule.id);

  // 路由切换或端型切换时自动收起移动抽屉与浮层
  useEffect(() => {
    setMobileSidebarOpen(false);
    setAllModulesOpen(false);
    setTabletSidebarOverlay(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isMobile) {
      setMobileSidebarOpen(false);
      setAllModulesOpen(false);
    }
    if (!isTablet) {
      setTabletSidebarOverlay(false);
    }
  }, [isMobile, isTablet]);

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
      ? `${matched.label} · ${displayBrandName}`
      : `${activeModule.name} · ${displayBrandName}`;
  }, [location.pathname, activeModule.name, displayBrandName, editionConfig.features, user?.isAdmin, disabledMenus]);

  // 快捷键 Ctrl/Cmd + B 收起/展开侧边栏；Esc 关闭浮层菜单与抽屉
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || e.repeat) return;
      if (e.key === 'Escape') {
        if (appMenuOpen) setAppMenuOpen(false);
        if (userMenuOpen) setUserMenuOpen(false);
        if (allModulesOpen) setAllModulesOpen(false);
        if (mobileSidebarOpen) setMobileSidebarOpen(false);
        if (tabletSidebarOverlay) setTabletSidebarOverlay(false);
        return;
      }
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
  }, [
    allModulesOpen,
    appMenuOpen,
    mobileSidebarOpen,
    setSidebarCollapsed,
    sidebarCollapsed,
    tabletSidebarOverlay,
    userMenuOpen,
  ]);

  // 切换至代理商体系时，若停留在总代专属渠道/借测页，自动平稳落回企业门户避免空白
  useEffect(() => {
    if (activeOrgMode !== 'reseller') return;
    const isDistributorOnlyPath =
      location.pathname.includes('/channelManage') ||
      location.pathname.includes('/channelOperation') ||
      location.pathname.includes('/channelAnalytics') ||
      location.pathname.includes('/loanContractsOverview');
    if (isDistributorOnlyPath) {
      navigate('/application/synergy/enterprisePortal', { replace: true });
    }
  }, [activeOrgMode, location.pathname, navigate]);

  // AppShell 挂载在登录后的路由内，登录跳转或切换账号/组织体系后立即同步待办角标、商业套餐与运行时配置
  useEffect(() => {
    refreshWorkflowBadges();
    void refreshEditionConfig();
    void refreshRuntimeConfig();
  }, [
    user?.id,
    user?.username,
    user?.personaId,
    activeOrgMode,
    refreshWorkflowBadges,
    refreshEditionConfig,
    refreshRuntimeConfig,
  ]);

  // 同步站内通知收件箱未读计数
  useEffect(() => {
    let alive = true;
    const syncUnread = () => {
      if (!user?.id) {
        setNotificationUnreadCount(0);
        return;
      }
      void listNotifications({ unreadOnly: true, limit: 1 })
        .then((res) => {
          if (alive) setNotificationUnreadCount(res.unreadCount);
        })
        .catch(() => {
          // 静默忽略网络抖动，避免干扰主界面
        });
    };
    syncUnread();
    window.addEventListener(WORKFLOW_MUTATED_EVENT, syncUnread);
    return () => {
      alive = false;
      window.removeEventListener(WORKFLOW_MUTATED_EVENT, syncUnread);
    };
  }, [user?.id, user?.username, user?.personaId]);

  const closePwdModal = () => {
    if (pwdSaving) return;
    setPwdModalOpen(false);
    setOldPwd('');
    setNewPwd('');
    setShowPwdText(false);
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
        pushToast('套餐切换未确认，请刷新核对', 'error');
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
    setAllModulesOpen(false);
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
    <div className="flex oa-dvh-screen w-full flex-col overflow-hidden bg-[#F7F9FC] text-slate-900">
      <Watermark enabled={watermarkEnabled} userName={user?.name || '演示人员'} />

      {/* 顶部一行：48px 商务蓝铂一级导航栏（手机端为极简上下文顶栏） */}
      <header className="oa-safe-top relative z-40 flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[#E2E8F0] bg-[#F3F6FA] px-2.5 md:gap-2 md:px-3.5">
        {/* 手机端 (<768px) 左侧：汉堡菜单键（唤起左侧滑出二/三级菜单抽屉）+ 当前页上下文微标 */}
        <div className="flex h-full min-w-0 flex-1 items-center gap-1.5 md:hidden">
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              setMobileSidebarOpen(true);
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-[#D8E1EE] bg-white text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-95"
            aria-label="打开模块菜单"
          >
            <Menu className="h-[18px] w-[18px]" strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              setMobileSidebarOpen(true);
            }}
            aria-label={currentPageLabel}
            className="flex min-w-0 items-center gap-1.5 rounded-lg px-1 py-1 text-left transition active:bg-white/75"
          >
            <span
              className={`hidden h-6 w-6 shrink-0 items-center justify-center rounded-[7px] min-[390px]:flex ${activeModuleAccent.solidBg} shadow-xs`}
            >
              <ActiveModuleIcon className="h-3.5 w-3.5" strokeWidth={2.1} />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1">
                <span className="truncate text-[13.5px] font-bold leading-tight text-slate-900">
                  {currentPageLabel}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
              </span>
              {currentPageLabel !== activeModule.name && (
                <span className="block truncate text-[10px] font-medium leading-tight text-slate-500">
                  {activeModule.name}
                </span>
              )}
            </span>
          </button>
        </div>

        {/* 平板与桌面端 (>=768px) 左侧：品牌标识 + Priority+ 一级导航 */}
        <div className="hidden h-full min-w-0 flex-1 items-center gap-2.5 md:flex">
          {/* 一体式矢量图文品牌标识（若客户后台自定义企业名则保留自定义文字） */}
          <Link
            to="/application/synergy/enterprisePortal"
            onClick={closeAllMenus}
            className="group flex shrink-0 items-center gap-2 rounded-lg py-1 pr-0.5 transition hover:opacity-95"
            aria-label={displayBrandName}
          >
            {runtimeSettings.companyName?.trim() ? (
              <>
                <BrandGemPlaque
                  size="xs"
                  className="transition-transform duration-200 group-hover:scale-[1.04]"
                />
                <span className="max-w-[140px] truncate text-[14px] font-bold tracking-tight text-slate-900">
                  {displayBrandName}
                </span>
              </>
            ) : (
              <BrandLogoLockup
                size="md"
                className="transition-transform duration-200 group-hover:scale-[1.02]"
              />
            )}
          </Link>

          <div className="h-4 w-px shrink-0 bg-[#D4DCE8]" />

          {/* 一级菜单横向一行（Priority+ 测宽防半字裁切；超出自动收纳进右侧「更多」面板） */}
          <div ref={navSlotRef} className="flex h-full min-w-0 flex-1 items-center gap-1">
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
                        className="absolute inset-0 rounded-[8.5px] border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F5F9FF] shadow-[0_1px_3px_rgba(15,23,42,0.07),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]"
                      />
                    )}
                    <span
                      className={`relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-[5.5px] transition-colors ${
                        isActive
                          ? 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_1.5px_4px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                          : `${modAccent.softBg} ${modAccent.softText}`
                      }`}
                    >
                      <ModIcon className="h-3 w-3" strokeWidth={isActive ? 2.2 : 1.95} />
                    </span>
                    <span className="relative z-10">{mod.name}</span>
                    {mod.badgeKey === 'todoCount' && todoCount > 0 && (
                      <span
                        className={`relative z-10 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-[5.5px] px-1 text-[10px] font-bold leading-none tabular-nums ${
                          isActive
                            ? 'bg-gradient-to-br from-[#F43F5E] to-[#BE123C] text-white shadow-[0_1.5px_4px_rgba(190,18,60,0.35)]'
                            : 'border border-[#F9B5C4] bg-gradient-to-br from-[#FFF5F7] to-[#FFE4E6] text-[#BE123C]'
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
                    className="absolute inset-0 rounded-[8.5px] border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F5F9FF] shadow-[0_1px_3px_rgba(15,23,42,0.07),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]"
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
                  className="fixed top-[52px] z-50 max-h-[calc(100dvh-68px)] w-[520px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[12px] border border-[#DCE3EE] bg-white shadow-ax-high"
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
                        {searchShortcut}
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
        <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
          {!isMobile && <OrgModeSwitcherPill />}
          <LicenseAndUpdateBanner slot="header" />
          <OfflineSyncPill />
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              setCommandOpen(true);
            }}
            className="oa-btn-ghost group h-9 w-9 !p-0 text-xs !font-medium text-slate-500 md:h-[30px] md:w-auto md:!px-2.5 2xl:w-40 2xl:justify-between"
            title={`全局搜索 (${searchShortcut})`}
            aria-label="全局搜索"
          >
            <span className="flex items-center gap-1.5">
              <Search className="h-4 w-4 text-slate-500 group-hover:text-[#2356D8] md:h-3.5 md:w-3.5 md:text-slate-400" />
              <span className="hidden text-slate-400 group-hover:text-slate-600 2xl:inline">
                搜索页面...
              </span>
            </span>
            <kbd className="oa-kbd hidden xl:inline-flex">{searchShortcut}</kbd>
          </button>

          {isFeatureEnabled('analysis.bi') && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                navigate('/screen/command');
              }}
              className="oa-btn-cockpit-dawn hidden h-[30px] px-2 text-xs md:inline-flex xl:px-2.5"
              title="打开全屏经营指挥大屏"
              aria-label="打开全屏经营指挥大屏"
            >
              <DuoCockpitIcon className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">大屏</span>
              <span className="oa-live-beacon" />
            </button>
          )}

          {isFeatureEnabled('sales.priceApproval') && (
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                navigate('/workflow-center/start-workflow');
              }}
              className="oa-btn-create hidden h-[30px] w-[30px] !p-0 text-xs md:inline-flex lg:w-auto lg:!pl-1.5 lg:!pr-2.5"
              title="发起流程"
              aria-label="发起流程"
            >
              <span className="oa-btn-orb !h-[18px] !w-[18px]">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              <span className="hidden lg:inline">发起</span>
            </button>
          )}

          {/* 全局 AI 数字助理入口（个人助理 + 行政人事/各部门智能体，支持 ⌘J） */}
          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              openAiAssistant();
            }}
            className={`oa-btn-ai h-9 w-9 !p-0 text-xs max-md:!border-[#1D4ED8] max-md:!bg-gradient-to-br max-md:!from-[#2356D8] max-md:!to-[#4338CA] max-md:!shadow-[0_2px_8px_-2px_rgba(35,86,216,0.42)] md:h-[30px] md:w-auto md:!px-2.5 ${
              aiDrawerOpen ? 'ring-2 ring-[#4F46E5]/35' : ''
            }`}
            title="打开个人与部门 AI 数字助理 (Ctrl/⌘+J)"
            aria-label="打开 AI 助理"
          >
            <DuoAiStarsIcon className="h-4 w-4 md:h-3.5 md:w-3.5" />
            <span className="hidden lg:inline">AI 助理</span>
            <span className="oa-live-beacon hidden md:inline-flex" />
          </button>

          {/* 站内通知中心 */}
          <div className="relative md:ml-0.5">
            <button
              type="button"
              onClick={() => {
                setAppMenuOpen(false);
                setUserMenuOpen(false);
                setAllModulesOpen(false);
                setBellOpen((v) => !v);
              }}
              className={`relative flex h-9 w-9 items-center justify-center rounded-[9px] border transition md:h-8 md:w-8 ${
                bellOpen
                  ? 'border-[#93B4FD] bg-white text-[#1D4ED8] shadow-[0_2px_6px_-2px_rgba(37,99,235,0.22),inset_0_1px_0_#FFFFFF]'
                  : 'border-[#D8E1EE] bg-white/90 text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#C5D2E4] hover:bg-white hover:text-slate-900 md:border-[#DCE3EE]/90 md:bg-white/75 md:text-slate-600 md:hover:border-[#C5D2E4] md:hover:bg-white md:hover:text-[#1D4ED8]'
              }`}
              title="通知中心"
              aria-label="通知中心"
            >
              <Bell className="h-[17px] w-[17px] md:h-[15px] md:w-[15px]" strokeWidth={1.9} />
              {notificationUnreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-[5px] bg-gradient-to-br from-[#F43F5E] to-[#BE123C] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[#F3F6FA] tabular-nums shadow-[0_1.5px_4px_rgba(190,18,60,0.38)]">
                  {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
                </span>
              )}
            </button>
          </div>

          {/* 用户账号 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAppMenuOpen(false);
                setBellOpen(false);
                setAllModulesOpen(false);
                setUserMenuOpen((v) => !v);
              }}
              aria-label="个人账号菜单"
              className={`flex h-9 items-center gap-1.5 rounded-[9px] border px-1.5 transition md:h-[30px] md:pl-1 md:pr-2 ${
                userMenuOpen
                  ? 'border-[#93B4FD] bg-white shadow-[0_2px_6px_-2px_rgba(37,99,235,0.20),inset_0_1px_0_#FFFFFF]'
                  : 'border-transparent hover:border-[#D5DFEE] hover:bg-white/90 hover:shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
              }`}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-[11px] font-bold text-white shadow-[0_1.5px_4px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)] md:h-[22px] md:w-[22px]">
                {user?.avatarText || '演'}
              </span>
              <span className="hidden max-w-[72px] truncate text-xs font-semibold text-slate-700 lg:inline">
                {user?.name || '演示人员'}
              </span>
              <ChevronDown
                className={`hidden h-3 w-3 text-slate-400 transition-transform lg:inline ${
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
                    className={`fixed left-3 right-3 top-[54px] z-50 max-h-[calc(100dvh-132px)] overflow-y-auto rounded-[12px] border border-[#DCE3EE] bg-white py-1.5 shadow-ax-high sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-[calc(100dvh-72px)] ${
                      API_MODE !== 'remote' ? 'sm:w-72' : 'sm:w-60'
                    }`}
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
                    {(API_MODE !== 'remote' || user?.isAdmin) && (
                      <div className="border-b border-[#EEF2F7] bg-[#FAFBFD] px-2.5 py-2">
                        {API_MODE !== 'remote' && (
                          <>
                            <div className="mb-1.5 flex items-center justify-between px-1 text-[10.5px] font-semibold text-slate-400">
                              <span className="flex items-center gap-1">
                                <UserCheck className="h-3 w-3 text-[#2356D8]" />
                                切换角色视角
                              </span>
                              <span className="text-[10px] font-medium text-[#1D46B8]">
                                {BRAND_CONFIG.demoPersonas.length} 种权限维度
                              </span>
                            </div>
                            <div className="sidebar-scroll max-h-56 space-y-2 overflow-y-auto pr-0.5">
                              {PERSONA_DIMENSION_ORDER.map((group) => {
                                const groupItems = BRAND_CONFIG.demoPersonas.filter(
                                  (item) => item.dimensionGroup === group
                                );
                                if (!groupItems.length) return null;
                                return (
                                  <div key={group}>
                                    <div className="mb-1 px-1 text-[10px] font-semibold text-slate-400">
                                      {group}
                                    </div>
                                    <div className="space-y-1">
                                      {groupItems.map((p) => {
                                        const active = user?.personaId === p.id;
                                        return (
                                          <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => handleSwitchDemoPersona(p.id)}
                                            title={p.summary}
                                            className={`flex min-h-[34px] w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition active:scale-[0.99] ${
                                              active
                                                ? 'bg-[#2356D8] text-white shadow-xs'
                                                : 'bg-white text-slate-700 ring-1 ring-[#E2E8F0] hover:text-[#2356D8] hover:ring-[#93B4FD]'
                                            }`}
                                          >
                                            <span className="min-w-0 flex-1 truncate font-medium">
                                              {p.name} · {p.role}
                                            </span>
                                            <span
                                              className={`shrink-0 rounded px-1.5 py-[1px] text-[9.5px] font-semibold ${
                                                active
                                                  ? 'bg-white/20 text-white'
                                                  : 'bg-[#F3F6FA] text-slate-500'
                                              }`}
                                            >
                                              {p.scopeTag}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}
                        <div
                          className={
                            API_MODE !== 'remote' ? 'mt-2 border-t border-[#EDF2F7] pt-2' : ''
                          }
                        >
                          <div className="mb-1.5 px-1 text-[11px] font-semibold text-slate-500">
                            <span>切换套餐</span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 sm:gap-1">
                            {EDITION_LIST.map((ed) => {
                              const active = editionConfig.editionId === ed.id;
                              const switching = editionSwitchingId === ed.id;
                              return (
                                <button
                                  key={ed.id}
                                  type="button"
                                  disabled={editionSwitchingId !== null}
                                  onClick={() => void handleQuickSwitchEdition(ed.id)}
                                  className={`inline-flex min-h-[36px] items-center justify-between gap-1 rounded-md px-2.5 py-1.5 text-left text-[11.5px] font-medium transition active:scale-[0.98] disabled:opacity-60 sm:min-h-0 sm:px-2 sm:py-1 sm:text-[11px] ${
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
                    )}
                    <div className="space-y-0.5 p-1.5 text-xs">
                      {user?.isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            navigate('/admin/organization/orguser');
                          }}
                          className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8] sm:min-h-0 sm:py-1.5"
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
                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8] sm:min-h-0 sm:py-1.5"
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
                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8] sm:min-h-0 sm:py-1.5"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                        <span>修改密码</span>
                      </button>
                      <button
                        type="button"
                        onClick={toggleWatermark}
                        className="flex min-h-[38px] w-full items-center justify-between rounded-lg px-2.5 py-2 font-medium text-slate-700 transition hover:bg-[#F3F6FA] sm:min-h-0 sm:py-1.5"
                      >
                        <span className="flex items-center gap-2">
                          <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                          <span>防泄密水印</span>
                        </span>
                        <span
                          className={`relative inline-flex h-4 w-7 items-center rounded-full p-[2px] transition-colors ${
                            watermarkEnabled
                              ? 'justify-end bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] shadow-[inset_0_1px_1px_rgba(0,0,0,0.12)]'
                              : 'justify-start bg-slate-300'
                          }`}
                        >
                          <motion.span
                            layout
                            transition={{ type: 'spring', stiffness: 580, damping: 34 }}
                            className="inline-block h-3 w-3 rounded-full bg-white shadow-sm"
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
                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-[#DC2626] transition hover:bg-rose-50 sm:min-h-0 sm:py-1.5"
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
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* 平板竖屏 (768px - 1023px)：默认 58px 紧凑图标轨，展开以浮层抽屉覆盖不挤压工作区 */}
        {!isMobile && (
          <WorkspaceSidebar
            activeModule={activeModule}
            collapsed={isTablet ? true : sidebarCollapsed}
            onToggleCollapse={() => {
              if (isTablet) {
                setTabletSidebarOverlay((v) => !v);
              } else {
                setSidebarCollapsed(!sidebarCollapsed);
              }
            }}
            todoCount={todoCount}
            unreadCount={unreadCount}
            isAdmin={Boolean(user?.isAdmin)}
            onOpenCommand={() => setCommandOpen(true)}
          />
        )}

        {/* 平板竖屏浮层展开侧边栏 */}
        <AnimatePresence>
          {isTablet && tabletSidebarOverlay && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setTabletSidebarOverlay(false)}
                className="fixed inset-0 top-12 z-40 bg-slate-900/25 backdrop-blur-[1.5px]"
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', stiffness: 450, damping: 38 }}
                className="fixed bottom-0 left-0 top-12 z-50 flex w-[232px] shadow-[14px_0_36px_rgba(15,23,42,0.16)]"
              >
                <WorkspaceSidebar
                  activeModule={activeModule}
                  collapsed={false}
                  onToggleCollapse={() => setTabletSidebarOverlay(false)}
                  onNavigate={() => setTabletSidebarOverlay(false)}
                  todoCount={todoCount}
                  unreadCount={unreadCount}
                  isAdmin={Boolean(user?.isAdmin)}
                  onOpenCommand={() => {
                    setTabletSidebarOverlay(false);
                    setCommandOpen(true);
                  }}
                />
              </motion.div>
            </>
          )}
        </AnimatePresence>

        <main className="relative min-w-0 flex-1 overflow-y-auto bg-[#F7F9FC]">
          <LicenseAndUpdateBanner slot="banner" />
          <motion.div
            key={`route-gleam-${location.pathname}`}
            aria-hidden="true"
            initial={{ scaleX: 0, opacity: 0.9 }}
            animate={{ scaleX: 1, opacity: 0 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none sticky top-0 z-30 h-[2px] w-full origin-left bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
          />
          <ErrorBoundary resetKey={`${location.pathname}:${activeOrgMode}`}>
            <Suspense fallback={<RouteFallback />}>
              <motion.div
                key={`${location.pathname}:${activeOrgMode}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="min-h-full"
              >
                <Outlet />
              </motion.div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* 手机端 (<768px) 底部固定毛玻璃 5 槽导航栏 */}
      <nav
        aria-label="底部主导航"
        className="oa-glass-tabbar oa-tabbar-safe-bottom z-30 shrink-0 border-t border-[#D8E2EF] md:hidden"
      >
        <div className="grid h-[58px] grid-cols-5 items-stretch px-1">
          {mobileTabModules.map((mod) => {
            const isActive = activeModule.id === mod.id && !allModulesOpen;
            const ModIcon = getNavIcon(mod.icon);
            const showTodoBadge = mod.badgeKey === 'todoCount' && todoCount > 0;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => {
                  closeAllMenus();
                  setMobileSidebarOpen(false);
                  navigate(mod.defaultPath);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition active:scale-95 ${
                  isActive ? 'text-[#2356D8]' : 'text-slate-500'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-[2.5px] w-7 rounded-b-full bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
                  />
                )}
                <span
                  className={`relative flex h-7 w-10 items-center justify-center rounded-xl transition-colors ${
                    isActive ? 'bg-[#EEF3FF] text-[#2356D8]' : 'text-slate-500'
                  }`}
                >
                  <ModIcon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2.2 : 1.85} />
                  {showTodoBadge && (
                    <span className="absolute -top-0.5 right-0.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-gradient-to-br from-[#F43F5E] to-[#BE123C] px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[#F8FAFD] tabular-nums">
                      {todoCount > 99 ? '99+' : todoCount}
                    </span>
                  )}
                </span>
                <span className={`text-[10.5px] leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                  {MOBILE_SHORT_LABELS[mod.id] || mod.name.slice(0, 2)}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setAppMenuOpen(false);
              setUserMenuOpen(false);
              setBellOpen(false);
              setMobileSidebarOpen(false);
              setAllModulesOpen((v) => !v);
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition active:scale-95 ${
              allModulesOpen || !isActiveInMobileTabs ? 'text-[#2356D8]' : 'text-slate-500'
            }`}
          >
            {(allModulesOpen || !isActiveInMobileTabs) && (
              <span
                aria-hidden="true"
                className="absolute top-0 h-[2.5px] w-7 rounded-b-full bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
              />
            )}
            <span
              className={`flex h-7 w-10 items-center justify-center rounded-xl transition-colors ${
                allModulesOpen || !isActiveInMobileTabs ? 'bg-[#EEF3FF] text-[#2356D8]' : 'text-slate-500'
              }`}
            >
              <LayoutGrid
                className="h-[18px] w-[18px]"
                strokeWidth={allModulesOpen || !isActiveInMobileTabs ? 2.2 : 1.85}
              />
            </span>
            <span
              className={`text-[10.5px] leading-none ${
                allModulesOpen || !isActiveInMobileTabs ? 'font-bold' : 'font-medium'
              }`}
            >
              全部
            </span>
          </button>
        </div>
      </nav>

      {/* 手机端左侧滑出二/三级菜单抽屉 */}
      <AnimatePresence>
        {isMobile && mobileSidebarOpen && (
          <div ref={sidebarHost} className="fixed inset-0 z-[74] flex md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            />
            <motion.div
              role="dialog"
              tabIndex={-1}
              aria-modal="true"
              aria-label="当前模块导航抽屉"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 430, damping: 38 }}
              className="oa-safe-top oa-safe-bottom relative z-10 flex h-full w-[min(300px,84vw)] flex-col overflow-hidden border-r border-[#D4DFEE] bg-[#F3F6FA] shadow-2xl"
            >
              <div className="flex shrink-0 items-center justify-center bg-white px-3 py-2 empty:hidden">
                <OrgModeSwitcherPill />
              </div>
              {/* 顶部快捷域切换横滑条（带右缘渐隐提示） */}
              <div className="relative shrink-0 border-b border-[#E2E8F0] bg-white/90">
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-3 py-2 pr-7">
                  {enabledModules.map((mod) => {
                    const active = mod.id === activeModule.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => navigate(mod.defaultPath)}
                        className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] transition ${
                          active
                            ? 'bg-[#2356D8] font-semibold text-white shadow-xs'
                            : 'bg-[#F3F6FA] font-medium text-slate-600 active:bg-[#E8EEF6]'
                        }`}
                      >
                        <span>{MOBILE_SHORT_LABELS[mod.id] || mod.name}</span>
                        {mod.badgeKey === 'todoCount' && todoCount > 0 && (
                          <span
                            className={`rounded-full px-1 text-[9.5px] font-bold tabular-nums ${
                              active ? 'bg-white/25 text-white' : 'bg-rose-100 text-[#BE123C]'
                            }`}
                          >
                            {todoCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/85 to-transparent"
                />
              </div>

              <WorkspaceSidebar
                activeModule={activeModule}
                collapsed={false}
                onToggleCollapse={() => setMobileSidebarOpen(false)}
                mobileMode
                onNavigate={() => setMobileSidebarOpen(false)}
                onCloseMobile={() => setMobileSidebarOpen(false)}
                todoCount={todoCount}
                unreadCount={unreadCount}
                isAdmin={Boolean(user?.isAdmin)}
                onOpenCommand={() => {
                  setMobileSidebarOpen(false);
                  setCommandOpen(true);
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 手机端「全部模块」上滑宫格抽屉 */}
      <AnimatePresence>
        {isMobile && allModulesOpen && (
          <div ref={modulesHost} className="fixed inset-0 z-50 flex items-end justify-center md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setAllModulesOpen(false)}
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            />
            <motion.div
              role="dialog"
              tabIndex={-1}
              aria-modal="true"
              aria-label="全部业务模块"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 430, damping: 38 }}
              className="oa-safe-bottom relative z-10 flex max-h-[84dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[#DCE3EE] bg-white shadow-[0_-16px_48px_rgba(15,23,42,0.16)]"
            >
              <div className="flex shrink-0 justify-center pb-1 pt-2.5" aria-hidden="true">
                <span className="h-1 w-10 rounded-full bg-slate-300/85" />
              </div>

              <div className="flex shrink-0 items-center justify-between border-b border-[#EDF2F7] px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#2356D8]" />
                  <span className="text-sm font-bold text-slate-900">全部业务模块</span>
                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] tabular-nums">
                    {enabledModules.length} 域
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAllModulesOpen(false)}
                  className="oa-close-key"
                  aria-label="关闭模块抽屉"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
                {/* 高频快捷入口 */}
                <div className="grid grid-cols-2 gap-2">
                  {isFeatureEnabled('sales.priceApproval') && (
                    <button
                      type="button"
                      onClick={() => {
                        setAllModulesOpen(false);
                        navigate('/workflow-center/start-workflow');
                      }}
                      className="oa-btn-create h-10 w-full justify-center text-xs"
                    >
                      <span className="oa-btn-orb !h-[18px] !w-[18px]">
                        <DuoPlusStarIcon className="h-3 w-3" />
                      </span>
                      <span>发起审批流程</span>
                    </button>
                  )}
                  {isFeatureEnabled('analysis.bi') && (
                    <button
                      type="button"
                      onClick={() => {
                        setAllModulesOpen(false);
                        navigate('/screen/command');
                      }}
                      className="oa-btn-cockpit-dawn h-10 w-full justify-center text-xs"
                    >
                      <DuoCockpitIcon className="h-3.5 w-3.5" />
                      <span>经营指挥大屏</span>
                    </button>
                  )}
                </div>

                {/* 全部业务域 3 列宫格 */}
                <div className="grid grid-cols-3 gap-2.5">
                  {enabledModules.map((mod) => {
                    const Icon = getNavIcon(mod.icon);
                    const modAccent = getModuleAccent(mod.id);
                    const isCurrent = activeModule.id === mod.id;
                    const showBadge = mod.badgeKey === 'todoCount' && todoCount > 0;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setAllModulesOpen(false);
                          navigate(mod.defaultPath);
                        }}
                        className={`relative flex flex-col items-center gap-2 rounded-xl border px-2 py-3 text-center transition active:scale-[0.97] ${
                          isCurrent
                            ? 'border-[#93B4FD] bg-[#EEF3FF]/75 text-[#1D46B8] shadow-xs'
                            : 'border-[#E6ECF5] bg-[#FAFBFD] text-slate-700 hover:bg-white'
                        }`}
                      >
                        <span
                          className={`relative flex h-10 w-10 items-center justify-center rounded-xl shadow-sm ${modAccent.solidBg}`}
                        >
                          <Icon className="h-5 w-5" strokeWidth={2} />
                          {showBadge && (
                            <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gradient-to-br from-[#F43F5E] to-[#BE123C] px-1 text-[9.5px] font-bold leading-none text-white ring-2 ring-white tabular-nums">
                              {todoCount > 99 ? '99+' : todoCount}
                            </span>
                          )}
                        </span>
                        <span className="truncate text-xs font-semibold">{mod.name}</span>
                      </button>
                    );
                  })}
                </div>

                {user?.isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAllModulesOpen(false);
                      navigate('/admin/organization/orguser');
                    }}
                    className="flex h-11 w-full items-center justify-between rounded-xl border border-[#DCE4F0] bg-[#F8FAFC] px-3.5 text-left transition active:bg-[#EEF3FF]"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2356D8] text-white">
                        <Settings className="h-4 w-4" />
                      </span>
                      <span className="text-xs font-semibold text-slate-800">进入系统管理后台</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 全局覆盖层 */}
      <CommandPalette />
      <NotificationInboxDrawer
        open={bellOpen}
        onClose={() => setBellOpen(false)}
        onUnreadCountChange={setNotificationUnreadCount}
      />
      <OnboardingModal open={onboardingOpen} onClose={() => setOnboardingOpen(false)} />
      <WorkflowDetailDrawer />
      <StartWorkflowDrawer />

      <Modal
        open={pwdModalOpen}
        onClose={closePwdModal}
        title="修改密码"
        icon={<KeyRound className="h-4 w-4" />}
        tone="brand"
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
          <AnimatePresence>
            {pwdError && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="rounded-[10px] border border-[#F9B5C4] bg-gradient-to-r from-[#FFF5F7] to-[#FFF9FA] px-3 py-2 text-xs font-medium text-[#BE123C]"
              >
                {pwdError}
              </motion.div>
            )}
          </AnimatePresence>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">当前密码</label>
            <div className="relative">
              <input
                type={showPwdText ? 'text' : 'password'}
                autoFocus
                value={oldPwd}
                disabled={pwdSaving}
                onChange={(e) => {
                  setOldPwd(e.target.value);
                  if (pwdError) setPwdError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    newPwdInputRef.current?.focus();
                  }
                }}
                placeholder="输入当前密码"
                className={`oa-input pr-9 ${pwdError && !oldPwd.trim() ? 'oa-input-error' : ''}`}
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPwdText((v) => !v)}
                aria-label={showPwdText ? '隐藏密码' : '显示密码'}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                {showPwdText ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-600">新密码</label>
              {newPwd.length > 0 && (
                <span
                  className={`text-[11px] font-medium tabular-nums ${
                    newPwd.trim().length >= 6 ? 'text-[#0F8A5F]' : 'text-[#D97706]'
                  }`}
                >
                  {newPwd.trim().length >= 6 ? '长度合规' : `还差 ${6 - newPwd.trim().length} 位`}
                </span>
              )}
            </div>
            <input
              ref={newPwdInputRef}
              type={showPwdText ? 'text' : 'password'}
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
              className={`oa-input ${
                pwdError && (newPwd.trim().length < 6 || oldPwd === newPwd) ? 'oa-input-error' : ''
              }`}
            />
          </div>
        </div>
      </Modal>

      <AiAssistantDrawer />
    </div>
  );
};
