import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { Drawer, DrawerSection } from '@/components/common/Drawer';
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
  PageShell,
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
    bar: 'bg-[#2356D8]',
    valueColor: 'text-[#2356D8]',
    chip: 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70',
    Icon: Target,
  },
  {
    key: 'strategic' as const,
    hex: '#0F8A5F',
    bar: 'bg-[#0F8A5F]',
    valueColor: 'text-[#0F8A5F]',
    chip: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70',
    Icon: Sparkles,
  },
  {
    key: 'collection' as const,
    hex: '#D97706',
    bar: 'bg-[#D97706]',
    valueColor: 'text-[#B45309]',
    chip: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/70',
    Icon: Wallet,
  },
];

export const EnterprisePortalPage: React.FC = () => {
  const navigate = useNavigate();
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

  const [period, setPeriod] = useState<PortalPeriod>('year');
  const [rankTab, setRankTab] = useState<'personal' | 'team'>('personal');
  const [rankDisplayMode, setRankDisplayMode] = useState<'chart' | 'list'>('chart');
  const [infoTab, setInfoTab] = useState<InfoArticle['category']>('公司公告');
  const [readingArticleId, setReadingArticleId] = useState<string | null>(null);
  const [remoteOverview, setRemoteOverview] = useState<PortalOverviewData | null>(null);
  const [annualRates, setAnnualRates] = useState<{ sales: number; strategic: number } | null>(null);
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

  // remote 模式优先拉取远程接口，异常优雅兜底
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    synergyApi
      .getPortalOverview(period, localOverview, controller.signal)
      .then((res) => {
        if (!active) return;
        if (res.source === 'remote' && res.data.metrics.length > 0) {
          setRemoteOverview(res.data);
          if (period === 'year') {
            const salesMetric = res.data.metrics.find((m) => m.key === 'sales');
            const strategicMetric = res.data.metrics.find((m) => m.key === 'strategic');
            const sRate = salesMetric
              ? computeUnifiedRate(salesMetric.actualWan, salesMetric.targetWan, salesMetric.rate)
              : 0;
            const stRate = strategicMetric
              ? computeUnifiedRate(
                  strategicMetric.actualWan,
                  strategicMetric.targetWan,
                  strategicMetric.rate
                )
              : 0;
            setAnnualRates({ sales: sRate, strategic: stRate });
          }
        } else {
          setRemoteOverview(null);
          if (period === 'year') {
            const salesMetric = localOverview.metrics.find((m) => m.key === 'sales');
            const strategicMetric = localOverview.metrics.find((m) => m.key === 'strategic');
            const sRate = salesMetric
              ? computeUnifiedRate(salesMetric.actualWan, salesMetric.targetWan, salesMetric.rate)
              : 0;
            const stRate = strategicMetric
              ? computeUnifiedRate(
                  strategicMetric.actualWan,
                  strategicMetric.targetWan,
                  strategicMetric.rate
                )
              : 0;
            setAnnualRates({ sales: sRate, strategic: stRate });
          }
          if (res.source === 'fallback' && res.fallbackReason) {
            pushToast(`门户数据已切换本地展示（${res.fallbackReason}）`, 'info');
          }
        }
      })
      .catch(() => {
        // 取消请求时静默忽略
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [period, localOverview, pushToast, computeUnifiedRate]);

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
    const sourceList =
      remoteOverview?.articles && remoteOverview.articles.length > 0
        ? remoteOverview.articles
        : articles;
    const liveSalesRate =
      annualRates?.sales ?? activeOverview.metrics.find((m) => m.key === 'sales')?.rate ?? 0;
    const liveStrategicRate =
      annualRates?.strategic ??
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
        summary,
        content,
      };
    });
  }, [remoteOverview?.articles, articles, annualRates, activeOverview.metrics, localReadIds]);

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
        left: 8,
        right: 40,
        top: 40,
        bottom: 14,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        min: 0,
        max: axisMax,
        interval: 50,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          formatter: '{value}%',
          color: OA_CHART_COLORS.muted,
          fontSize: 11,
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
          fontSize: 12,
          fontWeight: 500,
          width: 96,
          overflow: 'truncate',
          margin: 12,
        },
      },
      series: [
        {
          name: '完成率',
          type: 'bar',
          z: 3,
          barWidth: rankingItems.length <= 2 ? 22 : rankingItems.length > 6 ? 13 : 16,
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
            distance: 8,
            formatter: (params: unknown) => {
              const val = Number((params as { value?: unknown })?.value ?? 0);
              return formatSafePercent(val, 1);
            },
            fontSize: 11.5,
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
                  align: rankingMean < axisMax * 0.18 ? 'left' : 'center',
                  distance: [0, 6],
                  formatter: meanLabelText,
                  backgroundColor: '#ECFDF5',
                  borderColor: '#A7F3D0',
                  borderWidth: 1,
                  borderRadius: 6,
                  padding: [3, 8],
                  color: '#0F8A5F',
                  fontSize: 11,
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
                    : hGradient('#CBD5E1', '#94A3B8'),
              },
            };
          }),
        },
      ],
    };
  }, [rankingItems, rankingMean, rankTab]);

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
    (art: InfoArticle) => {
      setLocalReadIds((prev) => ({ ...prev, [art.id]: true }));
      markArticleRead(art.id);
      setReadingArticleId(art.id);
      void synergyApi.markArticleRead(art.id);
    },
    [markArticleRead]
  );

  // 抽屉开启时支持键盘左右方向键流畅翻篇
  useEffect(() => {
    if (!readingArticle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && prevArticle) {
        e.preventDefault();
        openArticle(prevArticle);
      } else if (e.key === 'ArrowRight' && nextArticle) {
        e.preventDefault();
        openArticle(nextArticle);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readingArticle, prevArticle, nextArticle, openArticle]);

  return (
    <PageShell>
      {/* 紧凑单行快捷状态与周期工具栏 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => navigate('/workflow-center/my-unfinished-workitem')}
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 font-medium text-[#BE123C] ring-1 ring-inset ring-rose-200/80 transition hover:bg-rose-100"
          >
            <span>待办</span>
            <strong className="font-semibold tabular-nums">{effectiveTodoCount}</strong>
          </button>
          <button
            type="button"
            onClick={() => navigate('/workflow-center/my-unread-workitem')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-1 font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#E0E9FF]"
          >
            <span>待阅</span>
            <strong className="font-semibold tabular-nums">{effectiveUnreadCount}</strong>
          </button>
          <button
            type="button"
            onClick={() => navigate('/application/sales/projectManage')}
            className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-1 font-medium text-slate-700 ring-1 ring-inset ring-[#DCE3EE] transition hover:bg-[#E7EDF5] hover:text-slate-900"
          >
            项目管道
            <ArrowUpRight className="h-3 w-3 text-slate-500" />
          </button>
        </div>

        <div className="flex items-center gap-2.5">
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
            className="oa-btn-primary h-8 px-3.5 text-xs"
          >
            处理待办
          </button>
        </div>
      </FilterToolbar>

      {/* 核心目标三率指标带（严格除零保护，分母为 0 恒显 0.0%） */}
      <div className="grid grid-cols-1 gap-3.5 px-4 pt-4 md:grid-cols-3 lg:px-6">
        {activeOverview.metrics.map((m, idx) => {
          const visual = METRIC_VISUALS[idx] || METRIC_VISUALS[0];
          const MetricIcon = visual.Icon;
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
            <button
              key={m.key}
              type="button"
              onClick={() => navigate(m.to)}
              className="group relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white p-4 pl-5 text-left shadow-card transition-all duration-150 hover:border-[#9BB8FD] hover:shadow-card-hover"
            >
              <span
                className={`absolute bottom-3.5 left-0 top-3.5 w-[3px] rounded-r-full ${visual.bar}`}
                aria-hidden="true"
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-500">{m.title}</span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-slate-700 ring-1 ring-inset ring-[#DCE3EE]">
                    {actualPrefix} ¥{actualDisplay}万
                  </span>
                  <span className={`flex h-6 w-6 items-center justify-center rounded-md ${visual.chip}`}>
                    <MetricIcon className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <div>
                  <span
                    className={`tabular-nums text-[26px] font-bold leading-none tracking-tight ${visual.valueColor}`}
                  >
                    {formatSafePercent(m.rate, 1)}
                  </span>
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-medium tabular-nums text-slate-400">
                    <span>{targetLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                  </div>
                </div>
                <Sparkline data={m.sparkline} color={visual.hex} width={88} height={30} />
              </div>
              <BulletBar
                value={m.rate}
                target={100}
                color={visual.hex}
                animateKey={`${period}-${m.key}`}
                className="mt-3"
              />
            </button>
          );
        })}
      </div>

      <div className="space-y-4 p-4 pt-4 lg:p-6 lg:pt-4">
        {/* 目标完成排名 + 案例与知识库 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="目标完成排名"
            icon={<Trophy className="h-3.5 w-3.5" />}
            tone="brand"
            extra={
              <div className="flex items-center gap-2">
                <SegmentedTabs
                  layoutId="portal-rank-pill"
                  value={rankTab}
                  onChange={(v) => setRankTab(v as 'personal' | 'team')}
                  options={[
                    { value: 'personal', label: '个人' },
                    { value: 'team', label: '团队' },
                  ]}
                />
                <div className="inline-flex items-center rounded-lg bg-[#EEF2F7] p-0.5">
                  <button
                    type="button"
                    onClick={() => setRankDisplayMode('chart')}
                    title="均值对比柱图"
                    className={`flex h-6 w-6 items-center justify-center rounded-[6px] transition ${
                      rankDisplayMode === 'chart'
                        ? 'bg-white text-[#2356D8] shadow-sm ring-1 ring-[#C7D8FE]'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRankDisplayMode('list')}
                    title="榜单列表"
                    className={`flex h-6 w-6 items-center justify-center rounded-[6px] transition ${
                      rankDisplayMode === 'list'
                        ? 'bg-white text-[#2356D8] shadow-sm ring-1 ring-[#C7D8FE]'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <AlignLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            }
            className="lg:col-span-7"
          >
            {rankDisplayMode === 'chart' ? (
              <div>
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
                  key={`portal-rank-chart-${period}-${rankTab}`}
                  option={rankingChartOption}
                  height={Math.max(244, rankingItems.length * 38 + 54)}
                  empty={rankingItems.length === 0}
                  emptyText="暂无目标排名数据"
                  onEvents={rankingChartEvents}
                />
              </div>
            ) : (
              <BenchmarkRankChart
                items={rankingItems}
                variant="attainment"
                showAvatar={rankTab === 'personal'}
                animateKey={`${period}-${rankTab}`}
                onItemClick={() => navigate('/application/analysis/salesBoardQuarterlyStatistics')}
              />
            )}
          </SurfaceCard>

          <SurfaceCard
            title="案例与知识库"
            icon={<BookOpen className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              <button
                type="button"
                onClick={() => navigate('/application/synergy/application-list/lx_info_release')}
                className="inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
              >
                全部 <ChevronRight className="h-3.5 w-3.5" />
              </button>
            }
            className="lg:col-span-5"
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
                    className="group block w-full py-2.5 text-left first:pt-0 last:pb-0"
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
                    <div className="mt-1.5 text-[13.5px] font-semibold text-slate-900 transition-colors group-hover:text-[#2356D8]">
                      {art.title}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{art.summary}</p>
                  </button>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>

        {/* 企业资讯栏目 */}
        <SurfaceCard
          title="企业资讯"
          icon={<Newspaper className="h-3.5 w-3.5" />}
          tone="amber"
            extra={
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
            }
          noPadding
        >
          <div className="divide-y divide-[#EDF2F7]">
            {activeInfoList.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">该栏目暂无资讯</div>
            ) : (
              activeInfoList.map((art) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => openArticle(art)}
                  className="group flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition hover:bg-[#F5F8FF]/85"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {art.unread && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />
                      )}
                      {art.pinned && (
                        <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                          置顶
                        </span>
                      )}
                      <span className="truncate text-[13.5px] font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {art.title}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{art.summary}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 text-xs text-slate-400">
                    <span className="hidden text-slate-500 sm:inline">{art.author}</span>
                    <span className="tabular-nums">{art.date}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                  </div>
                </button>
              ))
            )}
          </div>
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
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                <CheckCircle2 className="h-3 w-3" />
                已阅
              </span>
            </div>
          ) : undefined
        }
        tone="brand"
        widthClass="max-w-2xl"
        headerExtra={
          readingArticle ? (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(`${readingArticle.title} - ${window.location.href}`)
                  .catch(() => {});
                pushToast('已复制链接', 'info');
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
            <div className="flex w-full items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={!prevArticle}
                onClick={() => prevArticle && openArticle(prevArticle)}
                className="oa-btn-ghost h-8 max-w-[40%] text-xs disabled:opacity-40"
                title={prevArticle?.title}
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {prevArticle ? `上一篇：${prevArticle.title}` : '已是第一篇'}
                </span>
              </button>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                {readingIdx + 1} / {effectiveArticles.length}
              </span>
              <button
                type="button"
                disabled={!nextArticle}
                onClick={() => nextArticle && openArticle(nextArticle)}
                className="oa-btn-ghost h-8 max-w-[40%] text-xs disabled:opacity-40"
                title={nextArticle?.title}
              >
                <span className="truncate">
                  {nextArticle ? `下一篇：${nextArticle.title}` : '已是最后一篇'}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          ) : null
        }
      >
        {readingArticle && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/65 px-4 py-3 text-xs leading-relaxed text-slate-700">
              <span className="mr-1.5 font-semibold text-[#1D46B8]">摘要：</span>
              {readingArticle.summary}
            </div>
            <DrawerSection title="正文" icon={<BookOpen className="h-3.5 w-3.5" />} tone="brand">
              <div className="whitespace-pre-line text-sm leading-7 text-slate-800">
                {readingArticle.content}
              </div>
            </DrawerSection>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
