import { useEffect, useState } from 'react';

export const VIEWPORT_BREAKPOINTS = {
  mobileMax: 767,
  tabletMax: 1023,
  desktopMin: 1024,
} as const;

export type ViewportBreakpoint = 'mobile' | 'tablet' | 'desktop';

export interface ViewportState {
  width: number;
  height: number;
  /** < 768px */
  isMobile: boolean;
  /** 768px ~ 1023px */
  isTablet: boolean;
  /** < 1024px (Mobile + Tablet Portrait) */
  isCompact: boolean;
  /** >= 1024px (Tablet Landscape + Desktop) */
  isDesktop: boolean;
  /** Coarse pointer or touch-capable viewport */
  isTouch: boolean;
  breakpoint: ViewportBreakpoint;
  orientation: 'portrait' | 'landscape';
}

function readViewportState(): ViewportState {
  if (typeof window === 'undefined') {
    return {
      width: 1440,
      height: 900,
      isMobile: false,
      isTablet: false,
      isCompact: false,
      isDesktop: true,
      isTouch: false,
      breakpoint: 'desktop',
      orientation: 'landscape',
    };
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const isMobile = width <= VIEWPORT_BREAKPOINTS.mobileMax;
  const isTablet = width > VIEWPORT_BREAKPOINTS.mobileMax && width <= VIEWPORT_BREAKPOINTS.tabletMax;
  const isCompact = width <= VIEWPORT_BREAKPOINTS.tabletMax;
  const isDesktop = width >= VIEWPORT_BREAKPOINTS.desktopMin;
  const breakpoint: ViewportBreakpoint = isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop';
  const orientation: 'portrait' | 'landscape' = height >= width ? 'portrait' : 'landscape';
  const isTouch = Boolean(
    window.matchMedia?.('(pointer: coarse)').matches ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
  );

  return {
    width,
    height,
    isMobile,
    isTablet,
    isCompact,
    isDesktop,
    isTouch,
    breakpoint,
    orientation,
  };
}

/**
 * 全站统一视口断点与触控状态 Hook（只读共享契约）
 * - Mobile: < 768px
 * - Tablet Portrait: 768px ~ 1023px
 * - Desktop / Tablet Landscape: >= 1024px
 */
export function useViewport(): ViewportState {
  const [state, setState] = useState<ViewportState>(() => readViewportState());

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    let rafId = 0;
    const sync = () => {
      rafId = 0;
      const next = readViewportState();
      setState((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.isTouch === next.isTouch
          ? prev
          : next
      );
    };

    const scheduleSync = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(sync);
    };

    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    const coarseMql = window.matchMedia?.('(pointer: coarse)');
    coarseMql?.addEventListener?.('change', scheduleSync);

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      coarseMql?.removeEventListener?.('change', scheduleSync);
    };
  }, []);

  return state;
}

/**
 * 轻量媒体查询 Hook，适用于细粒度容器/方向判断
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mql = window.matchMedia(query);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}
