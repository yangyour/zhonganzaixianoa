import React from 'react';

/**
 * 鲜明柔和的语义胶囊（Luminous Semantic Pills）：
 * 明快通透的色系底色 + 高辨识度微边环 + 圆点指示，避免死板灰白感。
 */

interface PillStyle {
  bg: string;
  text: string;
  dot: string;
  ring: string;
  strike?: boolean;
}

const SUCCESS: PillStyle = {
  bg: 'bg-emerald-50',
  text: 'text-[#0F8A5F]',
  dot: 'bg-[#0F8A5F]',
  ring: 'ring-emerald-200/80',
};
const INFO: PillStyle = {
  bg: 'bg-[#EEF3FF]',
  text: 'text-[#1D46B8]',
  dot: 'bg-[#2356D8]',
  ring: 'ring-[#C7D8FE]',
};
const WARNING: PillStyle = {
  bg: 'bg-amber-50',
  text: 'text-[#B45309]',
  dot: 'bg-[#D97706]',
  ring: 'ring-amber-200/80',
};
const ERROR: PillStyle = {
  bg: 'bg-rose-50',
  text: 'text-[#BE123C]',
  dot: 'bg-[#DC2626]',
  ring: 'ring-rose-200/80',
};
const PURPLE: PillStyle = {
  bg: 'bg-indigo-50',
  text: 'text-[#3730A3]',
  dot: 'bg-[#4338CA]',
  ring: 'ring-indigo-200/80',
};
const CYAN: PillStyle = {
  bg: 'bg-cyan-50',
  text: 'text-[#0E7490]',
  dot: 'bg-[#0E7490]',
  ring: 'ring-cyan-200/80',
};
const TEAL: PillStyle = {
  bg: 'bg-teal-50',
  text: 'text-teal-700',
  dot: 'bg-teal-600',
  ring: 'ring-teal-200/80',
};
const ORANGE: PillStyle = {
  bg: 'bg-orange-50',
  text: 'text-[#C2410C]',
  dot: 'bg-[#EA580C]',
  ring: 'ring-orange-200/80',
};
const NEUTRAL: PillStyle = {
  bg: 'bg-[#F1F5F9]',
  text: 'text-slate-600',
  dot: 'bg-slate-400',
  ring: 'ring-slate-200/90',
};
const VOID: PillStyle = {
  bg: 'bg-slate-100/70',
  text: 'text-slate-400',
  dot: 'bg-slate-300',
  ring: 'ring-slate-200/80',
  strike: true,
};

const STYLE_MAP: Record<string, PillStyle> = {
  已完成: SUCCESS,
  完成: SUCCESS,
  已审批: SUCCESS,
  审批完成: SUCCESS,
  已打款: SUCCESS,
  已付款: SUCCESS,
  已闭环: SUCCESS,
  同意: SUCCESS,
  生效中: SUCCESS,
  运行正常: SUCCESS,
  存续: SUCCESS,
  在职: SUCCESS,
  必签: SUCCESS,
  签约: SUCCESS,
  运行中: SUCCESS,
  无风险: SUCCESS,
  已渗透: SUCCESS,
  机会成交: SUCCESS,

  进行中: INFO,
  处理中: INFO,
  审批中: INFO,
  跟单中: INFO,
  可控: INFO,
  经营中: INFO,
  已转项目: INFO,
  自产: INFO,
  金牛客户: INFO,
  执行: INFO,
  复核: INFO,
  机会跟进: INFO,
  项目测试: INFO,

  待处理: WARNING,
  待认领: WARNING,
  待执行: WARNING,
  待经营: WARNING,
  存在未闭环: WARNING,
  临近过保: WARNING,
  参与: WARNING,
  明星客户: WARNING,
  客情风险: WARNING,
  评价: WARNING,
  收尾: WARNING,
  设备准备: WARNING,
  待挖掘: WARNING,
  机会验证: WARNING,
  机会分析: WARNING,
  'P2-高优告警': ORANGE,
  商务风险: ORANGE,

  驳回: ERROR,
  流程异常: ERROR,
  已超时: ERROR,
  丢单: ERROR,
  机会丢单: ERROR,
  技术风险: ERROR,
  'P1-紧急中断': ERROR,

  潜力客户: CYAN,
  华为: ERROR,
  深信服: INFO,
  IPG: PURPLE,
  文亭: TEAL,

  未启动: NEUTRAL,
  未打开: NEUTRAL,
  启动: NEUTRAL,
  草稿: NEUTRAL,
  审批草稿: NEUTRAL,
  常规客户: NEUTRAL,
  一般客户: NEUTRAL,
  已到期: NEUTRAL,
  已停用: NEUTRAL,
  已取消: VOID,
  已作废: VOID,
  作废: VOID,
  被取消: VOID,
};

interface StatusBadgeProps {
  value: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ value, className = '' }) => {
  const style = STYLE_MAP[value] || NEUTRAL;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-tight ring-1 ring-inset ${style.bg} ${style.text} ${style.ring} ${
        style.strike ? 'line-through' : ''
      } ${className}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />
      <span>{value}</span>
    </span>
  );
};
