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
  /** 无公开官网原标时的极简品牌字标兜底（仅用于区域/内部伙伴） */
  monogram?: {
    glyph: string;
    bg: string;
    fg: string;
  };
}

const VENDOR_ALIASES: Record<string, string> = {
  华为: '华为',
  huawei: '华为',
  深信服: '深信服',
  sangfor: '深信服',
  'ip-guard': 'IP-guard',
  ipg: 'IP-guard',
  文亭: '文亭',
  腾讯云: '腾讯云',
  阿里云: '阿里云',
  长亭: '长亭',
  天融信: '天融信',
  安恒: '安恒',
  青藤云: '青藤云',
  华三: '华三',
  h3c: '华三',
  思科: '思科',
  cisco: '思科',
  山石网科: '山石网科',
  科士达: '科士达',
  闪捷: '闪捷',
  昂楷: '昂楷',
  吉大正元: '吉大正元',
  派拉: '派拉',
  大疆: '大疆',
  dji: '大疆',
  瀚特云: '瀚特云',
  众安在线: '众安在线',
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
    accent: '#0F766E',
    monogram: { glyph: '文', bg: 'bg-teal-50 ring-teal-200/80', fg: 'text-teal-700' },
  },
  瀚特云: {
    canonical: '瀚特云',
    accent: '#0369A1',
    monogram: { glyph: '瀚', bg: 'bg-sky-50 ring-sky-200/80', fg: 'text-sky-700' },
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

export const VendorLogo: React.FC<VendorLogoProps> = ({
  brand,
  size = 'sm',
  variant = 'glyph',
  showName = false,
  className = '',
}) => {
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

    const mono = meta?.monogram;
    const glyph = mono?.glyph || (brand || '?').trim().slice(0, 1).toUpperCase();
    const tone = mono ? `${mono.bg} ${mono.fg}` : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]';
    const boxSize = SQUARE_SIZE[size];
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-[5px] text-[10px] font-bold leading-none ring-1 ring-inset ${tone} ${boxSize}`}
      >
        {glyph}
      </span>
    );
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
