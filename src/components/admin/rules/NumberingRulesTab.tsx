import { copyTextToClipboard } from '@/utils/clipboard';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Copy, Hash, RefreshCw, RotateCcw, Save, Sparkles } from 'lucide-react';
import { TactileStepper } from '@/components/admin/AdminCraftKit';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import {
  ActionPill,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  MetricBand,
  MetricTile,
  SearchPillInput,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import {
  buildNumberingSample,
  listNumberingRules,
  previewNumberingRule,
  updateNumberingRule,
  type NumberingRuleItem,
  type UpdateNumberingRulePayload,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

const DATE_FORMAT_OPTIONS = [
  { value: 'YYYYMMDD', label: 'YYYYMMDD', desc: '按日' },
  { value: 'YYYYMM', label: 'YYYYMM', desc: '按月' },
  { value: 'YYYY', label: 'YYYY', desc: '按年' },
  { value: 'NONE', label: '无日期', desc: '连续流水' },
] as const;

const SEPARATOR_OPTIONS = [
  { value: '-', label: '短横线 (-)' },
  { value: '_', label: '下划线 (_)' },
  { value: '', label: '无分隔符' },
] as const;

function formatDateFormatLabel(fmt: string): string {
  switch (fmt) {
    case 'YYYYMMDD':
      return 'YYYYMMDD';
    case 'YYYYMM':
      return 'YYYYMM';
    case 'YYYY':
      return 'YYYY';
    default:
      return '无日期';
  }
}

function formatSeparatorLabel(sep: string): string {
  if (sep === '-') return '-';
  if (sep === '_') return '_';
  return '无';
}

export const NumberingRulesTab: React.FC = () => {
  const { pushToast } = useOAStore();
  const [rules, setRules] = useState<NumberingRuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [copiedBiz, setCopiedBiz] = useState<string | null>(null);

  const [editingRule, setEditingRule] = useState<NumberingRuleItem | null>(null);
  const [draft, setDraft] = useState<UpdateNumberingRulePayload>({
    prefix: '',
    dateFormat: 'YYYYMMDD',
    separator: '-',
    seqDigits: 4,
  });
  const [remotePreview, setRemotePreview] = useState<string>('');
  const [previewing, setPreviewing] = useState(false);
  const previewVersion = React.useRef(0);
  const invalidatePreview = () => {
    ++previewVersion.current;
    setRemotePreview('');
    setPreviewing(false);
  };
  const [saving, setSaving] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listNumberingRules();
      setRules(list);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载单号规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const filteredRules = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return rules.filter((r) => {
      if (dateFilter !== 'ALL' && r.dateFormat !== dateFilter) return false;
      if (!q) return true;
      return (
        r.bizName.toLowerCase().includes(q) ||
        r.bizType.toLowerCase().includes(q) ||
        r.prefix.toLowerCase().includes(q) ||
        r.samplePreview.toLowerCase().includes(q)
      );
    });
  }, [rules, keyword, dateFilter]);

  const stats = useMemo(() => {
    const daily = rules.filter((r) => r.dateFormat === 'YYYYMMDD').length;
    const monthlyOrYearly = rules.filter(
      (r) => r.dateFormat === 'YYYYMM' || r.dateFormat === 'YYYY'
    ).length;
    const noDate = rules.filter((r) => r.dateFormat === 'NONE').length;
    return { total: rules.length, daily, monthlyOrYearly, noDate };
  }, [rules]);

  const liveSample = useMemo(
    () => buildNumberingSample(draft),
    [draft]
  );

  const isDrawerDirty = useMemo(() => {
    if (!editingRule) return false;
    return (
      draft.prefix.trim().toUpperCase() !== editingRule.prefix ||
      draft.dateFormat !== (editingRule.dateFormat || 'YYYYMMDD') ||
      (draft.separator ?? '') !== (editingRule.separator ?? '') ||
      draft.seqDigits !== (editingRule.seqDigits || 4)
    );
  }, [draft, editingRule]);

  const handleCopyText = async (text: string, key: string) => {
    if (!await copyTextToClipboard(text)) {
      pushToast('复制失败，请手动选中复制', 'warning');
      return;
    }
    setCopiedBiz(key);
    pushToast(`已复制样本 ${text}`, 'success');
    window.setTimeout(() => setCopiedBiz((prev) => prev === key ? null : prev), 1500);
  };

  const openEditor = (rule: NumberingRuleItem) => {
    setEditingRule(rule);
    setDraft({
      bizName: rule.bizName,
      prefix: rule.prefix,
      dateFormat: rule.dateFormat || 'YYYYMMDD',
      separator: rule.separator ?? '-',
      seqDigits: Math.max(4, Math.min(8, rule.seqDigits || 4)),
    });
    invalidatePreview();
  };

  const handleCopySample = (rule: NumberingRuleItem) =>
    handleCopyText(rule.samplePreview, rule.bizType);

  const handleServerPreview = async () => {
    if (!editingRule) return;
    if (previewing || saving) return;
    const request = ++previewVersion.current;
    setPreviewing(true);
    try {
      const res = await previewNumberingRule(editingRule.bizType, draft);
      if (request !== previewVersion.current) return;
      setRemotePreview(res.sample || liveSample);
      pushToast(`预览样本：${res.sample || liveSample}`, 'info');
    } catch (err) {
      if (request !== previewVersion.current) return;
      pushToast(err instanceof Error ? err.message : '预览生成失败', 'error');
    } finally {
      if (request === previewVersion.current) setPreviewing(false);
    }
  };

  const handleSaveRule = async () => {
    if (!editingRule || saving || previewing) return;
    const cleanedPrefix = draft.prefix.trim().toUpperCase();
    if (!cleanedPrefix) {
      pushToast('请填写单据前缀', 'warning');
      return;
    }
    if (!/^[A-Z0-9_-]{1,16}$/.test(cleanedPrefix)) {
      pushToast('前缀仅支持 1-16 位大写字母、数字、短横线或下划线', 'warning');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateNumberingRule(editingRule.bizType, {
        ...draft,
        prefix: cleanedPrefix,
      });
      setRules((prev) => prev.map((r) => (r.bizType === editingRule.bizType ? updated : r)));
      pushToast(`「${editingRule.bizName}」编号规则已保存`, 'success');
      setEditingRule(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存编号规则失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        单号规则加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadRules()}>重新加载</button>
      </div>
    );
  }

  return (
    <div className="pb-6">
      <MetricBand cols={4}>
        <MetricTile
          label="托管单据类型"
          value={stats.total}
          unit="类"
          tone="brand"
          icon={<Hash />}
          highlight
        />
        <MetricTile
          label="按日流水规则"
          value={stats.daily}
          unit="类"
          tone="teal"
          icon={<Calendar />}
          meta="YYYYMMDD"
        />
        <MetricTile
          label="按月 / 年流水"
          value={stats.monthlyOrYearly}
          unit="类"
          tone="violet"
          icon={<Calendar />}
          meta="YYYYMM / YYYY"
        />
        <MetricTile
          label="连续编码规则"
          value={stats.noDate}
          unit="类"
          tone="emerald"
          icon={<Sparkles />}
          meta="不含日期段"
        />
      </MetricBand>

      <DataTableCard>
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索单据名称、前缀、样本..."
              widthClass="w-48 sm:w-60"
            />
            <FilterPillGroup
              value={dateFilter}
              onChange={setDateFilter}
              layoutId="numbering-date-filter"
              options={[
                { value: 'ALL', label: '全部', count: rules.length },
                { value: 'YYYYMMDD', label: '按日', count: stats.daily },
                { value: 'YYYYMM', label: '按月', count: rules.filter((r) => r.dateFormat === 'YYYYMM').length },
                { value: 'YYYY', label: '按年', count: rules.filter((r) => r.dateFormat === 'YYYY').length },
                { value: 'NONE', label: '无日期', count: stats.noDate },
              ]}
            />
          </div>
          <button
            type="button"
            disabled={loading} onClick={() => void loadRules()}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                <th className="py-2.5 pl-5 pr-3">单据类型</th>
                <th className="px-3 py-2.5">前缀</th>
                <th className="px-3 py-2.5">日期格式</th>
                <th className="px-3 py-2.5 text-center">分隔符</th>
                <th className="px-3 py-2.5 text-right">流水位数</th>
                <th className="px-3 py-2.5">实时样本预览</th>
                <th className="px-3 py-2.5">更新时间</th>
                <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeletonRows cols={8} rows={6} />
              ) : filteredRules.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon={<Hash className="h-5 w-5 text-[#2356D8]" />}
                      title="未找到匹配的编号规则"
                      action={
                        keyword || dateFilter !== 'ALL' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setKeyword('');
                              setDateFilter('ALL');
                            }}
                            className="oa-btn-ghost h-8 px-3 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            重置筛选
                          </button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredRules.map((row) => (
                  <tr
                    key={row.bizType}
                    className="border-b border-[#EDF2F7] transition-colors last:border-b-0 hover:bg-[#F8FAFF]"
                  >
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{row.bizName}</span>
                        <CodeChip value={row.bizType} />
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 font-mono text-xs font-semibold text-slate-800 ring-1 ring-inset ring-[#E2E8F0]">
                        {row.prefix}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11.5px] text-slate-600">
                      {formatDateFormatLabel(row.dateFormat)}
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-slate-600">
                      {formatSeparatorLabel(row.separator)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-700">
                      {row.seqDigits} 位
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => void handleCopySample(row)}
                        title="点击复制样本"
                        className="group inline-flex items-center gap-1.5 rounded-lg border border-[#C7D8FE] bg-gradient-to-b from-[#F4F8FF] to-[#E8F0FF] px-2.5 py-1 font-mono text-[11.5px] font-semibold tracking-wide tabular-nums text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF] transition hover:border-[#2356D8] hover:to-[#DCE8FF] active:scale-[0.98]"
                      >
                        <span>{row.samplePreview}</span>
                        {copiedBiz === row.bizType ? (
                          <Check className="h-3 w-3 text-[#0F8A5F]" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-55 transition group-hover:opacity-100" />
                        )}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] tabular-nums text-slate-400">
                      {row.updatedAt ? row.updatedAt.slice(0, 16).replace('T', ' ') : '—'}
                    </td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                      <ActionPill variant="neutral" onClick={() => openEditor(row)}>
                        编辑
                      </ActionPill>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 手机端单号规则卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {loading ? (
            [1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 p-3.5">
                <span className="oa-skeleton block h-4 w-36 rounded" />
                <span className="oa-skeleton block h-7 w-52 rounded-md" />
              </div>
            ))
          ) : filteredRules.length === 0 ? (
            <EmptyState
              icon={<Hash className="h-5 w-5 text-[#2356D8]" />}
              title="未找到匹配的编号规则"
              action={Boolean(keyword || dateFilter !== 'ALL') && (
                <button type="button" className="oa-btn-ghost h-8 px-3" onClick={() => { setKeyword(''); setDateFilter('ALL'); }}>重置筛选</button>
              )}
            />
          ) : (
            filteredRules.map((row) => (
              <div key={row.bizType} className="space-y-2.5 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-900">{row.bizName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {row.prefix} · {formatDateFormatLabel(row.dateFormat)} · {row.seqDigits}位流水
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditor(row)}
                    className="oa-btn-ghost h-7 shrink-0 px-2.5 text-[11px]"
                  >
                    编辑
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopySample(row)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 font-mono text-[11.5px] font-semibold tabular-nums text-[#1D46B8]"
                >
                  <span>{row.samplePreview}</span>
                  {copiedBiz === row.bizType ? (
                    <Check className="h-3 w-3 text-[#0F8A5F]" />
                  ) : (
                    <Copy className="h-3 w-3 opacity-60" />
                  )}
                </button>
              </div>
            ))
          )}
        </div>
      </DataTableCard>

      <Drawer
        open={Boolean(editingRule)}
        onClose={() => { if (!saving) { invalidatePreview(); setEditingRule(null); } }}
        title={editingRule ? `配置编号规则 · ${editingRule.bizName}` : '配置编号规则'}
        subtitle={editingRule?.bizType}
        badge={
          isDrawerDirty ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
              未保存修改
            </span>
          ) : null
        }
        widthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={previewing || saving}
              onClick={() => void handleServerPreview()}
              className="oa-btn-subtle h-8 px-3 text-xs active:scale-[0.98]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {previewing ? '校验中...' : '校验样本'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => { invalidatePreview(); setEditingRule(null); }}
                className="oa-btn-ghost h-8 px-3 text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving || previewing}
                onClick={() => void handleSaveRule()}
                className="oa-btn-brand h-8 px-4 text-xs active:scale-[0.98]"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存规则'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[#C7D8FE] bg-gradient-to-b from-[#F5F9FF] to-[#EAF1FF] px-4 py-3.5 shadow-[inset_0_1px_0_#FFFFFF]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#1D46B8]/80">实时编号样本</span>
              <button
                type="button"
                onClick={() => void handleCopyText(remotePreview || liveSample || '', '__drawer__')}
                className="inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-white active:scale-[0.97]"
              >
                {copiedBiz === '__drawer__' ? (
                  <>
                    <Check className="h-3 w-3 text-[#0F8A5F]" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>复制样本</span>
                  </>
                )}
              </button>
            </div>
            <div className="mt-1.5 truncate font-mono text-xl font-bold tracking-[0.04em] tabular-nums text-[#1D46B8]">
              {remotePreview || liveSample || '—'}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
              <span className="rounded bg-white/85 px-1.5 py-0.5 font-semibold text-slate-700 ring-1 ring-inset ring-[#D8E1EE]">
                前缀 {draft.prefix || '—'}
              </span>
              {draft.dateFormat !== 'NONE' && (
                <span className="rounded bg-white/85 px-1.5 py-0.5 font-semibold text-[#0E7490] ring-1 ring-inset ring-cyan-200/80">
                  日期 {draft.dateFormat}
                </span>
              )}
              <span className="rounded bg-white/85 px-1.5 py-0.5 font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                流水 {draft.seqDigits} 位
              </span>
              {draft.separator && (
                <span className="rounded bg-white/85 px-1.5 py-0.5 text-slate-500 ring-1 ring-inset ring-[#D8E1EE]">
                  分隔符 {draft.separator}
                </span>
              )}
            </div>
          </div>

          <DrawerSection title="编码组成" icon={<Hash className="h-3.5 w-3.5" />}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">单据前缀</label>
                <input
                  type="text"
                  maxLength={16}
                  autoFocus aria-label="单据前缀" value={draft.prefix}
                  onChange={(e) => {
                    invalidatePreview();
                    setDraft((prev) => ({ ...prev, prefix: e.target.value.toUpperCase() }));
                  }}
                  placeholder="如 ZA-XS"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-sm font-semibold uppercase text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">日期格式</label>
                <div className="grid grid-cols-2 gap-2">
                  {DATE_FORMAT_OPTIONS.map((opt) => {
                    const active = draft.dateFormat === opt.value;
                    return (
                      <button
                        aria-pressed={active} key={opt.value}
                        type="button"
                        onClick={() => {
                          invalidatePreview();
                          setDraft((prev) => ({ ...prev, dateFormat: opt.value }));
                        }}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                            : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#CBD5E1]'
                        }`}
                      >
                        <span className="font-mono">{opt.label}</span>
                        <span className="text-[11px] opacity-75">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">段间分隔符</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SEPARATOR_OPTIONS.map((opt) => {
                      const active = draft.separator === opt.value;
                      return (
                        <button
                          aria-pressed={active} key={opt.label}
                          type="button"
                          onClick={() => {
                            invalidatePreview();
                            setDraft((prev) => ({ ...prev, separator: opt.value }));
                          }}
                          className={`rounded-lg border px-2 py-1.5 text-center text-xs transition ${
                            active
                              ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                              : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#CBD5E1]'
                          }`}
                        >
                          {opt.value === '' ? '无' : opt.value}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">流水号位数（4 - 8 位）</label>
                  <TactileStepper
                    value={draft.seqDigits}
                    min={4}
                    max={8}
                    step={1}
                    onChange={(next) => {
                      invalidatePreview();
                      setDraft((prev) => ({ ...prev, seqDigits: next }));
                    }}
                    className="h-9"
                  />
                </div>
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </div>
  );
};
