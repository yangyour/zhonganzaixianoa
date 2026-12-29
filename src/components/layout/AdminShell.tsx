import { registerOverlay } from '@/utils/overlayStack';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Bot,
  Cable,
  Check,
  ChevronDown,
  Compass,
  FolderTree,
  GitBranch,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { BRAND_CONFIG, PERSONA_DIMENSION_ORDER } from '@/config/brand';
import { getLeafChipStyle, getNavIcon } from '@/config/navIcons';
import { useViewport } from '@/hooks/useViewport';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { BrandCrestSvg, BrandLogoLockup } from '@/components/common/BrandCrest';
import { CommandPalette } from '@/components/common/CommandPalette';
import { ErrorBoundary, RouteFallback } from '@/components/common/ErrorBoundary';
import { Watermark } from '@/components/common/Watermark';
import { DuoCockpitIcon } from '@/components/common/ArtisanIcons';
import { LicenseAndUpdateBanner } from '@/components/layout/LicenseAndUpdateBanner';
import { AdminLayoutProvider, useAdminLayout } from '@/components/layout/adminLayoutContext';

const ADMIN_TOP_NAV = [
  { id: 'org', label: '组织岗位', match: '/admin/organization', path: '/admin/organization/orguser', icon: Users },
  { id: 'menu', label: '菜单管理', match: '/admin/system/menu-manage', path: '/admin/system/menu-manage', icon: FolderTree },
  { id: 'auth', label: '权限套餐', match: '/admin/system/portal-auth', path: '/admin/system/portal-auth', icon: KeyRound },
  { id: 'business-rules', label: '业务规则', match: '/admin/system/business-rules', path: '/admin/system/business-rules', icon: ShieldCheck },
  { id: 'workflow-studio', label: '流程配置', match: '/admin/system/workflow-studio', path: '/admin/system/workflow-studio', icon: GitBranch },
  { id: 'dict', label: '数据字典', match: '/admin/system/dataDictionary', path: '/admin/system/dataDictionary', icon: BookOpen },
  { id: 'methodology', label: '方法论', match: '/admin/system/sales-methodology', path: '/admin/system/sales-methodology', icon: Compass },
  { id: 'ai-agents', label: 'AI 智能体', match: '/admin/system/ai-agents', path: '/admin/system/ai-agents', icon: Bot },
  { id: 'connect', label: '通知接口', match: '/admin/system/integration-setting', path: '/admin/system/integration-setting', icon: Cable },
  { id: 'system', label: '系统审计', match: '/admin/system/common-setting', path: '/admin/system/common-setting', icon: SlidersHorizontal },
];

function isAdminTopNavActive(item: (typeof ADMIN_TOP_NAV)[number], pathname: string): boolean {
  if (item.id === 'connect') {
    return (
      pathname.startsWith('/admin/system/integration-setting') ||
      pathname.startsWith('/admin/system/apiConfiguration') ||
      pathname.startsWith('/admin/system/erp-monitor')
    );
  }
  if (item.id === 'system') {
    return (
      pathname.startsWith('/admin/system') &&
      !pathname.startsWith('/admin/system/menu-manage') &&
      !pathname.startsWith('/admin/system/portal-auth') &&
      !pathname.startsWith('/admin/system/business-rules') &&
      !pathname.startsWith('/admin/system/workflow-studio') &&
      !pathname.startsWith('/admin/system/dataDictionary') &&
      !pathname.startsWith('/admin/system/sales-methodology') &&
      !pathname.startsWith('/admin/system/ai-agents') &&
      !pathname.startsWith('/admin/system/integration-setting') &&
      !pathname.startsWith('/admin/system/apiConfiguration') &&
      !pathname.startsWith('/admin/system/erp-monitor')
    );
  }
  return pathname.startsWith(item.match);
}

const AdminShellInner: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout, switchPersona, watermarkEnabled, setCommandOpen } = useOAStore();
  const { isMobile } = useViewport();
  const adminLayout = useAdminLayout();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moreMenuLeft, setMoreMenuLeft] = useState<number>(360);
  const searchShortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  const navSlotRef = useRef<HTMLDivElement | null>(null);
  const [navSlotWidth, setNavSlotWidth] = useState<number>(860);

  const activeTopNav = ADMIN_TOP_NAV.find((n) => isAdminTopNavActive(n, location.pathname)) || ADMIN_TOP_NAV[0];
  const registeredSidebar = adminLayout?.sidebar || null;
  const mobileDrawerOpen = Boolean(adminLayout?.mobileDrawerOpen);
  const setMobileDrawerOpen = (open: boolean) => adminLayout?.setMobileDrawerOpen(open);

  const sidebarHost = useRef<HTMLDivElement>(null);
  const closeSidebar = adminLayout?.setMobileDrawerOpen;
  useEffect(() => {
    if (isMobile && mobileDrawerOpen && sidebarHost.current) {
      return registerOverlay('admin-sidebar', sidebarHost.current, () => closeSidebar?.(false));
    }
  }, [isMobile, mobileDrawerOpen, closeSidebar]);

  const activeSubLabel = registeredSidebar?.items.find((it) => it.id === registeredSidebar.activeId)?.label;

  // Priority+ 顶栏测宽：标准桌面 8 项直达；平板竖/横屏自动收纳溢出项至固定「更多」菜单，杜绝半字裁切
  useEffect(() => {
    const el = navSlotRef.current;
    if (!el) return;
    const measure = () => setNavSlotWidth(el.clientWidth || 860);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visibleTopNav = useMemo(() => {
    const itemWidth = 84;
    const neededAll = ADMIN_TOP_NAV.length * itemWidth + 12;
    if (navSlotWidth >= neededAll) return ADMIN_TOP_NAV;
    const moreReserve = 104;
    const avail = Math.max(0, navSlotWidth - moreReserve);
    const maxFit = Math.max(2, Math.floor(avail / itemWidth));
    return ADMIN_TOP_NAV.slice(0, Math.min(ADMIN_TOP_NAV.length, maxFit));
  }, [navSlotWidth]);

  const overflowTopNav = useMemo(
    () => ADMIN_TOP_NAV.filter((item) => !visibleTopNav.some((v) => v.id === item.id)),
    [visibleTopNav]
  );
  const showOverflowTrigger = overflowTopNav.length > 0;
  const isActiveInOverflow = overflowTopNav.some((item) => item.id === activeTopNav.id);
  const ActiveTopIcon = activeTopNav.icon;

  const toggleMoreMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    setUserMenuOpen(false);
    const rect = e.currentTarget.getBoundingClientRect();
    const panelWidth = Math.min(340, window.innerWidth - 24);
    const preferredLeft = rect.right - panelWidth;
    setMoreMenuLeft(Math.max(12, Math.min(preferredLeft, window.innerWidth - panelWidth - 12)));
    setMoreMenuOpen((v) => !v);
  };

  useEffect(() => {
    document.title = `${activeTopNav?.label || '管理后台'} · ${BRAND_CONFIG.shortName}`;
  }, [activeTopNav?.label]);

  useEffect(() => {
    setMobileDrawerOpen(false);
    setUserMenuOpen(false);
    setMoreMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isMobile && mobileDrawerOpen) {
      setMobileDrawerOpen(false);
    }
  }, [isMobile, mobileDrawerOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (moreMenuOpen) setMoreMenuOpen(false);
      if (userMenuOpen) setUserMenuOpen(false);
      if (mobileDrawerOpen) setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen, moreMenuOpen, userMenuOpen]);

  return (
    <div className="flex oa-dvh-screen w-full flex-col overflow-hidden bg-[#F7F9FC] text-slate-900">
      <Watermark enabled={watermarkEnabled} userName={user?.name || '演示人员'} />

      <header className="oa-safe-top relative z-40 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F3F6FA] px-2.5 md:px-3.5">
        {/* 手机端 (<768px)：极简上下文顶栏（抽屉键 + 当前域/子页 + 快捷工具） */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 md:hidden">
          <button
            type="button"
            onClick={() => {
              setUserMenuOpen(false);
              setMobileDrawerOpen(true);
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-[#D8E1EE] bg-white text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] active:scale-95"
            aria-label="打开管理后台导航"
          >
            <Menu className="h-[18px] w-[18px]" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition active:bg-white/80"
          >
            <BrandCrestSvg className="h-6 w-6 shrink-0 drop-shadow-[0_2px_4px_rgba(30,64,175,0.24)]" />
            <span className="min-w-0">
              <span className="flex items-center gap-1">
                <span className="truncate text-[13px] font-bold leading-tight text-slate-900">
                  {activeSubLabel || activeTopNav.label}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
              </span>
              <span className="block truncate text-[10px] font-medium leading-tight text-slate-500">
                管理后台 · {activeTopNav.label}
              </span>
            </span>
          </button>
        </div>

        {/* 平板与桌面端 (>=768px)：经典后台横排一级导航 */}
        <div className="hidden h-full min-w-0 flex-1 items-center gap-1.5 overflow-hidden md:flex lg:gap-2">
          <Link
            to="/admin/organization/orguser"
            className="group flex shrink-0 items-center gap-2 transition hover:opacity-95"
            aria-label={`${BRAND_CONFIG.shortName} 管理后台`}
          >
            <BrandLogoLockup
              size="md"
              className="transition-transform duration-200 group-hover:scale-[1.02]"
            />
            <span className="hidden rounded-[6px] border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#E1ECFF] px-2 py-0.5 text-[10px] font-semibold text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF] 2xl:inline">
              管理后台
            </span>
          </Link>

          <div className="h-4 w-px shrink-0 bg-[#D4DCE8]" />

          <div ref={navSlotRef} className="flex h-full min-w-0 flex-1 items-center gap-1">
            <nav aria-label="后台导航" className="flex h-full items-center gap-0.5 overflow-hidden">
              {visibleTopNav.map((item) => {
                const active = isAdminTopNavActive(item, location.pathname);
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      navigate(item.path);
                    }}
                    className={`group relative flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[12px] transition-colors duration-150 xl:px-2 ${
                      active
                        ? 'font-semibold text-[#1D46B8]'
                        : 'font-medium text-slate-700 hover:bg-white/85 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="admin-top-nav-pill"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 rounded-[8.5px] border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F5F9FF] shadow-[0_1px_3px_rgba(15,23,42,0.07),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-colors ${
                        active ? 'text-[#2356D8]' : 'text-slate-500 group-hover:text-[#2356D8]'
                      }`}
                      strokeWidth={active ? 2.15 : 1.75}
                    />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {showOverflowTrigger && (
              <button
                type="button"
                onClick={toggleMoreMenu}
                className={`group relative flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] transition-colors duration-150 ${
                  isActiveInOverflow
                    ? 'font-semibold text-[#1D46B8]'
                    : moreMenuOpen
                    ? 'bg-white font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                    : 'font-medium text-slate-600 hover:bg-white/85 hover:text-slate-900'
                }`}
              >
                {isActiveInOverflow && (
                  <motion.span
                    layoutId="admin-top-nav-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                    className="absolute inset-0 rounded-[8.5px] border border-[#B8D0FE] bg-gradient-to-b from-white to-[#F5F9FF] shadow-[0_1px_3px_rgba(15,23,42,0.07),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(37,99,235,0.12)]"
                  />
                )}
                {isActiveInOverflow ? (
                  <ActiveTopIcon className="relative z-10 h-3.5 w-3.5 shrink-0 text-[#2356D8]" strokeWidth={2.15} />
                ) : (
                  <LayoutGrid className="relative z-10 h-3.5 w-3.5 shrink-0 text-slate-500" strokeWidth={1.85} />
                )}
                <span className="relative z-10">
                  {isActiveInOverflow ? activeTopNav.label : `更多 (${overflowTopNav.length})`}
                </span>
                <ChevronDown
                  className={`relative z-10 h-3 w-3 shrink-0 transition-transform duration-150 ${
                    moreMenuOpen ? 'rotate-180 text-[#2356D8]' : 'text-slate-400'
                  }`}
                />
              </button>
            )}

            <AnimatePresence>
              {moreMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMoreMenuOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    style={{ left: moreMenuLeft }}
                    className="fixed top-[52px] z-50 w-[340px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[12px] border border-[#DCE3EE] bg-white p-2.5 shadow-ax-high"
                  >
                    <div className="mb-2 flex items-center justify-between px-1.5 text-[11px] font-semibold text-slate-400">
                      <span>更多管理模块</span>
                      <span className="tabular-nums">{overflowTopNav.length} 项</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {overflowTopNav.map((item) => {
                        const active = isAdminTopNavActive(item, location.pathname);
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              navigate(item.path);
                            }}
                            className={`flex items-center justify-between gap-2 rounded-[9px] px-2.5 py-2 text-left text-xs transition ${
                              active
                                ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                : 'font-medium text-slate-700 hover:bg-[#F3F6FA]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Icon
                                className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2356D8]' : 'text-slate-500'}`}
                              />
                              <span className="truncate">{item.label}</span>
                            </span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
          <LicenseAndUpdateBanner slot="header" />
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            title={`快速搜索 (${searchShortcut})`}
            aria-label="快速搜索"
            className="oa-btn-ghost group h-9 w-9 !p-0 text-xs !font-medium text-slate-500 md:h-8 md:w-auto md:!px-2.5"
          >
            <Search className="h-4 w-4 text-slate-500 group-hover:text-[#2356D8] md:h-3.5 md:w-3.5 md:text-slate-400" />
            <span className="hidden xl:inline">搜索</span>
            <kbd className="oa-kbd hidden lg:inline-flex">{searchShortcut}</kbd>
          </button>

          <button
            type="button"
            onClick={() => navigate('/screen/command')}
            className="oa-btn-cockpit-dark hidden h-8 px-2.5 text-xs md:inline-flex"
            title="打开全屏深空经营指挥大屏"
          >
            <DuoCockpitIcon dark className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">指挥大屏</span>
            <span className="oa-live-beacon" />
          </button>

          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-ghost h-9 px-2.5 text-xs md:h-8"
            title="返回工作台"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>工作台</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/admin/system/log')}
            title="审计日志"
            aria-label="审计日志"
            className="relative hidden h-8 w-8 items-center justify-center rounded-[9px] border border-transparent text-slate-500 transition hover:border-[#D5DFEE] hover:bg-white hover:text-[#1D4ED8] hover:shadow-[0_1px_2px_rgba(15,23,42,0.06)] active:scale-[0.97] md:flex"
          >
            <Bell className="h-4 w-4" strokeWidth={1.9} />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              aria-label="个人账号菜单"
              className={`flex h-9 items-center gap-1.5 rounded-[9px] border px-1.5 transition md:h-8 md:pl-1 md:pr-2 ${
                userMenuOpen
                  ? 'border-[#93B4FD] bg-white shadow-[0_2px_6px_-2px_rgba(37,99,235,0.20),inset_0_1px_0_#FFFFFF]'
                  : 'border-transparent hover:border-[#D5DFEE] hover:bg-white/90 hover:shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
              }`}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-[11px] font-bold text-white shadow-[0_1.5px_4px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)] md:h-[22px] md:w-[22px]">
                {user?.avatarText || '演'}
              </span>
              <span className="hidden text-xs font-semibold text-slate-700 lg:inline">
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
                    className={`fixed left-3 right-3 top-[54px] z-50 max-h-[calc(100dvh-120px)] overflow-y-auto rounded-[12px] border border-[#DCE3EE] bg-white py-1.5 shadow-ax-high sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 ${
                      API_MODE !== 'remote' ? 'sm:w-72' : 'sm:w-48'
                    }`}
                  >
                    <div className="border-b border-[#EEF2F7] px-3.5 py-2">
                      <div className="text-xs font-semibold text-slate-900">{user?.name || '演示人员'}</div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                        {user?.phone || '13800138000'}
                      </div>
                    </div>
                    {API_MODE !== 'remote' && (
                      <div className="border-b border-[#EEF2F7] bg-[#FAFBFD] px-2.5 py-2">
                        <div className="mb-1.5 flex items-center justify-between px-1 text-[10.5px] font-semibold text-slate-400">
                          <span className="flex items-center gap-1">
                            <UserCheck className="h-3 w-3 text-[#2356D8]" />
                            切换角色视角
                          </span>
                          <span className="text-[10px] font-medium text-[#1D46B8]">
                            {BRAND_CONFIG.demoPersonas.length} 种权限维度
                          </span>
                        </div>
                        <div className="sidebar-scroll max-h-52 space-y-2 overflow-y-auto pr-0.5">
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
                                        onClick={() => {
                                          switchPersona(p.id);
                                          setUserMenuOpen(false);
                                          if (!p.isAdmin) {
                                            navigate('/application/synergy/enterprisePortal', {
                                              replace: true,
                                            });
                                          }
                                        }}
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
                      </div>
                    )}
                    <div className="space-y-0.5 p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          navigate('/application/synergy/enterprisePortal');
                        }}
                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8] sm:min-h-0"
                      >
                        <ArrowLeft className="h-3.5 w-3.5 text-slate-400" />
                        <span>返回工作台</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setUserMenuOpen(false);
                          await logout();
                          navigate('/login');
                        }}
                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-[#DC2626] transition hover:bg-rose-50 sm:min-h-0"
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

      {/* 手机端管理后台滑出抽屉（同时包含当前模块子菜单 + 全 9 个管理域切换） */}
      <AnimatePresence>
        {isMobile && mobileDrawerOpen && (
          <div ref={sidebarHost} className="fixed inset-0 z-50 flex md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            />
            <motion.aside
              role="dialog"
              tabIndex={-1}
              aria-modal="true"
              aria-label="管理后台菜单"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 430, damping: 38 }}
              className="oa-safe-top oa-safe-bottom relative z-10 flex h-full w-[min(300px,84vw)] flex-col border-r border-[#D4DFEE] bg-[#F3F6FA] shadow-2xl"
            >
              <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E2E8F0] bg-white/85 px-3.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#2356D8] text-white shadow-xs">
                    <ShieldCheck className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <span className="text-[13.5px] font-bold text-slate-900">系统管理后台</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="oa-close-key"
                  aria-label="关闭导航抽屉"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="sidebar-scroll flex-1 space-y-4 overflow-y-auto px-3 py-3">
                {registeredSidebar && registeredSidebar.items.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-semibold text-slate-400">
                      <span>当前模块 · {registeredSidebar.title}</span>
                      {registeredSidebar.headerAction}
                    </div>
                    <div className="space-y-1">
                      {registeredSidebar.items.map((item) => {
                        const active = item.id === registeredSidebar.activeId;
                        const ItemIcon = getNavIcon(item.icon);
                        const chipCls = getLeafChipStyle(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              registeredSidebar.onSelect(item.id);
                              setMobileDrawerOpen(false);
                            }}
                            className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-[9px] px-2.5 text-left text-[13px] transition ${
                              active
                                ? 'border border-[#B8D0FE] bg-white font-semibold text-[#1D46B8] shadow-xs'
                                : 'font-medium text-slate-700 hover:bg-white/80'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] ${
                                  active ? 'bg-[#2356D8] text-white' : chipCls
                                }`}
                              >
                                <ItemIcon className="h-3.5 w-3.5" />
                              </span>
                              <span className="truncate">{item.label}</span>
                            </span>
                            {item.count !== undefined && (
                              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                                {item.count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 px-1 text-[11px] font-semibold text-slate-400">全部管理域</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ADMIN_TOP_NAV.map((item) => {
                      const active = isAdminTopNavActive(item, location.pathname);
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            navigate(item.path);
                            setMobileDrawerOpen(false);
                          }}
                          className={`flex min-h-[42px] items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-xs transition ${
                            active
                              ? 'border border-[#B8D0FE] bg-white font-semibold text-[#1D46B8] shadow-xs'
                              : 'border border-transparent bg-white/65 font-medium text-slate-700 active:bg-white'
                          }`}
                        >
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2356D8]' : 'text-slate-500'}`}
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 border-t border-[#E2E8F0] bg-white/80 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    navigate('/screen/command');
                  }}
                  className="oa-btn-cockpit-dark h-9 flex-1 text-xs"
                >
                  <DuoCockpitIcon dark className="h-3.5 w-3.5" />
                  <span>指挥大屏</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    navigate('/application/synergy/enterprisePortal');
                  }}
                  className="oa-btn-ghost h-9 flex-1 text-xs"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>返回工作台</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F7F9FC]">
        <LicenseAndUpdateBanner slot="banner" />
        <motion.div
          key={`admin-gleam-${location.pathname}`}
          aria-hidden="true"
          initial={{ scaleX: 0, opacity: 0.9 }}
          animate={{ scaleX: 1, opacity: 0 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none absolute inset-x-0 top-0 z-30 h-[2px] origin-left bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
        />
        <motion.main
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="flex min-h-0 flex-1 overflow-hidden bg-[#F7F9FC]"
        >
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </motion.main>
      </div>

      <CommandPalette />
    </div>
  );
};

export const AdminShell: React.FC = () => (
  <AdminLayoutProvider>
    <AdminShellInner />
  </AdminLayoutProvider>
);
