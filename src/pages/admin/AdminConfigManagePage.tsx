import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  Lock,
  Plus,
  RefreshCw,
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
import { Drawer, DrawerSection } from '@/components/common/Drawer';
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
import { useOAStore } from '@/store/OAStoreContext';

const PREFERRED_CONFIG_GROUPS = ['业务红线', '安全策略', '合同与流程', 'AI 与集成'] as const;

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
  const { pushToast, setWatermarkEnabled } = useOAStore();

  const [configs, setConfigs] = useState<SysConfigItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');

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

  const loadConfigs = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listAdminConfigs();
      setConfigs(items);
      const watermarkConfig = items.find((item) => item.configKey === 'security.watermark.enabled');
      if (watermarkConfig) {
        setWatermarkEnabled(watermarkConfig.configValue.trim().toLowerCase() === 'true');
      }
    } catch (err) {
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
      setDrawerOpen(true);
    },
    [groupFilter]
  );

  const handleChangeValueType = (nextType: SysConfigValueType) => {
    if (editingConfig?.isBuiltin) return;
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
      try {
        await deleteAdminConfig(item.id);
        pushToast(`已删除参数「${item.configName}」`, 'success');
        await loadConfigs();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '删除参数失败', 'error');
      }
    },
    [loadConfigs, pushToast]
  );

  const handleSaveConfig = async () => {
    if (!formName.trim()) {
      pushToast('请输入参数名称', 'warning');
      return;
    }
    if (!formKey.trim()) {
      pushToast('请输入参数键名', 'warning');
      return;
    }
    if (!formGroup.trim()) {
      pushToast('请填写参数分组', 'warning');
      return;
    }
    if (formValueType === 'number') {
      if (formValue.trim() === '' || Number.isNaN(Number(formValue.trim()))) {
        pushToast('数值类型参数请填写有效数字', 'warning');
        return;
      }
    }
    if (formValueType === 'json') {
      if (!tryFormatJson(formValue).valid) {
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
        width: 156,
        sorter: (a, b) => a.configName.localeCompare(b.configName, 'zh-CN'),
        render: (val: string, record) => (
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
        ),
      },
      {
        title: '参数键名',
        dataIndex: 'configKey',
        key: 'configKey',
        width: 228,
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
        width: 172,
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
        title: '类型',
        dataIndex: 'valueType',
        key: 'valueType',
        width: 62,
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
        width: 112,
        fixed: 'right',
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
    [handleDeleteConfig, openDrawer, pushToast]
  );

  const hasFilter = groupFilter !== 'ALL' || keyword.trim().length > 0;

  return (
    <PageShell>
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5 xl:flex-nowrap">
        <FilterPillGroup
          layoutId="admin-config-group"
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

        <div className="flex shrink-0 items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜参数名称或键名"
            widthClass="w-52"
          />

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadConfigs()}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
            title="刷新参数配置"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>

          <button
            type="button"
            onClick={() => openDrawer(null)}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建参数</span>
          </button>
        </div>
      </FilterToolbar>

      <DataTableCard className="[&_.ant-table-thead_th::before]:!hidden [&_.ant-table-cell-fix-right]:!bg-white [&_.ant-table-thead_.ant-table-cell-fix-right]:!bg-[#F8FAFC] [&_.ant-table-row:hover>td.ant-table-cell-fix-right]:!bg-[#F8FAFC]">
        <Table<SysConfigItem>
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={filteredConfigs}
          scroll={{ x: 1154 }}
          pagination={{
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
                      <div className="text-xs text-slate-500">暂无匹配参数</div>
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
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-slate-400">
              {editingConfig?.updatedAt ? `最近更新 ${formatConfigTime(editingConfig.updatedAt)}` : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveConfig()}
                className="oa-btn-brand text-xs"
              >
                {saving ? '保存中...' : editingConfig ? '保存修改' : '创建参数'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <DrawerSection title="参数定义" icon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">参数名称 *</label>
                <input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="如：销售报价毛利红线阈值"
                  className="oa-input"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-slate-600">参数键名 *</label>
                  {editingConfig?.isBuiltin && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Lock className="h-3 w-3" />
                      内置键名已锁定
                    </span>
                  )}
                </div>
                <input
                  value={formKey}
                  disabled={Boolean(editingConfig?.isBuiltin)}
                  onChange={(e) => setFormKey(e.target.value)}
                  placeholder="如：sales.margin.redline_pct"
                  className="oa-input font-mono disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">参数分组 *</label>
                <input
                  value={formGroup}
                  onChange={(e) => setFormGroup(e.target.value)}
                  placeholder="选择或输入分组名称"
                  className="oa-input"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {groupPresetChoices.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setFormGroup(g)}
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
                  <label className="font-medium text-slate-600">参数值 *</label>
                  {formValueType === 'json' && jsonCheck && (
                    <div className="flex items-center gap-2">
                      <span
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
                      checked={formValue === 'true'}
                      onChange={(checked) => setFormValue(checked ? 'true' : 'false')}
                    />
                  </div>
                ) : formValueType === 'number' ? (
                  <InputNumber
                    className="w-full font-mono tabular-nums"
                    value={formValue === '' ? null : Number(formValue)}
                    onChange={(v) => setFormValue(v === null || v === undefined ? '' : String(v))}
                    placeholder="请输入数值"
                  />
                ) : formValueType === 'json' ? (
                  <textarea
                    rows={5}
                    value={formValue}
                    onChange={(e) => setFormValue(e.target.value)}
                    placeholder='{"key": "value"}'
                    className="oa-input font-mono text-[12px]"
                  />
                ) : (
                  <input
                    value={formValue}
                    onChange={(e) => setFormValue(e.target.value)}
                    placeholder="请输入参数值"
                    className="oa-input font-mono"
                  />
                )}
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">备注</label>
                <textarea
                  rows={3}
                  value={formRemark}
                  onChange={(e) => setFormRemark(e.target.value)}
                  placeholder="用途或生效说明"
                  className="oa-input resize-none"
                />
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </PageShell>
  );
};
