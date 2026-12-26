import React from 'react';

/**
 * 全局共享双色琉璃（Duotone Sculpted）SVG 渐变定义
 * 在 App.tsx 根节点挂载一次，避免同页面重复 SVG gradient id。
 */
export const ArtisanSvgDefs: React.FC = () => (
  <svg
    width="0"
    height="0"
    style={{ position: 'absolute', pointerEvents: 'none', overflow: 'hidden' }}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="oa-duo-jet" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
        <stop stopColor="#06B6D4" />
        <stop offset="1" stopColor="#0284C7" />
      </linearGradient>
      <linearGradient id="oa-duo-bell" x1="5" y1="3.5" x2="19" y2="18" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FBBF24" />
        <stop offset="1" stopColor="#EA580C" />
      </linearGradient>
      <linearGradient id="oa-duo-ret" x1="4" y1="6" x2="19" y2="17" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FB7185" />
        <stop offset="1" stopColor="#E11D48" />
      </linearGradient>
      <linearGradient id="oa-duo-rec" x1="6" y1="6" x2="18" y2="18" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FB923C" />
        <stop offset="1" stopColor="#DC2626" />
      </linearGradient>
      <linearGradient id="oa-duo-aistar" x1="3" y1="3" x2="18" y2="18" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFFFF" />
        <stop offset="1" stopColor="#E0E7FF" />
      </linearGradient>
      <linearGradient id="oa-duo-user" x1="4" y1="4" x2="18" y2="20" gradientUnits="userSpaceOnUse">
        <stop stopColor="#A855F7" />
        <stop offset="1" stopColor="#6D28D9" />
      </linearGradient>
      <linearGradient id="oa-duo-diamond" x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
        <stop stopColor="#38BDF8" />
        <stop offset="1" stopColor="#2563EB" />
      </linearGradient>
      <linearGradient id="oa-duo-crown" x1="3" y1="5" x2="21" y2="19" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FBBF24" />
        <stop offset="1" stopColor="#EA580C" />
      </linearGradient>
      <linearGradient id="oa-duo-tri" x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
        <stop stopColor="#8B5CF6" />
        <stop offset="1" stopColor="#4338CA" />
      </linearGradient>
    </defs>
  </svg>
);

interface GlyphProps {
  className?: string;
}

/* ==================== 按钮双色琉璃图标 ==================== */

export const DuoPlusStarIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M10 3.6V16.4M3.6 10H16.4" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="15.2" cy="4.8" r="1.3" fill="#BAE6FD" />
  </svg>
);

export const DuoCloudCheckIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2.5L4.5 5.6V11.3C4.5 16.2 7.7 20.5 12 21.8C16.3 20.5 19.5 16.2 19.5 11.3V5.6L12 2.5Z"
      fill="#C7D2FE"
      fillOpacity="0.34"
      stroke="#FFFFFF"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M8.8 12.2L11 14.4L15.6 9.8"
      stroke="#FFFFFF"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuoApproveSealIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2.5L14.6 4.4L17.8 4.6L19 7.6L21.5 9.6L20.7 12.7L21.5 15.8L19 17.8L17.8 20.8L14.6 21L12 22.9L9.4 21L6.2 20.8L5 17.8L2.5 15.8L3.3 12.7L2.5 9.6L5 7.6L6.2 4.6L9.4 4.4L12 2.5Z"
      fill="#A7F3D0"
      fillOpacity="0.34"
      stroke="#FFFFFF"
      strokeWidth="1.45"
      strokeLinejoin="round"
    />
    <path
      d="M8.6 12.8L11 15.1L15.8 10.2"
      stroke="#FFFFFF"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuoAddSignerIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="9.5" cy="7.8" r="3.6" fill="url(#oa-duo-user)" />
    <path
      d="M3.2 19.4C3.2 15.8 6 13.6 9.5 13.6C13 13.6 15.8 15.8 15.8 19.4"
      fill="#A855F7"
      fillOpacity="0.26"
      stroke="#6D28D9"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <circle cx="18.2" cy="11.2" r="3.6" fill="#EC4899" fillOpacity="0.18" />
    <path d="M18.2 9.1V13.3M16.1 11.2H20.3" stroke="#DB2777" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const DuoPaperJetIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M21.2 3.4L3.1 10.6C2.4 10.9 2.4 11.9 3.1 12.2L9.4 14.7L18.4 6.6L11.3 15.7L14.6 20.6C15 21.2 15.9 21.1 16.2 20.4L21.8 4.4C22 3.8 21.7 3.2 21.2 3.4Z"
      fill="url(#oa-duo-jet)"
    />
    <path d="M9.4 14.7L11.3 15.7L11.4 19.8L13.5 17.5" fill="#0369A1" fillOpacity="0.55" />
  </svg>
);

export const DuoGoldBellIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 3.5C8.4 3.5 5.8 6.3 5.8 10V13.8L4.2 16.2C3.8 16.8 4.2 17.6 5 17.6H19C19.8 17.6 20.2 16.8 19.8 16.2L18.2 13.8V10C18.2 6.3 15.6 3.5 12 3.5Z"
      fill="url(#oa-duo-bell)"
    />
    <path d="M9.5 19.2C10.1 20.3 11 21 12 21C13 21 13.9 20.3 14.5 19.2" stroke="#C2410C" strokeWidth="2" strokeLinecap="round" />
    <path d="M19.5 6.8C20.5 7.8 21.1 9.2 21.2 10.6M4.5 6.8C3.5 7.8 2.9 9.2 2.8 10.6" stroke="#F59E0B" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M9 8.2C9.5 6.8 10.6 6 12 5.8" stroke="#FEF3C7" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const DuoChopSealIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3C10.1 3 8.8 4.4 9.1 6.3L9.8 10.5H14.2L14.9 6.3C15.2 4.4 13.9 3 12 3Z" fill="#FEF3C7" />
    <rect x="5" y="10.8" width="14" height="5.2" rx="2" fill="#FFFFFF" />
    <rect x="4" y="18.2" width="16" height="2.4" rx="1.2" fill="#FDE68A" />
  </svg>
);

export const DuoReturnRibbonIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M9.6 6.2L4.2 10.8L9.6 15.4V12.5C13.9 12.5 16.8 13.9 19 17.2C18.5 12.1 15.4 9.1 9.6 9.1V6.2Z"
      fill="url(#oa-duo-ret)"
      stroke="#BE123C"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuoRecallArcIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" fill="#FDBA74" fillOpacity="0.28" />
    <path d="M7.4 9.2A6.2 6.2 0 1 1 7.6 16.4" stroke="url(#oa-duo-rec)" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M5.4 6.5V10.4H9.3" stroke="#EA580C" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoVoidShieldIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2.6L4.6 5.7V11.3C4.6 16.2 7.8 20.5 12 21.8C16.2 20.5 19.4 16.2 19.4 11.3V5.7L12 2.6Z"
      fill="#FDA4AF"
      fillOpacity="0.32"
      stroke="#FFFFFF"
      strokeWidth="1.55"
      strokeLinejoin="round"
    />
    <path d="M9.2 9.4L14.8 15M14.8 9.4L9.2 15" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const DuoAiStarsIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`oa-ai-stars shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M10.5 3L12.5 8.5L18 10.5L12.5 12.5L10.5 18L8.5 12.5L3 10.5L8.5 8.5L10.5 3Z" fill="url(#oa-duo-aistar)" />
    <path d="M18.2 3.5L19 5.8L21.3 6.6L19 7.4L18.2 9.7L17.4 7.4L15.1 6.6L17.4 5.8L18.2 3.5Z" fill="#7DD3FC" />
    <path d="M17.5 15L18.2 17L20.2 17.7L18.2 18.4L17.5 20.4L16.8 18.4L14.8 17.7L16.8 17L17.5 15Z" fill="#FDE68A" />
  </svg>
);

export const DuoCockpitIcon: React.FC<GlyphProps & { dark?: boolean }> = ({
  className = 'h-4 w-4',
  dark = false,
}) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect
      x="2.5"
      y="4"
      width="19"
      height="13"
      rx="3"
      fill={dark ? '#38BDF8' : '#3B82F6'}
      fillOpacity={dark ? '0.22' : '0.16'}
      stroke={dark ? '#7DD3FC' : '#2563EB'}
      strokeWidth="1.6"
    />
    <path
      d="M7.5 13V10.5M12 13V8M16.5 13V9.3"
      stroke={dark ? '#34D399' : '#0EA5E9'}
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path d="M9 20H15" stroke={dark ? '#93C5FD' : '#4F46E5'} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const DuoExportDocIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6 3.5H13.5L18 8V19C18 20 17.2 20.8 16.2 20.8H6C5 20.8 4.2 20 4.2 19V5.3C4.2 4.3 5 3.5 6 3.5Z"
      fill="#10B981"
      fillOpacity="0.20"
      stroke="#059669"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <g className="oa-ic-arrow">
      <path d="M11 10V16.8M8.4 14.3L11 16.9L13.6 14.3" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </svg>
);

export const DuoImportCloudIcon: React.FC<GlyphProps> = ({ className = 'h-4 w-4' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M7 18.5H17.2C19.3 18.5 21 16.9 21 14.8C21 12.9 19.6 11.4 17.8 11.1C17.3 7.8 14.5 5.3 11.1 5.3C7.4 5.3 4.4 8.3 4.4 12C4.4 12.3 4.4 12.6 4.5 12.9C3.6 13.5 3 14.6 3 15.8C3 17.3 4.8 18.5 7 18.5Z"
      fill="#0EA5E9"
      fillOpacity="0.22"
      stroke="#0284C7"
      strokeWidth="1.5"
    />
    <g className="oa-ic-arrow">
      <path d="M12 16.2V10M9.4 12.4L12 9.8L14.6 12.4" stroke="#0284C7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </svg>
);

export const DuoSlidersIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 7H20M4 12H20M4 17H20" stroke="#6366F1" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
    <circle className="oa-sl-1" cx="8.5" cy="7" r="2.6" fill="#4F46E5" />
    <circle className="oa-sl-2" cx="15.5" cy="12" r="2.6" fill="#2563EB" />
    <circle className="oa-sl-3" cx="10" cy="17" r="2.6" fill="#0EA5E9" />
  </svg>
);

export const DuoOrbitRefreshIcon: React.FC<GlyphProps & { spinning?: boolean }> = ({
  className = 'h-3.5 w-3.5',
  spinning = false,
}) => (
  <svg className={`shrink-0 ${spinning ? 'animate-spin' : ''} ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M19.2 10.5A7.5 7.5 0 0 0 6.5 6.9" stroke="#2563EB" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M4.8 13.5A7.5 7.5 0 0 0 17.5 17.1" stroke="#0EA5E9" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M19.8 6.4V10.8H15.4" stroke="#2563EB" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4.2 17.6V13.2H8.6" stroke="#0EA5E9" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoPrinterIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7 8V4.5C7 3.7 7.7 3 8.5 3H15.5C16.3 3 17 3.7 17 4.5V8" fill="#CBD5E1" stroke="#475569" strokeWidth="1.5" />
    <rect x="3.5" y="8" width="17" height="8.5" rx="2.5" fill="#475569" fillOpacity="0.16" stroke="#334155" strokeWidth="1.5" />
    <rect x="7" y="13.5" width="10" height="7" rx="1.5" fill="#FFFFFF" stroke="#334155" strokeWidth="1.5" />
    <circle cx="17" cy="11" r="1.2" fill="#10B981" />
  </svg>
);

/* ==================== 行内微双色图标 ==================== */

export const DuoRowCheckIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="2.5" y="3" width="15" height="14" rx="4" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5" />
    <path d="M6.8 10.2L9 12.4L13.5 7.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoRowChevronIcon: React.FC<GlyphProps> = ({ className = 'h-3 w-3' }) => (
  <svg className={`oa-rk-go shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M7.5 5.5L12.5 10L7.5 14.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoRowRocketIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M14.8 5.2C12.2 5.2 9.4 6.5 7.6 8.3L5.2 8.7L4 11.2L6.6 11.9L8.1 13.4L8.8 16L11.3 14.8L11.7 12.4C13.5 10.6 14.8 7.8 14.8 5.2Z"
      fill="currentColor"
      fillOpacity="0.24"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuoRowBellIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 3C7.2 3 5.2 5.2 5.2 8V11.2L4 13.2C3.7 13.7 4 14.3 4.6 14.3H15.4C16 14.3 16.3 13.7 16 13.2L14.8 11.2V8C14.8 5.2 12.8 3 10 3Z"
      fill="#F59E0B"
      fillOpacity="0.32"
      stroke="#D97706"
      strokeWidth="1.6"
    />
    <path d="M8.2 16C8.6 16.8 9.2 17.3 10 17.3C10.8 17.3 11.4 16.8 11.8 16" stroke="#C2410C" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export const DuoRowCardIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="3" y="4" width="14" height="12" rx="2.8" fill="#8B5CF6" fillOpacity="0.22" stroke="#6D28D9" strokeWidth="1.5" />
    <path d="M6.5 8.5H13.5M6.5 11.8H11" stroke="#6D28D9" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const DuoRowUndoIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M6.2 8A5 5 0 1 1 6.8 13.8" stroke="#EA580C" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M4.8 5.8V8.8H7.8" stroke="#EA580C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ==================== SLA 与状态 / 勋章双色琉璃图标 ==================== */

export const DuoSlaAlertIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 2.2L17.8 15.6C18.2 16.3 17.7 17.2 16.9 17.2H3.1C2.3 17.2 1.8 16.3 2.2 15.6L10 2.2Z"
      fill="#FDE68A"
      fillOpacity="0.35"
      stroke="#FFFFFF"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path d="M10 7.4V11.2" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    <circle cx="10" cy="14" r="1.1" fill="#FDE68A" />
  </svg>
);

export const DuoSlaHourglassIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M5.5 3H14.5M5.5 17H14.5M6.8 3V6.3C6.8 7.6 8.2 8.9 10 10C11.8 8.9 13.2 7.6 13.2 6.3V3M6.8 17V13.7C6.8 12.4 8.2 11.1 10 10C11.8 11.1 13.2 12.4 13.2 13.7V17"
      fill="#FEF3C7"
      fillOpacity="0.30"
      stroke="#FFFFFF"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuoSlaClockBlueIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7.2" fill="#3B82F6" fillOpacity="0.18" stroke="#2563EB" strokeWidth="1.5" />
    <path d="M10 6.2V10.2L12.8 11.8" stroke="#1D4ED8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoSlaBoltIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M11 2.2L4.2 11H10L9 17.8L15.8 9H10L11 2.2Z"
      fill="#FDE68A"
      fillOpacity="0.45"
      stroke="#FFFFFF"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  </svg>
);

export const DuoSlaDoneIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7.2" fill="#A7F3D0" fillOpacity="0.34" stroke="#FFFFFF" strokeWidth="1.5" />
    <path d="M6.8 10.2L9 12.4L13.5 7.8" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoMiniClockIcon: React.FC<GlyphProps> = ({ className = 'h-3 w-3' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="6" fill="#94A3B8" fillOpacity="0.14" stroke="#94A3B8" strokeWidth="1.3" />
    <path d="M8 4.8V8.2L10.2 9.4" stroke="#64748B" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const DuoStatusDoneIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" fill="#10B981" fillOpacity="0.22" stroke="#059669" strokeWidth="1.5" />
    <path d="M6.8 10.2L9 12.4L13.5 7.8" stroke="#059669" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoStatusRunIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" fill="#3B82F6" fillOpacity="0.18" stroke="#2563EB" strokeWidth="1.5" />
    <path d="M6.5 10H8.5L9.8 7L11.2 13L12.5 10H13.8" stroke="#1D4ED8" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoStatusWaitIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" fill="#F59E0B" fillOpacity="0.22" stroke="#D97706" strokeWidth="1.5" />
    <path d="M10 6.2V10.2L12.6 11.8" stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const DuoStatusErrIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" fill="#F43F5E" fillOpacity="0.22" stroke="#E11D48" strokeWidth="1.5" />
    <path d="M7.6 7.6L12.4 12.4M12.4 7.6L7.6 12.4" stroke="#BE123C" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const DuoStatusTrendIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M3.5 14L8 9.5L11 12.5L16.5 6.5" stroke="#7C3AED" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12.5 6.5H16.5V10.5" stroke="#A855F7" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoStatusDraftIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7" fill="#94A3B8" fillOpacity="0.16" stroke="#64748B" strokeWidth="1.5" strokeDasharray="3.2 2.4" />
  </svg>
);

export const DuoStatusVoidIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="7" stroke="#94A3B8" strokeWidth="1.5" />
    <path d="M5.2 5.2L14.8 14.8" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const DuoDiamondCrestIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 2.5L17 8.2L10 17.5L3 8.2L10 2.5Z"
      fill="url(#oa-duo-diamond)"
      fillOpacity="0.28"
      stroke="#2563EB"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path d="M3.5 8.2H16.5M10 2.8L7.6 8.2L10 17.2L12.4 8.2L10 2.8Z" stroke="#38BDF8" strokeWidth="1.1" />
  </svg>
);

export const DuoTriangleCrestIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 3.2L16.5 15H3.5L10 3.2Z"
      fill="url(#oa-duo-tri)"
      fillOpacity="0.24"
      stroke="#4F46E5"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <circle cx="10" cy="3.2" r="1.8" fill="#7C3AED" />
    <circle cx="16.5" cy="15" r="1.8" fill="#4F46E5" />
    <circle cx="3.5" cy="15" r="1.8" fill="#4F46E5" />
  </svg>
);

export const DuoMspCloudIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M6.2 15.2H14.5C16.4 15.2 17.8 13.8 17.8 12C17.8 10.3 16.6 9 15 8.8C14.5 6.1 12.1 4.2 9.4 4.2C6.3 4.2 3.8 6.7 3.8 9.8C2.9 10.3 2.2 11.3 2.2 12.5C2.2 14 3.9 15.2 6.2 15.2Z"
      fill="#06B6D4"
      fillOpacity="0.26"
      stroke="#0E7490"
      strokeWidth="1.5"
    />
  </svg>
);

export const DuoCrownIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M3 14.5L4.5 6.5L8.2 9.8L10 5L11.8 9.8L15.5 6.5L17 14.5H3Z"
      fill="url(#oa-duo-crown)"
      fillOpacity="0.34"
      stroke="#D97706"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path d="M3.5 16.8H16.5" stroke="#EA580C" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const DuoPriceTagIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M3 3H9.8L17.2 10.4L10.4 17.2L3 9.8V3Z"
      fill="#FB923C"
      fillOpacity="0.28"
      stroke="#EA580C"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <circle cx="6.8" cy="6.8" r="1.3" fill="#C2410C" />
  </svg>
);

export const DuoShieldOkIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 2.4L3.8 5V9.6C3.8 13.6 6.4 17 10 18C13.6 17 16.2 13.6 16.2 9.6V5L10 2.4Z"
      fill="#10B981"
      fillOpacity="0.25"
      stroke="#059669"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path d="M7.2 10.2L9.2 12.2L13 8.4" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DuoP1ShieldIcon: React.FC<GlyphProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M10 2.4L3.8 5V9.6C3.8 13.6 6.4 17 10 18C13.6 17 16.2 13.6 16.2 9.6V5L10 2.4Z"
      fill="#FDA4AF"
      fillOpacity="0.34"
      stroke="#FFFFFF"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path d="M10.5 6.4L7.8 10.4H10.2L9.5 14L12.4 9.8H10L10.5 6.4Z" fill="#FDE68A" />
  </svg>
);
