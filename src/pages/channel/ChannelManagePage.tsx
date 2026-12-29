import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { InputNumber, Select } from 'antd';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CreditCard,
  Download,
  Layers,
  Loader2,
  PanelLeftOpen,
  Plus,
  Settings2,
  SlidersHorizontal,
  Target,
  TrendingUp,
  Upload,
  UserPlus,
  Waves,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { maskPhone } from '@/components/common/PermissionGuard';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VENDOR_REGISTRY, VendorLogo } from '@/components/common/VendorLogo';
import { Channel360Drawer } from '@/components/channel/Channel360Drawer';
import {
  ChannelBatchActionModal,
  ChannelCsvImportModal,
  ChannelDictConfigModal,
  ChannelTargetEditDrawer,
  type ChannelBatchModalKind,
} from '@/components/channel/ChannelBatchAndDictModals';
import {
  ChannelFacetTreeSidebar,
  EMPTY_FACET_SELECTION,
  type ChannelFacetSelection,
} from '@/components/channel/ChannelFacetTreeSidebar';
import {
  ChannelOpsDashboardHeader,
  type OpsColumnGroups,
} from '@/components/channel/ChannelOpsDashboardHeader';
import {
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import {
  assetChannelApi,
  canonicalBrandName,
  getChannelCreditProfile,
  type AdaptedChannelPartnerRecord,
  type ChannelCustomDictBundle,
  type ChannelOperationsBoardResult,
  type ChannelTreeFacetsResult,
} from '@/services/api/assetChannel.api';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { ChannelPartnerRecord } from '@/types/oa';
import { exportSafeCsv } from '@/utils/exportCsv';

interface ChannelManagePageProps {
  mode?: 'archive' | 'operation';
}

const CHANNEL_BRAND_OPTIONS = Object.keys(VENDOR_REGISTRY);

const EMPTY_DICTS: ChannelCustomDictBundle = {
  coopStages: [],
  coopLevels: [],
  opsTiers: [],
};

function fmtSafePhone(phone: string | undefined, canUnmask: boolean): string {
  const raw = (phone || '').trim();
  if (!raw) return '-';
  return canUnmask ? raw : maskPhone(raw, false);
}

export const ChannelManagePage: React.FC<ChannelManagePageProps> = ({ mode = 'archive' }) => {
  const navigate = useNavigate();
  const { user, hasPermission, pushToast } = useOAStore();
  const { staff: activeEmployees } = useStaffDirectory(true);

  const canManage = hasPermission('channel:manage');
  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canExport = hasPermission('data:export');
  const currentUserName = user?.name || '向望俊';

  const [activeMode, setActiveMode] = useState<'archive' | 'operation'>(mode);
  const [treeCollapsed, setTreeCollapsed] = useState(() => window.innerWidth < 1536);
  const [mobileFacetOpen, setMobileFacetOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [facetSel, setFacetSel] = useState<ChannelFacetSelection>(EMPTY_FACET_SELECTION);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKw = useDebouncedValue(keyword, 180);

  // 运营模式状态
  const [opsYear, setOpsYear] = useState(2026);
  const [opsPeriod, setOpsPeriod] = useState<'YEAR' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('YEAR');
  const [opsMonth, setOpsMonth] = useState<number | null>(null);
  const [opsPool, setOpsPool] = useState<'基本盘' | '高价值'>('基本盘');
  const [opsTierGroup, setOpsTierGroup] = useState('全部');
  const [columnGroups, setColumnGroups] = useState<OpsColumnGroups>({
    basic: true,
    targets: true,
    workPlan: true,
  });

  // 数据状态
  const [channels, setChannels] = useState<AdaptedChannelPartnerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [boardFailed, setBoardFailed] = useState(false);
  const [facets, setFacets] = useState<ChannelTreeFacetsResult | null>(null);
  const [opsBoard, setOpsBoard] = useState<ChannelOperationsBoardResult | null>(null);
  const [dicts, setDicts] = useState<ChannelCustomDictBundle>(EMPTY_DICTS);
  const [reloadSeq, setReloadSeq] = useState(0);

  // 交互状态
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detailPartnerId, setDetailPartnerId] = useState<string | null>(null);
  const [dictModalOpen, setDictModalOpen] = useState(false);
  const [batchModalKind, setBatchModalKind] = useState<ChannelBatchModalKind>(null);
  const [targetEditPartner, setTargetEditPartner] = useState<AdaptedChannelPartnerRecord | null>(null);

  // 新增渠道表单状态
  const [createOpen, setCreateOpen] = useState(false);
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftStage, setDraftStage] = useState('合作孵化');
  const [draftLevel, setDraftLevel] = useState('众安-金牌');
  const [draftTierGroup, setDraftTierGroup] = useState('待转化渠道');
  const [draftRegion, setDraftRegion] = useState<ChannelPartnerRecord['region']>('华南大区');
  const [draftOwner, setDraftOwner] = useState(currentUserName);
  const [draftSpec, setDraftSpec] = useState('吴思琪');
  const [draftCredit, setDraftCredit] = useState<ChannelPartnerRecord['creditLevel']>('AA');
  const [draftBrands, setDraftBrands] = useState<string[]>(['深信服', '华为']);
  const [draftTarget, setDraftTarget] = useState('600');
  const [draftContact, setDraftContact] = useState('');
  const [draftPhone, setDraftPhone] = useState('');

  useEffect(() => {
    setActiveMode(mode);
    setSelectedIds([]);
  }, [mode]);

  const staffNames = useMemo(() => {
    const names = activeEmployees.map((e) => e.name).filter(Boolean);
    return Array.from(new Set([currentUserName, '向望俊', '陈志远', '王海洋', '刘思远', '林小燕', '吴思琪', '孙晓梅', '张敏', ...names]));
  }, [activeEmployees, currentUserName]);

  const refreshAll = useCallback(() => setReloadSeq((n) => n + 1), []);

  const switchModeAndRoute = useCallback(
    (next: 'archive' | 'operation') => {
      setActiveMode(next);
      setSelectedIds([]);
      const targetPath =
        next === 'operation'
          ? '/application/operation/channelOperation'
          : '/application/basics/channelManage';
      navigate(targetPath);
    },
    [navigate]
  );

  // 拉取自定义字典与左侧树统计
  useEffect(() => {
    const ctrl = new AbortController();
    void Promise.all([
      assetChannelApi.getChannelCustomDicts(ctrl.signal),
      assetChannelApi.getChannelTreeFacets(currentUserName, ctrl.signal),
    ])
      .then(([d, f]) => {
        if (ctrl.signal.aborted) return;
        setDicts(d);
        setFacets(f);
        if (d.coopStages.length) {
          setDraftStage((cur) =>
            d.coopStages.some((x) => x.name === cur)
              ? cur
              : d.coopStages.find((x) => x.name !== '公海渠道')?.name || d.coopStages[0].name
          );
        }
        if (d.coopLevels.length) {
          setDraftLevel((cur) => (d.coopLevels.some((x) => x.name === cur) ? cur : d.coopLevels[0].name));
        }
        if (d.opsTiers.length) {
          setDraftTierGroup((cur) =>
            d.opsTiers.some((x) => x.name === cur)
              ? cur
              : d.opsTiers.find((x) => x.name !== '公海渠道')?.name || d.opsTiers[0].name
          );
          setOpsTierGroup((cur) => (cur === '全部' || d.opsTiers.some((x) => x.name === cur) ? cur : '全部'));
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          pushToast(err instanceof Error ? err.message : '加载渠道分类数据失败', 'error');
        }
      });
    return () => ctrl.abort();
  }, [currentUserName, reloadSeq, pushToast]);

  // 拉取渠道运营 5 联看板
  useEffect(() => {
    if (activeMode !== 'operation') return;
    const ctrl = new AbortController();
    setBoardFailed(false);
    void assetChannelApi
      .getChannelOperationsBoard(
        { year: opsYear, period: opsPeriod, month: opsMonth, pool: opsPool },
        ctrl.signal
      )
      .then((b) => {
        if (ctrl.signal.aborted) return;
        setBoardFailed(b.source === 'fallback');
        setOpsBoard(b);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          setBoardFailed(true);
          pushToast(err instanceof Error ? err.message : '加载渠道运营看板失败', 'error');
        }
      });
    return () => ctrl.abort();
  }, [activeMode, opsYear, opsPeriod, opsMonth, opsPool, reloadSeq, pushToast]);

  // 筛选条件切换时清空勾选，避免跨视图误操作
  useEffect(() => {
    setSelectedIds([]);
  }, [activeMode, facetSel, onlyOverdue, opsTierGroup, opsPool, opsYear, opsPeriod, opsMonth, keyword]);

  // 拉取渠道列表
  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setListFailed(false);
    void assetChannelApi
      .listChannels(
        activeMode === 'archive'
          ? {
              mode: 'archive',
              viewScope: facetSel.viewScope,
              currentUserName,
              coopStage: facetSel.coopStage,
              level: facetSel.level,
              region: facetSel.region,
              ownerName: facetSel.ownerName,
              specialistName: facetSel.specialistName,
              overdueOnly: onlyOverdue,
              keyword: debouncedKw,
            }
          : {
              mode: 'operation',
              tierGroup: opsTierGroup,
              opsPool,
              keyword: debouncedKw,
            },
        undefined,
        ctrl.signal
      )
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setListFailed(res.source === 'fallback');
        setChannels(res.items);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          setListFailed(true);
          setChannels([]);
          pushToast(err instanceof Error ? err.message : '加载渠道列表失败', 'error');
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [activeMode, facetSel, currentUserName, onlyOverdue, opsTierGroup, opsPool, debouncedKw, reloadSeq, pushToast]);

  const selectedChannels = useMemo(
    () => channels.filter((c) => selectedIds.includes(c.id)),
    [channels, selectedIds]
  );

  const archiveMetrics = useMemo(() => {
    const totalCredit = channels.reduce((s, c) => s + getChannelCreditProfile(c).creditLimitWan, 0);
    const overdueCount = channels.filter((c) => !c.isPublicSea && c.overdueFollowDays > 14).length;
    const highValueCount = channels.filter((c) => c.tierGroup === '高价值渠道' || c.tier === '金牌总代').length;
    return {
      totalCredit: Math.round(totalCredit),
      overdueCount,
      highValueCount,
    };
  }, [channels]);

  const toggleAll = () => {
    const ids = channels.map((c) => c.id);
    const allChecked = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
    setSelectedIds(allChecked ? [] : ids);
  };

  const toggleColumnGroup = (key: keyof OpsColumnGroups) => {
    setColumnGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.basic && !next.targets && !next.workPlan) return prev;
      return next;
    });
  };

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前账号暂无导出权限', 'warning');
      return;
    }
    if (channels.length === 0) {
      pushToast('当前无可导出数据', 'warning');
      return;
    }
    exportSafeCsv(
      activeMode === 'operation' ? '渠道运营管理' : '渠道伙伴档案',
      [
        '编码',
        '渠道名称',
        '合作阶段',
        '合作等级',
        '运营分层',
        '大区',
        '业务接口人',
        '服务专员',
        '年度目标(万)',
        '实际签约(万)',
        '未访天数',
        '联系人',
        '联系电话',
      ],
      channels.map((c) => [
        c.code,
        c.name,
        c.coopStage || '-',
        c.level || c.tier,
        c.tierGroup || '-',
        c.region,
        c.owner,
        c.serviceSpecialistName || '-',
        c.annualTarget,
        c.actualAmount,
        c.overdueFollowDays,
        c.contactName,
        fmtSafePhone(c.contactPhone, canUnmaskPhone),
      ])
    );
    pushToast(`已导出 ${channels.length} 家渠道数据`, 'success');
  };

  const resetCreateDraft = () => {
    setDraftName('');
    setDraftContact('');
    setDraftPhone('');
    setDraftTarget('300');
    setDraftBrands(['深信服', '华为']);
  };

  const closeCreateModal = () => {
    if (submittingCreate) return;
    setCreateOpen(false);
    resetCreateDraft();
  };

  const handleCreateChannel = async () => {
    if (!draftName.trim() || submittingCreate) return;
    setSubmittingCreate(true);
    try {
      await assetChannelApi.createChannel({
        name: draftName.trim(),
        coopStage: draftStage,
        level: draftLevel,
        tierGroup: draftTierGroup,
        region: draftRegion,
        owner: draftOwner,
        serviceSpecialistName: draftSpec,
        creditLevel: draftCredit,
        brands: draftBrands.length ? draftBrands : ['深信服', '华为'],
        annualTarget: Math.max(0, Number(draftTarget) || 0),
        contactName: draftContact.trim() || '待补充',
        contactPhone: draftPhone.trim(),
      });
      resetCreateDraft();
      setCreateOpen(false);
      pushToast('渠道伙伴建档完成', 'success');
      refreshAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '渠道建档失败', 'error');
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleDrawerSeaAction = (partnerId: string, isPublicSea: boolean) => {
    setSelectedIds([partnerId]);
    setBatchModalKind(isPublicSea ? 'claim_sea' : 'to_sea');
  };

  const selectionPending = loading || keyword !== debouncedKw;
  const allSelected = channels.length > 0 && selectedChannels.length === channels.length;
  const selectAll = (
    <input
      type="checkbox"
      aria-label="全选当前渠道"
      disabled={selectionPending || !channels.length}
      checked={allSelected}
      ref={(el) => { if (el) el.indeterminate = selectedChannels.length > 0 && !allSelected; }}
      onChange={toggleAll}
      className="h-4 w-4 cursor-pointer rounded border-[#CBD5E1] disabled:cursor-not-allowed"
    />
  );

  const hasSeaSelected = selectedChannels.length > 0 && selectedChannels.every((c) => c.isPublicSea);

  const visibleColCount = useMemo(() => {
    let cnt = 2 + (canManage ? 1 : 0);
    if (activeMode === 'archive' || columnGroups.basic) cnt += 3;
    if (activeMode === 'archive') cnt += 4;
    if (activeMode === 'operation' && columnGroups.targets) cnt += 3;
    if (activeMode === 'operation' && columnGroups.workPlan) cnt += 2;
    return cnt;
  }, [activeMode, canManage, columnGroups]);

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {listFailed && channels.length > 0 && (
        <div role="alert" className="flex items-center justify-center gap-2 bg-amber-50 p-2 text-xs text-amber-900">
          渠道列表未能更新
          <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={refreshAll}>重新加载</button>
        </div>
      )}
      {activeMode === 'operation' && boardFailed && (
        <div role="alert" className="flex items-center justify-center gap-2 bg-amber-50 p-2 text-xs text-amber-900">
          渠道经营数据更新失败
          <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={refreshAll}>重新加载</button>
        </div>
      )}
      {activeMode === 'operation' ? (
        <ChannelOpsDashboardHeader
          board={opsBoard}
          year={opsYear}
          onYearChange={setOpsYear}
          period={opsPeriod}
          onPeriodChange={setOpsPeriod}
          month={opsMonth}
          onMonthChange={setOpsMonth}
          pool={opsPool}
          onPoolChange={setOpsPool}
          activeTierGroup={opsTierGroup}
          onTierGroupChange={(tg) => {
            setOpsTierGroup(tg);
            setSelectedIds([]);
          }}
          columnGroups={columnGroups}
          onToggleColumnGroup={toggleColumnGroup}
          keyword={keyword}
          onKeywordChange={setKeyword}
          selectedCount={selectionPending ? 0 : selectedChannels.length}
          hasSeaSelected={hasSeaSelected}
          canManage={canManage}
          canExport={canExport}
          onBatchUpdate={() => setBatchModalKind('batch_update')}
          onBatchAssign={() => setBatchModalKind('assign')}
          onBatchHandover={() => setBatchModalKind('handover')}
          onBatchSea={() => setBatchModalKind(hasSeaSelected ? 'claim_sea' : 'to_sea')}
          onOpenDictConfig={() => setDictModalOpen(true)}
          onExport={handleExport}
          onCreate={() => setCreateOpen(true)}
          onSwitchMode={switchModeAndRoute}
        />
      ) : (
        <>
          {/* 渠道档案单行工具条（零顶部大标题横幅） */}
          <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-haspopup="dialog" aria-expanded={mobileFacetOpen}
                onClick={() => setMobileFacetOpen(true)}
                className="oa-btn-ghost h-8 px-2.5 text-xs lg:hidden"
              >
                <PanelLeftOpen className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>分类树</span>
              </button>
              <SegmentedTabs
                layoutId="channel-mode-view-switch"
                value={activeMode}
                onChange={(v) => switchModeAndRoute(v as 'archive' | 'operation')}
                options={[
                  { value: 'archive', label: '渠道档案', icon: <Building2 className="h-3.5 w-3.5" /> },
                  { value: 'operation', label: '渠道经营', icon: <TrendingUp className="h-3.5 w-3.5" /> },
                ]}
              />
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="搜渠道 / 编码 / 阶段 / 接口人"
                widthClass="w-full sm:w-60" className="max-sm:flex-1 max-sm:basis-36"
              />
              <button
                type="button"
                aria-pressed={onlyOverdue}
                onClick={() => setOnlyOverdue((v) => !v)}
                className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[11.5px] font-semibold tabular-nums transition ${
                  onlyOverdue
                    ? 'border-[#DC2626] bg-[#DC2626] text-white'
                    : 'border-rose-200 bg-rose-50/75 text-[#BE123C] hover:bg-rose-100/75'
                }`}
              >
                <AlertTriangle className="h-3 w-3" />
                <span>超14天未访 ({archiveMetrics.overdueCount})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!selectionPending && selectedChannels.length > 0 && canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => setBatchModalKind('batch_update')}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#2356D8]" />
                    改阶段/等级 ({selectedChannels.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchModalKind('assign')}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#2356D8]" />
                    分派
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchModalKind('handover')}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5 text-[#0E7490]" />
                    交接
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchModalKind(hasSeaSelected ? 'claim_sea' : 'to_sea')}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <Waves className="h-3.5 w-3.5 text-[#D97706]" />
                    {hasSeaSelected ? '公海认领' : '转公海'}
                  </button>
                </>
              )}
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => setDictModalOpen(true)}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    分类配置
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    导入
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={!canExport}
                title={!canExport ? '当前账号暂无导出权限' : '导出当前渠道台账 CSV'}
                onClick={handleExport}
                className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                导出
              </button>
              {canManage && (
                <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  新增渠道
                </button>
              )}
            </div>
          </FilterToolbar>

          {/* 4 联轻量指标带 */}
          <MetricBand cols={4} className="!px-3 sm:!px-4 lg:!px-6">
            <MetricTile
              label="当前视图渠道"
              value={channels.length}
              unit="家"
              subLabel={`总库 ${facets?.total ?? channels.length} 家`}
              tone="brand"
              icon={<Building2 className="h-3.5 w-3.5" />}
              onClick={() => {
                setFacetSel(EMPTY_FACET_SELECTION);
                setOnlyOverdue(false);
                setKeyword('');
              }}
            />
            <MetricTile
              label="渠道总授信额度"
              value={`¥${archiveMetrics.totalCredit.toLocaleString('zh-CN')}`}
              unit="万"
              subLabel={`含 ${channels.length} 家授信`}
              tone="brand"
              icon={<CreditCard className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="高价值 / 核心渠道"
              value={archiveMetrics.highValueCount}
              unit="家"
              subLabel={`公海池 ${facets?.publicSea ?? 0} 家`}
              tone="emerald"
              icon={<Layers className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="超14天未访预警"
              value={archiveMetrics.overdueCount}
              unit="家"
              subLabel={onlyOverdue ? '已筛预警项' : '需优先跟进'}
              tone="rose"
              highlight={archiveMetrics.overdueCount > 0}
              active={onlyOverdue}
              icon={<AlertTriangle className="h-3.5 w-3.5" />}
              onClick={() => setOnlyOverdue((v) => !v)}
            />
          </MetricBand>
        </>
      )}

      {/* 主数据区域：档案模式带左侧多维计数树，经营模式按列组显隐展示 */}
      <div className="flex items-start gap-3 px-3 pb-6 sm:px-4 lg:px-6">
        {activeMode === 'archive' && (
          <ChannelFacetTreeSidebar
            facets={facets}
            selection={facetSel}
            onChange={(next) => {
              setFacetSel(next);
              setSelectedIds([]);
            }}
            onOpenDictConfig={() => setDictModalOpen(true)}
            collapsed={treeCollapsed}
            onToggleCollapse={() => setTreeCollapsed((v) => !v)}
            canManage={canManage}
          />
        )}

        <DataTableCard className="!mx-0 !my-0 min-w-0 flex-1">
          {canManage && channels.length > 0 && !loading && (
            <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-3 py-1 text-xs text-slate-600 md:hidden">
              <label className="flex min-h-9 items-center gap-2">{selectAll} 全选</label>
              <span role="status">{selectedChannels.length ? `已选 ${selectedChannels.length} 家` : `共 ${channels.length} 家`}</span>
            </div>
          )}
          <div className="overflow-x-auto" aria-busy={selectionPending}>
            <table aria-label={activeMode === 'archive' ? '渠道档案' : '渠道经营'} className="block w-full border-collapse text-left text-xs md:table md:min-w-[1060px]">
              <thead className="hidden md:table-header-group">
                <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11px] font-semibold text-slate-500">
                  {canManage && (
                    <th className="w-9 px-3 py-2.5">
                      {selectAll}
                    </th>
                  )}
                  <th className="sticky left-0 z-10 min-w-[206px] bg-[#FAFBFD] px-3 py-2.5">渠道伙伴</th>
                  {(activeMode === 'archive' || columnGroups.basic) && (
                    <>
                      <th className="min-w-[92px] whitespace-nowrap px-2.5 py-2.5">阶段 / 等级</th>
                      <th className="min-w-[106px] px-2.5 py-2.5">授权原厂</th>
                      <th className="min-w-[112px] whitespace-nowrap px-2.5 py-2.5">业务接口人 / 专员</th>
                    </>
                  )}
                  {activeMode === 'archive' && (
                    <>
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-center">客户 / 商机 / 合同</th>
                      <th className="px-2.5 py-2.5 text-right">年度签约 / 目标</th>
                      <th className="px-2.5 py-2.5 text-center">未访</th>
                      <th className="px-2.5 py-2.5">状态</th>
                    </>
                  )}
                  {activeMode === 'operation' && columnGroups.targets && (
                    <>
                      <th className="px-2.5 py-2.5 text-right">{opsYear} 业绩目标 / 季度拆解</th>
                      <th className="px-2.5 py-2.5 text-right">商机目标 / 储备</th>
                      <th className="px-2.5 py-2.5 text-right">同比</th>
                    </>
                  )}
                  {activeMode === 'operation' && columnGroups.workPlan && (
                    <>
                      <th className="px-2.5 py-2.5">发展目标</th>
                      <th className="px-2.5 py-2.5">工作计划</th>
                    </>
                  )}
                  <th className="sticky right-0 z-10 bg-[#FAFBFD] px-3 py-2.5 text-right shadow-[inset_1px_0_0_#E2E8F0]">操作</th>
                </tr>
              </thead>
              <tbody className="max-md:block divide-y divide-[#EDF2F7]">
                {loading ? (
                  <TableSkeletonRows cols={visibleColCount} rows={6} />
                ) : listFailed && !channels.length ? (
                  <TableEmptyState colSpan={visibleColCount} title="渠道列表加载失败" onReset={refreshAll} resetLabel="重新加载" />
                ) : channels.length === 0 ? (
                  <TableEmptyState
                    colSpan={visibleColCount}
                    title="暂无匹配的渠道伙伴"
                    resetLabel="重置筛选"
                    onReset={() => {
                      setFacetSel(EMPTY_FACET_SELECTION);
                      setOpsTierGroup('全部');
                      setOnlyOverdue(false);
                      setKeyword('');
                    }}
                  />
                ) : (
                  channels.map((ch) => {
                    const checked = selectedIds.includes(ch.id);
                    const pct = ch.annualTarget > 0 ? Math.round((ch.actualAmount / ch.annualTarget) * 100) : 0;
                    const yoy = ch.yoyGrowthPct ?? 0;
                    return (
                      <tr
                        key={ch.id}
                        onClick={() => setDetailPartnerId(ch.id)}
                        className={`group cursor-pointer transition-colors hover:bg-[#F7F9FC] focus-within:bg-[#F5F8FF] max-md:relative max-md:grid max-md:grid-cols-2 max-md:gap-x-2 max-md:gap-y-3 max-md:p-3 max-md:[&>td]:min-w-0 max-md:[&>td]:!p-0 ${
                          checked ? 'bg-[#EEF3FF]/50' : ''
                        }`}
                      >
                        {canManage && (
                          <td className="px-3 py-2.5 max-md:absolute max-md:right-3 max-md:top-3 max-md:z-10" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`选择${ch.name}`}
                              disabled={selectionPending}
                              checked={checked}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked ? [...prev, ch.id] : prev.filter((id) => id !== ch.id)
                                )
                              }
                              className="h-4 w-4 cursor-pointer rounded border-[#CBD5E1]"
                            />
                          </td>
                        )}
                        <td className={`px-3 py-2.5 max-md:col-span-2 md:sticky md:left-0 md:z-[1] md:max-w-[230px] md:shadow-[1px_0_0_#E2E8F0] ${checked ? 'md:bg-[#EEF3FF]' : 'md:bg-white md:group-hover:bg-[#F7F9FC]'}`}>
                          <button type="button" aria-haspopup="dialog" className="w-full break-words rounded text-left text-[13px] font-semibold text-slate-900 hover:text-[#2356D8] max-md:pr-7">
                            {ch.name}
                          </button>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <CodeChip value={ch.code} />
                            <span>{ch.region}</span>
                            {ch.tierGroup && (
                              <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] text-slate-600">
                                {ch.tierGroup}
                              </span>
                            )}
                          </div>
                        </td>
                        {(activeMode === 'archive' || columnGroups.basic) && (
                          <>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left px-2.5 py-2.5">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">阶段与等级</span>
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="whitespace-nowrap rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#2356D8]">
                                  {ch.coopStage || '合作运营'}
                                </span>
                                <span className="whitespace-nowrap rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                                  {ch.level || ch.tier}
                                </span>
                              </div>
                            </td>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left px-2.5 py-2.5">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">授权原厂</span>
                              <div className="flex flex-wrap items-center gap-1">
                                {(ch.brands || []).slice(0, 3).map((b) => (
                                  <VendorLogo
                                    key={b}
                                    brand={canonicalBrandName(b)}
                                    size="xs"
                                    variant="pill"
                                    className="!px-1.5 !py-0.5 !text-[10px]"
                                  />
                                ))}
                                {(ch.brands || []).length > 3 && (
                                  <span
                                    title={(ch.brands || []).slice(3).join('、')}
                                    className="rounded-full bg-[#F3F6FA] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-500"
                                  >
                                    +{(ch.brands || []).length - 3}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left px-2.5 py-2.5">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">业务接口人</span>
                              <AvatarChip name={ch.owner} showName size="sm" />
                              <div className="mt-0.5 text-[10.5px] text-slate-400">
                                专员：{ch.serviceSpecialistName || '-'}
                              </div>
                            </td>
                          </>
                        )}
                        {activeMode === 'archive' && (
                          <>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5 text-center tabular-nums text-slate-700">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">客户 / 商机 / 合同</span>
                              <span className="font-semibold text-slate-900">{ch.customerCount ?? ch.activeCustomers}</span>
                              <span className="mx-1 text-slate-300">/</span>
                              <span>{ch.oppCount ?? 0}</span>
                              <span className="mx-1 text-slate-300">/</span>
                              <span className="text-[#2356D8]">{ch.contractCount}</span>
                            </td>
                            <td className="max-md:col-span-2 max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">年度签约</span>
                              <div className="font-bold text-[#2356D8]">
                                ¥{ch.actualAmount.toLocaleString('zh-CN')}万
                              </div>
                              <div className="text-[10.5px] text-slate-400">
                                目标 {ch.annualTarget > 0 ? `¥${ch.annualTarget.toLocaleString('zh-CN')}万 (${pct}%)` : '未定标'}
                              </div>
                            </td>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5 text-center tabular-nums">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">未访</span>
                              <span
                                className={`font-semibold ${
                                  ch.overdueFollowDays >= 30
                                    ? 'text-[#DC2626]'
                                    : ch.overdueFollowDays > 14
                                    ? 'text-[#D97706]'
                                    : 'text-[#0F8A5F]'
                                }`}
                              >
                                {ch.overdueFollowDays} 天
                              </span>
                            </td>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">状态</span>
                              <StatusBadge value={ch.isPublicSea ? '待认领' : ch.status === '合作中' ? '生效中' : ch.status} />
                            </td>
                          </>
                        )}
                        {activeMode === 'operation' && columnGroups.targets && (
                          <>
                            <td className="max-md:col-span-2 max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">年度签约 / 目标</span>
                              <div className="font-bold text-[#2356D8]">
                                ¥{ch.actualAmount.toLocaleString('zh-CN')} / {ch.annualTarget.toLocaleString('zh-CN')}万
                              </div>
                              <div className="mt-1 flex items-center md:justify-end gap-1.5">
                                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#EDF2F7]">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      pct >= 100 ? 'bg-[#0F8A5F]' : pct >= 80 ? 'bg-[#2356D8]' : 'bg-[#D97706]'
                                    }`}
                                    style={{ width: `${Math.min(100, pct)}%` }}
                                  />
                                </div>
                                <span className="text-[10.5px] font-semibold text-slate-700">{pct}%</span>
                              </div>
                              {ch.qTargets && (
                                <div className="mt-1 md:whitespace-nowrap text-[11px] text-slate-500">
                                  Q1 {ch.qTargets.Q1} · Q2 {ch.qTargets.Q2} · Q3 {ch.qTargets.Q3} · Q4 {ch.qTargets.Q4}
                                </div>
                              )}
                            </td>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-slate-700">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">商机储备 / 目标</span>
                              ¥{(ch.oppActual ?? 0).toLocaleString('zh-CN')} / {(ch.oppTarget ?? 0).toLocaleString('zh-CN')}万
                            </td>
                            <td className="max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">同比</span>
                              <span className={`font-semibold ${yoy >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}`}>
                                {yoy >= 0 ? '+' : ''}
                                {yoy}%
                              </span>
                            </td>
                          </>
                        )}
                        {activeMode === 'operation' && columnGroups.workPlan && (
                          <>
                            <td className="max-md:col-span-2 max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left max-w-[180px] truncate px-2.5 py-2.5 text-slate-600" title={ch.devGoalNote}>
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">发展目标</span>
                              {ch.devGoalNote || '-'}
                            </td>
                            <td className="max-md:col-span-2 max-md:!max-w-none max-md:!whitespace-normal max-md:!text-left max-w-[180px] truncate px-2.5 py-2.5 text-slate-600" title={ch.workPlanNote}>
                              <span className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">工作计划</span>
                              {ch.workPlanNote || '-'}
                            </td>
                          </>
                        )}
                        <td className={`max-md:col-span-2 max-md:border-t max-md:border-[#EDF2F7] whitespace-nowrap px-3 py-2.5 text-right md:sticky md:right-0 md:z-[1] md:shadow-[inset_1px_0_0_#E2E8F0] ${checked ? 'md:bg-[#EEF3FF]' : 'md:bg-white md:group-hover:bg-[#F7F9FC]'}`} onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-2 max-md:mt-1 max-md:gap-4 max-md:[&>button]:min-h-9">
                            {activeMode === 'operation' && canManage && (
                              <button
                                type="button"
                                onClick={() => setTargetEditPartner(ch)}
                                className="inline-flex items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-[#2356D8] hover:underline"
                              >
                                <Target className="h-3 w-3" />
                                定目标
                              </button>
                            )}
                            {ch.isPublicSea && canManage && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedIds([ch.id]);
                                  setBatchModalKind('claim_sea');
                                }}
                                className="whitespace-nowrap text-[11.5px] font-semibold text-[#0F8A5F] hover:underline"
                              >
                                认领
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDetailPartnerId(ch.id)}
                              className="inline-flex min-h-8 items-center whitespace-nowrap rounded-lg px-2 text-xs font-medium text-[#2356D8] transition-colors hover:bg-[#EEF3FF] hover:text-[#1B44B0]"
                            >
                              360°详情
                            </button>
                          </div>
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
            selectedCount={selectedChannels.length}
            summaryMetrics={[
              {
                label: '签约总额',
                value: `¥${channels.reduce((s, c) => s + c.actualAmount, 0).toLocaleString('zh-CN')}万`,
                tone: 'brand',
              },
            ]}
          />
        </DataTableCard>
      </div>

      {/* 手机/平板端分类树抽屉 (<1024px) */}
      <Drawer
        open={mobileFacetOpen}
        onClose={() => setMobileFacetOpen(false)}
        title="渠道分类导航"
        widthClass="max-w-[300px]"
        allowFullscreen={false}
      >
        <ChannelFacetTreeSidebar
          facets={facets}
          selection={facetSel}
          onChange={(next) => {
            setFacetSel(next);
            setSelectedIds([]);
            setMobileFacetOpen(false);
          }}
          onOpenDictConfig={() => {
            setMobileFacetOpen(false);
            setDictModalOpen(true);
          }}
          collapsed={false}
          onToggleCollapse={() => setMobileFacetOpen(false)}
          canManage={canManage}
          inDrawer
        />
      </Drawer>

      {/* 渠道 360° 全景抽屉 */}
      <Channel360Drawer
        partnerId={detailPartnerId}
        reloadKey={reloadSeq}
        dicts={dicts}
        onClose={() => setDetailPartnerId(null)}
        onUpdated={refreshAll}
        onMoveToSea={handleDrawerSeaAction}
        canManage={canManage}
        canUnmaskPhone={canUnmaskPhone}
        operatorName={currentUserName}
        onToast={pushToast}
      />

      {/* 自定义分类字典配置弹窗 */}
      <ChannelDictConfigModal
        open={dictModalOpen}
        onClose={() => setDictModalOpen(false)}
        dicts={dicts}
        onUpdated={(next) => {
          setDicts(next);
          refreshAll();
        }}
        onToast={pushToast}
      />

      {/* 批量分派 / 交接 / 公海流转 / 批量修改阶段等级弹窗 */}
      <ChannelBatchActionModal
        kind={batchModalKind}
        onClose={() => setBatchModalKind(null)}
        selectedChannels={selectedChannels}
        dicts={dicts}
        staffNames={staffNames}
        onError={(msg) => pushToast(msg, 'error')}
        currentUserName={currentUserName}
        onDone={(msg) => {
          setSelectedIds([]);
          pushToast(msg, 'success');
          refreshAll();
        }}
      />

      {/* 批量导入 CSV 弹窗 */}
      <ChannelCsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        dicts={dicts}
        defaultOwner={currentUserName}
        onImported={(cnt) => {
          pushToast(`已导入 ${cnt} 家渠道档案`, 'success');
          refreshAll();
        }}
        onToast={pushToast}
      />

      {/* 目标与工作计划快捷编辑抽屉 */}
      <ChannelTargetEditDrawer
        partner={targetEditPartner}
        year={opsYear}
        onClose={() => setTargetEditPartner(null)}
        onSaved={() => {
          pushToast('渠道目标与工作计划已保存', 'success');
          refreshAll();
        }}
        onError={(msg) => pushToast(msg, 'error')}
      />

      {/* 新增渠道伙伴弹窗（完整支持自定义阶段、自定义等级与运营分层） */}
      <Modal
        open={createOpen}
        onClose={closeCreateModal}
        title="新增渠道伙伴"
        icon={<Building2 className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={submittingCreate} onClick={closeCreateModal} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={submittingCreate || !draftName.trim()}
              onClick={() => void handleCreateChannel()}
              className="oa-btn-primary text-xs disabled:opacity-50"
            >
              {submittingCreate && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{submittingCreate ? '提交中...' : '提交建档'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">渠道企业全称 *</label>
            <input
              aria-label="渠道企业全称"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && draftName.trim()) void handleCreateChannel();
              }}
              placeholder="输入企业全称"
              className="oa-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">合作阶段</label>
              <Select
                aria-label="合作阶段"
                value={draftStage}
                onChange={setDraftStage}
                className="w-full"
                options={dicts.coopStages.map((d) => ({ value: d.name, label: d.name }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">合作等级</label>
              <Select
                aria-label="合作等级"
                value={draftLevel}
                onChange={setDraftLevel}
                className="w-full"
                options={dicts.coopLevels.map((d) => ({ value: d.name, label: d.name }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">运营分层</label>
              <Select
                aria-label="运营分层"
                value={draftTierGroup}
                onChange={setDraftTierGroup}
                className="w-full"
                options={dicts.opsTiers.map((d) => ({ value: d.name, label: d.name }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">归属大区</label>
              <Select
                aria-label="归属大区"
                value={draftRegion}
                onChange={(v) => setDraftRegion(v as ChannelPartnerRecord['region'])}
                className="w-full"
                options={['华南大区', '华东大区', '华北大区', '西南大区'].map((r) => ({ value: r, label: r }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">业务接口人</label>
              <Select
                showSearch
                aria-label="业务接口人"
                value={draftOwner}
                onChange={setDraftOwner}
                className="w-full"
                options={staffNames.map((n) => ({ value: n, label: n }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">服务专员</label>
              <Select
                showSearch
                aria-label="渠道专员"
                value={draftSpec}
                onChange={setDraftSpec}
                className="w-full"
                options={staffNames.map((n) => ({ value: n, label: n }))}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">授权原厂品牌</label>
            <Select
              mode="multiple"
              aria-label="授权品牌"
              value={draftBrands}
              onChange={setDraftBrands}
              className="w-full"
              options={CHANNEL_BRAND_OPTIONS.map((b) => ({
                value: b,
                label: <VendorLogo brand={b} size="xs" showName />,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">年度目标 · 万</label>
              <InputNumber
                min={0}
                precision={0}
                value={Number(draftTarget) || 0}
                onChange={(v) => setDraftTarget(String(Math.max(0, Number(v) || 0)))}
                className="w-full tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">资信评级</label>
              <Select
                aria-label="信用等级"
                value={draftCredit}
                onChange={(v) => setDraftCredit(v as ChannelPartnerRecord['creditLevel'])}
                className="w-full"
                options={['AAA', 'AA', 'A'].map((v) => ({ value: v, label: v }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">联系人 / 电话</label>
              <div className="flex gap-1.5">
                <input aria-label="联系人姓名" value={draftContact} onChange={(e) => setDraftContact(e.target.value)} placeholder="姓名" className="oa-input w-1/2" />
                <input aria-label="联系人手机号" inputMode="tel" value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} placeholder="手机号" className="oa-input w-1/2 font-mono" />
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
