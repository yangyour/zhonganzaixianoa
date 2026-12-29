import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Popconfirm, Select, Switch, Table, Tooltip, type TableColumnsType } from 'antd';
import { Copy, Cloud, Eye, EyeOff, KeyRound, Plus, RefreshCw, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import {
  getMopIntegrationConfig,
  saveMopIntegrationConfig,
  testMopConnectivity,
  type MopIntegrationConfig,
} from '@/services/api/serviceTicket.api';
import {
  listExternalIntegrations,
  resetExternalIntegrationSecret,
  saveExternalIntegration,
  testExternalIntegration,
  type ExternalIntegrationItem,
  type ExternalServiceType,
} from '@/services/api/adminSystem.api';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { MobilePaginationBar } from '@/components/admin/AdminMobilePrimitives';
import {
  ActionPill,
  DataTableCard,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import { copyTextToClipboard } from '@/utils/clipboard';
import { useViewport } from '@/hooks/useViewport';
import { useOAStore } from '@/store/OAStoreContext';

const SERVICE_TYPE_OPTIONS: ExternalServiceType[] = [
  '地图定位',
  '工商查验',
  '全文检索',
  '电子签章',
  '财税同步',
  'ERP 订单',
  '企业微信',
  '截图识别',
  'MSP 派单',
];

const AUTH_TYPE_OPTIONS: ExternalIntegrationItem['authType'][] = [
  'API Key',
  'OAuth2',
  'HMAC-SHA256',
  '内网令牌',
];

export const ExternalConfigPage: React.FC = () => {
  const { pushToast } = useOAStore();
  const { width: viewportWidth } = useViewport();
  const isWideDesktop = viewportWidth >= 1280;

  const [items, setItems] = useState<ExternalIntegrationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string>('全部');
  const [keyword, setKeyword] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [mobilePage, setMobilePage] = useState(1);
  const [desktopPage, setDesktopPage] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    setMobilePage(1);
    setDesktopPage(1);
  }, [keyword, typeFilter]);
  const MOBILE_PAGE_SIZE = 8;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ExternalIntegrationItem | null>(null);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formProvider, setFormProvider] = useState('');
  const [formServiceType, setFormServiceType] = useState<ExternalServiceType>('地图定位');
  const [formAuthType, setFormAuthType] = useState<ExternalIntegrationItem['authType']>('API Key');
  const [formEndpoint, setFormEndpoint] = useState('');
  const [formApiKeyPlain, setFormApiKeyPlain] = useState('');
  const [formApiSecretPlain, setFormApiSecretPlain] = useState('');
  const [showSecretInput, setShowSecretInput] = useState(false);
  const [formEnabled, setFormEnabled] = useState(false);
  const [formRemark, setFormRemark] = useState('');
  const [saving, setSaving] = useState(false);
  const [updating, setUpdating] = useState(false);

  // 众安在线 MOP 运维平台对接配置
  const [mopConfig, setMopConfig] = useState<MopIntegrationConfig>(() => getMopIntegrationConfig());
  const [mopSecretDraft, setMopSecretDraft] = useState('');
  const savedEndpoint = React.useRef(mopConfig.endpoint);
  const [mopTesting, setMopTesting] = useState(false);
  const [mopSaving, setMopSaving] = useState(false);

  const handleSaveMopConfig = async (override?: Partial<MopIntegrationConfig>) => {
    if (mopSaving) return;
    const nextCfg = { ...mopConfig, ...override };
    const endpoint = nextCfg.endpoint.trim();
    if (!endpoint) {
      pushToast('请填写众安在线 MOP 接口地址', 'warning');
      return;
    }
    if (!/^https?:\/\/.+/i.test(endpoint)) {
      pushToast('接口地址需以 http:// 或 https:// 开头', 'warning');
      return;
    }
    setMopSaving(true);
    try {
      const saved = saveMopIntegrationConfig({
        endpoint,
        signingSecretPlain: mopSecretDraft.trim() || undefined,
        autoBindChannelBySn: nextCfg.autoBindChannelBySn,
        enabled: nextCfg.enabled,
      });
      if (API_MODE === 'remote') {
        const existingMop = items.find((i) => i.code === 'mop_zhonganzaixian' || i.code === 'mop_online_service');
        await saveExternalIntegration({
          id: existingMop?.id,
          code: 'mop_zhonganzaixian',
          name: '众安在线 MOP 运维平台',
          provider: '众安在线',
          serviceType: 'MSP 派单',
          authType: 'HMAC-SHA256',
          endpoint: saved.endpoint,
          ...(mopSecretDraft.trim() ? { apiSecretPlain: mopSecretDraft.trim() } : {}),
          enabled: saved.enabled,
          remark: saved.autoBindChannelBySn ? '自动按 SN / 合同归集渠道' : '手动维护渠道归属',
        }).then((remoteItem) => {
          setItems((prev) =>
            prev.some((i) => i.id === remoteItem.id)
              ? prev.map((i) => (i.id === remoteItem.id ? remoteItem : i))
              : [remoteItem, ...prev]
          );
        });
      }
      savedEndpoint.current = saved.endpoint;
      setMopConfig(saved);
      setMopSecretDraft('');
      pushToast('众安在线 MOP 配置已保存', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '保存 MOP 配置失败', 'error');
    } finally {
      setMopSaving(false);
    }
  };

  const handleTestMop = async () => {
    if (mopTesting || mopSaving) return;
    if (mopSecretDraft.trim() || mopConfig.endpoint.trim() !== savedEndpoint.current.trim()) {
      pushToast('请先保存接口地址和密钥，再检测连接', 'warning');
      return;
    }
    setMopTesting(true);
    try {
      const res = await testMopConnectivity();
      setMopConfig(res.config);
      pushToast(res.message, res.ok ? 'success' : 'warning');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '连通检测失败', 'error');
    } finally {
      setMopTesting(false);
    }
  };

  const closeEditor = () => {
    setDrawerOpen(false);
    setFormApiKeyPlain('');
    setFormApiSecretPlain('');
    setShowSecretInput(false);
    setEditingItem(null);
  };

  const [oneTimeSecretModal, setOneTimeSecretModal] = useState<{
    name: string;
    code: string;
    secret: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listExternalIntegrations();
      setItems(data);
      setLoadFailed(false);
      const remoteMop = data.find((i) => i.code === 'mop_zhonganzaixian' || i.code === 'mop_online_service');
      if (remoteMop) {
        if (remoteMop.endpoint) savedEndpoint.current = remoteMop.endpoint;
        setMopConfig((prev) => ({
          ...prev,
          endpoint: remoteMop.endpoint || prev.endpoint,
          enabled: remoteMop.enabled,
          connected: remoteMop.enabled && (remoteMop.latencyMs > 0 || Boolean(remoteMop.lastTestedAt)),
          latencyMs: remoteMop.latencyMs ?? prev.latencyMs,
        }));
      }
    } catch (e) {
      setLoadFailed(true);
      pushToast(e instanceof Error ? e.message : '加载外部对接配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (typeFilter !== '全部' && item.serviceType !== typeFilter) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        return (
          item.code.toLowerCase().includes(kw) ||
          item.name.toLowerCase().includes(kw) ||
          item.provider.toLowerCase().includes(kw) ||
          item.endpoint.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [items, typeFilter, keyword]);

  const openEditor = useCallback((item: ExternalIntegrationItem | null) => {
    setEditingItem(item);
    setFormCode(item?.code || '');
    setFormName(item?.name || '');
    setFormProvider(item?.provider || '');
    setFormServiceType(item?.serviceType || '地图定位');
    setFormAuthType(item?.authType || 'API Key');
    setFormEndpoint(item?.endpoint || 'https://');
    setFormApiKeyPlain('');
    setFormApiSecretPlain('');
    setShowSecretInput(false);
    setFormEnabled(item?.enabled ?? false);
    setFormRemark(item?.remark || '');
    setDrawerOpen(true);
  }, []);

  const handleToggleEnabled = useCallback(
    async (record: ExternalIntegrationItem, enabled: boolean) => {
      if (updating) return;
      setUpdating(true);
      try {
        const saved = await saveExternalIntegration({
          id: record.id,
          code: record.code,
          name: record.name,
          provider: record.provider,
          serviceType: record.serviceType,
          authType: record.authType,
          endpoint: record.endpoint,
          enabled,
          remark: record.remark,
        });
        setItems((prev) => prev.map((i) => (i.id === saved.id ? saved : i)));
        pushToast(`${record.name}已${enabled ? '启用' : '停用'}`, 'success');
      } catch (e) {
        pushToast(e instanceof Error ? e.message : '状态切换失败', 'error');
      } finally {
        setUpdating(false);
      }
    },
    [pushToast, updating]
  );

  const handleTest = useCallback(
    async (record: ExternalIntegrationItem) => {
      if (testingId || updating) return;
      if (!record.enabled) {
        pushToast('服务已停用', 'warning');
        return;
      }
      setTestingId(record.id);
      try {
        const res = await testExternalIntegration(record.id);
        setItems((prev) => prev.map((i) => (i.id === res.item.id ? res.item : i)));
        setEditingItem(prev => prev?.id === record.id ? res.item : prev);
        if (res.ok) pushToast(`${record.name}已响应（${res.latencyMs} ms）`, 'success');
        else pushToast('连接检测失败，请核对服务地址', 'warning');
      } catch (e) {
        pushToast(e instanceof Error ? e.message : '连接探测失败', 'error');
      } finally {
        setTestingId(null);
      }
    },
    [pushToast, testingId, updating]
  );

  const handleSave = async () => {
    if (saving || updating) return;
    if (!formCode.trim() || !formName.trim() || !formProvider.trim() || !formEndpoint.trim()) {
      const missing = !formCode.trim() ? 'formCode' : !formName.trim() ? 'formName' : !formProvider.trim() ? 'formProvider' : 'formEndpoint';
      document.getElementById(`external-${missing}`)?.focus();
      pushToast('请填写编码、名称、服务商和接口地址', 'warning');
      return;
    }
    if (API_MODE === 'remote') {
      try {
        const endpoint = new URL(formEndpoint.trim());
        if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port ||
            /[?#]/.test(formEndpoint)) throw new Error();
      } catch {
        document.getElementById('external-formEndpoint')?.focus();
        pushToast('请输入不含凭据和参数的 HTTPS 地址', 'warning');
        return;
      }
    }
    setSaving(true);
    try {
      const saved = await saveExternalIntegration({
        id: editingItem?.id,
        code: formCode.trim(),
        name: formName.trim(),
        provider: formProvider.trim(),
        serviceType: formServiceType,
        authType: formAuthType,
        endpoint: formEndpoint.trim(),
        ...(formApiKeyPlain.trim() ? { apiKeyPlain: formApiKeyPlain.trim() } : {}),
        ...(formApiSecretPlain.trim() ? { apiSecretPlain: formApiSecretPlain.trim() } : {}),
        enabled: formEnabled,
        remark: formRemark.trim(),
      });
      setItems((prev) =>
        editingItem ? prev.map((i) => (i.id === saved.id ? saved : i)) : [saved, ...prev]
      );
      closeEditor();
      pushToast('对接配置已保存', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetSecret = async (record: ExternalIntegrationItem) => {
    if (updating || saving || testingId) return;
    setUpdating(true);
    try {
      const res = await resetExternalIntegrationSecret(record.id);
      setItems((prev) => prev.map((i) => (i.id === res.item.id ? res.item : i)));
      if (editingItem?.id === res.item.id) {
        setEditingItem(res.item);
      }
      setFormApiSecretPlain('');
      setShowSecretInput(false);
      setOneTimeSecretModal({
        name: res.item.name,
        code: res.item.code,
        secret: res.oneTimeSecret,
      });
      pushToast('密钥已重置', 'success');
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '重置失败', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const columns: TableColumnsType<ExternalIntegrationItem> = useMemo(
    () => [
      {
        title: '服务名称 / 编码',
        key: 'name',
        width: 184,
        render: (_, rec) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-slate-900">{rec.name}</span>
              <span className="hidden truncate text-[11px] text-slate-400 xl:inline">{rec.provider}</span>
            </div>
            <div className="mt-1">
              <CodeChip value={rec.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
            </div>
          </div>
        ),
      },
      {
        title: '类别',
        dataIndex: 'serviceType',
        key: 'serviceType',
        width: 88,
        responsive: ['lg'],
        render: (val: string) => (
          <span className="whitespace-nowrap rounded-md bg-[#F3F6FA] px-2 py-0.5 text-xs font-medium text-slate-600">
            {val}
          </span>
        ),
      },
      {
        title: '鉴权方式',
        dataIndex: 'authType',
        key: 'authType',
        width: 108,
        responsive: ['xl'],
        render: (val: string) => (
          <span className="whitespace-nowrap rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#1D46B8]">
            {val}
          </span>
        ),
      },
      {
        title: '接口地址',
        dataIndex: 'endpoint',
        key: 'endpoint',
        ellipsis: { showTitle: false },
        render: (val: string) => (
          <Tooltip title={val}>
            <span className="block max-w-full truncate font-mono text-xs text-slate-500">{val}</span>
          </Tooltip>
        ),
      },
      {
        title: '密钥指纹',
        key: 'cred',
        width: 150,
        responsive: ['xl'],
        render: (_, rec) => (
          <div className="font-mono text-[11px] text-slate-500">
            <div>Key: {rec.apiKeyMasked}</div>
            <div className="text-slate-400">Sec: {rec.apiSecretMasked}</div>
          </div>
        ),
      },
      {
        title: '状态',
        key: 'status',
        width: 130,
        render: (_, rec) => (
          <div className="flex items-center gap-1.5">
            <StatusBadge value={rec.enabled ? '生效中' : '已停用'} />
            {rec.enabled && rec.latencyMs > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {rec.latencyMs}ms
              </span>
            )}
          </div>
        ),
      },
      {
        title: '启用',
        dataIndex: 'enabled',
        key: 'enabled',
        width: 72,
        render: (val: boolean, rec) => (
          <Switch
            size="small"
            checked={val}
            disabled={updating || !!testingId}
            aria-label={`启用${rec.name}`} onChange={(checked) => void handleToggleEnabled(rec, checked)}
          />
        ),
      },
      {
        title: '操作',
        key: 'action',
        fixed: 'right',
        width: 132,
        align: 'right',
        render: (_, rec) => (
          <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <ActionPill variant="neutral" className="whitespace-nowrap" disabled={!rec.enabled || !!testingId || updating} onClick={() => void handleTest(rec)}>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <RefreshCw className={`h-3 w-3 shrink-0 ${testingId === rec.id ? 'animate-spin' : ''}`} />
                <span>测试</span>
              </span>
            </ActionPill>
            <ActionPill className="whitespace-nowrap" disabled={updating || !!testingId} onClick={() => openEditor(rec)}>配置</ActionPill>
          </div>
        ),
      },
    ],
    [handleTest, handleToggleEnabled, openEditor, pushToast, testingId, updating]
  );

  const safeMobilePage = Math.min(
    mobilePage,
    Math.max(1, Math.ceil(visibleItems.length / MOBILE_PAGE_SIZE))
  );
  const mobilePagedItems = useMemo(() => {
    const start = (safeMobilePage - 1) * MOBILE_PAGE_SIZE;
    return visibleItems.slice(start, start + MOBILE_PAGE_SIZE);
  }, [visibleItems, safeMobilePage]);

  const emptyServices = (
    <div className="flex flex-col items-center gap-3 py-10 text-center text-xs text-slate-500">
      <span>{loadFailed ? '暂时无法显示外部服务' : items.length ? '没有匹配的服务' : '暂无外部服务对接记录'}</span>
      {(typeFilter !== '全部' || keyword.trim()) && (
        <button type="button" className="oa-btn-ghost h-8 px-3" onClick={() => {
          setTypeFilter('全部');
          setKeyword('');
        }}>清空筛选</button>
      )}
    </div>
  );

  return (
    <PageShell>
      {/* 手机端黄金双行工具条 */}
      <FilterToolbar className="flex flex-col gap-2 md:hidden">
        <div className="flex w-full items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={(v) => {
              setKeyword(v);
              setMobilePage(1);
            }}
            placeholder="编码 / 服务名称 / 地址"
            className="flex-1" widthClass="w-full"
          />
          <button
            type="button"
            onClick={() => openEditor(null)}
            className="oa-btn-brand h-9 shrink-0 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新增</span>
          </button>
        </div>
        <Select
          aria-label="按服务类别筛选"
          className="w-full"
          value={typeFilter}
          onChange={(v) => {
            setTypeFilter(v);
            setMobilePage(1);
          }}
          options={['全部', ...SERVICE_TYPE_OPTIONS].map(value => ({
            value, label: value === '全部' ? '全部服务类别' : value,
          }))}
        />
      </FilterToolbar>

      {/* 平板与桌面端工具条 */}
      <FilterToolbar className="hidden flex-wrap items-center justify-between gap-2.5 md:flex">
        <Select
          aria-label="按服务类别筛选"
          className="w-44"
          value={typeFilter}
          onChange={setTypeFilter}
          options={['全部', ...SERVICE_TYPE_OPTIONS].map(value => ({
            value, label: value === '全部' ? '全部服务' : value,
          }))}
        />
        <div className="flex items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="编码 / 服务名称 / 地址"
            widthClass="w-52"
          />
          <button
            type="button"
            onClick={() => openEditor(null)}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新增对接
          </button>
        </div>
      </FilterToolbar>

      {loadFailed && (
        <div role="alert" className="flex items-center justify-between gap-3 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          外部服务加载失败
          <button type="button" className="oa-btn-ghost h-8 px-3" disabled={loading} onClick={() => void loadData()}>重新加载</button>
        </div>
      )}
      {/* 众安在线 MOP 运维平台对接专属配置白卡 */}
      <div className="px-3 pt-3 md:px-6 md:pt-4">
        <SurfaceCard
          title="众安在线 MOP 运维平台对接"
          icon={<Cloud className="h-3.5 w-3.5" />}
          tone="teal"
          extra={
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                value={
                  !mopConfig.enabled
                    ? '已停用'
                    : mopConfig.connected
                    ? '已连接'
                    : '连接异常'
                }
              />
              {mopConfig.enabled && mopConfig.latencyMs > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {mopConfig.latencyMs} ms
                </span>
              )}
              <button
                type="button"
                disabled={mopTesting || mopSaving || !mopConfig.enabled}
                title={!mopConfig.enabled ? '请先启用对接后再检测' : undefined}
                onClick={() => void handleTestMop()}
                className="oa-btn-subtle h-7 whitespace-nowrap px-2.5 text-xs disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${mopTesting ? 'animate-spin' : ''}`} />
                连通检测
              </button>
              <button
                type="button"
                disabled={mopSaving || mopTesting}
                onClick={() => void handleSaveMopConfig()}
                className="oa-btn-brand h-7 whitespace-nowrap px-2.5 text-xs disabled:opacity-50"
              >
                <Save className="h-3 w-3" />
                {mopSaving ? '保存中...' : '保存'}
              </button>
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-3.5 text-xs md:grid-cols-12">
            <div className="md:col-span-5">
              <label className="mb-1 block font-medium text-slate-600">接口地址</label>
              <input
                aria-label="MOP 接口地址" disabled={mopSaving || mopTesting} value={mopConfig.endpoint}
                onChange={(e) => setMopConfig((p) => ({ ...p, endpoint: e.target.value }))}
                placeholder="https://mop.zhonganzaixian.cn/api/v1/health/live"
                className="oa-input font-mono"
              />
            </div>
            <div className="md:col-span-3">
              <label className="mb-1 block font-medium text-slate-600">
                签名密钥（{mopConfig.signingSecretMasked}）
              </label>
              <input
                type="password"
                aria-label="签名密钥" disabled={mopSaving || mopTesting} value={mopSecretDraft}
                onChange={(e) => setMopSecretDraft(e.target.value)}
                placeholder="留空保持当前密钥"
                autoComplete="new-password"
                className="oa-input font-mono"
              />
            </div>
            <div className="flex items-end justify-between border-t border-[#EDF2F7] pt-2 md:col-span-2 md:border-t-0 md:pt-0">
              <div className="font-medium text-slate-700">按 SN / 合同归集渠道</div>
              <Switch
                size="small"
                disabled={mopSaving || mopTesting}
                aria-label="按 SN 或合同归集渠道" checked={mopConfig.autoBindChannelBySn}
                onChange={(checked) => void handleSaveMopConfig({ autoBindChannelBySn: checked })}
              />
            </div>
            <div className="flex items-end justify-between border-t border-[#EDF2F7] pt-2 md:col-span-2 md:border-t-0 md:pt-0">
              <div>
                <div className="font-medium text-slate-700">启用对接</div>
                <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                  已同步 {mopConfig.syncedCount} 单 · {mopConfig.lastSyncAt}
                </div>
              </div>
              <Switch
                size="small"
                disabled={mopSaving || mopTesting}
                aria-label="启用 MOP 对接" checked={mopConfig.enabled}
                onChange={(checked) => void handleSaveMopConfig({ enabled: checked })}
              />
            </div>
          </div>
        </SurfaceCard>
      </div>

      {/* 手机端外部服务卡片流 (<768px) */}
      <div className="space-y-2.5 p-3 pb-5 md:hidden">
        {loading && !mobilePagedItems.length ? (
          <div aria-busy="true" className="oa-skeleton h-32 rounded-xl" />
        ) : !mobilePagedItems.length ? (
          emptyServices
        ) : (
          <>
            {mobilePagedItems.map((rec) => (
              <div
                key={rec.id}
                onClick={() => { if (!updating && !testingId) openEditor(rec); }}
                className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.995]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-semibold text-slate-900">
                        {rec.name}
                      </span>
                      <span className="text-[11px] text-slate-400">{rec.provider}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <CodeChip value={rec.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
                        {rec.serviceType}
                      </span>
                      <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#1D46B8]">
                        {rec.authType}
                      </span>
                    </div>
                  </div>
                  <div
                    className="flex min-h-[36px] shrink-0 items-center gap-2 pl-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Switch
                      size="small"
                      checked={rec.enabled}
                      disabled={updating || !!testingId}
                      aria-label={`启用${rec.name}`} onChange={(checked) => void handleToggleEnabled(rec, checked)}
                    />
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">
                  <div className="truncate font-mono text-[11px] text-slate-600" title={rec.endpoint}>
                    {rec.endpoint}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-slate-400">
                    <span>Key: {rec.apiKeyMasked}</span>
                    <span>Sec: {rec.apiSecretMasked}</span>
                  </div>
                </div>

                <div
                  className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1.5">
                    <StatusBadge value={rec.enabled ? '生效中' : '已停用'} />
                    {rec.enabled && rec.latencyMs > 0 && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {rec.latencyMs}ms
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <ActionPill
                      variant="neutral"
                      className="min-h-[34px] shrink-0 whitespace-nowrap !px-3"
                      disabled={!rec.enabled || !!testingId || updating}
                      onClick={() => void handleTest(rec)}
                    >
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <RefreshCw className={`h-3 w-3 shrink-0 ${testingId === rec.id ? 'animate-spin' : ''}`} />
                        <span>测试</span>
                      </span>
                    </ActionPill>
                    <ActionPill
                      className="min-h-[34px] shrink-0 whitespace-nowrap !px-3.5"
                      disabled={updating || !!testingId}
                      onClick={() => openEditor(rec)}
                    >
                      <span>配置</span>
                    </ActionPill>
                  </div>
                </div>
              </div>
            ))}

            {visibleItems.length > MOBILE_PAGE_SIZE && (
              <MobilePaginationBar
                className="rounded-xl border border-[#DCE4F0]"
                page={safeMobilePage}
                pageSize={MOBILE_PAGE_SIZE}
                total={visibleItems.length}
                unitLabel="项服务"
                onChange={setMobilePage}
              />
            )}
          </>
        )}
      </div>

      {/* 平板与桌面端表格 (>=768px) */}
      <DataTableCard className="hidden md:block">
        <Table<ExternalIntegrationItem>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={visibleItems}
          locale={{ emptyText: emptyServices }}
          scroll={{ x: isWideDesktop ? 'max-content' : 850 }}
          pagination={{
            current: desktopPage,
            onChange: setDesktopPage,
            pageSize: 10,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 项`,
          }}
        />
      </DataTableCard>

      <Drawer
        open={drawerOpen}
        onClose={() => { if (!saving && !updating) closeEditor(); }}
        title={editingItem ? `${editingItem.name} (${editingItem.code})` : '新增外部服务对接'}
        subtitle={editingItem?.lastTestedAt ? `最近检测 ${editingItem.lastTestedAt}` : undefined}
        badge={
          editingItem ? <StatusBadge value={editingItem.enabled ? '生效中' : '已停用'} /> : undefined
        }
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {editingItem ? (
              <button
                type="button"
                disabled={!editingItem.enabled || saving || updating || !!testingId}
                onClick={() => {
                  if (formEndpoint.trim() !== editingItem.endpoint || formApiKeyPlain || formApiSecretPlain ||
                      formAuthType !== editingItem.authType || !formEnabled) {
                    pushToast('请先保存配置再测试', 'warning');
                    return;
                  }
                  void handleTest(editingItem);
                }}
                className="oa-btn-ghost min-h-[36px] text-xs md:min-h-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingId === editingItem.id ? 'animate-spin' : ''}`} />
                测试连接
              </button>
            ) : (
              <span />
            )}
            <div className="ml-auto flex items-center gap-2">
              <button type="button" disabled={saving || updating} onClick={closeEditor} className="oa-btn-ghost min-h-[36px] text-xs md:min-h-0">
                取消
              </button>
              <button
                type="button"
                disabled={saving || updating || !!testingId}
                onClick={() => void handleSave()}
                className="oa-btn-brand min-h-[36px] text-xs md:min-h-0"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存配置'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <DrawerSection title="基础接入信息" tone="brand">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="external-formCode" className="mb-1 block font-medium text-slate-600">配置编码 *</label>
                <input
                  id="external-formCode" aria-required="true" autoFocus={!editingItem} value={formCode}
                  disabled={Boolean(editingItem)}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="例如 amap_map"
                  className="oa-input font-mono disabled:bg-[#F8FAFC] disabled:text-slate-500"
                />
              </div>
              <div>
                <label htmlFor="external-formName" className="mb-1 block font-medium text-slate-600">服务名称 *</label>
                <input
                  id="external-formName" aria-required="true" autoFocus={Boolean(editingItem)} value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="例如 高德地图服务"
                  className="oa-input"
                />
              </div>
              <div>
                <label htmlFor="external-formProvider" className="mb-1 block font-medium text-slate-600">服务商 *</label>
                <input
                  id="external-formProvider" aria-required="true" value={formProvider}
                  onChange={(e) => setFormProvider(e.target.value)}
                  placeholder="例如 高德开放平台"
                  className="oa-input"
                />
              </div>
              <div>
                <label htmlFor="external-formServiceType" className="mb-1 block font-medium text-slate-600">服务类别</label>
                <Select
                  className="w-full"
                  aria-label="服务类别"
                  id="external-formServiceType" value={formServiceType}
                  onChange={setFormServiceType}
                  options={SERVICE_TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                />
              </div>
              <div>
                <label htmlFor="external-formAuthType" className="mb-1 block font-medium text-slate-600">鉴权方式</label>
                <Select
                  className="w-full"
                  id="external-formAuthType" value={formAuthType}
                  onChange={setFormAuthType}
                  options={AUTH_TYPE_OPTIONS.map((a) => ({ value: a, label: a }))}
                />
              </div>
              <div className="flex items-end justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                <span className="font-medium text-slate-700">启用状态</span>
                <Switch aria-label="启用状态" checked={formEnabled} onChange={setFormEnabled} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="external-formEndpoint" className="mb-1 block font-medium text-slate-600">接口地址 *</label>
                <input
                  id="external-formEndpoint" aria-required="true" value={formEndpoint}
                  onChange={(e) => setFormEndpoint(e.target.value)}
                  placeholder="https://"
                  className="oa-input font-mono"
                />
                {editingItem && formEndpoint.trim() !== editingItem.endpoint &&
                  <p className="mt-1 text-xs text-amber-700">更换地址后需重新填写凭据</p>}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="external-formRemark" className="mb-1 block font-medium text-slate-600">用途说明</label>
                <input
                  id="external-formRemark" value={formRemark}
                  onChange={(e) => setFormRemark(e.target.value)}
                  placeholder="简述该接口服务的业务用途"
                  className="oa-input"
                />
              </div>
            </div>
          </DrawerSection>

          <DrawerSection
            title="安全凭证"
            icon={<KeyRound className="h-3.5 w-3.5" />}
            tone="indigo"
            extra={
              editingItem ? (
                <Popconfirm
                  title="重新签发签名密钥？"
                  description="旧密钥将立即失效。"
                  okText="重置"
                  cancelText="取消"
                  onConfirm={() => handleResetSecret(editingItem)}
                >
                  <button
                    type="button"
                    disabled={saving || updating || !!testingId}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2356D8] hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    重置密钥
                  </button>
                </Popconfirm>
              ) : undefined
            }
          >
            <div className="space-y-3.5">
              <div>
                <label className="mb-1 flex items-center justify-between font-medium text-slate-600">
                  <span>API Key{editingItem ? `（${editingItem.apiKeyMasked}）` : ''}</span>
                  {API_MODE === 'mock' && <button
                    type="button"
                    aria-label={showSecretInput ? '隐藏凭据' : '显示凭据'} aria-pressed={showSecretInput}
                      onClick={() => setShowSecretInput((v) => !v)}
                    className="text-slate-400 hover:text-slate-800"
                  >
                    {showSecretInput ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>}
                </label>
                <input
                  type={showSecretInput ? 'text' : 'password'}
                  aria-label="API Key" value={formApiKeyPlain}
                  onChange={(e) => setFormApiKeyPlain(e.target.value)}
                  placeholder="留空保持当前 Key"
                  autoComplete="new-password"
                  className="oa-input font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">
                  API Secret{editingItem ? `（${editingItem.apiSecretMasked}）` : ''}
                </label>
                <input
                  type={showSecretInput ? 'text' : 'password'}
                  aria-label="API Secret" value={formApiSecretPlain}
                  onChange={(e) => setFormApiSecretPlain(e.target.value)}
                  placeholder="留空保持当前 Secret"
                  autoComplete="new-password"
                  className="oa-input font-mono"
                />
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>

      <Modal
        open={Boolean(oneTimeSecretModal)}
        onClose={() => setOneTimeSecretModal(null)}
        title="新密钥已生成"
        icon={<ShieldCheck className="h-4 w-4" />}
        tone="emerald"
        footer={
          <button
            type="button"
            onClick={() => setOneTimeSecretModal(null)}
            className="oa-btn-brand text-xs"
          >
            我已保存
          </button>
        }
      >
        {oneTimeSecretModal && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-amber-900">
              请复制新密钥，关闭后无法再次获取。
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {oneTimeSecretModal.name} ({oneTimeSecretModal.code})
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(oneTimeSecretModal.secret);
                    pushToast(ok ? '已复制新密钥' : '复制失败，请检查剪贴板权限', ok ? 'success' : 'error');
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[#2356D8] hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  复制
                </button>
              </div>
              <div className="mt-1.5 break-all rounded-md border border-[#C7D8FE] bg-white px-2.5 py-2 font-mono text-xs font-semibold text-[#1D46B8]">
                ••••••••
              </div>
            </div>
          </div>
        )}
      </Modal>
    </PageShell>
  );
};
