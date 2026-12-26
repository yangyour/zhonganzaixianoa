import React from 'react';
import { MetricTile, type StripeTone } from '@/components/ui/StripeKit';

export type KpiAccent = 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan' | 'slate';

export interface KpiCardProps {
  label: string;
  value: string | number;
  unit?: string;
  subLabel?: string;
  meta?: React.ReactNode;
  badge?: string;
  badgeTone?: StripeTone;
  trend?: string;
  trendUp?: boolean;
  accent?: KpiAccent;
  icon?: React.ReactNode;
  highlight?: boolean;
  active?: boolean;
  progress?: number;
  sparkline?: number[];
  onClick?: () => void;
  className?: string;
}

const ACCENT_TO_TONE: Record<KpiAccent, StripeTone> = {
  blue: 'brand',
  emerald: 'emerald',
  amber: 'amber',
  rose: 'rose',
  violet: 'violet',
  cyan: 'teal',
  slate: 'slate',
};

export const KpiCard: React.FC<KpiCardProps> = ({
  accent = 'blue',
  ...rest
}) => <MetricTile tone={ACCENT_TO_TONE[accent]} {...rest} />;
