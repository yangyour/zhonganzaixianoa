import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, Banknote, CheckCircle2, ChevronDown, FileText,
  KeyRound, PackageCheck, Send, Wrench,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { SnBarcodeScannerInput } from '@/components/commerce/SnBarcodeScannerInput';
import {
  computeWarrantyEndDate, createOutboundWithSn, formatContractDate, generateIdempotencyKey,
} from '@/services/api/commerce.api';
import {
  deliverSoftwareLicense, directShipContract, FULFILLMENT_MODE_META, saveContractProfile,
  type FulfillmentMode, type ValidateOutboundSnsResult,
} from '@/services/api/commerceUpgrade.api';
import { API_MODE } from '@/services/http';
import type { ContractExecRecord, CustomerAssetItem, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const WARRANTY_YEARS = [1, 2, 3, 5] as const;
const BRAND_OPTIONS = ['深信服', '华为', 'IP-guard', '长亭', '安恒', '天融信', '阿里云', '腾讯云', '华三', '文亭'] as const;
const ALL_MODES: FulfillmentMode[] = ['warehouse', 'direct_ship', 'software_license', 'pure_service'];

interface ContractFulfillmentModePanelProps {
  contract: HubRow;
  mode: FulfillmentMode;
  onModeChange: (nextMode: FulfillmentMode) => void;
  approved: boolean;
  expectedQty?: number;
  eligibleOrders: HubRow[];
  selectedOrderId: string;
  onSelectOrderId: (id: string) => void;
  records: ContractExecRecord[];
  operatorName?: string;
  financeEnabled: boolean;
  onRecordAdded: (record: ContractExecRecord, syncedAssets: Omit<CustomerAssetItem, 'id'>[]) => void;
  onRefreshRemote: () => void;
  onGoPayment: () => void;
  onGoInvoice: () => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const ContractFulfillmentModePanel: React.FC<ContractFulfillmentModePanelProps> = ({
  contract, mode, onModeChange, approved, expectedQty, eligibleOrders, selectedOrderId,
  onSelectOrderId, records, operatorName, financeEnabled, onRecordAdded, onRefreshRemote,
  onGoPayment, onGoInvoice, onToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [warehouseSns, setWarehouseSns] = useState<string[]>([]);
  const [snCheck, setSnCheck] = useState<ValidateOutboundSnsResult | null>(null);
  const [warrantyYears, setWarrantyYears] = useState<number>(3);
  const [logisticsNo, setLogisticsNo] = useState('');
  const [warehouseRemark, setWarehouseRemark] = useState('');

  const [vendorDeliveryNo, setVendorDeliveryNo] = useState('');
  const [directSns, setDirectSns] = useState<string[]>([]);
  const [directWarrantyYears, setDirectWarrantyYears] = useState<number>(3);
  const [directRemark, setDirectRemark] = useState('');

  const [licBrand, setLicBrand] = useState(contract.brand || 'IP-guard');
  const [licProduct, setLicProduct] = useState(contract.title || '');
  const [licenseKey, setLicenseKey] = useState('');
  const [dongleNo, setDongleNo] = useState('');
  const [seatCount, setSeatCount] = useState('100');
  const [serviceStart, setServiceStart] = useState(getTodayStr());
  const [licYears, setLicYears] = useState<number>(1);
  const [licRemark, setLicRemark] = useState('');

  const selectedOrder = eligibleOrders.length === 1
    ? eligibleOrders[0]
    : eligibleOrders.find((o) => o.id === selectedOrderId);
  const warehouseEnd = useMemo(() => computeWarrantyEndDate(getTodayStr(), warrantyYears), [warrantyYears]);
  const licEnd = useMemo(() => computeWarrantyEndDate(serviceStart || getTodayStr(), licYears), [serviceStart, licYears]);

  const switchMode = (next: FulfillmentMode) => {
    saveContractProfile(contract.id, { fulfillmentMode: next });
    onModeChange(next);
  };

  const handleWarehouseOutbound = async () => {
    if (!warehouseSns.length) return onToast('请先扫码或录入至少一条设备 SN 码', 'warning');
    if (snCheck?.alreadyInAssets.length) return onToast('存在已在资产台账中的重复 SN，请先剔除', 'warning');
    setBusy(true);
    try {
      const res = await createOutboundWithSn({
        contractId: contract.id, hub: 'salesContracts', contractCode: contract.code,
        customerName: contract.customer, brand: contract.brand, purchaseOrderId: selectedOrder?.id,
        productName: selectedOrder?.title || contract.title, snCodes: warehouseSns,
        warrantyYears, logisticsNo: logisticsNo.trim(), remark: warehouseRemark.trim(),
        operator: operatorName, idempotencyKey: generateIdempotencyKey('out'),
      });
      onRecordAdded(res.data.record, res.data.syncedAssets);
      setWarehouseSns([]); setLogisticsNo(''); setWarehouseRemark('');
      onToast('已登记出库并写入维保资产', 'success');
      if (API_MODE === 'remote') onRefreshRemote();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '出库登记失败', 'error');
    } finally { setBusy(false); }
  };

  const handleDirectShip = async () => {
    if (!vendorDeliveryNo.trim()) return onToast('请填写原厂或总代送货单号', 'warning');
    setBusy(true);
    try {
      const res = await directShipContract(contract.id, {
        purchaseOrderId: selectedOrder?.id, vendorDeliveryNo: vendorDeliveryNo.trim(),
        snCodes: directSns.length ? directSns : undefined, warrantyYears: directWarrantyYears,
        remark: directRemark.trim(), customerName: contract.customer, contractCode: contract.code,
        brand: contract.brand, productName: contract.title, operator: operatorName,
      });
      onRecordAdded(res.data.record, res.data.syncedAssets);
      setVendorDeliveryNo(''); setDirectSns([]); setDirectRemark('');
      onToast('已完成原厂直发签收确认', 'success');
      if (API_MODE === 'remote') onRefreshRemote();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '直发签收提交失败', 'error');
    } finally { setBusy(false); }
  };

  const handleDeliverLicense = async () => {
    if (!licenseKey.trim()) return onToast('请填写授权码或订阅激活码', 'warning');
    const seats = Number(seatCount);
    if (!Number.isFinite(seats) || seats <= 0) return onToast('请填写有效的终端点数', 'warning');
    setBusy(true);
    try {
      const res = await deliverSoftwareLicense(contract.id, {
        brand: licBrand.trim() || contract.brand || '深信服',
        productName: licProduct.trim() || contract.title,
        licenseKey: licenseKey.trim(), dongleNo: dongleNo.trim() || undefined,
        seatCount: seats, serviceStart: serviceStart || getTodayStr(), warrantyYears: licYears,
        remark: licRemark.trim(), customerName: contract.customer, contractCode: contract.code,
        operator: operatorName,
      });
      onRecordAdded(res.data.record, [res.data.syncedAsset]);
      setLicenseKey(''); setDongleNo(''); setLicRemark('');
      onToast('软件授权已交付并写入维保台账', 'success');
      if (API_MODE === 'remote') onRefreshRemote();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '软件授权交付失败', 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#F3F6FA] p-1">
          {(API_MODE === 'remote' ? [mode] : ALL_MODES).map((m) => (
            <button
              key={m}
              type="button"
              disabled={API_MODE === 'remote'}
              onClick={() => switchMode(m)}
              className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                mode === m
                  ? 'bg-white font-semibold text-[#1D46B8] shadow-sm ring-1 ring-[#C7D8FE]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {FULFILLMENT_MODE_META[m].label}
            </button>
          ))}
        </div>
        {mode === 'warehouse' && <span className="text-[11px] font-medium tabular-nums text-[#0F8A5F]">维保期至 {warehouseEnd}</span>}
        {mode === 'software_license' && <span className="text-[11px] font-medium tabular-nums text-[#4338CA]">授权有效期至 {licEnd}</span>}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={mode} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}>
          {mode === 'warehouse' && (
            <div className="space-y-3">
              {API_MODE === 'remote' && eligibleOrders.length > 0 && (
                <select aria-label="关联采购订单" className="oa-input h-9 text-xs" value={selectedOrder?.id ?? ''} onChange={(e) => onSelectOrderId(e.target.value)}>
                  <option value="" disabled>选择待出库采购订单</option>
                  {eligibleOrders.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.customer}</option>)}
                </select>
              )}
              <SnBarcodeScannerInput contractId={contract.id} value={warehouseSns} onChange={setWarehouseSns} expectedQty={expectedQty} disabled={!approved || busy} onValidationChange={setSnCheck} />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="relative sm:col-span-3">
                  <select value={warrantyYears} onChange={(e) => setWarrantyYears(Number(e.target.value))} className="oa-input h-9 appearance-none pr-7 text-xs tabular-nums">
                    {WARRANTY_YEARS.map((yr) => <option key={yr} value={yr}>维保 {yr} 年</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>
                <input value={logisticsNo} onChange={(e) => setLogisticsNo(e.target.value)} placeholder="物流单号（选填）" className="oa-input h-9 font-mono text-xs sm:col-span-4" />
                <input value={warehouseRemark} onChange={(e) => setWarehouseRemark(e.target.value)} placeholder="收货人或现场备注" className="oa-input h-9 text-xs sm:col-span-3" />
                <button
                  type="button"
                  disabled={!approved || busy || !warehouseSns.length || (API_MODE === 'remote' && eligibleOrders.length > 0 && !selectedOrder)}
                  onClick={handleWarehouseOutbound}
                  className="oa-btn-brand h-9 justify-center text-xs sm:col-span-2"
                >
                  <PackageCheck className="h-3.5 w-3.5" />{busy ? '提交中...' : '登记出库'}
                </button>
              </div>
            </div>
          )}

          {mode === 'direct_ship' && (
            <div className="space-y-3">
              {API_MODE === 'remote' && eligibleOrders.length > 1 && (
                <select aria-label="直发采购单" value={selectedOrder?.id || ''} className="oa-input h-9 text-xs" onChange={e => onSelectOrderId(e.target.value)}>
                  <option value="">选择直发采购单</option>
                  {eligibleOrders.map(order => <option key={order.id} value={order.id}>{order.code} · {order.customer}</option>)}
                </select>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input value={vendorDeliveryNo} onChange={(e) => setVendorDeliveryNo(e.target.value)} placeholder="原厂 / 总代送货单号 *" className="oa-input h-9 font-mono text-xs sm:col-span-5" />
                <div className="relative sm:col-span-3">
                  <select value={directWarrantyYears} onChange={(e) => setDirectWarrantyYears(Number(e.target.value))} className="oa-input h-9 appearance-none pr-7 text-xs tabular-nums">
                    {WARRANTY_YEARS.map((yr) => <option key={yr} value={yr}>原厂维保 {yr} 年</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>
                <input value={directRemark} onChange={(e) => setDirectRemark(e.target.value)} placeholder="签收人 / 签收备注" className="oa-input h-9 text-xs sm:col-span-4" />
              </div>
              <SnBarcodeScannerInput contractId={contract.id} value={directSns} onChange={setDirectSns} expectedQty={expectedQty} disabled={!approved || busy} compact placeholder="选填：扫码或粘贴直发设备 SN 码" />
              <div className="flex justify-end">
                <button type="button" disabled={!approved || busy || !vendorDeliveryNo.trim() || (API_MODE === 'remote' && !selectedOrder)} onClick={handleDirectShip} className="oa-btn-brand h-9 px-4 text-xs">
                  <Send className="h-3.5 w-3.5" />{busy ? '提交中...' : '一键直发签收'}
                </button>
              </div>
            </div>
          )}

          {mode === 'software_license' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#4338CA]">
                <KeyRound className="h-4 w-4 shrink-0" />
                <span>纯软件与云订阅交付，无需硬件仓库与物流单号，录入授权即完成交付。</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="flex items-center gap-2 sm:col-span-4">
                  <VendorLogo brand={licBrand} size="sm" variant="tile" />
                  <div className="relative flex-1">
                    <select value={licBrand} onChange={(e) => setLicBrand(e.target.value)} className="oa-input h-9 appearance-none pr-7 text-xs">
                      {Array.from(new Set([licBrand, ...BRAND_OPTIONS].filter(Boolean))).map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  </div>
                </div>
                <input value={licProduct} onChange={(e) => setLicProduct(e.target.value)} placeholder="软件或订阅产品名称 *" className="oa-input h-9 text-xs sm:col-span-8" />
                <input value={licenseKey} onChange={(e) => setLicenseKey(e.target.value)} placeholder="授权码 / License Key *" className="oa-input h-9 font-mono text-xs sm:col-span-5" />
                <input value={dongleNo} onChange={(e) => setDongleNo(e.target.value)} placeholder="加密狗号（选填）" className="oa-input h-9 font-mono text-xs sm:col-span-3" />
                <input type="number" min={1} value={seatCount} onChange={(e) => setSeatCount(e.target.value)} placeholder="点数" className="oa-input h-9 text-xs tabular-nums sm:col-span-2" />
                <div className="relative sm:col-span-2">
                  <select value={licYears} onChange={(e) => setLicYears(Number(e.target.value))} className="oa-input h-9 appearance-none pr-7 text-xs tabular-nums">
                    {WARRANTY_YEARS.map((yr) => <option key={yr} value={yr}>服务 {yr} 年</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>
                <input type="date" value={serviceStart} onChange={(e) => setServiceStart(e.target.value)} className="oa-input h-9 text-xs tabular-nums sm:col-span-4" />
                <input value={licRemark} onChange={(e) => setLicRemark(e.target.value)} placeholder="激活账号、交付邮箱或备注" className="oa-input h-9 text-xs sm:col-span-5" />
                <button type="button" disabled={!approved || busy || !licenseKey.trim()} onClick={handleDeliverLicense} className="oa-btn-brand h-9 justify-center text-xs sm:col-span-3">
                  <CheckCircle2 className="h-3.5 w-3.5" />{busy ? '提交中...' : '确认交付授权'}
                </button>
              </div>
            </div>
          )}

          {mode === 'pure_service' && (
            <div className="flex flex-col gap-3 rounded-lg bg-[#F8FAFD] px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#0F8A5F]">
                  <Wrench className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-900">纯自研技术服务 · 免外采与仓储出入库</div>

                </div>
              </div>
              {financeEnabled && (
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={onGoInvoice} className="oa-btn-ghost h-8 px-3 text-xs">
                    <FileText className="h-3.5 w-3.5 text-[#2356D8]" />去开票
                  </button>
                  <button type="button" onClick={onGoPayment} className="oa-btn-brand h-8 px-3 text-xs">
                    <Banknote className="h-3.5 w-3.5" />去收款核销<ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {mode !== 'pure_service' && (
        <div className="border-t border-[#EDF2F7] pt-3">
          <div className="mb-2 text-[11.5px] font-semibold text-slate-600">交付与发运记录（{records.length}）</div>
          {records.length === 0 ? (
            <div className="py-5 text-center text-xs text-slate-400">暂无交付登记记录</div>
          ) : (
            <div className="divide-y divide-[#EDF2F7]">
              {records.map((r) => (
                <div key={r.id} className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                    <span className="text-[11px] tabular-nums text-slate-400">{formatContractDate(r.date, 'iso', '-')} · {r.operator}</span>
                  </div>
                  <div className="mt-1 break-words text-slate-600">{r.remark}</div>
                  {r.snCodes && r.snCodes.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {r.snCodes.map((sn) => (
                        <span key={sn} className="rounded bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]">
                          {sn.startsWith('DONGLE:') ? sn : `SN: ${sn}`}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
