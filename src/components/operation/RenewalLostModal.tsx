import React, { useEffect, useState } from 'react';
import { XCircle } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { IS_DMP } from '@/config/productLine';

const LOST_TYPES = (
  IS_DMP
    ? ['预算削减', '客户更换品牌', '设备下线停用', '竞品低价中标', '渠道流失/更换总代']
    : ['预算削减', '客户更换品牌', '设备下线停用', '竞品低价中标', '客户暂缓采购']
) as readonly string[];

interface RenewalLostModalProps {
  open: boolean;
  code: string;
  customer: string;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (payload: { lostType: string; lostContactName: string; lostRemark: string }) => void;
}

export const RenewalLostModal: React.FC<RenewalLostModalProps> = ({
  open,
  code,
  customer,
  submitting,
  onClose,
  onConfirm,
}) => {
  const [lostType, setLostType] = useState<string>(LOST_TYPES[0]);
  const [lostContactName, setLostContactName] = useState('');
  const [lostRemark, setLostRemark] = useState('');

  useEffect(() => {
    if (!open) return;
    setLostType(LOST_TYPES[0]);
    setLostContactName('');
    setLostRemark('');
  }, [open]);

  const valid = Boolean(lostType.trim() && lostContactName.trim() && lostRemark.trim());

  return (
    <Modal
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      title="登记续费输单"
      subtitle={`${code} · ${customer}`}
      icon={<XCircle className="h-4 w-4" />}
      tone="rose"
      maxWidthClass="max-w-md"
      footer={
        <>
          <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost h-8 text-xs disabled:opacity-45">
            取消
          </button>
          <button
            type="button"
            disabled={submitting || !valid}
            onClick={() => onConfirm({ lostType, lostContactName: lostContactName.trim(), lostRemark: lostRemark.trim() })}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#DC2626] px-3.5 text-xs font-semibold text-white transition hover:bg-[#B91C1C] disabled:opacity-45"
          >
            {submitting ? '提交中...' : '确认输单'}
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <div>
          <label className="mb-1.5 block font-medium text-slate-700">
            输单类型 <span className="text-[#DC2626]">*</span>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {LOST_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                disabled={submitting}
                aria-pressed={lostType === t}
                onClick={() => setLostType(t)}
                className={`min-h-9 rounded-lg px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  lostType === t
                    ? 'bg-rose-50 font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-300'
                    : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7ECF4]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium text-slate-700">
            客户联系人 <span className="text-[#DC2626]">*</span>
          </label>
          <input
            aria-label="客户联系人"
            required
            disabled={submitting}
            value={lostContactName}
            onChange={(e) => setLostContactName(e.target.value)}
            placeholder="填写确认放弃续费的联系人姓名"
            className="oa-input h-8 w-full text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-slate-700">
            输单说明 <span className="text-[#DC2626]">*</span>
          </label>
          <textarea
            aria-label="输单说明"
            required
            disabled={submitting}
            rows={3}
            value={lostRemark}
            onChange={(e) => setLostRemark(e.target.value)}
            placeholder="说明价格差距、竞品替代方案或后续重新激活窗口"
            className="oa-input w-full resize-y text-xs leading-relaxed"
          />
        </div>
      </div>
    </Modal>
  );
};
