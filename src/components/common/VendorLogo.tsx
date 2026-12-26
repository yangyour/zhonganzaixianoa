import React from 'react';
import aliyunLogo from '@/assets/vendors/aliyun.svg';
import anhengLogo from '@/assets/vendors/anheng.png';
import ankkiLogo from '@/assets/vendors/ankki.png';
import chaitinLogo from '@/assets/vendors/chaitin.png';
import ciscoLogo from '@/assets/vendors/cisco.svg';
import djiLogo from '@/assets/vendors/dji.svg';
import h3cLogo from '@/assets/vendors/h3c.png';
import hillstoneLogo from '@/assets/vendors/hillstone.svg';
import huaweiLogo from '@/assets/vendors/huawei.svg';
import ipguardLogo from '@/assets/vendors/ipguard.png';
import jitLogo from '@/assets/vendors/jit.png';
import kstarLogo from '@/assets/vendors/kstar.png';
import paraviewLogo from '@/assets/vendors/paraview.png';
import qingtengLogo from '@/assets/vendors/qingteng.png';
import sangforLogo from '@/assets/vendors/sangfor.png';
import secsmartLogo from '@/assets/vendors/secsmart.png';
import tencentcloudLogo from '@/assets/vendors/tencentcloud.svg';
import topsecLogo from '@/assets/vendors/topsec.png';
import zhonganLogo from '@/assets/vendors/zhongan.png';

export interface VendorMeta {
  canonical: string;
  accent: string;
  src?: string;
  /** 宽幅标识（如 Cisco / Hillstone / DJI / KSTAR / ANKKI）保持自然宽高比 */
  wide?: boolean;
  /** 离线内联几何矢量 SVG 标识（24×24 viewBox，避免单字方框） */
  inlineSvg?: 'wenting' | 'hanteyun';
}

const VENDOR_ALIASES: Record<string, string> = {
  华为: '华为',
  huawei: '华为',
  深信服: '深信服',
  sangfor: '深信服',
  'ip-guard': 'IP-guard',
  ipguard: 'IP-guard',
  ipg: 'IP-guard',
  文亭: '文亭',
  wenting: '文亭',
  腾讯云: '腾讯云',
  tencentcloud: '腾讯云',
  阿里云: '阿里云',
  aliyun: '阿里云',
  长亭: '长亭',
  chaitin: '长亭',
  天融信: '天融信',
  topsec: '天融信',
  安恒: '安恒',
  anheng: '安恒',
  青藤云: '青藤云',
  qingteng: '青藤云',
  华三: '华三',
  h3c: '华三',
  思科: '思科',
  cisco: '思科',
  山石网科: '山石网科',
  hillstone: '山石网科',
  科士达: '科士达',
  kstar: '科士达',
  闪捷: '闪捷',
  secsmart: '闪捷',
  昂楷: '昂楷',
  ankki: '昂楷',
  吉大正元: '吉大正元',
  jit: '吉大正元',
  派拉: '派拉',
  paraview: '派拉',
  大疆: '大疆',
  dji: '大疆',
  瀚特云: '瀚特云',
  hanteyun: '瀚特云',
  众安在线: '众安在线',
  zhongan: '众安在线',
};

export const VENDOR_REGISTRY: Record<string, VendorMeta> = {
  华为: { canonical: '华为', accent: '#CF0A2C', src: huaweiLogo },
  深信服: { canonical: '深信服', accent: '#1E50D8', src: sangforLogo },
  'IP-guard': { canonical: 'IP-guard', accent: '#1D4ED8', src: ipguardLogo },
  长亭: { canonical: '长亭', accent: '#16A34A', src: chaitinLogo },
  腾讯云: { canonical: '腾讯云', accent: '#006EFF', src: tencentcloudLogo, wide: true },
  阿里云: { canonical: '阿里云', accent: '#FF6A00', src: aliyunLogo, wide: true },
  安恒: { canonical: '安恒', accent: '#D9232E', src: anhengLogo },
  天融信: { canonical: '天融信', accent: '#DC2626', src: topsecLogo },
  青藤云: { canonical: '青藤云', accent: '#06B6D4', src: qingtengLogo },
  华三: { canonical: '华三', accent: '#D9232E', src: h3cLogo },
  思科: { canonical: '思科', accent: '#049FD9', src: ciscoLogo, wide: true },
  山石网科: { canonical: '山石网科', accent: '#003285', src: hillstoneLogo, wide: true },
  科士达: { canonical: '科士达', accent: '#1D4ED8', src: kstarLogo, wide: true },
  大疆: { canonical: '大疆', accent: '#0F172A', src: djiLogo, wide: true },
  闪捷: { canonical: '闪捷', accent: '#312E81', src: secsmartLogo },
  昂楷: { canonical: '昂楷', accent: '#2563EB', src: ankkiLogo, wide: true },
  吉大正元: { canonical: '吉大正元', accent: '#1D4ED8', src: jitLogo },
  派拉: { canonical: '派拉', accent: '#DC2626', src: paraviewLogo },
  众安在线: { canonical: '众安在线', accent: '#00B578', src: zhonganLogo },
  文亭: {
    canonical: '文亭',
    accent: '#2356D8',
    inlineSvg: 'wenting',
  },
  瀚特云: {
    canonical: '瀚特云',
    accent: '#0284C7',
    inlineSvg: 'hanteyun',
  },
};

export function normalizeVendorName(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const key = VENDOR_ALIASES[trimmed] || VENDOR_ALIASES[trimmed.toLowerCase()];
  return key || null;
}

export function isKnownVendor(raw: string): boolean {
  return Boolean(normalizeVendorName(raw));
}

export function getVendorMeta(raw: string): VendorMeta | null {
  const canonical = normalizeVendorName(raw);
  return canonical ? VENDOR_REGISTRY[canonical] : null;
}

const SQUARE_SIZE: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-4 w-4',
  sm: 'h-[18px] w-[18px]',
  md: 'h-6 w-6',
  lg: 'h-7 w-7',
};

const WIDE_SIZE: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-3.5 w-auto max-w-[24px]',
  sm: 'h-4 w-auto max-w-[28px]',
  md: 'h-5 w-auto max-w-[34px]',
  lg: 'h-6 w-auto max-w-[40px]',
};

const TILE_BOX: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-6 w-6 rounded-md p-0.5',
  sm: 'h-7 w-7 rounded-lg p-1',
  md: 'h-9 w-9 rounded-[10px] p-1.5',
  lg: 'h-11 w-11 rounded-xl p-2',
};

interface VendorLogoProps {
  brand: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'glyph' | 'pill' | 'tile';
  showName?: boolean;
  className?: string;
}

/** 文亭：科技建筑亭阁几何折线 + 安全盾融合双色矢量徽标（钴蓝 #2356D8 / 深靛 #3730A3） */
const WentingVectorMark: React.FC<{ className: string; uid: string }> = ({ className, uid }) => {
  const roofGradId = `wt-roof-${uid}`;
  const shieldGradId = `wt-shield-${uid}`;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${className} shrink-0 select-none`}
    >
      <defs>
        <linearGradient id={roofGradId} x1="3" y1="3" x2="21" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="55%" stopColor="#2356D8" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={shieldGradId} x1="5" y1="10" x2="19" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2356D8" />
          <stop offset="52%" stopColor="#3730A3" />
          <stop offset="100%" stopColor="#1E1B4B" />
        </linearGradient>
      </defs>
      {/* 亭顶宝尖与飞檐几何折线 */}
      <path d="M12 1.8L13.35 3.3L12 4.35L10.65 3.3L12 1.8Z" fill="#2356D8" />
      <path
        d="M2.6 9.85L12 3.7L21.4 9.85L19.65 11.1L12 6.1L4.35 11.1L2.6 9.85Z"
        fill={`url(#${roofGradId})`}
      />
      {/* 亭阁二层檐梁与盾形安全主体融合 */}
      <path
        d="M5.2 11.55L12 7.55L18.8 11.55V13.85C18.8 17.65 15.85 20.65 12 22.15C8.15 20.65 5.2 17.65 5.2 13.85V11.55Z"
        fill={`url(#${shieldGradId})`}
      />
      {/* 内部亭柱与防护核心负形折线 */}
      <path
        d="M8.35 12.6H15.65V14.35C15.65 16.55 14.1 18.25 12 19.2C9.9 18.25 8.35 16.55 8.35 14.35V12.6Z"
        fill="#FFFFFF"
        fillOpacity="0.94"
      />
      <path
        d="M12 13.55L13.9 15.35L12 17.65L10.1 15.35L12 13.55Z"
        fill="#2356D8"
      />
      <path d="M7.15 11.45H16.85" stroke="#93C5FD" strokeWidth="1.05" strokeLinecap="round" />
    </svg>
  );
};

/** 瀚特云：云端安全浪潮几何渐变矢量徽标（青蓝 #06B6D4 / 天蓝 #0284C7 / 钴蓝 #1D4ED8） */
const HanteyunVectorMark: React.FC<{ className: string; uid: string }> = ({ className, uid }) => {
  const cloudGradId = `ht-cloud-${uid}`;
  const waveGradId = `ht-wave-${uid}`;
  const baseGradId = `ht-base-${uid}`;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${className} shrink-0 select-none`}
    >
      <defs>
        <linearGradient id={cloudGradId} x1="2.5" y1="3" x2="21.5" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="50%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={waveGradId} x1="3" y1="14.5" x2="21" y2="19.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#06B6D4" />
          <stop offset="60%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#2356D8" />
        </linearGradient>
        <linearGradient id={baseGradId} x1="6" y1="19" x2="19.5" y2="21.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#1E40AF" />
        </linearGradient>
      </defs>
      {/* 云端安全穹顶 */}
      <path
        d="M6.65 14.35C4.25 14.35 2.4 12.6 2.4 10.35C2.4 8.35 3.9 6.75 5.95 6.48C6.9 4.1 9.25 2.55 12.05 2.55C15.35 2.55 18.1 4.9 18.6 8.02C20.45 8.48 21.75 10.05 21.75 11.9C21.75 13.05 21.2 14.05 20.3 14.72C19.15 13.52 17.35 12.88 15.15 12.95C12.7 13.02 10.8 14.35 8.4 14.35H6.65Z"
        fill={`url(#${cloudGradId})`}
      />
      {/* 云内菱形安全晶核 */}
      <path
        d="M12.05 6.65L14.25 8.85L12.05 11.05L9.85 8.85L12.05 6.65Z"
        fill="#FFFFFF"
        fillOpacity="0.94"
      />
      {/* 云海主浪潮丝带 */}
      <path
        d="M3.15 16.55C5.65 14.55 8.65 14.58 11.55 15.95C14.35 17.28 17.5 17.15 20.85 15.05C19.75 17.7 16.95 19.15 13.65 18.78C10.75 18.45 8.45 16.92 5.65 17.52C4.62 17.74 3.78 17.3 3.15 16.55Z"
        fill={`url(#${waveGradId})`}
      />
      {/* 底部沉稳护航波纹 */}
      <path
        d="M6.45 19.95C9.3 18.75 12.35 19.35 15.25 20.08C16.9 20.48 18.35 20.15 19.55 19.35C18.05 21.15 15.65 21.82 12.95 21.4C10.4 21 8.45 20.5 6.45 19.95Z"
        fill={`url(#${baseGradId})`}
      />
    </svg>
  );
};

/** 未知品牌兜底：中性几何安全六边形矢量标（杜绝生硬单字方框） */
const FallbackVendorVectorMark: React.FC<{ className: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={`${className} shrink-0 select-none`}
  >
    <path
      d="M12 2.5L20 7V17L12 21.5L4 17V7L12 2.5Z"
      fill="#EEF3FF"
      stroke="#2356D8"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M12 6.8L16.2 9.2V14.8L12 17.2L7.8 14.8V9.2L12 6.8Z"
      fill="#2356D8"
      fillOpacity="0.88"
    />
    <circle cx="12" cy="12" r="1.75" fill="#FFFFFF" />
  </svg>
);

export const VendorLogo: React.FC<VendorLogoProps> = ({
  brand,
  size = 'sm',
  variant = 'glyph',
  showName = false,
  className = '',
}) => {
  const rawUid = React.useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const meta = getVendorMeta(brand);

  const renderMark = () => {
    if (meta?.src) {
      const imgCls = meta.wide ? WIDE_SIZE[size] : SQUARE_SIZE[size];
      return (
        <img
          src={meta.src}
          alt={brand}
          draggable={false}
          className={`${imgCls} shrink-0 select-none object-contain`}
        />
      );
    }

    const boxSize = SQUARE_SIZE[size];
    if (meta?.inlineSvg === 'wenting') {
      return <WentingVectorMark className={boxSize} uid={uid} />;
    }
    if (meta?.inlineSvg === 'hanteyun') {
      return <HanteyunVectorMark className={boxSize} uid={uid} />;
    }

    return <FallbackVendorVectorMark className={boxSize} />;
  };

  if (variant === 'tile') {
    return (
      <span className={`inline-flex items-center gap-2 ${className}`}>
        <span
          className={`inline-flex shrink-0 items-center justify-center bg-white ring-1 ring-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.05)] ${TILE_BOX[size]}`}
        >
          {renderMark()}
        </span>
        {showName && <span className="truncate font-semibold text-slate-900">{brand}</span>}
      </span>
    );
  }

  if (variant === 'pill') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white px-2 py-[3px] text-[12px] font-medium leading-tight text-slate-800 ring-1 ring-inset ring-[#E2E8F0] shadow-[0_1px_1px_rgba(15,23,42,0.03)] ${className}`}
      >
        {renderMark()}
        <span>{brand}</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className}`}>
      {renderMark()}
      {showName && <span className="font-medium text-slate-800">{brand}</span>}
    </span>
  );
};
