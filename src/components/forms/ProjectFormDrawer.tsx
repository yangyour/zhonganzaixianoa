import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { useOAStore } from '@/store/OAStoreContext';
import type { EquipmentLineItem } from '@/types/oa';

interface ProjectFormDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const ProjectFormDrawer: React.FC<ProjectFormDrawerProps> = ({ open, onClose }) => {
  const { customers, addProject, pushToast, user } = useOAStore();
  const [customerName, setCustomerName] = useState(customers[0]?.name || '');
  const [projectName, setProjectName] = useState('');
  const [projectType, setProjectType] = useState<'自产' | '过单'>('自产');
  const [followMode, setFollowMode] = useState<'主导项目' | '选型报价' | '配合跟进'>('主导项目');
  const [winStatus, setWinStatus] = useState<'必签' | '可控' | '参与'>('可控');
  const [brand, setBrand] = useState<'华为' | '深信服' | 'IPG' | '文亭'>('华为');
  const [expectedSignDate, setExpectedSignDate] = useState('2027-01-30');
  const [driver, setDriver] = useState('等保合规与核心扩容');
  const [salesOwner, setSalesOwner] = useState(user?.name || '向望俊');
  const [preSalesOwner, setPreSalesOwner] = useState('李嘉豪');
  const [keepAfterSubmit, setKeepAfterSubmit] = useState(false);

  const [items, setItems] = useState<EquipmentLineItem[]>([
    {
      id: 'item-1',
      brand: '华为',
      productName: 'CloudEngine 数据中心交换机',
      invoiceName: '网络交换设备',
      model: 'CE16804',
      spec: '双主控/48口100G',
      unit: '台',
      qty: 2,
      unitPrice: 425000,
      taxRate: 13,
      isStrategic: true,
    },
  ]);

  const totalAmount = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0),
    [items]
  );

  const submit = (continueCreate: boolean) => {
    if (!projectName.trim() || !customerName) {
      pushToast('请填写客户与项目名称', 'warning');
      return;
    }
    addProject({
      name: projectName.trim(),
      customerName,
      winStatus,
      projectStatus: '跟单中',
      riskType: '无风险',
      projectType,
      followMode,
      driver,
      expectedSignDate,
      expectedAmount: totalAmount,
      salesOwner,
      preSalesOwner,
      stage: '需求挖掘',
      source: '自主拓展',
      loanStatus: '无借测',
      followCount: 1,
      lastFollowAt: '2026-12-22',
      brand,
      stagnantDays: 0,
      strategyPlan: '',
      items,
    });
    if (!continueCreate) {
      setProjectName('');
      onClose();
    } else if (!keepAfterSubmit) {
      setProjectName('');
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="新建项目"
      widthClass="max-w-4xl"
      footer={
        <>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-500">
            <input
              type="checkbox"
              checked={keepAfterSubmit}
              onChange={(e) => setKeepAfterSubmit(e.target.checked)}
              className="rounded border-[#CBD5E1]"
            />
            提交后保留当前内容
          </label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => submit(true)} className="oa-btn-ghost text-xs">
              提交并继续
            </button>
            <button type="button" onClick={() => submit(false)} className="oa-btn-brand text-xs">
              提交
            </button>
          </div>
        </>
      }
    >
      <div className="space-y-6">
        <section>
          <div className="mb-3 text-[13px] font-semibold text-slate-900">项目信息</div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-600">项目名称 *</label>
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="输入项目名称"
                className="oa-input"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">预签金额</label>
              <div className="flex h-[38px] items-center rounded-[8px] border border-[#C7D8FE] bg-[#EEF3FF]/70 px-3 text-sm font-bold tabular-nums text-[#1D46B8]">
                ¥{totalAmount.toLocaleString('zh-CN')}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">客户 *</label>
              <select value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="oa-input">
                {customers.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">项目类型</label>
              <select value={projectType} onChange={(e) => setProjectType(e.target.value as '自产' | '过单')} className="oa-input">
                <option value="自产">自产</option>
                <option value="过单">过单</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">跟进方式</label>
              <select value={followMode} onChange={(e) => setFollowMode(e.target.value as typeof followMode)} className="oa-input">
                <option value="主导项目">主导项目</option>
                <option value="选型报价">选型报价</option>
                <option value="配合跟进">配合跟进</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">赢单等级</label>
              <select value={winStatus} onChange={(e) => setWinStatus(e.target.value as typeof winStatus)} className="oa-input">
                <option value="必签">必签</option>
                <option value="可控">可控</option>
                <option value="参与">参与</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">主推品牌</label>
              <select value={brand} onChange={(e) => setBrand(e.target.value as typeof brand)} className="oa-input">
                <option value="华为">华为</option>
                <option value="深信服">深信服</option>
                <option value="IPG">IPG</option>
                <option value="文亭">文亭</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">预签日期</label>
              <input type="date" value={expectedSignDate} onChange={(e) => setExpectedSignDate(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">销售负责人</label>
              <input value={salesOwner} onChange={(e) => setSalesOwner(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">售前负责人</label>
              <input value={preSalesOwner} onChange={(e) => setPreSalesOwner(e.target.value)} className="oa-input" />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">项目驱动力</label>
              <input value={driver} onChange={(e) => setDriver(e.target.value)} className="oa-input" />
            </div>
          </div>
        </section>

        <section className="border-t border-[#E2E8F0] pt-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-slate-900">设备清单</span>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => [
                  ...prev,
                  {
                    id: `item-${Date.now()}`,
                    brand: '深信服',
                    productName: '下一代应用防火墙 AF',
                    invoiceName: '网络安全设备',
                    model: 'AF-1000-FH2800',
                    spec: '双机热备',
                    unit: '台',
                    qty: 1,
                    unitPrice: 245000,
                    taxRate: 13,
                    isStrategic: true,
                  },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2356D8] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              添加设备
            </button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="oa-table min-w-[680px] text-xs">
              <thead>
                <tr>
                  <th className="py-2 pl-2.5 pr-2">品牌</th>
                  <th className="px-2 py-2">产品名称</th>
                  <th className="px-2 py-2">型号</th>
                  <th className="px-2 py-2">数量</th>
                  <th className="px-2 py-2">含税单价</th>
                  <th className="px-2 py-2 text-right">小计</th>
                  <th className="w-8 py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id} className="oa-row">
                    <td className="py-2 pl-2 pr-2">
                      <select
                        value={row.brand}
                        onChange={(e) => setItems((prev) => prev.map((it) => (it.id === row.id ? { ...it, brand: e.target.value } : it)))}
                        className="oa-input h-8 w-24 py-1 text-xs"
                      >
                        <option>华为</option>
                        <option>深信服</option>
                        <option>IPG</option>
                        <option>文亭</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={row.productName}
                        onChange={(e) => setItems((prev) => prev.map((it) => (it.id === row.id ? { ...it, productName: e.target.value } : it)))}
                        className="oa-input h-8 py-1 text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        value={row.model}
                        onChange={(e) => setItems((prev) => prev.map((it) => (it.id === row.id ? { ...it, model: e.target.value } : it)))}
                        className="oa-input h-8 w-28 py-1 font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        min={1}
                        value={row.qty}
                        onChange={(e) => setItems((prev) => prev.map((it) => (it.id === row.id ? { ...it, qty: Number(e.target.value) } : it)))}
                        className="oa-input h-8 w-16 py-1 text-xs tabular-nums"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        min={0}
                        value={row.unitPrice}
                        onChange={(e) => setItems((prev) => prev.map((it) => (it.id === row.id ? { ...it, unitPrice: Number(e.target.value) } : it)))}
                        className="oa-input h-8 w-28 py-1 text-xs tabular-nums"
                      />
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-slate-900">
                      ¥{((Number(row.qty) || 0) * (Number(row.unitPrice) || 0)).toLocaleString()}
                    </td>
                    <td className="py-2 pr-2 text-right">
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((it) => it.id !== row.id))}
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} className="py-2.5 pl-3 text-right text-slate-500">
                    配置含税合计（{items.length} 项）
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right font-bold tabular-nums text-[#2356D8]">
                    ¥
                    {items
                      .reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.unitPrice) || 0), 0)
                      .toLocaleString('zh-CN')}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    </Drawer>
  );
};
