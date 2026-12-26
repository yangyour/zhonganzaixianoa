import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  DatePicker,
  InputNumber,
  Popconfirm,
  Select,
  Switch,
  Table,
  Tooltip,
  type TableColumnsType,
} from 'antd';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { API_MODE } from '@/services/http';
import { ExternalConfigPage } from '@/pages/admin/ExternalConfigPage';
import { BRAND_CONFIG } from '@/config/brand';
import {
  ADMIN_MODULE_OPTIONS,
  AUDIT_MODULE_LABELS,
  exportAuditLogs,
  DICT_DOMAINS,
  createAdmin,
  createDictionary,
  createDictionaryItem,
  createOAuthClient,
  deleteAdmin,
  deleteDictionaryItem,
  deleteOAuthClient,
  getDictDomain,
  getSystemRuntime,
  getSystemSettings,
  listAdmins,
  listAuditLogs,
  listDictionaries,
  listLoginLogs,
  listOAuthClients,
  rotateOAuthClientSecret,
  testChannelConnection,
  toggleDictionaryStatus,
  updateDictionaryItem,
  updateSystemSettings,
  type AdminAccountItem,
  type AuditChainSummary,
  type AuditLogRecord,
  type DictDomainKey,
  type DictEntryItem,
  type LoginLogRecord,
  type OAuthClientItem,
  type RuntimeComponentStatus,
  type SystemDictionary,
  type SystemRuntimeSnapshot,
  type SystemSettingsState,
} from '@/services/api/adminSystem.api';
import { StatusBadge } from '@/components/common/StatusBadge';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import { UnifiedAuthCenterPage } from '@/pages/admin/UnifiedAuthCenterPage';
import { AdminMenuManagePage } from '@/pages/admin/AdminMenuManagePage';
import { AdminConfigManagePage } from '@/pages/admin/AdminConfigManagePage';
import { MethodologyConfigPanel } from '@/components/crm/MethodologyConfigPanel';
import { AiAgentConfigPanel } from '@/components/ai/AiAgentConfigPanel';

type RangePickerValue = React.ComponentProps<typeof DatePicker.RangePicker>['value'];

const CONNECT_SIDEBAR = [
  { id: 'integration-setting', label: '通知与存储', icon: 'Cable' },
  { id: 'integration-setting-external', label: '外部服务', icon: 'Plug' },
  { id: 'apiConfiguration', label: '开放接口', icon: 'KeyRound' },
];

const SYSTEM_SIDEBAR = [
  { id: 'common-setting', label: '常规设置', icon: 'Settings' },
  { id: 'param-config', label: '参数配置', icon: 'SlidersHorizontal' },
  { id: 'manager-setting', label: '管理员设置', icon: 'UserCog' },
  { id: 'log', label: '审计日志', icon: 'ScrollText' },
  { id: 'license', label: '运行信息', icon: 'Info' },
];

const SYSTEM_PAGE_TITLES: Record<string, string> = {
  'common-setting': '常规设置',
  'param-config': '参数配置',
  'menu-manage': '菜单管理',
  'manager-setting': '管理员设置',
  log: '审计日志',
  license: '系统运行状态',
  dataDictionary: '数据字典',
  'integration-setting': '通知与存储',
  'integration-setting-external': '外部服务',
  apiConfiguration: '开放接口',
  'portal-auth': '权限与套餐',
  'sales-methodology': '销售方法论',
  'ai-agents': 'AI 智能体',
};

const GRANT_TYPE_OPTIONS = [
  { value: 'authorization_code', label: 'authorization_code' },
  { value: 'client_credentials', label: 'client_credentials' },
  { value: 'refresh_token', label: 'refresh_token' },
];

const SCOPE_OPTIONS = [
  { value: 'openid', label: 'openid' },
  { value: 'profile', label: 'profile' },
  { value: 'workflow:read', label: 'workflow:read' },
  { value: 'contract:read', label: 'contract:read' },
  { value: 'finance:sync', label: 'finance:sync' },
  { value: 'ticket:write', label: 'ticket:write' },
  { value: 'attachment:upload', label: 'attachment:upload' },
];

interface JsonDiffRow {
  key: string;
  label: string;
  isTranslated: boolean;
  kind: 'added' | 'removed' | 'changed' | 'same';
  beforeText: string;
  afterText: string;
}

const AUDIT_DIFF_FIELD_LABELS: Record<string, string> = {
  configKey: '参数键名',
  configName: '参数名称',
  configGroup: '参数分组',
  configValue: '参数值',
  valueType: '数据类型',
  isBuiltin: '系统内置',
  watermarkEnabled: '防泄密暗水印',
  sessionTimeoutMinutes: '会话超时时长',
  passwordMinLength: '密码最小长度',
  loginLockThreshold: '错误锁定阈值',
  name: '名称',
  title: '标题',
  code: '编码',
  status: '状态',
  remark: '备注',
  username: '账号',
  role: '角色',
  modules: '管理范围',
  orgScope: '数据范围',
  isSystem: '系统管理员',
  version: '版本',
  sortOrder: '排序号',
  category: '分类',
  levelBand: '职级范围',
  path: '路由地址',
  visible: '是否显示',
  perms: '权限标识',
  menuKey: '菜单标识',
  menuType: '菜单类型',
  clientId: '客户端标识',
  redirectUri: '回调地址',
  grantTypes: '授权模式',
  scopes: '权限范围',
  accessTokenValidity: '有效期（秒）',
};

function formatVersionTag(version?: string): string {
  const clean = (version || BRAND_CONFIG.version).trim().replace(/^v+/i, '');
  return clean ? `v${clean}` : `v${BRAND_CONFIG.version}`;
}

function formatJsonValue(v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return '空';
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

function buildJsonDiffRows(
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown> | null
): JsonDiffRow[] {
  const b = beforeData || {};
  const a = afterData || {};
  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  return keys.map((key) => {
    const hasB = Object.prototype.hasOwnProperty.call(b, key);
    const hasA = Object.prototype.hasOwnProperty.call(a, key);
    const bVal = b[key];
    const aVal = a[key];
    const bStr = JSON.stringify(bVal);
    const aStr = JSON.stringify(aVal);
    let kind: JsonDiffRow['kind'] = 'same';
    if (!hasB && hasA) kind = 'added';
    else if (hasB && !hasA) kind = 'removed';
    else if (bStr !== aStr) kind = 'changed';
    const mappedLabel = AUDIT_DIFF_FIELD_LABELS[key];
    return {
      key,
      label: mappedLabel || key,
      isTranslated: Boolean(mappedLabel),
      kind,
      beforeText: hasB ? formatJsonValue(bVal) : '—',
      afterText: hasA ? formatJsonValue(aVal) : '—',
    };
  });
}

function getRuntimeComponentIcon(key: RuntimeComponentStatus['key']) {
  const cls = 'h-3.5 w-3.5';
  switch (key) {
    case 'postgres':
      return <Database className={cls} />;
    case 'redis':
      return <Layers className={cls} />;
    case 'minio':
      return <HardDrive className={cls} />;
    case 'rabbitmq':
      return <Radio className={cls} />;
    case 'embedding':
      return <Cpu className={cls} />;
  }
}

function mapComponentStatusLabel(status: RuntimeComponentStatus['status']): string {
  if (status === 'online') return '运行正常';
  if (status === 'degraded') return '待响应';
  return '已超时';
}

const remote = API_MODE === 'remote';

function changes<T extends object>(current: T, saved: T) {
  const changed: Partial<T> = {};
  for (const key of Object.keys(current) as (keyof T)[]) {
    if (current[key] !== saved[key]) changed[key] = current[key];
  }
  return changed;
}

export const AdminSystemPage: React.FC = () => {
  const { sub = 'common-setting' } = useParams();
  const navigate = useNavigate();
  const { watermarkEnabled, setWatermarkEnabled, pushToast } = useOAStore();
  const [watermarkSaving, setWatermarkSaving] = useState(false);

  useEffect(() => {
    const label = SYSTEM_PAGE_TITLES[sub];
    if (!label) return;
    const targetTitle = `${label} · ${BRAND_CONFIG.shortName}`;
    document.title = targetTitle;
    const rafId = window.requestAnimationFrame(() => {
      document.title = targetTitle;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [sub]);

  /* ------------------ 常规设置 & 通知存储 ------------------ */
  const [settings, setSettings] = useState<SystemSettingsState | null>(null);
  const savedSettings = useRef<SystemSettingsState | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [intTab, setIntTab] = useState<'storage' | 'preview' | 'mail' | 'notify'>('storage');
  const [testingChannel, setTestingChannel] = useState(false);
  const [newOrgSecret, setNewOrgSecret] = useState('');
  const [showOrgSecretInput, setShowOrgSecretInput] = useState(false);
  const [newStorageAccessKey, setNewStorageAccessKey] = useState('');
  const [newStorageSecretKey, setNewStorageSecretKey] = useState('');
  const [showStorageSecretInput, setShowStorageSecretInput] = useState(false);
  const [newMailSecret, setNewMailSecret] = useState('');
  const [showMailSecretInput, setShowMailSecretInput] = useState(false);

  /* ------------------ 管理员设置 ------------------ */
  const [adminTab, setAdminTab] = useState<'sys' | 'sub'>('sys');
  const [admins, setAdmins] = useState<AdminAccountItem[]>([]);
  const [adminsLoading, setAdminsLoading] = useState(false);
  const [adminKw, setAdminKw] = useState('');
  const [addAdminOpen, setAddAdminOpen] = useState(false);
  const [naName, setNaName] = useState('');
  const [naAccount, setNaAccount] = useState('');
  const [naOrg, setNaOrg] = useState('总经办 / 战略运营中心');
  const [naModules, setNaModules] = useState<string[]>(['销售管理', '基础档案']);
  const [naScope, setNaScope] = useState('本部门及下级');

  /* ------------------ 103 组全宽数据字典 ------------------ */
  const [dicts, setDicts] = useState<SystemDictionary[]>([]);
  const [dictLoading, setDictLoading] = useState(false);
  const [dictDomain, setDictDomain] = useState<DictDomainKey>('all');
  const [dictCategory, setDictCategory] = useState<string | undefined>(undefined);
  const [dictKw, setDictKw] = useState('');
  const [activeDict, setActiveDict] = useState<SystemDictionary | null>(null);
  const [newDictOpen, setNewDictOpen] = useState(false);
  const [ndCode, setNdCode] = useState('');
  const [ndName, setNdName] = useState('');
  const [ndCategory, setNdCategory] = useState('客户档案');
  const [ndType, setNdType] = useState<'简单键值' | '树形字典'>('简单键值');
  const [ndEntriesText, setNdEntriesText] = useState('');

  // 字典抽屉行内增改状态
  const [newEntryCode, setNewEntryCode] = useState('');
  const [newEntryLabel, setNewEntryLabel] = useState('');
  const [newEntrySort, setNewEntrySort] = useState<number>(1);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemCode, setEditItemCode] = useState('');
  const [editItemLabel, setEditItemLabel] = useState('');
  const [editItemSort, setEditItemSort] = useState<number>(1);

  /* ------------------ 开放接口 OAuth2 ------------------ */
  const [oauthClients, setOauthClients] = useState<OAuthClientItem[]>([]);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthKw, setOauthKw] = useState('');
  const [creatingClient, setCreatingClient] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [ncId, setNcId] = useState('');
  const [ncName, setNcName] = useState('');
  const [ncGrants, setNcGrants] = useState<string[]>(['authorization_code', 'refresh_token']);
  const [ncScopes, setNcScopes] = useState<string[]>(['openid', 'profile']);
  const [ncRedirect, setNcRedirect] = useState('https://');
  const [ncValidity, setNcValidity] = useState<number>(7200);
  const [ncRemark, setNcRemark] = useState('');
  const [revealedSecretModal, setRevealedSecretModal] = useState<{
    clientId: string;
    name: string;
    secret: string;
  } | null>(null);

  /* ------------------ 审计日志 & 登录日志 ------------------ */
  const [logTab, setLogTab] = useState<'audit' | 'login'>('audit');
  const [dateRangeVal, setDateRangeVal] = useState<RangePickerValue>(null);
  const [dateRangeStr, setDateRangeStr] = useState<[string, string]>(['', '']);
  const [auditModuleFilter, setAuditModuleFilter] = useState<string | undefined>(undefined);
  const [loginSourceFilter, setLoginSourceFilter] = useState<string | undefined>(undefined);
  const [logKw, setLogKw] = useState('');
  const [exporting, setExporting] = useState(false);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const logSeq = useRef(0);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditSummary, setAuditSummary] = useState<AuditChainSummary | null>(null);
  const [loginLogs, setLoginLogs] = useState<LoginLogRecord[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [auditDetail, setAuditDetail] = useState<AuditLogRecord | null>(null);
  const [diffMode, setDiffMode] = useState<'table' | 'raw'>('table');

  /* ------------------ 运行信息 & 阿里云隔离组件 ------------------ */
  const [runtime, setRuntime] = useState<SystemRuntimeSnapshot | null>(null);
  const [runtimeLoading, setRuntimeLoading] = useState(false);

  /* ------------------ 数据加载方法 ------------------ */
  const loadDictionaries = useCallback(async () => {
    setDictLoading(true);
    try {
      const data = await listDictionaries();
      setDicts(data);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '加载字典失败', 'error');
    } finally {
      setDictLoading(false);
    }
  }, [pushToast]);

  const settingsSeq = useRef(0);
  const loadSettings = useCallback(async () => {
    const seq = ++settingsSeq.current;
    setSettings(null);
    try {
      const data = await getSystemSettings();
      if (seq !== settingsSeq.current) return;
      savedSettings.current = data;
      setSettings(data);
      setWatermarkEnabled(data.security.watermarkEnabled);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '加载系统配置失败', 'error');
    }
  }, [pushToast, setWatermarkEnabled]);

  useEffect(() => {
    setNewOrgSecret('');
    setNewStorageAccessKey('');
    setNewStorageSecretKey('');
    setNewMailSecret('');
    setShowOrgSecretInput(false);
    setShowStorageSecretInput(false);
    setShowMailSecretInput(false);
    setRevealedSecretModal(null);
    return () => { settingsSeq.current++; logSeq.current++; };
  }, [sub]);

  const loadAdmins = useCallback(async () => {
    setAdminsLoading(true);
    try {
      const data = await listAdmins();
      setAdmins(data);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '加载管理员失败', 'error');
    } finally {
      setAdminsLoading(false);
    }
  }, [pushToast]);

  const loadOAuthClients = useCallback(async () => {
    setOauthLoading(true);
    try {
      const data = await listOAuthClients();
      setOauthClients(data);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '加载客户端失败', 'error');
    } finally {
      setOauthLoading(false);
    }
  }, [pushToast]);

  const auditQuery = useMemo(() => ({
    startDate: dateRangeStr[0] || undefined,
    endDate: dateRangeStr[1] || undefined,
    module: auditModuleFilter,
    keyword: logKw || undefined,
    page: auditPage,
  }), [dateRangeStr, auditModuleFilter, logKw, auditPage]);

  const loadLogs = useCallback(async (verify = false) => {
    const seq = ++logSeq.current;
    setLogsLoading(true);
    try {
      if (logTab === 'audit') {
        const result = await listAuditLogs(auditQuery);
        if (seq !== logSeq.current) return;
        setAuditLogs(result.items);
        setAuditTotal(result.total ?? result.items.length);
        setAuditSummary(result.summary);
        if (verify) pushToast(result.summary.allValid ? '校验通过' : '校验异常', result.summary.allValid ? 'success' : 'error');
      } else {
        const rows = await listLoginLogs({ ...auditQuery, source: loginSourceFilter });
        if (seq === logSeq.current) setLoginLogs(rows);
      }
    } catch {
      if (seq !== logSeq.current) return;
      setAuditLogs([]);
      setAuditTotal(0);
      setAuditSummary(null);
      setLoginLogs([]);
      pushToast('加载日志失败，请重试', 'error');
    } finally {
      if (seq === logSeq.current) setLogsLoading(false);
    }
  }, [auditQuery, loginSourceFilter, logTab, pushToast]);

  const handleExport = async () => {
    if (exporting || logsLoading) return;
    setExporting(true);
    try {
      await exportAuditLogs(auditQuery);
    } catch {
      pushToast('导出失败，请检查权限或稍后重试', 'error');
    } finally {
      setExporting(false);
    }
  };

  const loadRuntime = useCallback(async () => {
    setRuntimeLoading(true);
    try {
      const snap = await getSystemRuntime();
      setRuntime(snap);
    } catch (e) {
      setRuntime(null);
      pushToast(e instanceof Error ? e.message : '获取运行状态失败', 'error');
    } finally {
      setRuntimeLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (sub === 'dataDictionary') {
      void loadDictionaries();
    } else if (sub === 'common-setting') {
      void loadSettings();
    } else if (sub === 'integration-setting') {
      void loadSettings();
      void loadRuntime();
    } else if (sub === 'manager-setting') {
      void loadAdmins();
    } else if (sub === 'apiConfiguration') {
      void loadOAuthClients();
    } else if (sub === 'log') {
      void loadLogs();
    } else if (sub === 'license') {
      void loadRuntime();
      void loadSettings();
    }
  }, [sub, loadDictionaries, loadSettings, loadAdmins, loadOAuthClients, loadLogs, loadRuntime]);

  /* ------------------ 派生筛选数据 ------------------ */
  const domainCounts = useMemo(() => {
    const counts: Record<DictDomainKey, number> = {
      all: dicts.length,
      customer: 0,
      sales: 0,
      delivery: 0,
      finance: 0,
      synergy: 0,
    };
    dicts.forEach((d) => {
      const dom = getDictDomain(d.category);
      counts[dom] += 1;
    });
    return counts;
  }, [dicts]);

  const allSubCategories = useMemo(() => {
    const pool =
      dictDomain === 'all'
        ? dicts
        : dicts.filter((d) => getDictDomain(d.category) === dictDomain);
    return Array.from(new Set(pool.map((d) => d.category)));
  }, [dicts, dictDomain]);

  const allCategoryChoices = useMemo(
    () => Array.from(new Set(dicts.map((d) => d.category))),
    [dicts]
  );

  const visibleDicts = useMemo(() => {
    return dicts.filter((d) => {
      if (dictDomain !== 'all' && getDictDomain(d.category) !== dictDomain) return false;
      if (dictCategory && d.category !== dictCategory) return false;
      if (dictKw.trim()) {
        const kw = dictKw.trim().toLowerCase();
        const matchHead =
          d.code.toLowerCase().includes(kw) ||
          d.name.toLowerCase().includes(kw) ||
          d.category.toLowerCase().includes(kw);
        const matchEntry = d.entries.some(
          (e) => e.code.toLowerCase().includes(kw) || e.label.toLowerCase().includes(kw)
        );
        return matchHead || matchEntry;
      }
      return true;
    });
  }, [dicts, dictDomain, dictCategory, dictKw]);

  const systemAdminCount = useMemo(
    () => admins.filter((a) => a.isSystem).length,
    [admins]
  );

  const visibleAdmins = useMemo(() => {
    return admins.filter((a) => {
      if (adminTab === 'sys' ? !a.isSystem : a.isSystem) return false;
      if (adminKw.trim()) {
        const kw = adminKw.trim().toLowerCase();
        return (
          a.name.toLowerCase().includes(kw) ||
          a.username.toLowerCase().includes(kw) ||
          a.org.toLowerCase().includes(kw) ||
          a.modules.some((m) => m.toLowerCase().includes(kw))
        );
      }
      return true;
    });
  }, [admins, adminTab, adminKw]);

  const visibleOAuthClients = useMemo(() => {
    if (!oauthKw.trim()) return oauthClients;
    const kw = oauthKw.trim().toLowerCase();
    return oauthClients.filter(
      (c) =>
        c.clientId.toLowerCase().includes(kw) ||
        c.name.toLowerCase().includes(kw) ||
        c.redirectUri.toLowerCase().includes(kw)
    );
  }, [oauthClients, oauthKw]);

  const auditModuleOptions = useMemo(() => {
    if (remote) {
      const labels = new Map(Object.entries(AUDIT_MODULE_LABELS));
      for (const row of auditLogs) if (row.moduleCode) labels.set(row.moduleCode, row.module);
      return Array.from(labels, ([value, name]) => ({
        value,
        label: [...labels.values()].filter(label => label === name).length > 1 ? `${name} · ${value}` : name,
      }));
    }
    const fixed = ['数据字典', '系统设置', '管理员授权', '开放接口', '商务管理', '销售管理', '经营分析', '外部对接'];
    const dynamic = auditLogs.map((l) => l.module);
    return Array.from(new Set([...fixed, ...dynamic])).map((m) => ({ value: m, label: m }));
  }, [auditLogs]);

  const copyText = useCallback(
    async (text: string, label = '内容') => {
      try {
        await navigator.clipboard.writeText(text);
        pushToast(`已复制${label}`, 'info');
      } catch {
        pushToast('复制失败，请检查剪贴板权限', 'error');
      }
    },
    [pushToast]
  );

  /* ------------------ 字典操作处理 ------------------ */
  const openDictDrawer = useCallback((dict: SystemDictionary) => {
    setActiveDict(dict);
    setNewEntryCode('');
    setNewEntryLabel('');
    setNewEntrySort(dict.entries.length + 1);
    setEditingItemId(null);
  }, []);

  const syncUpdatedDict = useCallback((updated: SystemDictionary) => {
    setDicts((prev) => prev.map((d) => (d.code === updated.code ? updated : d)));
    setActiveDict((prev) => (prev?.code === updated.code ? updated : prev));
  }, []);

  const handleToggleDictStatus = useCallback(
    async (record: SystemDictionary, checked: boolean) => {
      const nextStatus: '有效' | '停用' = checked ? '有效' : '停用';
      try {
        const updated = await toggleDictionaryStatus(record.code, nextStatus);
        syncUpdatedDict(updated);
        pushToast(`${record.name}已${checked ? '启用' : '停用'}`, 'success');
      } catch (e) {
        pushToast(e instanceof Error ? e.message : '更新状态失败', 'error');
      }
    },
    [pushToast, syncUpdatedDict]
  );

  const handleCreateDict = async () => {
    if (!ndCode.trim() || !ndName.trim()) {
      pushToast('请填写字典编码与名称', 'warning');
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(ndCode.trim())) {
      pushToast('字典编码仅支持字母开头及字母数字下划线', 'warning');
      return;
    }
    const parsedEntries = ndEntriesText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const [left, right] = line.includes('=')
          ? line.split('=')
          : line.includes(':')
          ? line.split(':')
          : [`${ndCode.trim()}_${idx + 1}`, line];
        return {
          code: (left || `${ndCode.trim()}_${idx + 1}`).trim(),
          label: (right || left || '').trim(),
          sort: idx + 1,
          enabled: true,
        };
      });

    try {
      const created = await createDictionary({
        code: ndCode.trim(),
        name: ndName.trim(),
        category: ndCategory,
        type: ndType,
        entries: parsedEntries.length ? parsedEntries : undefined,
      });
      setDicts((prev) => [created, ...prev]);
      setNewDictOpen(false);
      setNdCode('');
      setNdName('');
      setNdEntriesText('');
      openDictDrawer(created);
      pushToast(`已创建字典「${created.name}」`, 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '创建字典失败', 'error');
    }
  };

  const handleAddDictEntry = async () => {
    if (!activeDict) return;
    if (!newEntryCode.trim() || !newEntryLabel.trim()) {
      pushToast('请输入选项编码与显示名称', 'warning');
      return;
    }
    try {
      const updated = await createDictionaryItem(activeDict.code, {
        code: newEntryCode.trim(),
        label: newEntryLabel.trim(),
        sort: newEntrySort || activeDict.entries.length + 1,
        enabled: true,
      });
      syncUpdatedDict(updated);
      setNewEntryCode('');
      setNewEntryLabel('');
      setNewEntrySort(updated.entries.length + 1);
      pushToast('已添加字典项', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '添加选项失败', 'error');
    }
  };

  const handleStartEditEntry = (entry: DictEntryItem) => {
    setEditingItemId(entry.id);
    setEditItemCode(entry.code);
    setEditItemLabel(entry.label);
    setEditItemSort(entry.sort);
  };

  const handleSaveEditEntry = async (entryId: string) => {
    if (!activeDict) return;
    if (!editItemCode.trim() || !editItemLabel.trim()) {
      pushToast('编码与名称不能为空', 'warning');
      return;
    }
    try {
      const updated = await updateDictionaryItem(activeDict.code, entryId, {
        code: editItemCode.trim(),
        label: editItemLabel.trim(),
        sort: editItemSort,
      });
      syncUpdatedDict(updated);
      setEditingItemId(null);
      pushToast('已更新字典项', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '更新选项失败', 'error');
    }
  };

  const handleToggleDictEntry = async (entry: DictEntryItem, enabled: boolean) => {
    if (!activeDict) return;
    try {
      const updated = await updateDictionaryItem(activeDict.code, entry.id, { enabled });
      syncUpdatedDict(updated);
      pushToast(`${entry.label}已${enabled ? '启用' : '停用'}`, 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '更新状态失败', 'error');
    }
  };

  const handleMoveDictEntry = async (index: number, direction: -1 | 1) => {
    if (!activeDict) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= activeDict.entries.length) return;
    const current = activeDict.entries[index];
    const swap = activeDict.entries[targetIdx];
    try {
      await updateDictionaryItem(activeDict.code, current.id, { sort: swap.sort });
      const updated = await updateDictionaryItem(activeDict.code, swap.id, { sort: current.sort });
      syncUpdatedDict(updated);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '调整排序失败', 'error');
    }
  };

  const handleDeleteDictEntry = async (entryId: string) => {
    if (!activeDict) return;
    try {
      const updated = await deleteDictionaryItem(activeDict.code, entryId);
      syncUpdatedDict(updated);
      pushToast('已删除字典项', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '删除失败', 'error');
    }
  };

  /* ------------------ 常规与通知存储操作 ------------------ */
  const handleToggleWatermarkSetting = useCallback(
    async (checked: boolean) => {
      if (watermarkSaving || settingsSaving) return;
      const prevChecked = settings ? settings.security.watermarkEnabled : watermarkEnabled;
      setWatermarkEnabled(checked);
      setSettings((prev) =>
        prev ? { ...prev, security: { ...prev.security, watermarkEnabled: checked } } : prev
      );
      setWatermarkSaving(true);
      try {
        const updated = await updateSystemSettings({
          security: { watermarkEnabled: checked },
        });
        savedSettings.current = updated;
        setSettings(prev => prev && ({ ...prev, security: { ...prev.security, watermarkEnabled: updated.security.watermarkEnabled } }));
        setWatermarkEnabled(updated.security.watermarkEnabled);
        pushToast(checked ? '防泄密暗水印已开启' : '防泄密暗水印已关闭', 'success');
      } catch (e) {
        setWatermarkEnabled(prevChecked);
        setSettings((prev) =>
          prev ? { ...prev, security: { ...prev.security, watermarkEnabled: prevChecked } } : prev
        );
        pushToast(e instanceof Error ? e.message : '同步水印状态失败', 'error');
      } finally {
        setWatermarkSaving(false);
      }
    },
    [pushToast, setWatermarkEnabled, settings, settingsSaving, watermarkEnabled, watermarkSaving]
  );

  const handleSaveCommonSettings = async () => {
    const saved = savedSettings.current;
    if (!settings || !saved || settingsSaving || watermarkSaving) return;
    setSettingsSaving(true);
    try {
      const updated = await updateSystemSettings({
        orgSync: {
          ...changes(settings.orgSync, saved.orgSync),
          ...(newOrgSecret.trim() ? { appSecretPlain: newOrgSecret.trim() } : {}),
        },
        security: {
          ...changes(settings.security, saved.security),
          watermarkEnabled,
        },
      });
      savedSettings.current = updated;
      setSettings(updated);
      setNewOrgSecret('');
      setShowOrgSecretInput(false);
      pushToast('设置已保存', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '保存设置失败', 'error');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleSaveIntegrationSettings = async () => {
    const saved = savedSettings.current;
    if (!settings || !saved || settingsSaving || watermarkSaving) return;
    setSettingsSaving(true);
    try {
      // 首次填写地址时，服务端也需要界面上未手动改动的协议、端口和加密方式。
      const storage = changes(settings.storage, saved.storage);
      const mail = changes(settings.mail, saved.mail);
      if (storage.endpoint !== undefined || storage.bucket !== undefined) {
        storage.protocol = settings.storage.protocol;
        storage.useSSL = settings.storage.useSSL;
      }
      if (mail.smtpHost !== undefined) {
        mail.smtpPort = settings.mail.smtpPort;
        mail.useSsl = settings.mail.useSsl;
      }
      const updated = await updateSystemSettings({
        storage: {
          ...storage,
          ...(newStorageAccessKey.trim() ? { accessKeyPlain: newStorageAccessKey.trim() } : {}),
          ...(newStorageSecretKey.trim() ? { secretKeyPlain: newStorageSecretKey.trim() } : {}),
        },
        preview: changes(settings.preview, saved.preview),
        mail: {
          ...mail,
          ...(newMailSecret.trim() ? { authSecretPlain: newMailSecret.trim() } : {}),
        },
        notify: changes(settings.notify, saved.notify),
      });
      savedSettings.current = updated;
      setSettings(updated);
      setNewStorageAccessKey('');
      setNewStorageSecretKey('');
      setNewMailSecret('');
      setShowStorageSecretInput(false);
      setShowMailSecretInput(false);
      pushToast('配置已保存', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '保存配置失败', 'error');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleTestChannel = async () => {
    if (!settings || !savedSettings.current || testingChannel || settingsSaving) return;
    if (Object.keys(changes(settings[intTab], savedSettings.current[intTab])).length ||
        (intTab === 'storage' && (newStorageAccessKey || newStorageSecretKey)) ||
        (intTab === 'mail' && newMailSecret)) {
      pushToast('请先保存配置再测试', 'warning');
      return;
    }
    setTestingChannel(true);
    try {
      const res = await testChannelConnection(intTab);
      pushToast(`${res.message}（${res.latencyMs} ms）`, res.ok ? 'success' : 'error');
    } catch (e) {
      const blocked = e instanceof Error && e.message.includes('(403)');
      pushToast(blocked ? '未获准测试连接' : '连接测试失败，请稍后重试', 'error');
    } finally {
      setTestingChannel(false);
    }
  };

  /* ------------------ 管理员与 OAuth 操作 ------------------ */
  const handleAddAdmin = async () => {
    if (!naName.trim() || !naAccount.trim()) {
      pushToast('请填写姓名与账号', 'warning');
      return;
    }
    try {
      const created = await createAdmin({
        name: naName.trim(),
        username: naAccount.trim(),
        org: naOrg.trim() || '总经办',
        isSystem: adminTab === 'sys',
        modules: adminTab === 'sub' ? naModules : [],
        orgScope: adminTab === 'sub' ? naScope : '全公司',
      });
      setAdmins((prev) => [created, ...prev]);
      setNaName('');
      setNaAccount('');
      setAddAdminOpen(false);
      pushToast('管理员已添加', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '添加失败', 'error');
    }
  };

  const handleRemoveAdmin = useCallback(
    async (id: string) => {
      const target = admins.find((a) => a.id === id);
      if (target?.isSystem && admins.filter((a) => a.isSystem).length <= 1) {
        pushToast('系统至少保留一名系统管理员', 'warning');
        return;
      }
      try {
        await deleteAdmin(id);
        setAdmins((prev) => prev.filter((a) => a.id !== id));
        pushToast('已移除管理员', 'success');
      } catch (e) {
        pushToast(e instanceof Error ? e.message : '移除失败', 'error');
      }
    },
    [admins, pushToast]
  );

  const handleCreateClient = async () => {
    if (creatingClient) return;
    if (!ncId.trim()) {
      pushToast('请填写 Client ID', 'warning');
      return;
    }
    setCreatingClient(true);
    try {
      const res = await createOAuthClient({
        clientId: ncId.trim(),
        name: ncName.trim() || ncId.trim(),
        grantTypes: ncGrants,
        scopes: ncScopes,
        redirectUri: ncRedirect.trim(),
        accessTokenValidity: ncValidity || 7200,
        remark: ncRemark.trim(),
      });
      setOauthClients((prev) => [res.client, ...prev]);
      setNewClientOpen(false);
      setNcId('');
      setNcName('');
      setNcRedirect('https://');
      setNcRemark('');
      if (res.oneTimeSecret) setRevealedSecretModal({
        clientId: res.client.clientId,
        name: res.client.name,
        secret: res.oneTimeSecret,
      });
      pushToast(res.oneTimeSecret ? '客户端已创建' : '客户端已创建，重置密钥后可复制', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '创建客户端失败', 'error');
    } finally {
      setCreatingClient(false);
    }
  };

  const handleRotateSecret = async (client: OAuthClientItem) => {
    try {
      const res = await rotateOAuthClientSecret(client.id);
      if (!res.oneTimeSecret) throw new Error('未获取新密钥，请重试');
      setOauthClients((prev) => prev.map((c) => (c.id === client.id ? res.client : c)));
      if (res.oneTimeSecret) setRevealedSecretModal({
        clientId: res.client.clientId,
        name: res.client.name,
        secret: res.oneTimeSecret,
      });
      pushToast('已重置客户端密钥', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '重置失败', 'error');
    }
  };

  const handleDeleteClient = async (id: string) => {
    try {
      await deleteOAuthClient(id);
      setOauthClients((prev) => prev.filter((c) => c.id !== id));
      pushToast('客户端已删除', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '删除失败', 'error');
    }
  };

  const handleReverifyChain = async () => {
    setVerifyingChain(true);
    try {
      await loadLogs(true);
    } finally {
      setVerifyingChain(false);
    }
  };

  /* ------------------ Antd Table 列定义 ------------------ */
  const dictColumns: TableColumnsType<SystemDictionary> = useMemo(
    () => [
      {
        title: '字典编码',
        dataIndex: 'code',
        key: 'code',
        width: 170,
        sorter: (a, b) => a.code.localeCompare(b.code),
        render: (val: string) => (
          <CodeChip value={val} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
        ),
      },
      {
        title: '字典名称',
        dataIndex: 'name',
        key: 'name',
        width: 190,
        sorter: (a, b) => a.name.localeCompare(b.name, 'zh-CN'),
        render: (val: string, rec) => (
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-900">{val}</span>
            {rec.ruleProtected && (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                规则联动
              </span>
            )}
          </div>
        ),
      },
      {
        title: '业务分类',
        dataIndex: 'category',
        key: 'category',
        width: 120,
        sorter: (a, b) => a.category.localeCompare(b.category, 'zh-CN'),
        render: (val: string) => (
          <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-xs font-medium text-slate-600">
            {val}
          </span>
        ),
      },
      {
        title: '选项预览',
        key: 'preview',
        render: (_, rec) => {
          const activeEntries = rec.entries.filter((e) => e.enabled);
          const shown = activeEntries.slice(0, 3);
          const extra = activeEntries.length - shown.length;
          return (
            <div className="flex flex-wrap items-center gap-1">
              {shown.map((e) => (
                <span
                  key={e.id}
                  className="max-w-[110px] truncate rounded bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] text-slate-600 ring-1 ring-inset ring-[#E2E8F0]"
                  title={`${e.label} (${e.code})`}
                >
                  {e.label}
                </span>
              ))}
              {extra > 0 && (
                <span className="text-[11px] font-medium tabular-nums text-slate-400">
                  +{extra}
                </span>
              )}
            </div>
          );
        },
      },
      {
        title: '选项数',
        key: 'count',
        width: 88,
        align: 'right',
        sorter: (a, b) => a.entries.length - b.entries.length,
        render: (_, rec) => {
          const enabledCount = rec.entries.filter((e) => e.enabled).length;
          return (
            <span className="text-xs font-semibold tabular-nums text-slate-700">
              {enabledCount === rec.entries.length
                ? rec.entries.length
                : `${enabledCount}/${rec.entries.length}`}
            </span>
          );
        },
      },
      {
        title: '启用',
        dataIndex: 'status',
        key: 'status',
        width: 78,
        filters: [
          { text: '启用', value: '有效' },
          { text: '停用', value: '停用' },
        ],
        onFilter: (val, rec) => rec.status === val,
        render: (val: '有效' | '停用', rec) => (
          <span onClick={(e) => e.stopPropagation()}>
            <Switch
              size="small"
              checked={val === '有效'}
              onChange={(checked) => void handleToggleDictStatus(rec, checked)}
            />
          </span>
        ),
      },
      {
        title: '更新时间',
        dataIndex: 'updatedAt',
        key: 'updatedAt',
        width: 136,
        sorter: (a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''),
        render: (val: string) => (
          <span className="text-xs tabular-nums text-slate-400">{val || '—'}</span>
        ),
      },
      {
        title: '操作',
        key: 'actions',
        width: 100,
        align: 'right',
        render: (_, rec) => (
          <span onClick={(e) => e.stopPropagation()}>
            <ActionPill onClick={() => openDictDrawer(rec)}>维护选项</ActionPill>
          </span>
        ),
      },
    ],
    [handleToggleDictStatus, openDictDrawer, pushToast]
  );

  const adminColumns: TableColumnsType<AdminAccountItem> = useMemo(() => {
    const cols: TableColumnsType<AdminAccountItem> = [
      {
        title: '账号',
        dataIndex: 'username',
        key: 'username',
        width: adminTab === 'sys' ? 176 : 150,
        render: (val: string) => (
          <CodeChip value={val} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
        ),
      },
      {
        title: '姓名',
        dataIndex: 'name',
        key: 'name',
        width: adminTab === 'sys' ? 156 : 136,
        render: (val: string) => <AvatarChip name={val} showName />,
      },
      {
        title: '所属部门',
        dataIndex: 'org',
        key: 'org',
        width: adminTab === 'sys' ? 200 : 156,
        render: (val: string) => <span className="text-xs text-slate-600">{val}</span>,
      },
    ];
    if (adminTab === 'sys') {
      cols.push({
        title: '权限范围',
        key: 'scope',
        render: (_, rec) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/75">
              全模块权限
            </span>
            <span className="text-xs text-slate-500">{rec.orgScope || '全公司'}</span>
          </div>
        ),
      });
    } else {
      cols.push(
        {
          title: '授权模块',
          dataIndex: 'modules',
          key: 'modules',
          render: (mods: string[]) => (
            <div className="flex flex-wrap gap-1">
              {mods.map((m) => (
                <span
                  key={m}
                  className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-medium text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/75"
                >
                  {m}
                </span>
              ))}
            </div>
          ),
        },
        {
          title: '管辖范围',
          dataIndex: 'orgScope',
          key: 'orgScope',
          width: 170,
          render: (val: string) => <span className="text-xs text-slate-500">{val}</span>,
        }
      );
    }
    cols.push(
      {
        title: '授权日期',
        dataIndex: 'grantedAt',
        key: 'grantedAt',
        width: adminTab === 'sys' ? 132 : 112,
        render: (val: string) => <span className="text-xs tabular-nums text-slate-400">{val}</span>,
      },
      {
        title: '操作',
        key: 'action',
        width: 96,
        align: 'right',
        render: (_, rec) => {
          const isLastSystemAdmin = rec.isSystem && systemAdminCount <= 1;
          if (isLastSystemAdmin) {
            return (
              <Tooltip title="系统至少保留一名系统管理员">
                <span className="inline-flex">
                  <button
                    type="button"
                    disabled
                    title="系统至少保留一名系统管理员"
                    className="inline-flex cursor-not-allowed items-center gap-1 whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-400 ring-1 ring-inset ring-slate-200/90"
                  >
                    移除
                  </button>
                </span>
              </Tooltip>
            );
          }
          return (
            <Popconfirm
              title={`确认移除管理员「${rec.name}」？`}
              okText="移除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => void handleRemoveAdmin(rec.id)}
            >
              <span className="inline-flex">
                <ActionPill variant="danger">移除</ActionPill>
              </span>
            </Popconfirm>
          );
        },
      }
    );
    return cols;
  }, [adminTab, handleRemoveAdmin, pushToast, systemAdminCount]);

  const oauthColumns: TableColumnsType<OAuthClientItem> = useMemo(
    () => [
      {
        title: '客户端',
        key: 'client',
        width: 220,
        render: (_, rec) => (
          <div>
            {!remote && <div className="text-xs font-semibold text-slate-900">{rec.name}</div>}
            <div className="mt-1">
              <CodeChip value={rec.clientId} onCopied={() => pushToast('已复制 Client ID', 'info')} />
            </div>
          </div>
        ),
      },
      {
        title: '密钥',
        dataIndex: 'clientSecretMasked',
        key: 'secret',
        width: 148,
        render: (val: string) => (
          <span className="font-mono text-xs text-slate-500">{val}</span>
        ),
      },
      {
        title: remote ? '权限范围' : '授权模式',
        dataIndex: remote ? 'scopes' : 'grantTypes',
        key: 'grantTypes',
        width: 210,
        render: (types: string[]) => (
          <div className="flex flex-wrap gap-1">
            {types.map((t) => (
              <span
                key={t}
                className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-inset ring-slate-200/80"
              >
                {t}
              </span>
            ))}
          </div>
        ),
      },
      {
        title: '回调地址',
        dataIndex: 'redirectUri',
        key: 'redirectUri',
        ellipsis: true,
        render: (val: string) => (
          <Tooltip title={val}>
            <span className="font-mono text-xs text-slate-500">{val}</span>
          </Tooltip>
        ),
      },
      {
        title: '有效期',
        dataIndex: 'accessTokenValidity',
        key: 'validity',
        hidden: remote,
        width: 108,
        align: 'center',
        render: (val: number) => (
          <span className="whitespace-nowrap text-xs tabular-nums text-slate-600">{val} 秒</span>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 108,
        align: 'center',
        render: (val: '启用' | '停用') => (
          <StatusBadge value={val === '启用' ? '生效中' : '已停用'} />
        ),
      },
      {
        title: '操作',
        key: 'action',
        width: 196,
        align: 'right',
        render: (_, rec) => (
          <div className="inline-flex items-center gap-1.5">
            <ActionPill variant="neutral" onClick={() => copyText(rec.clientId, ' Client ID')}>
              <Copy className="h-3 w-3" />
              ID
            </ActionPill>
            <Popconfirm
              title="重置客户端密钥？"
              description="旧密钥将立即失效，请及时复制新密钥。"
              okText="重置"
              cancelText="取消"
              onConfirm={() => handleRotateSecret(rec)}
            >
              <span className="inline-flex">
                <ActionPill>
                  <RotateCcw className="h-3 w-3" />
                  重置
                </ActionPill>
              </span>
            </Popconfirm>
            <Popconfirm
              title={`确认删除客户端「${rec.clientId}」？`}
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => handleDeleteClient(rec.id)}
            >
              <span className="inline-flex">
                <ActionPill variant="danger">删除</ActionPill>
              </span>
            </Popconfirm>
          </div>
        ),
      },
    ],
    [copyText, pushToast]
  );

  const auditColumns: TableColumnsType<AuditLogRecord> = useMemo(
    () => [
      {
        title: '#',
        dataIndex: 'seqNo',
        key: 'seqNo',
        width: 56,
        sorter: (a, b) => a.seqNo - b.seqNo,
        render: (val: number) => (
          <span className="font-mono text-xs tabular-nums text-slate-400">#{val}</span>
        ),
      },
      {
        title: '操作人',
        dataIndex: 'operator',
        key: 'operator',
        width: 120,
        render: (val: string) => <AvatarChip name={val} showName />,
      },
      {
        title: '模块',
        dataIndex: 'module',
        key: 'module',
        width: 100,
        render: (val: string) => (
          <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-xs font-medium text-slate-700">
            {val}
          </span>
        ),
      },
      {
        title: '动作',
        dataIndex: 'action',
        key: 'action',
        width: 150,
        render: (val: string) => <span className="text-xs font-semibold text-slate-900">{val}</span>,
      },
      {
        title: '操作对象',
        dataIndex: 'target',
        key: 'target',
        ellipsis: true,
        render: (val: string) => (
          <Tooltip title={val}>
            <span className="text-xs text-slate-600">{val}</span>
          </Tooltip>
        ),
      },
      {
        title: '时间',
        dataIndex: 'time',
        key: 'time',
        width: 150,
        sorter: (a, b) => a.time.localeCompare(b.time),
        render: (val: string) => <span className="text-xs tabular-nums text-slate-500">{val}</span>,
      },
      {
        title: '来源 IP',
        dataIndex: 'ip',
        key: 'ip',
        width: 158,
        render: (val: string) => (
          <CodeChip
            value={val}
            className="pr-5"
            onCopied={(v) => pushToast(`已复制 IP ${v}`, 'info')}
          />
        ),
      },
      {
        title: '哈希链',
        key: 'hash',
        width: 155,
        render: (_, rec) => (
          <div className="inline-flex items-center gap-1.5">
            {rec.hashVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                <ShieldCheck className="h-3 w-3" />
                完整
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
                <ShieldAlert className="h-3 w-3" />
                异常
              </span>
            )}
            <span className="font-mono text-[11px] text-slate-400">
              {rec.currHash.slice(0, 8)}
            </span>
          </div>
        ),
      },
      {
        title: '变更详情',
        key: 'detail',
        width: 96,
        align: 'right',
        render: (_, rec) => (
          <span onClick={(e) => e.stopPropagation()}>
            <ActionPill
              onClick={() => {
                setDiffMode('table');
                setAuditDetail(rec);
              }}
            >
              变更详情
            </ActionPill>
          </span>
        ),
      },
    ],
    [pushToast]
  );

  const loginColumns: TableColumnsType<LoginLogRecord> = useMemo(
    () => [
      {
        title: '姓名',
        dataIndex: 'name',
        key: 'name',
        width: 120,
        render: (val: string) => <AvatarChip name={val} showName />,
      },
      {
        title: '账号',
        dataIndex: 'username',
        key: 'username',
        width: 135,
        render: (val: string) => <CodeChip value={val} copyable={false} />,
      },
      {
        title: '入口',
        dataIndex: 'source',
        key: 'source',
        width: 96,
        render: (val: string) => (
          <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-xs font-medium text-[#1D46B8]">
            {val}
          </span>
        ),
      },
      {
        title: '结果',
        dataIndex: 'status',
        key: 'status',
        width: 84,
        render: (val: '成功' | '失败') =>
          val === '成功' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11.5px] font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
              <CheckCircle2 className="h-3 w-3" />
              成功
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
              <XCircle className="h-3 w-3" />
              失败
            </span>
          ),
      },
      {
        title: '时间',
        dataIndex: 'time',
        key: 'time',
        width: 155,
        sorter: (a, b) => a.time.localeCompare(b.time),
        render: (val: string) => <span className="text-xs tabular-nums text-slate-500">{val}</span>,
      },
      {
        title: '终端',
        dataIndex: 'browser',
        key: 'browser',
        render: (val: string) => <span className="text-xs text-slate-600">{val}</span>,
      },
      {
        title: '来源 IP',
        dataIndex: 'ip',
        key: 'ip',
        width: 158,
        render: (val: string) => (
          <CodeChip
            value={val}
            className="pr-5"
            onCopied={(v) => pushToast(`已复制 IP ${v}`, 'info')}
          />
        ),
      },
      {
        title: '属地',
        dataIndex: 'location',
        key: 'location',
        width: 100,
        render: (val: string) => <span className="text-xs text-slate-500">{val}</span>,
      },
    ],
    [pushToast]
  );

  const runtimeColumns: TableColumnsType<RuntimeComponentStatus> = useMemo(
    () => [
      {
        title: '组件',
        key: 'name',
        width: 210,
        render: (_, rec) => (
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/75">
              {getRuntimeComponentIcon(rec.key)}
            </span>
            <div>
              <div className="text-xs font-semibold text-slate-900">{rec.name}</div>
              <div className="text-[11px] text-slate-400">{rec.engine}</div>
            </div>
          </div>
        ),
      },
      {
        title: '宿主机实例',
        dataIndex: 'container',
        key: 'container',
        hidden: !runtime?.components.some(item => item.container != null),
        width: 195,
        render: (val: string) => <CodeChip value={val} copyable={false} />,
      },
      {
        title: '内网地址',
        dataIndex: 'endpoint',
        key: 'endpoint',
        hidden: !runtime?.components.some(item => item.endpoint != null),
        width: 145,
        render: (val: string) => (
          <span className="font-mono text-xs tabular-nums text-slate-600">{val}</span>
        ),
      },
      {
        title: '隔离边界',
        dataIndex: 'isolation',
        key: 'isolation',
        hidden: !runtime?.components.some(item => item.isolation != null),
        render: (val: string) => (
          <span className="font-mono text-xs text-slate-700">{val}</span>
        ),
      },
      {
        title: '延迟',
        dataIndex: 'latencyMs',
        key: 'latencyMs',
        hidden: !runtime?.components.some(item => item.latencyMs != null),
        width: 82,
        align: 'right',
        render: (val: number, rec) => (
          <span className="text-xs font-medium tabular-nums text-slate-600">
            {rec.status === 'online' && val != null ? `${val} ms` : '—'}
          </span>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 96,
        align: 'right',
        render: (val: RuntimeComponentStatus['status']) => (
          <StatusBadge value={mapComponentStatusLabel(val)} />
        ),
      },
    ],
    [runtime]
  );

  const isMenuDomain = sub === 'menu-manage';
  const isDictDomain = sub === 'dataDictionary';
  const isAuthDomain = sub === 'portal-auth';
  const isMethodologyDomain = sub === 'sales-methodology';
  const isAiAgentsDomain = sub === 'ai-agents';
  const isConnectDomain = sub === 'integration-setting' || sub === 'integration-setting-external' || sub === 'apiConfiguration';

  const auditDiffRows = useMemo(
    () => (auditDetail ? buildJsonDiffRows(auditDetail.beforeData, auditDetail.afterData) : []),
    [auditDetail]
  );

  const onlineComponentCount = useMemo(
    () => runtime?.components.filter((c) => c.status === 'online').length ?? 0,
    [runtime]
  );

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F7F9FC]">
      {!isMenuDomain && !isDictDomain && !isAuthDomain && !isMethodologyDomain && !isAiAgentsDomain && (
        <AdminSidebar
          title={isConnectDomain ? '通知与接口' : '系统审计'}
          icon={isConnectDomain ? 'Plug' : 'SlidersHorizontal'}
          accentGradient="from-[#2356D8] to-[#1B44B0]"
          layoutId={isConnectDomain ? 'admin-connect-nav' : 'admin-sys-nav'}
          activeId={sub}
          onSelect={(id) => navigate(`/admin/system/${id}`)}
          items={isConnectDomain ? CONNECT_SIDEBAR : SYSTEM_SIDEBAR}
        />
      )}

      <div className="flex-1 overflow-y-auto bg-[#F7F9FC]">
        {/* 0. 菜单管理（全宽树形工作台） */}
        {sub === 'menu-manage' && <AdminMenuManagePage />}

        {/* 0.1 参数配置（系统配置工作台） */}
        {sub === 'param-config' && <AdminConfigManagePage />}

        {/* 0.2 统一门户鉴权与角色脱敏中心 */}
        {sub === 'portal-auth' && <UnifiedAuthCenterPage />}

        {/* 0.5 销售方法论与流程自定义配置中心 */}
        {sub === 'sales-methodology' && <MethodologyConfigPanel initialTab="stages" />}

        {/* 0.6 AI 数字助理与部门智能体配置中心 */}
        {sub === 'ai-agents' && <AiAgentConfigPanel />}

        {/* 1. 常规设置 */}
        {sub === 'common-setting' && settings && (
          <div>
            <FilterToolbar>
              <div className="flex w-full flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-3">
                  <StatusBadge value={settings.orgSync.syncEnabled ? '已启用' : '已停用'} />
                  <span className="text-xs tabular-nums text-slate-400">
                    {settings.orgSync.lastSyncAt && `最近同步 ${settings.orgSync.lastSyncAt}`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={settingsSaving || testingChannel || watermarkSaving}
                  onClick={() => void handleSaveCommonSettings()}
                  className="oa-btn-brand h-8 px-4 text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  {settingsSaving ? '保存中...' : '保存设置'}
                </button>
              </div>
            </FilterToolbar>

            <div className="px-4 py-5 lg:px-6">
              <div className="w-full space-y-5 text-xs">
              <SurfaceCard title="企业与组织同步">
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">主组织维护方式</label>
                    <Select
                      className="w-full"
                      value={settings.orgSync.mode}
                      onChange={(mode) =>
                        setSettings((prev) =>
                          prev ? { ...prev, orgSync: { ...prev.orgSync, mode } } : prev
                        )
                      }
                      options={[
                        { value: '自主维护并同步至钉钉', label: '自主维护并同步至钉钉' },
                        { value: '钉钉 / 企微组织单向拉取', label: '钉钉 / 企微组织单向拉取' },
                        { value: 'LDAP / AD 域同步', label: 'LDAP / AD 域同步' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-600">企业名称 *</label>
                    <input
                      value={settings.orgSync.corpName}
                      onChange={(e) =>
                        setSettings((prev) =>
                          prev
                            ? { ...prev, orgSync: { ...prev.orgSync, corpName: e.target.value } }
                            : prev
                        )
                      }
                      className="oa-input"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                      <span>CorpId</span>
                      <button
                        type="button"
                        onClick={() => copyText(settings.orgSync.corpId, ' CorpId')}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-[#2356D8]"
                      >
                        <Copy className="h-3 w-3" />
                        复制
                      </button>
                    </label>
                    <input
                      value={settings.orgSync.corpId}
                      onChange={(e) =>
                        setSettings((prev) =>
                          prev
                            ? { ...prev, orgSync: { ...prev.orgSync, corpId: e.target.value } }
                            : prev
                        )
                      }
                      className="oa-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                      <span>AppSecret（已脱敏 {settings.orgSync.appSecretMasked}）</span>
                      {!remote && <button
                        type="button"
                        onClick={() => setShowOrgSecretInput((v) => !v)}
                        className="text-slate-400 hover:text-slate-800"
                        title={showOrgSecretInput ? '隐藏输入' : '查看新密钥输入'}
                      >
                        {showOrgSecretInput ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>}
                    </label>
                    <input
                      type={showOrgSecretInput ? 'text' : 'password'}
                      value={newOrgSecret}
                      onChange={(e) => setNewOrgSecret(e.target.value)}
                      placeholder="留空保持当前密钥，输入新值即覆盖"
                      autoComplete="new-password"
                      className="oa-input font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block font-medium text-slate-600">组织同步回调地址</label>
                    <input
                      value={settings.orgSync.callbackUrl}
                      onChange={(e) =>
                        setSettings((prev) =>
                          prev
                            ? { ...prev, orgSync: { ...prev.orgSync, callbackUrl: e.target.value } }
                            : prev
                        )
                      }
                      className="oa-input font-mono"
                    />
                  </div>
                </div>
              </SurfaceCard>

              <SurfaceCard title="安全策略">
                <div className="divide-y divide-[#EDF2F7]">
                  <div className="flex items-center justify-between py-3 first:pt-0">
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">防泄密暗水印</div>
                      <div className="mt-0.5 text-xs text-slate-400">页面叠加当前员工姓名与日期</div>
                    </div>
                    <Switch
                      checked={settings ? settings.security.watermarkEnabled : watermarkEnabled}
                      disabled={settingsSaving}
                      loading={watermarkSaving}
                      onChange={(checked) => void handleToggleWatermarkSetting(checked)}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span className="text-[13px] font-medium text-slate-800">定时组织同步</span>
                    <Switch
                      checked={settings.orgSync.syncEnabled}
                      onChange={(syncEnabled) =>
                        setSettings((prev) =>
                          prev ? { ...prev, orgSync: { ...prev.orgSync, syncEnabled } } : prev
                        )
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-3">
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">会话超时（分钟）</label>
                      <Select
                        className="w-full"
                        value={settings.security.sessionTimeoutMinutes}
                        onChange={(v) =>
                          setSettings((prev) =>
                            prev ? { ...prev, security: { ...prev.security, sessionTimeoutMinutes: v } } : prev
                          )
                        }
                        options={[
                          { value: 30, label: '30 分钟' },
                          { value: 60, label: '60 分钟' },
                          { value: 120, label: '120 分钟' },
                          { value: 480, label: '8 小时' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">密码最小长度</label>
                      <Select
                        className="w-full"
                        value={settings.security.passwordMinLength}
                        onChange={(v) =>
                          setSettings((prev) =>
                            prev ? { ...prev, security: { ...prev.security, passwordMinLength: v } } : prev
                          )
                        }
                        options={[
                          { value: 8, label: '8 位' },
                          { value: 10, label: '10 位' },
                          { value: 12, label: '12 位' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">错误锁定阈值</label>
                      <Select
                        className="w-full"
                        value={settings.security.loginLockThreshold}
                        onChange={(v) =>
                          setSettings((prev) =>
                            prev ? { ...prev, security: { ...prev.security, loginLockThreshold: v } } : prev
                          )
                        }
                        options={[
                          { value: 3, label: '连续 3 次' },
                          { value: 5, label: '连续 5 次' },
                          { value: 10, label: '连续 10 次' },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              </SurfaceCard>
              </div>
            </div>
          </div>
        )}

        {/* 2. 管理员设置 */}
        {sub === 'manager-setting' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <SegmentedTabs
                layoutId="admin-mgr-tab"
                value={adminTab}
                onChange={(v) => setAdminTab(v as 'sys' | 'sub')}
                options={[
                  { value: 'sys', label: '系统管理员', count: admins.filter((a) => a.isSystem).length },
                  { value: 'sub', label: '分管管理员', count: admins.filter((a) => !a.isSystem).length },
                ]}
              />
              <div className="flex items-center gap-2">
                <SearchPillInput
                  value={adminKw}
                  onChange={setAdminKw}
                  placeholder="姓名 / 账号 / 部门"
                  widthClass="w-48"
                />
                <button
                  type="button"
                  onClick={() => setAddAdminOpen(true)}
                  className="oa-btn-brand h-8 px-3.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增管理员
                </button>
              </div>
            </FilterToolbar>

            <DataTableCard className="[&_.ant-table-thead_th::before]:!hidden">
              <Table<AdminAccountItem>
                rowKey="id"
                size="small"
                loading={adminsLoading}
                columns={adminColumns}
                dataSource={visibleAdmins}
                scroll={{ x: 820 }}
                pagination={{
                  pageSize: 10,
                  showSizeChanger: false,
                  showTotal: (t) => `共 ${t} 位`,
                }}
              />
            </DataTableCard>
          </div>
        )}

        {/* 3. 通知与存储 */}
        {sub === 'integration-setting-external' && <ExternalConfigPage />}
        {sub === 'integration-setting' && settings && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <SegmentedTabs
                layoutId="sys-int-tab"
                value={intTab}
                onChange={(v) => setIntTab(v as typeof intTab)}
                options={[
                  { value: 'storage', label: '文件存储' },
                  { value: 'preview', label: '附件预览' },
                  { value: 'mail', label: '邮件服务' },
                  { value: 'notify', label: '消息与短信' },
                ]}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testingChannel || settingsSaving}
                  onClick={() => void handleTestChannel()}
                  className="oa-btn-ghost h-8 px-3 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingChannel ? 'animate-spin' : ''}`} />
                  测试连接
                </button>
                <button
                  type="button"
                  disabled={settingsSaving || testingChannel || watermarkSaving}
                  onClick={() => void handleSaveIntegrationSettings()}
                  className="oa-btn-brand h-8 px-3.5 text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  保存配置
                </button>
              </div>
            </FilterToolbar>

            <div className="w-full space-y-5 px-4 py-5 text-xs lg:px-6">
              {intTab === 'storage' && runtime && (
                <SurfaceCard
                  title="服务状态"
                  icon={<Server className="h-3.5 w-3.5" />}
                  noPadding
                  extra={
                    <StatusBadge
                      value={onlineComponentCount === runtime.components.length ? '运行正常' : '待响应'}
                    />
                  }
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5">
                    {runtime.components.map((comp, idx) => (
                      <div
                        key={comp.key}
                        className={`flex flex-col justify-between px-4 py-3.5 ${
                          idx > 0 ? 'border-t border-[#EDF2F7] xl:border-t-0 xl:border-l' : ''
                        } ${idx === 1 ? 'sm:border-t-0 sm:border-l' : ''} ${
                          idx >= 2 && idx % 2 === 1 ? 'sm:border-l' : ''
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-900">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8]">
                                {getRuntimeComponentIcon(comp.key)}
                              </span>
                              {comp.key === 'postgres'
                                ? 'PostgreSQL'
                                : comp.key === 'redis'
                                ? 'Redis'
                                : comp.key === 'minio'
                                ? 'MinIO'
                                : comp.key === 'rabbitmq'
                                ? 'RabbitMQ'
                                : '向量服务'}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-slate-500">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  comp.status === 'online'
                                    ? 'bg-[#0F8A5F]'
                                    : comp.status === 'degraded'
                                    ? 'bg-[#D97706]'
                                    : 'bg-[#DC2626]'
                                }`}
                              />
                              {comp.status === 'online' && comp.latencyMs != null ? `${comp.latencyMs}ms` : mapComponentStatusLabel(comp.status)}
                            </span>
                          </div>
                          {comp.isolation && <div className="mt-2 break-words text-[11.5px] leading-relaxed text-slate-600">
                            {comp.isolation}
                          </div>}
                        </div>
                        {comp.endpoint && <div className="mt-2.5 font-mono text-[11px] tabular-nums text-slate-400">
                          {comp.endpoint}
                        </div>}
                      </div>
                    ))}
                  </div>
                </SurfaceCard>
              )}

              <SurfaceCard
                title={
                  intTab === 'storage'
                    ? '对象存储配置'
                    : intTab === 'preview'
                    ? '附件在线预览'
                    : intTab === 'mail'
                    ? 'SMTP 邮件服务'
                    : '通知通道开关'
                }
              >
                {intTab === 'storage' && (
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">存储协议</label>
                      <Select
                        className="w-full"
                        value={settings.storage.protocol}
                        onChange={(protocol) =>
                          setSettings((prev) =>
                            prev ? { ...prev, storage: { ...prev.storage, protocol } } : prev
                          )
                        }
                        options={[
                          { value: 'MinIO / S3', label: 'MinIO / S3' },
                          { value: '阿里云 OSS', label: '阿里云 OSS' },
                          { value: 'SFTP', label: 'SFTP' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">服务地址</label>
                      <input
                        value={settings.storage.endpoint}
                        onChange={(e) =>
                          setSettings((prev) =>
                            prev
                              ? { ...prev, storage: { ...prev.storage, endpoint: e.target.value } }
                              : prev
                          )
                        }
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                        <span>独立存储桶</span>
                        <button
                          type="button"
                          onClick={() => copyText(settings.storage.bucket, '存储桶名称')}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 transition hover:text-[#2356D8]"
                        >
                          <Copy className="h-3 w-3" />
                          复制桶名
                        </button>
                      </label>
                      <input
                        value={settings.storage.bucket}
                        onChange={(e) =>
                          setSettings((prev) =>
                            prev
                              ? { ...prev, storage: { ...prev.storage, bucket: e.target.value } }
                              : prev
                          )
                        }
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">单文件上限（MB）</label>
                      <InputNumber
                        min={5}
                        max={1024}
                        className="w-full"
                        value={settings.storage.maxFileSizeMb}
                        onChange={(v) =>
                          setSettings((prev) =>
                            prev
                              ? { ...prev, storage: { ...prev.storage, maxFileSizeMb: Number(v) || 100 } }
                              : prev
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">
                        Access Key（{settings.storage.accessKeyMasked}）
                      </label>
                      <input
                        type={showStorageSecretInput ? 'text' : 'password'}
                        value={newStorageAccessKey}
                        onChange={(e) => setNewStorageAccessKey(e.target.value)}
                        placeholder="留空保持当前凭据"
                        autoComplete="new-password"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                        <span>Secret Key（{settings.storage.secretKeyMasked}）</span>
                        {!remote && <button
                          type="button"
                          onClick={() => setShowStorageSecretInput((v) => !v)}
                          className="text-slate-400 hover:text-slate-800"
                        >
                          {showStorageSecretInput ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>}
                      </label>
                      <input
                        type={showStorageSecretInput ? 'text' : 'password'}
                        value={newStorageSecretKey}
                        onChange={(e) => setNewStorageSecretKey(e.target.value)}
                        placeholder="留空保持当前密钥"
                        autoComplete="new-password"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between sm:col-span-2 border-t border-[#EDF2F7] pt-3">
                      <span className="font-medium text-slate-700">启用 TLS / SSL 加密传输</span>
                      <Switch
                        checked={settings.storage.useSSL}
                        onChange={(useSSL) =>
                          setSettings((prev) =>
                            prev ? { ...prev, storage: { ...prev.storage, useSSL } } : prev
                          )
                        }
                      />
                    </div>
                  </div>
                )}

                {intTab === 'preview' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-medium text-slate-800">启用附件在线预览</span>
                      <Switch
                        checked={settings.preview.enabled}
                        onChange={(enabled) =>
                          setSettings((prev) =>
                            prev ? { ...prev, preview: { ...prev.preview, enabled } } : prev
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">预览服务地址</label>
                      <input
                        value={settings.preview.serviceUrl}
                        onChange={(e) =>
                          setSettings((prev) =>
                            prev
                              ? { ...prev, preview: { ...prev.preview, serviceUrl: e.target.value } }
                              : prev
                          )
                        }
                        className="oa-input font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-3">
                      <span className="font-medium text-slate-700">合同 / PDF 预览叠加防泄密水印</span>
                      <Switch
                        checked={settings.preview.watermarkOnPreview}
                        onChange={(watermarkOnPreview) =>
                          setSettings((prev) =>
                            prev
                              ? { ...prev, preview: { ...prev.preview, watermarkOnPreview } }
                              : prev
                          )
                        }
                      />
                    </div>
                  </div>
                )}

                {intTab === 'mail' && (
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">SMTP 服务器</label>
                      <input
                        value={settings.mail.smtpHost}
                        onChange={(e) =>
                          setSettings((prev) =>
                            prev ? { ...prev, mail: { ...prev.mail, smtpHost: e.target.value } } : prev
                          )
                        }
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">端口</label>
                      <InputNumber
                        min={1}
                        max={65535}
                        className="w-full"
                        value={settings.mail.smtpPort}
                        onChange={(v) =>
                          setSettings((prev) =>
                            prev
                              ? { ...prev, mail: { ...prev.mail, smtpPort: Number(v) || 465 } }
                              : prev
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block font-medium text-slate-600">系统发件人</label>
                      <input
                        value={settings.mail.sender}
                        onChange={(e) =>
                          setSettings((prev) =>
                            prev ? { ...prev, mail: { ...prev.mail, sender: e.target.value } } : prev
                          )
                        }
                        className="oa-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 flex items-center justify-between font-medium text-slate-600">
                        <span>发信授权码（{settings.mail.authSecretMasked}）</span>
                        {!remote && <button
                          type="button"
                          onClick={() => setShowMailSecretInput((v) => !v)}
                          className="text-slate-400 hover:text-slate-800"
                        >
                          {showMailSecretInput ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>}
                      </label>
                      <input
                        type={showMailSecretInput ? 'text' : 'password'}
                        value={newMailSecret}
                        onChange={(e) => setNewMailSecret(e.target.value)}
                        placeholder="留空保持当前授权码"
                        autoComplete="new-password"
                        className="oa-input font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between sm:col-span-2 border-t border-[#EDF2F7] pt-3">
                      <span className="font-medium text-slate-700">启用 SSL 加密连接</span>
                      <Switch
                        checked={settings.mail.useSsl}
                        onChange={(useSsl) =>
                          setSettings((prev) =>
                            prev ? { ...prev, mail: { ...prev.mail, useSsl } } : prev
                          )
                        }
                      />
                    </div>
                  </div>
                )}

                {intTab === 'notify' && (
                  <div className="divide-y divide-[#EDF2F7]">
                    {(
                      [
                        { key: 'dingtalk', title: '钉钉待办通知' },
                        { key: 'wecom', title: '企业微信通知' },
                        { key: 'email', title: '邮件提醒通知' },
                        { key: 'sms', title: '短信提醒通知' },
                        { key: 'smsUrge', title: '紧急催办发送短信' },
                      ] as const
                    ).map((item) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between py-3.5 first:pt-0 last:pb-0"
                      >
                        <span className="text-[13px] font-medium text-slate-800">{item.title}</span>
                        <Switch
                          checked={settings.notify[item.key]}
                          onChange={(checked) =>
                            setSettings((prev) =>
                              prev
                                ? { ...prev, notify: { ...prev.notify, [item.key]: checked } }
                                : prev
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>
            </div>
          </div>
        )}

        {/* 4. 全宽数据字典（103 组无侧栏高密度工作台） */}
        {sub === 'dataDictionary' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <FilterPillGroup
                layoutId="admin-dict-domain"
                value={dictDomain}
                onChange={(v) => {
                  setDictDomain(v as DictDomainKey);
                  setDictCategory(undefined);
                }}
                options={DICT_DOMAINS.map((d) => ({
                  value: d.key,
                  label: d.label,
                  count: domainCounts[d.key],
                }))}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="细分分类"
                  value={dictCategory}
                  onChange={(v) => setDictCategory(v)}
                  style={{ width: 136 }}
                  size="small"
                  options={allSubCategories.map((c) => ({ value: c, label: c }))}
                />
                <SearchPillInput
                  value={dictKw}
                  onChange={setDictKw}
                  placeholder="编码 / 名称 / 选项"
                  widthClass="w-48"
                />
                <button
                  type="button"
                  onClick={() => navigate('/admin/system/param-config')}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                  参数配置
                </button>
                <button
                  type="button"
                  onClick={() => setNewDictOpen(true)}
                  className="oa-btn-brand h-8 px-3.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增字典
                </button>
              </div>
            </FilterToolbar>

            <DataTableCard className="[&_.ant-table-thead_th::before]:!hidden">
              <Table<SystemDictionary>
                rowKey="id"
                size="small"
                loading={dictLoading}
                columns={dictColumns}
                dataSource={visibleDicts}
                scroll={{ x: 'max-content' }}
                onRow={(record) => ({
                  onClick: () => openDictDrawer(record),
                  className: 'cursor-pointer',
                })}
                pagination={{
                  defaultPageSize: 15,
                  showSizeChanger: true,
                  pageSizeOptions: ['15', '30', '50', '103'],
                  showTotal: (total) => `共 ${total} 组字典`,
                }}
              />
            </DataTableCard>
          </div>
        )}

        {/* 5. 开放接口 */}
        {sub === 'apiConfiguration' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-3">
                <SearchPillInput
                  value={oauthKw}
                  onChange={setOauthKw}
                  placeholder={remote ? 'Client ID' : 'Client ID / 客户端名称'}
                  widthClass="w-56"
                />
                <span className="text-xs font-medium tabular-nums text-slate-500">
                  共 {visibleOAuthClients.length} 个客户端
                </span>
              </div>
              <button
                type="button"
                onClick={() => setNewClientOpen(true)}
                className="oa-btn-brand h-8 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                新增客户端
              </button>
            </FilterToolbar>

            <DataTableCard className="[&_.ant-table-thead_th::before]:!hidden">
              <Table<OAuthClientItem>
                rowKey="id"
                size="small"
                loading={oauthLoading}
                columns={oauthColumns}
                dataSource={visibleOAuthClients}
                scroll={{ x: 1080 }}
                pagination={{
                  pageSize: 10,
                  showSizeChanger: false,
                  showTotal: (t) => `共 ${t} 个`,
                }}
              />
            </DataTableCard>
          </div>
        )}

        {/* 6. 防篡改审计日志 & 登录日志 */}
        {sub === 'log' && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <SegmentedTabs
                layoutId="admin-log-tab"
                value={logTab}
                onChange={(v) => setLogTab(v as 'audit' | 'login')}
                options={[
                  { value: 'audit', label: '操作审计', count: auditTotal },
                  { value: 'login', label: '登录日志', count: logTab === 'login' ? loginLogs.length : undefined },
                ]}
              />

              <div className="flex flex-wrap items-center gap-2">
                <DatePicker.RangePicker
                  size="small"
                  allowClear
                  value={dateRangeVal}
                  placeholder={['开始日期', '结束日期']}
                  onChange={(dates, strings) => {
                    setAuditPage(1);
                    setDateRangeVal(dates);
                    setDateRangeStr([strings[0] || '', strings[1] || '']);
                  }}
                />

                {logTab === 'audit' ? (
                  <Select
                    size="small"
                    allowClear
                    placeholder="业务模块"
                    value={auditModuleFilter}
                    onChange={(v) => { setAuditPage(1); setAuditModuleFilter(v); }}
                    style={{ width: 116 }}
                    options={auditModuleOptions}
                  />
                ) : (
                  <Select
                    size="small"
                    allowClear
                    placeholder="登录入口"
                    value={loginSourceFilter}
                    onChange={(v) => setLoginSourceFilter(v)}
                    style={{ width: 108 }}
                    options={[
                      { value: 'PC门户', label: 'PC门户' },
                      { value: '移动端', label: '移动端' },
                      { value: '管理后台', label: '管理后台' },
                    ]}
                  />
                )}

                <SearchPillInput
                  value={logKw}
                  onChange={(v) => { setAuditPage(1); setLogKw(v); }}
                  placeholder={logTab === 'login' ? '搜索姓名、账号或登录 IP' : '操作人 / 对象 / IP'}
                  widthClass={logTab === 'login' ? 'w-52' : 'w-44'}
                />

                {remote && logTab === 'audit' && (
                  <button type="button" className="oa-btn-brand h-8 px-3 text-xs"
                    disabled={logsLoading || exporting || !auditSummary}
                    onClick={() => void handleExport()}>
                    {exporting ? '导出中…' : '导出审计'}
                  </button>
                )}
                {logTab === 'audit' && auditSummary && (
                  <button
                    type="button"
                    disabled={verifyingChain}
                    onClick={() => void handleReverifyChain()}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ring-1 ring-inset transition ${
                      auditSummary.allValid
                        ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200 hover:bg-emerald-100/70'
                        : 'bg-rose-50 text-[#BE123C] ring-rose-200 hover:bg-rose-100/70'
                    }`}
                  >
                    {verifyingChain ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : auditSummary.allValid ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5" />
                    )}
                    <span className="tabular-nums">
                      {auditSummary.allValid
                        ? `哈希链完整 (${auditSummary.verifiedCount})`
                        : `校验异常 (${auditSummary.brokenCount})`}
                    </span>
                  </button>
                )}
              </div>
            </FilterToolbar>

            <DataTableCard className="[&_.ant-table-thead_th::before]:!hidden">
              {logTab === 'audit' ? (
                <Table<AuditLogRecord>
                  rowKey="id"
                  size="small"
                  loading={logsLoading}
                  columns={auditColumns}
                  dataSource={auditLogs}
                  scroll={{ x: 1080 }}
                  onRow={(rec) => ({
                    onClick: () => {
                      setDiffMode('table');
                      setAuditDetail(rec);
                    },
                    className: 'cursor-pointer',
                  })}
                  pagination={{
                    defaultPageSize: 12,
                    showSizeChanger: !remote,
                    ...(remote ? { current: auditPage, total: auditTotal, onChange: setAuditPage } : {}),
                    showTotal: (t) => `共 ${t} 条`,
                  }}
                />
              ) : (
                <Table<LoginLogRecord>
                  rowKey="id"
                  size="small"
                  loading={logsLoading}
                  columns={loginColumns}
                  dataSource={loginLogs}
                  scroll={{ x: 960 }}
                  pagination={{
                    defaultPageSize: 12,
                    showSizeChanger: true,
                    showTotal: (t) => `共 ${t} 条`,
                  }}
                />
              )}
            </DataTableCard>
          </div>
        )}

        {/* 7. 运行信息 & 阿里云隔离组件健康面板 */}
        {sub === 'license' && !runtime && !runtimeLoading && (
          <FilterToolbar>
            <button type="button" className="oa-btn-ghost text-xs" onClick={() => void loadRuntime()}>重新检测</button>
          </FilterToolbar>
        )}
        {sub === 'license' && runtime && (
          <div>
            <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-3">
                <StatusBadge
                  value={
                    onlineComponentCount === runtime.components.length ? '运行正常' : '待响应'
                  }
                />
                {runtime.version && <span className="font-mono text-xs font-semibold text-slate-700">
                  {formatVersionTag(runtime.version)}
                </span>}
                <span className="text-xs tabular-nums text-slate-400">
                  最近探测 {runtime.checkedAt}
                </span>
              </div>
              <button
                type="button"
                disabled={runtimeLoading}
                onClick={() => {
                  void loadRuntime();
                  void loadSettings();
                }}
                className="oa-btn-ghost h-8 px-3 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${runtimeLoading ? 'animate-spin' : ''}`} />
                重新检测
              </button>
            </FilterToolbar>

            <MetricBand cols={4}>
              <MetricTile
                label={runtime.licensedSeats == null ? '启用部门' : '授权席位'}
                value={(runtime.licensedSeats ?? runtime.activeDepts).toLocaleString('zh-CN')}
                unit={runtime.licensedSeats == null ? '个' : '人'}
                tone="brand"
              />
              <MetricTile
                label="隔离组件在线"
                value={`${onlineComponentCount} / ${runtime.components.length}`}
                tone={onlineComponentCount === runtime.components.length ? 'emerald' : 'amber'}
                highlight={onlineComponentCount === runtime.components.length}
              />
              <MetricTile
                label="业务数据字典"
                value={runtime.dictionaryCount}
                unit="组"
                tone="teal"
              />
              <MetricTile
                label="防泄密暗水印"
                value={(settings ? settings.security.watermarkEnabled : watermarkEnabled) ? '已开启' : '已关闭'}
                tone={(settings ? settings.security.watermarkEnabled : watermarkEnabled) ? 'emerald' : 'slate'}
              />
            </MetricBand>

            <div className="space-y-4 px-4 pb-6 lg:px-6">
              <SurfaceCard
                title="基础设施组件状态"
                icon={<Server className="h-3.5 w-3.5" />}
                noPadding
                className="[&_.ant-table-thead_th::before]:!hidden"
              >
                <Table<RuntimeComponentStatus>
                  rowKey="key"
                  size="small"
                  loading={runtimeLoading}
                  columns={runtimeColumns}
                  dataSource={runtime.components}
                  pagination={false}
                  scroll={{ x: 860 }}
                />
              </SurfaceCard>

              <SurfaceCard title="运行节点参数" badge={runtime.version && formatVersionTag(runtime.version)} noPadding>
                <dl className="grid grid-cols-2 divide-y divide-[#EDF2F7] text-xs sm:grid-cols-3 sm:divide-y-0">
                  {[
                    ['后端服务', runtime.serviceName],
                    ['API 监听', runtime.apiListen],
                    ['Web 网关', runtime.webGateway],
                    ['主机系统', runtime.hostOs],
                    ['计算规格', runtime.hostSpec],
                    ['持续运行', runtime.uptime],
                  ].filter(([, value]) => value).map(([k, v], idx) => (
                    <div
                      key={k}
                      className={`px-5 py-3.5 ${
                        idx >= 3 ? 'sm:border-t sm:border-[#EDF2F7]' : ''
                      } ${idx % 3 !== 0 ? 'sm:border-l sm:border-[#EDF2F7]' : ''}`}
                    >
                      <dt className="text-[11px] font-medium text-slate-400">{k}</dt>
                      <dd
                        className="mt-1 truncate font-mono text-[12.5px] font-semibold text-slate-900"
                        title={v}
                      >
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </SurfaceCard>
            </div>
          </div>
        )}
      </div>

      {/* 抽屉 1：数据字典键值项在线维护 */}
      <Drawer
        open={Boolean(activeDict)}
        onClose={() => {
          setActiveDict(null);
          setEditingItemId(null);
        }}
        title={activeDict ? `${activeDict.name} (${activeDict.code})` : ''}
        subtitle={
          activeDict
            ? [
                activeDict.category,
                `${activeDict.entries.length} 项`,
                activeDict.updatedAt ? `更新于 ${activeDict.updatedAt}` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : ''
        }
        badge={
          activeDict ? (
            <StatusBadge value={activeDict.status === '有效' ? '生效中' : '已停用'} />
          ) : undefined
        }
        tone="indigo"
        widthClass="max-w-2xl"
      >
        {activeDict && (
          <div className="space-y-3.5 text-xs">
            {activeDict.ruleProtected && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/85 px-3.5 py-2.5 text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
                <span>此字典关联核心业务流转规则，调整现有编码前请确认上下游影响。</span>
              </div>
            )}

            <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              {/* 新增键值项单层顶部条 */}
              <div className="border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3.5">
                <div className="mb-2.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-800">
                  <Plus className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>新增键值项</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">
                      选项编码
                    </label>
                    <input
                      value={newEntryCode}
                      onChange={(e) => setNewEntryCode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleAddDictEntry();
                      }}
                      placeholder="如 option_1"
                      className="oa-input font-mono"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">
                      显示名称
                    </label>
                    <input
                      value={newEntryLabel}
                      onChange={(e) => setNewEntryLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleAddDictEntry();
                      }}
                      placeholder="如 重点客户"
                      className="oa-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500">
                      排序号
                    </label>
                    <InputNumber
                      min={1}
                      max={999}
                      value={newEntrySort}
                      onChange={(v) => setNewEntrySort(Number(v) || 1)}
                      placeholder="序号"
                      className="w-full tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => void handleAddDictEntry()}
                      className="oa-btn-brand h-[34px] w-full text-xs"
                    >
                      添加
                    </button>
                  </div>
                </div>
              </div>

              {/* 字典选项清单 */}
              <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-2.5">
                <span className="text-[12.5px] font-semibold text-slate-800">字典选项清单</span>
                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
                  {activeDict.entries.length} 项
                </span>
              </div>

              <table className="oa-table text-xs">
                <thead>
                  <tr>
                    <th className="w-20 py-2.5 pl-4">排序</th>
                    <th className="py-2.5">编码</th>
                    <th className="py-2.5">显示名称</th>
                    <th className="w-16 py-2.5 text-center">启用</th>
                    <th className="w-28 py-2.5 pr-4 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDict.entries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                        暂无字典选项，请在上方添加
                      </td>
                    </tr>
                  )}
                  {activeDict.entries.map((entry, idx) => {
                    const isEditing = editingItemId === entry.id;
                    return (
                      <tr key={entry.id} className="oa-row">
                        <td className="py-2.5 pl-4">
                          {isEditing ? (
                            <InputNumber
                              size="small"
                              min={1}
                              max={999}
                              value={editItemSort}
                              onChange={(v) => setEditItemSort(Number(v) || 1)}
                              style={{ width: 58 }}
                            />
                          ) : (
                            <div className="inline-flex items-center gap-1 tabular-nums text-slate-500">
                              <span className="w-5 text-center font-semibold">{entry.sort}</span>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => void handleMoveDictEntry(idx, -1)}
                                className="rounded p-0.5 text-slate-400 hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:opacity-30"
                                title="上移"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeDict.entries.length - 1}
                                onClick={() => void handleMoveDictEntry(idx, 1)}
                                className="rounded p-0.5 text-slate-400 hover:bg-[#EEF3FF] hover:text-[#2356D8] disabled:opacity-30"
                                title="下移"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-2">
                          {isEditing ? (
                            <input
                              value={editItemCode}
                              onChange={(e) => setEditItemCode(e.target.value)}
                              className="oa-input py-1 font-mono text-xs"
                            />
                          ) : (
                            <span
                              className={`font-mono ${
                                entry.enabled ? 'text-[#2356D8]' : 'text-slate-400 line-through'
                              }`}
                            >
                              {entry.code}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-2">
                          {isEditing ? (
                            <input
                              value={editItemLabel}
                              onChange={(e) => setEditItemLabel(e.target.value)}
                              className="oa-input py-1 text-xs"
                            />
                          ) : (
                            <span
                              className={`font-medium ${
                                entry.enabled ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            >
                              {entry.label}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-center">
                          <Switch
                            size="small"
                            checked={entry.enabled}
                            onChange={(checked) => void handleToggleDictEntry(entry, checked)}
                          />
                        </td>
                        <td className="py-2.5 pr-4 text-right">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleSaveEditEntry(entry.id)}
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-[#2356D8] text-white hover:bg-[#1B44B0]"
                                title="保存"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingItemId(null)}
                                className="flex h-6 w-6 items-center justify-center rounded-md border border-[#D8E0EB] bg-white text-slate-500 hover:text-slate-900"
                                title="取消"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleStartEditEntry(entry)}
                                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                                title="编辑"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <Popconfirm
                                title={`删除选项「${entry.label}」？`}
                                okText="删除"
                                cancelText="取消"
                                okButtonProps={{ danger: true }}
                                onConfirm={() => handleDeleteDictEntry(entry.id)}
                              >
                                <button
                                  type="button"
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                                  title="删除"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </Popconfirm>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Drawer>

      {/* 抽屉 2：防篡改审计日志详情（JSON Diff + SHA-256 哈希链） */}
      <Drawer
        open={Boolean(auditDetail)}
        onClose={() => setAuditDetail(null)}
        title={auditDetail?.action || ''}
        subtitle={auditDetail ? `#${auditDetail.seqNo} · ${auditDetail.module} · ${auditDetail.time}` : ''}
        badge={
          auditDetail ? (
            auditDetail.hashVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                <ShieldCheck className="h-3 w-3" />
                哈希校验通过
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-inset ring-rose-200/80">
                <ShieldAlert className="h-3 w-3" />
                校验异常
              </span>
            )
          ) : undefined
        }
        tone="cyan"
        widthClass="max-w-2xl"
      >
        {auditDetail && (
          <div className="space-y-4 text-xs">
            <DrawerSection title="审计上下文" tone="cyan">
              <DrawerKvGrid
                cols={2}
                items={[
                  { label: '操作人', value: `${auditDetail.operator} (${auditDetail.username})` },
                  { label: '操作时间', value: <span className="tabular-nums">{auditDetail.time}</span> },
                  { label: '所属模块', value: auditDetail.module },
                  { label: '来源 IP', value: <span className="font-mono">{auditDetail.ip}</span> },
                  { label: '操作对象', value: auditDetail.target, span2: true },
                ]}
              />
              {auditDetail.detail && (
                <div className="mt-3 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 leading-relaxed text-slate-700">
                  {auditDetail.detail}
                </div>
              )}
            </DrawerSection>

            <DrawerSection
              title="变更前后对比"
              tone="brand"
              extra={
                <SegmentedTabs
                  layoutId="audit-diff-mode"
                  value={diffMode}
                  onChange={(v) => setDiffMode(v as 'table' | 'raw')}
                  options={[
                    { value: 'table', label: '字段对比' },
                    { value: 'raw', label: '完整数据' },
                  ]}
                />
              }
              noPadding={diffMode === 'table'}
            >
              {diffMode === 'table' ? (
                <table className="oa-table text-xs">
                  <thead>
                    <tr>
                      <th className="w-36 py-2.5 pl-4">字段</th>
                      <th className="py-2.5">变更前</th>
                      <th className="py-2.5 pr-4">变更后</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditDiffRows.length === 0 && (
                      <tr>
                        <td colSpan={3} className="py-6 text-center text-xs text-slate-400">
                          无字段级变更明细
                        </td>
                      </tr>
                    )}
                    {auditDiffRows.map((row) => (
                      <tr
                        key={row.key}
                        className={
                          row.kind === 'added'
                            ? 'bg-emerald-50/45'
                            : row.kind === 'removed'
                            ? 'bg-rose-50/45'
                            : row.kind === 'changed'
                            ? 'bg-amber-50/45'
                            : ''
                        }
                      >
                        <td
                          className={`py-2.5 pl-4 font-semibold text-slate-700 ${
                            row.isTranslated ? '' : 'font-mono'
                          }`}
                        >
                          {row.label}
                        </td>
                        <td
                          className={`py-2.5 pr-2 font-mono break-all ${
                            row.kind === 'removed' || row.kind === 'changed'
                              ? 'text-[#BE123C]'
                              : 'text-slate-500'
                          }`}
                        >
                          {row.beforeText}
                        </td>
                        <td
                          className={`py-2.5 pr-4 font-mono break-all ${
                            row.kind === 'added' || row.kind === 'changed'
                              ? 'font-semibold text-[#0F8A5F]'
                              : 'text-slate-600'
                          }`}
                        >
                          {row.afterText}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1.5 font-medium text-slate-500">变更前</div>
                    <pre className="max-h-64 overflow-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                      {JSON.stringify(auditDetail.beforeData, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1.5 font-medium text-slate-500">变更后</div>
                    <pre className="max-h-64 overflow-auto rounded-lg border border-[#C7D8FE] bg-[#F5F8FF] p-3 font-mono text-[11px] leading-relaxed text-slate-800">
                      {JSON.stringify(auditDetail.afterData, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </DrawerSection>

            <DrawerSection
              title="防篡改哈希链"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              tone={auditDetail.hashVerified ? 'emerald' : 'rose'}
            >
              <div className="space-y-2.5">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>前序哈希</span>
                    <button
                      type="button"
                      onClick={() => copyText(auditDetail.prevHash, '前序哈希')}
                      className="inline-flex items-center gap-1 hover:text-[#2356D8]"
                    >
                      <Copy className="h-3 w-3" />
                      复制
                    </button>
                  </div>
                  <div className="mt-1 break-all font-mono text-[11px] text-slate-600">
                    {auditDetail.prevHash}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3 py-2">
                  <div className="flex items-center justify-between text-[11px] text-[#0F8A5F]">
                    <span>当前哈希 · #{auditDetail.seqNo}</span>
                    <button
                      type="button"
                      onClick={() => copyText(auditDetail.currHash, '当前哈希')}
                      className="inline-flex items-center gap-1 hover:text-emerald-900"
                    >
                      <Copy className="h-3 w-3" />
                      复制
                    </button>
                  </div>
                  <div className="mt-1 break-all font-mono text-[11px] font-semibold text-slate-800">
                    {auditDetail.currHash}
                  </div>
                </div>
              </div>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      {/* 弹窗 1：新增数据字典 */}
      <Modal
        open={newDictOpen}
        onClose={() => setNewDictOpen(false)}
        title="新增数据字典"
        footer={
          <>
            <button type="button" onClick={() => setNewDictOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={() => void handleCreateDict()} className="oa-btn-brand text-xs">
              创建并维护选项
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">字典编码 *</label>
              <input
                value={ndCode}
                onChange={(e) => setNdCode(e.target.value)}
                placeholder="例如 contractStage"
                className="oa-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">字典名称 *</label>
              <input
                value={ndName}
                onChange={(e) => setNdName(e.target.value)}
                placeholder="例如 合同履约阶段"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">业务分类</label>
              <Select
                showSearch
                optionFilterProp="label"
                className="w-full"
                value={ndCategory}
                onChange={(v) => setNdCategory(v)}
                options={allCategoryChoices.map((c) => ({ value: c, label: c }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">字典类型</label>
              <Select
                className="w-full"
                value={ndType}
                onChange={(v) => setNdType(v)}
                options={[
                  { value: '简单键值', label: '简单键值' },
                  { value: '树形字典', label: '树形字典' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">
              初始选项（每行一项，支持 编码=名称）
            </label>
            <textarea
              rows={4}
              value={ndEntriesText}
              onChange={(e) => setNdEntriesText(e.target.value)}
              placeholder={'OPT_1=待启动\nOPT_2=进行中\nOPT_3=已完成'}
              className="oa-input font-mono"
            />
          </div>
        </div>
      </Modal>

      {/* 弹窗 2：新增管理员 */}
      <Modal
        open={addAdminOpen}
        onClose={() => setAddAdminOpen(false)}
        title={adminTab === 'sys' ? '新增系统管理员' : '新增分管管理员'}
        footer={
          <>
            <button type="button" onClick={() => setAddAdminOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={() => void handleAddAdmin()} className="oa-btn-brand text-xs">
              确定
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">姓名 *</label>
              <input value={naName} onChange={(e) => setNaName(e.target.value)} placeholder="姓名" className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">登录账号 *</label>
              <input value={naAccount} onChange={(e) => setNaAccount(e.target.value)} placeholder="账号" className="oa-input font-mono" />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">所属部门</label>
            <input value={naOrg} onChange={(e) => setNaOrg(e.target.value)} placeholder="所属部门" className="oa-input" />
          </div>
          {adminTab === 'sub' && (
            <>
              <div>
                <label className="mb-1 block font-medium text-slate-600">授权管理模块</label>
                <Select
                  mode="multiple"
                  className="w-full"
                  placeholder="选择分管业务模块"
                  value={naModules}
                  onChange={setNaModules}
                  options={ADMIN_MODULE_OPTIONS.map((m) => ({ value: m, label: m }))}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">管辖组织范围</label>
                <input
                  value={naScope}
                  onChange={(e) => setNaScope(e.target.value)}
                  placeholder="例如 本部门及下级 / 全公司客户域"
                  className="oa-input"
                />
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* 弹窗 3：新增开放接口客户端 */}
      <Modal
        open={newClientOpen}
        onClose={() => !creatingClient && setNewClientOpen(false)}
        title="新增开放接口客户端"
        icon={<KeyRound className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={creatingClient} onClick={() => setNewClientOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" disabled={creatingClient} onClick={() => void handleCreateClient()} className="oa-btn-brand text-xs">
              创建并生成密钥
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className={remote ? '' : 'grid grid-cols-2 gap-3'}>
            <div>
              <label className="mb-1 block font-medium text-slate-600">Client ID *</label>
              <input
                value={ncId}
                onChange={(e) => setNcId(e.target.value)}
                placeholder="例如 bi-sync-client"
                className="oa-input font-mono"
              />
            </div>
            {!remote && <div>
              <label className="mb-1 block font-medium text-slate-600">客户端名称</label>
              <input
                value={ncName}
                onChange={(e) => setNcName(e.target.value)}
                placeholder="例如 BI 报表同步客户端"
                className="oa-input"
              />
            </div>}
          </div>
          {!remote && <div>
            <label className="mb-1 block font-medium text-slate-600">授权模式</label>
            <Select
              mode="multiple"
              className="w-full"
              value={ncGrants}
              onChange={setNcGrants}
              options={GRANT_TYPE_OPTIONS}
            />
          </div>}
          <div>
            <label className="mb-1 block font-medium text-slate-600">权限范围</label>
            <Select
              mode="multiple"
              className="w-full"
              value={ncScopes}
              onChange={setNcScopes}
              options={SCOPE_OPTIONS}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className={remote ? 'col-span-3' : 'col-span-2'}>
              <label className="mb-1 block font-medium text-slate-600">回调地址</label>
              <input
                value={ncRedirect}
                onChange={(e) => setNcRedirect(e.target.value)}
                placeholder="https://"
                className="oa-input font-mono"
              />
            </div>
            {!remote && <div>
              <label className="mb-1 block font-medium text-slate-600">有效期（秒）</label>
              <InputNumber
                min={300}
                max={86400}
                className="w-full"
                value={ncValidity}
                onChange={(v) => setNcValidity(Number(v) || 7200)}
              />
            </div>}
          </div>
          {!remote && <div>
            <label className="mb-1 block font-medium text-slate-600">备注</label>
            <input
              value={ncRemark}
              onChange={(e) => setNcRemark(e.target.value)}
              placeholder="用途说明"
              className="oa-input"
            />
          </div>}
        </div>
      </Modal>

      {/* 弹窗 4：一次性密钥安全展示（关闭后即清除明文） */}
      <Modal
        open={Boolean(revealedSecretModal)}
        onClose={() => setRevealedSecretModal(null)}
        title="客户端密钥已签发"
        icon={<ShieldCheck className="h-4 w-4" />}
        tone="emerald"
        footer={
          <button
            type="button"
            onClick={() => setRevealedSecretModal(null)}
            className="oa-btn-brand text-xs"
          >
            我已妥善保存
          </button>
        }
      >
        {revealedSecretModal && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-amber-900">
              请复制新密钥，关闭后无法再次获取。
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
              <div className="text-[11px] text-slate-400">Client ID</div>
              <div className="mt-1 font-mono font-semibold text-slate-900">
                {revealedSecretModal.clientId}
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
                <span>客户端密钥</span>
                <button
                  type="button"
                  onClick={() => copyText(revealedSecretModal.secret, '客户端密钥')}
                  className="inline-flex items-center gap-1 font-medium text-[#2356D8] hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  复制密钥
                </button>
              </div>
              <div className="mt-1 break-all rounded-md border border-[#C7D8FE] bg-white px-2.5 py-2 font-mono text-xs font-semibold text-[#1D46B8]">
                ••••••••
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
