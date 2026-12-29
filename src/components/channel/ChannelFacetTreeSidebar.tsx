import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Award,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Globe,
  Headphones,
  Layers,
  PanelLeftOpen,
  Send,
  Settings2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Waves,
} from 'lucide-react';
import type { ChannelTreeFacetItem, ChannelTreeFacetsResult } from '@/services/api/assetChannel.api';

export interface ChannelFacetSelection {
  viewScope: 'all' | 'mine' | 'assigned_by_me' | 'undertaken' | 'public_sea' | 'recent_90d' | 'inactive';
  coopStage: string;
  level: string;
  region: string;
  ownerName: string;
  specialistName: string;
}

export const EMPTY_FACET_SELECTION: ChannelFacetSelection = {
  viewScope: 'all',
  coopStage: '全部',
  level: '全部',
  region: '全部大区',
  ownerName: '全部',
  specialistName: '全部',
};

interface ChannelFacetTreeSidebarProps {
  facets: ChannelTreeFacetsResult | null;
  selection: ChannelFacetSelection;
  onChange: (next: ChannelFacetSelection) => void;
  onOpenDictConfig: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  canManage?: boolean;
  inDrawer?: boolean;
}

interface TreeGroupProps {
  title: string;
  icon: React.ReactNode;
  items: ChannelTreeFacetItem[];
  activeLabel: string;
  onSelect: (label: string) => void;
  defaultOpen?: boolean;
}

const TreeGroup: React.FC<TreeGroupProps> = ({
  title,
  icon,
  items,
  activeLabel,
  onSelect,
  defaultOpen = true,
}) => {
  const hasActiveItem = Boolean(activeLabel && activeLabel !== '全部' && activeLabel !== '全部大区' && items.some((i) => i.label === activeLabel));
  const [open, setOpen] = useState(defaultOpen || hasActiveItem);

  React.useEffect(() => {
    if (hasActiveItem) setOpen(true);
  }, [hasActiveItem]);

  return (
    <div className="border-t border-[#EDF2F7] py-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11.5px] font-semibold text-slate-600 transition-colors hover:bg-[#F3F6FA] hover:text-slate-900"
      >
        <span className="flex items-center gap-1.5">
          <span className="text-slate-400">{icon}</span>
          <span>{title}</span>
          {!open && hasActiveItem && <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />}
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-0.5 space-y-0.5 pl-1">
              {items.map((item) => {
                const active = activeLabel === item.label;
                return (
                  <button
                    key={item.label}
                    type="button"
                    aria-pressed={active} title={item.label}
                    onClick={() => onSelect(active ? '全部' : item.label)}
                    className={`relative flex w-full items-center justify-between gap-2 rounded-lg px-2.5 min-h-9 py-1.5 lg:min-h-8 text-left text-[12px] transition-colors ${
                      active
                        ? 'bg-[#EEF3FF] font-semibold text-[#2356D8]'
                        : 'text-slate-600 hover:bg-[#F7F9FC] hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1 left-0 top-1 w-[3px] rounded-r-full bg-[#2356D8]"
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums ${
                        active ? 'bg-white text-[#2356D8]' : 'bg-[#F3F6FA] text-slate-500'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const ChannelFacetTreeSidebar: React.FC<ChannelFacetTreeSidebarProps> = ({
  facets,
  selection,
  onChange,
  onOpenDictConfig,
  collapsed,
  onToggleCollapse,
  canManage = true,
  inDrawer = false,
}) => {
  if (collapsed && !inDrawer) {
    return (
      <div className="hidden shrink-0 lg:flex">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="展开渠道分类树"
          aria-label="展开渠道分类树"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-[#C7D8FE] hover:text-[#2356D8]"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const isRootScope =
    selection.coopStage === '全部' &&
    selection.level === '全部' &&
    selection.region === '全部大区' &&
    selection.ownerName === '全部' &&
    selection.specialistName === '全部';

  const quickItems: {
    key: ChannelFacetSelection['viewScope'];
    label: string;
    count: number;
    icon: React.ReactNode;
  }[] = [
    { key: 'all', label: '全部渠道', count: facets?.total ?? 0, icon: <Building2 className="h-3.5 w-3.5" /> },
    { key: 'mine', label: '我的渠道', count: facets?.myChannels ?? 0, icon: <UserCheck className="h-3.5 w-3.5" /> },
    { key: 'assigned_by_me', label: '我分派的', count: facets?.assignedByMe ?? 0, icon: <Send className="h-3.5 w-3.5" /> },
    { key: 'undertaken', label: '我承接的', count: facets?.undertaken ?? 0, icon: <UserPlus className="h-3.5 w-3.5" /> },
    { key: 'public_sea', label: '渠道公海池', count: facets?.publicSea ?? 0, icon: <Waves className="h-3.5 w-3.5" /> },
    { key: 'inactive', label: '未激活 / 超30天', count: facets?.inactive ?? 0, icon: <UserMinus className="h-3.5 w-3.5" /> },
    { key: 'recent_90d', label: '近三个月拜访', count: facets?.recentThreeMonths ?? 0, icon: <Clock3 className="h-3.5 w-3.5" /> },
  ];

  const selectDimension = (patch: Partial<ChannelFacetSelection>) => {
    onChange({
      ...EMPTY_FACET_SELECTION,
      ...patch,
    });
  };

  return (
    <aside
      className={
        inDrawer
          ? 'flex w-full flex-col bg-white'
          : 'hidden max-h-[calc(100vh-140px)] w-[228px] shrink-0 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:flex'
      }
    >
      {!inDrawer && (
        <div className="flex items-center justify-between border-b border-[#EDF2F7] px-3 py-2.5">
          <span className="text-[12.5px] font-semibold text-slate-900">渠道分类导航</span>
          <button
            type="button"
            onClick={onToggleCollapse}
            title="收起分类树"
            aria-label="收起分类树"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-[#F3F6FA] hover:text-slate-700"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2 py-2">
        <div className="space-y-0.5 pb-1.5">
          {quickItems.map((it) => {
            const active = isRootScope && selection.viewScope === it.key;
            return (
              <button
                key={it.key}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ ...EMPTY_FACET_SELECTION, viewScope: it.key })}
                className={`relative flex w-full items-center justify-between gap-2 rounded-lg px-2.5 min-h-9 py-1.5 lg:min-h-8 text-left text-[12px] transition-colors ${
                  active
                    ? 'bg-[#EEF3FF] font-semibold text-[#2356D8]'
                    : 'text-slate-700 hover:bg-[#F7F9FC] hover:text-slate-900'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 left-0 top-1 w-[3px] rounded-r-full bg-[#2356D8]"
                  />
                )}
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={active ? 'text-[#2356D8]' : 'text-slate-400'}>{it.icon}</span>
                  <span className="truncate">{it.label}</span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                    active ? 'bg-white text-[#2356D8]' : 'bg-[#F3F6FA] text-slate-500'
                  }`}
                >
                  {it.count}
                </span>
              </button>
            );
          })}
        </div>

        <TreeGroup
          title="按合作阶段"
          icon={<Layers className="h-3.5 w-3.5" />}
          items={facets?.byCoopStage ?? []}
          activeLabel={selection.coopStage}
          onSelect={(label) => selectDimension({ coopStage: label })}
          defaultOpen
        />
        <TreeGroup
          title="按合作等级"
          icon={<Award className="h-3.5 w-3.5" />}
          items={facets?.byLevel ?? []}
          activeLabel={selection.level}
          onSelect={(label) => selectDimension({ level: label })}
          defaultOpen
        />
        <TreeGroup
          title="按地区"
          icon={<Globe className="h-3.5 w-3.5" />}
          items={facets?.byRegion ?? []}
          activeLabel={selection.region === '全部大区' ? '' : selection.region}
          onSelect={(label) => selectDimension({ region: label === '全部' ? '全部大区' : label })}
          defaultOpen={false}
        />
        <TreeGroup
          title="按业务接口人"
          icon={<Users className="h-3.5 w-3.5" />}
          items={facets?.byOwner ?? []}
          activeLabel={selection.ownerName}
          onSelect={(label) => selectDimension({ ownerName: label })}
          defaultOpen={false}
        />
        <TreeGroup
          title="按服务专员"
          icon={<Headphones className="h-3.5 w-3.5" />}
          items={facets?.bySpecialist ?? []}
          activeLabel={selection.specialistName}
          onSelect={(label) => selectDimension({ specialistName: label })}
          defaultOpen={false}
        />
      </div>

      {canManage && (
        <div className="border-t border-[#EDF2F7] p-2">
          <button
            type="button"
            onClick={onOpenDictConfig}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-1.5 text-[12px] font-medium text-slate-700 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>自定义分类</span>
          </button>
        </div>
      )}
    </aside>
  );
};
