import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Award,
  Building2,
  Download,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { maskPhone } from '@/components/common/PermissionGuard';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { exportSafeCsv } from '@/utils/exportCsv';
import type { ChannelPartnerRecord } from '@/types/oa';

interface ChannelManagePageProps {
  mode?: 'archive' | 'operation';
}

const TIER_STYLE: Record<ChannelPartnerRecord['tier'], string> = {
  金牌总代: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80',
  核心银牌: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
  认证伙伴: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200',
};

export const ChannelManagePage: React.FC<ChannelManagePageProps> = ({ mode = 'archive' }) => {
  const {
    channels,
    addChannel,
    handoverChannels,
    addChannelFollowUp,
    hasPermission,
    pushToast,
  } = useOAStore();

  const canManage = hasPermission('channel:manage');
  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canExport = hasPermission('data:export');

  const [tierTab, setTierTab] = useState<'全部' | ChannelPartnerRecord['tier']>('全部');
  const [regionFilter, setRegionFilter] = useState('全部大区');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKw = useDebouncedValue(keyword, 180);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<
    'overview' | 'performance' | 'brands' | 'follows' | 'contracts' | 'handover' | 'credit'
  >('overview');
  const [followText, setFollowText] = useState('');

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [targetOwner, setTargetOwner] = useState('陈志远');

  const [createOpen, setCreateOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftTier, setDraftTier] = useState<ChannelPartnerRecord['tier']>('核心银牌');
  const [draftRegion, setDraftRegion] = useState<ChannelPartnerRecord['region']>('华南大区');
  const [draftTarget, setDraftTarget] = useState('800');
  const [draftContact, setDraftContact] = useState('');
  const [draftPhone, setDraftPhone] = useState('');

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === detailId) || null,
    [channels, detailId]
  );

  const filtered = useMemo(() => {
    const kw = debouncedKw.trim().toLowerCase();
    return channels.filter((c) => {
      if (tierTab !== '全部' && c.tier !== tierTab) return false;
      if (regionFilter !== '全部大区' && c.region !== regionFilter) return false;
      if (onlyOverdue && c.overdueFollowDays <= 14) return false;
      if (mode === 'operation' && c.status === '已冻结') return false;
      if (
        kw &&
        !c.name.toLowerCase().includes(kw) &&
        !c.code.toLowerCase().includes(kw) &&
        !c.owner.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [channels, tierTab, regionFilter, onlyOverdue, debouncedKw, mode]);

  const metrics = useMemo(() => {
    const totalTarget = channels.reduce((s, c) => s + c.annualTarget, 0);
    const totalActual = channels.reduce((s, c) => s + c.actualAmount, 0);
    const rate = totalTarget > 0 ? ((totalActual / totalTarget) * 100).toFixed(1) : '0.0';
    const overdueCount = channels.filter((c) => c.overdueFollowDays > 14).length;
    return { totalTarget, totalActual, rate, overdueCount };
  }, [channels]);

  const toggleAllCurrent = () => {
    const currentIds = filtered.map((c) => c.id);
    const allSelected = currentIds.length > 0 && currentIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : currentIds);
  };

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前角色未授予渠道数据导出权限', 'warning');
      return;
    }
    exportSafeCsv(
      mode === 'operation' ? '渠道经营管理' : '渠道伙伴档案',
      ['编码', '渠道伙伴名称', '级别', '大区', '合作状态', '负责人', '年目标(万)', '已完成(万)', '返点政策', '未跟进天数', '联系人', '联系电话'],
      filtered.map((c) => [
        c.code,
        c.name,
        c.tier,
        c.region,
        c.status,
        c.owner,
        c.annualTarget,
        c.actualAmount,
        c.rebateRate,
        c.overdueFollowDays,
        c.contactName,
        maskPhone(c.contactPhone, canUnmaskPhone),
      ])
    );
    pushToast(`已安全导出 ${filtered.length} 家渠道档案`, 'success');
  };

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            layoutId={`channel-tier-${mode}`}
            value={tierTab}
            onChange={(v) => setTierTab(v as '全部' | ChannelPartnerRecord['tier'])}
            options={[
              { value: '全部', label: '全部', count: channels.length },
              { value: '金牌总代', label: '金牌总代' },
              { value: '核心银牌', label: '核心银牌' },
              { value: '认证伙伴', label: '认证伙伴' },
            ]}
          />
          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option>全部大区</option>
            <option>华南大区</option>
            <option>华东大区</option>
            <option>华北大区</option>
            <option>西南大区</option>
          </select>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索渠道名称、编码、负责人..."
            className="w-52"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && canManage && (
            <button
              type="button"
              onClick={() => setHandoverOpen(true)}
              className="oa-btn-subtle h-8 px-3 text-xs"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              工作交接 ({selectedIds.length})
            </button>
          )}
          <button type="button" onClick={handleExport} className="oa-btn-ghost h-8 px-3 text-xs">
            <Download className="h-3.5 w-3.5" />
            导出
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="oa-btn-primary h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增渠道
            </button>
          )}
        </div>
      </FilterToolbar>

      <MetricBand cols={4}>
        <MetricTile
          label="签约渠道伙伴"
          value={`${channels.length} 家`}
          tone="brand"
          sparkline={[3, 4, 4, 5, 5, channels.length]}
          icon={<Building2 className="h-3.5 w-3.5" />}
          onClick={() => setOnlyOverdue(false)}
        />
        <MetricTile
          label="渠道累计签约额"
          value={`¥${metrics.totalActual.toLocaleString('zh-CN')}万`}
          trend="+31.4%"
          sparkline={[3800, 4200, 4700, 5200, 5750, metrics.totalActual]}
          tone="emerald"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="年度渠道达成率"
          value={`${metrics.rate}%`}
          progress={Math.min(100, Math.round(Number(metrics.rate)))}
          tone="brand"
          icon={<Award className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="超 14 天未跟进预警"
          value={`${metrics.overdueCount} 家`}
          subLabel={onlyOverdue ? '已筛选预警项' : '点击快速定位'}
          tone="rose"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          onClick={() => setOnlyOverdue((v) => !v)}
        />
      </MetricBand>

      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[980px] text-xs">
            <thead>
              <tr>
                <th className="w-10 pl-5 pr-2 py-2.5">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && filtered.every((c) => selectedIds.includes(c.id))}
                    onChange={toggleAllCurrent}
                  />
                </th>
                <th className="px-3 py-2.5">编码</th>
                <th className="px-3 py-2.5">渠道伙伴名称</th>
                <th className="px-3 py-2.5">等级 / 大区</th>
                <th className="px-3 py-2.5">状态</th>
                <th className="px-3 py-2.5">渠道经理</th>
                <th className="px-3 py-2.5 w-44">年度业绩达成</th>
                <th className="px-3 py-2.5">返点 / 客户数</th>
                <th className="px-3 py-2.5">未跟进</th>
                <th className="px-3 py-2.5">主要联系人</th>
                <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={11}
                  title="当前条件下暂无渠道伙伴记录"
                  onReset={() => {
                    setTierTab('全部');
                    setRegionFilter('全部大区');
                    setOnlyOverdue(false);
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((ch) => {
                  const pct = Math.min(100, Math.round((ch.actualAmount / Math.max(1, ch.annualTarget)) * 100));
                  const overdueHigh = ch.overdueFollowDays >= 30;
                  const overdueMed = ch.overdueFollowDays > 14 && !overdueHigh;
                  return (
                    <tr
                      key={ch.id}
                      onClick={() => {
                        setDetailId(ch.id);
                        setDetailTab('overview');
                      }}
                      className={`group cursor-pointer ${
                        selectedIds.includes(ch.id)
                          ? 'oa-row-selected'
                          : overdueHigh
                          ? 'oa-row-danger'
                          : 'oa-row'
                      }`}
                    >
                      <td className="pl-5 pr-2 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(ch.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, ch.id] : prev.filter((id) => id !== ch.id)
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-3">
                        <CodeChip value={ch.code} />
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5 group-hover:text-[#2356D8]">
                          <span>{ch.name}</span>
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F]">
                            <ShieldCheck className="h-2.5 w-2.5" />
                            {ch.creditLevel}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {ch.brands.map((b) => (
                            <span key={b} className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              {b}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${TIER_STYLE[ch.tier]}`}>
                          {ch.tier}
                        </span>
                        <div className="mt-0.5 text-[11px] text-slate-400">{ch.region}</div>
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge
                          value={
                            ch.status === '预警跟进'
                              ? '已超时'
                              : ch.status === '准入审核'
                              ? '待处理'
                              : '生效中'
                          }
                        />
                      </td>
                      <td className="px-3 py-3">
                        <AvatarChip name={ch.owner} showName size="sm" />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="font-bold text-slate-900">¥{ch.actualAmount}万</span>
                          <span className="text-slate-400">目标 {ch.annualTarget}万</span>
                        </div>
                        <div className="mt-1">
                          <ProgressBar value={pct} tone={pct >= 100 ? 'emerald' : pct < 65 ? 'amber' : 'brand'} />
                        </div>
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        <div className="font-semibold text-slate-800">{ch.rebateRate}</div>
                        <div className="text-[11px] text-slate-400">{ch.activeCustomers} 家客户</div>
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            overdueHigh
                              ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                              : overdueMed
                              ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                              : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                          }`}
                        >
                          {ch.overdueFollowDays} 天
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-700">{ch.contactName}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {maskPhone(ch.contactPhone, canUnmaskPhone)}
                        </div>
                      </td>
                      <td className="pl-3 pr-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <ActionPill
                          onClick={() => {
                            setDetailId(ch.id);
                            setDetailTab('follows');
                          }}
                        >
                          写跟进
                        </ActionPill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={channels.length}
          filteredTotal={filtered.length}
          selectedCount={selectedIds.length}
          summaryMetrics={[
            { label: '累计签约', value: `¥${metrics.totalActual.toLocaleString('zh-CN')}万`, tone: 'brand' },
            { label: '综合达成率', value: `${metrics.rate}%`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      {/* 7 页签渠道全景详情工作台 */}
      <Drawer
        open={Boolean(activeChannel)}
        onClose={() => setDetailId(null)}
        title={activeChannel?.name || ''}
        subtitle={
          activeChannel
            ? `${activeChannel.code} · ${activeChannel.tier} · ${activeChannel.region} · 资信 ${activeChannel.creditLevel}`
            : ''
        }
        widthClass="max-w-3xl"
      >
        {activeChannel && (
          <div className="space-y-4 text-xs">
            {/* 抽屉顶部 4 格核心指标速览 */}
            <div className="grid grid-cols-4 gap-2.5 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-3">
              <div>
                <div className="text-[11px] text-slate-400">完成率</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-[#2356D8]">
                  {Math.round((activeChannel.actualAmount / Math.max(1, activeChannel.annualTarget)) * 100)}%
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">阶梯返点</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-[#0F8A5F]">{activeChannel.rebateRate}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">覆盖客户</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">{activeChannel.activeCustomers} 家</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">未跟进天数</div>
                <div
                  className={`mt-0.5 text-sm font-bold tabular-nums ${
                    activeChannel.overdueFollowDays > 14 ? 'text-[#DC2626]' : 'text-slate-900'
                  }`}
                >
                  {activeChannel.overdueFollowDays} 天
                </div>
              </div>
            </div>

            <SegmentedTabs
              layoutId="channel-drawer-tabs"
              value={detailTab}
              onChange={(v) => setDetailTab(v as typeof detailTab)}
              options={[
                { value: 'overview', label: '基础档案' },
                { value: 'performance', label: '业绩返点' },
                { value: 'brands', label: '授权品牌' },
                { value: 'follows', label: '跟进时间轴', count: activeChannel.followLogs.length },
                { value: 'contracts', label: '关联履约', count: activeChannel.contractCount },
                { value: 'handover', label: '工作交接' },
                { value: 'credit', label: '资质信用' },
              ]}
            />

            {detailTab === 'overview' && (
              <div className="grid grid-cols-2 gap-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
                <div><span className="text-slate-400">渠道编码：</span><strong className="font-mono">{activeChannel.code}</strong></div>
                <div><span className="text-slate-400">合作状态：</span><strong>{activeChannel.status}</strong></div>
                <div><span className="text-slate-400">归属大区：</span><strong>{activeChannel.region}</strong></div>
                <div><span className="text-slate-400">渠道经理：</span><strong>{activeChannel.owner}</strong></div>
                <div><span className="text-slate-400">主要联系人：</span><strong>{activeChannel.contactName}</strong></div>
                <div>
                  <span className="text-slate-400">联系电话：</span>
                  <strong className="font-mono">{maskPhone(activeChannel.contactPhone, canUnmaskPhone)}</strong>
                </div>
                <div><span className="text-slate-400">最近跟进：</span><strong>{activeChannel.lastFollowAt}</strong></div>
                <div><span className="text-slate-400">资信等级：</span><strong className="text-[#0F8A5F]">{activeChannel.creditLevel}</strong></div>
              </div>
            )}

            {detailTab === 'performance' && (
              <SurfaceCard title="年度渠道任务达成与返点核算" tone="brand">
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <div className="text-slate-400">年度签约目标</div>
                    <div className="mt-1 text-lg font-bold tabular-nums">¥{activeChannel.annualTarget}万</div>
                  </div>
                  <div>
                    <div className="text-slate-400">累计已完成</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-[#2356D8]">¥{activeChannel.actualAmount}万</div>
                  </div>
                  <div>
                    <div className="text-slate-400">预估年度返点</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-[#0F8A5F]">
                      ¥{(activeChannel.actualAmount * (parseFloat(activeChannel.rebateRate) / 100)).toFixed(1)}万
                    </div>
                  </div>
                </div>
              </SurfaceCard>
            )}

            {detailTab === 'brands' && (
              <div className="grid grid-cols-2 gap-2.5">
                {activeChannel.brands.map((b) => (
                  <div key={b} className="flex items-center justify-between rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/70 px-4 py-3 font-semibold text-[#1D46B8]">
                    <span>{b}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#0F8A5F]">已授牌</span>
                  </div>
                ))}
              </div>
            )}

            {detailTab === 'follows' && (
              <div className="space-y-4">
                <div className="flex gap-2">
                  <input
                    value={followText}
                    onChange={(e) => setFollowText(e.target.value)}
                    placeholder="填写本次渠道拜访或商务跟进纪要，提交后自动清零超期预警..."
                    className="oa-input flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!followText.trim()) return;
                      addChannelFollowUp(activeChannel.id, followText);
                      setFollowText('');
                    }}
                    className="oa-btn-primary shrink-0 text-xs"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    记录跟进
                  </button>
                </div>
                <div className="relative space-y-3 pl-5 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-0.5 before:bg-[#DCE3EE]">
                  {activeChannel.followLogs.map((log, idx) => (
                    <div key={log.id} className="relative rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
                      <span
                        className={`absolute -left-[19px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                          idx === 0 ? 'bg-[#2356D8]' : 'bg-[#94A3B8]'
                        }`}
                      />
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-semibold text-slate-800">{log.operator}</span>
                        <span className="tabular-nums">{log.date}</span>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-slate-700">{log.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailTab === 'contracts' && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4 leading-relaxed text-slate-600">
                当前年度累计经由该渠道落单 <strong>{activeChannel.contractCount}</strong> 份销售框架/项目合同，覆盖终端客户{' '}
                <strong>{activeChannel.activeCustomers}</strong> 家，回款履约率 <strong>94.2%</strong>。
              </div>
            )}

            {detailTab === 'handover' && (
              <div className="space-y-3">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
                  当前第一责任渠道经理：<strong>{activeChannel.owner}</strong>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds([activeChannel.id]);
                      setHandoverOpen(true);
                    }}
                    className="oa-btn-subtle text-xs"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    发起该渠道工作交接
                  </button>
                )}
              </div>
            )}

            {detailTab === 'credit' && (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-4">
                <div><span className="text-slate-400">资信评级：</span><strong className="text-[#0F8A5F]">{activeChannel.creditLevel}</strong></div>
                <div><span className="text-slate-400">授信账期：</span><strong>60 天标准授信</strong></div>
                <div><span className="text-slate-400">合作协议有效期：</span><strong>至 2027-12-31</strong></div>
                <div><span className="text-slate-400">合规审计状态：</span><strong>已通过年度资质复核</strong></div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* 工作交接弹窗 */}
      <Modal
        open={handoverOpen}
        onClose={() => setHandoverOpen(false)}
        title="渠道伙伴工作交接"
        subtitle={`已选 ${selectedIds.length} 家渠道伙伴`}
        footer={
          <button
            type="button"
            onClick={() => {
              handoverChannels(selectedIds, targetOwner);
              setSelectedIds([]);
              setHandoverOpen(false);
            }}
            className="oa-btn-primary text-xs"
          >
            确认交接
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block font-medium text-slate-600">接收渠道经理</label>
          <select value={targetOwner} onChange={(e) => setTargetOwner(e.target.value)} className="oa-input">
            <option value="陈志远">陈志远（大客户销售部）</option>
            <option value="王海洋">王海洋（销售一部）</option>
            <option value="刘思远">刘思远（华东区域）</option>
            <option value="林小燕">林小燕（存量经营部）</option>
          </select>
        </div>
      </Modal>

      {/* 新增渠道弹窗 */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增渠道代理伙伴"
        footer={
          <button
            type="button"
            onClick={() => {
              if (!draftName.trim()) {
                pushToast('请填写渠道企业名称', 'warning');
                return;
              }
              addChannel({
                name: draftName.trim(),
                tier: draftTier,
                region: draftRegion,
                status: '准入审核',
                owner: '陈志远',
                annualTarget: Number(draftTarget) || 600,
                actualAmount: 0,
                rebateRate: draftTier === '金牌总代' ? '6.0%' : '4.5%',
                activeCustomers: 0,
                contractCount: 0,
                overdueFollowDays: 0,
                lastFollowAt: '',
                brands: ['华为', '深信服'],
                contactName: draftContact.trim() || '待补充',
                contactPhone: draftPhone.trim() || '13800000000',
                creditLevel: 'AA',
              });
              setDraftName('');
              setDraftContact('');
              setDraftPhone('');
              setCreateOpen(false);
            }}
            className="oa-btn-primary text-xs"
          >
            提交准入建档
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <input value={draftName} onChange={(e) => setDraftName(e.target.value)} placeholder="渠道伙伴企业全称 *" className="oa-input" />
          <div className="grid grid-cols-2 gap-3">
            <select value={draftTier} onChange={(e) => setDraftTier(e.target.value as ChannelPartnerRecord['tier'])} className="oa-input">
              <option value="金牌总代">金牌总代</option>
              <option value="核心银牌">核心银牌</option>
              <option value="认证伙伴">认证伙伴</option>
            </select>
            <select value={draftRegion} onChange={(e) => setDraftRegion(e.target.value as ChannelPartnerRecord['region'])} className="oa-input">
              <option value="华南大区">华南大区</option>
              <option value="华东大区">华东大区</option>
              <option value="华北大区">华北大区</option>
              <option value="西南大区">西南大区</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input value={draftTarget} onChange={(e) => setDraftTarget(e.target.value)} placeholder="年度目标（万元）" className="oa-input tabular-nums" />
            <input value={draftContact} onChange={(e) => setDraftContact(e.target.value)} placeholder="主要联系人" className="oa-input" />
          </div>
          <input value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} placeholder="联系电话" className="oa-input tabular-nums" />
        </div>
      </Modal>
    </PageShell>
  );
};
