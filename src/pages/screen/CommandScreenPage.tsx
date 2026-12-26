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
import { useOAStore } from '@/store/OAStoreContext';
import { getNowDateTimeStr } from '@/utils/date';

const REGION_FACTOR: Record<string, { baseDirect: number; target: number; trendScale: number }> = {
  全部大区: { baseDirect: 6322, target: 11800, trendScale: 1 },
  华南大区: { baseDirect: 2514, target: 5200, trendScale: 0.44 },
  华东大区: { baseDirect: 1980, target: 3500, trendScale: 0.29 },
  华北大区: { baseDirect: 1190, target: 2000, trendScale: 0.17 },
  西南大区: { baseDirect: 638, target: 1100, trendScale: 0.1 },
};

export const CommandScreenPage: React.FC = () => {
  const navigate = useNavigate();
  const { channels, projects, hubData, liveEvents, todoCount } = useOAStore();
  const [nowText, setNowText] = useState(() => getNowDateTimeStr());
  const [darkMode, setDarkMode] = useState(true);
  const [liveOn, setLiveOn] = useState(true);
  const [isFs, setIsFs] = useState(false);
  const [pulseDelta, setPulseDelta] = useState(0);
  const [activeRegion, setActiveRegion] = useState<string>('全部大区');

  useEffect(() => {
    const clock = window.setInterval(() => {
      setNowText(getNowDateTimeStr());
      if (liveOn) {
        setPulseDelta((d) => (d + 1) % 24);
      }
    }, 1500);
    return () => window.clearInterval(clock);
  }, [liveOn]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFs(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFs(false);
    }
  };

  const regionConf = REGION_FACTOR[activeRegion] || REGION_FACTOR['全部大区'];
  const scopedChannels = useMemo(
    () => (activeRegion === '全部大区' ? channels : channels.filter((c) => c.region === activeRegion)),
    [channels, activeRegion]
  );

  // 实时汇总在手销售合同签约额与已回款额（单位：万元）
  const liveContractStats = useMemo(() => {
    const contracts = hubData.salesContracts || [];
    const signedWan = contracts.reduce((s, c) => s + (c.amount || 0), 0) / 10000;
    const receivedWan =
      contracts.reduce(
        (s, c) => s + (c.receivedAmount ?? Math.round(((c.amount || 0) * (c.progress || 0)) / 100)),
        0
      ) / 10000;
    const uncollectedWan = Math.max(0, signedWan - receivedWan);
    return { signedWan, receivedWan, uncollectedWan };
  }, [hubData.salesContracts]);

  const channelTotal = useMemo(
    () => scopedChannels.reduce((s, c) => s + c.actualAmount, 0),
    [scopedChannels]
  );
  const liveDirectAdd = Math.round(liveContractStats.signedWan * regionConf.trendScale);
  const directTotal = regionConf.baseDirect + liveDirectAdd;
  const grandTotal = directTotal + channelTotal;
  const targetTotal = regionConf.target;
  const achieveRate = Number(((grandTotal / Math.max(1, targetTotal)) * 100).toFixed(1));
  const directRatio = grandTotal > 0 ? Math.round((directTotal / grandTotal) * 100) : 50;

  // 实时回款达成率（结合历史已结基础盘与在手合同实收回款）
  const collectRateNum = useMemo(() => {
    const baseSigned = regionConf.baseDirect;
    const baseCollected = regionConf.baseDirect * 0.905;
    const totalS = baseSigned + liveContractStats.signedWan * regionConf.trendScale;
    const totalR = baseCollected + liveContractStats.receivedWan * regionConf.trendScale;
    return Number(((totalR / Math.max(1, totalS)) * 100).toFixed(1));
  }, [regionConf, liveContractStats]);

  // 动态风险预警雷达（直连合同待收、渠道超期未访、交付缺失验收件）
  const liveRiskAlerts = useMemo(() => {
    const alerts: { name: string; status: string; cls: string }[] = [];
    (hubData.salesContracts || []).forEach((sc) => {
      const rec = sc.receivedAmount ?? Math.round(((sc.amount || 0) * (sc.progress || 0)) / 100);
      const rem = Math.max(0, (sc.amount || 0) - rec);
      if (rem > 0 && (sc.extra?.includes('逾期') || sc.subGroup?.includes('预警'))) {
        alerts.push({
          name: `${sc.customer.slice(0, 6)}待收尾款`,
          status: `待收 ¥${(rem / 10000).toFixed(1)}万`,
          cls: 'bg-rose-500/15 text-rose-400',
        });
      }
    });
    channels
      .filter((c) => c.overdueFollowDays > 14)
      .forEach((c) => {
        alerts.push({
          name: `${c.name.slice(0, 8)}渠道跟进`,
          status: `超 ${c.overdueFollowDays} 天未访`,
          cls: 'bg-amber-500/15 text-amber-300',
        });
      });
    (hubData.projectDelivery || [])
      .filter((d) => d.status !== '完成' && d.deliveryChecks && !d.deliveryChecks.every(Boolean))
      .forEach((d) => {
        const doneDocs = d.deliveryChecks!.filter(Boolean).length;
        alerts.push({
          name: `${d.title.slice(0, 9)}`,
          status: `验收件 ${doneDocs}/4`,
          cls: 'bg-sky-500/15 text-sky-300',
        });
      });
    return alerts.slice(0, 4);
  }, [hubData.salesContracts, hubData.projectDelivery, channels]);

  const inkPrimary = darkMode ? '#F8FAFC' : '#0F172A';
  const inkMuted = darkMode ? '#94A3B8' : '#64748B';
  const gridLine = darkMode ? 'rgba(148,163,184,0.13)' : '#E2E8F0';

  const gaugeOption: EChartsOption = useMemo(
    () => ({
      series: [
        {
          type: 'gauge',
          startAngle: 210,
          endAngle: -30,
          min: 0,
          max: 140,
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
            lineStyle: { width: 15, color: [[1, darkMode ? 'rgba(148,163,184,0.16)' : '#E2E8F0']] },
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
          data: [{ value: achieveRate, name: `${activeRegion}目标达成率` }],
        },
      ],
    }),
    [achieveRate, activeRegion, darkMode, inkMuted]
  );

  const trendOption: EChartsOption = useMemo(() => {
    const s = regionConf.trendScale;
    const signed = [620, 740, 910, 980, 1120, 1290, 1080, 1160, 1340, 1280, 1390, 1520 + pulseDelta * 2].map((v) =>
      Math.round(v * s)
    );
    const collected = [510, 620, 780, 840, 930, 1090, 960, 1020, 1180, 1140, 1240, 1365 + pulseDelta].map((v) =>
      Math.round(v * s)
    );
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
      series: [
        {
          name: '累计签约',
          type: 'line',
          smooth: 0.36,
          symbolSize: 6,
          data: signed,
          lineStyle: { width: 2.5, color: '#38BDF8' },
          itemStyle: { color: '#38BDF8' },
          areaStyle: { color: areaFade('56, 189, 248', darkMode ? 0.28 : 0.18, 0.01) },
        },
        {
          name: '实际回款',
          type: 'line',
          smooth: 0.36,
          symbolSize: 6,
          data: collected,
          lineStyle: { width: 2.5, color: '#10B981' },
          itemStyle: { color: '#10B981' },
          areaStyle: { color: areaFade('16, 185, 129', darkMode ? 0.24 : 0.14, 0.01) },
        },
      ],
    };
  }, [darkMode, gridLine, inkMuted, inkPrimary, pulseDelta, regionConf.trendScale]);

  const dualTrackOption: EChartsOption = useMemo(() => {
    const s = regionConf.trendScale;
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
      series: [
        {
          name: '直签大客户',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 26,
          data: [1220, 1580, 1940, 2188].map((v) => Math.round(v * s)),
          itemStyle: { color: '#2356D8', borderRadius: [0, 0, 4, 4] },
        },
        {
          name: '渠道代理伙伴',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 26,
          data: [980, 1410, 1790, 2067].map((v) => Math.round(v * s)),
          itemStyle: { color: '#38BDF8', borderRadius: [4, 4, 0, 0] },
        },
      ],
    };
  }, [darkMode, gridLine, inkMuted, inkPrimary, regionConf.trendScale]);

  const regionBarOption: EChartsOption = useMemo(() => {
    const regions = ['西南大区', '华北大区', '华东大区', '华南大区'];
    const vals = [1420, 2380, 3890, 5485];
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: darkMode ? 'rgba(9, 24, 51, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: darkMode ? '#1E3A6D' : '#DCE3EE',
        textStyle: { color: inkPrimary, fontSize: 12 },
      },
      grid: { left: 6, right: 48, top: 8, bottom: 8, containLabel: true },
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
          label: { show: true, position: 'right', formatter: '¥{c}万', color: inkMuted, fontSize: 11, fontWeight: 700 },
        },
      ],
    };
  }, [activeRegion, darkMode, inkMuted, inkPrimary]);

  const regionEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name && REGION_FACTOR[name]) {
          setActiveRegion((prev) => (prev === name ? '全部大区' : name));
        }
      },
    }),
    []
  );

  const visibleEvents = useMemo(
    () => (activeRegion === '全部大区' ? liveEvents : liveEvents.filter((e) => e.region === activeRegion)),
    [activeRegion, liveEvents]
  );

  const panelShell = (extra = '') =>
    `relative overflow-hidden rounded-2xl border p-4 transition-all duration-200 ${
      darkMode
        ? 'border-[#1E3A6D]/75 bg-[#0A1933]/85 backdrop-blur-md shadow-[0_12px_32px_rgba(2,6,23,0.48)] hover:border-sky-400/40'
        : 'border-[#DCE3EE] bg-white/95 backdrop-blur-sm shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-[#B6CBFE]'
    } ${extra}`;

  return (
    <div
      className={`relative flex min-h-screen w-full flex-col overflow-x-hidden transition-colors duration-300 ${
        darkMode
          ? 'cockpit-grid-dark bg-[#050E1F] text-slate-100'
          : 'cockpit-grid-light bg-[#F3F6FA] text-slate-900'
      }`}
    >
      {/* 顶部柔和钴蓝氛围光晕（暗色指挥模式） */}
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
              LIVE 实时监控
            </span>
            {activeRegion !== '全部大区' && (
              <button
                type="button"
                onClick={() => setActiveRegion('全部大区')}
                className="inline-flex items-center gap-1 rounded-full bg-[#2356D8] px-2.5 py-0.5 text-[10.5px] font-semibold text-white transition hover:bg-[#1B44B0]"
              >
                <span>区域钻取：{activeRegion}</span>
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {/* 快捷直达分析入口 */}
          <div className="mr-1 hidden items-center gap-1.5 xl:flex">
            {[
              { label: '实时进度报表', path: '/application/analysis/realtimeProgress', icon: Activity },
              { label: '渠道分析', path: '/application/analysis/channelAnalytics', icon: GitMerge },
              { label: '经营透视', path: '/application/analysis/salesBoardQuarterlyStatistics', icon: BarChart3 },
            ].map((item) => {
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
            title="切换深蓝暗黑 / 浅色投影模式"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : <Moon className="h-3.5 w-3.5 text-[#2356D8]" />}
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

      {/* 核心 KPI 顶带（含发光顶线、趋势胶囊与双轨占比条） */}
      <div className="relative z-10 grid grid-cols-2 gap-3.5 px-6 pt-4 lg:grid-cols-5">
        {[
          {
            label: `${activeRegion}累计签约总额`,
            val: `¥${grandTotal.toLocaleString('zh-CN')}万`,
            trend: '+24.6%',
            sub: `目标达成 ${achieveRate}%`,
            pct: Math.min(100, Math.round(achieveRate)),
            accent: 'text-sky-300',
            bar: 'from-[#2356D8] to-[#38BDF8]',
          },
          {
            label: '直签大客户签约',
            val: `¥${directTotal.toLocaleString('zh-CN')}万`,
            trend: '+18.2%',
            sub: `占双轨总盘 ${directRatio}%`,
            pct: directRatio,
            accent: 'text-[#60A5FA]',
            bar: 'from-[#2356D8] to-[#60A5FA]',
          },
          {
            label: '渠道代理贡献额',
            val: `¥${channelTotal.toLocaleString('zh-CN')}万`,
            trend: '+31.4%',
            sub: `${scopedChannels.length} 家活跃渠道伙伴`,
            pct: 100 - directRatio,
            accent: 'text-emerald-400',
            bar: 'from-[#0F8A5F] to-[#34D399]',
          },
          {
            label: '合同回款达成率',
            val: `${collectRateNum}%`,
            trend: '+3.8%',
            sub: `在手合同待收 ¥${liveContractStats.uncollectedWan.toFixed(1)}万`,
            pct: collectRateNum,
            accent: 'text-amber-300',
            bar: 'from-[#D97706] to-[#FBBF24]',
          },
          {
            label: '在跟项目 / 待审单据',
            val: `${projects.length} / ${todoCount}`,
            trend: '4.9 分',
            sub: '平均审批耗时 2.4h',
            pct: 92,
            accent: 'text-indigo-300',
            bar: 'from-[#4338CA] to-[#818CF8]',
          },
        ].map((k, idx) => (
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
              <span className={`truncate text-[11.5px] font-medium ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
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
            <div className={`mt-1.5 text-2xl font-extrabold tracking-tight tabular-nums ${darkMode ? k.accent : 'text-[#1D46B8]'}`}>
              {k.val}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-500/20">
              <div
                className={`h-full rounded-full bg-gradient-to-r ${k.bar} transition-all duration-500`}
                style={{ width: `${Math.max(8, Math.min(100, k.pct))}%` }}
              />
            </div>
            <div className={`mt-1.5 text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>{k.sub}</div>
          </motion.div>
        ))}
      </div>

      {/* 三列大屏主体 */}
      <div className="relative z-10 grid flex-1 grid-cols-1 gap-4 px-6 py-4 lg:grid-cols-12">
        {/* 左列：目标达成仪表盘 + 双轨柱图 */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          <div className={panelShell()}>
            {darkMode && (
              <span className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/50 to-transparent" />
            )}
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span>年度总目标达成率</span>
              <span className="tabular-nums text-emerald-400">目标 ¥{targetTotal.toLocaleString('zh-CN')}万</span>
            </div>
            <EChart option={gaugeOption} height={206} theme={darkMode ? 'dark-command' : 'commercial-oa-2026'} />
            <div className={`mt-1 grid grid-cols-2 gap-2 border-t pt-2.5 text-[11px] ${darkMode ? 'border-[#1E3A6D]/60' : 'border-[#E8EDF5]'}`}>
              <div>
                <div className={darkMode ? 'text-slate-400' : 'text-slate-500'}>已完成签约</div>
                <div className="mt-0.5 font-bold tabular-nums text-sky-400">¥{grandTotal.toLocaleString('zh-CN')}万</div>
              </div>
              <div className="text-right">
                <div className={darkMode ? 'text-slate-400' : 'text-slate-500'}>超额/差额</div>
                <div className={`mt-0.5 font-bold tabular-nums ${grandTotal >= targetTotal ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {grandTotal >= targetTotal ? '+' : ''}¥{(grandTotal - targetTotal).toLocaleString('zh-CN')}万
                </div>
              </div>
            </div>
          </div>

          <div className={panelShell('flex-1')}>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span>直签 × 渠道双轨季度对比</span>
              <span className={darkMode ? 'text-slate-400' : 'text-slate-500'}>单位：万元</span>
            </div>
            <EChart option={dualTrackOption} height={210} theme={darkMode ? 'dark-command' : 'commercial-oa-2026'} />
          </div>
        </div>

        {/* 中列：月度签约回款趋势 + 可点击钻取的大区排行 */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          <div className={panelShell()}>
            {darkMode && (
              <span className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/60 to-transparent" />
            )}
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-sky-400" />
                2026 年度签约与回款月度实时曲线（{activeRegion}）
              </span>
              <button
                type="button"
                onClick={() => navigate('/application/analysis/realtimeProgress')}
                className="text-[11px] font-semibold text-sky-400 transition hover:text-sky-300 hover:underline"
              >
                查看实时进度明细 →
              </button>
            </div>
            <EChart option={trendOption} height={252} theme={darkMode ? 'dark-command' : 'commercial-oa-2026'} />
          </div>

          <div className={panelShell('flex-1')}>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span>全国各大区签约排行（点击柱条联动钻取）</span>
              <div className="flex items-center gap-1.5">
                {['全部大区', '华南大区', '华东大区', '华北大区', '西南大区'].map((r) => (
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

        {/* 右列：实时播报墙 + 重点风险雷达 */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          <div className={panelShell('flex-1')}>
            {darkMode && (
              <span className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent" />
            )}
            <div className="mb-3 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                实时经营动态播报
              </span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                STREAM
              </span>
            </div>
            <div className="space-y-2 text-xs">
              {visibleEvents.slice(0, 6).map((ev, idx) => {
                const highlight = idx === pulseDelta % Math.max(1, Math.min(6, visibleEvents.length));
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
          </div>

          <div className={panelShell()}>
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                风险预警雷达
              </span>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-400">
                <ShieldCheck className="h-3 w-3" />
                鉴权正常
              </span>
            </div>
            <div className="space-y-2 text-[11.5px]">
              {(liveRiskAlerts.length > 0
                ? liveRiskAlerts
                : [{ name: '全链路经营风控状态', status: '无异常预警', cls: 'bg-emerald-500/15 text-emerald-400' }]
              ).map((item) => (
                <div
                  key={item.name}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                    darkMode ? 'bg-[#08162E]/80' : 'bg-[#F8FAFC]'
                  }`}
                >
                  <span className={darkMode ? 'text-slate-300' : 'text-slate-700'}>{item.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${item.cls}`}>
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
