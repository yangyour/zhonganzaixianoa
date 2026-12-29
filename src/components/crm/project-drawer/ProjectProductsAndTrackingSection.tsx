import React from 'react';
import { Select } from 'antd';
import { Plus, RefreshCw } from 'lucide-react';
import { ActionPill, AvatarChip } from '@/components/ui/StripeKit';
import { VendorLogo } from '@/components/common/VendorLogo';
import { DEFAULT_VENDOR_BRANDS, MoneyInput, VendorSelect } from '@/components/ui/OverlayFormKit';
import { formatStageLabel, type SalesMethodologyConfig } from '@/config/salesMethodology';
import type { ProjectFollowLog, ProjectProductLine, ProjectRecord } from '@/types/oa';

export interface ProductLineDraft {
  ownerGroup: string;
  productLine: string;
  brand?: string;
  amountWan: number;
  salesScene: string;
}

export interface ProjectProductsSectionProps {
  project: ProjectRecord;
  methodologyConfig: SalesMethodologyConfig;
  isClosed: boolean;
  priceGateEnabled: boolean;
  syncingQuote: boolean;
  savingLines: boolean;
  productLines: ProjectProductLine[];
  productLinesTotalWan: number;
  addingProductLine: boolean;
  lineDraft: ProductLineDraft;
  onChangeLineDraft: React.Dispatch<React.SetStateAction<ProductLineDraft>>;
  onSyncFromQuoteSystem: () => void;
  onStartAddLine: () => void;
  onStartEditLine: (line: ProjectProductLine) => void;
  onSaveProductLine: () => void;
  onCancelProductLine: () => void;
  onDeleteProductLine: (lineId: string) => void;
}

export const ProjectProductsSection: React.FC<ProjectProductsSectionProps> = ({
  project,
  methodologyConfig,
  isClosed,
  priceGateEnabled,
  syncingQuote,
  savingLines,
  productLines,
  productLinesTotalWan,
  addingProductLine,
  lineDraft,
  onChangeLineDraft,
  onSyncFromQuoteSystem,
  onStartAddLine,
  onStartEditLine,
  onSaveProductLine,
  onCancelProductLine,
  onDeleteProductLine,
}) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
        <span className="text-[13px] font-bold text-slate-900">产品信息</span>
      </div>
      <div className="flex items-center gap-2">
        {priceGateEnabled && (
          <button
            type="button"
            disabled={isClosed || project.stage === '合同签约' || syncingQuote || savingLines}
            onClick={onSyncFromQuoteSystem}
            className="oa-btn-subtle h-7 px-2.5 text-[11px] disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${syncingQuote ? 'animate-spin' : ''}`} />
            {syncingQuote ? '同步中...' : '同步报价单价格'}
          </button>
        )}
        <button
          type="button"
          disabled={isClosed || savingLines || syncingQuote}
          onClick={onStartAddLine}
          className="oa-btn-brand h-7 px-2.5 text-[11px] disabled:opacity-40"
        >
          <Plus className="h-3 w-3" />
          新增
        </button>
      </div>
    </div>

    {addingProductLine && (
      <div className="mb-3 rounded-xl border border-[#C7D8FE] bg-[#F8FAFF] p-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">产品品牌</label>
            <VendorSelect
              ariaLabel="产品品牌"
              size="small"
              value={lineDraft.brand || ''}
              brands={DEFAULT_VENDOR_BRANDS}
              onChange={(brandVal) => onChangeLineDraft((p) => ({ ...p, brand: brandVal }))}
            />
          </div>
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">产品线归属</label>
            <Select
              aria-label="产品线归属"
              size="small"
              className="oa-antd-select-xs w-full"
              value={lineDraft.ownerGroup}
              onChange={(val) => onChangeLineDraft((p) => ({ ...p, ownerGroup: val }))}
              options={methodologyConfig.options.productLineGroups.map((g) => ({ value: g, label: g }))}
            />
          </div>
          <div className="lg:col-span-3">
            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">
              产品线名称 <span className="text-[#DC2626]">*</span>
            </label>
            <input
              value={lineDraft.productLine}
              onChange={(e) => onChangeLineDraft((p) => ({ ...p, productLine: e.target.value }))}
              aria-label="产品线名称"
              placeholder="输入产品线名称"
              className="oa-input h-[30px] py-0 text-xs"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">预签金额</label>
            <MoneyInput
              ariaLabel="预签金额"
              suffix="万"
              step="0.1"
              className="!h-[30px]"
              value={lineDraft.amountWan}
              onChange={(raw) => onChangeLineDraft((p) => ({ ...p, amountWan: Number(raw) || 0 }))}
            />
          </div>
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[10.5px] font-medium text-slate-500">销售场景</label>
            <Select
              aria-label="销售场景"
              size="small"
              className="oa-antd-select-xs w-full"
              popupMatchSelectWidth={false}
              value={lineDraft.salesScene}
              onChange={(val) => onChangeLineDraft((p) => ({ ...p, salesScene: val }))}
              options={methodologyConfig.options.salesScenes.map((s) => ({ value: s, label: s }))}
            />
          </div>
          <div className="flex items-end gap-1.5 lg:col-span-1">
            <button type="button" disabled={savingLines} onClick={onSaveProductLine} className="oa-btn-brand h-[30px] flex-1 px-2 text-xs">
              {savingLines ? '保存中…' : '保存'}
            </button>
            <button type="button" disabled={savingLines} onClick={onCancelProductLine} className="oa-btn-ghost h-[30px] px-2 text-xs">
              取消
            </button>
          </div>
        </div>
      </div>
    )}

    <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-lg border border-[#EDF2F7] md:hidden">
      {productLines.map((line) => (
        <div key={line.id} className="space-y-1.5 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {line.brand && <VendorLogo brand={line.brand} size="xs" variant="pill" />}
              <span className="font-semibold text-slate-900">{line.productLine}</span>
              {line.ownerGroup && (
                <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] text-slate-500">
                  {line.ownerGroup}
                </span>
              )}
            </div>
            <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">
              ¥{Number(line.amountWan).toFixed(2)}万
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-slate-500">{line.salesScene || '—'}</span>
            <div className="flex shrink-0 items-center gap-3">
              <button type="button" disabled={isClosed || savingLines} onClick={() => onStartEditLine(line)} className="font-medium text-[#2356D8] disabled:opacity-40">
                编辑
              </button>
              <button type="button" disabled={savingLines || isClosed || productLines.length <= 1} onClick={() => onDeleteProductLine(line.id)} className="font-medium text-[#DC2626] disabled:opacity-30">
                删除
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>

    <div className="hidden overflow-x-auto rounded-lg border border-[#EDF2F7] md:block">
      <table className="oa-table w-full text-xs">
        <thead>
          <tr>
            <th className="px-3 py-2">产品线归属</th>
            <th className="px-3 py-2">产品线</th>
            <th className="px-3 py-2 text-right">预签（合同）金额（万）</th>
            <th className="px-3 py-2">销售场景</th>
            <th className="px-3 py-2 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {productLines.map((line) => (
            <tr key={line.id} className="oa-row">
              <td className="px-3 py-2.5 text-slate-600">{line.ownerGroup}</td>
              <td className="px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {line.brand && <VendorLogo brand={line.brand} size="xs" variant="pill" />}
                  <span className="font-semibold text-slate-900">{line.productLine}</span>
                </div>
              </td>
              <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">{Number(line.amountWan).toFixed(2)}</td>
              <td className="px-3 py-2.5 text-slate-500">{line.salesScene || '—'}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right">
                <div className="inline-flex items-center gap-1.5">
                  <ActionPill variant="neutral" disabled={isClosed || savingLines} onClick={() => onStartEditLine(line)}>
                    编辑
                  </ActionPill>
                  <ActionPill variant="danger" disabled={savingLines || isClosed || productLines.length <= 1} onClick={() => onDeleteProductLine(line.id)}>
                    删除
                  </ActionPill>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    <div className="mt-2.5 flex flex-wrap items-center gap-6 px-1 text-xs text-slate-600">
      <span>
        预签（合同）金额汇总（万）：
        <strong className="ml-1 font-bold tabular-nums text-slate-900">{productLinesTotalWan.toFixed(2)}</strong>
      </span>
      <span>
        当前项目预签总额（万）：
        <strong className="ml-1 font-bold tabular-nums text-[#2356D8]">{(project.expectedAmount / 10000).toFixed(2)}</strong>
      </span>
    </div>
  </div>
);

export interface ProjectTrackingSectionProps {
  methodologyConfig: SalesMethodologyConfig;
  isClosed: boolean;
  unupdatedDays: number;
  trackerFilter: string;
  trackers: string[];
  visibleFollowLogs: ProjectFollowLog[];
  onChangeTrackerFilter: (val: string) => void;
  onOpenNewFollow: () => void;
}

export const ProjectTrackingSection: React.FC<ProjectTrackingSectionProps> = ({
  methodologyConfig,
  isClosed,
  unupdatedDays,
  trackerFilter,
  trackers,
  visibleFollowLogs,
  onChangeTrackerFilter,
  onOpenNewFollow,
}) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
        <span className="text-[13px] font-bold text-slate-900">项目跟踪记录</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
            unupdatedDays >= 14 ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200' : 'bg-slate-100 text-slate-500'
          }`}
        >
          未更新天数：{unupdatedDays}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Select
          aria-label="筛选跟踪人"
          size="small"
          popupMatchSelectWidth={false}
          value={trackerFilter}
          onChange={onChangeTrackerFilter}
          className={`oa-antd-select-xs w-[112px] ${trackerFilter !== '全部' ? 'oa-antd-select-active' : ''}`}
          styles={{ popup: { root: { minWidth: 132 } } }}
          options={trackers.map((t) => ({ value: t, label: t }))}
        />
        <button type="button" disabled={isClosed} onClick={onOpenNewFollow} className="oa-btn-brand h-7 px-2.5 text-[11px] disabled:opacity-40">
          <Plus className="h-3 w-3" />
          新增跟踪
        </button>
      </div>
    </div>

    <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-lg border border-[#EDF2F7] md:hidden">
      {visibleFollowLogs.length === 0 ? (
        <div className="px-3 py-6 text-center text-slate-500">{trackerFilter === '全部' ? '暂无跟踪记录' : '该跟踪人暂无记录'}</div>
      ) : (
        visibleFollowLogs.map((log) => (
          <div key={log.id} className="space-y-1.5 px-3 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                {formatStageLabel(methodologyConfig, log.stage)}
              </span>
              <span className="text-[11px] tabular-nums text-slate-400">{log.date}</span>
            </div>
            {log.strategy && (
              <div className="text-slate-700">
                <span className="font-medium text-slate-400">策略：</span>
                {log.strategy}
              </div>
            )}
            <div className="text-slate-600">{log.plan || log.content}</div>
            {log.plan && log.content && log.plan !== log.content && (
              <div className="text-[11px] text-slate-400">{log.content}</div>
            )}
            <div className="pt-0.5">
              <AvatarChip name={log.operator} showName size="sm" />
            </div>
          </div>
        ))
      )}
    </div>

    <div className="hidden overflow-x-auto rounded-lg border border-[#EDF2F7] md:block">
      <table className="oa-table w-full text-xs">
        <thead>
          <tr>
            <th className="whitespace-nowrap px-3 py-2">所属推进阶段</th>
            <th className="px-3 py-2">策略</th>
            <th className="px-3 py-2">计划与进展</th>
            <th className="whitespace-nowrap px-3 py-2">跟踪人</th>
            <th className="whitespace-nowrap px-3 py-2 text-right">跟踪时间</th>
          </tr>
        </thead>
        <tbody>
          {visibleFollowLogs.length === 0 ? (
            <tr>
              <td colSpan={5} className="py-6 text-center text-slate-400">
                {trackerFilter === '全部' ? '暂无跟踪记录' : '该跟踪人暂无记录'}
              </td>
            </tr>
          ) : (
            visibleFollowLogs.map((log) => (
              <tr key={log.id} className="oa-row">
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                    {formatStageLabel(methodologyConfig, log.stage)}
                  </span>
                </td>
                <td className="max-w-[220px] px-3 py-2.5 text-slate-700">{log.strategy || '—'}</td>
                <td className="max-w-[260px] px-3 py-2.5 text-slate-600">
                  <div>{log.plan || log.content}</div>
                  {log.plan && log.content && log.plan !== log.content && (
                    <div className="mt-0.5 text-[11px] text-slate-400">{log.content}</div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <AvatarChip name={log.operator} showName size="sm" />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-400">{log.date}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  </div>
);
