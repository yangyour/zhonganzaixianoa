import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Copy, Hash, RefreshCw, Save, Sparkles } from 'lucide-react';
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
  const [saving, setSaving] = useState(false);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listNumberingRules();
      setRules(list);
    } catch (err) {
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

  const openEditor = (rule: NumberingRuleItem) => {
    setEditingRule(rule);
    setDraft({
      bizName: rule.bizName,
      prefix: rule.prefix,
      dateFormat: rule.dateFormat || 'YYYYMMDD',
      separator: rule.separator ?? '-',
      seqDigits: Math.max(4, Math.min(8, rule.seqDigits || 4)),
    });
    setRemotePreview('');
  };

  const handleCopySample = async (rule: NumberingRuleItem) => {
    try {
      await navigator.clipboard.writeText(rule.samplePreview);
      setCopiedBiz(rule.bizType);
      pushToast(`已复制样本 ${rule.samplePreview}`, 'success');
      window.setTimeout(() => {
        setCopiedBiz((prev) => (prev === rule.bizType ? null : prev));
      }, 1500);
    } catch {
      pushToast('复制失败，请手动选中复制', 'warning');
    }
  };

  const handleServerPreview = async () => {
    if (!editingRule) return;
    setPreviewing(true);
    try {
      const res = await previewNumberingRule(editingRule.bizType, draft);
      setRemotePreview(res.sample || liveSample);
      pushToast(`预览样本：${res.sample || liveSample}`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '预览生成失败', 'error');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSaveRule = async () => {
    if (!editingRule) return;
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
                { value: 'NONE', label: '无日期', count: stats.noDate },
              ]}
            />
          </div>
          <button
            type="button"
            onClick={() => void loadRules()}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>

        <div className="overflow-x-auto">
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
                        className="group inline-flex items-center gap-1.5 rounded-md border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 font-mono text-[11.5px] font-semibold tabular-nums text-[#1D46B8] transition hover:border-[#2356D8] hover:bg-[#E2ECFF]"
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
      </DataTableCard>

      <Drawer
        open={Boolean(editingRule)}
        onClose={() => !saving && setEditingRule(null)}
        title={editingRule ? `配置编号规则 · ${editingRule.bizName}` : '配置编号规则'}
        subtitle={editingRule?.bizType}
        widthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={previewing || saving}
              onClick={() => void handleServerPreview()}
              className="oa-btn-subtle h-8 px-3 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {previewing ? '校验中...' : '生成样本'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditingRule(null)}
                className="oa-btn-ghost h-8 px-3 text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveRule()}
                className="oa-btn-brand h-8 px-4 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存规则'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF] px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#1D46B8]/75">实时编号样本</div>
              <div className="mt-1 truncate font-mono text-lg font-bold tracking-wide tabular-nums text-[#1D46B8]">
                {remotePreview || liveSample || '—'}
              </div>
            </div>
            <span className="shrink-0 rounded-md bg-white/80 px-2 py-1 font-mono text-[11px] font-semibold text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]">
              {draft.seqDigits} 位流水
            </span>
          </div>

          <DrawerSection title="编码组成" icon={<Hash className="h-3.5 w-3.5" />}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">单据前缀</label>
                <input
                  type="text"
                  maxLength={16}
                  value={draft.prefix}
                  onChange={(e) => {
                    setRemotePreview('');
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
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setRemotePreview('');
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
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            setRemotePreview('');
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
                      setRemotePreview('');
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
