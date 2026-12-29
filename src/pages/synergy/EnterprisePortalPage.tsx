import { API_MODE } from '@/services/http';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useHref, useLocation, useNavigate } from 'react-router-dom';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderKanban,
  Gem,
  Inbox,
  Loader2,
  MailOpen,
  Newspaper,
  Pin,
  RefreshCw,
  Target,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  hGradient,
} from '@/components/common/EChart';
import { BulletBar, Sparkline } from '@/components/ui/DataVizKit';
import { BenchmarkRankChart, type BenchmarkRankItem } from '@/components/ui/BenchmarkRankChart';
import {
  FilterToolbar,
  EmptyState,
  FormattedMetricValue,
  PageShell,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  formatSafePercent,
  safeRate,
  synergyApi,
  type PortalMetricItem,
  type PortalOverviewData,
  type PortalPeriod,
} from '@/services/api/synergy.api';
import type { InfoArticle } from '@/types/oa';
import { Drawer } from '@/components/common/Drawer';
import { filterModulesByFeatures, isNavGroup } from '@/config/navigation';
import { applyRuntimeMenusToModules } from '@/services/api/runtimeConfig.api';
import { useActiveOrgMode } from '@/utils/orgModeStore';
import { copyText } from '@/utils/copyText';

const PORTAL_INFO_TABS: InfoArticle['category'][] = [
  '公司公告',
  '公司制度',
  '行政服务',
  '公司文化与员工文采',
  '业务流程',
  '行业信息资讯',
];

const METRIC_VISUALS = {
  sales: { color: '#2356D8', chip: 'bg-[#EEF3FF] text-[#2356D8]', Icon: Target },
  strategic: { color: '#0E7490', chip: 'bg-cyan-50 text-[#0E7490]', Icon: Gem },
  collection: { color: '#0F8A5F', chip: 'bg-emerald-50 text-[#0F8A5F]', Icon: Wallet },
};

const TODO = '/workflow-center/my-unfinished-workitem';
const UNREAD = '/workflow-center/my-unread-workitem';
const PROJECTS = '/application/sales/projectManage';
const SALES_ANALYSIS = '/application/analysis/salesBoardQuarterlyStatistics';
const INFO_CENTER = '/application/synergy/application-list/lx_info_release';
const PORTAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2356D8]';

function formatWan(value: number) {
  return `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}万`;
}

// 复用分段控件的外观，每组只保留一个 Tab 停靠点。
function PortalSwitch<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode; count?: number }[];
  onChange: (value: T) => void;
}) {
  const layoutId = React.useId();
  return (
    <div
      role="group"
      aria-label={label}
      className="ax-segmented shrink-0"
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const index = options.findIndex((opt) => opt.value === value);
        const last = options.length - 1;
        let next: number;
        switch (e.key) {
          case 'ArrowLeft': next = index === 0 ? last : index - 1; break;
          case 'ArrowRight': next = index === last ? 0 : index + 1; break;
          case 'Home': next = 0; break;
          case 'End': next = last; break;
          default: return;
        }
        e.preventDefault();
        e.currentTarget.querySelectorAll('button')[next]?.focus();
        onChange(options[next].value);
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.icon ? opt.label : undefined}
            aria-label={opt.icon ? opt.label : undefined}
            aria-pressed={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            className={`relative inline-flex h-8 shrink-0 items-center justify-center rounded-[7px] text-xs font-medium transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8] md:h-7 ${
              opt.icon ? 'w-8 md:w-7' : 'px-1.5 min-[360px]:px-2 sm:px-3'
            } ${active ? 'text-[#1B44B0]' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 530, damping: 39 }}
                className="absolute inset-0 rounded-[7px] border border-[#D4DFEE] bg-white shadow-sm"
              />
            )}
            <span className="relative inline-flex items-center gap-1.5 whitespace-nowrap">
              {opt.icon ?? opt.label}
              {!!opt.count && (
                <span className="rounded bg-[#EEF3FF] px-1.5 text-[11px] font-semibold tabular-nums text-[#1B44B0]">
                  {opt.count}<span className="sr-only">篇未读</span>
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PortalMetric({ metric, canOpen }: { metric: PortalMetricItem; canOpen: boolean }) {
  const { key, title, actualWan, targetWan, hasTarget, rate, sparkline, to } = metric;
  const { Icon, color, chip } = METRIC_VISUALS[key];
  const collection = key === 'collection';
  const layout = `flex min-w-0 flex-col gap-2.5 border-l border-t border-[#E2E8F0] px-3 py-3.5 sm:px-4 lg:px-5 lg:py-4 ${
    key === 'sales' ? 'col-span-2 md:col-span-1' : ''
  }`;
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 sm:gap-2 sm:text-[13px]">
        <span className={`hidden h-6 w-6 shrink-0 items-center justify-center rounded-lg min-[390px]:inline-flex ${chip}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        {title}
        {canOpen && (
          <ArrowUpRight aria-hidden="true" className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-[#2356D8] motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" />
        )}
      </span>
      <span className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        {hasTarget ? (
          <>
            <span className="inline-flex min-w-0 items-baseline text-[24px] font-semibold leading-none tracking-tight tabular-nums text-slate-900 [overflow-wrap:anywhere] sm:text-[28px]">
              <FormattedMetricValue value={formatSafePercent(rate, 1)} />
            </span>
            <Sparkline
              data={sparkline}
              color={color}
              width={76}
              height={26}
              className={key === 'sales' ? '' : 'hidden sm:block'}
            />
          </>
        ) : (
          <span className="text-base font-semibold text-slate-600">{collection ? '暂无应收' : '待设定目标'}</span>
        )}
      </span>
      <span className="flex flex-1 flex-wrap content-start gap-x-3 gap-y-1 text-xs tabular-nums text-slate-500">
        <span className="[overflow-wrap:anywhere]">
          {collection ? '已回' : '实绩'} <strong className="font-medium text-slate-800">{formatWan(actualWan)}</strong>
        </span>
        {hasTarget && (
          <span className="[overflow-wrap:anywhere]">
            {collection ? '应收' : '目标'} <strong className="font-medium text-slate-800">{formatWan(targetWan)}</strong>
          </span>
        )}
      </span>
      {hasTarget && <BulletBar value={rate} target={100} color={color} height={5} />}
    </>
  );
  return canOpen ? (
    <Link to={to} className={`${layout} group transition-colors hover:bg-[#F7FAFF] active:bg-[#EEF3FF] ${FOCUS}`}>
      {body}
    </Link>
  ) : (
    <div className={layout}>{body}</div>
  );
}

function ArticleRow({ article, compact = false, onClick }: {
  article: InfoArticle;
  compact?: boolean;
  onClick: () => void;
}) {
  const { title, summary, author, date, category, unread, pinned } = article;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      className={`group relative flex min-h-[68px] w-full items-center gap-2 px-3.5 py-3 text-left transition-colors hover:bg-[#F7FAFF] active:bg-[#EEF3FF] sm:gap-3 sm:px-5 ${FOCUS}`}
    >
      {unread && (
        <span className="absolute left-1 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#2356D8] sm:left-1.5">
          <span className="sr-only">未读</span>
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          {compact && <span className="shrink-0 text-xs font-medium text-[#0E7490]">{category}</span>}
          {pinned && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-medium text-[#1B44B0]">
              <Pin className="h-3 w-3" aria-hidden="true" />置顶
            </span>
          )}
          <span
            title={title}
            className={`line-clamp-2 min-w-0 text-[13.5px] leading-5 text-slate-900 transition-colors [overflow-wrap:anywhere] group-hover:text-[#2356D8] sm:line-clamp-1 ${unread ? 'font-semibold' : 'font-medium'}`}
          >
            {title}
          </span>
        </span>
        {(compact || (summary && summary !== title)) && (
          <span className="mt-1 flex items-center gap-3 text-xs leading-5 text-slate-500">
            {summary && summary !== title && <span className="min-w-0 truncate">{summary}</span>}
            {compact && <time className="ml-auto shrink-0 tabular-nums">{date}</time>}
          </span>
        )}
        {!compact && (
          <span className="mt-1.5 flex items-center justify-between gap-3 text-xs text-slate-500 sm:hidden">
            <span className="truncate">{author}</span>
            <time className="shrink-0 tabular-nums">{date}</time>
          </span>
        )}
      </span>
      {!compact && (
        <span className="hidden shrink-0 items-center gap-4 text-xs text-slate-500 sm:flex">
          <span className="max-w-32 truncate" title={author}>{author}</span>
          <time className="tabular-nums">{date}</time>
        </span>
      )}
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-[#2356D8] motion-safe:group-hover:translate-x-0.5" />
    </button>
  );
}

export const EnterprisePortalPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile, width } = useViewport();
  const reduceMotion = useReducedMotion();
  const {
    todoCount,
    unreadCount,
    articles,
    hubData,
    visibleProjects,
    channels: storedChannels,
    editionConfig,
    runtimeMenus,
    getCurrentDisabledMenus,
    salesTargets,
    targetRatios,
    isFeatureEnabled,
    markArticleRead,
    pushToast,
  } = useOAStore();

  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);
  const [period, setPeriod] = useState<PortalPeriod>('year');
  const [rankTab, setRankTab] = useState<'personal' | 'team'>('personal');
  const [rankDisplayMode, setRankDisplayMode] = useState<'chart' | 'list'>('chart');
  const [infoTab, setInfoTab] = useState<InfoArticle['category']>('公司公告');
  const [readingArticleId, setReadingArticleId] = useState<string | null>(null);
  const [readingCases, setReadingCases] = useState(false);
  const [readFailures, setReadFailures] = useState<Record<string, boolean>>({});
  const pendingReads = useRef(new Set<string>());
  const openedLink = useRef<string | null>(null);
  const [articleDir, setArticleDir] = useState<1 | -1>(1);
  const [remoteOverview, setRemoteOverview] = useState<PortalOverviewData | null>(null);
  const [localReadIds, setLocalReadIds] = useState<Record<string, boolean>>({});

  // 与导航壳使用同一份产品、组织、版本和角色菜单配置。
  const { orgMode } = useActiveOrgMode();
  const visiblePaths = useMemo(() => {
    const modules = filterModulesByFeatures(
      editionConfig.features,
      getCurrentDisabledMenus(),
      orgMode,
      editionConfig.editionId
    );
    return new Set(applyRuntimeMenusToModules(modules, runtimeMenus).flatMap((mod) =>
      mod.sidebar.flatMap((node) => isNavGroup(node) ? node.children.map((item) => item.path) : [node.path])
    ));
  }, [editionConfig, getCurrentDisabledMenus, orgMode, runtimeMenus]);
  const canOpenAnalysis = visiblePaths.has(SALES_ANALYSIS);

  // 与角色看板一致，只在当前组织启用渠道时使用本地渠道实绩。
  const channels = useMemo(
    () => isFeatureEnabled('basics.channel') ? storedChannels : [],
    [isFeatureEnabled, storedChannels]
  );
  const contractFeatureEnabled = isFeatureEnabled('commerce.salesContract');

  // 本地模式在合同模块关闭时使用签约项目。
  const localOverview = useMemo<PortalOverviewData>(() => {
    const qRatio = period === 'quarter' ? (targetRatios.q4 || 40) / 100 : 1;
    const rawTotalTargetWan =
      salesTargets.reduce((s, t) => s + (t.productTargetWan || 0) + (t.renewTargetWan || 0), 0) * qRatio;
    const rawStrategicTargetWan =
      salesTargets.reduce((s, t) => s + (t.strategicTargetWan || 0), 0) * qRatio;
    const channelWan =
      channels.reduce((s, c) => s + (c.actualAmount || 0), 0) * (period === 'quarter' ? 0.35 : 1);
    const strategicBrands = new Set(['深信服', '华为', '长亭', '安恒', 'IPG', 'IP-guard']);

    let signedWan = 0;
    let strategicSignedWan = 0;
    let receivedWan = 0;
    let contractTotalWan = 0;

    if (contractFeatureEnabled) {
      const allContracts = hubData.salesContracts || [];
      const periodContracts =
        period === 'quarter'
          ? allContracts.filter((c) => c.date >= '2026-10-01')
          : allContracts;

      signedWan =
        periodContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000 + channelWan;
      strategicSignedWan =
        periodContracts
          .filter((c) => strategicBrands.has(c.brand || ''))
          .reduce((s, c) => s + (c.amount || 0), 0) /
          10000 +
        channelWan * 0.45;
      receivedWan =
        periodContracts.reduce(
          (s, c) =>
            s + (c.receivedAmount ?? Math.round(((c.amount || 0) * (c.progress || 0)) / 100)),
          0
        ) / 10000;
      contractTotalWan =
        periodContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000;
    } else {
      // 基础版关闭合同模块：自动读取已签约项目实绩
      const signedProjects = visibleProjects.filter((p) => {
        const isSigned = p.stage === '合同签约' || p.projectStatus === '签约';
        if (!isSigned) return false;
        if (period === 'quarter') return (p.expectedSignDate || '') >= '2026-10-01';
        return true;
      });
      const projSignedWan =
        signedProjects.reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000;
      signedWan = projSignedWan + channelWan;
      strategicSignedWan =
        signedProjects
          .filter((p) => strategicBrands.has(p.brand || ''))
          .reduce((s, p) => s + (p.expectedAmount || 0), 0) /
          10000 +
        channelWan * 0.45;
      contractTotalWan = projSignedWan;
      receivedWan = projSignedWan * 0.72;
    }

    const salesRate = safeRate(signedWan, rawTotalTargetWan, 1);
    const strategicRate = safeRate(strategicSignedWan, rawStrategicTargetWan, 1);
    const collectRate = safeRate(receivedWan, contractTotalWan, 1);

    const buildSpark = (rate: number, factors: number[]) =>
      factors.map((f) => Number((rate * f).toFixed(1)));

    const allContracts = hubData.salesContracts || [];
    const periodContracts =
      period === 'quarter'
        ? allContracts.filter((c) => c.date >= '2026-10-01')
        : allContracts;
    const periodSignedProjects = visibleProjects.filter((p) => {
      if (p.stage !== '合同签约' && p.projectStatus !== '签约') return false;
      return period === 'quarter' ? (p.expectedSignDate || '') >= '2026-10-01' : true;
    });

    const calcOwnerActual = (owner: string) => {
      const directWan = contractFeatureEnabled
        ? periodContracts
            .filter((c) => c.owner === owner)
            .reduce((s, c) => s + (c.amount || 0), 0) / 10000
        : periodSignedProjects
            .filter((p) => p.salesOwner === owner)
            .reduce((s, p) => s + (p.expectedAmount || 0), 0) / 10000;
      const chWan =
        channels
          .filter((ch) => ch.owner === owner)
          .reduce((s, ch) => s + (ch.actualAmount || 0), 0) * (period === 'quarter' ? 0.35 : 1);
      return directWan + chWan;
    };

    const personalRankings = salesTargets
      .map((t) => {
        const tgt = ((t.productTargetWan || 0) + (t.renewTargetWan || 0)) * qRatio;
        const act = calcOwnerActual(t.owner);
        const rate = safeRate(act, tgt, 1);
        return {
          id: `emp-${t.owner}`,
          name: t.owner,
          subtitle: tgt > 0 ? `¥${Math.round(act)}万 / ${Math.round(tgt)}万` : '待设定目标',
          value: rate,
          actualWan: Number(act.toFixed(1)),
          targetWan: Number(tgt.toFixed(1)),
        };
      })
      .sort((a, b) => b.value - a.value);

    const deptMap = new Map<string, { tgt: number; act: number }>();
    for (const t of salesTargets) {
      const key = t.dept.split('（')[0];
      const prev = deptMap.get(key) || { tgt: 0, act: 0 };
      deptMap.set(key, {
        tgt: prev.tgt + ((t.productTargetWan || 0) + (t.renewTargetWan || 0)) * qRatio,
        act: prev.act + calcOwnerActual(t.owner),
      });
    }

    const teamRankings = Array.from(deptMap.entries())
      .map(([name, v]) => {
        const rate = safeRate(v.act, v.tgt, 1);
        return {
          id: `dept-${name}`,
          name,
          subtitle: v.tgt > 0 ? `¥${Math.round(v.act)}万 / ${Math.round(v.tgt)}万` : '待设定目标',
          value: rate,
          actualWan: Number(v.act.toFixed(1)),
          targetWan: Number(v.tgt.toFixed(1)),
        };
      })
      .sort((a, b) => b.value - a.value);

    return {
      period,
      degradedFromProjects: !contractFeatureEnabled,
      metrics: [
        {
          key: 'sales',
          title: period === 'year' ? '销售目标完成率' : '本季销售完成率',
          rate: salesRate,
          actualWan: Number(signedWan.toFixed(1)),
          targetWan: Number(rawTotalTargetWan.toFixed(1)),
          hasTarget: rawTotalTargetWan > 0,
          sparkline: buildSpark(salesRate, [0.45, 0.58, 0.72, 0.84, 0.93, 1]),
          to: '/application/analysis/salesBoardQuarterlyStatistics',
        },
        {
          key: 'strategic',
          title: period === 'year' ? '战略产品完成率' : '本季战略完成率',
          rate: strategicRate,
          actualWan: Number(strategicSignedWan.toFixed(1)),
          targetWan: Number(rawStrategicTargetWan.toFixed(1)),
          hasTarget: rawStrategicTargetWan > 0,
          sparkline: buildSpark(strategicRate, [0.42, 0.56, 0.69, 0.81, 0.92, 1]),
          to: '/application/analysis/strategicProductsStatistics',
        },
        {
          key: 'collection',
          title: period === 'year' ? '公司回款完成率' : '本季回款完成率',
          rate: collectRate,
          actualWan: Number(receivedWan.toFixed(1)),
          targetWan: Number(contractTotalWan.toFixed(1)),
          hasTarget: contractTotalWan > 0,
          sparkline: buildSpark(collectRate, [0.52, 0.64, 0.74, 0.83, 0.91, 1]),
          to: contractFeatureEnabled
            ? '/application/commerce/contractsOverview'
            : '/application/sales/projectManage',
        },
      ],
      personalRankings,
      teamRankings,
    };
  }, [
    period,
    hubData.salesContracts,
    visibleProjects,
    channels,
    salesTargets,
    targetRatios.q4,
    contractFeatureEnabled,
  ]);

  // 统一顶部指标卡与排行榜完成率口径：基于实绩/目标精确相除并统一 toFixed(1)，杜绝同屏 0.1% 舍入偏差
  const computeUnifiedRate = useCallback(
    (actualWan: number, targetWan: number, fallbackRate: number): number => {
      if (Number.isFinite(targetWan) && targetWan > 0 && Number.isFinite(actualWan)) {
        return safeRate(actualWan, targetWan, 1);
      }
      return Number.isFinite(fallbackRate) ? Number(Math.max(0, fallbackRate).toFixed(1)) : 0;
    },
    []
  );

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const controller = new AbortController();
    setFailed(false);
    setRemoteOverview(null);
    synergyApi.getPortalOverview(period, undefined, controller.signal)
      .then(({ source, data }) => {
        if (controller.signal.aborted) return;
        if (source !== 'remote' || data?.period !== period || !data.metrics?.length) {
          setFailed(true);
          return;
        }
        setRemoteOverview(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [period, retry]);

  const activeOverview = useMemo<PortalOverviewData>(() => {
    const base = remoteOverview ?? localOverview;
    return {
      ...base,
      metrics: base.metrics.map((m) => ({
        ...m,
        rate: computeUnifiedRate(m.actualWan, m.targetWan, m.rate),
      })),
      personalRankings: base.personalRankings.map((it) => ({
        ...it,
        value: computeUnifiedRate(it.actualWan, it.targetWan, it.value),
      })),
      teamRankings: base.teamRankings.map((it) => ({
        ...it,
        value: computeUnifiedRate(it.actualWan, it.targetWan, it.value),
      })),
    };
  }, [remoteOverview, localOverview, computeUnifiedRate]);

  const effectiveTodoCount =
    typeof remoteOverview?.todoCount === 'number' ? remoteOverview.todoCount : todoCount;
  const effectiveUnreadCount =
    typeof remoteOverview?.unreadCount === 'number' ? remoteOverview.unreadCount : unreadCount;

  // 切换统计周期不应改写已发布的公告。
  const effectiveArticles = useMemo(() => {
    const source = API_MODE === 'remote' ? remoteOverview?.articles ?? [] : articles;
    return source.map((art) => art.unread && localReadIds[art.id]
      ? { ...art, unread: false, views: art.views + 1 }
      : art);
  }, [remoteOverview?.articles, articles, localReadIds]);

  const rankingItems: BenchmarkRankItem[] = useMemo(() => {
    const list =
      rankTab === 'personal' ? activeOverview.personalRankings : activeOverview.teamRankings;
    return list.map((it) => ({
      id: it.id,
      name: it.name,
      subtitle: it.subtitle,
      value: Number.isFinite(it.value) ? it.value : 0,
      actualWan: it.actualWan,
      targetWan: it.targetWan,
    }));
  }, [activeOverview.personalRankings, activeOverview.teamRankings, rankTab]);

  const rankingMean = useMemo(() => {
    if (rankingItems.length === 0) return 0;
    const sum = rankingItems.reduce((acc, item) => acc + (Number.isFinite(item.value) ? item.value : 0), 0);
    return Number((sum / rankingItems.length).toFixed(1));
  }, [rankingItems]);

  const reachedTargetCount = useMemo(
    () => rankingItems.filter((item) => item.value >= 100).length,
    [rankingItems]
  );

  // 均值与达标数在图上方展示，图内只保留对应虚线。
  const rankingChartOption: EChartsOption = useMemo(() => {
    const maxVal = Math.max(0, ...rankingItems.map((it) => it.value)) || 100;
    const interval = maxVal <= 30 ? 10 : maxVal <= 100 ? 25 : Math.ceil(maxVal / (isMobile ? 150 : 250)) * 50;
    const axisMax = Math.ceil(maxVal / interval) * interval;
    return {
      animation: !reduceMotion,
      animationDuration: 320,
      tooltip: createRichAxisTooltip({
        pointerType: 'shadow',
        valueFormatter: (v) => formatSafePercent(v, 1),
        footerFormatter: (items) => {
          const idx = items[0]?.dataIndex;
          if (typeof idx !== 'number' || !rankingItems[idx]) return null;
          const row = rankingItems[idx];
          const diff = Number((row.value - rankingMean).toFixed(1));
          const diffColor = diff >= 0 ? '#0F8A5F' : '#64748B';
          const diffSign = diff >= 0 ? '+' : '';
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
            <span>实际 / 目标</span>
            <strong style="color:#0F172A;font-variant-numeric:tabular-nums;">${formatWan(row.actualWan ?? 0)} / ${formatWan(row.targetWan ?? 0)}</strong>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;">
            <span>对比均值</span>
            <strong style="color:${diffColor};font-variant-numeric:tabular-nums;">${diffSign}${diff.toFixed(1)} 个百分点</strong>
          </div>`;
        },
      }),
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 58 : 68,
        top: 8,
        bottom: 8,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        min: 0,
        max: axisMax,
        interval,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          formatter: '{value}%',
          hideOverlap: true,
          color: OA_CHART_COLORS.muted,
          fontSize: isMobile ? 10 : 11,
          margin: 8,
        },
        splitLine: {
          lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' },
        },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rankingItems.map((it) => it.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#334155',
          fontSize: isMobile ? 11 : 12,
          fontWeight: 500,
          width: isMobile ? 56 : 96,
          overflow: 'truncate',
          margin: isMobile ? 8 : 12,
        },
      },
      series: [
        {
          name: '完成率',
          type: 'bar',
          cursor: canOpenAnalysis ? 'pointer' : 'default',
          z: 3,
          barWidth: rankingItems.length <= 2 ? 20 : rankingItems.length > 6 ? 12 : isMobile ? 14 : 16,
          showBackground: true,
          backgroundStyle: {
            color: '#F1F5F9',
            borderRadius: [0, 6, 6, 0],
          },
          emphasis: {
            focus: 'self',
            itemStyle: {
              shadowBlur: 10,
              shadowColor: 'rgba(35, 86, 216, 0.22)',
            },
          },
          label: {
            show: true,
            position: 'right',
            distance: isMobile ? 6 : 8,
            formatter: (params: unknown) => {
              const val = Number((params as { value?: unknown })?.value ?? 0);
              return formatSafePercent(val, 1);
            },
            fontSize: isMobile ? 10.5 : 11.5,
            fontWeight: 600,
            color: '#0F172A',
            fontFamily: 'Inter, "PingFang SC", sans-serif',
            backgroundColor: 'rgba(255, 255, 255, 0.92)',
            borderRadius: 4,
            padding: [1, 4],
          },
          markLine: {
            z: 1,
            symbol: ['none', 'none'],
            silent: true,
            animation: !reduceMotion,
            lineStyle: {
              color: '#0F8A5F',
              type: 'dashed',
              width: 1.5,
            },
            label: { show: false },
            data: [{ xAxis: rankingMean }],
          },
          data: rankingItems.map((it, idx) => ({
            value: it.value,
            itemStyle: {
              borderRadius: [0, 6, 6, 0],
              color:
                idx === 0 && it.value > 0
                  ? hGradient('#2356D8', '#1B44B0')
                  : it.value >= rankingMean && it.value > 0
                  ? hGradient('#5B87F6', '#2356D8')
                  : hGradient('#94A9C8', '#64748B'),
            },
          })),
        },
      ],
    };
  }, [rankingItems, rankingMean, isMobile, reduceMotion, canOpenAnalysis]);

  const rankingChartEvents = useMemo(
    () => ({
      click: () => navigate(SALES_ANALYSIS),
    }),
    [navigate]
  );

  const casesAndWiki = useMemo(() => {
    const primary = effectiveArticles.filter(
      (a) => a.category === '公司案例集' || a.category === '知识库'
    );
    if (primary.length >= 4) return primary;
    const seen = new Set(primary.map((a) => a.id));
    const supplements = effectiveArticles.filter(
      (a) =>
        !seen.has(a.id) &&
        (a.category === '业务流程' || a.category === '行业信息资讯' || a.category === '公司制度')
    );
    return [...primary, ...supplements].slice(0, 5);
  }, [effectiveArticles]);

  const activeInfoList = useMemo(
    () => effectiveArticles.filter((a) => a.category === infoTab),
    [effectiveArticles, infoTab]
  );

  const infoOptions = PORTAL_INFO_TABS.map((category) => ({
    value: category,
    label: category,
    count: effectiveArticles.filter((a) => a.category === category && a.unread).length,
  }));
  const readingList = readingCases ? casesAndWiki : activeInfoList;
  const readingIdx = readingList.findIndex((a) => a.id === readingArticleId);
  const overviewReady = API_MODE !== 'remote' || remoteOverview?.period === period;

  const openArticle = useCallback(
    async (art: InfoArticle, dir: 1 | -1 = 1) => {
      setArticleDir(dir);
      setReadingArticleId(art.id);
      if (!art.unread || pendingReads.current.has(art.id)) return;
      if (API_MODE === 'remote') {
        setReadFailures((prev) => ({ ...prev, [art.id]: false }));
        pendingReads.current.add(art.id);
        const receipt = await synergyApi.markArticleRead(art.id);
        pendingReads.current.delete(art.id);
        if (!receipt.ok) {
          setReadFailures((prev) => ({ ...prev, [art.id]: true }));
          pushToast('已读回执未保存，请重新打开资讯', 'error');
          return;
        }
      } else {
        markArticleRead(art.id);
      }
      setLocalReadIds((prev) => ({ ...prev, [art.id]: true }));
    },
    [markArticleRead, pushToast]
  );

  // 分享链接只在门户已返回的可见资讯中查找，不单独请求文章。
  useEffect(() => {
    if (!overviewReady || !location.hash.startsWith('#article=') || openedLink.current === location.key) return;
    openedLink.current = location.key;
    const id = new URLSearchParams(location.hash.slice(1)).get('article');
    const item = effectiveArticles.find((art) => art.id === id);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    if (!item) {
      pushToast('门户中未找到这篇资讯', 'error');
      return;
    }
    const isCase = item.category === '公司案例集' || item.category === '知识库';
    setReadingCases(isCase);
    if (!isCase) setInfoTab(item.category);
    void openArticle(item);
  }, [overviewReady, location, effectiveArticles, navigate, openArticle, pushToast]);

  const toolbar = (
    <FilterToolbar className="flex items-center justify-between gap-1.5 sm:gap-3">
      <PortalSwitch<PortalPeriod>
        label="统计周期"
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'year', label: '本年度' },
          { value: 'quarter', label: '本季度' },
        ]}
      />
      <div className="flex min-w-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
        {visiblePaths.has(UNREAD) && (
          <button
            type="button"
            onClick={() => navigate(UNREAD)}
            className="oa-btn-ghost h-9 gap-1 px-1.5 text-xs min-[360px]:px-2.5 sm:gap-1.5 sm:px-3"
            aria-label={`我的待阅，${effectiveUnreadCount} 项`}
          >
            <MailOpen className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            待阅
            <span className="tabular-nums">{isMobile && effectiveUnreadCount > 99 ? '99+' : effectiveUnreadCount}</span>
          </button>
        )}
        {visiblePaths.has(PROJECTS) && (
          <button
            type="button"
            onClick={() => navigate(PROJECTS)}
            title="项目管道"
            className={`inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-[#EEF3FF] hover:text-[#2356D8] active:bg-[#C7D8FE] min-[360px]:px-2 md:px-3 ${FOCUS}`}
          >
            <FolderKanban className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only min-[420px]:not-sr-only">项目管道</span>
          </button>
        )}
        {visiblePaths.has(TODO) && (
          <button
            type="button"
            onClick={() => navigate(TODO)}
            className="oa-btn-brand h-9 gap-1 px-1.5 text-xs min-[360px]:px-2.5 sm:gap-1.5 sm:px-3"
            aria-label={`处理待办，${effectiveTodoCount} 项`}
          >
            <Inbox className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            <span className="hidden sm:inline">处理待办</span>
            <span className="sm:hidden">待办</span>
            <span className="tabular-nums">{effectiveTodoCount > 99 ? '99+' : effectiveTodoCount}</span>
          </button>
        )}
      </div>
    </FilterToolbar>
  );

  const transition = { duration: reduceMotion ? 0 : 0.16, ease: PORTAL_EASE };
  const infoSelector = width >= 1200 ? (
    <PortalSwitch<InfoArticle['category']>
      label="资讯栏目"
      value={infoTab}
      onChange={setInfoTab}
      options={infoOptions}
    />
  ) : (
    <div className="relative">
      <select
        aria-label="资讯栏目"
        value={infoTab}
        onChange={(event) => setInfoTab(event.target.value as InfoArticle['category'])}
        className={`h-9 max-w-[53vw] appearance-none rounded-lg border border-[#CBD5E1] bg-white pl-2.5 pr-7 text-xs font-medium text-slate-700 ${FOCUS}`}
      >
        {infoOptions.map(({ value, count }) => (
          <option key={value} value={value}>{count ? `${value} (${count})` : value}</option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <PageShell>
        {toolbar}
        <div
          ref={contentRef}
          tabIndex={-1}
          className="space-y-3.5 px-3 py-3 outline-none sm:space-y-4 sm:px-4 sm:py-4 lg:px-6"
        >
          {!overviewReady ? (
            failed ? (
              <div role="alert">
                <EmptyState
                  icon={<RefreshCw className="h-5 w-5" />}
                  title="门户加载失败"
                  action={
                    <button
                      type="button"
                      className="oa-btn-ghost h-9"
                      onClick={() => {
                        contentRef.current?.focus({ preventScroll: true });
                        setFailed(false);
                        setRetry((n) => n + 1);
                      }}
                    >
                      重试
                    </button>
                  }
                />
              </div>
            ) : (
              <div role="status" className="grid gap-4 xl:grid-cols-12">
                <span className="sr-only">正在加载门户</span>
                <SurfaceCard noPadding className="xl:col-span-12">
                  <div className="grid grid-cols-2 md:grid-cols-3">
                    {['sales', 'strategic', 'collection'].map((key) => (
                      <div key={key} className={`space-y-4 p-4 ${key === 'sales' ? 'col-span-2 md:col-span-1' : ''}`}>
                        <span className="oa-skeleton block h-5 w-24 rounded" />
                        <span className="oa-skeleton block h-8 w-20 rounded" />
                        <span className="oa-skeleton block h-4 w-3/4 rounded" />
                      </div>
                    ))}
                  </div>
                </SurfaceCard>
                {['xl:col-span-7', 'xl:col-span-5'].map((span) => (
                  <SurfaceCard key={span} className={span}>
                    <span className="oa-skeleton mb-8 block h-5 w-28 rounded" />
                    {[75, 50, 65, 40, 80].map((percent) => (
                      <span key={percent} className="oa-skeleton my-7 block h-5 rounded" style={{ width: `${percent}%` }} />
                    ))}
                  </SurfaceCard>
                ))}
              </div>
            )
          ) : (
            <>
              <SurfaceCard noPadding>
                <div className="-ml-px -mt-px grid grid-cols-2 md:grid-cols-3">
                  {activeOverview.metrics.map((metric) => (
                    <PortalMetric key={metric.key} metric={metric} canOpen={visiblePaths.has(metric.to)} />
                  ))}
                </div>
              </SurfaceCard>

              <div className="grid grid-cols-1 gap-3.5 sm:gap-4 xl:grid-cols-12">
                <SurfaceCard
                  title={width < 360 ? '目标排名' : '目标完成排名'}
                  icon={width >= 400 && <Trophy className="h-3.5 w-3.5" />}
                  className="min-w-0 xl:col-span-7"
                  extra={
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <PortalSwitch<typeof rankTab>
                        label="排名范围"
                        value={rankTab}
                        onChange={setRankTab}
                        options={[
                          { value: 'personal', label: '个人' },
                          { value: 'team', label: '团队' },
                        ]}
                      />
                      <PortalSwitch<typeof rankDisplayMode>
                        label="排名视图"
                        value={rankDisplayMode}
                        onChange={setRankDisplayMode}
                        options={[
                          { value: 'chart', label: '均值对比柱图', icon: <BarChart3 className="h-4 w-4" /> },
                          { value: 'list', label: '榜单列表', icon: <AlignLeft className="h-4 w-4" /> },
                        ]}
                      />
                      {canOpenAnalysis && (
                        <Link
                          to={SALES_ANALYSIS}
                          title="销售目标分析"
                          className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg px-1.5 text-xs font-medium text-[#2356D8] transition-colors hover:bg-[#EEF3FF] hover:text-[#1B44B0] sm:px-2 ${FOCUS}`}
                        >
                          <span className="sr-only sm:not-sr-only">销售目标分析</span>
                          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  }
                >
                  <motion.div
                    key={`${rankTab}-${rankDisplayMode}`}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={transition}
                  >
                    {!rankingItems.length ? (
                      <EmptyState icon={<BarChart3 className="h-5 w-5" />} title={rankTab === 'personal' ? '暂无个人排名' : '暂无团队排名'} />
                    ) : rankDisplayMode === 'chart' ? (
                      <>
                        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-slate-500">
                          <span className="inline-flex items-center gap-1.5">
                            <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-[#0F8A5F]" />
                            均值 <strong className="font-semibold text-slate-900">{formatSafePercent(rankingMean, 1)}</strong>
                          </span>
                          <span>
                            达标 <strong className="ml-1 font-semibold text-slate-900">{reachedTargetCount} / {rankingItems.length}</strong>
                          </span>
                        </div>
                        <div
                          className={`max-h-[336px] overflow-y-auto rounded-md ${FOCUS}`}
                          tabIndex={rankingItems.length > 7 ? 0 : undefined}
                          role="region"
                          aria-label={rankTab === 'personal' ? '个人完成率' : '团队完成率'}
                        >
                          <ol className="sr-only">
                            {rankingItems.map((row) => (
                              <li key={row.id}>{row.name}，{formatSafePercent(row.value, 1)}，{row.subtitle}</li>
                            ))}
                          </ol>
                          <EChart
                            option={rankingChartOption}
                            dotGrid
                            height={Math.max(isMobile ? 198 : 284, rankingItems.length * 38 + 42)}
                            onEvents={canOpenAnalysis ? rankingChartEvents : undefined}
                          />
                        </div>
                      </>
                    ) : (
                      <div
                        className={`max-h-[360px] overflow-y-auto rounded-md ${FOCUS}`}
                        tabIndex={rankingItems.length > 6 ? 0 : undefined}
                        role="region"
                        aria-label={rankTab === 'personal' ? '个人榜单' : '团队榜单'}
                      >
                        <BenchmarkRankChart
                          items={rankingItems}
                          variant="attainment"
                          showAvatar={rankTab === 'personal'}
                          animateKey={`${period}-${rankTab}`}
                          onItemClick={canOpenAnalysis ? () => navigate(SALES_ANALYSIS) : undefined}
                        />
                      </div>
                    )}
                  </motion.div>
                </SurfaceCard>

                <SurfaceCard
                  title="案例与资料"
                  icon={<BookOpen className="h-3.5 w-3.5" />}
                  tone="emerald"
                  noPadding
                  className="min-w-0 xl:col-span-5"
                  extra={visiblePaths.has(INFO_CENTER) && (
                    <Link
                      to={INFO_CENTER}
                      aria-label="查看全部公告与知识库"
                      className={`inline-flex h-9 items-center gap-0.5 rounded-lg px-2 text-xs font-medium text-[#2356D8] transition-colors hover:bg-[#EEF3FF] hover:text-[#1B44B0] ${FOCUS}`}
                    >
                      全部 <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  )}
                >
                  {casesAndWiki.length ? (
                    <div className="divide-y divide-[#EDF2F7]">
                      {casesAndWiki.slice(0, 5).map((art) => (
                        <ArticleRow
                          key={art.id}
                          article={art}
                          compact
                          onClick={() => {
                            setReadingCases(true);
                            void openArticle(art);
                          }}
                        />
                      ))}
                    </div>
                  ) : (
                    <EmptyState icon={<BookOpen className="h-5 w-5" />} title="暂无案例与资料" />
                  )}
                </SurfaceCard>
              </div>

              <SurfaceCard
                title="企业资讯"
                icon={<Newspaper className="h-3.5 w-3.5" />}
                extra={infoSelector}
                noPadding
              >
                <motion.div
                  key={infoTab}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={transition}
                  className="divide-y divide-[#EDF2F7]"
                >
                  {activeInfoList.length ? (
                    activeInfoList.map((art) => (
                      <ArticleRow
                        key={art.id}
                        article={art}
                        onClick={() => {
                          setReadingCases(false);
                          void openArticle(art);
                        }}
                      />
                    ))
                  ) : (
                    <EmptyState icon={<Newspaper className="h-5 w-5" />} title="该栏目暂无资讯" />
                  )}
                </motion.div>
              </SurfaceCard>

              <PortalArticleDrawer
                articles={readingList}
                index={readingIdx}
                direction={articleDir}
                readFailed={!!readingArticleId && !!readFailures[readingArticleId]}
                onOpen={openArticle}
                onClose={() => setReadingArticleId(null)}
              />
            </>
          )}
        </div>
      </PageShell>
    </MotionConfig>
  );
};

interface PortalArticleDrawerProps {
  articles: InfoArticle[];
  index: number;
  direction: 1 | -1;
  readFailed: boolean;
  onOpen: (article: InfoArticle, direction: 1 | -1) => void;
  onClose: () => void;
}

function PortalArticleDrawer({
  articles, index, direction, readFailed, onOpen, onClose,
}: PortalArticleDrawerProps) {
  const { pushToast } = useOAStore();
  const { pathname } = useLocation();
  const portalHref = useHref({ pathname });
  const article = articles[index];
  const previous = articles[index - 1];
  const next = articles[index + 1];
  const open = Boolean(article);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [manualCopy, setManualCopy] = useState<{ id: string; url: string } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    bodyRef.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);

  useLayoutEffect(() => {
    setManualCopy(null);
    const body = bodyRef.current;
    if (!article || !body) return;
    body.parentElement?.scrollTo({ top: 0 });
    // 翻到首尾时按钮会禁用，焦点不能留在背景页。
    if (document.activeElement === document.body || document.activeElement?.matches(':disabled')) {
      body.focus({ preventScroll: true });
    }
  }, [article?.id]);

  function handleKeyDown(event: React.KeyboardEvent) {
    if (!open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (event.key === 'Tab') {
      const dialog = bodyRef.current?.closest('[role="dialog"]');
      if (!dialog) return;
      const stops = Array.from(dialog.querySelectorAll<HTMLElement>('button:enabled, input, [tabindex="0"]'))
        .filter((element) => element.getClientRects().length > 0);
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (event.shiftKey && event.target === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && event.target === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }

    if (event.shiftKey || event.target instanceof HTMLInputElement || window.getSelection()?.isCollapsed === false) return;
    if (event.key === 'ArrowLeft' && previous) {
      event.preventDefault();
      onOpen(previous, -1);
    } else if (event.key === 'ArrowRight' && next) {
      event.preventDefault();
      onOpen(next, 1);
    }
  }

  async function copyArticleLink() {
    const url = new URL(portalHref, window.location.origin);
    url.hash = new URLSearchParams({ article: article.id }).toString();
    try {
      await copyText(url.href);
      setManualCopy(null);
      pushToast('已复制链接', 'info');
    } catch {
      setManualCopy({ id: article.id, url: url.href });
    }
  }

  const summary = article?.summary.trim();
  const showSummary = summary && summary !== article.title && !article.content.trimStart().startsWith(summary);

  return (
    <div className="contents" onKeyDown={handleKeyDown}>
      <Drawer
        open={open}
        onClose={onClose}
        title={article?.category ?? ''}
        widthClass="max-w-2xl"
        bodyClassName="overflow-x-hidden overscroll-contain bg-white"
        badge={article && (
          <span role="status" className="inline-flex items-center gap-1 text-xs font-medium">
            {!article.unread ? (
              <span className="inline-flex items-center gap-1 text-[#0F8A5F]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />已阅
              </span>
            ) : readFailed ? (
              <button
                type="button"
                onClick={() => {
                  bodyRef.current?.focus({ preventScroll: true });
                  onOpen(article, direction);
                }}
                aria-label="重试保存已读状态"
                className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-[#1B44B0] hover:bg-[#EEF3FF] focus-visible:outline-[#2356D8]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />重试保存
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />确认中
              </span>
            )}
          </span>
        )}
        headerExtra={
          <button
            type="button"
            title="复制链接"
            aria-label="复制链接"
            onClick={copyArticleLink}
            className="oa-icon-key"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
          </button>
        }
        footer={open && articles.length > 1 && (
          <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
            <button
              type="button"
              disabled={!previous}
              onClick={() => onOpen(previous, -1)}
              className="oa-btn-ghost h-10 min-w-0 px-2 text-xs sm:h-9 sm:justify-start sm:px-3"
              title={previous?.title}
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {previous ? '上一篇' : '已是首篇'}
                {previous && <span className="hidden sm:inline"> · {previous.title}</span>}
              </span>
            </button>
            <span aria-live="polite" className="text-xs tabular-nums text-slate-600">
              {index + 1} / {articles.length}
            </span>
            <button
              type="button"
              disabled={!next}
              onClick={() => onOpen(next, 1)}
              className="oa-btn-ghost h-10 min-w-0 px-2 text-xs sm:h-9 sm:justify-end sm:px-3"
              title={next?.title}
            >
              <span className="truncate">
                {next ? '下一篇' : '已是末篇'}
                {next && <span className="hidden sm:inline"> · {next.title}</span>}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        )}
      >
        {article && (
          <div
            ref={bodyRef}
            tabIndex={0}
            role="region"
            aria-label={article.title}
            className="mx-auto max-w-3xl rounded-md outline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2356D8]"
          >
            {manualCopy?.id === article.id && (
              <label className="mb-4 block text-xs font-medium text-slate-600">
                请手动复制链接
                <input
                  autoFocus
                  readOnly
                  value={manualCopy.url}
                  onFocus={(event) => event.currentTarget.select()}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#CBD5E1] px-2 text-sm text-slate-800 focus:outline-[#2356D8]"
                />
              </label>
            )}
            <motion.article
              key={article.id}
              initial={{ opacity: 0, x: direction * 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.19, ease: [0.22, 1, 0.36, 1] }}
              className="pb-4 [overflow-wrap:anywhere]"
            >
              <h3 aria-live="polite" className="text-lg font-semibold leading-7 text-slate-900 sm:text-xl">
                {article.title}
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-500">
                <span>{article.author}</span>
                <time>{article.date}</time>
                <span>阅读 {article.views} 次</span>
              </div>
              {showSummary && (
                <p className="mt-5 border-l-[3px] border-[#2356D8] bg-[#F7F9FC] px-3.5 py-2.5 text-sm leading-6 text-slate-700">
                  {summary}
                </p>
              )}
              <div className="mt-5 whitespace-pre-wrap text-[15px] leading-7 text-slate-800">
                {article.content}
              </div>
            </motion.article>
          </div>
        )}
      </Drawer>
    </div>
  );
}
