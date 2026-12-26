import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, FileText, Plus, Trash2 } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { STANDARD_PRODUCT_CATALOG } from '@/mock/hubSeedData';
import { useOAStore } from '@/store/OAStoreContext';
import type { EquipmentLineItem } from '@/types/oa';

const PRICING_TEMPLATE_CODES = new Set([
  'wf_price_approval',
  'wf_sales_contract',
  'wf_purchase_contract',
  'wf_sales_loan',
]);

interface DraftLine {
  id: string;
  catalogId: string;
  brand: string;
  productName: string;
  model: string;
  spec: string;
  unit: string;
  qty: number;
  costPrice: number;
  unitPrice: number;
  isStrategic: boolean;
}

function makeDraftLine(catalogIdx = 0): DraftLine {
  const cat = STANDARD_PRODUCT_CATALOG[catalogIdx % STANDARD_PRODUCT_CATALOG.length];
  return {
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    catalogId: cat.id,
    brand: cat.brand,
    productName: cat.productName,
    model: cat.model,
    spec: cat.spec,
    unit: cat.unit,
    qty: 2,
    costPrice: cat.costPrice,
    unitPrice: cat.listPrice,
    isStrategic: cat.isStrategic,
  };
}

export const StartWorkflowDrawer: React.FC = () => {
  const {
    startTemplateModal,
    startWorkflowPreset,
    openStartWorkflow,
    startNewWorkflow,
    customers,
    projects,
    user,
  } = useOAStore();

  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [linkedProjectId, setLinkedProjectId] = useState('');
  const [amount, setAmount] = useState('');
  const [urgency, setUrgency] = useState('常规');
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);

  const needsPricing = Boolean(
    startTemplateModal && PRICING_TEMPLATE_CODES.has(startTemplateModal.code)
  );

  useEffect(() => {
    if (!startTemplateModal) return;
    setTitle(startWorkflowPreset?.title || `${user?.name || '向望俊'}-${startTemplateModal.name}`);
    setCustomerName(startWorkflowPreset?.customerName || customers[0]?.name || '');
    setLinkedProjectId(startWorkflowPreset?.linkedProjectId || '');
    setAmount(startWorkflowPreset?.amount ? String(startWorkflowPreset.amount) : '');
    setUrgency('常规');
    setRemark(startWorkflowPreset?.remark || '');
    if (PRICING_TEMPLATE_CODES.has(startTemplateModal.code)) {
      setLines([makeDraftLine(0), makeDraftLine(2)]);
    } else {
      setLines([]);
    }
  }, [startTemplateModal, startWorkflowPreset, user, customers]);

  const pricingSummary = useMemo(() => {
    const salesTotal = lines.reduce((s, l) => s + Math.max(0, l.qty) * Math.max(0, l.unitPrice), 0);
    const costTotal = lines.reduce((s, l) => s + Math.max(0, l.qty) * Math.max(0, l.costPrice), 0);
    const grossProfit = salesTotal - costTotal;
    const marginRate = salesTotal > 0 ? Number(((grossProfit / salesTotal) * 100).toFixed(1)) : 0;
    return { salesTotal, costTotal, grossProfit, marginRate };
  }, [lines]);

  const handleProjectChange = (pid: string) => {
    setLinkedProjectId(pid);
    const prj = projects.find((p) => p.id === pid);
    if (prj) {
      setCustomerName(prj.customerName);
      if (!needsPricing || lines.length === 0) {
        setAmount(String(prj.expectedAmount));
      }
      if (startTemplateModal) {
        setTitle(`${prj.name} - ${startTemplateModal.name}`);
      }
    }
  };

  const updateLine = (id: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const changeLineCatalog = (id: string, catalogId: string) => {
    const cat = STANDARD_PRODUCT_CATALOG.find((c) => c.id === catalogId);
    if (!cat) return;
    updateLine(id, {
      catalogId: cat.id,
      brand: cat.brand,
      productName: cat.productName,
      model: cat.model,
      spec: cat.spec,
      unit: cat.unit,
      costPrice: cat.costPrice,
      unitPrice: cat.listPrice,
      isStrategic: cat.isStrategic,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startTemplateModal || !title.trim()) return;

    const equipmentItems: EquipmentLineItem[] | undefined =
      needsPricing && lines.length > 0
        ? lines.map((l) => ({
            id: l.id,
            brand: l.brand,
            productName: l.productName,
            invoiceName: `${l.brand}${l.productName.slice(0, 6)}`,
            model: l.model,
            spec: l.spec,
            unit: l.unit,
            qty: Math.max(1, l.qty),
            costPrice: Math.max(0, l.costPrice),
            unitPrice: Math.max(0, l.unitPrice),
            taxRate: 13,
            isStrategic: l.isStrategic,
            serviceType: '原厂3年维保',
            serviceYears: 3,
          }))
        : undefined;

    const finalAmount =
      equipmentItems && equipmentItems.length > 0
        ? pricingSummary.salesTotal
        : amount
        ? Number(amount)
        : undefined;

    startNewWorkflow({
      template: startTemplateModal,
      title: title.trim(),
      customerName: customerName || undefined,
      amount: finalAmount,
      linkedProjectId: linkedProjectId || undefined,
      marginRate: equipmentItems ? pricingSummary.marginRate : undefined,
      items: equipmentItems,
      remark: urgency === '常规' ? remark : `[${urgency}] ${remark}`,
    });
  };

  const isLowMargin = needsPricing && lines.length > 0 && pricingSummary.marginRate < 18;

  return (
    <Drawer
      open={Boolean(startTemplateModal)}
      onClose={() => openStartWorkflow(null)}
      title={startTemplateModal ? `发起 · ${startTemplateModal.name}` : ''}
      subtitle={
        startTemplateModal
          ? `${startTemplateModal.category} · 平均耗时 ${startTemplateModal.avgDays}${needsPricing ? ' · 含标准设备算价与毛利校验' : ''}`
          : ''
      }
      badge={
        startTemplateModal ? (
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {startTemplateModal.category}
          </span>
        ) : undefined
      }
      tone={isLowMargin ? 'rose' : 'brand'}
      widthClass={needsPricing ? 'max-w-3xl' : 'max-w-xl'}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {needsPricing && lines.length > 0 ? (
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="text-slate-500">
                含税合计 <strong className="text-sm text-[#2356D8]">¥{pricingSummary.salesTotal.toLocaleString('zh-CN')}</strong>
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                  isLowMargin
                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                    : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                }`}
              >
                {isLowMargin ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                毛利率 {pricingSummary.marginRate.toFixed(1)}%
              </span>
            </div>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openStartWorkflow(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button type="button" onClick={handleSubmit} className="oa-btn-brand text-xs">
              提交并同步业务台账
            </button>
          </div>
        </div>
      }
    >
      {startTemplateModal && (
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <DrawerSection title="流程申请基础信息" icon={<FileText className="h-3.5 w-3.5" />} tone="brand">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">审批标题 *</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="oa-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">关联商机项目（自动联动门禁）</label>
                  <select
                    value={linkedProjectId}
                    onChange={(e) => handleProjectChange(e.target.value)}
                    className="oa-input"
                  >
                    <option value="">不直接绑定项目</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.code}] {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">关联客户</label>
                  <select
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="oa-input"
                  >
                    <option value="">不关联客户</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!needsPricing && (
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">涉及金额（元）</label>
                  <input
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="选填"
                    className="oa-input tabular-nums"
                  />
                </div>
              )}
            </div>
          </DrawerSection>

          {/* 标准产品设备算价与毛利红线测算子表 */}
          {needsPricing && (
            <DrawerSection
              title="标准产品设备算价明细（实时测算毛利）"
              icon={<Calculator className="h-3.5 w-3.5" />}
              tone={isLowMargin ? 'rose' : 'emerald'}
              extra={
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, makeDraftLine(prev.length)])}
                  className="inline-flex items-center gap-1 rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#E0E9FF]"
                >
                  <Plus className="h-3 w-3" />
                  添加设备行
                </button>
              }
            >

              <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
                <table className="w-full min-w-[600px] text-left text-[11.5px]">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">标准产品 / 型号</th>
                      <th className="w-16 px-2 py-2 text-right">数量</th>
                      <th className="w-24 px-2 py-2 text-right">采购成本价</th>
                      <th className="w-24 px-2 py-2 text-right">含税报价</th>
                      <th className="w-24 px-2 py-2 text-right">行小计</th>
                      <th className="w-10 px-2 py-2 text-center">删</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {lines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-2.5 py-2">
                          <select
                            value={line.catalogId}
                            onChange={(e) => changeLineCatalog(line.id, e.target.value)}
                            className="w-full rounded border border-[#D8E0EB] bg-white px-2 py-1 text-[11.5px] text-slate-800 outline-none focus:border-[#2356D8]"
                          >
                            {STANDARD_PRODUCT_CATALOG.map((c) => (
                              <option key={c.id} value={c.id}>
                                [{c.brand}] {c.productName} ({c.model})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={1}
                            value={line.qty}
                            onChange={(e) => updateLine(line.id, { qty: Math.max(1, Number(e.target.value) || 1) })}
                            className="w-full rounded border border-[#D8E0EB] px-1.5 py-1 text-right tabular-nums outline-none focus:border-[#2356D8]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            value={line.costPrice}
                            onChange={(e) => updateLine(line.id, { costPrice: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full rounded border border-[#D8E0EB] px-1.5 py-1 text-right tabular-nums text-slate-500 outline-none focus:border-[#2356D8]"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            value={line.unitPrice}
                            onChange={(e) => updateLine(line.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full rounded border border-[#D8E0EB] px-1.5 py-1 text-right font-semibold tabular-nums text-slate-900 outline-none focus:border-[#2356D8]"
                          />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-[#2356D8]">
                          ¥{(line.qty * line.unitPrice).toLocaleString('zh-CN')}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={lines.length <= 1}
                            onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                            className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* 算价与毛利红线汇总条 */}
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                  <div className="text-[10.5px] text-slate-400">含税销售总额</div>
                  <div className="mt-0.5 font-bold tabular-nums text-[#2356D8]">
                    ¥{pricingSummary.salesTotal.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                  <div className="text-[10.5px] text-slate-400">估算采购成本</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-slate-700">
                    ¥{pricingSummary.costTotal.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                  <div className="text-[10.5px] text-slate-400">预估毛利额</div>
                  <div className="mt-0.5 font-bold tabular-nums text-[#0F8A5F]">
                    ¥{pricingSummary.grossProfit.toLocaleString('zh-CN')}
                  </div>
                </div>
                <div
                  className={`rounded-lg border px-3 py-2 ${
                    isLowMargin
                      ? 'border-rose-200 bg-rose-50/80 text-[#BE123C]'
                      : 'border-emerald-200 bg-emerald-50/70 text-[#0F8A5F]'
                  }`}
                >
                  <div className="text-[10.5px] opacity-80">综合毛利率（红线 18%）</div>
                  <div className="mt-0.5 font-bold tabular-nums">
                    {pricingSummary.marginRate.toFixed(1)}% · {isLowMargin ? '低于红线' : '健康合规'}
                  </div>
                </div>
              </div>

              {isLowMargin && (
                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-[#BE123C]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>当前报价综合毛利率低于 18% 管控红线，提交后将自动标记特价预警并抄送分管总监复核。</span>
                </div>
              )}
            </DrawerSection>
          )}

          <DrawerSection title="紧急程度与补充说明" icon={<CheckCircle2 className="h-3.5 w-3.5" />} tone="amber">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">紧急程度</label>
                <div className="flex gap-2">
                  {['常规', '加急', '特急'].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setUrgency(lv)}
                      className={`rounded-full border px-3.5 py-1 text-xs font-medium transition ${
                        urgency === lv
                          ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                          : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#C7D8FE] hover:text-[#2356D8]'
                      }`}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">申请说明</label>
                <textarea
                  rows={3}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder="补充特价理由、账期说明或交付要求"
                  className="oa-input"
                />
              </div>
            </div>
          </DrawerSection>
        </form>
      )}
    </Drawer>
  );
};
