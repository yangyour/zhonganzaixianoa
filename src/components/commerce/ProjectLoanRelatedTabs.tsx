import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Package, Plus } from 'lucide-react';
import { DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { EmptyState } from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import type {
  ProjectLoanLedgerType,
  ProjectLoanRecord,
  TechTestWorkorder,
} from '@/services/api/projectLoan.api';

export type LoanDetailTabKey =
  | 'items'
  | 'deposit_in'
  | 'payment'
  | 'vendor_loan'
  | 'stock_in'
  | 'stock_out'
  | 'workorders'
  | 'returns';

const DETAIL_TABS: readonly { key: LoanDetailTabKey; label: string; ledgerTypes?: ProjectLoanLedgerType[] }[] = [
  { key: 'items', label: '产品清单' },
  { key: 'deposit_in', label: '押金收款核销', ledgerTypes: ['押金收款核销'] },
  { key: 'payment', label: '付款申请/核销', ledgerTypes: ['付款申请', '付款核销'] },
  { key: 'vendor_loan', label: '厂家借测', ledgerTypes: ['厂家借测单'] },
  { key: 'stock_in', label: '入库单', ledgerTypes: ['入库单'] },
  { key: 'stock_out', label: '出库单', ledgerTypes: ['出库单'] },
  { key: 'workorders', label: '测试工单' },
  { key: 'returns', label: '借测退还', ledgerTypes: ['借测退还', '押金退还核销', '采购退还'] },
];

interface Props {
  loan: ProjectLoanRecord;
  linkedWorkorders: TechTestWorkorder[];
  busy: string | null;
  onOpenLedgerPreset: (type: ProjectLoanLedgerType) => void;
  onDispatchWorkorder: () => void;
  onNavigateWorkorder?: (wo: TechTestWorkorder) => void;
}

export const ProjectLoanRelatedTabs: React.FC<Props> = ({
  loan,
  linkedWorkorders,
  busy,
  onOpenLedgerPreset,
  onDispatchWorkorder,
  onNavigateWorkorder,
}) => {
  const [tab, setTab] = useState<LoanDetailTabKey>('items');

  useEffect(() => {
    setTab('items');
  }, [loan.id]);

  const filteredLedgers = useMemo(() => {
    const activeDef = DETAIL_TABS.find((t) => t.key === tab);
    if (!activeDef?.ledgerTypes) return [];
    return loan.ledgers.filter((l) => activeDef.ledgerTypes!.includes(l.ledgerType));
  }, [loan.ledgers, tab]);

  return (
    <DrawerSection title="关联单据与台账明细" icon={<Package className="h-3.5 w-3.5" />} tone="cyan" noPadding>
      <div className="flex flex-wrap items-center gap-1 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3 py-2">
        {DETAIL_TABS.map((t) => {
          const count =
            t.key === 'items'
              ? loan.items.length
              : t.key === 'workorders'
              ? linkedWorkorders.length
              : loan.ledgers.filter((l) => t.ledgerTypes?.includes(l.ledgerType)).length;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(t.key)}
              className={`inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition ${
                active ? 'bg-[#2356D8] text-white' : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <span>{t.label}</span>
              <span className={`tabular-nums text-[10.5px] ${active ? 'text-white/80' : 'text-slate-400'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="p-3.5">
        {tab === 'items' && (
          <div tabIndex={0} role="region" aria-label="借测设备" className="overflow-x-auto">
            <table className="oa-table w-full min-w-[610px] text-xs">
              <thead>
                <tr>
                  <th className="py-2 pr-3">品牌与产品线</th>
                  <th className="px-2 py-2">设备名称 / 型号</th>
                  <th className="px-2 py-2">SN 码</th>
                  <th className="px-2 py-2 text-right">数量</th>
                  <th className="px-2 py-2 text-right">单台押金</th>
                  <th className="py-2 pl-2">仓管状态</th>
                </tr>
              </thead>
              <tbody>
                {loan.items.map((it) => (
                  <tr key={it.id} className="oa-row">
                    <td className="py-2 pr-3">
                      <VendorLogo brand={it.vendorBrand} size="xs" variant="pill" />
                      <div className="mt-0.5 text-[11px] text-slate-400">{it.productLine}</div>
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-medium text-slate-800">{it.productName}</div>
                      <div className="font-mono text-[11px] text-slate-400">{it.productModel}</div>
                    </td>
                    <td className="px-2 py-2">
                      {it.snCode && it.snCode !== '待原厂分配' && it.snCode !== '待分配' ? (
                        <CodeChip value={it.snCode} />
                      ) : (
                        <span className="text-[11px] text-slate-400">待分配</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{it.quantity}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">¥{it.unitDeposit.toLocaleString()}</td>
                    <td className="py-2 pl-2"><StatusBadge value={it.warehouseStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'workorders' && (
          <div className="space-y-2">
            <div className="flex justify-end">
              <button type="button" onClick={onDispatchWorkorder} disabled={Boolean(busy)} className="oa-btn-brand h-7 whitespace-nowrap px-2.5 text-[11px] disabled:opacity-50">
                <Plus className="h-3 w-3" />
                {busy === 'wo' ? '派发中...' : '派发关联测试工单'}
              </button>
            </div>
            {linkedWorkorders.length === 0 ? (
              <EmptyState title="暂无关联技术测试工单" />
            ) : (
              linkedWorkorders.map((wo) => (
                <div
                  key={wo.id}
                  role={onNavigateWorkorder ? 'link' : undefined}
                  tabIndex={onNavigateWorkorder ? 0 : undefined}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && event.key === 'Enter') onNavigateWorkorder?.(wo);
                  }}
                  onClick={() => onNavigateWorkorder?.(wo)}
                  className={`flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] py-2 last:border-b-0 ${
                    onNavigateWorkorder ? 'cursor-pointer rounded-lg px-2 transition hover:bg-[#F7F9FC]' : ''
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CodeChip value={wo.code} />
                      <span className="font-semibold text-slate-800">{wo.productLine}</span>
                      <StatusBadge value={wo.stage} />
                      <StatusBadge value={wo.testResult} />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      技术支持：{wo.techOwner} · 计划 {wo.plannedManDays} 人天 / 实际 {wo.actualManDays} 人天
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                    <span>{wo.updatedAt}</span>
                    {onNavigateWorkorder && <ArrowUpRight className="h-3.5 w-3.5 text-[#2356D8]" />}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab !== 'items' && tab !== 'workorders' && (
          <div className="space-y-2">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onOpenLedgerPreset(DETAIL_TABS.find((t) => t.key === tab)?.ledgerTypes?.[0] || '押金收款核销')}
                className="oa-btn-subtle h-7 px-2.5 text-[11px]"
              >
                <Plus className="h-3 w-3" />
                新增该类流水
              </button>
            </div>
            {filteredLedgers.length === 0 ? (
              <EmptyState title="暂无登记记录" />
            ) : (
              <div className="overflow-x-auto">
              <table className="oa-table min-w-[600px] w-full text-xs">
                <thead>
                  <tr>
                    <th className="whitespace-nowrap py-2 pr-2">单据号</th>
                    <th className="whitespace-nowrap px-2 py-2">类型</th>
                    <th className="whitespace-nowrap px-2 py-2 text-right">金额</th>
                    <th className="whitespace-nowrap px-2 py-2">SN / 备注</th>
                    <th className="whitespace-nowrap py-2 pl-2 text-right">经办与时间</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedgers.map((lg) => (
                    <tr key={lg.id} className="oa-row">
                      <td className="whitespace-nowrap py-2 pr-2"><CodeChip value={lg.refNo} /></td>
                      <td className="whitespace-nowrap px-2 py-2 font-medium text-slate-700">{lg.ledgerType}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums">
                        {lg.amount > 0 ? `¥${lg.amount.toLocaleString()}` : '—'}
                      </td>
                      <td className="px-2 py-2 text-slate-600">
                        {lg.snCodes.length > 0 && <div className="font-mono text-[11px] text-[#1D46B8]">{lg.snCodes.join(', ')}</div>}
                        <div>{lg.note}</div>
                      </td>
                      <td className="whitespace-nowrap py-2 pl-2 text-right text-[11px] text-slate-500 tabular-nums">
                        {lg.operatorName} · {lg.createdAt}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
        )}
      </div>
    </DrawerSection>
  );
};
