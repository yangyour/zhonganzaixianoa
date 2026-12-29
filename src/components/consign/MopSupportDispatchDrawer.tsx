import React, { useEffect, useState } from 'react';
import { Select } from 'antd';
import { Cloud, Loader2, Send } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { API_MODE } from '@/services/http';
import { useActiveOrgMode } from '@/utils/orgModeStore';
import { IS_DMP } from '@/config/productLine';
import { VendorLogo } from '@/components/common/VendorLogo';
import { listChannels } from '@/services/api/assetChannel.api';
import {
  dispatchMspSupportTicket,
  type MspServiceMode,
  type MspSyncedTicket,
} from '@/services/api/serviceTicket.api';
import type { CustomerRecord } from '@/types/oa';

const FALLBACK_CHANNELS = [
  { id: 'ch1', name: '神州数码（深圳）系统集成有限公司' },
  { id: 'ch2', name: '广州云帆数科信息技术有限公司' },
  { id: 'ch3', name: '上海华信智联网络科技有限公司' },
  { id: 'ch4', name: '北京中科安盾系统工程有限公司' },
  { id: 'ch5', name: '成都锦程数安科技有限公司' },
];

const PRODUCT_LINE_OPTIONS: { value: string; brand: string }[] = [
  { value: '深信服 AF', brand: '深信服' },
  { value: '深信服 aTrust', brand: '深信服' },
  { value: '深信服 EDR', brand: '深信服' },
  { value: '华为数通', brand: '华为' },
  { value: 'IP-guard DLP', brand: 'IP-guard' },
  { value: '长亭雷池 WAF', brand: '长亭' },
  { value: '文亭网闸', brand: '文亭' },
];
const SERVICE_MODES: MspServiceMode[] = ['远程', '上门', '驻场'];

export interface MopDispatchInitialDraft {
  customerName?: string;
  title?: string;
  assetSn?: string;
  contractNo?: string;
  productLine?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  customers: CustomerRecord[];
  categories: string[];
  defaultEngineer: string;
  initialDraft?: MopDispatchInitialDraft | null;
  onDispatched: (ticket: MspSyncedTicket, source: 'remote' | 'mock' | 'fallback') => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const MopSupportDispatchDrawer: React.FC<Props> = ({
  open,
  onClose,
  customers,
  categories,
  defaultEngineer,
  initialDraft,
  onDispatched,
  onNotify,
}) => {
  const { orgMode } = useActiveOrgMode();
  const withChannels = IS_DMP && orgMode === 'distributor';
  const [channelOptions, setChannelOptions] = useState<{ id: string; name: string }[]>(API_MODE === 'remote' ? [] : FALLBACK_CHANNELS);
  const [customerName, setCustomerName] = useState(customers[0]?.name || '');
  const [channelId, setChannelId] = useState(API_MODE === 'remote' ? '' : FALLBACK_CHANNELS[0].id);
  const [contractNo, setContractNo] = useState('');
  const [assetSn, setAssetSn] = useState('');
  const [productLine, setProductLine] = useState(PRODUCT_LINE_OPTIONS[0].value);
  const [serviceMode, setServiceMode] = useState<MspServiceMode>('远程');
  const [category, setCategory] = useState<MspSyncedTicket['category']>('威胁处置');
  const [severity, setSeverity] = useState<MspSyncedTicket['severity']>('高危');
  const [plannedManDays, setPlannedManDays] = useState('0.5');
  const [actualManDays, setActualManDays] = useState('0');
  const [engineer, setEngineer] = useState(defaultEngineer || '何志伟');
  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !withChannels) return;
    if (API_MODE === 'remote') {
      setChannelOptions([]);
      setChannelId('');
    }
    let alive = true;
    void listChannels({ pageSize: 200 })
      .then((res) => {
        if (!alive || res.items.length === 0) return;
        const mapped = res.items.map((c) => ({ id: c.id, name: c.name }));
        setChannelOptions(mapped);
        setChannelId((prev) => (mapped.some((m) => m.id === prev) ? prev : API_MODE === 'remote' ? '' : mapped[0].id));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [open, withChannels]);

  useEffect(() => {
    if (!open) return;
    const presetCus = initialDraft?.customerName?.trim();
    if (presetCus && customers.some((c) => c.name === presetCus)) {
      setCustomerName(presetCus);
    } else if (customers.length > 0) {
      setCustomerName(customers[0].name);
    }
    setTitle(initialDraft?.title?.trim() || '');
    setAssetSn(initialDraft?.assetSn?.trim() || '');
    setContractNo(initialDraft?.contractNo?.trim() || '');
    if (initialDraft?.productLine) {
      const matchedLine = PRODUCT_LINE_OPTIONS.find((p) => p.value === initialDraft.productLine || initialDraft.productLine?.includes(p.brand));
      setProductLine(matchedLine ? matchedLine.value : PRODUCT_LINE_OPTIONS[0].value);
    } else {
      setProductLine(PRODUCT_LINE_OPTIONS[0].value);
    }
    setServiceMode('远程');
    setPlannedManDays('0.5');
    setActualManDays('0');
    setEngineer(defaultEngineer || '何志伟');
  }, [open, initialDraft?.customerName, initialDraft?.title, initialDraft?.assetSn, initialDraft?.contractNo, initialDraft?.productLine, defaultEngineer, customers]);

  const handleSubmit = async () => {
    if (submitting) return;
    if (!customerName.trim() || !title.trim()) {
      onNotify('请选择客户并填写技术支持标题', 'warning');
      return;
    }
    const planned = Number(plannedManDays);
    const actual = Number(actualManDays);
    if (!Number.isFinite(planned) || planned <= 0 || !Number.isFinite(actual) || actual < 0) {
      onNotify('请填写有效的计划与实际投入人天', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const targetCus = customers.find((c) => c.name === customerName);
      const targetChannel = withChannels ? channelOptions.find((c) => c.id === channelId) : undefined;
      const res = await dispatchMspSupportTicket({
        customerId: targetCus?.id,
        customerName: customerName.trim(),
        customerCode: targetCus?.mspTenantCode || targetCus?.code || 'KH-2026-002082',
        channelId: targetChannel?.id,
        channelName: targetChannel?.name,
        contractNo: contractNo.trim() || undefined,
        assetSn: assetSn.trim() || undefined,
        productLine,
        serviceMode,
        plannedManDays: Math.max(0.25, Number(plannedManDays) || 0.5),
        actualManDays: Math.max(0, Number(actualManDays) || 0),
        title: title.trim(),
        category,
        severity,
        engineer: engineer.trim() || defaultEngineer || '何志伟',
      });
      onDispatched(res.data, res.source);
      setTitle('');
      setAssetSn('');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '派发技术支持失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      title="派发众安在线 MOP 技术支持"
      tone="cyan"
      widthClass="max-w-lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button
            type="button"
            disabled={submitting || !title.trim()}
            onClick={() => void handleSubmit()}
            className="oa-btn-brand text-xs disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {submitting ? '派发中...' : '确认派发'}
          </button>
        </div>
      }
    >
      <fieldset disabled={submitting} className="space-y-4 text-xs disabled:opacity-75">
        <DrawerSection title={withChannels ? '渠道与资产归属' : '客户与资产归属'} icon={<Cloud className="h-3.5 w-3.5" />} tone="cyan">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {withChannels && (
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-700">关联渠道 *</label>
                <select aria-label="关联渠道" value={channelId} onChange={(e) => setChannelId(e.target.value)} className="oa-input">
                  <option value="">不关联渠道</option>
                  {channelOptions.map((ch) => (
                    <option key={ch.id} value={ch.id}>{ch.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">{withChannels ? '最终客户 *' : '客户名称 *'}</label>
              <select aria-label={withChannels ? '最终客户' : '客户名称'} value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="oa-input">
                {!customers.length && <option value="">暂无可选客户</option>}
                {customers.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">关联资产 SN</label>
              <input aria-label="关联资产 SN" value={assetSn} onChange={(e) => setAssetSn(e.target.value)} placeholder="输入设备 SN 码" className="oa-input font-mono" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">关联合同号</label>
              <input aria-label="关联合同号" value={contractNo} onChange={(e) => setContractNo(e.target.value)} placeholder="XSHT-2026-..." className="oa-input font-mono" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">产品线</label>
              <Select aria-label="产品线"
                size="small"
                value={productLine}
                onChange={setProductLine}
                disabled={submitting}
                className="w-full"
                options={PRODUCT_LINE_OPTIONS.map((p) => ({
                  value: p.value,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <VendorLogo brand={p.brand} size="xs" variant="glyph" />
                      <span>{p.value}</span>
                    </span>
                  ),
                }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">服务方式</label>
              <div className="grid grid-cols-3 gap-1.5">
                {SERVICE_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={serviceMode === m}
                    onClick={() => setServiceMode(m)}
                    className={`min-h-9 rounded-lg border text-xs font-semibold transition ${
                      serviceMode === m
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </DrawerSection>

        <DrawerSection title="工单内容与人天评估" tone="brand">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">技术支持标题 *</label>
              <input aria-label="技术支持标题"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：边界防火墙高危告警应急处置与策略复核"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">服务分类</label>
              <select aria-label="服务分类"
                value={category}
                onChange={(e) => setCategory(e.target.value as MspSyncedTicket['category'])}
                className="oa-input"
              >
                {categories.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">严重级别</label>
              <select aria-label="严重级别"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as MspSyncedTicket['severity'])}
                className="oa-input"
              >
                {(['紧急', '高危', '中危', '常规'] as const).map((sv) => (
                  <option key={sv} value={sv}>{sv}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">计划投入人天</label>
              <input aria-label="计划投入人天" type="number" step="0.25" min={0.25} value={plannedManDays} onChange={(e) => setPlannedManDays(e.target.value)} className="oa-input tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">已投人天</label>
              <input aria-label="已投人天" type="number" step="0.25" min={0} value={actualManDays} onChange={(e) => setActualManDays(e.target.value)} className="oa-input tabular-nums" />
            </div>
            {(Number(plannedManDays) <= 0 || Number(actualManDays) < 0) && (
              <div role="alert" className="text-xs text-[#B45309] sm:col-span-2">计划人天须大于 0，已投人天不能为负数</div>
            )}
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">指派工程师</label>
              <input aria-label="指派工程师" value={engineer} onChange={(e) => setEngineer(e.target.value)} className="oa-input" />
            </div>
          </div>
        </DrawerSection>
      </fieldset>
    </Drawer>
  );
};
