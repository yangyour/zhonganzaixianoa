import React, { useId } from 'react';
import { PRODUCT_LINE, type ProductLineId } from '@/config/productLine';

function cleanId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * 智企 DMP（渠道分销管理平台）精修独立徽标：
 * 倒角六边形建筑盾牌 + 立体折面渠道-D 中枢纹章 + 双菱核辐射节点。
 */
export const DmpCrestSvg: React.FC<{ className?: string }> = ({
  className = 'h-7 w-7',
}) => {
  const uid = cleanId(useId());
  const bg = `dmp-bg-${uid}`;
  const facet = `dmp-facet-${uid}`;
  const rim = `dmp-rim-${uid}`;
  const lower = `dmp-low-${uid}`;

  return (
    <svg viewBox="0 0 38 38" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bg} x1="4" y1="2" x2="34" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="48%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#27247A" />
        </linearGradient>
        <linearGradient id={facet} x1="19" y1="2" x2="34" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#1E1B4B" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id={rim} x1="6" y1="2" x2="32" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.72" />
          <stop offset="55%" stopColor="#2563EB" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.8" />
        </linearGradient>
        <linearGradient id={lower} x1="14" y1="20" x2="29" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DBEAFE" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
      </defs>
      <path
        d="M15.6 3.1 Q19 1.2 22.4 3.1 L31.0 8.1 Q34.4 10.1 34.4 14.0 L34.4 24.0 Q34.4 27.9 31.0 29.9 L22.4 34.9 Q19 36.8 15.6 34.9 L7.0 29.9 Q3.6 27.9 3.6 24.0 L3.6 14.0 Q3.6 10.1 7.0 8.1 Z"
        fill={`url(#${bg})`}
        stroke={`url(#${rim})`}
        strokeWidth="1"
      />
      <path d="M19 1.9 L33.6 10.4 V27.6 L19 36.1 Z" fill={`url(#${facet})`} />
      <path
        d="M16.3 5.2 Q19 3.7 21.7 5.2 L29.2 9.5 Q31.9 11.1 31.9 14.2 V23.8 Q31.9 26.9 29.2 28.5 L21.7 32.8 Q19 34.3 16.3 32.8 L8.8 28.5 Q6.1 26.9 6.1 23.8 V14.2 Q6.1 11.1 8.8 9.5 Z"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
        strokeWidth="0.75"
      />
      <path
        d="M11.1 11.0 C11.1 10.1 11.8 9.4 12.7 9.4 H15.6 V28.6 H12.7 C11.8 28.6 11.1 27.9 11.1 27.0 Z"
        fill="#FFFFFF"
      />
      <path
        d="M15.6 9.4 H19.2 C24.3 9.4 27.8 12.3 28.3 16.9 H24.1 C23.6 14.5 21.7 13.0 18.9 13.0 H15.6 Z"
        fill="#FFFFFF"
        fillOpacity="0.96"
      />
      <path
        d="M15.6 28.6 H19.2 C24.3 28.6 27.8 25.7 28.3 21.1 H24.1 C23.6 23.5 21.7 25.0 18.9 25.0 H15.6 Z"
        fill={`url(#${lower})`}
      />
      <path d="M17.8 19.0 L20.6 16.2 L23.4 19.0 L20.6 21.8 Z" fill="#FFFFFF" />
      <path d="M25.0 19.0 L26.9 17.1 L28.8 19.0 L26.9 20.9 Z" fill="#38BDF8" />
    </svg>
  );
};

/**
 * 智企 ECP（企业协同管理平台）精修独立徽标：
 * 精炼超椭圆天青钴蓝盾牌 + 动态三层协同 E 折翼棱镜 + 青碧脉冲核心。
 */
export const EcpCrestSvg: React.FC<{ className?: string }> = ({
  className = 'h-7 w-7',
}) => {
  const uid = cleanId(useId());
  const bg = `ecp-bg-${uid}`;
  const facet = `ecp-facet-${uid}`;
  const rim = `ecp-rim-${uid}`;
  const lower = `ecp-low-${uid}`;

  return (
    <svg viewBox="0 0 38 38" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bg} x1="3" y1="3" x2="35" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0EA5E9" />
          <stop offset="52%" stopColor="#2356D8" />
          <stop offset="100%" stopColor="#0E7490" />
        </linearGradient>
        <linearGradient id={facet} x1="20" y1="3" x2="35" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#083344" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id={rim} x1="4" y1="3" x2="34" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.78" />
          <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#0E7490" stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id={lower} x1="10" y1="22" x2="27" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#99F6E4" />
        </linearGradient>
      </defs>
      <rect
        x="2.5"
        y="2.5"
        width="33"
        height="33"
        rx="9.5"
        fill={`url(#${bg})`}
        stroke={`url(#${rim})`}
        strokeWidth="1"
      />
      <path
        d="M22.5 2.9 H26.0 C31.0 2.9 35.1 7.0 35.1 12.0 V26.0 C35.1 31.0 31.0 35.1 26.0 35.1 H15.5 Z"
        fill={`url(#${facet})`}
      />
      <rect
        x="4.8"
        y="4.8"
        width="28.4"
        height="28.4"
        rx="7.6"
        stroke="#FFFFFF"
        strokeOpacity="0.16"
        strokeWidth="0.75"
      />
      <path
        d="M10.4 10.8 C10.4 10.0 11.1 9.3 11.9 9.3 H27.5 L25.1 13.3 H14.4 V15.1 H10.4 Z"
        fill="#FFFFFF"
      />
      <rect x="10.4" y="17.1" width="3.9" height="3.9" rx="1.1" fill="#5EEAD4" />
      <path d="M15.9 17.1 H25.6 L23.5 21.0 H15.9 Z" fill="#FFFFFF" fillOpacity="0.95" />
      <path
        d="M10.4 23.0 H14.4 V24.7 H27.5 L25.1 28.7 H11.9 C11.1 28.7 10.4 28.0 10.4 27.2 Z"
        fill={`url(#${lower})`}
      />
    </svg>
  );
};

export const BrandCrestSvg: React.FC<{
  className?: string;
  productLine?: ProductLineId;
}> = ({ className = 'h-7 w-7', productLine = PRODUCT_LINE }) =>
  productLine === 'ecp' ? (
    <EcpCrestSvg className={className} />
  ) : (
    <DmpCrestSvg className={className} />
  );

const PLAQUE_SIZE_MAP = {
  xs: 'h-7 w-7',
  sm: 'h-8 w-8',
  md: 'h-9 w-9',
  lg: 'h-12 w-12',
} as const;

export const BrandGemPlaque: React.FC<{
  size?: keyof typeof PLAQUE_SIZE_MAP;
  className?: string;
  productLine?: ProductLineId;
}> = ({ size = 'md', className = '', productLine = PRODUCT_LINE }) => (
  <span
    className={`relative inline-flex shrink-0 items-center justify-center drop-shadow-[0_3px_8px_rgba(30,64,175,0.28)] ${PLAQUE_SIZE_MAP[size]} ${className}`}
  >
    <BrandCrestSvg productLine={productLine} className="h-full w-full" />
  </span>
);

const LOCKUP_HEIGHT_MAP = {
  sm: 'h-[28px]',
  md: 'h-[31px]',
  lg: 'h-[38px]',
  xl: 'h-[46px]',
} as const;

/**
 * 一体式商务矢量图文 Logo（自带定制几何英文字标 + 网格对齐中文副标，无需额外文字标签）
 */
export const BrandLogoLockup: React.FC<{
  size?: keyof typeof LOCKUP_HEIGHT_MAP;
  variant?: 'light' | 'dark';
  productLine?: ProductLineId;
  className?: string;
}> = ({
  size = 'md',
  variant = 'light',
  productLine = PRODUCT_LINE,
  className = '',
}) => {
  const uid = cleanId(useId());
  const isDark = variant === 'dark';
  const heightCls = LOCKUP_HEIGHT_MAP[size];

  if (productLine === 'ecp') {
    const bg = `ecp-lbg-${uid}`;
    const facet = `ecp-lfct-${uid}`;
    const rim = `ecp-lrim-${uid}`;
    const lower = `ecp-llow-${uid}`;
    const ink = `ecp-link-${uid}`;
    const accent = `ecp-lacc-${uid}`;

    return (
      <svg
        viewBox="0 0 116 38"
        fill="none"
        role="img"
        aria-label="智企 ECP 企业协同管理平台"
        className={`block shrink-0 w-auto select-none ${heightCls} ${className}`}
      >
        <defs>
          <linearGradient id={bg} x1="3" y1="3" x2="35" y2="35" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0EA5E9" />
            <stop offset="52%" stopColor="#2356D8" />
            <stop offset="100%" stopColor="#0E7490" />
          </linearGradient>
          <linearGradient id={facet} x1="20" y1="3" x2="35" y2="35" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#083344" stopOpacity="0.28" />
          </linearGradient>
          <linearGradient id={rim} x1="4" y1="3" x2="34" y2="35" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.78" />
            <stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#0E7490" stopOpacity="0.82" />
          </linearGradient>
          <linearGradient id={lower} x1="10" y1="22" x2="27" y2="29" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="100%" stopColor="#99F6E4" />
          </linearGradient>
          <linearGradient id={ink} x1="43" y1="5" x2="110" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0F172A" />
            <stop offset="68%" stopColor="#1E3A8A" />
            <stop offset="100%" stopColor="#0E7490" />
          </linearGradient>
          <linearGradient id={accent} x1="48" y1="12" x2="60" y2="15" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#0E7490" />
          </linearGradient>
        </defs>

        <rect
          x="2.5"
          y="2.5"
          width="33"
          height="33"
          rx="9.5"
          fill={`url(#${bg})`}
          stroke={`url(#${rim})`}
          strokeWidth="1"
        />
        <path
          d="M22.5 2.9 H26.0 C31.0 2.9 35.1 7.0 35.1 12.0 V26.0 C35.1 31.0 31.0 35.1 26.0 35.1 H15.5 Z"
          fill={`url(#${facet})`}
        />
        <rect
          x="4.8"
          y="4.8"
          width="28.4"
          height="28.4"
          rx="7.6"
          stroke="#FFFFFF"
          strokeOpacity="0.16"
          strokeWidth="0.75"
        />
        <path
          d="M10.4 10.8 C10.4 10.0 11.1 9.3 11.9 9.3 H27.5 L25.1 13.3 H14.4 V15.1 H10.4 Z"
          fill="#FFFFFF"
        />
        <rect x="10.4" y="17.1" width="3.9" height="3.9" rx="1.1" fill="#5EEAD4" />
        <path d="M15.9 17.1 H25.6 L23.5 21.0 H15.9 Z" fill="#FFFFFF" fillOpacity="0.95" />
        <path
          d="M10.4 23.0 H14.4 V24.7 H27.5 L25.1 28.7 H11.9 C11.1 28.7 10.4 28.0 10.4 27.2 Z"
          fill={`url(#${lower})`}
        />

        <g fill={isDark ? '#F8FAFC' : `url(#${ink})`}>
          <path d="M43.0 5.8 H59.0 L57.7 8.8 H46.7 V18.6 H59.0 V21.6 H43.0 Z" />
          <path d="M74.4 22.0 C68.3 22.0 64.2 18.7 64.2 13.7 C64.2 8.7 68.3 5.4 74.5 5.4 C78.1 5.4 81.0 6.8 82.8 9.2 L79.5 11.0 C78.4 9.5 76.7 8.6 74.5 8.6 C70.6 8.6 68.1 10.6 68.1 13.7 C68.1 16.8 70.6 18.8 74.5 18.8 C76.8 18.8 78.6 17.9 79.7 16.3 L83.0 18.2 C81.1 20.6 78.2 22.0 74.4 22.0 Z" />
          <path
            fillRule="evenodd"
            d="M88.8 5.8 H98.4 C103.1 5.8 106.0 8.0 106.0 11.4 C106.0 14.8 103.1 17.0 98.4 17.0 H92.5 V21.6 H88.8 Z M92.5 8.7 V14.1 H97.9 C100.6 14.1 102.2 13.0 102.2 11.4 C102.2 9.8 100.6 8.7 97.9 8.7 Z"
          />
        </g>
        <path
          d="M48.4 12.2 H58.4 L57.2 15.1 H48.4 Z"
          fill={isDark ? '#5EEAD4' : `url(#${accent})`}
        />
        <text
          x="43.0"
          y="33.0"
          fill={isDark ? '#94A3B8' : '#475569'}
          fontSize="9.2"
          fontWeight="600"
          textLength="63"
          lengthAdjust="spacing"
          fontFamily="'PingFang SC','Microsoft YaHei',sans-serif"
        >
          智企
          <tspan fill={isDark ? '#5EEAD4' : '#0EA5E9'}>·</tspan>
          企业协同
        </text>
      </svg>
    );
  }

  const bg = `dmp-lbg-${uid}`;
  const facet = `dmp-lfct-${uid}`;
  const rim = `dmp-lrim-${uid}`;
  const lower = `dmp-llow-${uid}`;
  const ink = `dmp-link-${uid}`;
  const coreAccent = `dmp-lcore-${uid}`;

  return (
    <svg
      viewBox="0 0 116 38"
      fill="none"
      role="img"
      aria-label="智企 DMP 渠道分销管理平台"
      className={`block shrink-0 w-auto select-none ${heightCls} ${className}`}
    >
      <defs>
        <linearGradient id={bg} x1="4" y1="2" x2="34" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="48%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#27247A" />
        </linearGradient>
        <linearGradient id={facet} x1="19" y1="2" x2="34" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#1E1B4B" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id={rim} x1="6" y1="2" x2="32" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.72" />
          <stop offset="55%" stopColor="#2563EB" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.8" />
        </linearGradient>
        <linearGradient id={lower} x1="14" y1="20" x2="29" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DBEAFE" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
        <linearGradient id={ink} x1="43" y1="5" x2="112" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F172A" />
          <stop offset="72%" stopColor="#172554" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={coreAccent} x1="49" y1="11" x2="54" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#2356D8" />
        </linearGradient>
      </defs>

      <path
        d="M15.6 3.1 Q19 1.2 22.4 3.1 L31.0 8.1 Q34.4 10.1 34.4 14.0 L34.4 24.0 Q34.4 27.9 31.0 29.9 L22.4 34.9 Q19 36.8 15.6 34.9 L7.0 29.9 Q3.6 27.9 3.6 24.0 L3.6 14.0 Q3.6 10.1 7.0 8.1 Z"
        fill={`url(#${bg})`}
        stroke={`url(#${rim})`}
        strokeWidth="1"
      />
      <path d="M19 1.9 L33.6 10.4 V27.6 L19 36.1 Z" fill={`url(#${facet})`} />
      <path
        d="M16.3 5.2 Q19 3.7 21.7 5.2 L29.2 9.5 Q31.9 11.1 31.9 14.2 V23.8 Q31.9 26.9 29.2 28.5 L21.7 32.8 Q19 34.3 16.3 32.8 L8.8 28.5 Q6.1 26.9 6.1 23.8 V14.2 Q6.1 11.1 8.8 9.5 Z"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
        strokeWidth="0.75"
      />
      <path
        d="M11.1 11.0 C11.1 10.1 11.8 9.4 12.7 9.4 H15.6 V28.6 H12.7 C11.8 28.6 11.1 27.9 11.1 27.0 Z"
        fill="#FFFFFF"
      />
      <path
        d="M15.6 9.4 H19.2 C24.3 9.4 27.8 12.3 28.3 16.9 H24.1 C23.6 14.5 21.7 13.0 18.9 13.0 H15.6 Z"
        fill="#FFFFFF"
        fillOpacity="0.96"
      />
      <path
        d="M15.6 28.6 H19.2 C24.3 28.6 27.8 25.7 28.3 21.1 H24.1 C23.6 23.5 21.7 25.0 18.9 25.0 H15.6 Z"
        fill={`url(#${lower})`}
      />
      <path d="M17.8 19.0 L20.6 16.2 L23.4 19.0 L20.6 21.8 Z" fill="#FFFFFF" />
      <path d="M25.0 19.0 L26.9 17.1 L28.8 19.0 L26.9 20.9 Z" fill="#38BDF8" />

      <g fill={isDark ? '#F8FAFC' : `url(#${ink})`}>
        <path
          fillRule="evenodd"
          d="M43.0 5.8 H51.4 C57.0 5.8 60.6 8.8 60.6 13.7 C60.6 18.6 57.0 21.6 51.4 21.6 H43.0 Z M46.6 8.8 V18.6 H51.1 C54.7 18.6 56.8 16.8 56.8 13.7 C56.8 10.6 54.7 8.8 51.1 8.8 Z"
        />
        <path d="M65.4 21.6 V5.8 H69.5 L76.4 15.8 L83.3 5.8 H87.4 V21.6 H83.9 V11.2 L77.6 20.1 H75.2 L68.9 11.2 V21.6 Z" />
        <path
          fillRule="evenodd"
          d="M92.6 5.8 H101.8 C106.4 5.8 109.2 8.0 109.2 11.4 C109.2 14.8 106.4 17.0 101.8 17.0 H96.3 V21.6 H92.6 Z M96.3 8.7 V14.1 H101.3 C103.9 14.1 105.5 13.0 105.5 11.4 C105.5 9.8 103.9 8.7 101.3 8.7 Z"
        />
      </g>
      <path
        d="M49.2 13.7 L51.2 11.7 L53.2 13.7 L51.2 15.7 Z"
        fill={isDark ? '#38BDF8' : `url(#${coreAccent})`}
      />
      <text
        x="43.0"
        y="33.0"
        fill={isDark ? '#94A3B8' : '#475569'}
        fontSize="9.2"
        fontWeight="600"
        textLength="66.2"
        lengthAdjust="spacing"
        fontFamily="'PingFang SC','Microsoft YaHei',sans-serif"
      >
        智企
        <tspan fill={isDark ? '#38BDF8' : '#2356D8'}>·</tspan>
        渠道分销
      </text>
    </svg>
  );
};
