import React from 'react';
import { Sparkles } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { AmountCell } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import type { ProjectRecord } from '@/types/oa';

export interface ProjectActionModalsProps {
  project: ProjectRecord;
  isClosed: boolean;
  contractEnabled: boolean;
  dailyEnabled: boolean;
  stageLabel: string;
  lossReasons: string[];
  contractOpen: boolean;
  startingContract: boolean;
  contractTitle: string;
  paymentDays: string;
  onChangeContractTitle: (val: string) => void;
  onChangePaymentDays: (val: string) => void;
  onCloseContract: () => void;
  onSubmitContract: () => void;
  diagAssistantOpen: boolean;
  diagSuggestions: { riskTxt: string; stratTxt: string; planTxt: string };
  onCloseDiagAssistant: () => void;
  onApplyDiagSuggestions: () => void;
  followOpen: boolean;
  savingFollow: boolean;
  followStrategy: string;
  followPlan: string;
  followText: string;
  syncDaily: boolean;
  onChangeFollowStrategy: (val: string) => void;
  onChangeFollowPlan: (val: string) => void;
  onChangeFollowText: (val: string) => void;
  onChangeSyncDaily: (val: boolean) => void;
  onCloseFollow: () => void;
  onSubmitFollow: () => void;
  lossOpen: boolean;
  switching: boolean;
  lossReason: string;
  lossRemark: string;
  onChangeLossReason: (val: string) => void;
  onChangeLossRemark: (val: string) => void;
  onCloseLoss: () => void;
  onConfirmLoss: () => void;
  forecastOpen: boolean;
  forecastBucketDraft: '本月冲刺' | '本季必保' | '下季储备';
  forecastMonthDraft: string;
  forecastAmtDraft: string;
  onChangeForecastBucket: (val: '本月冲刺' | '本季必保' | '下季储备') => void;
  onChangeForecastMonth: (val: string) => void;
  onChangeForecastAmt: (val: string) => void;
  onCloseForecast: () => void;
  onSubmitForecast: () => void;
}

export const ProjectActionModals: React.FC<ProjectActionModalsProps> = ({
  project,
  isClosed,
  contractEnabled,
  dailyEnabled,
  stageLabel,
  lossReasons,
  contractOpen,
  startingContract,
  contractTitle,
  paymentDays,
  onChangeContractTitle,
  onChangePaymentDays,
  onCloseContract,
  onSubmitContract,
  diagAssistantOpen,
  diagSuggestions,
  onCloseDiagAssistant,
  onApplyDiagSuggestions,
  followOpen,
  savingFollow,
  followStrategy,
  followPlan,
  followText,
  syncDaily,
  onChangeFollowStrategy,
  onChangeFollowPlan,
  onChangeFollowText,
  onChangeSyncDaily,
  onCloseFollow,
  onSubmitFollow,
  lossOpen,
  switching,
  lossReason,
  lossRemark,
  onChangeLossReason,
  onChangeLossRemark,
  onCloseLoss,
  onConfirmLoss,
  forecastOpen,
  forecastBucketDraft,
  forecastMonthDraft,
  forecastAmtDraft,
  onChangeForecastBucket,
  onChangeForecastMonth,
  onChangeForecastAmt,
  onCloseForecast,
  onSubmitForecast,
}) => (
  <>
    {contractEnabled && (
      <Modal
        open={contractOpen}
        title="发起合同审批"
        onClose={() => { if (!startingContract) onCloseContract(); }}
        footer={
          <button
            className="oa-btn-brand text-xs"
            type="button"
            disabled={startingContract || !contractTitle.trim() || !/^\d+$/.test(paymentDays)}
            onClick={onSubmitContract}
          >
            {startingContract ? '提交中...' : '提交审批'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="flex justify-between">
            <span>{project.customerName}</span>
            <AmountCell value={project.expectedAmount} />
          </div>
          <label className="block">
            合同名称
            <input
              className="oa-input mt-1"
              value={contractTitle}
              onChange={(e) => onChangeContractTitle(e.currentTarget.value)}
            />
          </label>
          <label className="block">
            账期（天）
            <input
              className="oa-input mt-1"
              type="number"
              min={0}
              value={paymentDays}
              onChange={(e) => onChangePaymentDays(e.currentTarget.value)}
            />
          </label>
        </div>
      </Modal>
    )}

    <Modal
      open={diagAssistantOpen}
      onClose={onCloseDiagAssistant}
      title={`项目诊断助手 · ${project.name}`}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button type="button" onClick={onCloseDiagAssistant} className="oa-btn-ghost text-xs">
            关闭
          </button>
          <button type="button" disabled={isClosed} onClick={onApplyDiagSuggestions} className="oa-btn-brand text-xs">
            <Sparkles className="h-3.5 w-3.5" />
            一键填入诊断区
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="rounded-xl border border-amber-200 bg-amber-50/45 p-3">
          <div className="font-bold text-[#92400E]">项目风险识别</div>
          <p className="mt-1 leading-relaxed text-slate-700">{diagSuggestions.riskTxt}</p>
        </div>
        <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/50 p-3">
          <div className="font-bold text-[#1D46B8]">赢单策略建议</div>
          <p className="mt-1 leading-relaxed text-slate-700">{diagSuggestions.stratTxt}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-3">
          <div className="font-bold text-[#0F8A5F]">下一步行动计划</div>
          <p className="mt-1 leading-relaxed text-slate-700">{diagSuggestions.planTxt}</p>
        </div>
      </div>
    </Modal>

    <Modal
      open={followOpen}
      onClose={onCloseFollow}
      title={`新增项目跟踪记录（${stageLabel}）`}
      footer={
        <>
          <button type="button" onClick={onCloseFollow} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" disabled={savingFollow} onClick={onSubmitFollow} className="oa-btn-brand text-xs">
            保存跟踪记录
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block font-medium text-slate-600">当前策略</label>
          <input
            value={followStrategy}
            onChange={(e) => onChangeFollowStrategy(e.target.value)}
            placeholder="本阶段的核心打法或策略调整..."
            className="oa-input"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-600">下一步计划</label>
          <input
            value={followPlan}
            onChange={(e) => onChangeFollowPlan(e.target.value)}
            placeholder="明确的时间节点、责任人与预期成果..."
            className="oa-input"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-600">本次进展说明</label>
          <textarea
            rows={3}
            value={followText}
            onChange={(e) => onChangeFollowText(e.target.value)}
            placeholder="记录本次客户沟通结论与关键反馈..."
            className="oa-input"
          />
        </div>
        {dailyEnabled && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
            <input
              type="checkbox"
              checked={syncDaily}
              onChange={(e) => onChangeSyncDaily(e.target.checked)}
              className="rounded border-[#CBD5E1] text-[#2356D8]"
            />
            <span>同步记入今日工作日报</span>
          </label>
        )}
      </div>
    </Modal>

    <Modal
      open={lossOpen}
      onClose={onCloseLoss}
      title={API_MODE === 'remote' ? '暂停跟进' : '标记丢单'}
      footer={
        <>
          <button type="button" onClick={onCloseLoss} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            disabled={switching}
            onClick={onConfirmLoss}
            className="rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            {API_MODE === 'remote' ? '确认暂停' : '确认丢单'}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {API_MODE !== 'remote' && (
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">丢单原因 *</label>
            <select value={lossReason} onChange={(e) => onChangeLossReason(e.target.value)} className="oa-input">
              {lossReasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="mb-1.5 block font-medium text-slate-600">
            {API_MODE === 'remote' ? '暂停原因' : '复盘说明'}
          </label>
          <textarea
            rows={3}
            value={lossRemark}
            onChange={(e) => onChangeLossRemark(e.target.value)}
            placeholder={API_MODE === 'remote' ? '选填' : '简述丢单原因或竞品情况...'}
            className="oa-input"
          />
        </div>
      </div>
    </Modal>

    <Modal
      open={forecastOpen}
      onClose={onCloseForecast}
      title="更新销售预测"
      footer={
        <>
          <button type="button" onClick={onCloseForecast} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" onClick={onSubmitForecast} className="oa-btn-brand text-xs">
            保存预测
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-3 gap-2">
          {(['本月冲刺', '本季必保', '下季储备'] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => onChangeForecastBucket(b)}
              className={`rounded-lg border py-2 font-semibold transition ${
                forecastBucketDraft === b
                  ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                  : 'border-[#E2E8F0] bg-white text-slate-600'
              }`}
            >
              {b}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">预计签约月份</label>
            <input
              type="month"
              value={forecastMonthDraft}
              onChange={(e) => onChangeForecastMonth(e.target.value)}
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">预测签约额（万元）</label>
            <input
              type="number"
              value={forecastAmtDraft}
              onChange={(e) => onChangeForecastAmt(e.target.value)}
              placeholder={String(Number((project.expectedAmount / 10000).toFixed(1)))}
              className="oa-input tabular-nums"
            />
          </div>
        </div>
      </div>
    </Modal>
  </>
);
