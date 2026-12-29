import React, { useEffect, useMemo, useRef, useState } from 'react';
import { registerOverlay } from '@/utils/overlayStack';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Building2,
  CornerDownLeft,
  FileSignature,
  FolderKanban,
  GitPullRequestArrow,
  LayoutGrid,
  LifeBuoy,
  Loader2,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { getAllFlatRoutes } from '@/config/navigation';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { API_MODE, request } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';

export interface GlobalPaletteSearchResult {
  customers: Array<{ id: string; code: string; name: string; tier: string; salesOwner: string }>;
  projects: Array<{
    id: string;
    code: string;
    name: string;
    customerName: string;
    winStatus: string;
    expectedAmount: number;
    stage: string;
  }>;
  contracts: Array<{
    id: string;
    contractNo: string;
    title: string;
    customerName: string;
    totalAmount: number;
  }>;
  tickets: Array<{
    id: string;
    ticketNo: string;
    title: string;
    customerName: string;
    status: string;
  }>;
}

const ADMIN_ROUTES = [
  { key: 'adm-orguser', label: '部门与成员', path: '/admin/organization/orguser', appName: '管理后台' },
  { key: 'adm-orgrole', label: '组织角色', path: '/admin/organization/orgrole', appName: '管理后台' },
  { key: 'adm-menu', label: '菜单管理', path: '/admin/system/menu-manage', appName: '管理后台' },
  { key: 'adm-wf', label: '流程配置', path: '/admin/system/workflow-studio', appName: '管理后台' },
  { key: 'adm-dict', label: '数据字典', path: '/admin/system/dataDictionary', appName: '管理后台' },
  { key: 'adm-cfg', label: '参数配置', path: '/admin/system/param-config', appName: '管理后台' },
  { key: 'adm-int', label: '通知与存储', path: '/admin/system/integration-setting', appName: '管理后台' },
  { key: 'adm-api', label: '开放接口', path: '/admin/system/apiConfiguration', appName: '管理后台' },
  { key: 'adm-mon', label: '队列监控', path: '/admin/system/erp-monitor', appName: '管理后台' },
  { key: 'adm-sys', label: '常规设置', path: '/admin/system/common-setting', appName: '管理后台' },
  { key: 'adm-mgr', label: '管理员设置', path: '/admin/system/manager-setting', appName: '管理后台' },
  { key: 'adm-log', label: '审计日志', path: '/admin/system/log', appName: '管理后台' },
  { key: 'adm-lic', label: '运行信息', path: '/admin/system/license', appName: '管理后台' },
];

interface PaletteActionItem {
  id: string;
  section: '页面' | '发起流程' | '客户' | '项目' | '合同' | '400 工单' | '管理后台';
  title: string;
  subtitle?: string;
  rightText?: string;
  icon: 'page' | 'workflow' | 'customer' | 'project' | 'contract' | 'ticket' | 'admin';
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    user,
    commandOpen,
    setCommandOpen,
    visibleCustomers,
    visibleProjects,
    getVisibleHubRows,
    editionConfig,
    isFeatureEnabled,
    getCurrentDisabledMenus,
    openStartWorkflow,
  } = useOAStore();
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query.trim(), 180);
  const [remoteResult, setRemoteResult] = useState<GlobalPaletteSearchResult | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayId = React.useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  const localContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const localTickets = useMemo(() => getVisibleHubRows('serviceManage'), [getVisibleHubRows]);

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
      if (e.isComposing || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!commandOpen);

      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, setCommandOpen]);

  useEffect(() => {
    if (!commandOpen) {
      setRemoteResult(null);
      setRemoteLoading(false);
      return;
    }
    setQuery('');
    setRemoteResult(null);
    setRemoteLoading(false);
    setActiveIndex(0);
    const host = hostRef.current;
    if (!host) return;
    const unregister = registerOverlay(overlayId, host, () => setCommandOpen(false));
    inputRef.current?.focus({ preventScroll: true });
    return unregister;
  }, [commandOpen]);

  useEffect(() => {
    if (!commandOpen || API_MODE !== 'remote') {
      setRemoteResult(null);
      setRemoteLoading(false);
      return;
    }
    if (!debouncedQuery) {
      setRemoteResult(null);
      setRemoteLoading(false);
      return;
    }

    const controller = new AbortController();
    setRemoteLoading(true);
    void request<GlobalPaletteSearchResult>(
      `/search/palette?q=${encodeURIComponent(debouncedQuery)}&limit=5`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const data = res.data;
        setRemoteResult({
          customers: Array.isArray(data?.customers) ? data.customers : [],
          projects: Array.isArray(data?.projects) ? data.projects : [],
          contracts: Array.isArray(data?.contracts) ? data.contracts : [],
          tickets: Array.isArray(data?.tickets) ? data.tickets : [],
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRemoteResult(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRemoteLoading(false);
      });

    return () => controller.abort();
  }, [commandOpen, debouncedQuery, user?.id]);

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
      const resolveCustomerPath = (name: string) =>
        isFeatureEnabled('basics.customerOp')
          ? `/application/basics/CustomerOperationManage?q=${encodeURIComponent(name)}`
          : `/application/basics/clientArchive?q=${encodeURIComponent(name)}`;

      if (API_MODE === 'remote' && remoteResult) {
        if (isFeatureEnabled('basics.customer')) {
          remoteResult.customers.slice(0, 5).forEach((c) => {
            list.push({
              id: `cus-${c.id}`,
              section: '客户',
              title: c.name,
              subtitle: [c.tier, c.code].filter(Boolean).join(' · ') || undefined,
              rightText: c.salesOwner || undefined,
              icon: 'customer',
              onSelect: () => {
                navigate(resolveCustomerPath(c.name));
                setCommandOpen(false);
              },
            });
          });
        }

        if (isFeatureEnabled('sales.projects')) {
          remoteResult.projects.slice(0, 5).forEach((p) => {
            list.push({
              id: `prj-${p.id}`,
              section: '项目',
              title: p.name,
              subtitle: [p.customerName, p.winStatus || p.stage].filter(Boolean).join(' · ') || undefined,
              rightText: Number.isFinite(p.expectedAmount)
                ? `¥${(p.expectedAmount / 10000).toFixed(1)}万`
                : p.stage || undefined,
              icon: 'project',
              onSelect: () => {
                navigate(`/application/sales/projectManage?q=${encodeURIComponent(p.name)}`);
                setCommandOpen(false);
              },
            });
          });
        }

        if (isFeatureEnabled('commerce.salesContract')) {
          remoteResult.contracts.slice(0, 5).forEach((ct) => {
            list.push({
              id: `ctr-${ct.id}`,
              section: '合同',
              title: ct.title || ct.contractNo,
              subtitle: [ct.customerName, ct.contractNo].filter(Boolean).join(' · ') || undefined,
              rightText: Number.isFinite(ct.totalAmount)
                ? `¥${(ct.totalAmount / 10000).toFixed(1)}万`
                : undefined,
              icon: 'contract',
              onSelect: () => {
                navigate(
                  `/application/commerce/contractsOverview?q=${encodeURIComponent(ct.contractNo || ct.title)}`
                );
                setCommandOpen(false);
              },
            });
          });
        }

        if (isFeatureEnabled('consign.ticket400')) {
          remoteResult.tickets.slice(0, 5).forEach((tk) => {
            list.push({
              id: `tkt-${tk.id}`,
              section: '400 工单',
              title: tk.title || tk.ticketNo,
              subtitle: [tk.customerName, tk.ticketNo].filter(Boolean).join(' · ') || undefined,
              rightText: tk.status || undefined,
              icon: 'ticket',
              onSelect: () => {
                navigate(
                  `/application/consign/serviceManagementOverview?q=${encodeURIComponent(tk.ticketNo || tk.title)}`
                );
                setCommandOpen(false);
              },
            });
          });
        }
      } else {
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
                navigate(resolveCustomerPath(c.name));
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

        if (isFeatureEnabled('commerce.salesContract')) {
          localContracts
            .filter(
              (ct) =>
                ct.title.toLowerCase().includes(q) ||
                ct.code.toLowerCase().includes(q) ||
                (ct.customer && ct.customer.toLowerCase().includes(q))
            )
            .slice(0, 3)
            .forEach((ct) => {
              list.push({
                id: `ctr-${ct.id}`,
                section: '合同',
                title: ct.title,
                subtitle: [ct.customer, ct.code].filter(Boolean).join(' · ') || undefined,
                rightText: ct.amount ? `¥${(ct.amount / 10000).toFixed(1)}万` : undefined,
                icon: 'contract',
                onSelect: () => {
                  navigate(
                    `/application/commerce/contractsOverview?q=${encodeURIComponent(ct.code || ct.title)}`
                  );
                  setCommandOpen(false);
                },
              });
            });
        }

        if (isFeatureEnabled('consign.ticket400')) {
          localTickets
            .filter(
              (tk) =>
                tk.title.toLowerCase().includes(q) ||
                tk.code.toLowerCase().includes(q) ||
                (tk.customer && tk.customer.toLowerCase().includes(q))
            )
            .slice(0, 3)
            .forEach((tk) => {
              list.push({
                id: `tkt-${tk.id}`,
                section: '400 工单',
                title: tk.title,
                subtitle: [tk.customer, tk.code].filter(Boolean).join(' · ') || undefined,
                rightText: tk.status,
                icon: 'ticket',
                onSelect: () => {
                  navigate(
                    `/application/consign/serviceManagementOverview?q=${encodeURIComponent(tk.code || tk.title)}`
                  );
                  setCommandOpen(false);
                },
              });
            });
        }
      }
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
    localContracts,
    localTickets,
    navigate,
    openStartWorkflow,
    q,
    remoteResult,
    setCommandOpen,
    user?.isAdmin,
    visibleCustomers,
    visibleProjects,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [q]);

  useEffect(() => {
    setActiveIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || !items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(items.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[activeIndex]?.onSelect();
    }
  };

  const renderHighlightedTitle = (text: string, active: boolean) => {
    if (!q) return text;
    const lower = text.toLowerCase();
    const hitIdx = lower.indexOf(q);
    if (hitIdx < 0) return text;
    const endIdx = hitIdx + q.length;
    return (
      <>
        {text.slice(0, hitIdx)}
        <mark
          className={`rounded-[3px] px-0.5 font-semibold ${
            active ? 'bg-[#DCE7FE] text-[#1B44B0]' : 'bg-[#EEF3FF] text-[#2356D8]'
          }`}
        >
          {text.slice(hitIdx, endIdx)}
        </mark>
        {text.slice(endIdx)}
      </>
    );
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
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_2px_6px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <GitPullRequestArrow className="h-3.5 w-3.5" />
          </span>
        );
      case 'customer':
        return (
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#10B981] to-[#0D9488] text-white shadow-[0_2px_6px_rgba(13,148,136,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
          </span>
        );
      case 'project':
        return (
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#F59E0B] to-[#EA580C] text-white shadow-[0_2px_6px_rgba(234,88,12,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <FolderKanban className="h-3.5 w-3.5" />
          </span>
        );
      case 'contract':
        return (
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#2356D8] to-[#4338CA] text-white shadow-[0_2px_6px_rgba(35,86,216,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#C7D8FE] bg-gradient-to-br from-[#F5F8FF] to-[#E6EEFF] text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <FileSignature className="h-3.5 w-3.5" />
          </span>
        );
      case 'ticket':
        return (
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#06B6D4] to-[#0E7490] text-white shadow-[0_2px_6px_rgba(14,116,144,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#96DFF2] bg-gradient-to-br from-[#ECFEFF] to-[#CFFAFE] text-[#0E7490] shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <LifeBuoy className="h-3.5 w-3.5" />
          </span>
        );
      case 'admin':
        return (
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#6366F1] to-[#7C3AED] text-white shadow-[0_2px_6px_rgba(99,102,241,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#D5B5FE] bg-gradient-to-br from-[#FAF5FF] to-[#EDE9FE] text-[#5B21B6] shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </span>
        );
      default:
        return (
          <span
            className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] transition ${
              active
                ? 'bg-gradient-to-br from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_2px_6px_rgba(37,99,235,0.34),inset_0_1px_0_rgba(255,255,255,0.32)]'
                : 'border border-[#CBD5E1] bg-gradient-to-b from-white to-[#EEF2F7] text-slate-600 shadow-[inset_0_1px_0_#FFFFFF]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </span>
        );
    }
  };

  return createPortal(
    <AnimatePresence>
      {commandOpen && (
        <div
          ref={hostRef}
          style={{ paddingTop: 'max(14px, env(safe-area-inset-top, 0px))' }}
          className="fixed inset-0 z-[70] flex items-start justify-center px-3 sm:px-4 sm:!pt-[12vh]"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={() => setCommandOpen(false)}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-label="全局快捷命令面板"
            initial={{ opacity: 0, scale: 0.97, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.16, ease: [0.24, 1, 0.4, 1] }}
            className="relative z-10 flex max-h-[82dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#DCE3EE] bg-white shadow-ax-high sm:max-h-[80dvh]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
            />
            <div className="flex shrink-0 items-center gap-2.5 border-b border-[#E8EDF5] bg-[#F8FAFC] px-3.5 py-3 sm:gap-3 sm:px-4 sm:py-3.5">
              <Search className="h-4 w-4 shrink-0 text-[#2356D8]" />
              <input
                ref={inputRef}
                role="combobox"
                aria-label="全局搜索"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls={overlayId}
                aria-activedescendant={items[activeIndex] ? `${overlayId}-${activeIndex}` : undefined}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
                onKeyDown={handleInputKeyDown}
                placeholder="搜索页面、流程、客户、项目、合同或工单..."
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
              {remoteLoading && (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2356D8]" aria-label="检索中" />
              )}
              <AnimatePresence initial={false}>
                {query && (
                  <motion.button
                    type="button"
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.85 }}
                    transition={{ duration: 0.14 }}
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 active:scale-95"
                    aria-label="清空搜索"
                  >
                    <X className="h-3.5 w-3.5" />
                  </motion.button>
                )}
              </AnimatePresence>
              <kbd className="oa-kbd hidden sm:inline-flex">ESC</kbd>
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="inline-flex h-8 shrink-0 items-center rounded-lg px-2 text-xs font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 sm:hidden"
              >
                取消
              </button>
            </div>

            <div ref={listRef} id={overlayId} role="listbox" aria-label="搜索结果" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2 sm:max-h-[54vh]">
              {sections.map((sec) => (
                <div key={sec.name} className="border-t border-[#F1F5F9] pt-2 first:border-t-0 first:pt-0">
                  <div className="flex items-center justify-between px-2.5 pb-1 text-[11px] font-semibold text-slate-400">
                    <span>{sec.name}</span>
                    <span className="font-mono text-[10px] font-medium tabular-nums text-slate-400/80">
                      {sec.entries.length}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {sec.entries.map(({ item, idx }) => {
                      const active = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-idx={idx}
                          role="option"
                          tabIndex={-1}
                          id={`${overlayId}-${idx}`}
                          aria-selected={active}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={item.onSelect}
                          className={`relative flex min-h-[42px] w-full items-center justify-between rounded-[9px] px-2.5 py-2 text-left text-[13px] transition-colors active:scale-[0.992] sm:min-h-0 ${
                            active ? 'text-[#1D46B8]' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="cmd-palette-active-item"
                              transition={{ type: 'spring', stiffness: 560, damping: 40 }}
                              className="pointer-events-none absolute inset-0 rounded-[9px] border border-[#C7D8FE] bg-gradient-to-r from-[#F0F7FF] to-[#EEF3FF] shadow-[0_1px_4px_-1px_rgba(35,86,216,0.14),inset_0_1px_0_#FFFFFF]"
                            >
                              <span
                                aria-hidden="true"
                                className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-[#2356D8]"
                              />
                            </motion.span>
                          )}
                          <div className="relative z-10 flex min-w-0 items-center gap-2.5">
                            {renderIcon(item.icon, active)}
                            <span className={`truncate font-medium ${active ? 'text-[#1D46B8]' : 'text-slate-900'}`}>
                              {renderHighlightedTitle(item.title, active)}
                            </span>
                            {item.subtitle && (
                              <span className="truncate text-xs text-slate-400">{item.subtitle}</span>
                            )}
                          </div>
                          {item.rightText ? (
                            <span
                              className={`relative z-10 ml-3 shrink-0 tabular-nums ${
                                item.icon === 'workflow'
                                  ? 'oa-gb oa-gb-sky !h-[21px] !px-2 !text-[10.5px]'
                                  : 'text-xs font-medium text-slate-500'
                              }`}
                            >
                              {item.rightText}
                            </span>
                          ) : (
                            <ArrowRight
                              className={`relative z-10 h-3.5 w-3.5 shrink-0 transition ${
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

              {remoteLoading && items.length === 0 && (
                <div className="space-y-1.5 px-1.5 py-2">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="flex items-center justify-between gap-3 rounded-[9px] px-2 py-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="oa-skeleton h-[26px] w-[26px] shrink-0 rounded-[7px]" />
                        <span className="oa-skeleton h-3.5 w-36 rounded" />
                        <span className="oa-skeleton h-3 w-20 rounded" />
                      </div>
                      <span className="oa-skeleton h-3 w-12 rounded" />
                    </div>
                  ))}
                </div>
              )}

              {remoteLoading && items.length > 0 && (
                <div className="flex items-center gap-2 border-t border-[#F1F5F9] px-3 pt-2 pb-1 text-[11px] text-slate-400">
                  <span className="oa-skeleton h-2 w-2 rounded-full" />
                  <span>正在检索更多业务单据</span>
                </div>
              )}

              {items.length === 0 && !remoteLoading && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-col items-center justify-center py-10 text-center"
                >
                  <span className="oa-plinth mb-2.5 !h-10 !w-10">
                    <Search className="h-4 w-4 text-slate-400" />
                  </span>
                  <div className="text-xs font-medium text-slate-500">未找到匹配内容</div>
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        inputRef.current?.focus();
                      }}
                      className="oa-btn-subtle mt-3 h-7 px-3 text-[11.5px]"
                    >
                      清空搜索词
                    </button>
                  )}
                </motion.div>
              )}
            </div>

            <div className="oa-safe-bottom flex shrink-0 items-center justify-between border-t border-[#E8EDF5] bg-[#F8FAFC] px-4 py-2 text-[11px] text-slate-500">
              <div className="hidden items-center gap-3 sm:flex">
                <span className="inline-flex items-center gap-1">
                  <kbd className="oa-kbd">
                    <ArrowUp className="h-2.5 w-2.5" />
                  </kbd>
                  <kbd className="oa-kbd">
                    <ArrowDown className="h-2.5 w-2.5" />
                  </kbd>
                  <span>选择</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="oa-kbd">
                    <CornerDownLeft className="h-2.5 w-2.5" />
                  </kbd>
                  <span>打开</span>
                </span>
              </div>
              <span className="text-slate-400 sm:hidden">点按直达对应功能</span>
              <span className="tabular-nums">{items.length} 项可用</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
