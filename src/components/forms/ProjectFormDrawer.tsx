import { useProjectChannels } from '@/hooks/useProjectChannels';
import { API_MODE } from '@/services/http';
import { listScopedCustomers } from '@/services/api/customer.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Briefcase,
  Check,
  Clock,
  Package,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { DynamicCustomFieldsSection } from '@/components/common/DynamicCustomFieldsSection';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { IronTriangleGlyph } from '@/components/common/VisualBadges';
import {
  DEFAULT_VENDOR_BRANDS,
  MoneyInput,
  SegmentedSwitch,
  VendorSelect,
} from '@/components/ui/OverlayFormKit';
import { formatDraftSavedAt, useFormDraft } from '@/hooks/useFormDraft';
import { useOrgDirectory } from '@/hooks/useOrgDirectory';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import {
  DEMAND_SCENARIO_PRESETS,
  PRODUCT_LINE_OPTIONS,
  calculateEquipmentTotal,
  createProject as createProjectApi,
  inferProductLineFromBrand,
  saveProjectChannelMeta,
  type ProjectBizMode,
  type ProjectSourceMode,
} from '@/services/api/salesProject.api';
import { getTodayStr } from '@/utils/date';
import type { CustomerRecord, EquipmentLineItem, IronTriangleAdmissionType, ProjectRecord } from '@/types/oa';
import { recommendIronTriangleTeam } from '@/utils/hrAiEngine';

interface ProjectFormDraftState {
  customerName: string;
  brand: string;
  projectName: string;
  isCustomProjectName: boolean;
  operationMode: 'standard' | 'ironTriangle';
  admissionType: IronTriangleAdmissionType;
  isKeyProject: boolean;
  promoteKaPool: boolean;
  projectType: '自产' | '过单';
  bizMode?: ProjectBizMode;
  sourceMode?: ProjectSourceMode;
  channelId?: string;
  demandScenario?: string;
  productLine?: string;
  followMode: '主导项目' | '选型报价' | '配合跟进';
  winStatus: '必签' | '可控' | '参与';
  riskType: ProjectRecord['riskType'] | '';
  expectedSignDate: string;
  driver: string;
  salesOwner: string;
  preSalesOwner: string;
  afterSalesOwner: string;
  proposalFileName: string;
  items: EquipmentLineItem[];
}

function createInitialEquipmentItems(defaultBrand: string): EquipmentLineItem[] {
  if (API_MODE === 'remote') {
    return [
      {
        id: 'item-1',
        brand: defaultBrand,
        productName: '',
        invoiceName: '安全与网络设备',
        model: '',
        spec: '',
        unit: '套',
        qty: 1,
        unitPrice: 0,
        taxRate: 13,
        isStrategic: true,
      },
    ];
  }
  return [
    {
      id: 'item-1',
      brand: '深信服',
      productName: '下一代应用防火墙 AF-2000',
      invoiceName: '网络安全设备',
      model: 'AF-2000-FH2130B',
      spec: '双电源/万兆光口*8/含3年维保',
      unit: '台',
      qty: 2,
      costPrice: 112000,
      unitPrice: 168000,
      taxRate: 13,
      isStrategic: true,
    },
  ];
}

interface ProjectFormDrawerProps {
  open: boolean;
  onClose: () => void;
}

const BRAND_CHOICES = ['深信服', '华为', 'IP-guard', '长亭', '安恒', '天融信', '青藤云', '腾讯云', '科士达', '文亭'];

const WIN_STATUS_OPTIONS = [
  { value: '必签', label: '必签' },
  { value: '可控', label: '可控' },
  { value: '参与', label: '参与' },
] as const;

const PROJECT_TYPE_OPTIONS = [
  { value: '自产', label: '自产' },
  { value: '过单', label: '过单' },
] as const;

const FOLLOW_MODE_OPTIONS = [
  { value: '主导项目', label: '主导项目' },
  { value: '选型报价', label: '选型报价' },
  { value: '配合跟进', label: '配合跟进' },
] as const;

function buildStandardProjectName(customer: CustomerRecord | undefined, fallbackName: string, brand: string): string {
  const shortName = customer?.shortName || fallbackName.slice(0, 6);
  if (!shortName) return '';
  return `${shortName}-${brand}安全建设项目`;
}

function getDefaultExpectedSignDate(): string {
  const now = new Date();
  const future = new Date(now.getFullYear(), now.getMonth() + 1, Math.min(28, now.getDate()));
  return getTodayStr(future);
}

interface StaffOption {
  id: string;
  name: string;
  department?: string;
  title?: string;
}

const StaffPickerInput: React.FC<{
  value: string;
  onChange: (next: string) => void;
  options: StaffOption[];
  placeholder?: string;
  hasError?: boolean;
}> = ({ value, onChange, options, placeholder = '输入或选择姓名', hasError }) => {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = React.useId();

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    const list = q
      ? options.filter((o) =>
          `${o.name} ${o.department || ''} ${o.title || ''}`.toLowerCase().includes(q)
        )
      : options;
    return list.slice(0, 8);
  }, [options, value]);

  useEffect(() => {
    setActiveIdx(0);
  }, [value, open]);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${activeIdx}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open, listId]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <input
        role="combobox"
        aria-label={placeholder}
        aria-autocomplete="list"
        aria-expanded={open && filtered.length > 0}
        aria-controls={open && filtered.length ? listId : undefined}
        aria-activedescendant={open && filtered[activeIdx] ? `${listId}-${activeIdx}` : undefined}
        onBlur={() => setOpen(false)}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            return;
          }
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
            return;
          }
          if (!open || filtered.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((i) => (i + 1) % filtered.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            const picked = filtered[activeIdx];
            if (picked) {
              onChange(picked.name);
              setOpen(false);
            }
          }
        }}
        className={`oa-input h-8 pr-7 text-xs ${
          hasError ? 'border-[#DC2626] ring-1 ring-[#DC2626]/25 focus:border-[#DC2626]' : ''
        }`}
      />
      {value && (
        <button
          type="button"
          aria-label="清空人员"
          onClick={() => {
            onChange('');
            containerRef.current?.querySelector('input')?.focus();
            setOpen(true);
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-3 w-3" />
        </button>
      )}
      <AnimatePresence>
        {open && filtered.length > 0 && (
          <motion.div
            role="listbox" id={listId} aria-label={placeholder}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-48 overflow-y-auto rounded-lg border border-[#DCE3EE] bg-white py-1 shadow-lg"
          >
            {filtered.map((opt, idx) => {
              const selected = opt.name === value.trim();
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  id={`${listId}-${idx}`}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(opt.name);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition ${
                    idx === activeIdx
                      ? 'bg-[#EEF3FF] text-[#1D46B8]'
                      : 'text-slate-700 hover:bg-[#F7F9FC]'
                  }`}
                >
                  <div className="min-w-0 truncate">
                    <span className="font-semibold">{opt.name}</span>
                    {(opt.department || opt.title) && (
                      <span className="ml-1.5 text-[10.5px] text-slate-400">
                        {[opt.department, opt.title].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const ProjectFormDrawer: React.FC<ProjectFormDrawerProps> = ({ open, onClose }) => {
  const {
    customers: localCustomers,
    projects,
    methodologyConfig,
    getVisibleHubRows,
    addProject,
    updateCustomer,
    isFeatureEnabled,
    pushToast,
    user,
  } = useOAStore();
  const projectChannels = useProjectChannels(open);
  const { employees, attendanceList } = useHRStore();
  const { salesStaff, preSalesStaff, deliveryStaff } = useOrgDirectory();
  const deliveries = useMemo(() => getVisibleHubRows('projectDelivery'), [getVisibleHubRows]);

  const hrCoreEnabled = isFeatureEnabled('hr.core');
  const ironTriangleEnabled = isFeatureEnabled('sales.ironTriangle');
  const riskOptions = methodologyConfig.options.riskTypes;
  const [scoped, setScoped] = useState<CustomerRecord[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customersFailed, setCustomersFailed] = useState(false);
  const [retryCustomers, setRetryCustomers] = useState(0);
  const proposalFileRef = useRef<HTMLInputElement>(null);
  const customers = API_MODE === 'remote' ? scoped : localCustomers;
  const firstCustomer = customers[0];
  useEffect(() => {
    if (!open || API_MODE !== 'remote') return;
    const controller = new AbortController();
    setScoped([]);
    setCustomerName('');
    setLoadingCustomers(true);
    setCustomersFailed(false);
    void listScopedCustomers({}, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') setScoped(res.data.items);
        else setCustomersFailed(true);
      })
      .catch(() => { if (!controller.signal.aborted) setCustomersFailed(true); })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCustomers(false);
      });
    return () => controller.abort();
  }, [open, user?.id, retryCustomers]);

  const [customerName, setCustomerName] = useState(firstCustomer?.name || '');
  const [brand, setBrand] = useState<string>('深信服');
  const [projectName, setProjectName] = useState(() =>
    buildStandardProjectName(firstCustomer, firstCustomer?.name || '', '深信服')
  );
  const [isCustomProjectName, setIsCustomProjectName] = useState(false);

  const [operationMode, setOperationMode] = useState<'standard' | 'ironTriangle'>(() =>
    ironTriangleEnabled &&
    (firstCustomer?.isIronTriangle || firstCustomer?.tier === '明星客户' || firstCustomer?.tier === '金牛客户')
      ? 'ironTriangle'
      : 'standard'
  );
  const [admissionType, setAdmissionType] = useState<IronTriangleAdmissionType>('KA客户主导');
  const [isKeyProject, setIsKeyProject] = useState(
    Boolean(firstCustomer?.isIronTriangle || firstCustomer?.tier === '明星客户' || firstCustomer?.tier === '金牛客户')
  );
  const [promoteKaPool, setPromoteKaPool] = useState(true);

  const [projectType, setProjectType] = useState<'自产' | '过单'>('自产');
  const [bizMode, setBizMode] = useState<ProjectBizMode>('自产');
  const [sourceMode, setSourceMode] = useState<ProjectSourceMode>('选型');
  const [channelId, setChannelId] = useState<string>('');
  const [demandScenario, setDemandScenario] = useState<string>(DEMAND_SCENARIO_PRESETS[0]);
  const [productLine, setProductLine] = useState<string>('边界安全');
  const [followMode, setFollowMode] = useState<'主导项目' | '选型报价' | '配合跟进'>('主导项目');
  const [winStatus, setWinStatus] = useState<'必签' | '可控' | '参与'>('可控');
  const [riskType, setRiskType] = useState<ProjectRecord['riskType'] | ''>('');
  const [riskError, setRiskError] = useState('');
  const [salesOwnerError, setSalesOwnerError] = useState('');
  const [teamError, setTeamError] = useState('');
  const [expectedSignDate, setExpectedSignDate] = useState(getDefaultExpectedSignDate);
  const [driver, setDriver] = useState('等保合规与核心扩容');
  const [salesOwner, setSalesOwner] = useState(
    firstCustomer?.salesOwner || user?.name || (API_MODE === 'remote' ? '' : '向望俊')
  );
  const [preSalesOwner, setPreSalesOwner] = useState(
    firstCustomer?.preSalesOwner || (API_MODE === 'remote' ? '' : '李嘉豪')
  );
  const [afterSalesOwner, setAfterSalesOwner] = useState(
    firstCustomer?.afterSalesOwner || (API_MODE === 'remote' ? '' : '何志伟')
  );
  const [proposalFileName, setProposalFileName] = useState('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string | number | boolean>>({});
  const [keepAfterSubmit, setKeepAfterSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [continuing, setContinuing] = useState(false);

  const [items, setItems] = useState<EquipmentLineItem[]>(() => createInitialEquipmentItems('深信服'));

  const formDirtyRef = useRef(false);
  const {
    draftSavedAt,
    promptVisible: draftPromptVisible,
    saveDraft,
    saveDraftNow,
    restoreDraft,
    clearDraft,
    dismissPrompt,
  } = useFormDraft<ProjectFormDraftState>({
    formKey: 'project_create',
    accountKey: user?.id || user?.username || 'guest',
    enabled: open,
    debounceMs: 650,
  });

  const buildDraftSnapshot = (): ProjectFormDraftState => ({
    customerName,
    brand,
    projectName,
    isCustomProjectName,
    operationMode,
    admissionType,
    isKeyProject,
    promoteKaPool,
    projectType,
    bizMode,
    sourceMode,
    channelId,
    demandScenario,
    productLine,
    followMode,
    winStatus,
    riskType,
    expectedSignDate,
    driver,
    salesOwner,
    preSalesOwner,
    afterSalesOwner,
    proposalFileName,
    items,
  });

  useEffect(() => {
    if (!open) {
      formDirtyRef.current = false;
      return;
    }
    if (!formDirtyRef.current) return;
    saveDraft({
      customerName,
      brand,
      projectName,
      isCustomProjectName,
      operationMode,
      admissionType,
      isKeyProject,
      promoteKaPool,
      projectType,
      bizMode,
      sourceMode,
      channelId,
      demandScenario,
      productLine,
      followMode,
      winStatus,
      riskType,
      expectedSignDate,
      driver,
      salesOwner,
      preSalesOwner,
      afterSalesOwner,
      proposalFileName,
      items,
    });
  }, [
    open,
    customerName,
    brand,
    projectName,
    isCustomProjectName,
    operationMode,
    admissionType,
    isKeyProject,
    promoteKaPool,
    projectType,
    bizMode,
    sourceMode,
    channelId,
    demandScenario,
    productLine,
    followMode,
    winStatus,
    riskType,
    expectedSignDate,
    driver,
    salesOwner,
    preSalesOwner,
    afterSalesOwner,
    proposalFileName,
    items,
    saveDraft,
  ]);

  const handleRestoreDraft = () => {
    const draft = restoreDraft();
    if (!draft) return;
    formDirtyRef.current = false;
    setCustomerName(draft.customerName || '');
    setBrand(draft.brand || '深信服');
    setProjectName(draft.projectName || '');
    setIsCustomProjectName(Boolean(draft.isCustomProjectName));
    setOperationMode(draft.operationMode === 'ironTriangle' ? 'ironTriangle' : 'standard');
    setAdmissionType(draft.admissionType || 'KA客户主导');
    setIsKeyProject(Boolean(draft.isKeyProject));
    setPromoteKaPool(draft.promoteKaPool !== false);
    setProjectType(draft.projectType === '过单' ? '过单' : '自产');
    setBizMode(draft.bizMode || (draft.projectType === '过单' ? '过单' : '自产'));
    setSourceMode(draft.sourceMode || '选型');
    setChannelId(draft.channelId || '');
    setDemandScenario(draft.demandScenario || DEMAND_SCENARIO_PRESETS[0]);
    setProductLine(draft.productLine || inferProductLineFromBrand(draft.brand));
    setFollowMode(draft.followMode || '主导项目');
    setWinStatus(draft.winStatus || '可控');
    setRiskType(draft.riskType || '');
    setExpectedSignDate(draft.expectedSignDate || getDefaultExpectedSignDate());
    setDriver(draft.driver || '等保合规与核心扩容');
    setSalesOwner(draft.salesOwner || '');
    setPreSalesOwner(draft.preSalesOwner || '');
    setAfterSalesOwner(draft.afterSalesOwner || '');
    setProposalFileName(draft.proposalFileName || '');
    setItems(
      Array.isArray(draft.items) && draft.items.length > 0
        ? draft.items
        : createInitialEquipmentItems(draft.brand || '深信服')
    );
    setRiskError('');
    pushToast('已恢复暂存草稿', 'success');
  };

  useEffect(() => {
    if (!open) return;
    setRiskError('');
    setSalesOwnerError('');
    setTeamError('');
    if (!customerName && firstCustomer) {
      setCustomerName(firstCustomer.name);
      setSalesOwner(firstCustomer.salesOwner || user?.name || (API_MODE === 'remote' ? '' : '向望俊'));
      setPreSalesOwner(firstCustomer.preSalesOwner || (API_MODE === 'remote' ? '' : '李嘉豪'));
      setAfterSalesOwner(firstCustomer.afterSalesOwner || (API_MODE === 'remote' ? '' : '何志伟'));
      if (!isCustomProjectName) {
        setProjectName(buildStandardProjectName(firstCustomer, firstCustomer.name, brand));
      }
    }
  }, [open, customerName, firstCustomer, user, isCustomProjectName, brand]);

  // 整数分精确累加多行产品设备明细总金额
  const totalAmount = useMemo(() => calculateEquipmentTotal(items), [items]);
  const totalQty = useMemo(
    () => items.reduce((sum, it) => sum + (Number.isFinite(it.qty) && it.qty > 0 ? it.qty : 0), 0),
    [items]
  );

  // 同客户在跟商机撞单预警（优先标出同品牌冲突）
  const collisionProjects = useMemo(() => {
    if (!customerName) return [];
    return projects
      .filter(
        (p) =>
          p.customerName === customerName &&
          p.projectStatus !== '丢单' &&
          p.stageSwitchOpen !== false
      )
      .sort((a, b) => (b.brand === brand ? 1 : 0) - (a.brand === brand ? 1 : 0))
      .slice(0, 3);
  }, [projects, customerName, brand]);
  const sameBrandCollisionCount = useMemo(
    () => collisionProjects.filter((p) => p.brand === brand).length,
    [collisionProjects, brand]
  );

  // hr.core 关闭时静默跳过人事智能推荐，绝不干扰手动选人立项
  const ironRec = useMemo(() => {
    if (!hrCoreEnabled) {
      return { preSales: null, delivery: null };
    }
    return recommendIronTriangleTeam({
      brand,
      employees,
      attendanceList,
      projects,
      deliveries,
    });
  }, [hrCoreEnabled, brand, employees, attendanceList, projects, deliveries]);

  // 选客户自动带出销售/售前/交付负责人与标准项目命名
  const handleCustomerChange = (nextCusName: string) => {
    formDirtyRef.current = true;
    setCustomerName(nextCusName);
    const matched = customers.find((c) => c.name === nextCusName);
    if (matched) {
      setSalesOwner(matched.salesOwner || user?.name || (API_MODE === 'remote' ? '' : '向望俊'));
      setPreSalesOwner(matched.preSalesOwner || (API_MODE === 'remote' ? '' : '李嘉豪'));
      setAfterSalesOwner(matched.afterSalesOwner || (API_MODE === 'remote' ? '' : '何志伟'));
      if (!isCustomProjectName) {
        setProjectName(buildStandardProjectName(matched, matched.name, brand));
      }
      if (ironTriangleEnabled && (matched.isIronTriangle || matched.tier === '明星客户' || matched.tier === '金牛客户')) {
        setOperationMode('ironTriangle');
        setAdmissionType('KA客户主导');
        setIsKeyProject(true);
      } else if (ironTriangleEnabled && totalAmount >= 500000) {
        setAdmissionType('金额阈值准入');
      }
    }
  };

  const handleBrandChange = (nextBrand: string) => {
    formDirtyRef.current = true;
    setBrand(nextBrand);
    const matched = customers.find((c) => c.name === customerName);
    if (!isCustomProjectName) {
      setProjectName(buildStandardProjectName(matched, customerName, nextBrand));
    }
    setItems((prev) =>
      prev.map((it, idx) => (idx === 0 && !it.model.trim() ? { ...it, brand: nextBrand } : it))
    );
  };

  const handleModeChange = (mode: 'standard' | 'ironTriangle') => {
    formDirtyRef.current = true;
    setOperationMode(mode);
    if (mode === 'ironTriangle') {
      setIsKeyProject(true);
    }
  };

  const addItemRow = () => {
    formDirtyRef.current = true;
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length}`,
        brand,
        productName: '',
        invoiceName: '安全与网络设备',
        model: '',
        spec: '',
        unit: '套',
        qty: 1,
        unitPrice: 0,
        taxRate: 13,
        isStrategic: true,
      },
    ]);
  };

  const resetToStandardName = () => {
    const matched = customers.find((c) => c.name === customerName);
    setProjectName(buildStandardProjectName(matched, customerName, brand));
    setIsCustomProjectName(false);
  };

  const submit = async (continueCreate: boolean, isDraft = false) => {
    if (submitting) return;
    const matchedCus = customers.find((c) => c.name === customerName);
    const autoName =
      projectName.trim() || buildStandardProjectName(matchedCus, customerName, brand);

    if (!customerName) {
      pushToast('请选择关联客户', 'warning');
      return;
    }

    if (isDraft) {
      saveDraftNow(buildDraftSnapshot());
      pushToast(`草稿「${autoName || '未命名项目'}」已暂存`, 'info');
      onClose();
      return;
    }

    // 风险类型必填校验
    if (!riskType || !riskOptions.includes(riskType)) {
      setRiskError('请选择项目风险类型');
      pushToast('请选择项目风险类型', 'warning');
      return;
    }
    setRiskError('');

    if (!salesOwner.trim()) {
      setSalesOwnerError('请指定销售负责人');
      pushToast('请指定销售负责人', 'warning');
      return;
    }
    setSalesOwnerError('');

    if (!expectedSignDate) {
      pushToast('请选择预计签约日期', 'warning');
      return;
    }

    if (items.length === 0 || items.some((it) => !it.productName.trim() || it.qty <= 0 || it.unitPrice <= 0)) {
      pushToast('请至少填写一条完整的产品设备明细（名称、数量与单价均需有效）', 'warning');
      return;
    }

    if (operationMode === 'ironTriangle' && (!preSalesOwner.trim() || !afterSalesOwner.trim())) {
      setTeamError('重点项目须配齐售前与交付负责人');
      pushToast('重点项目须配齐销售、售前与交付负责人', 'warning');
      return;
    }
    setTeamError('');

    const today = getTodayStr();
    const realCoachCount = (matchedCus?.contacts || []).filter(
      (ct) => ct.stance === '教练' || ct.tendency === '教练'
    ).length;
    const realBrandCount = new Set(items.map((i) => i.brand).filter(Boolean)).size || 1;
    const ironCode =
      operationMode === 'ironTriangle'
        ? `ZD-${today.slice(0, 4)}-${String(Math.floor(Math.random() * 800 + 110))}`
        : undefined;

    const selectedChannel = projectChannels.find((c) => c.id === channelId);
    const channelExt = {
      channelId: selectedChannel?.id || '',
      channelName: selectedChannel?.name || '',
      channelLevel: selectedChannel?.tier || '',
      demandScenario: demandScenario.trim() || driver.trim() || '常规安全建设',
      bizMode,
      sourceMode,
      productLine: productLine || inferProductLineFromBrand(brand),
    };

    const payload: Omit<ProjectRecord, 'id' | 'code'> = {
      name: autoName,
      customerName,
      customerShortName: matchedCus?.shortName || customerName.slice(0, 6),
      winStatus,
      projectStatus: '跟单中',
      riskType,
      projectType: bizMode === '过单' ? '过单' : projectType,
      followMode,
      driver: driver.trim() || demandScenario.trim() || '常规建设需求',
      expectedSignDate,
      expectedAmount: totalAmount,
      salesOwner: salesOwner.trim(),
      preSalesOwner: preSalesOwner.trim() || (API_MODE === 'remote' ? '' : '李嘉豪'),
      afterSalesOwner: afterSalesOwner.trim() || (API_MODE === 'remote' ? '' : '何志伟'),
      stage: '需求挖掘',
      source: '主动拓展',
      loanStatus: '无借测',
      followCount: 1,
      lastFollowAt: today,
      brand,
      stagnantDays: 0,
      stageStayDays: 0,
      stageEnteredAt: today,
      strategyPlan:
        operationMode === 'ironTriangle'
          ? `已按「${admissionType}」纳入重点项目（${ironCode}），安排首次需求识别与现网勘查。`
          : '完成需求初调研，安排首次技术交流。',
      nextPlan: '本周内完成关键人拜访与需求确认。',
      isKeyProject: isKeyProject || operationMode === 'ironTriangle',
      operationMode,
      ironTriangleCode: ironCode,
      admissionType: operationMode === 'ironTriangle' ? admissionType : undefined,
      stageSwitchOpen: true,
      hasProposalFile: Boolean(proposalFileName),
      proposalFileName: proposalFileName || undefined,
      items,
      pocMeetings:
        operationMode === 'ironTriangle'
          ? { kickoff: false, midterm: false, report: false, signedReportUploaded: false }
          : undefined,
      deliveryPreReviews:
        operationMode === 'ironTriangle'
          ? { siteSurvey: false, costCoverage: false, slaPreAudit: false }
          : undefined,
      reviewGates:
        operationMode === 'ironTriangle'
          ? { ati: '未触发', atb: '未触发', handoverSigned: false }
          : undefined,
      evidenceFiles: {},
      ironTriangleValue:
        operationMode === 'ironTriangle'
          ? {
              coachCount: realCoachCount,
              productLinesCovered: realBrandCount,
              techWinRateBoost: '待 POC 验证',
              annualOutputWan:
                matchedCus?.revenueHistory?.y2026 ?? Number((totalAmount / 10000).toFixed(1)),
              milestoneSummary: `已建立重点项目档案（${ironCode}），销售/售前/交付三方协同推进。`,
            }
          : undefined,
    };

    setContinuing(continueCreate);
    setSubmitting(true);
    try {
      const result = await createProjectApi({ ...payload, ...channelExt });
      if (result.source === 'fallback') {
        pushToast('项目未保存，请核对客户及产品明细', 'warning');
        return;
      }
      if (result.source === 'remote') {
        pushToast('项目已创建', 'success');
      } else {
        const createdId = addProject(payload);
        saveProjectChannelMeta(createdId || result.data.id, channelExt);
      }

      if (result.source === 'mock' && operationMode === 'ironTriangle' && promoteKaPool && matchedCus && !matchedCus.isIronTriangle) {
        updateCustomer(matchedCus.id, {
          isIronTriangle: true,
          operationStatus: '经营中',
          salesOwner: salesOwner.trim(),
          preSalesOwner: preSalesOwner.trim(),
          afterSalesOwner: afterSalesOwner.trim(),
        });
      }

      clearDraft();
      formDirtyRef.current = false;

      if (!continueCreate) {
        setRiskType('');
        setChannelId('');
        setBizMode('自产');
        setSourceMode('选型');
        setDemandScenario('');
        setProposalFileName('');
        setIsCustomProjectName(false);
        if (API_MODE === 'remote') {
          setItems(createInitialEquipmentItems(brand));
        }
        onClose();
      } else if (!keepAfterSubmit) {
        setRiskType('');
        setChannelId('');
        setDemandScenario('');
        setProposalFileName('');
        setIsCustomProjectName(false);
        setProjectName(buildStandardProjectName(matchedCus, customerName, brand));
        if (API_MODE === 'remote') {
          setItems(createInitialEquipmentItems(brand));
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={() => !submitting && onClose()}
      title="新建项目"
      badge={
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            operationMode === 'ironTriangle'
              ? 'bg-indigo-50 text-[#3730A3] ring-1 ring-indigo-200'
              : 'bg-[#EEF3FF] text-[#1D46B8]'
          }`}
        >
          {operationMode === 'ironTriangle' && <IronTriangleGlyph className="h-3 w-3 text-[#4338CA]" />}
          <span>{operationMode === 'ironTriangle' ? '重点项目' : '普通项目'}</span>
        </span>
      }
      tone={operationMode === 'ironTriangle' ? 'indigo' : 'brand'}
      widthClass="max-w-4xl"
      bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5 [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]"
      footer={
        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-500">
            <input
              type="checkbox"
              checked={keepAfterSubmit}
              onChange={(e) => setKeepAfterSubmit(e.target.checked)}
              className="h-4 w-4 rounded border-[#CBD5E1]"
            />
            继续创建时保留当前表单
          </label>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submit(false, true)}
              className="oa-btn-ghost min-h-[38px] px-2 text-xs disabled:opacity-50 sm:min-h-[32px] sm:px-3"
            >
              暂存草稿
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submit(true)}
              className="oa-btn-ghost min-h-[38px] px-2 text-xs disabled:opacity-50 sm:min-h-[32px] sm:px-3"
            >
              {submitting && continuing ? '提交中…' : '提交并继续'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submit(false)}
              className="oa-btn-brand min-h-[38px] px-2.5 text-xs disabled:opacity-50 sm:min-h-[32px] sm:px-3.5"
            >
              {submitting && !continuing ? '提交中…' : '提交立项'}
            </button>
          </div>
        </div>
      }
    >
      <div
        className="space-y-5 text-xs"
        onChangeCapture={() => {
          formDirtyRef.current = true;
        }}
      >
        <AnimatePresence initial={false}>
          {draftPromptVisible && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C7D8FE]/90 bg-[#EEF3FF]/65 px-3 py-2 text-xs text-[#1D46B8]"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                <span>
                  有未提交草稿
                  {draftSavedAt ? (
                    <span className="ml-1.5 tabular-nums text-slate-500">
                      {formatDraftSavedAt(draftSavedAt)}
                    </span>
                  ) : null}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRestoreDraft}
                  className="inline-flex h-6 items-center gap-1 rounded-md bg-[#2356D8] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#1B44B0] active:scale-[0.98]"
                >
                  <RotateCcw className="h-3 w-3" />
                  恢复草稿
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearDraft();
                    pushToast('已清除暂存草稿', 'info');
                  }}
                  className="h-6 rounded-md px-2 text-[11px] font-medium text-slate-500 transition hover:bg-white/80 hover:text-slate-800"
                >
                  清除
                </button>
                <button
                  type="button"
                  aria-label="忽略草稿提示"
                  onClick={dismissPrompt}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-white/80 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {/* 普通项目 vs 重点项目（铁三角）分流 */}
        {ironTriangleEnabled && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <button
                type="button"
                aria-pressed={operationMode === 'standard'}
                onClick={() => handleModeChange('standard')}
                className={`rounded-xl border p-2.5 text-left transition sm:p-3.5 ${
                  operationMode === 'standard'
                    ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                    : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
                }`}
              >
                <div className="font-bold text-slate-900">普通项目</div>
                <div className="mt-1 text-[11px] leading-snug text-slate-500">标准七步法商机跟进</div>
              </button>

              <button
                type="button"
                aria-pressed={operationMode === 'ironTriangle'}
                onClick={() => handleModeChange('ironTriangle')}
                className={`rounded-xl border p-2.5 text-left transition sm:p-3.5 ${
                  operationMode === 'ironTriangle'
                    ? 'border-[#4338CA] bg-indigo-50/75 ring-1 ring-[#4338CA]'
                    : 'border-[#E2E8F0] bg-white hover:border-indigo-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="flex items-center gap-1 font-bold text-[#3730A3]">
                    <IronTriangleGlyph className="h-3.5 w-3.5 shrink-0 text-[#4338CA]" />
                    <span>重点项目</span>
                  </span>
                  <span className="rounded bg-[#4338CA] px-1.5 py-0.5 text-[9.5px] font-bold text-white sm:text-[10px]">
                    铁三角
                  </span>
                </div>
                <div className="mt-1 text-[11px] leading-snug text-slate-600">
                  销售、售前、交付全程协同
                </div>
              </button>
            </div>
            {operationMode === 'standard' && totalAmount >= 500000 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/55 px-3.5 py-2 text-[11.5px] text-[#3730A3]">
                <span>
                  预签 <strong className="tabular-nums">¥{(totalAmount / 10000).toFixed(1)} 万</strong>（满 50 万），建议切换重点项目
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleModeChange('ironTriangle');
                    setAdmissionType('金额阈值准入');
                  }}
                  className="rounded-lg bg-[#4338CA] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#3730A3]"
                >
                  切换重点项目
                </button>
              </div>
            )}
          </div>
        )}

        {/* 基本信息 */}
        <DrawerSection title="基本信息" icon={<Briefcase className="h-3.5 w-3.5" />} tone="brand">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="mb-1.5 block font-medium text-slate-600">
                客户名称 <span className="text-[#DC2626]">*</span>
              </label>
              <Select
                aria-label="客户名称"
                showSearch
                loading={loadingCustomers}
                disabled={loadingCustomers}
                className="w-full"
                placeholder={loadingCustomers ? '正在读取客户列表…' : '搜索并选择客户'}
                value={customerName || undefined}
                onChange={(val) => handleCustomerChange(val || '')}
                optionFilterProp="searchText"
                options={customers.map((c) => ({
                  value: c.name,
                  label: c.name,
                  searchText: `${c.name} ${c.shortName || ''} ${c.industry1 || ''} ${c.tier || ''}`.toLowerCase(),
                  customer: c,
                }))}
                optionRender={(oriOption) => {
                  const c = (oriOption.data as { customer: CustomerRecord }).customer;
                  return (
                    <div className="flex items-center justify-between gap-2 py-0.5">
                      <span className="truncate font-medium text-slate-800">{c.name}</span>
                      {c.tier && (
                        <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                          {c.tier}
                        </span>
                      )}
                    </div>
                  );
                }}
                notFoundContent={
                  <div className="py-3 text-center text-xs text-slate-400">暂无可选客户</div>
                }
              />
              {customersFailed && (
                <div role="alert" className="mt-2 flex items-center justify-between text-xs text-[#B45309]">
                  客户列表加载失败
                  <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setRetryCustomers((v) => v + 1)}>重新加载</button>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-medium text-slate-600">
                  项目名称 <span className="text-[#DC2626]">*</span>
                </label>
                {isCustomProjectName && (
                  <button
                    type="button"
                    onClick={resetToStandardName}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2356D8] hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    恢复标准命名
                  </button>
                )}
              </div>
              <input
                value={projectName}
                onChange={(e) => {
                  setProjectName(e.target.value);
                  setIsCustomProjectName(Boolean(e.target.value.trim()));
                }}
                aria-label="项目名称"
                placeholder="选客户后自动生成标准命名"
                className="oa-input h-[34px] py-0"
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">
                风险类型 <span className="text-[#DC2626]">*</span>
              </label>
              <Select
                aria-label="风险类型"
                className="w-full"
                status={riskError ? 'error' : undefined}
                placeholder="请选择风险类型"
                value={riskType || undefined}
                onChange={(val) => {
                  setRiskType((val as ProjectRecord['riskType']) || '');
                  if (val) setRiskError('');
                }}
                options={riskOptions.map((r) => ({ value: r, label: r }))}
              />
              {riskError && (
                <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#DC2626]">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  <span>{riskError}</span>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">把握度池</label>
              <SegmentedSwitch
                ariaLabel="把握度池"
                value={winStatus}
                onChange={setWinStatus}
                options={WIN_STATUS_OPTIONS}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">主品牌</label>
              <VendorSelect
                ariaLabel="主品牌"
                value={brand}
                brands={BRAND_CHOICES}
                onChange={(nextBrand) => {
                  handleBrandChange(nextBrand);
                  setProductLine(inferProductLineFromBrand(nextBrand));
                }}
              />
            </div>

            {isFeatureEnabled('basics.channel') && (
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">关联渠道</label>
                <Select
                  aria-label="关联渠道"
                  showSearch
                  allowClear
                  optionFilterProp="label"
                  placeholder="直客"
                  value={channelId || undefined}
                  onChange={(val) => {
                    formDirtyRef.current = true;
                    setChannelId(val || '');
                  }}
                  className="w-full"
                  options={projectChannels.map((c) => ({
                    value: c.id,
                    label: `${c.name} · ${c.tier}`,
                  }))}
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">主产品线</label>
              <Select
                aria-label="主产品线"
                showSearch
                value={productLine}
                onChange={(val) => {
                  formDirtyRef.current = true;
                  setProductLine(val);
                }}
                className="w-full"
                options={PRODUCT_LINE_OPTIONS.map((line) => ({ value: line, label: line }))}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">业务类型</label>
              <SegmentedSwitch
                ariaLabel="业务类型"
                value={bizMode}
                onChange={(v) => {
                  formDirtyRef.current = true;
                  setBizMode(v);
                  setProjectType(v === '过单' ? '过单' : '自产');
                }}
                options={[
                  { value: '自产', label: '自产' },
                  { value: '支撑', label: '支撑' },
                  { value: '过单', label: '过单' },
                ]}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">来源方式</label>
              <SegmentedSwitch
                ariaLabel="来源方式"
                value={sourceMode}
                onChange={setSourceMode}
                options={[
                  { value: '选型', label: '选型' },
                  { value: '替换', label: '替换' },
                  { value: '协同', label: '协同' },
                ]}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">需求场景</label>
              <input
                list="oa-demand-scenario-presets"
                value={demandScenario}
                onChange={(e) => setDemandScenario(e.target.value)}
                aria-label="需求场景"
                placeholder="例如：等保 2.0 三级合规建设"
                className="oa-input h-[34px] py-0"
              />
              <datalist id="oa-demand-scenario-presets">
                {DEMAND_SCENARIO_PRESETS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">跟进方式</label>
              <SegmentedSwitch
                ariaLabel="跟进方式"
                value={followMode}
                onChange={setFollowMode}
                options={FOLLOW_MODE_OPTIONS}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">
                预签日期 <span className="text-[#DC2626]">*</span>
              </label>
              <input
                aria-label="预计签约日"
                type="date"
                value={expectedSignDate}
                onChange={(e) => setExpectedSignDate(e.target.value)}
                className="oa-input h-[34px] py-0 tabular-nums"
              />
            </div>

            <AnimatePresence initial={false}>
              {collisionProjects.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden sm:col-span-2 lg:col-span-3"
                >
                  <div
                    className={`rounded-lg border px-3 py-2 text-[11.5px] ${
                      sameBrandCollisionCount > 0
                        ? 'border-amber-300/90 bg-amber-50/70 text-amber-950'
                        : 'border-[#E2E8F0] bg-[#F7F9FC] text-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle
                          className={`h-3.5 w-3.5 shrink-0 ${
                            sameBrandCollisionCount > 0 ? 'text-[#D97706]' : 'text-[#2356D8]'
                          }`}
                        />
                        {sameBrandCollisionCount > 0
                          ? `撞单提醒：该客户已有 ${sameBrandCollisionCount} 个同品牌（${brand}）在跟项目`
                          : `该客户当前有 ${collisionProjects.length} 个在跟项目`}
                      </span>
                      <span className="text-[10.5px] font-normal text-slate-500">请核对避免重复立项</span>
                    </div>
                    <div className="mt-1.5 divide-y divide-black/5">
                      {collisionProjects.map((p) => (
                        <div
                          key={p.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-1 text-[11px]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <VendorLogo brand={p.brand} size="xs" />
                            <span className="truncate font-medium text-slate-900">{p.name}</span>
                            {p.brand === brand && (
                              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                同品牌
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 tabular-nums text-slate-500">
                            <span>{p.salesOwner}</span>
                            <span>{p.stage}</span>
                            <span className="font-semibold text-slate-700">
                              ¥{(p.expectedAmount / 10000).toFixed(1)}万
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="sm:col-span-2 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
                <span className="font-medium text-slate-600">预签总金额（按设备明细汇总）</span>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-base font-bold text-[#1D46B8]">
                    ¥{totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: totalAmount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    （¥{(totalAmount / 10000).toFixed(2)}万 · {items.length} 项）
                  </span>
                </div>
              </div>
            </div>
          </div>
        </DrawerSection>

        {/* 协同责任人 */}
        <DrawerSection
          title={operationMode === 'ironTriangle' ? '铁三角协同责任人' : '项目协同责任人'}
          icon={<Users className="h-3.5 w-3.5" />}
          tone={operationMode === 'ironTriangle' ? 'indigo' : 'brand'}
          className={operationMode === 'ironTriangle' ? 'border-indigo-200' : ''}
          extra={
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isKeyProject || operationMode === 'ironTriangle'}
                  onChange={(e) => setIsKeyProject(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#2356D8]"
                />
                <span>标记重点项目</span>
              </label>
              {operationMode === 'ironTriangle' && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#3730A3]">
                  <input
                    type="checkbox"
                    checked={promoteKaPool}
                    onChange={(e) => setPromoteKaPool(e.target.checked)}
                    className="rounded border-indigo-300 text-[#4338CA]"
                  />
                  <span>转入 KA 客户池</span>
                </label>
              )}
            </div>
          }
        >
          {/* 仅当 hr.core 开启时展示人事智能配阵推荐条；关闭时静默隐藏，不影响手动选人立项 */}
          {hrCoreEnabled && (ironRec.preSales || ironRec.delivery) && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>按主品牌资质与在途负荷推荐配阵</span>
                  {isKnownVendor(brand) && <VendorLogo brand={brand} size="xs" variant="pill" />}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  {ironRec.preSales && (
                    <span>
                      售前：<strong className="text-slate-800">{ironRec.preSales.name}</strong>（{ironRec.preSales.reason}）
                    </span>
                  )}
                  {ironRec.delivery && (
                    <span>
                      交付：<strong className="text-slate-800">{ironRec.delivery.name}</strong>（{ironRec.delivery.reason}）
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (ironRec.preSales) setPreSalesOwner(ironRec.preSales.name);
                  if (ironRec.delivery) setAfterSalesOwner(ironRec.delivery.name);
                  pushToast(`已配齐 ${brand} 推荐售前与交付负责人`, 'success');
                }}
                className="rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FE]"
              >
                一键应用推荐
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                销售负责人 <span className="text-[#DC2626]">*</span>
              </label>
              <StaffPickerInput
                value={salesOwner}
                onChange={(next) => {
                  formDirtyRef.current = true;
                  setSalesOwner(next);
                  if (next.trim()) setSalesOwnerError('');
                }}
                options={salesStaff}
                placeholder="输入或选择销售负责人"
                hasError={Boolean(salesOwnerError)}
              />
              {salesOwnerError && (
                <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#DC2626]">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  <span>{salesOwnerError}</span>
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                售前负责人 {operationMode === 'ironTriangle' ? <span className="text-[#DC2626]">*</span> : ''}
              </label>
              <StaffPickerInput
                value={preSalesOwner}
                onChange={(next) => {
                  formDirtyRef.current = true;
                  setPreSalesOwner(next);
                  if (next.trim() && afterSalesOwner.trim()) setTeamError('');
                }}
                options={preSalesStaff}
                placeholder="输入或选择售前负责人"
                hasError={Boolean(teamError && !preSalesOwner.trim())}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                交付负责人 {operationMode === 'ironTriangle' ? <span className="text-[#DC2626]">*</span> : ''}
              </label>
              <StaffPickerInput
                value={afterSalesOwner}
                onChange={(next) => {
                  formDirtyRef.current = true;
                  setAfterSalesOwner(next);
                  if (next.trim() && preSalesOwner.trim()) setTeamError('');
                }}
                options={deliveryStaff}
                placeholder="输入或选择交付负责人"
                hasError={Boolean(teamError && !afterSalesOwner.trim())}
              />
            </div>
          </div>
          {teamError && (
            <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#DC2626]">
              <AlertCircle className="h-3 w-3 shrink-0" />
              <span>{teamError}</span>
            </div>
          )}

          {operationMode === 'ironTriangle' && (
            <div className="mt-3.5 space-y-3 border-t border-indigo-100 pt-3">
              <div className="grid grid-cols-1 gap-3 divide-y divide-[#EDF2F7] text-[11px] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="pt-1 sm:pr-3 sm:pt-0">
                  <div className="font-semibold text-slate-800">AR 客户经理 · {salesOwner || '待定'}</div>
                  <div className="mt-0.5 text-slate-500">统筹客户关系、预算与商务谈判</div>
                </div>
                <div className="pt-2 sm:px-3 sm:pt-0">
                  <div className="font-semibold text-slate-800">SR 方案专家 · {preSalesOwner || '待定'}</div>
                  <div className="mt-0.5 text-slate-500">主导技术交流、POC 签认与评审</div>
                </div>
                <div className="pt-2 sm:pl-3 sm:pt-0">
                  <div className="font-semibold text-slate-800">FR 交付经理 · {afterSalesOwner || '待定'}</div>
                  <div className="mt-0.5 text-slate-500">前置勘查、三方交接与终验闭环</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EDF2F7] pt-2.5 text-[11px]">
                <span className="font-semibold text-[#3730A3]">准入方式：</span>
                {(['金额阈值准入', '战略标杆特批', 'KA客户主导'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={admissionType === t}
                    onClick={() => setAdmissionType(t)}
                    className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                      admissionType === t
                        ? 'bg-[#4338CA] text-white'
                        : 'bg-white text-slate-600 ring-1 ring-indigo-200 hover:bg-indigo-50'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </DrawerSection>

        {/* 产品设备配置与算价明细 */}
        <DrawerSection
          title="产品设备明细"
          icon={<Package className="h-3.5 w-3.5" />}
          tone="emerald"
          noPadding
          extra={
            <button type="button" onClick={addItemRow} className="oa-btn-subtle min-h-[32px] px-2.5 text-[11px] sm:h-7 sm:min-h-0">
              <Plus className="h-3 w-3" />
              新增设备行
            </button>
          }
        >
          {/* 手机端堆叠式卡片录入（消灭多列表单压扁） */}
          <div className="divide-y divide-[#EDF2F7] md:hidden">
            {items.length === 0 ? (
              <div className="px-4 py-6 text-center text-slate-400">
                暂无设备行，点击右上角「新增设备行」添加明细
              </div>
            ) : (
              <>
                {items.map((it, idx) => {
                  const rowSubtotal = calculateEquipmentTotal([it]);
                  return (
                    <div key={it.id} className="space-y-2.5 px-3.5 py-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#EEF3FF] font-mono text-[10.5px] font-bold text-[#1D46B8]">
                            {idx + 1}
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            小计 ¥{rowSubtotal.toLocaleString('zh-CN', {
                              minimumFractionDigits: rowSubtotal % 1 === 0 ? 0 : 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          title="删除该行"
                          aria-label="删除设备行"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">品牌</label>
                          <VendorSelect
                            size="small"
                            value={it.brand}
                            brands={DEFAULT_VENDOR_BRANDS}
                            onChange={(brandVal) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, brand: brandVal } : x))
                              )
                            }
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">规格型号</label>
                          <input
                            value={it.model}
                            onChange={(e) =>
                              setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, model: e.target.value } : x)))
                            }
                            aria-label="规格型号"
                            placeholder="型号"
                            className="oa-input h-8 px-2.5 py-0 font-mono text-xs"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">产品名称</label>
                          <input
                            value={it.productName}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, productName: e.target.value } : x))
                              )
                            }
                            aria-label="产品名称"
                            placeholder="输入产品名称"
                            className="oa-input h-8 px-2.5 py-0 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">数量</label>
                          <MoneyInput
                            prefix=""
                            step="1"
                            min={1}
                            value={it.qty}
                            onChange={(raw) =>
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.id === it.id ? { ...x, qty: Math.max(1, Number(raw) || 1) } : x
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">含税单价 (元)</label>
                          <MoneyInput
                            value={it.unitPrice}
                            onChange={(raw) =>
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.id === it.id
                                    ? { ...x, unitPrice: Math.max(0, Number(raw) || 0) }
                                    : x
                                )
                              )
                            }
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="flex items-center justify-between bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-slate-600 tabular-nums">
                    合计 {items.length} 项 · 共 {totalQty} 台/套
                  </span>
                  <span className="font-bold tabular-nums text-[#2356D8]">
                    ¥{totalAmount.toLocaleString('zh-CN', {
                      minimumFractionDigits: totalAmount % 1 === 0 ? 0 : 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="oa-table min-w-[660px] text-xs">
              <thead>
                <tr>
                  <th className="w-[126px] py-2 pl-3 pr-1.5">原厂品牌</th>
                  <th className="px-1.5 py-2">产品名称</th>
                  <th className="w-[140px] px-1.5 py-2">规格型号</th>
                  <th className="w-20 px-1.5 py-2 text-right">数量</th>
                  <th className="w-32 px-1.5 py-2 text-right">含税单价</th>
                  <th className="w-28 px-2 py-2 text-right">小计</th>
                  <th className="w-9 py-2 pr-2" />
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                      暂无设备行，点击右上角「新增设备行」添加明细
                    </td>
                  </tr>
                ) : (
                  items.map((it) => {
                    const rowSubtotal = calculateEquipmentTotal([it]);
                    return (
                      <tr key={it.id} className="group/row transition-colors hover:bg-[#F8FAFF]/75">
                        <td className="py-1.5 pl-3 pr-1.5">
                          <VendorSelect
                            size="small"
                            surface="ghost"
                            value={it.brand}
                            brands={DEFAULT_VENDOR_BRANDS}
                            onChange={(brandVal) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, brand: brandVal } : x))
                              )
                            }
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            value={it.productName}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, productName: e.target.value } : x))
                              )
                            }
                            aria-label="产品名称"
                            placeholder="输入产品名称"
                            className="oa-cell-input h-7 font-medium text-slate-900"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            value={it.model}
                            onChange={(e) =>
                              setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, model: e.target.value } : x)))
                            }
                            aria-label="规格型号"
                            placeholder="型号"
                            className="oa-cell-input h-7 font-mono text-[11.5px] text-slate-600"
                          />
                        </td>
                        <td className="border-r border-[#F1F5F9] px-2 py-1.5">
                          <MoneyInput
                            surface="cell"
                            prefix=""
                            step="1"
                            min={1}
                            value={it.qty}
                            onChange={(raw) =>
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.id === it.id ? { ...x, qty: Math.max(1, Number(raw) || 1) } : x
                                )
                              )
                            }
                          />
                        </td>
                        <td className="py-1.5 pl-2.5 pr-1.5">
                          <MoneyInput
                            surface="cell"
                            value={it.unitPrice}
                            onChange={(raw) =>
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.id === it.id
                                    ? { ...x, unitPrice: Math.max(0, Number(raw) || 0) }
                                    : x
                                )
                              )
                            }
                            inputClassName="font-semibold"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                          ¥{rowSubtotal.toLocaleString('zh-CN', {
                            minimumFractionDigits: rowSubtotal % 1 === 0 ? 0 : 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-1.5 pr-2 text-center">
                          <button
                            type="button"
                            aria-label="删除设备行"
                            onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 opacity-65 transition hover:bg-rose-50 hover:text-[#DC2626] group-hover/row:opacity-100"
                            title="删除该行"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {items.length > 0 && (
                <tfoot>
                  <tr className="bg-[#FAFBFD]">
                    <td colSpan={3} className="px-2.5 py-2 font-semibold text-slate-700">
                      明细合计（{items.length} 项）
                    </td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-slate-700">
                      {totalQty}
                    </td>
                    <td className="px-2 py-2 text-right text-slate-400">—</td>
                    <td className="px-2 py-2 text-right font-bold tabular-nums text-[#2356D8]">
                      ¥{totalAmount.toLocaleString('zh-CN', {
                        minimumFractionDigits: totalAmount % 1 === 0 ? 0 : 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </DrawerSection>

        {/* 驱动力与方案 */}
        <DrawerSection title="驱动力与方案" icon={<Upload className="h-3.5 w-3.5" />} tone="cyan">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">项目驱动力</label>
              <input aria-label="项目驱动力" value={driver} onChange={(e) => setDriver(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">方案附件</label>
              <input
                ref={proposalFileRef}
                type="file"
                accept=".ppt,.pptx,.pdf,.doc,.docx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  formDirtyRef.current = true;
                  setProposalFileName(file.name);
                }}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => proposalFileRef.current?.click()}
                  className="oa-btn-ghost h-[38px] min-w-0 flex-1 justify-center text-xs active:scale-[0.98]"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{proposalFileName || '选择方案 PPT / PDF'}</span>
                </button>
                {proposalFileName && (
                  <button
                    type="button"
                    aria-label="移除方案附件"
                    onClick={() => {
                      formDirtyRef.current = true;
                      setProposalFileName('');
                    }}
                    className="inline-flex h-[38px] w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE3EE] text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#DC2626]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
          <DynamicCustomFieldsSection
            entity="project"
            values={customFieldValues}
            onChange={(next) => {
              formDirtyRef.current = true;
              setCustomFieldValues(next);
            }}
          />
        </DrawerSection>
      </div>
    </Drawer>
  );
};
