import React, { useEffect, useState } from 'react';
import { Drawer } from '@/components/common/Drawer';
import { useOAStore } from '@/store/OAStoreContext';

export const StartWorkflowDrawer: React.FC = () => {
  const { startTemplateModal, openStartWorkflow, startNewWorkflow, customers, user } = useOAStore();
  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [urgency, setUrgency] = useState('常规');
  const [remark, setRemark] = useState('');

  useEffect(() => {
    if (startTemplateModal) {
      setTitle(`${user?.name || '向望俊'}-${startTemplateModal.name}`);
      setCustomerName(customers[0]?.name || '');
      setAmount('');
      setUrgency('常规');
      setRemark('');
    }
  }, [startTemplateModal, user, customers]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startTemplateModal || !title.trim()) return;
    startNewWorkflow({
      template: startTemplateModal,
      title: title.trim(),
      customerName: customerName || undefined,
      amount: amount ? Number(amount) : undefined,
      remark: urgency === '常规' ? remark : `[${urgency}] ${remark}`,
    });
  };

  return (
    <Drawer
      open={Boolean(startTemplateModal)}
      onClose={() => openStartWorkflow(null)}
      title={startTemplateModal ? `发起 · ${startTemplateModal.name}` : ''}
      subtitle={startTemplateModal ? `${startTemplateModal.category} · 约 ${startTemplateModal.avgDays}` : ''}
      widthClass="max-w-xl"
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => openStartWorkflow(null)}
            className="oa-btn-ghost text-xs"
          >
            取消
          </button>
          <button type="button" onClick={handleSubmit} className="oa-btn-brand text-xs">
            提交
          </button>
        </div>
      }
    >
      {startTemplateModal && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">标题 *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="oa-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">关联客户</label>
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
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">金额（元）</label>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="选填"
                className="oa-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">紧急程度</label>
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
            <label className="mb-1.5 block text-xs font-medium text-slate-600">申请说明</label>
            <textarea
              rows={4}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="补充审批事由或备注"
              className="oa-input"
            />
          </div>
        </form>
      )}
    </Drawer>
  );
};
