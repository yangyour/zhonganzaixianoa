import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Keyboard,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  PackageCheck,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { BrandLogoLockup } from '@/components/common/BrandCrest';
import {
  COMMAND_SCREEN_REGIONS,
  buildEmptyCommandScreenSnapshot,
  computeCommandScreenSnapshot,
  getCommandScreenSnapshot,
  type CommandScreenPeriod,
  type CommandScreenScene,
  type CommandScreenSnapshot,
} from '@/services/api/commandScreen.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import { useViewport } from '@/hooks/useViewport';
import { getNowDateTimeStr } from '@/utils/date';
import { AiBriefDrawer } from './components/AiBriefDrawer';
import { DrilldownDrawer } from './components/DrilldownDrawer';
import { FocusZoomModal } from './components/FocusZoomModal';
import {
  GlowDot,
  SCREEN_EASE,
  useScreenDialog,
  ScreenButton,
  ScreenTooltip,
  getScreenTokens,
  type DrilldownPayload,
  type FocusWidgetId,
} from './screenTheme';
import { DeliveryServiceScene } from './views/DeliveryServiceScene';
import { OverviewScene } from './views/OverviewScene';
import { SalesBrandScene } from './views/SalesBrandScene';

const SCENES: {
  key: CommandScreenScene;
  label: string;
  shortcut: string;
  Icon: React.FC<{ className?: string }>;
}[] = [
  { key: 'overview', label: '经营总览', shortcut: '1', Icon: Activity },
  { key: 'sales', label: '品牌与漏斗', shortcut: '2', Icon: Layers },
  { key: 'delivery', label: '交付与服务', shortcut: '3', Icon: PackageCheck },
];

const PERIODS: { value: CommandScreenPeriod; label: string }[] = [
  { value: 'YEAR', label: '全年' },
  { value: 'Q1', label: 'Q1' },
  { value: 'Q2', label: 'Q2' },
  { value: 'Q3', label: 'Q3' },
  { value: 'Q4', label: 'Q4' },
  { value: 'MONTH', label: '本月' },
];

const PLAYLIST_INTERVAL_SEC = 30;

const ScreenSelect: React.FC<{
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  darkMode: boolean;
  className?: string;
}> = ({ label, value, options, onChange, darkMode, className = '' }) => {
  const [open, setOpen] = useState(false);
  const [hoveredOpt, setHoveredOpt] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`relative shrink-0 ${className}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        if (!open) setOpen(true);
        window.requestAnimationFrame(() => {
          const items = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[data-screen-option]') ?? []);
          if (!items.length) return;
          const index = items.findIndex((item) => item === document.activeElement);
          const next = index === -1 ? Math.max(0, options.findIndex((opt) => opt.value === value)) : (index + step + items.length) % items.length;
          items[next]?.focus();
        });
      }}
    >
      <motion.button
        type="button"
        ref={triggerRef}
        title={current?.label}
        aria-label={label}
        aria-expanded={open}
        whileTap={{ scale: 0.96 }}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[7px] px-2 sm:px-2.5 text-[11px] sm:text-[11.5px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
          open
            ? darkMode
              ? 'bg-sky-400/15 text-sky-200 shadow-[inset_0_1px_0_rgba(186,230,253,0.18)]'
              : 'bg-white text-[#1D46B8] shadow-[0_1px_4px_rgba(35,86,216,0.14)]'
            : darkMode
            ? 'text-slate-200 hover:bg-white/[0.08] hover:text-white'
            : 'text-slate-700 hover:bg-white/85 hover:text-[#1D46B8]'
        }`}
      >
        <span>{current?.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? 'rotate-180 text-sky-400' : ''} ${
            darkMode ? 'text-slate-400' : 'text-slate-400'
          }`}
        />
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.16, ease: SCREEN_EASE }}
            onMouseLeave={() => setHoveredOpt(null)}
            className={`absolute left-0 top-full z-50 mt-2 max-h-[55dvh] min-w-[126px] overflow-y-auto md:left-auto md:right-0 rounded-xl border p-1 shadow-[0_18px_48px_rgba(0,0,0,0.58)] backdrop-blur-2xl ${
              darkMode
                ? 'border-white/[0.14] bg-[#071226]/95 text-slate-100'
                : 'border-[#DCE3EE] bg-white/95 text-slate-800 shadow-[0_12px_30px_rgba(15,23,42,0.12)]'
            }`}
          >
            {options.map((opt) => {
              const selected = opt.value === value;
              const isHover = hoveredOpt === opt.value && !selected;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-screen-option
                  aria-pressed={selected}
                  onFocus={() => setHoveredOpt(opt.value)}
                  onMouseEnter={() => setHoveredOpt(opt.value)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`relative flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors ${
                    selected
                      ? 'text-white'
                      : darkMode
                      ? 'text-slate-200 hover:text-white'
                      : 'text-slate-700 hover:text-[#1D46B8]'
                  }`}
                >
                  {isHover && (
                    <motion.span
                      layoutId={`select-hover-${label}`}
                      transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                      className={`pointer-events-none absolute inset-0 rounded-lg ${
                        darkMode ? 'bg-white/[0.07]' : 'bg-[#EEF3FF]'
                      }`}
                    />
                  )}
                  {selected && (
                    <span className="pointer-events-none absolute inset-0 rounded-lg bg-gradient-to-b from-[#2F68F2] to-[#2050CB] shadow-[0_2px_10px_rgba(35,86,216,0.45),inset_0_1px_0_rgba(255,255,255,0.22)]" />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                  {selected && <Check className="relative z-10 h-3 w-3 shrink-0" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const CommandScreenPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    customers,
    channels,
    projects,
    hubData,
    mspTickets,
    salesTargets,
    targetRatios,
    liveEvents,
    todoCount,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();

  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const { isCompact, width } = useViewport();
  const isWideDesktop = width >= 1280;
  const [darkMode, setDarkMode] = useState(true);
  const [scene, setScene] = useState<CommandScreenScene>('overview');
  const [sceneDir, setSceneDir] = useState<1 | -1>(1);
  const [period, setPeriod] = useState<CommandScreenPeriod>('YEAR');

  const switchScene = useCallback((next: CommandScreenScene) => {
    setScene((prev) => {
      if (prev === next) return prev;
      const prevIdx = SCENES.findIndex((s) => s.key === prev);
      const nextIdx = SCENES.findIndex((s) => s.key === next);
      setSceneDir(nextIdx >= prevIdx ? 1 : -1);
      return next;
    });
    setPlaylistProgress(0);
  }, []);
  const [activeRegion, setActiveRegion] = useState<string>('全部大区');
  const [liveOn, setLiveOn] = useState(true);
  const [playlistOn, setPlaylistOn] = useState(false);
  const [playlistProgress, setPlaylistProgress] = useState(0);
  const [isFs, setIsFs] = useState(() => Boolean(document.fullscreenElement));
  const [nowText, setNowText] = useState(() => getNowDateTimeStr());
  const [pulseIndex, setPulseIndex] = useState(0);
  const [pollTick, setPollTick] = useState(0);

  const scope = JSON.stringify([user?.id, currentYear, period, activeRegion]);
  const [result, setResult] = useState<{ scope: string; snapshot: CommandScreenSnapshot } | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(API_MODE === 'remote');
  const [remoteError, setRemoteError] = useState<string | null>(null);

  const [drilldown, setDrilldown] = useState<DrilldownPayload | null>(null);
  const [focusId, setFocusId] = useState<FocusWidgetId | null>(null);
  const [aiBriefOpen, setAiBriefOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutsRef = useScreenDialog<HTMLDivElement>(shortcutsOpen);
  const [livePopoverOpen, setLivePopoverOpen] = useState(false);
  const [hoveredScene, setHoveredScene] = useState<CommandScreenScene | null>(null);
  const [hoveredUtil, setHoveredUtil] = useState<string | null>(null);
  const [manualSpin, setManualSpin] = useState(false);
  const liveRef = useRef<HTMLDivElement | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  const triggerRefresh = useCallback(() => {
    setPollTick((t) => t + 1);
    setManualSpin(true);
    if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    spinTimerRef.current = window.setTimeout(() => setManualSpin(false), 680);
  }, []);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    };
  }, []);

  const tokens = useMemo(() => getScreenTokens(darkMode), [darkMode]);
  const overlayOpen = Boolean(drilldown || focusId || aiBriefOpen || shortcutsOpen);

  useEffect(() => {
    if (!livePopoverOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (liveRef.current && !liveRef.current.contains(e.target as Node)) {
        setLivePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [livePopoverOpen]);

  // 纯前端实时秒级时钟与动态流节拍（独立于后端 45s 静默轮询）
  useEffect(() => {
    const clock = window.setInterval(() => {
      setNowText(getNowDateTimeStr());
    }, 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    if (!liveOn || overlayOpen) return;
    const pulse = window.setInterval(() => {
      setPulseIndex((d) => (d + 1) % 36);
    }, 2600);
    return () => window.clearInterval(pulse);
  }, [liveOn, overlayOpen]);

  const toggleLive = useCallback(() => {
    if (!liveOn) triggerRefresh();
    setLiveOn(!liveOn);
  }, [liveOn, triggerRefresh]);

  // 45 秒静默数据刷新（仅远程模式）
  useEffect(() => {
    if (!liveOn || API_MODE !== 'remote') return;
    const poller = window.setInterval(() => {
      setPollTick((t) => t + 1);
    }, 45000);
    return () => window.clearInterval(poller);
  }, [liveOn]);

  // 展厅自动轮巡（30s 切换视窗；打开抽屉/放大浮层时自动暂停）
  useEffect(() => {
    if (!playlistOn || overlayOpen || livePopoverOpen) {
      if (!playlistOn) setPlaylistProgress(0);
      return;
    }
    const stepMs = 250;
    const totalSteps = (PLAYLIST_INTERVAL_SEC * 1000) / stepMs;
    let ticks = 0;
    const timer = window.setInterval(() => {
      if (document.hidden || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      ticks += 1;
      if (ticks >= totalSteps) {
        ticks = 0;
        setPlaylistProgress(0);
        setSceneDir(1);
        setScene((prev) => {
          const idx = SCENES.findIndex((s) => s.key === prev);
          return SCENES[(idx + 1) % SCENES.length].key;
        });
      } else {
        setPlaylistProgress(Math.round((ticks / totalSteps) * 100));
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [playlistOn, overlayOpen, scene, livePopoverOpen]);

  useEffect(() => {
    const onFsChange = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen();
      else pushToast('当前浏览器不支持全屏', 'info');
    } catch {
      pushToast('全屏切换失败，请重试', 'warning');
    }
  }, [pushToast]);

  // 快捷键指挥：1/2/3 切视窗 · F 全屏 · L 深浅模式 · P 轮巡 · A 速报 · ? 帮助 · Space 暂停/恢复 · Esc 关闭浮层
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (!overlayOpen && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (livePopoverOpen) setLivePopoverOpen(false);
        else if (focusId) setFocusId(null);
        else if (drilldown) setDrilldown(null);
        else if (aiBriefOpen) setAiBriefOpen(false);
        return;
      }
      if (aiBriefOpen && e.key.toLowerCase() === 'a') {
        setAiBriefOpen(false);
        return;
      }
      if (overlayOpen && !shortcutsOpen) return;
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (overlayOpen) return;
      if (e.key === '1') switchScene('overview');
      else if (e.key === '2') switchScene('sales');
      else if (e.key === '3') switchScene('delivery');
      else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      else if (e.key === 'l' || e.key === 'L') setDarkMode((v) => !v);
      else if (e.key === 'p' || e.key === 'P') setPlaylistOn((v) => !v);
      else if (e.key === 'a' || e.key === 'A') setAiBriefOpen((v) => !v);
      else if (e.key === 'r' || e.key === 'R') triggerRefresh();
      else if (e.key === ' ') {
        if (target?.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        toggleLive();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aiBriefOpen, drilldown, focusId, livePopoverOpen, overlayOpen, shortcutsOpen, switchScene, toggleFullscreen, toggleLive, triggerRefresh]);

  const snapshotCtx = useMemo(
    () => ({
      year: currentYear,
      period,
      activeRegion,
      quarterRatios: targetRatios,
      customers,
      channels,
      projects,
      salesContracts: hubData.salesContracts || [],
      projectDeliveries: hubData.projectDelivery || [],
      renewProjects: hubData.renewProject || [],
      serviceManage: hubData.serviceManage || [],
      mspTickets,
      salesTargets,
      liveEvents,
      todoCount,
      isFeatureEnabled,
    }),
    [
      currentYear,
      period,
      activeRegion,
      targetRatios,
      customers,
      channels,
      projects,
      hubData.salesContracts,
      hubData.projectDelivery,
      hubData.renewProject,
      hubData.serviceManage,
      mspTickets,
      salesTargets,
      liveEvents,
      todoCount,
      isFeatureEnabled,
    ]
  );

  // 本地 Mock 计算（仅在 mock 模式下启用）
  const localSnapshot = useMemo(
    () =>
      API_MODE === 'remote'
        ? buildEmptyCommandScreenSnapshot({
            year: currentYear,
            period,
            activeRegion,
            todoCount,
          })
        : computeCommandScreenSnapshot(snapshotCtx),
    [activeRegion, currentYear, period, snapshotCtx, todoCount]
  );

  // 每次请求只读取当时的账号、周期和大区。其他工作台数据更新不应重启大屏请求。
  const contextRef = useRef(snapshotCtx);
  contextRef.current = snapshotCtx;
  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ac = new AbortController();
    setLoadingRemote(true);
    setRemoteError(null);
    getCommandScreenSnapshot(contextRef.current, ac.signal)
      .then((res) => {
        if (ac.signal.aborted) return;
        if (res.source !== 'remote') throw new Error();
        setResult({ scope, snapshot: res.data });
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        setResult(null);
        setRemoteError(err?.status === 403 ? '无权查看经营大屏' : '大屏数据加载失败');
        setDrilldown(null);
        setFocusId(null);
        setAiBriefOpen(false);
        setLivePopoverOpen(false);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoadingRemote(false);
      });
    return () => ac.abort();
  }, [scope, pollTick]);

  const snapshot = API_MODE === 'remote' ? (result?.scope === scope ? result.snapshot : null) : localSnapshot;
  const channelEnabled = isFeatureEnabled('basics.channel') && !!snapshot?.channelEnabled;
  const snap = useMemo(() => {
    if (!snapshot || channelEnabled) return snapshot;
    return {
      ...snapshot,
      channelEnabled: false,
      riskAlerts: snapshot.riskAlerts.filter((item) => item.module !== 'channel'),
      visibleEvents: snapshot.visibleEvents.filter((item) => item.tag !== '渠道'),
    };
  }, [snapshot, channelEnabled]);
  if (!snap) {
    return (
      <main className={`flex min-h-[100dvh] flex-col items-center justify-center gap-4 ${darkMode ? 'cockpit-canvas-dark text-slate-100' : 'cockpit-canvas-light text-slate-900'}`}>
        <div role="status" className="flex items-center gap-2 text-sm">
          {remoteError && <AlertCircle className="h-4 w-4 text-amber-500" />}
          {remoteError || '正在读取经营数据'}
        </div>
        {remoteError && (
          <div className="flex gap-3">
            <button type="button" className="text-sm" onClick={() => navigate('/application/synergy/enterprisePortal')}>返回企业门户</button>
            <button type="button" className="oa-btn-brand" disabled={loadingRemote} onClick={triggerRefresh}>重新加载</button>
          </div>
        )}
      </main>
    );
  }

  return (
    <div
      className={`relative flex min-h-[100dvh] w-full flex-col overflow-x-hidden pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] transition-colors duration-300 lg:h-[100dvh] lg:overflow-hidden lg:pb-0 lg:pt-0 ${
        darkMode
          ? 'cockpit-canvas-dark text-slate-100'
          : 'cockpit-canvas-light text-slate-900'
      }`}
    >
      {/* 60fps 电影级缓慢呼吸环境光场（GPU 硬件加速，零卡顿） */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="cockpit-aurora-a absolute -top-28 left-[18%] h-[420px] w-[620px] rounded-full blur-[96px]"
          style={{
            background: darkMode
              ? 'radial-gradient(circle, rgba(35,86,216,0.24) 0%, rgba(56,189,248,0.08) 48%, transparent 72%)'
              : 'radial-gradient(circle, rgba(35,86,216,0.07) 0%, rgba(14,165,233,0.03) 50%, transparent 72%)',
          }}
        />
        <div
          className="cockpit-aurora-b absolute -bottom-32 right-[8%] h-[380px] w-[540px] rounded-full blur-[92px]"
          style={{
            background: darkMode
              ? 'radial-gradient(circle, rgba(14,165,233,0.16) 0%, rgba(16,185,129,0.07) 48%, transparent 72%)'
              : 'radial-gradient(circle, rgba(15,138,95,0.05) 0%, rgba(35,86,216,0.03) 50%, transparent 72%)',
          }}
        />
      </div>

      {/* 顶部 50px/52px 建筑级指挥中枢顶栏 */}
      <header
        className={`relative z-20 flex h-[50px] shrink-0 items-center justify-between gap-2 px-3 backdrop-blur-2xl md:h-[52px] md:gap-3 md:px-4 lg:px-6 ${
          darkMode
            ? 'bg-[#040A17]/85'
            : 'border-b border-[#DCE3EE]/90 bg-white/90 shadow-[0_1px_8px_rgba(15,23,42,0.03)]'
        }`}
      >
        {/* 底部中央钴蓝微光建筑发丝线 + 精密光学流光脉冲 */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px overflow-hidden"
          style={{
            background: darkMode
              ? 'linear-gradient(90deg, rgba(148,163,184,0.05) 0%, rgba(35,86,216,0.45) 35%, rgba(56,189,248,0.68) 50%, rgba(35,86,216,0.45) 65%, rgba(148,163,184,0.05) 100%)'
              : 'linear-gradient(90deg, transparent 0%, rgba(35,86,216,0.22) 50%, transparent 100%)',
          }}
        >
          <span
            className="cockpit-spine-beam block h-full w-[220px]"
            style={{
              background: darkMode
                ? 'linear-gradient(90deg, transparent, rgba(125,211,252,0.95), transparent)'
                : 'linear-gradient(90deg, transparent, rgba(35,86,216,0.65), transparent)',
            }}
          />
        </span>

        {/* 左区：一体式矢量图文品牌 Logo 与实时心跳（全视口零截断） */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5 lg:gap-3">
          <BrandLogoLockup
            size="sm"
            variant={darkMode ? 'dark' : 'light'}
            className="sm:h-[30px]"
          />
          <span
            aria-hidden="true"
            className={`hidden h-4 w-px shrink-0 md:inline-block ${
              darkMode ? 'bg-slate-700/80' : 'bg-[#D4DCE8]'
            }`}
          />
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-[13.5px] font-bold tracking-[-0.01em] md:hidden lg:inline lg:text-[14px]">
                经营指挥大屏
              </span>
              <span className="hidden text-[13px] font-bold tracking-[-0.01em] md:inline lg:hidden">
                经营大屏
              </span>
            </div>
            <button
              type="button"
              onClick={toggleLive}
              aria-label={liveOn ? '暂停实时刷新' : '恢复实时刷新'}
              className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:ring-sky-400 xl:hidden"
            >
              <GlowDot tone={liveOn ? 'emerald' : 'amber'} pulse={liveOn} />
            </button>
            <div ref={liveRef} className="relative hidden shrink-0 xl:block">
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => setLivePopoverOpen((v) => !v)}
                aria-expanded={livePopoverOpen}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold tracking-wider transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                  livePopoverOpen
                    ? liveOn
                      ? darkMode
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.28)]'
                        : 'border-emerald-300 bg-emerald-50 text-[#0F8A5F]'
                      : darkMode
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                      : 'border-amber-300 bg-amber-50 text-[#B45309]'
                    : liveOn
                    ? darkMode
                      ? 'border-emerald-400/20 bg-emerald-500/[0.06] text-emerald-400/95 hover:border-emerald-400/45 hover:bg-emerald-500/15'
                      : 'border-emerald-200/80 bg-emerald-50/70 text-[#0F8A5F] hover:border-emerald-300 hover:bg-emerald-50'
                    : darkMode
                    ? 'border-amber-400/25 bg-amber-500/[0.08] text-amber-300/95 hover:border-amber-400/50 hover:bg-amber-500/15'
                    : 'border-amber-200 bg-amber-50/80 text-[#B45309] hover:border-amber-300'
                }`}
              >
                <GlowDot tone={liveOn ? 'emerald' : 'amber'} pulse={liveOn} />
                <span>{liveOn ? 'LIVE' : 'PAUSED'}</span>
              </motion.button>
              <AnimatePresence>
                {livePopoverOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: SCREEN_EASE }}
                    className={`absolute left-0 top-full z-50 mt-2 w-[264px] rounded-xl border p-3.5 text-xs shadow-[0_20px_50px_rgba(0,0,0,0.72)] backdrop-blur-2xl ${
                      darkMode
                        ? 'border-white/[0.14] bg-[#071226]/95 text-slate-100'
                        : 'border-[#DCE3EE] bg-white/95 text-slate-800 shadow-[0_14px_34px_rgba(15,23,42,0.14)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold">实时监控状态</span>
                      <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold ${liveOn ? 'text-emerald-400' : 'text-amber-400'}`}>
                        <GlowDot tone={liveOn ? 'emerald' : 'amber'} pulse={liveOn} />
                        {liveOn ? '运行中' : '已暂停'}
                      </span>
                    </div>
                    <div className={`mt-2.5 space-y-1.5 border-t pt-2.5 text-[11px] ${tokens.dividerClass}`}>
                      <div className="flex items-center justify-between">
                        <span className={tokens.mutedTextClass}>数据来源</span>
                        <span className="font-medium">{API_MODE === 'remote' ? '在线实时数据' : '本地演练数据'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={tokens.mutedTextClass}>统计口径</span>
                        <span className="font-medium">{currentYear} · {PERIODS.find((p) => p.value === period)?.label} · {activeRegion}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={tokens.mutedTextClass}>最近同步</span>
                        <span className="font-mono tabular-nums">{snap.syncedAt.slice(11, 19) || nowText.slice(11)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={tokens.mutedTextClass}>自动轮询</span>
                        <span className="tabular-nums">{!liveOn ? '已暂停' : API_MODE === 'remote' ? '每 45 秒' : '实时更新'}</span>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <ScreenButton
                        variant="glass"
                        size="sm"
                        darkMode={darkMode}
                        onClick={toggleLive}
                        className="flex-1"
                      >
                        {liveOn ? '暂停刷新' : '恢复刷新'}
                      </ScreenButton>
                      <ScreenButton
                        variant="primary"
                        size="sm"
                        darkMode={darkMode}
                        onClick={() => {
                          triggerRefresh();
                          setLivePopoverOpen(false);
                        }}
                        className="flex-1"
                      >
                        立即同步
                      </ScreenButton>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            <AnimatePresence>
              {activeRegion !== '全部大区' && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.88, x: -6 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.88, x: -6 }}
                  whileTap={{ scale: 0.94 }}
                  transition={{ duration: 0.16, ease: SCREEN_EASE }}
                  type="button"
                  onClick={() => setActiveRegion('全部大区')}
                  className="cockpit-btn-primary cockpit-btn-sheen group/reg hidden shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 lg:inline-flex"
                >
                  <span>{activeRegion}</span>
                  <RotateCcw className="h-2.5 w-2.5 transition-transform duration-200 group-hover/reg:-rotate-90" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* 中区：凹槽悬浮玻璃三视窗导航舱（悬停游标 + 弹簧激活胶囊） */}
        <nav
          aria-label="大屏视窗切换"
          onMouseLeave={() => setHoveredScene(null)}
          className={`relative hidden items-center gap-0.5 rounded-xl p-[3px] md:inline-flex ${
            darkMode ? 'cockpit-recessed-dark' : 'cockpit-recessed-light'
          }`}
        >
          {SCENES.map((item) => {
            const Icon = item.Icon;
            const active = scene === item.key;
            const isHover = hoveredScene === item.key && !active;
            return (
              <motion.button
                key={item.key}
                type="button"
                whileTap={{ scale: 0.97 }}
                onMouseEnter={() => setHoveredScene(item.key)}
                aria-pressed={active}
                onClick={() => switchScene(item.key)}
                className={`group/tab relative inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 lg:px-3 lg:text-[12px] ${
                  active
                    ? 'text-white'
                    : darkMode
                    ? 'text-slate-400 hover:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isHover && (
                  <motion.span
                    layoutId="screen-scene-hover"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className={`pointer-events-none absolute inset-0 rounded-[9px] ${
                      darkMode ? 'bg-white/[0.065]' : 'bg-white/80 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                    }`}
                  />
                )}
                {active && (
                  <motion.span
                    layoutId="screen-scene-pill"
                    transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                    className="pointer-events-none absolute inset-0 rounded-[9px] bg-gradient-to-b from-[#2F68F2] to-[#2050CB] shadow-[0_4px_14px_rgba(35,86,216,0.48),inset_0_1px_0_rgba(255,255,255,0.28)]"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 transition-transform duration-150 group-hover/tab:scale-110" />
                <span className="relative z-10">{item.label}</span>
              </motion.button>
            );
          })}
          {playlistOn && (
            <span
              className="pointer-events-none absolute inset-x-2.5 bottom-0 h-[2px] overflow-hidden rounded-full bg-white/10"
              aria-hidden="true"
            >
              <span
                className="block h-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)] transition-all duration-200"
                style={{ width: `${playlistProgress}%` }}
              />
            </span>
          )}
        </nav>

        {/* 右区：精密触感控制微组（凹槽筛选 | AI 速报 | 滑光工具轨 | 返回） */}
        <div className="flex shrink-0 items-center gap-1.5 text-xs sm:gap-2">
          {/* 凹槽筛选组（平板与桌面置于顶栏，手机端下沉至场景胶囊下方的专属深空控制条） */}
          <div
            className={`hidden items-center gap-0.5 rounded-xl p-[2.5px] md:inline-flex ${
              darkMode ? 'cockpit-recessed-dark' : 'cockpit-recessed-light'
            }`}
          >
            <ScreenSelect
              label="统计周期"
              value={period}
              options={PERIODS.map((p) => ({
                value: p.value,
                label: isWideDesktop ? `${currentYear} ${p.label}` : p.label,
              }))}
              onChange={(v) => setPeriod(v as CommandScreenPeriod)}
              darkMode={darkMode}
            />
            <span className={`h-3.5 w-px ${darkMode ? 'bg-white/10' : 'bg-[#CBD5E1]'}`} />
            <ScreenSelect
              label="大区筛选"
              value={activeRegion}
              options={COMMAND_SCREEN_REGIONS.map((r) => ({
                value: r,
                label: isWideDesktop
                  ? r
                  : r === '全部大区'
                  ? '全区'
                  : r.replace('大区', ''),
              }))}
              onChange={setActiveRegion}
              darkMode={darkMode}
            />
          </div>

          {/* 实时秒级心跳时钟 */}
          <span
            className={`hidden whitespace-nowrap font-mono text-[11px] font-medium tracking-tight tabular-nums xl:inline ${
              darkMode ? 'text-[#8AA3C9]' : 'text-slate-500'
            }`}
          >
            {nowText.slice(11)}
          </span>

          {/* AI 经营速报入口（高光斜边 + 扫光动效 + 快捷键气泡） */}
          <ScreenTooltip label="AI 经营速报" shortcut="A" darkMode={darkMode}>
            <ScreenButton
              variant="ai"
              size="md"
              iconOnly={isCompact}
              darkMode={darkMode}
              onClick={() => setAiBriefOpen(true)}
              ariaLabel="打开 AI 经营速报"
            >
              <Sparkles className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:rotate-12 group-hover/btn:scale-110" />
              <span className="hidden xl:inline">AI 速报</span>
            </ScreenButton>
          </ScreenTooltip>

          {/* 统一凹槽滑光工具轨 */}
          <div
            onMouseLeave={() => setHoveredUtil(null)}
            className={`inline-flex items-center gap-0.5 rounded-xl p-[2.5px] ${
              darkMode ? 'cockpit-recessed-dark' : 'cockpit-recessed-light'
            }`}
          >
            <ScreenTooltip label={playlistOn ? '停止自动轮巡' : '30s 自动轮巡'} shortcut="P" darkMode={darkMode}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onMouseEnter={() => setHoveredUtil('playlist')}
                onClick={() => setPlaylistOn((v) => !v)}
                aria-label={playlistOn ? '关闭场景轮播' : '开启场景轮播'}
                aria-pressed={playlistOn}
                className={`relative hidden h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 lg:inline-flex ${
                  playlistOn
                    ? 'cockpit-btn-primary font-semibold text-white'
                    : darkMode
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {hoveredUtil === 'playlist' && !playlistOn && (
                  <motion.span
                    layoutId="util-hover-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className={`pointer-events-none absolute inset-0 rounded-[8px] ${
                      darkMode ? 'bg-white/[0.08]' : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    }`}
                  />
                )}
                {playlistOn ? (
                  <Pause className="relative z-10 h-3 w-3" />
                ) : (
                  <Play className="relative z-10 h-3 w-3" />
                )}
                <span className="relative z-10 hidden xl:inline">{playlistOn ? '轮巡中' : '轮巡'}</span>
              </motion.button>
            </ScreenTooltip>

            <ScreenTooltip label="立即同步刷新" shortcut="R" darkMode={darkMode}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onMouseEnter={() => setHoveredUtil('refresh')}
                disabled={loadingRemote}
                onClick={triggerRefresh}
                aria-label="立即刷新数据"
                className={`relative hidden h-7 w-7 items-center justify-center rounded-[8px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 lg:inline-flex ${
                  darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {hoveredUtil === 'refresh' && (
                  <motion.span
                    layoutId="util-hover-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className={`pointer-events-none absolute inset-0 rounded-[8px] ${
                      darkMode ? 'bg-white/[0.08]' : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    }`}
                  />
                )}
                <RefreshCw
                  className={`relative z-10 h-3.5 w-3.5 transition-transform duration-500 ${
                    loadingRemote || manualSpin ? 'animate-spin text-sky-400' : ''
                  }`}
                />
              </motion.button>
            </ScreenTooltip>

            <ScreenTooltip label={darkMode ? '切至浅色投影' : '切至深海暗黑'} shortcut="L" darkMode={darkMode}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onMouseEnter={() => setHoveredUtil('theme')}
                onMouseDown={(e) => e.preventDefault()}
                aria-pressed={!darkMode}
                onClick={() => setDarkMode((v) => !v)}
                aria-label="切换深浅色主题"
                className={`relative inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-1.5 sm:px-2 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {hoveredUtil === 'theme' && (
                  <motion.span
                    layoutId="util-hover-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className={`pointer-events-none absolute inset-0 rounded-[8px] ${
                      darkMode ? 'bg-white/[0.08]' : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    }`}
                  />
                )}
                <span className="relative z-10 flex h-3.5 w-3.5 items-center justify-center">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={darkMode ? 'sun' : 'moon'}
                      initial={{ opacity: 0, rotate: -75, scale: 0.6 }}
                      animate={{ opacity: 1, rotate: 0, scale: 1 }}
                      exit={{ opacity: 0, rotate: 75, scale: 0.6 }}
                      transition={{ duration: 0.18, ease: SCREEN_EASE }}
                      className="inline-flex"
                    >
                      {darkMode ? (
                        <Sun className="h-3.5 w-3.5 text-amber-300" />
                      ) : (
                        <Moon className="h-3.5 w-3.5 text-[#2356D8]" />
                      )}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <span className="relative z-10 hidden xl:inline">{darkMode ? '浅色投影' : '深海暗黑'}</span>
              </motion.button>
            </ScreenTooltip>

            <ScreenTooltip label="快捷键速查" shortcut="?" darkMode={darkMode}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onMouseEnter={() => setHoveredUtil('keys')}
                onClick={() => setShortcutsOpen(true)}
                aria-label="快捷键速查"
                className={`relative hidden h-7 w-7 items-center justify-center rounded-[8px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 lg:inline-flex ${
                  darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {hoveredUtil === 'keys' && (
                  <motion.span
                    layoutId="util-hover-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className={`pointer-events-none absolute inset-0 rounded-[8px] ${
                      darkMode ? 'bg-white/[0.08]' : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    }`}
                  />
                )}
                <Keyboard className="relative z-10 h-3.5 w-3.5" />
              </motion.button>
            </ScreenTooltip>

            <ScreenTooltip label={isFs ? '退出全屏' : '全屏展示'} shortcut="F" darkMode={darkMode} align="end">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onMouseEnter={() => setHoveredUtil('fs')}
                onClick={toggleFullscreen}
                aria-label={isFs ? '退出全屏' : '全屏展示'}
                className={`group/fs relative hidden h-7 w-7 items-center justify-center rounded-[8px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 lg:inline-flex ${
                  darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {hoveredUtil === 'fs' && (
                  <motion.span
                    layoutId="util-hover-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className={`pointer-events-none absolute inset-0 rounded-[8px] ${
                      darkMode ? 'bg-white/[0.08]' : 'bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    }`}
                  />
                )}
                {isFs ? (
                  <Minimize2 className="relative z-10 h-3.5 w-3.5 transition-transform duration-150 group-hover/fs:scale-90" />
                ) : (
                  <Maximize2 className="relative z-10 h-3.5 w-3.5 transition-transform duration-150 group-hover/fs:scale-110" />
                )}
              </motion.button>
            </ScreenTooltip>
          </div>

          {/* 返回工作台（方向箭头微移 + 斜边高光） */}
          <ScreenButton
            variant={darkMode ? 'glass' : 'primary'}
            size="md"
            iconOnly={isCompact}
            darkMode={darkMode}
            ariaLabel="返回工作台"
            onClick={() => navigate('/application/synergy/enterprisePortal')}
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover/btn:-translate-x-0.5" />
            <span className="hidden lg:inline">返回</span>
          </ScreenButton>
        </div>
      </header>

      {/* 移动端掌上深空三场景切换胶囊 + 周期/大区精炼控制条 (<768px) */}
      <div
        className={`relative z-10 shrink-0 space-y-2 px-3 py-2 md:hidden ${
          darkMode
            ? 'border-b border-white/[0.07] bg-[#040B1A]/90 backdrop-blur-xl'
            : 'border-b border-[#DCE3EE] bg-white/95 backdrop-blur-xl'
        }`}
      >
        <div
          className={`grid w-full grid-cols-3 gap-1 rounded-xl p-[3px] ${
            darkMode ? 'cockpit-recessed-dark' : 'cockpit-recessed-light'
          }`}
        >
          {SCENES.map((item) => {
            const Icon = item.Icon;
            const active = scene === item.key;
            return (
              <motion.button
                key={item.key}
                type="button"
                whileTap={{ scale: 0.97 }}
                aria-pressed={active}
                onClick={() => switchScene(item.key)}
                className={`relative inline-flex min-h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : darkMode
                    ? 'text-slate-400'
                    : 'text-slate-600'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="screen-scene-pill-mobile"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="pointer-events-none absolute inset-0 rounded-[9px] bg-gradient-to-b from-[#2F68F2] to-[#2050CB] shadow-[0_3px_12px_rgba(35,86,216,0.48),inset_0_1px_0_rgba(255,255,255,0.28)]"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                <span className="relative z-10">{item.label}</span>
              </motion.button>
            );
          })}
        </div>

        {/* 掌上周期 / 大区与同步状态微条 */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div
            className={`inline-flex items-center gap-0.5 rounded-xl p-[2.5px] ${
              darkMode ? 'cockpit-recessed-dark' : 'cockpit-recessed-light'
            }`}
          >
            <ScreenSelect
              label="统计周期"
              value={period}
              options={PERIODS.map((p) => ({ value: p.value, label: `${currentYear} ${p.label}` }))}
              onChange={(v) => setPeriod(v as CommandScreenPeriod)}
              darkMode={darkMode}
            />
            <span className={`h-3.5 w-px ${darkMode ? 'bg-white/10' : 'bg-[#CBD5E1]'}`} />
            <ScreenSelect
              label="大区筛选"
              value={activeRegion}
              options={COMMAND_SCREEN_REGIONS.map((r) => ({ value: r, label: r }))}
              onChange={setActiveRegion}
              darkMode={darkMode}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className={`hidden font-mono text-[11px] tabular-nums min-[380px]:inline ${tokens.mutedTextClass}`}>
              {nowText.slice(11)}
            </span>
            <button
              type="button"
              disabled={loadingRemote}
              onClick={triggerRefresh}
              aria-label="立即刷新数据"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                darkMode
                  ? 'border-white/10 bg-white/[0.04] text-slate-300'
                  : 'border-[#DCE3EE] bg-white text-slate-600'
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRemote || manualSpin ? 'animate-spin text-sky-400' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 大屏主视窗容器（方向一致的空间连续性转场） */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col px-3 py-3 pb-6 sm:px-4 md:py-3.5 lg:py-2.5 xl:px-6 xl:py-3.5">
        <AnimatePresence mode="wait">
          <motion.div
            key={scene}
            initial={{ opacity: 0, x: sceneDir * 18, scale: 0.994 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: sceneDir * -14, scale: 0.996 }}
            transition={{ duration: 0.26, ease: SCREEN_EASE }}
            className="flex min-h-0 flex-1 flex-col"
          >
            {scene === 'overview' && (
              <OverviewScene
                snap={snap}
                tokens={tokens}
                activeRegion={activeRegion}
                onSelectRegion={setActiveRegion}
                onSwitchScene={switchScene}
                onDrilldown={setDrilldown}
                onFocus={setFocusId}
                pulseIndex={pulseIndex}
              />
            )}
            {scene === 'sales' && (
              <SalesBrandScene
                snap={snap}
                tokens={tokens}
                year={currentYear}
                onDrilldown={setDrilldown}
                onFocus={setFocusId}
              />
            )}
            {scene === 'delivery' && (
              <DeliveryServiceScene
                snap={snap}
                tokens={tokens}
                onDrilldown={setDrilldown}
                onFocus={setFocusId}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* 右侧原位下钻抽屉 */}
      <DrilldownDrawer
        payload={drilldown}
        channelEnabled={channelEnabled}
        tokens={tokens}
        onClose={() => setDrilldown(null)}
        onNavigate={(path) => navigate(path)}
        onSelectRegion={setActiveRegion}
      />

      {/* 单卡全屏放大聚焦浮层 */}
      <FocusZoomModal
        focusId={focusId}
        snap={snap}
        tokens={tokens}
        onClose={() => setFocusId(null)}
      />

      {/* 右侧 AI 经营速报抽屉 */}
      <AiBriefDrawer
        open={aiBriefOpen}
        snap={snap}
        tokens={tokens}
        onClose={() => setAiBriefOpen(false)}
        onSwitchScene={switchScene}
        onDrilldown={setDrilldown}
      />

      {/* 快捷键速查磨砂浮窗 */}
      <AnimatePresence>
        {shortcutsOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setShortcutsOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              ref={shortcutsRef}
              role="dialog"
              aria-modal="true"
              aria-label="大屏快捷键速查"
              tabIndex={-1}
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.2, ease: SCREEN_EASE }}
              onClick={(e) => e.stopPropagation()}
              className={`max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-2xl outline-none border p-5 shadow-[0_24px_60px_rgba(0,0,0,0.72)] backdrop-blur-2xl ${
                darkMode
                  ? 'border-white/[0.14] bg-[#061022]/95 text-slate-100'
                  : 'border-[#DCE3EE] bg-white text-slate-900'
              }`}
            >
              <div className={`flex items-center justify-between border-b pb-3 ${tokens.dividerClass}`}>
                <div className="flex items-center gap-2">
                  <Keyboard className={`h-4 w-4 ${darkMode ? 'text-sky-400' : 'text-[#2356D8]'}`} />
                  <span className="text-sm font-bold">大屏快捷键速查</span>
                </div>
                <ScreenButton
                  variant="glass"
                  size="xs"
                  iconOnly
                  darkMode={darkMode}
                  ariaLabel="关闭快捷键速查"
                  onClick={() => setShortcutsOpen(false)}
                >
                  <X className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:rotate-90" />
                </ScreenButton>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-x-5 gap-y-2.5 text-xs">
                {[
                  { key: '1 / 2 / 3', desc: '切换三大经营视窗' },
                  { key: 'L', desc: '深海暗黑 / 浅色投影' },
                  { key: 'P', desc: '开启 / 关闭 30s 轮巡' },
                  { key: 'A', desc: '打开 / 收起 AI 速报' },
                  { key: 'R', desc: '立即同步刷新数据' },
                  { key: 'F', desc: '进入 / 退出大屏全屏' },
                  { key: 'Space', desc: '暂停 / 恢复动态节拍' },
                  { key: '?', desc: '打开 / 关闭快捷键表' },
                  { key: 'Esc', desc: '关闭当前浮层或抽屉' },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-2 py-0.5">
                    <span className={tokens.mutedTextClass}>{item.desc}</span>
                    <kbd
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                        darkMode
                          ? 'border-white/[0.14] bg-white/[0.06] text-sky-300'
                          : 'border-[#CBD5E1] bg-[#F1F5F9] text-slate-700'
                      }`}
                    >
                      {item.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
