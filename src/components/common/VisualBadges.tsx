import React from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Cloud,
  FileCheck2,
  PackageCheck,
  Rocket,
  Send,
  ShieldCheck,
  Star,
  Wrench,
} from 'lucide-react';

/**
 * 铁三角协同专属几何矢量图标（三顶点协同闭环：销售 / 售前 / 交付）
 */
export const IronTriangleGlyph: React.FC<{ className?: string }> = ({ className = 'h-3 w-3' }) => (
  <svg viewBox="0 0 16 16" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
    <path
      d="M8 2.6L13.4 12.2H2.6L8 2.6Z"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
    />
    <circle cx="8" cy="2.6" r="1.5" fill="currentColor" />
    <circle cx="13.4" cy="12.2" r="1.5" fill="currentColor" />
    <circle cx="2.6" cy="12.2" r="1.5" fill="currentColor" />
  </svg>
);

/**
 * 重点项目专属棱面徽章图标（替代生硬的 Unicode "★"）
 */
export const KeyCrestGlyph: React.FC<{ className?: string }> = ({ className = 'h-3 w-3' }) => (
  <svg viewBox="0 0 16 16" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
    <path
      d="M8 1.5L13.8 6.4L8 14.5L2.2 6.4L8 1.5Z"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path d="M2.5 6.4H13.5" stroke="currentColor" strokeWidth="1.2" />
    <path d="M8 1.8L6.1 6.4L8 14.1L9.9 6.4L8 1.8Z" stroke="currentColor" strokeWidth="1.05" strokeLinejoin="round" />
  </svg>
);

/**
 * 重点项目精致徽章（替代原始 "★重点" 实色块）
 */
export const KeyProjectBadge: React.FC<{
  label?: string;
  compact?: boolean;
  iron?: boolean;
  title?: string;
  className?: string;
}> = ({ label = '重点', compact = false, iron = false, title = '重点项目', className = '' }) => (
  <span
    title={title}
    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[#EEF3FF] font-semibold leading-none text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] ${
      compact ? 'px-1.5 py-[3px] text-[10px]' : 'px-2 py-1 text-[11px]'
    } ${className}`}
  >
    {iron ? (
      <IronTriangleGlyph className={compact ? 'h-2.5 w-2.5 text-[#2356D8]' : 'h-3 w-3 text-[#2356D8]'} />
    ) : (
      <KeyCrestGlyph className={compact ? 'h-2.5 w-2.5 text-[#2356D8]' : 'h-3 w-3 text-[#2356D8]'} />
    )}
    <span>{label}</span>
  </span>
);

/**
 * KA 铁三角徽章（替代纯文字 "铁三角" / "★ KA 铁三角运营"）
 */
export const IronTriangleBadge: React.FC<{
  label?: string;
  compact?: boolean;
  title?: string;
  className?: string;
}> = ({ label = '铁三角', compact = false, title = 'KA 铁三角协同', className = '' }) => (
  <span
    title={title}
    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-indigo-50 font-semibold leading-none text-[#3730A3] ring-1 ring-inset ring-indigo-200/90 ${
      compact ? 'px-1.5 py-[3px] text-[10px]' : 'px-2.5 py-1 text-[11px]'
    } ${className}`}
  >
    <IronTriangleGlyph className={compact ? 'h-2.5 w-2.5 text-[#4338CA]' : 'h-3 w-3 text-[#4338CA]'} />
    <span>{label}</span>
  </span>
);

/**
 * MSP 托管客户徽章（替代纯文字 "MSP"）
 */
export const MspBadge: React.FC<{
  tenantCode?: string;
  compact?: boolean;
  className?: string;
}> = ({ tenantCode, compact = false, className = '' }) => (
  <span
    title={tenantCode ? `MSP 托管 · ${tenantCode}` : 'MSP 托管'}
    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-cyan-50 font-semibold leading-none text-[#0E7490] ring-1 ring-inset ring-cyan-200/90 ${
      compact ? 'px-1.5 py-[3px] text-[10px]' : 'px-2.5 py-1 text-[11px]'
    } ${className}`}
  >
    <Cloud className={compact ? 'h-2.5 w-2.5 shrink-0' : 'h-3 w-3 shrink-0'} />
    <span>{tenantCode ? `MSP · ${tenantCode}` : 'MSP'}</span>
  </span>
);

/**
 * PMP 交付七步法图标轨迹条（替代生硬单字 "[启][执][收][复][推][评][完]"）
 */
const PMP_NODE_META: {
  key: '启动' | '执行' | '收尾' | '复核' | '推送' | '评价' | '完成';
  Icon: React.FC<{ className?: string }>;
}[] = [
  { key: '启动', Icon: Rocket },
  { key: '执行', Icon: Wrench },
  { key: '收尾', Icon: PackageCheck },
  { key: '复核', Icon: FileCheck2 },
  { key: '推送', Icon: Send },
  { key: '评价', Icon: Star },
  { key: '完成', Icon: CheckCircle2 },
];

export const PmpStepTrack: React.FC<{ status: string }> = ({ status }) => {
  const isAllDone = status === '完成';
  const stepIdx = Math.max(
    0,
    PMP_NODE_META.findIndex((s) => s.key === status)
  );

  return (
    <div className="inline-flex items-center" aria-label={`PMP 进度：${status}`}>
      {PMP_NODE_META.map((step, idx) => {
        const done = isAllDone ? idx < PMP_NODE_META.length - 1 : idx < stepIdx;
        const active = isAllDone ? idx === PMP_NODE_META.length - 1 : idx === stepIdx;
        const StepIcon = step.Icon;

        return (
          <React.Fragment key={step.key}>
            {idx > 0 && (
              <span
                className={`h-[1.5px] w-1.5 shrink-0 transition-colors ${
                  done || active ? (isAllDone ? 'bg-emerald-300' : 'bg-[#93B4FD]') : 'bg-[#E2E8F0]'
                }`}
              />
            )}

            {active ? (
              <span
                title={`${idx + 1}. ${step.key}（${isAllDone ? '已完成' : '当前阶段'}）`}
                className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-semibold leading-none transition-all ${
                  isAllDone
                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90'
                    : 'bg-[#2356D8] text-white shadow-[0_1px_4px_rgba(35,86,216,0.28)]'
                }`}
              >
                <StepIcon className="h-3 w-3 shrink-0" />
                <span>{isAllDone ? '已完成' : step.key}</span>
              </span>
            ) : done ? (
              <span
                title={`${idx + 1}. ${step.key}（已完成）`}
                className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/90"
              >
                <Check className="h-2.5 w-2.5 stroke-[2.8]" />
              </span>
            ) : (
              <span
                title={`${idx + 1}. ${step.key}（待进入）`}
                className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#F8FAFC] text-slate-400 ring-1 ring-inset ring-[#E2E8F0]"
              >
                <StepIcon className="h-2.5 w-2.5" />
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

/**
 * 交付定级与 KCP 进度图标微章
 */
export const DeliveryGradeBadge: React.FC<{ grade: string }> = ({ grade }) => {
  const isPmo = grade === 'SS' || grade === 'S';
  return (
    <span
      title={isPmo ? `${grade}级 · 纳入客服 PMO 专项保障` : `${grade}级标准交付`}
      className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
        isPmo
          ? 'bg-indigo-50 text-[#3730A3] ring-indigo-200/90'
          : 'bg-slate-50 text-slate-600 ring-slate-200/90'
      }`}
    >
      <Award className="h-2.5 w-2.5 shrink-0" />
      <span>{grade}{isPmo ? '·PMO' : '级'}</span>
    </span>
  );
};

export const KcpProgressBadge: React.FC<{ done: number; total?: number }> = ({ done, total = 4 }) => {
  const full = done >= total;
  return (
    <span
      title={`交付关卡已完成 ${done}/${total}`}
      className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ring-1 ring-inset ${
        full
          ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90'
          : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
      }`}
    >
      <ShieldCheck className="h-2.5 w-2.5 shrink-0" />
      <span>KCP {done}/{total}</span>
    </span>
  );
};

/**
 * 阶段停滞预警微章
 */
export const EscalationBadge: React.FC<{ days: number; level: 'platform' | 'analysis' }> = ({ days, level }) => (
  <span
    title={level === 'platform' ? `当前阶段停留 ${days} 天，需上升区域管理平台会` : `当前阶段停留 ${days} 天，需召开项目分析会`}
    className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums ring-1 ring-inset ${
      level === 'platform'
        ? 'bg-rose-50 text-[#DC2626] ring-rose-200/90'
        : 'bg-amber-50 text-[#B45309] ring-amber-200/90'
    }`}
  >
    {level === 'platform' ? (
      <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
    ) : (
      <Clock3 className="h-2.5 w-2.5 shrink-0" />
    )}
    <span>停{days}天·{level === 'platform' ? '平台会' : '分析会'}</span>
  </span>
);

/**
 * 关卡留证芯片（替代 POC✓ / POC○ 与 交接✓ / 交接○）
 */
export const GateCheckChip: React.FC<{
  label: string;
  passed: boolean;
  tone?: 'emerald' | 'indigo';
}> = ({ label, passed, tone = 'emerald' }) => (
  <span
    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
      passed
        ? tone === 'indigo'
          ? 'bg-indigo-50 text-[#3730A3] ring-indigo-200/90'
          : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/90'
        : 'bg-slate-50 text-slate-400 ring-slate-200/80'
    }`}
  >
    {passed ? (
      <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
    ) : (
      <CircleDashed className="h-2.5 w-2.5 shrink-0" />
    )}
    <span>{label}</span>
  </span>
);

/**
 * 满意度星级矢量微章（替代原始 "★ 4.8"）
 */
export const StarRatingChip: React.FC<{ score: number; suffix?: string; className?: string }> = ({
  score,
  suffix,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1 tabular-nums ${className}`}>
    <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />
    <span>{score.toFixed(1)}{suffix || ''}</span>
  </span>
);
