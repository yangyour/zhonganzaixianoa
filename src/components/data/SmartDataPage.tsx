import React, { useEffect, useMemo, useState } from 'react';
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
const WIDE_SCHEMA_THRESHOLD = 9;
const DEFAULT_VISIBLE_COL_COUNT = 8;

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
        hiddenCols: parsed.hiddenCols || buildDefaultHiddenCols(schema),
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>(() => initialPref.density);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailRowId, setDetailRowId] = useState<string | null>(null);
  const [editingDetail, setEditingDetail] = useState(false);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [editSubmitting, setEditSubmitting] = useState(false);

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

  const toggleSort = (key: string) => {
    setSortState((prev) => cycleSort(prev, key));
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [activeStatus, debouncedKeyword, filterVals, pageSize]);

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
    const source = subset && subset.length ? subset : filteredRows;
    exportSafeCsv(
      schema.title,
      visibleCols.map((c) => c.label),
      source.map((row) => visibleCols.map((c) => row[c.key] ?? ''))
    );
    pushToast(`已安全导出 ${source.length} 条记录`, 'success');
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

  const startDetailEdit = (row: GenericRow) => {
    const initial: Record<string, string> = {};
    schema.columns.forEach((col) => {
      initial[col.key] = row[col.key] === undefined || row[col.key] === null ? '' : String(row[col.key]);
    });
    setEditDraft(initial);
    setEditingDetail(true);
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
                  ? 'inline-flex max-w-[132px] min-w-0'
                  : 'inline-flex max-w-full min-w-0'
              }
            >
              <CodeChip
                value={text}
                className={
                  options?.inTable && visibleCols.length >= 7
                    ? '!max-w-[132px]'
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
                ? 'max-w-[168px]'
                : 'max-w-[132px]'
              : 'max-w-[204px]';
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
    const filterRatio = rows.length ? Math.round((filteredRows.length / rows.length) * 100) : 0;
    return {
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
  }, [filteredRows, rows.length, schema.columns, schema.statusKey]);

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

  const qrRows = selectedIds.length
    ? filteredRows.filter((r) => selectedIds.includes(r.id)).slice(0, 6)
    : filteredRows.slice(0, 4);

  return (
    <PageShell className={selectedIds.length > 0 ? 'pb-16' : 'pb-2'}>
      {/* 成套暖白指标概览带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="当前筛选单据"
          value={filteredRows.length}
          unit={`共 ${rows.length} 条记录`}
          icon={<FileText className="h-3.5 w-3.5" />}
          tone="brand"
        />
        {summaryStats.currencyCol ? (
          <MetricTile
            label={`合计${summaryStats.currencyCol.label}`}
            value={`¥${(summaryStats.totalAmount / 10000).toFixed(1)}`}
            unit="万元"
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
          />
        ) : summaryStats.attendeesCol ? (
          <MetricTile
            label={/参训/.test(summaryStats.attendeesCol.label) ? '累计参训人次' : '累计参与人次'}
            value={summaryStats.totalAttendees}
            unit="人次"
            icon={<Users className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
          />
        ) : schema.statusKey ? (
          <MetricTile
            label="已完成 / 正常记录"
            value={summaryStats.positiveCount}
            unit="条"
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
          />
        ) : summaryStats.dateCol ? (
          <MetricTile
            label="本月新增"
            value={summaryStats.monthAddedCount}
            unit="条"
            icon={<CalendarDays className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
          />
        ) : (
          <MetricTile
            label="有效记录占比"
            value={`${summaryStats.validRecordRatio}%`}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
          />
        )}
        <MetricTile
          label={summaryStats.avgProgress !== null ? '平均推进进度' : '当前筛选占比'}
          value={`${summaryStats.avgProgress !== null ? summaryStats.avgProgress : summaryStats.filterRatio}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={summaryStats.avgProgress !== null ? summaryStats.avgProgress : summaryStats.filterRatio}
        />
      </MetricBand>

      {/* 单行筛选、搜索与主行动工具带 */}
      <FilterToolbar className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {schema.statusTabs && schema.statusTabs.length > 0 && (
              <SegmentedTabs
                layoutId={`smart-tab-${schema.code}`}
                value={activeStatus}
                onChange={setActiveStatus}
                options={schema.statusTabs.map((tab) => ({ value: tab, label: tab }))}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={(val) => {
                setKeyword(val);
                if (searchParams.has('q')) setSearchParams({}, { replace: true });
              }}
              placeholder="搜索列表内容..."
              widthClass="w-48 focus:w-60"
            />

            {schema.filters.length > 0 && (
              <button
                type="button"
                onClick={() => setFilterOpen((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                  filterOpen || activeFilterEntries.length > 0
                    ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                    : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-700 hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                }`}
              >
                <Filter className="h-3 w-3" />
                <span>筛选</span>
                {activeFilterEntries.length > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 text-[10px] tabular-nums">
                    {activeFilterEntries.length}
                  </span>
                )}
              </button>
            )}

            <DensityToggle value={density} onChange={setDensity} />

            <div className="relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition ${
                  colMenuOpen
                    ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                    : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]'
                }`}
                title="自定义显示列"
              >
                <Columns3 className="h-3.5 w-3.5" />
                <span className="tabular-nums text-[11px]">{visibleCols.length}/{schema.columns.length}</span>
              </button>
              {colMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setColMenuOpen(false)} />
                  <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-xl border border-[#DCE3EE] bg-white p-2 text-xs shadow-ax-high">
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
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[#F3F6FA]"
                        >
                          <input
                            type="checkbox"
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
                  </div>
                </>
              )}
            </div>

            {extraToolbarActions}

            {(customCreateAction || (onAdd && schema.formFields.length > 0)) && (
              <button
                type="button"
                onClick={() => (customCreateAction ? customCreateAction() : openCreateDrawer())}
                className="oa-btn-primary h-8 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                新建
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                title="更多操作"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} />
                  <div className="absolute right-0 top-full z-40 mt-2 w-44 rounded-xl border border-[#DCE3EE] bg-white p-1.5 text-xs shadow-ax-high">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        exportCsv();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-400" />
                      导出表格
                    </button>
                    {onAdd && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          setImportOpen(true);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                      >
                        <Upload className="h-3.5 w-3.5 text-slate-400" />
                        批量导入
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        setQrOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                    >
                      <QrCode className="h-3.5 w-3.5 text-slate-400" />
                      打印二维码
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        window.print();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium text-slate-800 transition hover:bg-[#F3F6FA] hover:text-[#2356D8]"
                    >
                      <Printer className="h-3.5 w-3.5 text-slate-400" />
                      打印列表
                    </button>
                  </div>
                </>
              )}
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
            <div className="grid grid-cols-1 gap-3 px-6 py-3.5 sm:grid-cols-2 lg:grid-cols-4">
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

      {/* 商业化浮卡数据表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[780px] text-[13px]">
            <thead>
              <tr>
                <th className="w-10 pl-5 pr-2 py-2.5">
                  <input
                    type="checkbox"
                    checked={pagedRows.length > 0 && pagedRows.every((r) => selectedIds.includes(r.id))}
                    onChange={toggleAll}
                    className="rounded border-[#CBD5E1]"
                  />
                </th>
                <th className="whitespace-nowrap px-2.5 py-2.5">序号</th>
                {visibleCols.map((col) => (
                  <SortableTh
                    key={col.key}
                    label={col.label}
                    sortKey={col.key}
                    sortState={sortState}
                    onSort={toggleSort}
                    align={col.type === 'currency' ? 'right' : 'left'}
                    className="px-3"
                  />
                ))}
                <th className="sticky right-0 z-20 whitespace-nowrap bg-[#F6F8FB] pl-3.5 pr-5 py-2.5 text-right shadow-[inset_1px_0_0_#DCE3EE,-6px_0_10px_-4px_rgba(15,23,42,0.06)]">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={visibleCols.length + 3} className="py-12 text-center text-xs text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#2356D8]" />
                      正在加载台账数据...
                    </span>
                  </td>
                </tr>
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
                      <td className={`pl-5 pr-2 ${cellPy}`} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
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
                      <td className={`whitespace-nowrap px-2.5 ${cellPy} text-xs tabular-nums text-slate-400`}>
                        {rowNum}
                      </td>
                      {visibleCols.map((col, colIdx) => {
                        const isPlainTextCol = !col.type || col.type === 'text';
                        const isLastVisibleCol = colIdx === visibleCols.length - 1;
                        const rawVal = row[col.key];
                        const rawText =
                          rawVal === undefined || rawVal === null ? '' : String(rawVal);
                        return (
                          <td
                            key={col.key}
                            className={`${
                              isPlainTextCol
                                ? `max-w-[220px] truncate pl-3 ${isLastVisibleCol ? 'pr-5' : 'pr-4'}`
                                : `max-w-[260px] truncate px-3 ${isLastVisibleCol ? 'pr-5' : ''}`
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
                        className={`sticky right-0 z-10 whitespace-nowrap pl-3.5 pr-5 ${cellPy} text-right shadow-[inset_1px_0_0_#E2E8F0,-6px_0_10px_-4px_rgba(15,23,42,0.06)] transition-colors ${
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
            className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-[#0F172A] px-5 py-2.5 text-xs text-white shadow-ax-high"
          >
            <span className="font-semibold text-[#93C5FD] tabular-nums">已选 {selectedIds.length} 项</span>
            {selectedIds.length < filteredRows.length && (
              <button
                type="button"
                onClick={() => setSelectedIds(filteredRows.map((r) => r.id))}
                className="text-[11px] text-sky-300 underline-offset-2 hover:underline"
              >
                全选全部 {filteredRows.length} 条
              </button>
            )}
            <span className="h-3.5 w-px bg-slate-700" />
            <button
              type="button"
              onClick={() => exportCsv(filteredRows.filter((r) => selectedIds.includes(r.id)))}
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
                onClick={() => {
                  void (async () => {
                    try {
                      const result = await onDelete(selectedIds);
                      if (result !== false) setSelectedIds([]);
                    } catch (err) {
                      pushToast(err instanceof Error ? err.message : '删除失败，请稍后重试', 'error');
                    }
                  })();
                }}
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

      {/* 详情与在线编辑抽屉 */}
      <Drawer
        open={Boolean(detailRow)}
        onClose={() => {
          setDetailRowId(null);
          setEditingDetail(false);
        }}
        title={schema.title}
        subtitle={editingDetail ? '在线编辑模式 · 修改后点击底部保存' : '业务单据结构化详情'}
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
            {editingDetail ? '编辑中' : '只读详情'}
          </span>
        }
        tone={editingDetail ? 'amber' : 'brand'}
        widthClass="max-w-xl"
        headerExtra={
          detailRow && onUpdate && !editingDetail ? (
            <button
              type="button"
              onClick={() => startDetailEdit(detailRow)}
              className="oa-btn-ghost h-7 text-xs"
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
          <DrawerSection title="记录字段明细" icon={<FileText className="h-3.5 w-3.5" />} tone="brand">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {schema.columns.map((col) => (
                <div key={col.key} className="rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                  <div className="text-[11px] font-medium text-slate-400">{col.label}</div>
                  {editingDetail && !readonlyKeySet.has(col.key) ? (
                    <input
                      value={editDraft[col.key] ?? ''}
                      onChange={(e) => setEditDraft((prev) => ({ ...prev, [col.key]: e.target.value }))}
                      className="oa-input mt-1 h-7 py-0.5 text-xs"
                    />
                  ) : (
                    <div className="mt-1 font-semibold text-slate-900">
                      {renderCell(col, detailRow[col.key])}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </DrawerSection>
        )}
      </Drawer>

      {/* 通用新建抽屉 */}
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
              type="button"
              disabled={createSubmitting}
              onClick={() => void handleCreateSubmit()}
              className="oa-btn-brand text-xs disabled:opacity-60"
            >
              {createSubmitting ? '保存中...' : '保存'}
            </button>
          </div>
        }
      >
        <DrawerSection title="表单字段录入" icon={<Plus className="h-3.5 w-3.5" />} tone="brand">
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
            {schema.formFields.map((field) => (
              <div key={field.key}>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  {field.label} {field.required && <span className="text-rose-500">*</span>}
                </label>
                {field.type === 'select' ? (
                  <select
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
                    required={field.required}
                    value={formValues[field.key] || ''}
                    placeholder={field.placeholder}
                    onChange={(e) => setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="oa-input"
                  />
                ) : (
                  <input
                    type={field.type}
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
        </DrawerSection>
      </Drawer>

      {/* 批量导入弹窗 */}
      <Modal
        open={importOpen}
        onClose={() => {
          if (!importSubmitting) setImportOpen(false);
        }}
        title={`批量导入 · ${schema.title}`}
        subtitle={`每行一条记录，按顺序以逗号分隔：${schema.columns.slice(0, 4).map((c) => c.label).join(' / ')}`}
        footer={
          <button
            type="button"
            disabled={importSubmitting}
            onClick={() => void handleBatchImport()}
            className="oa-btn-brand text-xs disabled:opacity-60"
          >
            {importSubmitting ? '导入中...' : '导入'}
          </button>
        }
      >
        <textarea
          rows={5}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder={schema.columns.slice(0, 4).map((c) => c.label).join(', ')}
          className="oa-input font-mono text-xs"
        />
      </Modal>

      {/* 可打印二维码标签弹窗 */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title={`二维码标签 · ${schema.title}`}
        maxWidthClass="max-w-lg"
        footer={
          <button type="button" onClick={() => window.print()} className="oa-btn-brand text-xs">
            <Printer className="h-3.5 w-3.5" />
            打印标签
          </button>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-xs">
          {qrRows.map((row) => {
            const primary = String(row[schema.columns[0]?.key] ?? row.id);
            const secondary = String(row[schema.columns[1]?.key] ?? '');
            return (
              <div key={row.id} className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#2356D8] text-white">
                  <QrCode className="h-7 w-7" />
                </div>
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900">{primary}</div>
                  {secondary && <div className="mt-0.5 truncate text-[11px] text-slate-400">{secondary}</div>}
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </PageShell>
  );
};
