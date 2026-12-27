import { API_MODE } from '@/services/http';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, Copy, FileSpreadsheet, GitCompareArrows, Plus, Search, Upload } from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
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

const fmtCurrency = (v: number) => `${v < 0 ? '-' : ''}¥${Math.abs(v).toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;
const fmtDelta = (v: number) => (Math.abs(v) < 0.01 ? '0' : `${v > 0 ? '+' : '-'}${fmtCurrency(Math.abs(v))}`);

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
  const [costs, setCosts] = useState<Record<string, string>>({});
  useEffect(() => setCosts({}), [projectId, currentItems]);
  const [versionLabel, setVersionLabel] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);
  const [baseVersionId, setBaseVersionId] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void listQuoteVersions(projectId, currentItems, controller.signal).then((list) => {
      if (controller.signal.aborted) return;
      setVersions(list);
      if (list.length >= 2) {
        setBaseVersionId(list[list.length - 2].id);
        setTargetVersionId(list[list.length - 1].id);
      } else if (list.length === 1) {
        setBaseVersionId(list[0].id);
        setTargetVersionId(list[0].id);
      }
    });
    return () => controller.abort();
  }, [projectId]);

  const openTab = (tab: ToolTab) => {
    setActiveTab(tab);
    setExpanded(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsing(true);
    try {
      const res = await parseVendorQuoteXlsx(projectId, file, brand);
      setParsedFileName(res.fileName);
      setPreviewItems(res.items);
      setSelectedIds(Object.fromEntries(res.items.map((it) => [it.id, true])));
      onNotify?.(`已识别 ${res.items.length} 条配置明细`, 'success');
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
      .sort((a, b) => (b.projectStatus === '签约' ? 1 : 0) - (a.projectStatus === '签约' ? 1 : 0) || (b.expectedAmount || 0) - (a.expectedAmount || 0))
      .slice(0, 6);
  }, [allProjects, projectId, cloneQuery]);

  const handleSaveSnapshot = async () => {
    if (savingVersion) return;
    if (currentItems.length === 0) {
      onNotify?.('当前项目暂无设备明细可保存快照', 'warning');
      return;
    }
    setSavingVersion(true);
    try {
      const created = await saveQuoteVersion(projectId, {
        versionLabel: versionLabel.trim() || undefined,
        items: currentItems.map(item => ({
          ...item,
          costPrice: costs[item.id] === undefined ? item.costPrice : costs[item.id] === '' ? undefined : Number(costs[item.id]),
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

  const selectedPreviewTotal = previewItems
    .filter((it) => selectedIds[it.id])
    .reduce((sum, it) => sum + it.qty * it.unitPrice, 0);

  const tabBtnClass = (tab: ToolTab) =>
    `inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition ${
      expanded && activeTab === tab
        ? 'bg-[#2356D8] text-white'
        : 'bg-white text-slate-700 ring-1 ring-[#DCE3EE] hover:text-[#2356D8]'
    }`;

  return (
    <div className="mt-3 overflow-hidden border-t border-[#EDF2F7] tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => openTab('import')} className={tabBtnClass('import')}>
            <FileSpreadsheet className="h-3 w-3" />原厂 .xlsx 导入
          </button>
          <button type="button" onClick={() => openTab('clone')} className={tabBtnClass('clone')}>
            <Copy className="h-3 w-3" />历史赢单克隆
          </button>
          <button type="button" onClick={() => openTab('diff')} className={`${tabBtnClass('diff')} tabular-nums`}>
            <GitCompareArrows className="h-3 w-3" />版本对比（{versions.length}）
          </button>
        </div>
        <button type="button" onClick={() => setExpanded((v) => !v)} className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#2356D8]">
          {expanded ? '收起工具' : '展开工具'}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-180 text-[#2356D8]' : ''}`} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[#E2E8F0] bg-white"
          >
            {activeTab === 'import' && (
              <div className="space-y-3 p-3.5 text-xs">
                <input ref={fileRef} type="file" accept={API_MODE === 'remote' ? '.xlsx' : '.xlsx,.csv,.tsv'} className="hidden" onChange={(e) => void handleFileChange(e)} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={disabled || parsing} onClick={() => fileRef.current?.click()} className="oa-btn-brand h-8 px-3 text-xs">
                      <Upload className="h-3.5 w-3.5" />{parsing ? '解析中...' : '选择报价单'}
                    </button>
                    {parsedFileName && <span className="font-mono text-[11px] text-slate-500">{parsedFileName}</span>}
                  </div>
                  {previewItems.length > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold tabular-nums text-slate-700">已选 {fmtCurrency(selectedPreviewTotal)}</span>
                      <button type="button" onClick={() => handleConfirmImport('append')} className="oa-btn-ghost h-7 px-2.5 text-[11px]"><Plus className="h-3 w-3" />追加导入</button>
                      <button type="button" onClick={() => handleConfirmImport('replace')} className="oa-btn-brand h-7 px-2.5 text-[11px]"><Check className="h-3 w-3" />覆盖导入</button>
                    </div>
                  )}
                </div>

                {previewItems.length > 0 && (
                  <div className="overflow-x-auto border-t border-[#EDF2F7] pt-2">
                    <table className="oa-table min-w-[540px] w-full text-[11.5px]">
                      <thead>
                        <tr>
                          <th className="w-8 px-2 py-1.5 text-center">选</th>
                          <th className="px-2 py-1.5">品牌 / 型号</th>
                          <th className="px-2 py-1.5 text-right">数量</th>
                          <th className="px-2 py-1.5 text-right">采购底价</th>
                          <th className="px-2 py-1.5 text-right">销售单价</th>
                          <th className="px-2 py-1.5 text-right">小计</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewItems.map((it) => (
                          <tr key={it.id} className="oa-row">
                            <td className="px-2 py-1.5 text-center">
                              <input type="checkbox" checked={Boolean(selectedIds[it.id])} onChange={(e) => setSelectedIds((prev) => ({ ...prev, [it.id]: e.target.checked }))} />
                            </td>
                            <td className="px-2 py-1.5">
                              <div className="flex items-center gap-1.5"><VendorLogo brand={it.brand} size="xs" showName /><span className="font-semibold text-slate-800">{it.productName}</span></div>
                              <div className="font-mono text-[10px] text-slate-400">{it.model}</div>
                            </td>
                            <td className="px-2 py-1.5 text-right">
                              <input type="number" min={1} value={it.qty} onChange={(e) => setPreviewItems((prev) => prev.map((r) => (r.id === it.id ? { ...r, qty: Math.max(1, Number(e.target.value) || 1) } : r)))} className="oa-input h-7 w-16 px-1.5 text-right text-[11px] tabular-nums" />
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums text-slate-500">{fmtCurrency(it.costPrice ?? 0)}</td>
                            <td className="px-2 py-1.5 text-right">
                              <input type="number" min={0} value={it.unitPrice} onChange={(e) => setPreviewItems((prev) => prev.map((r) => (r.id === it.id ? { ...r, unitPrice: Math.max(0, Number(e.target.value) || 0) } : r)))} className="oa-input h-7 w-24 px-1.5 text-right text-[11px] tabular-nums" />
                            </td>
                            <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">{fmtCurrency(it.qty * it.unitPrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'clone' && (
              <div className="space-y-2.5 p-3.5 text-xs">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input value={cloneQuery} onChange={(e) => setCloneQuery(e.target.value)} placeholder="搜项目名称、客户或品牌，一键克隆设备清单" className="oa-input h-8 pl-8 text-xs" />
                </div>
                {cloneCandidates.length === 0 ? (
                  <div className="py-5 text-center text-slate-400">暂无可克隆的带设备清单项目</div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                    {cloneCandidates.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <VendorLogo brand={p.brand} size="xs" />
                            <span className="truncate font-semibold text-slate-900">{p.name}</span>
                            {p.projectStatus === '签约' && <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">赢单</span>}
                          </div>
                          <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">{p.customerName} · {(p.items || []).length} 项设备 · ¥{(p.expectedAmount / 10000).toFixed(1)}万</div>
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onApplyBom((p.items || []).map((it, idx) => ({ ...it, id: `clone-${Date.now()}-${idx}` })), 'replace', p.name)}
                          className="oa-btn-ghost h-7 shrink-0 px-2.5 text-[11px] text-[#2356D8]"
                        >
                          <Copy className="h-3 w-3" />一键克隆
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'diff' && (
              <div className="space-y-3 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select aria-label="选择基线版本" value={baseVersionId} onChange={(e) => setBaseVersionId(e.target.value)} className="oa-input h-8 w-auto py-0 text-xs">
                      {versions.map((v) => <option key={v.id} value={v.id}>基线：V{v.versionNo} · {v.versionLabel}</option>)}
                    </select>
                    <span className="text-slate-400">对比</span>
                    <select aria-label="选择目标版本" value={targetVersionId} onChange={(e) => setTargetVersionId(e.target.value)} className="oa-input h-8 w-auto py-0 text-xs">
                      {versions.map((v) => <option key={v.id} value={v.id}>当前：V{v.versionNo} · {v.versionLabel}</option>)}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} placeholder={`V${versions.length + 1} 备注（选填）`} className="oa-input h-8 w-36 text-xs" />
                    <button type="button" disabled={disabled || savingVersion} onClick={() => void handleSaveSnapshot()} className="oa-btn-brand h-8 shrink-0 px-2.5 text-xs">
                      <Plus className="h-3 w-3" />{savingVersion ? '保存中...' : '存为新版本'}
                    </button>
                  </div>
                </div>

                {API_MODE === 'remote' && currentItems.length > 0 && (
                  <details className="border-t border-[#EDF2F7] pt-2 tabular-nums" open={currentItems.some(it => it.costPrice == null)}>
                    <summary className="cursor-pointer font-medium">采购单价</summary>
                    {currentItems.map(item => <label key={item.id} className="flex items-center justify-between gap-3 py-1">
                      <span className="truncate">{item.productName} · {item.model}</span>
                      <input type="number" min={0} step="0.01" placeholder="采购单价" className="oa-input h-8 w-32 text-right"
                        value={costs[item.id] ?? item.costPrice ?? ''}
                        onChange={e => setCosts(prev => ({ ...prev, [item.id]: e.target.value }))} />
                    </label>)}
                  </details>
                )}
                {diffResult && (
                  <>
                    <div className="grid grid-cols-3 gap-2 border-y border-[#EDF2F7] py-2 tabular-nums">
                      <div>
                        <div className="text-[10.5px] text-slate-400">销售总额变化</div>
                        <div className={`font-bold ${diffResult.salesDelta < 0 ? 'text-[#DC2626]' : diffResult.salesDelta > 0 ? 'text-[#0F8A5F]' : 'text-slate-700'}`}>{fmtDelta(diffResult.salesDelta)}</div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-slate-400">采购成本变化</div>
                        <div className="font-bold text-slate-800">{fmtDelta(diffResult.costDelta)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10.5px] text-slate-400">综合毛利率对比</div>
                        <div className="font-bold">
                          <span className="text-slate-500">{diffResult.base.grossMarginPct.toFixed(1)}%</span>
                          <ArrowRight className="mx-1 inline h-3 w-3 text-slate-400" />
                          <span className={diffResult.marginDeltaPct < 0 ? 'text-[#DC2626]' : diffResult.marginDeltaPct > 0 ? 'text-[#0F8A5F]' : 'text-slate-800'}>
                            {diffResult.target.grossMarginPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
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
                          {diffResult.rows.map((r) => (
                            <tr key={r.key} className={`oa-row ${r.status === 'added' ? 'bg-emerald-50/40' : r.status === 'removed' ? 'bg-rose-50/40' : r.status === 'changed' ? 'bg-amber-50/35' : ''}`}>
                              <td className="px-2 py-1.5">
                                <div className="flex items-center gap-1.5"><VendorLogo brand={r.brand} size="xs" /><span className="font-medium text-slate-800">{r.productName}</span></div>
                                <div className="font-mono text-[10px] text-slate-400">{r.model}</div>
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{r.baseQty}<ArrowRight className="mx-1 inline h-3 w-3 text-slate-400" /><strong>{r.targetQty}</strong></td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{fmtCurrency(r.baseUnitPrice)}<ArrowRight className="mx-1 inline h-3 w-3 text-slate-400" /><strong>{fmtCurrency(r.targetUnitPrice)}</strong></td>
                              <td className={`px-2 py-1.5 text-right font-semibold tabular-nums ${r.subtotalDelta < 0 ? 'text-[#DC2626]' : r.subtotalDelta > 0 ? 'text-[#0F8A5F]' : 'text-slate-400'}`}>{fmtDelta(r.subtotalDelta)}</td>
                              <td className="px-2 py-1.5 text-right">
                                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${r.status === 'added' ? 'bg-emerald-100 text-[#0F8A5F]' : r.status === 'removed' ? 'bg-rose-100 text-[#DC2626]' : r.status === 'changed' ? 'bg-amber-100 text-[#B45309]' : 'bg-slate-100 text-slate-500'}`}>
                                  {r.status === 'added' ? '新增' : r.status === 'removed' ? '删减' : r.status === 'changed' ? '调价/量' : '未变'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
