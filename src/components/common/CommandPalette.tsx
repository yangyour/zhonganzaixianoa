import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  CornerDownLeft,
  FolderKanban,
  GitPullRequestArrow,
  LayoutGrid,
  Search,
  Settings,
} from 'lucide-react';
import { getAllFlatRoutes } from '@/config/navigation';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';

const ADMIN_ROUTES = [
  { key: 'adm-orguser', label: '部门与成员', path: '/admin/organization/orguser', appName: '管理后台' },
  { key: 'adm-orgrole', label: '组织角色', path: '/admin/organization/orgrole', appName: '管理后台' },
  { key: 'adm-dict', label: '数据字典', path: '/admin/system/dataDictionary', appName: '管理后台' },
  { key: 'adm-int', label: '通知与存储', path: '/admin/system/integration-setting', appName: '管理后台' },
  { key: 'adm-api', label: '开放接口', path: '/admin/system/apiConfiguration', appName: '管理后台' },
  { key: 'adm-sys', label: '常规设置', path: '/admin/system/common-setting', appName: '管理后台' },
  { key: 'adm-mgr', label: '管理员设置', path: '/admin/system/manager-setting', appName: '管理后台' },
  { key: 'adm-log', label: '审计日志', path: '/admin/system/log', appName: '管理后台' },
  { key: 'adm-lic', label: '系统信息', path: '/admin/system/license', appName: '管理后台' },
];

interface PaletteActionItem {
  id: string;
  section: '页面' | '发起流程' | '客户' | '项目' | '管理后台';
  title: string;
  subtitle?: string;
  rightText?: string;
  icon: 'page' | 'workflow' | 'customer' | 'project' | 'admin';
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    user,
    commandOpen,
    setCommandOpen,
    visibleCustomers,
    visibleProjects,
    editionConfig,
    isFeatureEnabled,
    getCurrentDisabledMenus,
    openStartWorkflow,
  } = useOAStore();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  const disabledMenus = useMemo(() => getCurrentDisabledMenus(), [getCurrentDisabledMenus]);
  const allRoutes = useMemo(
    () => getAllFlatRoutes(editionConfig.features, Boolean(user?.isAdmin), disabledMenus),
    [editionConfig.features, user?.isAdmin, disabledMenus]
  );

  const activeTemplates = useMemo(
    () =>
      WORKFLOW_TEMPLATES.filter(
        (t) => !t.hidden && (!t.featureKey || isFeatureEnabled(t.featureKey))
      ),
    [isFeatureEnabled]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      } else if (e.key === 'Escape' && commandOpen) {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, setCommandOpen]);

  useEffect(() => {
    if (!commandOpen) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [commandOpen]);

  const q = query.trim().toLowerCase();

  const items: PaletteActionItem[] = useMemo(() => {
    const list: PaletteActionItem[] = [];

    const matchedRoutes = !q
      ? allRoutes.slice(0, 6)
      : allRoutes
          .filter(
            (r) =>
              r.label.toLowerCase().includes(q) ||
              r.appName.toLowerCase().includes(q) ||
              (r.groupLabel && r.groupLabel.toLowerCase().includes(q))
          )
          .slice(0, 6);

    matchedRoutes.forEach((route) => {
      list.push({
        id: `route-${route.path}`,
        section: '页面',
        title: route.label,
        subtitle: route.appName,
        icon: 'page',
        onSelect: () => {
          navigate(route.path);
          setCommandOpen(false);
        },
      });
    });

    const matchedTemplates = !q
      ? activeTemplates.filter((t) => t.frequent).slice(0, 4)
      : activeTemplates.filter(
          (t) => t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)
        ).slice(0, 4);

    matchedTemplates.forEach((tpl) => {
      list.push({
        id: `tpl-${tpl.id}`,
        section: '发起流程',
        title: tpl.name,
        subtitle: tpl.category,
        rightText: '发起',
        icon: 'workflow',
        onSelect: () => {
          setCommandOpen(false);
          openStartWorkflow(tpl);
        },
      });
    });

    if (q) {
      visibleCustomers
        .filter((c) => c.name.toLowerCase().includes(q) || c.salesOwner.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((c) => {
          list.push({
            id: `cus-${c.id}`,
            section: '客户',
            title: c.name,
            subtitle: c.tier,
            rightText: c.salesOwner,
            icon: 'customer',
            onSelect: () => {
              const target = isFeatureEnabled('basics.customerOp')
                ? `/application/basics/CustomerOperationManage?q=${encodeURIComponent(c.name)}`
                : `/application/basics/application-list/lx_client_info?q=${encodeURIComponent(c.name)}`;
              navigate(target);
              setCommandOpen(false);
            },
          });
        });

      visibleProjects
        .filter((p) => p.name.toLowerCase().includes(q) || p.customerName.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((p) => {
          list.push({
            id: `prj-${p.id}`,
            section: '项目',
            title: p.name,
            subtitle: p.winStatus,
            rightText: `¥${(p.expectedAmount / 10000).toFixed(1)}万`,
            icon: 'project',
            onSelect: () => {
              navigate(`/application/sales/projectManage?q=${encodeURIComponent(p.name)}`);
              setCommandOpen(false);
            },
          });
        });
    }

    if (user?.isAdmin) {
      const matchedAdmin = !q
        ? ADMIN_ROUTES.slice(0, 2)
        : ADMIN_ROUTES.filter(
            (a) => a.label.toLowerCase().includes(q) || a.appName.toLowerCase().includes(q)
          ).slice(0, 4);

      matchedAdmin.forEach((adm) => {
        list.push({
          id: adm.key,
          section: '管理后台',
          title: adm.label,
          subtitle: adm.appName,
          icon: 'admin',
          onSelect: () => {
            navigate(adm.path);
            setCommandOpen(false);
          },
        });
      });
    }

    return list;
  }, [
    activeTemplates,
    allRoutes,
    isFeatureEnabled,
    navigate,
    openStartWorkflow,
    q,
    setCommandOpen,
    user?.isAdmin,
    visibleCustomers,
    visibleProjects,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [q]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[activeIndex]?.onSelect();
    }
  };

  const sections = useMemo(() => {
    const map: { name: PaletteActionItem['section']; entries: { item: PaletteActionItem; idx: number }[] }[] = [];
    items.forEach((item, idx) => {
      let group = map.find((g) => g.name === item.section);
      if (!group) {
        group = { name: item.section, entries: [] };
        map.push(group);
      }
      group.entries.push({ item, idx });
    });
    return map;
  }, [items]);

  const renderIcon = (kind: PaletteActionItem['icon'], active: boolean) => {
    switch (kind) {
      case 'workflow':
        return (
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${active ? 'bg-[#2356D8] text-white' : 'bg-[#EEF3FF] text-[#2356D8]'}`}>
            <GitPullRequestArrow className="h-3.5 w-3.5" />
          </span>
        );
      case 'customer':
        return (
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${active ? 'bg-[#0F8A5F] text-white' : 'bg-emerald-50 text-[#0F8A5F]'}`}>
            <Building2 className="h-3.5 w-3.5" />
          </span>
        );
      case 'project':
        return (
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${active ? 'bg-[#D97706] text-white' : 'bg-amber-50 text-[#B45309]'}`}>
            <FolderKanban className="h-3.5 w-3.5" />
          </span>
        );
      case 'admin':
        return (
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${active ? 'bg-[#4338CA] text-white' : 'bg-indigo-50 text-[#3730A3]'}`}>
            <Settings className="h-3.5 w-3.5" />
          </span>
        );
      default:
        return (
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${active ? 'bg-[#2356D8] text-white' : 'bg-slate-100 text-slate-600'}`}>
            <LayoutGrid className="h-3.5 w-3.5" />
          </span>
        );
    }
  };

  return createPortal(
    <AnimatePresence>
      {commandOpen && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={() => setCommandOpen(false)}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.16, ease: [0.24, 1, 0.4, 1] }}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-[#DCE3EE] bg-white shadow-ax-high"
          >
            <div className="flex items-center gap-3 border-b border-[#E8EDF5] bg-[#F8FAFC] px-4 py-3.5">
              <Search className="h-4 w-4 shrink-0 text-[#2356D8]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="前往页面、发起流程，或搜索客户与项目..."
                className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
              <kbd className="rounded-full border border-[#D8E0EB] bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500">
                ESC
              </kbd>
            </div>

            <div ref={listRef} className="max-h-[54vh] space-y-2.5 overflow-y-auto p-2">
              {sections.map((sec) => (
                <div key={sec.name}>
                  <div className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400">{sec.name}</div>
                  <div className="space-y-0.5">
                    {sec.entries.map(({ item, idx }) => {
                      const active = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-idx={idx}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between rounded-[9px] px-2.5 py-2 text-left text-[13px] transition ${
                            active
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                              : 'text-slate-600 hover:bg-[#F3F6FA]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {renderIcon(item.icon, active)}
                            <span className={`truncate font-medium ${active ? 'text-[#1D46B8]' : 'text-slate-900'}`}>
                              {item.title}
                            </span>
                            {item.subtitle && (
                              <span className="truncate text-xs text-slate-400">{item.subtitle}</span>
                            )}
                          </div>
                          {item.rightText ? (
                            <span
                              className={`ml-3 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                                item.icon === 'workflow'
                                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                  : 'text-slate-500'
                              }`}
                            >
                              {item.rightText}
                            </span>
                          ) : (
                            <ArrowRight
                              className={`h-3.5 w-3.5 shrink-0 transition ${
                                active ? 'translate-x-0.5 text-[#2356D8]' : 'text-slate-300'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {items.length === 0 && (
                <div className="py-12 text-center text-xs text-slate-400">未找到匹配内容</div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#E8EDF5] bg-[#F8FAFC] px-4 py-2 text-[11px] text-slate-500">
              <div className="flex items-center gap-3">
                <span>↑↓ 选择</span>
                <span className="inline-flex items-center gap-1">
                  <CornerDownLeft className="h-3 w-3" /> 打开
                </span>
              </div>
              <span className="tabular-nums">{items.length} 项可用</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
