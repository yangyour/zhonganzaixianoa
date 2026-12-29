import React from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Users } from 'lucide-react';
import { DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { BulletBar } from '@/components/ui/DataVizKit';
import { FormField, MoneyInput, SegmentedSwitch } from '@/components/ui/OverlayFormKit';
import { FormattedMetricValue, SearchPillInput } from '@/components/ui/StripeKit';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { QuoteBomImporterAndDiff } from '@/components/crm/QuoteBomImporterAndDiff';
import { ProjectBiddingDepositCard } from '@/components/crm/ProjectBiddingDepositCard';
import { InlineCaseRecommendCard, WinCaseIngestCheckbox } from '@/components/ai/InlineCaseRecommendCard';
import type { ProjectExpenseBudgetSummary } from '@/services/api/salesUpgrade.api';
import type { SalesMethodologyConfig } from '@/config/salesMethodology';
import type { EquipmentLineItem, HubRow, ProjectClosingSummary, ProjectRecord } from '@/types/oa';

export interface ProjectQuotesAndClosingSectionProps {
  project: ProjectRecord;
  methodologyConfig: SalesMethodologyConfig;
  isClosed: boolean;
  priceGateEnabled: boolean;
  quoteSearch: string;
  onChangeQuoteSearch: (val: string) => void;
  showQuoteItems: boolean;
  onToggleQuoteItems: () => void;
  onLaunchPriceApproval: () => void;
  expenseMarginSummary: ProjectExpenseBudgetSummary | null;
  filteredQuotes: HubRow[];
  allProjects: ProjectRecord[];
  currentUserName?: string;
  matchedIndustry?: string;
  onApplyBomItems: (items: EquipmentLineItem[], mode: 'replace' | 'append', label: string) => void;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning') => void;
  closingDraft: ProjectClosingSummary;
  onChangeClosingDraft: React.Dispatch<React.SetStateAction<ProjectClosingSummary>>;
  savingClosing: boolean;
  ingestWinToKb: boolean;
  onChangeIngestWinToKb: (val: boolean) => void;
  onSubmitClosing: () => void;
  isIronActive: boolean;
  liveCoachCount: number;
  liveBrandLines: number;
  archivedEvidencesCount: number;
  allEvidencesCount: number;
  pocDoneCount: number;
  kaTargetWan: number;
  liveAnnualOutputWan: number;
  kaTargetPct: number;
}

export const ProjectQuotesAndClosingSection: React.FC<ProjectQuotesAndClosingSectionProps> = ({
  project,
  methodologyConfig,
  isClosed,
  priceGateEnabled,
  quoteSearch,
  onChangeQuoteSearch,
  showQuoteItems,
  onToggleQuoteItems,
  onLaunchPriceApproval,
  expenseMarginSummary,
  filteredQuotes,
  allProjects,
  currentUserName,
  matchedIndustry,
  onApplyBomItems,
  onNotify,
  closingDraft,
  onChangeClosingDraft,
  savingClosing,
  ingestWinToKb,
  onChangeIngestWinToKb,
  onSubmitClosing,
  isIronActive,
  liveCoachCount,
  liveBrandLines,
  archivedEvidencesCount,
  allEvidencesCount,
  pocDoneCount,
  kaTargetWan,
  liveAnnualOutputWan,
  kaTargetPct,
}) => (
  <>
    {priceGateEnabled && (
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
            <span className="text-[13px] font-bold text-slate-900">报价单</span>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
              价格毛利审批
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput value={quoteSearch} onChange={onChangeQuoteSearch} placeholder="请输入报价单号" widthClass="w-36 sm:w-44" />
            {(project.items || []).length > 0 && (
              <button type="button" aria-expanded={showQuoteItems} onClick={onToggleQuoteItems} className="oa-btn-ghost h-8 px-2.5 text-[11px] sm:h-7">
                {showQuoteItems ? '收起明细' : `设备明细（${(project.items || []).length}）`}
              </button>
            )}
            <button type="button" onClick={onLaunchPriceApproval} disabled={isClosed || project.stage === '合同签约'} className="oa-btn-brand h-8 px-2.5 text-[11px] sm:h-7">
              <Plus className="h-3 w-3" />发起报价 / 价审
            </button>
          </div>
        </div>

        {expenseMarginSummary && (() => {
          const marginDrop = Math.round((expenseMarginSummary.approvedGrossMarginPct - expenseMarginSummary.realizedNetMarginPct) * 10) / 10;
          const isOverBudget = expenseMarginSummary.budgetUsagePct > 100;
          const isHealthyNet = expenseMarginSummary.realizedNetMarginPct >= expenseMarginSummary.approvedGrossMarginPct - 3;
          return (
            <div className="-mx-4 mb-3 border-y border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5 text-[11.5px] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                  <div>
                    <div className="text-[10px] text-slate-400">核准预估毛利</div>
                    <div className="mt-0.5 font-bold text-[#2356D8]">{expenseMarginSummary.approvedGrossMarginPct.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">实报费用 / 预算</div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-semibold text-slate-800">
                      <span>¥{expenseMarginSummary.actualReimbursedTotal.toLocaleString('zh-CN')}</span>
                      <span className="font-normal text-slate-400">/ ¥{expenseMarginSummary.approvedExpenseBudget.toLocaleString('zh-CN')}</span>
                      <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${isOverBudget ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200' : expenseMarginSummary.budgetUsagePct >= 80 ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200' : 'bg-slate-100 text-slate-600'}`}>
                        费耗 {expenseMarginSummary.budgetUsagePct.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">费用冲减后净毛利</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <strong className={isHealthyNet ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}>{expenseMarginSummary.realizedNetMarginPct.toFixed(1)}%</strong>
                      {marginDrop > 0 && <span className="text-[10.5px] font-medium text-slate-500">(-{marginDrop.toFixed(1)}pt)</span>}
                    </div>
                  </div>
                </div>
                <div className="flex min-w-[140px] flex-1 items-center gap-2 sm:max-w-[200px]">
                  <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-[#C7D8FE]" style={{ width: `${Math.min(100, Math.max(0, (expenseMarginSummary.approvedGrossMarginPct / 40) * 100))}%` }} />
                    <div className={`absolute inset-y-0 left-0 rounded-full transition-all duration-300 ${isHealthyNet ? 'bg-[#0F8A5F]' : 'bg-[#DC2626]'}`} style={{ width: `${Math.min(100, Math.max(0, (expenseMarginSummary.realizedNetMarginPct / 40) * 100))}%` }} />
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] md:hidden">
          {filteredQuotes.length === 0 ? (
            <div className="px-3 py-6 text-center text-slate-500">{quoteSearch.trim() ? '未找到匹配的报价单' : '暂无关联报价审批单'}</div>
          ) : (
            filteredQuotes.map((r) => (
              <div key={r.id} className="space-y-1.5 px-3 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{r.title}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <CodeChip value={r.code} copyable={false} />
                      <span className="text-[11px] tabular-nums text-slate-400">{r.date}</span>
                    </div>
                  </div>
                  <StatusBadge value={r.status} />
                </div>
                <div className="flex items-center justify-between rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] tabular-nums">
                  <span>报价 <strong className="text-slate-900">¥{(r.amount || 0).toLocaleString('zh-CN')}</strong></span>
                  <span className="font-semibold text-[#0F8A5F]">毛利率 {r.marginRate === undefined ? '已隐藏' : `${r.marginRate}%`}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto border-t border-[#EDF2F7] md:block">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="px-3 py-2">报价 / 审批单号</th>
                <th className="px-3 py-2">报价名称</th>
                <th className="px-3 py-2 text-right">报价金额</th>
                <th className="px-3 py-2 text-right">毛利率</th>
                <th className="px-3 py-2">提交日期</th>
                <th className="px-3 py-2 text-right">状态</th>
              </tr>
            </thead>
            <tbody>
              {filteredQuotes.length === 0 ? (
                <tr><td colSpan={6} className="py-6 text-center text-slate-500">{quoteSearch.trim() ? '未找到匹配的报价单' : '暂无关联报价审批单'}</td></tr>
              ) : (
                filteredQuotes.map((r) => (
                  <tr key={r.id} className="oa-row">
                    <td className="px-3 py-2.5"><CodeChip value={r.code} copyable={false} /></td>
                    <td className="px-3 py-2.5 font-medium text-slate-800">{r.title}</td>
                    <td className="px-3 py-2.5 text-right"><AmountCell value={r.amount || 0} /></td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">{r.marginRate === undefined ? '已隐藏' : `${r.marginRate}%`}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-400">{r.date}</td>
                    <td className="px-3 py-2.5 text-right"><StatusBadge value={r.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <AnimatePresence initial={false}>
          {showQuoteItems && (project.items || []).length > 0 && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }} className="mt-3 overflow-hidden border-t border-[#EDF2F7] pt-2">
              <div className="overflow-x-auto">
                <table className="oa-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="px-3 py-2">产品与规格</th>
                      <th className="px-3 py-2">品牌</th>
                      <th className="px-3 py-2 text-right">数量</th>
                      <th className="px-3 py-2 text-right">含税单价</th>
                      <th className="px-3 py-2 text-right">小计</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(project.items || []).map((it) => (
                      <tr key={it.id} className="oa-row">
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-900">{it.productName}</div>
                          <div className="font-mono text-[10.5px] text-slate-400">{it.model}</div>
                        </td>
                        <td className="px-3 py-2"><VendorLogo brand={it.brand} size="xs" showName /></td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.qty}</td>
                        <td className="px-3 py-2 text-right"><AmountCell value={it.unitPrice} /></td>
                        <td className="px-3 py-2 text-right font-semibold"><AmountCell value={it.qty * it.unitPrice} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <QuoteBomImporterAndDiff
          projectId={project.id}
          brand={project.brand}
          currentItems={project.items || []}
          allProjects={allProjects}
          currentUserName={currentUserName}
          disabled={isClosed}
          onApplyBom={onApplyBomItems}
          onNotify={(msg, tone) => onNotify(msg, tone || 'info')}
        />
      </div>
    )}

    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] [&>*:first-child]:border-t-0">
      <ProjectBiddingDepositCard
        projectId={project.id}
        projectCode={project.code}
        projectName={project.name}
        customerName={project.customerName}
        brand={project.brand}
        expectedAmount={project.expectedAmount}
        items={project.items}
        onNotify={(msg, tone) => onNotify(msg, tone || 'info')}
      />
      <InlineCaseRecommendCard
        projectId={project.id}
        brand={project.brand}
        industry={matchedIndustry}
        projectName={project.name}
        onApplyBom={isClosed ? undefined : (bomItems, caseTitle) => onApplyBomItems(bomItems, 'replace', caseTitle)}
      />
    </div>

    <fieldset disabled={savingClosing || Boolean(project.closingSummary)} className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
          <span className="text-[13px] font-bold text-slate-900">赢单/丢单总结</span>
        </div>
        <button type="button" onClick={onSubmitClosing} className="oa-btn-brand h-7 px-3 text-[11px]">
          {project.closingSummary ? '已归档' : savingClosing ? '保存中...' : '保存结项总结'}
        </button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="font-medium text-slate-600"><span className="mr-0.5 text-[#DC2626]">*</span>项目结果</span>
        <SegmentedSwitch
          ariaLabel="项目结果"
          disabled={savingClosing || Boolean(project.closingSummary)}
          value={closingDraft.result}
          onChange={(next) => {
            if (next === 'win') {
              onChangeClosingDraft((p) => ({ ...p, result: 'win', statusDesc: '已签约' }));
            } else {
              onChangeClosingDraft((p) => ({
                ...p,
                result: 'loss',
                statusDesc: '已丢单',
                lossReason: p.lossReason || methodologyConfig.options.lossReasons[0] || '',
              }));
            }
          }}
          options={[
            { value: 'win', label: '作为赢单结束' },
            { value: 'loss', label: '作为丢单结束' },
          ]}
          className="w-full max-w-[260px]"
        />
      </div>

      <div className="space-y-3 border-t border-[#EDF2F7] pt-3">
        {closingDraft.result === 'win' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <FormField label="状态描述" required className="sm:col-span-5">
              <SegmentedSwitch
                ariaLabel="状态描述"
                disabled={savingClosing || Boolean(project.closingSummary)}
                value={closingDraft.statusDesc}
                onChange={(val) => onChangeClosingDraft((p) => ({ ...p, statusDesc: val }))}
                options={[
                  { value: '已签约', label: '已签约' },
                  { value: '已中标待签', label: '已中标待签' },
                  { value: '已回款结项', label: '已回款结项' },
                ]}
              />
            </FormField>
            <FormField label="实际签约金额" required className="sm:col-span-4">
              <MoneyInput
                ariaLabel="实际签约金额"
                suffix="万"
                step="0.01"
                disabled={savingClosing || Boolean(project.closingSummary)}
                value={closingDraft.actualSignAmountWan ?? ''}
                onChange={(raw) =>
                  onChangeClosingDraft((p) => ({
                    ...p,
                    actualSignAmountWan: raw ? Number(raw) : undefined,
                  }))
                }
                placeholder="请输入万元数"
              />
            </FormField>
            <FormField label="实际签约日期" required className="sm:col-span-3">
              <input
                aria-label="实际签约日期"
                type="date"
                disabled={savingClosing || Boolean(project.closingSummary)}
                value={closingDraft.actualSignDate || ''}
                onChange={(e) => onChangeClosingDraft((p) => ({ ...p, actualSignDate: e.target.value }))}
                className="oa-input h-[34px] py-0 text-xs tabular-nums"
              />
            </FormField>
          </div>
        ) : (
          <FormField label="丢单原因" required>
            <Select
              aria-label="丢单原因"
              showSearch
              optionFilterProp="label"
              disabled={savingClosing || Boolean(project.closingSummary)}
              className="w-full"
              value={closingDraft.lossReason || undefined}
              onChange={(val) => onChangeClosingDraft((p) => ({ ...p, lossReason: val }))}
              options={methodologyConfig.options.lossReasons.map((r) => ({ value: r, label: r }))}
            />
          </FormField>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="font-medium text-slate-600">说明</label>
            <span className="text-[11px] tabular-nums text-slate-400">{(closingDraft.remark || '').length} / 1000</span>
          </div>
          <textarea aria-label="结项总结" rows={3} maxLength={1000} value={closingDraft.remark || ''} onChange={(e) => onChangeClosingDraft((p) => ({ ...p, remark: e.target.value }))} placeholder="请输入赢单关键经验或丢单复盘说明..." className="oa-input bg-white" />
        </div>
        {closingDraft.result === 'win' && (
          <div className="pt-1">
            <WinCaseIngestCheckbox checked={ingestWinToKb} disabled={savingClosing || Boolean(project.closingSummary)} onChange={onChangeIngestWinToKb} />
          </div>
        )}
      </div>
    </fieldset>

    {isIronActive && (
      <DrawerSection
        title="铁三角产出"
        icon={<Users className="h-3.5 w-3.5" />}
        tone="indigo"
        badge={
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#3730A3] ring-1 ring-indigo-200/80">
            {project.ironTriangleCode || project.code}
          </span>
        }
      >
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          <div className={`grid grid-cols-2 divide-y divide-[#E8EEF5] sm:grid-cols-4 sm:divide-x sm:divide-y-0 ${kaTargetWan > 0 ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
            <div className="px-3 py-1 first:pl-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><span className="h-1.5 w-1.5 rounded-full bg-[#4338CA]" aria-hidden="true" />内部教练</div>
              <div className="mt-1.5 inline-flex items-baseline gap-1 text-[17px] font-semibold leading-none tabular-nums text-[#3730A3]"><FormattedMetricValue value={liveCoachCount} /><span className="text-[11px] font-medium text-slate-400">位</span></div>
            </div>
            <div className="px-3 py-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" aria-hidden="true" />品牌线</div>
              <div className="mt-1.5 inline-flex items-baseline gap-1 text-[17px] font-semibold leading-none tabular-nums text-[#1D46B8]"><FormattedMetricValue value={liveBrandLines} /><span className="text-[11px] font-medium text-slate-400">条</span></div>
            </div>
            <div className="px-3 py-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" aria-hidden="true" />归档凭证</div>
              <div className="mt-1.5 inline-flex items-baseline text-[17px] font-semibold leading-none tabular-nums text-[#0F8A5F]"><FormattedMetricValue value={`${archivedEvidencesCount}/${allEvidencesCount}`} /></div>
            </div>
            <div className="px-3 py-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />POC 会议</div>
              <div className="mt-1.5 inline-flex items-baseline gap-1 text-[17px] font-semibold leading-none tabular-nums text-slate-900"><FormattedMetricValue value={`${pocDoneCount}/3`} /><span className="text-[11px] font-medium text-slate-400">场</span></div>
            </div>
          </div>
          {kaTargetWan > 0 && (
            <div className="border-t border-[#EDF2F7] pt-3 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">客户年度达成</span>
                <span className="font-bold tabular-nums text-slate-900">¥{liveAnnualOutputWan.toFixed(1)}万 / ¥{kaTargetWan}万 ({kaTargetPct}%)</span>
              </div>
              <BulletBar value={kaTargetPct} target={100} color={kaTargetPct >= 100 ? '#0F8A5F' : '#2356D8'} height={7} />
            </div>
          )}
        </div>
      </DrawerSection>
    )}
  </>
);
