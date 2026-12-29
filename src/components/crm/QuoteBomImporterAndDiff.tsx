import { API_MODE } from '@/services/http';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  FileSpreadsheet,
  GitCompareArrows,
  Loader2,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { MoneyInput } from '@/components/ui/OverlayFormKit';
import {
  diffQuoteVersions,
  listQuoteVersions,
  parseVendorQuoteXlsx,
  saveQuoteVersion,
  type QuoteVersionSnapshot,
} from '@/services/api/salesUpgrade.api';
import type { EquipmentLineItem, ProjectRecord } from '@/types/oa';

export interface QuoteBomImporterAndDiffProps {
  projectId: string;
  brand: string;
  currentItems: EquipmentLineItem[];
  allProjects: ProjectRecord[];
  currentUserName?: string;
  disabled?: boolean;
  onApplyBom: (items: EquipmentLineItem[], mode: 'replace' | 'append', label: string) => void;
  onNotify?: (message: string, tone?: 'success' | 'warning' | 'info') => void;
}

type ToolTab = 'import' | 'clone' | 'diff';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const fmtCurrency = (v: number) =>
  `${v < 0 ? '-' : ''}¥${Math.abs(v).toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;
const fmtDelta = (v: number) =>
  Math.abs(v) < 0.01 ? '¥0' : `${v > 0 ? '+' : '-'}${fmtCurrency(Math.abs(v))}`;

export const QuoteBomImporterAndDiff: React.FC<QuoteBomImporterAndDiffProps> = ({
  projectId,
  brand,
  currentItems,
  allProjects,
  currentUserName,
  disabled,
  onApplyBom,
  onNotify,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<ToolTab>('import');
  const fileRef = useRef<HTMLInputElement>(null);

  const [parsing, setParsing] = useState(false);
  const [parsedFileName, setParsedFileName] = useState('');
  const [previewItems, setPreviewItems] = useState<EquipmentLineItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [cloneQuery, setCloneQuery] = useState('');

  const [versions, setVersions] = useState<QuoteVersionSnapshot[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [versionsFailed, setVersionsFailed] = useState(false);
  const [retryVersions, setRetryVersions] = useState(0);
  const [costs, setCosts] = useState<Record<string, string>>({});
  useEffect(() => setCosts({}), [projectId, currentItems]);
  const [versionLabel, setVersionLabel] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);
  const [baseVersionId, setBaseVersionId] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');
  const [onlyChangedDiff, setOnlyChangedDiff] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingVersions(true);
    setVersionsFailed(false);
    void listQuoteVersions(projectId, currentItems, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setVersions(list);
        if (list.length >= 2) {
          setBaseVersionId(list[list.length - 2].id);
          setTargetVersionId(list[list.length - 1].id);
        } else if (list.length === 1) {
          setBaseVersionId(list[0].id);
          setTargetVersionId(list[0].id);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setVersionsFailed(true); })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingVersions(false);
      });
    return () => controller.abort();
  }, [projectId, retryVersions]);

  const handleTabClick = (tab: ToolTab) => {
    if (expanded && activeTab === tab) {
      setExpanded(false);
      return;
    }
    setActiveTab(tab);
    setExpanded(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled || parsing) return;
    setParsing(true);
    setParsedFileName('');
    setPreviewItems([]);
    setSelectedIds({});
    try {
      const res = await parseVendorQuoteXlsx(projectId, file, brand);
      setParsedFileName(res.fileName);
      setPreviewItems(res.items);
      setSelectedIds(Object.fromEntries(res.items.map((it) => [it.id, true])));
      if (res.items.length) onNotify?.(`已识别 ${res.items.length} 条配置明细`, 'success');
      else onNotify?.('未识别到设备明细，请检查报价单', 'warning');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '报价单解析失败', 'warning');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = (mode: 'replace' | 'append') => {
    const picked = previewItems.filter((it) => selectedIds[it.id]);
    if (picked.length === 0) {
      onNotify?.('请先勾选至少一条设备明细', 'warning');
      return;
    }
    onApplyBom(picked, mode, parsedFileName || '原厂配置单');
    setPreviewItems([]);
    setParsedFileName('');
  };

  const cloneCandidates = useMemo(() => {
    const q = cloneQuery.trim().toLowerCase();
    return allProjects
      .filter((p) => p.id !== projectId && (p.items?.length || 0) > 0)
      .filter((p) => !q || `${p.name} ${p.customerName} ${p.brand} ${p.code}`.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          (b.projectStatus === '签约' ? 1 : 0) - (a.projectStatus === '签约' ? 1 : 0) ||
          (b.expectedAmount || 0) - (a.expectedAmount || 0)
      )
      .slice(0, 6);
  }, [allProjects, projectId, cloneQuery]);

  const handleSaveSnapshot = async () => {
    if (disabled || savingVersion) return;
    if (currentItems.length === 0) {
      onNotify?.('当前项目暂无设备明细可保存版本', 'warning');
      return;
    }
    setSavingVersion(true);
    try {
      const created = await saveQuoteVersion(projectId, {
        versionLabel: versionLabel.trim() || undefined,
        items: currentItems.map((item) => ({
          ...item,
          costPrice:
            costs[item.id] === undefined
              ? item.costPrice
              : costs[item.id] === ''
              ? undefined
              : Number(costs[item.id]),
        })),
        createdBy: currentUserName,
      });
      setVersions((prev) => {
        const next = [...prev, created];
        setBaseVersionId(next.length >= 2 ? next[next.length - 2].id : created.id);
        setTargetVersionId(created.id);
        return next;
      });
      setVersionLabel('');
      onNotify?.(`已保存 ${created.versionLabel}`, 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '保存报价版本失败', 'warning');
    } finally {
      setSavingVersion(false);
    }
  };

  const diffResult = useMemo(() => {
    const base = versions.find((v) => v.id === baseVersionId);
    const target = versions.find((v) => v.id === targetVersionId);
    return base && target ? { base, target, ...diffQuoteVersions(base, target) } : null;
  }, [versions, baseVersionId, targetVersionId]);

  const diffCounts = useMemo(() => {
    const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
    if (!diffResult) return counts;
    for (const r of diffResult.rows) {
      if (r.status === 'added') counts.added += 1;
      else if (r.status === 'removed') counts.removed += 1;
      else if (r.status === 'changed') counts.changed += 1;
      else counts.unchanged += 1;
    }
    return counts;
  }, [diffResult]);

  const visibleDiffRows = useMemo(() => {
    if (!diffResult) return [];
    return onlyChangedDiff
      ? diffResult.rows.filter((r) => r.status !== 'unchanged')
      : diffResult.rows;
  }, [diffResult, onlyChangedDiff]);

  const selectedPreviewItems = previewItems.filter((it) => selectedIds[it.id]);
  const selectedPreviewTotal = selectedPreviewItems.reduce(
    (sum, it) => sum + it.qty * it.unitPrice,
    0
  );
  const allPreviewSelected =
    previewItems.length > 0 && selectedPreviewItems.length === previewItems.length;

  const tabBtnClass = (tab: ToolTab) =>
    `inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
      expanded && activeTab === tab
        ? 'bg-[#2356D8] text-white'
        : 'bg-white text-slate-700 ring-1 ring-[#DCE3EE] hover:border-[#C7D8FE] hover:text-[#2356D8]'
    }`;

  return (
    <div className="mt-3 overflow-hidden border-t border-[#EDF2F7] tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-expanded={expanded && activeTab === 'import'} onClick={() => handleTabClick('import')} className={tabBtnClass('import')}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            原厂 .xlsx 导入
          </button>
          <button type="button" aria-expanded={expanded && activeTab === 'clone'} onClick={() => handleTabClick('clone')} className={tabBtnClass('clone')}>
            <Copy className="h-3.5 w-3.5" />
            历史赢单克隆
          </button>
          <button type="button" aria-expanded={expanded && activeTab === 'diff'} onClick={() => handleTabClick('diff')} className={`${tabBtnClass('diff')} tabular-nums`}>
            <GitCompareArrows className="h-3.5 w-3.5" />
            版本对比（{versions.length}）
          </button>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-slate-500 transition hover:text-[#2356D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30"
        >
          {expanded ? '收起工具' : '展开工具'}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-200 ${
              expanded ? 'rotate-180 text-[#2356D8]' : ''
            }`}
          />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden border-t border-[#EDF2F7] bg-white"
          >
            <AnimatePresence mode="wait" initial={false}>
              {activeTab === 'import' && (
                <motion.div
                  key="import"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="space-y-3 p-3.5 text-xs"
                >
                  <input
                    disabled={disabled || parsing}
                    ref={fileRef}
                    type="file"
                    accept={API_MODE === 'remote' ? '.xlsx' : '.xlsx,.csv,.tsv'}
                    className="hidden"
                    onChange={(e) => void handleFileChange(e)}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={disabled || parsing}
                        onClick={() => fileRef.current?.click()}
                        className="oa-btn-brand h-8 px-3 text-xs active:scale-[0.98]"
                      >
                        {parsing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {parsing ? '解析中...' : previewItems.length > 0 ? '重选报价单' : '选择报价单'}
                      </button>
                      {parsedFileName ? (
                        <span className="max-w-[240px] truncate font-mono text-[11px] text-slate-500" title={parsedFileName}>
                          {parsedFileName}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          支持 {API_MODE === 'remote' ? '.xlsx' : '.xlsx / .csv'} 原厂报价单
                        </span>
                      )}
                    </div>
                    {previewItems.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold tabular-nums text-slate-700">
                          已选 {selectedPreviewItems.length}/{previewItems.length} 项 · {fmtCurrency(selectedPreviewTotal)}
                        </span>
                        <button
                          type="button"
                          disabled={disabled || selectedPreviewItems.length === 0}
                          onClick={() => handleConfirmImport('append')}
                          className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98] disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" />
                          追加导入
                        </button>
                        <button
                          type="button"
                          disabled={disabled || selectedPreviewItems.length === 0}
                          onClick={() => handleConfirmImport('replace')}
                          className="oa-btn-brand h-7 px-2.5 text-[11px] active:scale-[0.98] disabled:opacity-50"
                        >
                          <Check className="h-3 w-3" />
                          覆盖导入
                        </button>
                      </div>
                    )}
                  </div>

                  {previewItems.length > 0 && (
                    <div className="overflow-x-auto border-t border-[#EDF2F7] pt-2">
                      <table className="oa-table min-w-[540px] w-full text-[11.5px]">
                        <thead>
                          <tr>
                            <th className="w-8 px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                aria-label="全选配置项"
                                ref={(el) => { if (el) el.indeterminate = selectedPreviewItems.length > 0 && !allPreviewSelected; }}
                            className="h-4 w-4 cursor-pointer"
                                checked={allPreviewSelected}
                                onChange={(e) =>
                                  setSelectedIds(
                                    Object.fromEntries(previewItems.map((it) => [it.id, e.target.checked]))
                                  )
                                }
                              />
                            </th>
                            <th className="px-2 py-1.5">品牌 / 型号</th>
                            <th className="px-2 py-1.5 text-right">数量</th>
                            <th className="px-2 py-1.5 text-right">采购底价</th>
                            <th className="px-2 py-1.5 text-right">销售单价</th>
                            <th className="px-2 py-1.5 text-right">小计</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previewItems.map((it) => (
                            <tr key={it.id} className={selectedIds[it.id] ? "oa-row oa-row-selected" : "oa-row"}>
                              <td className="px-2 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`选择${it.productName || it.model || it.brand}`}
                              className="h-4 w-4 cursor-pointer"
                                  checked={Boolean(selectedIds[it.id])}
                                  onChange={(e) =>
                                    setSelectedIds((prev) => ({ ...prev, [it.id]: e.target.checked }))
                                  }
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <div className="flex items-center gap-1.5">
                                  <VendorLogo brand={it.brand} size="xs" showName />
                                  <span className="font-semibold text-slate-800">{it.productName}</span>
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">{it.model}</div>
                              </td>
                              <td className="px-2 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={1}
                                  aria-label="导入数量"
                                  value={it.qty}
                                  onChange={(e) =>
                                    setPreviewItems((prev) =>
                                      prev.map((r) =>
                                        r.id === it.id
                                          ? { ...r, qty: Math.max(1, Number(e.target.value) || 1) }
                                          : r
                                      )
                                    )
                                  }
                                  className="oa-input h-7 w-16 px-1.5 text-right text-[11px] tabular-nums"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums text-slate-500">
                                {fmtCurrency(it.costPrice ?? 0)}
                              </td>
                              <td className="px-2 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label="导入销售单价"
                                  value={it.unitPrice}
                                  onChange={(e) =>
                                    setPreviewItems((prev) =>
                                      prev.map((r) =>
                                        r.id === it.id
                                          ? { ...r, unitPrice: Math.max(0, Number(e.target.value) || 0) }
                                          : r
                                      )
                                    )
                                  }
                                  className="oa-input h-7 w-24 px-1.5 text-right text-[11px] tabular-nums"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                                {fmtCurrency(it.qty * it.unitPrice)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'clone' && (
                <motion.div
                  key="clone"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="space-y-2.5 p-3.5 text-xs"
                >
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={cloneQuery}
                      onChange={(e) => setCloneQuery(e.target.value)}
                      aria-label="搜索历史清单"
                      placeholder="按项目、客户或品牌检索历史清单"
                      className="oa-input h-8 pl-8 text-xs"
                    />
                  </div>
                  {cloneCandidates.length === 0 ? (
                    <div className="py-5 text-center text-slate-400">暂无匹配的参考项目</div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                      {cloneCandidates.map((p) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <VendorLogo brand={p.brand} size="xs" />
                              <span className="truncate font-semibold text-slate-900">{p.name}</span>
                              {p.projectStatus === '签约' && (
                                <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                                  赢单
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] tabular-nums text-slate-500">
                              {p.customerName} · {(p.items || []).length} 项设备 · ¥{(p.expectedAmount / 10000).toFixed(1)}万
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() =>
                              onApplyBom(
                                (p.items || []).map((it, idx) => ({ ...it, id: `clone-${Date.now()}-${idx}` })),
                                'replace',
                                p.name
                              )
                            }
                            className="oa-btn-ghost h-7 shrink-0 px-2.5 text-[11px] text-[#2356D8] active:scale-[0.98]"
                          >
                            <Copy className="h-3 w-3" />
                            克隆清单
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'diff' && (
                <motion.div
                  key="diff"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="space-y-3 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {versions.length > 0 ? (
                        <>
                          <Select
                            aria-label="选择基线版本"
                            size="small"
                            popupMatchSelectWidth={false}
                            value={baseVersionId}
                            onChange={setBaseVersionId}
                            className="oa-antd-select-xs w-[176px]"
                            styles={{ popup: { root: { minWidth: 210 } } }}
                            options={versions.map((v) => ({
                              value: v.id,
                              label: `基线：V${v.versionNo} · ${v.versionLabel}`,
                            }))}
                          />
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <Select
                            aria-label="选择目标版本"
                            size="small"
                            popupMatchSelectWidth={false}
                            value={targetVersionId}
                            onChange={setTargetVersionId}
                            className="oa-antd-select-xs w-[176px]"
                            styles={{ popup: { root: { minWidth: 210 } } }}
                            options={versions.map((v) => ({
                              value: v.id,
                              label: `目标：V${v.versionNo} · ${v.versionLabel}`,
                            }))}
                          />
                        </>
                      ) : loadingVersions ? (
                        <span className="oa-skeleton h-8 w-48 rounded-lg" />
                      ) : (
                        <span className="text-[11.5px] text-slate-400">暂无已存版本</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        aria-label="版本备注"
                        value={versionLabel}
                        onChange={(e) => setVersionLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void handleSaveSnapshot();
                          }
                        }}
                        placeholder={`V${versions.length + 1} 备注（选填）`}
                        className="oa-input h-8 w-36 text-xs"
                      />
                      <button
                        type="button"
                        disabled={disabled || savingVersion}
                        onClick={() => void handleSaveSnapshot()}
                        className="oa-btn-brand h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]"
                      >
                        {savingVersion ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Plus className="h-3 w-3" />
                        )}
                        {savingVersion ? '保存中...' : '存为新版本'}
                      </button>
                    </div>
                  </div>

                  {API_MODE === 'remote' && currentItems.length > 0 && (
                    <details
                      className="border-t border-[#EDF2F7] pt-2.5 tabular-nums"
                      open={currentItems.some((it) => it.costPrice == null)}
                    >
                      <summary className="cursor-pointer select-none text-[11.5px] font-semibold text-slate-700 hover:text-[#2356D8]">
                        核对采购单价（{currentItems.length} 项）
                      </summary>
                      <div className="mt-2 divide-y divide-[#EDF2F7]">
                        {currentItems.map((item) => (
                          <label key={item.id} className="flex items-center justify-between gap-3 py-1.5">
                            <span className="min-w-0 truncate text-[11.5px] text-slate-700">
                              {item.productName || '未命名产品'} ·{' '}
                              <span className="font-mono text-slate-400">{item.model || '—'}</span>
                            </span>
                            <div className="w-36 shrink-0">
                              <MoneyInput
                                ariaLabel="采购单价"
                                placeholder="采购单价"
                                className="!h-8"
                                value={costs[item.id] ?? item.costPrice ?? ''}
                                onChange={(raw) =>
                                  setCosts((prev) => ({ ...prev, [item.id]: raw }))
                                }
                              />
                            </div>
                          </label>
                        ))}
                      </div>
                    </details>
                  )}

                  {loadingVersions && versions.length === 0 ? (
                    <div className="space-y-2 border-t border-[#EDF2F7] pt-3" aria-busy="true">
                      <div className="grid grid-cols-3 gap-2">
                        <span className="oa-skeleton h-10 rounded-lg" />
                        <span className="oa-skeleton h-10 rounded-lg" />
                        <span className="oa-skeleton h-10 rounded-lg" />
                      </div>
                      <span className="oa-skeleton block h-20 w-full rounded-lg" />
                    </div>
                  ) : versionsFailed ? (
                    <div role="alert" className="flex items-center justify-center gap-3 border-t border-[#EDF2F7] py-5 text-xs text-slate-600">
                      读取报价版本失败
                      <button type="button" onClick={() => setRetryVersions((v) => v + 1)} className="oa-btn-ghost h-8 text-xs">重新加载</button>
                    </div>
                  ) : versions.length === 0 ? (
                    <div className="border-t border-[#EDF2F7] py-6 text-center text-slate-400">
                      暂无已保存的报价版本
                    </div>
                  ) : diffResult ? (
                    <>
                      <div className="grid grid-cols-3 gap-2 border-y border-[#EDF2F7] py-2.5 tabular-nums">
                        <div>
                          <div className="text-[10.5px] text-slate-400">销售总额变化</div>
                          <div
                            className={`mt-0.5 text-sm font-bold ${
                              diffResult.salesDelta < 0
                                ? 'text-[#DC2626]'
                                : diffResult.salesDelta > 0
                                ? 'text-[#0F8A5F]'
                                : 'text-slate-600'
                            }`}
                          >
                            {fmtDelta(diffResult.salesDelta)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10.5px] text-slate-400">采购成本变化</div>
                          <div className="mt-0.5 text-sm font-bold text-slate-800">
                            {fmtDelta(diffResult.costDelta)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10.5px] text-slate-400">综合毛利率</div>
                          <div className="mt-0.5 text-sm font-bold">
                            <span className="text-slate-500">
                              {diffResult.base.grossMarginPct.toFixed(1)}%
                            </span>
                            <ArrowRight className="mx-1 inline h-3 w-3 text-slate-400" />
                            <span
                              className={
                                diffResult.marginDeltaPct < 0
                                  ? 'text-[#DC2626]'
                                  : diffResult.marginDeltaPct > 0
                                  ? 'text-[#0F8A5F]'
                                  : 'text-slate-800'
                              }
                            >
                              {diffResult.target.grossMarginPct.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          {diffCounts.added > 0 && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                              新增 {diffCounts.added}
                            </span>
                          )}
                          {diffCounts.removed > 0 && (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-[#DC2626] ring-1 ring-rose-200/80">
                              删减 {diffCounts.removed}
                            </span>
                          )}
                          {diffCounts.changed > 0 && (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-[#B45309] ring-1 ring-amber-200/80">
                              调价/量 {diffCounts.changed}
                            </span>
                          )}
                          {diffCounts.added + diffCounts.removed + diffCounts.changed === 0 && (
                            <span className="text-slate-400">
                              {baseVersionId === targetVersionId
                                ? '当前为同一版本，可切换基线查看差异'
                                : '两版本配置与价格完全一致'}
                            </span>
                          )}
                        </div>
                        {diffCounts.unchanged > 0 &&
                          diffCounts.added + diffCounts.removed + diffCounts.changed > 0 && (
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-500 hover:text-slate-800">
                              <input
                                type="checkbox"
                                checked={onlyChangedDiff}
                                onChange={(e) => setOnlyChangedDiff(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]"
                              />
                              仅看变更项
                            </label>
                          )}
                      </div>

                      <div className="overflow-x-auto">
                        <table className="oa-table min-w-[520px] w-full text-[11px]">
                          <thead>
                            <tr>
                              <th className="px-2 py-1.5">产品型号</th>
                              <th className="px-2 py-1.5 text-right">数量变化</th>
                              <th className="px-2 py-1.5 text-right">单价变化</th>
                              <th className="px-2 py-1.5 text-right">小计差额</th>
                              <th className="px-2 py-1.5 text-right">变更</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleDiffRows.map((r) => (
                              <tr
                                key={r.key}
                                className={`oa-row ${
                                  r.status === 'added'
                                    ? 'bg-emerald-50/40'
                                    : r.status === 'removed'
                                    ? 'bg-rose-50/40'
                                    : r.status === 'changed'
                                    ? 'bg-amber-50/35'
                                    : ''
                                }`}
                              >
                                <td className="px-2 py-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <VendorLogo brand={r.brand} size="xs" />
                                    <span className="font-medium text-slate-800">{r.productName}</span>
                                  </div>
                                  <div className="font-mono text-[10px] text-slate-400">{r.model}</div>
                                </td>
                                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                                  <span className="text-slate-400">{r.baseQty}</span>
                                  <ArrowRight className="mx-1 inline h-3 w-3 text-slate-300" />
                                  <strong className="text-slate-900">{r.targetQty}</strong>
                                </td>
                                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                                  <span className="text-slate-400">{fmtCurrency(r.baseUnitPrice)}</span>
                                  <ArrowRight className="mx-1 inline h-3 w-3 text-slate-300" />
                                  <strong className="text-slate-900">{fmtCurrency(r.targetUnitPrice)}</strong>
                                </td>
                                <td
                                  className={`whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums ${
                                    r.subtotalDelta < 0
                                      ? 'text-[#DC2626]'
                                      : r.subtotalDelta > 0
                                      ? 'text-[#0F8A5F]'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {fmtDelta(r.subtotalDelta)}
                                </td>
                                <td className="whitespace-nowrap px-2 py-1.5 text-right">
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                      r.status === 'added'
                                        ? 'bg-emerald-100 text-[#0F8A5F]'
                                        : r.status === 'removed'
                                        ? 'bg-rose-100 text-[#DC2626]'
                                        : r.status === 'changed'
                                        ? 'bg-amber-100 text-[#B45309]'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {r.status === 'added'
                                      ? '新增'
                                      : r.status === 'removed'
                                      ? '删减'
                                      : r.status === 'changed'
                                      ? '调价/量'
                                      : '未变'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : null}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
