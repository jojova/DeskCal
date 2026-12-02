export interface DayCell {
  date: Date;
  isoDate: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isNextMonth: boolean;
  isToday: boolean;
  isTomorrow: boolean;
  isPast: boolean;
  isUpcoming: boolean;
  monthLabel?: string;
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Builds a rolling N-week grid anchored to the current week (+ weekOffset weeks).
 * Week 0 is the current week; scrolling or stepping backward reveals past weeks.
 */
export function buildRollingWeeksGrid(
  weekOffset: number,
  totalWeeks: number,
  firstDayOfWeek: 0 | 1,
  now: Date = new Date()
): DayCell[] {
  const today = startOfDay(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const currentWeekStartOffset = (today.getDay() - firstDayOfWeek + 7) % 7;

  const gridStart = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - currentWeekStartOffset + weekOffset * 7
  );

  const totalCells = totalWeeks * 7;
  const cells: DayCell[] = [];

  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    const normalized = startOfDay(cellDate);
    const isToday = normalized.getTime() === today.getTime();
    const isTomorrow = normalized.getTime() === tomorrow.getTime();
    const isPast = normalized.getTime() < today.getTime();
    const isUpcoming = normalized.getTime() > today.getTime();
    const isCurrentMonth =
      cellDate.getMonth() === today.getMonth() &&
      cellDate.getFullYear() === today.getFullYear();

    // Show short month label on the 1st of any month or on the very first cell
    const monthLabel =
      cellDate.getDate() === 1 || i === 0
        ? cellDate.toLocaleDateString("en-US", { month: "short" })
        : undefined;

    cells.push({
      date: normalized,
      isoDate: toIsoDate(normalized),
      dayNumber: cellDate.getDate(),
      isCurrentMonth,
      isNextMonth: !isCurrentMonth && isUpcoming,
      isToday,
      isTomorrow,
      isPast,
      isUpcoming,
      monthLabel,
    });
  }

  return cells;
}

export function buildSingleDayCell(dayOffset: number, now: Date = new Date()): DayCell {
  const today = startOfDay(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const target = new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset);
  const normalized = startOfDay(target);
  return {
    date: normalized,
    isoDate: toIsoDate(normalized),
    dayNumber: target.getDate(),
    isCurrentMonth:
      target.getMonth() === today.getMonth() && target.getFullYear() === today.getFullYear(),
    isNextMonth: false,
    isToday: normalized.getTime() === today.getTime(),
    isTomorrow: normalized.getTime() === tomorrow.getTime(),
    isPast: normalized.getTime() < today.getTime(),
    isUpcoming: normalized.getTime() > today.getTime(),
    monthLabel: target.toLocaleDateString("en-US", { month: "short" }),
  };
}

export function buildMonthGrid(
  monthOffset: number,
  firstDayOfWeek: 0 | 1,
  now: Date = new Date()
): DayCell[] {
  const today = startOfDay(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const targetMonthStart = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const targetMonth = targetMonthStart.getMonth();
  const targetYear = targetMonthStart.getFullYear();

  const startOffset = (targetMonthStart.getDay() - firstDayOfWeek + 7) % 7;
  const gridStart = new Date(targetYear, targetMonth, 1 - startOffset);

  const monthEnd = new Date(targetYear, targetMonth + 1, 0);
  const endOffset = (firstDayOfWeek + 6 - monthEnd.getDay() + 7) % 7;
  const gridEnd = new Date(targetYear, targetMonth + 1, endOffset);

  const totalDays = Math.round((gridEnd.getTime() - gridStart.getTime()) / 86_400_000) + 1;
  const cells: DayCell[] = [];

  for (let i = 0; i < totalDays; i++) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    const normalized = startOfDay(cellDate);
    const isToday = normalized.getTime() === today.getTime();
    const isTomorrow = normalized.getTime() === tomorrow.getTime();
    const isPast = normalized.getTime() < today.getTime();
    const isUpcoming = normalized.getTime() > today.getTime();
    const isCurrentMonth =
      cellDate.getMonth() === targetMonth && cellDate.getFullYear() === targetYear;
    const monthLabel =
      cellDate.getDate() === 1 || i === 0
        ? cellDate.toLocaleDateString("en-US", { month: "short" })
        : undefined;

    cells.push({
      date: normalized,
      isoDate: toIsoDate(normalized),
      dayNumber: cellDate.getDate(),
      isCurrentMonth,
      isNextMonth: !isCurrentMonth && isUpcoming,
      isToday,
      isTomorrow,
      isPast,
      isUpcoming,
      monthLabel,
    });
  }

  return cells;
}

export function formatMonthHeader(monthOffset: number, now: Date = new Date()): string {
  const target = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  return target.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function formatGridHeader(cells: DayCell[]): string {
  if (cells.length === 0) return "";
  const first = cells[0].date;
  const last = cells[cells.length - 1].date;
  const sameMonth =
    first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();

  if (sameMonth) {
    return first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }

  const sameYear = first.getFullYear() === last.getFullYear();
  if (sameYear) {
    const m1 = first.toLocaleDateString("en-US", { month: "short" });
    const m2 = last.toLocaleDateString("en-US", { month: "short" });
    return `${m1} – ${m2} ${first.getFullYear()}`;
  }

  const m1 = first.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  const m2 = last.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  return `${m1} – ${m2}`;
}

export function parseMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const parts = hhmm.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return Math.max(0, Math.min(24 * 60, h * 60 + m));
}

export function isEventCompleted(
  ev: { allDay: boolean; startTime?: string | null; endTime?: string | null },
  isPastDay: boolean,
  isToday: boolean,
  nowMinutes: number
): boolean {
  if (isPastDay) return true;
  if (!isToday || ev.allDay) return false;
  const startMin = parseMinutes(ev.startTime);
  if (startMin === null) return false;
  const parsedEnd = parseMinutes(ev.endTime);
  const endMin = parsedEnd !== null && parsedEnd > startMin ? parsedEnd : Math.min(24 * 60, startMin + 30);
  return endMin <= nowMinutes;
}

export function getWeekdayLabels(firstDayOfWeek: 0 | 1): string[] {
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  if (firstDayOfWeek === 1) {
    return [...labels.slice(1), labels[0]];
  }
  return labels;
}
