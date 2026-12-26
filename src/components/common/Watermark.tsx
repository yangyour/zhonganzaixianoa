import React, { useMemo } from 'react';
import { BRAND_CONFIG } from '@/config/brand';
import { getTodayStr } from '@/utils/date';

interface WatermarkProps {
  enabled: boolean;
  userName: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const Watermark: React.FC<WatermarkProps> = ({ enabled, userName }) => {
  const today = getTodayStr();
  const bgDataUri = useMemo(() => {
    const text = escapeXml(`${userName} · ${today} · ${BRAND_CONFIG.shortName}`);
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='380' height='220'>
      <text x='50%' y='50%' fill='rgba(15, 23, 42, 0.018)' font-size='12' font-family='PingFang SC, Microsoft YaHei, sans-serif' text-anchor='middle' transform='rotate(-20 190 110)'>${text}</text>
    </svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [userName, today]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-30 select-none"
      style={{ backgroundImage: bgDataUri, backgroundRepeat: 'repeat' }}
    />
  );
};
