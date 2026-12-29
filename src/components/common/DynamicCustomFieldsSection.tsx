import React, { useEffect, useState } from 'react';
import { API_MODE } from '@/services/http';
import { SlidersHorizontal } from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import {
  getCustomFieldsForEntitySync,
  getPublicRuleSet,
  type CustomFieldSchemaRuleSet,
  type CustomFieldDefinition,
  type CustomFieldEntityKey,
} from '@/services/api/businessRules.api';

interface DynamicCustomFieldsSectionProps {
  entity: CustomFieldEntityKey;
  values: Record<string, string | number | boolean>;
  onChange: (next: Record<string, string | number | boolean>) => void;
  title?: string;
}

export const DynamicCustomFieldsSection: React.FC<DynamicCustomFieldsSectionProps> = ({
  entity,
  values,
  onChange,
  title = '扩展信息',
}) => {
  const [fields, setFields] = useState<CustomFieldDefinition[]>(() =>
    API_MODE === 'remote' ? [] : getCustomFieldsForEntitySync(entity)
  );

  useEffect(() => {
    let version = 0;
    const sync = () => {
      if (API_MODE !== 'remote') {
        setFields(getCustomFieldsForEntitySync(entity));
        return;
      }
      const request = ++version;
      void getPublicRuleSet<CustomFieldSchemaRuleSet>('custom_fields', { forceRefresh: true }).then((rule) => {
        if (request !== version) return;
        setFields((rule.entities[entity] || []).filter((f) => f.enabled).sort((a, b) => a.sortOrder - b.sortOrder));
      });
    };
    sync();
    window.addEventListener('zhonganoa:rules-updated', sync);
    return () => {
      version++;
      window.removeEventListener('zhonganoa:rules-updated', sync);
    };
  }, [entity]);

  if (fields.length === 0) return null;

  const setFieldVal = (key: string, val: string | number | boolean) => {
    onChange({ ...values, [key]: val });
  };

  return (
    <div className="mt-4 space-y-3 border-t border-[#EDF2F7] pt-4 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-slate-700">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#2356D8]" />
          <span>{title}</span>
        </div>
        <span className="font-mono text-[10.5px] tabular-nums text-slate-400">
          {fields.length} 项
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {fields.map((field) => {
          const rawVal = values[field.key];
          return (
            <div
              key={field.id}
              className={field.type === 'textarea' ? 'sm:col-span-2' : undefined}
            >
              <label className="mb-1.5 block font-medium text-slate-600">
                {field.label}
                {field.required && <span className="ml-0.5 text-[#DC2626]">*</span>}
              </label>
              {field.type === 'text' && (
                <input
                  type="text"
                  value={String(rawVal ?? '')}
                  onChange={(e) => setFieldVal(field.key, e.target.value)}
                  placeholder={field.placeholder || `请输入${field.label}`}
                  className="oa-input h-9 py-0 text-xs"
                />
              )}
              {field.type === 'textarea' && (
                <textarea
                  rows={2}
                  value={String(rawVal ?? '')}
                  onChange={(e) => setFieldVal(field.key, e.target.value)}
                  placeholder={field.placeholder || `请输入${field.label}`}
                  className="oa-input px-3 py-2 text-xs leading-relaxed"
                />
              )}
              {field.type === 'number' && (
                <div className="relative">
                  <input
                    type="number"
                    value={rawVal === undefined || rawVal === '' ? '' : Number(rawVal)}
                    onChange={(e) =>
                      setFieldVal(field.key, e.target.value === '' ? '' : Number(e.target.value))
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
                  value={String(rawVal ?? '')}
                  onChange={(e) => setFieldVal(field.key, e.target.value)}
                  className="oa-input h-9 py-0 text-xs"
                >
                  <option value="">请选择</option>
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
                  value={String(rawVal ?? '')}
                  onChange={(e) => setFieldVal(field.key, e.target.value)}
                  className="oa-input h-9 py-0 text-xs tabular-nums"
                />
              )}
              {field.type === 'switch' && (
                <div className="flex h-9 items-center justify-between border-b border-[#EDF2F7] pb-1">
                  <span className="text-xs font-medium text-slate-700">
                    {Boolean(rawVal) ? '是' : '否'}
                  </span>
                  <SpringSwitch
                    checked={Boolean(rawVal)}
                    onChange={(checked) => setFieldVal(field.key, checked)}
                    ariaLabel={field.label}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
