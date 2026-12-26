import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  Download,
  HardDrive,
  MoreHorizontal,
  Plus,
  QrCode,
  ShieldCheck,
  Upload,
  UserCog,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Modal } from '@/components/common/Modal';
import { AssetWarrantyLedger } from '@/components/ui/AssetWarrantyLedger';
import {
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { exportSafeCsv } from '@/utils/exportCsv';

export const CustomerAssetLedgerPage: React.FC = () => {
  const {
    visibleAssets,
    visibleCustomers,
    addCustomerAsset,
    updateCustomerAssetsOwner,
    hasPermission,
    pushToast,
  } = useOAStore();
  const [keyword, setKeyword] = useState('');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState('深信服,下一代防火墙,AF-2000-FH2130B,SF-IMP-9901,2028-12-31');
  const [qrOpen, setQrOpen] = useState(false);
  const [ownerModalOpen, setOwnerModalOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);
  const [ownerCustomer, setOwnerCustomer] = useState(visibleCustomers[0]?.name || '深圳市思乐数据技术有限公司');
  const [nextOwner, setNextOwner] = useState('何志伟');

  const [cusName, setCusName] = useState(visibleCustomers[0]?.name || '深圳市思乐数据技术有限公司');
  const [contractCode, setContractCode] = useState('XSHT-202612-0612');
  const [contractName, setContractName] = useState('');
  const [brand, setBrand] = useState('深信服');
  const [productName, setProductName] = useState('');
  const [spec, setSpec] = useState('');
  const [snCode, setSnCode] = useState('');
  const [qty, setQty] = useState(1);
  const [serviceEnd, setServiceEnd] = useState('2028-12-31');

  const canExport = hasPermission('data:export');

  const brands = useMemo(
    () => ['全部', ...Array.from(new Set(visibleAssets.map((a) => a.brand)))],
    [visibleAssets]
  );

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return visibleAssets.filter((a) => {
      if (brandFilter !== '全部' && a.brand !== brandFilter) return false;
      if (
        kw &&
        !a.customerName.toLowerCase().includes(kw) &&
        !a.snCode.toLowerCase().includes(kw) &&
        !a.gatewayId.toLowerCase().includes(kw) &&
        !a.productName.toLowerCase().includes(kw) &&
        !a.spec.toLowerCase().includes(kw) &&
        !(a.contractCode || '').toLowerCase().includes(kw) &&
        !(a.contractName || '').toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleAssets, brandFilter, keyword]);

  // 以每家公司为核心一级归并，下辖该公司每一份合同中的全量设备清单，品牌后置并按需筛选
  const groupedAssets = useMemo(() => {
    const companyMap = new Map<string, typeof filtered>();
    filtered.forEach((item) => {
      const arr = companyMap.get(item.customerName) || [];
      arr.push(item);
      companyMap.set(item.customerName, arr);
    });
    return Array.from(companyMap.entries()).map(([customerName, items]) => {
      const contractMap = new Map<string, typeof filtered>();
      items.forEach((it) => {
        const cKey = it.contractCode || '未关联合同';
        const arr = contractMap.get(cKey) || [];
        arr.push(it);
        contractMap.set(cKey, arr);
      });
      const contracts = Array.from(contractMap.entries()).map(([cCode, cItems]) => ({
        contractCode: cCode,
        contractName: cItems.find((x) => x.contractName)?.contractName,
        items: cItems,
        totalQty: cItems.reduce((s, i) => s + i.qty, 0),
      }));
      const brandList = Array.from(new Set(items.map((i) => i.brand)));
      return {
        key: customerName,
        customerName,
        brands: brandList,
        contracts,
        itemCount: items.length,
        totalQty: items.reduce((s, i) => s + i.qty, 0),
        earliestEnd: items.map((i) => i.serviceEnd).sort()[0] || '-',
        worstStatus: items.some((i) => i.status === '已过保')
          ? '已过保'
          : items.some((i) => i.status === '即将过保')
          ? '即将过保'
          : '在使用',
      };
    });
  }, [filtered]);

  const expiringCount = visibleAssets.filter((a) => a.status === '即将过保' || a.status === '已过保').length;
  const totalDevices = visibleAssets.reduce((s, a) => s + a.qty, 0);

  const handleExport = () => {
    if (!canExport) {
      pushToast('权限拦截：您的个人级动作权限禁止导出/下载客户资产清单！', 'error');
      return;
    }
    exportSafeCsv(
      '客户资产台账',
      ['客户名称', '品牌系列', '产品名称', '规格型号', 'SN码', '网关ID', '数量', '维保截止', '使用状态'],
      filtered.map((a) => [
        a.customerName,
        a.brand,
        a.productName,
        a.spec,
        a.snCode,
        a.gatewayId,
        a.qty,
        a.serviceEnd,
        a.status,
      ])
    );
    pushToast(`已导出 ${filtered.length} 条客户资产记录`, 'success');
  };

  const handleCreate = () => {
    if (!productName.trim() || !snCode.trim()) {
      pushToast('请填写产品名称与设备 SN 码', 'warning');
      return;
    }
    addCustomerAsset({
      customerName: cusName,
      brand,
      productName: productName.trim(),
      spec: spec.trim() || productName.trim(),
      snCode: snCode.trim(),
      gatewayId: snCode.trim(),
      qty: Math.max(1, Number(qty) || 1),
      serviceStart: '2026-12-25',
      serviceEnd,
      contractCode: contractCode.trim() || 'XSHT-202612-NEW',
      contractName: contractName.trim() || undefined,
      status: '在使用',
    });
    setProductName('');
    setSpec('');
    setSnCode('');
    setContractName('');
    setCreateOpen(false);
  };

  return (
    <PageShell>
      {/* 单行高质感筛选与动作工具条（先搜客户/合同，再按需筛选品牌） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户 / 合同号 / SN / 型号"
            widthClass="w-56"
          />
          <FilterPillGroup
            layoutId="asset-brand-pills"
            options={brands.map((b) => ({
              value: b,
              label: b === '全部' ? '全部品牌' : b,
              icon: b !== '全部' ? <VendorLogo brand={b} size="xs" /> : undefined,
            }))}
            value={brandFilter}
            onChange={setBrandFilter}
          />
        </div>

        <div className="flex items-center gap-2">

          <div ref={moreRef} className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className={`oa-btn-ghost h-8 px-2.5 text-xs ${moreOpen ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]' : ''}`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              <span>更多操作</span>
            </button>
            <AnimatePresence>
              {moreOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 top-full z-30 mt-1.5 w-40 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[0_10px_28px_rgba(15,23,42,0.12)]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setImportOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-slate-900"
                  >
                    <Upload className="h-3.5 w-3.5 text-slate-500" />
                    批量导入
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setQrOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-slate-900"
                  >
                    <QrCode className="h-3.5 w-3.5 text-slate-500" />
                    打印二维码
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setOwnerModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-slate-900"
                  >
                    <UserCog className="h-3.5 w-3.5 text-slate-500" />
                    修改拥有者
                  </button>
                  <div className="my-1 h-px bg-[#EDF2F7]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      handleExport();
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition hover:bg-[#F3F6FA] ${
                      canExport ? 'text-slate-700 hover:text-slate-900' : 'text-slate-400'
                    }`}
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500" />
                    导出台账
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新增资产
          </button>
        </div>
      </FilterToolbar>

      <MetricBand cols={3}>
        <MetricTile
          label={brandFilter !== '全部' ? `${brandFilter} 在档资产` : '在档资产'}
          value={filtered.length}
          unit={`共 ${filtered.reduce((s, a) => s + a.qty, 0)} 台/套${
            brandFilter !== '全部' || keyword.trim() ? `（全库 ${totalDevices} 台）` : ''
          }`}
          icon={<HardDrive className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="在保运行"
          value={filtered.filter((a) => a.status === '在使用').length}
          unit="项"
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="临期与过保"
          value={filtered.filter((a) => a.status === '即将过保' || a.status === '已过保').length}
          unit="项待续费"
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="amber"
          highlight={expiringCount > 0}
        />
      </MetricBand>

      <AssetWarrantyLedger
        groups={groupedAssets}
        totalCount={filtered.length}
        allAssets={visibleAssets}
        activeBrand={brandFilter}
        onSelectBrand={setBrandFilter}
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增客户资产设备"
        footer={
          <>
            <button type="button" onClick={() => setCreateOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={handleCreate} className="oa-btn-brand text-xs">
              保存入库
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">所属客户</label>
            <select value={cusName} onChange={(e) => setCusName(e.target.value)} className="oa-input">
              {visibleCustomers.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">关联合同编号</label>
              <input value={contractCode} onChange={(e) => setContractCode(e.target.value)} placeholder="如：XSHT-202612-0612" className="oa-input font-mono" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">合同名称</label>
              <input value={contractName} onChange={(e) => setContractName(e.target.value)} placeholder="选填合同摘要名称" className="oa-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">品牌 / 系列</label>
              <select value={brand} onChange={(e) => setBrand(e.target.value)} className="oa-input">
                <option value="深信服">深信服</option>
                <option value="华为">华为</option>
                <option value="IP-guard">IP-guard</option>
                <option value="长亭">长亭</option>
                <option value="安恒">安恒</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">数量</label>
              <input type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} className="oa-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">产品名称 *</label>
              <input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="如：下一代应用防火墙" className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">规格型号</label>
              <input value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="如：AF-2000-FH2130B" className="oa-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">设备 SN 码 / 网关 ID *</label>
              <input value={snCode} onChange={(e) => setSnCode(e.target.value)} placeholder="支持 400 工单回车反查" className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">维保截止日期</label>
              <input type="date" value={serviceEnd} onChange={(e) => setServiceEnd(e.target.value)} className="oa-input" />
            </div>
          </div>
        </div>
      </Modal>
      {/* 批量导入客户资产弹窗 */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="批量导入客户资产台账（CSV / 粘贴行）"
        footer={
          <>
            <button type="button" onClick={() => setImportOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                const lines = importRaw
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .filter(Boolean);
                let added = 0;
                lines.forEach((line) => {
                  const [b, prod, sp, sn, end] = line.split(/[,，]/).map((s) => s.trim());
                  if (!sn) return;
                  addCustomerAsset({
                    customerName: cusName,
                    brand: b || '深信服',
                    productName: prod || '网络安全硬件设备',
                    spec: sp || '标准型号',
                    snCode: sn,
                    gatewayId: sn,
                    qty: 1,
                    serviceStart: '2026-12-24',
                    serviceEnd: end || '2028-12-31',
                    contractCode: 'XSHT-IMPORT',
                    status: '在使用',
                  });
                  added += 1;
                });
                if (added > 0) {
                  pushToast(`已批量导入 ${added} 条资产记录至「${cusName}」`, 'success');
                }
                setImportOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              确认批量导入
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">目标客户</label>
            <select value={cusName} onChange={(e) => setCusName(e.target.value)} className="oa-input">
              {visibleCustomers.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">
              每行一条：品牌,产品名称,规格型号,SN码,维保截止日
            </label>
            <textarea
              rows={4}
              value={importRaw}
              onChange={(e) => setImportRaw(e.target.value)}
              className="oa-input font-mono text-[11px]"
            />
          </div>
        </div>
      </Modal>

      {/* 打印资产标签二维码弹窗 */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title={`资产机房巡检二维码标签（共 ${Math.min(6, filtered.length)} 张预览）`}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button type="button" onClick={() => setQrOpen(false)} className="oa-btn-ghost text-xs">
              关闭
            </button>
            <button
              type="button"
              onClick={() => {
                window.print();
                pushToast('已调起资产二维码标签打印预览', 'success');
              }}
              className="oa-btn-brand text-xs"
            >
              打印二维码贴纸
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          {filtered.slice(0, 6).map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-xl border border-[#CBD5E1] bg-[#FAFBFD] p-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#2356D8]">
                <QrCode className="h-11 w-11" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold text-slate-900">{a.customerName}</div>
                <div className="truncate text-[11px] text-slate-600">[{a.brand}] {a.productName}</div>
                <div className="mt-1 font-mono text-[10.5px] font-semibold text-[#1D46B8]">SN: {a.snCode}</div>
                <div className="text-[10px] text-slate-400">扫码直报 400 维保 · 截止 {a.serviceEnd}</div>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* 修改资产归属拥有者弹窗 */}
      <Modal
        open={ownerModalOpen}
        onClose={() => setOwnerModalOpen(false)}
        title="批量修改客户资产售后拥有者"
        footer={
          <>
            <button type="button" onClick={() => setOwnerModalOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                const targetIds = visibleAssets
                  .filter((a) => a.customerName === ownerCustomer)
                  .map((a) => a.id);
                updateCustomerAssetsOwner(targetIds, nextOwner);
                setOwnerModalOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              确认移交拥有者
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">选择客户</label>
            <select value={ownerCustomer} onChange={(e) => setOwnerCustomer(e.target.value)} className="oa-input">
              {visibleCustomers.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">移交至售后/交付拥有者</label>
            <select value={nextOwner} onChange={(e) => setNextOwner(e.target.value)} className="oa-input">
              {ORG_EMPLOYEES.map((emp) => (
                <option key={emp.id} value={emp.name}>
                  {emp.name}（{emp.dept}）
                </option>
              ))}
            </select>
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
