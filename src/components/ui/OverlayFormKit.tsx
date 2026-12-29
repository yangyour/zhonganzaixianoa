import React, { useId, useMemo } from 'react';
import { Select } from 'antd';
import { motion } from 'framer-motion';
import { Check, Minus, Plus } from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';

export const DEFAULT_VENDOR_BRANDS = [
  '深信服',
  '华为',
  'IP-guard',
  '长亭',
  '安恒',
  '天融信',
  '腾讯云',
  '阿里云',
  '华三',
  '思科',
  '山石网科',
  '青藤云',
  '科士达',
  '文亭',
] as const;

export type OverlayTone = 'brand' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'indigo';

const TONE_PREVIEW_CLS: Record<OverlayTone, string> = {
  brand: 'border-[#C7D8FE] bg-[#EEF3FF]/70 text-[#1D46B8]',
  emerald: 'border-emerald-200/90 bg-emerald-50/75 text-[#0F8A5F]',
  amber: 'border-amber-200/90 bg-amber-50/75 text-[#B45309]',
  rose: 'border-rose-200/90 bg-rose-50/75 text-[#BE123C]',
  cyan: 'border-cyan-200/90 bg-cyan-50/75 text-[#0E7490]',
  indigo: 'border-indigo-200/90 bg-indigo-50/75 text-[#3730A3]',
};

/**
 * 弹窗/抽屉内无嵌套轻量分段标题（以极细横线与小图标分层，绝不套多层边框盒子）
 */
export const FormGroup: React.FC<{
  title: string;
  icon?: React.ReactNode;
  extra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, icon, extra, children, className = '' }) => (
  <div className={`space-y-3 ${className}`}>
    <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
        {icon && <span className="text-[#2356D8]">{icon}</span>}
        <span>{title}</span>
      </div>
      {extra}
    </div>
    {children}
  </div>
);

/**
 * 统一表单字段包装器（标签 + 必填星点 + 右侧实时值/快捷操作槽）
 */
export const FormField: React.FC<{
  label: string;
  required?: boolean;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ label, required, rightSlot, children, className = '' }) => (
  <div className={className}>
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <label className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
        <span>{label}</span>
        {required && <span className="h-1 w-1 rounded-full bg-[#DC2626]" aria-hidden="true" />}
      </label>
      {rightSlot && <div className="text-[11px] text-slate-400">{rightSlot}</div>}
    </div>
    {children}
  </div>
);

export interface ChoiceCardOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  accent?: OverlayTone;
}

const CHOICE_ACTIVE_RING: Record<OverlayTone, string> = {
  brand: 'border-[#2356D8] bg-[#EEF3FF]/85 text-[#1D46B8] shadow-[0_2px_10px_rgba(35,86,216,0.12)]',
  emerald: 'border-[#0F8A5F] bg-emerald-50/85 text-[#0F8A5F] shadow-[0_2px_10px_rgba(15,138,95,0.12)]',
  amber: 'border-[#D97706] bg-amber-50/85 text-[#B45309] shadow-[0_2px_10px_rgba(217,119,6,0.12)]',
  rose: 'border-[#DC2626] bg-rose-50/85 text-[#BE123C] shadow-[0_2px_10px_rgba(220,38,38,0.12)]',
  cyan: 'border-[#0E7490] bg-cyan-50/85 text-[#0E7490] shadow-[0_2px_10px_rgba(14,116,144,0.12)]',
  indigo: 'border-[#4338CA] bg-indigo-50/85 text-[#3730A3] shadow-[0_2px_10px_rgba(67,56,202,0.12)]',
};

const CHOICE_CHECK_BG: Record<OverlayTone, string> = {
  brand: 'bg-[#2356D8]',
  emerald: 'bg-[#0F8A5F]',
  amber: 'bg-[#D97706]',
  rose: 'bg-[#DC2626]',
  cyan: 'bg-[#0E7490]',
  indigo: 'bg-[#4338CA]',
};

/**
 * 视觉选择卡组（替代生硬下拉框，用于岗位序列 / 假勤类型 / 证书类别 / 绩效等级 / 调薪方式）
 */
export function ChoiceCardGroup<T extends string>({
  options,
  value,
  onChange,
  cols = 3,
  compact = false,
  className = '',
}: {
  options: ChoiceCardOption<T>[];
  value: T;
  onChange: (next: T) => void;
  cols?: 2 | 3 | 4 | 5;
  compact?: boolean;
  className?: string;
}) {
  const gridCls: Record<number, string> = {
    2: 'grid-cols-2',
    3: 'grid-cols-2 sm:grid-cols-3',
    4: 'grid-cols-2 sm:grid-cols-4',
    5: 'grid-cols-2 sm:grid-cols-5',
  };

  return (
    <div className={`grid gap-2 ${gridCls[cols]} ${className}`}>
      {options.map((opt) => {
        const active = value === opt.value;
        const tone = opt.accent || 'brand';
        const cornerCheck = compact && cols >= 4 && !opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`group relative flex min-h-[42px] min-w-0 items-center gap-2 rounded-xl border transition-all duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 sm:min-h-0 ${
              cornerCheck ? 'justify-center px-2 py-2.5 text-center' : compact ? 'px-2.5 py-2 text-left' : 'px-3 py-2.5 text-left'
            } ${
              active
                ? CHOICE_ACTIVE_RING[tone]
                : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#BAC6D8] hover:bg-[#F8FAFC]'
            }`}
          >
            {opt.icon && (
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  active
                    ? 'bg-white/90 text-current shadow-sm'
                    : 'bg-[#F3F6FA] text-slate-500 group-hover:text-slate-800'
                }`}
              >
                {opt.icon}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold leading-tight">{opt.label}</div>
              {opt.hint && (
                <div
                  className={`mt-0.5 truncate text-[10.5px] leading-tight tabular-nums ${
                    active ? 'opacity-80' : 'text-slate-400'
                  }`}
                >
                  {opt.hint}
                </div>
              )}
            </div>
            {active && (
              <motion.span
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.14 }}
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${CHOICE_CHECK_BG[tone]} ${
                  cornerCheck ? 'absolute -right-1.5 -top-1.5 ring-2 ring-white' : ''
                }`}
              >
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              </motion.span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 原厂官方 Logo 可视化多选/单选网格（全站统一通过 VendorLogo 渲染矢量原标）
 */
export const VendorPickerGrid: React.FC<{
  vendors: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  multiple?: boolean;
  allowNone?: boolean;
  noneLabel?: string;
}> = ({
  vendors,
  selected,
  onChange,
  multiple = true,
  allowNone = false,
  noneLabel = '无原厂归属',
}) => {
  const toggle = (v: string) => {
    if (!multiple) {
      onChange(selected.includes(v) && allowNone ? [] : [v]);
      return;
    }
    onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  };

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
      {allowNone && (
        <button
          type="button"
          onClick={() => onChange([])}
          className={`flex min-h-[42px] items-center justify-center rounded-xl border px-2 text-xs font-medium transition sm:h-10 sm:min-h-0 ${
            selected.length === 0
              ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8] shadow-sm'
              : 'border-[#E2E8F0] bg-white text-slate-500 hover:border-[#BAC6D8] hover:bg-[#F8FAFC]'
          }`}
        >
          {noneLabel}
        </button>
      )}
      {vendors.map((v) => {
        const active = selected.includes(v);
        return (
          <button
            key={v}
            type="button"
            onClick={() => toggle(v)}
            className={`relative flex min-h-[42px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-medium transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 sm:h-10 sm:min-h-0 ${
              active
                ? 'border-[#2356D8] bg-[#EEF3FF]/85 font-semibold text-[#1D46B8] shadow-[0_2px_8px_rgba(35,86,216,0.12)]'
                : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#BAC6D8] hover:bg-[#F8FAFC]'
            }`}
          >
            <VendorLogo brand={v} size="xs" variant="glyph" />
            <span className="truncate">{v}</span>
            {active && (
              <motion.span
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.14 }}
                className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#2356D8] text-white shadow-sm ring-2 ring-white"
              >
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              </motion.span>
            )}
          </button>
        );
      })}
    </div>
  );
};

/**
 * 触感步进数值输入器（替代浏览器原生数字微调箭头，等宽对齐 + 单位后缀）
 */
export const StepperNumberInput: React.FC<{
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  prefix?: string;
  className?: string;
}> = ({ value, onChange, min = 0, max = 9999999, step = 1, unit, prefix, className = '' }) => {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div
      className={`flex h-10 items-center overflow-hidden rounded-[9px] border border-[#CBD5E1] bg-white transition hover:border-[#94A3B8] focus-within:border-[#2356D8] focus-within:ring-2 focus-within:ring-[#2356D8]/15 sm:h-9 ${className}`}
    >
      <button
        type="button"
        onClick={() => onChange(clamp(Number((value - step).toFixed(2))))}
        disabled={value <= min}
        className="flex h-full w-10 shrink-0 items-center justify-center border-r border-[#E2E8F0] bg-[#F8FAFC] text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:opacity-35 sm:w-8"
        aria-label="减少"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-center gap-1 px-2">
        {prefix && <span className="text-xs font-medium text-slate-400">{prefix}</span>}
        <input
          type="number"
          value={value}
          step={step}
          min={min}
          max={max}
          onChange={(e) => onChange(clamp(Number(e.target.value) || 0))}
          className="w-full min-w-0 bg-transparent text-center text-[13px] font-bold text-slate-900 outline-none tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        {unit && <span className="shrink-0 text-[11px] font-medium text-slate-400">{unit}</span>}
      </div>
      <button
        type="button"
        onClick={() => onChange(clamp(Number((value + step).toFixed(2))))}
        disabled={value >= max}
        className="flex h-full w-10 shrink-0 items-center justify-center border-l border-[#E2E8F0] bg-[#F8FAFC] text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:opacity-35 sm:w-8"
        aria-label="增加"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

/**
 * 弹窗/抽屉内实时结果测算预览条（提交前即刻看见调薪涨幅 / 契合度 / 落位预测）
 */
export const LivePreviewStrip: React.FC<{
  tone?: OverlayTone;
  icon?: React.ReactNode;
  title: string;
  detail?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}> = ({ tone = 'brand', icon, title, detail, right, className = '' }) => (
  <div
    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${TONE_PREVIEW_CLS[tone]} ${className}`}
  >
    <div className="flex min-w-0 items-center gap-2.5">
      {icon && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/90 text-current shadow-sm">
          {icon}
        </span>
      )}
      <div className="min-w-0">
        <div className="text-xs font-bold leading-snug">{title}</div>
        {detail && <div className="mt-0.5 text-[11.5px] opacity-85">{detail}</div>}
      </div>
    </div>
    {right && <div className="shrink-0">{right}</div>}
  </div>
);

/**
 * 快捷预设标签条（如快捷选择荣誉名称、常用转正/调薪依据、分值档位）
 */
export const QuickPresetChips: React.FC<{
  options: string[];
  activeValue?: string;
  onSelect: (val: string) => void;
  className?: string;
}> = ({ options, activeValue, onSelect, className = '' }) => (
  <div className={`flex flex-wrap gap-1.5 ${className}`}>
    {options.map((item) => {
      const active = activeValue === item;
      return (
        <button
          key={item}
          type="button"
          onClick={() => onSelect(item)}
          className={`min-h-[32px] rounded-full px-3 py-1.5 text-[11px] font-medium transition sm:min-h-0 sm:px-2.5 sm:py-1 ${
            active
              ? 'bg-[#2356D8] text-white shadow-sm'
              : 'bg-[#F3F6FA] text-slate-600 ring-1 ring-inset ring-[#E2E8F0] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
          }`}
        >
          {item}
        </button>
      );
    })}
  </div>
);

/**
 * 精工视觉评分滑块行（带实时进度填充轨 + 等宽数值徽章 + 可选标杆差值）
 */
export const MetricSliderRow: React.FC<{
  label: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  benchmark?: number;
  unit?: string;
}> = ({ label, value, onChange, min = 50, max = 100, benchmark, unit = '' }) => {
  const pct = Math.min(100, Math.max(0, ((value - min) / Math.max(1, max - min)) * 100));
  const benchPct =
    benchmark !== undefined
      ? Math.min(98, Math.max(2, ((benchmark - min) / Math.max(1, max - min)) * 100))
      : null;
  const delta = benchmark !== undefined ? value - benchmark : null;
  const beatBench = delta !== null && delta >= 0;

  return (
    <div className="group/slider flex flex-col gap-1.5 text-xs sm:flex-row sm:items-center sm:gap-3">
      <div className="flex items-center justify-between gap-2 sm:contents">
        <span className="shrink-0 font-medium text-slate-700 transition-colors group-hover/slider:text-slate-950 sm:w-[88px]">
          {label}
        </span>
        <div className="flex items-center gap-1.5 sm:order-last">
          <span className="w-11 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
            {value}
            {unit}
          </span>
          {delta !== null && (
            <span
              className={`w-10 rounded-full px-1.5 py-0.5 text-center font-mono text-[10px] font-bold tabular-nums ring-1 ring-inset ${
                delta >= 0
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/75'
                  : 'bg-amber-50 text-[#B45309] ring-amber-200/75'
              }`}
            >
              {delta >= 0 ? `+${delta}` : delta}
            </span>
          )}
        </div>
      </div>
      <div className="relative flex h-7 flex-1 items-center sm:h-5">
        <div className="pointer-events-none h-2 w-full overflow-hidden rounded-full bg-[#E8EDF5]">
          <div
            className={`h-full rounded-full transition-all duration-75 ${
              beatBench
                ? 'bg-gradient-to-r from-[#14B881] to-[#0F8A5F]'
                : 'bg-gradient-to-r from-[#4C7CF3] to-[#2356D8]'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        {benchPct !== null && (
          <span
            title={`基准参考 ${benchmark}${unit}`}
            className="pointer-events-none absolute top-1/2 h-3.5 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-700/75 ring-1 ring-white"
            style={{ left: `${benchPct}%` }}
          />
        )}
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <span
          className={`pointer-events-none absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white transition-transform duration-100 group-hover/slider:scale-110 peer-focus-visible:ring-4 peer-focus-visible:ring-[#2356D8]/20 sm:h-4 sm:w-4 ${
            beatBench
              ? 'border-[#0F8A5F] shadow-[0_1px_5px_rgba(15,138,95,0.35)]'
              : 'border-[#2356D8] shadow-[0_1px_5px_rgba(35,86,216,0.35)]'
          }`}
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
};

/**
 * 紧凑型弹性分段切换器（用于 2-4 项短枚举，如 自产/过单、把握度池、跟进方式，彻底替代生硬小下拉框）
 */
export interface SegmentedSwitchOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export function SegmentedSwitch<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  size = 'md',
  className = '',
}: {
  options: ReadonlyArray<SegmentedSwitchOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const layoutId = `oa-seg-${useId()}`;
  const heightCls = size === 'sm' ? 'h-8 p-[2.5px]' : 'h-[34px] p-[3px]';
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`grid rounded-[9px] border border-[#DCE4F0] bg-[#F1F5F9]/90 ${heightCls} ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => !disabled && onChange(opt.value)}
            className={`relative flex min-w-0 items-center justify-center gap-1 rounded-[6.5px] px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
              active
                ? 'font-semibold text-[#1D46B8]'
                : 'font-medium text-slate-600 hover:text-slate-900'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                className="absolute inset-0 rounded-[6.5px] border border-[#C7D8FE] bg-white shadow-[0_1px_2.5px_rgba(15,23,42,0.08)]"
              />
            )}
            {opt.icon && <span className="relative z-10 shrink-0">{opt.icon}</span>}
            <span className="relative z-10 truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 原厂品牌带官方 Logo 下拉选择器（基于 AntD Select，支持搜索 + 原厂矢量 Logo，兼容表格轻量模式）
 */
export const VendorSelect: React.FC<{
  value: string;
  onChange: (brand: string) => void;
  brands?: readonly string[];
  placeholder?: string;
  ariaLabel?: string;
  size?: 'small' | 'middle';
  surface?: 'default' | 'ghost';
  disabled?: boolean;
  allowClear?: boolean;
  className?: string;
}> = ({
  value,
  onChange,
  brands = DEFAULT_VENDOR_BRANDS,
  placeholder = '选择品牌',
  ariaLabel = '原厂品牌',
  size = 'middle',
  surface = 'default',
  disabled = false,
  allowClear = false,
  className = '',
}) => {
  const options = useMemo(() => {
    const unique = Array.from(new Set([value, ...brands].filter(Boolean)));
    return unique.map((b) => ({ value: b, label: b }));
  }, [value, brands]);

  return (
    <Select
      aria-label={ariaLabel}
      size={size}
      showSearch
      allowClear={allowClear}
      disabled={disabled}
      placeholder={placeholder}
      popupMatchSelectWidth={false}
      optionFilterProp="label"
      value={value || undefined}
      onChange={(next) => onChange(next ?? '')}
      options={options}
      className={`w-full ${size === 'small' ? 'oa-antd-select-xs' : ''} ${
        surface === 'ghost' ? 'oa-antd-select-ghost' : ''
      } ${className}`}
      styles={{ popup: { root: { minWidth: 168, maxWidth: 'calc(100vw - 24px)' } } }}
      labelRender={(props) => {
        const brand = String(props.value || props.label || '');
        if (!brand) return props.label;
        return (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <VendorLogo brand={brand} size="xs" variant="glyph" />
            <span className="truncate font-medium text-slate-800">{brand}</span>
          </span>
        );
      }}
      optionRender={(oriOption) => {
        const brand = String(oriOption.data.value || '');
        return (
          <div className="flex items-center gap-2 py-0.5">
            <VendorLogo brand={brand} size="xs" variant="glyph" />
            <span className="truncate font-medium text-slate-800">{brand}</span>
          </div>
        );
      }}
    />
  );
};

/**
 * 税率紧凑选择器（AntD Select，等宽对齐，避免原生 select 弹层违和）
 */
const TAX_RATE_OPTIONS = [
  { value: 13, label: '13%' },
  { value: 9, label: '9%' },
  { value: 6, label: '6%' },
  { value: 0, label: '0%' },
];

export const TaxRateSelect: React.FC<{
  value: number;
  onChange: (rate: number) => void;
  ariaLabel?: string;
  size?: 'small' | 'middle';
  surface?: 'default' | 'ghost';
  disabled?: boolean;
  className?: string;
}> = ({
  value,
  onChange,
  ariaLabel = '税率',
  size = 'small',
  surface = 'ghost',
  disabled = false,
  className = '',
}) => (
  <Select
    aria-label={ariaLabel}
    size={size}
    disabled={disabled}
    popupMatchSelectWidth={false}
    value={value}
    onChange={(next) => onChange(Number(next))}
    options={TAX_RATE_OPTIONS}
    className={`w-full tabular-nums ${size === 'small' ? 'oa-antd-select-xs' : ''} ${
      surface === 'ghost' ? 'oa-antd-select-ghost' : ''
    } ${className}`}
    styles={{ popup: { root: { minWidth: 84 } } }}
  />
);

/**
 * 财务金额 / 数值输入器（内置 ¥ 前缀或单位后缀、等宽对齐、无原生微调箭头，支持表单与无框表格双模式）
 */
export const MoneyInput: React.FC<{
  value: string | number;
  onChange: (raw: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  ariaLabel?: string;
  min?: number;
  max?: number;
  step?: string;
  disabled?: boolean;
  surface?: 'default' | 'cell';
  status?: 'default' | 'warning' | 'error';
  inputClassName?: string;
  className?: string;
}> = ({
  value,
  onChange,
  prefix = '¥',
  suffix,
  placeholder = '0',
  ariaLabel,
  min = 0,
  max,
  step = '0.01',
  disabled = false,
  surface = 'default',
  status = 'default',
  inputClassName = '',
  className = '',
}) => {
  const statusCls =
    status === 'error'
      ? 'border-[#DC2626] bg-[#FFFDFD] focus-within:border-[#DC2626] focus-within:ring-2 focus-within:ring-[#DC2626]/15'
      : status === 'warning'
      ? 'border-amber-300 bg-amber-50/45 focus-within:border-[#D97706] focus-within:bg-white focus-within:ring-2 focus-within:ring-amber-400/20'
      : surface === 'cell'
      ? 'border-transparent bg-transparent hover:border-[#CBD5E1] hover:bg-white focus-within:border-[#2356D8] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2356D8]/12'
      : 'border-[#D2DCE9] bg-gradient-to-b from-[#FAFBFD] to-white hover:border-[#A8B8CF] hover:bg-white focus-within:border-[#2356D8] focus-within:bg-white focus-within:ring-[3px] focus-within:ring-[#2356D8]/13';

  return (
    <div
      className={`flex items-center gap-1 transition-all duration-150 ${
        surface === 'cell' ? 'h-7 rounded-[7px] px-1.5' : 'h-[34px] rounded-[9px] px-2.5'
      } border ${disabled ? 'cursor-not-allowed border-[#E2E8F0] bg-[#F8FAFC] opacity-70' : statusCls} ${className}`}
    >
      {prefix && (
        <span className="pointer-events-none shrink-0 select-none text-[11px] font-medium text-slate-400">
          {prefix}
        </span>
      )}
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`oa-num-bare w-full min-w-0 bg-transparent text-right text-xs font-medium tabular-nums text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400 disabled:cursor-not-allowed disabled:text-slate-400 ${inputClassName}`}
      />
      {suffix && (
        <span className="pointer-events-none shrink-0 select-none text-[11px] font-medium text-slate-400">
          {suffix}
        </span>
      )}
    </div>
  );
};
