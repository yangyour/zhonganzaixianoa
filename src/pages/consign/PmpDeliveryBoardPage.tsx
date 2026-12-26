import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  FileCheck2,
  FileText,
  Layers,
  Mail,
  PackageCheck,
  Plus,
  Rocket,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Users,
  Wrench,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DeliveryGradeBadge,
  KcpProgressBadge,
  PmpStepTrack,
  StarRatingChip,
} from '@/components/common/VisualBadges';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { RingGauge, ScoreRadar } from '@/components/ui/DataVizKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { DELIVERY_CHECK_LABELS } from '@/mock/hubSeedData';
import { IRON_DELIVERY_KCP_LIST } from '@/config/salesSevenSteps';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { HubRow, PmpRiskLog } from '@/types/oa';
import { recommendDeliveryTechDispatch } from '@/utils/hrAiEngine';

interface PmpDeliveryBoardPageProps {
  hub: 'projectDelivery' | 'projectTest';
}

const PMP_STEPS = ['启动', '执行', '收尾', '复核', '推送', '评价', '完成'] as const;

const PMP_STAGE_ICON: Record<(typeof PMP_STEPS)[number], React.ReactNode> = {
  启动: <Rocket className="h-3 w-3 shrink-0" />,
  执行: <Wrench className="h-3 w-3 shrink-0" />,
  收尾: <PackageCheck className="h-3 w-3 shrink-0" />,
  复核: <FileCheck2 className="h-3 w-3 shrink-0" />,
  推送: <Send className="h-3 w-3 shrink-0" />,
  评价: <Star className="h-3 w-3 shrink-0" />,
  完成: <CheckCircle2 className="h-3 w-3 shrink-0" />,
};

const PMP_DELIVERY_CHECK_ITEMS: { key: string; phase: string; label: string }[] = [
  { key: 'kickoffMeeting', phase: '1.启动', label: '召开内外部项目启动会并明确范围边界（KCP1）' },
  { key: 'stakeholderNotified', phase: '1.启动', label: '邮件群发干系人启动会纪要、排期并建保障群' },
  { key: 'topoUploaded', phase: '1.启动', label: '核对现网拓扑图与实施方案并归档' },
  { key: 'hldReviewed', phase: '2.执行', label: '完成 HLD 项目建设方案评审并闭环整改（KCP2）' },
  { key: 'hardwareArrived', phase: '2.执行', label: '硬件/授权到货开箱与 SN 验货签收' },
  { key: 'envReady', phase: '2.执行', label: '客户机房供电、网络与安全策略就绪' },
  { key: 'rackMounted', phase: '2.执行', label: '核心设备上架加电与管理口连通测试' },
  { key: 'configBaseline', phase: '2.执行', label: '实施配置与安全基线核查通过' },
  { key: 'cutoverVerified', phase: '2.执行', label: '核心业务割接与故障切换验证通过' },
  { key: 'clientTrained', phase: '2.执行', label: '完成客户管理员操作培训与应急手册移交' },
  { key: 'outcomeSelfCheck', phase: '3.收尾', label: '完成上线成效自检并达成客户原始目标（KCP3）' },
  { key: 'completionReport', phase: '3.收尾', label: '提交竣工报告、拓扑文档与 SN 资产清册' },
  { key: 'supportHandover', phase: '3.收尾', label: '移交 400 客服与企微维保保障通道' },
  { key: 'acceptanceSigned', phase: '3.收尾', label: '价值认可 1 个月内客户终验签字与质保生效（KCP4）' },
];

const PMP_TEST_CHECK_ITEMS: { key: string; phase: string; label: string }[] = [
  { key: 'kickoffMeeting', phase: '1.启动', label: '召开 POC 测试启动会并确认测试目标与成功标准' },
  { key: 'stakeholderNotified', phase: '1.启动', label: '确认客户测试环境、接口人与借测设备发运' },
  { key: 'topoUploaded', phase: '1.启动', label: '输出 POC 旁路/串联接入拓扑与回退预案' },
  { key: 'hardwareArrived', phase: '2.执行', label: '测试样机/云授权就绪并完成初始化部署' },
  { key: 'envReady', phase: '2.执行', label: '完成测试流量镜像/策略接入配置' },
  { key: 'configBaseline', phase: '2.执行', label: '逐项执行核心功能与性能压测用例' },
  { key: 'cutoverVerified', phase: '2.执行', label: '召开 POC 中期复盘会并消除竞品对比短板' },
  { key: 'outcomeSelfCheck', phase: '3.收尾', label: '整理漏洞检出/性能对比实测数据图表' },
  { key: 'completionReport', phase: '3.收尾', label: '提交正式 POC 测试报告并汇报评审' },
  { key: 'acceptanceSigned', phase: '3.收尾', label: '获取客户技术认可签字报告并安排样机退库' },
];

export const PmpDeliveryBoardPage: React.FC<PmpDeliveryBoardPageProps> = ({ hub }) => {
  const {
    getVisibleHubRows,
    openStartWorkflow,
    advanceHubStage,
    addPmpRisk,
    togglePmpCheck,
    notifyPmpStakeholders,
    toggleDeliveryCheck,
    toggleDeliveryKcp,
    addPmpFollowLog,
    submitPmpReview,
    isFeatureEnabled,
    updateHubRow,
    pushToast,
  } = useOAStore();
  const { employees: hrEmployees, attendanceList: hrAttendance } = useHRStore();

  const isDelivery = hub === 'projectDelivery';
  const rows = getVisibleHubRows(hub);
  const PMP_CHECK_ITEMS = isDelivery ? PMP_DELIVERY_CHECK_ITEMS : PMP_TEST_CHECK_ITEMS;
  const ironEnabled = isFeatureEnabled('sales.ironTriangle');

  const [serviceTab, setServiceTab] = useState('总览');
  const [stageTab, setStageTab] = useState('全部');
  const [onlyIronDelivery, setOnlyIronDelivery] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'checklist' | 'handover' | 'kickoff' | 'review'>('checklist');
  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [riskLevel, setRiskLevel] = useState<PmpRiskLog['level']>('高风险');
  const [riskTitle, setRiskTitle] = useState('');
  const [riskDays, setRiskDays] = useState(3);
  const [followDraft, setFollowDraft] = useState('');
  const [reviewDraftScores, setReviewDraftScores] = useState<Record<string, number>>({
    及时性: 4.9,
    推荐度: 4.9,
    解决问题: 5.0,
    专业技能: 4.8,
    服务态度: 4.9,
  });
  const [qrReviewOpen, setQrReviewOpen] = useState(false);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter((r) => {
      if (isDelivery && serviceTab !== '总览' && r.subGroup && r.subGroup !== serviceTab) {
        return false;
      }
      if (isDelivery && onlyIronDelivery && !r.isIronTriangle) {
        return false;
      }
      if (stageTab !== '全部' && r.status !== stageTab) return false;
      if (
        kw &&
        !r.title.toLowerCase().includes(kw) &&
        !r.customer.toLowerCase().includes(kw) &&
        !r.code.toLowerCase().includes(kw) &&
        !r.owner.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, isDelivery, serviceTab, onlyIronDelivery, stageTab, keyword]);

  const activeRow = useMemo(() => rows.find((r) => r.id === activeId) || null, [rows, activeId]);

  const getCheckSummary = (r: HubRow) => {
    const checks = r.pmpChecks || {};
    const done = PMP_CHECK_ITEMS.filter((it) => Boolean(checks[it.key])).length;
    return { done, total: PMP_CHECK_ITEMS.length, pct: Math.round((done / PMP_CHECK_ITEMS.length) * 100) };
  };

  const metrics = useMemo(() => {
    const activeRisks = rows.reduce(
      (s, r) => s + (r.pmpRisks || []).filter((rk) => rk.status === '跟进中').length,
      0
    );
    const avgChecklist = rows.length
      ? Math.round(rows.reduce((s, r) => s + getCheckSummary(r).pct, 0) / rows.length)
      : 0;
    const rated = rows.filter((r) => typeof r.pmpReviewScore === 'number');
    const avgScore = rated.length
      ? (rated.reduce((s, r) => s + (r.pmpReviewScore || 0), 0) / rated.length).toFixed(1)
      : '4.8';
    const doneCount = rows.filter((r) => r.status === '完成').length;
    return { activeRisks, avgChecklist, avgScore, doneCount };
  }, [rows]);

  const activeStepIdx = activeRow
    ? Math.max(0, PMP_STEPS.indexOf(activeRow.status as (typeof PMP_STEPS)[number]))
    : 0;

  const submitRisk = () => {
    if (!activeRow || !riskTitle.trim()) {
      pushToast('请填写风险/异常具体描述', 'warning');
      return;
    }
    addPmpRisk(hub, activeRow.id, {
      level: riskLevel,
      title: riskTitle.trim(),
      impactDays: Math.max(1, Number(riskDays) || 1),
      owner: activeRow.owner,
    });
    setRiskTitle('');
    setRiskDays(3);
    setRiskModalOpen(false);
  };

  const resolveRisk = (row: HubRow, riskId: string) => {
    const nextRisks = (row.pmpRisks || []).map((rk) =>
      rk.id === riskId ? { ...rk, status: '已化解' as const } : rk
    );
    updateHubRow(hub, row.id, { pmpRisks: nextRisks });
    pushToast('该交付风险已标记为「已化解」', 'success');
  };

  const launchWorkflow = (templateCode: string, row?: HubRow) => {
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === templateCode) || WORKFLOW_TEMPLATES[0];
    openStartWorkflow(
      tpl,
      row
        ? {
            title: row.title,
            customerName: row.customer,
            amount: row.amount,
            remark: `源自 PMP ${isDelivery ? '项目交付' : '项目测试'}：${row.code}`,
          }
        : undefined
    );
  };

  return (
    <PageShell>
      {/* 顶部 4 栏交付/测试全景指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label={isDelivery ? '在建与已完成交付' : '在研与已完成测试'}
          value={rows.length}
          unit={`已完成 ${metrics.doneCount} 项`}
          icon={<ClipboardCheck className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="活跃交付风险"
          value={metrics.activeRisks}
          unit={metrics.activeRisks > 0 ? '项需重点干预' : '全部健康可控'}
          icon={<ShieldAlert className="h-3.5 w-3.5" />}
          tone={metrics.activeRisks > 0 ? 'rose' : 'emerald'}
        />
        <MetricTile
          label="执行完成率"
          value={`${metrics.avgChecklist}%`}
          unit={`${PMP_CHECK_ITEMS.length} 项交付动作`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.avgChecklist}
        />
        <MetricTile
          label="客户五维评价均值"
          value={metrics.avgScore}
          unit="/ 5.0 分"
          icon={<Star className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {/* 单行筛选与主行动工具条 */}
      <FilterToolbar className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {isDelivery ? (
            <SegmentedTabs
              layoutId="pmp-service-tabs"
              value={serviceTab}
              onChange={setServiceTab}
              options={['总览', '我司服务', '原厂服务', '第三方服务'].map((s) => ({
                value: s,
                label: s,
              }))}
            />
          ) : (
            <FilterPillGroup
              layoutId="pmp-test-stages"
              value={stageTab}
              onChange={setStageTab}
              options={[
                { value: '全部', label: '全部' },
                ...PMP_STEPS.map((s) => ({ value: s, label: s, icon: PMP_STAGE_ICON[s] })),
              ]}
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {isDelivery && ironEnabled && (
              <button
                type="button"
                onClick={() => setOnlyIronDelivery((v) => !v)}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold transition ${
                  onlyIronDelivery
                    ? 'bg-[#4338CA] text-white shadow-sm'
                    : 'bg-indigo-50 text-[#3730A3] ring-1 ring-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                大项目 PMO / 铁三角
              </button>
            )}
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索单号 / 项目 / 客户..."
              widthClass="w-48"
            />
            <button
              type="button"
              onClick={() => launchWorkflow(isDelivery ? 'wf_delivery' : 'wf_test')}
              className="oa-btn-brand h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              {isDelivery ? '新增项目交付' : '新增项目测试'}
            </button>
          </div>
        </div>

        {isDelivery && (
          <FilterPillGroup
            layoutId="pmp-delivery-stages"
            value={stageTab}
            onChange={setStageTab}
            options={[
              { value: '全部', label: '全部' },
              ...PMP_STEPS.map((s) => ({ value: s, label: s, icon: PMP_STAGE_ICON[s] })),
            ]}
          />
        )}
      </FilterToolbar>

      {/* 极简可视化 PMP 七步交付主表（1366px 全列零裁切） */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="whitespace-nowrap pl-4 pr-2 py-2.5">项目与编号</th>
                <th className="whitespace-nowrap px-2 py-2.5">客户与经理</th>
                <th className="whitespace-nowrap px-2 py-2.5">PMP 七步</th>
                <th className="whitespace-nowrap px-2 py-2.5">核对 / 风险</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={5}
                  title="暂无匹配的交付/测试项目"
                  onReset={() => {
                    setServiceTab('总览');
                    setStageTab('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((row) => {
                  const chk = getCheckSummary(row);
                  const openRisks = (row.pmpRisks || []).filter((rk) => rk.status === '跟进中');

                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setActiveId(row.id);
                        setDrawerTab('checklist');
                      }}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[215px] pl-4 pr-2 py-2.5">
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]" title={row.title}>
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.subGroup && <StatusBadge value={row.subGroup} />}
                          {isDelivery && row.deliveryGrade && (
                            <DeliveryGradeBadge grade={row.deliveryGrade} />
                          )}
                          {isDelivery && row.isIronTriangle && ironEnabled && (
                            <KcpProgressBadge done={Object.values(row.kcpGates || {}).filter(Boolean).length} />
                          )}
                        </div>
                      </td>
                      <td className="max-w-[145px] px-2 py-2.5 text-slate-700">
                        <div className="truncate font-medium" title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-[10.5px] text-slate-500">
                          <AvatarChip name={row.owner} showName size="sm" />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <PmpStepTrack status={row.status} />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <div className="flex items-center gap-1">
                          <span
                            className={`inline-flex items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              chk.done === chk.total
                                ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                                : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                            }`}
                          >
                            {chk.done}/{chk.total}
                          </span>
                          {openRisks.length > 0 ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626] ring-1 ring-rose-200">
                              <AlertTriangle className="h-3 w-3" />
                              {openRisks.length}风险
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              正常
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ActionPill
                          onClick={() => {
                            setActiveId(row.id);
                            setDrawerTab('checklist');
                          }}
                        >
                          工作台
                        </ActionPill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter total={rows.length} filteredTotal={filtered.length} />
      </DataTableCard>

      {/* PMP 极简可视化七步工作台抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={
          (activeRow?.pmpRisks || []).some((rk) => rk.status === '跟进中')
            ? 'rose'
            : activeRow?.status === '完成'
            ? 'emerald'
            : 'brand'
        }
        widthClass="max-w-4xl"
        headerExtra={
          activeRow ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRiskModalOpen(true)}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#DC2626] px-2.5 text-[11.5px] font-semibold text-white shadow-sm transition hover:bg-[#B91C1C]"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                上报风险
              </button>
              <button
                type="button"
                onClick={() => {
                  pushToast(`已将 ${activeRow.code} 升级至交付总监与技术委员会协调处理`, 'warning');
                }}
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                升级问题
              </button>
              <button
                type="button"
                onClick={() => launchWorkflow('wf_client_op', activeRow)}
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                <Send className="h-3 w-3" />
                转商机线索
              </button>
            </div>
          ) : null
        }
        footer={
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                当前阶段：<strong className="text-slate-900">{activeRow.status}</strong> · 完成动作{' '}
                <strong className="tabular-nums text-[#2356D8]">
                  {getCheckSummary(activeRow).done}/{getCheckSummary(activeRow).total}
                </strong>
                {' · '}计划节点 <span className="font-mono tabular-nums text-slate-700">{activeRow.date}</span>
              </span>
              {activeStepIdx < PMP_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => advanceHubStage(hub, activeRow.id, [...PMP_STEPS])}
                  className="oa-btn-brand text-xs"
                >
                  <span>推进至「{PMP_STEPS[activeStepIdx + 1]}」</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-4 w-4" />
                  已完成全周期交付归档
                </span>
              )}
            </div>
          ) : null
        }
      >
        {activeRow && (() => {
          const chk = getCheckSummary(activeRow);
          const openRisks = (activeRow.pmpRisks || []).filter((rk) => rk.status === '跟进中');
          const phaseGroups = [
            { phase: '1.启动', label: '启动准备阶段', tone: 'brand' as const },
            { phase: '2.执行', label: '现场实施阶段', tone: 'indigo' as const },
            { phase: '3.收尾', label: '验收收尾阶段', tone: 'emerald' as const },
          ];
          const reviewDimensions =
            activeRow.pmpReviewScores && activeRow.pmpReviewScores.length > 0
              ? activeRow.pmpReviewScores
              : [
                  { label: '及时性', score: reviewDraftScores['及时性'] },
                  { label: '推荐度', score: reviewDraftScores['推荐度'] },
                  { label: '解决问题', score: reviewDraftScores['解决问题'] },
                  { label: '专业技能', score: reviewDraftScores['专业技能'] },
                  { label: '服务态度', score: reviewDraftScores['服务态度'] },
                ];

          return (
            <div className="space-y-4 text-xs">
              {/* 顶部交付健康度与关键概览卡 */}
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge
                      value={chk.pct}
                      size={66}
                      strokeWidth={6}
                      color={chk.pct >= 100 ? '#0F8A5F' : openRisks.length > 0 ? '#D97706' : '#2356D8'}
                      subLabel="核对"
                    />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">PMP 关键动作完成度</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                        {chk.done} / {chk.total}{' '}
                        <span className="text-xs font-semibold text-slate-400">项</span>
                      </div>
                      <div className="mt-1">
                        {openRisks.length > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200/80">
                            <AlertTriangle className="h-3 w-3" />
                            {openRisks.length} 项阻塞风险跟进中
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                            <CheckCircle2 className="h-3 w-3" />
                            进度正常
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <DrawerKvGrid
                    cols={4}
                    className="flex-1"
                    items={[
                      {
                        label: '交付负责人',
                        value: <AvatarChip name={activeRow.owner} showName size="sm" />,
                      },
                      {
                        label: '服务模式 / 定级',
                        value: (
                          <span className="inline-flex flex-wrap items-center gap-1">
                            <span>{activeRow.subGroup || (isDelivery ? '标准驻场交付' : 'POC 技术测试')}</span>
                            {isDelivery && activeRow.deliveryGrade && (
                              <span
                                className={`rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                  activeRow.deliveryGrade === 'SS' || activeRow.deliveryGrade === 'S'
                                    ? 'bg-indigo-50 text-[#3730A3] ring-1 ring-indigo-200'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {activeRow.deliveryGrade}级{activeRow.deliveryGrade === 'SS' || activeRow.deliveryGrade === 'S' ? '·PMO' : ''}
                              </span>
                            )}
                          </span>
                        ),
                      },
                      {
                        label: '合同额 / 排期',
                        value: (
                          <span className="tabular-nums text-[#2356D8]">
                            {activeRow.amount
                              ? `¥${(activeRow.amount / 10000).toFixed(1)}万`
                              : activeRow.date}
                          </span>
                        ),
                      },
                      {
                        label: '客户满意度',
                        value: (
                          <span className="inline-flex items-center gap-1 tabular-nums text-[#D97706]">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                            {(activeRow.pmpReviewScore || 4.8).toFixed(1)} / 5.0
                          </span>
                        ),
                      },
                    ]}
                  />
                </div>
              </DrawerSection>

              {/* 贯通式 7 步渐变进度轨 */}
              <DrawerStepRail
                steps={PMP_STEPS.map((s) => ({ key: s, label: s }))}
                currentIndex={activeStepIdx}
                completedAll={activeRow.status === '完成'}
              />

              {/* 关键时刻仪式感：交付已终验归档 */}
              <AnimatePresence>
                {activeRow.status === '完成' && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.98, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-[0_2px_10px_rgba(15,138,95,0.28)]">
                        <Check className="h-4 w-4 stroke-[2.8]" />
                      </span>
                      <div>
                        <div className="font-bold text-[#0F8A5F]">项目已终验归档</div>
                        <div className="flex items-center gap-1 text-[11px] text-emerald-800/80">
                          <span>客户满意度</span>
                          <StarRatingChip score={activeRow.pmpReviewScore || 4.8} className="font-semibold text-amber-700" />
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 铁三角大项目交付关卡 */}
              {isDelivery && activeRow.isIronTriangle && ironEnabled && (
                <DrawerSection
                  title="交付关卡（KCP）"
                  icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  tone="indigo"
                  badge={
                    <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#1D46B8]">
                      {IRON_DELIVERY_KCP_LIST.filter((k) => Boolean(activeRow.kcpGates?.[k.key])).length}/4
                    </span>
                  }
                  extra={
                    activeRow.handoverSummary ? (
                      <button
                        type="button"
                        onClick={() => setDrawerTab('handover')}
                        className="text-[11px] font-semibold text-[#3730A3] hover:underline"
                      >
                        三方交接清单 →
                      </button>
                    ) : undefined
                  }
                >
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {IRON_DELIVERY_KCP_LIST.map((kcp) => {
                      const passed = Boolean(activeRow.kcpGates?.[kcp.key]);
                      return (
                        <button
                          key={kcp.key}
                          type="button"
                          onClick={() => toggleDeliveryKcp(activeRow.id, kcp.key)}
                          title={`${kcp.criteria}（凭证：${kcp.evidence}）`}
                          className={`group rounded-xl border p-2.5 text-left transition ${
                            passed
                              ? 'border-emerald-200 bg-emerald-50/35 hover:border-emerald-300'
                              : 'border-[#DCE7FE] bg-[#FAFBFD] hover:border-[#2356D8] hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                passed ? 'bg-[#0F8A5F] text-white' : 'bg-[#2356D8] text-white'
                              }`}
                            >
                              {kcp.code}
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${
                                passed ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                              }`}
                            >
                              {passed ? (
                                <>
                                  <Check className="h-3 w-3 stroke-[2.6]" />
                                  已过关
                                </>
                              ) : (
                                `卡「${kcp.pmpGateBeforeStage}」`
                              )}
                            </span>
                          </div>
                          <div className="mt-1.5 truncate font-bold text-slate-900">{kcp.title}</div>
                          <div className="mt-0.5 truncate text-[10px] text-slate-400">{kcp.evidence}</div>
                        </button>
                      );
                    })}
                  </div>
                  {activeRow.kcpGates?.kcp3 && !activeRow.kcpGates?.kcp4 && (
                    <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-[#92400E]">
                      上线成效已认可（{activeRow.valueConfirmedAt || '近期'}），请在 1 个月内完成 KCP4 终验与移交
                    </div>
                  )}
                </DrawerSection>
              )}

              {/* 抽屉内视图页签 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedTabs
                  layoutId="pmp-drawer-tabs"
                  value={drawerTab}
                  onChange={(v) => setDrawerTab(v as typeof drawerTab)}
                  options={[
                    {
                      value: 'checklist',
                      label: `执行清单 (${chk.done}/${chk.total})`,
                    },
                    ...(isDelivery && activeRow.handoverSummary
                      ? [{ value: 'handover', label: '三方交接' }]
                      : []),
                    {
                      value: 'kickoff',
                      label: `启动会与干系人 (${(activeRow.pmpStakeholders || []).length})`,
                    },
                    {
                      value: 'review',
                      label: '验收与评价',
                    },
                  ]}
                />
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={drawerTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
              {drawerTab === 'handover' && activeRow.handoverSummary && (
                <DrawerSection
                  title="三方交接清单"
                  icon={<Users className="h-3.5 w-3.5" />}
                  tone="indigo"
                  badge={
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-[#3730A3] ring-1 ring-indigo-200">
                      {activeRow.deliveryGrade || 'S'}级{activeRow.deliveryGrade === 'SS' || activeRow.deliveryGrade === 'S' ? '·PMO' : ''}
                    </span>
                  }
                  extra={
                    activeRow.handoverSummary.signedAt ? (
                      <span className="text-[11px] tabular-nums text-slate-400">
                        {activeRow.handoverSummary.signedAt}
                      </span>
                    ) : undefined
                  }
                >
                  <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="pb-3 sm:pb-0 sm:pr-4">
                      <div className="text-[11px] font-medium text-slate-400">客户目标</div>
                      <div className="mt-1.5 leading-relaxed text-slate-800">{activeRow.handoverSummary.clientGoal}</div>
                    </div>
                    <div className="py-3 sm:px-4 sm:py-0">
                      <div className="text-[11px] font-medium text-slate-400">方案与边界</div>
                      <div className="mt-1.5 leading-relaxed text-slate-800">{activeRow.handoverSummary.solutionBoundary}</div>
                    </div>
                    <div className="pt-3 sm:pl-4 sm:pt-0">
                      <div className="text-[11px] font-medium text-slate-400">POC 结论</div>
                      <div className="mt-1.5 leading-relaxed text-slate-800">{activeRow.handoverSummary.pocConclusion}</div>
                    </div>
                  </div>
                  <div className="mt-3.5 flex flex-wrap items-center gap-3 border-t border-[#EDF2F7] pt-3 text-[11px] text-slate-600">
                    <span>销售 <strong className="text-slate-900">{activeRow.handoverSummary.salesOwner}</strong></span>
                    <span className="text-slate-300">/</span>
                    <span>售前 <strong className="text-slate-900">{activeRow.handoverSummary.preSalesOwner}</strong></span>
                    <span className="text-slate-300">→</span>
                    <span>交付 <strong className="text-slate-900">{activeRow.handoverSummary.deliveryOwner}</strong></span>
                  </div>
                </DrawerSection>
              )}

              {drawerTab === 'checklist' && (
                <div className="space-y-4">
                  {/* 活跃风险高亮警报区 */}
                  {(activeRow.pmpRisks || []).length > 0 && (
                    <DrawerSection
                      title="项目风险与阻塞记录"
                      icon={<AlertTriangle className="h-3.5 w-3.5" />}
                      tone="rose"
                      badge={
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-rose-200">
                          {(activeRow.pmpRisks || []).length} 条
                        </span>
                      }
                    >
                      <div className="space-y-2">
                        {(activeRow.pmpRisks || []).map((rk) => (
                          <div
                            key={rk.id}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                              rk.status === '跟进中'
                                ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                                : 'border-emerald-200 bg-emerald-50/40 text-slate-600'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <StatusBadge value={rk.level} />
                                <span className="font-semibold">{rk.title}</span>
                              </div>
                              <div className="mt-1 text-[11px] opacity-75 tabular-nums">
                                预计影响工期 {rk.impactDays} 天 · 责任人 {rk.owner} · 上报于 {rk.createdAt}
                              </div>
                            </div>
                            {rk.status === '跟进中' ? (
                              <button
                                type="button"
                                onClick={() => resolveRisk(activeRow, rk.id)}
                                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200 transition hover:bg-emerald-50"
                              >
                                标记已化解
                              </button>
                            ) : (
                              <StatusBadge value="已完成" />
                            )}
                          </div>
                        ))}
                      </div>
                    </DrawerSection>
                  )}

                  {/* 三阶段分组核心交互核对卡（去删除线，保留清晰达成质感） */}
                  <DrawerSection
                    title="PMP 交付动作核对清单"
                    icon={<ClipboardCheck className="h-3.5 w-3.5" />}
                    tone="brand"
                    badge={
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8]">
                        {chk.pct}%
                      </span>
                    }
                  >
                    <div className="space-y-4">
                      {phaseGroups.map((group) => {
                        const groupItems = PMP_CHECK_ITEMS.filter((it) => it.phase === group.phase);
                        const groupDone = groupItems.filter((it) => Boolean(activeRow.pmpChecks?.[it.key])).length;
                        return (
                          <div key={group.phase}>
                            <div className="mb-2 flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                                  {group.phase}
                                </span>
                                <span className="text-[12px] font-semibold text-slate-800">
                                  {group.label}
                                </span>
                              </div>
                              <span
                                className={`font-mono text-[11px] font-semibold tabular-nums ${
                                  groupDone === groupItems.length ? 'text-[#0F8A5F]' : 'text-amber-600'
                                }`}
                              >
                                {groupDone}/{groupItems.length} 已完成
                              </span>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {groupItems.map((item) => {
                                const checked = Boolean(activeRow.pmpChecks?.[item.key]);
                                return (
                                  <button
                                    key={item.key}
                                    type="button"
                                    onClick={() => togglePmpCheck(hub, activeRow.id, item.key)}
                                    className={`group flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                                      checked
                                        ? 'border-emerald-200/90 bg-emerald-50/35 hover:border-emerald-300'
                                        : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD] hover:bg-[#F8FAFF]'
                                    }`}
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <span
                                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                                          checked
                                            ? 'bg-[#0F8A5F] text-white shadow-[0_2px_6px_rgba(15,138,95,0.22)]'
                                            : 'border-2 border-[#CBD5E1] bg-white text-transparent group-hover:border-[#2356D8]'
                                        }`}
                                      >
                                        {checked ? (
                                          <Check className="h-3 w-3 stroke-[3]" />
                                        ) : (
                                          <Circle className="h-2 w-2" />
                                        )}
                                      </span>
                                      <span className="truncate font-medium text-slate-800">
                                        {item.label}
                                      </span>
                                    </div>
                                    <span
                                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                        checked
                                          ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200/80'
                                          : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200/80'
                                      }`}
                                    >
                                      {checked ? '已完成' : '待执行'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </DrawerSection>

                  {/* 实施执行 6 项核心开关 + 耗用人天 + 今日实施进展时间轴 */}
                  <DrawerSection
                    title="执行状态核对开关与实际耗用人天"
                    icon={<ClipboardCheck className="h-3.5 w-3.5" />}
                    tone="indigo"
                    extra={
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-slate-500">实际耗用人天：</span>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={activeRow.pmpActualDays ?? 3}
                          onChange={(e) =>
                            updateHubRow(hub, activeRow.id, { pmpActualDays: Number(e.target.value) || 0 })
                          }
                          className="oa-input h-6 w-16 px-1.5 py-0 text-right font-mono text-xs"
                        />
                        <span className="text-slate-400">天</span>
                      </div>
                    }
                  >
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {(
                        [
                          ['rackMounted', '设备上架通电'],
                          ['reqDelivered', '核心需求实现'],
                          ['bizVerified', '客户业务验证'],
                          ['clientTrained', '客户操作培训'],
                          ['supportNotified', '服务通路交接'],
                          ['reviewApproved', '内部质量复核'],
                        ] as const
                      ).map(([k, label]) => {
                        const on = Boolean(activeRow.pmpExecSwitches?.[k]);
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() =>
                              updateHubRow(hub, activeRow.id, {
                                pmpExecSwitches: { ...(activeRow.pmpExecSwitches || {}), [k]: !on },
                              })
                            }
                            className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition ${
                              on
                                ? 'border-emerald-200 bg-emerald-50/50 text-[#0F8A5F]'
                                : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-[#C7D8FE]'
                            }`}
                          >
                            <span className="font-medium">{label}</span>
                            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${on ? 'bg-[#0F8A5F] text-white' : 'bg-slate-100 text-slate-400'}`}>
                              {on ? '是' : '否'}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 border-t border-[#EDF2F7] pt-3">
                      <div className="flex gap-2">
                        <input
                          value={followDraft}
                          onChange={(e) => setFollowDraft(e.target.value)}
                          placeholder="记录今日现场实施进展、割接结论或遗留阻塞..."
                          className="oa-input h-8 flex-1 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!followDraft.trim()) return;
                            addPmpFollowLog(hub, activeRow.id, followDraft.trim());
                            setFollowDraft('');
                          }}
                          className="oa-btn-brand h-8 px-3 text-xs"
                        >
                          + 记录实施进展
                        </button>
                      </div>
                      {(activeRow.pmpFollowLogs || []).length > 0 && (
                        <div className="mt-2.5 space-y-1.5">
                          {(activeRow.pmpFollowLogs || []).map((lg) => (
                            <div key={lg.id} className="flex items-start justify-between gap-2 rounded-lg bg-[#FAFBFD] px-3 py-2 text-[11px] ring-1 ring-[#EDF2F7]">
                              <div>
                                <span className="font-semibold text-slate-800">{lg.operator}：</span>
                                <span className="text-slate-600">{lg.content}</span>
                              </div>
                              <span className="shrink-0 tabular-nums text-slate-400">{lg.date}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </DrawerSection>

                  {/* 仅在有实际备注时展示简洁备忘条，拒绝填充凑数文案 */}
                  {activeRow.extra && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-slate-600">
                      <span>{activeRow.extra}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                        计划日期 {activeRow.date}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'kickoff' && (
                <div className="space-y-4">
                  <DrawerSection
                    title="启动会排期、技术负责人与交付文档归档"
                    icon={<Layers className="h-3.5 w-3.5" />}
                    tone="brand"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">启动会方式</label>
                        <select
                          value={activeRow.pmpMeetingMode || '现场会议'}
                          onChange={(e) =>
                            updateHubRow(hub, activeRow.id, {
                              pmpMeetingMode: e.target.value as HubRow['pmpMeetingMode'],
                            })
                          }
                          className="oa-input h-8 py-1 text-xs"
                        >
                          <option value="现场会议">现场会议</option>
                          <option value="视频会议">视频会议</option>
                          <option value="电话沟通">电话沟通</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">计划开始日期</label>
                        <input
                          type="date"
                          value={activeRow.pmpStartDate || activeRow.date}
                          onChange={(e) => updateHubRow(hub, activeRow.id, { pmpStartDate: e.target.value })}
                          className="oa-input h-8 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">计划验收日期</label>
                        <input
                          type="date"
                          value={activeRow.pmpEndDate || '2027-01-15'}
                          onChange={(e) => updateHubRow(hub, activeRow.id, { pmpEndDate: e.target.value })}
                          className="oa-input h-8 py-1 text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-slate-500">会议地点 / 腾讯会议号</label>
                        <input
                          value={activeRow.pmpMeetingLocation || '客户总部信息中心会议室'}
                          onChange={(e) => updateHubRow(hub, activeRow.id, { pmpMeetingLocation: e.target.value })}
                          className="oa-input h-8 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">实施技术负责人</label>
                        <input
                          value={activeRow.pmpTechOwner || activeRow.owner}
                          onChange={(e) => updateHubRow(hub, activeRow.id, { pmpTechOwner: e.target.value })}
                          className="oa-input h-8 py-1 text-xs"
                        />
                      </div>
                    </div>
                    {isFeatureEnabled('hr.core') &&
                      (() => {
                        const recs = recommendDeliveryTechDispatch({
                          brand: activeRow.brand,
                          title: activeRow.title,
                          isDelivery,
                          employees: hrEmployees,
                          attendanceList: hrAttendance,
                          deliveries: rows,
                        });
                        if (recs.length === 0) return null;
                        return (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3 py-2 text-[11px]">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                              <Sparkles className="h-3 w-3 text-[#2356D8]" />
                              资质与负荷推荐派工：
                            </span>
                            {recs.map((rec) => {
                              const cur = (activeRow.pmpTechOwner || activeRow.owner) === rec.name;
                              return (
                                <button
                                  key={rec.empId}
                                  type="button"
                                  onClick={() => {
                                    updateHubRow(hub, activeRow.id, { pmpTechOwner: rec.name });
                                    pushToast(`已指派 ${rec.name} 为技术负责人`, 'success');
                                  }}
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition ${
                                    cur
                                      ? 'bg-[#2356D8] font-semibold text-white'
                                      : rec.isHeavyLoad
                                      ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80 hover:bg-amber-100/70'
                                      : 'bg-white text-slate-700 ring-1 ring-inset ring-[#DCE3EE] hover:border-[#2356D8] hover:text-[#2356D8]'
                                  }`}
                                >
                                  <span>{rec.name}</span>
                                  <span className="opacity-75">· {rec.matchedCertText}</span>
                                  <span className="opacity-75">({rec.loadText})</span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                    <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[#EDF2F7] pt-3 sm:grid-cols-2">
                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-[#C7D8FE] bg-[#F8FAFF] px-3 py-2 hover:bg-[#EEF3FF]">
                        <span className="truncate text-[11.5px] font-medium text-slate-700">
                          现网拓扑图：{activeRow.pmpTopologyFile || '点击上传 Visio / PNG'}
                        </span>
                        <span className="shrink-0 rounded bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE]">
                          上传
                        </span>
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            updateHubRow(hub, activeRow.id, { pmpTopologyFile: f.name });
                            pushToast(`已归档现网拓扑图：${f.name}`, 'success');
                          }}
                        />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-[#C7D8FE] bg-[#F8FAFF] px-3 py-2 hover:bg-[#EEF3FF]">
                        <span className="truncate text-[11.5px] font-medium text-slate-700">
                          实施方案书：{activeRow.pmpPlanFile || '点击上传 HLD / Word'}
                        </span>
                        <span className="shrink-0 rounded bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE]">
                          上传
                        </span>
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            updateHubRow(hub, activeRow.id, { pmpPlanFile: f.name });
                            pushToast(`已归档实施方案：${f.name}`, 'success');
                          }}
                        />
                      </label>
                    </div>
                  </DrawerSection>

                  <DrawerSection
                    title="项目干系人通讯录（内外部协同）"
                    icon={<Users className="h-3.5 w-3.5" />}
                    tone="indigo"
                    noPadding
                    extra={
                      <button
                        type="button"
                        onClick={() => notifyPmpStakeholders(hub, activeRow.id)}
                        className="oa-btn-brand h-7 px-3 text-[11.5px]"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        一键群发启动会邮件通知
                      </button>
                    }
                  >
                    <table className="oa-table text-xs">
                      <thead>
                        <tr>
                          <th className="py-2 pl-4 pr-2.5">归属 / 角色</th>
                          <th className="px-2.5 py-2">姓名与职务</th>
                          <th className="px-2.5 py-2">联系方式与邮箱</th>
                          <th className="py-2 pl-2.5 pr-4 text-right">通知状态</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(activeRow.pmpStakeholders || []).map((sh) => (
                          <tr key={sh.id} className="oa-row">
                            <td className="py-2.5 pl-4 pr-2.5">
                              <span
                                className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  sh.side === '客户'
                                    ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                    : 'bg-[#F1F5F9] text-slate-600'
                                }`}
                              >
                                {sh.side}
                              </span>
                              <span className="font-medium text-slate-800">{sh.role}</span>
                            </td>
                            <td className="px-2.5 py-2.5">
                              <span className="font-semibold text-slate-900">{sh.name}</span>
                              <span className="ml-1.5 text-[11px] text-slate-400">{sh.title}</span>
                            </td>
                            <td className="px-2.5 py-2.5 font-mono text-[11px] text-slate-600">
                              {sh.phone} · {sh.email}
                            </td>
                            <td className="py-2.5 pl-2.5 pr-4 text-right">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                  sh.notified
                                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                                    : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                }`}
                              >
                                {sh.notified ? '已发邮件' : '待通知'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DrawerSection>
                </div>
              )}

              {drawerTab === 'review' && (
                <div className="space-y-4">
                  {isDelivery && (
                    <DrawerSection
                      title="终验文档"
                      icon={<FileText className="h-3.5 w-3.5" />}
                      tone="emerald"
                      badge={
                        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#2356D8]">
                          {(activeRow.deliveryChecks || [false, false, false, false]).filter(Boolean).length}/4
                        </span>
                      }
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {DELIVERY_CHECK_LABELS.map((doc, idx) => {
                          const checked = Boolean(activeRow.deliveryChecks?.[idx]);
                          return (
                            <label
                              key={doc}
                              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition ${
                                checked
                                  ? 'border-emerald-200 bg-emerald-50/45 text-slate-900'
                                  : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#C7D8FE]'
                              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleDeliveryCheck(activeRow.id, idx)}
                                  className="h-4 w-4 accent-[#0F8A5F]"
                                />
                                <span className="font-medium">{doc}</span>
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  checked ? 'bg-emerald-50 text-[#0F8A5F]' : 'bg-slate-100 text-slate-400'
                                }`}
                              >
                                {checked ? '已归档' : '待上传'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </DrawerSection>
                  )}

                  {/* 收尾三联报告归档与客户签字日期 */}
                  <DrawerSection title="三联收尾报告归档与推送回执" icon={<FileText className="h-3.5 w-3.5" />} tone="brand">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {(
                        [
                          ['completion', '竣工 / POC 测试报告'],
                          ['acceptance', '客户终验签字扫描件'],
                          ['archive', '运维移交与资产清册'],
                        ] as const
                      ).map(([slot, label]) => {
                        const fileVal = activeRow.pmpClosureFiles?.[slot];
                        return (
                          <label
                            key={slot}
                            className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3 transition ${
                              fileVal
                                ? 'border-emerald-200 bg-emerald-50/40'
                                : 'border-dashed border-[#CBD5E1] bg-[#FAFBFD] hover:border-[#2356D8]'
                            }`}
                          >
                            <span className="font-semibold text-slate-800">{label}</span>
                            <span className="mt-1.5 truncate text-[11px] text-slate-500">
                              {fileVal ? `✓ ${fileVal}` : '点击选择归档文件'}
                            </span>
                            <input
                              type="file"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                updateHubRow(hub, activeRow.id, {
                                  pmpClosureFiles: {
                                    ...(activeRow.pmpClosureFiles || {}),
                                    [slot]: f.name,
                                    signDate: activeRow.pmpClosureFiles?.signDate || '2026-12-24',
                                  },
                                });
                                pushToast(`已归档「${label}」：${f.name}`, 'success');
                              }}
                            />
                          </label>
                        );
                      })}
                    </div>
                  </DrawerSection>

                  <DrawerSection
                    title="客户五维交付满意度评价（提交后自动刷新售后看板并生效质保期）"
                    icon={<Star className="h-3.5 w-3.5" />}
                    tone="amber"
                    extra={
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setQrReviewOpen(true)}
                          className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#EEF3FF]"
                        >
                          客户扫码评价码
                        </button>
                        <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-sm font-bold tabular-nums text-[#D97706] ring-1 ring-amber-200/80">
                          {(activeRow.pmpReviewScore || 4.8).toFixed(1)} / 5.0
                        </span>
                      </div>
                    }
                  >
                    <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-12">
                      <div className="md:col-span-6">
                        <ScoreRadar items={reviewDimensions} benchmark={4.5} />
                      </div>
                      <div className="space-y-2.5 md:col-span-6">
                        {reviewDimensions.map((dim) => (
                          <div
                            key={dim.label}
                            className="rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-700">{dim.label}</span>
                              <span className="font-bold tabular-nums text-slate-900">
                                {(reviewDraftScores[dim.label] ?? dim.score).toFixed(1)} / 5.0
                              </span>
                            </div>
                            <input
                              type="range"
                              min={3}
                              max={5}
                              step={0.1}
                              value={reviewDraftScores[dim.label] ?? dim.score}
                              onChange={(e) =>
                                setReviewDraftScores((prev) => ({
                                  ...prev,
                                  [dim.label]: Number(e.target.value),
                                }))
                              }
                              className="mt-1 w-full accent-[#2356D8]"
                            />
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const scores = ['及时性', '推荐度', '解决问题', '专业技能', '服务态度'].map((label) => ({
                              label,
                              score: reviewDraftScores[label] ?? 4.9,
                            }));
                            submitPmpReview(hub, activeRow.id, scores);
                          }}
                          className="oa-btn-brand w-full justify-center text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          提交五维评价并回写客户资产质保期
                        </button>
                      </div>
                    </div>
                  </DrawerSection>
                </div>
              )}
                </motion.div>
              </AnimatePresence>
            </div>
          );
        })()}
      </Drawer>

      {/* 客户扫码评价弹窗 */}
      <Modal
        open={qrReviewOpen}
        onClose={() => setQrReviewOpen(false)}
        title="客户移动端扫码五维验收评价"
        subtitle={activeRow ? `${activeRow.customer} · ${activeRow.title}` : ''}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-3 text-center text-xs">
          <div className="mx-auto flex h-40 w-40 flex-col items-center justify-center rounded-2xl border-2 border-[#2356D8] bg-[#F8FAFF] text-[#2356D8]">
            <Star className="h-10 w-10 fill-amber-400 text-amber-400" />
            <div className="mt-2 font-mono text-[10px] font-bold">{activeRow?.code}</div>
            <div className="mt-0.5 text-[10px] text-slate-500">众安交付评价专属码</div>
          </div>
          <p className="text-slate-500">客户微信扫码打分后实时回写 OA 与售后看板满意度雷达</p>
        </div>
      </Modal>

      {/* 上报交付风险弹窗 */}
      <Modal
        open={riskModalOpen}
        onClose={() => setRiskModalOpen(false)}
        title="上报项目交付风险 / 升级阻塞"
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.title}` : ''}
        maxWidthClass="max-w-md"
        footer={
          <button type="button" onClick={submitRisk} className="oa-btn-brand bg-[#DC2626] text-xs hover:bg-[#B91C1C]">
            立即上报并推送主管
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">风险等级</label>
            <div className="flex gap-2">
              {(['高风险', '中风险', '一般关注'] as const).map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => setRiskLevel(lv)}
                  className={`flex-1 rounded-lg border py-1.5 font-semibold transition ${
                    riskLevel === lv
                      ? 'border-[#DC2626] bg-rose-50 text-[#DC2626]'
                      : 'border-[#E2E8F0] bg-white text-slate-600'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">风险 / 异常详细描述</label>
            <textarea
              rows={3}
              value={riskTitle}
              onChange={(e) => setRiskTitle(e.target.value)}
              placeholder="例如：核心交换机光模块延期到货 / 客户变更割接时间窗口..."
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">预计影响工期（天）</label>
            <input
              type="number"
              min={1}
              value={riskDays}
              onChange={(e) => setRiskDays(Number(e.target.value) || 1)}
              className="oa-input tabular-nums"
            />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
