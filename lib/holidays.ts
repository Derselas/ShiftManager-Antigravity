import type { Shift } from "./types.ts";

export const MONTHS = [
  "Ianuarie",
  "Februarie",
  "Martie",
  "Aprilie",
  "Mai",
  "Iunie",
  "Iulie",
  "August",
  "Septembrie",
  "Octombrie",
  "Noiembrie",
  "Decembrie",
];

export const DAYS = ["Du", "Lu", "Ma", "Mi", "Jo", "Vi", "Sâ"];

export function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function monthDays(year: number, month: number): Date[] {
  const count = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => new Date(year, month, i + 1));
}

export function orthodoxEaster(year: number): Date {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const m = Math.floor((d + e + 114) / 31) - 1;
  const day = ((d + e + 114) % 31) + 1;
  const date = new Date(year, m, day);
  date.setDate(date.getDate() + 13);
  return date;
}

export function holidayMap(year: number): Record<string, string> {
  const h: Record<string, string> = {};
  const add = (m: number, d: number, name: string) => {
    h[iso(year, m - 1, d)] = name;
  };
  add(1, 1, "Anul Nou");
  add(1, 2, "A doua zi de Anul Nou");
  add(1, 6, "Boboteaza");
  add(1, 7, "Sf. Ioan");
  add(1, 24, "Unirea Principatelor");
  add(5, 1, "Ziua Muncii");
  add(6, 1, "Ziua Copilului");
  add(8, 15, "Adormirea Maicii Domnului");
  add(11, 30, "Sf. Andrei");
  add(12, 1, "Ziua Națională");
  add(12, 25, "Crăciunul");
  add(12, 26, "A doua zi de Crăciun");

  const easter = orthodoxEaster(year);
  const movable: [number, string][] = [
    [-2, "Vinerea Mare"],
    [0, "Paștele Ortodox"],
    [1, "A doua zi de Paște"],
    [49, "Rusaliile"],
    [50, "A doua zi de Rusalii"],
  ];
  for (const [offset, name] of movable) {
    const x = new Date(easter);
    x.setDate(x.getDate() + offset);
    h[iso(x.getFullYear(), x.getMonth(), x.getDate())] = name;
  }
  return h;
}

/**
 * Includes both `year` and `year + 1` so night shifts on December 31
 * (19:00–07:00) accurately recognize January 1 (Anul Nou) as a legal holiday.
 */
export function holidayMapWithNextYear(year: number): Record<string, string> {
  return { ...holidayMap(year), ...holidayMap(year + 1) };
}

export function weekKey(date: Date): string {
  const x = new Date(date);
  const d = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - d);
  return iso(x.getFullYear(), x.getMonth(), x.getDate());
}

export function isSpecialMoment(date: Date, holidays: Record<string, string>): boolean {
  const day = date.getDay();
  return day === 6 || day === 0 || Boolean(holidays[iso(date.getFullYear(), date.getMonth(), date.getDate())]);
}

export function isWorkday(date: Date, holidays: Record<string, string>): boolean {
  const day = date.getDay();
  return day > 0 && day < 6 && !holidays[iso(date.getFullYear(), date.getMonth(), date.getDate())];
}

/**
 * Exact minute-level calculation of weekend/holiday hours for a single shift.
 * For repeated lookups in a month, prefer `buildPremiumTable`.
 */
export function computePremiumHours(
  date: Date,
  shift: Shift | undefined,
  holidays: Record<string, string>,
  dayShiftHours: 8 | 12 = 12,
): number {
  if (shift !== "Z" && shift !== "N") return 0;
  const start = new Date(date);
  start.setHours(shift === "Z" ? 7 : 19, 0, 0, 0);
  const totalMinutes = shift === "Z" ? dayShiftHours * 60 : 720;
  let minutes = 0;
  for (let i = 0; i < totalMinutes; i++) {
    const x = new Date(start.getTime() + i * 60000 + 30000);
    if (isSpecialMoment(x, holidays)) minutes++;
  }
  return Math.round((minutes / 60) * 100) / 100;
}

export interface PremiumTable {
  Z: number[];
  N: number[];
}

/**
 * Precomputes exact premium hours once per month (31×2 entries) so generator
 * sorting and fairness swap loops run in O(1) instead of 720 Date allocations per call.
 */
export function buildPremiumTable(
  dates: Date[],
  holidays: Record<string, string>,
  dayShiftHours: 8 | 12 = 12,
): PremiumTable {
  return {
    Z: dates.map((d) => computePremiumHours(d, "Z", holidays, dayShiftHours)),
    N: dates.map((d) => computePremiumHours(d, "N", holidays, dayShiftHours)),
  };
}

export function lookupPremiumHours(
  table: PremiumTable,
  dayIndex: number,
  shift: Shift | undefined,
): number {
  if (shift === "Z") return table.Z[dayIndex] ?? 0;
  if (shift === "N") return table.N[dayIndex] ?? 0;
  return 0;
}

export function parseDays(value: string, max: number): number[] {
  return [
    ...new Set(
      value
        .split(/[,; ]+/)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= max),
    ),
  ].sort((a, b) => a - b);
}
