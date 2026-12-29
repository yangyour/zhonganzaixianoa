import React from 'react';

export function polarPoint(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

export function buildRingArc(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
) {
  const outerStart = polarPoint(cx, cy, outerR, startDeg);
  const outerEnd = polarPoint(cx, cy, outerR, endDeg);
  const innerEnd = polarPoint(cx, cy, innerR, endDeg);
  const innerStart = polarPoint(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export interface RemoteThreeRingDiagramProps {
  title: string;
  doneCount: number;
  totalCount: number;
  centerCode: string;
  centerLabel: string;
  centerAchieved: boolean;
  centerId?: string;
  segments: { id: string; label: string; achieved: boolean }[];
  activeColor: string;
  focusedId: string | null;
  onSelectId: (id: string) => void;
}

export const RemoteThreeRingDiagram: React.FC<RemoteThreeRingDiagramProps> = ({
  title,
  doneCount,
  totalCount,
  centerCode,
  centerLabel,
  centerAchieved,
  centerId,
  segments,
  activeColor,
  focusedId,
  onSelectId,
}) => {
  const size = 204;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = 42;
  const outerR = 90;
  const labelR = 66;
  const gapDeg = segments.length > 1 ? 3.2 : 0;
  const sliceSpan = segments.length > 0 ? 360 / segments.length : 360;
  const startOffset = segments.length >= 6 ? -30 : 0;

  return (
    <div className="flex w-full max-w-[228px] flex-col items-center gap-2 lg:w-auto lg:max-w-none lg:gap-1.5">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="aspect-square w-full max-w-[172px] shrink-0 select-none sm:max-w-[180px] lg:h-[184px] lg:w-[184px] lg:max-w-none"
      >
        {segments.map((seg, idx) => {
          const start = startOffset + idx * sliceSpan + gapDeg / 2;
          const end = startOffset + (idx + 1) * sliceSpan - gapDeg / 2;
          const pos = polarPoint(cx, cy, labelR, (start + end) / 2);
          const isFocused = focusedId === seg.id;
          return (
            <g
              key={seg.id}
              role="button"
              tabIndex={0}
              aria-label={`${seg.label}，${seg.achieved ? '已达成' : '未达成'}`}
              aria-pressed={isFocused}
              onClick={() => onSelectId(seg.id)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                onSelectId(seg.id);
              }}
              className="cursor-pointer transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-[#2356D8]"
            >
              <title>{seg.label}</title>
              <path
                d={buildRingArc(cx, cy, innerR, outerR, start, end)}
                fill={seg.achieved ? activeColor : '#E8EEF5'}
                stroke={isFocused ? '#0F172A' : '#FFFFFF'}
                strokeWidth={isFocused ? 2.2 : 1.5}
              />
              <text
                x={pos.x}
                y={pos.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={segments.length >= 6 ? 10 : 11}
                fontWeight={600}
                fill={seg.achieved ? '#FFFFFF' : '#475569'}
              >
                {seg.label.slice(0, 4)}
              </text>
            </g>
          );
        })}
        <g
          role={centerId ? 'button' : undefined}
          tabIndex={centerId ? 0 : undefined}
          aria-label={centerLabel}
          onClick={() => centerId && onSelectId(centerId)}
          onKeyDown={(event) => {
            if (!centerId || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            onSelectId(centerId);
          }}
          className={centerId ? 'cursor-pointer focus-visible:outline focus-visible:outline-[#2356D8]' : ''}
        >
          <circle
            cx={cx}
            cy={cy}
            r={35}
            fill={centerAchieved ? activeColor : '#F1F5F9'}
            stroke={centerId && focusedId === centerId ? '#0F172A' : '#FFFFFF'}
            strokeWidth={2.5}
          />
          <text
            x={cx}
            y={cy - 6}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={centerCode.length > 2 ? 11.5 : 13.5}
            fontWeight={700}
            fill={centerAchieved ? '#FFFFFF' : '#334155'}
          >
            {centerCode}
          </text>
          <text
            x={cx}
            y={cy + 10}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10}
            fontWeight={500}
            fill={centerAchieved ? 'rgba(255,255,255,0.92)' : '#64748B'}
          >
            {centerLabel}
          </text>
        </g>
      </svg>
      <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
        <span className="max-w-[152px] truncate font-medium">{title}</span>
        <span className="font-mono font-semibold tabular-nums text-slate-800">
          {doneCount}/{totalCount}
        </span>
      </div>
    </div>
  );
};
