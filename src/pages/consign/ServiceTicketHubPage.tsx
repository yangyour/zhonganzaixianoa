import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  Headphones,
  Image as ImageIcon,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { RingGauge } from '@/components/ui/DataVizKit';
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
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { HubRow, MspSyncedTicket } from '@/types/oa';

const WECOM_PRESETS = [
  {
    label: '思乐数据 · 防火墙 IPS 阻断截图',
    customerName: '深圳市思乐数据技术有限公司',
    channelName: '企微群-MSP托管通道',
    groupName: '【思乐数据】众安 MSP 安全托管群',
    issuePoint: '边界 AF 规则库误杀导致福彩业务接口返回 403',
    note: 'OCR 自动识别截图关键字：Deny rule #4081 / AF-2000-FH2130B / SN 210235A1H1X17B000167',
  },
  {
    label: '迈瑞医疗 · 零信任 VPN 并发告警',
    customerName: '深圳迈瑞生物医疗电子股份有限公司',
    channelName: '企微群-医疗大客 VIP',
    groupName: '【迈瑞医疗】零信任网关运维支持群',
    issuePoint: 'aTrust 并发会话达 92% 阈值触发海外分支登录延迟',
    note: 'OCR 自动识别截图关键字：aTrust-2200 / Session Utilization 92.4% / Node-SZ-02',
  },
  {
    label: '比亚迪 · IP-guard 终端加密策略异常',
    customerName: '比亚迪精密制造有限公司',
    channelName: '企微群-新能源制造通道',
    groupName: '【比亚迪精密】研发图纸防泄密保障群',
    issuePoint: '新版本 CAD 2026 插件未命中自动加密进程白名单',
    note: 'OCR 自动识别截图关键字：IPG-DLP-1000 / acad2026.exe / SN IPG-882910421',
  },
];

export const ServiceTicketHubPage: React.FC = () => {
  const {
    getVisibleHubRows,
    visibleMspTickets,
    visibleAssets,
    customers,
    wecomBindings,
    simulateWecomScreenshotTicket,
    replyWecomTicket,
    create400Ticket,
    upsertWecomBinding,
    dispatchMspTicket,
    advanceHubStage,
    openStartWorkflow,
    pushToast,
  } = useOAStore();

  const serviceRows = getVisibleHubRows('serviceManage');
  const mspTickets = visibleMspTickets;
  const customerAssets = visibleAssets;
  const [viewTab, setViewTab] = useState<'400' | 'msp' | 'inspection'>('400');
  const [keyword, setKeyword] = useState('');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [activeMspTicket, setActiveMspTicket] = useState<MspSyncedTicket | null>(null);
  const [wecomReplyDraft, setWecomReplyDraft] = useState('');
  const [bindingModalOpen, setBindingModalOpen] = useState(false);
  const [bindGroupName, setBindGroupName] = useState('');
  const [bindCustomer, setBindCustomer] = useState(customers[0]?.name || '深圳市思乐数据技术有限公司');
  const [bindProduct, setBindProduct] = useState('深信服安全托管');

  // 企微群截图自动建单弹窗
  const [wecomOpen, setWecomOpen] = useState(false);
  const [wecomCustomer, setWecomCustomer] = useState(WECOM_PRESETS[0].customerName);
  const [wecomChannel, setWecomChannel] = useState(WECOM_PRESETS[0].channelName);
  const [wecomGroup, setWecomGroup] = useState(WECOM_PRESETS[0].groupName);
  const [wecomIssue, setWecomIssue] = useState(WECOM_PRESETS[0].issuePoint);
  const [wecomNote, setWecomNote] = useState(WECOM_PRESETS[0].note);
  const [wecomImgUrl, setWecomImgUrl] = useState<string | undefined>(undefined);

  // SN 码反查建单弹窗
  const [snModalOpen, setSnModalOpen] = useState(false);
  const [snQuery, setSnQuery] = useState('210235A1H1X17B000167');

  // 双向派发 MSP 工单弹窗
  const [mspModalOpen, setMspModalOpen] = useState(false);
  const [mspCustomer, setMspCustomer] = useState('深圳市思乐数据技术有限公司');
  const [mspTitle, setMspTitle] = useState('');
  const [mspCategory, setMspCategory] = useState<MspSyncedTicket['category']>('威胁处置');
  const [mspSeverity, setMspSeverity] = useState<MspSyncedTicket['severity']>('高危');

  const tickets400 = useMemo(
    () => serviceRows.filter((r) => r.subGroup !== '客户巡检'),
    [serviceRows]
  );
  const inspections = useMemo(
    () => serviceRows.filter((r) => r.subGroup === '客户巡检'),
    [serviceRows]
  );
  const wecomCount = useMemo(
    () => tickets400.filter((r) => r.ticketSource === '企业微信群截图').length,
    [tickets400]
  );

  const filtered400 = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const source = viewTab === 'inspection' ? inspections : tickets400;
    if (!kw) return source;
    return source.filter(
      (r) =>
        r.title.toLowerCase().includes(kw) ||
        r.customer.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        (r.snCode || '').toLowerCase().includes(kw) ||
        (r.wecomGroupName || '').toLowerCase().includes(kw)
    );
  }, [tickets400, inspections, viewTab, keyword]);

  const filteredMsp = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return mspTickets;
    return mspTickets.filter(
      (t) =>
        t.title.toLowerCase().includes(kw) ||
        t.customerName.toLowerCase().includes(kw) ||
        t.mspTicketNo.toLowerCase().includes(kw) ||
        t.customerCode.toLowerCase().includes(kw)
    );
  }, [mspTickets, keyword]);

  const matchedAsset = useMemo(() => {
    const q = snQuery.trim().toLowerCase();
    if (!q) return null;
    return (
      customerAssets.find(
        (a) =>
          a.snCode.toLowerCase().includes(q) || a.gatewayId.toLowerCase().includes(q)
      ) || null
    );
  }, [customerAssets, snQuery]);

  const activeRow = useMemo(
    () => serviceRows.find((r) => r.id === activeRowId) || null,
    [serviceRows, activeRowId]
  );

  const mspCustomers = useMemo(
    () => customers.filter((c) => c.isMspClient || c.name.includes('思乐') || c.name.includes('迈瑞') || c.name.includes('华强')),
    [customers]
  );

  const handleCreateWecomTicket = () => {
    if (!wecomIssue.trim()) {
      pushToast('请填写企微截图解析出的故障点', 'warning');
      return;
    }
    simulateWecomScreenshotTicket({
      customerName: wecomCustomer,
      channelName: wecomChannel,
      groupName: wecomGroup,
      issuePoint: wecomIssue.trim(),
      note: wecomNote.trim() || '企微群故障截图自动解析建单',
      imageDataUrl: wecomImgUrl,
    });
    setWecomImgUrl(undefined);
    setWecomOpen(false);
    setViewTab('400');
  };

  const handleDispatchMsp = () => {
    if (!mspTitle.trim()) {
      pushToast('请填写 MSP 技服工单标题', 'warning');
      return;
    }
    const targetCus = customers.find((c) => c.name === mspCustomer);
    dispatchMspTicket({
      customerName: mspCustomer,
      customerCode: targetCus?.code || 'KH-2026-002082',
      title: mspTitle.trim(),
      category: mspCategory,
      severity: mspSeverity,
    });
    setMspTitle('');
    setMspModalOpen(false);
    setViewTab('msp');
  };

  return (
    <PageShell>
      {/* 顶部 4 栏售后与 MSP 联动指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="400 售后工单总数"
          value={tickets400.length}
          unit={`其中企微截图 ${wecomCount} 单`}
          icon={<Headphones className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="MSP 平台联动工单"
          value={mspTickets.length}
          unit={`已闭环 ${mspTickets.filter((t) => t.status === '已闭环').length} 单`}
          icon={<Wifi className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="企微截图自动识别率"
          value="98.4%"
          unit="自动提取通道/客户/故障点"
          icon={<Camera className="h-3.5 w-3.5" />}
          tone="amber"
        />
        <MetricTile
          label="SLA 平均首次响应"
          value="12"
          unit="分钟（7×24 保障）"
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="brand"
        />
      </MetricBand>

      {/* 企微群自动建单绑定管理条 */}
      <div className="px-6 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-white px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-700">企微专属群绑定 ({wecomBindings.length})：</span>
            {wecomBindings.map((b) => (
              <span
                key={b.id}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-emerald-200"
              >
                {b.groupName}
                <span className="text-[10px] text-slate-400">· {b.productLine}</span>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setBindingModalOpen(true)}
            className="rounded-full bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] hover:bg-[#2356D8] hover:text-white"
          >
            + 新增群绑定
          </button>
        </div>
      </div>

      {/* 单行筛选与快捷建单工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          layoutId="svc-hub-tabs"
          value={viewTab}
          onChange={(v) => setViewTab(v as typeof viewTab)}
          options={[
            { value: '400', label: `400 工单 · 企微截图 (${tickets400.length})` },
            { value: 'msp', label: `MSP 平台技服联动 (${mspTickets.length})` },
            { value: 'inspection', label: `客户巡检 (${inspections.length})` },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索工单号、客户、SN码或企微群..."
            widthClass="w-56"
          />
          <button
            type="button"
            onClick={() => setSnModalOpen(true)}
            className="oa-btn-ghost h-8 text-xs"
          >
            <Search className="h-3.5 w-3.5 text-[#2356D8]" />
            SN 码反查建单
          </button>
          <button
            type="button"
            onClick={() => setWecomOpen(true)}
            className="oa-btn-ghost h-8 border-emerald-200 bg-emerald-50/50 text-xs text-[#0F8A5F] hover:bg-emerald-50"
          >
            <Camera className="h-3.5 w-3.5" />
            企微截图自动建单
          </button>
          <button
            type="button"
            onClick={() => setMspModalOpen(true)}
            className="oa-btn-brand h-8 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            派发 MSP 工单
          </button>
        </div>
      </FilterToolbar>

      {/* 视图 1 & 3：400 工单（含企微截图 OCR 提取） / 客户巡检 */}
      {viewTab !== 'msp' ? (
        <DataTableCard>
          <div className="overflow-x-auto">
            <table className="oa-table w-full min-w-[820px] text-xs">
              <thead>
                <tr>
                  <th className="whitespace-nowrap pl-4 pr-2 py-2.5">工单编号与标题</th>
                  <th className="whitespace-nowrap px-2 py-2.5">报障来源 / 企微识别</th>
                  <th className="whitespace-nowrap px-2 py-2.5">客户与设备 SN</th>
                  <th className="whitespace-nowrap px-2 py-2.5">工程师</th>
                  <th className="whitespace-nowrap px-2 py-2.5">阶段进度</th>
                  <th className="whitespace-nowrap px-2 py-2.5">日期</th>
                  <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered400.length === 0 ? (
                  <TableEmptyState colSpan={7} title="暂无匹配的售后工单" />
                ) : (
                  filtered400.map((row: HubRow) => (
                    <tr
                      key={row.id}
                      onClick={() => setActiveRowId(row.id)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[230px] pl-4 pr-2 py-2.5">
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]" title={row.title}>
                          {row.title}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.brand && <StatusBadge value={row.brand} />}
                        </div>
                      </td>
                      <td className="max-w-[210px] px-2 py-2.5">
                        <StatusBadge value={row.ticketSource || '400热线'} />
                        {row.wecomGroupName && (
                          <div className="mt-1 truncate text-[11px] text-slate-600" title={row.wecomGroupName}>
                            {row.wecomGroupName}
                          </div>
                        )}
                        {row.wecomIssuePoint && (
                          <div className="truncate text-[10.5px] text-[#0F8A5F]" title={row.wecomIssuePoint}>
                            故障点：{row.wecomIssuePoint}
                          </div>
                        )}
                      </td>
                      <td className="max-w-[180px] px-2 py-2.5">
                        <div className="truncate font-medium text-slate-800" title={row.customer}>{row.customer}</div>
                        {row.snCode && (
                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                            SN: {row.snCode}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <AvatarChip name={row.owner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge value={row.status} />
                          <ProgressBar value={row.progress || 25} widthClass="w-10" />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-slate-400">
                        {row.date.slice(5)}
                      </td>
                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ActionPill onClick={() => setActiveRowId(row.id)}>详情</ActionPill>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TableFooter total={filtered400.length} />
        </DataTableCard>
      ) : (
        /* 视图 2：MSP 外部安全托管平台实时双向同步工单 */
        <DataTableCard>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-5 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Shield className="h-4 w-4 text-[#0E7490]" />
              <span>MSP 托管工单队列</span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
              <CheckCircle2 className="h-3 w-3" />
              API 心跳正常 · 实时同步
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="oa-table w-full min-w-[820px] text-xs">
              <thead>
                <tr>
                  <th className="pl-5 pr-3 py-2.5">MSP 工单号与标题</th>
                  <th className="px-3 py-2.5">托管客户与编码</th>
                  <th className="px-3 py-2.5">服务分类</th>
                  <th className="px-3 py-2.5">级别</th>
                  <th className="px-3 py-2.5">技服工程师</th>
                  <th className="px-3 py-2.5 text-right">核定工时</th>
                  <th className="px-3 py-2.5">闭环状态</th>
                  <th className="pl-3 pr-5 py-2.5 text-right">创建时间</th>
                </tr>
              </thead>
              <tbody>
                {filteredMsp.length === 0 ? (
                  <TableEmptyState colSpan={8} title="暂无匹配的 MSP 联动工单" />
                ) : (
                  filteredMsp.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => setActiveMspTicket(t)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[300px] pl-5 pr-3 py-3">
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">{t.title}</div>
                        <div className="mt-1">
                          <CodeChip value={t.mspTicketNo} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-800">{t.customerName}</div>
                        <div className="font-mono text-[10.5px] text-slate-400">{t.customerCode}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-700">{t.category}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge
                          value={
                            t.severity === '紧急' || t.severity === '高危' ? '高风险' : t.severity
                          }
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <AvatarChip name={t.engineer} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-800">
                        {t.workHours.toFixed(1)} h
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge value={t.status === '已闭环' ? '已完成' : '进行中'} />
                      </td>
                      <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right tabular-nums text-slate-400">
                        {t.createdAt}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={mspTickets.length}
            filteredTotal={filteredMsp.length}
            summaryMetrics={[
              {
                label: '累计技服工时',
                value: `${filteredMsp.reduce((s, t) => s + t.workHours, 0).toFixed(1)} h`,
                tone: 'brand',
              },
            ]}
          />
        </DataTableCard>
      )}

      {/* 400 / 企微截图工单详情抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRowId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={activeRow?.ticketSource === '企业微信群截图' ? 'emerald' : 'brand'}
        widthClass="max-w-3xl"
        footer={
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setMspCustomer(activeRow.customer);
                  setMspTitle(`[400联动] ${activeRow.title}`);
                  setActiveRowId(null);
                  setMspModalOpen(true);
                }}
                className="oa-btn-ghost text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                同步转派至 MSP 平台
              </button>
              {activeRow.status !== '完成' ? (
                <button
                  type="button"
                  onClick={() =>
                    advanceHubStage('serviceManage', activeRow.id, [
                      '启动',
                      '执行',
                      '复核',
                      '评价',
                      '完成',
                    ])
                  }
                  className="oa-btn-brand text-xs"
                >
                  推进下一工单阶段
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-4 w-4" />
                  工单已闭环并归档 SLA 记录
                </span>
              )}
            </div>
          ) : null
        }
      >
        {activeRow && (() => {
          const ticketSteps = ['启动', '执行', '复核', '评价', '完成'] as const;
          const stepIdx = Math.max(
            0,
            ticketSteps.indexOf(activeRow.status as (typeof ticketSteps)[number])
          );
          const slaPct = activeRow.progress || Math.round(((stepIdx + 1) / ticketSteps.length) * 100);
          return (
            <div className="space-y-4 text-xs">
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge
                      value={slaPct}
                      size={62}
                      strokeWidth={5.5}
                      color={activeRow.status === '完成' ? '#0F8A5F' : '#2356D8'}
                      subLabel="SLA"
                    />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">报障渠道</div>
                      <div className="mt-1">
                        <StatusBadge value={activeRow.ticketSource || '400热线'} />
                      </div>
                      <div className="mt-1 text-[11px] tabular-nums text-slate-400">
                        受理日期：{activeRow.date}
                      </div>
                    </div>
                  </div>
                  <DrawerKvGrid
                    cols={3}
                    className="flex-1"
                    items={[
                      {
                        label: '绑定设备 SN 码',
                        value: (
                          <span className="font-mono">{activeRow.snCode || '未绑定设备 SN'}</span>
                        ),
                      },
                      {
                        label: '处理工程师',
                        value: <AvatarChip name={activeRow.owner} size="sm" />,
                      },
                      {
                        label: '当前服务节点',
                        value: <StatusBadge value={activeRow.status} />,
                      },
                    ]}
                  />
                </div>
              </DrawerSection>

              <DrawerStepRail
                steps={ticketSteps.map((s) => ({ key: s, label: s }))}
                currentIndex={stepIdx}
                completedAll={activeRow.status === '完成'}
              />

              {activeRow.ticketSource === '企业微信群截图' && (
                <DrawerSection
                  title="企业微信群故障截图 OCR 自动分类结果"
                  icon={<ImageIcon className="h-3.5 w-3.5" />}
                  tone="emerald"
                  badge={
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                      AI 自动建单
                    </span>
                  }
                >
                  <DrawerKvGrid
                    cols={2}
                    items={[
                      { label: '识别通道', value: activeRow.wecomChannelName || '企微标准服务通道' },
                      { label: '来源群聊', value: activeRow.wecomGroupName || '-' },
                      {
                        label: '提取核心故障点',
                        value: activeRow.wecomIssuePoint || activeRow.title,
                        span2: true,
                      },
                    ]}
                  />
                  {activeRow.wecomImageDataUrl && (
                    <div className="mt-3 overflow-hidden rounded-lg border border-[#E2E8F0] bg-slate-50 p-2 text-center">
                      <img
                        src={activeRow.wecomImageDataUrl}
                        alt="企微群故障截图"
                        className="mx-auto max-h-52 rounded object-contain"
                      />
                    </div>
                  )}
                  {activeRow.wecomScreenshotNote && (
                    <div className="mt-3 rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 font-mono text-[11px] text-slate-700">
                      {activeRow.wecomScreenshotNote}
                    </div>
                  )}
                  {/* OA 直回企微群对话流 */}
                  <div className="mt-3 space-y-2 border-t border-[#EDF2F7] pt-3">
                    <div className="text-[11px] font-semibold text-slate-700">企微群双向实时沟通回复</div>
                    {(activeRow.wecomReplies || []).length > 0 && (
                      <div className="space-y-1.5">
                        {(activeRow.wecomReplies || []).map((rep) => (
                          <div
                            key={rep.id}
                            className={`rounded-lg px-3 py-2 text-[11px] ${
                              rep.side === 'oa'
                                ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                : 'bg-[#F8FAFC] text-slate-700 ring-1 ring-[#E2E8F0]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] opacity-75">
                              <span className="font-semibold">{rep.sender}</span>
                              <span>{rep.time}</span>
                            </div>
                            <div className="mt-0.5">{rep.text}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <input
                        value={wecomReplyDraft}
                        onChange={(e) => setWecomReplyDraft(e.target.value)}
                        placeholder="直接输入排查答复，将同步推送至客户企业微信群..."
                        className="oa-input h-8 flex-1 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!wecomReplyDraft.trim()) return;
                          replyWecomTicket(activeRow.id, wecomReplyDraft.trim());
                          setWecomReplyDraft('');
                        }}
                        className="oa-btn-brand h-8 px-3 text-xs"
                      >
                        <Send className="h-3 w-3" />
                        直回企微群
                      </button>
                    </div>
                  </div>
                </DrawerSection>
              )}

              <DrawerSection
                title="处理进展与 SLA 响应摘要"
                icon={<FileText className="h-3.5 w-3.5" />}
                tone="brand"
              >
                <p className="leading-relaxed text-slate-700">
                  {activeRow.extra || '已按 7×24 SLA 服务等级响应处理，支持随时一键转派 MSP 托管平台协同排查。'}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#EDF2F7] pt-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FAFBFD] px-2.5 py-1 ring-1 ring-[#E2E8F0]">
                    <Clock className="h-3 w-3 text-[#2356D8]" />
                    首次响应 SLA：15 分钟内达标
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FAFBFD] px-2.5 py-1 ring-1 ring-[#E2E8F0]">
                    <Shield className="h-3 w-3 text-[#0F8A5F]" />
                    客户在保资产已自动校验
                  </span>
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      {/* 企微群截图模拟自动建单弹窗 */}
      <Modal
        open={wecomOpen}
        onClose={() => setWecomOpen(false)}
        title="企业微信群截图自动识别建单"
        subtitle="上传故障截图，自动匹配客户与问题分类"
        maxWidthClass="max-w-xl"
        footer={
          <button type="button" onClick={handleCreateWecomTicket} className="oa-btn-brand text-xs">
            <Sparkles className="h-3.5 w-3.5" />
            一键解析并生成 400 工单
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <div className="mb-1.5 font-medium text-slate-600">快速载入典型企微群截图场景：</div>
            <div className="flex flex-wrap gap-1.5">
              {WECOM_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setWecomCustomer(p.customerName);
                    setWecomChannel(p.channelName);
                    setWecomGroup(p.groupName);
                    setWecomIssue(p.issuePoint);
                    setWecomNote(p.note);
                  }}
                  className="rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8] hover:bg-[#2356D8] hover:text-white"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">自动识别客户</label>
              <input
                value={wecomCustomer}
                onChange={(e) => setWecomCustomer(e.target.value)}
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">企微归属通道</label>
              <input
                value={wecomChannel}
                onChange={(e) => setWecomChannel(e.target.value)}
                className="oa-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">来源企业微信群名</label>
            <input
              value={wecomGroup}
              onChange={(e) => setWecomGroup(e.target.value)}
              className="oa-input"
            />
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">智能提取产品故障点</label>
            <input
              value={wecomIssue}
              onChange={(e) => setWecomIssue(e.target.value)}
              className="oa-input"
            />
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">上传企业微信群故障截图（可选，支持真实预览）</label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') setWecomImgUrl(reader.result);
                };
                reader.readAsDataURL(file);
              }}
              className="oa-input py-1.5 text-[11px]"
            />
            {wecomImgUrl && (
              <img src={wecomImgUrl} alt="预览" className="mt-2 max-h-32 rounded-lg border border-[#E2E8F0] object-contain" />
            )}
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">OCR 报错摘要</label>
            <textarea
              rows={2}
              value={wecomNote}
              onChange={(e) => setWecomNote(e.target.value)}
              className="oa-input font-mono text-[11px]"
            />
          </div>
        </div>
      </Modal>

      {/* SN 码回车精准反查客户资产与维保建单弹窗 */}
      <Modal
        open={snModalOpen}
        onClose={() => setSnModalOpen(false)}
        title="设备 SN 码 / 网关 ID 精准反查建单"
        subtitle="实时检索全量客户资产台账，自动带出客户、产品与维保状态"
        maxWidthClass="max-w-lg"
        footer={
          matchedAsset ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const matchedCus = customers.find((c) => c.name === matchedAsset.customerName);
                  create400Ticket({
                    customer: matchedAsset.customerName,
                    title: `[SN直建] ${matchedAsset.productName} 故障排障`,
                    owner: matchedCus?.afterSalesOwner || '何志伟',
                    snCode: matchedAsset.snCode,
                    ticketSource: '400热线',
                    extra: `型号：${matchedAsset.spec} · 维保截止 ${matchedAsset.serviceEnd}`,
                  });
                  setSnModalOpen(false);
                  setViewTab('400');
                }}
                className="oa-btn-brand text-xs"
              >
                直接生成 400 工单
              </button>
              <button
                type="button"
                onClick={() => {
                  const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_400') || WORKFLOW_TEMPLATES[0];
                  openStartWorkflow(tpl, {
                    title: `${matchedAsset.customerName} ${matchedAsset.productName} 故障报修`,
                    customerName: matchedAsset.customerName,
                    remark: `SN码：${matchedAsset.snCode} · 型号：${matchedAsset.spec} · 维保截止：${matchedAsset.serviceEnd}（${matchedAsset.status}）`,
                  });
                  setSnModalOpen(false);
                }}
                className="oa-btn-ghost text-xs"
              >
                走审批流建单
              </button>
            </div>
          ) : null
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">输入设备序列号（SN）或网关 ID</label>
            <input
              value={snQuery}
              onChange={(e) => setSnQuery(e.target.value)}
              placeholder="例如：210235A1H1X17B000167 或 102447062443"
              className="oa-input font-mono"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {customerAssets.slice(0, 4).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSnQuery(a.snCode)}
                  className="rounded bg-[#F1F5F9] px-2 py-0.5 font-mono text-[10.5px] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                >
                  {a.snCode}
                </button>
              ))}
            </div>
          </div>

          {matchedAsset ? (() => {
            const matchedCus = customers.find((c) => c.name === matchedAsset.customerName);
            return (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-3.5">
                <div className="flex items-center justify-between border-b border-emerald-200/60 pb-2">
                  <span className="font-bold text-slate-900">{matchedAsset.customerName}</span>
                  <StatusBadge value={matchedAsset.status} />
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2 text-slate-700">
                  <div>品牌产品：{matchedAsset.brand} · {matchedAsset.productName}</div>
                  <div>规格型号：{matchedAsset.spec}</div>
                  <div>关联合同：<span className="font-mono">{matchedAsset.contractCode}</span></div>
                  <div>维保截止：<strong className="tabular-nums">{matchedAsset.serviceEnd}</strong></div>
                  <div>原厂/服务经理：<strong>{matchedCus?.afterSalesOwner || '何志伟'}</strong></div>
                  <div>服务通道：{matchedCus?.isMspClient ? `MSP 托管 (${matchedCus.mspTenantCode})` : '标准 400 维保'}</div>
                </div>
              </div>
            );
          })() : (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-center text-slate-400">
              未检索到匹配 SN 码，请尝试点击上方示例 SN 码。
            </div>
          )}
        </div>
      </Modal>

      {/* 双向派发 MSP 平台工单弹窗 */}
      <Modal
        open={mspModalOpen}
        onClose={() => setMspModalOpen(false)}
        title="双向派发至外部 MSP 安全托管平台"
        subtitle="工单下发后同步回写至客户 360° 档案与 MSP 服务队列"
        maxWidthClass="max-w-md"
        footer={
          <button type="button" onClick={handleDispatchMsp} className="oa-btn-brand text-xs">
            <Send className="h-3.5 w-3.5" />
            立即派发并同步 MSP
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">选择 MSP 托管客户</label>
            <select
              value={mspCustomer}
              onChange={(e) => setMspCustomer(e.target.value)}
              className="oa-input"
            >
              {mspCustomers.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name} ({c.code || 'MSP'})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block font-medium text-slate-700">服务分类</label>
              <select
                value={mspCategory}
                onChange={(e) => setMspCategory(e.target.value as MspSyncedTicket['category'])}
                className="oa-input"
              >
                {(['威胁处置', '漏洞修复', '驻场/远程巡检', '安全策略变更', '重保值守'] as const).map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">严重级别</label>
              <select
                value={mspSeverity}
                onChange={(e) => setMspSeverity(e.target.value as MspSyncedTicket['severity'])}
                className="oa-input"
              >
                {(['紧急', '高危', '中危', '常规'] as const).map((sv) => (
                  <option key={sv} value={sv}>{sv}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">工单标题</label>
            <input
              value={mspTitle}
              onChange={(e) => setMspTitle(e.target.value)}
              placeholder="例如：春节重保前置安全基线加固与防火墙策略审计"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>
      {/* MSP 技服工单处置详情抽屉 */}
      <Drawer
        open={Boolean(activeMspTicket)}
        onClose={() => setActiveMspTicket(null)}
        title={activeMspTicket?.title || ''}
        subtitle={activeMspTicket ? `${activeMspTicket.mspTicketNo} · ${activeMspTicket.customerName}` : ''}
        badge={activeMspTicket ? <StatusBadge value={activeMspTicket.status === '已闭环' ? '已完成' : '进行中'} /> : undefined}
        tone="cyan"
        widthClass="max-w-xl"
        footer={
          activeMspTicket ? (
            <div className="flex w-full items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  create400Ticket({
                    customer: activeMspTicket.customerName,
                    title: `[MSP转400] ${activeMspTicket.title}`,
                    owner: activeMspTicket.engineer,
                    ticketSource: 'MSP平台联动',
                    extra: `源自 MSP 工单 ${activeMspTicket.mspTicketNo}，核定工时 ${activeMspTicket.workHours}h`,
                  });
                  setActiveMspTicket(null);
                  setViewTab('400');
                }}
                className="oa-btn-brand text-xs"
              >
                转立 400 现场协同工单
              </button>
              <button type="button" onClick={() => setActiveMspTicket(null)} className="oa-btn-ghost text-xs">
                关闭
              </button>
            </div>
          ) : null
        }
      >
        {activeMspTicket && (
          <DrawerSection title="MSP 托管平台同步工单档案" icon={<Wifi className="h-3.5 w-3.5" />} tone="cyan">
            <DrawerKvGrid
              cols={2}
              items={[
                { label: 'MSP 工单编号', value: <CodeChip value={activeMspTicket.mspTicketNo} /> },
                { label: '客户租户码', value: <span className="font-mono">{activeMspTicket.customerCode}</span> },
                { label: '技服分类', value: activeMspTicket.category },
                { label: '严重等级', value: <StatusBadge value={activeMspTicket.severity} /> },
                { label: '值守工程师', value: activeMspTicket.engineer },
                { label: '核定服务工时', value: <strong className="tabular-nums text-[#2356D8]">{activeMspTicket.workHours.toFixed(1)} h</strong> },
                { label: '受理时间', value: activeMspTicket.createdAt },
                { label: '当前状态', value: activeMspTicket.status },
              ]}
            />
          </DrawerSection>
        )}
      </Drawer>

      {/* 新增企微群绑定配置弹窗 */}
      <Modal
        open={bindingModalOpen}
        onClose={() => setBindingModalOpen(false)}
        title="新增企业微信群自动建单绑定"
        footer={
          <>
            <button type="button" onClick={() => setBindingModalOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!bindGroupName.trim()) return;
                upsertWecomBinding({
                  groupName: bindGroupName.trim(),
                  channelName: `企微群-${bindProduct}`,
                  customerName: bindCustomer,
                  productLine: bindProduct,
                  autoCreate: true,
                });
                setBindGroupName('');
                setBindingModalOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              保存绑定关系
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">企微客户群名称 *</label>
            <input
              value={bindGroupName}
              onChange={(e) => setBindGroupName(e.target.value)}
              placeholder="如：【华强智造】深信服防火墙 VIP 支持群"
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">绑定归属客户</label>
            <select value={bindCustomer} onChange={(e) => setBindCustomer(e.target.value)} className="oa-input">
              {customers.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">绑定产品线 / 通道</label>
            <input value={bindProduct} onChange={(e) => setBindProduct(e.target.value)} className="oa-input" />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
