import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  HardDrive,
  Loader2,
  MoreHorizontal,
  Plus,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useOrgDirectory } from '@/hooks/useOrgDirectory';
import { useViewport } from '@/hooks/useViewport';
import { VENDOR_REGISTRY, VendorLogo } from '@/components/common/VendorLogo';
import { QrMatrixSvg } from '@/components/common/QrMatrixSvg';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoExportDocIcon, DuoImportCloudIcon } from '@/components/common/ArtisanIcons';
import { Modal } from '@/components/common/Modal';
import { AssetWarrantyLedger } from '@/components/ui/AssetWarrantyLedger';
import {
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import {
  assetChannelApi,
  exportAssets,
  canonicalBrandName,
  computeWarrantyTrack,
  groupCustomerAssets,
  type AssetWarrantyStatus,
  type GroupedCustomerAssetsResult,
  type SnLookupResult,
} from '@/services/api/assetChannel.api';
import { createPublicPortalToken } from '@/services/api/portalRenewUpgrade.api';
import { getTodayStr } from '@/utils/date';
import { exportSafeCsv } from '@/utils/exportCsv';

import { API_MODE } from '@/services/http';
import { listScopedCustomers } from '@/services/api/customer.api';

const remote = API_MODE === 'remote';
const COMMON_BRANDS = Object.keys(VENDOR_REGISTRY).slice(0, 12);

export const CustomerAssetLedgerPage: React.FC = () => {
  const { user } = useOAStore();
  return <AssetLedger key={user?.id} />;
};

const AssetLedger: React.FC = () => {
  const navigate = useNavigate();
  const { width } = useViewport();
  const {
    user,
    visibleAssets,
    visibleCustomers,
    addCustomerAsset,
    updateCustomerAssetsOwner,
    hasPermission,
    pushToast,
  } = useOAStore();

  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 200);
  const [brandFilter, setBrandFilter] = useState('全部');
  const [statusFilter, setStatusFilter] = useState<'全部' | AssetWarrantyStatus>('全部');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // SN 快速反查状态
  const [snLookupResult, setSnLookupResult] = useState<SnLookupResult | null>(null);
  const [snPopoverOpen, setSnPopoverOpen] = useState(false);
  const [snSearching, setSnSearching] = useState(false);
  const snRequest = useRef(0);
  const [highlightedAssetId, setHighlightedAssetId] = useState<string | null>(null);
  const [focusCustomerName, setFocusCustomerName] = useState<string | null>(null);
  const snBoxRef = useRef<HTMLDivElement>(null);

  // 远程模式分组数据（全量基线 + 当前筛选结果，100% 消费真实 DB 资产与汇总口径）
  const [remoteAllResult, setRemoteAllResult] = useState<GroupedCustomerAssetsResult | null>(null);
  const [remoteFilteredResult, setRemoteFilteredResult] =
    useState<GroupedCustomerAssetsResult | null>(null);
  const [assetsLoading, setAssetsLoading] = useState<boolean>(remote);
  const [reloadSeq, setReloadSeq] = useState(0);

  // 弹窗与菜单状态
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState(
    remote ? '' : '深信服,下一代防火墙,AF-2000-FH2130B,SF-IMP-9901,2028-12-31'
  );
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrlMap, setQrUrlMap] = useState<Record<string, string>>({});
  const [qrGenerating, setQrGenerating] = useState(false);
  const [copiedQrId, setCopiedQrId] = useState<string | null>(null);
  const [ownerModalOpen, setOwnerModalOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const { activeStaff } = useOrgDirectory();

  const [ownerCustomer, setOwnerCustomer] = useState(remote ? '' : visibleCustomers[0]?.name || '');
  const [nextOwner, setNextOwner] = useState('');

  // 新增资产表单状态
  const [cusName, setCusName] = useState(remote ? '' : visibleCustomers[0]?.name || '');
  const [remark, setRemark] = useState('');
  const [saving, setSaving] = useState(false);
  const [scopedCustomers, setScopedCustomers] = useState<{ id: string; name: string }[]>([]);
  const customerId = scopedCustomers.find(c => c.name === cusName)?.id;
  useEffect(() => {
    if (!remote || (!createOpen && !importOpen)) return;
    const controller = new AbortController();
    setScopedCustomers([]);
    void listScopedCustomers({}, { signal: controller.signal }).then((res) => {
      if (controller.signal.aborted) return;
      if (res.source === 'remote') setScopedCustomers(res.data.items);
      else pushToast('客户列表加载失败', 'warning');
    }).catch(() => {});
    return () => controller.abort();
  }, [user?.id, createOpen, importOpen]);
  const [contractCode, setContractCode] = useState(remote ? '' : 'XSHT-202612-0612');
  const [contractName, setContractName] = useState('');
  const [brand, setBrand] = useState('深信服');
  const [productName, setProductName] = useState('');
  const [spec, setSpec] = useState('');
  const [snCode, setSnCode] = useState('');
  const [gatewayId, setGatewayId] = useState('');
  const [qty, setQty] = useState(1);
  const [serviceStart, setServiceStart] = useState(getTodayStr());
  const [serviceEnd, setServiceEnd] = useState(() => {
    const end = new Date();
    end.setFullYear(end.getFullYear() + 1);
    return end.toLocaleDateString('sv-SE');
  });

  const canExport = hasPermission('data:export');

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        moreRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!snPopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (snBoxRef.current && !snBoxRef.current.contains(e.target as Node)) {
        setSnPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSnPopoverOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [snPopoverOpen]);

  // remote 模式下先拉取全量权限内真实资产（用于品牌筛选列表与无延迟防抖预览）
  useEffect(() => {
    const controller = new AbortController();
    if (remote) setAssetsLoading(true);
    void assetChannelApi
      .listCustomerGroupedAssets({}, visibleAssets, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteAllResult(res);
        } else {
          setRemoteAllResult(null);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRemoteAllResult(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setAssetsLoading(false);
      });
    return () => controller.abort();
  }, [user?.id, reloadSeq]);

  // remote 模式下按当前筛选条件实时调用 GET /api/v1/assets/grouped-by-customer
  useEffect(() => {
    const controller = new AbortController();
    void assetChannelApi
      .listCustomerGroupedAssets(
        { keyword: debouncedKeyword, brand: brandFilter, status: statusFilter },
        visibleAssets,
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteFilteredResult(res);
        } else {
          setRemoteFilteredResult(null);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRemoteFilteredResult(null);
      });
    return () => controller.abort();
  }, [user?.id, debouncedKeyword, brandFilter, statusFilter, reloadSeq, visibleAssets]);

  const effectiveBaseAssets = remoteAllResult?.items ?? (remote ? [] : visibleAssets);

  const customerNameOptions = useMemo(() => {
    if (remote) return scopedCustomers.map(({ name }) => ({ value: name, label: name }));
    const names = Array.from(
      new Set([
        ...effectiveBaseAssets.map((a) => a.customerName),
        ...visibleCustomers.map((c) => c.name),
      ])
    ).filter(Boolean);
    return names.map((name) => ({ value: name, label: name }));
  }, [effectiveBaseAssets, visibleCustomers, scopedCustomers]);

  const brands = useMemo(
    () => [
      '全部',
      ...Array.from(new Set(effectiveBaseAssets.map((a) => canonicalBrandName(a.brand)))),
    ],
    [effectiveBaseAssets]
  );

  // 当前搜索与品牌下的各状态分布（用于维保状态标签计数）
  const statusTabSummary = useMemo(
    () =>
      groupCustomerAssets(effectiveBaseAssets, {
        keyword,
        brand: brandFilter,
      }).summary,
    [effectiveBaseAssets, keyword, brandFilter]
  );

  // 当前筛选结果（一级折叠 = 客户公司 → 合同 → 原厂设备维保清单）
  const localGrouped = useMemo(
    () =>
      groupCustomerAssets(effectiveBaseAssets, {
        keyword,
        brand: brandFilter,
        status: statusFilter,
      }),
    [effectiveBaseAssets, keyword, brandFilter, statusFilter]
  );

  const activeResult =
    remoteFilteredResult !== null && keyword.trim() === debouncedKeyword.trim()
      ? remoteFilteredResult
      : localGrouped;

  const groupedAssets = activeResult.groups;
  const filteredItems = activeResult.items;
  const activeSummary = activeResult.summary;
  const totalUnfilteredItems = remoteAllResult
    ? remoteAllResult.summary.totalItems
    : effectiveBaseAssets.length;
  const hasActiveFilter = Boolean(
    keyword.trim() || brandFilter !== '全部' || statusFilter !== '全部'
  );

  const changeQuery = (value: string) => {
    snRequest.current++;
    setKeyword(value);
    setSnSearching(false);
    setSnPopoverOpen(false);
    setHighlightedAssetId(null);
    setFocusCustomerName(null);
  };

  const handleSnLookup = async () => {
    const q = keyword.trim();
    if (!q) {
      pushToast('请输入 SN 码或网关 ID 进行反查', 'warning');
      return;
    }
    const requestId = ++snRequest.current;
    setSnSearching(true);
    try {
      const result = await assetChannelApi.lookupAssetBySn(q, effectiveBaseAssets);
      if (requestId !== snRequest.current) return;
      if (result.source === 'fallback') {
        setSnPopoverOpen(false);
        pushToast(result.fallbackReason === '编号对应多台设备，请核对' ? result.fallbackReason : '反查失败，请重试', 'warning');
        return;
      }
      setSnLookupResult(result);
      setSnPopoverOpen(true);
    } catch (error) {
      if (requestId === snRequest.current && !(error instanceof Error && error.name === 'AbortError')) {
        pushToast('反查失败，请重试', 'warning');
      }
    } finally {
      if (requestId === snRequest.current) setSnSearching(false);
    }
  };

  const handleLocateAsset = (assetId: string, customerName: string, sn: string) => {
    setBrandFilter('全部');
    setStatusFilter('全部');
    setKeyword(sn);
    setFocusCustomerName(customerName);
    setHighlightedAssetId(assetId);
    setSnPopoverOpen(false);
  };

  const handleExport = async () => {
    if (!canExport) {
      pushToast('当前账号未授予导出权限', 'error');
      return;
    }
    if (remote) {
      try {
        await exportAssets(keyword, brandFilter, statusFilter);
        pushToast('已导出台账', 'success');
      } catch {
        pushToast('导出失败，请核对权限后重试', 'warning');
      }
      return;
    }
    exportSafeCsv(
      '客户资产维保台账',
      [
        '客户公司',
        '关联合同',
        '原厂品牌',
        '产品名称',
        '规格型号',
        'SN码',
        '网关ID',
        '数量',
        '维保开始',
        '维保截止',
        '剩余天数',
        '维保状态',
      ],
      filteredItems.map((a) => {
        const track = computeWarrantyTrack(a.serviceStart, a.serviceEnd, a.status);
        return [
          a.customerName,
          a.contractCode,
          a.brand,
          a.productName,
          a.spec,
          a.snCode,
          a.gatewayId,
          a.qty,
          a.serviceStart,
          a.serviceEnd,
          track.remainDays ?? '-',
          track.status === '即将过保' ? '90天临期' : track.status,
        ];
      })
    );
    pushToast(`已导出 ${filteredItems.length} 条客户资产记录`, 'success');
  };

  const saveAssets = async (save: () => Promise<void>) => {
    if (saving) return;
    if (!cusName || (remote && !customerId)) {
      pushToast('请选择所属客户', 'warning');
      return;
    }
    setSaving(true);
    try {
      await save();
    } catch (error) {
      const duplicate = error instanceof Error && error.message.includes('(409)');
      pushToast(duplicate ? '设备编号已存在，请核对 SN 码和网关 ID' : '资产未保存，请核对后重试', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    if (!serviceStart || !serviceEnd || serviceEnd < serviceStart) {
      pushToast('请核对维保起止日期', 'warning');
      return;
    }
    if (!productName.trim() || !snCode.trim()) {
      pushToast('请填写产品名称与设备 SN 码', 'warning');
      return;
    }
    const saved = await assetChannelApi.upsertCustomerAsset({
      customerId,
      customerName: cusName,
      brand,
      productName: productName.trim(),
      spec: spec.trim() || productName.trim(),
      snCode: snCode.trim(),
      gatewayId: gatewayId.trim() || snCode.trim(),
      qty: Math.max(1, Number(qty) || 1),
      serviceStart: serviceStart || getTodayStr(),
      serviceEnd,
      contractCode: contractCode.trim(),
      remark: remark.trim(),
      contractName: contractName.trim() || undefined,
    });
    if (remote) pushToast('资产已入库', 'success');
    else addCustomerAsset(saved);
    setRemark('');
    setProductName('');
    setSpec('');
    setSnCode('');
    setGatewayId('');
    setContractName('');
    setCreateOpen(false);
    setReloadSeq((n) => n + 1);
  };

  const handleBatchImport = async () => {
    const lines = importRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      pushToast('请输入资产信息', 'warning');
      return;
    }
    let added = 0;
    try {
      for (const line of lines) {
        const [b, prod, sp, sn, end] = line.split(/[,，]/).map((s) => s.trim());
        if (!sn || !prod || !b || !sp || !end) {
          pushToast('请补全每行资产信息', 'warning');
          return;
        }
        const saved = await assetChannelApi.upsertCustomerAsset({
          customerId,
          customerName: cusName,
          brand: b,
          productName: prod,
          spec: sp,
          snCode: sn,
          gatewayId: sn,
          qty: 1,
          serviceStart: getTodayStr(),
          serviceEnd: end,
          contractCode: '',
        });
        if (!remote) addCustomerAsset(saved);
        added += 1;
      }
    } finally {
      if (added) {
        setImportRaw(lines.slice(added).join('\n'));
        setReloadSeq((n) => n + 1);
      }
    }
    if (added > 0) {
      pushToast(`已导入 ${added} 条资产至「${cusName}」`, 'success');
    }
    setImportOpen(false);
  };

  const brandSelectOptions = useMemo(
    () =>
      brands.map((b) => ({
        value: b,
        searchText: b === '全部' ? '全部原厂品牌' : b,
        label:
          b === '全部' ? (
            <span className="text-xs text-slate-700">全部原厂</span>
          ) : (
            <VendorLogo brand={b} size="xs" showName className="text-xs" />
          ),
      })),
    [brands]
  );

  const qrPreviewItems = useMemo(() => filteredItems.slice(0, 6), [filteredItems]);

  // 打开二维码弹窗时为展示设备生成真实扫码报修短链
  useEffect(() => {
    if (!qrOpen || qrPreviewItems.length === 0) return;
    const missing = qrPreviewItems.filter((a) => !qrUrlMap[a.id]);
    if (missing.length === 0) return;
    let cancelled = false;
    setQrGenerating(true);
    void Promise.allSettled(
      missing.map(async (asset) => {
        const res = await createPublicPortalToken({
          scene: 'asset_repair',
          bizId: asset.id,
          bizNo: asset.contractCode || asset.snCode,
          title: `${asset.brand} ${asset.productName}`,
          customerName: asset.customerName,
          vendor: asset.brand,
          snCode: asset.snCode,
          expiresInHours: 24 * 365,
        });
        return { id: asset.id, url: res.data.url };
      })
    )
      .then((results) => {
        if (cancelled) return;
        const next: Record<string, string> = {};
        results.forEach((r) => {
          if (r.status === 'fulfilled' && r.value.url) {
            next[r.value.id] = r.value.url;
          }
        });
        if (Object.keys(next).length > 0) {
          setQrUrlMap((prev) => ({ ...prev, ...next }));
        }
      })
      .finally(() => {
        if (!cancelled) setQrGenerating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [qrOpen, qrPreviewItems, qrUrlMap]);

  const handleCopyRepairUrl = async (assetId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      pushToast('复制失败，请检查剪贴板权限', 'warning');
      return;
    }
    setCopiedQrId(assetId);
    pushToast('已复制设备报修链接', 'info');
    window.setTimeout(() => {
      setCopiedQrId((cur) => (cur === assetId ? null : cur));
    }, 1800);
  };

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {/* 核心指标带（与全站一致：顶层直接进入指标带，手机紧凑 2 列，平板与桌面 4 列一行） */}
      <MetricBand
        cols={4}
        className="!px-3 sm:!px-4 lg:!px-6 [&>div>div]:!grid-cols-2 md:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0 max-md:[&>div>div>div]:!px-3 max-md:[&>div>div>div]:!py-2.5 md:max-lg:[&>div>div>div]:!px-3 md:max-lg:[&>div>div>div]:!py-2.5"
      >
        <MetricTile
          label={brandFilter !== '全部' ? `${brandFilter} 在档资产` : '在档资产'}
          value={activeSummary.totalItems}
          unit="项"
          subLabel={`共 ${activeSummary.totalDevices} 台设备`}
          icon={<HardDrive className="h-3.5 w-3.5" />}
          tone="brand"
          onClick={() => setStatusFilter('全部')}
        />
        <MetricTile
          label="在保运行"
          value={activeSummary.activeCount}
          unit="项"
          subLabel={`占比 ${activeSummary.totalItems ? Math.round((activeSummary.activeCount / activeSummary.totalItems) * 100) : 0}%`}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="emerald"
          active={statusFilter === '在使用'}
          onClick={() => setStatusFilter((prev) => (prev === '在使用' ? '全部' : '在使用'))}
        />
        <MetricTile
          label="90天临期"
          value={activeSummary.expiringCount}
          unit="项"
          badge={activeSummary.expiringCount > 0 && width >= 1280 ? '待续费' : undefined}
          subLabel={activeSummary.expiringCount > 0 ? '90天内到期' : '暂无临期'}
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="amber"
          highlight={activeSummary.expiringCount > 0}
          active={statusFilter === '即将过保'}
          onClick={() => setStatusFilter((prev) => (prev === '即将过保' ? '全部' : '即将过保'))}
        />
        <MetricTile
          label="已过保"
          value={activeSummary.expiredCount}
          unit="项"
          subLabel={activeSummary.expiredCount > 0 ? '已超维保期' : '无过保资产'}
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          tone="rose"
          highlight={activeSummary.expiredCount > 0}
          active={statusFilter === '已过保'}
          onClick={() => setStatusFilter((prev) => (prev === '已过保' ? '全部' : '已过保'))}
        />
      </MetricBand>

      {/* 筛选与动作工具条：手机双行 / 平板紧凑双行 / 桌面单行 */}
      <FilterToolbar className="relative z-30 flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
        {/* 第一行（全端）：SN 反查 + 桌面/平板品牌与动作 */}
        <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-center md:justify-between xl:justify-start">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 md:max-w-none xl:flex-none">
            {/* SN 快速反查输入与结果浮层 */}
            <div ref={snBoxRef} className="relative min-w-0 flex-1 xl:w-64 xl:flex-none">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  aria-label="按 SN、客户或合同号搜索"
                  value={keyword}
                  onChange={(e) => changeQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && !snSearching) {
                      e.preventDefault();
                      void handleSnLookup();
                    }
                  }}
                  placeholder="SN / 客户 / 合同号"
                  className="h-9 w-full rounded-full border border-[#D8E0EB] bg-[#F8FAFC] pl-8 pr-[74px] text-xs text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-[#BAC6D8] focus:border-[#2356D8] focus:bg-white focus:ring-2 focus:ring-[#2356D8]/15 md:h-8"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => {
                      changeQuery('');
                      snBoxRef.current?.querySelector('input')?.focus();
                    }}
                    className="absolute right-[58px] flex h-5 w-5 items-center justify-center text-slate-400 hover:text-slate-700"
                    aria-label="清空"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSnLookup()}
                  disabled={snSearching}
                  title="SN 反查定位"
                  aria-busy={snSearching}
                  className="absolute right-1 inline-flex h-7 items-center gap-1 rounded-full bg-[#EEF3FF] px-2 text-[11px] font-medium text-[#1D46B8] transition hover:bg-[#DCE7FF] md:h-6"
                >
                  {snSearching ? <Loader2 className="h-3 w-3 animate-spin" /> : <Crosshair className="h-3 w-3" />}
                  <span>反查</span>
                </button>
              </div>

              <AnimatePresence>
                {snPopoverOpen && snLookupResult && (
                  <motion.div
                    initial={{ opacity: 0, y: -4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 top-full z-40 mt-1.5 w-[calc(100vw-1.5rem)] max-w-[390px] overflow-hidden rounded-xl border border-[#DCE3EE] bg-white shadow-[0_14px_36px_rgba(15,23,42,0.14)] sm:w-[390px]"
                  >
                    <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-3.5 py-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        SN 反查结果
                        <span className="ml-1.5 tabular-nums text-[#2356D8]">
                          {snLookupResult.matches.length} 条
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label="关闭反查结果"
                        onClick={() => setSnPopoverOpen(false)}
                        className="text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="max-h-72 divide-y divide-[#F1F5F9] overflow-y-auto">
                      {snLookupResult.matches.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-slate-400">
                          未找到匹配「{snLookupResult.query}」的设备 SN 或网关 ID
                        </div>
                      ) : (
                        snLookupResult.matches.slice(0, 6).map((item) => {
                          const track = computeWarrantyTrack(
                            item.serviceStart,
                            item.serviceEnd,
                            item.status
                          );
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() =>
                                handleLocateAsset(item.id, item.customerName, item.snCode)
                              }
                              className="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-[#F5F8FF]"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <VendorLogo brand={item.brand} size="xs" />
                                  <span className="truncate text-xs font-semibold text-slate-900">
                                    {item.customerName}
                                  </span>
                                </div>
                                <div className="truncate text-[11px] text-slate-600">
                                  {item.productName} · <span className="font-mono">{item.spec}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums text-slate-500">
                                  <CodeChip value={item.snCode} copyable={false} />
                                  <span>止 {item.serviceEnd}</span>
                                </div>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                <StatusBadge value={track.status} />
                                <span className="text-[10.5px] font-semibold tabular-nums text-slate-500">
                                  {track.remainLabel}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* 手机端品牌筛选触发键 + 新增 */}
            <div className="flex shrink-0 items-center gap-1.5 md:hidden">
              <button
                type="button"
                onClick={() => setMobileFilterOpen((v) => !v)}
                aria-label="筛选原厂品牌"
                aria-expanded={mobileFilterOpen}
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                  mobileFilterOpen || brandFilter !== '全部'
                    ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                    : 'border-[#D2DCE9] bg-white text-slate-600'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                {brandFilter !== '全部' && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 text-[9.5px] font-bold text-white">
                    1
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setProductName('');
                  setSpec('');
                  setSnCode('');
                  setGatewayId('');
                  setRemark('');
                  setContractName('');
                  if (remote) setContractCode('');
                  setCreateOpen(true);
                }}
                className="oa-btn-brand h-9 px-3 text-xs whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新增</span>
              </button>
            </div>
          </div>

          {/* 维保状态切换（手机等宽铺满，平板紧凑，桌面同行） */}
          <div className="flex md:hidden xl:flex">
            <SegmentedTabs
              layoutId="asset-warranty-status-tabs"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as '全部' | AssetWarrantyStatus)}
              className="w-full justify-between !flex-nowrap [&>button]:flex-1 [&>button]:!px-1.5 xl:w-auto xl:[&>button]:flex-none xl:[&>button]:!px-2.5"
              options={[
                { value: '全部', label: '全部', count: statusTabSummary.totalItems },
                { value: '在使用', label: '在保', count: statusTabSummary.activeCount },
                { value: '即将过保', label: '90天临期', count: statusTabSummary.expiringCount },
                { value: '已过保', label: '已过保', count: statusTabSummary.expiredCount },
              ]}
            />
          </div>

          {/* 平板/桌面端原厂品牌内联筛选 + 平板端第一行动作按钮 */}
          <div className="hidden shrink-0 items-center gap-2 md:flex">
            <Select
              value={brandFilter}
              onChange={setBrandFilter}
              size="small"
              className="w-[128px] xl:w-[136px]"
              style={{ height: 32 }}
              options={brandSelectOptions}
              popupMatchSelectWidth={168}
            />
          </div>

          {/* 手机端折叠扩展筛选与批量操作区 */}
          <AnimatePresence initial={false}>
            {mobileFilterOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden md:hidden"
              >
                <div className="space-y-2.5 border-t border-[#EDF2F7] pt-2.5">
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-[11px] font-medium text-slate-500">原厂品牌</span>
                    <Select
                      value={brandFilter}
                      onChange={setBrandFilter}
                      size="small"
                      className="flex-1"
                      style={{ height: 34 }}
                      options={brandSelectOptions}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileFilterOpen(false);
                        setImportOpen(true);
                      }}
                      className="oa-btn-ghost h-9 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5 text-[#2356D8]" />
                      批量导入
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileFilterOpen(false);
                        setQrOpen(true);
                      }}
                      className="oa-btn-ghost h-9 text-xs"
                    >
                      <QrCode className="h-3.5 w-3.5 text-slate-600" />
                      打印二维码
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileFilterOpen(false);
                        if (remote) pushToast('请在客户档案办理交接', 'warning');
                        else setOwnerModalOpen(true);
                      }}
                      className="oa-btn-ghost h-9 text-xs"
                    >
                      <UserCog className="h-3.5 w-3.5 text-slate-600" />
                      移交负责人
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileFilterOpen(false);
                        handleExport();
                      }}
                      className={`oa-btn-ghost h-9 text-xs ${!canExport ? 'opacity-50' : ''}`}
                    >
                      <Download className="h-3.5 w-3.5 text-[#0F8A5F]" />
                      导出台账
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 平板端第二行（状态 tabs + 动作）与桌面端右侧动作 */}
        <div className="hidden items-center justify-between gap-2 md:flex xl:shrink-0">
          <div className="xl:hidden">
            <SegmentedTabs
              layoutId="asset-warranty-status-tabs-md"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as '全部' | AssetWarrantyStatus)}
              className="!flex-nowrap [&>button]:!px-2.5"
              options={[
                { value: '全部', label: '全部', count: statusTabSummary.totalItems },
                { value: '在使用', label: '在保', count: statusTabSummary.activeCount },
                { value: '即将过保', label: '90天临期', count: statusTabSummary.expiringCount },
                { value: '已过保', label: '已过保', count: statusTabSummary.expiredCount },
              ]}
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div ref={moreRef} className="relative">
              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                className={`oa-btn-ghost h-8 px-2.5 text-xs ${
                  moreOpen ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]' : ''
                }`}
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
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#F0F7FF] hover:text-[#1D4ED8]"
                    >
                      <DuoImportCloudIcon className="h-4 w-4 shrink-0" />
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
                        if (remote) pushToast('请在客户档案办理交接', 'warning');
                        else setOwnerModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#F3F6FA] hover:text-slate-900"
                    >
                      <UserCog className="h-3.5 w-3.5 text-slate-500" />
                      移交负责人
                    </button>
                    <div className="my-1 h-px bg-[#EDF2F7]" />
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        handleExport();
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition hover:bg-[#F0FDF9] ${
                        canExport ? 'text-slate-700 hover:text-[#047857]' : 'text-slate-400'
                      }`}
                    >
                      <DuoExportDocIcon className="h-4 w-4 shrink-0" />
                      导出台账
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => {
                setProductName('');
                setSpec('');
                setSnCode('');
                setGatewayId('');
                setRemark('');
                setContractName('');
                if (remote) setContractCode('');
                setCreateOpen(true);
              }}
              className="oa-btn-brand h-8 px-3 text-xs whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              新增资产
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 资产维保台账内容区（含远端首次加载骨架屏） */}
      {assetsLoading && remote && remoteAllResult === null && remoteFilteredResult === null ? (
        <div className="mx-3 my-4 space-y-3 sm:mx-4 lg:mx-6" aria-busy="true">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
            <div className="h-4 w-32 animate-pulse rounded bg-slate-200/80" />
            <div className="mt-3 h-2 w-full animate-pulse rounded-full bg-slate-100" />
          </div>
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] px-4 py-3.5 last:border-b-0">
                <div className="space-y-1.5">
                  <div className="h-4 w-48 animate-pulse rounded bg-slate-200/80" />
                  <div className="h-3 w-32 animate-pulse rounded bg-slate-100" />
                </div>
                <div className="h-5 w-16 animate-pulse rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      ) : remote && !remoteAllResult && !remoteFilteredResult ? (
        <div role="alert" className="mx-3 my-4 flex items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-white p-8 text-sm text-slate-600 sm:mx-4 lg:mx-6">
          资产加载失败
          <button type="button" onClick={() => setReloadSeq((n) => n + 1)} className="oa-btn-ghost h-8 text-xs">重新加载</button>
        </div>
      ) : (
        <AssetWarrantyLedger
          groups={groupedAssets}
          totalCount={filteredItems.length}
          totalUnfilteredCount={totalUnfilteredItems}
          allAssets={filteredItems}
          autoExpand={hasActiveFilter}
          activeBrand={brandFilter}
          onSelectBrand={setBrandFilter}
          activeStatus={statusFilter}
          onSelectStatus={setStatusFilter}
          highlightedAssetId={highlightedAssetId}
          focusCustomerName={groupedAssets.find(g => g.customerName === focusCustomerName)?.key ?? null}
          onClearFilters={() => {
            setKeyword('');
            setBrandFilter('全部');
            setStatusFilter('全部');
            setHighlightedAssetId(null);
            setFocusCustomerName(null);
          }}
          onRenewAsset={(asset) => {
            pushToast(`正在前往续费看板定位「${asset.customerName}」`, 'info');
            navigate(`/application/operation/renewProjectManage?q=${encodeURIComponent(asset.customerName)}`);
          }}
        />
      )}

      {/* 新增客户资产弹窗 */}
      <Modal
        open={createOpen}
        onClose={() => { if (!saving) setCreateOpen(false); }}
        title="新增客户资产设备"
        icon={<HardDrive className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={saving} onClick={() => setCreateOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" disabled={saving} onClick={() => void saveAssets(handleCreate)} className="oa-btn-brand text-xs">
              {saving ? '保存中…' : '保存入库'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">所属客户</label>
            <Select
              showSearch
              aria-label="所属客户"
              placeholder="请选择客户"
              value={cusName || undefined}
              onChange={setCusName}
              className="w-full"
              optionFilterProp="label"
              options={customerNameOptions}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">关联合同编号</label>
              <input
                value={contractCode}
                onChange={(e) => setContractCode(e.target.value)}
                placeholder="XSHT-202612-0612"
                className="oa-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">合同名称</label>
              <input
                value={contractName}
                onChange={(e) => setContractName(e.target.value)}
                placeholder="选填合同摘要"
                className="oa-input"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">原厂品牌</label>
              <Select
                value={brand}
                onChange={setBrand}
                className="w-full"
                options={COMMON_BRANDS.map((b) => ({
                  value: b,
                  label: <VendorLogo brand={b} size="xs" showName />,
                }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">数量</label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
                className="oa-input tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">产品名称 *</label>
              <input
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="如：下一代应用防火墙"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">规格型号</label>
              <input
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder="如：AF-2000-FH2130B"
                className="oa-input font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">设备 SN 码 *</label>
              <input
                value={snCode}
                onChange={(e) => setSnCode(e.target.value)}
                placeholder="输入设备序列号"
                className="oa-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">网关 ID</label>
              <input
                value={gatewayId}
                onChange={(e) => setGatewayId(e.target.value)}
                placeholder="留空默认同 SN 码"
                className="oa-input font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">维保开始日期</label>
              <input
                type="date"
                value={serviceStart}
                onChange={(e) => setServiceStart(e.target.value)}
                className="oa-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">维保截止日期</label>
              <input
                type="date"
                value={serviceEnd}
                onChange={(e) => setServiceEnd(e.target.value)}
                className="oa-input tabular-nums"
              />
            </div>
          </div>
          <label className="block font-medium text-slate-600">
            备注
            <input className="oa-input mt-1" placeholder="填写设备备注" value={remark} onChange={(e) => setRemark(e.target.value)} />
          </label>
        </div>
      </Modal>

      {/* 批量导入客户资产弹窗 */}
      <Modal
        open={importOpen}
        onClose={() => { if (!saving) setImportOpen(false); }}
        title="批量导入客户资产"
        icon={<Upload className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={saving} onClick={() => setImportOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveAssets(handleBatchImport)}
              className="oa-btn-brand text-xs"
            >
              {saving ? '导入中…' : '确认导入'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">目标客户</label>
            <Select
              showSearch
              aria-label="目标客户"
              placeholder="请选择客户"
              value={cusName || undefined}
              onChange={setCusName}
              className="w-full"
              optionFilterProp="label"
              options={customerNameOptions}
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">
              每行一台，依次填写品牌、产品名称、规格型号、SN 码、维保截止日
            </label>
            <textarea
              aria-label="批量导入资产"
              placeholder="深信服,下一代防火墙,AF-2000,SN001,2028-12-31"
              rows={4}
              value={importRaw}
              onChange={(e) => setImportRaw(e.target.value)}
              className="oa-input font-mono text-[11px]"
            />
          </div>
        </div>
      </Modal>

      {/* 打印资产扫码报修二维码标签弹窗（真可扫 ISO QR 矢量码） */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title="资产扫码报修标签"
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
            {qrPreviewItems.length} 张
          </span>
        }
        icon={<QrCode className="h-4 w-4" />}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button type="button" onClick={() => setQrOpen(false)} className="oa-btn-ghost text-xs active:scale-[0.98]">
              关闭
            </button>
            <button
              type="button"
              disabled={qrGenerating || !qrPreviewItems.length || qrPreviewItems.some((asset) => !qrUrlMap[asset.id])}
              onClick={() => {
                window.print();
                pushToast('已调起标签打印预览', 'success');
              }}
              className="oa-btn-brand text-xs active:scale-[0.98] disabled:opacity-45"
            >
              <Printer className="h-3.5 w-3.5" />
              {qrGenerating ? '生成中…' : '打印贴纸'}
            </button>
          </>
        }
      >
        {qrPreviewItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            当前筛选下暂无可打印的资产设备
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            {qrPreviewItems.map((a) => {
              const repairUrl = qrUrlMap[a.id];
              const track = computeWarrantyTrack(a.serviceStart, a.serviceEnd, a.status as AssetWarrantyStatus);
              return (
                <div
                  key={a.id}
                  className="flex items-start gap-3 rounded-xl border border-[#DCE3EE] bg-white p-3"
                >
                  <div className="flex h-[92px] w-[92px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E2E8F0] bg-white p-1">
                    {repairUrl ? (
                      <QrMatrixSvg
                        value={repairUrl}
                        size={84}
                        eccLevel="M"
                        quietZone={4}
                        title={`${a.productName} 扫码报修二维码`}
                      />
                    ) : qrGenerating ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#2356D8]" />
                    ) : (
                      <span className="text-xs text-[#B45309]" role="alert">生成失败</span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
                    <div className="space-y-0.5">
                      <div className="truncate font-bold text-slate-900" title={a.customerName}>
                        {a.customerName}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                        <VendorLogo brand={a.brand} size="xs" />
                        <span className="truncate">{a.productName}</span>
                      </div>
                      <div className="truncate font-mono text-[10.5px] font-semibold text-[#1D46B8] tabular-nums">
                        SN {a.snCode}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10.5px] tabular-nums">
                        <span
                          className={`font-medium ${
                            track.status === '已过保'
                              ? 'text-[#DC2626]'
                              : track.status === '即将过保'
                              ? 'text-[#B45309]'
                              : 'text-[#0F8A5F]'
                          }`}
                        >
                          止 {a.serviceEnd}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-400">{track.remainLabel}</span>
                      </div>
                    </div>
                    {repairUrl && (
                      <div className="flex items-center gap-1.5 pt-0.5 print:hidden">
                        <button
                          type="button"
                          onClick={() => void handleCopyRepairUrl(a.id, repairUrl)}
                          className="inline-flex h-6 items-center gap-1 rounded-md border border-[#DCE4F0] bg-[#FAFBFD] px-2 text-[10.5px] font-medium text-slate-600 transition hover:border-[#93B4FD] hover:text-[#1D46B8]"
                        >
                          {copiedQrId === a.id ? (
                            <>
                              <Check className="h-3 w-3 text-[#0F8A5F]" />
                              <span className="text-[#0F8A5F]">已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              复制链接
                            </>
                          )}
                        </button>
                        <a
                          href={repairUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-[#2356D8] hover:bg-[#EEF3FF]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          预览
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      {/* 移交资产负责人弹窗 */}
      <Modal
        open={ownerModalOpen}
        onClose={() => setOwnerModalOpen(false)}
        title="移交客户资产负责人"
        icon={<UserCog className="h-4 w-4" />}
        footer={
          <>
            <button
              type="button"
              onClick={() => setOwnerModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!ownerCustomer || !nextOwner || !visibleAssets.some((a) => a.customerName === ownerCustomer)}
              onClick={() => {
                const targetIds = visibleAssets
                  .filter((a) => a.customerName === ownerCustomer)
                  .map((a) => a.id);
                updateCustomerAssetsOwner(targetIds, nextOwner);
                setOwnerModalOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              确认移交
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">选择客户</label>
            <Select
              showSearch
              aria-label="选择客户"
              value={ownerCustomer || undefined}
              placeholder="请选择客户"
              onChange={setOwnerCustomer}
              className="w-full"
              optionFilterProp="label"
              options={customerNameOptions}
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">接收负责人</label>
            <Select
              showSearch
              aria-label="接收负责人"
              value={nextOwner || undefined}
              placeholder="请选择接收负责人"
              onChange={setNextOwner}
              className="w-full"
              optionFilterProp="label"
              options={activeStaff.map((emp) => ({
                value: emp.name,
                label: `${emp.name}（${emp.deptName || emp.deptId}）`,
              }))}
            />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
