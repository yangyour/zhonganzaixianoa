import React from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  FileCheck2,
  PackageCheck,
  Rocket,
  Send,
  Star,
  Wrench,
} from 'lucide-react';
import {
  DuoDiamondCrestIcon,
  DuoMiniClockIcon,
  DuoMspCloudIcon,
  DuoShieldOkIcon,
  DuoSlaAlertIcon,
  DuoSlaBoltIcon,
  DuoSlaClockBlueIcon,
  DuoSlaDoneIcon,
  DuoSlaHourglassIcon,
  DuoStatusDraftIcon,
  DuoTriangleCrestIcon,
} from './ArtisanIcons';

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
 * 重点项目双色琉璃勋章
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
    className={`oa-gb oa-gb-sky ${
      compact ? '!h-[20px] !px-1.5 !text-[10.5px]' : ''
    } ${className}`}
  >
    {iron ? (
      <DuoTriangleCrestIcon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
    ) : (
      <DuoDiamondCrestIcon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
    )}
    <span>{label}</span>
  </span>
);

/**
 * KA 铁三角双色琉璃勋章
 */
export const IronTriangleBadge: React.FC<{
  label?: string;
  compact?: boolean;
  title?: string;
  className?: string;
}> = ({ label = '铁三角', compact = false, title = 'KA 铁三角协同', className = '' }) => (
  <span
    title={title}
    className={`oa-gb oa-gb-violet ${
      compact ? '!h-[20px] !px-1.5 !text-[10.5px]' : ''
    } ${className}`}
  >
    <DuoTriangleCrestIcon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
    <span>{label}</span>
  </span>
);

/**
 * MSP 托管客户双色琉璃勋章
 */
export const MspBadge: React.FC<{
  tenantCode?: string;
  compact?: boolean;
  className?: string;
}> = ({ tenantCode, compact = false, className = '' }) => (
  <span
    title={tenantCode ? `MSP 托管 · ${tenantCode}` : 'MSP 托管'}
    className={`oa-gb oa-gb-cyan ${
      compact ? '!h-[20px] !px-1.5 !text-[10.5px]' : ''
    } ${className}`}
  >
    <DuoMspCloudIcon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
    <span>{tenantCode ? `MSP · ${tenantCode}` : 'MSP'}</span>
  </span>
);

/**
 * 双舱精雕 SLA 时效预警标（已超时 / 即将超时 / 办理中 / 停滞升级 / 按期闭环）
 */
export type SlaBadgeTone = 'overdue' | 'soon' | 'normal' | 'stall' | 'done';

export const SlaBadge: React.FC<{
  tone: SlaBadgeTone;
  label: string;
  value?: string;
  dueLabel?: string;
  dueText?: string;
  compact?: boolean;
  className?: string;
}> = ({ tone, label, value, dueLabel = '截止', dueText, compact = false, className = '' }) => {
  const toneCls =
    tone === 'soon'
      ? 's-soon'
      : tone === 'normal'
      ? 's-normal'
      : tone === 'stall'
      ? 's-stall'
      : tone === 'done'
      ? 's-done'
      : '';
  const iconCls = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const icon =
    tone === 'overdue' ? (
      <DuoSlaAlertIcon className={iconCls} />
    ) : tone === 'soon' ? (
      <DuoSlaHourglassIcon className={iconCls} />
    ) : tone === 'stall' ? (
      <DuoSlaBoltIcon className={iconCls} />
    ) : tone === 'done' ? (
      <DuoSlaDoneIcon className={iconCls} />
    ) : (
      <DuoSlaClockBlueIcon className={iconCls} />
    );

  return (
    <div className={`inline-flex flex-col items-start gap-1 ${className}`}>
      <span className={`oa-sla-gem ${toneCls} ${compact ? '!h-[22px] !rounded-[6.5px]' : ''}`}>
        <span className={`oa-sla-gem-h ${compact ? '!px-1.5 !text-[10.5px]' : ''}`}>
          {icon}
          <span>{label}</span>
        </span>
        {value && (
          <span className={`oa-sla-gem-v ${compact ? '!px-2 !text-[10.5px]' : ''}`}>{value}</span>
        )}
      </span>
      {dueText && dueText !== '-' && (
        <div className="inline-flex items-center gap-1 pl-0.5 text-[11px] tabular-nums">
          <DuoMiniClockIcon className="h-3 w-3" />
          <span className="text-slate-400">{dueLabel}</span>
          <span className="font-medium text-slate-600">{dueText}</span>
        </div>
      )}
    </div>
  );
};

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
                className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6.5px] px-2 text-[10.5px] font-semibold leading-none transition-all ${
                  isAllDone
                    ? 'border border-[#8CE0CF] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#065F46] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,138,95,0.12)]'
                    : 'border border-[#1D4ED8] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5] text-white shadow-[0_2px_7px_-1px_rgba(37,99,235,0.42),inset_0_1px_0_rgba(255,255,255,0.34),inset_0_-1.5px_0_rgba(30,58,138,0.30)]'
                }`}
              >
                <StepIcon className="h-3 w-3 shrink-0" />
                <span>{isAllDone ? '已完成' : step.key}</span>
              </span>
            ) : done ? (
              <span
                title={`${idx + 1}. ${step.key}（已完成）`}
                className="inline-flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[6px] border border-[#96E0C3] bg-gradient-to-br from-[#F0FDF9] to-[#D1FAE5] text-[#047857] shadow-[inset_0_1px_0_#FFFFFF,inset_0_-1px_0_rgba(15,138,95,0.10)]"
              >
                <Check className="h-2.5 w-2.5 stroke-[2.8]" />
              </span>
            ) : (
              <span
                title={`${idx + 1}. ${step.key}（待进入）`}
                className="inline-flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[6px] border border-[#DCE3EE] bg-gradient-to-b from-white to-[#F3F6FA] text-slate-400 shadow-[inset_0_1px_0_#FFFFFF]"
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
      className={`oa-gb !h-[21px] !px-2 !text-[10.5px] ${isPmo ? 'oa-gb-violet' : 'oa-gb-silver'}`}
    >
      <Award className="h-3 w-3 shrink-0" />
      <span>{grade}{isPmo ? '·PMO' : '级'}</span>
    </span>
  );
};

export const KcpProgressBadge: React.FC<{ done: number; total?: number }> = ({ done, total = 4 }) => {
  const full = done >= total;
  return (
    <span
      title={`交付关卡已完成 ${done}/${total}`}
      className={`oa-gb !h-[21px] !px-2 font-mono !text-[10.5px] tabular-nums ${
        full ? 'oa-gb-emerald' : 'oa-gb-sky'
      }`}
    >
      <DuoShieldOkIcon className="h-3 w-3" />
      <span>KCP {done}/{total}</span>
    </span>
  );
};

/**
 * 阶段停滞预警双舱微标
 */
export const EscalationBadge: React.FC<{ days: number; level: 'platform' | 'analysis' }> = ({ days, level }) => (
  <span
    title={level === 'platform' ? `当前阶段停留 ${days} 天，需上升区域管理平台会` : `当前阶段停留 ${days} 天，需召开项目分析会`}
    className={`oa-sla-gem !h-[21px] !rounded-[6px] ${level === 'platform' ? 's-stall' : 's-soon'}`}
  >
    <span className="oa-sla-gem-h !px-1.5 !text-[10px]">
      {level === 'platform' ? (
        <DuoSlaBoltIcon className="h-2.5 w-2.5" />
      ) : (
        <DuoSlaHourglassIcon className="h-2.5 w-2.5" />
      )}
      <span>停{days}天</span>
    </span>
    <span className="oa-sla-gem-v !px-1.5 !text-[10px]">
      {level === 'platform' ? '平台会' : '分析会'}
    </span>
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
    className={`oa-gb !h-[21px] !px-2 !text-[10.5px] ${
      passed ? (tone === 'indigo' ? 'oa-gb-violet' : 'oa-gb-emerald') : 'oa-gb-silver text-slate-400'
    }`}
  >
    {passed ? (
      <DuoShieldOkIcon className="h-3 w-3" />
    ) : (
      <DuoStatusDraftIcon className="h-3 w-3" />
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
