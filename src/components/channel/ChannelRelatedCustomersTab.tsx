import React, { useCallback, useEffect, useRef, useState } from 'react';
import { InputNumber, Select } from 'antd';
import { motion } from 'framer-motion';
import {
  CalendarCheck2,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileText,
  Layers,
  Link2,
  Loader2,
  Package,
  Plus,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { SearchPillInput, SegmentedTabs, TableSkeletonRows } from '@/components/ui/StripeKit';
import { TableEmptyState } from '@/components/ui/TableKit';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import {
  assetChannelApi,
  AVAILABLE_CUSTOMERS_POOL,
  type ChannelCustomerContractRecord,
  type ChannelRelatedCustomerRecord,
} from '@/services/api/assetChannel.api';

interface ChannelRelatedCustomersTabProps {
  partnerId: string;
  canManage?: boolean;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
  onChanged?: () => void;
}

const RELATION_OPTIONS: ChannelRelatedCustomerRecord['relationStrength'][] = [
  '战略深度',
  '核心稳固',
  '常规合作',
  '待加强',
];

const OPS_STATUS_OPTIONS: ChannelRelatedCustomerRecord['opsStatus'][] = [
  '在营',
  '重点攻坚',
  '维保续费',
  '流失预警',
];

function fmtWan(n: number): string {
  return n > 0 ? `¥${n.toLocaleString('zh-CN')}万` : '-';
}

export const ChannelRelatedCustomersTab: React.FC<ChannelRelatedCustomersTabProps> = ({
  partnerId,
  canManage = true,
  onToast,
  onChanged,
}) => {
  const [subView, setSubView] = useState<'info' | 'ops' | 'scenario'>('info');
  const [continuousOnly, setContinuousOnly] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 220);
  const [rows, setRows] = useState<ChannelRelatedCustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [contractErrors, setContractErrors] = useState<Record<string, boolean>>({});
  const [autoLinking, setAutoLinking] = useState(false);

  const [expandedCustomers, setExpandedCustomers] = useState<Record<string, boolean>>({});
  const [contractsByCustomer, setContractsByCustomer] = useState<
    Record<string, ChannelCustomerContractRecord[]>
  >({});
  const [loadingContracts, setLoadingContracts] = useState<Record<string, boolean>>({});
  const [expandedContracts, setExpandedContracts] = useState<Record<string, boolean>>({});
  const loadSeqRef = useRef(0);

  const [modalMode, setModalMode] = useState<'link' | 'create' | 'edit' | null>(null);
  const [targetCustomerId, setTargetCustomerId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerIndustry, setNewCustomerIndustry] = useState('政企行业集成');
  const [relationStrength, setRelationStrength] =
    useState<ChannelRelatedCustomerRecord['relationStrength']>('核心稳固');
  const [opsStatus, setOpsStatus] = useState<ChannelRelatedCustomerRecord['opsStatus']>('在营');
  const [onsiteVisits, setOnsiteVisits] = useState(4);
  const [remark, setRemark] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setExpandedCustomers({});
    setExpandedContracts({});
    setLoadingContracts({});
    setContractErrors({});
    setContractsByCustomer({});
  }, [partnerId]);

  const loadCustomers = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await assetChannelApi.listChannelRelatedCustomers(partnerId, {
        continuous3Years: continuousOnly,
        keyword: debouncedKeyword,
      });
      if (seq === loadSeqRef.current) {
        setRows(res.items);
        setLoadFailed(res.source === 'fallback');
      }
    } catch (err) {
      if (seq === loadSeqRef.current) {
        setRows([]);
        setLoadFailed(true);
        onToast(err instanceof Error ? err.message : '加载关联客户失败', 'error');
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [partnerId, continuousOnly, debouncedKeyword, onToast]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const toggleCustomer = async (customerId: string, retry = false) => {
    const nextOpen = retry || !expandedCustomers[customerId];
    setExpandedCustomers((prev) => ({ ...prev, [customerId]: nextOpen }));
    const cacheKey = `${partnerId}:${customerId}`;
    if (nextOpen && (!contractsByCustomer[cacheKey] || retry) && !loadingContracts[cacheKey]) {
      setContractErrors((prev) => ({ ...prev, [cacheKey]: false }));
      setLoadingContracts((prev) => ({ ...prev, [cacheKey]: true }));
      try {
        const res = await assetChannelApi.listChannelCustomerContracts(partnerId, customerId);
        setContractsByCustomer((prev) => ({ ...prev, [cacheKey]: res.items }));
        setContractErrors((prev) => ({ ...prev, [cacheKey]: res.source === 'fallback' }));
      } catch (err) {
        setContractErrors((prev) => ({ ...prev, [cacheKey]: true }));
        onToast(err instanceof Error ? err.message : '加载合同明细失败', 'error');
      } finally {
        setLoadingContracts((prev) => ({ ...prev, [cacheKey]: false }));
      }
    }
  };

  const toggleContract = (contractId: string) => {
    setExpandedContracts((prev) => ({ ...prev, [contractId]: !prev[contractId] }));
  };

  const openEditModal = (row: ChannelRelatedCustomerRecord) => {
    setModalMode('edit');
    setTargetCustomerId(row.customerId);
    setRelationStrength(row.relationStrength);
    setOpsStatus(row.opsStatus);
    setOnsiteVisits(row.onsiteVisitCount);
    setRemark(row.remark || '');
  };

  const unlinkedPool = AVAILABLE_CUSTOMERS_POOL.filter(
    (c) => !rows.some((r) => r.customerId === c.customerId)
  );

  const openLinkModal = () => {
    setModalMode('link');
    setTargetCustomerId(unlinkedPool[0]?.customerId || '');
    setRelationStrength('常规合作');
    setOpsStatus('在营');
    setOnsiteVisits(2);
    setRemark('');
  };

  const openCreateModal = () => {
    setModalMode('create');
    setNewCustomerName('');
    setNewCustomerIndustry('政企行业集成');
    setRelationStrength('常规合作');
    setOpsStatus('在营');
    setOnsiteVisits(1);
    setRemark('');
  };

  const handleAutoLink = async () => {
    if (autoLinking) return;
    setAutoLinking(true);
    try {
      const added = await assetChannelApi.autoLinkChannelCustomers(partnerId);
      if (added > 0) {
        onToast(`已根据成交记录自动关联 ${added} 家终端客户`, 'success');
        await loadCustomers();
        onChanged?.();
      } else {
        onToast('当前所有可匹配终端客户均已关联', 'info');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '自动关联失败', 'error');
    } finally {
      setAutoLinking(false);
    }
  };

  const handleSaveRelation = async () => {
    if (saving) return;
    if (modalMode === 'create' && !newCustomerName.trim()) {
      onToast('请输入终端客户名称', 'warning');
      return;
    }
    if (modalMode !== 'create' && !targetCustomerId) return;
    setSaving(true);
    try {
      const poolItem = AVAILABLE_CUSTOMERS_POOL.find((c) => c.customerId === targetCustomerId);
      const effectiveId = modalMode === 'create' ? `cus-custom-${Date.now()}` : targetCustomerId;
      await assetChannelApi.updateChannelCustomerRelation(partnerId, {
        customerId: effectiveId,
        customerName:
          modalMode === 'create'
            ? newCustomerName.trim()
            : modalMode === 'link'
            ? poolItem?.customerName
            : undefined,
        industry: modalMode === 'create' ? newCustomerIndustry : poolItem?.industry,
        region: poolItem?.region || '华南大区',
        relationStrength,
        opsStatus,
        onsiteVisitCount: onsiteVisits,
        remark,
      });
      onToast(
        modalMode === 'create'
          ? '已新增并关联终端客户'
          : modalMode === 'link'
          ? '已关联终端客户'
          : '已更新渠道客情记录',
        'success'
      );
      setModalMode(null);
      await loadCustomers();
      onChanged?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存客户关系失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const total2026 = rows.reduce((s, r) => s + r.sales2026, 0);

  return (
    <div className="space-y-3">
      {/* 单行筛选与操作工具条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="channel-rel-cust-subview"
            value={subView}
            onChange={(v) => setSubView(v as 'info' | 'ops' | 'scenario')}
            options={[
              { value: 'info', label: '客户信息' },
              { value: 'ops', label: '客户运营' },
              { value: 'scenario', label: '客户业务场景' },
            ]}
          />
          <button
            type="button"
            aria-pressed={continuousOnly}
            onClick={() => setContinuousOnly((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition ${
              continuousOnly
                ? 'border-[#2356D8] bg-[#2356D8] text-white'
                : 'border-[#C7D8FE] bg-[#EEF3FF] text-[#2356D8] hover:bg-[#DCE7FE]'
            }`}
          >
            <CalendarCheck2 className="h-3.5 w-3.5" />
            <span>三年持续有合作</span>
          </button>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜终端客户 / 行业 / 客情"
            widthClass="w-44 sm:w-52"
          />
          <span className="text-[11.5px] tabular-nums text-slate-500">
            <strong className="text-slate-900">{rows.length}</strong> 家 · 2026 合计{' '}
            <strong className="text-[#2356D8]">¥{total2026.toLocaleString('zh-CN')}万</strong>
          </span>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={openCreateModal} className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs">
              <Plus className="h-3.5 w-3.5" />
              新增客户
            </button>
            <button
              type="button"
              disabled={unlinkedPool.length === 0}
              title={unlinkedPool.length === 0 ? '所有候选客户均已关联' : undefined}
              onClick={openLinkModal}
              className="oa-btn-brand h-8 whitespace-nowrap px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Link2 className="h-3.5 w-3.5" />
              关联客户
            </button>
            <button
              type="button"
              disabled={autoLinking}
              onClick={() => void handleAutoLink()}
              className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs disabled:opacity-45"
            >
              {autoLinking ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" /> : <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />}
              {autoLinking ? '关联中...' : '自动关联'}
            </button>
          </div>
        )}
      </div>

      {/* 三级下钻表格：客户 → 渠道名下合同 → 合同产品明细 */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {loadFailed && (
          <div role="alert" className="flex items-center justify-between gap-2 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            关联客户未能更新
            <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => void loadCustomers()}>重新加载</button>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] font-semibold text-slate-500">
                <th className="w-8 px-2.5 py-2.5" />
                <th className="sticky left-0 bg-[#F8FAFC] px-3 py-2.5">终端客户</th>
                <th className="px-2.5 py-2.5 text-right">2024年</th>
                <th className="px-2.5 py-2.5 text-right">2025年</th>
                <th className="px-2.5 py-2.5 text-right">2026年</th>
                <th className="px-2.5 py-2.5 text-right">同比</th>
                <th className="px-2.5 py-2.5">客情强弱</th>
                <th className="px-2.5 py-2.5 text-center">上门</th>
                <th className="px-2.5 py-2.5">状态</th>
                <th className="px-3 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {loading ? (
                <TableSkeletonRows cols={10} rows={4} />
              ) : rows.length === 0 ? (
                <TableEmptyState
                  colSpan={10}
                  title="暂无符合条件的关联客户"
                  onReset={
                    keyword || continuousOnly
                      ? () => {
                          setKeyword('');
                          setContinuousOnly(false);
                        }
                      : undefined
                  }
                />
              ) : (
                rows.map((row) => {
                  const cacheKey = `${partnerId}:${row.customerId}`;
                  const isOpen = Boolean(expandedCustomers[row.customerId]);
                  const isLoadingCt = Boolean(loadingContracts[cacheKey]);
                  const contracts = contractsByCustomer[cacheKey] || [];
                  return (
                    <React.Fragment key={row.customerId}>
                      <tr
                        onClick={() => void toggleCustomer(row.customerId)}
                        className={`cursor-pointer transition-colors hover:bg-[#F7F9FC] ${
                          isOpen ? 'bg-[#EEF3FF]/45' : ''
                        }`}
                      >
                        <td className="px-2.5 py-2.5 text-slate-400">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-[#2356D8]" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </td>
                        <td className={`sticky left-0 max-w-[200px] px-3 py-2.5 shadow-[1px_0_0_#E2E8F0] ${isOpen ? 'bg-[#EEF3FF]' : 'bg-white'}`}>
                          <div className="flex items-center gap-1.5">
                            <button type="button" aria-expanded={isOpen} className="min-w-0 break-words rounded text-left font-semibold text-slate-900 hover:text-[#2356D8]">{row.customerName}</button>
                            {row.continuous3Years && (
                              <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#2356D8]">
                                三年连续
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {subView === 'scenario'
                              ? `${row.industry} · 核心场景：${row.remark || '边界加固与终端合规'}`
                              : subView === 'ops'
                              ? `${row.region} · 客情 ${row.relationStrength} · 上门 ${row.onsiteVisitCount} 次`
                              : `${row.industry} · ${row.contractCount} 份渠道合同`}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-600">
                          {fmtWan(row.sales2024)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-700">
                          {fmtWan(row.sales2025)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                          {fmtWan(row.sales2026)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right tabular-nums">
                          <span
                            className={`inline-flex items-center gap-0.5 font-semibold ${
                              row.yoyGrowthPct >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                            }`}
                          >
                            {row.yoyGrowthPct >= 0 ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {row.yoyGrowthPct >= 0 ? '+' : ''}
                            {row.yoyGrowthPct}%
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5">
                          <StatusBadge value={row.relationStrength} />
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-semibold tabular-nums text-slate-700">
                          {row.onsiteVisitCount} 次
                        </td>
                        <td className="px-2.5 py-2.5">
                          <StatusBadge value={row.opsStatus} />
                        </td>
                        <td
                          className="px-3 py-2.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canManage ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="text-[11.5px] font-medium text-[#2356D8] hover:underline"
                            >
                              更新客情
                            </button>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      </tr>

                      {/* 二级手风琴：该客户在当前渠道名下的销售合同（单层细分割线 + 左侧钴蓝引导条） */}
                      {isOpen && (
                        <tr>
                          <td colSpan={10} className="bg-[#F7F9FC] p-0">
                            <motion.div
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                              className="border-l-[3px] border-[#2356D8] px-4 py-2.5"
                            >
                              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                                <FileText className="h-3.5 w-3.5 text-[#2356D8]" />
                                <span>本渠道名下销售合同</span>
                              </div>
                              {contractErrors[cacheKey] && (
                                <div role="alert" className="flex items-center gap-2 py-2 text-xs text-[#B45309]">
                                  合同明细未能更新
                                  <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => void toggleCustomer(row.customerId, true)}>重新加载</button>
                                </div>
                              )}
                              {contracts.length === 0 ? (
                                <div className="py-3 text-center text-[11.5px] text-slate-400">
                                  {isLoadingCt ? '正在加载合同记录…' : !contractErrors[cacheKey] && '暂无本渠道签约合同记录'}
                                </div>
                              ) : (
                                <table className="w-full border-collapse text-left text-[11.5px]">
                                  <thead>
                                    <tr className="border-b border-[#DCE3EE] text-[10.5px] text-slate-500">
                                      <th className="w-7 px-2 py-2" />
                                      <th className="px-2.5 py-2">合同编号</th>
                                      <th className="px-2.5 py-2">原厂品牌</th>
                                      <th className="px-2.5 py-2">合同/项目类型</th>
                                      <th className="px-2.5 py-2">服务类型</th>
                                      <th className="px-2.5 py-2 text-right">合同金额</th>
                                      <th className="px-2.5 py-2">服务到期日</th>
                                      <th className="px-2.5 py-2">续费状态</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#E2E8F0]/80">
                                    {contracts.map((ct) => {
                                      const ctOpen = Boolean(expandedContracts[ct.id]);
                                      return (
                                        <React.Fragment key={ct.id}>
                                          <tr
                                            onClick={() => toggleContract(ct.id)}
                                            className={`cursor-pointer transition-colors hover:bg-white ${
                                              ctOpen ? 'bg-white' : ''
                                            }`}
                                          >
                                            <td className="px-2 py-2 text-slate-400">
                                              {ctOpen ? (
                                                <ChevronDown className="h-3.5 w-3.5 text-[#2356D8]" />
                                              ) : (
                                                <ChevronRight className="h-3.5 w-3.5" />
                                              )}
                                            </td>
                                            <td className="px-2.5 py-2 font-mono font-semibold text-slate-800">
                                              <button type="button" aria-expanded={ctOpen} className="rounded text-left hover:text-[#2356D8] hover:underline">{ct.contractNo}</button>
                                            </td>
                                            <td className="px-2.5 py-2">
                                              <VendorLogo brand={ct.brand} size="xs" variant="pill" />
                                            </td>
                                            <td className="px-2.5 py-2 text-slate-700">
                                              {ct.contractType} · {ct.projectType}
                                            </td>
                                            <td className="px-2.5 py-2 text-slate-600">{ct.serviceType}</td>
                                            <td className="px-2.5 py-2 text-right font-semibold tabular-nums text-slate-900">
                                              ¥{ct.amount.toLocaleString('zh-CN')}万
                                            </td>
                                            <td className="px-2.5 py-2 tabular-nums text-slate-600">
                                              {ct.serviceEnd}
                                            </td>
                                            <td className="px-2.5 py-2">
                                              <StatusBadge value={ct.isRenewed ? '已完成' : '待跟进'} />
                                            </td>
                                          </tr>

                                          {/* 三级展开：合同内产品线/型号/数量/含税总价/服务方式 */}
                                          {ctOpen && (
                                            <tr>
                                              <td colSpan={8} className="bg-white/90 px-6 py-2.5">
                                                <div className="mb-1.5 flex items-center gap-1 text-[10.5px] font-semibold text-slate-500">
                                                  <Package className="h-3 w-3 text-[#0E7490]" />
                                                  <span>合同产品配置明细</span>
                                                </div>
                                                <table className="w-full border-collapse text-[11px]">
                                                  <thead>
                                                    <tr className="border-b border-[#E2E8F0] text-slate-400">
                                                      <th className="py-1 pr-3 text-left font-medium">产品线</th>
                                                      <th className="py-1 pr-3 text-left font-medium">产品型号</th>
                                                      <th className="py-1 pr-3 text-right font-medium">数量</th>
                                                      <th className="py-1 pr-3 text-right font-medium">含税总价</th>
                                                      <th className="py-1 text-left font-medium">服务方式</th>
                                                    </tr>
                                                  </thead>
                                                  <tbody className="divide-y divide-[#EDF2F7] text-slate-700">
                                                    {ct.items.map((it) => (
                                                      <tr key={it.id}>
                                                        <td className="py-1.5 pr-3 font-medium text-slate-800">{it.productLine}</td>
                                                        <td className="py-1.5 pr-3 font-mono text-slate-600">{it.productModel}</td>
                                                        <td className="py-1.5 pr-3 text-right tabular-nums">{it.qty.toLocaleString('zh-CN')}</td>
                                                        <td className="py-1.5 pr-3 text-right font-semibold tabular-nums text-[#2356D8]">
                                                          ¥{it.taxTotalPrice.toLocaleString('zh-CN')}万
                                                        </td>
                                                        <td className="py-1.5 text-slate-600">{it.serviceMode}</td>
                                                      </tr>
                                                    ))}
                                                  </tbody>
                                                </table>
                                              </td>
                                            </tr>
                                          )}
                                        </React.Fragment>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              )}
                            </motion.div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 新增客户 / 关联客户 / 更新客情弹窗 */}
      <Modal
        open={Boolean(modalMode)}
        onClose={() => !saving && setModalMode(null)}
        title={
          modalMode === 'create'
            ? '新增并关联终端客户'
            : modalMode === 'link'
            ? '关联终端客户'
            : '更新渠道客情'
        }
        icon={<Layers className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={saving} onClick={() => setModalMode(null)} className="oa-btn-ghost text-xs">取消</button>
            <button
              type="button"
              disabled={saving || (modalMode === 'create' ? !newCustomerName.trim() : !targetCustomerId)}
              onClick={() => void handleSaveRelation()}
              className="oa-btn-primary text-xs"
            >
              {saving ? '保存中...' : '确认保存'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {modalMode === 'create' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">终端客户名称 *</label>
                <input
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  aria-label="客户企业全称"
                  placeholder="输入客户企业全称"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">所属行业</label>
                <input
                  value={newCustomerIndustry}
                  onChange={(e) => setNewCustomerIndustry(e.target.value)}
                  aria-label="客户行业"
                  placeholder="例如：高端制造 / 医疗卫生"
                  className="oa-input"
                />
              </div>
            </div>
          )}
          {modalMode === 'link' && (
            <div>
              <label className="mb-1 block font-medium text-slate-600">选择未关联终端客户</label>
              <Select
                showSearch
                aria-label="未关联终端客户"
                value={targetCustomerId || undefined}
                onChange={setTargetCustomerId}
                className="w-full"
                optionFilterProp="label"
                placeholder="选择终端客户"
                options={unlinkedPool.map((c) => ({ value: c.customerId, label: `${c.customerName}（${c.industry}）` }))}
              />
            </div>
          )}
          {modalMode === 'edit' && (
            <div>
              <label className="mb-1 block font-medium text-slate-600">终端客户</label>
              <Select
                showSearch
                aria-label="终端客户"
                value={targetCustomerId}
                onChange={(val) => {
                  const found = rows.find((r) => r.customerId === val);
                  setTargetCustomerId(val);
                  if (found) {
                    setRelationStrength(found.relationStrength);
                    setOpsStatus(found.opsStatus);
                    setOnsiteVisits(found.onsiteVisitCount);
                    setRemark(found.remark || '');
                  }
                }}
                className="w-full"
                optionFilterProp="label"
                options={rows.map((r) => ({ value: r.customerId, label: `${r.customerName}（${r.industry}）` }))}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">客情强弱</label>
              <Select aria-label="客情强弱" value={relationStrength} onChange={setRelationStrength} className="w-full" options={RELATION_OPTIONS.map((v) => ({ value: v, label: v }))} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">客户运营状态</label>
              <Select aria-label="运营状态" value={opsStatus} onChange={setOpsStatus} className="w-full" options={OPS_STATUS_OPTIONS.map((v) => ({ value: v, label: v }))} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">累计上门拜访次数</label>
            <InputNumber aria-label="上门次数" min={0} max={999} value={onsiteVisits} onChange={(v) => setOnsiteVisits(Number(v) || 0)} className="w-full" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">客情备注</label>
            <textarea aria-label="客户关系备注" rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="记录关键决策链进展或续费计划" className="oa-input min-h-[60px] resize-none py-2" />
          </div>
        </div>
      </Modal>
    </div>
  );
};
