import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, CheckCircle2, ChevronDown, ChevronRight, Loader2, MinusCircle, Package, Plus } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DataTableCard, EmptyState, FilterPillGroup, ProgressBar } from '@/components/ui/StripeKit';
import {
  consumeServiceEntitlement,
  convertEntitlementToUpsell,
  createServiceEntitlement,
  listServiceEntitlements,
  type EntitlementItemType,
  type EntitlementStatus,
  type EntitlementUsageSourceType,
  type ServiceEntitlement,
} from '@/services/api/serviceTicket.api';
import { useOAStore } from '@/store/OAStoreContext';
import { getTodayStr } from '@/utils/date';

const ITEM_TYPE_META: Record<EntitlementItemType, { label: string; unit: string }> = {
  inspection_visits: { label: '现场巡检', unit: '次' },
  onsite_mandays: { label: '应急人天', unit: '人天' },
  support_hours: { label: '支持工时', unit: '小时' },
  endpoint_seats: { label: '终端席位', unit: '终端' },
};
const SOURCE_TYPE_LABEL: Record<EntitlementUsageSourceType, string> = { inspection: '巡检单', ticket_400: '400 工单', msp_ticket: 'MSP 工单', manual_adjust: '人工核销' };

interface ServiceEntitlementPanelProps {
  customerId?: string;
  customerName?: string;
  customers?: Array<{ id: string; name: string }>;
  keyword?: string;
  compact?: boolean;
  onUpsellCreated?: (payload: { leadId: string; leadNo: string; customerName: string; packageName: string }) => void;
  onCountChange?: (count: number) => void;
}

export const ServiceEntitlementPanel: React.FC<ServiceEntitlementPanelProps> = ({
  customerId,
  customerName,
  customers = [],
  keyword = '',
  compact = false,
  onUpsellCreated,
  onCountChange,
}) => {
  const { user, pushToast } = useOAStore();
  const [items, setItems] = useState<ServiceEntitlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | EntitlementStatus>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ customerId: customerId || '', customerName: customerName || '', contractNo: '', pkgName: '', type: 'inspection_visits' as EntitlementItemType, quota: '4', end: '2027-12-31' });
  const [savingCreate, setSavingCreate] = useState(false);
  const [consumeTarget, setConsumeTarget] = useState<ServiceEntitlement | null>(null);
  const [consumeForm, setConsumeForm] = useState({ source: 'ticket_400' as EntitlementUsageSourceType, bizId: '', qty: '1', remark: '' });
  const [savingConsume, setSavingConsume] = useState(false);

  const loadList = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await listServiceEntitlements({ customerId }, signal);
        if (!signal?.aborted) {
          setItems(res);
          onCountChange?.(res.length);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        pushToast(err instanceof Error ? err.message : '服务包账本加载失败', 'warning');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [customerId, onCountChange, pushToast]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!kw) return true;
      return (
        item.customerName.toLowerCase().includes(kw) ||
        item.packageName.toLowerCase().includes(kw) ||
        item.contractNo.toLowerCase().includes(kw)
      );
    });
  }, [items, statusFilter, keyword]);

  const counts = useMemo(() => ({
    all: items.length,
    active: items.filter((i) => i.status === 'active').length,
    low: items.filter((i) => i.status === 'low_balance').length,
    exhausted: items.filter((i) => i.status === 'exhausted').length,
  }), [items]);

  const handleCreate = async () => {
    const resolvedName = customerName || createForm.customerName;
    const resolvedId = customerId || createForm.customerId || customers.find((c) => c.name === resolvedName)?.id;
    if (!resolvedId) {
      pushToast('请从客户档案中选择客户', 'warning');
      return;
    }
    setSavingCreate(true);
    try {
      await createServiceEntitlement({ customerId: resolvedId, customerName: resolvedName, contractNo: createForm.contractNo, packageName: createForm.pkgName, itemType: createForm.type, unitLabel: ITEM_TYPE_META[createForm.type].unit, totalQuota: Number(createForm.quota), serviceStart: getTodayStr(), serviceEnd: createForm.end });
      pushToast('服务包权益账本已创建', 'success');
      setCreateOpen(false);
      setCreateForm((prev) => ({ ...prev, pkgName: '', contractNo: '' }));
      await loadList();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '创建服务包失败', 'warning');
    } finally {
      setSavingCreate(false);
    }
  };

  const handleConsume = async () => {
    if (!consumeTarget) return;
    setSavingConsume(true);
    try {
      await consumeServiceEntitlement(consumeTarget.id, { sourceType: consumeForm.source, sourceBizId: consumeForm.bizId, deductQty: Number(consumeForm.qty), remark: consumeForm.remark, operatorName: user?.name });
      pushToast('已核销服务包额度', 'success');
      setConsumeTarget(null);
      setConsumeForm((prev) => ({ ...prev, bizId: '', remark: '' }));
      await loadList();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '扣减额度失败', 'warning');
    } finally {
      setSavingConsume(false);
    }
  };

  const handleConvertUpsell = async (item: ServiceEntitlement) => {
    if (convertingId || item.upsellLeadId) return;
    setConvertingId(item.id);
    try {
      const res = await convertEntitlementToUpsell(item.id);
      pushToast(`已生成增购线索 ${res.leadNo}`, 'success');
      onUpsellCreated?.({ leadId: res.leadId, leadNo: res.leadNo, customerName: item.customerName, packageName: item.packageName });
      await loadList();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '转增购线索失败', 'warning');
    } finally {
      setConvertingId(null);
    }
  };

  return (
    <>
      <DataTableCard>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-4">
          <div className="min-w-0 max-w-full overflow-x-auto">
            <FilterPillGroup
              layoutId={customerId ? `ent-pills-${customerId}` : 'ent-pills-global'}
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as 'all' | EntitlementStatus)}
              options={[
                { value: 'all', label: '全部', count: counts.all },
                { value: 'low_balance', label: '余量偏低', count: counts.low },
                { value: 'exhausted', label: '已耗尽', count: counts.exhausted },
                { value: 'active', label: '正常', count: counts.active },
              ]}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setCreateForm((prev) => ({ ...prev, customerId: customerId || customers[0]?.id || '', customerName: customerName || customers[0]?.name || '' }));
              setCreateOpen(true);
            }}
            className="oa-btn-brand h-8 shrink-0 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />新建服务包
          </button>
        </div>

        {loading && items.length === 0 ? (
          <div className="divide-y divide-[#EDF2F7] px-4" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3.5">
                <div className="flex-1 space-y-1.5">
                  <span className="oa-skeleton block h-4 w-56 rounded" />
                  <span className="oa-skeleton block h-3 w-40 rounded" />
                </div>
                <span className="oa-skeleton block h-6 w-36 rounded-lg" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5 text-[#2356D8]" />}
            title={keyword || statusFilter !== 'all' ? '未找到匹配的服务包权益' : '暂无服务包权益账本'}
            action={statusFilter !== 'all' && (
              <button type="button" onClick={() => setStatusFilter('all')} className="oa-btn-ghost min-h-9 text-xs">清除状态筛选</button>
            )}
          />
        ) : (
          <div className="divide-y divide-[#EDF2F7]">
            {filtered.map((item) => {
              const expanded = expandedId === item.id;
              const usedPct = item.totalQuota > 0 ? Math.min(100, Math.round((item.usedQuota / item.totalQuota) * 100)) : 0;
              const remain = Math.max(0, Number((item.totalQuota - item.usedQuota).toFixed(2)));
              const needUpsell = item.status === 'low_balance' || item.status === 'exhausted';
              const tone = item.status === 'exhausted' ? 'rose' : item.status === 'low_balance' ? 'amber' : 'brand';
              return (
                <div key={item.id} className="bg-white transition-colors hover:bg-[#FAFBFD]">
                  <div className="flex flex-col gap-3 px-3.5 py-3 text-xs sm:px-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => setExpandedId(expanded ? null : item.id)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-expanded={expanded} aria-label={`${expanded ? '收起' : '展开'}${item.packageName}核销明细`}>
                          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                        {!compact && <span className="font-semibold text-slate-900">{item.customerName}</span>}
                        <span className="break-words font-medium text-slate-700">{item.packageName}</span>
                        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">{ITEM_TYPE_META[item.itemType]?.label || item.itemType}</span>
                        <StatusBadge
                          value={
                            item.status === 'low_balance'
                              ? '余量偏低'
                              : item.status === 'exhausted'
                              ? '已耗尽'
                              : item.status === 'expired'
                              ? '已过保'
                              : '生效中'
                          }
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 pl-7 text-[11px] tabular-nums text-slate-500">
                        <span>合同 {item.contractNo || '—'}</span>
                        <span>到期 {item.serviceEnd || '—'}</span>
                        <span>核销 {item.usages.length} 笔</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pl-7 lg:shrink-0 lg:justify-end lg:pl-0">
                      <div className="w-40 sm:w-44">
                        <div className="mb-1 flex flex-wrap items-baseline gap-1 justify-between text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-800">已用 {item.usedQuota}/{item.totalQuota} {item.unitLabel}</span>
                          <span className={needUpsell ? 'font-semibold text-[#D97706]' : 'text-slate-400'}>余 {remain}</span>
                        </div>
                        <ProgressBar value={usedPct} showLabel={false} widthClass="w-36 sm:w-44" tone={tone} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={remain <= 0 || item.status === 'exhausted'}
                          title={remain <= 0 ? '当前服务包额度已耗尽' : undefined}
                          onClick={() => { setConsumeTarget(item); setConsumeForm({ source: 'ticket_400', bizId: '', qty: '1', remark: '' }); }}
                          className="oa-btn-ghost h-7 px-2 text-[11px]"
                        >
                          <MinusCircle className="h-3.5 w-3.5 text-slate-500" />扣减
                        </button>
                        {item.upsellLeadId ? (
                          <span className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-50 px-2.5 text-[11px] font-semibold tabular-nums text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />已转 {item.upsellLeadNo || '增购线索'}
                          </span>
                        ) : needUpsell ? (
                          <button type="button" disabled={convertingId === item.id} onClick={() => void handleConvertUpsell(item)} className="oa-btn-brand h-7 rounded-full px-3 text-[11px]">
                            {convertingId === item.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUpRight className="h-3 w-3" />}转增购线索
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden border-t border-[#EDF2F7] bg-[#F8FAFC]"
                      >
                        <div className="px-4 py-2.5 sm:pl-11 text-[11px]">
                          {item.usages.length === 0 ? (
                            <div className="text-slate-400">暂无工单或巡检核销记录</div>
                          ) : (
                            <div className="divide-y divide-[#E2E8F0]/70">
                              {item.usages.map((u) => (
                                <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200">{SOURCE_TYPE_LABEL[u.sourceType] || u.sourceType}</span>
                                    <span className="break-all font-mono font-semibold text-[#1D46B8]">{u.sourceBizId}</span>
                                    <span className="break-all text-slate-600">{u.remark}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 tabular-nums text-slate-500">
                                    <strong className="text-slate-800">-{u.deductQty} {item.unitLabel}</strong>
                                    <span>{u.operatorName}</span>
                                    <span className="text-slate-400">{u.createdAt?.slice(0, 16).replace("T", " ")}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </DataTableCard>

      <Modal
        open={createOpen}
        onClose={() => { if (!savingCreate) setCreateOpen(false); }}
        title="新建客户服务包"
        icon={<Package className="h-4 w-4" />}
        footer={
          <div className="flex justify-end gap-2">
            <button disabled={savingCreate} type="button" onClick={() => setCreateOpen(false)} className="oa-btn-ghost h-8 px-3 text-xs">取消</button>
            <button type="button" disabled={savingCreate} onClick={() => void handleCreate()} className="oa-btn-brand h-8 px-4 text-xs">{savingCreate ? '保存中...' : '确认创建'}</button>
          </div>
        }
      >
        <fieldset disabled={savingCreate} className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          {!customerName && (
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-slate-600">归属客户</label>
              {customers.length > 0 ? (
                <select aria-label="归属客户" value={createForm.customerName} onChange={(e) => { const name = e.target.value; setCreateForm({ ...createForm, customerName: name, customerId: customers.find((c) => c.name === name)?.id || '' }); }} className="oa-input h-8 text-xs">
                  {customers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              ) : (
                <input aria-label="归属客户" value={createForm.customerName} onChange={(e) => setCreateForm({ ...createForm, customerName: e.target.value })} placeholder="输入客户名称" className="oa-input h-8 text-xs" />
              )}
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">服务包名称</label>
            <input aria-label="服务包名称" value={createForm.pkgName} onChange={(e) => setCreateForm({ ...createForm, pkgName: e.target.value })} placeholder="如：2026 年度核心网安全托管包" className="oa-input h-8 text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">权益类别</label>
            <select aria-label="权益类别" value={createForm.type} onChange={(e) => setCreateForm({ ...createForm, type: e.target.value as EntitlementItemType })} className="oa-input h-8 text-xs">
              {Object.entries(ITEM_TYPE_META).map(([k, m]) => <option key={k} value={k}>{m.label}（{m.unit}）</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">总额度（{ITEM_TYPE_META[createForm.type].unit}）</label>
            <input aria-label="总额度" type="number" min={1} value={createForm.quota} onChange={(e) => setCreateForm({ ...createForm, quota: e.target.value })} className="oa-input h-8 text-xs tabular-nums" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">关联合同号</label>
            <input aria-label="关联合同号" value={createForm.contractNo} onChange={(e) => setCreateForm({ ...createForm, contractNo: e.target.value })} placeholder="选填，如 XSHT-2026-0188" className="oa-input h-8 font-mono text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">服务到期日</label>
            <input aria-label="服务到期日" type="date" value={createForm.end} onChange={(e) => setCreateForm({ ...createForm, end: e.target.value })} className="oa-input h-8 text-xs tabular-nums" />
          </div>
        </fieldset>
      </Modal>

      <Modal
        open={Boolean(consumeTarget)}
        onClose={() => { if (!savingConsume) setConsumeTarget(null); }}
        title="核销服务包额度"
        subtitle={consumeTarget ? `${consumeTarget.customerName} · ${consumeTarget.packageName}` : undefined}
        icon={<MinusCircle className="h-4 w-4" />}
        footer={
          <div className="flex justify-end gap-2">
            <button disabled={savingConsume} type="button" onClick={() => setConsumeTarget(null)} className="oa-btn-ghost h-8 px-3 text-xs">取消</button>
            <button type="button" disabled={savingConsume} onClick={() => void handleConsume()} className="oa-btn-brand h-8 px-4 text-xs">{savingConsume ? '提交中...' : '确认扣减'}</button>
          </div>
        }
      >
        <fieldset disabled={savingConsume} className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          {consumeTarget && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2 text-xs tabular-nums sm:col-span-2">
              <span>总额度 {consumeTarget.totalQuota} {consumeTarget.unitLabel}</span>
              <span>已用 {consumeTarget.usedQuota} {consumeTarget.unitLabel}</span>
            </div>
          )}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">核销来源</label>
            <select aria-label="核销来源" value={consumeForm.source} onChange={(e) => setConsumeForm({ ...consumeForm, source: e.target.value as EntitlementUsageSourceType })} className="oa-input h-8 text-xs">
              {Object.entries(SOURCE_TYPE_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">扣减数量（{consumeTarget?.unitLabel || '次'}）</label>
            <input aria-label="扣减数量" type="number" step="0.5" min={0.5} value={consumeForm.qty} onChange={(e) => setConsumeForm({ ...consumeForm, qty: e.target.value })} className="oa-input h-8 text-xs tabular-nums" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">关联单号</label>
            <input aria-label="关联单号" value={consumeForm.bizId} onChange={(e) => setConsumeForm({ ...consumeForm, bizId: e.target.value })} placeholder="如 GD400-202612-301 或 XJ-202612-012" className="oa-input h-8 font-mono text-xs" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">核销说明</label>
            <input aria-label="核销说明" value={consumeForm.remark} onChange={(e) => setConsumeForm({ ...consumeForm, remark: e.target.value })} placeholder="简述本次服务内容" className="oa-input h-8 text-xs" />
          </div>
        </fieldset>
      </Modal>
    </>
  );
};
