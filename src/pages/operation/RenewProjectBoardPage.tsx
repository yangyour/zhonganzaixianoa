import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
  AvatarChip,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { RENEWAL_CHECK_LABELS } from '@/mock/hubSeedData';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

const RENEW_COLUMNS: { key: '必签' | '可控' | '参与'; label: string; dot: string; badgeCls: string }[] = [
  { key: '必签', label: '必签续费池', dot: 'bg-[#0F8A5F]', badgeCls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200' },
  { key: '可控', label: '可控续费池', dot: 'bg-[#2356D8]', badgeCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]' },
  { key: '参与', label: '参与跟进池', dot: 'bg-[#D97706]', badgeCls: 'bg-amber-50 text-[#B45309] ring-amber-200' },
];

type ExpiryFilter = '全部' | '已过期' | '30天内' | '60天内' | '90天内';

export const RenewProjectBoardPage: React.FC = () => {
  const {
    getVisibleHubRows,
    toggleRenewalCheck,
    confirmRenewalWin,
    autoGenerateExpiringRenewals,
    updateHubRow,
    openStartWorkflow,
    pushToast,
  } = useOAStore();

  const rows = getVisibleHubRows('renewProject');
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>('全部');
  const [expandedCol, setExpandedCol] = useState<'必签' | '可控' | '参与'>('必签');
  const [keyword, setKeyword] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter((r) => {
      const days = r.daysToExpiry ?? 45;
      if (expiryFilter === '已过期' && days >= 0) return false;
      if (expiryFilter === '30天内' && (days < 0 || days > 30)) return false;
      if (expiryFilter === '60天内' && (days < 0 || days > 60)) return false;
      if (expiryFilter === '90天内' && (days < 0 || days > 90)) return false;
      if (
        kw &&
        !r.title.toLowerCase().includes(kw) &&
        !r.customer.toLowerCase().includes(kw) &&
        !r.code.toLowerCase().includes(kw) &&
        !(r.snCode || '').toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, expiryFilter, keyword]);

  const metrics = useMemo(() => {
    const totalAmt = filtered.reduce((s, r) => s + (r.amount || 0), 0);
    const lastYearAmt = filtered.reduce((s, r) => s + (r.lastYearPremium || r.amount || 0), 0);
    const retainRate = lastYearAmt > 0 ? Math.round((totalAmt / lastYearAmt) * 100) : 100;
    const urgentCount = filtered.filter((r) => (r.daysToExpiry ?? 99) <= 30).length;
    const verifiedCount = filtered.filter((r) => (r.renewalChecks || []).every(Boolean)).length;
    return { totalAmt, retainRate, urgentCount, verifiedCount };
  }, [filtered]);

  const activeRow = useMemo(() => rows.find((r) => r.id === activeId) || null, [rows, activeId]);

  const renderExpiryChip = (days?: number) => {
    if (days === undefined) return null;
    if (days < 0) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-[#DC2626] ring-1 ring-rose-200">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          已过保 {Math.abs(days)}天
        </span>
      );
    }
    if (days <= 30) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-[#B45309] ring-1 ring-amber-200">
          <CalendarClock className="h-3 w-3 shrink-0" />
          剩 {days} 天
        </span>
      );
    }
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
        剩 {days} 天
      </span>
    );
  };

  return (
    <PageShell>
      {/* 顶部 3 栏续费经营节奏带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="在途续费总额"
          value={`¥${(metrics.totalAmt / 10000).toFixed(1)}`}
          unit={`万 · ${filtered.length} 个续约包`}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="30天内临期 / 已过保预警"
          value={metrics.urgentCount}
          unit="项需优先锁定预算"
          icon={<CalendarClock className="h-3.5 w-3.5" />}
          tone={metrics.urgentCount > 0 ? 'rose' : 'emerald'}
        />
        <MetricTile
          label="续签核验达成"
          value={`${metrics.retainRate}%`}
          unit={`核验齐备 ${metrics.verifiedCount}/${filtered.length}`}
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={Math.min(100, metrics.retainRate)}
        />
      </MetricBand>

      {/* 单行筛选工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <FilterPillGroup
          layoutId="renew-expiry-pills"
          value={expiryFilter}
          onChange={(v) => setExpiryFilter(v as ExpiryFilter)}
          options={(['全部', '已过期', '30天内', '60天内', '90天内'] as const).map((e) => ({
            value: e,
            label: e === '全部' ? '全部到期窗' : e,
          }))}
        />

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户、续费单号或设备 SN 码..."
            widthClass="w-52"
          />
          <button
            type="button"
            onClick={() => autoGenerateExpiringRenewals()}
            className="oa-btn-ghost h-8 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
            扫描90天到期自动建单
          </button>
          <button
            type="button"
            onClick={() => {
              const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew') || WORKFLOW_TEMPLATES[0];
              openStartWorkflow(tpl);
            }}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            发起续费商机
          </button>
        </div>
      </FilterToolbar>

      {/* 必签 / 可控 / 参与 60%/20%/20% 横向手风琴三栏续费看板 */}
      <div className="grid grid-cols-1 gap-4 px-6 pb-6 pt-3 lg:grid-cols-12">
        {RENEW_COLUMNS.map((col) => {
          const colItems = filtered.filter((r) => r.status === col.key);
          const colSum = colItems.reduce((s, r) => s + (r.amount || 0), 0);
          const isExpanded = expandedCol === col.key;
          return (
            <section
              key={col.key}
              className={`flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all ${
                isExpanded ? 'lg:col-span-6 ring-1 ring-[#C7D8FE]' : 'lg:col-span-3'
              }`}
            >
              <button
                type="button"
                onClick={() => setExpandedCol(col.key)}
                className="flex w-full items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-3 text-left hover:bg-[#F3F6FA]"
              >
                <div className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                  <h2 className="text-[13.5px] font-bold text-slate-900">{col.label}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset ${col.badgeCls}`}>
                    {colItems.length} 单
                  </span>
                </div>
                <span className="text-xs font-bold tabular-nums text-[#2356D8]">
                  ¥{(colSum / 10000).toFixed(1)}万
                </span>
              </button>

              <div className="flex-1 space-y-2.5 p-3">
                {colItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#DCE3EE] py-10 text-center text-xs text-slate-400">
                    暂无该梯队续费项目
                  </div>
                ) : (
                  colItems.map((row: HubRow) => {
                    const checksDone = (row.renewalChecks || [false, false]).filter(Boolean).length;
                    return (
                      <div
                        key={row.id}
                        onClick={() => setActiveId(row.id)}
                        className="cursor-pointer rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-xs transition hover:border-[#2356D8]/50 hover:shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 truncate font-semibold text-slate-900" title={row.title}>
                            {row.title}
                          </div>
                          {renderExpiryChip(row.daysToExpiry)}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">{row.customer}</div>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {row.brand && <StatusBadge value={row.brand} />}
                            {row.snCode && (
                              <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                                SN {row.snCode.slice(-8)}
                              </span>
                            )}
                          </div>
                          <span className="text-sm font-bold tabular-nums text-[#2356D8]">
                            ¥{((row.amount || 0) / 10000).toFixed(1)}万
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between border-t border-[#EDF2F7] pt-2.5">
                          <AvatarChip name={row.owner} showName size="sm" />
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                checksDone === 2
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'bg-amber-50 text-[#B45309]'
                              }`}
                            >
                              核验 {checksDone}/2
                            </span>
                            <ProgressBar value={row.progress || 50} widthClass="w-12" />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* 续费详情与防虚报门禁抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={
          (activeRow?.progress || 0) >= 100
            ? 'emerald'
            : (activeRow?.daysToExpiry ?? 45) <= 30
            ? 'amber'
            : 'brand'
        }
        widthClass="max-w-2xl"
        footer={
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['必签', '可控', '参与'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => {
                      updateHubRow('renewProject', activeRow.id, { status: tier });
                      pushToast(`已将 ${activeRow.code} 调整至「${tier}」续费池`, 'info');
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      activeRow.status === tier
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F7F9FC]'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_price_approval') || WORKFLOW_TEMPLATES[0];
                    setActiveId(null);
                    openStartWorkflow(tpl, {
                      title: `${activeRow.title} 续费价格审批`,
                      customerName: activeRow.customer,
                      amount: activeRow.amount,
                      remark: `关联续费单：${activeRow.code}（SN: ${activeRow.snCode || '-'}）`,
                    });
                  }}
                  className="oa-btn-ghost text-xs"
                >
                  发起价格审批
                </button>
                {(activeRow.progress || 0) < 100 ? (
                  <button
                    type="button"
                    onClick={() => confirmRenewalWin(activeRow.id)}
                    className="oa-btn-brand text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    核验并转续约合同
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    已转正式续约合同
                  </span>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {activeRow && (() => {
          const checkDone = (activeRow.renewalChecks || [false, false]).filter(Boolean).length;
          const growthPct =
            activeRow.lastYearPremium && activeRow.amount
              ? (((activeRow.amount - activeRow.lastYearPremium) / activeRow.lastYearPremium) * 100).toFixed(1)
              : null;
          return (
            <div className="space-y-4 text-xs">
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge
                      value={activeRow.progress || 50}
                      size={64}
                      strokeWidth={6}
                      color={(activeRow.progress || 0) >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel="进度"
                    />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">本次预估续费额</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-[#2356D8]">
                        ¥{(activeRow.amount || 0).toLocaleString('zh-CN')}
                      </div>
                      {activeRow.lastYearPremium && (
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums text-slate-500">
                          <span>去年 ¥{activeRow.lastYearPremium.toLocaleString('zh-CN')}</span>
                          {growthPct && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                Number(growthPct) >= 0
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'bg-rose-50 text-[#DC2626]'
                              }`}
                            >
                              {Number(growthPct) >= 0 ? `+${growthPct}%` : `${growthPct}%`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <DrawerKvGrid
                    cols={2}
                    className="flex-1"
                    items={[
                      {
                        label: '续费单号',
                        value: (
                          <CodeChip
                            value={activeRow.code}
                            onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                          />
                        ),
                      },
                      {
                        label: '维保到期日',
                        value: (
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <span>{activeRow.expiryDate || activeRow.date}</span>
                            {renderExpiryChip(activeRow.daysToExpiry)}
                          </span>
                        ),
                      },
                      {
                        label: '绑定在保设备 SN',
                        value: (
                          <span className="font-mono">{activeRow.snCode || '待关联资产 SN'}</span>
                        ),
                      },
                      {
                        label: '续费负责人',
                        value: <AvatarChip name={activeRow.owner} size="sm" />,
                      },
                    ]}
                  />
                </div>
              </DrawerSection>

              <DrawerSection
                title="续签前核验"
                icon={<ShieldCheck className="h-3.5 w-3.5" />}
                tone="amber"
                badge={
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                      checkDone === 2
                        ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                        : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                    }`}
                  >
                    {checkDone}/2
                  </span>
                }
              >
                <div className="space-y-2">
                  {RENEWAL_CHECK_LABELS.map((label, idx) => {
                    const checked = Boolean(activeRow.renewalChecks?.[idx]);
                    return (
                      <label
                        key={label}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition ${
                          checked
                            ? 'border-emerald-200 bg-emerald-50/45 text-slate-900'
                            : 'border-[#E2E8F0] bg-white text-slate-800 hover:border-amber-300'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRenewalCheck(activeRow.id, idx)}
                            className="h-4 w-4 accent-[#0F8A5F]"
                          />
                          <span className="font-medium">{label}</span>
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            checked ? 'bg-emerald-50 text-[#0F8A5F]' : 'bg-amber-50 text-[#B45309]'
                          }`}
                        >
                          {checked ? '已核验' : '待核验'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </DrawerSection>

              <DrawerSection
                title="续费推进策略与备忘"
                icon={<FileText className="h-3.5 w-3.5" />}
                tone="brand"
              >
                <p className="leading-relaxed text-slate-600">
                  {activeRow.extra ||
                    `当前位于「${activeRow.status}」续费池，核验通过后可转为正式续约合同。`}
                </p>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>
    </PageShell>
  );
};
