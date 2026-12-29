import React, { useEffect, useState } from 'react';
import { Select } from 'antd';
import { Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  DataTableCard,
  EmptyState,
  FilterToolbar,
  MetricBand,
  MetricTile,
  ProgressBar,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';

const KNOWN_VENDOR_NAMES = new Set([
  '深信服',
  '华为',
  '阿里云',
  '腾讯云',
  '天融信',
  '长亭',
  '安恒',
  'IP-guard',
  'IPG',
  '文亭',
  '华三',
  '思科',
  '启明星辰',
  '奇安信',
  '绿盟',
  '亚信',
  '山石',
  '迪普',
  '锐捷',
]);
import {
  STAFF_BUSINESS_REPORT_DEFS,
  getStaffBusinessReport,
  type StaffBusinessReportData,
  type StaffBusinessReportType,
} from '@/services/api/analyticsKpi.api';
import { exportSafeCsv } from '@/utils/exportCsv';
import { useOAStore } from '@/store/OAStoreContext';

interface StaffBusinessReportsPanelProps {
  year: number;
  quarter?: string;
}

export const StaffBusinessReportsPanel: React.FC<StaffBusinessReportsPanelProps> = ({
  year,
  quarter = 'ALL',
}) => {
  const { hasPermission, pushToast } = useOAStore();
  const canExport = hasPermission('data:export');
  const [reportType, setReportType] = useState<StaffBusinessReportType>('sales_perf');
  const [deptId, setDeptId] = useState('全部');
  const [userId, setUserId] = useState('全部');
  const [data, setData] = useState<StaffBusinessReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void getStaffBusinessReport(
      { reportType, year, quarter, deptId, userId },
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) setData(res.data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setData(null);
          setLoadError('人员业务报表加载失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reportType, year, quarter, deptId, userId, retryTick]);

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前账号暂无报表导出权限', 'warning');
      return;
    }
    if (!data || data.rows.length === 0) {
      pushToast('当前报表暂无可导出的数据', 'info');
      return;
    }
    exportSafeCsv(
      `${data.title}_${year}`,
      data.columns.map((c) => c.label),
      data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
    );
    pushToast(`已导出 ${data.title}`, 'success');
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* 9 张报表选择器 + 部门/个人筛选与 CSV 导出 */}
      <FilterToolbar className="px-3.5 py-2.5 sm:px-4 lg:px-6">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto py-0.5" role="group" aria-label="人员业务报表">
            {STAFF_BUSINESS_REPORT_DEFS.map((def) => {
              const active = reportType === def.key;
              return (
                <button
                  key={def.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (!active) {
                      setDeptId('全部');
                      setUserId('全部');
                      setData(null);
                      setReportType(def.key);
                    }
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                      : 'border-[#DCE4F0] bg-white text-slate-600 hover:border-[#93B4FD] hover:text-[#1D46B8]'
                  }`}
                >
                  {def.label}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Select
              size="small"
              aria-label="部门筛选"
              value={deptId}
              onChange={(v) => {
                setDeptId(v);
                setUserId('全部');
              }}
              className="oa-antd-select-xs min-w-0 flex-1 sm:w-[132px] sm:flex-none"
              options={[
                { value: '全部', label: '全部部门' },
                ...(data?.departments || []).map((d) => ({ value: d, label: d })),
              ]}
            />
            <Select
              size="small"
              aria-label="人员筛选"
              showSearch
              optionFilterProp="label"
              value={userId}
              onChange={setUserId}
              className="oa-antd-select-xs min-w-0 flex-1 sm:w-[132px] sm:flex-none"
              options={[
                { value: '全部', label: '全部对象' },
                ...(data?.staffs || []).map((s) => ({ value: s, label: s })),
              ]}
            />
            <button
              type="button"
              disabled={!canExport || loading || !data?.rows.length}
              title={!canExport ? '当前账号暂无导出权限' : !data?.rows.length ? '当前无可导出记录' : '导出当前报表 CSV'}
              onClick={handleExport}
              className="oa-btn-export h-8 shrink-0 px-2.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出 CSV</span>
            </button>
          </div>
        </div>
      </FilterToolbar>

      {loadError && (
        <div className="px-3.5 sm:px-4 lg:px-6">
          <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-xs text-rose-700">
            <span>{loadError}</span>
            <button type="button" onClick={() => setRetryTick((n) => n + 1)} className="oa-btn-subtle h-7 px-2.5 text-[11px]">
              <RefreshCw className="h-3 w-3" />重试
            </button>
          </div>
        </div>
      )}

      {data && data.summary.length > 0 && (
        <MetricBand
          cols={Math.min(4, Math.max(2, data.summary.length)) as 2 | 3 | 4}
          className="[&>div>div]:grid-cols-1 sm:[&>div>div]:grid-cols-3"
        >
          {data.summary.map((s) => (
            <MetricTile
              key={s.label}
              label={s.label}
              value={s.value}
              tone={s.tone || 'brand'}
            />
          ))}
        </MetricBand>
      )}

      {!loadError && <div className="px-3.5 sm:px-4 lg:px-6" aria-busy={loading}>
        <DataTableCard className="!mx-0 !my-0">
          <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>{data?.title || '人员业务分析'}</span>
              {loading && Boolean(data) && (
                <RefreshCw className="h-3 w-3 animate-spin text-[#2356D8]" aria-label="刷新中" />
              )}
            </span>
            <span className="tabular-nums text-[11px] text-slate-400">
              {year} 年 · 共 {data?.rows.length ?? 0} 条
            </span>
          </div>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={data?.title || '人员业务报表'}>
            <table className="oa-table w-full min-w-[760px] text-xs [&_tr>:nth-child(2)]:sticky [&_tr>:nth-child(2)]:left-0 [&_tr>:nth-child(2)]:bg-white">
              <thead>
                <tr>
                  <th className="w-12 py-2.5 pl-4 pr-2">#</th>
                  {(data?.columns || []).map((col) => (
                    <th
                      key={col.key}
                      className={`whitespace-nowrap px-3 py-2.5 ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <TableSkeletonRows cols={6} rows={5} />
                ) : (data?.rows || []).length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(2, (data?.columns.length || 5) + 1)} className="py-8">
                      <EmptyState
                        title="暂无匹配的业务记录"
                        action={(deptId !== '全部' || userId !== '全部') && (
                          <button type="button" className="oa-btn-ghost h-8" onClick={() => { setDeptId('全部'); setUserId('全部'); }}>清空筛选</button>
                        )}
                      />
                    </td>
                  </tr>
                ) : (
                  (data?.rows || []).map((row, idx) => (
                    <tr key={`${row.staffName}-${idx}`} className="oa-row">
                      <td className="py-2.5 pl-4 pr-2 font-mono font-semibold tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      {(data?.columns || []).map((col) => {
                        const val = row[col.key];
                        const num = Number(val);
                        const validNum = val !== null && val !== undefined && val !== '' && Number.isFinite(num);
                        if (col.format === 'wan') {
                          return (
                            <td
                              key={col.key}
                              className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900"
                            >
                              {validNum ? `¥${num.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万` : '—'}
                            </td>
                          );
                        }
                        if (col.format === 'pct') {
                          return (
                            <td key={col.key} className="whitespace-nowrap px-3 py-2.5 text-right">
                              {validNum ? (
                                <div className="inline-flex items-center gap-2">
                                  <div className="hidden w-16 sm:block">
                                    <ProgressBar
                                      value={Math.min(100, Math.max(0, num))}
                                      showLabel={false}
                                      widthClass="w-full"
                                      tone={num >= 90 ? 'emerald' : num >= 75 ? 'brand' : 'amber'}
                                    />
                                  </div>
                                  <span
                                    className={`font-semibold tabular-nums ${
                                      num >= 90
                                        ? 'text-[#0F8A5F]'
                                        : num >= 75
                                        ? 'text-[#1D46B8]'
                                        : 'text-[#D97706]'
                                    }`}
                                  >
                                    {num.toFixed(1)}%
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          );
                        }
                        if (col.format === 'signed_pct') {
                          return (
                            <td
                              key={col.key}
                              className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${
                                !validNum ? 'text-slate-400' : num >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                              }`}
                            >
                              {validNum ? `${num >= 0 ? '+' : ''}${num.toFixed(1)}%` : '—'}
                            </td>
                          );
                        }
                        if (col.format === 'count') {
                          return (
                            <td
                              key={col.key}
                              className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums text-slate-800"
                            >
                              {validNum ? num : '—'}
                            </td>
                          );
                        }
                        if (reportType === 'product_line' && col.key === 'deptName' && val) {
                          const parts = String(val)
                            .split('/')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          return (
                            <td key={col.key} className="whitespace-nowrap px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1">
                                {parts.map((part) =>
                                  KNOWN_VENDOR_NAMES.has(part) ? (
                                    <VendorLogo key={part} brand={part} size="xs" variant="pill" />
                                  ) : (
                                    <span
                                      key={part}
                                      className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-600"
                                    >
                                      {part}
                                    </span>
                                  )
                                )}
                              </div>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={col.key}
                            className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-800"
                          >
                            {String(val ?? '—')}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </DataTableCard>
      </div>}
    </div>
  );
};
