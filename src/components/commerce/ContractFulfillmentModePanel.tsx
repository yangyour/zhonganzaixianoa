import React, { useId, useMemo, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  FileText,
  KeyRound,
  Loader2,
  PackageCheck,
  Send,
  Truck,
  Wrench,
} from 'lucide-react';
import { SnBarcodeScannerInput } from '@/components/commerce/SnBarcodeScannerInput';
import {
  DEFAULT_VENDOR_BRANDS,
  MoneyInput,
  VendorSelect,
} from '@/components/ui/OverlayFormKit';
import {
  computeWarrantyEndDate,
  createOutboundWithSn,
  formatContractDate,
  generateIdempotencyKey,
} from '@/services/api/commerce.api';
import {
  deliverSoftwareLicense,
  directShipContract,
  FULFILLMENT_MODE_META,
  saveContractProfile,
  type FulfillmentMode,
  type ValidateOutboundSnsResult,
} from '@/services/api/commerceUpgrade.api';
import { API_MODE } from '@/services/http';
import type { ContractExecRecord, CustomerAssetItem, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const WARRANTY_YEARS = [1, 2, 3, 5] as const;
const ALL_MODES: FulfillmentMode[] = [
  'warehouse',
  'direct_ship',
  'software_license',
  'pure_service',
];

const MODE_ICONS: Record<FulfillmentMode, React.FC<{ className?: string }>> = {
  warehouse: PackageCheck,
  direct_ship: Truck,
  software_license: KeyRound,
  pure_service: Wrench,
};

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
  contract,
  mode,
  onModeChange,
  approved,
  expectedQty,
  eligibleOrders,
  selectedOrderId,
  onSelectOrderId,
  records,
  operatorName,
  financeEnabled,
  onRecordAdded,
  onRefreshRemote,
  onGoPayment,
  onGoInvoice,
  onToast,
}) => {
  const modeLayoutId = `fulfillment-mode-${useId()}`;
  const [busy, setBusy] = useState(false);

  // 硬件仓配
  const [warehouseSns, setWarehouseSns] = useState<string[]>([]);
  const [snCheck, setSnCheck] = useState<ValidateOutboundSnsResult | null>(null);
  const [warrantyYears, setWarrantyYears] = useState<number>(3);
  const [logisticsNo, setLogisticsNo] = useState('');
  const [warehouseRemark, setWarehouseRemark] = useState('');

  // 原厂直发
  const [vendorDeliveryNo, setVendorDeliveryNo] = useState('');
  const [directSns, setDirectSns] = useState<string[]>([]);
  const [directWarrantyYears, setDirectWarrantyYears] = useState<number>(3);
  const [directRemark, setDirectRemark] = useState('');

  // 软件授权
  const [licBrand, setLicBrand] = useState(contract.brand || 'IP-guard');
  const [licProduct, setLicProduct] = useState(contract.title || '');
  const [licenseKey, setLicenseKey] = useState('');
  const [dongleNo, setDongleNo] = useState('');
  const [seatCount, setSeatCount] = useState('100');
  const [serviceStart, setServiceStart] = useState(getTodayStr());
  const [licYears, setLicYears] = useState<number>(1);
  const [licRemark, setLicRemark] = useState('');

  const selectedOrder =
    eligibleOrders.length === 1
      ? eligibleOrders[0]
      : eligibleOrders.find((o) => o.id === selectedOrderId);
  const warehouseEnd = useMemo(
    () => computeWarrantyEndDate(getTodayStr(), warrantyYears),
    [warrantyYears]
  );
  const directEnd = useMemo(
    () => computeWarrantyEndDate(getTodayStr(), directWarrantyYears),
    [directWarrantyYears]
  );
  const licEnd = useMemo(
    () => computeWarrantyEndDate(serviceStart || getTodayStr(), licYears),
    [serviceStart, licYears]
  );

  const switchMode = (next: FulfillmentMode) => {
    if (API_MODE === 'remote' || next === mode) return;
    saveContractProfile(contract.id, { fulfillmentMode: next });
    onModeChange(next);
  };

  const handleWarehouseOutbound = async () => {
    if (!warehouseSns.length) return onToast('请先扫码或录入至少一条设备 SN 码', 'warning');
    if (snCheck?.alreadyInAssets.length) return onToast('请先剔除在库重复 SN', 'warning');
    setBusy(true);
    try {
      const res = await createOutboundWithSn({
        contractId: contract.id,
        hub: 'salesContracts',
        contractCode: contract.code,
        customerName: contract.customer,
        brand: contract.brand,
        purchaseOrderId: selectedOrder?.id,
        productName: selectedOrder?.title || contract.title,
        snCodes: warehouseSns,
        warrantyYears,
        logisticsNo: logisticsNo.trim(),
        remark: warehouseRemark.trim(),
        operator: operatorName,
        idempotencyKey: generateIdempotencyKey('out'),
      });
      onRecordAdded(res.data.record, res.data.syncedAssets);
      setWarehouseSns([]);
      setLogisticsNo('');
      setWarehouseRemark('');
      onToast('已登记出库并同步维保资产', 'success');
      if (API_MODE === 'remote') onRefreshRemote();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '出库登记失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDirectShip = async () => {
    if (!vendorDeliveryNo.trim()) return onToast('请填写原厂或总代送货单号', 'warning');
    setBusy(true);
    try {
      const res = await directShipContract(contract.id, {
        purchaseOrderId: selectedOrder?.id,
        vendorDeliveryNo: vendorDeliveryNo.trim(),
        snCodes: directSns.length ? directSns : undefined,
        warrantyYears: directWarrantyYears,
        remark: directRemark.trim(),
        customerName: contract.customer,
        contractCode: contract.code,
        brand: contract.brand,
        productName: contract.title,
        operator: operatorName,
      });
      onRecordAdded(res.data.record, res.data.syncedAssets);
      setVendorDeliveryNo('');
      setDirectSns([]);
      setDirectRemark('');
      onToast('已完成原厂直发签收确认', 'success');
      if (API_MODE === 'remote') onRefreshRemote();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '直发签收提交失败', 'error');
    } finally {
      setBusy(false);
    }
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
        licenseKey: licenseKey.trim(),
        dongleNo: dongleNo.trim() || undefined,
        seatCount: seats,
        serviceStart: serviceStart || getTodayStr(),
        warrantyYears: licYears,
        remark: licRemark.trim(),
        customerName: contract.customer,
        contractCode: contract.code,
        operator: operatorName,
      });
      onRecordAdded(res.data.record, [res.data.syncedAsset]);
      setLicenseKey('');
      setDongleNo('');
      setLicRemark('');
      onToast('软件授权已交付', 'success');
      if (API_MODE === 'remote') onRefreshRemote();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '软件授权交付失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const ActiveModeIcon = MODE_ICONS[mode];

  return (
    <div className="space-y-4">
      {/* 顶栏：四态履约分段切换器 + 维保/有效期提示 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
        {API_MODE === 'remote' ? (
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 ${FULFILLMENT_MODE_META[mode].badgeTone}`}
          >
            <ActiveModeIcon className="h-3.5 w-3.5" />
            <span>{FULFILLMENT_MODE_META[mode].label}</span>
          </span>
        ) : (
          <div
            role="group"
            aria-label="履约形态"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-[9px] bg-[#F3F6FA] p-1"
          >
            {ALL_MODES.map((m) => {
              const Icon = MODE_ICONS[m];
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => switchMode(m)}
                  className={`relative inline-flex min-h-8 items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[11.5px] transition-colors active:scale-[0.98] ${
                    active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={modeLayoutId}
                      transition={{ duration: 0.22, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-[7px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                    />
                  )}
                  <Icon className={`relative z-10 h-3.5 w-3.5 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`} />
                  <span className="relative z-10 whitespace-nowrap">{FULFILLMENT_MODE_META[m].shortLabel}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2 text-[11px] font-semibold tabular-nums">
          {mode === 'warehouse' && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[#0F8A5F] ring-1 ring-emerald-200/80">
              维保期至 {warehouseEnd}
            </span>
          )}
          {mode === 'direct_ship' && (
            <span className="rounded-full bg-cyan-50 px-2.5 py-0.5 text-[#0E7490] ring-1 ring-cyan-200/80">
              原厂维保至 {directEnd}
            </span>
          )}
          {mode === 'software_license' && (
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[#4338CA] ring-1 ring-indigo-200/80">
              授权有效期至 {licEnd}
            </span>
          )}
          {mode === 'pure_service' && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[#0F8A5F] ring-1 ring-emerald-200/80">
              免仓储出入库
            </span>
          )}
        </div>
      </div>

      {/* 四态业务表单主体（平滑空间过渡） */}
      <AnimatePresence mode="wait">
        <motion.div
          key={mode}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
        >
          {mode === 'warehouse' && (
            <div className="space-y-3">
              {API_MODE === 'remote' && eligibleOrders.length > 0 && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    关联采购订单
                  </label>
                  <Select
                    disabled={busy}
                    aria-label="关联采购订单"
                    showSearch
                    optionFilterProp="label"
                    className="w-full"
                    placeholder="选择待出库采购订单"
                    value={selectedOrder?.id || undefined}
                    onChange={(val) => onSelectOrderId(val || '')}
                    options={eligibleOrders.map((o) => ({
                      value: o.id,
                      label: `${o.code} · ${o.customer}`,
                    }))}
                  />
                </div>
              )}

              <SnBarcodeScannerInput
                contractId={contract.id}
                value={warehouseSns}
                onChange={setWarehouseSns}
                expectedQty={expectedQty}
                disabled={!approved || busy}
                onValidationChange={setSnCheck}
              />

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <Select
                    disabled={busy}
                    aria-label="维保年限"
                    className="w-full tabular-nums"
                    value={warrantyYears}
                    onChange={(yr) => setWarrantyYears(Number(yr))}
                    options={WARRANTY_YEARS.map((yr) => ({
                      value: yr,
                      label: `维保 ${yr} 年`,
                    }))}
                  />
                </div>
                <input aria-label="物流单号"
                  value={logisticsNo}
                  onChange={(e) => setLogisticsNo(e.target.value)}
                  placeholder="物流单号（选填）"
                  className="oa-input h-[34px] py-0 font-mono text-xs sm:col-span-4"
                />
                <input aria-label="收货人或现场备注"
                  value={warehouseRemark}
                  onChange={(e) => setWarehouseRemark(e.target.value)}
                  placeholder="收货人或现场备注"
                  className="oa-input h-[34px] py-0 text-xs sm:col-span-3"
                />
                <button
                  type="button"
                  disabled={
                    !approved ||
                    busy ||
                    !warehouseSns.length ||
                    Boolean(snCheck?.alreadyInAssets.length) ||
                    (API_MODE === 'remote' && eligibleOrders.length > 0 && !selectedOrder)
                  }
                  onClick={handleWarehouseOutbound}
                  className="oa-btn-brand h-[34px] justify-center text-xs active:scale-[0.98] sm:col-span-2"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PackageCheck className="h-3.5 w-3.5" />
                  )}
                  <span>{busy ? '提交中' : '登记出库'}</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'direct_ship' && (
            <div className="space-y-3">
              {API_MODE === 'remote' && approved && !eligibleOrders.length && (
                <div role="status" className="text-xs text-[#B45309]">暂无可签收的直发采购单</div>
              )}
              {API_MODE === 'remote' && eligibleOrders.length > 1 && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    直发采购单
                  </label>
                  <Select
                    disabled={busy}
                    aria-label="直发采购单"
                    showSearch
                    optionFilterProp="label"
                    className="w-full"
                    placeholder="选择直发采购单"
                    value={selectedOrder?.id || undefined}
                    onChange={(val) => onSelectOrderId(val || '')}
                    options={eligibleOrders.map((order) => ({
                      value: order.id,
                      label: `${order.code} · ${order.customer}`,
                    }))}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input aria-label="原厂或总代送货单号"
                  value={vendorDeliveryNo}
                  onChange={(e) => setVendorDeliveryNo(e.target.value)}
                  placeholder="原厂 / 总代送货单号 *"
                  className="oa-input h-[34px] py-0 font-mono text-xs sm:col-span-5"
                />
                <div className="sm:col-span-3">
                  <Select
                    disabled={busy}
                    aria-label="原厂维保年限"
                    className="w-full tabular-nums"
                    value={directWarrantyYears}
                    onChange={(yr) => setDirectWarrantyYears(Number(yr))}
                    options={WARRANTY_YEARS.map((yr) => ({
                      value: yr,
                      label: `原厂维保 ${yr} 年`,
                    }))}
                  />
                </div>
                <input aria-label="签收人或签收备注"
                  value={directRemark}
                  onChange={(e) => setDirectRemark(e.target.value)}
                  placeholder="签收人 / 签收备注"
                  className="oa-input h-[34px] py-0 text-xs sm:col-span-4"
                />
              </div>

              <SnBarcodeScannerInput
                contractId={contract.id}
                value={directSns}
                onChange={setDirectSns}
                expectedQty={expectedQty}
                disabled={!approved || busy}
                compact
                placeholder="选填：扫码或粘贴直发设备 SN 码"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={
                    !approved ||
                    busy ||
                    !vendorDeliveryNo.trim() ||
                    (API_MODE === 'remote' && !selectedOrder)
                  }
                  onClick={handleDirectShip}
                  className="oa-btn-brand h-9 w-full justify-center px-4 text-xs active:scale-[0.98] sm:w-auto"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{busy ? '提交中' : '确认直发签收'}</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'software_license' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <VendorSelect
                    ariaLabel="软件品牌"
                    value={licBrand}
                    brands={DEFAULT_VENDOR_BRANDS}
                    onChange={setLicBrand}
                  />
                </div>
                <input aria-label="软件或订阅产品名称"
                  value={licProduct}
                  onChange={(e) => setLicProduct(e.target.value)}
                  placeholder="软件或订阅产品名称 *"
                  className="oa-input h-[34px] py-0 text-xs sm:col-span-8"
                />
                <input aria-label="授权码"
                  autoComplete="off" spellCheck={false}
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value)}
                  placeholder="授权码 / License Key *"
                  className="oa-input h-[34px] py-0 font-mono text-xs sm:col-span-5"
                />
                <input aria-label="加密狗号"
                  value={dongleNo}
                  onChange={(e) => setDongleNo(e.target.value)}
                  placeholder="加密狗号（选填）"
                  className="oa-input h-[34px] py-0 font-mono text-xs sm:col-span-3"
                />
                <div className="sm:col-span-2">
                  <MoneyInput
                    ariaLabel="终端点数"
                    prefix=""
                    suffix="点"
                    step="1"
                    min={1}
                    value={seatCount}
                    onChange={setSeatCount}
                    placeholder="点数"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Select
                    disabled={busy}
                    aria-label="服务年限"
                    className="w-full tabular-nums"
                    value={licYears}
                    onChange={(yr) => setLicYears(Number(yr))}
                    options={WARRANTY_YEARS.map((yr) => ({
                      value: yr,
                      label: `${yr} 年期`,
                    }))}
                  />
                </div>
                <input
                  type="date"
                  aria-label="授权生效日期"
                  value={serviceStart}
                  onChange={(e) => setServiceStart(e.target.value)}
                  className="oa-input h-[34px] py-0 text-xs tabular-nums sm:col-span-4"
                />
                <input aria-label="激活账号、交付邮箱或备注"
                  value={licRemark}
                  onChange={(e) => setLicRemark(e.target.value)}
                  placeholder="激活账号、交付邮箱或备注"
                  className="oa-input h-[34px] py-0 text-xs sm:col-span-5"
                />
                <button
                  type="button"
                  disabled={!approved || busy || !licenseKey.trim()}
                  onClick={handleDeliverLicense}
                  className="oa-btn-brand h-[34px] justify-center text-xs active:scale-[0.98] sm:col-span-3"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>{busy ? '提交中' : '确认交付授权'}</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'pure_service' && (
            <div className="flex flex-col gap-3 rounded-xl bg-[#F8FAFD] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200/80">
                  <Wrench className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    技术服务
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    无需采购和出入库
                  </div>
                </div>
              </div>
              {financeEnabled && (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={onGoInvoice}
                    className="oa-btn-ghost h-8 flex-1 justify-center px-3 text-xs active:scale-[0.98] sm:flex-none"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#2356D8]" />
                    <span>去开票</span>
                  </button>
                  <button
                    type="button"
                    onClick={onGoPayment}
                    className="oa-btn-brand h-8 flex-1 justify-center px-3 text-xs active:scale-[0.98] sm:flex-none"
                  >
                    <Banknote className="h-3.5 w-3.5" />
                    <span>去收款核销</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* 交付与发运记录时间轴 */}
      {mode !== 'pure_service' && (
        <div className="border-t border-[#EDF2F7] pt-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-700">
              <span>交付与发运记录</span>
              <span className="rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                {records.length}
              </span>
            </span>
          </div>

          {records.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-6 text-center text-xs text-slate-400">
              <PackageCheck className="h-5 w-5 text-slate-300" />
              <span>暂无发运或交付记录</span>
            </div>
          ) : (
            <div className="divide-y divide-[#EDF2F7]">
              {records.map((r) => (
                <div key={r.id} className="py-2.5 first:pt-1 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-[11.5px] font-semibold text-[#1D46B8]">
                      {r.code}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                      {formatContractDate(r.date, 'iso', '-')}
                      {r.operator ? ` · ${r.operator}` : ''}
                    </span>
                  </div>
                  {r.remark && (
                    <div className="mt-1 break-words text-[11.5px] leading-relaxed text-slate-600">
                      {r.remark}
                    </div>
                  )}
                  {r.snCodes && r.snCodes.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {r.snCodes.map((sn) => (
                        <span
                          key={sn}
                          className="break-all rounded-md bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]"
                        >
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
