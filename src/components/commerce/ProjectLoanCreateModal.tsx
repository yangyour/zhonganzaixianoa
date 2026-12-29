import React, { useEffect, useMemo, useState } from 'react';
import { Layers, Package, Trash2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorSelect } from '@/components/ui/OverlayFormKit';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { listChannels } from '@/services/api/assetChannel.api';
import {
  createProjectLoan,
  type ProjectLoanRecord,
  type ProjectLoanType,
} from '@/services/api/projectLoan.api';
import { getTodayStr } from '@/utils/date';

const BRAND_OPTIONS = ['深信服', '华为', 'IP-guard', '长亭', '文亭', '天融信', '安恒'];
const CHANNEL_PRESETS = [
  '神州数码（深圳）系统集成有限公司',
  '广州云帆数科信息技术有限公司',
  '上海华信智联网络科技有限公司',
  '北京中科安盾系统工程有限公司',
  '成都锦程数安科技有限公司',
];

function defaultReturnDate(): string {
  const d = new Date(getTodayStr());
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

interface Props {
  open: boolean;
  onClose: () => void;
  ownerName: string;
  onCreated: (created: ProjectLoanRecord) => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const ProjectLoanCreateModal: React.FC<Props> = ({
  open,
  onClose,
  ownerName,
  onCreated,
  onNotify,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [channelOptions, setChannelOptions] = useState<string[]>(CHANNEL_PRESETS);
  const [loanType, setLoanType] = useState<ProjectLoanType>('渠道借测');
  const [projectName, setProjectName] = useState('');
  const [channelName, setChannelName] = useState(CHANNEL_PRESETS[0]);
  const [customerName, setCustomerName] = useState('');
  const [brand, setBrand] = useState('深信服');
  const [region, setRegion] = useState('华南大区');
  const [expectedReturn, setExpectedReturn] = useState(defaultReturnDate());
  const [deposit, setDeposit] = useState('25000');
  const [depositManual, setDepositManual] = useState(false);
  const [presalesName, setPresalesName] = useState('李嘉豪');
  const [commerceOwner, setCommerceOwner] = useState('周敏');
  const [aftersalesOwner, setAftersalesOwner] = useState('何志伟');
  const [financeOwner, setFinanceOwner] = useState('林芳');
  const [remark, setRemark] = useState('');
  const [items, setItems] = useState([
    { productLine: '下一代防火墙 AF', productName: '下一代防火墙', productModel: 'AF-2000-FH2130B', snCode: '', licenseKey: '', quantity: 1, unitDeposit: 25000 },
  ]);

  const staffNames = useMemo(
    () => Array.from(new Set(['李嘉豪', '张明远', '周敏', '何志伟', '赵建国', '林芳', ...ORG_EMPLOYEES.map((e) => e.name)])),
    []
  );

  useEffect(() => {
    if (!open) return;
    setLoanType('渠道借测');
    setProjectName('');
    setCustomerName('');
    setBrand('深信服');
    setRegion('华南大区');
    setExpectedReturn(defaultReturnDate());
    setDepositManual(false);
    setRemark('');
    setItems([
      { productLine: '下一代防火墙 AF', productName: '下一代防火墙', productModel: 'AF-2000-FH2130B', snCode: '', licenseKey: '', quantity: 1, unitDeposit: 25000 },
    ]);
    void listChannels({ pageSize: 200 })
      .then((res) => {
        if (res.items.length > 0) {
          const names = res.items.map((c) => c.name);
          setChannelOptions(names);
          setChannelName((prev) => (names.includes(prev) ? prev : names[0]));
        }
      })
      .catch(() => {});
  }, [open]);

  const computedDeposit = useMemo(
    () => items.reduce((s, it) => s + Math.max(1, Number(it.quantity) || 1) * Math.max(0, Number(it.unitDeposit) || 0), 0),
    [items]
  );

  useEffect(() => {
    if (!depositManual) setDeposit(String(computedDeposit));
  }, [computedDeposit, depositManual]);

  const handleSubmit = async () => {
    if (submitting) return;
    if (!projectName.trim() || !customerName.trim() || !channelName.trim()) {
      onNotify('请填写项目名称、关联渠道与最终客户', 'warning');
      return;
    }
    if (!expectedReturn || expectedReturn < getTodayStr()) {
      onNotify('预计归还日期不能早于今天', 'warning');
      return;
    }
    if (Number(deposit) < 0) {
      onNotify('应收押金不能为负数', 'warning');
      return;
    }
    if (items.some((it) => !it.productName.trim())) {
      onNotify('请完善借测设备产品名称', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createProjectLoan({
        loanType,
        projectName: projectName.trim(),
        channelName: channelName.trim(),
        customerName: customerName.trim(),
        vendorBrand: brand,
        region,
        ownerName: ownerName || '陈志远',
        presalesName: presalesName || '李嘉豪',
        commerceOwner: commerceOwner || '周敏',
        aftersalesOwner: aftersalesOwner || '何志伟',
        financeOwner: financeOwner || '林芳',
        depositRequired: Math.max(0, Number(deposit) || 0),
        expectedReturnDate: expectedReturn,
        remark: remark.trim(),
        items: items.map((it) => ({
          vendorBrand: brand,
          productLine: it.productLine.trim() || brand,
          productName: it.productName.trim(),
          productModel: it.productModel.trim(),
          snCode: it.snCode.trim() || '待原厂分配',
          licenseKey: it.licenseKey.trim() || '待激活',
          quantity: Math.max(1, Number(it.quantity) || 1),
          unitDeposit: Math.max(0, Number(it.unitDeposit) || 0),
        })),
      });
      setProjectName('');
      setCustomerName('');
      setRemark('');
      setDepositManual(false);
      onCreated(created);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '创建失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      title="新增项目借测申请"
      icon={<Package className="h-4 w-4" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost text-xs">取消</button>
          <button type="button" disabled={submitting} onClick={() => void handleSubmit()} className="oa-btn-brand text-xs">
            {submitting ? '提交中...' : '创建借测单'}
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-slate-700">借测类型</label>
            <select aria-label="借测类型" value={loanType} onChange={(e) => setLoanType(e.target.value as ProjectLoanType)} className="oa-input">
              <option value="渠道借测">渠道借测</option>
              <option value="公司借测">公司借测</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">原厂品牌</label>
            <VendorSelect ariaLabel="原厂品牌" value={brand} brands={BRAND_OPTIONS} onChange={setBrand} />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block font-medium text-slate-700">关联项目名称 <span className="text-[#DC2626]">*</span></label>
            <input aria-label="项目名称" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="例如：迈瑞医疗分支零信任网关扩容测试" className="oa-input" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">关联渠道 <span className="text-[#DC2626]">*</span></label>
            <select aria-label="关联渠道" value={channelName} onChange={(e) => setChannelName(e.target.value)} className="oa-input">
              {channelOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">最终客户名称 <span className="text-[#DC2626]">*</span></label>
            <input aria-label="终端客户" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="填写终端客户全称" className="oa-input" />
          </div>
          <div>
            <label className="mb-1 flex items-center justify-between font-medium text-slate-700">
              <span>应收押金（元）</span>
              {depositManual && (
                <button type="button" onClick={() => setDepositManual(false)} className="text-[11px] font-normal text-[#2356D8] hover:underline">
                  按明细汇总 ¥{computedDeposit.toLocaleString()}
                </button>
              )}
            </label>
            <input aria-label="应收押金（元）"
              step="0.01" inputMode="decimal"
              type="number"
              min={0}
              value={deposit}
              onChange={(e) => {
                setDepositManual(true);
                setDeposit(e.target.value);
              }}
              className="oa-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">预计归还日期 *</label>
            <input aria-label="预计归还日期" type="date" value={expectedReturn} onChange={(e) => setExpectedReturn(e.target.value)} className="oa-input tabular-nums" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-[#EDF2F7] pt-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">售前接口人</label>
            <select aria-label="售前负责人" value={presalesName} onChange={(e) => setPresalesName(e.target.value)} className="oa-input">
              {staffNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">商务接口人</label>
            <select aria-label="商务经办人" value={commerceOwner} onChange={(e) => setCommerceOwner(e.target.value)} className="oa-input">
              {staffNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">售后接口人</label>
            <select aria-label="售后负责人" value={aftersalesOwner} onChange={(e) => setAftersalesOwner(e.target.value)} className="oa-input">
              {staffNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">财务接口人</label>
            <select aria-label="财务负责人" value={financeOwner} onChange={(e) => setFinanceOwner(e.target.value)} className="oa-input">
              {staffNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>

        <div className="border-t border-[#EDF2F7] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Layers className="h-3.5 w-3.5 text-[#2356D8]" />
              借测设备明细
            </span>
            <button
              type="button"
              onClick={() => setItems((p) => [...p, { productLine: brand, productName: '', productModel: '', snCode: '', licenseKey: '', quantity: 1, unitDeposit: 0 }])}
              className="min-h-8 rounded-lg px-2 text-xs font-semibold text-[#2356D8] hover:underline"
            >
              添加设备行
            </button>
          </div>
          <div className="space-y-2">
            {items.map((it, idx) => (
              <div key={idx} className="space-y-1.5 border-b border-[#EDF2F7] pb-2 last:border-b-0 last:pb-0">
                <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-12">
                <label className="min-w-0 space-y-1 sm:col-span-4">
                  <span className="block text-[11px] text-slate-600">设备名称</span>
                  <input aria-label={`第 ${idx + 1} 行设备名称`} value={it.productName} onChange={(e) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, productName: e.target.value } : x)))} placeholder="设备名称 *" className="oa-input" />
                </label>
                <label className="min-w-0 space-y-1 sm:col-span-3">
                  <span className="block text-[11px] text-slate-600">型号规格</span>
                  <input aria-label={`第 ${idx + 1} 行型号规格`} value={it.productModel} onChange={(e) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, productModel: e.target.value } : x)))} placeholder="型号规格" className="oa-input font-mono" />
                </label>
                <label className="min-w-0 space-y-1 sm:col-span-2">
                  <span className="block text-[11px] text-slate-600">数量</span>
                  <input aria-label={`第 ${idx + 1} 行数量`} type="number" min={1} value={it.quantity} onChange={(e) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) } : x)))} onBlur={() => setItems((p) => p.map((x, i) => (i === idx ? { ...x, quantity: Math.max(1, Math.round(Number(x.quantity) || 1)) } : x)))} placeholder="数量" className="oa-input tabular-nums" />
                </label>
                <label className="min-w-0 space-y-1 sm:col-span-2">
                  <span className="block text-[11px] text-slate-600">单台押金（元）</span>
                  <input aria-label={`第 ${idx + 1} 行单台押金（元）`} type="number" min={0} value={it.unitDeposit} onChange={(e) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, unitDeposit: Number(e.target.value) } : x)))} onBlur={() => setItems((p) => p.map((x, i) => (i === idx ? { ...x, unitDeposit: Math.max(0, Number(x.unitDeposit) || 0) } : x)))} placeholder="单台押金" className="oa-input tabular-nums" />
                </label>
                  <button type="button" aria-label={`删除第 ${idx + 1} 行设备`} title="删除设备行" disabled={items.length <= 1} onClick={() => setItems((p) => p.filter((_, i) => i !== idx))} className="flex min-h-8 min-w-8 items-center justify-center justify-self-end rounded-md hover:bg-rose-50 text-slate-400 hover:text-[#DC2626] disabled:opacity-30 sm:col-span-1">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-12 items-center gap-2">
                <label className="min-w-0 space-y-1 col-span-6">
                  <span className="block text-[11px] text-slate-600">产品线</span>
                  <input aria-label={`第 ${idx + 1} 行产品线`} value={it.productLine} onChange={(e) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, productLine: e.target.value } : x)))} placeholder="产品线（如 零信任 aTrust）" className="oa-input" />
                </label>
                <label className="min-w-0 space-y-1 col-span-6">
                  <span className="block text-[11px] text-slate-600">设备 SN 码</span>
                  <input aria-label={`第 ${idx + 1} 行设备 SN 码`} value={it.snCode} onChange={(e) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, snCode: e.target.value } : x)))} placeholder="设备 SN 码（选填，留空待分配）" className="oa-input font-mono" />
                </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select aria-label="所属区域" value={region} onChange={(e) => setRegion(e.target.value)} className="oa-input">
            {['华南大区', '华东大区', '华北大区', '西南大区'].map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <input aria-label="借测用途或特殊要求" value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="借测用途或特殊要求（选填）" className="oa-input sm:col-span-2" />
        </div>
      </div>
    </Modal>
  );
};
