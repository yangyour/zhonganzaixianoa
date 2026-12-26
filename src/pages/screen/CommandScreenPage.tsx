import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  GitMerge,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { EChart, areaFade, hGradient, vGradient } from '@/components/common/EChart';
import { BRAND_CONFIG } from '@/config/brand';
import {
  computeCommandScreenSnapshot,
  getCommandScreenSnapshot,
  type CommandScreenSnapshot,
} from '@/services/api/analyticsKpi.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { getNowDateTimeStr } from '@/utils/date';

const REGIONS = ['全部大区', '华南大区', '华东大区', '华北大区', '西南大区'] as const;

export const CommandScreenPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    channels,
    projects,
    hubData,
    salesTargets,
    liveEvents,
    todoCount,
    isFeatureEnabled,
  } = useOAStore();

  const [nowText, setNowText] = useState(() => getNowDateTimeStr());
  const [darkMode, setDarkMode] = useState(true);
  const [liveOn, setLiveOn] = useState(true);
  const [isFs, setIsFs] = useState(() => Boolean(document.fullscreenElement));
  const [pulseDelta, setPulseDelta] = useState(0);
  const [activeRegion, setActiveRegion] = useState<string>('全部大区');
  const [remoteSnapshot, setRemoteSnapshot] = useState<CommandScreenSnapshot | null>(null);

  useEffect(() => {
    const clock = window.setInterval(() => {
      setNowText(getNowDateTimeStr());
      if (liveOn) {
        setPulseDelta((d) => (d + 1) % 24);
      }
    }, 1500);
    return () => window.clearInterval(clock);
  }, [liveOn]);

  useEffect(() => {
    const onFsChange = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const localSnapshot = useMemo(
    () =>
      computeCommandScreenSnapshot({
        activeRegion,
        pulseDelta,
        channels,
        projects,
        salesContracts: hubData.salesContracts || [],
        projectDeliveries: hubData.projectDelivery || [],
        salesTargets,
        liveEvents,
        todoCount,
        isFeatureEnabled,
      }),
    [
      activeRegion,
      pulseDelta,
      channels,
      projects,
      hubData.salesContracts,
      hubData.projectDelivery,
      salesTargets,
      liveEvents,
      todoCount,
      isFeatureEnabled,
    ]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteSnapshot(null);
      return;
    }
    const ac = new AbortController();
    getCommandScreenSnapshot(
      {
        activeRegion,
        pulseDelta,
        channels,
        projects,
        salesContracts: hubData.salesContracts || [],
        projectDeliveries: hubData.projectDelivery || [],
        salesTargets,
        liveEvents,
        todoCount,
        isFeatureEnabled,
      },
      ac.signal
    )
      .then((res) => {
        if (res.source === 'remote') setRemoteSnapshot(res.data);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [
    activeRegion,
    pulseDelta,
    channels,
    projects,
    hubData.salesContracts,
    hubData.projectDelivery,
    salesTargets,
    liveEvents,
    todoCount,
    isFeatureEnabled,
  ]);

  const snap = remoteSnapshot ?? localSnapshot;

  const inkPrimary = darkMode ? '#F8FAFC' : '#0F172A';
  const inkMuted = darkMode ? '#94A3B8' : '#64748B';
  const gridLine = darkMode ? 'rgba(148,163,184,0.13)' : '#E2E8F0';

  const gaugeOption: EChartsOption = useMemo(() => {
    const safeAchieve = Number.isFinite(snap.achieveRate) ? Math.max(0, snap.achieveRate) : 0;
    return {
      series: [
        {
          type: 'gauge',
          startAngle: 210,
          endAngle: -30,
          min: 0,
          max: Math.max(140, Math.ceil(safeAchieve / 20) * 20),
          radius: '94%',
          center: ['50%', '58%'],
          progress: {
            show: true,
            width: 15,
            roundCap: true,
            itemStyle: { color: vGradient('#38BDF8', '#2356D8') },
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 15,
              color: [[1, darkMode ? 'rgba(148,163,184,0.16)' : '#E2E8F0']],
            },
          },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: {
            valueAnimation: true,
            offsetCenter: [0, '-6%'],
            formatter: '{value}%',
            fontSize: 30,
            fontWeight: 800,
            color: darkMode ? '#38BDF8' : '#2356D8',
          },
          title: {
            offsetCenter: [0, '26%'],
            fontSize: 11.5,
            color: inkMuted,
          },
          data: [{ value: safeAchieve, name: `${snap.activeRegion}目标达成率` }],
        },
      ],
    };
  }, [snap.achieveRate, snap.activeRegion, darkMode, inkMuted]);

  const trendOption: EChartsOption = useMemo(() => {
    const series: EChartsOption['series'] = [
      {
        name: snap.contractEnabled ? '累计签约' : '商机赢单',
        type: 'line',
        smooth: 0.36,
        symbolSize: 6,
        data: snap.monthlySigned,
        lineStyle: { width: 2.5, color: '#38BDF8' },
        itemStyle: { color: '#38BDF8' },
        areaStyle: { color: areaFade('56, 189, 248', darkMode ? 0.28 : 0.18, 0.01) },
      },
    ];
    if (snap.contractEnabled) {
      series.push({
        name: '实际回款',
        type: 'line',
        smooth: 0.36,
        symbolSize: 6,
        data: snap.monthlyCollected,
        lineStyle: { width: 2.5, color: '#10B981' },
        itemStyle: { color: '#10B981' },
        areaStyle: { color: areaFade('16, 185, 129', darkMode ? 0.24 : 0.14, 0.01) },
      });
    }
    return {
      tooltip: {
        trigger: 'axis',
        backgroundColor: darkMode ? 'rgba(9, 24, 51, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: darkMode ? '#1E3A6D' : '#DCE3EE',
        textStyle: { color: inkPrimary, fontSize: 12 },
      },
      legend: { top: 0, right: 8, textStyle: { color: inkMuted, fontSize: 11 } },
      grid: { left: 10, right: 16, top: 32, bottom: 14, containLabel: true },
      xAxis: {
        type: 'category',
        data: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
        axisLabel: { color: inkMuted, fontSize: 11 },
        axisLine: { lineStyle: { color: gridLine } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: inkMuted, fontSize: 11, formatter: '{value}万' },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      series,
    };
  }, [darkMode, gridLine, inkMuted, inkPrimary, snap.contractEnabled, snap.monthlyCollected, snap.monthlySigned]);

  const dualTrackOption: EChartsOption = useMemo(() => {
    const series: EChartsOption['series'] = [
      {
        name: '直签大客户',
        type: 'bar',
        stack: 'total',
        barMaxWidth: 26,
        data: snap.quarterDirect,
        itemStyle: {
          color: '#2356D8',
          borderRadius: snap.channelEnabled ? [0, 0, 4, 4] : [4, 4, 4, 4],
        },
      },
    ];
    if (snap.channelEnabled) {
      series.push({
        name: '渠道伙伴',
        type: 'bar',
        stack: 'total',
        barMaxWidth: 26,
        data: snap.quarterChannel,
        itemStyle: { color: '#38BDF8', borderRadius: [4, 4, 0, 0] },
      });
    }
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: darkMode ? 'rgba(9, 24, 51, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: darkMode ? '#1E3A6D' : '#DCE3EE',
        textStyle: { color: inkPrimary, fontSize: 12 },
      },
      legend: { bottom: 0, textStyle: { color: inkMuted, fontSize: 11 } },
      grid: { left: 8, right: 12, top: 14, bottom: 28, containLabel: true },
      xAxis: {
        type: 'category',
        data: ['Q1', 'Q2', 'Q3', 'Q4'],
        axisLabel: { color: inkMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: inkMuted, fontSize: 11 },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      series,
    };
  }, [darkMode, gridLine, inkMuted, inkPrimary, snap.channelEnabled, snap.quarterChannel, snap.quarterDirect]);

  const regionBarOption: EChartsOption = useMemo(() => {
    const regions = snap.regionRanking.map((r) => r.region);
    const vals = snap.regionRanking.map((r) => r.amountWan);
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: darkMode ? 'rgba(9, 24, 51, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: darkMode ? '#1E3A6D' : '#DCE3EE',
        textStyle: { color: inkPrimary, fontSize: 12 },
      },
      grid: { left: 6, right: 56, top: 8, bottom: 8, containLabel: true },
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category',
        data: regions,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: inkPrimary, fontSize: 11.5, fontWeight: 600 },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 16,
          cursor: 'pointer',
          data: vals.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: [0, 6, 6, 0],
              color:
                activeRegion === '全部大区' || activeRegion === regions[i]
                  ? hGradient('#2356D8', '#38BDF8')
                  : darkMode
                  ? 'rgba(148,163,184,0.22)'
                  : '#CBD5E1',
            },
          })),
          label: {
            show: true,
            position: 'right',
            formatter: '¥{c}万',
            color: inkMuted,
            fontSize: 11,
            fontWeight: 700,
          },
        },
      ],
    };
  }, [activeRegion, darkMode, inkMuted, inkPrimary, snap.regionRanking]);

  const regionEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name && (REGIONS as readonly string[]).includes(name)) {
          setActiveRegion((prev) => (prev === name ? '全部大区' : name));
        }
      },
    }),
    []
  );

  const panelShell = (extra = '') =>
    `relative overflow-hidden rounded-2xl border p-4 transition-all duration-200 ${
      darkMode
        ? 'border-[#1E3A6D]/75 bg-[#0A1933]/85 backdrop-blur-md shadow-[0_12px_32px_rgba(2,6,23,0.48)] hover:border-sky-400/40'
        : 'border-[#DCE3EE] bg-white/95 backdrop-blur-sm shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-[#B6CBFE]'
    } ${extra}`;

  const kpiCards = [
    {
      label: `${snap.activeRegion}累计签约`,
      val: `¥${snap.grandTotalWan.toLocaleString('zh-CN')}万`,
      trend: snap.isEmptyData ? '0.0%' : `${snap.achieveRate.toFixed(1)}%`,
      sub: snap.targetTotalWan > 0 ? `年度目标 ¥${snap.targetTotalWan.toLocaleString('zh-CN')}万` : '暂未设置目标',
      pct: Math.min(100, Math.max(0, Math.round(snap.achieveRate))),
      accent: 'text-sky-300',
      bar: 'from-[#2356D8] to-[#38BDF8]',
    },
    {
      label: '直签大客户签约',
      val: `¥${snap.directTotalWan.toLocaleString('zh-CN')}万`,
      trend: `${snap.directRatio}%`,
      sub: snap.grandTotalWan > 0 ? `占总盘 ${snap.directRatio}%` : '暂无签约数据',
      pct: snap.directRatio,
      accent: 'text-[#60A5FA]',
      bar: 'from-[#2356D8] to-[#60A5FA]',
    },
    {
      label: snap.channelEnabled ? '渠道代理贡献' : '渠道模块',
      val: snap.channelEnabled ? `¥${snap.channelTotalWan.toLocaleString('zh-CN')}万` : '未启用',
      trend: snap.channelEnabled ? `${snap.channelRatio}%` : '—',
      sub: snap.channelEnabled
        ? `${snap.activeChannelCount} 家活跃渠道伙伴`
        : '当前版本未开启渠道体系',
      pct: snap.channelEnabled ? snap.channelRatio : 0,
      accent: 'text-emerald-400',
      bar: 'from-[#0F8A5F] to-[#34D399]',
    },
    {
      label: snap.contractEnabled ? '合同回款达成率' : '合同回款',
      val: snap.contractEnabled ? `${snap.collectRate.toFixed(1)}%` : '—',
      trend: snap.contractEnabled ? (snap.isEmptyData ? '0.0%' : '正常') : '商机口径',
      sub: snap.contractEnabled
        ? `待收尾款 ¥${snap.uncollectedWan.toFixed(1)}万`
        : '按商机签约口径汇总',
      pct: snap.contractEnabled ? Math.min(100, Math.max(0, Math.round(snap.collectRate))) : 0,
      accent: 'text-amber-300',
      bar: 'from-[#D97706] to-[#FBBF24]',
    },
    {
      label: '在跟项目 / 待审单据',
      val: `${snap.projectCount} / ${snap.todoCount}`,
      trend: snap.todoCount > 0 ? `${snap.todoCount} 待办` : '已清零',
      sub: snap.isEmptyData ? '暂无业务单据' : '全流程实时监测',
      pct: snap.projectCount > 0 ? Math.min(100, Math.round((snap.projectCount / (snap.projectCount + 4)) * 100)) : 0,
      accent: 'text-indigo-300',
      bar: 'from-[#4338CA] to-[#818CF8]',
    },
  ];

  const navShortcuts = [
    { label: '实时进度', path: '/application/analysis/realtimeProgress', icon: Activity, enabled: true },
    { label: '渠道分析', path: '/application/analysis/channelAnalytics', icon: GitMerge, enabled: snap.channelEnabled },
    { label: '经营透视', path: '/application/analysis/salesBoardQuarterlyStatistics', icon: BarChart3, enabled: true },
  ].filter((x) => x.enabled);

  const riskToneClass = (tone: 'rose' | 'amber' | 'sky' | 'emerald') => {
    if (tone === 'rose') return 'bg-rose-500/15 text-rose-400';
    if (tone === 'amber') return 'bg-amber-500/15 text-amber-400';
    if (tone === 'sky') return 'bg-sky-500/15 text-sky-400';
    return 'bg-emerald-500/15 text-emerald-400';
  };

  return (
    <div
      className={`relative flex min-h-screen w-full flex-col overflow-x-hidden transition-colors duration-300 ${
        darkMode
          ? 'cockpit-grid-dark bg-[#050E1F] text-slate-100'
          : 'cockpit-grid-light bg-[#F3F6FA] text-slate-900'
      }`}
    >
      {darkMode && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-72 opacity-55"
          style={{
            background:
              'radial-gradient(ellipse 65% 55% at 50% 0%, rgba(35, 86, 216, 0.34), transparent 72%)',
          }}
        />
      )}

      {/* 大屏顶部指挥栏 */}
      <header
        className={`relative z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b px-6 backdrop-blur-md ${
          darkMode ? 'border-[#1E3A6D]/80 bg-[#07142B]/88' : 'border-[#DCE3EE] bg-white/90'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#2356D8] to-[#38BDF8] text-white shadow-[0_0_20px_rgba(56,189,248,0.35)]">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-[15.5px] font-bold tracking-wide">
              {BRAND_CONFIG.shortName} · 企业经营实时指挥大屏
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-400 ring-1 ring-emerald-500/35">
              <span className={`h-1.5 w-1.5 rounded-full bg-emerald-400 ${liveOn ? 'animate-ping' : ''}`} />
              LIVE
            </span>
            {activeRegion !== '全部大区' && (
              <button
                type="button"
                onClick={() => setActiveRegion('全部大区')}
                className="inline-flex items-center gap-1 rounded-full bg-[#2356D8] px-2.5 py-0.5 text-[10.5px] font-semibold text-white transition hover:bg-[#1B44B0]"
              >
                <span>{activeRegion}</span>
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <div className="mr-1 hidden items-center gap-1.5 xl:flex">
            {navShortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition ${
                    darkMode
                      ? 'border-[#1E3A6D] bg-[#0C1F40] text-slate-300 hover:border-sky-400/50 hover:text-sky-300'
                      : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <span
            className={`hidden rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums md:inline ${
              darkMode
                ? 'border-[#1E3A6D] bg-[#08162E] text-sky-300'
                : 'border-[#DCE3EE] bg-[#F8FAFC] text-[#1D46B8]'
            }`}
          >
            {nowText}
          </span>

          <button
            type="button"
            onClick={() => setLiveOn((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-medium transition ${
              darkMode
                ? 'border-[#1E3A6D] bg-[#0F2347] text-slate-200 hover:border-sky-400/50'
                : 'border-[#CBD5E1] bg-[#F8FAFC] text-slate-700 hover:bg-white'
            }`}
          >
            {liveOn ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{liveOn ? '暂停' : '恢复'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-medium transition ${
              darkMode
                ? 'border-[#1E3A6D] bg-[#0F2347] text-slate-200 hover:border-sky-400/50'
                : 'border-[#CBD5E1] bg-[#F8FAFC] text-slate-700 hover:bg-white'
            }`}
            title="切换暗色 / 亮色模式"
          >
            {darkMode ? (
              <Sun className="h-3.5 w-3.5 text-amber-300" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-[#2356D8]" />
            )}
            <span className="hidden sm:inline">{darkMode ? '浅色投影' : '深蓝暗黑'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
              darkMode
                ? 'border-[#1E3A6D] bg-[#0F2347] text-slate-200 hover:border-sky-400/50'
                : 'border-[#CBD5E1] bg-[#F8FAFC] text-slate-700 hover:bg-white'
            }`}
            title="全屏切换"
          >
            {isFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2356D8] px-3 font-semibold text-white shadow-[0_2px_10px_rgba(35,86,216,0.35)] transition hover:bg-[#1B44B0]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回工作台</span>
          </button>
        </div>
      </header>

      {/* 五联核心 KPI 指标顶带 */}
      <div className="relative z-10 grid grid-cols-2 gap-3.5 px-6 pt-4 lg:grid-cols-5">
        {kpiCards.map((k, idx) => (
          <motion.div
            key={k.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: idx * 0.04 }}
            className={panelShell()}
          >
            {darkMode && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/60 to-transparent"
              />
            )}
            <div className="flex items-center justify-between gap-2">
              <span
                className={`truncate text-[11.5px] font-medium ${
                  darkMode ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {k.label}
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  darkMode
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25'
                    : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                }`}
              >
                <ArrowUpRight className="h-2.5 w-2.5" />
                {k.trend}
              </span>
            </div>
            <div
              className={`mt-1.5 text-2xl font-extrabold tracking-tight tabular-nums ${
                darkMode ? k.accent : 'text-[#1D46B8]'
              }`}
            >
              {k.val}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-500/20">
              <div
                className={`h-full rounded-full bg-gradient-to-r ${k.bar} transition-all duration-500`}
                style={{ width: `${Math.max(0, Math.min(100, k.pct))}%` }}
              />
            </div>
            <div className={`mt-1.5 text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              {k.sub}
            </div>
          </motion.div>
        ))}
      </div>

      {/* 三列大屏主体 */}
      <div className="relative z-10 grid flex-1 grid-cols-1 gap-4 px-6 py-4 lg:grid-cols-12">
        {/* 左列：目标达成仪表盘 + 双轨季度对比 */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          <div className={panelShell()}>
            {darkMode && (
              <span className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/50 to-transparent" />
            )}
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span>年度总目标达成率</span>
              <span className="tabular-nums text-emerald-400">
                目标 ¥{snap.targetTotalWan.toLocaleString('zh-CN')}万
              </span>
            </div>
            <EChart
              option={gaugeOption}
              height={206}
              theme={darkMode ? 'dark-command' : 'commercial-oa-2026'}
            />
            <div
              className={`mt-1 grid grid-cols-2 gap-2 border-t pt-2.5 text-[11px] ${
                darkMode ? 'border-[#1E3A6D]/60' : 'border-[#E8EDF5]'
              }`}
            >
              <div>
                <div className={darkMode ? 'text-slate-400' : 'text-slate-500'}>已完成签约</div>
                <div className="mt-0.5 font-bold tabular-nums text-sky-400">
                  ¥{snap.grandTotalWan.toLocaleString('zh-CN')}万
                </div>
              </div>
              <div className="text-right">
                <div className={darkMode ? 'text-slate-400' : 'text-slate-500'}>目标差额</div>
                <div
                  className={`mt-0.5 font-bold tabular-nums ${
                    snap.grandTotalWan >= snap.targetTotalWan
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                >
                  {snap.grandTotalWan >= snap.targetTotalWan ? '+' : ''}¥
                  {(snap.grandTotalWan - snap.targetTotalWan).toLocaleString('zh-CN')}万
                </div>
              </div>
            </div>
          </div>

          <div className={panelShell('flex-1')}>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span>{snap.channelEnabled ? '直签 × 渠道季度对比' : '直签季度产出对比'}</span>
              <span className={darkMode ? 'text-slate-400' : 'text-slate-500'}>万元</span>
            </div>
            <EChart
              option={dualTrackOption}
              height={210}
              theme={darkMode ? 'dark-command' : 'commercial-oa-2026'}
            />
          </div>
        </div>

        {/* 中列：月度趋势曲线 + 大区排行 */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          <div className={panelShell()}>
            {darkMode && (
              <span className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/60 to-transparent" />
            )}
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-sky-400" />
                2026 年度签约与回款趋势 · {snap.activeRegion}
              </span>
              <button
                type="button"
                onClick={() => navigate('/application/analysis/realtimeProgress')}
                className="text-[11px] font-semibold text-sky-400 transition hover:text-sky-300 hover:underline"
              >
                进度明细 →
              </button>
            </div>
            <EChart
              option={trendOption}
              height={252}
              theme={darkMode ? 'dark-command' : 'commercial-oa-2026'}
            />
          </div>

          <div className={panelShell('flex-1')}>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span>各大区签约排行</span>
              <div className="flex items-center gap-1.5">
                {REGIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setActiveRegion(r)}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition ${
                      activeRegion === r
                        ? 'bg-[#2356D8] text-white'
                        : darkMode
                        ? 'bg-[#0F2347] text-slate-400 hover:text-slate-200'
                        : 'bg-[#F1F5F9] text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {r.replace('大区', '')}
                  </button>
                ))}
              </div>
            </div>
            <EChart
              option={regionBarOption}
              height={186}
              theme={darkMode ? 'dark-command' : 'commercial-oa-2026'}
              onEvents={regionEvents}
            />
          </div>
        </div>

        {/* 右列：实时播报 + 风险雷达 */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          <div className={panelShell('flex-1')}>
            {darkMode && (
              <span className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent" />
            )}
            <div className="mb-3 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                实时经营动态
              </span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                STREAM
              </span>
            </div>
            {snap.visibleEvents.length === 0 ? (
              <div
                className={`flex h-44 items-center justify-center rounded-xl border border-dashed text-xs ${
                  darkMode
                    ? 'border-[#1E3A6D] text-slate-500'
                    : 'border-[#DCE3EE] text-slate-400'
                }`}
              >
                暂无经营动态记录
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {snap.visibleEvents.slice(0, 6).map((ev, idx) => {
                  const poolLen = Math.min(6, snap.visibleEvents.length);
                  const highlight = poolLen > 0 && idx === pulseDelta % poolLen;
                  return (
                    <div
                      key={ev.id}
                      className={`rounded-xl border p-2.5 transition-all duration-300 ${
                        darkMode
                          ? highlight
                            ? 'border-sky-400/60 bg-[#122952] shadow-[0_0_16px_rgba(56,189,248,0.14)]'
                            : 'border-[#1E3A6D]/55 bg-[#08162E]/90'
                          : highlight
                          ? 'border-[#9BB8FD] bg-[#EEF3FF]'
                          : 'border-[#E8EDF5] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10.5px]">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              ev.tone === 'amber'
                                ? 'bg-amber-500/20 text-amber-400'
                                : ev.tone === 'emerald'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : ev.tone === 'indigo'
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : 'bg-sky-500/20 text-sky-400'
                            }`}
                          >
                            {ev.tag}
                          </span>
                          <span className="text-[10px] text-slate-400">{ev.region}</span>
                        </div>
                        <span className="font-mono text-slate-400">{ev.time}</span>
                      </div>
                      <p className={`mt-1.5 leading-snug ${darkMode ? 'text-slate-200' : 'text-slate-700'}`}>
                        {ev.text}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className={panelShell()}>
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                风险预警雷达
              </span>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-400">
                <ShieldCheck className="h-3 w-3" />
                运行正常
              </span>
            </div>
            <div className="space-y-2 text-[11.5px]">
              {(snap.riskAlerts.length > 0
                ? snap.riskAlerts
                : [
                    {
                      id: 'risk-clear',
                      name: '经营风控巡检',
                      status: '无异常预警',
                      tone: 'emerald' as const,
                    },
                  ]
              ).map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                    darkMode ? 'bg-[#08162E]/80' : 'bg-[#F8FAFC]'
                  }`}
                >
                  <span className={darkMode ? 'text-slate-300' : 'text-slate-700'}>{item.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${riskToneClass(
                      item.tone
                    )}`}
                  >
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
