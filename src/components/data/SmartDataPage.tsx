import { QRCode } from 'antd';
import React, { useEffect, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Columns3,
  Download,
  Edit3,
  FileText,
  Filter,
  Loader2,
  MoreHorizontal,
  Plus,
  Printer,
  QrCode,
  Star,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { ModuleSchema } from '@/mock/schemas';
import type { GenericRow } from '@/types/oa';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DuoExportDocIcon,
  DuoImportCloudIcon,
  DuoPlusStarIcon,
  DuoPrinterIcon,
  DuoSlidersIcon,
} from '@/components/common/ArtisanIcons';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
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
  AmountCell,
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getTodayStr } from '@/utils/date';
import { exportSafeCsv } from '@/utils/exportCsv';

const CODE_COL_PATTERN = /^(code|docno|orderno|contractno|serialno|assetcode)$/i;
const PERSON_COL_PATTERN = /(owner|executor|creator|applicant|handler|leader|manager|reviewer)$/i;
const CARD_PERSON_PATTERN = /(owner|executor|creator|applicant|handler|leader|manager|reviewer|lecturer|verifier|buyer|pm|assistant)$/i;
const CARD_TITLE_PATTERN = /^(name|topic|title|customer|counterparty|supplier|project|target|company|brief|product)$/i;
const CARD_NOTE_PATTERN = /^(remark|summary|desc|description|nextplan|reason|reqdesc|newaddr)$/i;
const WIDE_SCHEMA_THRESHOLD = 9;
const DEFAULT_VISIBLE_COL_COUNT = 8;

type SchemaColumn = ModuleSchema['columns'][number];

interface MobileCardSchemaMap {
  titleCol: SchemaColumn;
  codeCol?: SchemaColumn;
  primaryBadgeCol?: SchemaColumn;
  secondaryBadgeCol?: SchemaColumn;
  personCol?: SchemaColumn;
  dateCol?: SchemaColumn;
  metricCols: SchemaColumn[];
  noteCol?: SchemaColumn;
}

function classifyMobileCardColumns(schema: ModuleSchema): MobileCardSchemaMap {
  const cols = schema.columns;
  const used = new Set<string>();

  const titleCol =
    cols.find((c) => CARD_TITLE_PATTERN.test(c.key) && c.type !== 'badge' && c.type !== 'currency') ||
    cols.find((c) => !CODE_COL_PATTERN.test(c.key) && c.type !== 'badge' && c.type !== 'date' && c.type !== 'currency') ||
    cols[0];
  if (titleCol) used.add(titleCol.key);

  const primaryBadgeCol =
    (schema.statusKey ? cols.find((c) => c.key === schema.statusKey && !used.has(c.key)) : undefined) ||
    cols.find((c) => c.type === 'badge' && !used.has(c.key));
  if (primaryBadgeCol) used.add(primaryBadgeCol.key);

  const codeCol = cols.find((c) => CODE_COL_PATTERN.test(c.key) && !used.has(c.key));
  if (codeCol) used.add(codeCol.key);

  const secondaryBadgeCol = cols.find((c) => c.type === 'badge' && !used.has(c.key));
  if (secondaryBadgeCol) used.add(secondaryBadgeCol.key);

  const personCol = cols.find((c) => CARD_PERSON_PATTERN.test(c.key) && !used.has(c.key));
  if (personCol) used.add(personCol.key);

  const dateCol = cols.find((c) => c.type === 'date' && !used.has(c.key));
  if (dateCol) used.add(dateCol.key);

  const noteCol = cols.find((c) => CARD_NOTE_PATTERN.test(c.key) && !used.has(c.key));
  if (noteCol) used.add(noteCol.key);

  const remaining = cols.filter((c) => !used.has(c.key));
  const prioritized = [
    ...remaining.filter((c) => c.type === 'currency' || c.type === 'progress' || c.type === 'stars'),
    ...remaining.filter((c) => c.type !== 'currency' && c.type !== 'progress' && c.type !== 'stars'),
  ];
  const metricCols = prioritized.slice(0, 3);

  return {
    titleCol,
    codeCol,
    primaryBadgeCol,
    secondaryBadgeCol,
    personCol,
    dateCol,
    metricCols,
    noteCol,
  };
}

function computeResponsiveColClasses(
  visibleCols: SchemaColumn[],
  cardMap: MobileCardSchemaMap,
  statusKey?: string
): Record<string, string> {
  const result: Record<string, string> = {};
  if (visibleCols.length <= 4) {
    visibleCols.forEach((c) => {
      result[c.key] = '';
    });
    return result;
  }

  // 为每列打分，确保平板竖屏(768px)展示最核心的 4 列（主体 + 金额/核心指标 + 状态/品牌 + 编号/日期），
  // 平板横屏(1024px)展开至 6 列，桌面端(>=1280px)全列展开，杜绝核心金额/状态被挤出或半字裁切。
  const scored = visibleCols.map((col, idx) => {
    let score = 10 - idx * 0.2;
    if (cardMap.titleCol && col.key === cardMap.titleCol.key) score += 100;
    if (col.type === 'currency') score += 88;
    if (statusKey && col.key === statusKey) score += 86;
    if (cardMap.primaryBadgeCol && col.key === cardMap.primaryBadgeCol.key) score += 82;
    if (col.type === 'progress') score += 74;
    if (CODE_COL_PATTERN.test(col.key)) score += 62;
    if (col.type === 'badge') score += 40;
    if (CARD_NOTE_PATTERN.test(col.key) || /^(spec|account|accountname|assistant)$/i.test(col.key)) {
      score -= 35;
    }
    return { key: col.key, score };
  });

  const sortedByPriority = [...scored].sort((a, b) => b.score - a.score);
  const mdVisible = new Set(sortedByPriority.slice(0, 4).map((x) => x.key));
  const lgVisible = new Set(sortedByPriority.slice(0, 6).map((x) => x.key));

  visibleCols.forEach((col) => {
    if (mdVisible.has(col.key)) {
      result[col.key] = '';
    } else if (lgVisible.has(col.key)) {
      result[col.key] = 'hidden lg:table-cell';
    } else {
      result[col.key] = 'hidden xl:table-cell';
    }
  });

  return result;
}

function buildDefaultHiddenCols(schema: ModuleSchema): Record<string, boolean> {
  if (schema.columns.length <= WIDE_SCHEMA_THRESHOLD) return {};
  const map: Record<string, boolean> = {};
  schema.columns.forEach((col, idx) => {
    if (idx >= DEFAULT_VISIBLE_COL_COUNT) map[col.key] = true;
  });
  return map;
}

function getPrefKey(code: string) {
  return `zhonganoa_table_pref_${code}`;
}

function loadTablePref(schema: ModuleSchema): { hiddenCols: Record<string, boolean>; density: TableDensity } {
  try {
    const raw = localStorage.getItem(getPrefKey(schema.code));
    if (raw) {
      const parsed = JSON.parse(raw) as { hiddenCols?: Record<string, boolean>; density?: TableDensity };
      return {
        hiddenCols: parsed.hiddenCols && schema.columns.some((column) => !parsed.hiddenCols?.[column.key])
          ? parsed.hiddenCols : buildDefaultHiddenCols(schema),
        density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      };
    }
  } catch {
    // ignore
  }
  return { hiddenCols: buildDefaultHiddenCols(schema), density: 'comfortable' };
}

interface SmartDataPageProps<T extends { id: string } = GenericRow> {
  schema: ModuleSchema;
  rows: readonly T[];
  loading?: boolean;
  loadError?: string | null;
  onRetry?: () => void | Promise<void>;
  onAdd?: (row: Record<string, unknown>) => void | boolean | Promise<void | boolean>;
  onUpdate?: (id: string, patch: Record<string, unknown>) => void | boolean | Promise<void | boolean>;
  onDelete?: (ids: string[]) => void | boolean | Promise<void | boolean>;
  readonlyEditKeys?: string[];
  customCreateAction?: () => void;
  extraToolbarActions?: React.ReactNode;
}

/**
 * 极简单行工具栏企业台账引擎：列偏好持久化、URL 筛选同步、防抖搜索、当前页全选防误删、安全导出。
 */
export const SmartDataPage = <T extends { id: string } = GenericRow>({
  schema,
  rows: rawRows,
  loading = false,
  loadError = null,
  onRetry,
  onAdd,
  onUpdate,
  onDelete,
  readonlyEditKeys,
  customCreateAction,
  extraToolbarActions,
}: SmartDataPageProps<T>) => {
  const rows = rawRows as unknown as GenericRow[];
  const [searchParams, setSearchParams] = useSearchParams();
  const { pushToast, hasPermission } = useOAStore();
  const initialPref = useMemo(() => loadTablePref(schema), [schema]);
  const [activeStatus, setActiveStatus] = useState(searchParams.get('status') || '全部');
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  const debouncedKeyword = useDebouncedValue(keyword, 180);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterVals, setFilterVals] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>(() => initialPref.hiddenCols);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const moreTrigger = React.useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>(() => initialPref.density);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailRowId, setDetailRowId] = useState<string | null>(null);
  const [editingDetail, setEditingDetail] = useState(false);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [editSubmitting, setEditSubmitting] = useState(false);

  const formId = useId();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const readonlyKeySet = useMemo(() => new Set(readonlyEditKeys || []), [readonlyEditKeys]);

  useEffect(() => {
    const pref = loadTablePref(schema);
    setActiveStatus(searchParams.get('status') || '全部');
    setFilterVals({});
    setSelectedIds([]);
    setHiddenCols(pref.hiddenCols);
    setDensity(pref.density);
    setSortState(null);
    setPage(1);
    setDetailRowId(null);
    setEditingDetail(false);
    setEditSubmitting(false);
    setDeleteOpen(false);
    setImportOpen(false);
    setImportText('');
    setQrOpen(false);
    setCreateOpen(false);
    setFormValues({});
    setCreateSubmitting(false);
    setKeyword(searchParams.get('q') || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema.code]);

  // 持久化当前业务表的列显隐与密度设置
  useEffect(() => {
    try {
      localStorage.setItem(getPrefKey(schema.code), JSON.stringify({ hiddenCols, density }));
    } catch {
      // ignore
    }
  }, [schema.code, hiddenCols, density]);

  // 同步筛选关键词与状态至 URL，刷新或复制链接不丢筛选态
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (debouncedKeyword.trim()) next.set('q', debouncedKeyword.trim());
    else next.delete('q');
    if (activeStatus !== '全部') next.set('status', activeStatus);
    else next.delete('status');
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [debouncedKeyword, activeStatus, searchParams, setSearchParams]);

  const detailRow = useMemo(
    () => rows.find((r) => r.id === detailRowId) || null,
    [rows, detailRowId]
  );

  const visibleCols = useMemo(
    () => schema.columns.filter((c) => !hiddenCols[c.key]),
    [schema.columns, hiddenCols]
  );

  const cardMap = useMemo(() => classifyMobileCardColumns(schema), [schema]);

  const responsiveColClasses = useMemo(
    () => computeResponsiveColClasses(visibleCols, cardMap, schema.statusKey),
    [visibleCols, cardMap, schema.statusKey]
  );

  const filteredRows = useMemo(() => {
    const base = rows.filter((row) => {
      if (schema.statusKey && activeStatus !== '全部') {
        if (String(row[schema.statusKey] || '') !== activeStatus) return false;
      }
      if (debouncedKeyword.trim()) {
        const kw = debouncedKeyword.trim().toLowerCase();
        const matchAny = schema.columns.some((col) =>
          String(row[col.key] ?? '')
            .toLowerCase()
            .includes(kw)
        );
        if (!matchAny) return false;
      }
      for (const [fk, fv] of Object.entries(filterVals)) {
        if (fv && !String(row[fk] ?? '').toLowerCase().includes(fv.toLowerCase())) {
          return false;
        }
      }
      return true;
    });

    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (typeof av === 'number' && typeof bv === 'number') {
        return dir === 'asc' ? av - bv : bv - av;
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [rows, schema.statusKey, schema.columns, activeStatus, debouncedKeyword, filterVals, sortState]);

  const selectedRows = useMemo(() => {
    const ids = new Set(selectedIds);
    return filteredRows.filter((row) => ids.has(row.id));
  }, [filteredRows, selectedIds]);

  useEffect(() => {
    if (selectedRows.length !== selectedIds.length) setSelectedIds(selectedRows.map((row) => row.id));
    if (!selectedRows.length) setDeleteOpen(false);
    const lastPage = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [filteredRows.length, page, pageSize, selectedIds.length, selectedRows]);

  const deleteSelected = async () => {
    if (!onDelete || deleting || !selectedRows.length || !hasPermission('data:batchDelete')) return;
    setDeleting(true);
    try {
      const result = await onDelete(selectedRows.map((row) => row.id));
      if (result !== false) {
        setDeleteOpen(false);
        setSelectedIds([]);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败，请稍后重试', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const toggleSort = (key: string) => {
    setSortState((prev) => cycleSort(prev, key));
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [activeStatus, debouncedKeyword, filterVals, pageSize]);

  useEffect(() => {
    if (!colMenuOpen && !moreOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColMenuOpen(false);
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [colMenuOpen, moreOpen]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, pageSize]);

  const isWideSchema = schema.columns.length > WIDE_SCHEMA_THRESHOLD;
  const allColsShown = visibleCols.length === schema.columns.length;
  const cellPy = rowPadY(density);

  // 表头全选默认仅作用于当前页，防止误勾选未翻页数据导致批量误删
  const toggleAll = () => {
    const pageIds = pagedRows.map((r) => r.id);
    const allCurrentSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allCurrentSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const exportCsv = (subset?: GenericRow[]) => {
    if (!hasPermission('data:export')) {
      pushToast('当前角色未授予表格导出权限', 'warning');
      return;
    }
    const source = subset ?? filteredRows;
    if (!source.length) {
      pushToast('没有可导出的记录', 'info');
      return;
    }
    exportSafeCsv(
      schema.title,
      visibleCols.map((c) => c.label),
      source.map((row) => visibleCols.map((c) => row[c.key] ?? ''))
    );
    pushToast(`已导出 ${source.length} 条记录`, 'success');
  };

  const openCreateDrawer = () => {
    const defaults: Record<string, string> = {};
    const today = getTodayStr();
    schema.formFields.forEach((f) => {
      if (f.type === 'date') {
        defaults[f.key] = today;
      }
    });
    setFormValues(defaults);
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!onAdd || createSubmitting) return;
    for (const f of schema.formFields) {
      if (f.required) {
        const val = formValues[f.key];
        if (val === undefined || val === null || String(val).trim() === '') {
          document.getElementById(`${formId}-${f.key}`)?.focus();
          pushToast(`请填写${f.label}`, 'warning');
          return;
        }
      }
    }
    const parsed: Record<string, unknown> = { ...formValues };
    schema.formFields.forEach((f) => {
      if (f.type === 'number') {
        const raw = parsed[f.key];
        if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
          parsed[f.key] = Number(raw);
        } else {
          delete parsed[f.key];
        }
      }
    });
    setCreateSubmitting(true);
    try {
      const result = await onAdd(parsed);
      if (result === false) return;
      setFormValues({});
      setCreateOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败，请稍后重试', 'error');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const editField = (col: SchemaColumn) => {
    const field = schema.formFields.find((item) => item.key === col.key);
    const value = editDraft[col.key] ?? '';
    const options = col.type === 'boolean' ? ['是', '否']
      : field?.options || schema.filters.find((filter) => filter.key === col.key)?.options
        || (col.key === schema.statusKey ? schema.statusTabs?.filter((item) => item !== '全部') : undefined);
    const props = {
      'aria-label': col.label,
      value,
      disabled: editSubmitting,
      className: 'oa-input text-sm sm:text-left',
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const next = event.target.value;
        setEditDraft((prev) => ({ ...prev, [col.key]: next }));
      },
    };
    if (options?.length) {
      return (
        <select {...props}>
          <option value="">请选择</option>
          {value && !options.includes(value) && <option value={value}>{value}</option>}
          {options.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      );
    }
    if (field?.type === 'textarea') return <textarea {...props} rows={3} className="oa-input min-h-24 resize-y text-sm" />;
    const numeric = field?.type === 'number' || ['currency', 'progress', 'stars'].includes(col.type ?? '');
    const date = col.type === 'date' && (!value || /^\d{4}-\d{2}-\d{2}$/.test(value));
    return <input {...props} type={date ? 'date' : numeric ? 'number' : 'text'} step={numeric ? 'any' : undefined} />;
  };

  const startDetailEdit = (row: GenericRow) => {
    const initial: Record<string, string> = {};
    schema.columns.forEach((col) => {
      initial[col.key] = col.type === 'boolean' && typeof row[col.key] === 'boolean'
        ? (row[col.key] ? '是' : '否')
        : row[col.key] === undefined || row[col.key] === null ? '' : String(row[col.key]);
    });
    setEditDraft(initial);
    setEditingDetail(true);
    requestAnimationFrame(() => document.getElementById(formId + '-detail')?.querySelector<HTMLElement>('.oa-input')?.focus());
  };

  const saveDetailEdit = async () => {
    if (!detailRow || !onUpdate || editSubmitting) return;
    const patch: Record<string, unknown> = {};
    schema.columns.forEach((col) => {
      if (readonlyKeySet.has(col.key)) return;
      const val = editDraft[col.key];
      if (col.type === 'currency' || col.type === 'progress' || col.type === 'stars') {
        const trimmed = String(val ?? '').trim();
        patch[col.key] = trimmed === '' ? 0 : Number(trimmed);
      } else if (col.type === 'boolean') {
        patch[col.key] = val === 'true' || val === '是';
      } else {
        patch[col.key] = val;
      }
    });
    const invalid = schema.columns.find(({ key }) => typeof patch[key] === 'number' && !Number.isFinite(patch[key]));
    if (invalid) {
      pushToast(`请检查${invalid.label}`, 'warning');
      return;
    }
    setEditSubmitting(true);
    try {
      const result = await onUpdate(detailRow.id, patch);
      if (result === false) return;
      setEditingDetail(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存修改失败，请稍后重试', 'error');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleBatchImport = async () => {
    if (importSubmitting) return;
    const lines = importText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length || !onAdd) {
      pushToast('请输入至少一行 CSV 数据', 'warning');
      return;
    }
    setImportSubmitting(true);
    let succeeded = 0;
    const failedLines: string[] = [];
    let firstErr = '';
    try {
      for (const line of lines) {
        const parts = line.split(/[,\t]/).map((s) => s.trim());
        if (parts.length > schema.columns.length || parts.some((part, i) => {
          const kind = schema.columns[i]?.type;
          return (kind === 'currency' || kind === 'progress') && !Number.isFinite(Number(part));
        })) {
          failedLines.push(line);
          firstErr ||= '请检查列数与数字格式';
          continue;
        }
        const obj: Record<string, unknown> = {};
        schema.columns.slice(0, parts.length).forEach((col, i) => {
          obj[col.key] = col.type === 'currency' || col.type === 'progress' ? Number(parts[i]) || 0 : parts[i];
        });
        try {
          const res = await onAdd(obj);
          if (res === false) {
            failedLines.push(line);
          } else {
            succeeded += 1;
          }
        } catch (err) {
          failedLines.push(line);
          if (!firstErr) {
            firstErr = err instanceof Error ? err.message : '导入失败';
          }
        }
      }
      if (failedLines.length === 0) {
        setImportText('');
        setImportOpen(false);
        pushToast(`已导入 ${succeeded} 条`, 'success');
      } else {
        setImportText(failedLines.join('\n'));
        pushToast(
          `成功导入 ${succeeded} 条，失败 ${failedLines.length} 条${firstErr ? `（${firstErr}）` : ''}`,
          'error'
        );
      }
    } finally {
      setImportSubmitting(false);
    }
  };

  const renderCell = (
    col: ModuleSchema['columns'][number],
    value: unknown,
    options?: { inTable?: boolean; isFirstCol?: boolean; isLastCol?: boolean }
  ) => {
    if (value === null || value === undefined || value === '') {
      return <span className="text-slate-300">-</span>;
    }
    switch (col.type) {
      case 'currency':
        return <AmountCell value={Number(value)} />;
      case 'badge':
        return <StatusBadge value={String(value)} />;
      case 'date':
        return <span className="tabular-nums text-slate-500">{String(value)}</span>;
      case 'boolean':
        return value ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
            <Check className="h-3 w-3" /> 是
          </span>
        ) : (
          <span className="text-xs text-slate-400">否</span>
        );
      case 'stars': {
        const n = Math.min(5, Math.max(0, Number(value)));
        return (
          <div className="inline-flex items-center gap-0.5 text-amber-400" title={`${n} / 5`}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Star key={i} className={`h-3.5 w-3.5 ${i < n ? 'fill-amber-400' : 'text-slate-200'}`} />
            ))}
          </div>
        );
      }
      case 'progress': {
        return <ProgressBar value={Number(value)} />;
      }
      default: {
        const text = String(value);
        if (CODE_COL_PATTERN.test(col.key)) {
          return (
            <span
              className={
                options?.inTable && visibleCols.length >= 7
                  ? 'inline-flex max-w-[114px] min-w-0'
                  : 'inline-flex max-w-full min-w-0'
              }
            >
              <CodeChip
                value={text}
                className={
                  options?.inTable && visibleCols.length >= 7
                    ? '!max-w-[114px]'
                    : undefined
                }
                onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
              />
            </span>
          );
        }
        if (PERSON_COL_PATTERN.test(col.key) && text !== '-' && text.length <= 6) {
          return <AvatarChip name={text} showName />;
        }
        if (options?.inTable) {
          const widthClass =
            visibleCols.length >= 7
              ? options.isLastCol
                ? 'max-w-[126px] xl:max-w-[138px]'
                : 'max-w-[104px] xl:max-w-[116px]'
              : 'max-w-[144px] lg:max-w-[196px] xl:max-w-[204px]';
          return (
            <span
              className={`block truncate ${options.isFirstCol ? '' : 'text-slate-700'} ${widthClass}`}
              title={text}
            >
              {text}
            </span>
          );
        }
        return <span className="break-words text-slate-700">{text}</span>;
      }
    }
  };

  const summaryStats = useMemo(() => {
    const currencyCol = schema.columns.find((c) => c.type === 'currency');
    const attendeesCol = schema.columns.find(
      (c) => /attendees|participants|headcount/i.test(c.key) || /参训|人数|人次/.test(c.label)
    );
    const dateCol = schema.columns.find(
      (c) => c.type === 'date' || /(?:date|createdAt|startTime)$/i.test(c.key)
    );
    const progressCol = schema.columns.find((c) => c.type === 'progress');
    const totalAmount = currencyCol
      ? filteredRows.reduce((acc, r) => acc + (Number(r[currencyCol.key]) || 0), 0)
      : 0;
    const totalAttendees = attendeesCol
      ? filteredRows.reduce((acc, r) => {
          const match = String(r[attendeesCol.key] ?? '').match(/\d+/);
          return acc + (match ? Number(match[0]) : 0);
        }, 0)
      : 0;
    const currentYm = getTodayStr().slice(0, 7);
    const monthAddedCount = dateCol
      ? filteredRows.filter((r) => String(r[dateCol.key] ?? '').startsWith(currentYm)).length
      : 0;
    const primaryKey = schema.columns[0]?.key;
    const validRecordCount = primaryKey
      ? filteredRows.filter((r) => {
          const val = r[primaryKey];
          return val !== undefined && val !== null && String(val).trim() !== '';
        }).length
      : filteredRows.length;
    const validRecordRatio = filteredRows.length
      ? Math.round((validRecordCount / filteredRows.length) * 100)
      : 0;
    const avgProgress = progressCol && filteredRows.length
      ? Math.round(
          filteredRows.reduce((acc, r) => acc + (Number(r[progressCol.key]) || 0), 0) /
            filteredRows.length
        )
      : null;
    const positiveStatusSet = new Set([
      '已完成',
      '完成',
      '已审批',
      '审批完成',
      '已打款',
      '已付款',
      '已闭环',
      '生效中',
      '运行正常',
      '运行中',
      '存续',
      '在职',
      '必签',
      '明星客户',
      '金牛客户',
      '已渗透',
    ]);
    const positiveCount = schema.statusKey
      ? filteredRows.filter((r) => positiveStatusSet.has(String(r[schema.statusKey!] || ''))).length
      : filteredRows.length;
    const unique = (key: string) => new Set(filteredRows.map(row => String(row[key] ?? '').trim()).filter(Boolean)).size;
    const extra = schema.code === 'lx_expense_account'
      ? { label: '审批中', value: filteredRows.filter(row => row.status === '审批中').length, unit: '笔' }
      : schema.code === 'lx_business_cultivate'
      ? { label: '培训讲师', value: unique('lecturer'), unit: '人' }
      : schema.code === 'lx_product_info'
      ? { label: '产品型号', value: unique('model'), unit: '种' }
      : schema.code === 'lx_supplier_info'
      ? { label: '合作类型', value: unique('tier'), unit: '种' }
      : schema.code === 'lx_receipt_list'
      ? { label: '付款合计', value: '¥' + filteredRows.reduce((sum, row) => sum + (Number(row.debit) || 0), 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }), unit: '' }
      : null;
    const filterRatio = rows.length ? Math.round((filteredRows.length / rows.length) * 100) : 0;
    return {
      extra,
      brandCount: unique('brand'),
      currencyCol,
      totalAmount,
      attendeesCol,
      totalAttendees,
      dateCol,
      monthAddedCount,
      validRecordRatio,
      avgProgress,
      positiveCount,
      filterRatio,
    };
  }, [filteredRows, rows.length, schema.columns, schema.statusKey, schema.code]);

  const activeFilterEntries = useMemo(
    () =>
      Object.entries(filterVals)
        .filter(([, v]) => Boolean(v && v.trim()))
        .map(([k, v]) => ({
          key: k,
          label: schema.filters.find((f) => f.key === k)?.label || k,
          value: v,
        })),
    [filterVals, schema.filters]
  );

  const qrRows = selectedRows.length ? selectedRows : pagedRows;
  const importCount = importText.split(/\r?\n/).filter((line) => line.trim()).length;

  return (
    <PageShell className={selectedIds.length > 0 ? 'pb-20 md:pb-16' : 'pb-3 md:pb-2'}>
      {/* 指标概览带（手机端无进度列时自动收敛为紧致 2 列，释放首屏给业务卡片流） */}
      <MetricBand cols={3}>
        <MetricTile
          label={schema.code === 'lx_business_cultivate' ? '培训场次' : schema.code === 'lx_expense_account' ? '报销单' : '记录数'}
          value={filteredRows.length}
          unit={schema.code === 'lx_business_cultivate' ? '场' : '条'}
          meta={
            filteredRows.length !== rows.length ? (
              `共 ${rows.length} 条`
            ) : undefined
          }
          icon={<FileText className="h-3.5 w-3.5" />}
          tone="brand"
        />
        {schema.code === 'lx_product_info' ? (
          <MetricTile label="品牌系列" value={summaryStats.brandCount} unit="个" icon={<Columns3 className="h-3.5 w-3.5" />} tone="emerald" />
        ) : summaryStats.currencyCol ? (
          <MetricTile
            label={schema.code === 'lx_receipt_list' ? '收款合计' : summaryStats.currencyCol.label}
            value={'¥' + summaryStats.totalAmount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="emerald"
          />
        ) : summaryStats.attendeesCol ? (
          <MetricTile
            label={/参训/.test(summaryStats.attendeesCol.label) ? '累计参训人次' : '累计参与人次'}
            value={summaryStats.totalAttendees}
            unit="人次"
            icon={<Users className="h-3.5 w-3.5" />}
            tone="emerald"
          />
        ) : schema.statusKey ? (
          <MetricTile
            label="正常 / 已完成"
            value={summaryStats.positiveCount}
            unit="条"
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
          />
        ) : summaryStats.dateCol ? (
          <MetricTile
            label="本月新增"
            value={summaryStats.monthAddedCount}
            unit="条"
            icon={<CalendarDays className="h-3.5 w-3.5" />}
            tone="emerald"
          />
        ) : (
          <MetricTile
            label="有效记录占比"
            value={`${summaryStats.validRecordRatio}%`}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
          />
        )}
        {summaryStats.extra ? (
          <MetricTile {...summaryStats.extra} icon={<TrendingUp className="h-3.5 w-3.5" />} tone="amber" className="hidden sm:flex" />
        ) : (
        <MetricTile
          label={summaryStats.avgProgress !== null ? '平均推进进度' : '当前筛选占比'}
          value={`${summaryStats.avgProgress !== null ? summaryStats.avgProgress : summaryStats.filterRatio}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={summaryStats.avgProgress !== null ? summaryStats.avgProgress : summaryStats.filterRatio}
          className={summaryStats.avgProgress === null ? 'hidden sm:flex' : ''}
        />
        )}
      </MetricBand>

      {/* 单行筛选、搜索与主行动工具带（手机端自动收敛为黄金双行；桌面端主操作右置锚定） */}
      <FilterToolbar className="space-y-2">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2.5">
          {schema.statusTabs && schema.statusTabs.length > 0 && (
            <div className="order-2 min-w-0 md:order-1">
              <SegmentedTabs
                layoutId={`smart-tab-${schema.code}`}
                value={activeStatus}
                onChange={setActiveStatus}
                options={schema.statusTabs.map((tab) => ({ value: tab, label: tab }))}
              />
            </div>
          )}

          <div
            className={`order-1 flex w-full min-w-0 items-center gap-1.5 md:order-2 md:flex-wrap md:gap-2 ${
              schema.statusTabs && schema.statusTabs.length > 0
                ? 'md:w-full md:justify-between xl:w-auto xl:justify-end'
                : 'md:flex-1 md:justify-between'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5 md:flex-none md:gap-2">
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="搜索关键词"
                widthClass="w-full md:w-48 md:focus:w-60"
                className="flex-1 md:flex-none"
              />

              {schema.filters.length > 0 && (
                <button
                  type="button"
                  aria-expanded={filterOpen}
                  onClick={() => setFilterOpen((v) => !v)}
                  className={`oa-btn-filter h-9 shrink-0 px-2.5 text-xs md:h-8 md:px-3 ${
                    filterOpen || activeFilterEntries.length > 0 ? 'is-on' : ''
                  }`}
                >
                  <DuoSlidersIcon className="h-3.5 w-3.5" />
                  <span>筛选</span>
                  {activeFilterEntries.length > 0 && (
                    <span className="oa-filter-cnt">
                      {activeFilterEntries.length}
                    </span>
                  )}
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
              <DensityToggle value={density} onChange={setDensity} className="hidden md:inline-flex" />

            <div className="relative hidden md:block">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setColMenuOpen((v) => !v);
                }}
                className={`oa-btn-ghost h-8 px-2.5 text-xs ${
                  colMenuOpen
                    ? '!border-[#2356D8] !bg-[#EEF3FF] !text-[#1D46B8]'
                    : ''
                }`}
                aria-expanded={colMenuOpen}
                title="自定义显示列"
              >
                <Columns3 className="h-3.5 w-3.5" />
                <span className="tabular-nums text-[11px]">{visibleCols.length}/{schema.columns.length}</span>
              </button>
              <AnimatePresence>
                {colMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setColMenuOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute right-0 top-full z-40 mt-2 w-56 max-w-[calc(100vw-24px)] rounded-xl border border-[#DCE3EE] bg-white p-2 text-xs shadow-ax-high"
                    >
                      <div className="mb-1.5 flex items-center justify-between border-b border-[#EDF2F7] px-1.5 pb-1.5">
                        <span className="text-[11px] font-semibold text-slate-500">显示字段 ({visibleCols.length}/{schema.columns.length})</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setHiddenCols({})}
                            className="text-[11px] font-medium text-[#2356D8] hover:underline"
                          >
                            全部
                          </button>
                          {isWideSchema && (
                            <button
                              type="button"
                              onClick={() => setHiddenCols(buildDefaultHiddenCols(schema))}
                              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                            >
                              精简
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="max-h-64 space-y-0.5 overflow-y-auto">
                        {schema.columns.map((col) => (
                          <label
                            key={col.key}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition hover:bg-[#F3F6FA]"
                          >
                            <input
                              type="checkbox"
                              disabled={!hiddenCols[col.key] && visibleCols.length === 1}
                              checked={!hiddenCols[col.key]}
                              onChange={() =>
                                setHiddenCols((prev) => ({ ...prev, [col.key]: !prev[col.key] }))
                              }
                              className="rounded border-[#CBD5E1]"
                            />
                            <span className="truncate text-slate-800">{col.label}</span>
                          </label>
                        ))}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>

            {extraToolbarActions && (
              <div className="hidden items-center gap-2 md:flex">{extraToolbarActions}</div>
            )}

            {(customCreateAction || (onAdd && schema.formFields.length > 0)) && (
              <button
                type="button"
                onClick={() => (customCreateAction ? customCreateAction() : openCreateDrawer())}
                className="oa-btn-create h-9 shrink-0 text-xs md:h-8"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                <span>新建</span>
              </button>
            )}

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setColMenuOpen(false);
                  setMoreOpen((v) => !v);
                }}
                className="oa-btn-ghost h-9 w-9 p-0 md:h-8 md:w-8"
                title="更多操作"
                ref={moreTrigger}
                aria-expanded={moreOpen}
                aria-label="更多操作"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              <AnimatePresence>
                {moreOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute right-0 top-full z-40 mt-2 w-44 max-w-[calc(100vw-24px)] rounded-xl border border-[#DCE3EE] bg-white p-1.5 text-xs shadow-ax-high"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          exportCsv();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F0FDF9] hover:text-[#047857]"
                      >
                        <DuoExportDocIcon className="h-4 w-4 shrink-0" />
                        导出表格
                      </button>
                      {onAdd && (
                        <button
                          type="button"
                          onClick={() => {
                            setMoreOpen(false);
                            moreTrigger.current?.focus();
                            setImportOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F0F7FF] hover:text-[#1D4ED8]"
                        >
                          <DuoImportCloudIcon className="h-4 w-4 shrink-0" />
                          批量导入
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          moreTrigger.current?.focus();
                          setQrOpen(true);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                      >
                        <QrCode className="h-3.5 w-3.5 text-slate-500" />
                        打印标签
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          window.print();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F3F6FA] hover:text-[#334155]"
                      >
                        <DuoPrinterIcon className="h-4 w-4 shrink-0" />
                        打印列表
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
            </div>
          </div>
        </div>

        {/* 活跃筛选胶囊 */}
        {activeFilterEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {activeFilterEntries.map((item) => (
              <span key={item.key} className="ax-filter-chip">
                <span className="text-[#2356D8]/70">{item.label}:</span>
                <span>{item.value}</span>
                <button
                  type="button"
                  onClick={() => setFilterVals((prev) => ({ ...prev, [item.key]: '' }))}
                  className="ml-0.5 rounded-full p-0.5 text-[#2356D8]/70 hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setFilterVals({})}
              className="text-xs font-medium text-slate-500 hover:text-[#2356D8] hover:underline"
            >
              清空全部
            </button>
          </div>
        )}
      </FilterToolbar>

      {/* 按需折叠高级筛选 */}
      <AnimatePresence initial={false}>
        {filterOpen && schema.filters.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden border-b border-[#E2E8F0] bg-[#F3F6FA]/70"
          >
            <div className="grid grid-cols-1 gap-3 px-3.5 py-3 sm:grid-cols-2 sm:px-6 sm:py-3.5 lg:grid-cols-4">
              {schema.filters.map((f) => (
                <div key={f.key}>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">{f.label}</label>
                  {f.type === 'select' ? (
                    <select
                      value={filterVals[f.key] || ''}
                      onChange={(e) => setFilterVals((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className="oa-input h-8 py-1 text-xs"
                    >
                      <option value="">全部</option>
                      {(f.options || []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={filterVals[f.key] || ''}
                      onChange={(e) => setFilterVals((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      placeholder={f.label}
                      className="oa-input h-8 py-1 text-xs"
                    />
                  )}
                </div>
              ))}
              <div className="flex items-end">
                <button type="button" onClick={() => setFilterVals({})} className="oa-btn-ghost h-8 text-xs">
                  重置
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 手机端 (<768px) 精工商业卡片流（单层纯白卡片 + 核心数据微条，杜绝窄屏裸露宽表） */}
      <div className="space-y-2.5 px-3 py-3 md:hidden">
        {loading && rows.length === 0 ? (
          <div className="space-y-2.5">
            {[1, 2, 3].map((sk) => (
              <div key={sk} className="rounded-xl border border-[#DCE4F0] bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="oa-skeleton h-4 w-3/5 rounded" />
                  <span className="oa-skeleton h-5 w-14 rounded-md" />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <span className="oa-skeleton h-11 rounded-lg" />
                  <span className="oa-skeleton h-11 rounded-lg" />
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[#EDF2F7] pt-2.5">
                  <span className="oa-skeleton h-4 w-24 rounded" />
                  <span className="oa-skeleton h-7 w-16 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError && rows.length === 0 ? (
          <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center">
            <p className="text-xs font-medium text-slate-600">加载失败：{loadError}</p>
            {onRetry && (
              <button
                type="button"
                onClick={() => void onRetry()}
                className="oa-btn-primary mt-3 h-9 text-xs"
              >
                重新加载
              </button>
            )}
          </div>
        ) : pagedRows.length === 0 ? (
          <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-12 text-center">
            <p className="text-xs font-semibold text-slate-600">暂无符合条件的单据记录</p>
            {(activeStatus !== '全部' || keyword || activeFilterEntries.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setActiveStatus('全部');
                  setKeyword('');
                  setFilterVals({});
                }}
                className="oa-rk oa-rk-approve mt-3 px-3"
              >
                清空筛选条件
              </button>
            )}
          </div>
        ) : (
          pagedRows.map((row) => {
            const selected = selectedIds.includes(row.id);
            const titleVal = cardMap.titleCol ? row[cardMap.titleCol.key] : row.id;
            const codeText =
              cardMap.codeCol && row[cardMap.codeCol.key] !== null && row[cardMap.codeCol.key] !== undefined
                ? String(row[cardMap.codeCol.key]).trim()
                : '';
            const primaryBadgeText =
              cardMap.primaryBadgeCol &&
              row[cardMap.primaryBadgeCol.key] !== null &&
              row[cardMap.primaryBadgeCol.key] !== undefined
                ? String(row[cardMap.primaryBadgeCol.key]).trim()
                : '';
            const secondaryBadgeText =
              cardMap.secondaryBadgeCol &&
              row[cardMap.secondaryBadgeCol.key] !== null &&
              row[cardMap.secondaryBadgeCol.key] !== undefined
                ? String(row[cardMap.secondaryBadgeCol.key]).trim()
                : '';
            const personVal = cardMap.personCol ? String(row[cardMap.personCol.key] ?? '').trim() : '';
            const dateVal = cardMap.dateCol ? String(row[cardMap.dateCol.key] ?? '').trim() : '';
            const noteVal = cardMap.noteCol ? String(row[cardMap.noteCol.key] ?? '').trim() : '';

            return (
              <article
                key={row.id}
                onClick={() => {
                  setDetailRowId(row.id);
                  setEditingDetail(false);
                }}
                className={`cursor-pointer rounded-xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.992] ${
                  selected
                    ? 'border-[#93B4FD] bg-[#F5F9FF]/70 ring-1 ring-[#C7D8FE]'
                    : 'border-[#DCE4F0]'
                }`}
              >
                {/* 顶行：主体标题 + 右侧状态/原厂徽章 */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <input
                      type="checkbox"
                      checked={selected}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(row.id)
                            ? prev.filter((id) => id !== row.id)
                            : [...prev, row.id]
                        )
                      }
                      aria-label={`选择 ${String(titleVal ?? row.id)}`}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CBD5E1]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-[14px] font-semibold leading-snug text-slate-900">
                        {titleVal !== null && titleVal !== undefined && titleVal !== ''
                          ? String(titleVal)
                          : '-'}
                      </div>
                      {(codeText || secondaryBadgeText) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {codeText && (
                            <CodeChip
                              value={codeText}
                              onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                            />
                          )}
                          {secondaryBadgeText && <StatusBadge value={secondaryBadgeText} />}
                        </div>
                      )}
                    </div>
                  </div>
                  {primaryBadgeText && (
                    <div className="shrink-0">
                      <StatusBadge value={primaryBadgeText} />
                    </div>
                  )}
                </div>

                {/* 中区：2~3 格浅铂核心数据微条 */}
                {cardMap.metricCols.length > 0 && (
                  <div
                    className={`mt-3 grid gap-2 ${
                      cardMap.metricCols.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    }`}
                  >
                    {cardMap.metricCols.map((mCol, mIdx) => {
                      const val = row[mCol.key];
                      const spanFull = cardMap.metricCols.length === 3 && mIdx === 2;
                      return (
                        <div
                          key={mCol.key}
                          className={`min-w-0 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 ${
                            spanFull ? 'col-span-2' : ''
                          }`}
                        >
                          <div className="truncate text-[10.5px] font-medium text-slate-400">
                            {mCol.label}
                          </div>
                          <div className="mt-0.5 truncate text-[12.5px] font-semibold tabular-nums text-slate-800">
                            {renderCell(mCol, val)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 可选 1 行摘要 */}
                {noteVal && (
                  <p className="mt-2 line-clamp-1 text-[11.5px] text-slate-500">{noteVal}</p>
                )}

                {/* 底行：责任人 + 日期 + 右侧操作键 */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5">
                  <div className="flex min-w-0 items-center gap-2 text-[11.5px] text-slate-500">
                    {personVal && personVal !== '-' && (
                      <AvatarChip name={personVal} showName />
                    )}
                    {dateVal && dateVal !== '-' && (
                      <span className="truncate tabular-nums text-slate-400">{dateVal}</span>
                    )}
                  </div>
                  <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                    <ActionPill
                      onClick={() => {
                        setDetailRowId(row.id);
                        setEditingDetail(false);
                      }}
                    >
                      详情
                    </ActionPill>
                  </div>
                </div>
              </article>
            );
          })
        )}

        {/* 移动端分页底栏 */}
        <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <TableFooter
            total={rows.length}
            filteredTotal={filteredRows.length}
            selectedCount={selectedIds.length}
            summaryMetrics={
              summaryStats.currencyCol
                ? [
                    {
                      label: `合计${summaryStats.currencyCol.label}`,
                      value: `¥${summaryStats.totalAmount.toLocaleString('zh-CN')}`,
                      tone: 'brand',
                    },
                  ]
                : undefined
            }
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(sz) => {
              setPageSize(sz);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* 平板与桌面端 (>=768px) 商业化浮卡数据表（平板自动优先级列分层，杜绝半字裁切） */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-[13px] xl:min-w-[780px]">
            <thead>
              <tr>
                <th className={`w-9 py-2.5 ${visibleCols.length >= 7 ? 'pl-3.5 pr-1.5' : 'pl-5 pr-2'}`}>
                  <input
                    type="checkbox"
                    aria-label="全选当前页"
                    ref={(node) => {
                      if (!node) return;
                      const count = pagedRows.filter((row) => selectedIds.includes(row.id)).length;
                      node.indeterminate = count > 0 && count < pagedRows.length;
                    }}
                    checked={pagedRows.length > 0 && pagedRows.every((r) => selectedIds.includes(r.id))}
                    onChange={toggleAll}
                    className="rounded border-[#CBD5E1]"
                  />
                </th>
                <th className={`hidden whitespace-nowrap py-2.5 lg:table-cell ${visibleCols.length >= 7 ? 'px-1.5' : 'px-2.5'}`}>序号</th>
                {visibleCols.map((col) => (
                  <SortableTh
                    key={col.key}
                    label={col.label}
                    sortKey={col.key}
                    sortState={sortState}
                    onSort={toggleSort}
                    align={col.type === 'currency' ? 'right' : 'left'}
                    className={`${visibleCols.length >= 7 ? 'px-2 xl:px-1.5' : 'px-3'} ${responsiveColClasses[col.key] || ''}`}
                  />
                ))}
                <th className={`sticky right-0 z-20 whitespace-nowrap bg-[#F6F8FB] py-2.5 text-right shadow-[inset_1px_0_0_#DCE3EE,-10px_0_14px_-8px_rgba(15,23,42,0.12)] ${visibleCols.length >= 7 ? 'pl-2.5 pr-3.5' : 'pl-3.5 pr-5'}`}>
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <TableSkeletonRows cols={visibleCols.length + 3} rows={6} />
              ) : loadError && rows.length === 0 ? (
                <TableEmptyState
                  colSpan={visibleCols.length + 3}
                  title={`加载失败：${loadError}`}
                  onReset={onRetry ? () => void onRetry() : undefined}
                />
              ) : pagedRows.length === 0 ? (
                <TableEmptyState
                  colSpan={visibleCols.length + 3}
                  title="暂无符合条件的单据记录"
                  onReset={
                    activeStatus !== '全部' || keyword || activeFilterEntries.length > 0
                      ? () => {
                          setActiveStatus('全部');
                          setKeyword('');
                          setFilterVals({});
                        }
                      : undefined
                  }
                />
              ) : (
                pagedRows.map((row, idx) => {
                  const selected = selectedIds.includes(row.id);
                  const rowNum = (page - 1) * pageSize + idx + 1;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setDetailRowId(row.id);
                        setEditingDetail(false);
                      }}
                      className={`group cursor-pointer ${selected ? 'oa-row-selected' : 'oa-row'}`}
                    >
                      <td className={`${visibleCols.length >= 7 ? 'pl-3.5 pr-1.5' : 'pl-5 pr-2'} ${cellPy}`} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`选择第 ${rowNum} 条`}
                          checked={selected}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(row.id)
                                ? prev.filter((id) => id !== row.id)
                                : [...prev, row.id]
                            )
                          }
                          className="rounded border-[#CBD5E1]"
                        />
                      </td>
                      <td className={`hidden whitespace-nowrap lg:table-cell ${visibleCols.length >= 7 ? 'px-1.5' : 'px-2.5'} ${cellPy} text-xs tabular-nums text-slate-400`}>
                        {rowNum}
                      </td>
                      {visibleCols.map((col, colIdx) => {
                        const isPlainTextCol = !col.type || col.type === 'text';
                        const isLastVisibleCol = colIdx === visibleCols.length - 1;
                        const rawVal = row[col.key];
                        const rawText =
                          rawVal === undefined || rawVal === null ? '' : String(rawVal);
                        const responsiveColCls = responsiveColClasses[col.key] || '';
                        return (
                          <td
                            key={col.key}
                            className={`${responsiveColCls} ${
                              visibleCols.length >= 7
                                ? `max-w-[152px] truncate px-2 xl:max-w-[144px] xl:px-1.5 ${isLastVisibleCol ? 'pr-2.5' : ''}`
                                : isPlainTextCol
                                ? `max-w-[152px] truncate pl-2.5 lg:max-w-[204px] lg:pl-3 xl:max-w-[220px] ${isLastVisibleCol ? 'pr-4 lg:pr-5' : 'pr-3 lg:pr-4'}`
                                : `max-w-[176px] truncate px-2.5 lg:max-w-[240px] lg:px-3 xl:max-w-[260px] ${isLastVisibleCol ? 'pr-4 lg:pr-5' : ''}`
                            } ${cellPy} text-xs ${
                              col.type === 'currency' ? 'text-right whitespace-nowrap' : ''
                            } ${
                              colIdx === 0
                                ? 'font-semibold text-slate-900 group-hover:text-[#2356D8]'
                                : ''
                            }`}
                            title={isPlainTextCol && rawText ? rawText : undefined}
                          >
                            {renderCell(col, rawVal, {
                              inTable: true,
                              isFirstCol: colIdx === 0,
                              isLastCol: isLastVisibleCol,
                            })}
                          </td>
                        );
                      })}
                      <td
                        className={`sticky right-0 z-10 whitespace-nowrap ${visibleCols.length >= 7 ? 'pl-2.5 pr-3.5' : 'pl-3.5 pr-5'} ${cellPy} text-right shadow-[inset_1px_0_0_#E2E8F0,-10px_0_14px_-8px_rgba(15,23,42,0.12)] transition-colors ${
                          selected
                            ? 'bg-[#EEF3FF] group-hover:bg-[#E6EEFF]'
                            : 'bg-white group-hover:bg-[#F5F8FF]'
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ActionPill
                          onClick={() => {
                            setDetailRowId(row.id);
                            setEditingDetail(false);
                          }}
                        >
                          详情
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
          total={rows.length}
          filteredTotal={filteredRows.length}
          selectedCount={selectedIds.length}
          summaryMetrics={
            summaryStats.currencyCol
              ? [
                  {
                    label: `合计${summaryStats.currencyCol.label}`,
                    value: `¥${summaryStats.totalAmount.toLocaleString('zh-CN')}`,
                    tone: 'brand',
                  },
                ]
              : undefined
          }
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
          extraRight={
            isWideSchema ? (
              <button
                type="button"
                onClick={() => setHiddenCols(allColsShown ? buildDefaultHiddenCols(schema) : {})}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D8E0EB] bg-white px-2.5 text-[11.5px] font-medium text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
              >
                <Columns3 className="h-3 w-3" />
                {allColsShown
                  ? `收起至精简 ${DEFAULT_VISIBLE_COL_COUNT} 列`
                  : `展开全部 ${schema.columns.length} 列`}
              </button>
            ) : undefined
          }
        />
      </DataTableCard>

      {/* 深蓝灰商务胶囊批量操作悬浮栏 */}
      <AnimatePresence>
        {selectedIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            style={{ x: '-50%' }}
            className="fixed bottom-[calc(70px+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-max max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-2.5 rounded-xl md:rounded-full bg-[#0F172A] px-4 py-2.5 text-xs text-white shadow-ax-high md:bottom-5 md:gap-3 md:px-5"
          >
            <span className="font-semibold text-[#93C5FD] tabular-nums">已选 {selectedIds.length} 项</span>
            {selectedIds.length < filteredRows.length && (
              <button
                type="button"
                onClick={() => setSelectedIds(filteredRows.map((r) => r.id))}
                className="text-[11px] text-sky-300 underline-offset-2 hover:underline"
              >
                全选 {filteredRows.length} 条
              </button>
            )}
            <span className="h-3.5 w-px bg-slate-700" />
            <button
              type="button"
              disabled={!hasPermission('data:export')}
              onClick={() => exportCsv(selectedRows)}
              className="inline-flex items-center gap-1 text-slate-200 transition hover:text-white"
            >
              <Download className="h-3.5 w-3.5" /> 导出
            </button>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1 text-slate-200 transition hover:text-white"
            >
              <QrCode className="h-3.5 w-3.5" /> 标签
            </button>
            {onDelete && hasPermission('data:batchDelete') && (
              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                className="inline-flex items-center gap-1 font-medium text-rose-400 transition hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" /> 删除
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="ml-1 rounded-full p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
              title="取消选择"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 详情与在线编辑抽屉（单层白卡 + 极细分割线，杜绝卡片套卡片） */}
      <Modal
        open={deleteOpen}
        onClose={() => { if (!deleting) setDeleteOpen(false); }}
        title="删除所选记录？"
        tone="rose"
        icon={<Trash2 className="h-4 w-4" />}
        footer={
          <>
            <button type="button" className="oa-btn-ghost" disabled={deleting} onClick={() => setDeleteOpen(false)}>取消</button>
            <button type="button" className="oa-btn-reject" disabled={deleting} onClick={() => void deleteSelected()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-700">{schema.title}中已选 {selectedRows.length} 条记录，删除后无法恢复。</p>
      </Modal>

      <Drawer
        open={Boolean(detailRow)}
        onClose={() => {
          if (editSubmitting) return;
          setDetailRowId(null);
          setEditingDetail(false);
        }}
        title={schema.title}
        subtitle={detailRow ? String(detailRow[schema.columns[0]?.key] ?? detailRow.id) : undefined}
        badge={
          editingDetail ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
              编辑中
            </span>
          ) : undefined
        }
        tone={editingDetail ? 'amber' : 'brand'}
        widthClass="max-w-xl"
        headerExtra={
          detailRow && onUpdate && !editingDetail ? (
            <button
              type="button"
              onClick={() => startDetailEdit(detailRow)}
              className="oa-btn-ghost h-8 text-xs md:h-7"
            >
              <Edit3 className="h-3.5 w-3.5" />
              编辑
            </button>
          ) : null
        }
        footer={
          editingDetail ? (
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                disabled={editSubmitting}
                onClick={() => setEditingDetail(false)}
                className="oa-btn-ghost text-xs disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={editSubmitting}
                onClick={() => void saveDetailEdit()}
                className="oa-btn-brand text-xs disabled:opacity-60"
              >
                {editSubmitting ? '保存中...' : '保存修改'}
              </button>
            </div>
          ) : null
        }
      >
        {detailRow && (
          <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <dl id={formId + '-detail'} className="divide-y divide-[#EDF2F7]">
              {schema.columns.map((col) => (
                <div
                  key={col.key}
                  className="flex flex-col gap-1 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <dt className="shrink-0 text-[12px] font-medium text-slate-400 sm:w-32">
                    {col.label}
                  </dt>
                  <dd className="min-w-0 flex-1 sm:text-right">
                    {editingDetail && !readonlyKeySet.has(col.key) ? (
                      editField(col)
                    ) : (
                      <div className="font-semibold text-slate-900">
                        {renderCell(col, detailRow[col.key])}
                      </div>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Drawer>

      {/* 通用新建抽屉（单层白卡表单 + 定制蓝铂下拉箭头） */}
      <Drawer
        open={createOpen}
        onClose={() => {
          if (!createSubmitting) setCreateOpen(false);
        }}
        title={`新建 · ${schema.title}`}
        tone="brand"
        widthClass="max-w-lg"
        footer={
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              disabled={createSubmitting}
              onClick={() => setCreateOpen(false)}
              className="oa-btn-ghost text-xs disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="submit"
              form={formId}
              disabled={createSubmitting}
              className="oa-btn-brand text-xs disabled:opacity-60"
            >
              {createSubmitting ? '保存中...' : '保存'}
            </button>
          </div>
        }
      >
        <div className="rounded-xl border border-[#DCE4F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-5">
          <form id={formId} onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
            {schema.formFields.map((field) => (
              <div key={field.key}>
                <label htmlFor={`${formId}-${field.key}`} className="mb-1.5 block text-xs font-medium text-slate-600">
                  {field.label} {field.required && <span className="text-rose-500">*</span>}
                </label>
                {field.type === 'select' ? (
                  <select
                    id={`${formId}-${field.key}`}
                    required={field.required}
                    value={formValues[field.key] || ''}
                    onChange={(e) => setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="oa-input"
                  >
                    <option value="">请选择</option>
                    {(field.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : field.type === 'textarea' ? (
                  <textarea
                    rows={3}
                    id={`${formId}-${field.key}`}
                    required={field.required}
                    value={formValues[field.key] || ''}
                    placeholder={field.placeholder}
                    onChange={(e) => setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="oa-input"
                  />
                ) : (
                  <input
                    type={field.type}
                    step={field.type === 'number' ? 'any' : undefined}
                    id={`${formId}-${field.key}`}
                    required={field.required}
                    value={formValues[field.key] || ''}
                    placeholder={field.placeholder || field.label}
                    onChange={(e) => setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="oa-input"
                  />
                )}
              </div>
            ))}
          </form>
        </div>
      </Drawer>

      {/* 批量导入弹窗 */}
      <Modal
        open={importOpen}
        onClose={() => {
          if (!importSubmitting) setImportOpen(false);
        }}
        title={`批量导入 · ${schema.title}`}
        footerLeft={`${importCount} 条记录`}
        icon={<Upload className="h-4 w-4" />}
        tone="brand"
        footer={
          <button
            type="button"
            disabled={importSubmitting || importCount === 0}
            onClick={() => void handleBatchImport()}
            className="oa-btn-brand text-xs disabled:opacity-60"
          >
            {importSubmitting ? '导入中...' : '导入'}
          </button>
        }
      >
        <label htmlFor={`${formId}-batch`} className="mb-2 block text-xs leading-5 text-slate-600">
          每行一条，按以下顺序用逗号或制表符分隔
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-medium text-slate-800">
            {schema.columns.map((col, index) => (
              <span className="whitespace-nowrap" key={col.key}><span className="mr-1 text-slate-500">{index + 1}.</span>{col.label}</span>
            ))}
          </span>
        </label>
        <textarea
          id={`${formId}-batch`}
          disabled={importSubmitting}
          rows={6}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder={schema.columns.slice(0, 4).map((c) => c.label).join(', ')}
          className="oa-input min-h-36 resize-y font-mono text-xs"
        />
      </Modal>

      {/* 可打印二维码标签弹窗 */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title={`二维码标签 · ${schema.title}`}
        footerLeft={`共 ${qrRows.length} 张`}
        icon={<QrCode className="h-4 w-4" />}
        tone="brand"
        maxWidthClass="max-w-2xl"
        footer={
          <button type="button" disabled={!qrRows.length} onClick={() => window.print()} className="oa-btn-brand text-xs">
            <Printer className="h-3.5 w-3.5" />
            打印标签
          </button>
        }
      >
        {!qrRows.length && <p className="py-6 text-center text-sm text-slate-500">暂无可打印的记录</p>}
        <div className="oa-label-sheet grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          {qrRows.map((row) => {
            const primary = String(row[schema.columns[0]?.key] ?? row.id);
            const secondary = String(row[schema.columns[1]?.key] ?? '');
            return (
              <div key={row.id} className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <QRCode type="svg" bordered={false} size={74} value={String(row.id)} className="shrink-0 bg-white p-1" />
                <div className="min-w-0">
                  <div className="break-all font-semibold text-slate-900">{primary}</div>
                  {secondary && <div className="mt-0.5 break-words text-[11px] text-slate-500">{secondary}</div>}
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </PageShell>
  );
};
