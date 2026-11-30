export interface DayCell {
  date: Date;
  isoDate: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isNextMonth: boolean;
  isToday: boolean;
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
 * Builds a 5- or 6-week monthly grid.
 * When viewing the current month near month-end (fewer than 7 days left),
 * ensures at least one full week of the next month is visible for upcoming context.
 */
export function buildMonthGrid(
  viewYear: number,
  viewMonth: number,
  firstDayOfWeek: 0 | 1,
  now: Date = new Date()
): DayCell[] {
  const today = startOfDay(now);
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const lastOfMonth = new Date(viewYear, viewMonth + 1, 0);

  const startOffset = (firstOfMonth.getDay() - firstDayOfWeek + 7) % 7;
  const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);

  const totalDaysInMonth = lastOfMonth.getDate();
  const minCells = startOffset + totalDaysInMonth;
  let weeks = Math.ceil(minCells / 7);

  // If viewing the current month and near the end of the month, ensure next week's days are shown
  const isViewingCurrentMonth =
    viewYear === today.getFullYear() && viewMonth === today.getMonth();
  const daysRemaining = totalDaysInMonth - today.getDate();
  const trailingDaysInLastRow = (7 - (minCells % 7)) % 7;

  if (isViewingCurrentMonth && daysRemaining < 7 && trailingDaysInLastRow < 4 && weeks < 6) {
    weeks += 1;
  }

  const totalCells = weeks * 7;
  const cells: DayCell[] = [];
  const nextMonthIndex = (viewMonth + 1) % 12;

  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    const normalized = startOfDay(cellDate);
    const isCurrentMonth =
      cellDate.getMonth() === viewMonth && cellDate.getFullYear() === viewYear;
    const isNextMonth =
      (cellDate.getMonth() === nextMonthIndex &&
        (cellDate.getFullYear() === viewYear ||
          (viewMonth === 11 && cellDate.getFullYear() === viewYear + 1)));

    const isToday = normalized.getTime() === today.getTime();
    const isPast = normalized.getTime() < today.getTime();
    const isUpcoming = normalized.getTime() > today.getTime();

    const monthLabel =
      cellDate.getDate() === 1 && !isCurrentMonth
        ? cellDate.toLocaleDateString("en-US", { month: "short" })
        : undefined;

    cells.push({
      date: normalized,
      isoDate: toIsoDate(normalized),
      dayNumber: cellDate.getDate(),
      isCurrentMonth,
      isNextMonth,
      isToday,
      isPast,
      isUpcoming,
      monthLabel,
    });
  }

  return cells;
}

export function getWeekdayLabels(firstDayOfWeek: 0 | 1): string[] {
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  if (firstDayOfWeek === 1) {
    return [...labels.slice(1), labels[0]];
  }
  return labels;
}
