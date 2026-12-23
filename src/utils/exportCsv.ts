import { getTodayStr } from './date';

/**
 * 防止 Excel 打开 CSV 时触发公式注入（=, +, -, @, \t, \r 前缀中和）
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportSafeCsv(
  filenameBase: string,
  headers: string[],
  rows: unknown[][]
): void {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  const blob = new Blob(['\uFEFF' + [headerLine, ...dataLines].join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${filenameBase}_${getTodayStr()}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // 延迟释放 ObjectURL，兼容异步浏览器下载管理器
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}
