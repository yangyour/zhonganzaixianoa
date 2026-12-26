/**
 * 统一动态日期时间工具，消除业务操作与月历中的静态硬编码日期
 */
export function getTodayStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNowDateTimeStr(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${getTodayStr(date)} ${hh}:${mm}:${ss}`;
}

export function getNowMinuteStr(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${getTodayStr(date)} ${hh}:${mm}`;
}

export function getCurrentYearMonth(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export interface MonthDayCell {
  day: number;
  dateStr: string;
  weekday: number; // 0=周日 .. 6=周六
  isWeekend: boolean;
  isFuture: boolean;
  isToday: boolean;
}

/**
 * 动态计算任意 YYYY-MM 月份的完整日历数组（支持闰年 2 月及大小月）
 */
export function getMonthCalendarDays(yearMonth: string, referenceDate: Date = new Date()): MonthDayCell[] {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr) || referenceDate.getFullYear();
  const month = Number(mStr) || referenceDate.getMonth() + 1;
  const daysInMonth = new Date(year, month, 0).getDate();
  const todayKey = getTodayStr(referenceDate);

  const cells: MonthDayCell[] = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const d = new Date(year, month - 1, day);
    const weekday = d.getDay();
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({
      day,
      dateStr,
      weekday,
      isWeekend: weekday === 0 || weekday === 6,
      isFuture: dateStr > todayKey,
      isToday: dateStr === todayKey,
    });
  }
  return cells;
}
