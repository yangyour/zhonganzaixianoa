import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Sparkles,
} from 'lucide-react';
import { BulletBar, CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import type { AiReplyWidget } from '@/config/aiAgents';

const PROBATION_CRITERIA = [
  { id: 'c1', label: '培训与保密测验 ≥ 80 分' },
  { id: 'c2', label: '《试用期目标任务书》达标' },
  { id: 'c3', label: '无旷工 · 日报提交 ≥ 90%' },
  { id: 'c4', label: '导师辅导与主管评定 B 级+' },
];

/**
 * 1. 薪酬构成可视化与月/年包试算组件（复用 CategoryBar 交互占比条）
 */
const SalaryBreakdownWidget: React.FC = () => {
  const [role, setRole] = useState<'func' | 'sales'>('func');
  const [stage, setStage] = useState<'regular' | 'probation'>('regular');
  const [baseK, setBaseK] = useState<number>(15);

  const stageRatio = stage === 'probation' ? 0.85 : 1;
  const fixedMonthly = Math.round(baseK * 1000 * stageRatio);
  const perfMonthly = Math.round(
    role === 'func' ? fixedMonthly * 0.2 : fixedMonthly * 0.45
  );
  const allowanceMonthly = role === 'func' ? 700 : 1200;
  const totalMonthly = fixedMonthly + perfMonthly + allowanceMonthly;
  const annualPackWan = ((totalMonthly * 12 + fixedMonthly * 1.5) / 10000).toFixed(1);

  const segments =
    role === 'func'
      ? [
          { label: '基本工资', value: fixedMonthly, color: '#2356D8', displayValue: `¥${fixedMonthly.toLocaleString()}` },
          { label: '岗位绩效', value: perfMonthly, color: '#0F8A5F', displayValue: `¥${perfMonthly.toLocaleString()}` },
          { label: '餐补/通讯', value: allowanceMonthly, color: '#0E7490', displayValue: `¥${allowanceMonthly.toLocaleString()}` },
        ]
      : [
          { label: '无责底薪', value: fixedMonthly, color: '#2356D8', displayValue: `¥${fixedMonthly.toLocaleString()}` },
          { label: '毛利提成', value: perfMonthly, color: '#D97706', displayValue: `¥${perfMonthly.toLocaleString()}` },
          { label: '交通/通讯补', value: allowanceMonthly, color: '#0E7490', displayValue: `¥${allowanceMonthly.toLocaleString()}` },
        ];

  return (
    <div className="mb-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-[#EDF2F7] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setRole('func')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              role === 'func' ? 'bg-white text-[#1D46B8] shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            职能 / 交付岗
          </button>
          <button
            type="button"
            onClick={() => setRole('sales')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              role === 'sales' ? 'bg-white text-[#1D46B8] shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            销售岗
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg bg-[#EDF2F7] p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setStage('probation')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                stage === 'probation' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              试用期
            </button>
            <button
              type="button"
              onClick={() => setStage('regular')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                stage === 'regular' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              转正后
            </button>
          </div>

          <div className="flex items-center gap-0.5 rounded-lg border border-[#DCE3EE] bg-white px-1 py-0.5 text-[10.5px]">
            {[12, 15, 20, 25].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setBaseK(k)}
                className={`rounded px-1.5 py-0.5 font-semibold tabular-nums transition ${
                  baseK === k ? 'bg-[#EEF3FF] text-[#1D46B8]' : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                {k}k
              </button>
            ))}
          </div>
        </div>
      </div>

      <CategoryBar segments={segments} height={9} />

      <div className="mt-3 grid grid-cols-3 divide-x divide-[#E2E8F0] rounded-lg border border-[#EDF2F7] bg-white py-2 text-center">
        <div>
          <div className="text-[10px] text-slate-400">月综合参考</div>
          <div className="mt-0.5 text-[13px] font-bold tabular-nums text-slate-900">
            ¥{totalMonthly.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">年包参考（含年终）</div>
          <div className="mt-0.5 text-[13px] font-bold tabular-nums text-[#2356D8]">
            ¥{annualPackWan} 万
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">发薪日</div>
          <div className="mt-0.5 text-[12px] font-bold text-[#0F8A5F]">每月 10 日</div>
        </div>
      </div>
    </div>
  );
};

/**
 * 2. 转正四项硬性条件互动自检组件（复用 RingGauge 动态进度环）
 */
const ProbationReadinessWidget: React.FC<{
  checkedIds?: string[];
  onToggleCheck?: (id: string) => void;
  onLaunchConversion?: () => void;
}> = ({ checkedIds, onToggleCheck, onLaunchConversion }) => {
  const [localChecked, setLocalChecked] = useState<string[]>(['c1', 'c3']);
  const checked = checkedIds ?? localChecked;

  const toggle = (id: string) => {
    if (onToggleCheck) {
      onToggleCheck(id);
    } else {
      setLocalChecked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  };

  const pct = Math.round((checked.length / PROBATION_CRITERIA.length) * 100);
  const allReady = checked.length === PROBATION_CRITERIA.length;

  return (
    <div className="mb-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
      <div className="flex flex-wrap items-center gap-3.5">
        <RingGauge
          value={pct}
          size={54}
          strokeWidth={5}
          color={allReady ? '#0F8A5F' : '#2356D8'}
          label={`${checked.length}/4`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900">转正条件自检</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                allReady
                  ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                  : 'bg-[#EEF3FF] text-[#1D46B8]'
              }`}
            >
              {allReady ? '已达标，可发起申请' : '勾选确认达标项'}
            </span>
          </div>

          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {PROBATION_CRITERIA.map((item) => {
              const done = checked.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggle(item.id)}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition ${
                    done
                      ? 'border-emerald-200 bg-emerald-50/70 font-medium text-[#0F8A5F]'
                      : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#9BB8FD]'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${
                      done ? 'bg-[#0F8A5F] text-white' : 'border border-slate-300 bg-white'
                    }`}
                  >
                    {done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {allReady && onLaunchConversion && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-2.5 flex items-center justify-between rounded-lg bg-emerald-50/80 px-3 py-1.5 text-[11px] text-[#0F8A5F] ring-1 ring-emerald-200/80"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Sparkles className="h-3.5 w-3.5" />
            4 项条件均已自检通过，可立即提交转正申请
          </span>
          <button
            type="button"
            onClick={onLaunchConversion}
            className="font-bold underline underline-offset-2 hover:text-emerald-800"
          >
            立即发起 →
          </button>
        </motion.div>
      )}
    </div>
  );
};

/**
 * 3. 业绩目标达成仪表（复用 RingGauge + BulletBar + CategoryBar）
 */
const SalesTargetGaugeWidget: React.FC<{
  targetWan: number;
  signedWan: number;
  pipelineWan: number;
  pct: number;
}> = ({ targetWan, signedWan, pipelineWan, pct }) => {
  const gapWan = Math.max(0, targetWan - signedWan);
  return (
    <div className="mb-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
      <div className="flex items-center gap-4">
        <RingGauge
          value={pct}
          size={62}
          strokeWidth={5.5}
          color={pct >= 80 ? '#0F8A5F' : '#2356D8'}
          label={`${pct}%`}
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-semibold text-slate-800">年度签约进度</span>
            <span className="tabular-nums text-slate-500">
              <strong className="text-slate-900">¥{signedWan.toFixed(1)}万</strong> / ¥{targetWan.toFixed(0)}万
            </span>
          </div>
          <BulletBar value={pct} target={100} color={pct >= 80 ? '#0F8A5F' : '#2356D8'} height={8} />
          <CategoryBar
            height={7}
            segments={[
              { label: '已签约', value: signedWan, color: '#0F8A5F', displayValue: `¥${signedWan.toFixed(0)}万` },
              { label: '在途商机', value: pipelineWan, color: '#2356D8', displayValue: `¥${pipelineWan.toFixed(0)}万` },
              ...(gapWan > 0
                ? [{ label: '剩余缺口', value: gapWan, color: '#CBD5E1', displayValue: `¥${gapWan.toFixed(0)}万` }]
                : []),
            ]}
          />
        </div>
      </div>
    </div>
  );
};

/**
 * 4. 滞留/POC 商机结构化卡片行（复用 StatusBadge）
 */
const ProjectAlertCardsWidget: React.FC<{
  items: Extract<AiReplyWidget, { type: 'project_alert_cards' }>['items'];
  onNavigate?: (path: string) => void;
}> = ({ items, onNavigate }) => {
  if (items.length === 0) return null;
  return (
    <div className="mb-3 divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
      {items.map((p) => {
        const isDeliveryItem =
          p.stage.startsWith('交付-') || p.name.includes('[交付风险]') || p.name.includes('[在途交付]');
        const targetPath = isDeliveryItem
          ? '/application/consign/projectDeliveryOverview'
          : '/application/sales/projectManage';
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onNavigate?.(targetPath)}
            className="group flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-[#F8FAFC]"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                  {p.name}
                </span>
                <StatusBadge value={p.stage} />
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-slate-400">
                <span className="truncate">{p.customer}</span>
                <span>·</span>
                <span>{p.owner}</span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 tabular-nums">
              {p.amountWan > 0 && (
                <span className="font-bold text-slate-800">¥{p.amountWan.toFixed(1)}万</span>
              )}
              {p.stayDays > 0 ? (
                <span
                  className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    p.severity === 'high'
                      ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                      : p.severity === 'warn'
                      ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                      : 'bg-[#F1F5F9] text-slate-500'
                  }`}
                >
                  <Clock3 className="h-2.5 w-2.5" />
                  {p.stayDays}天
                </span>
              ) : isDeliveryItem ? (
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    p.severity === 'high'
                      ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                      : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                  }`}
                >
                  {p.severity === 'high' ? '高风险' : '在途跟踪'}
                </span>
              ) : null}
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:text-[#2356D8]" />
            </div>
          </button>
        );
      })}
    </div>
  );
};

/**
 * 5. 客户临期/过保资产卡（复用官方 VendorLogo + StatusBadge）
 */
const AssetWarrantyCardsWidget: React.FC<{
  items: Extract<AiReplyWidget, { type: 'asset_warranty_cards' }>['items'];
  onNavigate?: (path: string) => void;
}> = ({ items, onNavigate }) => {
  if (items.length === 0) return null;
  return (
    <div className="mb-3 divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
      {items.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => onNavigate?.('/application/basics/application-list/lx_client_property')}
          className="group flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-[#F8FAFC]"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                {a.productName}
              </span>
              <VendorLogo brand={a.brand} variant="pill" size="xs" />
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-slate-400 tabular-nums">
              <span className="truncate">{a.customerName}</span>
              <span>·</span>
              <span>到期 {a.serviceEnd}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <StatusBadge value={a.status} />
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:text-[#2356D8]" />
          </div>
        </button>
      ))}
    </div>
  );
};

/**
 * 6. 实时待办审批直达列表（点击直接在侧边抽屉打开审批单）
 */
const TodoTasksListWidget: React.FC<{
  items: Extract<AiReplyWidget, { type: 'todo_tasks_list' }>['items'];
  onOpenTask?: (taskId: string) => void;
}> = ({ items, onOpenTask }) => {
  if (items.length === 0) {
    return (
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-[#0F8A5F]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        当前待办审批已全部清零
      </div>
    );
  }
  return (
    <div className="mb-3 divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onOpenTask?.(t.id)}
          className="group flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-[#F8FAFC]"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8]">
              <FileCheck2 className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                {t.title}
              </div>
              <div className="text-[10.5px] text-slate-400">
                {t.templateName} · 发起人 {t.initiator}
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D46B8] group-hover:bg-[#2356D8] group-hover:text-white transition">
            立即审批
          </span>
        </button>
      ))}
    </div>
  );
};

export const AiReplyWidgetRenderer: React.FC<{
  widget: AiReplyWidget;
  probationChecked?: string[];
  onToggleProbationCheck?: (id: string) => void;
  onNavigate?: (path: string) => void;
  onOpenTask?: (taskId: string) => void;
  onLaunchConversion?: () => void;
}> = ({
  widget,
  probationChecked,
  onToggleProbationCheck,
  onNavigate,
  onOpenTask,
  onLaunchConversion,
}) => {
  switch (widget.type) {
    case 'salary_breakdown':
      return <SalaryBreakdownWidget />;
    case 'probation_readiness':
      return (
        <ProbationReadinessWidget
          checkedIds={probationChecked}
          onToggleCheck={onToggleProbationCheck}
          onLaunchConversion={onLaunchConversion}
        />
      );
    case 'sales_target_gauge':
      return (
        <SalesTargetGaugeWidget
          targetWan={widget.targetWan}
          signedWan={widget.signedWan}
          pipelineWan={widget.pipelineWan}
          pct={widget.pct}
        />
      );
    case 'project_alert_cards':
      return <ProjectAlertCardsWidget items={widget.items} onNavigate={onNavigate} />;
    case 'asset_warranty_cards':
      return <AssetWarrantyCardsWidget items={widget.items} onNavigate={onNavigate} />;
    case 'todo_tasks_list':
      return <TodoTasksListWidget items={widget.items} onOpenTask={onOpenTask} />;
    default:
      return null;
  }
};
