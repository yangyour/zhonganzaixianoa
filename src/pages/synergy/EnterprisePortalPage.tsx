import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { BulletBar, Sparkline } from '@/components/ui/DataVizKit';
import { BenchmarkRankChart, type BenchmarkRankItem } from '@/components/ui/BenchmarkRankChart';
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
  const {
    todoCount,
    unreadCount,
    articles,
    hubData,
    channels,
    salesTargets,
    targetRatios,
    markArticleRead,
    pushToast,
  } = useOAStore();
  const [period, setPeriod] = useState<'year' | 'quarter'>('year');
  const [rankTab, setRankTab] = useState<'personal' | 'team'>('personal');
  const [infoTab, setInfoTab] = useState<InfoArticle['category']>('公司公告');
  const [readingArticleId, setReadingArticleId] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const allContracts = hubData.salesContracts || [];
    const periodContracts =
      period === 'quarter'
        ? allContracts.filter((c) => c.date >= '2026-10-01')
        : allContracts;
    const qRatio = period === 'quarter' ? (targetRatios.q4 || 40) / 100 : 1;

    const totalTargetWan = Math.max(
      1,
      salesTargets.reduce((s, t) => s + t.productTargetWan + t.renewTargetWan, 0) * qRatio
    );
    const strategicTargetWan = Math.max(
      1,
      salesTargets.reduce((s, t) => s + t.strategicTargetWan, 0) * qRatio
    );
    const channelWan = channels.reduce((s, c) => s + c.actualAmount, 0) * (period === 'quarter' ? 0.35 : 1);
    const signedWan = periodContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000 + channelWan;
    const strategicBrands = new Set(['深信服', '华为', '长亭', '安恒']);
    const strategicSignedWan =
      periodContracts
        .filter((c) => strategicBrands.has(c.brand || ''))
        .reduce((s, c) => s + (c.amount || 0), 0) /
        10000 +
      channelWan * 0.45;
    const receivedWan =
      periodContracts.reduce(
        (s, c) => s + (c.receivedAmount ?? Math.round(((c.amount || 0) * (c.progress || 0)) / 100)),
        0
      ) / 10000;
    const contractTotalWan = Math.max(
      1,
      periodContracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000
    );

    const salesRate = Number(((signedWan / totalTargetWan) * 100).toFixed(1));
    const strategicRate = Number(((strategicSignedWan / strategicTargetWan) * 100).toFixed(1));
    const collectRate = Number(((receivedWan / contractTotalWan) * 100).toFixed(1));

    return [
      {
        title: period === 'year' ? '销售目标完成率' : '本季销售完成率',
        value: salesRate,
        hex: '#2356D8',
        color: 'bg-[#2356D8]',
        valueColor: 'text-[#2356D8]',
        yoy: `¥${Math.round(signedWan).toLocaleString('zh-CN')}万`,
        mom: `目标 ¥${Math.round(totalTargetWan).toLocaleString('zh-CN')}万`,
        sparkline: [
          Math.round(salesRate * 0.45),
          Math.round(salesRate * 0.58),
          Math.round(salesRate * 0.72),
          Math.round(salesRate * 0.84),
          Math.round(salesRate * 0.93),
          salesRate,
        ],
        to: '/application/analysis/salesBoardQuarterlyStatistics',
      },
      {
        title: period === 'year' ? '战略产品完成率' : '本季战略产品率',
        value: strategicRate,
        hex: '#0F8A5F',
        color: 'bg-[#0F8A5F]',
        valueColor: 'text-[#0F8A5F]',
        yoy: `¥${Math.round(strategicSignedWan).toLocaleString('zh-CN')}万`,
        mom: `目标 ¥${Math.round(strategicTargetWan).toLocaleString('zh-CN')}万`,
        sparkline: [
          Math.round(strategicRate * 0.42),
          Math.round(strategicRate * 0.56),
          Math.round(strategicRate * 0.69),
          Math.round(strategicRate * 0.81),
          Math.round(strategicRate * 0.92),
          strategicRate,
        ],
        to: '/application/analysis/strategicProductsStatistics',
      },
      {
        title: period === 'year' ? '公司回款完成率' : '本季回款完成率',
        value: collectRate,
        hex: '#D97706',
        color: 'bg-[#D97706]',
        valueColor: 'text-[#B45309]',
        yoy: `已回 ¥${Math.round(receivedWan).toLocaleString('zh-CN')}万`,
        mom: `应收 ¥${Math.round(contractTotalWan).toLocaleString('zh-CN')}万`,
        sparkline: [
          Math.round(collectRate * 0.52),
          Math.round(collectRate * 0.64),
          Math.round(collectRate * 0.74),
          Math.round(collectRate * 0.83),
          Math.round(collectRate * 0.91),
          collectRate,
        ],
        to: '/application/commerce/contractsOverview',
      },
    ];
  }, [period, hubData.salesContracts, channels, salesTargets, targetRatios.q4]);

  const rankingItems: BenchmarkRankItem[] = useMemo(() => {
    const allContracts = hubData.salesContracts || [];
    const periodContracts =
      period === 'quarter' ? allContracts.filter((c) => c.date >= '2026-10-01') : allContracts;
    const qRatio = period === 'quarter' ? (targetRatios.q4 || 40) / 100 : 1;

    let rows: BenchmarkRankItem[];
    if (rankTab === 'personal') {
      rows = salesTargets.map((t) => {
        const tgt = Math.max(1, (t.productTargetWan + t.renewTargetWan) * qRatio);
        const directWan =
          periodContracts
            .filter((c) => c.owner === t.owner)
            .reduce((s, c) => s + (c.amount || 0), 0) / 10000;
        const chWan =
          channels.filter((ch) => ch.owner === t.owner).reduce((s, ch) => s + ch.actualAmount, 0) *
          (period === 'quarter' ? 0.35 : 1);
        const act = directWan + chWan;
        return {
          id: `emp-${t.owner}`,
          name: t.owner,
          subtitle: `¥${Math.round(act)}万 / ${Math.round(tgt)}万`,
          value: Number(((act / tgt) * 100).toFixed(1)),
          actualWan: act,
          targetWan: tgt,
        };
      });
    } else {
      const deptMap = new Map<string, { tgt: number; act: number }>();
      for (const t of salesTargets) {
        const key = t.dept.split('（')[0];
        const prev = deptMap.get(key) || { tgt: 0, act: 0 };
        const directWan =
          periodContracts
            .filter((c) => c.owner === t.owner)
            .reduce((s, c) => s + (c.amount || 0), 0) / 10000;
        const chWan =
          channels.filter((ch) => ch.owner === t.owner).reduce((s, ch) => s + ch.actualAmount, 0) *
          (period === 'quarter' ? 0.35 : 1);
        deptMap.set(key, {
          tgt: prev.tgt + (t.productTargetWan + t.renewTargetWan) * qRatio,
          act: prev.act + directWan + chWan,
        });
      }
      rows = Array.from(deptMap.entries()).map(([name, v]) => ({
        id: `dept-${name}`,
        name,
        subtitle: `¥${Math.round(v.act)}万 / ${Math.round(v.tgt)}万`,
        value: Number(((v.act / Math.max(1, v.tgt)) * 100).toFixed(1)),
        actualWan: v.act,
        targetWan: v.tgt,
      }));
    }
    rows.sort((a, b) => b.value - a.value);
    return rows;
  }, [rankTab, period, hubData.salesContracts, channels, salesTargets, targetRatios.q4]);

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
            <BenchmarkRankChart
              items={rankingItems}
              variant="attainment"
              showAvatar={rankTab === 'personal'}
              animateKey={`${period}-${rankTab}`}
              onItemClick={() => navigate('/application/analysis/salesBoardQuarterlyStatistics')}
            />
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
        badge={
          readingArticle ? (
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
              {readingArticle.category}
            </span>
          ) : undefined
        }
        tone="brand"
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
            <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/65 px-4 py-3 text-xs leading-relaxed text-slate-700">
              <span className="mr-1.5 font-semibold text-[#1D46B8]">核心摘要：</span>
              {readingArticle.summary}
            </div>
            <DrawerSection title="正文详情" icon={<BookOpen className="h-3.5 w-3.5" />} tone="brand">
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
