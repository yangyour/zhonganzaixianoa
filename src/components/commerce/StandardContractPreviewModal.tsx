import React, { useState } from 'react';
import { CheckCircle2, Printer, ShieldCheck, Stamp } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { useOAStore } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

interface StandardContractPreviewModalProps {
  open: boolean;
  onClose: () => void;
  contract: HubRow | null;
}

function toChineseRmb(amount: number): string {
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
  const units = ['', '拾', '佰', '仟'];
  const bigUnits = ['', '万', '亿'];
  const num = Math.round(Math.max(0, amount));
  if (num === 0) return '零元整';
  let result = '';
  let str = String(num);
  let groupIndex = 0;
  while (str.length > 0) {
    const chunk = str.slice(-4);
    str = str.slice(0, -4);
    let chunkStr = '';
    let zeroFlag = false;
    for (let i = 0; i < chunk.length; i++) {
      const d = Number(chunk[i]);
      const pos = chunk.length - 1 - i;
      if (d === 0) {
        zeroFlag = true;
      } else {
        if (zeroFlag) {
          chunkStr += '零';
          zeroFlag = false;
        }
        chunkStr += digits[d] + units[pos];
      }
    }
    if (chunkStr) {
      result = chunkStr + bigUnits[groupIndex] + result;
    }
    groupIndex++;
  }
  return `${result}元整`;
}

export const StandardContractPreviewModal: React.FC<StandardContractPreviewModalProps> = ({
  open,
  onClose,
  contract,
}) => {
  const { projects, customers, hasPermission, pushToast } = useOAStore();
  const [stamped, setStamped] = useState(true);
  const [templateType, setTemplateType] = useState<'sales' | 'service'>('sales');

  if (!contract) return null;

  const canDownload = hasPermission('data:download');
  const linkedProject = projects.find(
    (p) => p.id === contract.linkedProjectId || p.customerName === contract.customer
  );
  const matchedCustomer = customers.find((c) => c.name === contract.customer);
  const amount = contract.amount || 0;
  const downPay = Math.round(amount * 0.3);
  const arrivePay = Math.round(amount * 0.6);
  const finalPay = Math.max(0, amount - downPay - arrivePay);

  const lineItems =
    linkedProject?.items && linkedProject.items.length > 0
      ? linkedProject.items.map((it, idx) => ({
          no: idx + 1,
          brand: it.brand,
          name: `${it.productName}（${it.model}）`,
          spec: it.spec,
          qty: it.qty,
          unit: it.unit,
          unitPrice: it.unitPrice,
          subtotal: it.qty * it.unitPrice,
        }))
      : [
          {
            no: 1,
            brand: contract.brand || '深信服',
            name: `${contract.title.replace(/合同$/, '')} 主设备与软件授权`,
            spec: '原厂标准硬件及3年核心安全特征库升级服务',
            qty: 2,
            unit: '套',
            unitPrice: Math.round((amount * 0.75) / 2),
            subtotal: Math.round(amount * 0.75),
          },
          {
            no: 2,
            brand: '众安服务',
            name: '原厂级现场安装部署、联调割接及 7×24 维保支持',
            spec: '含 PMP 启动会、竣工验收文档与首年 MSP 托管巡检',
            qty: 1,
            unit: '项',
            unitPrice: amount - Math.round(amount * 0.75),
            subtotal: amount - Math.round(amount * 0.75),
          },
        ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`公司固定制式合同模板 · ${contract.code}`}
      subtitle="标准无纸化在线套打与电子用印预览"
      maxWidthClass="max-w-3xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" />
            <span>
              {linkedProject?.items?.length
                ? `已自动回填商机设备清单（${linkedProject.items.length}项）与客户地址`
                : '已自动代入客户工商抬头、设备明细与标准法务条款'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-[#E9EFF7] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setTemplateType('sales')}
                className={`rounded-md px-2 py-1 font-semibold ${templateType === 'sales' ? 'bg-white text-[#2356D8]' : 'text-slate-600'}`}
              >
                产品购销
              </button>
              <button
                type="button"
                onClick={() => setTemplateType('service')}
                className={`rounded-md px-2 py-1 font-semibold ${templateType === 'service' ? 'bg-white text-[#2356D8]' : 'text-slate-600'}`}
              >
                维保服务
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setStamped((v) => !v);
                pushToast(stamped ? '已撤回电子印章与骑缝章预览' : '已加盖电子合同专用章及骑缝章', 'info');
              }}
              className={`oa-btn-ghost text-xs ${stamped ? 'border-rose-200 text-[#BE123C]' : ''}`}
            >
              <Stamp className="h-3.5 w-3.5" />
              {stamped ? '撤回电子章' : '加盖电子合同章'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!canDownload) {
                  pushToast('当前账号无「附件下载/合同导出」权限，仅支持在线阅览', 'warning');
                  return;
                }
                window.print();
                pushToast('已调起浏览器打印/导出 PDF 制式合同', 'success');
              }}
              className={`text-xs ${canDownload ? 'oa-btn-brand' : 'oa-btn-ghost cursor-not-allowed opacity-60'}`}
            >
              <Printer className="h-3.5 w-3.5" />
              {canDownload ? '导出 PDF / 打印' : '无导出权限'}
            </button>
          </div>
        </div>
      }
    >
      {/* A4 纸面仿真预览容器 */}
      <div className="relative rounded-xl border border-[#CBD5E1] bg-white p-6 text-xs text-slate-800 shadow-inner sm:p-8">
        {stamped && (
          <div className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 rounded-l-full border-y-2 border-l-2 border-[#DC2626]/70 bg-rose-50/40 px-1.5 py-4 text-[9px] font-extrabold tracking-widest text-[#DC2626] [writing-mode:vertical-rl]">
            骑缝章 · 众安信息
          </div>
        )}
        <div className="border-b-2 border-slate-900 pb-4 text-center">
          <div className="text-[11px] tracking-[0.28em] text-slate-500">
            {templateType === 'sales' ? 'STANDARD COMMERCIAL CONTRACT' : 'STANDARD MSP & MAINTENANCE AGREEMENT'}
          </div>
          <h2 className="mt-1 text-lg font-bold tracking-wider text-slate-900">
            {templateType === 'sales'
              ? '网络安全产品购销及技术服务制式合同'
              : '年度安全运维、维保及 MSP 托管技术服务制式合同'}
          </h2>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-500 tabular-nums">
            <span>合同编号：{contract.code}</span>
            <span>签订日期：{contract.date}</span>
            <span>签订地点：中国 · 深圳</span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:grid-cols-2">
          <div>
            <div className="text-[11px] text-slate-400">甲方（采购方 / 需方）</div>
            <div className="mt-0.5 text-[13px] font-bold text-slate-900">{contract.customer}</div>
            <div className="mt-1 text-[11px] text-slate-500">
              收货/履约地址：{contract.deliveryAddress || matchedCustomer?.address || '深圳市南山区科技园核心机房'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">乙方（供应方 / 供方）</div>
            <div className="mt-0.5 text-[13px] font-bold text-slate-900">深圳市众安信息技术有限公司</div>
            <div className="mt-1 text-[11px] text-slate-500">客户经理：{contract.owner} · 统一社会信用代码 91440300MA5D88XXXX</div>
          </div>
        </div>

        <div className="mt-5">
          <div className="mb-2 font-bold text-slate-900">第一条 产品配置、服务内容及含税价款</div>
          <table className="w-full border-collapse border border-[#CBD5E1] text-[11.5px]">
            <thead>
              <tr className="bg-[#F3F6FA] text-slate-700">
                <th className="border border-[#CBD5E1] px-2 py-1.5 text-center">序号</th>
                <th className="border border-[#CBD5E1] px-2 py-1.5 text-left">品牌 / 产品及服务名称</th>
                <th className="border border-[#CBD5E1] px-2 py-1.5 text-right">数量</th>
                <th className="border border-[#CBD5E1] px-2 py-1.5 text-right">含税单价</th>
                <th className="border border-[#CBD5E1] px-2 py-1.5 text-right">含税小计</th>
              </tr>
            </thead>
            <tbody>
              {lineItems.map((it) => (
                <tr key={it.no}>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono">{it.no}</td>
                  <td className="border border-[#CBD5E1] px-2 py-2">
                    <div className="font-semibold text-slate-900">
                      [{it.brand}] {it.name}
                    </div>
                    <div className="text-[10.5px] text-slate-500">{it.spec}</div>
                  </td>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-right tabular-nums">
                    {it.qty} {it.unit}
                  </td>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-right tabular-nums">
                    ¥{it.unitPrice.toLocaleString('zh-CN')}
                  </td>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-right font-semibold tabular-nums">
                    ¥{it.subtotal.toLocaleString('zh-CN')}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#F8FAFC] font-bold">
                <td colSpan={4} className="border border-[#CBD5E1] px-2 py-2 text-right">
                  合同含税总金额（大写：{toChineseRmb(amount)}）
                </td>
                <td className="border border-[#CBD5E1] px-2 py-2 text-right text-[#2356D8] tabular-nums">
                  ¥{amount.toLocaleString('zh-CN')}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-4 space-y-2 leading-relaxed text-slate-700">
          <div>
            <strong className="text-slate-900">第二条 付款方式与核销节点：</strong>
            本合同采用分期对公转账结算：（1）合同生效后 5 个工作日内支付首付款 30%（¥{downPay.toLocaleString('zh-CN')}）；（2）设备到货签收后 10 个工作日内支付到货款 60%（¥{arrivePay.toLocaleString('zh-CN')}）；（3）终验合格并开具全额增值税专用发票后支付尾款 10%（¥{finalPay.toLocaleString('zh-CN')}）。
          </div>
          <div>
            <strong className="text-slate-900">第三条 交付实施与质保服务：</strong>
            乙方严格遵循 PMP 项目交付七步法执行实施，提供 7×24 小时 400 热线及企业微信专属服务群响应；若纳入 MSP 托管客户，自动同步工单闭环与季度安全基线报告。
          </div>
        </div>

        {/* 签章落款区 */}
        <div className="relative mt-6 grid grid-cols-2 gap-6 border-t border-[#E2E8F0] pt-5">
          <div className="space-y-2">
            <div className="font-bold text-slate-900">甲方（盖章）：{contract.customer}</div>
            <div className="text-slate-500">授权代表签字：_______________________</div>
            <div className="text-slate-500">日期：2026 年 12 月 ____ 日</div>
          </div>
          <div className="relative space-y-2">
            <div className="font-bold text-slate-900">乙方（盖章）：深圳市众安信息技术有限公司</div>
            <div className="text-slate-500">授权代表签字：{contract.owner}</div>
            <div className="text-slate-500">日期：{contract.date}</div>

            {stamped && (
              <div className="pointer-events-none absolute -top-4 right-4 flex h-24 w-24 -rotate-12 flex-col items-center justify-center rounded-full border-[2.5px] border-[#DC2626]/85 bg-rose-50/20 text-[#DC2626] shadow-sm">
                <div className="text-[8.5px] font-bold tracking-widest">深圳市众安信息技术</div>
                <ShieldCheck className="my-0.5 h-5 w-5" />
                <div className="text-[10px] font-extrabold tracking-wider">合同专用章</div>
                <div className="font-mono text-[7.5px] opacity-80">440305089211</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
