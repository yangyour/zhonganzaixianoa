import React, { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Bot,
  Cable,
  ChevronDown,
  Compass,
  FolderTree,
  KeyRound,
  LogOut,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { useOAStore } from '@/store/OAStoreContext';
import { CommandPalette } from '@/components/common/CommandPalette';
import { ErrorBoundary, RouteFallback } from '@/components/common/ErrorBoundary';
import { ToastViewport } from '@/components/common/ToastViewport';
import { Watermark } from '@/components/common/Watermark';

const ADMIN_TOP_NAV = [
  { id: 'org', label: '组织岗位', match: '/admin/organization', path: '/admin/organization/orguser', icon: Users },
  { id: 'menu', label: '菜单管理', match: '/admin/system/menu-manage', path: '/admin/system/menu-manage', icon: FolderTree },
  { id: 'auth', label: '权限套餐', match: '/admin/system/portal-auth', path: '/admin/system/portal-auth', icon: KeyRound },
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
      pathname.startsWith('/admin/system/apiConfiguration')
    );
  }
  if (item.id === 'system') {
    return (
      pathname.startsWith('/admin/system') &&
      !pathname.startsWith('/admin/system/menu-manage') &&
      !pathname.startsWith('/admin/system/portal-auth') &&
      !pathname.startsWith('/admin/system/dataDictionary') &&
      !pathname.startsWith('/admin/system/sales-methodology') &&
      !pathname.startsWith('/admin/system/ai-agents') &&
      !pathname.startsWith('/admin/system/integration-setting') &&
      !pathname.startsWith('/admin/system/apiConfiguration')
    );
  }
  return pathname.startsWith(item.match);
}

export const AdminShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout, watermarkEnabled, setCommandOpen } = useOAStore();
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  useEffect(() => {
    const active = ADMIN_TOP_NAV.find((n) => isAdminTopNavActive(n, location.pathname));
    document.title = `${active?.label || '管理后台'} · ${BRAND_CONFIG.shortName}`;
  }, [location.pathname]);

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#F7F9FC] text-slate-900">
      <Watermark enabled={watermarkEnabled} userName={user?.name || '演示人员'} />

      <header className="relative z-40 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F3F6FA] px-3.5">
        <div className="flex h-full min-w-0 flex-1 items-center gap-2">
          <Link to="/admin/organization/orguser" className="group flex shrink-0 items-center gap-1.5 transition hover:opacity-95">
            <div className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#2356D8] text-white shadow-[0_2px_6px_rgba(35,86,216,0.26)]">
              <ShieldCheck className="h-4 w-4" strokeWidth={2} />
            </div>
            <span className="text-[13.5px] font-bold tracking-tight text-slate-900">
              {BRAND_CONFIG.shortName}
            </span>
            <span className="hidden rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] xl:inline">
              管理后台
            </span>
          </Link>

          <div className="hidden h-4 w-px shrink-0 bg-[#D4DCE8] sm:block" />

          <nav aria-label="后台导航" className="no-scrollbar flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
            {ADMIN_TOP_NAV.map((item) => {
              const active = isAdminTopNavActive(item, location.pathname);
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`group relative flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] transition-colors duration-150 ${
                    active
                      ? 'font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-600 hover:bg-white/80 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="admin-top-nav-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-[#C7D8FE]"
                    />
                  )}
                  <Icon
                    className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-colors ${
                      active ? 'text-[#2356D8]' : 'text-slate-400 group-hover:text-[#2356D8]'
                    }`}
                    strokeWidth={active ? 2.15 : 1.85}
                  />
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            title="快速搜索 (⌘K)"
            className="group flex h-8 items-center gap-1 rounded-full border border-[#D8E0EB] bg-white px-2 text-xs text-slate-500 transition hover:border-[#2356D8]/45 hover:text-slate-800"
          >
            <Search className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#2356D8]" />
            <span className="hidden xl:inline">搜索</span>
            <kbd className="rounded bg-[#F1F5F9] px-1 py-0.5 text-[10px] font-medium text-slate-500">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>工作台</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/admin/system/log')}
            title="系统日志"
            className="relative flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
          >
            <Bell className="h-4 w-4" strokeWidth={1.9} />
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#DC2626] ring-2 ring-[#F3F6FA]" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              className={`flex h-8 items-center gap-1.5 rounded-full pl-1 pr-2 transition ${
                userMenuOpen ? 'bg-white shadow-sm ring-1 ring-[#C7D8FE]' : 'hover:bg-white/80'
              }`}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2356D8] text-[11px] font-semibold text-white">
                {user?.avatarText || '演'}
              </span>
              <span className="hidden text-xs font-semibold text-slate-700 sm:inline">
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
                    className="absolute right-0 top-full z-50 mt-2 w-48 overflow-hidden rounded-[12px] border border-[#DCE3EE] bg-white py-1.5 shadow-ax-high"
                  >
                    <div className="border-b border-[#EEF2F7] px-3.5 py-2">
                      <div className="text-xs font-semibold text-slate-900">{user?.name || '演示人员'}</div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                        {user?.phone || '13800138000'}
                      </div>
                    </div>
                    <div className="p-1 text-xs space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          navigate('/application/synergy/enterprisePortal');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                      >
                        <ArrowLeft className="h-3.5 w-3.5 text-slate-400" />
                        <span>返回工作台</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          logout();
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

      <motion.main
        key={location.pathname}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14, ease: [0.24, 1, 0.4, 1] }}
        className="flex min-h-0 flex-1 overflow-hidden bg-[#F7F9FC]"
      >
        <ErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </motion.main>

      <CommandPalette />
      <ToastViewport />
    </div>
  );
};
