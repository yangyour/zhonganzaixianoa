import React from 'react';
import { Select } from 'antd';
import { AlertTriangle, ClipboardList, FileSignature, Sparkles, TrendingUp } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { FormField, MoneyInput, SegmentedSwitch } from '@/components/ui/OverlayFormKit';
import { AmountCell } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import type { ProjectRecord } from '@/types/oa';

const PAYMENT_DAY_PRESETS = ['0', '30', '60', '90'] as const;
const FORECAST_BUCKETS = [
  { value: '本月冲刺', label: '本月冲刺' },
  { value: '本季必保', label: '本季必保' },
  { value: '下季储备', label: '下季储备' },
] as const;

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
  savingFields: boolean;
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
  savingFields,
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
        icon={<FileSignature className="h-4 w-4" />}
        tone="brand"
        onClose={() => { if (!startingContract) onCloseContract(); }}
        footer={
          <>
            <button
              type="button"
              disabled={startingContract}
              onClick={onCloseContract}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              className="oa-btn-brand text-xs"
              type="button"
              disabled={startingContract || !contractTitle.trim() || !/^\d+$/.test(paymentDays)}
              onClick={onSubmitContract}
            >
              {startingContract ? '提交中...' : '提交审批'}
            </button>
          </>
        }
      >
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE4F0] bg-[#F8FAFC] px-3.5 py-2.5">
              <span className="min-w-0 truncate font-semibold text-slate-800">{project.customerName}</span>
              <span className="shrink-0 font-bold text-[#2356D8]">
                <AmountCell value={project.expectedAmount} />
              </span>
            </div>
            <FormField label="合同名称" required>
              <input
                aria-label="合同名称"
                className="oa-input h-[34px] py-0 text-xs font-medium"
                placeholder="请输入销售合同名称"
                value={contractTitle}
                onChange={(e) => onChangeContractTitle(e.currentTarget.value)}
              />
            </FormField>
            <FormField
              label="账期（天）"
              required
              rightSlot={
                <div className="flex items-center gap-1">
                  {PAYMENT_DAY_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={paymentDays === d}
                      onClick={() => onChangePaymentDays(d)}
                      className={`rounded-md px-2 py-1 text-xs font-medium tabular-nums transition ${
                        paymentDays === d
                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                          : 'text-slate-400 hover:bg-[#F1F5F9] hover:text-slate-700'
                      }`}
                    >
                      {d === '0' ? '现结' : `${d}天`}
                    </button>
                  ))}
                </div>
              }
            >
              <MoneyInput
                ariaLabel="账期（天）"
                prefix=""
                suffix="天"
                step="1"
                min={undefined}
                placeholder="如 30"
                value={paymentDays}
                onChange={onChangePaymentDays}
                status={paymentDays !== '' && !/^\d+$/.test(paymentDays) ? 'error' : 'default'}
              />
            </FormField>
          </div>
      </Modal>
    )}

    <Modal
      open={diagAssistantOpen}
      onClose={() => { if (!savingFields) onCloseDiagAssistant(); }}
      title={`项目诊断助手 · ${project.name}`}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button type="button" disabled={savingFields} onClick={onCloseDiagAssistant} className="oa-btn-ghost text-xs">
            关闭
          </button>
          <button type="button" disabled={isClosed || savingFields} onClick={onApplyDiagSuggestions} className="oa-btn-brand text-xs">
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
      onClose={() => { if (!savingFollow) onCloseFollow(); }}
      title={`新增项目跟踪记录（${stageLabel}）`}
      icon={<ClipboardList className="h-4 w-4" />}
      tone="brand"
      footer={
        <>
          <button type="button" disabled={savingFollow} onClick={onCloseFollow} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" disabled={savingFollow} onClick={onSubmitFollow} className="oa-btn-brand text-xs">
            {savingFollow ? '保存中…' : '保存跟踪记录'}
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <FormField label="当前策略">
          <input
            value={followStrategy}
            onChange={(e) => onChangeFollowStrategy(e.target.value)}
            aria-label="跟踪策略"
            placeholder="本阶段的核心打法或策略调整..."
            className="oa-input h-[34px] py-0 text-xs"
          />
        </FormField>
        <FormField label="下一步计划">
          <input
            value={followPlan}
            onChange={(e) => onChangeFollowPlan(e.target.value)}
            aria-label="下一步计划"
            placeholder="明确的时间节点、责任人与预期成果..."
            className="oa-input h-[34px] py-0 text-xs"
          />
        </FormField>
        <FormField label="本次进展说明">
          <textarea
            rows={3}
            value={followText}
            onChange={(e) => onChangeFollowText(e.target.value)}
            aria-label="沟通记录"
            placeholder="记录本次客户沟通结论与关键反馈..."
            className="oa-input text-xs leading-relaxed"
          />
        </FormField>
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
      onClose={() => { if (!switching) onCloseLoss(); }}
      title={API_MODE === 'remote' ? '暂停跟进' : '标记丢单'}
      icon={<AlertTriangle className="h-4 w-4" />}
      tone="rose"
      footer={
        <>
          <button type="button" disabled={switching} onClick={onCloseLoss} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            disabled={switching}
            onClick={onConfirmLoss}
            className="oa-btn-destroy h-8 px-3.5 text-xs"
          >
            {switching ? '处理中…' : API_MODE === 'remote' ? '确认暂停' : '确认丢单'}
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        {API_MODE !== 'remote' && (
          <FormField label="丢单原因" required>
            <Select
              aria-label="丢单原因"
              showSearch
              optionFilterProp="label"
              className="w-full"
              value={lossReason || undefined}
              onChange={onChangeLossReason}
              options={lossReasons.map((r) => ({ value: r, label: r }))}
            />
          </FormField>
        )}
        <FormField label={API_MODE === 'remote' ? '暂停原因' : '复盘说明'}>
          <textarea
            rows={3}
            value={lossRemark}
            onChange={(e) => onChangeLossRemark(e.target.value)}
            aria-label={API_MODE === 'remote' ? '暂停说明' : '丢单说明'}
            placeholder={API_MODE === 'remote' ? '选填' : '简述丢单原因或竞品情况...'}
            className="oa-input text-xs leading-relaxed"
          />
        </FormField>
      </div>
    </Modal>

    <Modal
      open={forecastOpen}
      onClose={() => { if (!savingFields) onCloseForecast(); }}
      title="更新销售预测"
      icon={<TrendingUp className="h-4 w-4" />}
      tone="brand"
      footer={
        <>
          <button type="button" disabled={savingFields} onClick={onCloseForecast} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" disabled={savingFields} onClick={onSubmitForecast} className="oa-btn-brand text-xs">
            {savingFields ? '保存中…' : '保存预测'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        <FormField label="预测分档">
          <SegmentedSwitch
            ariaLabel="预测分档"
            value={forecastBucketDraft}
            onChange={onChangeForecastBucket}
            options={FORECAST_BUCKETS}
          />
        </FormField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="预计签约月份">
            <input
              aria-label="预计签约月份"
              type="month"
              value={forecastMonthDraft}
              onChange={(e) => onChangeForecastMonth(e.target.value)}
              className="oa-input h-[34px] py-0 text-xs tabular-nums"
            />
          </FormField>
          <FormField label="预测签约额（万元）">
            <MoneyInput
              ariaLabel="预测签约额（万元）"
              suffix="万"
              step="0.1"
              value={forecastAmtDraft}
              onChange={onChangeForecastAmt}
              placeholder={String(Number((project.expectedAmount / 10000).toFixed(1)))}
            />
          </FormField>
        </div>
      </div>
    </Modal>
  </>
);
