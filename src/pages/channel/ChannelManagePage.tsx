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
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { RingGauge } from '@/components/ui/DataVizKit';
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
            placeholder="搜索渠道 / 负责人"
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
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {ch.brands.map((b) => (
                            <VendorLogo
                              key={b}
                              brand={b}
                              size="xs"
                              variant="pill"
                              className="!px-2 !py-0.5 !text-[10px] !font-medium"
                            />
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
        badge={activeChannel ? <StatusBadge value={activeChannel.status} /> : undefined}
        tone={
          activeChannel && activeChannel.overdueFollowDays > 14 ? 'rose' : 'brand'
        }
        widthClass="max-w-3xl"
      >
        {activeChannel && (() => {
          const chRate = Math.round(
            (activeChannel.actualAmount / Math.max(1, activeChannel.annualTarget)) * 100
          );
          return (
            <div className="space-y-4 text-xs">
              {/* 抽屉顶部指标速览浮卡 */}
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge
                      value={chRate}
                      size={62}
                      strokeWidth={6}
                      color={chRate >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel="达成"
                    />
                    <div>
                      <div className="text-[11px] text-slate-400">累计签约 / 目标</div>
                      <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                        ¥{activeChannel.actualAmount}万{' '}
                        <span className="text-xs font-normal text-slate-400">
                          / {activeChannel.annualTarget}万
                        </span>
                      </div>
                    </div>
                  </div>
                  <DrawerKvGrid
                    cols={3}
                    className="flex-1"
                    items={[
                      {
                        label: '阶梯返点',
                        value: (
                          <span className="tabular-nums text-[#0F8A5F]">
                            {activeChannel.rebateRate}
                          </span>
                        ),
                      },
                      {
                        label: '覆盖终端客户',
                        value: (
                          <span className="tabular-nums">{activeChannel.activeCustomers} 家</span>
                        ),
                      },
                      {
                        label: '未跟进天数',
                        value: (
                          <span
                            className={`tabular-nums ${
                              activeChannel.overdueFollowDays > 14
                                ? 'text-[#DC2626]'
                                : 'text-slate-900'
                            }`}
                          >
                            {activeChannel.overdueFollowDays} 天
                          </span>
                        ),
                      },
                    ]}
                  />
                </div>
              </DrawerSection>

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
                <DrawerSection title="渠道基础档案" icon={<Building2 className="h-3.5 w-3.5" />} tone="brand">
                  <DrawerKvGrid
                    cols={2}
                    items={[
                      { label: '渠道编码', value: <span className="font-mono">{activeChannel.code}</span> },
                      { label: '合作状态', value: <StatusBadge value={activeChannel.status} /> },
                      { label: '归属大区', value: activeChannel.region },
                      { label: '渠道经理', value: <AvatarChip name={activeChannel.owner} size="sm" /> },
                      { label: '主要联系人', value: activeChannel.contactName },
                      {
                        label: '联系电话',
                        value: <span className="font-mono">{maskPhone(activeChannel.contactPhone, canUnmaskPhone)}</span>,
                      },
                      { label: '最近跟进', value: <span className="tabular-nums">{activeChannel.lastFollowAt}</span> },
                      { label: '资信等级', value: <span className="text-[#0F8A5F]">{activeChannel.creditLevel}</span> },
                    ]}
                  />
                </DrawerSection>
              )}

              {detailTab === 'performance' && (
                <DrawerSection title="年度渠道任务达成与返点核算" icon={<TrendingUp className="h-3.5 w-3.5" />} tone="emerald">
                  <DrawerKvGrid
                    cols={3}
                    items={[
                      { label: '年度签约目标', value: <span className="text-base tabular-nums">¥{activeChannel.annualTarget}万</span> },
                      { label: '累计已完成', value: <span className="text-base tabular-nums text-[#2356D8]">¥{activeChannel.actualAmount}万</span> },
                      {
                        label: '预估年度返点',
                        value: (
                          <span className="text-base tabular-nums text-[#0F8A5F]">
                            ¥{(activeChannel.actualAmount * (parseFloat(activeChannel.rebateRate) / 100)).toFixed(1)}万
                          </span>
                        ),
                      },
                    ]}
                  />
                </DrawerSection>
              )}

              {detailTab === 'brands' && (
                <DrawerSection title="已授牌合作原厂品牌" icon={<Award className="h-3.5 w-3.5" />} tone="indigo">
                  <div className="grid grid-cols-2 gap-2.5">
                    {activeChannel.brands.map((b) => (
                      <div key={b} className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3.5 py-2.5 font-semibold text-slate-900">
                        <VendorLogo brand={b} size="md" variant="tile" showName />
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                          <ShieldCheck className="h-3 w-3" />
                          已授牌
                        </span>
                      </div>
                    ))}
                  </div>
                </DrawerSection>
              )}

              {detailTab === 'follows' && (
                <DrawerSection title="商务拜访与跟进时间轴" icon={<MessageSquarePlus className="h-3.5 w-3.5" />} tone="brand">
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
                        className="oa-btn-brand shrink-0 text-xs"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        记录跟进
                      </button>
                    </div>
                    <div className="relative space-y-3 pl-5 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-0.5 before:bg-[#DCE3EE]">
                      {activeChannel.followLogs.map((log, idx) => (
                        <div key={log.id} className="relative rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] p-3.5">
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
                </DrawerSection>
              )}

              {detailTab === 'contracts' && (
                <DrawerSection title="渠道关联履约概况" icon={<ShieldCheck className="h-3.5 w-3.5" />} tone="emerald">
                  <p className="leading-relaxed text-slate-600">
                    当前年度累计经由该渠道落单 <strong className="text-slate-900">{activeChannel.contractCount}</strong> 份销售框架/项目合同，覆盖终端客户{' '}
                    <strong className="text-slate-900">{activeChannel.activeCustomers}</strong> 家，回款履约率 <strong className="text-[#0F8A5F]">94.2%</strong>。
                  </p>
                </DrawerSection>
              )}

              {detailTab === 'handover' && (
                <DrawerSection title="渠道归属与工作交接" icon={<ArrowRightLeft className="h-3.5 w-3.5" />} tone="amber">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-400">当前第一责任渠道经理</div>
                      <div className="mt-1">
                        <AvatarChip name={activeChannel.owner} size="sm" />
                      </div>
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
                </DrawerSection>
              )}

              {detailTab === 'credit' && (
                <DrawerSection title="资质信用与授信边界" icon={<ShieldCheck className="h-3.5 w-3.5" />} tone="emerald">
                  <DrawerKvGrid
                    cols={2}
                    items={[
                      { label: '资信评级', value: <span className="text-[#0F8A5F]">{activeChannel.creditLevel}</span> },
                      { label: '授信账期', value: '60 天标准授信' },
                      { label: '合作协议有效期', value: <span className="tabular-nums">至 2027-12-31</span> },
                      { label: '合规审计状态', value: '已通过年度资质复核' },
                    ]}
                  />
                </DrawerSection>
              )}
            </div>
          );
        })()}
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
