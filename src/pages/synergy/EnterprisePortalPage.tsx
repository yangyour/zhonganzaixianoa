import { API_MODE } from '@/services/http';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Copy,
  Newspaper,
  Sparkles,
  Target,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import { Drawer } from '@/components/common/Drawer';
import { DuoApproveSealIcon, DuoRowBellIcon, DuoRowCardIcon, DuoRowRocketIcon } from '@/components/common/ArtisanIcons';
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
  PageSkeleton,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  formatSafePercent,
  safeRate,
  synergyApi,
  type PortalOverviewData,
  type PortalPeriod,
} from '@/services/api/synergy.api';
import type { InfoArticle } from '@/types/oa';

const PORTAL_INFO_TABS: InfoArticle['category'][] = [
  '公司公告',
  '公司制度',
  '行政服务',
  '公司文化与员工文采',
  '业务流程',
  '行业信息资讯',
];

const METRIC_VISUALS = [
  {
    key: 'sales' as const,
    hex: '#2356D8',
    bar: 'bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]',
    valueColor: 'text-[#1D46B8]',
    iconCls:
      'border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF]',
    Icon: Target,
  },
  {
    key: 'strategic' as const,
    hex: '#0F8A5F',
    bar: 'bg-gradient-to-r from-[#10B981] to-[#0D9488]',
    valueColor: 'text-[#0F8A5F]',
    iconCls:
      'border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF]',
    Icon: Sparkles,
  },
  {
    key: 'collection' as const,
    hex: '#D97706',
    bar: 'bg-gradient-to-r from-[#F59E0B] to-[#EA580C]',
    valueColor: 'text-[#B45309]',
    iconCls:
      'border border-[#FBC882] bg-gradient-to-br from-[#FFFDF5] to-[#FEF3C7] text-[#B45309] shadow-[inset_0_1px_0_#FFFFFF]',
    Icon: Wallet,
  },
];

const PORTAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const EnterprisePortalPage: React.FC = () => {
  const navigate = useNavigate();
  const { width: viewportWidth, isMobile } = useViewport();
  const isWideDesktop = viewportWidth >= 1280;
  const {
    todoCount,
    unreadCount,
    articles,
    hubData,
    visibleProjects,
    channels,
    salesTargets,
    targetRatios,
    isFeatureEnabled,
    markArticleRead,
    pushToast,
  } = useOAStore();

  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<PortalPeriod>('year');
  const [rankTab, setRankTab] = useState<'personal' | 'team'>('personal');
  const [rankDisplayMode, setRankDisplayMode] = useState<'chart' | 'list'>('chart');
  const [infoTab, setInfoTab] = useState<InfoArticle['category']>('公司公告');
  const [readingArticleId, setReadingArticleId] = useState<string | null>(null);
  const [articleDir, setArticleDir] = useState<1 | -1>(1);
  const [remoteOverview, setRemoteOverview] = useState<PortalOverviewData | null>(null);
  const [localReadIds, setLocalReadIds] = useState<Record<string, boolean>>({});

  const contractFeatureEnabled = isFeatureEnabled('commerce.salesContract');

  // 本地同源聚合（含基础版无合同降级 + 严格除零保护）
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
          title: period === 'year' ? '战略产品完成率' : '本季战略产品率',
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

  // 合并远程资讯列表与本地已读态，并让置顶公告目标百分比与实时指标口径和谐一致
  const effectiveArticles = useMemo(() => {
    if (API_MODE === 'remote') {
      return (remoteOverview?.articles ?? []).map((art) =>
        art.unread && localReadIds[art.id] ? { ...art, unread: false, views: art.views + 1 } : art
      );
    }
    const sourceList = articles;
    const liveSalesRate =
      activeOverview.metrics.find((m) => m.key === 'sales')?.rate ?? 0;
    const liveStrategicRate =
      activeOverview.metrics.find((m) => m.key === 'strategic')?.rate ??
      0;

    return sourceList.map((art) => {
      const unread = localReadIds[art.id] ? false : art.unread;
      let summary = art.summary;
      let content = art.content;
      if (
        (art.id === 'art-01' || summary.includes('111.74%') || content.includes('111.74%')) &&
        liveSalesRate > 0 &&
        liveStrategicRate > 0
      ) {
        const salesTxt = formatSafePercent(liveSalesRate, 1);
        const strategicTxt = formatSafePercent(liveStrategicRate, 1);
        summary = summary.replace(/111\.74%/g, salesTxt).replace(/180\.88%/g, strategicTxt);
        content = content.replace(/111\.74%/g, salesTxt).replace(/180\.88%/g, strategicTxt);
      }
      return {
        ...art,
        unread,
        summary: summary.replace(/\s*->\s*/g, ' → '),
        content: content.replace(/\s*->\s*/g, ' → '),
      };
    });
  }, [remoteOverview?.articles, articles, activeOverview.metrics, localReadIds]);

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

  // 个人/团队均值排行榜 ECharts（单色商务蓝铂 + 顶部悬置均值线标签，数学级零重叠）
  const rankingChartOption: EChartsOption = useMemo(() => {
    const maxVal = Math.max(
      ...rankingItems.map((it) => it.value),
      rankingMean,
      100
    );
    const axisMax = Math.max(150, Math.ceil((maxVal * 1.15) / 50) * 50);
    const meanLabelText = `${rankTab === 'personal' ? '个人均值' : '团队均值'} ${formatSafePercent(rankingMean, 1)}`;
    const meanAlign =
      rankingMean > axisMax * 0.72
        ? 'right'
        : rankingMean < axisMax * 0.24
        ? 'left'
        : 'center';

    return {
      animationDuration: 420,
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
            <strong style="color:#0F172A;font-variant-numeric:tabular-nums;">¥${Math.round(row.actualWan || 0)}万 / ¥${Math.round(row.targetWan || 0)}万</strong>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;">
            <span>对比均值</span>
            <strong style="color:${diffColor};font-variant-numeric:tabular-nums;">${diffSign}${diff.toFixed(1)}%</strong>
          </div>`;
        },
      }),
      grid: {
        left: isMobile ? 4 : 8,
        right: isMobile ? 46 : 40,
        top: isMobile ? 38 : 40,
        bottom: isMobile ? 10 : 14,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        min: 0,
        max: axisMax,
        interval: isMobile && axisMax >= 200 ? 100 : 50,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          formatter: '{value}%',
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
          width: isMobile ? 68 : 96,
          overflow: 'truncate',
          margin: isMobile ? 8 : 12,
        },
      },
      series: [
        {
          name: '完成率',
          type: 'bar',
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
            animation: true,
            lineStyle: {
              color: '#0F8A5F',
              type: 'dashed',
              width: 1.5,
            },
            data: [
              {
                xAxis: rankingMean,
                label: {
                  show: true,
                  position: 'start',
                  align: meanAlign,
                  distance: [0, 6],
                  formatter: meanLabelText,
                  backgroundColor: '#ECFDF5',
                  borderColor: '#A7F3D0',
                  borderWidth: 1,
                  borderRadius: 6,
                  padding: isMobile ? [2, 6] : [3, 8],
                  color: '#0F8A5F',
                  fontSize: isMobile ? 10 : 11,
                  fontWeight: 600,
                },
              },
            ],
          },
          data: rankingItems.map((it, idx) => {
            const nearMeanLeft =
              rankingMean > 0 && it.value <= rankingMean && rankingMean - it.value <= axisMax * 0.06;
            const crossesMean =
              rankingMean > 0 && it.value < rankingMean && rankingMean - it.value <= axisMax * 0.14;
            return {
              value: it.value,
              label:
                nearMeanLeft || crossesMean
                  ? {
                      distance: nearMeanLeft ? 16 : 10,
                      backgroundColor: 'rgba(255, 255, 255, 0.96)',
                      borderColor: '#E2E8F0',
                      borderWidth: 0.8,
                      borderRadius: 4,
                      padding: [2, 6],
                    }
                  : undefined,
              itemStyle: {
                borderRadius: [0, 6, 6, 0],
                color:
                  idx === 0 && it.value > 0
                    ? hGradient('#2356D8', '#1B44B0')
                    : it.value >= rankingMean && it.value > 0
                    ? hGradient('#5B87F6', '#2356D8')
                    : hGradient('#94A9C8', '#64748B'),
              },
            };
          }),
        },
      ],
    };
  }, [rankingItems, rankingMean, rankTab, isMobile]);

  const rankingChartEvents = useMemo(
    () => ({
      click: () => navigate('/application/analysis/salesBoardQuarterlyStatistics'),
    }),
    [navigate]
  );

  const casesAndWiki = useMemo(() => {
    const primary = effectiveArticles.filter(
      (a) => a.category === '公司案例集' || a.category === '知识库'
    );
    if (primary.length >= 4) return primary.slice(0, 5);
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

  const readingArticle = useMemo(
    () => effectiveArticles.find((a) => a.id === readingArticleId) || null,
    [effectiveArticles, readingArticleId]
  );

  const readingIdx = readingArticle
    ? effectiveArticles.findIndex((a) => a.id === readingArticle.id)
    : -1;
  const prevArticle = readingIdx > 0 ? effectiveArticles[readingIdx - 1] : null;
  const nextArticle =
    readingIdx >= 0 && readingIdx < effectiveArticles.length - 1
      ? effectiveArticles[readingIdx + 1]
      : null;

  const openArticle = useCallback(
    async (art: InfoArticle, dir: 1 | -1 = 1) => {
      setArticleDir(dir);
      setReadingArticleId(art.id);
      if (!art.unread) return;
      if (API_MODE === 'remote') {
        const receipt = await synergyApi.markArticleRead(art.id);
        if (!receipt.ok) {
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

  // 抽屉开启时支持键盘左右方向键流畅翻篇
  useEffect(() => {
    if (!readingArticle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && prevArticle) {
        e.preventDefault();
        void openArticle(prevArticle, -1);
      } else if (e.key === 'ArrowRight' && nextArticle) {
        e.preventDefault();
        void openArticle(nextArticle, 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readingArticle, prevArticle, nextArticle, openArticle]);

  if (API_MODE === 'remote' && (remoteOverview?.period !== period)) {
    return (
      <PageShell>
        {failed ? (
          <EmptyState
            icon={<Target className="h-5 w-5" />}
            title="加载失败"
            action={
              <button type="button" className="oa-btn-ghost" onClick={() => setRetry((n) => n + 1)}>
                重试
              </button>
            }
          />
        ) : (
          <PageSkeleton variant="portal" />
        )}
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 紧凑单行快捷状态与周期工具栏（手机端黄金双行，平板/桌面单行） */}
      <FilterToolbar className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-3">
        <div className="order-2 grid w-full grid-cols-3 gap-1.5 text-xs md:order-1 md:flex md:w-auto md:flex-wrap md:items-center md:gap-2">
          <button
            type="button"
            onClick={() => navigate('/workflow-center/my-unfinished-workitem')}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-rose-200/80 bg-rose-50/65 px-2.5 font-medium text-[#BE123C] transition hover:border-rose-300 hover:bg-rose-50 active:scale-[0.98] md:h-8 md:min-h-0 md:justify-start"
          >
            <DuoRowBellIcon className="h-3.5 w-3.5 shrink-0" />
            <span>待办</span>
            <strong className="font-bold tabular-nums">{effectiveTodoCount}</strong>
          </button>
          <button
            type="button"
            onClick={() => navigate('/workflow-center/my-unread-workitem')}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-white px-2.5 font-medium text-slate-700 transition hover:border-[#93B4FD] hover:bg-[#EEF3FF]/60 hover:text-[#1D46B8] active:scale-[0.98] md:h-8 md:min-h-0 md:justify-start"
          >
            <DuoRowCardIcon className="h-3.5 w-3.5 shrink-0" />
            <span>待阅</span>
            <strong className="font-bold tabular-nums text-slate-900">{effectiveUnreadCount}</strong>
          </button>
          <button
            type="button"
            onClick={() => navigate('/application/sales/projectManage')}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/75 px-2.5 font-medium text-[#1D46B8] transition hover:border-[#93B4FD] hover:bg-[#E1EAFF] active:scale-[0.98] md:h-8 md:min-h-0 md:justify-start"
          >
            <DuoRowRocketIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">项目管道</span>
            <ArrowUpRight className="h-3 w-3 shrink-0" />
          </button>
        </div>

        <div className="order-1 flex w-full items-center justify-between gap-2 md:order-2 md:w-auto md:justify-end md:gap-2.5">
          <SegmentedTabs
            layoutId="portal-period-pill"
            value={period}
            onChange={(v) => setPeriod(v as PortalPeriod)}
            options={[
              { value: 'year', label: '本年度' },
              { value: 'quarter', label: '本季度' },
            ]}
          />
          <button
            type="button"
            onClick={() => navigate('/workflow-center/my-unfinished-workitem')}
            className="oa-btn-brand min-h-[36px] shrink-0 px-3.5 text-xs md:h-8 md:min-h-0"
          >
            <DuoApproveSealIcon className="h-3.5 w-3.5" />
            处理待办
          </button>
        </div>
      </FilterToolbar>

      {/* 核心目标三率一体式指标带（手机端首卡全宽 + 下双列紧凑 Bento，平板/桌面三列） */}
      <div className="oa-surface-enter px-3.5 py-2.5 sm:px-4 sm:py-3 lg:px-6">
        <div className="overflow-hidden rounded-xl border border-[#D8E1EE] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_5px_16px_-6px_rgba(15,23,42,0.055),inset_0_1px_0_#FFFFFF]">
          <div className="-ml-px -mt-px grid grid-cols-2 md:grid-cols-3">
            {activeOverview.metrics.map((m, idx) => {
              const visual = METRIC_VISUALS[idx] || METRIC_VISUALS[0];
              const MetricIcon = visual.Icon;
              const isHeroMobile = idx === 0;
              const actualPrefix = m.key === 'collection' ? '已回' : '实绩';
              const actualDisplay =
                Math.abs(m.actualWan) >= 100
                  ? Math.round(m.actualWan).toLocaleString('zh-CN')
                  : Number(m.actualWan.toFixed(1)).toLocaleString('zh-CN');
              const targetDisplay =
                Math.abs(m.targetWan) >= 100
                  ? Math.round(m.targetWan).toLocaleString('zh-CN')
                  : Number(m.targetWan.toFixed(1)).toLocaleString('zh-CN');
              const targetLabel = m.hasTarget
                ? `${m.key === 'collection' ? '应收' : '目标'} ¥${targetDisplay}万`
                : m.key === 'collection'
                ? '暂无应收'
                : '待设定目标';

              return (
                <motion.button
                  key={m.key}
                  type="button"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: idx * 0.05, ease: PORTAL_EASE }}
                  whileTap={{ scale: 0.994 }}
                  onClick={() => navigate(m.to)}
                  className={`group relative flex min-w-0 flex-col justify-between border-l border-t border-[#E8EEF5] bg-gradient-to-b from-white via-white to-[#FCFDFE] px-3.5 py-3 text-left transition-[background-color] duration-200 hover:from-[#F9FBFF] hover:to-[#F4F8FF] active:from-[#F1F5FB] active:to-[#EDF3FB] md:px-4 md:py-3.5 lg:px-5 ${
                    isHeroMobile ? 'col-span-2 md:col-span-1' : ''
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] origin-center scale-x-0 opacity-90 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-x-100 ${visual.bar}`}
                  />
                  <div className="flex items-center justify-between gap-1.5 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                      <span
                        className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[7px] transition-transform duration-150 group-hover:scale-105 ${visual.iconCls}`}
                      >
                        <MetricIcon className="h-3 w-3" />
                      </span>
                      <span className="truncate text-[11.5px] font-medium text-slate-500 transition-colors group-hover:text-slate-700 sm:text-[12px]">
                        {m.title}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-semibold leading-none tabular-nums text-slate-600 ring-1 ring-inset ring-[#DCE3EE] ${
                          isHeroMobile ? 'inline-flex md:hidden xl:inline-flex' : 'hidden xl:inline-flex'
                        }`}
                      >
                        {actualPrefix} ¥{actualDisplay}万
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-end justify-between gap-2 md:mt-2.5">
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-baseline tabular-nums font-semibold leading-none tracking-[-0.03em] ${
                          isHeroMobile
                            ? 'text-[24px] md:text-[26px]'
                            : 'text-[20px] sm:text-[23px] md:text-[26px]'
                        } ${visual.valueColor}`}
                      >
                        <FormattedMetricValue value={formatSafePercent(m.rate, 1)} />
                      </span>
                      <div className="mt-1.5 truncate text-[11px] font-medium tabular-nums text-slate-400 sm:text-[11.5px]">
                        <span
                          className={`text-slate-500 ${
                            isHeroMobile ? 'hidden md:inline xl:hidden' : 'inline xl:hidden'
                          }`}
                        >
                          ¥{actualDisplay}万 ·{' '}
                        </span>
                        {targetLabel}
                      </div>
                    </div>
                    <div className={isHeroMobile ? 'block md:hidden xl:block' : 'hidden xl:block'}>
                      <Sparkline data={m.sparkline} color={visual.hex} width={84} height={26} />
                    </div>
                  </div>
                  <BulletBar
                    value={m.rate}
                    target={100}
                    color={visual.hex}
                    height={6}
                    animateKey={`${period}-${m.key}`}
                    className="mt-2.5"
                  />
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="space-y-3.5 px-3.5 pb-5 pt-2 sm:space-y-4 sm:p-4 sm:pt-3 lg:p-6 lg:pt-4">
        {/* 目标完成排名 + 案例与知识库（手机/平板单列满宽，宽屏桌面 7:5 Bento） */}
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12 xl:gap-4">
          <SurfaceCard
            title="目标完成排名"
            icon={<Trophy className="h-3.5 w-3.5" />}
            tone="brand"
            extra={
              <div className="flex items-center gap-1.5 sm:gap-2">
                <SegmentedTabs
                  layoutId="portal-rank-pill"
                  value={rankTab}
                  onChange={(v) => setRankTab(v as 'personal' | 'team')}
                  options={[
                    { value: 'personal', label: '个人' },
                    { value: 'team', label: '团队' },
                  ]}
                />
                <div className="ax-segmented !p-[2.5px]">
                  {(
                    [
                      { id: 'chart' as const, title: '均值对比柱图', Icon: BarChart3 },
                      { id: 'list' as const, title: '榜单列表', Icon: AlignLeft },
                    ] as const
                  ).map(({ id, title, Icon }) => {
                    const active = rankDisplayMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRankDisplayMode(id)}
                        title={title}
                        aria-label={title}
                        className={`relative flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors sm:h-6 sm:w-6 ${
                          active ? 'text-[#1D4ED8]' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="portal-rank-display-pill"
                            transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                            className="absolute inset-0 rounded-[6px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_2.5px_rgba(15,23,42,0.08),inset_0_1px_0_#FFFFFF]"
                          />
                        )}
                        <Icon className="relative z-10 h-3.5 w-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            }
            className="xl:col-span-7"
          >
            <AnimatePresence mode="wait">
              {rankDisplayMode === 'chart' ? (
                <motion.div
                  key={`chart-${period}-${rankTab}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: PORTAL_EASE }}
                >
                  <div className="mb-1 flex items-center justify-between text-[11.5px] tabular-nums text-slate-400">
                    <div className="flex items-center gap-3">
                      <span>
                        均值{' '}
                        <strong className="ml-0.5 font-semibold text-slate-800">
                          {formatSafePercent(rankingMean, 1)}
                        </strong>
                      </span>
                      <span className="h-3 w-px bg-[#E2E8F0]" aria-hidden="true" />
                      <span>
                        达标{' '}
                        <strong className="ml-0.5 font-semibold text-[#0F8A5F]">
                          {reachedTargetCount} / {rankingItems.length}
                        </strong>
                      </span>
                    </div>
                  </div>
                  <EChart
                    key={`portal-rank-chart-${period}-${rankTab}-${isMobile ? 'm' : 'd'}`}
                    option={rankingChartOption}
                    dotGrid
                    height={Math.max(
                      isMobile ? 210 : 244,
                      rankingItems.length * (isMobile ? 34 : 38) + 50
                    )}
                    empty={rankingItems.length === 0}
                    emptyText="暂无目标排名数据"
                    onEvents={rankingChartEvents}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key={`list-${period}-${rankTab}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: PORTAL_EASE }}
                >
                  <BenchmarkRankChart
                    items={rankingItems}
                    variant="attainment"
                    showAvatar={rankTab === 'personal'}
                    animateKey={`${period}-${rankTab}`}
                    onItemClick={() => navigate('/application/analysis/salesBoardQuarterlyStatistics')}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </SurfaceCard>

          <SurfaceCard
            title="案例与知识库"
            icon={<BookOpen className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              <button
                type="button"
                onClick={() => navigate('/application/synergy/application-list/lx_info_release')}
                className="inline-flex min-h-[32px] items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
              >
                全部 <ChevronRight className="h-3.5 w-3.5" />
              </button>
            }
            className="xl:col-span-5"
          >
            <div className="divide-y divide-[#EDF2F7]">
              {casesAndWiki.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">暂无案例与知识内容</div>
              ) : (
                casesAndWiki.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => openArticle(art)}
                    className="group block min-h-[54px] w-full py-3 text-left first:pt-0.5 last:pb-0.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <div className="flex items-center gap-2">
                        {art.unread && <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />}
                        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                          {art.category}
                        </span>
                      </div>
                      <span className="tabular-nums">{art.date}</span>
                    </div>
                    <div className="mt-1.5 line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900 transition-colors group-hover:text-[#2356D8] sm:line-clamp-1">
                      {art.title}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{art.summary}</p>
                  </button>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>

        {/* 企业资讯栏目（宽屏顶栏内置，手机/平板单行丝滑横滑标签条） */}
        <SurfaceCard
          title="企业资讯"
          icon={<Newspaper className="h-3.5 w-3.5" />}
          tone="amber"
          extra={
            isWideDesktop ? (
              <SegmentedTabs
                layoutId="portal-info-tab"
                value={infoTab}
                onChange={(v) => setInfoTab(v as InfoArticle['category'])}
                options={PORTAL_INFO_TABS.map((cat) => {
                  const catUnread = effectiveArticles.filter(
                    (a) => a.category === cat && a.unread
                  ).length;
                  return {
                    value: cat,
                    label: cat,
                    count: catUnread > 0 ? catUnread : undefined,
                  };
                })}
              />
            ) : undefined
          }
          noPadding
        >
          {!isWideDesktop && (
            <div className="relative border-b border-[#EDF2F7] bg-[#FAFBFD]/75">
              <div className="no-scrollbar overflow-x-auto px-3.5 py-2 pr-9">
                <div className="inline-flex w-max flex-nowrap items-center gap-1.5">
                  {PORTAL_INFO_TABS.map((cat) => {
                    const active = infoTab === cat;
                    const catUnread = effectiveArticles.filter(
                      (a) => a.category === cat && a.unread
                    ).length;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setInfoTab(cat)}
                        className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs transition ${
                          active
                            ? 'border border-[#BFD5FE] bg-[#EEF3FF] font-semibold text-[#1D46B8] shadow-[0_1px_2px_rgba(35,86,216,0.08)]'
                            : 'border border-transparent bg-white text-slate-600 ring-1 ring-inset ring-[#E2E8F0] hover:text-slate-900'
                        }`}
                      >
                        <span>{cat}</span>
                        {catUnread > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-[1px] text-[10px] font-bold leading-tight tabular-nums ${
                              active
                                ? 'bg-[#2356D8] text-white'
                                : 'bg-[#EEF3FF] text-[#1D46B8]'
                            }`}
                          >
                            {catUnread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-9 bg-gradient-to-l from-[#FAFBFD] to-transparent"
              />
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={infoTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: PORTAL_EASE }}
              className="divide-y divide-[#EDF2F7]"
            >
              {activeInfoList.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">该栏目暂无资讯</div>
              ) : (
                activeInfoList.map((art, idx) => (
                  <motion.button
                    key={art.id}
                    type="button"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.18), ease: PORTAL_EASE }}
                    onClick={() => openArticle(art)}
                    className="group flex min-h-[56px] w-full flex-col items-start justify-between gap-1.5 px-3.5 py-3 text-left transition hover:bg-[#F5F8FF]/85 hover:shadow-[inset_3px_0_0_#2356D8] sm:flex-row sm:items-center sm:gap-4 sm:px-5"
                  >
                    <div className="min-w-0 w-full sm:flex-1">
                      <div className="flex items-start gap-1.5 sm:items-center sm:gap-2">
                        {art.unread && (
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8] sm:mt-0" />
                        )}
                        {art.pinned && (
                          <span className="mt-0.5 shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8] sm:mt-0">
                            置顶
                          </span>
                        )}
                        <span className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900 group-hover:text-[#2356D8] sm:line-clamp-1">
                          {art.title}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 sm:line-clamp-1">
                        {art.summary}
                      </p>
                    </div>
                    <div className="flex w-full shrink-0 items-center justify-between gap-3 text-[11.5px] text-slate-400 sm:w-auto sm:justify-end sm:gap-4 sm:text-xs">
                      <span className="text-slate-500">{art.author}</span>
                      <div className="flex items-center gap-2 sm:gap-3">
                        <span className="tabular-nums">{art.date}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                      </div>
                    </div>
                  </motion.button>
                ))
              )}
            </motion.div>
          </AnimatePresence>
        </SurfaceCard>
      </div>

      {/* 资讯阅读抽屉：支持上一篇/下一篇翻阅与自动已读回执 */}
      <Drawer
        open={Boolean(readingArticle)}
        onClose={() => setReadingArticleId(null)}
        title={readingArticle?.title || ''}
        subtitle={
          readingArticle
            ? `${readingArticle.author} · ${readingArticle.date} · 阅读 ${readingArticle.views} 次`
            : ''
        }
        badge={
          readingArticle ? (
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                {readingArticle.category}
              </span>
              {!readingArticle.unread && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                <CheckCircle2 className="h-3 w-3" />
                已阅
              </span>}
            </div>
          ) : undefined
        }
        tone="brand"
        widthClass="max-w-2xl"
        headerExtra={
          readingArticle ? (
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard
                  .writeText(`${readingArticle.title} - ${window.location.href}`);
                  pushToast('已复制链接', 'info');
                } catch {
                  pushToast('复制失败', 'error');
                }
              }}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
              title="复制链接"
            >
              <Copy className="h-4 w-4" />
            </button>
          ) : null
        }
        footer={
          readingArticle ? (
            <div className="flex w-full items-center justify-between gap-2 pb-[env(safe-area-inset-bottom)] text-xs">
              <button
                type="button"
                disabled={!prevArticle}
                onClick={() => prevArticle && void openArticle(prevArticle, -1)}
                className="oa-btn-ghost min-h-[38px] max-w-[42%] px-3 text-xs disabled:opacity-40 sm:h-8 sm:min-h-0"
                title={prevArticle?.title}
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate sm:hidden">{prevArticle ? '上一篇' : '第一篇'}</span>
                <span className="hidden truncate sm:inline">
                  {prevArticle ? `上一篇：${prevArticle.title}` : '已是第一篇'}
                </span>
              </button>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                {readingIdx + 1} / {effectiveArticles.length}
              </span>
              <button
                type="button"
                disabled={!nextArticle}
                onClick={() => nextArticle && void openArticle(nextArticle, 1)}
                className="oa-btn-ghost min-h-[38px] max-w-[42%] px-3 text-xs disabled:opacity-40 sm:h-8 sm:min-h-0"
                title={nextArticle?.title}
              >
                <span className="truncate sm:hidden">{nextArticle ? '下一篇' : '最后一篇'}</span>
                <span className="hidden truncate sm:inline">
                  {nextArticle ? `下一篇：${nextArticle.title}` : '已是最后一篇'}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          ) : null
        }
      >
        <AnimatePresence mode="wait" custom={articleDir} initial={false}>
          {readingArticle && (
            <motion.div
              key={readingArticle.id}
              custom={articleDir}
              initial={{ opacity: 0, x: articleDir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: articleDir * -20 }}
              transition={{ duration: 0.2, ease: PORTAL_EASE }}
              className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5"
            >
              <h3 className="mb-3 text-[16px] font-bold leading-snug text-slate-900 sm:hidden">
                {readingArticle.title}
              </h3>
              <div className="rounded-r-lg border-l-[3px] border-[#2356D8] bg-[#F5F8FF] px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700 sm:text-xs">
                <span className="mr-1.5 font-semibold text-[#1D46B8]">摘要：</span>
                {readingArticle.summary}
              </div>
              <div className="mt-4 space-y-3 border-t border-[#EDF2F7] pt-4 text-[15px] leading-[1.85] text-slate-800 sm:text-sm sm:leading-7">
                {readingArticle.content
                  .split(/\n+/)
                  .filter((p) => p.trim().length > 0)
                  .map((para, pIdx) => (
                    <p key={pIdx}>{para}</p>
                  ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Drawer>
    </PageShell>
  );
};
