import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Award, Building2, Flame, Lock, Plus, Settings2, Ticket } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { EmptyState, ProgressBar, SegmentedTabs } from '@/components/ui/StripeKit';
import {
  VENDOR_CODE_MAP,
  createVendorRebateVoucher,
  formatWanAmount,
  getRebateProgressPct,
  getSupplierCreditWaterline,
  getVendorRebateOverview,
  isRebateSprintBrand,
  listVendorRebateVouchers,
  resolveVendorCode,
  saveVendorRebatePolicy,
  type SupplierCreditWaterline,
  type VendorRebateOverviewItem,
  type VendorRebateVoucher,
} from '@/services/api/vendorRebate.api';
import { useOAStore } from '@/store/OAStoreContext';

export type RebateDrawerTab = 'rebates' | 'vouchers' | 'credit';

interface VendorRebateAndCreditDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTab?: RebateDrawerTab;
  initialBrand?: string;
  canUnmaskAmount?: boolean;
  onDataChanged?: () => void;
}

const BRAND_CHOICES = Object.keys(VENDOR_CODE_MAP);
const VOUCHER_STATUS_LABEL: Record<VendorRebateVoucher['status'], string> = {
  available: '生效中',
  exhausted: '已用完',
  expired: '已到期',
};

export const VendorRebateAndCreditDrawer: React.FC<VendorRebateAndCreditDrawerProps> = ({
  open,
  onClose,
  initialTab = 'rebates',
  initialBrand,
  canUnmaskAmount = true,
  onDataChanged,
}) => {
  const { pushToast, isFeatureEnabled } = useOAStore();
  const purchaseEnabled = isFeatureEnabled('commerce.purchase');
  const [tab, setTab] = useState<RebateDrawerTab>(initialTab);
  const [period, setPeriod] = useState<'2026-Annual' | '2026-Q4'>('2026-Annual');
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<VendorRebateOverviewItem[]>([]);
  const [vouchers, setVouchers] = useState<VendorRebateVoucher[]>([]);
  const [waterlines, setWaterlines] = useState<SupplierCreditWaterline[]>([]);

  const [editingBrand, setEditingBrand] = useState<string | null>(null);
  const [tierForm, setTierForm] = useState({ t1Wan: '500', t1Pct: '5', t2Wan: '800', t2Pct: '8', bonus: '1' });
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [voucherFormOpen, setVoucherFormOpen] = useState(false);
  const [vForm, setVForm] = useState({ brand: initialBrand || '深信服', no: '', period: '2026-Q4', amount: '', expire: '2027-06-30', remark: '' });
  const [submittingVoucher, setSubmittingVoucher] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    if (initialBrand && BRAND_CHOICES.includes(initialBrand)) {
      setVForm((prev) => ({ ...prev, brand: initialBrand }));
    }
  }, [open, initialTab, initialBrand]);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const [ov, vs, wl] = await Promise.all([
          getVendorRebateOverview(period, { masked: !canUnmaskAmount, signal }),
          canUnmaskAmount && purchaseEnabled ? listVendorRebateVouchers({}, signal) : Promise.resolve([]),
          purchaseEnabled ? getSupplierCreditWaterline(signal) : Promise.resolve([]),
        ]);
        if (signal?.aborted) return;
        setOverview(ov);
        setVouchers(vs);
        setWaterlines(wl);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        pushToast(err instanceof Error ? err.message : '返点与授信数据加载失败', 'warning');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [period, canUnmaskAmount, purchaseEnabled, pushToast]
  );

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [open, loadAll]);

  const sortedOverview = useMemo(
    () =>
      [...overview].sort((a, b) => {
        const diff = (isRebateSprintBrand(b) ? 1 : 0) - (isRebateSprintBrand(a) ? 1 : 0);
        return diff !== 0 ? diff : getRebateProgressPct(b) - getRebateProgressPct(a);
      }),
    [overview]
  );

  const summary = useMemo(() => {
    const sprintCount = overview.filter(isRebateSprintBrand).length;
    const estTotal = overview.reduce((s, i) => s + i.estimatedRebateAmount, 0);
    const availVoucher = vouchers.filter((v) => v.status === 'available').reduce((s, v) => s + v.remainingAmount, 0);
    const expiringCredit = waterlines.reduce((s, w) => s + w.expiringIn7DaysAmount, 0);
    return { sprintCount, estTotal, availVoucher, expiringCredit, isMasked: !canUnmaskAmount || overview.some((i) => i.masked) };
  }, [overview, vouchers, waterlines, canUnmaskAmount]);

  const openPolicyEditor = (item: VendorRebateOverviewItem) => {
    setEditingBrand(item.brand);
    const [t1, t2] = item.tiers || [];
    setTierForm({ t1Wan: t1 ? String(t1.thresholdYuan / 10000) : '300', t1Pct: t1 ? String(t1.rebatePct) : '5', t2Wan: t2 ? String(t2.thresholdYuan / 10000) : t1 ? '' : '600', t2Pct: t2 ? String(t2.rebatePct) : '8', bonus: String(item.strategicBonusPct ?? 0) });
  };

  const handleSavePolicy = async () => {
    if (!editingBrand) return;
    setSavingPolicy(true);
    try {
      const tiers = [
        { thresholdYuan: Number(tierForm.t1Wan) * 10000, rebatePct: Number(tierForm.t1Pct) },
        { thresholdYuan: Number(tierForm.t2Wan) * 10000, rebatePct: Number(tierForm.t2Pct) },
      ].filter((t) => t.thresholdYuan > 0 && t.rebatePct >= 0);
      await saveVendorRebatePolicy({
        vendorCode: overview.find((i) => i.brand === editingBrand)?.vendorCode || resolveVendorCode(editingBrand),
        brand: editingBrand,
        periodLabel: period,
        tiers: [...tiers, ...(overview.find((i) => i.brand === editingBrand)?.tiers?.slice(2) || [])],
        strategicBonusPct: Number(tierForm.bonus) || 0,
      });
      pushToast(`已保存 ${editingBrand} 返点阶梯`, 'success');
      setEditingBrand(null);
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存返点阶梯失败', 'warning');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleCreateVoucher = async () => {
    setSubmittingVoucher(true);
    try {
      await createVendorRebateVoucher({
        vendorCode: overview.find((i) => i.brand === vForm.brand)?.vendorCode || resolveVendorCode(vForm.brand),
        vendorName: vForm.brand,
        voucherNo: vForm.no,
        periodLabel: vForm.period,
        grantedAmount: Number(vForm.amount),
        expireDate: vForm.expire,
        remark: vForm.remark,
      });
      pushToast(`已登记 ${vForm.brand} 返点单 ${vForm.no.trim()}`, 'success');
      setVForm((prev) => ({ ...prev, no: '', amount: '', remark: '' }));
      setVoucherFormOpen(false);
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '登记返点单失败', 'warning');
    } finally {
      setSubmittingVoucher(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="原厂返点与总代授信"
      tone="brand"
      widthClass="max-w-4xl"
      bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
    >
      <div className="space-y-4 text-xs">
        <SegmentedTabs
          layoutId="rebate-drawer-tabs"
          value={tab}
          onChange={(v) => setTab(v as RebateDrawerTab)}
          options={[
            { value: 'rebates', label: '阶梯返点', count: summary.sprintCount || undefined },
            { value: 'vouchers', label: '返点券', count: vouchers.filter((v) => v.status === 'available').length },
            { value: 'credit', label: '总代授信', count: waterlines.length },
          ]}
        />
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#EDF2F7] sm:grid-cols-4">
          {[
            { label: '冲刺升档品牌', value: `${summary.sprintCount} 家`, cls: 'text-[#D97706]' },
            { label: '当期预计返点', value: summary.isMasked ? '权限脱敏' : `¥${formatWanAmount(summary.estTotal)}万`, cls: 'text-[#2356D8]' },
            { label: '可用返点券余额', value: !canUnmaskAmount ? '权限脱敏' : `¥${formatWanAmount(summary.availVoucher)}万`, cls: 'text-[#0F8A5F]' },
            { label: '7 天临期应付', value: !canUnmaskAmount ? '权限脱敏' : `¥${formatWanAmount(summary.expiringCredit)}万`, cls: summary.expiringCredit > 0 ? 'text-[#DC2626]' : 'text-slate-700' },
          ].map((k) => (
            <div key={k.label} className="bg-white px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">{k.label}</div>
              <div className={`mt-1 text-base font-bold tabular-nums ${k.cls}`}>{k.value}</div>
            </div>
          ))}
        </div>

        {loading && overview.length === 0 && (
          <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4" aria-busy="true">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className="oa-skeleton block h-14 w-full rounded-lg" />
            ))}
          </div>
        )}

        {tab === 'rebates' && (!loading || overview.length > 0) && (
          <DrawerSection
            title="阶梯返点冲刺清单"
            icon={<Award className="h-3.5 w-3.5" />}
            extra={
              <div className="flex items-center gap-1">
                {(['2026-Annual', '2026-Q4'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={period === p}
                    onClick={() => setPeriod(p)}
                    className={`rounded-md min-h-8 px-2 py-1 text-[11px] font-medium transition ${
                      period === p ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]' : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    {p === '2026-Annual' ? '2026 全年' : '2026 Q4'}
                  </button>
                ))}
              </div>
            }
          >
            <AnimatePresence initial={false}>
              {editingBrand && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mb-3 rounded-xl border border-[#C7D8FE] bg-[#F8FAFF] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                        <VendorLogo brand={editingBrand} size="xs" variant="pill" />
                        <span>返点阶梯配置（{period === '2026-Annual' ? '2026 全年' : '2026 Q4'}）</span>
                      </span>
                      <button type="button" onClick={() => setEditingBrand(null)} className="min-h-8 px-2 text-xs font-medium text-slate-600 hover:text-slate-700">收起</button>
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">一档门槛 (万)</label>
                        <input aria-label="一档门槛（万）" value={tierForm.t1Wan} onChange={(e) => setTierForm({ ...tierForm, t1Wan: e.target.value })} type="number" min={1} placeholder="500" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">一档比例 (%)</label>
                        <input aria-label="一档返点比例（%）" value={tierForm.t1Pct} onChange={(e) => setTierForm({ ...tierForm, t1Pct: e.target.value })} type="number" step="0.5" min={0} placeholder="5" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">二档门槛 (万)</label>
                        <input aria-label="二档门槛（万）" value={tierForm.t2Wan} onChange={(e) => setTierForm({ ...tierForm, t2Wan: e.target.value })} type="number" min={1} placeholder="800" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">二档比例 (%)</label>
                        <input aria-label="二档返点比例（%）" value={tierForm.t2Pct} onChange={(e) => setTierForm({ ...tierForm, t2Pct: e.target.value })} type="number" step="0.5" min={0} placeholder="8" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">战略加点 (%)</label>
                        <input aria-label="战略加点（%）" value={tierForm.bonus} onChange={(e) => setTierForm({ ...tierForm, bonus: e.target.value })} type="number" step="0.5" min={0} placeholder="1" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                    </div>
                    <div className="mt-2.5 flex justify-end gap-2">
                      <button type="button" onClick={() => setEditingBrand(null)} className="oa-btn-ghost min-h-9 px-2.5 text-xs">取消</button>
                      <button type="button" disabled={savingPolicy} onClick={() => void handleSavePolicy()} className="oa-btn-brand min-h-9 px-3 text-xs">
                        {savingPolicy ? '保存中...' : '保存阶梯策略'}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="divide-y divide-[#EDF2F7]">
              {!sortedOverview.length && <EmptyState title="本期暂无阶梯返点" />}
              {sortedOverview.map((item) => {
                const sprint = isRebateSprintBrand(item);
                const pct = getRebateProgressPct(item);
                const hideMoney = item.masked || !canUnmaskAmount;
                return (
                  <div key={item.vendorCode} className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between ${sprint ? '-mx-3 rounded-lg bg-amber-50/40 px-3' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <VendorLogo brand={item.brand} size="sm" variant="pill" />
                        {!hideMoney && <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#2356D8]">当前 {item.currentTierPct}%</span>}
                        {item.nextTierPct > item.currentTierPct && <span className="text-[11px] tabular-nums text-slate-500">下一档 {item.nextTierPct}%</span>}
                        {sprint && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/90 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309]">
                            <Flame className="h-3 w-3" />冲刺升档
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2.5">
                        <ProgressBar value={pct} showLabel={false} widthClass="w-28 sm:w-40" tone={sprint ? 'amber' : 'brand'} />
                        <span className="text-[11px] font-semibold tabular-nums text-slate-600">{pct}%</span>
                        {!hideMoney && item.nextTierGapAmount > 0 && (
                          <span className="truncate text-[11px] tabular-nums text-slate-600">
                            再签 <strong className="text-[#D97706]">¥{formatWanAmount(item.nextTierGapAmount)}万</strong> 可多拿{' '}
                            <strong className="text-[#0F8A5F]">¥{formatWanAmount(item.nextTierExtraGain)}万</strong>
                          </span>
                        )}
                        {hideMoney && <span className="inline-flex items-center gap-1 text-[11px] text-slate-400"><Lock className="h-3 w-3" />金额已隐藏</span>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      {!hideMoney && (
                        <div className="text-right tabular-nums">
                          <div className="text-[11px] text-slate-400">签约 ¥{formatWanAmount(item.signedAmount)}万</div>
                          <div className="font-bold text-[#2356D8]">预计返 ¥{formatWanAmount(item.estimatedRebateAmount)}万</div>
                        </div>
                      )}
                      {canUnmaskAmount && (
                        <button type="button" onClick={() => openPolicyEditor(item)} className="oa-btn-ghost min-h-8 min-w-8 px-2 text-[11px]" aria-label={`配置${item.brand}返点阶梯`} title="配置阶梯">
                          <Settings2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </DrawerSection>
        )}

        {tab === 'vouchers' && (
          <DrawerSection
            title="已兑现返点券台账"
            icon={<Ticket className="h-3.5 w-3.5" />}
            tone="emerald"
            extra={
              canUnmaskAmount ? (
                <button type="button" aria-expanded={voucherFormOpen} onClick={() => setVoucherFormOpen((v) => !v)} className="oa-btn-brand min-h-8 px-2.5 text-[11px]">
                  <Plus className={`h-3.5 w-3.5 transition-transform ${voucherFormOpen ? 'rotate-45' : ''}`} />{voucherFormOpen ? '收起登记' : '登记返点单'}
                </button>
              ) : null
            }
          >
            <AnimatePresence initial={false}>
              {voucherFormOpen && canUnmaskAmount && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mb-3 rounded-xl border border-[#C7D8FE] bg-[#F8FAFF] p-3.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">原厂品牌</label>
                        <select aria-label="选择原厂品牌" value={vForm.brand} onChange={(e) => setVForm({ ...vForm, brand: e.target.value })} className="oa-input h-8 text-xs">
                          {BRAND_CHOICES.map((b) => <option key={b} value={b}>{b}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">原厂返点单号</label>
                        <input aria-label="原厂返点单号" value={vForm.no} onChange={(e) => setVForm({ ...vForm, no: e.target.value })} placeholder="原厂返点单号" className="oa-input h-8 font-mono text-xs" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">核发金额（元）</label>
                        <input aria-label="返点金额（元）" value={vForm.amount} onChange={(e) => setVForm({ ...vForm, amount: e.target.value })} type="number" min={1} placeholder="核发金额（元）" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">归属周期</label>
                        <input aria-label="返点周期" value={vForm.period} onChange={(e) => setVForm({ ...vForm, period: e.target.value })} placeholder="如 2026-Q4" className="oa-input h-8 text-xs" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">有效期至</label>
                        <input aria-label="返点券到期日" value={vForm.expire} onChange={(e) => setVForm({ ...vForm, expire: e.target.value })} type="date" className="oa-input h-8 text-xs tabular-nums" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-medium text-slate-500">备注说明</label>
                        <input aria-label="备注" value={vForm.remark} onChange={(e) => setVForm({ ...vForm, remark: e.target.value })} placeholder="选填" className="oa-input h-8 text-xs" />
                      </div>
                    </div>
                    <div className="mt-2.5 flex justify-end gap-2">
                      <button type="button" onClick={() => setVoucherFormOpen(false)} className="oa-btn-ghost min-h-9 px-2.5 text-xs">取消</button>
                      <button type="button" disabled={submittingVoucher} onClick={() => void handleCreateVoucher()} className="oa-btn-brand min-h-9 px-3 text-xs">
                        {submittingVoucher ? '提交中...' : '确认入池'}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="divide-y divide-[#EDF2F7]">
              {vouchers.length === 0 ? (
                <EmptyState icon={<Ticket className="h-5 w-5 text-[#0F8A5F]" />} title="暂无已登记的原厂返点券" />
              ) : (
                vouchers.map((v) => (
                  <div key={v.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <VendorLogo brand={v.vendorName} size="xs" variant="pill" />
                        <span className="font-mono font-semibold text-slate-900">{v.voucherNo}</span>
                        <StatusBadge value={VOUCHER_STATUS_LABEL[v.status]} />
                        <span className="text-[11px] tabular-nums text-slate-400">{v.periodLabel}</span>
                      </div>
                      <div className="mt-1 truncate text-[11px] text-slate-500">{v.remark || '原厂渠道返点确认单'} · 有效期至 {v.expireDate || '长期'}</div>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-3 tabular-nums">
                      {canUnmaskAmount ? (
                        <>
                          <span className="text-[11px] text-slate-400">总额 ¥{v.grantedAmount.toLocaleString('zh-CN')}</span>
                          <span className={`text-sm font-bold ${v.remainingAmount > 0 ? 'text-[#0F8A5F]' : 'text-slate-400'}`}>余 ¥{v.remainingAmount.toLocaleString('zh-CN')}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">金额已隐藏</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </DrawerSection>
        )}

        {tab === 'credit' && (
          <DrawerSection title="核心总代授信额度与账期水位" icon={<Building2 className="h-3.5 w-3.5" />} tone="cyan">
            <div className="divide-y divide-[#EDF2F7]">
              {waterlines.length === 0 ? (
                <div className="py-8 text-center text-slate-400">暂无总代授信配置</div>
              ) : (
                waterlines.map((w) => {
                  const showCredit = canUnmaskAmount && !w.masked;
                  const highRisk = showCredit && w.utilizationPct >= 80;
                  return (
                    <div key={w.supplierId} className="py-3 first:pt-1 last:pb-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{w.supplierName}</span>
                          <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600">免息 {w.interestFreeDays} 天</span>
                          {w.expiringIn7DaysAmount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                              <AlertTriangle className="h-3 w-3" />7天临期 {showCredit ? `¥${formatWanAmount(w.expiringIn7DaysAmount)}万` : '待付'}
                            </span>
                          )}
                        </div>
                        <span className={`text-xs font-bold tabular-nums ${highRisk ? 'text-[#DC2626]' : 'text-[#2356D8]'}`}>占用 {showCredit ? String(w.utilizationPct) + '%' : '—'}</span>
                      </div>
                      <div className="mt-2 h-[6.5px] w-full overflow-hidden rounded-full bg-[#E8EEF6]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${highRisk ? 'bg-[#DC2626]' : w.utilizationPct >= 65 ? 'bg-[#D97706]' : 'bg-[#2356D8]'}`}
                          style={{ width: `${Math.min(100, Math.max(0, Math.round(w.utilizationPct)))}%` }}
                        />
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] tabular-nums sm:grid-cols-4">
                        <div><span className="text-slate-400">总授信：</span><strong className="text-slate-800">{showCredit ? `¥${formatWanAmount(w.creditLimit)}万` : '—'}</strong></div>
                        <div><span className="text-slate-400">已占用：</span><strong className="text-slate-800">{showCredit ? `¥${formatWanAmount(w.occupiedUnpaidAmount)}万` : '—'}</strong></div>
                        <div><span className="text-slate-400">可用：</span><strong className="text-[#0F8A5F]">{showCredit ? `¥${formatWanAmount(w.availableCredit)}万` : '—'}</strong></div>
                        <div><span className="text-slate-400">7天临期：</span><strong className={w.expiringIn7DaysAmount > 0 ? 'text-[#DC2626]' : 'text-slate-500'}>{showCredit ? `¥${formatWanAmount(w.expiringIn7DaysAmount)}万` : '—'}</strong></div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </DrawerSection>
        )}
      </div>
    </Drawer>
  );
};
