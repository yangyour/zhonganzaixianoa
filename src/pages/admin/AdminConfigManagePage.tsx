import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Empty,
  InputNumber,
  Popconfirm,
  Switch,
  Table,
  Tooltip,
  type TableColumnsType,
} from 'antd';
import {
  Braces,
  CheckCircle2,
  Link2,
  Lock,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  createAdminConfig,
  deleteAdminConfig,
  listAdminConfigs,
  updateAdminConfig,
  type SysConfigItem,
  type SysConfigValueType,
  type UpsertSysConfigPayload,
} from '@/services/api/adminFoundation.api';
import {
  getConfigBindingStatus,
  patchMockRuntimeSettings,
  type ConfigBindingStatusItem,
} from '@/services/api/runtimeConfig.api';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { DuoOrbitRefreshIcon, DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { MobilePaginationBar } from '@/components/admin/AdminMobilePrimitives';
import {
  ActionPill,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { useViewport } from '@/hooks/useViewport';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

const PREFERRED_CONFIG_GROUPS = ['业务红线', '安全策略', '合同与流程', 'AI 与集成'] as const;

const MOCK_INITIAL_CONFIGS: SysConfigItem[] = [
  {
    id: 'cfg-1',
    configKey: 'sales.margin.redline_pct',
    configName: '销售报价毛利红线阈值',
    configGroup: '业务红线',
    configValue: '18',
    valueType: 'number',
    isBuiltin: true,
    remark: '低于该毛利率自动触发总监加签',
    updatedAt: '2026-12-20 14:30',
    updatedBy: '系统管理员',
  },
  {
    id: 'cfg-2',
    configKey: 'sales.discount.max_pct',
    configName: '商机最大自主折扣上限',
    configGroup: '业务红线',
    configValue: '15',
    valueType: 'number',
    isBuiltin: true,
    remark: '销售代表单笔报价可自主批复的最大折扣比例',
    updatedAt: '2026-12-19 11:20',
    updatedBy: '系统管理员',
  },
  {
    id: 'cfg-3',
    configKey: 'security.watermark.enabled',
    configName: '全局页面防泄密暗水印',
    configGroup: '安全策略',
    configValue: 'true',
    valueType: 'boolean',
    isBuiltin: true,
    remark: '页面叠加当前员工姓名与日期水印',
    updatedAt: '2026-12-22 09:15',
    updatedBy: '系统管理员',
  },
  {
    id: 'cfg-4',
    configKey: 'security.session.timeout_min',
    configName: '登录会话无操作超时（分）',
    configGroup: '安全策略',
    configValue: '120',
    valueType: 'number',
    isBuiltin: true,
    remark: '超过设定时长未交互自动失效登录态',
    updatedAt: '2026-12-18 16:40',
    updatedBy: '安全审计员',
  },
  {
    id: 'cfg-5',
    configKey: 'security.export.mask_phone',
    configName: '报表导出默认脱敏手机号',
    configGroup: '安全策略',
    configValue: 'true',
    valueType: 'boolean',
    isBuiltin: false,
    remark: '未授予明文特例的成员导出自动隐藏中间四位',
    updatedAt: '2026-12-21 10:05',
    updatedBy: '系统管理员',
  },
  {
    id: 'cfg-6',
    configKey: 'contract.seal.auto_archive',
    configName: '制式合同签章后自动归档',
    configGroup: '合同与流程',
    configValue: 'true',
    valueType: 'boolean',
    isBuiltin: true,
    remark: '电子签章完成后同步写入客户资产台账',
    updatedAt: '2026-12-17 17:50',
    updatedBy: '商务主管',
  },
  {
    id: 'cfg-7',
    configKey: 'workflow.default_sla_hours',
    configName: '审批节点超时提醒阈值（小时）',
    configGroup: '合同与流程',
    configValue: '24',
    valueType: 'number',
    isBuiltin: false,
    remark: '待办停留超时自动发送站内与企微提醒',
    updatedAt: '2026-12-16 13:10',
    updatedBy: '流程管理员',
  },
  {
    id: 'cfg-8',
    configKey: 'ai.agent.rag_policy',
    configName: '知识库向量检索默认策略',
    configGroup: 'AI 与集成',
    configValue: '{"topK":6,"minScore":0.72}',
    valueType: 'json',
    isBuiltin: false,
    remark: '本地知识检索返回条数与相似度下限',
    updatedAt: '2026-12-23 15:00',
    updatedBy: '系统管理员',
  },
];

const GROUP_PILL_STYLE: Record<string, string> = {
  业务红线: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/80',
  安全策略: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
  合同与流程: 'bg-cyan-50 text-[#0E7490] ring-1 ring-inset ring-cyan-200/80',
  'AI 与集成': 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80',
};

const VALUE_TYPE_META: Record<SysConfigValueType, { label: string; cls: string }> = {
  string: {
    label: '文本',
    cls: 'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80',
  },
  number: {
    label: '数值',
    cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
  },
  boolean: {
    label: '布尔',
    cls: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80',
  },
  json: {
    label: 'JSON',
    cls: 'bg-indigo-50 text-[#3730A3] ring-1 ring-inset ring-indigo-200/80',
  },
};

function formatConfigTime(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '—';
  const match = val.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (match) return `${match[1]} ${match[2]}`;
  return val;
}

function tryFormatJson(raw: string): { valid: boolean; pretty: string } {
  try {
    const parsed = JSON.parse(raw);
    return { valid: true, pretty: JSON.stringify(parsed, null, 2) };
  } catch {
    return { valid: false, pretty: raw };
  }
}

export const AdminConfigManagePage: React.FC = () => {
  const { pushToast, setWatermarkEnabled, refreshRuntimeConfig } = useOAStore();
  const { width: viewportWidth } = useViewport();
  const isWideDesktop = viewportWidth >= 1280;

  const [configs, setConfigs] = useState<SysConfigItem[]>(() =>
    API_MODE === 'mock' ? MOCK_INITIAL_CONFIGS : []
  );
  const [bindingMap, setBindingMap] = useState<Record<string, ConfigBindingStatusItem>>({});
  const [loading, setLoading] = useState(false);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');
  const [mobilePage, setMobilePage] = useState(1);
  const [page, setPage] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const mobileList = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPage(1);
    setMobilePage(1);
  }, [keyword, groupFilter]);
  const MOBILE_PAGE_SIZE = 10;

  // 新建 / 编辑抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingConfig, setEditingConfig] = useState<SysConfigItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState('');
  const [formName, setFormName] = useState('');
  const [formGroup, setFormGroup] = useState<string>(PREFERRED_CONFIG_GROUPS[0]);
  const [formValueType, setFormValueType] = useState<SysConfigValueType>('string');
  const [formValue, setFormValue] = useState('');
  const [formRemark, setFormRemark] = useState('');
  const [invalidField, setInvalidField] = useState<'name' | 'key' | 'group' | 'value' | null>(null);

  const loadConfigs = useCallback(async () => {
    if (API_MODE === 'mock') {
      setConfigs((prev) => (prev.length > 0 ? prev : MOCK_INITIAL_CONFIGS));
      try {
        const bindings = await getConfigBindingStatus();
        setBindingMap(bindings);
      } catch {
        // ignore mock binding fallback
      }
      return;
    }
    setLoading(true);
    try {
      const [itemsRes, bindingRes] = await Promise.allSettled([
        listAdminConfigs(),
        getConfigBindingStatus(),
      ]);
      if (itemsRes.status === 'fulfilled') {
        const items = itemsRes.value;
        setConfigs(items);
        setLoadFailed(false);
        const watermarkConfig = items.find((item) => item.configKey === 'security.watermark.enabled');
        if (watermarkConfig) {
          setWatermarkEnabled(watermarkConfig.configValue.trim().toLowerCase() === 'true');
        }
      } else {
        throw itemsRes.reason;
      }
      if (bindingRes.status === 'fulfilled') {
        setBindingMap(bindingRes.value);
      }
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载参数配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast, setWatermarkEnabled]);

  useEffect(() => {
    void loadConfigs();
  }, [loadConfigs]);

  const dynamicGroups = useMemo(() => {
    const present = new Set<string>();
    for (const item of configs) {
      if (item.configGroup?.trim()) present.add(item.configGroup.trim());
    }
    const ordered: string[] = [];
    for (const g of PREFERRED_CONFIG_GROUPS) {
      if (present.has(g)) {
        ordered.push(g);
        present.delete(g);
      }
    }
    const rest = Array.from(present).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    return [...ordered, ...rest];
  }, [configs]);

  const groupPresetChoices = useMemo(() => {
    const set = new Set<string>([...PREFERRED_CONFIG_GROUPS, ...dynamicGroups]);
    return Array.from(set);
  }, [dynamicGroups]);

  const filteredConfigs = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return configs.filter((item) => {
      if (groupFilter !== 'ALL' && item.configGroup !== groupFilter) return false;
      if (kw) {
        return (
          item.configName.toLowerCase().includes(kw) ||
          item.configKey.toLowerCase().includes(kw) ||
          item.configGroup.toLowerCase().includes(kw) ||
          item.configValue.toLowerCase().includes(kw) ||
          (item.remark || '').toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [configs, groupFilter, keyword]);

  const openDrawer = useCallback(
    (item: SysConfigItem | null) => {
      setEditingConfig(item);
      if (item) {
        setFormKey(item.configKey);
        setFormName(item.configName);
        setFormGroup(item.configGroup || PREFERRED_CONFIG_GROUPS[0]);
        setFormValueType(item.valueType || 'string');
        setFormValue(item.configValue ?? '');
        setFormRemark(item.remark || '');
      } else {
        setFormKey('');
        setFormName('');
        setFormGroup(groupFilter !== 'ALL' ? groupFilter : PREFERRED_CONFIG_GROUPS[0]);
        setFormValueType('string');
        setFormValue('');
        setFormRemark('');
      }
      setInvalidField(null);
      setDrawerOpen(true);
    },
    [groupFilter]
  );

  const handleChangeValueType = (nextType: SysConfigValueType) => {
    if (editingConfig?.isBuiltin) return;
    if (invalidField === 'value') setInvalidField(null);
    setFormValueType(nextType);
    if (nextType === 'boolean' && formValue !== 'true' && formValue !== 'false') {
      setFormValue('true');
    } else if (nextType === 'number' && (formValue.trim() === '' || Number.isNaN(Number(formValue)))) {
      setFormValue('0');
    } else if (nextType === 'json' && !formValue.trim()) {
      setFormValue('{}');
    }
  };

  const handleDeleteConfig = useCallback(
    async (item: SysConfigItem) => {
      if (API_MODE === 'mock') {
        setConfigs((prev) => prev.filter((c) => c.id !== item.id));
        pushToast(`已删除参数「${item.configName}」`, 'success');
        void refreshRuntimeConfig();
        return;
      }
      try {
        await deleteAdminConfig(item.id);
        pushToast(`已删除参数「${item.configName}」`, 'success');
        await loadConfigs();
        void refreshRuntimeConfig();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '删除参数失败', 'error');
      }
    },
    [loadConfigs, pushToast, refreshRuntimeConfig]
  );

  useEffect(() => {
    if (invalidField) document.getElementById(`config-${invalidField}`)?.focus();
  }, [invalidField]);

  const handleSaveConfig = async () => {
    if (saving) return;
    setInvalidField(null);
    if (!formName.trim()) {
      setInvalidField('name');
      pushToast('请输入参数名称', 'warning');
      return;
    }
    if (!formKey.trim()) {
      setInvalidField('key');
      pushToast('请输入参数键名', 'warning');
      return;
    }
    if (!formGroup.trim()) {
      setInvalidField('group');
      pushToast('请填写参数分组', 'warning');
      return;
    }
    if (formValueType === 'number') {
      if (formValue.trim() === '' || Number.isNaN(Number(formValue.trim()))) {
        setInvalidField('value');
        pushToast('数值类型参数请填写有效数字', 'warning');
        return;
      }
    }
    if (formValueType === 'json') {
      if (!tryFormatJson(formValue).valid) {
        setInvalidField('value');
        pushToast('JSON 参数格式有误，请检查语法', 'warning');
        return;
      }
    }

    const payload: UpsertSysConfigPayload = {
      configKey: formKey.trim(),
      configName: formName.trim(),
      configGroup: formGroup.trim(),
      configValue:
        formValueType === 'boolean'
          ? formValue === 'true'
            ? 'true'
            : 'false'
          : formValue.trim(),
      valueType: formValueType,
      remark: formRemark.trim(),
    };

    setSaving(true);
    try {
      if (API_MODE === 'mock') {
        const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
        if (editingConfig) {
          setConfigs((prev) =>
            prev.map((c) =>
              c.id === editingConfig.id
                ? {
                    ...c,
                    ...payload,
                    valueType: formValueType,
                    remark: formRemark.trim(),
                    updatedAt: nowStr,
                    updatedBy: '系统管理员',
                  }
                : c
            )
          );
          pushToast(`已保存参数「${payload.configName}」`, 'success');
        } else {
          setConfigs((prev) => [
            {
              id: `cfg-${Date.now()}`,
              configKey: payload.configKey,
              configName: payload.configName,
              configGroup: payload.configGroup,
              configValue: payload.configValue,
              valueType: formValueType,
              remark: formRemark.trim(),
              isBuiltin: false,
              updatedAt: nowStr,
              updatedBy: '系统管理员',
            },
            ...prev,
          ]);
          pushToast(`已创建参数「${payload.configName}」`, 'success');
        }
        if (payload.configKey === 'security.watermark.enabled') {
          const enabled = payload.configValue.trim().toLowerCase() === 'true';
          setWatermarkEnabled(enabled);
          patchMockRuntimeSettings({ watermarkEnabled: enabled });
        } else if (payload.configKey === 'sales.margin.redline_pct') {
          patchMockRuntimeSettings({ defaultMarginRedlinePct: Number(payload.configValue) || 18 });
        } else if (payload.configKey === 'workflow.default_sla_hours') {
          patchMockRuntimeSettings({ defaultWorkflowSlaHours: Number(payload.configValue) || 24 });
        } else if (payload.configKey === 'sales.pool.recycle_days') {
          patchMockRuntimeSettings({ poolRecycleDays: Number(payload.configValue) || 30 });
        } else if (payload.configKey === 'operation.renewal.notice_days') {
          patchMockRuntimeSettings({ renewalNoticeDays: Number(payload.configValue) || 90 });
        } else if (payload.configKey === 'contract.prefix') {
          patchMockRuntimeSettings({ contractPrefix: payload.configValue });
        }
        void refreshRuntimeConfig();
        setDrawerOpen(false);
        return;
      }
      if (editingConfig) {
        await updateAdminConfig(editingConfig.id, payload);
        pushToast(`已保存参数「${payload.configName}」`, 'success');
      } else {
        await createAdminConfig(payload);
        pushToast(`已创建参数「${payload.configName}」`, 'success');
      }
      if (payload.configKey === 'security.watermark.enabled') {
        setWatermarkEnabled(payload.configValue.trim().toLowerCase() === 'true');
      }
      setDrawerOpen(false);
      await loadConfigs();
      void refreshRuntimeConfig();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存参数失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const jsonCheck = useMemo(
    () => (formValueType === 'json' ? tryFormatJson(formValue) : null),
    [formValueType, formValue]
  );

  const columns: TableColumnsType<SysConfigItem> = useMemo(
    () => [
      {
        title: '参数名称',
        dataIndex: 'configName',
        key: 'configName',
        width: 158,
        sorter: (a, b) => a.configName.localeCompare(b.configName, 'zh-CN'),
        render: (val: string, record) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[12.5px] font-semibold text-slate-900" title={val}>
                {val}
              </span>
              {record.isBuiltin && (
                <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                  内置
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400 xl:hidden">
              {record.configKey}
            </div>
          </div>
        ),
      },
      {
        title: '参数键名',
        dataIndex: 'configKey',
        key: 'configKey',
        width: 196,
        responsive: ['xl'],
        sorter: (a, b) => a.configKey.localeCompare(b.configKey),
        render: (val: string) => (
          <Tooltip title={val}>
            <span className="inline-flex max-w-full align-middle" title={val}>
              <CodeChip
                value={val}
                className="max-w-full [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0"
                onCopied={(v) => pushToast(`已复制键名 ${v}`, 'info')}
              />
            </span>
          </Tooltip>
        ),
      },
      {
        title: '分组',
        dataIndex: 'configGroup',
        key: 'configGroup',
        width: 92,
        sorter: (a, b) => a.configGroup.localeCompare(b.configGroup, 'zh-CN'),
        render: (val: string) => (
          <span
            className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${
              GROUP_PILL_STYLE[val] ||
              'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80'
            }`}
          >
            {val || '默认'}
          </span>
        ),
      },
      {
        title: '当前值',
        dataIndex: 'configValue',
        key: 'configValue',
        width: 148,
        render: (val: string, record) => {
          if (record.valueType === 'boolean') {
            const isTrue = val.toLowerCase() === 'true';
            return isTrue ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                <CheckCircle2 className="h-3 w-3" />
                开启
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11.5px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200/80">
                <XCircle className="h-3 w-3" />
                关闭
              </span>
            );
          }

          if (record.valueType === 'number') {
            return (
              <span className="inline-flex items-center rounded bg-[#F8FAFC] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#E2E8F0]">
                {val}
              </span>
            );
          }

          if (record.valueType === 'json') {
            const formatted = tryFormatJson(val);
            return (
              <Tooltip
                title={
                  <pre className="m-0 max-h-52 overflow-auto font-mono text-[11px]">
                    {formatted.pretty}
                  </pre>
                }
              >
                <span className="inline-flex max-w-full items-center gap-1 rounded bg-indigo-50/70 px-2 py-0.5 font-mono text-[11px] text-[#3730A3] ring-1 ring-inset ring-indigo-200/70">
                  <Braces className="h-3 w-3 shrink-0" />
                  <span className="min-w-0 truncate">{val}</span>
                </span>
              </Tooltip>
            );
          }

          return (
            <Tooltip title={val}>
              <span className="inline-block max-w-full truncate align-middle font-mono text-xs font-medium text-slate-800">
                {val || '—'}
              </span>
            </Tooltip>
          );
        },
      },
      {
        title: '生效模块',
        key: 'bindingStatus',
        width: 196,
        render: (_, record) => {
          const binding = bindingMap[record.configKey];
          if (binding?.bound && binding.consumers.length > 0) {
            const summary = binding.consumers.join(' / ');
            return (
              <Tooltip title={`已接入：${summary}`}>
                <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-50/80 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                  <Link2 className="h-3 w-3 shrink-0" />
                  <span className="min-w-0 truncate">已接入：{summary}</span>
                </span>
              </Tooltip>
            );
          }
          return (
            <span className="inline-flex items-center rounded-md bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-slate-400 ring-1 ring-inset ring-slate-200/70">
              {binding ? '未绑定模块' : '自定义扩展'}
            </span>
          );
        },
      },
      {
        title: '类型',
        dataIndex: 'valueType',
        key: 'valueType',
        width: 62,
        responsive: ['xl'],
        render: (val: SysConfigValueType) => {
          const meta = VALUE_TYPE_META[val] || VALUE_TYPE_META.string;
          return (
            <span
              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-medium ${meta.cls}`}
            >
              {meta.label}
            </span>
          );
        },
      },
      {
        title: '更新时间',
        dataIndex: 'updatedAt',
        key: 'updatedAt',
        width: 124,
        responsive: ['xl'],
        sorter: (a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''),
        render: (val: string, record) => (
          <Tooltip title={record.updatedBy ? `修改人：${record.updatedBy}` : undefined}>
            <span className="whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-400">
              {formatConfigTime(val)}
            </span>
          </Tooltip>
        ),
      },
      {
        title: '备注',
        dataIndex: 'remark',
        key: 'remark',
        responsive: ['xl'],
        ellipsis: true,
        render: (val: string) =>
          val ? (
            <Tooltip title={val}>
              <span className="text-xs text-slate-500">{val}</span>
            </Tooltip>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          ),
      },
      {
        title: '操作',
        key: 'actions',
        fixed: 'right',
        width: 122,
        align: 'right',
        render: (_, record) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <ActionPill
              className="!px-2.5 !py-0.5 !text-[11.5px]"
              onClick={() => openDrawer(record)}
            >
              编辑
            </ActionPill>
            {record.isBuiltin ? (
              <ActionPill
                variant="danger"
                disabled
                title="内置参数不可删除"
                className="!px-2.5 !py-0.5 !text-[11.5px]"
              >
                删除
              </ActionPill>
            ) : (
              <Popconfirm
                title={`确认删除参数「${record.configName}」？`}
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                onConfirm={() => handleDeleteConfig(record)}
              >
                <span className="inline-flex">
                  <ActionPill variant="danger" className="!px-2.5 !py-0.5 !text-[11.5px]">
                    删除
                  </ActionPill>
                </span>
              </Popconfirm>
            )}
          </div>
        ),
      },
    ],
    [bindingMap, handleDeleteConfig, isWideDesktop, openDrawer, pushToast]
  );

  const hasFilter = groupFilter !== 'ALL' || keyword.trim().length > 0;
  const safeMobilePage = Math.min(
    mobilePage,
    Math.max(1, Math.ceil(filteredConfigs.length / MOBILE_PAGE_SIZE))
  );
  const mobilePagedConfigs = useMemo(() => {
    const start = (safeMobilePage - 1) * MOBILE_PAGE_SIZE;
    return filteredConfigs.slice(start, start + MOBILE_PAGE_SIZE);
  }, [filteredConfigs, safeMobilePage]);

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
            placeholder="搜参数名称或键名"
            className="flex-1"
            widthClass="w-full"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadConfigs()}
            className="oa-btn-refresh h-9 w-9 shrink-0 p-0"
            title="刷新参数配置"
            aria-label="刷新参数配置"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openDrawer(null)}
            className="oa-btn-create h-9 shrink-0 text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            <span>新建</span>
          </button>
        </div>

        <div className="no-scrollbar -mx-1 flex w-full overflow-x-auto px-1 pb-0.5">
          <FilterPillGroup
            layoutId="admin-config-group-m"
            className="shrink-0 !flex-nowrap"
            value={groupFilter}
            onChange={(v) => {
              setGroupFilter(v);
              setMobilePage(1);
            }}
            options={[
              { value: 'ALL', label: '全部', count: configs.length },
              ...dynamicGroups.map((g) => ({
                value: g,
                label: g,
                count: configs.filter((c) => c.configGroup === g).length,
              })),
            ]}
          />
        </div>
      </FilterToolbar>

      {/* 平板与桌面端单行工具条 */}
      <FilterToolbar className="hidden items-center justify-between gap-2.5 md:flex">
        <div className="sidebar-scroll min-w-0 flex-1 overflow-x-auto py-1">
          <FilterPillGroup
            layoutId="admin-config-group"
            className="!flex-nowrap"
            value={groupFilter}
            onChange={setGroupFilter}
            options={[
              { value: 'ALL', label: '全部', count: configs.length },
              ...dynamicGroups.map((g) => ({
                value: g,
                label: g,
                count: configs.filter((c) => c.configGroup === g).length,
              })),
            ]}
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜参数名称或键名"
            widthClass="w-44 lg:w-52"
          />

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadConfigs()}
            className="oa-btn-refresh h-8 !w-auto px-2.5 text-xs"
            title="刷新参数配置"
          >
            <DuoOrbitRefreshIcon spinning={loading} className="h-3.5 w-3.5" />
            <span>刷新</span>
          </button>

          <button
            type="button"
            onClick={() => openDrawer(null)}
            className="oa-btn-create h-8 text-xs"
          >
            <span className="oa-btn-orb">
              <DuoPlusStarIcon className="h-3 w-3" />
            </span>
            <span>新建参数</span>
          </button>
        </div>
      </FilterToolbar>

      {/* 手机端参数卡片流 (<768px) */}
      {loadFailed && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <span>{configs.length ? '刷新失败，当前显示上次加载的参数' : '参数加载失败'}</span>
          <button type="button" className="oa-btn-ghost h-8 px-3" disabled={loading} onClick={() => void loadConfigs()}>
            {loading ? '加载中…' : '重新加载'}
          </button>
        </div>
      )}
      <div ref={mobileList} aria-busy={loading} className="space-y-2.5 p-3 pb-5 md:hidden">
        {loading && mobilePagedConfigs.length === 0 ? (
          [1, 2, 3].map((idx) => (
            <div key={idx} className="space-y-2.5 rounded-xl border border-[#DCE4F0] bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="oa-skeleton h-4 w-36 rounded" />
                <span className="oa-skeleton h-5 w-16 rounded-md" />
              </div>
              <span className="oa-skeleton block h-5 w-44 rounded" />
              <span className="oa-skeleton block h-10 w-full rounded-lg" />
            </div>
          ))
        ) : mobilePagedConfigs.length === 0 && !loading ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white py-10">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <div className="space-y-2">
                  <div className="text-xs text-slate-500">{loadFailed ? "暂时无法显示参数" : hasFilter ? "暂无匹配参数" : "暂无参数"}</div>
                  {hasFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setGroupFilter('ALL');
                        setKeyword('');
                        setMobilePage(1);
                      }}
                      className="oa-btn-subtle h-8 px-3 text-xs"
                    >
                      清空筛选
                    </button>
                  )}
                </div>
              }
            />
          </div>
        ) : (
          <>
            {mobilePagedConfigs.map((record) => {
              const typeMeta = VALUE_TYPE_META[record.valueType] || VALUE_TYPE_META.string;
              return (
                <div
                  key={record.id}
                  onClick={() => openDrawer(record)}
                  className="rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.995]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-semibold text-slate-900">
                          {record.configName}
                        </span>
                        {record.isBuiltin && (
                          <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                            内置
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5">
                        <CodeChip
                          value={record.configKey}
                          className="max-w-full [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0"
                          onCopied={(v) => pushToast(`已复制键名 ${v}`, 'info')}
                        />
                      </div>
                    </div>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
                        GROUP_PILL_STYLE[record.configGroup] ||
                        'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/80'
                      }`}
                    >
                      {record.configGroup || '默认'}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="text-[10.5px] text-slate-400">当前值</div>
                      <div className="mt-0.5 truncate font-mono font-semibold tabular-nums text-slate-900">
                        {record.valueType === 'boolean'
                          ? record.configValue.toLowerCase() === 'true'
                            ? '开启'
                            : '关闭'
                          : record.configValue || '—'}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${typeMeta.cls}`}
                    >
                      {typeMeta.label}
                    </span>
                  </div>

                  {(() => {
                    const binding = bindingMap[record.configKey];
                    if (binding?.bound && binding.consumers.length > 0) {
                      return (
                        <div className="mt-2">
                          <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-50/80 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                            <Link2 className="h-3 w-3 shrink-0" />
                            <span className="truncate">已接入：{binding.consumers.join(' / ')}</span>
                          </span>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {record.remark && (
                    <p className="mt-2 line-clamp-2 text-[11.5px] text-slate-500">
                      {record.remark}
                    </p>
                  )}

                  <div
                    className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="font-mono text-[11px] tabular-nums text-slate-400">
                      {formatConfigTime(record.updatedAt)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <ActionPill
                        className="min-h-[34px] !px-3.5"
                        onClick={() => openDrawer(record)}
                      >
                        编辑
                      </ActionPill>
                      {!record.isBuiltin && (
                        <Popconfirm
                          title={`确认删除参数「${record.configName}」？`}
                          okText="删除"
                          cancelText="取消"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => handleDeleteConfig(record)}
                        >
                          <span className="inline-flex">
                            <ActionPill variant="danger" className="min-h-[34px] !px-3.5">
                              删除
                            </ActionPill>
                          </span>
                        </Popconfirm>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            <MobilePaginationBar
              className="rounded-xl border border-[#DCE4F0]"
              page={safeMobilePage}
              pageSize={MOBILE_PAGE_SIZE}
              total={filteredConfigs.length}
              unitLabel="项参数"
              onChange={(next) => {
                setMobilePage(next);
                mobileList.current?.scrollIntoView({ block: 'start' });
              }}
            />
          </>
        )}
      </div>

      {/* 平板与桌面端数据表 (>=768px) */}
      <DataTableCard className="hidden md:block [&_.ant-table-thead_th::before]:!hidden [&_.ant-table-cell-fix-right]:!bg-white [&_.ant-table-thead_.ant-table-cell-fix-right]:!bg-[#F8FAFC] [&_.ant-table-row:hover>td.ant-table-cell-fix-right]:!bg-[#F8FAFC]">
        <Table<SysConfigItem>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={filteredConfigs}
          scroll={{ x: isWideDesktop ? 1240 : 800 }}
          pagination={{
            current: page,
            onChange: setPage,
            defaultPageSize: 12,
            showSizeChanger: true,
            pageSizeOptions: ['12', '20', '50'],
            showTotal: (total) => (
              <span className="text-xs tabular-nums text-slate-500">
                共 <strong className="font-semibold text-slate-900">{total}</strong> 项参数
              </span>
            ),
            style: { padding: '12px 16px', margin: 0, borderTop: '1px solid #EDF2F7' },
          }}
          locale={{
            emptyText: (
              <div className="py-10">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    <div className="space-y-2">
                      <div className="text-xs text-slate-500">{loadFailed ? "暂时无法显示参数" : hasFilter ? "暂无匹配参数" : "暂无参数"}</div>
                      {hasFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setGroupFilter('ALL');
                            setKeyword('');
                          }}
                          className="oa-btn-subtle h-7 px-3 text-xs"
                        >
                          清空筛选
                        </button>
                      )}
                    </div>
                  }
                />
              </div>
            ),
          }}
        />
      </DataTableCard>

      {/* 新建 / 编辑参数抽屉 */}
      <Drawer
        open={drawerOpen}
        onClose={() => !saving && setDrawerOpen(false)}
        title={editingConfig ? `编辑参数 · ${editingConfig.configName}` : '新建参数'}
        badge={
          editingConfig?.isBuiltin ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
              <Lock className="h-3 w-3" />
              内置参数
            </span>
          ) : undefined
        }
        widthClass="max-w-lg"
        allowFullscreen={false}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-slate-400">
              {editingConfig?.updatedAt ? `最近更新 ${formatConfigTime(editingConfig.updatedAt)}` : ''}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost min-h-[36px] text-xs md:min-h-0"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                form="admin-config-form"
                className="oa-btn-brand min-h-[36px] text-xs md:min-h-0"
              >
                {saving ? '保存中...' : editingConfig ? '保存修改' : '创建参数'}
              </button>
            </div>
          </div>
        }
      >
        <form
          id="admin-config-form"
          aria-busy={saving}
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveConfig();
          }}
          className="space-y-4 text-xs"
        >
          <DrawerSection title="参数定义" icon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
            <div className="space-y-3.5">
              <div>
                <label htmlFor="config-name" className="mb-1.5 block font-medium text-slate-600">参数名称 *</label>
                <input
                  id="config-name" aria-invalid={invalidField === 'name'}
                  aria-required="true"
                  autoFocus
                  value={formName}
                  onChange={(e) => {
                    setFormName(e.target.value);
                    if (invalidField === 'name') setInvalidField(null);
                  }}
                  placeholder="如：销售报价毛利红线阈值"
                  className={`oa-input ${invalidField === 'name' ? 'oa-input-error' : ''}`}
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="config-key" className="font-medium text-slate-600">参数键名 *</label>
                  {editingConfig?.isBuiltin && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Lock className="h-3 w-3" />
                      内置键名已锁定
                    </span>
                  )}
                </div>
                <input
                  id="config-key" aria-invalid={invalidField === 'key'}
                  aria-required="true"
                  value={formKey}
                  disabled={Boolean(editingConfig?.isBuiltin)}
                  onChange={(e) => {
                    setFormKey(e.target.value);
                    if (invalidField === 'key') setInvalidField(null);
                  }}
                  placeholder="如：sales.margin.redline_pct"
                  className={`oa-input font-mono disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:text-slate-500 ${
                    invalidField === 'key' ? 'oa-input-error' : ''
                  }`}
                />
              </div>

              {editingConfig && bindingMap[editingConfig.configKey]?.bound && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-emerald-50/70 px-3 py-2 text-[11.5px] text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-semibold">生效模块：</span>
                  <span>{bindingMap[editingConfig.configKey].consumers.join(' / ')}</span>
                </div>
              )}

              <div>
                <label htmlFor="config-group" className="mb-1.5 block font-medium text-slate-600">参数分组 *</label>
                <input
                  id="config-group" aria-invalid={invalidField === 'group'}
                  aria-required="true"
                  value={formGroup}
                  onChange={(e) => {
                    setFormGroup(e.target.value);
                    if (invalidField === 'group') setInvalidField(null);
                  }}
                  placeholder="选择或输入分组名称"
                  className={`oa-input ${invalidField === 'group' ? 'oa-input-error' : ''}`}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {groupPresetChoices.map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={formGroup === g}
                      onClick={() => {
                        setFormGroup(g);
                        if (invalidField === 'group') setInvalidField(null);
                      }}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                        formGroup === g
                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'bg-[#F8FAFC] text-slate-500 ring-1 ring-inset ring-[#E2E8F0] hover:text-slate-900'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </DrawerSection>

          <DrawerSection title="参数值与说明" icon={<Braces className="h-3.5 w-3.5" />} tone="cyan">
            <div className="space-y-3.5">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-slate-600">值类型</label>
                  {editingConfig?.isBuiltin && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Lock className="h-3 w-3" />
                      内置参数不可变更类型
                    </span>
                  )}
                </div>
                {editingConfig?.isBuiltin ? (
                  <div
                    className="ax-segmented cursor-not-allowed select-none flex-wrap opacity-65"
                    aria-disabled="true"
                  >
                    {(
                      [
                        { value: 'string', label: '文本' },
                        { value: 'number', label: '数值' },
                        { value: 'boolean', label: '布尔' },
                        { value: 'json', label: 'JSON' },
                      ] as const
                    ).map((opt) => {
                      const active = formValueType === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled
                          className={`relative cursor-not-allowed whitespace-nowrap rounded-[7px] px-3 py-1 text-xs ${
                            active
                              ? 'bg-white font-semibold text-[#1D46B8] shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-inset ring-[#C7D8FE]'
                              : 'font-medium text-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <SegmentedTabs
                    layoutId="admin-config-value-type"
                    value={formValueType}
                    onChange={(v) => handleChangeValueType(v as SysConfigValueType)}
                    options={[
                      { value: 'string', label: '文本' },
                      { value: 'number', label: '数值' },
                      { value: 'boolean', label: '布尔' },
                      { value: 'json', label: 'JSON' },
                    ]}
                  />
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="config-value" className="font-medium text-slate-600">参数值 *</label>
                  {formValueType === 'json' && jsonCheck && (
                    <div className="flex items-center gap-2">
                      <span
                        role="status"
                        className={`text-[11px] font-medium ${
                          jsonCheck.valid ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                        }`}
                      >
                        {jsonCheck.valid ? 'JSON 有效' : 'JSON 语法有误'}
                      </span>
                      {jsonCheck.valid && (
                        <button
                          type="button"
                          onClick={() => setFormValue(jsonCheck.pretty)}
                          className="text-[11px] font-medium text-[#2356D8] hover:underline"
                        >
                          格式化
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={formValueType}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {formValueType === 'boolean' ? (
                      <div className="flex items-center justify-between rounded-lg bg-[#FAFBFD] px-3.5 py-2.5 ring-1 ring-inset ring-[#E2E8F0]">
                        <span
                          className={`text-xs font-semibold ${
                            formValue === 'true' ? 'text-[#0F8A5F]' : 'text-slate-500'
                          }`}
                        >
                          {formValue === 'true' ? '已开启' : '已关闭'}
                        </span>
                        <Switch
                          id="config-value"
                          checked={formValue === 'true'}
                          onChange={(checked) => setFormValue(checked ? 'true' : 'false')}
                        />
                      </div>
                    ) : formValueType === 'number' ? (
                      <InputNumber
                        id="config-value" aria-required="true"
                        className="w-full font-mono tabular-nums"
                        status={invalidField === 'value' ? 'error' : undefined}
                        value={formValue === '' ? null : Number(formValue)}
                        onChange={(v) => {
                          setFormValue(v === null || v === undefined ? '' : String(v));
                          if (invalidField === 'value') setInvalidField(null);
                        }}
                        placeholder="请输入数值"
                      />
                    ) : formValueType === 'json' ? (
                      <textarea
                        spellCheck={false}
                        rows={6}
                        id="config-value" aria-required="true" aria-invalid={invalidField === 'value'}
                        value={formValue}
                        onChange={(e) => {
                          setFormValue(e.target.value);
                          if (invalidField === 'value') setInvalidField(null);
                        }}
                        placeholder='{"key": "value"}'
                        className={`oa-input font-mono text-[12px] ${
                          invalidField === 'value' || (jsonCheck && !jsonCheck.valid)
                            ? 'oa-input-error'
                            : ''
                        }`}
                      />
                    ) : (
                      <input
                        id="config-value" aria-required="true" aria-invalid={invalidField === 'value'}
                        value={formValue}
                        onChange={(e) => {
                          setFormValue(e.target.value);
                          if (invalidField === 'value') setInvalidField(null);
                        }}
                        placeholder="请输入参数值"
                        className={`oa-input font-mono ${invalidField === 'value' ? 'oa-input-error' : ''}`}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              <div>
                <label htmlFor="config-remark" className="mb-1.5 block font-medium text-slate-600">备注</label>
                <textarea
                  rows={3}
                  id="config-remark"
                  value={formRemark}
                  onChange={(e) => setFormRemark(e.target.value)}
                  placeholder="用途或生效说明"
                  className="oa-input resize-none"
                />
              </div>
            </div>
          </DrawerSection>
        </form>
      </Drawer>
    </PageShell>
  );
};
