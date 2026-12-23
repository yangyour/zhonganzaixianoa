import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Copy,
  Newspaper,
  Sparkles,
  Target,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  hGradient,
} from '@/components/common/EChart';
import { Drawer } from '@/components/common/Drawer';
import { BulletBar, Sparkline } from '@/components/ui/DataVizKit';
import {
  FilterToolbar,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import type { InfoArticle } from '@/types/oa';

const PORTAL_INFO_TABS: InfoArticle['category'][] = [
  '公司公告',
  '公司制度',
  '行政服务',
  '公司文化与员工文采',
  '业务流程',
  '行业信息资讯',
];

export const EnterprisePortalPage: React.FC = () => {
  const navigate = useNavigate();
  const { todoCount, unreadCount, articles, hubData, channels, markArticleRead, pushToast } = useOAStore();
  const [period, setPeriod] = useState<'year' | 'quarter'>('year');
  const [rankTab, setRankTab] = useState<'personal' | 'team'>('personal');
  const [infoTab, setInfoTab] = useState<InfoArticle['category']>('公司公告');
  const [readingArticleId, setReadingArticleId] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const contracts = hubData.salesContracts || [];
    const liveSignedWan = contracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000;
    const liveReceivedWan =
      contracts.reduce(
        (s, c) => s + (c.receivedAmount ?? Math.round(((c.amount || 0) * (c.progress || 0)) / 100)),
        0
      ) / 10000;
    const channelWan = channels.reduce((s, c) => s + c.actualAmount, 0);

    // 动态联动销售签约达成率与回款达成率（新增合同或回款核销后门户实时跃动）
    const yearSalesRate = Number((((6322 + liveSignedWan + channelWan) / 11800) * 100).toFixed(2));
    const yearCollectRate = Number(
      (((3900 + liveReceivedWan) / (5600 + liveSignedWan)) * 100).toFixed(2)
    );
    const quarterSalesRate = Number((yearSalesRate * 1.09).toFixed(2));
    const quarterCollectRate = Number(Math.min(100, yearCollectRate + 5.3).toFixed(2));

    if (period === 'year') {
      return [
        {
          title: '销售目标完成率',
          value: yearSalesRate,
          hex: '#2356D8',
          color: 'bg-[#2356D8]',
          valueColor: 'text-[#2356D8]',
          yoy: '+18.4%',
          mom: '+6.2%',
          sparkline: [68, 76, 84, 92, 104, yearSalesRate],
          to: '/application/analysis/salesBoardQuarterlyStatistics',
        },
        {
          title: '战略产品完成率',
          value: 180.88,
          hex: '#0F8A5F',
          color: 'bg-[#0F8A5F]',
          valueColor: 'text-[#0F8A5F]',
          yoy: '+42.6%',
          mom: '+11.5%',
          sparkline: [94, 118, 136, 152, 168, 180.9],
          to: '/application/analysis/strategicProductsStatistics',
        },
        {
          title: '回款目标完成率',
          value: yearCollectRate,
          hex: '#D97706',
          color: 'bg-[#D97706]',
          valueColor: 'text-[#B45309]',
          yoy: '+9.3%',
          mom: '+4.1%',
          sparkline: [42, 48, 53, 59, 64, yearCollectRate],
          to: '/application/commerce/contractsOverview',
        },
      ];
    }
    return [
      {
        title: '季度销售完成率',
        value: quarterSalesRate,
        hex: '#2356D8',
        color: 'bg-[#2356D8]',
        valueColor: 'text-[#2356D8]',
        yoy: '+22.1%',
        mom: '+9.4%',
        sparkline: [82, 91, 99, 108, 116, quarterSalesRate],
        to: '/application/analysis/salesBoardQuarterlyStatistics',
      },
      {
        title: '季度战略产品率',
        value: 196.4,
        hex: '#0F8A5F',
        color: 'bg-[#0F8A5F]',
        valueColor: 'text-[#0F8A5F]',
        yoy: '+51.2%',
        mom: '+14.8%',
        sparkline: [112, 134, 151, 169, 184, 196.4],
        to: '/application/analysis/strategicProductsStatistics',
      },
      {
        title: '季度回款完成率',
        value: quarterCollectRate,
        hex: '#D97706',
        color: 'bg-[#D97706]',
        valueColor: 'text-[#B45309]',
        yoy: '+12.4%',
        mom: '+5.8%',
        sparkline: [49, 54, 60, 65, 70, quarterCollectRate],
        to: '/application/commerce/contractsOverview',
      },
    ];
  }, [period, hubData.salesContracts, channels]);

  const rankingOption: EChartsOption = useMemo(() => {
    const names =
      rankTab === 'personal'
        ? ['王海洋', '陈志远', '吴思琪', '刘思远', '向望俊', '周宇航']
        : ['大客户销售部', '销售一部', '客户经营部', '软件开发部'];
    const values =
      rankTab === 'personal'
        ? [134.2, 126.8, 114.5, 102.4, 98.6, 86.2]
        : [128.4, 119.2, 108.6, 91.5];
    const meanVal = rankTab === 'personal' ? 110.4 : 111.9;
    const axisMax = 150;

    return {
      tooltip: createRichAxisTooltip({
        unit: '%',
        pointerType: 'none',
        valueFormatter: (v) => `${v.toFixed(1)}%`,
        footerFormatter: (items) => {
          const val = Number(items[0]?.value ?? 0);
          const diff = val - meanVal;
          const sign = diff >= 0 ? '+' : '';
          const tone = diff >= 0 ? '#0F8A5F' : '#B45309';
          const bg = diff >= 0 ? '#ECFDF5' : '#FFFBEB';
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
            <span style="color:#64748B;">对比均值 (${meanVal}%)</span>
            <span style="background:${bg};color:${tone};padding:1px 7px;border-radius:999px;font-weight:600;font-variant-numeric:tabular-nums;">${sign}${diff.toFixed(1)}%</span>
          </div>`;
        },
      }),
      grid: { left: 8, right: 54, top: 30, bottom: 4, containLabel: true },
      xAxis: {
        type: 'value',
        max: axisMax,
        interval: 30,
        axisLabel: { formatter: '{value}%', color: OA_CHART_COLORS.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: names,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          margin: 12,
          formatter: (name: string, index: number) => {
            const r = index + 1;
            const styleKey = r === 1 ? 'r1' : r === 2 ? 'r2' : r === 3 ? 'r3' : 'rn';
            return `{${styleKey}|${r}}  {lbl|${name}}`;
          },
          rich: {
            r1: {
              width: 18,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#2356D8',
              color: '#FFFFFF',
              fontSize: 10.5,
              fontWeight: 700,
            },
            r2: {
              width: 18,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#EEF3FF',
              color: '#1D46B8',
              fontSize: 10.5,
              fontWeight: 700,
            },
            r3: {
              width: 18,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#ECFDF5',
              color: '#0F8A5F',
              fontSize: 10.5,
              fontWeight: 700,
            },
            rn: {
              width: 18,
              height: 18,
              lineHeight: 18,
              align: 'center',
              borderRadius: 5,
              backgroundColor: '#F1F5F9',
              color: '#64748B',
              fontSize: 10.5,
              fontWeight: 600,
            },
            lbl: {
              color: OA_CHART_COLORS.ink,
              fontSize: 12,
              fontWeight: 500,
            },
          },
        },
      },
      series: [
        {
          name: '达成率',
          type: 'bar',
          barWidth: 13,
          showBackground: true,
          backgroundStyle: { color: '#F1F5F9', borderRadius: 7 },
          data: values.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: 7,
              color:
                i === 0
                  ? hGradient('#1B44B0', '#4C7CF3')
                  : i === 1
                  ? hGradient('#3867E2', '#7BA2FA')
                  : i === 2
                  ? hGradient('#0F8A5F', '#2DB887')
                  : hGradient('#94A3B8', '#CBD5E1'),
            },
          })),
          label: {
            show: true,
            position: 'right',
            distance: 8,
            formatter: '{c}%',
            color: OA_CHART_COLORS.ink,
            fontSize: 11.5,
            fontWeight: 600,
          },
          emphasis: {
            itemStyle: { shadowBlur: 10, shadowColor: 'rgba(35, 86, 216, 0.2)' },
          },
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            label: {
              position: 'start',
              distance: 8,
              formatter: `均值 ${meanVal}%`,
              color: '#1D46B8',
              backgroundColor: '#EEF3FF',
              borderColor: '#C7D8FE',
              borderWidth: 1,
              borderRadius: 99,
              padding: [3, 8],
              fontSize: 10.5,
              fontWeight: 600,
            },
            lineStyle: { color: '#94A3B8', type: 'dashed', width: 1.2 },
            data: [{ xAxis: meanVal }],
          },
        },
      ],
    };
  }, [rankTab]);

  const casesAndWiki = useMemo(
    () => articles.filter((a) => a.category === '公司案例集' || a.category === '知识库'),
    [articles]
  );

  const activeInfoList = useMemo(
    () => articles.filter((a) => a.category === infoTab),
    [articles, infoTab]
  );

  const readingArticle = useMemo(
    () => articles.find((a) => a.id === readingArticleId) || null,
    [articles, readingArticleId]
  );

  const readingIdx = readingArticle ? articles.findIndex((a) => a.id === readingArticle.id) : -1;

  const openArticle = (art: InfoArticle) => {
    markArticleRead(art.id);
    setReadingArticleId(art.id);
  };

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
            <strong className="tabular-nums font-semibold">{todoCount}</strong>
          </button>
          <button
            type="button"
            onClick={() => navigate('/workflow-center/my-unread-workitem')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-1 font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#E0E9FF]"
          >
            <span>待阅</span>
            <strong className="tabular-nums font-semibold">{unreadCount}</strong>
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
            onChange={(v) => setPeriod(v as 'year' | 'quarter')}
            options={[
              { value: 'year', label: '本年' },
              { value: 'quarter', label: '本季' },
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

      {/* 商业化核心目标指标带 */}
      <div className="grid grid-cols-1 gap-3.5 px-6 pt-4 md:grid-cols-3">
        {metrics.map((m, idx) => {
          const MetricIcon = idx === 0 ? Target : idx === 1 ? Sparkles : Wallet;
          const chipCls =
            idx === 0
              ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70'
              : idx === 1
              ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70'
              : 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/70';
          return (
            <button
              key={m.title}
              type="button"
              onClick={() => navigate(m.to)}
              className="group relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white p-4 pl-5 text-left shadow-card transition-all duration-150 hover:border-[#9BB8FD] hover:shadow-card-hover"
            >
              <span
                className={`absolute bottom-3.5 left-0 top-3.5 w-[3px] rounded-r-full ${m.color}`}
                aria-hidden="true"
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-500">{m.title}</span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                    同比 {m.yoy}
                  </span>
                  <span className={`flex h-6 w-6 items-center justify-center rounded-md ${chipCls}`}>
                    <MetricIcon className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <div>
                  <span className={`tabular-nums text-[26px] font-bold leading-none tracking-tight ${m.valueColor}`}>
                    {m.value.toFixed(2)}%
                  </span>
                  <div className="mt-1 inline-flex items-center gap-1 pl-2 text-xs font-medium tabular-nums text-slate-400">
                    环比 {m.mom}
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2356D8]" />
                  </div>
                </div>
                <Sparkline data={m.sparkline} color={m.hex} width={88} height={30} />
              </div>
              <BulletBar
                value={m.value}
                target={100}
                color={m.hex}
                animateKey={`${period}-${m.title}`}
                className="mt-3"
              />
            </button>
          );
        })}
      </div>

      <div className="space-y-4 p-6 pt-4">
        {/* 排名图表 + 案例知识 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SurfaceCard
            title="目标完成排名"
            icon={<Trophy className="h-3.5 w-3.5" />}
            tone="brand"
            extra={
              <SegmentedTabs
                layoutId="portal-rank-pill"
                value={rankTab}
                onChange={(v) => setRankTab(v as 'personal' | 'team')}
                options={[
                  { value: 'personal', label: '个人' },
                  { value: 'team', label: '团队' },
                ]}
              />
            }
            className="lg:col-span-7"
          >
            <EChart option={rankingOption} height={240} />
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
              {casesAndWiki.map((art) => (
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
              ))}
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
              options={PORTAL_INFO_TABS.map((cat) => ({ value: cat, label: cat }))}
            />
          }
          noPadding
        >
          <div className="divide-y divide-[#EDF2F7]">
            {activeInfoList.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => openArticle(art)}
                className="group flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition hover:bg-[#F5F8FF]/85"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {art.unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2356D8]" />}
                    <span className="truncate text-[13.5px] font-semibold text-slate-900 group-hover:text-[#2356D8]">
                      {art.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{art.summary}</p>
                </div>
                <div className="flex shrink-0 items-center gap-4 text-xs text-slate-400">
                  <span className="hidden sm:inline text-slate-500">{art.author}</span>
                  <span className="tabular-nums">{art.date}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#2356D8]" />
                </div>
              </button>
            ))}
          </div>
        </SurfaceCard>
      </div>

      <Drawer
        open={Boolean(readingArticle)}
        onClose={() => setReadingArticleId(null)}
        title={readingArticle?.title || ''}
        subtitle={
          readingArticle
            ? `${readingArticle.category} · ${readingArticle.author} · ${readingArticle.date} · 阅读 ${readingArticle.views}`
            : ''
        }
        widthClass="max-w-2xl"
        headerExtra={
          readingArticle ? (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(`${readingArticle.title} - ${window.location.href}`).catch(() => {});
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
            <div className="flex w-full items-center justify-between text-xs">
              <button
                type="button"
                disabled={readingIdx <= 0}
                onClick={() => readingIdx > 0 && openArticle(articles[readingIdx - 1])}
                className="oa-btn-ghost h-8 text-xs disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                上一篇
              </button>
              <button
                type="button"
                disabled={readingIdx >= articles.length - 1}
                onClick={() => readingIdx < articles.length - 1 && openArticle(articles[readingIdx + 1])}
                className="oa-btn-ghost h-8 text-xs disabled:opacity-40"
              >
                下一篇
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null
        }
      >
        {readingArticle && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#C7D8FE] bg-[#EEF3FF]/60 px-4 py-3 text-xs leading-relaxed text-slate-700">
              {readingArticle.summary}
            </div>
            <div className="whitespace-pre-line text-sm leading-7 text-slate-800">
              {readingArticle.content}
            </div>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
