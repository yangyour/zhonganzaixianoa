import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Popconfirm } from 'antd';
import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  Building2,
  Calendar,
  Check,
  Eye,
  FileSignature,
  FlaskConical,
  FormInput,
  Hash,
  Headphones,
  ListChecks,
  Loader2,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Table2,
  ToggleRight,
  Trash2,
  Type,
  Wrench,
  X,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { SurfaceCard } from '@/components/ui/StripeKit';
import { IS_DMP } from '@/config/productLine';
import {
  DEFAULT_CUSTOM_FIELD_SCHEMA,
  getRuleSet,
  saveRuleSet,
  type CustomFieldControlType,
  type CustomFieldDefinition,
  type CustomFieldEntityKey,
  type CustomFieldSchemaRuleSet,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

const ALL_ENTITIES: Array<{
  key: CustomFieldEntityKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  dmpOnly?: boolean;
}> = [
  { key: 'customer', label: '客户档案', icon: Building2 },
  { key: 'channel', label: '渠道档案', icon: Network, dmpOnly: true },
  { key: 'project', label: '销售项目', icon: Briefcase },
  { key: 'contract', label: '销售合同', icon: FileSignature },
  { key: 'loan', label: '项目借测', icon: FlaskConical, dmpOnly: true },
  { key: 'renewal', label: '续费商机', icon: RefreshCw },
  { key: 'delivery', label: '项目交付', icon: Wrench },
  { key: 'ticket', label: '售后工单', icon: Headphones },
];

const CONTROL_TYPES: Array<{
  value: CustomFieldControlType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'text', label: '单行文本', icon: Type },
  { value: 'textarea', label: '多行文本', icon: FormInput },
  { value: 'number', label: '数字', icon: Hash },
  { value: 'select', label: '下拉选择', icon: ListChecks },
  { value: 'date', label: '日期', icon: Calendar },
  { value: 'switch', label: '开关', icon: ToggleRight },
];

export const CustomFieldsRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();
  const visibleEntities = useMemo(() => ALL_ENTITIES.filter((e) => !e.dmpOnly || IS_DMP), []);
  const [activeEntity, setActiveEntity] = useState<CustomFieldEntityKey>('project');
  const [schema, setSchema] = useState<CustomFieldSchemaRuleSet>(DEFAULT_CUSTOM_FIELD_SCHEMA);
  const [savedSnap, setSavedSnap] = useState<CustomFieldSchemaRuleSet>(DEFAULT_CUSTOM_FIELD_SCHEMA);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>({});
  const [previewValues, setPreviewValues] = useState<Record<string, string | number | boolean>>({});

  const [loadFailed, setLoadFailed] = useState(false);
  const loadSchema = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getRuleSet<CustomFieldSchemaRuleSet>(
        'custom_fields',
        DEFAULT_CUSTOM_FIELD_SCHEMA
      );
      const merged: CustomFieldSchemaRuleSet = {
        entities: {
          ...DEFAULT_CUSTOM_FIELD_SCHEMA.entities,
          ...(data?.entities || {}),
        },
      };
      setSchema(merged);
      setSavedSnap(merged);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载字段配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSchema();
  }, [loadSchema]);

  const fields = useMemo(() => schema.entities[activeEntity] || [], [schema, activeEntity]);
  const isDirty = useMemo(
    () => JSON.stringify(schema) !== JSON.stringify(savedSnap),
    [schema, savedSnap]
  );

  React.useEffect(() => {
    onDraftState?.(isDirty, saving);
  }, [onDraftState, isDirty, saving]);

  const setEntityFields = (updater: (prev: CustomFieldDefinition[]) => CustomFieldDefinition[]) => {
    setSchema((prev) => ({
      entities: {
        ...prev.entities,
        [activeEntity]: updater(prev.entities[activeEntity] || []).map((f, idx) => ({
          ...f,
          sortOrder: idx + 1,
        })),
      },
    }));
  };

  const handleAddField = () => {
    const seq = fields.length + 1;
    setEntityFields((prev) => [
      ...prev,
      {
        id: `cf-${activeEntity}-${Date.now()}`,
        key: `${activeEntity}_ext_${seq}`,
        label: `自定义字段 ${seq}`,
        type: 'text',
        required: false,
        showInTable: false,
        enabled: true,
        placeholder: '请输入内容',
        options: ['选项一', '选项二'],
        sortOrder: seq,
      },
    ]);
  };

  const handleMoveField = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= fields.length) return;
    setEntityFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleAddOptionChip = (fieldId: string, idx: number) => {
    const raw = (optionDrafts[fieldId] || '').trim();
    if (!raw) return;
    setEntityFields((prev) =>
      prev.map((f, i) => {
        if (i !== idx) return f;
        const curr = f.options || [];
        return curr.includes(raw) ? f : { ...f, options: [...curr, raw] };
      })
    );
    setOptionDrafts((prev) => ({ ...prev, [fieldId]: '' }));
  };

  const handleSave = async () => {
    if (saving) return;
    for (const ent of visibleEntities) {
      const list = schema.entities[ent.key] || [];
      const keys = new Set<string>();
      for (const f of list) {
        if (!f.label.trim() || !f.key.trim()) {
          pushToast(`请补全「${ent.label}」的字段名称与编码`, 'warning');
          setActiveEntity(ent.key);
          return;
        }
        const k = f.key.trim();
        if (keys.has(k)) {
          pushToast(`「${ent.label}」存在重复字段编码 ${k}`, 'warning');
          setActiveEntity(ent.key);
          return;
        }
        keys.add(k);
      }
    }
    setSaving(true);
    try {
      const saved = await saveRuleSet<CustomFieldSchemaRuleSet>('custom_fields', schema);
      setSchema(saved);
      setSavedSnap(saved);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
      pushToast('业务表单自定义字段已保存并生效', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存字段配置失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeEntityLabel =
    visibleEntities.find((e) => e.key === activeEntity)?.label || '业务表单';
  const enabledFields = fields.filter((f) => f.enabled);

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        自定义字段加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadSchema()}>重新加载</button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 px-3 pb-6 pt-3 sm:px-4 lg:grid-cols-12 lg:px-6" aria-busy="true">
        <span className="oa-skeleton h-80 rounded-xl lg:col-span-3" />
        <span className="oa-skeleton h-80 rounded-xl lg:col-span-9" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 px-3 pb-6 pt-3 sm:px-4 lg:grid-cols-12 lg:px-6">
      {/* 左侧：业务对象列表 */}
      <div className="lg:col-span-3">
        <SurfaceCard title="业务单据与档案" icon={<FormInput className="h-3.5 w-3.5" />} noPadding>
          <div className="divide-y divide-[#EDF2F7] py-1">
            {visibleEntities.map((ent) => {
              const Icon = ent.icon;
              const list = schema.entities[ent.key] || [];
              const activeCount = list.filter((f) => f.enabled).length;
              const isActive = activeEntity === ent.key;
              return (
                <button
                  key={ent.key}
                  type="button"
                  onClick={() => {
                    setActiveEntity(ent.key);
                    setPreviewValues({});
                  }}
                  className={`relative flex w-full items-center justify-between px-4 py-3 text-left text-xs transition ${
                    isActive
                      ? 'bg-[#EEF3FF]/65 font-semibold text-[#1D46B8]'
                      : 'font-medium text-slate-700 hover:bg-[#FAFBFD]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="custom-fields-entity-indicator"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-[#2356D8]"
                    />
                  )}
                  <span className="inline-flex items-center gap-2.5">
                    <Icon
                      className={`h-3.5 w-3.5 ${isActive ? 'text-[#2356D8]' : 'text-slate-400'}`}
                    />
                    <span>{ent.label}</span>
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums ${
                      isActive
                        ? 'border border-[#BFD5FE] bg-white text-[#1D46B8]'
                        : 'bg-[#F3F6FA] text-slate-500'
                    }`}
                  >
                    {activeCount}/{list.length}
                  </span>
                </button>
              );
            })}
          </div>
        </SurfaceCard>
      </div>

      {/* 右侧：字段编排 + 交互式实时预览 */}
      <div className="space-y-4 lg:col-span-9">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeEntity}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            <SurfaceCard
              title={`${activeEntityLabel} · 自定义扩展字段`}
              tone="brand"
              badge={isDirty ? '未保存' : `${enabledFields.length} 项启用`}
              badgeTone={isDirty ? 'amber' : 'brand'}
              extra={
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={showPreview} onClick={() => setShowPreview((v) => !v)}
                    className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#2356D8]" />
                    {showPreview ? '收起预览' : '实时预览'}
                  </button>
                  <button
                    type="button"
                    onClick={handleAddField}
                    className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新增字段
                  </button>
                  <button
                    type="button"
                    disabled={!isDirty || saving}
                    onClick={() => setSchema(savedSnap)}
                    className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    还原
                  </button>
                  <button
                    type="button"
                    disabled={saving || (!isDirty && !savedFlash)}
                    onClick={() => void handleSave()}
                    className={`h-8 px-3.5 text-xs active:scale-[0.98] ${
                      savedFlash
                        ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                        : 'oa-btn-brand disabled:opacity-50'
                    }`}
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : savedFlash ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>{savedFlash ? '已保存' : '保存字段配置'}</span>
                  </button>
                </div>
              }
            >
              {fields.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  <div>暂未添加扩展字段</div>
                  <button
                    type="button"
                    onClick={handleAddField}
                    className="oa-btn-ghost mt-3 h-8 px-3 text-xs text-[#2356D8]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加第一个字段
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#EDF2F7] text-xs">
                  {fields.map((field, idx) => {
                    const typeMeta =
                      CONTROL_TYPES.find((t) => t.value === field.type) || CONTROL_TYPES[0];
                    const TypeIcon = typeMeta.icon;
                    return (
                      <div
                        key={field.id}
                        className={`space-y-3 py-4 first:pt-0.5 last:pb-0.5 ${
                          field.enabled ? '' : 'opacity-55'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#F3F6FA] font-mono text-[10.5px] font-bold tabular-nums text-slate-500">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <SpringSwitch
                              checked={field.enabled}
                              onChange={(enabled) =>
                                setEntityFields((prev) =>
                                  prev.map((f, i) => (i === idx ? { ...f, enabled } : f))
                                )
                              }
                              ariaLabel={`启用字段 ${field.label}`}
                            />
                            <input
                              type="text"
                              value={field.label}
                              onChange={(e) =>
                                setEntityFields((prev) =>
                                  prev.map((f, i) => (i === idx ? { ...f, label: e.target.value } : f))
                                )
                              }
                              placeholder="字段名称 *"
                              className="oa-input h-8 w-40 py-0 text-xs font-semibold"
                            />
                            <input
                              type="text"
                              value={field.key}
                              onChange={(e) =>
                                setEntityFields((prev) =>
                                  prev.map((f, i) => (i === idx ? { ...f, key: e.target.value } : f))
                                )
                              }
                              placeholder="字段编码 *"
                              className="oa-input h-8 w-36 py-0 font-mono text-[11.5px]"
                            />
                            <div className="relative inline-flex items-center">
                              <TypeIcon className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#2356D8]" />
                              <select
                                value={field.type}
                                onChange={(e) =>
                                  setEntityFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx
                                        ? { ...f, type: e.target.value as CustomFieldControlType }
                                        : f
                                    )
                                  )
                                }
                                className="oa-input h-8 w-32 py-0 pl-8 text-xs font-medium"
                              >
                                {CONTROL_TYPES.map((ct) => (
                                  <option key={ct.value} value={ct.value}>
                                    {ct.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEntityFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx ? { ...f, required: !f.required } : f
                                  )
                                )
                              }
                              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition active:scale-[0.98] ${
                                field.required
                                  ? 'border-rose-200 bg-rose-50 text-[#BE123C]'
                                  : 'border-[#DCE4F0] bg-white text-slate-500 hover:border-[#B6C8E2]'
                              }`}
                            >
                              <span>{field.required ? '必填' : '选填'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEntityFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx ? { ...f, showInTable: !f.showInTable } : f
                                  )
                                )
                              }
                              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition active:scale-[0.98] ${
                                field.showInTable
                                  ? 'border-[#BFD5FE] bg-[#EEF3FF] text-[#1D46B8]'
                                  : 'border-[#DCE4F0] bg-white text-slate-500 hover:border-[#B6C8E2]'
                              }`}
                            >
                              <Table2 className="h-3 w-3" />
                              <span>列表显示</span>
                            </button>

                            <div className="ml-1 inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveField(idx, -1)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                title="上移"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === fields.length - 1}
                                onClick={() => handleMoveField(idx, 1)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                                title="下移"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <Popconfirm
                                title={`删除字段「${field.label}」？`}
                                okText="删除"
                                cancelText="取消"
                                okButtonProps={{ danger: true }}
                                onConfirm={() =>
                                  setEntityFields((prev) => prev.filter((_, i) => i !== idx))
                                }
                              >
                                <button
                                  type="button"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                                  title="删除字段"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </Popconfirm>
                            </div>
                          </div>
                        </div>

                        {/* 字段细节配置 */}
                        {field.type === 'select' ? (
                          <div className="flex flex-wrap items-center gap-1.5 pl-8">
                            <span className="mr-1 text-[11px] font-medium text-slate-500">选项</span>
                            {(field.options || []).map((opt) => (
                              <span
                                key={opt}
                                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#DCE4F0] bg-[#FAFBFD] px-2.5 text-xs font-medium text-slate-700"
                              >
                                <span>{opt}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEntityFields((prev) =>
                                      prev.map((f, i) =>
                                        i === idx
                                          ? { ...f, options: (f.options || []).filter((x) => x !== opt) }
                                          : f
                                      )
                                    )
                                  }
                                  className="text-slate-400 transition hover:text-rose-600"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="text"
                                value={optionDrafts[field.id] || ''}
                                aria-label={`为${field.label}添加选项`} onChange={(e) =>
                                  setOptionDrafts((prev) => ({ ...prev, [field.id]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddOptionChip(field.id, idx);
                                  }
                                }}
                                placeholder="新增选项"
                                className="h-7 w-24 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-2.5 text-xs text-slate-800 outline-none transition focus:w-32 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                              />
                              <button
                                type="button"
                                disabled={!(optionDrafts[field.id] || '').trim()}
                                onClick={() => handleAddOptionChip(field.id, idx)}
                                className="oa-btn-ghost h-7 px-2 text-xs disabled:opacity-40"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ) : field.type !== 'switch' ? (
                          <div className="grid grid-cols-1 gap-3 pl-8 sm:grid-cols-2">
                            <label className="space-y-1">
                              <span className="block text-[11px] font-medium text-slate-500">输入提示</span>
                              <input
                                type="text"
                                value={field.placeholder || ''}
                                onChange={(e) =>
                                  setEntityFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx ? { ...f, placeholder: e.target.value } : f
                                    )
                                  )
                                }
                                placeholder="输入占位提示文案"
                                className="oa-input h-8 py-0 text-xs"
                              />
                            </label>
                            {field.type === 'number' && (
                              <label className="space-y-1">
                                <span className="block text-[11px] font-medium text-slate-500">计量单位</span>
                                <input
                                  type="text"
                                  value={field.unit || ''}
                                  onChange={(e) =>
                                    setEntityFields((prev) =>
                                      prev.map((f, i) =>
                                        i === idx ? { ...f, unit: e.target.value } : f
                                      )
                                    )
                                  }
                                  placeholder="如 台 / 万元 / %"
                                  className="oa-input h-8 max-w-[160px] py-0 text-xs"
                                />
                              </label>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfaceCard>

            {showPreview && enabledFields.length > 0 && (
              <SurfaceCard
                title={`${activeEntityLabel} · 表单录入实时预览`}
                icon={<Eye className="h-3.5 w-3.5" />}
                tone="emerald"
                badge="可交互试填"
                badgeTone="emerald"
                extra={
                  Object.keys(previewValues).length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPreviewValues({})}
                      className="oa-btn-ghost h-7 px-2 text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      重置试填
                    </button>
                  ) : undefined
                }
              >
                <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                  {enabledFields.map((field) => {
                    const val = previewValues[field.key];
                    return (
                      <div
                        key={field.id}
                        className={field.type === 'textarea' ? 'sm:col-span-2' : undefined}
                      >
                        <label className="mb-1.5 block font-medium text-slate-700">
                          {field.label}
                          {field.required && <span className="ml-0.5 text-[#DC2626]">*</span>}
                        </label>
                        {field.type === 'textarea' && (
                          <textarea
                            rows={2}
                            value={String(val ?? '')}
                            onChange={(e) =>
                              setPreviewValues((p) => ({ ...p, [field.key]: e.target.value }))
                            }
                            placeholder={field.placeholder || `请输入${field.label}`}
                            className="oa-input px-3 py-2 text-xs leading-relaxed"
                          />
                        )}
                        {field.type === 'text' && (
                          <input
                            type="text"
                            value={String(val ?? '')}
                            onChange={(e) =>
                              setPreviewValues((p) => ({ ...p, [field.key]: e.target.value }))
                            }
                            placeholder={field.placeholder || `请输入${field.label}`}
                            className="oa-input h-9 py-0 text-xs"
                          />
                        )}
                        {field.type === 'number' && (
                          <div className="relative">
                            <input
                              type="number"
                              value={val === undefined || val === '' ? '' : Number(val)}
                              onChange={(e) =>
                                setPreviewValues((p) => ({
                                  ...p,
                                  [field.key]: e.target.value === '' ? '' : Number(e.target.value),
                                }))
                              }
                              placeholder={field.placeholder || '请输入数值'}
                              className="oa-input h-9 py-0 pr-12 text-xs font-semibold tabular-nums"
                            />
                            {field.unit && (
                              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                                {field.unit}
                              </span>
                            )}
                          </div>
                        )}
                        {field.type === 'select' && (
                          <select
                            value={String(val ?? '')}
                            onChange={(e) =>
                              setPreviewValues((p) => ({ ...p, [field.key]: e.target.value }))
                            }
                            className="oa-input h-9 py-0 text-xs"
                          >
                            <option value="">请选择{field.label}</option>
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}
                        {field.type === 'date' && (
                          <input
                            type="date"
                            value={String(val ?? '')}
                            onChange={(e) =>
                              setPreviewValues((p) => ({ ...p, [field.key]: e.target.value }))
                            }
                            className="oa-input h-9 py-0 text-xs tabular-nums"
                          />
                        )}
                        {field.type === 'switch' && (
                          <div className="flex h-9 items-center justify-between border-b border-[#EDF2F7] pb-1">
                            <span className="text-xs text-slate-600">
                              {Boolean(val) ? '已开启' : '未开启'}
                            </span>
                            <SpringSwitch
                              checked={Boolean(val)}
                              onChange={(checked) =>
                                setPreviewValues((p) => ({ ...p, [field.key]: checked }))
                              }
                              ariaLabel={field.label}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </SurfaceCard>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
