import { copyText } from '@/utils/copyText';
import { useSearchParams } from 'react-router-dom';
import { listScopedCustomers } from '@/services/api/customer.api';
import { listCustomerGroupedAssets } from '@/services/api/assetChannel.api';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BellRing,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cloud,
  FileText,
  Headphones,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { ServiceEntitlementPanel } from '@/components/consign/ServiceEntitlementPanel';
import {
  AlertStormSimulateModal,
  TicketAlertBadges,
  TicketRunbookCard,
} from '@/components/consign/TicketRunbookAndAlertBar';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { MspBadge, SlaBadge } from '@/components/common/VisualBadges';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { RingGauge } from '@/components/ui/DataVizKit';
import { useViewport } from '@/hooks/useViewport';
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
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import {
  CodeChip,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import {
  DEFAULT_SERVICE_TICKET_RULE_SET,
  INSPECTION_STAGES,
  TICKET_400_STAGES,
  WECOM_SCREENSHOT_SAMPLES,
  advanceLocalOrRemoteTicketStage,
  create400Ticket as apiCreate400Ticket,
  createInspection as apiCreateInspection,
  dispatchMspTicket as apiDispatchMspTicket,
  enrichMockTicketAlertMeta,
  enrichMspTicketWithMopMeta,
  evaluateAssetWarranty,
  getLocalMopSupportTickets,
  getMockAlertTickets,
  getPublicServiceTicketRules,
  getPushedRenewalSnSet,
  inferVendorBrandFromText,
  list400Tickets,
  listInspections,
  listMspTickets,
  listWecomBindings,
  lookupSnWarranty,
  matchAssetBySnLocal,
  mergeLocalInspections,
  parseWecomScreenshotAndCreate,
  previewWecomScreenshotParse,
  pushWarrantyRenewalLead,
  replyTicketToWecom,
  retryMspTicket,
  resolveStoredWecomChatId,
  updateMockAlertTicketStatus,
  upsertWecomBinding as apiUpsertWecomBinding,
  makeIdempotencyKey,
  type MspServiceMode,
  type MspSyncedTicket,
  type ServiceTicketRuleSet,
  type SimulateMonitorAlertResult,
  type SnWarrantyLookupResult,
  type Ticket400Row,
  type WecomBindingItem,
  type WecomScreenshotSample,
} from '@/services/api/serviceTicket.api';
import { MopSupportDispatchDrawer } from '@/components/consign/MopSupportDispatchDrawer';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { ingestWinCase } from '@/services/api/salesUpgrade.api';
import { API_MODE } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { CustomerAssetItem, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const BRAND_OPTIONS = ['深信服', '华为', '长亭', 'IP-guard', '天融信', '安恒', '华三', '腾讯云', '阿里云'] as const;

type ViewTab = '400' | 'msp' | 'inspection' | 'entitlements';

function extractInspectMode(row: HubRow): '现场巡检' | '远程巡检' {
  const combined = `${row.title} ${row.extra || ''}`;
  return combined.includes('远程') ? '远程巡检' : '现场巡检';
}

function extractHealthScore(row: HubRow): number | null {
  const match = (row.extra || '').match(/健康度\s*(\d{2,3})\s*分/);
  if (match) return Math.min(100, Math.max(0, Number(match[1])));
  return null;
}

function formatSlaDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  if (mins < 60) return `${mins}m`;
  const hours = mins / 60;
  if (hours < 24) return `${hours >= 10 ? Math.round(hours) : hours.toFixed(1)}h`;
  const days = Math.floor(hours / 24);
  const remH = Math.round(hours % 24);
  return remH > 0 ? `${days}天${remH}h` : `${days}天`;
}

function formatDeadlineTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${h}:${min}`;
}

function resolveRealTicketSlaBadge(
  row: Ticket400Row,
  nowMs: number,
  ruleSet: ServiceTicketRuleSet
): {
  tone: 'overdue' | 'soon' | 'normal' | 'done';
  label: string;
  value: string;
} {
  if (row.status === '完成' || row.slaStatus === 'MET') {
    return { tone: 'done', label: 'SLA', value: '已达标' };
  }

  let remainMins: number | null =
    typeof row.slaRemainingMinutes === 'number' && Number.isFinite(row.slaRemainingMinutes)
      ? row.slaRemainingMinutes
      : null;

  const targetIso =
    !row.firstRespondedAt && row.responseDeadlineAt && row.status === '启动'
      ? row.responseDeadlineAt
      : row.resolveDeadlineAt || row.responseDeadlineAt;

  if (targetIso) {
    const deadlineMs = Date.parse(targetIso);
    if (Number.isFinite(deadlineMs)) {
      remainMins = Math.round((deadlineMs - nowMs) / 60_000);
    }
  } else if (API_MODE !== 'remote' && row.date) {
    // Mock 模式下依据配置化的 SLA 时限和建单日期计算真实剩余分钟数
    const priority: '紧急' | '高优' | '常规' =
      row.severity === '紧急' || (row.extra || '').includes('[紧急]')
        ? '紧急'
        : row.severity === '高优' || (row.extra || '').includes('[高优]')
        ? '高优'
        : '常规';
    const matchedRule =
      ruleSet.slaByPriority.find((s) => s.priority === priority) || ruleSet.slaByPriority[2];
    const startMs = Date.parse(`${row.date}T09:00:00`);
    if (Number.isFinite(startMs) && matchedRule) {
      const deadlineMs = startMs + matchedRule.resolveHours * 3_600_000;
      remainMins = Math.round((deadlineMs - nowMs) / 60_000);
    }
  }

  if (row.slaStatus === 'OVERDUE' || (remainMins !== null && remainMins < 0)) {
    const overdueMins = remainMins !== null ? Math.abs(remainMins) : 0;
    return {
      tone: 'overdue',
      label: 'SLA',
      value: overdueMins > 0 ? `已超期 ${formatSlaDuration(overdueMins)}` : '已超期',
    };
  }

  if (row.slaStatus === 'WARNING' || (remainMins !== null && remainMins <= 120)) {
    return {
      tone: 'soon',
      label: 'SLA',
      value: remainMins !== null ? `临期 剩 ${formatSlaDuration(remainMins)}` : '临期预警',
    };
  }

  if (remainMins !== null) {
    return {
      tone: 'normal',
      label: 'SLA',
      value: `剩 ${formatSlaDuration(remainMins)}`,
    };
  }

  return {
    tone: 'normal',
    label: 'SLA',
    value: '正常计时',
  };
}

export const ServiceTicketHubPage: React.FC = () => {
  const { isMobile } = useViewport();
  const {
    user,
    getVisibleHubRows,
    visibleMspTickets,
    visibleAssets,
    customers: storeCustomers,
    wecomBindings: storeWecomBindings,
    isFeatureEnabled,
    simulateWecomScreenshotTicket: syncWecomTicketToStore,
    replyWecomTicket: syncWecomReplyToStore,
    create400Ticket: sync400TicketToStore,
    upsertWecomBinding: syncWecomBindingToStore,
    dispatchMspTicket: syncMspTicketToStore,
    advanceHubStage,
    addLead,
    openStartWorkflow,
    pushToast,
  } = useOAStore();

  const channelEnabled = isFeatureEnabled('basics.channel');
  const wecomEnabled = isFeatureEnabled('integration.wecomTicket');
  const mspEnabled = isFeatureEnabled('integration.msp');

  const { staff: staffDirectory } = useStaffDirectory(true);
  const [serviceRules, setServiceRules] = useState<ServiceTicketRuleSet>(
    DEFAULT_SERVICE_TICKET_RULE_SET
  );
  const [slaNowMs, setSlaNowMs] = useState<number>(() => Date.now());
  const [slaFilter400, setSlaFilter400] = useState<'all' | 'overdue' | 'soon'>('all');
  const [ingestingCaseId, setIngestingCaseId] = useState<string | null>(null);
  const [ingestedCaseIds, setIngestedCaseIds] = useState<Record<string, boolean>>({});
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const [mockBindingAssignees, setMockBindingAssignees] = useState<
    Record<string, { id: string; name: string }>
  >({});

  useEffect(() => {
    const controller = new AbortController();
    void getPublicServiceTicketRules(controller.signal)
      .then((rules) => {
        if (!controller.signal.aborted) {
          setServiceRules(rules);
          if (rules.defaultAssigneeName) {
            setNew400Owner((prev) => prev || rules.defaultAssigneeName);
          }
          if (rules.categories[0]) {
            setNew400Category((prev) => prev || rules.categories[0]);
          }
        }
      })
      .catch(() => {
        // fallback to defaults
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setSlaNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const storeServiceRows = getVisibleHubRows('serviceManage');
  const remote = API_MODE === 'remote';
  const [clients, setClients] = useState<typeof storeCustomers>([]);
  const [assets, setAssets] = useState<CustomerAssetItem[]>([]);
  const customers = remote ? clients : storeCustomers;
  const customerAssets = remote ? assets : visibleAssets;
  const [advancing, setAdvancing] = useState(false);
  const [bindChatId, setBindChatId] = useState('');
  const [ocrState, setOcrState] = useState<'idle' | 'failed' | 'parsed'>('idle');
  const ocrAttempt = useRef(0);
  const snAttempt = useRef(0);

  useEffect(() => {
    if (!remote) return;
    const controller = new AbortController();
    const { signal } = controller;
    listScopedCustomers({ pageSize: 200 }, { fallbackCustomers: [], signal }).then(result => {
      if (signal.aborted) return;
      if (result.source !== 'remote') throw new Error();
      setClients(result.data.items);
    }).catch(() => {
      if (!signal.aborted) pushToast('客户加载失败', 'error');
    });
    listCustomerGroupedAssets({}, [], signal).then(result => {
      if (signal.aborted) return;
      if (result.source === 'remote') setAssets(result.items);
    }).catch(() => {
      if (!signal.aborted) setAssets([]);
    });
    return () => controller.abort();
  }, [remote]);

  const storeServiceRowsRef = useRef(storeServiceRows);
  storeServiceRowsRef.current = storeServiceRows;
  const storeWecomBindingsRef = useRef(storeWecomBindings);
  storeWecomBindingsRef.current = storeWecomBindings;
  const visibleMspTicketsRef = useRef(visibleMspTickets);
  visibleMspTicketsRef.current = visibleMspTickets;

  // Remote 模式下的服务端数据覆盖层（Mock 模式下为 null，直接使用本地聚合数据）
  const [remote400Rows, setRemote400Rows] = useState<Ticket400Row[] | null>(null);
  const [remoteInspectionRows, setRemoteInspectionRows] = useState<HubRow[] | null>(null);
  const [remoteMspRows, setRemoteMspRows] = useState<MspSyncedTicket[] | null>(null);
  const [remoteBindings, setRemoteBindings] = useState<WecomBindingItem[] | null>(null);
  const [coreRetry, setCoreRetry] = useState(0);
  const [coreFailure, setCoreFailure] = useState({ tickets: false, inspections: false });
  const [mspRetry, setMspRetry] = useState(0);
  const [mspFailed, setMspFailed] = useState(false);
  const [mspLoading, setMspLoading] = useState(false);
  const [remoteCoreLoading, setRemoteCoreLoading] = useState(API_MODE === 'remote');

  // 本地新建巡检同步触发器与品牌/SN 补充映射（确保新工单同样渲染 VendorLogo 与 SN）
  const [inspectionVersion, setInspectionVersion] = useState(0);
  const [alertSimOpen, setAlertSimOpen] = useState(false);
  const [alertSimVersion, setAlertSimVersion] = useState(0);
  const [entitlementCount, setEntitlementCount] = useState<number | undefined>(undefined);
  const [rowEnrichmentMap, setRowEnrichmentMap] = useState<
    Record<string, { brand?: string; snCode?: string }>
  >({});

  // 已推送续费线索的设备 SN 集合
  const [pushedRenewalSns, setPushedRenewalSns] = useState<Set<string>>(() =>
    getPushedRenewalSnSet()
  );
  const [pushingRenewalSn, setPushingRenewalSn] = useState<string | null>(null);

  // 视图与筛选状态
  const [viewTab, setViewTab] = useState<ViewTab>('400');
  const [searchParams] = useSearchParams();
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  useEffect(() => {
    const query = searchParams.get('q');
    if (query !== null) setKeyword(query);
  }, [searchParams]);
  const [statusFilter400, setStatusFilter400] = useState<'全部' | '处理中' | '已完成'>('全部');
  const [sourceFilter400, setSourceFilter400] = useState<string>('全部');
  const [mspStatusFilter, setMspStatusFilter] = useState<'全部' | MspSyncedTicket['status']>('全部');
  const [mspServiceModeFilter, setMspServiceModeFilter] = useState<'全部' | MspServiceMode>('全部');
  const [mspHighOnly, setMspHighOnly] = useState(false);
  const [mopTicketVersion, setMopTicketVersion] = useState(0);
  const [inspStatusFilter, setInspStatusFilter] = useState<'全部' | '进行中' | '已完成'>('全部');
  const [sortState, setSortState] = useState<SortState | null>(null);

  // 详情抽屉
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [activeMspTicket, setActiveMspTicket] = useState<MspSyncedTicket | null>(null);
  const [wecomReplyDraft, setWecomReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [previewImgSrc, setPreviewImgSrc] = useState<string | null>(null);

  // 企微群绑定管理弹窗
  const [bindingModalOpen, setBindingModalOpen] = useState(false);
  const [editingBindingId, setEditingBindingId] = useState<string | null>(null);
  const [bindGroupName, setBindGroupName] = useState('');
  const [bindCustomer, setBindCustomer] = useState(
    customers[0]?.name || '深圳市思乐数据技术有限公司'
  );
  const [bindProduct, setBindProduct] = useState('深信服 AF/EDR');
  const [bindChannel, setBindChannel] = useState('企微群-VIP服务通道');
  const [bindDefaultAssigneeId, setBindDefaultAssigneeId] = useState('');
  const [bindAutoCreate, setBindAutoCreate] = useState(true);
  const [savingBinding, setSavingBinding] = useState(false);

  // 企微群截图智能建单弹窗
  const [selectedBinding, setSelectedBinding] = useState('');
  const [wecomOpen, setWecomOpen] = useState(false);
  const [wecomCustomer, setWecomCustomer] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].customerName);
  const [wecomChannel, setWecomChannel] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].channelName);
  const [wecomGroup, setWecomGroup] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].groupName);
  const [wecomBrand, setWecomBrand] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].brand);
  const [wecomSn, setWecomSn] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].snCode);
  const [wecomIssue, setWecomIssue] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].issuePoint);
  const [wecomNote, setWecomNote] = useState(remote ? '' : WECOM_SCREENSHOT_SAMPLES[0].note);
  const [wecomImgUrl, setWecomImgUrl] = useState<string | undefined>(undefined);
  const [wecomFile, setWecomFile] = useState<File | undefined>(undefined);
  const [wecomFileName, setWecomFileName] = useState<string>('');
  const [wecomConfidence, setWecomConfidence] = useState<number>(96);
  const [wecomParsing, setWecomParsing] = useState(false);
  const [wecomDragOver, setWecomDragOver] = useState(false);
  const [submittingWecom, setSubmittingWecom] = useState(false);
  const wecomFileInputRef = useRef<HTMLInputElement | null>(null);

  // SN 码反查建单弹窗
  const snSearchRef = useRef<HTMLInputElement>(null);
  const [snModalOpen, setSnModalOpen] = useState(false);
  const [snQuery, setSnQuery] = useState(remote ? '' : 'CT-WAF-20250912');
  const [remoteSnLookup, setRemoteSnLookup] = useState<SnWarrantyLookupResult | null>(null);
  const [snSearching, setSnSearching] = useState(false);
  const [snTicketTitle, setSnTicketTitle] = useState('');
  const [snTicketPriority, setSnTicketPriority] = useState<'常规' | '高优' | '紧急'>('高优');
  const [submittingSnTicket, setSubmittingSnTicket] = useState(false);

  // 手工新建 400 工单弹窗
  const [create400Open, setCreate400Open] = useState(false);
  const [new400Customer, setNew400Customer] = useState(
    customers[0]?.name || '深圳市思乐数据技术有限公司'
  );
  const [new400Brand, setNew400Brand] = useState<string>('深信服');
  const [new400Sn, setNew400Sn] = useState('');
  const [new400Title, setNew400Title] = useState('');
  const [new400Category, setNew400Category] = useState(DEFAULT_SERVICE_TICKET_RULE_SET.categories[0]);
  const [new400Priority, setNew400Priority] = useState<'常规' | '高优' | '紧急'>('常规');
  const [new400Owner, setNew400Owner] = useState('何志伟');
  const [new400Desc, setNew400Desc] = useState('');
  const [submitting400, setSubmitting400] = useState(false);

  // 新建客户巡检弹窗
  const [createInspOpen, setCreateInspOpen] = useState(false);
  const [inspCustomer, setInspCustomer] = useState(
    customers[0]?.name || '平安科技（深圳）有限公司'
  );
  const [inspBrand, setInspBrand] = useState<string>('深信服');
  const [inspMode, setInspMode] = useState<'现场巡检' | '远程巡检'>('现场巡检');
  const [inspTitle, setInspTitle] = useState('');
  const [inspSn, setInspSn] = useState('');
  const [inspOwner, setInspOwner] = useState('何志伟');
  const [inspDate, setInspDate] = useState(getTodayStr());
  const [inspSummary, setInspSummary] = useState('');
  const [submittingInsp, setSubmittingInsp] = useState(false);

  // 派发 MSP 工单弹窗
  const [mspModalOpen, setMspModalOpen] = useState(false);
  const [mspCustomer, setMspCustomer] = useState('深圳市思乐数据技术有限公司');
  const [mspTitle, setMspTitle] = useState('');
  const [mspCategory, setMspCategory] = useState<MspSyncedTicket['category']>('威胁处置');
  const [mspSeverity, setMspSeverity] = useState<MspSyncedTicket['severity']>('高危');
  const [submittingMsp, setSubmittingMsp] = useState(false);

  // 特性开关关闭时自动收敛页签与弹窗，确保零报错、零失效请求
  useEffect(() => {
    if (!mspEnabled && viewTab === 'msp') {
      setViewTab('400');
      setMspModalOpen(false);
      setActiveMspTicket(null);
    }
  }, [mspEnabled, viewTab]);

  useEffect(() => {
    if (!wecomEnabled) {
      setWecomOpen(false);
      setBindingModalOpen(false);
      if (sourceFilter400 === '企业微信群截图') {
        setSourceFilter400('全部');
      }
    }
  }, [wecomEnabled, sourceFilter400]);

  // Remote 模式下自动拉取真实后端数据（严格按特性开关按需请求）
  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const controller = new AbortController();
    setCoreFailure({ tickets: false, inspections: false });
    setRemoteCoreLoading(true);
    void (async () => {
      try {
        const [res400, resInsp] = await Promise.allSettled([
          list400Tickets({}, storeServiceRowsRef.current, controller.signal),
          listInspections({}, storeServiceRowsRef.current, controller.signal),
        ]);
        if (!controller.signal.aborted) {
          setCoreFailure({ tickets: res400.status === 'rejected', inspections: resInsp.status === 'rejected' });
          if (res400.status === 'fulfilled') setRemote400Rows(res400.value.data.items);
          else pushToast('工单加载失败', 'error');
          if (resInsp.status === 'fulfilled') setRemoteInspectionRows(resInsp.value.data.items);
          else pushToast('巡检加载失败', 'error');
        }
      } catch {
        if (!controller.signal.aborted) setCoreFailure({ tickets: true, inspections: true });
        if (!controller.signal.aborted) pushToast('工单加载失败', 'error');
      } finally {
        if (!controller.signal.aborted) setRemoteCoreLoading(false);
      }
    })();
    return () => controller.abort();
  }, [coreRetry]);

  useEffect(() => {
    if (API_MODE !== 'remote' || !wecomEnabled) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await listWecomBindings({}, storeWecomBindingsRef.current, controller.signal);
        if (!controller.signal.aborted && res.source === 'remote') {
          setRemoteBindings(res.data);
        }
      } catch {
        if (!controller.signal.aborted) pushToast('群绑定加载失败', 'error');
      }
    })();
    return () => controller.abort();
  }, [wecomEnabled]);

  useEffect(() => {
    if (API_MODE !== 'remote' || !mspEnabled) return;
    setMspFailed(false);
    setMspLoading(true);
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await listMspTickets({}, visibleMspTicketsRef.current, controller.signal);
        if (!controller.signal.aborted && res.source === 'remote') {
          setRemoteMspRows(res.data.items);
        }
      } catch {
        if (!controller.signal.aborted) setMspFailed(true);
        if (!controller.signal.aborted) pushToast('MSP 工单加载失败', 'error');
      } finally {
        if (!controller.signal.aborted) setMspLoading(false);
      }
    })();
    return () => controller.abort();
  }, [mspEnabled, mspRetry]);

  const staffNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffDirectory) {
      map.set(s.id, s.name);
      if (s.username) map.set(`user:${s.username}`, s.name);
    }
    return map;
  }, [staffDirectory]);

  // 聚合与补充数据（统一合并 remote / store / local persisted）
  const wecomBindings: WecomBindingItem[] = useMemo(() => {
    const base: WecomBindingItem[] = remote ? remoteBindings ?? [] : storeWecomBindings;
    return base.map((b) => {
      const localOverride = !remote ? mockBindingAssignees[b.groupName] || mockBindingAssignees[b.id] : undefined;
      const assigneeId = b.defaultAssigneeId || localOverride?.id || '';
      const assigneeName =
        b.defaultAssigneeName ||
        localOverride?.name ||
        (assigneeId ? staffNameById.get(assigneeId) || '' : '');
      return {
        ...b,
        defaultAssigneeId: assigneeId,
        defaultAssigneeName: assigneeName,
      };
    });
  }, [remote, remoteBindings, storeWecomBindings, mockBindingAssignees, staffNameById]);
  const mspTickets = useMemo(() => {
    void mopTicketVersion;
    if (remote) {
      return remoteMspRows ?? [];
    }
    const localExtra = getLocalMopSupportTickets();
    const seen = new Set(localExtra.map((t) => t.id));
    return [...localExtra, ...visibleMspTickets.filter((t) => !seen.has(t.id))].map(
      enrichMspTicketWithMopMeta
    );
  }, [remote, remoteMspRows, visibleMspTickets, mopTicketVersion]);

  const enrichRow = useCallback(
    (row: HubRow): HubRow => {
      const key = `${row.customer}::${row.title}`;
      const patch = rowEnrichmentMap[key];
      const inferredAsset =
        !row.brand && row.snCode
          ? customerAssets.find((a) => a.snCode.toLowerCase() === row.snCode?.toLowerCase())
          : undefined;
      if (!patch && !inferredAsset) return row;
      return {
        ...row,
        brand: row.brand || patch?.brand || inferredAsset?.brand,
        snCode: row.snCode || patch?.snCode,
      };
    },
    [rowEnrichmentMap, customerAssets]
  );

  const tickets400 = useMemo(() => {
    void alertSimVersion;
    const base =
      remote400Rows !== null
        ? remote400Rows
        : remote
        ? []
        : [
            ...getMockAlertTickets(),
            ...storeServiceRows.filter((r) => r.subGroup !== '客户巡检'),
          ];
    return base.map((row) => {
      const enriched = enrichRow(row);
      return remote ? (enriched as Ticket400Row) : enrichMockTicketAlertMeta(enriched);
    });
  }, [remote400Rows, remoteCoreLoading, remote, storeServiceRows, enrichRow, alertSimVersion]);

  const inspections = useMemo(() => {
    void inspectionVersion;
    const base =
      remoteInspectionRows !== null
        ? remoteInspectionRows
        : remote
        ? []
        : mergeLocalInspections(storeServiceRows);
    return base.map(enrichRow);
  }, [remoteInspectionRows, remoteCoreLoading, storeServiceRows, inspectionVersion, enrichRow]);

  const allServiceRows = useMemo(
    () => [...tickets400, ...inspections],
    [tickets400, inspections]
  );

  const assetBySnMap = useMemo(() => {
    const map = new Map<string, CustomerAssetItem>();
    customerAssets.forEach((a) => {
      map.set(a.snCode.toLowerCase(), a);
      if (a.gatewayId) map.set(a.gatewayId.toLowerCase(), a);
    });
    return map;
  }, [customerAssets]);

  // 关键汇总指标
  const open400Count = useMemo(
    () => tickets400.filter((r) => r.status !== '完成').length,
    [tickets400]
  );
  const closed400Count = tickets400.length - open400Count;
  const sla400Stats = useMemo(() => {
    let overdue = 0;
    let soon = 0;
    for (const row of tickets400) {
      if (row.status === '完成') continue;
      const badge = resolveRealTicketSlaBadge(row as Ticket400Row, slaNowMs, serviceRules);
      if (badge.tone === 'overdue') overdue += 1;
      else if (badge.tone === 'soon') soon += 1;
    }
    return { overdue, soon };
  }, [tickets400, slaNowMs, serviceRules]);

  const handleIngestTicketCase = async (row: HubRow) => {
    if (ingestingCaseId === row.id || ingestedCaseIds[row.id]) return;
    setIngestingCaseId(row.id);
    try {
      const latestReply = row.wecomReplies?.[row.wecomReplies.length - 1]?.text;
      const summary = [row.wecomIssuePoint, row.extra, latestReply].filter(Boolean).join(' · ') || row.title;
      const res = await ingestWinCase({
        projectId: row.id,
        projectName: row.title,
        customerIndustry: '运维排障',
        brand: row.brand || '通用设备',
        amountWan: 0,
        summary,
        desensitize: true,
      });
      setIngestedCaseIds((prev) => ({ ...prev, [row.id]: true }));
      pushToast(`已沉淀排障案例「${res.desensitizedTitle}」至经验库`, 'success');
    } catch {
      pushToast('案例入库失败，请稍后重试', 'warning');
    } finally {
      setIngestingCaseId(null);
    }
  };
  const wecomCount = useMemo(
    () => tickets400.filter((r) => r.ticketSource === '企业微信群截图').length,
    [tickets400]
  );
  const mspClosedCount = useMemo(
    () => mspTickets.filter((t) => t.status === '已闭环').length,
    [mspTickets]
  );
  const totalMspHours = useMemo(
    () => Number(mspTickets.reduce((s, t) => s + t.workHours, 0).toFixed(1)),
    [mspTickets]
  );
  const inspCompletedCount = useMemo(
    () => inspections.filter((r) => r.status === '完成').length,
    [inspections]
  );
  const inspAvgScore = useMemo(() => {
    const scores = inspections
      .map((r) => extractHealthScore(r))
      .filter((s): s is number => s !== null);
    if (scores.length === 0) return '—';
    return Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length);
  }, [inspections]);

  // 过滤与排序
  const filtered400 = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = tickets400.filter((r) => {
      if (statusFilter400 === '处理中' && r.status === '完成') return false;
      if (statusFilter400 === '已完成' && r.status !== '完成') return false;
      if (sourceFilter400 !== '全部' && (r.ticketSource || '400热线') !== sourceFilter400) {
        return false;
      }
      if (slaFilter400 !== 'all') {
        const sla = resolveRealTicketSlaBadge(r as Ticket400Row, slaNowMs, serviceRules);
        if (sla.tone !== slaFilter400) return false;
      }
      if (!kw) return true;
      return (
        r.title.toLowerCase().includes(kw) ||
        r.customer.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        (r.snCode || '').toLowerCase().includes(kw) ||
        (r.brand || '').toLowerCase().includes(kw) ||
        (r.wecomGroupName || '').toLowerCase().includes(kw)
      );
    });
    if (sortState?.key === 'date') {
      return [...list].sort((a, b) =>
        sortState.dir === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
      );
    }
    return list;
  }, [tickets400, keyword, statusFilter400, sourceFilter400, slaFilter400, slaNowMs, serviceRules, sortState]);

  const filteredInspections = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = inspections.filter((r) => {
      if (inspStatusFilter === '进行中' && r.status === '完成') return false;
      if (inspStatusFilter === '已完成' && r.status !== '完成') return false;
      if (!kw) return true;
      return (
        r.title.toLowerCase().includes(kw) ||
        r.customer.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        (r.snCode || '').toLowerCase().includes(kw) ||
        (r.brand || '').toLowerCase().includes(kw)
      );
    });
    if (sortState?.key === 'date') {
      return [...list].sort((a, b) =>
        sortState.dir === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
      );
    }
    return list;
  }, [inspections, keyword, inspStatusFilter, sortState]);

  const filteredMsp = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = mspTickets.filter((t) => {
      if (mspStatusFilter !== '全部' && t.status !== mspStatusFilter) return false;
      if (mspServiceModeFilter !== '全部' && t.serviceMode !== mspServiceModeFilter) return false;
      if (mspHighOnly && t.severity !== '紧急' && t.severity !== '高危') return false;
      if (!kw) return true;
      return (
        t.title.toLowerCase().includes(kw) ||
        t.customerName.toLowerCase().includes(kw) ||
        (t.channelName || '').toLowerCase().includes(kw) ||
        (t.assetSn || '').toLowerCase().includes(kw) ||
        (t.contractNo || '').toLowerCase().includes(kw) ||
        t.mspTicketNo.toLowerCase().includes(kw) ||
        t.customerCode.toLowerCase().includes(kw) ||
        t.engineer.toLowerCase().includes(kw)
      );
    });
    if (sortState?.key === 'actualManDays' || sortState?.key === 'workHours') {
      const valOf = (t: MspSyncedTicket) => t.actualManDays ?? Number((t.workHours / 8).toFixed(2));
      return [...list].sort((a, b) =>
        sortState.dir === 'asc' ? valOf(a) - valOf(b) : valOf(b) - valOf(a)
      );
    }
    if (sortState?.key === 'createdAt') {
      return [...list].sort((a, b) =>
        sortState.dir === 'asc'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt)
      );
    }
    return list;
  }, [mspTickets, keyword, mspStatusFilter, mspServiceModeFilter, mspHighOnly, sortState]);

  // SN 反查结果与维保状态评估（优先采用远端实库反查结果，输入过程本地实时匹配）
  const localSnLookup = useMemo(
    () => matchAssetBySnLocal(snQuery, customerAssets),
    [snQuery, customerAssets]
  );
  const snLookup =
    remoteSnLookup && remoteSnLookup.query === snQuery.trim() ? remoteSnLookup : remote ? null : localSnLookup;
  const matchedAsset = snLookup?.asset;
  const matchedWarranty = snLookup?.warranty;

  const handleRemoteSnLookup = useCallback(
    async (explicitQuery?: string) => {
      const target = (explicitQuery ?? snQuery).trim();
      if (!target) {
        setRemoteSnLookup(null);
        return;
      }
      if (API_MODE !== 'remote') return;
      const attempt = ++snAttempt.current;
      setRemoteSnLookup(null);
      setSnSearching(true);
      try {
        const res = await lookupSnWarranty(target, customerAssets);
        if (attempt === snAttempt.current) setRemoteSnLookup(res.data);
      } catch {
        if (attempt === snAttempt.current) pushToast('未查到设备，请核对编号', 'warning');
      } finally {
        if (attempt === snAttempt.current) setSnSearching(false);
      }
    },
    [snQuery, customerAssets]
  );

  // 当匹配的 SN 变化时自动刷新默认工单标题
  useEffect(() => {
    if (matchedAsset) {
      setSnTicketTitle(`${matchedAsset.productName} 故障排查`);
    } else {
      setSnTicketTitle('');
    }
  }, [matchedAsset?.id]);

  // 企微截图弹窗内若输入/识别到 SN，同样即时校验维保状态
  const wecomSnLookup = useMemo(
    () => (wecomSn.trim() ? matchAssetBySnLocal(wecomSn, customerAssets) : null),
    [wecomSn, customerAssets]
  );

  // 手工新建 400 弹窗内若选了 SN，同样即时校验维保状态
  const manual400SnLookup = useMemo(
    () => (new400Sn.trim() ? matchAssetBySnLocal(new400Sn, customerAssets) : null),
    [new400Sn, customerAssets]
  );

  const activeRow = useMemo(
    () => allServiceRows.find((r) => r.id === activeRowId) || null,
    [allServiceRows, activeRowId]
  );

  const activeRowAsset = useMemo(() => {
    if (!activeRow?.snCode) return null;
    return assetBySnMap.get(activeRow.snCode.toLowerCase()) || null;
  }, [activeRow?.snCode, assetBySnMap]);

  const activeRowWarranty = useMemo(
    () => (activeRowAsset ? evaluateAssetWarranty(activeRowAsset) : null),
    [activeRowAsset]
  );

  const mspCustomers = useMemo(() => {
    if (remote) return customers;
    const list = customers.filter(
      (c) =>
        c.isMspClient ||
        c.name.includes('思乐') ||
        c.name.includes('迈瑞') ||
        c.name.includes('华强') ||
        c.name.includes('邦彦')
    );
    return list.length > 0 ? list : customers;
  }, [customers]);

  // 代表性 SN 快捷列表（包含已过保、即将过保、在保三类）
  const quickPickAssets = useMemo(() => {
    const expired = customerAssets.filter((a) => evaluateAssetWarranty(a).isExpired);
    const soon = customerAssets.filter((a) => evaluateAssetWarranty(a).isExpiringSoon);
    const active = customerAssets.filter((a) => {
      const w = evaluateAssetWarranty(a);
      return !w.isExpired && !w.isExpiringSoon;
    });
    const picked: CustomerAssetItem[] = [];
    if (expired[0]) picked.push(expired[0]);
    if (soon[0]) picked.push(soon[0]);
    if (active[0]) picked.push(active[0]);
    if (active[1]) picked.push(active[1]);
    return picked.length > 0 ? picked : customerAssets.slice(0, 4);
  }, [customerAssets]);

  /* ---------------- 统一过保续费线索推送（不阻断紧急售后） ---------------- */
  const handlePushRenewalLead = async (asset: CustomerAssetItem, ticketRef?: string) => {
    const snKey = asset.snCode.trim().toUpperCase();
    if (pushedRenewalSns.has(snKey) || pushingRenewalSn === snKey) return;

    setPushingRenewalSn(snKey);
    try {
      const res = await pushWarrantyRenewalLead({
        customerName: asset.customerName,
        snCode: asset.snCode,
        brand: asset.brand,
        productName: asset.productName,
        serviceEnd: asset.serviceEnd,
        contractCode: asset.contractCode,
        ticketRef,
        operator: user?.name,
      });

      if (res.source !== 'remote' && !res.data.alreadyPushed) {
        addLead(
          asset.customerName,
          '售后过保续费提醒',
          `设备 ${asset.brand} ${asset.productName}（SN: ${asset.snCode}）维保已于 ${asset.serviceEnd} 到期，400 售后报障时触发续费提醒。`
        );
      } else {
        pushToast(`已向经营部推送续费线索（${res.data.leadCode}）`, 'success');
      }

      setPushedRenewalSns((prev) => {
        const next = new Set(prev);
        next.add(snKey);
        return next;
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '推送续费线索失败', 'warning');
    } finally {
      setPushingRenewalSn(null);
    }
  };

  /* ---------------- 企微截图上传/粘贴解析 ---------------- */
  const resetImage = () => {
    ocrAttempt.current++;
    setOcrState('idle');
    setWecomFile(undefined);
    setWecomImgUrl(undefined);
    setWecomFileName('');
    setWecomParsing(false);
    setWecomIssue('');
    setWecomNote('');
    setWecomSn('');
    if (wecomFileInputRef.current) wecomFileInputRef.current.value = '';
  };

  const openScreenshot = () => {
    if (remote) {
      resetImage();
      setWecomGroup('');
      setSelectedBinding('');
      setWecomCustomer('');
      setWecomChannel('');
      setWecomBrand('');
    }
    setWecomOpen(true);
  };

  const processWecomImageFile = useCallback(
    async (file: File) => {
      if (remote && !selectedBinding) {
        pushToast('请先选择来源企微群', 'warning');
        return;
      }
      resetImage();
      const attempt = ocrAttempt.current;
      setWecomFile(file);
      setWecomFileName(file.name || '剪贴板截图.png');
      setWecomParsing(true);

      const imageDataUrl = await new Promise<string | undefined>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(file);
      });
      if (attempt !== ocrAttempt.current) return;
      if (imageDataUrl) setWecomImgUrl(imageDataUrl);

      try {
        if (!imageDataUrl) throw new Error('截图读取失败');
        const res = await previewWecomScreenshotParse(
          {
            file,
            fileName: file.name,
            groupName: wecomGroup,
            chatId: resolveStoredWecomChatId(wecomGroup, selectedBinding),
            imageDataUrl,
          },
          { bindings: wecomBindings, assets: customerAssets }
        );
        if (attempt !== ocrAttempt.current) return;
        setOcrState('parsed');
        const draft = res.data;
        setWecomCustomer(draft.customerName);
        setWecomChannel(draft.channelName);
        setWecomGroup(draft.groupName);
        setWecomBrand(draft.brand);
        setWecomSn(draft.snCode);
        setWecomIssue(draft.issuePoint);
        setWecomNote(draft.note);
        setWecomConfidence(draft.confidence);
      } catch (err) {
        if (attempt !== ocrAttempt.current) return;
        setOcrState('failed');
        pushToast('截图识别失败，请检查识别和文件服务', 'warning');
      } finally {
        if (attempt === ocrAttempt.current) setWecomParsing(false);
      }
    },
    [wecomGroup, selectedBinding, wecomBindings, customerAssets, pushToast, remote]
  );

  // 弹窗开启时支持直接 Ctrl+V 粘贴截图
  useEffect(() => {
    if (!wecomOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].type.startsWith('image/')) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            void processWecomImageFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [wecomOpen, processWecomImageFile]);

  const applyWecomSample = (sample: WecomScreenshotSample) => {
    setWecomCustomer(sample.customerName);
    setWecomChannel(sample.channelName);
    setWecomGroup(sample.groupName);
    setWecomBrand(sample.brand);
    setWecomSn(sample.snCode);
    setWecomIssue(sample.issuePoint);
    setWecomNote(sample.note);
    setWecomConfidence(97);
  };

  const handleSelectWecomGroup = (id: string) => {
    const matched = wecomBindings.find(b => b.id === id);
    if (remote) resetImage();
    setSelectedBinding(id);
    setWecomGroup(matched?.groupName || '');
    if (matched) {
      setWecomCustomer(matched.customerName);
      setWecomChannel(matched.channelName);
      setWecomBrand(remote ? '' : inferVendorBrandFromText(matched.productLine));
      const asset = customerAssets.find((a) => a.customerName === matched.customerName);
      if (asset && !remote) setWecomSn(asset.snCode);
    }
  };

  const screenshotKey = useMemo(() => makeIdempotencyKey('screenshot'), [wecomFile, selectedBinding]);
  const handleCreateWecomTicket = async () => {
    if (remote && ocrState !== 'parsed') return;
    if (!wecomIssue.trim()) {
      pushToast('请填写故障描述', 'warning');
      return;
    }
    setSubmittingWecom(true);
    try {
      const res = await parseWecomScreenshotAndCreate({
        customerName: wecomCustomer.trim(),
        channelName: wecomChannel.trim(),
        groupName: wecomGroup.trim(),
        chatId: resolveStoredWecomChatId(wecomGroup.trim(), selectedBinding),
        msgId: screenshotKey,
        issuePoint: wecomIssue.trim(),
        note: wecomNote.trim(),
        brand: wecomBrand,
        snCode: wecomSn.trim() || undefined,
        owner: user?.name || '何志伟',
        imageDataUrl: wecomImgUrl,
        file: wecomFile,
      });

      const created = res.data.ticket;
      if (res.source === 'remote') {
        setRemote400Rows((prev) => [created, ...(prev ?? tickets400)]);
        pushToast(`已创建 400 工单 ${created.code}`, 'success');
      } else {
        const expectedTitle = `${wecomCustomer.trim().slice(0, 6)} · ${wecomIssue.trim()}`;
        setRowEnrichmentMap((prev) => ({
          ...prev,
          [`${wecomCustomer.trim()}::${expectedTitle}`]: {
            brand: created.brand,
            snCode: created.snCode,
          },
        }));
        syncWecomTicketToStore({
          customerName: wecomCustomer.trim(),
          channelName: wecomChannel.trim(),
          groupName: wecomGroup.trim(),
          issuePoint: wecomIssue.trim(),
          note: wecomNote.trim() || '企微群故障截图识别建单',
          imageDataUrl: wecomImgUrl,
        });
      }

      setWecomImgUrl(undefined);
      setWecomFile(undefined);
      setWecomFileName('');
      setWecomOpen(false);
      setKeyword('');
      setStatusFilter400('全部');
      setSourceFilter400('全部');
      setViewTab('400');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '建单失败', 'warning');
    } finally {
      setSubmittingWecom(false);
    }
  };

  /* ---------------- SN 反查直建 400 工单 ---------------- */
  const handleCreateTicketFromSn = async () => {
    if (!matchedAsset) return;
    setSubmittingSnTicket(true);
    try {
      const matchedCus = customers.find((c) => c.name === matchedAsset.customerName);
      const owner = matchedCus?.afterSalesOwner || user?.name || '';
      const title = snTicketTitle.trim() || `${matchedAsset.productName} 故障排查`;
      const warrantyTag = matchedWarranty?.isExpired
        ? `维保已到期（${matchedAsset.serviceEnd}）· 紧急受理`
        : `维保截止 ${matchedAsset.serviceEnd}`;
      const extra = `[${snTicketPriority}] ${matchedAsset.spec} · ${warrantyTag}`;

      const res = await apiCreate400Ticket({
        customerId: customers.find(c => c.name === matchedAsset.customerName)?.id,
        customer: matchedAsset.customerName,
        title,
        brand: matchedAsset.brand,
        snCode: matchedAsset.snCode,
        owner,
        ticketSource: '400热线',
        fromSnLookup: true,
        priority: snTicketPriority,
        extra,
      });

      if (res.source === 'remote') {
        setRemote400Rows((prev) => [res.data, ...(prev ?? tickets400)]);
        pushToast(`已创建 400 工单 ${res.data.code}`, 'success');
      } else {
        setRowEnrichmentMap((prev) => ({
          ...prev,
          [`${matchedAsset.customerName}::${title}`]: {
            brand: matchedAsset.brand,
            snCode: matchedAsset.snCode,
          },
        }));
        sync400TicketToStore({
          customer: matchedAsset.customerName,
          title,
          owner,
          snCode: matchedAsset.snCode,
          ticketSource: '400热线',
          extra,
        });
      }
      setSnModalOpen(false);
      setKeyword('');
      setStatusFilter400('全部');
      setSourceFilter400('全部');
      setViewTab('400');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '建单失败', 'warning');
    } finally {
      setSubmittingSnTicket(false);
    }
  };

  /* ---------------- 手工新建 400 工单 ---------------- */
  const handleCreateManual400 = async () => {
    if (submitting400) return;
    if (!new400Title.trim()) {
      pushToast('请填写工单标题', 'warning');
      return;
    }
    setSubmitting400(true);
    try {
      const extra = [
        `[${new400Priority}]`,
        new400Category ? `[${new400Category}]` : '',
        manual400SnLookup?.warranty?.isExpired
          ? `设备维保已到期（${manual400SnLookup.asset?.serviceEnd}）· 紧急受理`
          : '',
        new400Desc.trim() || '400 热线受理建单',
      ]
        .filter(Boolean)
        .join(' · ');

      const res = await apiCreate400Ticket({
        customerId: customers.find(c => c.name === new400Customer)?.id,
        customer: new400Customer,
        title: new400Title.trim(),
        category: new400Category,
        brand: new400Brand,
        snCode: new400Sn.trim() || undefined,
        owner: new400Owner || serviceRules.defaultAssigneeName,
        ticketSource: '400热线',
        priority: new400Priority,
        extra,
      });

      if (res.source === 'remote') {
        setRemote400Rows((prev) => [res.data, ...(prev ?? tickets400)]);
        pushToast(`已创建 400 工单 ${res.data.code}`, 'success');
      } else {
        setRowEnrichmentMap((prev) => ({
          ...prev,
          [`${new400Customer}::${new400Title.trim()}`]: {
            brand: new400Brand,
            snCode: new400Sn.trim() || undefined,
          },
        }));
        sync400TicketToStore({
          customer: new400Customer,
          title: new400Title.trim(),
          owner: new400Owner,
          snCode: new400Sn.trim() || undefined,
          ticketSource: '400热线',
          extra,
        });
      }

      setNew400Title('');
      setNew400Sn('');
      setNew400Desc('');
      setCreate400Open(false);
      setKeyword('');
      setStatusFilter400('全部');
      setSourceFilter400('全部');
      setViewTab('400');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '建单失败', 'warning');
    } finally {
      setSubmitting400(false);
    }
  };

  /* ---------------- 新建客户定期巡检 ---------------- */
  const handleCreateInspection = async () => {
    if (submittingInsp) return;
    if (!inspTitle.trim()) {
      pushToast('请填写巡检主题', 'warning');
      return;
    }
    setSubmittingInsp(true);
    try {
      const res = await apiCreateInspection({
        customerId: customers.find(c => c.name === inspCustomer)?.id,
        customer: inspCustomer,
        title: inspTitle.trim(),
        brand: inspBrand,
        snCode: inspSn.trim() || undefined,
        owner: inspOwner,
        inspectMode: inspMode,
        inspectDate: inspDate,
        summary: inspSummary.trim() || undefined,
      });

      if (res.source === 'remote') {
        setRemoteInspectionRows((prev) => [res.data, ...(prev ?? inspections)]);
      } else {
        setInspectionVersion((v) => v + 1);
      }
      pushToast(`已创建客户巡检单 ${res.data.code}`, 'success');
      setInspTitle('');
      setInspSn('');
      setInspSummary('');
      setCreateInspOpen(false);
      setKeyword('');
      setInspStatusFilter('全部');
      setViewTab('inspection');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '创建巡检单失败', 'warning');
    } finally {
      setSubmittingInsp(false);
    }
  };

  /* ---------------- 派发 MSP 平台工单 ---------------- */
  const dispatchKey = useMemo(() => makeIdempotencyKey('dispatch'), [mspTitle, mspCustomer, mspCategory, mspSeverity]);
  const handleDispatchMsp = async () => {
    if (submittingMsp) return;
    if (!mspTitle.trim()) {
      pushToast('请填写 MSP 技服工单标题', 'warning');
      return;
    }
    setSubmittingMsp(true);
    try {
      const targetCus = customers.find((c) => c.name === mspCustomer);
      if (!targetCus) throw new Error('请选择客户');
      const customerCode = targetCus.mspTenantCode || targetCus.code || targetCus.id;
      const res = await apiDispatchMspTicket({
        customerId: targetCus.id,
        idempotencyKey: dispatchKey,
        customerName: mspCustomer,
        customerCode,
        title: mspTitle.trim(),
        category: mspCategory,
        severity: mspSeverity,
        engineer: user?.name || (remote ? undefined : '何志伟'),
      });

      if (res.source === 'remote') {
        setRemoteMspRows((prev) => [res.data, ...(prev ?? mspTickets).filter(row => row.id !== res.data.id)]);
        if (res.data.status === '待派发') pushToast('已保存，等待 MSP 派发', 'info');
        else pushToast(`已派发 MSP 工单 ${res.data.mspTicketNo}`, 'success');
      } else {
        syncMspTicketToStore({
          customerName: mspCustomer,
          customerCode,
          title: mspTitle.trim(),
          category: mspCategory,
          severity: mspSeverity,
        });
      }
      setMspTitle('');
      setMspStatusFilter('全部');
      setKeyword('');
      setMspHighOnly(false);
      setMspModalOpen(false);
      setViewTab('msp');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '派发 MSP 工单失败', 'warning');
    } finally {
      setSubmittingMsp(false);
    }
  };

  /* ---------------- 工单抽屉直接回复回传企微群 ---------------- */
  const replyKey = useMemo(() => makeIdempotencyKey('reply'), [activeRowId, wecomReplyDraft]);
  useEffect(() => setWecomReplyDraft(''), [activeRowId]);
  const handleSendWecomReply = async (overrideText?: string, replyId?: string) => {
    if (!activeRow) return;
    const text = (overrideText ?? wecomReplyDraft).trim();
    if (!text || sendingReply) return;

    setSendingReply(true);
    try {
      const res = await replyTicketToWecom(activeRow.id, {
        text,
        sender: user?.name || '何志伟',
        groupName: activeRow.wecomGroupName,
        replyId,
        idempotencyKey: replyId || replyKey,
      });

      if (res.source === 'remote') {
        setRemote400Rows((prev) =>
          (prev ?? tickets400).map((r) =>
            r.id === activeRow.id
              ? {
                  ...r,
                  wecomReplies: [...(r.wecomReplies || []).filter(rep => rep.id !== res.data.id), res.data],
                }
              : r
          )
        );
        if ('pushStatus' in res.data && res.data.pushStatus === '已回推') pushToast('已送达企微群', 'success');
        else pushToast('回复待送达', 'info');
      } else {
        syncWecomReplyToStore(activeRow.id, text);
      }
      if (!replyId) setWecomReplyDraft('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '消息回传失败', 'warning');
    } finally {
      setSendingReply(false);
    }
  };

  /* ---------------- 推进工单 / 巡检阶段 ---------------- */
  const handleAdvanceRowStage = async (row: HubRow) => {
    const isInsp = row.subGroup === '客户巡检';
    const stages: string[] = isInsp ? [...INSPECTION_STAGES] : [...TICKET_400_STAGES];
    const currentIdx = stages.indexOf(row.status);
    if (advancing || currentIdx < 0 || currentIdx >= stages.length - 1) return;
    setAdvancing(true);
    const nextIdx = currentIdx + 1;
    const nextStatus = stages[nextIdx];
    const nextProgress = Math.round(((nextIdx + 1) / stages.length) * 100);

    const existsInStore = storeServiceRows.some((s) => s.id === row.id);
    try {
      const res = await advanceLocalOrRemoteTicketStage(
        row.id,
        nextStatus,
        nextProgress,
        isInsp,
        row
      );
      if (res.source === 'remote') {
        if (isInsp) {
          setRemoteInspectionRows((prev) =>
            (prev ?? inspections).map((r) =>
              r.id === row.id ? { ...r, ...res.data } : r
            )
          );
        } else {
          setRemote400Rows((prev) =>
            (prev ?? tickets400).map((r) =>
              r.id === row.id ? { ...r, ...res.data } : r
            )
          );
        }
        pushToast(`已推进至「${nextStatus}」`, 'success');
      } else if (existsInStore) {
        advanceHubStage('serviceManage', row.id, stages);
      } else if (!isInsp && row.id.startsWith('alt-')) {
        updateMockAlertTicketStatus(row.id, nextStatus, nextProgress);
        setAlertSimVersion((v) => v + 1);
        pushToast(`工单已推进至「${nextStatus}」`, 'success');
      } else {
        setInspectionVersion((v) => v + 1);
        pushToast(`巡检单已推进至「${nextStatus}」`, 'success');
      }
    } catch (err) {
      pushToast('未能推进，请刷新核对', 'warning');
    } finally {
      setAdvancing(false);
    }
  };

  const handleQuickCloseRecovered = async (row: HubRow) => {
    if (advancing || row.status === '完成') return;
    setAdvancing(true);
    try {
      const res = await advanceLocalOrRemoteTicketStage(row.id, '完成', 100, false, row);
      if (res.source === 'remote') {
        setRemote400Rows((prev) =>
          (prev ?? tickets400).map((r) => (r.id === row.id ? { ...r, ...res.data } : r))
        );
      } else if (row.id.startsWith('alt-')) {
        updateMockAlertTicketStatus(row.id, '完成', 100);
        setAlertSimVersion((v) => v + 1);
      } else {
        const stages = [...TICKET_400_STAGES];
        const curIdx = Math.max(0, stages.indexOf(row.status as (typeof TICKET_400_STAGES)[number]));
        for (let i = curIdx; i < stages.length - 1; i += 1) {
          advanceHubStage('serviceManage', row.id, stages);
        }
      }
      pushToast(`已核验恢复并结单 ${row.code}`, 'success');
    } catch {
      pushToast('快捷结单失败，请刷新核对', 'warning');
    } finally {
      setAdvancing(false);
    }
  };

  const handleAlertSimulated = (result: SimulateMonitorAlertResult) => {
    if (API_MODE === 'remote') {
      void list400Tickets({}, storeServiceRowsRef.current)
        .then((res) => {
          if (res.source === 'remote') setRemote400Rows(res.data.items);
        })
        .catch(() => {});
    } else {
      setAlertSimVersion((v) => v + 1);
    }
    if (result.ticketId) {
      setViewTab('400');
    }
  };

  /* ---------------- 保存 / 切换企微群绑定 ---------------- */
  const resetBindingForm = () => {
    setEditingBindingId(null);
    setBindGroupName('');
    setBindChatId('');
    setBindCustomer(customers[0]?.name || '');
    setBindProduct('深信服 AF/EDR');
    setBindChannel(remote ? '' : '企微群-VIP服务通道');
    setBindDefaultAssigneeId(serviceRules.defaultAssigneeId || '');
    setBindAutoCreate(true);
  };

  const handleSaveWecomBinding = async () => {
    if (!bindGroupName.trim()) {
      pushToast('请填写企微客户群名称', 'warning');
      return;
    }
    setSavingBinding(true);
    try {
      const selectedStaff = staffDirectory.find((s) => s.id === bindDefaultAssigneeId);
      const payload = {
        id: editingBindingId || undefined,
        chatId: bindChatId.trim(),
        customerId: customers.find(c => c.name === bindCustomer)?.id,
        groupName: bindGroupName.trim(),
        channelName: bindChannel.trim(),
        customerName: bindCustomer,
        productLine: bindProduct.trim() || '深信服安全托管',
        defaultAssigneeId: bindDefaultAssigneeId.trim(),
        defaultAssigneeName: selectedStaff?.name || '',
        autoCreate: bindAutoCreate,
      };
      const res = await apiUpsertWecomBinding(payload);
      if (res.source === 'remote') {
        setRemoteBindings((prev) => {
          const list = prev ?? wecomBindings;
          if (list.some(b => b.id === res.data.id)) {
            return list.map(b => b.id === res.data.id ? res.data : b);
          }
          return [res.data, ...list];
        });
        pushToast('企微群绑定已保存', 'success');
      } else {
        if (payload.defaultAssigneeId) {
          setMockBindingAssignees((prev) => ({
            ...prev,
            [payload.groupName]: {
              id: payload.defaultAssigneeId,
              name: payload.defaultAssigneeName,
            },
            ...(payload.id
              ? { [payload.id]: { id: payload.defaultAssigneeId, name: payload.defaultAssigneeName } }
              : {}),
          }));
        }
        syncWecomBindingToStore(payload);
      }
      resetBindingForm();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存群绑定失败', 'warning');
    } finally {
      setSavingBinding(false);
    }
  };

  const handleToggleBindingAuto = async (binding: WecomBindingItem) => {
    const updated = {
      ...binding,
      autoCreate: !binding.autoCreate,
      chatId: binding.chatId || resolveStoredWecomChatId(binding.groupName, binding.id),
      defaultAssigneeId: binding.defaultAssigneeId || '',
      defaultAssigneeName: binding.defaultAssigneeName || '',
    };
    try {
      const res = await apiUpsertWecomBinding(updated);
      if (res.source === 'remote') {
        setRemoteBindings((prev) =>
          (prev ?? wecomBindings).map((b) => (b.id === binding.id ? res.data : b))
        );
      } else {
        syncWecomBindingToStore(updated);
      }
    } catch {
      pushToast('群绑定状态未更新', 'warning');
    }
  };

  const tabOptions = useMemo(
    () => [
      { value: '400', label: '400 工单', count: tickets400.length },
      ...(mspEnabled
        ? [{ value: 'msp', label: 'MSP 托管', count: mspTickets.length }]
        : []),
      { value: 'inspection', label: '客户巡检', count: inspections.length },
      { value: 'entitlements', label: '服务包余量', count: entitlementCount },
    ],
    [tickets400.length, mspEnabled, mspTickets.length, inspections.length, entitlementCount]
  );

  // 选中客户的资产快捷选项（供手工建单/巡检选择）
  const selectedNew400Assets = useMemo(
    () => customerAssets.filter((a) => a.customerName === new400Customer),
    [customerAssets, new400Customer]
  );
  const selectedInspAssets = useMemo(
    () => customerAssets.filter((a) => a.customerName === inspCustomer),
    [customerAssets, inspCustomer]
  );

  const listFailed = viewTab === '400' ? coreFailure.tickets : viewTab === 'inspection' ? coreFailure.inspections : viewTab === 'msp' && mspFailed;
  const hasInspectionFilter = inspStatusFilter !== '全部' || Boolean(keyword.trim());
  const resetInspections = () => {
    setInspStatusFilter('全部');
    setKeyword('');
  };
  const hasMspFilter = mspStatusFilter !== '全部' || mspServiceModeFilter !== '全部' || mspHighOnly || Boolean(keyword.trim());
  const resetMsp = () => {
    setMspStatusFilter('全部');
    setMspServiceModeFilter('全部');
    setMspHighOnly(false);
    setKeyword('');
  };
  const copyNumber = async (value: string) => {
    try {
      await copyText(value);
      pushToast(`已复制 ${value}`, 'info');
    } catch {
      pushToast('复制失败，请手动复制', 'warning');
    }
  };
  const ticketCode = (value?: string) => value && value !== '—' ? (
    <button type="button" title={`复制 ${value}`} aria-label={`复制工单号 ${value}`}
      className="inline-flex min-w-0 max-w-full rounded-md hover:ring-1 hover:ring-[#C7D8FE]"
      onClick={(event) => {
        event.stopPropagation();
        void copyNumber(value);
      }}>
      <CodeChip value={value} copyable={false} />
    </button>
  ) : <span className="text-slate-500">—</span>;
  return (
    <PageShell>
      {/* 顶部 4 栏核心服务指标带（手机/平板竖屏 2×2 紧凑矩阵） */}
      <MetricBand cols={4} className="[&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4">
        <MetricTile
          label="400 售后工单"
          value={tickets400.length}
          unit="单"
          subLabel={`处理中 ${open400Count} 单`}
          icon={<Headphones className="h-3.5 w-3.5" />}
          tone="brand"
          active={viewTab === '400'}
          onClick={() => setViewTab('400')}
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        {mspEnabled ? (
          <MetricTile
            label="MSP 托管工单"
            value={mspTickets.length}
            unit="单"
            subLabel={`累计 ${totalMspHours}h · 已闭环 ${mspClosedCount}`}
            icon={<Cloud className="h-3.5 w-3.5" />}
            tone="teal"
            active={viewTab === 'msp'}
            onClick={() => setViewTab('msp')}
            className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
          />
        ) : (
          <MetricTile
            label="工单闭环率"
            value={
              tickets400.length > 0
                ? `${Math.round((closed400Count / tickets400.length) * 100)}%`
                : '0%'
            }
            subLabel={`已闭环 ${closed400Count} / ${tickets400.length} 单`}
            progress={
              tickets400.length > 0 ? Math.round((closed400Count / tickets400.length) * 100) : 0
            }
            icon={<Activity className="h-3.5 w-3.5" />}
            tone="teal"
            onClick={() => setViewTab('400')}
            className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
          />
        )}
        {wecomEnabled ? (
          <MetricTile
            label="企微截图建单"
            value={wecomCount}
            unit="单"
            subLabel={`已绑定 ${wecomBindings.length} 个客户群`}
            icon={<Camera className="h-3.5 w-3.5" />}
            tone="emerald"
            onClick={() => {
              setViewTab('400');
              openScreenshot();
            }}
            className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
          />
        ) : (
          <MetricTile
            label="客户定期巡检"
            value={inspections.length}
            unit="单"
            subLabel={`已完成 ${inspCompletedCount} 单 · 均分 ${inspAvgScore}`}
            icon={<ClipboardCheck className="h-3.5 w-3.5" />}
            tone="emerald"
            active={viewTab === 'inspection'}
            onClick={() => setViewTab('inspection')}
            className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
          />
        )}
        {wecomEnabled ? (
          <MetricTile
            label="客户定期巡检"
            value={inspections.length}
            unit="单"
            subLabel={`已完成 ${inspCompletedCount} 单`}
            icon={<ClipboardCheck className="h-3.5 w-3.5" />}
            tone="amber"
            active={viewTab === 'inspection'}
            onClick={() => setViewTab('inspection')}
            className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
          />
        ) : (
          <MetricTile
            label="待受理工单"
            value={tickets400.filter(row => row.status === '启动').length}
            unit="单"
            subLabel="等待响应分派"
            icon={<Clock className="h-3.5 w-3.5" />}
            tone="amber"
            className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
          />
        )}
      </MetricBand>

      {/* 分段切换与操作工具条（手机紧凑多端交互，平板/桌面保持单行零退化） */}
      <FilterToolbar>
        {/* 手机端（<768px）精简双行工具条（首屏即见工单，零孤立第三行） */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="-mx-0.5 min-w-0 flex-1 overflow-x-auto px-0.5 no-scrollbar">
              <SegmentedTabs
                layoutId="svc-hub-tabs-mobile"
                value={viewTab}
                onChange={(v) => {
                  setViewTab(v as ViewTab);
                  setSortState(null);
                }}
                options={[
                  { value: '400', label: '400', count: tickets400.length },
                  ...(mspEnabled
                    ? [{ value: 'msp', label: 'MSP', count: mspTickets.length }]
                    : []),
                  { value: 'inspection', label: '巡检', count: inspections.length },
                  { value: 'entitlements', label: '服务包', count: entitlementCount },
                ]}
                className="!flex-nowrap w-max"
              />
            </div>

            {viewTab === '400' && (
              <button
                type="button"
                onClick={() => {
                  setNew400Customer('');
                  setNew400Title('');
                  setNew400Sn('');
                  setNew400Desc('');
                  setNew400Priority('常规');
                  setNew400Brand('深信服');
                  setNew400Owner(user?.name || '');
                  setCreate400Open(true);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[9px] bg-[#2356D8] px-3 text-xs font-semibold text-white active:bg-[#1B44B0]"
              >
                <span>+ 建单</span>
              </button>
            )}
            {viewTab === 'msp' && mspEnabled && (
              <button
                type="button"
                onClick={() => {
                  setMspCustomer('');
                  setMspTitle('');
                  setMspSeverity('高危');
                  setMspCategory('威胁处置');
                  setMspModalOpen(true);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[9px] bg-[#2356D8] px-3 text-xs font-semibold text-white active:bg-[#1B44B0]"
              >
                <span>+ 派发</span>
              </button>
            )}
            {viewTab === 'inspection' && (
              <button
                type="button"
                onClick={() => {
                  setInspCustomer('');
                  setInspTitle('');
                  setInspSummary('');
                  setInspDate(getTodayStr());
                  setInspOwner(user?.name || '');
                  setInspMode('现场巡检');
                  setInspBrand('深信服');
                  setInspSn('');
                  setCreateInspOpen(true);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[9px] bg-[#2356D8] px-3 text-xs font-semibold text-white active:bg-[#1B44B0]"
              >
                <span>+ 巡检</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder={
                viewTab === 'msp'
                  ? '搜 MSP 单号 / 客户 / 工程师'
                  : viewTab === 'inspection'
                  ? '搜巡检单号 / 客户 / 原厂'
                  : viewTab === 'entitlements'
                  ? '搜客户 / 服务包 / 合同号'
                  : '搜工单号 / 客户 / SN'
              }
              widthClass="w-full"
              className="min-w-0 flex-1"
            />

            {viewTab === '400' && (
              <>
                <button
                  type="button"
                  onClick={() => setAlertSimOpen(true)}
                  className="oa-btn-ghost h-8 shrink-0 whitespace-nowrap px-2 text-[11px]"
                  title="告警收敛演练"
                >
                  <BellRing className="h-3.5 w-3.5 text-[#D97706]" />
                  <span>演练</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    snAttempt.current++;
                    setSnSearching(false);
                    setSnQuery('');
                    setRemoteSnLookup(null);
                    setSnTicketTitle('');
                    setSnTicketPriority('高优');
                    setSnModalOpen(true);
                  }}
                  className="oa-btn-ghost h-8 shrink-0 whitespace-nowrap px-2 text-[11px]"
                  title="SN 码反查"
                >
                  <Search className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>SN</span>
                </button>
                {wecomEnabled && (
                  <>
                    <button
                      type="button"
                      onClick={openScreenshot}
                      className="oa-btn-export h-8 shrink-0 whitespace-nowrap px-2 text-[11px]"
                      title="企微截图建单"
                    >
                      <Camera className="h-3.5 w-3.5 text-[#059669]" />
                      <span>截图建单</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetBindingForm();
                        setBindingModalOpen(true);
                      }}
                      className="oa-btn-transfer h-8 shrink-0 whitespace-nowrap px-2 text-[11px]"
                      title={`企微群绑定 (${wecomBindings.length})`}
                    >
                      <Link2 className="h-3.5 w-3.5 text-[#0284C7]" />
                      <span className="tabular-nums">{wecomBindings.length}</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* 平板两行右对齐 / 桌面单行完整工具条（零退化） */}
        <div className="hidden flex-wrap items-center justify-between gap-2 md:flex xl:flex-nowrap">
          <SegmentedTabs
            layoutId="svc-hub-tabs"
            value={viewTab}
            onChange={(v) => {
              setViewTab(v as ViewTab);
              setSortState(null);
            }}
            options={tabOptions}
            className="shrink-0"
          />

          <div className="flex w-full items-center gap-1.5 xl:w-auto xl:shrink-0 xl:flex-nowrap">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder={
                viewTab === 'msp'
                  ? '搜索 MSP 单号 / 客户 / 工程师'
                  : viewTab === 'inspection'
                  ? '搜索巡检单号 / 客户 / 原厂'
                  : viewTab === 'entitlements'
                  ? '搜索客户 / 服务包 / 合同号'
                  : '搜索工单号 / 客户 / SN 码'
              }
              widthClass="w-full xl:w-56"
              className="min-w-0 flex-1 xl:flex-none"
            />

            {viewTab === '400' && (
              <button
                type="button"
                onClick={() => setAlertSimOpen(true)}
                className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
              >
                <BellRing className="h-3.5 w-3.5 text-[#D97706]" />
                告警演练
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                snAttempt.current++;
                setSnSearching(false);
                setSnQuery('');
                setRemoteSnLookup(null);
                setSnTicketTitle('');
                setSnTicketPriority('高优');
                setSnModalOpen(true);
              }}
              className="oa-btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
            >
              <Search className="h-3.5 w-3.5 text-[#2356D8]" />
              SN 反查
            </button>

            {wecomEnabled && viewTab === '400' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    resetBindingForm();
                    setBindingModalOpen(true);
                  }}
                  className="oa-btn-transfer h-8 whitespace-nowrap px-2.5 text-xs"
                >
                  <Link2 className="h-3.5 w-3.5 text-[#0284C7]" />
                  群绑定 ({wecomBindings.length})
                </button>
                <button
                  type="button"
                  onClick={openScreenshot}
                  className="oa-btn-export h-8 whitespace-nowrap px-2.5 text-xs"
                >
                  <Camera className="h-3.5 w-3.5 text-[#059669]" />
                  截图建单
                </button>
              </>
            )}

            {viewTab === '400' && (
              <button
                type="button"
                onClick={() => {
                  setNew400Customer('');
                  setNew400Title('');
                  setNew400Sn('');
                  setNew400Desc('');
                  setNew400Priority('常规');
                  setNew400Brand('深信服');
                  setNew400Owner(user?.name || '');
                  setCreate400Open(true);
                }}
                className="oa-btn-create h-8 whitespace-nowrap text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新建工单
              </button>
            )}

            {viewTab === 'msp' && mspEnabled && (
              <button
                type="button"
                onClick={() => setMspModalOpen(true)}
                className="oa-btn-create h-8 whitespace-nowrap text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                派发技术支持
              </button>
            )}

            {viewTab === 'inspection' && (
              <button
                type="button"
                onClick={() => {
                  setInspCustomer('');
                  setInspTitle('');
                  setInspSummary('');
                  setInspDate(getTodayStr());
                  setInspOwner(user?.name || '');
                  setInspMode('现场巡检');
                  setInspBrand('深信服');
                  setInspSn('');
                  setCreateInspOpen(true);
                }}
                className="oa-btn-create h-8 whitespace-nowrap text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新建巡检
              </button>
            )}
          </div>
        </div>
      </FilterToolbar>

      {listFailed && (
        <div role="alert" className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-[#92400E] sm:mx-4 lg:mx-6">
          <span>{viewTab === 'inspection' ? '巡检记录' : '工单列表'}未能更新</span>
          <button type="button" className="oa-btn-subtle min-h-8" onClick={() => {
            if (viewTab === 'msp') setMspRetry((n) => n + 1);
            else setCoreRetry((n) => n + 1);
          }}>重试</button>
        </div>
      )}
      {/* 主业务数据视图（带空间平滑切换动效） */}
      <AnimatePresence mode="wait">
        {viewTab === '400' && (
          <motion.div
            key="tab-400"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <DataTableCard>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2 md:flex-wrap md:px-4">
                <div className="-mx-1 min-w-0 flex-1 overflow-x-auto px-1 no-scrollbar md:mx-0 md:flex-none md:overflow-visible md:px-0">
                  <FilterPillGroup
                    layoutId="svc-400-status"
                    value={statusFilter400}
                    onChange={(v) => setStatusFilter400(v as typeof statusFilter400)}
                    className="!flex-nowrap w-max md:w-auto md:!flex-wrap"
                    options={[
                      { value: '全部', label: '全部', count: tickets400.length },
                      { value: '处理中', label: '处理中', count: open400Count },
                      { value: '已完成', label: '已完成', count: closed400Count },
                    ]}
                  />
                </div>

                {(sla400Stats.overdue > 0 || sla400Stats.soon > 0 || slaFilter400 !== 'all') && (
                  <div className="order-last flex w-full flex-wrap items-center gap-1.5 md:order-none md:w-auto">
                    {(sla400Stats.overdue > 0 || slaFilter400 === 'overdue') && (
                      <button
                        type="button"
                        aria-pressed={slaFilter400 === 'overdue'}
                        onClick={() =>
                          setSlaFilter400((cur) => (cur === 'overdue' ? 'all' : 'overdue'))
                        }
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition active:scale-[0.98] ${
                          slaFilter400 === 'overdue'
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        <span>SLA 超期 ({sla400Stats.overdue})</span>
                      </button>
                    )}
                    {(sla400Stats.soon > 0 || slaFilter400 === 'soon') && (
                      <button
                        type="button"
                        aria-pressed={slaFilter400 === 'soon'}
                        onClick={() =>
                          setSlaFilter400((cur) => (cur === 'soon' ? 'all' : 'soon'))
                        }
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold tabular-nums transition active:scale-[0.98] ${
                          slaFilter400 === 'soon'
                            ? 'bg-[#D97706] text-white'
                            : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200 hover:bg-amber-100'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        <span>SLA 临期 ({sla400Stats.soon})</span>
                      </button>
                    )}
                  </div>
                )}

                {/* 手机端紧凑来源下拉（与状态筛选同行，省出整行首屏空间） */}
                <select
                  aria-label="报障来源筛选"
                  value={sourceFilter400}
                  onChange={(e) => setSourceFilter400(e.target.value)}
                  className="h-[30px] shrink-0 rounded-lg border border-[#D8E1EE] bg-white px-2 text-[11.5px] font-medium text-slate-700 outline-none focus:border-[#2356D8] md:hidden"
                >
                  <option value="全部">全部来源</option>
                  <option value="400热线">400热线</option>
                  {wecomEnabled && <option value="企业微信群截图">企微截图</option>}
                  {mspEnabled && <option value="MSP平台联动">MSP 联动</option>}
                </select>

                <div className="hidden flex-wrap items-center gap-1.5 text-xs md:flex">
                  {(['全部', '400热线', ...(wecomEnabled ? ['企业微信群截图'] : []), ...(mspEnabled ? ['MSP平台联动'] : [])] as const).map(
                    (src) => {
                      const active = sourceFilter400 === src;
                      const label =
                        src === '全部'
                          ? '全部来源'
                          : src === '企业微信群截图'
                          ? '企微截图'
                          : src === 'MSP平台联动'
                          ? 'MSP 联动'
                          : src;
                      return (
                        <button
                          key={src}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSourceFilter400(src)}
                          className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                            active
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* 手机端（<768px）400 工单精工卡片流（紧凑全宽标签行 + SLA 倒计时 + 来源徽章 + SN 胶囊 + 快速派单/结单） */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {filtered400.length === 0 ? (
                  remote && remoteCoreLoading && remote400Rows === null ? (
                    <div className="divide-y divide-[#EDF2F7]" aria-busy="true">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="space-y-2.5 bg-white px-3.5 py-3">
                          <div className="flex items-start justify-between gap-2">
                            <span className="oa-skeleton h-4 w-3/5 rounded" />
                            <span className="oa-skeleton h-5 w-16 rounded-full" />
                          </div>
                          <span className="oa-skeleton block h-11 w-full rounded-lg" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-12 text-center text-xs text-slate-400">
                      <div>暂无匹配的 400 售后工单</div>
                      {(statusFilter400 !== '全部' || sourceFilter400 !== '全部' || slaFilter400 !== 'all' || keyword) && (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter400('全部');
                            setSourceFilter400('全部');
                            setSlaFilter400('all');
                            setKeyword('');
                          }}
                          className="oa-btn-ghost mt-3 h-8 px-3 text-xs active:scale-[0.98]"
                        >
                          重置筛选
                        </button>
                      )}
                    </div>
                  )
                ) : (
                  isMobile && filtered400.map((row: HubRow) => {
                    const linkedAsset = row.snCode
                      ? assetBySnMap.get(row.snCode.toLowerCase())
                      : undefined;
                    const warranty = linkedAsset
                      ? evaluateAssetWarranty(linkedAsset, undefined, serviceRules.warrantyNoticeDays)
                      : null;
                    const replyCount = row.wecomReplies?.length || 0;
                    const sla = resolveRealTicketSlaBadge(row as Ticket400Row, slaNowMs, serviceRules);
                    const curIdx = TICKET_400_STAGES.indexOf(
                      row.status as (typeof TICKET_400_STAGES)[number]
                    );
                    const isLastStepBeforeClose =
                      curIdx >= 0 && curIdx === TICKET_400_STAGES.length - 2;

                    return (
                      <div
                        key={row.id}
                        onClick={() => setActiveRowId(row.id)}
                        className="bg-white px-3.5 py-3 text-xs transition-colors active:bg-[#F5F8FF]"
                      >
                        {/* 顶行：工单标题 + SLA 倒计时徽章 */}
                        <div className="flex items-start justify-between gap-2">
                          <button type="button" aria-haspopup="dialog" className="max-w-full rounded text-left hover:text-[#2356D8] min-w-0 flex-1 line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                            {row.title}
                          </button>
                          <div className="shrink-0">
                            <SlaBadge
                              tone={sla.tone}
                              label={sla.label}
                              value={sla.value}
                              compact
                            />
                          </div>
                        </div>

                        {/* 全宽精炼标签行：编号 + 原厂 + 来源 + SN 胶囊 + 过保预警 */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {ticketCode(row.code)}
                          {row.brand && (
                            <VendorLogo brand={row.brand} size="xs" variant="pill" />
                          )}
                          <StatusBadge value={row.ticketSource || '400热线'} />
                          {wecomEnabled && replyCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                              <MessageSquare className="h-2.5 w-2.5" />
                              {replyCount}
                            </span>
                          )}
                          {row.snCode && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-600">
                              <span className="text-slate-400">SN</span>
                              <span>{row.snCode}</span>
                            </span>
                          )}
                          {warranty?.isExpired && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-amber-200">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              已过保
                            </span>
                          )}
                          <TicketAlertBadges
                            mergedAlertCount={(row as Ticket400Row).mergedAlertCount}
                            autoRecovered={(row as Ticket400Row).autoRecovered}
                          />
                        </div>

                        {/* 中区：客户与进度微条 */}
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-slate-800">{row.customer}</div>
                            <div className="mt-1 flex items-center gap-1.5">
                              <StatusBadge value={row.status} />
                              <ProgressBar value={row.progress || 25} widthClass="w-14" />
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                            {row.date.slice(5)}
                          </span>
                        </div>

                        {/* 底行：工程师 + 快速派单 / 结单操作 */}
                        <div
                          className="mt-2 flex items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <AvatarChip name={row.owner} showName size="sm" />
                          <div className="flex items-center gap-1.5">
                            {row.status !== '完成' && mspEnabled && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMspCustomer(row.customer);
                                  setMspTitle(`[400联动] ${row.title}`);
                                  setMspModalOpen(true);
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D8E1EE] bg-white px-2.5 text-[11px] font-semibold text-slate-700 active:bg-[#EEF3FF]"
                              >
                                <Send className="h-3 w-3 text-[#2356D8]" />
                                派单
                              </button>
                            )}
                            {row.status !== '完成' && curIdx >= 0 ? (
                              <button
                                type="button"
                                disabled={advancing}
                                onClick={() => void handleAdvanceRowStage(row)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] active:bg-[#E0E9FF] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {isLastStepBeforeClose ? '结单' : '推进'}
                              </button>
                            ) : (
                              <ActionPill
                                onClick={() => setActiveRowId(row.id)}
                                className="min-h-[32px] px-3"
                              >
                                <span>详情</span>
                              </ActionPill>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* 平板列分层（768/1024px 绝不裁切「操作」）& 桌面全量表 */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full xl:min-w-[840px] text-xs">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap py-2.5 pl-4 pr-2">工单编号与标题</th>
                      <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">报障来源</th>
                      <th className="whitespace-nowrap px-2 py-2.5">客户与设备 SN</th>
                      <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">工程师</th>
                      <th className="whitespace-nowrap px-2 py-2.5">阶段进度</th>
                      <SortableTh
                        label="受理日期"
                        sortKey="date"
                        sortState={sortState}
                        onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                        className="hidden px-2 xl:table-cell"
                      />
                      <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered400.length === 0 ? (
                      remote && remoteCoreLoading && remote400Rows === null ? (
                        <TableSkeletonRows cols={7} rows={6} />
                      ) : (
                        <TableEmptyState
                          colSpan={7}
                          title="暂无匹配的 400 售后工单"
                          onReset={
                            statusFilter400 !== '全部' || sourceFilter400 !== '全部' || slaFilter400 !== 'all' || keyword
                              ? () => {
                                  setStatusFilter400('全部');
                                  setSourceFilter400('全部');
                                  setSlaFilter400('all');
                                  setKeyword('');
                                }
                              : undefined
                          }
                        />
                      )
                    ) : (
                      !isMobile && filtered400.map((row: HubRow) => {
                        const linkedAsset = row.snCode
                          ? assetBySnMap.get(row.snCode.toLowerCase())
                          : undefined;
                        const warranty = linkedAsset ? evaluateAssetWarranty(linkedAsset) : null;
                        const replyCount = row.wecomReplies?.length || 0;

                        return (
                          <tr
                            key={row.id}
                            onClick={() => setActiveRowId(row.id)}
                            className="oa-row group cursor-pointer"
                          >
                            <td className="max-w-[220px] py-2.5 pl-4 pr-2 xl:max-w-[250px]">
                              <button type="button" aria-haspopup="dialog"
                                className="max-w-full rounded text-left hover:text-[#2356D8] truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                                title={row.title}
                              >
                                {row.title}
                              </button>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {ticketCode(row.code)}
                                {row.brand && (
                                  <VendorLogo brand={row.brand} size="xs" variant="pill" />
                                )}
                                <span className="lg:hidden">
                                  <StatusBadge value={row.ticketSource || '400热线'} />
                                </span>
                                <TicketAlertBadges
                                  mergedAlertCount={(row as Ticket400Row).mergedAlertCount}
                                  autoRecovered={(row as Ticket400Row).autoRecovered}
                                />
                              </div>
                            </td>
                            <td className="hidden max-w-[155px] px-2 py-2.5 lg:table-cell xl:max-w-[210px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge value={row.ticketSource || '400热线'} />
                                {wecomEnabled && replyCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]">
                                    <MessageSquare className="h-2.5 w-2.5" />
                                    {replyCount}
                                  </span>
                                )}
                              </div>
                              {wecomEnabled && row.wecomGroupName && (
                                <div
                                  className="mt-1 truncate text-[11px] text-slate-600"
                                  title={row.wecomGroupName}
                                >
                                  {row.wecomGroupName}
                                </div>
                              )}
                              {wecomEnabled && row.wecomIssuePoint && (
                                <div
                                  className="truncate text-[10.5px] text-[#0F8A5F]"
                                  title={row.wecomIssuePoint}
                                >
                                  {row.wecomIssuePoint}
                                </div>
                              )}
                            </td>
                            <td className="max-w-[165px] px-2 py-2.5 xl:max-w-[200px]">
                              <div
                                className="truncate font-medium text-slate-800"
                                title={row.customer}
                              >
                                {row.customer}
                              </div>
                              {row.snCode && (
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                  <span className="truncate font-mono text-[10.5px] text-slate-400">
                                    SN: {row.snCode}
                                  </span>
                                  {warranty?.isExpired && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-amber-200">
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      已过保
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">
                              <AvatarChip name={row.owner} showName size="sm" />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge value={row.status} />
                                {(() => {
                                  const rowSla = resolveRealTicketSlaBadge(
                                    row as Ticket400Row,
                                    slaNowMs,
                                    serviceRules
                                  );
                                  return (
                                    <SlaBadge
                                      tone={rowSla.tone}
                                      label={rowSla.label}
                                      value={rowSla.value}
                                      compact
                                    />
                                  );
                                })()}
                                <span className="hidden xl:inline-flex">
                                  <ProgressBar value={row.progress || 25} widthClass="w-10" />
                                </span>
                              </div>
                            </td>
                            <td className="hidden whitespace-nowrap px-2 py-2.5 tabular-nums text-slate-400 xl:table-cell">
                              {row.date.slice(5)}
                            </td>
                            <td
                              className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <ActionPill onClick={() => setActiveRowId(row.id)}>
                                <span>详情</span>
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
                total={tickets400.length}
                filteredTotal={filtered400.length}
                summaryMetrics={[
                  { label: '处理中', value: `${open400Count} 单`, tone: 'brand' },
                  { label: '已闭环', value: `${closed400Count} 单`, tone: 'emerald' },
                ]}
              />
            </DataTableCard>
          </motion.div>
        )}

        {viewTab === 'msp' && mspEnabled && (
          <motion.div
            key="tab-msp"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <DataTableCard>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2 md:px-5">
                <div className="relative min-w-0 max-w-full basis-full md:basis-auto">
                  <div className="-mx-1 overflow-x-auto px-1 pr-6 no-scrollbar md:mx-0 md:overflow-visible md:px-0 md:pr-0">
                    <FilterPillGroup
                      layoutId="svc-msp-status"
                      value={mspStatusFilter}
                      onChange={(v) => setMspStatusFilter(v as typeof mspStatusFilter)}
                      className="!flex-nowrap w-max [&>button]:!px-2 md:w-auto md:!flex-wrap md:[&>button]:!px-2.5"
                      options={[
                        { value: '全部', label: '全部', count: mspTickets.length },
                        ...(['待派发', '待响应', '处理中', '已闭环'] as const).map(status => ({
                          value: status, label: status, count: mspTickets.filter(t => t.status === status).length,
                        })),
                      ]}
                    />
                  </div>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[#FAFBFD] to-transparent md:hidden"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <select
                    aria-label="按服务方式筛选"
                    value={mspServiceModeFilter}
                    onChange={(e) => setMspServiceModeFilter(e.target.value as '全部' | MspServiceMode)}
                    className="h-[30px] rounded-lg border border-[#D8E1EE] bg-white px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8]"
                  >
                    <option value="全部">全部方式</option>
                    <option value="远程">远程</option>
                    <option value="上门">上门</option>
                    <option value="驻场">驻场</option>
                  </select>
                  <button
                    type="button"
                    aria-pressed={mspHighOnly}
                    onClick={() => setMspHighOnly((v) => !v)}
                    className={`inline-flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-semibold transition sm:px-2.5 ${
                      mspHighOnly
                        ? 'border-rose-300 bg-rose-50 text-[#BE123C]'
                        : 'border-[#D8E1EE] bg-white text-slate-600 hover:border-rose-200 hover:text-[#BE123C]'
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    <span className="sm:hidden">仅高危</span>
                    <span className="hidden sm:inline">仅看紧急/高危</span>
                  </button>
                </div>
              </div>

              {/* 手机端（<768px）MSP 托管工单卡片流 */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {remote && mspLoading && remoteMspRows === null ? (
                  <div role="status" className="px-4 py-8 text-center text-xs text-slate-500">正在加载 MSP 工单</div>
                ) : filteredMsp.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-slate-500">
                    暂无匹配的 MSP 托管工单
                    {hasMspFilter && <button type="button" onClick={resetMsp} className="oa-btn-ghost mx-auto mt-3 block min-h-9 text-xs">重置筛选</button>}
                  </div>
                ) : (
                  isMobile && filteredMsp.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => setActiveMspTicket(t)}
                      className="bg-white px-3.5 py-3.5 text-xs transition-colors active:bg-[#F5F8FF]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <button type="button" aria-haspopup="dialog" className="max-w-full rounded text-left hover:text-[#2356D8] line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                            {t.title}
                          </button>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {ticketCode(t.mspTicketNo)}
                            <MspBadge tenantCode={t.customerCode} compact />
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                              {t.category}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <StatusBadge value={t.severity} />
                          <StatusBadge value={t.status} />
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 tabular-nums">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-800">{t.customerName}</div>
                          <div className="truncate text-[10.5px] text-slate-500">
                            {channelEnabled ? `${t.channelName || '直客托管'} · ` : ''}{t.serviceMode || '远程'} · SN {t.assetSn || '—'}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end">
                          <span className="font-bold text-[#2356D8]">
                            {(t.actualManDays ?? Number((t.workHours / 8).toFixed(2))).toFixed(1)}/{(t.plannedManDays ?? 0.5).toFixed(1)} 人天
                          </span>
                          <span className="text-[10.5px] text-slate-400">{t.createdAt}</span>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <AvatarChip name={t.engineer} showName size="sm" />
                        <ActionPill
                          onClick={() => setActiveMspTicket(t)}
                          className="min-h-[32px] px-3"
                        >
                          <span>详情</span>
                        </ActionPill>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* 平板列分层 & 桌面全量表 */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full xl:min-w-[1020px] text-xs">
                  <thead>
                    <tr>
                      <th className="py-2.5 pl-4 pr-2.5 lg:pl-5 lg:pr-3">MOP 工单号与标题</th>
                      <th className="px-2.5 py-2.5 lg:px-3">{channelEnabled ? '关联渠道 / 客户' : '关联客户'}</th>
                      <th className="hidden px-3 py-2.5 xl:table-cell">服务方式 / SN</th>
                      <th className="px-2.5 py-2.5 lg:px-3">级别</th>
                      <th className="hidden px-2.5 py-2.5 lg:table-cell lg:px-3">工程师</th>
                      <SortableTh
                        label="投入人天"
                        sortKey="actualManDays"
                        sortState={sortState}
                        onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                        align="right"
                        className="px-2.5 lg:px-3"
                      />
                      <th className="px-2.5 py-2.5 lg:px-3">状态</th>
                      <SortableTh
                        label="创建时间"
                        sortKey="createdAt"
                        sortState={sortState}
                        onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                        align="right"
                        className="hidden pl-3 pr-5 xl:table-cell"
                      />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMsp.length === 0 ? (
                      remote && mspLoading && remoteMspRows === null ? (
                        <TableSkeletonRows cols={8} rows={5} />
                      ) : (
                        <TableEmptyState
                          colSpan={8}
                          title="暂无匹配的 MOP 技术支持工单"
                        onReset={hasMspFilter ? resetMsp : undefined}
                        />
                      )
                    ) : (
                      !isMobile && filteredMsp.map((t) => (
                        <tr
                          key={t.id}
                          onClick={() => setActiveMspTicket(t)}
                          className="oa-row group cursor-pointer"
                        >
                          <td className="max-w-[230px] py-3 pl-4 pr-2.5 xl:max-w-[280px] lg:pl-5 lg:pr-3">
                            <button type="button" aria-haspopup="dialog"
                              className="max-w-full rounded text-left hover:text-[#2356D8] truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                              title={t.title}
                            >
                              {t.title}
                            </button>
                            <div className="mt-1 flex items-center gap-1.5">
                              {ticketCode(t.mspTicketNo)}
                              <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] text-slate-600">
                                {t.category}
                              </span>
                            </div>
                          </td>
                          <td className="max-w-[220px] px-2.5 py-3 lg:px-3">
                            {channelEnabled ? (
                              <>
                                <div className="truncate font-semibold text-slate-900" title={t.channelName}>
                                  {t.channelName || '直客托管'}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-500" title={t.customerName}>
                                  {t.customerName}
                                </div>
                              </>
                            ) : (
                              <div className="truncate font-semibold text-slate-900" title={t.customerName}>
                                {t.customerName}
                              </div>
                            )}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-3 xl:table-cell">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                                {t.serviceMode || '远程'}
                              </span>
                              {t.productLine && (
                                <VendorLogo
                                  brand={
                                    t.productLine.includes('华为')
                                      ? '华为'
                                      : t.productLine.includes('IP-guard')
                                      ? 'IP-guard'
                                      : t.productLine.includes('长亭')
                                      ? '长亭'
                                      : t.productLine.includes('文亭')
                                      ? '文亭'
                                      : '深信服'
                                  }
                                  size="xs"
                                  variant="glyph"
                                />
                              )}
                              <span className="text-[11px] text-slate-500">{t.productLine || '安全网关'}</span>
                            </div>
                            <div className="mt-1 font-mono text-[10.5px] text-slate-400">
                              SN: {t.assetSn || '—'}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 lg:px-3">
                            <StatusBadge value={t.severity} />
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 lg:table-cell lg:px-3">
                            <AvatarChip name={t.engineer} showName size="sm" />
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums lg:px-3">
                            <div className="font-bold text-[#2356D8]">
                              {(t.actualManDays ?? Number((t.workHours / 8).toFixed(2))).toFixed(1)} / {(t.plannedManDays ?? 0.5).toFixed(1)} 人天
                            </div>
                            <div className="text-[10.5px] text-slate-400">{t.workHours.toFixed(1)} h</div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-3 lg:px-3">
                            <StatusBadge value={t.status} />
                          </td>
                          <td className="hidden whitespace-nowrap py-3 pl-3 pr-5 text-right tabular-nums text-slate-400 xl:table-cell">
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
                    label: '实际投入人天',
                    value: `${filteredMsp.reduce((s, t) => s + (t.actualManDays ?? Number((t.workHours / 8).toFixed(2))), 0).toFixed(1)} 人天`,
                    tone: 'brand',
                  },
                  {
                    label: '累计核定工时',
                    value: `${filteredMsp.reduce((s, t) => s + t.workHours, 0).toFixed(1)} h`,
                    tone: 'default',
                  },
                  {
                    label: '已闭环',
                    value: `${filteredMsp.filter((t) => t.status === '已闭环').length} 单`,
                    tone: 'emerald',
                  },
                ]}
              />
            </DataTableCard>
          </motion.div>
        )}

        {viewTab === 'inspection' && (
          <motion.div
            key="tab-inspection"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <DataTableCard>
              <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2 md:px-4">
                <div className="-mx-1 min-w-0 flex-1 overflow-x-auto px-1 no-scrollbar md:mx-0 md:flex-none md:overflow-visible md:px-0">
                  <FilterPillGroup
                    layoutId="svc-insp-status"
                    value={inspStatusFilter}
                    onChange={(v) => setInspStatusFilter(v as typeof inspStatusFilter)}
                    className="!flex-nowrap w-max md:w-auto md:!flex-wrap"
                    options={[
                      { value: '全部', label: '全部', count: inspections.length },
                      {
                        value: '进行中',
                        label: '进行中',
                        count: Math.max(0, inspections.length - inspCompletedCount),
                      },
                      { value: '已完成', label: '已完成', count: inspCompletedCount },
                    ]}
                  />
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-[#C7D8FE] sm:px-2.5 sm:text-[11px]">
                  <Shield className="h-3 w-3" />
                  <span className="sm:hidden">均分 {inspAvgScore}</span>
                  <span className="hidden sm:inline">平均健康度 {inspAvgScore} 分</span>
                </span>
              </div>

              {/* 手机端（<768px）客户巡检卡片流 */}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {remote && remoteCoreLoading && remoteInspectionRows === null ? (
                  <div role="status" className="px-4 py-8 text-center text-xs text-slate-500">正在加载巡检记录</div>
                ) : filteredInspections.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-slate-500">
                    暂无匹配的客户巡检记录
                    {hasInspectionFilter && <button type="button" onClick={resetInspections} className="oa-btn-ghost mx-auto mt-3 block min-h-9 text-xs">重置筛选</button>}
                  </div>
                ) : (
                  isMobile && filteredInspections.map((row) => {
                    const mode = extractInspectMode(row);
                    const score = extractHealthScore(row);
                    return (
                      <div
                        key={row.id}
                        onClick={() => setActiveRowId(row.id)}
                        className="bg-white px-3.5 py-3.5 text-xs transition-colors active:bg-[#F5F8FF]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <button type="button" aria-haspopup="dialog" className="max-w-full rounded text-left hover:text-[#2356D8] line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                              {row.title}
                            </button>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {ticketCode(row.code)}
                              {row.brand && (
                                <VendorLogo brand={row.brand} size="xs" variant="pill" />
                              )}
                              <span className="inline-flex items-center rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-slate-200/80">
                                {mode}
                              </span>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <StatusBadge value={row.status} />
                            {score !== null && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200/80">
                                健康 {score}分
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-slate-800">{row.customer}</div>
                            {row.snCode && (
                              <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                                SN: {row.snCode}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                            <ProgressBar value={row.progress || 25} widthClass="w-14" />
                            <span className="text-[10.5px] text-slate-400">{row.date}</span>
                          </div>
                        </div>

                        <div
                          className="mt-2.5 flex items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <AvatarChip name={row.owner} showName size="sm" />
                          <div className="flex items-center gap-1.5">
                            {row.status !== '完成' && (
                              <button
                                type="button"
                                disabled={advancing}
                                onClick={() => void handleAdvanceRowStage(row)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] active:bg-[#E0E9FF] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                推进
                              </button>
                            )}
                            <ActionPill
                              onClick={() => setActiveRowId(row.id)}
                              className="min-h-[32px] px-3"
                            >
                              <span>详情</span>
                            </ActionPill>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* 平板列分层 & 桌面全量表 */}
              <div className="hidden overflow-x-auto md:block">
                <table className="oa-table w-full xl:min-w-[820px] text-xs">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap py-2.5 pl-4 pr-2">巡检单号与主题</th>
                      <th className="whitespace-nowrap px-2 py-2.5">客户与设备</th>
                      <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">巡检方式</th>
                      <th className="whitespace-nowrap px-2 py-2.5">巡检工程师</th>
                      <th className="whitespace-nowrap px-2 py-2.5">进度与健康度</th>
                      <SortableTh
                        label="巡检日期"
                        sortKey="date"
                        sortState={sortState}
                        onSort={(k) => setSortState((prev) => cycleSort(prev, k))}
                        className="hidden px-2 xl:table-cell"
                      />
                      <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInspections.length === 0 ? (
                      remote && remoteCoreLoading && remoteInspectionRows === null ? (
                        <TableSkeletonRows cols={7} rows={5} />
                      ) : (
                        <TableEmptyState onReset={hasInspectionFilter ? resetInspections : undefined} colSpan={7} title="暂无匹配的客户巡检记录" />
                      )
                    ) : (
                      !isMobile && filteredInspections.map((row) => {
                        const mode = extractInspectMode(row);
                        const score = extractHealthScore(row);
                        return (
                          <tr
                            key={row.id}
                            onClick={() => setActiveRowId(row.id)}
                            className="oa-row group cursor-pointer"
                          >
                            <td className="max-w-[220px] py-2.5 pl-4 pr-2 xl:max-w-[260px]">
                              <button type="button" aria-haspopup="dialog"
                                className="max-w-full rounded text-left hover:text-[#2356D8] truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                                title={row.title}
                              >
                                {row.title}
                              </button>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {ticketCode(row.code)}
                                {row.brand && (
                                  <VendorLogo brand={row.brand} size="xs" variant="pill" />
                                )}
                              </div>
                            </td>
                            <td className="max-w-[170px] px-2 py-2.5 xl:max-w-[200px]">
                              <div className="truncate font-medium text-slate-800">
                                {row.customer}
                              </div>
                              {row.snCode && (
                                <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                                  SN: {row.snCode}
                                </div>
                              )}
                            </td>
                            <td className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">
                              <span className="inline-flex items-center rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200/80">
                                {mode}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <AvatarChip name={row.owner} showName size="sm" />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5">
                              <div className="flex items-center gap-2">
                                <StatusBadge value={row.status} />
                                <span className="hidden xl:inline-flex">
                                  <ProgressBar value={row.progress || 25} widthClass="w-10" />
                                </span>
                                {score !== null && (
                                  <span className="font-semibold tabular-nums text-[#0F8A5F]">
                                    {score}分
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="hidden whitespace-nowrap px-2 py-2.5 tabular-nums text-slate-400 xl:table-cell">
                              {row.date}
                            </td>
                            <td
                              className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <ActionPill onClick={() => setActiveRowId(row.id)}>
                                <span>详情</span>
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
                total={inspections.length}
                filteredTotal={filteredInspections.length}
                summaryMetrics={[
                  {
                    label: '已完成',
                    value: `${inspCompletedCount} / ${inspections.length} 单`,
                    tone: 'emerald',
                  },
                ]}
              />
            </DataTableCard>
          </motion.div>
        )}

        {viewTab === 'entitlements' && (
          <motion.div
            key="tab-entitlements"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <ServiceEntitlementPanel
              customers={customers.map((c) => ({ id: c.id, name: c.name }))}
              keyword={keyword}
              onCountChange={setEntitlementCount}
              onUpsellCreated={(lead) => {
                if (API_MODE !== 'remote') {
                  addLead(
                    lead.customerName,
                    '服务包余量转增购',
                    `${lead.packageName} 权益余量预警触发增购线索（${lead.leadNo}）`
                  );
                }
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================
       * 400 / 巡检工单详情抽屉
       * ====================================================================== */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => {
          setActiveRowId(null);
          setWecomReplyDraft('');
        }}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={
          activeRow ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge value={activeRow.status} />
              {activeRow.brand && <VendorLogo brand={activeRow.brand} size="xs" variant="pill" />}
              {activeRow.subGroup !== '客户巡检' && (
                <TicketAlertBadges
                  mergedAlertCount={(activeRow as Ticket400Row).mergedAlertCount}
                  autoRecovered={(activeRow as Ticket400Row).autoRecovered}
                />
              )}
            </div>
          ) : undefined
        }
        tone={
          activeRow?.subGroup === '客户巡检'
            ? 'amber'
            : activeRow?.ticketSource === '企业微信群截图'
            ? 'emerald'
            : 'brand'
        }
        widthClass="max-w-3xl"
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
        footer={
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2 pb-1 sm:pb-0">
              <div className="flex shrink-0 items-center gap-2">
                {activeRow.subGroup !== '客户巡检' && mspEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setMspCustomer(activeRow.customer);
                      setMspTitle(`[400联动] ${activeRow.title}`);
                      setActiveRowId(null);
                      setMspModalOpen(true);
                    }}
                    className="oa-btn-ghost h-9 px-2.5 text-xs sm:h-8 sm:px-3"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span className="sm:hidden">转派 MSP</span>
                    <span className="hidden sm:inline">转派至 MSP 平台</span>
                  </button>
                )}
                {activeRow.subGroup === '客户巡检' && (
                  <button
                    type="button"
                    onClick={() => {
                      const tpl =
                        WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_inspection') ||
                        WORKFLOW_TEMPLATES[0];
                      openStartWorkflow(tpl, {
                        title: `${activeRow.customer} ${activeRow.title}`,
                        customerName: activeRow.customer,
                        remark: activeRow.extra || '定期客户健康巡检报告归档',
                      });
                      setActiveRowId(null);
                    }}
                    className="oa-btn-ghost h-9 px-2.5 text-xs sm:h-8 sm:px-3"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span className="sm:hidden">报告审批</span>
                    <span className="hidden sm:inline">发起巡检报告审批</span>
                  </button>
                )}
              </div>

              {activeRow.status !== '完成' ? (() => {
                const stages: readonly string[] =
                  activeRow.subGroup === '客户巡检' ? INSPECTION_STAGES : TICKET_400_STAGES;
                const curIdx = stages.indexOf(activeRow.status);
                const nextLabel = stages[Math.min(stages.length - 1, Math.max(0, curIdx) + 1)];
                return (
                  <button
                    type="button"
                    disabled={advancing || curIdx < 0}
                    onClick={() => void handleAdvanceRowStage(activeRow)}
                    className="oa-btn-brand h-9 min-w-0 flex-1 justify-center text-xs sm:h-8 sm:flex-none sm:px-4"
                  >
                    推进至「{nextLabel}」
                  </button>
                );
              })() : (
                <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-4 w-4" />
                  已闭环归档
                </span>
              )}
            </div>
          ) : null
        }
      >
        {activeRow &&
          (() => {
            const isInsp = activeRow.subGroup === '客户巡检';
            const stages: readonly string[] = isInsp ? INSPECTION_STAGES : TICKET_400_STAGES;
            const stepIdx = Math.max(0, stages.indexOf(activeRow.status));
            const gaugeVal = isInsp
              ? extractHealthScore(activeRow) ?? activeRow.progress ?? 88
              : activeRow.progress || Math.round(((stepIdx + 1) / stages.length) * 100);
            const showWecomSection =
              wecomEnabled &&
              !isInsp &&
              (Boolean(activeRow.wecomGroupName) || (!remote && activeRow.ticketSource === '企业微信群截图'));
            const threadMessages =
              (activeRow.wecomReplies || []).length > 0
                ? activeRow.wecomReplies || []
                : showWecomSection && !remote
                ? [
                    {
                      id: `seed-in-${activeRow.id}`,
                      sender: activeRow.wecomGroupName || '客户企微群',
                      time: `${activeRow.date} 09:30`,
                      text: activeRow.wecomIssuePoint || activeRow.title,
                      side: 'customer' as const,
                    },
                  ]
                : [];

            return (
              <div className="space-y-3.5 text-xs">
                {!isInsp && (
                  <TicketRunbookCard
                    mergedAlertCount={(activeRow as Ticket400Row).mergedAlertCount}
                    lastAlertAt={(activeRow as Ticket400Row).lastAlertAt}
                    autoRecovered={(activeRow as Ticket400Row).autoRecovered}
                    ticketStatus={activeRow.status}
                    runbooks={(activeRow as Ticket400Row).aiRunbookJson}
                    closing={advancing}
                    onQuickClose={() => void handleQuickCloseRecovered(activeRow)}
                  />
                )}
                <DrawerSection>
                  <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center">
                    <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                      <RingGauge
                        value={gaugeVal}
                        size={60}
                        strokeWidth={5.5}
                        color={activeRow.status === '完成' ? '#0F8A5F' : '#2356D8'}
                        subLabel={isInsp && extractHealthScore(activeRow) !== null ? '健康度' : '进度'}
                      />
                      <div>
                        <div className="text-[11px] font-medium text-slate-400">
                          {isInsp ? '巡检方式' : '报障来源'}
                        </div>
                        <div className="mt-1">
                          {isInsp ? (
                            <span className="inline-flex items-center rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] ring-1 ring-[#C7D8FE]">
                              {extractInspectMode(activeRow)}
                            </span>
                          ) : (
                            <StatusBadge value={activeRow.ticketSource || '400热线'} />
                          )}
                        </div>
                        <div className="mt-1 text-[11px] tabular-nums text-slate-400">
                          日期：{activeRow.date}
                        </div>
                      </div>
                    </div>

                    {/* 2×2 扁平极细分割网格（填满第 4 槽位、消除卡片嵌套、零 375px 溢出） */}
                    <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2.5 border-t border-[#EDF2F7] pt-3 sm:border-t-0 sm:pt-0">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">原厂品牌</div>
                        <div className="mt-1 font-semibold text-slate-900">
                          {activeRow.brand ? (
                            <VendorLogo brand={activeRow.brand} size="xs" variant="pill" />
                          ) : (
                            '通用设备'
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">设备 SN 码</div>
                        <div className="mt-1 min-w-0">
                          {activeRow.snCode ? (
                            <button
                              type="button"
                                    title="复制设备 SN 码"
                                    onClick={() => void copyNumber(activeRow.snCode!)}
                              className="max-w-full truncate font-mono text-xs font-semibold text-slate-800 hover:text-[#2356D8]"
                            >
                              {activeRow.snCode}
                            </button>
                          ) : (
                            <span className="text-slate-400">未关联 SN</span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">责任工程师</div>
                        <div className="mt-1">
                          <AvatarChip name={activeRow.owner} showName size="sm" />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">
                          {isInsp ? '巡检日期' : 'SLA 时效'}
                        </div>
                        <div className="mt-1">
                          {isInsp ? (
                            <span className="font-semibold tabular-nums text-slate-800">
                              {activeRow.date}
                            </span>
                          ) : (
                            (() => {
                              const ticketRow = activeRow as Ticket400Row;
                              const sla = resolveRealTicketSlaBadge(ticketRow, slaNowMs, serviceRules);
                              return (
                                <div className="space-y-1">
                                  <SlaBadge
                                    tone={sla.tone}
                                    label={sla.label}
                                    value={sla.value}
                                    compact
                                  />
                                  {(ticketRow.responseDeadlineAt || ticketRow.resolveDeadlineAt) && (
                                    <div className="text-[10.5px] tabular-nums text-slate-400">
                                      {ticketRow.firstRespondedAt
                                        ? `已响应 · 解决截止 ${formatDeadlineTime(ticketRow.resolveDeadlineAt)}`
                                        : ticketRow.responseDeadlineAt
                                        ? `响应截止 ${formatDeadlineTime(ticketRow.responseDeadlineAt)}`
                                        : `解决截止 ${formatDeadlineTime(ticketRow.resolveDeadlineAt)}`}
                                    </div>
                                  )}
                                </div>
                              );
                            })()
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 过保设备提醒条（紧凑单行中文排版，不阻断售后） */}
                  {activeRowAsset && activeRowWarranty?.isExpired && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/80 bg-amber-50/90 px-3 py-2 text-[11.5px] text-[#92400E]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                        <span className="tabular-nums">
                          维保已于 <strong>{activeRowAsset.serviceEnd}</strong> 到期（{activeRowWarranty.label}）
                        </span>
                      </div>
                      {pushedRenewalSns.has(activeRowAsset.snCode.toUpperCase()) ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                          <CheckCircle2 className="h-3 w-3" />
                          已推送续费线索
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={pushingRenewalSn === activeRowAsset.snCode.toUpperCase()}
                          onClick={() => void handlePushRenewalLead(activeRowAsset, activeRow.code)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
                        >
                          <Sparkles className="h-3 w-3" />
                          推送续费线索
                        </button>
                      )}
                    </div>
                  )}
                </DrawerSection>

                {/* 手机端防溢出精简进度轨 + 平板桌面 DrawerStepRail */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:hidden">
                  <div className="relative">
                    <div
                      aria-hidden="true"
                      className="absolute left-4 right-4 top-[11px] h-[2px] rounded-full bg-[#E8EDF5]"
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${
                            activeRow.status === '完成'
                              ? 100
                              : stages.length > 1
                              ? Math.round((stepIdx / (stages.length - 1)) * 100)
                              : 100
                          }%`,
                          background: 'linear-gradient(90deg, #0F8A5F 0%, #2356D8 100%)',
                        }}
                      />
                    </div>
                    <div
                      className="relative grid gap-1"
                      style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
                    >
                      {stages.map((s, idx) => {
                        const isDone = activeRow.status === '完成' || idx < stepIdx;
                        const isCurrent = activeRow.status !== '完成' && idx === stepIdx;
                        return (
                          <div key={s} className="flex min-w-0 flex-col items-center text-center">
                            <span
                              className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-[7px] text-[10px] font-bold ${
                                isDone
                                  ? 'bg-[#0F8A5F] text-white'
                                  : isCurrent
                                  ? 'bg-[#2356D8] text-white ring-4 ring-[#2356D8]/15'
                                  : 'border border-[#D2DCE9] bg-white text-slate-400'
                              }`}
                            >
                              {isDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                            </span>
                            <span
                              className={`mt-1.5 truncate text-[10.5px] leading-none ${
                                isCurrent
                                  ? 'font-bold text-[#1D46B8]'
                                  : isDone
                                  ? 'font-semibold text-slate-800'
                                  : 'font-medium text-slate-400'
                              }`}
                            >
                              {s}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="hidden sm:block">
                  <DrawerStepRail
                    steps={stages.map((s) => ({ key: s, label: s }))}
                    currentIndex={stepIdx}
                    completedAll={activeRow.status === '完成'}
                  />
                </div>

                {/* 企微群截图解析与直接回复回传（单层极细分割行，零卡片嵌套） */}
                {showWecomSection && (
                  <DrawerSection
                    title="企微群报障与群内直回"
                    icon={<ImageIcon className="h-3.5 w-3.5" />}
                    tone="emerald"
                    badge={
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                        {activeRow.wecomScreenshotNote?.includes('截图辅助识别') ? '辅助识别' : '企微报障'}
                      </span>
                    }
                  >
                    <div className="divide-y divide-[#EDF2F7]">
                      <div className="grid grid-cols-2 gap-3 pb-2.5">
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400">来源企微群</div>
                          <div className="mt-0.5 truncate font-semibold text-slate-900">
                            {activeRow.wecomGroupName || '-'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400">服务通道</div>
                          <div className="mt-0.5 truncate font-semibold text-slate-900">
                            {activeRow.wecomChannelName || '企微标准通道'}
                          </div>
                        </div>
                      </div>
                      <div className="pt-2.5">
                        <div className="text-[11px] text-slate-400">故障点摘要</div>
                        <div className="mt-0.5 font-semibold text-slate-900">
                          {activeRow.wecomIssuePoint || activeRow.title}
                        </div>
                      </div>
                    </div>

                    {activeRow.wecomImageDataUrl && (
                      <div className="mt-3 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2 text-center">
                        <button
                          type="button"
                          onClick={() => setPreviewImgSrc(activeRow.wecomImageDataUrl || null)}
                          className="group relative inline-block"
                          title="点击查看大图"
                        >
                          <img
                            src={activeRow.wecomImageDataUrl}
                            alt="企微群故障截图"
                            className="mx-auto max-h-48 rounded object-contain transition group-hover:opacity-90"
                          />
                        </button>
                      </div>
                    )}

                    {activeRow.wecomScreenshotNote && (
                      <div className="mt-3 rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2 font-mono text-[11px] text-slate-700">
                        {activeRow.wecomScreenshotNote}
                      </div>
                    )}

                    {/* 企微群实时对话流 */}
                    <div className="mt-3.5 border-t border-[#EDF2F7] pt-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-[11.5px] font-semibold text-slate-700">
                          企微群沟通记录
                        </span>
                        <span className="text-[10.5px] text-slate-400">
                          回复至原企微群
                        </span>
                      </div>

                      <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                        {threadMessages.map((rep) => (
                          <div
                            key={rep.id}
                            className={`flex flex-col ${
                              rep.side === 'oa' ? 'items-end' : 'items-start'
                            }`}
                          >
                            <div
                              className={`max-w-[85%] rounded-xl px-3 py-2 text-[11.5px] leading-relaxed ${
                                rep.side === 'oa'
                                  ? 'rounded-br-sm bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]/70'
                                  : 'rounded-bl-sm bg-[#F8FAFC] text-slate-700 ring-1 ring-[#E2E8F0]'
                              }`}
                            >
                              <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px] opacity-75">
                                <span className="font-semibold">{rep.sender}</span>
                                <span className="tabular-nums">{rep.time}</span>
                              </div>
                              <div>{rep.text}</div>
                              {rep.side === 'oa' && (
                                <div className="mt-1 flex items-center justify-end gap-1 text-[10px]">
                                  {!remote || ('pushStatus' in rep && rep.pushStatus === '已回推') ? (
                                    <span className="inline-flex items-center gap-1 text-[#0F8A5F]">
                                      <CheckCircle2 className="h-2.5 w-2.5" />已送达企微群
                                    </span>
                                  ) : 'pushStatus' in rep && (rep.pushStatus === '已入队' || rep.pushStatus === '待投递') ? (
                                    <span className="text-slate-600">待送达</span>
                                  ) : (
                                    <>
                                      <span className="text-amber-700">未确认送达</span>
                                      {'senderId' in rep && rep.senderId === user?.id && (
                                        <button
                                          type="button"
                                          disabled={sendingReply}
                                          className="font-medium hover:underline disabled:opacity-50"
                                          onClick={() => void handleSendWecomReply(rep.text, rep.id)}
                                        >
                                          重试
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* 快捷常用答复（消费 /rules/public/serviceticket 配置） */}
                      <div className="-mx-0.5 mt-2.5 flex flex-nowrap gap-1.5 overflow-x-auto px-0.5 pb-0.5 no-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                        {serviceRules.quickReplies.map((preset) => {
                          const picked = wecomReplyDraft.trim() === preset.trim();
                          return (
                            <button
                              key={preset}
                              type="button"
                              aria-pressed={picked}
                              onClick={() => {
                                setWecomReplyDraft(preset);
                                window.requestAnimationFrame(() => replyInputRef.current?.focus());
                              }}
                              className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition active:scale-[0.97] sm:py-0.5 ${
                                picked
                                  ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 hover:border-[#93B4FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                              }`}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>

                      <div className="mt-2 flex gap-2">
                        <input aria-label="企微群回复"
                          ref={replyInputRef}
                          disabled={sendingReply}
                          value={wecomReplyDraft}
                          onChange={(e) => setWecomReplyDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || sendingReply) return;
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void handleSendWecomReply();
                            }
                          }}
                          placeholder="输入答复内容，发送至客户企微群..."
                          className="oa-input h-9 min-w-0 flex-1 py-1 text-xs sm:h-8"
                        />
                        <button
                          type="button"
                          disabled={sendingReply || !wecomReplyDraft.trim()}
                          onClick={() => void handleSendWecomReply()}
                          className="oa-btn-brand h-9 shrink-0 px-3 text-xs active:scale-[0.98] disabled:opacity-50 sm:h-8"
                        >
                          {sendingReply ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3" />
                          )}
                          <span>{sendingReply ? '发送中' : isMobile ? '发送' : '发送至企微群'}</span>
                        </button>
                      </div>
                    </div>
                  </DrawerSection>
                )}

                <DrawerSection
                  title={isInsp ? '巡检记录与结论' : '处理进展'}
                  icon={<FileText className="h-3.5 w-3.5" />}
                  tone="brand"
                  extra={
                    !isInsp ? (
                      ingestedCaseIds[activeRow.id] ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                          <CheckCircle2 className="h-3 w-3" />
                          已入实战经验库
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={ingestingCaseId === activeRow.id}
                          onClick={() => void handleIngestTicketCase(activeRow)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98] disabled:opacity-60"
                        >
                          {ingestingCaseId === activeRow.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <BookOpen className="h-3 w-3" />
                          )}
                          <span>{ingestingCaseId === activeRow.id ? '入库中...' : '沉淀排障案例'}</span>
                        </button>
                      )
                    ) : undefined
                  }
                >
                  <p className="leading-relaxed text-slate-700">
                    {activeRow.extra || '暂无记录'}
                  </p>
                  {activeRowWarranty && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#EDF2F7] pt-3 text-[11px] text-slate-500">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ring-1 ${
                          activeRowWarranty.isExpired
                            ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                            : 'bg-[#FAFBFD] text-slate-600 ring-[#E2E8F0]'
                        }`}
                      >
                        <Shield
                          className={`h-3 w-3 ${
                            activeRowWarranty.isExpired ? 'text-[#D97706]' : 'text-[#0F8A5F]'
                          }`}
                        />
                        维保：{activeRowWarranty.serviceEnd}（{activeRowWarranty.label}）
                      </span>
                  </div>
                  )}
                </DrawerSection>
              </div>
            );
          })()}
      </Drawer>

      {/* ========================================================================
       * SN 码反查建单弹窗（含过保琥珀色预警与一键推送续费线索，不阻断紧急售后）
       * ====================================================================== */}
      <Modal
        open={snModalOpen}
        onClose={() => { if (!submittingSnTicket) setSnModalOpen(false); }}
        title="SN 码反查建单"
        icon={<Search className="h-4 w-4" />}
        tone={matchedWarranty?.isExpired ? 'amber' : 'brand'}
        maxWidthClass="max-w-xl"
        footerLeft={
          matchedAsset && matchedWarranty?.isExpired ? (
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#B45309]">
              <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
              已过保设备仍支持紧急受理
            </span>
          ) : undefined
        }
        footer={
          matchedAsset ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const tpl =
                    WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_400') || WORKFLOW_TEMPLATES[0];
                  openStartWorkflow(tpl, {
                    title: `${matchedAsset.customerName} ${matchedAsset.productName} 故障报修`,
                    customerName: matchedAsset.customerName,
                    remark: `SN码：${matchedAsset.snCode} · 型号：${matchedAsset.spec} · 维保截止：${matchedAsset.serviceEnd}（${matchedWarranty?.status || matchedAsset.status}）`,
                  });
                  setSnModalOpen(false);
                }}
                className="oa-btn-ghost text-xs"
              >
                发起审批流程
              </button>
              <button
                type="button"
                disabled={submittingSnTicket || !matchedAsset.snCode || !snTicketTitle.trim()}
                onClick={() => void handleCreateTicketFromSn()}
                className="oa-btn-brand text-xs disabled:opacity-60"
              >
                {matchedWarranty?.isExpired ? '紧急受理并建单' : '确认创建 400 工单'}
              </button>
            </div>
          ) : null
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">设备 SN 码或网关 ID</label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input aria-label="设备 SN 码或网关 ID"
                  ref={snSearchRef}
                  value={snQuery}
                  onChange={(e) => {
                    snAttempt.current++;
                    setSnSearching(false);
                    setSnQuery(e.target.value);
                    setRemoteSnLookup(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || snSearching) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleRemoteSnLookup();
                    }
                  }}
                  placeholder="输入设备序列号（SN）或网关 ID..."
                  className="oa-input pl-8 pr-8 font-mono"
                />
                {snQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSnQuery('');
                      snAttempt.current++;
                      setSnSearching(false);
                      setRemoteSnLookup(null);
                      snSearchRef.current?.focus();
                    }}
                    className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-md top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="清空"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {API_MODE === 'remote' && (
                <button
                  type="button"
                  disabled={snSearching || !snQuery.trim()}
                  onClick={() => void handleRemoteSnLookup()}
                  className="oa-btn-ghost h-9 shrink-0 whitespace-nowrap px-3 text-xs disabled:opacity-50"
                >
                  {snSearching ? '反查中...' : '实时反查'}
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {quickPickAssets.map((a) => {
                const w = evaluateAssetWarranty(a);
                const selected = matchedAsset?.id === a.id;
                const dotColor = w.isExpired
                  ? 'bg-[#D97706]'
                  : w.isExpiringSoon
                  ? 'bg-amber-400'
                  : 'bg-[#0F8A5F]';
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setSnQuery(a.snCode);
                      void handleRemoteSnLookup(a.snCode);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-[10.5px] transition ${
                      selected
                        ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#93B4FD]'
                        : 'bg-[#F1F5F9] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                    <span>{a.snCode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {matchedAsset && matchedWarranty ? (
            (() => {
              const matchedCus = customers.find((c) => c.name === matchedAsset.customerName);
              const snKey = matchedAsset.snCode.toUpperCase();
              const alreadyPushed = pushedRenewalSns.has(snKey);

              return (
                <div className="space-y-3">
                  {/* 过保琥珀色清晰提示 + 一键推送续费线索 */}
                  {matchedWarranty.isExpired && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 text-[#92400E]">
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                          <div>
                            <div className="font-semibold text-[#92400E]">
                              该设备维保已到期（{matchedAsset.serviceEnd} · {matchedWarranty.label}）
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#B45309]">
                              紧急故障可照常建单受理，建议同步向经营部推送续费线索。
                            </div>
                          </div>
                        </div>

                        {alreadyPushed ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            已推送续费线索
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={pushingRenewalSn === snKey}
                            onClick={() => void handlePushRenewalLead(matchedAsset)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#D97706] px-3 py-1.5 text-[11.5px] font-semibold text-white shadow-sm transition hover:bg-[#B45309] disabled:opacity-60"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {pushingRenewalSn === snKey ? '推送中...' : '一键推送续费线索'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 临期 90 天内柔和琥珀提醒 */}
                  {matchedWarranty.isExpiringSoon && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11.5px] text-[#B45309]">
                      <span>
                        维保将于 <strong className="tabular-nums">{matchedAsset.serviceEnd}</strong>{' '}
                        到期（{matchedWarranty.label}）
                      </span>
                      {alreadyPushed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F8A5F]">
                          <CheckCircle2 className="h-3 w-3" />
                          已推送续费提醒
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handlePushRenewalLead(matchedAsset)}
                          className="font-semibold text-[#B45309] underline decoration-amber-400 underline-offset-2 hover:text-[#92400E]"
                        >
                          推送续费线索
                        </button>
                      )}
                    </div>
                  )}

                  {/* 资产与维保结构化信息卡 */}
                  <div
                    className={`rounded-xl border p-3.5 ${
                      matchedWarranty.isExpired
                        ? 'border-amber-200/80 bg-white'
                        : 'border-emerald-200/80 bg-emerald-50/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">{matchedAsset.customerName}</span>
                        <VendorLogo brand={matchedAsset.brand} size="xs" variant="pill" />
                      </div>
                      <StatusBadge value={matchedWarranty.status} />
                    </div>
                    <div className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-2 text-slate-700 sm:grid-cols-2">
                      <div>
                        <span className="text-slate-400">产品设备：</span>
                        <span className="font-medium text-slate-900">
                          {matchedAsset.productName}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">规格型号：</span>
                        <span className="font-mono text-[11px]">{matchedAsset.spec}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">关联合同：</span>
                        <CodeChip value={matchedAsset.contractCode} copyable={false} />
                      </div>
                      <div>
                        <span className="text-slate-400">维保到期：</span>
                        <strong
                          className={`tabular-nums ${
                            matchedWarranty.isExpired
                              ? 'text-[#B45309]'
                              : matchedWarranty.isExpiringSoon
                              ? 'text-[#D97706]'
                              : 'text-[#0F8A5F]'
                          }`}
                        >
                          {matchedAsset.serviceEnd}
                        </strong>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">售后负责：</span>
                        <AvatarChip
                          name={matchedCus?.afterSalesOwner || '未分配'}
                          showName
                          size="sm"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">服务通道：</span>
                        {mspEnabled && matchedCus?.isMspClient ? (
                          <MspBadge tenantCode={matchedCus.mspTenantCode} compact />
                        ) : (
                          <span>400 标准维保</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 快捷补全故障标题与紧急度 */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-medium text-slate-700">工单标题</label>
                      <input
                        aria-label="工单标题" value={snTicketTitle}
                        onChange={(e) => setSnTicketTitle(e.target.value)}
                        className="oa-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-700">紧急度</label>
                      <select aria-label="工单紧急度"
                        value={snTicketPriority}
                        onChange={(e) =>
                          setSnTicketPriority(e.target.value as typeof snTicketPriority)
                        }
                        className="oa-input"
                      >
                        <option value="常规">常规</option>
                        <option value="高优">高优</option>
                        <option value="紧急">紧急</option>
                      </select>
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 text-center text-slate-400">
              未匹配到对应设备 SN 码，请核对序列号或点击上方资产编号快速检索。
            </div>
          )}
        </div>
      </Modal>

      {/* ========================================================================
       * 企微群故障截图智能建单弹窗（integration.wecomTicket 开启时可用）
       * ====================================================================== */}
      {wecomEnabled && (
        <Modal
          open={wecomOpen}
          onClose={() => { if (!submittingWecom) { resetImage(); setWecomOpen(false); } }}
          title="企微群故障截图建单"
          icon={<Camera className="h-4 w-4" />}
          tone="emerald"
          maxWidthClass="max-w-2xl"
          footer={
            <>
              <button
                type="button"
                disabled={submittingWecom} onClick={() => { resetImage(); setWecomOpen(false); }}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={submittingWecom || wecomParsing || (remote && (ocrState !== 'parsed' || !wecomIssue.trim()))}
                onClick={() => void handleCreateWecomTicket()}
                className="oa-btn-brand text-xs disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {submittingWecom ? '建单中...' : '确认创建 400 工单'}
              </button>
            </>
          }
        >
          <div className="space-y-3.5 text-xs">
            {/* 截图拖拽 / 上传 / Ctrl+V 粘贴区 */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setWecomDragOver(true);
              }}
              onDragLeave={() => setWecomDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setWecomDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file && file.type.startsWith('image/')) {
                  void processWecomImageFile(file);
                }
              }}
              className={`rounded-xl border border-dashed p-3.5 transition ${
                wecomDragOver
                  ? 'border-[#2356D8] bg-[#EEF3FF]/60'
                  : 'border-[#CBD5E1] bg-[#F8FAFC]'
              }`}
            >
              <input aria-label="上传故障截图"
                ref={wecomFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (file) void processWecomImageFile(file);
                }}
              />

              {wecomImgUrl ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => setPreviewImgSrc(wecomImgUrl)}
                    title="点击放大查看故障截图"
                    className="group relative w-full overflow-hidden rounded-lg border border-[#E2E8F0] bg-white p-1.5 sm:h-24 sm:w-36 sm:shrink-0 sm:p-1"
                  >
                    <img
                      src={wecomImgUrl}
                      alt="故障截图预览"
                      className="mx-auto max-h-48 w-full object-contain transition group-hover:opacity-90 sm:h-full"
                    />
                    <span className="absolute bottom-2 right-2 rounded-full bg-slate-900/70 px-2 py-0.5 text-[10px] font-medium text-white sm:hidden">
                      点击放大
                    </span>
                  </button>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-semibold text-slate-800">
                        {wecomFileName || '故障截图.png'}
                      </span>
                      {wecomParsing ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          识别中...
                        </span>
                      ) : remote ? (
                        <span className={ocrState === 'parsed' ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}>
                          {ocrState === 'parsed' ? '已识别，请核对' : '截图未识别'}
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                          辅助识别 · 置信度 {wecomConfidence}%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => wecomFileInputRef.current?.click()}
                        className="inline-flex h-8 items-center rounded-md bg-white px-3 text-[11px] font-medium text-slate-700 ring-1 ring-[#E2E8F0] hover:border-[#93B4FD] hover:text-[#1D46B8] sm:h-7"
                      >
                        更换图片
                      </button>
                      <button
                        type="button"
                        onClick={resetImage}
                        className="inline-flex h-8 items-center px-2 text-[11px] text-slate-400 hover:text-rose-600 sm:h-7"
                      >
                        移除
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 py-2 text-center">
                  <button
                    type="button"
                    onClick={() => wecomFileInputRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#EEF3FF] sm:h-8"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    上传故障截图
                  </button>
                  <div className="text-[11px] text-slate-400">
                    支持相册/拍照上传，或拖拽 / Ctrl+V 粘贴截图
                  </div>
                </div>
              )}
            </div>

            {!remote && <>
            {/* 典型故障快捷填单（手机单行横滑 + 右缘渐隐提示） */}
            <div className="relative">
              <div className="-mx-0.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 pb-0.5 pr-7 no-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pr-0">
                <span className="shrink-0 text-[11px] font-medium text-slate-400">常见场景：</span>
                {WECOM_SCREENSHOT_SAMPLES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => applyWecomSample(sample)}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#93B4FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                  >
                    <VendorLogo brand={sample.brand} size="xs" />
                    <span>{sample.label}</span>
                  </button>
                ))}
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white to-transparent sm:hidden"
              />
            </div>

            </>}
            {/* 结构化识别字段（可人工核对调整） */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">来源企微群</label>
                <select
                  aria-label="来源企微群"
                  value={selectedBinding}
                  onChange={e => handleSelectWecomGroup(e.target.value)}
                  className="oa-input"
                >
                  <option value="" disabled>请选择企微群</option>
                  {wecomBindings.filter(b => b.autoCreate || !remote).map(b => (
                    <option key={b.id} value={b.id}>{b.groupName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">归属通道</label>
                <input aria-label="归属通道"
                  value={wecomChannel}
                  onChange={(e) => setWecomChannel(e.target.value)}
                  className="oa-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-700">识别客户</label>
                <input aria-label="识别客户"
                  value={wecomCustomer}
                  onChange={(e) => setWecomCustomer(e.target.value)}
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-medium text-slate-700">
                  <span>原厂品牌</span>
                  <VendorLogo brand={wecomBrand} size="xs" />
                </label>
                <select aria-label="设备品牌"
                  value={wecomBrand}
                  onChange={(e) => setWecomBrand(e.target.value)}
                  className="oa-input"
                >
                  {BRAND_OPTIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">识别设备 SN 码</label>
              <input aria-label="识别设备 SN"
                value={wecomSn}
                onChange={(e) => setWecomSn(e.target.value)}
                placeholder="选填，自动核验维保期限"
                className="oa-input font-mono"
              />
              {wecomSnLookup?.asset && wecomSnLookup.warranty?.isExpired && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50/90 px-3 py-1.5 text-[11px] text-[#92400E]">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
                    该设备维保已到期（{wecomSnLookup.asset.serviceEnd}），不阻断紧急售后
                  </span>
                  {pushedRenewalSns.has(wecomSnLookup.asset.snCode.toUpperCase()) ? (
                    <span className="font-semibold text-[#0F8A5F]">已推送续费线索</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handlePushRenewalLead(wecomSnLookup.asset!)}
                      className="font-semibold text-[#B45309] underline underline-offset-2 hover:text-[#92400E]"
                    >
                      推送续费线索
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">故障点摘要 *</label>
              <input aria-label="故障点摘要"
                value={wecomIssue}
                onChange={(e) => setWecomIssue(e.target.value)}
                className="oa-input"
              />
            </div>

            <div className="pb-2">
              <label className="mb-1 block font-medium text-slate-700">截图提取文本</label>
              <textarea aria-label="截图提取文本"
                rows={2}
                value={wecomNote}
                onChange={(e) => setWecomNote(e.target.value)}
                className="oa-input font-mono text-[11px]"
              />
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================
       * 企微群绑定管理弹窗（列表 + 开关 + 编辑 + 新增）
       * ====================================================================== */}
      {wecomEnabled && (
        <Modal
          open={bindingModalOpen}
          onClose={() => {
            if (savingBinding) return;
            setBindingModalOpen(false);
            resetBindingForm();
          }}
          title="企微客户群绑定管理"
          icon={<Link2 className="h-4 w-4" />}
          tone="emerald"
          maxWidthClass="max-w-2xl"
          footer={
            <>
              <button
                type="button"
                disabled={savingBinding}
                onClick={() => {
                  setBindingModalOpen(false);
                  resetBindingForm();
                }}
                className="oa-btn-ghost text-xs"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={savingBinding || !bindGroupName.trim() || !bindCustomer || (remote && !bindChatId.trim())}
                onClick={() => void handleSaveWecomBinding()}
                className="oa-btn-brand text-xs disabled:opacity-50"
              >
                {editingBindingId ? '更新绑定关系' : '保存新绑定'}
              </button>
            </>
          }
        >
          <div className="space-y-4 text-xs">
            {/* 现有群绑定清单（手机卡片流 / 平板桌面表格） */}
            <div className="overflow-hidden rounded-xl border border-[#E2E8F0]">
              {!wecomBindings.length && <div className="px-4 py-6 text-center text-xs text-slate-500">暂无客户群绑定</div>}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
                {wecomBindings.map((b) => {
                  const inferred = inferVendorBrandFromText(b.productLine);
                  return (
                    <div key={b.id} className="space-y-2 bg-white px-3 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-slate-900">{b.groupName}</div>
                          <div className="mt-0.5 truncate text-[10.5px] text-slate-400">
                            {b.customerName} · {b.channelName}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`${b.groupName} 截图建单`}
                          aria-pressed={b.autoCreate}
                          onClick={() => void handleToggleBindingAuto(b)}
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 transition ${
                            b.autoCreate
                              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                              : 'bg-slate-100 text-slate-500 ring-slate-200'
                          }`}
                        >
                          {b.autoCreate ? '已开启' : '已停用'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                          {!remote && (
                            <span className="inline-flex items-center gap-1.5">
                              <VendorLogo brand={inferred} size="xs" />
                              <span>{b.productLine}</span>
                            </span>
                          )}
                          {b.defaultAssigneeName && (
                            <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                              指派：{b.defaultAssigneeName}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBindingId(b.id);
                            setBindGroupName(b.groupName);
                            setBindChatId(b.chatId || resolveStoredWecomChatId(b.groupName, b.id) || '');
                            setBindCustomer(b.customerName);
                            setBindProduct(b.productLine);
                            setBindChannel(b.channelName);
                            setBindDefaultAssigneeId(b.defaultAssigneeId || '');
                            setBindAutoCreate(b.autoCreate);
                          }}
                          className="font-semibold text-[#2356D8]"
                        >
                          编辑配置
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
              <table className="oa-table w-full min-w-[560px] text-xs">
                <thead>
                  <tr>
                    <th className="pl-3.5 pr-2 py-2">企微客户群</th>
                    <th className="px-2 py-2">归属客户</th>
                    {!remote && <th className="px-2 py-2">产品线</th>}
                    <th className="px-2 py-2">默认处理人</th>
                    <th className="px-2 py-2 text-center">截图建单</th>
                    <th className="pl-2 pr-3.5 py-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {wecomBindings.map((b) => {
                    const inferred = inferVendorBrandFromText(b.productLine);
                    return (
                      <tr key={b.id} className="border-t border-[#EDF2F7]">
                        <td className="pl-3.5 pr-2 py-2 font-medium text-slate-900">
                          <div>{b.groupName}</div>
                          <div className="text-[10.5px] text-slate-400">{b.channelName}</div>
                        </td>
                        <td className="px-2 py-2 text-slate-700">{b.customerName}</td>
                        {!remote && <td className="px-2 py-2">
                          <div className="inline-flex items-center gap-1.5">
                            <VendorLogo brand={inferred} size="xs" />
                            <span className="text-slate-600">{b.productLine}</span>
                          </div>
                        </td>}
                        <td className="px-2 py-2 text-slate-600">
                          {b.defaultAssigneeName ? (
                            <AvatarChip name={b.defaultAssigneeName} showName size="sm" />
                          ) : (
                            <span className="text-slate-400">按默认规则</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            aria-label={`${b.groupName} 截图建单`}
                            aria-pressed={b.autoCreate}
                            onClick={() => void handleToggleBindingAuto(b)}
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 transition ${
                              b.autoCreate
                                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                                : 'bg-slate-100 text-slate-500 ring-slate-200'
                            }`}
                          >
                            {b.autoCreate ? '已开启' : '已停用'}
                          </button>
                        </td>
                        <td className="pl-2 pr-3.5 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBindingId(b.id);
                              setBindGroupName(b.groupName);
                              setBindChatId(b.chatId || resolveStoredWecomChatId(b.groupName, b.id) || '');
                              setBindCustomer(b.customerName);
                              setBindProduct(b.productLine);
                              setBindChannel(b.channelName);
                              setBindDefaultAssigneeId(b.defaultAssigneeId || '');
                              setBindAutoCreate(b.autoCreate);
                            }}
                            className="font-medium text-[#2356D8] hover:underline"
                          >
                            编辑
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>

            {/* 新增 / 编辑绑定表单 */}
            <div className="space-y-3 border-t border-[#EDF2F7] pt-3.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">
                  {editingBindingId ? '编辑群绑定配置' : '新增企微群绑定'}
                </span>
                {editingBindingId && (
                  <button
                    type="button"
                    onClick={resetBindingForm}
                    className="text-[11px] text-slate-400 hover:text-slate-700"
                  >
                    切换为新增
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">企微客户群名称 *</label>
                  <input aria-label="企微客户群名称"
                    value={bindGroupName}
                    onChange={(e) => setBindGroupName(e.target.value)}
                    placeholder="如：【华强智造】深信服防火墙 VIP 支持群"
                    className="oa-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">归属客户</label>
                  <select aria-label="归属客户"
                    value={bindCustomer}
                    onChange={(e) => setBindCustomer(e.target.value)}
                    className="oa-input"
                  >
                    <option value="">请选择客户</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                {remote ? (
                  <label>企微群标识
                    <input className="oa-input mt-1" readOnly={!!editingBindingId}
                      value={bindChatId} onChange={e => setBindChatId(e.target.value)} />
                  </label>
                ) : (
                <div>
                  <label className="mb-1 block font-medium text-slate-600">绑定产品线</label>
                  <input aria-label="绑定产品线"
                    value={bindProduct}
                    onChange={(e) => setBindProduct(e.target.value)}
                    className="oa-input"
                  />
                </div>
                )}
                <div>
                  <label className="mb-1 block font-medium text-slate-600">服务通道名称</label>
                  <input aria-label="服务通道名称"
                    value={bindChannel}
                    onChange={(e) => setBindChannel(e.target.value)}
                    className="oa-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-600">默认处理人</label>
                  <select aria-label="默认处理人"
                    value={bindDefaultAssigneeId}
                    onChange={(e) => setBindDefaultAssigneeId(e.target.value)}
                    className="oa-input"
                  >
                    <option value="">不指定（沿用默认处理人）</option>
                    {staffDirectory.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} · {emp.deptName}（{emp.title}）
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={bindAutoCreate}
                  onChange={(e) => setBindAutoCreate(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]"
                />
                <span>群内收到故障截图时辅助识别并生成 400 工单草稿</span>
              </label>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================
       * 手工新建 400 售后工单弹窗（始终可用，不依赖企微/MSP 开关）
       * ====================================================================== */}
      <Modal
        open={create400Open}
        onClose={() => { if (!submitting400) setCreate400Open(false); }}
        title="新建 400 售后工单"
        icon={<Headphones className="h-4 w-4" />}
        tone="brand"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={submitting400} onClick={() => setCreate400Open(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting400 || !new400Customer || !new400Title.trim()}
              onClick={() => void handleCreateManual400()}
              className="oa-btn-brand text-xs disabled:opacity-60"
            >
              {submitting400 ? '提交中...' : '创建工单'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">报障客户 *</label>
            <select aria-label="报障客户"
              value={new400Customer}
              onChange={(e) => {
                setNew400Customer(e.target.value);
                setNew400Sn('');
              }}
              className="oa-input"
            >
              <option value="">请选择客户</option>
                {customers.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 flex items-center justify-between font-medium text-slate-700">
                <span>原厂品牌</span>
                <VendorLogo brand={new400Brand} size="xs" />
              </label>
              <select aria-label="报障设备品牌"
                value={new400Brand}
                onChange={(e) => setNew400Brand(e.target.value)}
                className="oa-input"
              >
                {BRAND_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">故障分类</label>
              <select aria-label="故障分类"
                value={new400Category}
                onChange={(e) => setNew400Category(e.target.value)}
                className="oa-input"
              >
                {serviceRules.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">紧急程度</label>
              <select aria-label="紧急程度"
                value={new400Priority}
                onChange={(e) => setNew400Priority(e.target.value as typeof new400Priority)}
                className="oa-input"
              >
                <option value="常规">常规</option>
                <option value="高优">高优</option>
                <option value="紧急">紧急</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">关联设备 SN 码（选填）</label>
            <input aria-label="关联设备 SN"
              value={new400Sn}
              onChange={(e) => setNew400Sn(e.target.value)}
              placeholder="输入或点选该客户名下设备 SN"
              className="oa-input font-mono"
            />
            {selectedNew400Assets.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedNew400Assets.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setNew400Sn(a.snCode);
                      setNew400Brand(a.brand);
                    }}
                    className="rounded bg-[#F1F5F9] px-2 py-0.5 font-mono text-[10.5px] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                  >
                    {a.snCode} · {a.productName.slice(0, 8)}
                  </button>
                ))}
              </div>
            )}
            {manual400SnLookup?.asset && manual400SnLookup.warranty?.isExpired && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50/90 px-3 py-1.5 text-[11px] text-[#92400E]">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
                  维保已到期（{manual400SnLookup.asset.serviceEnd}），紧急售后仍可建单
                </span>
                {pushedRenewalSns.has(manual400SnLookup.asset.snCode.toUpperCase()) ? (
                  <span className="font-semibold text-[#0F8A5F]">已推送续费线索</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePushRenewalLead(manual400SnLookup.asset!)}
                    className="font-semibold text-[#B45309] underline underline-offset-2"
                  >
                    推送续费线索
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">故障标题 *</label>
              <input aria-label="故障标题"
                value={new400Title}
                onChange={(e) => setNew400Title(e.target.value)}
                placeholder="例如：核心交换机光模块告警丢包排查"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">处理工程师</label>
              <input aria-label="处理工程师"
                value={new400Owner}
                onChange={(e) => setNew400Owner(e.target.value)}
                className="oa-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">故障现象说明</label>
            <textarea aria-label="故障现象说明"
              rows={2}
              value={new400Desc}
              onChange={(e) => setNew400Desc(e.target.value)}
              placeholder="补充报错现象、影响范围或客户联系人"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      {/* ========================================================================
       * 新建客户定期巡检弹窗
       * ====================================================================== */}
      <Modal
        open={createInspOpen}
        onClose={() => { if (!submittingInsp) setCreateInspOpen(false); }}
        title="新建客户定期巡检"
        icon={<ClipboardCheck className="h-4 w-4" />}
        tone="amber"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={submittingInsp} onClick={() => setCreateInspOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submittingInsp || !inspCustomer || !inspTitle.trim() || !inspDate}
              onClick={() => void handleCreateInspection()}
              className="oa-btn-brand text-xs disabled:opacity-60"
            >
              {submittingInsp ? '创建中...' : '创建巡检单'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">巡检客户 *</label>
            <select aria-label="巡检客户"
              value={inspCustomer}
              onChange={(e) => {
                setInspCustomer(e.target.value);
                setInspSn('');
              }}
              className="oa-input"
            >
              <option value="">请选择客户</option>
                {customers.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center justify-between font-medium text-slate-700">
                <span>巡检原厂</span>
                <VendorLogo brand={inspBrand} size="xs" />
              </label>
              <select aria-label="巡检设备品牌"
                value={inspBrand}
                onChange={(e) => setInspBrand(e.target.value)}
                className="oa-input"
              >
                {BRAND_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">巡检方式</label>
              <select aria-label="巡检方式"
                value={inspMode}
                onChange={(e) => setInspMode(e.target.value as typeof inspMode)}
                className="oa-input"
              >
                <option value="现场巡检">现场巡检</option>
                <option value="远程巡检">远程巡检</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">巡检主题 *</label>
            <input aria-label="巡检主题"
              value={inspTitle}
              onChange={(e) => setInspTitle(e.target.value)}
              placeholder="例如：2026 Q4 核心边界与交换机健康巡检"
              className="oa-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">巡检工程师</label>
              <input aria-label="巡检工程师"
                value={inspOwner}
                onChange={(e) => setInspOwner(e.target.value)}
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">计划巡检日期</label>
              <input aria-label="计划巡检日期"
                type="date"
                value={inspDate}
                onChange={(e) => setInspDate(e.target.value)}
                className="oa-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">重点核查设备 SN（选填）</label>
            <input aria-label="重点核查设备 SN"
              value={inspSn}
              onChange={(e) => setInspSn(e.target.value)}
              placeholder="选填关联核心设备 SN"
              className="oa-input font-mono"
            />
            {selectedInspAssets.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedInspAssets.slice(0, 3).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setInspSn(a.snCode);
                      setInspBrand(a.brand);
                    }}
                    className="rounded bg-[#F1F5F9] px-2 py-0.5 font-mono text-[10.5px] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                  >
                    {a.snCode}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">巡检关注点</label>
            <textarea aria-label="巡检关注点"
              rows={2}
              value={inspSummary}
              onChange={(e) => setInspSummary(e.target.value)}
              placeholder="例如：核查 HA 主备状态、授权到期与病毒库版本"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      {/* ========================================================================
       * 派发外部 MSP 托管工单弹窗 & 详情抽屉（integration.msp 开启时可用）
       * ====================================================================== */}
      {mspEnabled && (
        <>
          <MopSupportDispatchDrawer
            open={mspModalOpen}
            onClose={() => {
              setMspModalOpen(false);
              setMspTitle('');
            }}
            customers={mspCustomers.length > 0 ? mspCustomers : customers}
            categories={serviceRules.mspCategories}
            defaultEngineer={user?.name || '何志伟'}
            initialDraft={{ customerName: mspCustomer, title: mspTitle }}
            onDispatched={(ticket, source) => {
              if (source === 'remote') {
                setRemoteMspRows((prev) => [ticket, ...(prev ?? mspTickets).filter((r) => r.id !== ticket.id)]);
              } else {
                setMopTicketVersion((v) => v + 1);
              }
              setMspStatusFilter('全部');
              setMspServiceModeFilter('全部');
              setViewTab('msp');
              if (ticket.status === '待派发') pushToast('已保存，等待 MSP 派发', 'info');
              else pushToast(`已派发技术支持工单 ${ticket.mspTicketNo}`, 'success');
            }}
            onNotify={pushToast}
          />

          <Drawer
            open={Boolean(activeMspTicket)}
            onClose={() => setActiveMspTicket(null)}
            title={activeMspTicket?.title || ''}
            subtitle={
              activeMspTicket
                ? `${activeMspTicket.mspTicketNo || activeMspTicket.status} · ${activeMspTicket.customerName}`
                : ''
            }
            badge={activeMspTicket ? <StatusBadge value={activeMspTicket.status} /> : undefined}
            tone="cyan"
            widthClass="max-w-xl"
            bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
            footer={
              activeMspTicket ? (
                <div className="flex w-full items-center justify-between gap-2">
                  {remote && activeMspTicket.status === '待派发' ? (
                    <button type="button" disabled={submittingMsp} className="oa-btn-brand text-xs"
                      onClick={async () => {
                        setSubmittingMsp(true);
                        try {
                          const updated = await retryMspTicket(activeMspTicket.id);
                          setRemoteMspRows(rows => rows?.map(row => row.id === updated.id ? updated : row) ?? null);
                          setActiveMspTicket(row => row?.id === updated.id ? updated : row);
                          if (updated.status === '待派发') pushToast('尚未收到 MSP 单号', 'info');
                          else pushToast('MSP 已接单', 'success');
                        } catch (err) {
                          pushToast(err instanceof Error ? err.message : '未确认派发结果', 'warning');
                        } finally {
                          setSubmittingMsp(false);
                        }
                      }}
                    >
                      {submittingMsp ? '派发中' : '重新派发'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting400}
                      onClick={async () => {
                        setSubmitting400(true);
                        try {
                          const title = `[MSP转400] ${activeMspTicket.title}`;
                          const extra = `源自 MSP 工单 ${activeMspTicket.mspTicketNo}，核定工时 ${activeMspTicket.workHours.toFixed(1)}h`;
                          const res = await apiCreate400Ticket({
                            mspTicketId: activeMspTicket.id,
                            customer: activeMspTicket.customerName,
                            title,
                            brand: remote ? undefined : '深信服',
                            owner: activeMspTicket.engineer,
                            ticketSource: 'MSP平台联动',
                            extra,
                          });
                          if (res.source === 'remote') {
                            setRemote400Rows((prev) => [res.data, ...(prev ?? tickets400).filter(row => row.id !== res.data.id)]);
                            pushToast(`已转建 400 协同工单 ${res.data.code}`, 'success');
                          } else {
                            setRowEnrichmentMap((prev) => ({
                              ...prev,
                              [`${activeMspTicket.customerName}::${title}`]: { brand: '深信服' },
                            }));
                            sync400TicketToStore({
                              customer: activeMspTicket.customerName,
                              title,
                              owner: activeMspTicket.engineer,
                              ticketSource: 'MSP平台联动',
                              extra,
                            });
                          }
                          setActiveMspTicket(null);
                          setViewTab('400');
                        } catch {
                          pushToast('转建失败，请核对客户', 'error');
                        } finally {
                          setSubmitting400(false);
                        }
                      }}
                      className="oa-btn-brand text-xs"
                    >
                      转立 400 协同工单
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveMspTicket(null)}
                    className="oa-btn-ghost text-xs"
                  >
                    关闭
                  </button>
                </div>
              ) : null
            }
          >
            {activeMspTicket && (
              <DrawerSection title="MSP 托管工单详情" icon={<Cloud className="h-3.5 w-3.5" />} tone="cyan">
                <DrawerKvGrid
                  cols={2}
                  items={[
                    {
                      label: 'MSP 工单号',
                  value: ticketCode(activeMspTicket.mspTicketNo),
                    },
                    {
                      label: '托管租户码',
                      value: <MspBadge tenantCode={activeMspTicket.customerCode} compact />,
                    },
                    { label: '服务分类', value: activeMspTicket.category },
                    { label: '严重等级', value: <StatusBadge value={activeMspTicket.severity} /> },
                    {
                      label: '值守工程师',
                      value: <AvatarChip name={activeMspTicket.engineer} showName size="sm" />,
                    },
                    {
                      label: '核定工时',
                      value: (
                        <strong className="tabular-nums text-[#2356D8]">
                          {activeMspTicket.workHours.toFixed(1)} h
                        </strong>
                      ),
                    },
                    ...(channelEnabled
                      ? [
                          {
                            label: '关联渠道',
                            value: activeMspTicket.channelName || '直客托管',
                          },
                        ]
                      : []),
                    {
                      label: '服务方式',
                      value: activeMspTicket.serviceMode || '远程',
                    },
                    {
                      label: '关联资产 SN',
                      value: <CodeChip value={activeMspTicket.assetSn || '—'} />,
                    },
                    {
                      label: '投入人天（实/计）',
                      value: (
                        <strong className="tabular-nums text-[#2356D8]">
                          {(activeMspTicket.actualManDays ?? 0).toFixed(1)} / {(activeMspTicket.plannedManDays ?? 0.5).toFixed(1)} 人天
                        </strong>
                      ),
                    },
                    { label: '创建时间', value: activeMspTicket.createdAt },
                    { label: '闭环时间', value: activeMspTicket.resolvedAt || '处理中' },
                  ]}
                />
              </DrawerSection>
            )}
          </Drawer>
        </>
      )}

      {/* 告警风暴收敛演练弹窗 */}
      <AlertStormSimulateModal
        open={alertSimOpen}
        onClose={() => setAlertSimOpen(false)}
        onSimulated={handleAlertSimulated}
      />

      {/* 故障截图原图放大预览 */}
      <Modal
        open={Boolean(previewImgSrc)}
        onClose={() => setPreviewImgSrc(null)}
        title="故障截图原图"
        icon={<ImageIcon className="h-4 w-4" />}
        maxWidthClass="max-w-3xl"
      >
        {previewImgSrc && (
          <div className="flex justify-center rounded-xl bg-[#F8FAFC] p-3">
            <img
              src={previewImgSrc}
              alt="故障截图原图"
              className="max-h-[70dvh] max-w-full rounded-lg object-contain"
            />
          </div>
        )}
      </Modal>
    </PageShell>
  );
};
