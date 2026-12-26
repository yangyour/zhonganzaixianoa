import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Popconfirm, Select, Switch, Table, Tooltip, type TableColumnsType } from 'antd';
import { Copy, Eye, EyeOff, KeyRound, Plus, RefreshCw, RotateCcw, Save, ShieldCheck } from 'lucide-react';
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
import {
  ActionPill,
  DataTableCard,
  FilterToolbar,
  PageShell,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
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

  const [items, setItems] = useState<ExternalIntegrationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string>('全部');
  const [keyword, setKeyword] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);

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
    } catch (e) {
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
      pushToast('请填写编码、名称、服务商和接口地址', 'warning');
      return;
    }
    if (API_MODE === 'remote') {
      try {
        const endpoint = new URL(formEndpoint.trim());
        if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port ||
            /[?#]/.test(formEndpoint)) throw new Error();
      } catch {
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
        width: 220,
        render: (_, rec) => (
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-900">{rec.name}</span>
              <span className="text-[11px] text-slate-400">{rec.provider}</span>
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
        width: 96,
        render: (val: string) => (
          <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-xs font-medium text-slate-600">
            {val}
          </span>
        ),
      },
      {
        title: '鉴权方式',
        dataIndex: 'authType',
        key: 'authType',
        width: 112,
        render: (val: string) => (
          <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#1D46B8]">
            {val}
          </span>
        ),
      },
      {
        title: '接口地址',
        dataIndex: 'endpoint',
        key: 'endpoint',
        ellipsis: true,
        render: (val: string) => (
          <Tooltip title={val}>
            <span className="font-mono text-xs text-slate-500">{val}</span>
          </Tooltip>
        ),
      },
      {
        title: '密钥指纹',
        key: 'cred',
        width: 150,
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
            onChange={(checked) => void handleToggleEnabled(rec, checked)}
          />
        ),
      },
      {
        title: '操作',
        key: 'action',
        width: 148,
        align: 'right',
        render: (_, rec) => (
          <div className="inline-flex items-center gap-1.5">
            <ActionPill variant="neutral" disabled={!rec.enabled || !!testingId || updating} onClick={() => void handleTest(rec)}>
              <RefreshCw className={`h-3 w-3 ${testingId === rec.id ? 'animate-spin' : ''}`} />
              测试
            </ActionPill>
            <ActionPill disabled={updating || !!testingId} onClick={() => openEditor(rec)}>配置</ActionPill>
          </div>
        ),
      },
    ],
    [handleTest, handleToggleEnabled, openEditor, pushToast, testingId, updating]
  );

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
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

      <DataTableCard>
        <Table<ExternalIntegrationItem>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={visibleItems}
          scroll={{ x: 'max-content' }}
          pagination={{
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
        subtitle={editingItem ? `${editingItem.lastTestedAt}` : undefined}
        badge={
          editingItem ? <StatusBadge value={editingItem.enabled ? '生效中' : '已停用'} /> : undefined
        }
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <>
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
                className="oa-btn-ghost text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingId === editingItem.id ? 'animate-spin' : ''}`} />
                测试连接
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button type="button" disabled={saving || updating} onClick={closeEditor} className="oa-btn-ghost text-xs">
                取消
              </button>
              <button
                type="button"
                disabled={saving || updating || !!testingId}
                onClick={() => void handleSave()}
                className="oa-btn-brand text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中...' : '保存配置'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <DrawerSection title="基础接入信息" tone="brand">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">配置编码 *</label>
                <input
                  value={formCode}
                  disabled={Boolean(editingItem)}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="例如 amap_map"
                  className="oa-input font-mono disabled:bg-[#F8FAFC] disabled:text-slate-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">服务名称 *</label>
                <input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="例如 高德地图服务"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">服务商 *</label>
                <input
                  value={formProvider}
                  onChange={(e) => setFormProvider(e.target.value)}
                  placeholder="例如 高德开放平台"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">服务类别</label>
                <Select
                  className="w-full"
                  aria-label="服务类别"
                  value={formServiceType}
                  onChange={setFormServiceType}
                  options={SERVICE_TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">鉴权方式</label>
                <Select
                  className="w-full"
                  value={formAuthType}
                  onChange={setFormAuthType}
                  options={AUTH_TYPE_OPTIONS.map((a) => ({ value: a, label: a }))}
                />
              </div>
              <div className="flex items-end justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                <span className="font-medium text-slate-700">启用状态</span>
                <Switch checked={formEnabled} onChange={setFormEnabled} />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-600">接口地址 *</label>
                <input
                  value={formEndpoint}
                  onChange={(e) => setFormEndpoint(e.target.value)}
                  placeholder="https://"
                  className="oa-input font-mono"
                />
                {editingItem && formEndpoint.trim() !== editingItem.endpoint &&
                  <p className="mt-1 text-xs text-amber-700">更换地址后需重新填写凭据</p>}
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-600">用途说明</label>
                <input
                  value={formRemark}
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
                    onClick={() => setShowSecretInput((v) => !v)}
                    className="text-slate-400 hover:text-slate-800"
                  >
                    {showSecretInput ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>}
                </label>
                <input
                  type={showSecretInput ? 'text' : 'password'}
                  value={formApiKeyPlain}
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
                  value={formApiSecretPlain}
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
                    try {
                      await navigator.clipboard.writeText(oneTimeSecretModal.secret);
                      pushToast('已复制新密钥', 'info');
                    } catch {
                      pushToast('复制失败，请检查剪贴板权限', 'error');
                    }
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
