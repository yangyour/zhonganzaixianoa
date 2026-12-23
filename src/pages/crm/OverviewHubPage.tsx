import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, FileText, Plus, TrendingUp, Wallet } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer } from '@/components/common/Drawer';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import {
  AmountCell,
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';

export type OverviewHubType =
  | 'priceApproval'
  | 'salesContracts'
  | 'purchaseContracts'
  | 'loanContracts'
  | 'projectTest'
  | 'projectDelivery'
  | 'serviceManage'
  | 'renewProject'
  | 'customerOp'
  | 'productOp';

interface OverviewHubPageProps {
  hub: OverviewHubType;
}

interface HubRow {
  id: string;
  code: string;
  title: string;
  customer: string;
  owner: string;
  amount?: number;
  status: string;
  subGroup?: string;
  brand?: string;
  progress?: number;
  date: string;
  extra?: string;
}

const HUB_CONFIG: Record<
  OverviewHubType,
  {
    title: string;
    ctaLabel: string;
    templateCode: string;
    topTabs?: string[];
    stageTabs: string[];
    brandChips?: boolean;
    rows: HubRow[];
  }
> = {
  priceApproval: {
    title: '价格审批总览',
    ctaLabel: '发起审批',
    templateCode: 'wf_price_approval',
    stageTabs: ['全部', '审批草稿', '审批中', '审批完成', '已作废'],
    rows: [
      { id: 'pa1', code: 'JGSP-202612-0182', title: '比亚迪精密制造终端加密特价', customer: '比亚迪精密制造有限公司', owner: '王海洋', amount: 928000, status: '审批中', date: '2026-12-20', extra: '折扣 75.0%' },
      { id: 'pa2', code: 'JGSP-202612-0179', title: '华强智造核心交换机特价', customer: '深圳华强智造集团有限公司', owner: '陈志远', amount: 1865000, status: '审批完成', date: '2026-12-16', extra: '折扣 78.5%' },
      { id: 'pa3', code: 'JGSP-202612-0175', title: '南方电网态势感知探针扩容', customer: '南方电网数字研究院', owner: '陈志远', amount: 1450000, status: '审批完成', date: '2026-12-14', extra: '折扣 82.0%' },
      { id: 'pa4', code: 'JGSP-202612-0171', title: '招商局港口超融合底座特价', customer: '招商局港口控股有限公司', owner: '刘思远', amount: 3120000, status: '审批中', date: '2026-12-18', extra: '折扣 76.2%' },
    ],
  },
  salesContracts: {
    title: '销售合同总览',
    ctaLabel: '新增合同',
    templateCode: 'wf_sales_contract',
    topTabs: ['总览', '账期合同', '7天临期/超期预警'],
    stageTabs: ['全部', '未启动', '进行中', '已完成', '已作废'],
    rows: [
      { id: 'sc1', code: 'XSHT-202612-0194', title: '华强智造总部核心网络扩容合同', customer: '深圳华强智造集团有限公司', owner: '陈志远', amount: 1865000, status: '进行中', subGroup: '7天临期/超期预警', progress: 30, date: '2026-12-26', extra: '首付款 3 天后到期' },
      { id: 'sc2', code: 'XSHT-202612-0188', title: '欣旺达园区 Wi-Fi 7 覆盖合同', customer: '欣旺达电子股份有限公司', owner: '王海洋', amount: 1120000, status: '已完成', subGroup: '总览', progress: 100, date: '2026-12-08', extra: '已全额核销' },
      { id: 'sc3', code: 'XSHT-202612-0181', title: '迈瑞医疗安全态势感知平台合同', customer: '深圳迈瑞生物医疗电子股份有限公司', owner: '王海洋', amount: 2180000, status: '进行中', subGroup: '7天临期/超期预警', progress: 90, date: '2026-12-19', extra: '尾款逾期 4 天（¥21.8万）' },
      { id: 'sc4', code: 'XSHT-202612-0195', title: '大族激光数据防泄密二期合同', customer: '大族激光科技产业集团股份有限公司', owner: '刘思远', amount: 890000, status: '未启动', subGroup: '账期合同', progress: 10, date: '2026-12-22', extra: '待法务盖章' },
    ],
  },
  purchaseContracts: {
    title: '采购合同总览',
    ctaLabel: '新增采购',
    templateCode: 'wf_purchase_contract',
    stageTabs: ['全部', '草稿', '进行中', '已取消', '已完成', '已作废'],
    rows: [
      { id: 'pc1', code: 'CGHT-202612-0068', title: '深信服 AF-2800 采购订单', customer: '深信服科技股份有限公司', owner: '张敏', amount: 486000, status: '进行中', progress: 45, date: '2026-12-19', extra: '货期 7 天' },
      { id: 'pc2', code: 'CGHT-202612-0065', title: '华为无线设备采购合同', customer: '神州数码（深圳）有限公司', owner: '张敏', amount: 814000, status: '已完成', progress: 100, date: '2026-12-09', extra: '已入库付清' },
      { id: 'pc3', code: 'CGHT-202611-0061', title: 'IP-Guard 终端加密授权采购', customer: '溢信科技', owner: '张敏', amount: 692000, status: '已完成', progress: 100, date: '2026-11-06', extra: '授权已交付' },
    ],
  },
  loanContracts: {
    title: '销售借测总览',
    ctaLabel: '新增借测',
    templateCode: 'wf_sales_loan',
    stageTabs: ['全部', '待执行', '设备准备', '收款核销', '到货确认', '项目测试', '设备退库', '完成', '作废'],
    rows: [
      { id: 'lc1', code: 'XSJC-202612-0044', title: '招商局港口超融合 3 节点借测', customer: '招商局港口控股有限公司', owner: '刘思远', amount: 380000, status: '设备准备', progress: 35, date: '2026-12-18', extra: '预计 1 月归还' },
      { id: 'lc2', code: 'XSJC-202612-0041', title: '迈瑞医疗零信任网关压测', customer: '深圳迈瑞生物医疗电子股份有限公司', owner: '王海洋', amount: 215000, status: '项目测试', progress: 70, date: '2026-12-10', extra: '现场联调中' },
      { id: 'lc3', code: 'XSJC-202611-0038', title: '比亚迪 IPG 评估服务器借测', customer: '比亚迪精密制造有限公司', owner: '王海洋', amount: 95000, status: '完成', progress: 100, date: '2026-11-20', extra: '已退库转单' },
    ],
  },
  projectTest: {
    title: '项目测试总览',
    ctaLabel: '新增测试',
    templateCode: 'wf_test',
    stageTabs: ['全部', '启动', '执行', '复核', '完成'],
    rows: [
      { id: 'pt1', code: 'CS-202612-048', title: '招商局港口超融合双活压测', customer: '招商局港口控股有限公司', owner: '李嘉豪', status: '执行', progress: 60, date: '2026-12-20', extra: '深信服 HCI' },
      { id: 'pt2', code: 'CS-202612-045', title: '比亚迪 CAD 图纸加密验证', customer: '比亚迪精密制造有限公司', owner: '周宇航', status: '完成', progress: 100, date: '2026-12-12', extra: '已签收报告' },
    ],
  },
  projectDelivery: {
    title: '项目交付总览',
    ctaLabel: '新增交付',
    templateCode: 'wf_delivery',
    topTabs: ['总览', '原厂服务', '我司服务', '第三方服务'],
    stageTabs: ['全部', '启动', '执行', '收尾', '复核', '评价', '完成', '作废'],
    rows: [
      { id: 'pd1', code: 'JF-202612-136', title: '迈瑞医疗零信任 SDP 交付', customer: '深圳迈瑞生物医疗电子股份有限公司', owner: '赵建国', status: '复核', subGroup: '我司服务', progress: 92, date: '2026-12-25', extra: '终验已签' },
      { id: 'pd2', code: 'JF-202612-134', title: '欣旺达园区无线覆盖实施', customer: '欣旺达电子股份有限公司', owner: '孙立峰', status: '执行', subGroup: '原厂服务', progress: 65, date: '2027-01-10', extra: '安装 78%' },
      { id: 'pd3', code: 'JF-202611-129', title: '南方电网态势感知探针扩容', customer: '南方电网数字研究院', owner: '赵建国', status: '完成', subGroup: '我司服务', progress: 100, date: '2026-12-08', extra: '评分 4.8' },
      { id: 'pd4', code: 'JF-202611-125', title: '大族激光数据防泄密一期', customer: '大族激光科技产业集团股份有限公司', owner: '孙立峰', status: '评价', subGroup: '第三方服务', progress: 98, date: '2026-12-15', extra: '待客户评价' },
    ],
  },
  serviceManage: {
    title: '服务管理总览',
    ctaLabel: '新增工单',
    templateCode: 'wf_400',
    topTabs: ['400工单问题', '客户巡检'],
    stageTabs: ['全部', '启动', '执行', '复核', '评价', '完成', '作废'],
    rows: [
      { id: 'sm1', code: 'GD400-202612-108', title: '广发证券防火墙 HA 切换异常', customer: '广发证券股份有限公司', owner: '何志伟', status: '执行', subGroup: '400工单问题', progress: 75, date: '2026-12-22', extra: 'P1 · 响应 12m' },
      { id: 'sm2', code: 'GD400-202612-105', title: '华强智造交换机风扇模块更换', customer: '深圳华强智造集团有限公司', owner: '陈小龙', status: '复核', subGroup: '400工单问题', progress: 90, date: '2026-12-20', extra: '已恢复' },
      { id: 'sm3', code: 'XJ-202612-061', title: '平安科技 Q4 现场健康巡检', customer: '平安科技（深圳）有限公司', owner: '何志伟', status: '完成', subGroup: '客户巡检', progress: 100, date: '2026-12-20', extra: '健康 92 分' },
    ],
  },
  renewProject: {
    title: '续费项目总览',
    ctaLabel: '发起续费',
    templateCode: 'wf_renew',
    stageTabs: ['全部', '必签', '可控', '参与'],
    rows: [
      { id: 'rp1', code: 'XF-202612-051', title: '中集集团 2027 年度安全维保', customer: '中国国际海运集装箱(集团)股份有限公司', owner: '吴思琪', amount: 312000, status: '必签', progress: 85, date: '2027-01-31', extra: '12 台设备' },
      { id: 'rp2', code: 'XF-202612-048', title: '迈瑞医疗 IPG 年度订阅续费', customer: '深圳迈瑞生物医疗电子股份有限公司', owner: '吴思琪', amount: 468000, status: '必签', progress: 75, date: '2027-02-28', extra: '8000 点授权' },
      { id: 'rp3', code: 'XF-202612-044', title: '广发证券核心交换机三年续保', customer: '广发证券股份有限公司', owner: '林小燕', amount: 285000, status: '可控', progress: 50, date: '2027-03-15', extra: '华为金牌维保' },
    ],
  },
  customerOp: {
    title: '客户经营管理',
    ctaLabel: '发起经营',
    templateCode: 'wf_client_op',
    stageTabs: ['全部', '机会分析', '机会验证', '机会跟进', '机会成交', '机会丢单'],
    rows: [
      { id: 'co1', code: 'JY-202612-122', title: '华强智造产线终端文档加密', customer: '深圳华强智造集团有限公司', owner: '吴思琪', amount: 420000, status: '机会验证', progress: 55, date: '2026-12-20', extra: 'IPG' },
      { id: 'co2', code: 'JY-202612-119', title: '欣旺达工控网络态势感知', customer: '欣旺达电子股份有限公司', owner: '吴思琪', amount: 560000, status: '机会跟进', progress: 70, date: '2026-12-18', extra: '文亭' },
      { id: 'co3', code: 'JY-202612-115', title: '顺丰科技零信任远程运维扩容', customer: '顺丰科技有限公司', owner: '吴思琪', amount: 780000, status: '机会成交', progress: 100, date: '2026-12-14', extra: '深信服' },
      { id: 'co4', code: 'JY-202612-112', title: '立讯精密分支无线升级', customer: '立讯精密工业股份有限公司', owner: '林小燕', amount: 350000, status: '机会分析', progress: 25, date: '2026-12-11', extra: '华为' },
    ],
  },
  productOp: {
    title: '产品经营管理',
    ctaLabel: '发起协同',
    templateCode: 'wf_task',
    stageTabs: ['全部', '已渗透', '待挖掘'],
    brandChips: true,
    rows: [
      { id: 'pop1', code: 'PO-HW-026', title: '华为数据中心核心网扩容', customer: '深圳华强智造集团有限公司', owner: '陈志远', brand: '华为', status: '已渗透', date: '2026-12-20', extra: '在网 8 台' },
      { id: 'pop2', code: 'PO-SF-019', title: '深信服零信任与超融合渗透', customer: '招商局港口控股有限公司', owner: '刘思远', brand: '深信服', status: '待挖掘', date: '2026-12-19', extra: 'POC 推进中' },
      { id: 'pop3', code: 'PO-IPG-016', title: 'IPG 制造业图纸防泄密', customer: '大族激光科技产业集团股份有限公司', owner: '王海洋', brand: 'IPG', status: '已渗透', date: '2026-12-17', extra: '二期扩容' },
      { id: 'pop4', code: 'PO-WT-004', title: '文亭态势感知关键基础设施', customer: '深圳市地铁集团有限公司', owner: '向望俊', brand: '文亭', status: '待挖掘', date: '2026-12-15', extra: '护网合规' },
    ],
  },
};

export const OverviewHubPage: React.FC<OverviewHubPageProps> = ({ hub }) => {
  const navigate = useNavigate();
  const { openStartWorkflow, pushToast } = useOAStore();
  const cfg = HUB_CONFIG[hub];
  const [rows, setRows] = useState<HubRow[]>(cfg.rows);
  const [topTab, setTopTab] = useState(cfg.topTabs?.[0] || '');
  const [stageTab, setStageTab] = useState('全部');
  const [brandChip, setBrandChip] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');

  useEffect(() => {
    setRows(cfg.rows);
    setTopTab(cfg.topTabs?.[0] || '');
    setStageTab('全部');
    setBrandChip('全部');
    setKeyword('');
    setSortState(null);
    setActiveRowId(null);
  }, [hub, cfg]);

  const filtered = useMemo(() => {
    const list = rows.filter((row) => {
      if (cfg.topTabs && topTab && topTab !== '总览' && row.subGroup && row.subGroup !== topTab) {
        return false;
      }
      if (stageTab !== '全部' && row.status !== stageTab) return false;
      if (cfg.brandChips && brandChip !== '全部' && row.brand !== brandChip) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        return (
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw)
        );
      }
      return true;
    });
    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      const av = a[key as keyof HubRow];
      const bv = b[key as keyof HubRow];
      if (typeof av === 'number' || typeof bv === 'number') {
        return dir === 'asc' ? (Number(av) || 0) - (Number(bv) || 0) : (Number(bv) || 0) - (Number(av) || 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [cfg, rows, topTab, stageTab, brandChip, keyword, sortState]);

  const cellPy = rowPadY(density);

  const activeRow = useMemo(() => rows.find((r) => r.id === activeRowId) || null, [rows, activeRowId]);

  const linearStages = useMemo(
    () => cfg.stageTabs.filter((s) => !['全部', '已作废', '作废', '已取消', '机会丢单'].includes(s)),
    [cfg.stageTabs]
  );

  const launchTemplate = () => {
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === cfg.templateCode) || WORKFLOW_TEMPLATES[0];
    openStartWorkflow(tpl);
  };

  const advanceStage = (row: HubRow) => {
    const idx = linearStages.indexOf(row.status);
    if (idx < 0 || idx >= linearStages.length - 1) return;
    const nextStatus = linearStages[idx + 1];
    const isFinal = idx + 1 === linearStages.length - 1;
    const computedPct = Math.round(((idx + 2) / linearStages.length) * 100);
    const nextProgress = isFinal ? 100 : Math.min(95, Math.max((row.progress ?? 0) + 10, computedPct));
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, status: nextStatus, progress: nextProgress } : r))
    );
    pushToast(`已推进至「${nextStatus}」`, 'success');
  };

  const summaryStats = useMemo(() => {
    const totalAmount = filtered.reduce((acc, r) => acc + (r.amount || 0), 0);
    const withProgress = filtered.filter((r) => r.progress !== undefined);
    const avgProgress = withProgress.length
      ? Math.round(withProgress.reduce((acc, r) => acc + (r.progress || 0), 0) / withProgress.length)
      : null;
    const completedCount = filtered.filter((r) =>
      ['已完成', '完成', '审批完成', '已渗透', '机会成交'].includes(r.status)
    ).length;
    return { totalAmount, avgProgress, completedCount };
  }, [filtered]);

  const progressMetric =
    summaryStats.avgProgress !== null
      ? summaryStats.avgProgress
      : filtered.length
      ? Math.round((summaryStats.completedCount / filtered.length) * 100)
      : 0;

  return (
    <PageShell>
      {/* 商业化指标概览带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="当前筛选单据"
          value={filtered.length}
          unit={`共 ${rows.length} 条记录`}
          icon={<FileText className="h-3.5 w-3.5" />}
          tone="brand"
          sparkline={[Math.max(1, rows.length - 2), Math.max(1, rows.length - 1), rows.length, Math.max(1, filtered.length)]}
        />
        <MetricTile
          label={summaryStats.totalAmount > 0 ? '涉及汇总金额' : '已完成 / 达标单据'}
          value={
            summaryStats.totalAmount > 0
              ? `¥${(summaryStats.totalAmount / 10000).toFixed(1)}`
              : summaryStats.completedCount
          }
          unit={summaryStats.totalAmount > 0 ? '万元' : '项已达标'}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          sparkline={[38, 49, 44, 62, 58, 76]}
          highlight
        />
        <MetricTile
          label={summaryStats.avgProgress !== null ? '平均推进进度' : '整体完成占比'}
          value={`${progressMetric}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={progressMetric}
        />
      </MetricBand>

      {/* 单行筛选与主行动控制带 */}
      <FilterToolbar className="space-y-2.5">
        {(cfg.topTabs || cfg.brandChips) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {cfg.topTabs && (
              <SegmentedTabs
                layoutId={`hub-top-${hub}`}
                value={topTab}
                onChange={setTopTab}
                options={cfg.topTabs.map((t) => ({ value: t, label: t }))}
              />
            )}
            {cfg.brandChips && (
              <SegmentedTabs
                layoutId={`hub-brand-${hub}`}
                value={brandChip}
                onChange={setBrandChip}
                options={['全部', '华为', '深信服', 'IPG', '文亭'].map((b) => ({ value: b, label: b }))}
              />
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <FilterPillGroup
            layoutId={`hub-stage-${hub}`}
            value={stageTab}
            onChange={setStageTab}
            options={cfg.stageTabs.map((st) => ({ value: st, label: st }))}
          />

          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索编号、项目或客户"
              widthClass="w-52"
            />
            <DensityToggle value={density} onChange={setDensity} />
            {cfg.brandChips && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_task') || WORKFLOW_TEMPLATES[0];
                    openStartWorkflow(tpl);
                  }}
                  className="oa-btn-ghost h-8 text-xs"
                >
                  分派工单
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/application/sales/projectClueManage')}
                  className="oa-btn-ghost h-8 text-xs"
                >
                  前往线索池
                </button>
              </>
            )}
            <button type="button" onClick={launchTemplate} className="oa-btn-brand h-8 px-3.5 text-xs">
              <Plus className="h-3.5 w-3.5" />
              {cfg.ctaLabel}
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 商业化浮卡数据表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[880px] text-[13px]">
            <thead>
              <tr>
                <SortableTh
                  label="项目与编号"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-5 pr-3"
                />
                <SortableTh
                  label="客户名称"
                  sortKey="customer"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">负责人</th>
                <SortableTh
                  label="金额"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-3"
                />
                <SortableTh
                  label="阶段与进展"
                  sortKey="progress"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">说明</th>
                <SortableTh
                  label="日期"
                  sortKey="date"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="暂无匹配单据"
                  onReset={
                    stageTab !== '全部' || keyword || brandChip !== '全部'
                      ? () => {
                          setStageTab('全部');
                          setBrandChip('全部');
                          setKeyword('');
                        }
                      : undefined
                  }
                />
              ) : (
                filtered.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => {
                      setActiveRowId(row.id);
                      setRemarkDraft(row.extra || '');
                    }}
                    className="oa-row group cursor-pointer"
                  >
                    <td className={`max-w-[290px] pl-5 pr-3 ${cellPy}`}>
                      <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {row.title}
                      </div>
                      <div className="mt-1">
                        <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      </div>
                    </td>
                    <td className={`max-w-[220px] px-3 ${cellPy} text-xs text-slate-600`}>
                      <div className="truncate" title={row.customer}>{row.customer}</div>
                    </td>
                    <td className={`whitespace-nowrap px-3 ${cellPy} text-xs font-medium text-slate-700`}>
                      <AvatarChip name={row.owner} showName />
                    </td>
                    <td className={`whitespace-nowrap px-3 ${cellPy} text-right text-xs`}>
                      <AmountCell value={row.amount} />
                    </td>
                    <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                      <div className="flex items-center gap-2.5">
                        <StatusBadge value={row.status} />
                        {row.progress !== undefined && <ProgressBar value={row.progress} widthClass="w-14" />}
                      </div>
                    </td>
                    <td className={`px-3 ${cellPy} text-xs text-slate-600`}>{row.extra || '-'}</td>
                    <td className={`whitespace-nowrap px-3 ${cellPy} text-xs tabular-nums text-slate-400`}>
                      {row.date}
                    </td>
                    <td
                      className={`whitespace-nowrap pl-3 pr-5 ${cellPy} text-right`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => pushToast(`已提醒 ${row.owner} 跟进 ${row.code}`, 'info')}
                          className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 opacity-0 transition hover:bg-[#EDF2F7] hover:text-slate-900 group-hover:opacity-100"
                        >
                          催办
                        </button>
                        <ActionPill
                          onClick={() => {
                            setActiveRowId(row.id);
                            setRemarkDraft(row.extra || '');
                          }}
                        >
                          详情
                        </ActionPill>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={rows.length}
          filteredTotal={filtered.length}
          summaryMetrics={
            summaryStats.totalAmount > 0
              ? [
                  {
                    label: '汇总金额',
                    value: `¥${summaryStats.totalAmount.toLocaleString('zh-CN')}`,
                    tone: 'brand',
                  },
                  {
                    label: '平均进度',
                    value: `${progressMetric}%`,
                    tone: 'emerald',
                  },
                ]
              : [
                  {
                    label: '达标率',
                    value: `${progressMetric}%`,
                    tone: 'emerald',
                  },
                ]
          }
        />
      </DataTableCard>

      {/* 真实专属单据流转抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRowId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        widthClass="max-w-xl"
        footer={
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveRowId(null);
                  launchTemplate();
                }}
                className="oa-btn-ghost text-xs"
              >
                发起关联流程
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRows((prev) =>
                      prev.map((r) => (r.id === activeRow.id ? { ...r, extra: remarkDraft } : r))
                    );
                    pushToast('说明已保存', 'success');
                  }}
                  className="oa-btn-ghost text-xs"
                >
                  保存说明
                </button>
                {linearStages.indexOf(activeRow.status) >= 0 &&
                  linearStages.indexOf(activeRow.status) < linearStages.length - 1 && (
                    <button
                      type="button"
                      onClick={() => advanceStage(activeRow)}
                      className="oa-btn-brand text-xs"
                    >
                      <span>推进至「{linearStages[linearStages.indexOf(activeRow.status) + 1]}」</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
              </div>
            </div>
          ) : null
        }
      >
        {activeRow && (
          <div className="space-y-5 text-xs">
            {/* 阶段进度条 */}
            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <span className="font-medium text-slate-500">流转阶段</span>
                {activeRow.progress !== undefined && (
                  <span className="font-semibold tabular-nums text-[#2356D8]">{activeRow.progress}%</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {linearStages.map((stage, i) => {
                  const curIdx = linearStages.indexOf(activeRow.status);
                  const done = curIdx > i;
                  const active = curIdx === i;
                  return (
                    <div
                      key={stage}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                        done
                          ? 'border-emerald-200 bg-emerald-50 text-[#0F8A5F]'
                          : active
                          ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-400'
                      }`}
                    >
                      {done && <Check className="h-3 w-3" />}
                      <span>{stage}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-y border-[#EDF2F7] py-4">
              <div>
                <div className="text-slate-400">单据编号</div>
                <div className="mt-1 font-mono font-medium text-slate-900">{activeRow.code}</div>
              </div>
              <div>
                <div className="text-slate-400">负责人</div>
                <div className="mt-1 font-medium text-slate-900">{activeRow.owner}</div>
              </div>
              <div>
                <div className="text-slate-400">含税金额</div>
                <div className="mt-1 font-semibold tabular-nums text-[#2356D8]">
                  {activeRow.amount ? `¥${activeRow.amount.toLocaleString('zh-CN')}` : '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">日期</div>
                <div className="mt-1 tabular-nums text-slate-700">{activeRow.date}</div>
              </div>
            </div>

            {hub === 'projectDelivery' && (
              <div className="rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-3.5">
                <div className="mb-2 font-semibold text-slate-800">阶段验收文档核对清单（终验齐备方可结项）</div>
                <div className="grid grid-cols-2 gap-2">
                  {['项目开工确认单', '设备到货签收单', '安装调试测试报告', '客户终验签字盖章件'].map((doc, idx) => (
                    <label key={doc} className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-slate-700">
                      <input type="checkbox" defaultChecked={idx < 3 || (activeRow.progress || 0) >= 95} />
                      <span>{doc}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {hub === 'renewProject' && (
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
                <div className="mb-2 font-semibold text-amber-900">续费赢单防虚报核定项</div>
                <div className="space-y-1.5 text-[11.5px] text-amber-900/90">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" defaultChecked />
                    <span>已覆盖原在保核心设备整单续约（非部分零星配件下单）</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" defaultChecked={activeRow.status === '必签'} />
                    <span>客户年度维保预算与采购框架已确认</span>
                  </label>
                </div>
              </div>
            )}

            {hub === 'salesContracts' && (
              <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/60 p-3.5">
                <div>
                  <div className="text-[11px] text-slate-500">已核销回款</div>
                  <div className="mt-0.5 font-bold tabular-nums text-[#0F8A5F]">
                    ¥{Math.round(((activeRow.amount || 0) * (activeRow.progress || 0)) / 100).toLocaleString('zh-CN')}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">待收余额</div>
                  <div className="mt-0.5 font-bold tabular-nums text-[#DC2626]">
                    ¥{Math.round(((activeRow.amount || 0) * (100 - (activeRow.progress || 0))) / 100).toLocaleString('zh-CN')}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">账期预警</div>
                  <div className="mt-0.5 font-semibold text-[#1D46B8]">{activeRow.extra || '正常履约'}</div>
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">进展说明</label>
              <textarea
                rows={3}
                value={remarkDraft}
                onChange={(e) => setRemarkDraft(e.target.value)}
                className="oa-input"
                placeholder="记录最新跟进情况..."
              />
            </div>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
