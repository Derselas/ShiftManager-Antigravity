import { shiftKey, type Schedule, type Shift } from "./types.ts";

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
export interface PremiumSplit {
  /** Ore de weekend/sărbătoare în ziua în care începe tura. */
  before: number;
  /** Ore de weekend/sărbătoare după miezul nopții (ziua următoare). */
  after: number;
}

export function computePremiumHours(
  date: Date,
  shift: Shift | undefined,
  holidays: Record<string, string>,
): number {
  const { before, after } = computePremiumSplit(date, shift, holidays);
  return Math.round((before + after) * 100) / 100;
}

/**
 * Ca `computePremiumHours`, dar separă orele din ziua începerii turei de cele de după
 * miezul nopții (ziua următoare), pentru a le număra în luna corectă.
 */
export function computePremiumSplit(
  date: Date,
  shift: Shift | undefined,
  holidays: Record<string, string>,
): PremiumSplit {
  if (shift !== "Z" && shift !== "N" && shift !== "T1" && shift !== "T2" && shift !== "N8") {
    return { before: 0, after: 0 };
  }
  const start = new Date(date);
  let startHour = 7;
  let totalMinutes = 720;
  if (shift === "Z") {
    startHour = 7;
    totalMinutes = 720;
  } else if (shift === "N") {
    startHour = 19;
    totalMinutes = 720;
  } else if (shift === "T1") {
    startHour = 7;
    totalMinutes = 480;
  } else if (shift === "T2") {
    startHour = 14;
    totalMinutes = 480;
  } else if (shift === "N8") {
    // 22:00–07:00 (counted as 8h paid night shift, 22:00–06:00 window)
    startHour = 22;
    totalMinutes = 480;
  }
  start.setHours(startHour, 0, 0, 0);
  let beforeMinutes = 0;
  let afterMinutes = 0;
  const startDay = start.getDate();
  for (let i = 0; i < totalMinutes; i++) {
    const x = new Date(start.getTime() + i * 60000 + 30000);
    if (!isSpecialMoment(x, holidays)) continue;
    if (x.getDate() === startDay) beforeMinutes++;
    else afterMinutes++;
  }
  return {
    before: Math.round((beforeMinutes / 60) * 100) / 100,
    after: Math.round((afterMinutes / 60) * 100) / 100,
  };
}

export interface PremiumTable {
  Z: number[];
  N: number[];
  T1: number[];
  T2: number[];
  N8: number[];
}

/**
 * Precomputes exact premium hours once per month so generator
 * sorting and fairness swap loops run in O(1).
 *
 * Orele se numără după data calendaristică: pentru o noapte care începe în ultima zi a
 * lunii, tabelul conține doar orele din acea zi; orele de după miezul nopții aparțin
 * lunii următoare (vezi `carryInPremium`).
 */
export function buildPremiumTable(
  dates: Date[],
  holidays: Record<string, string>,
): PremiumTable {
  const lastIndex = dates.length - 1;
  const overnight = (shift: Shift) =>
    dates.map((d, i) => {
      const split = computePremiumSplit(d, shift, holidays);
      return i === lastIndex ? split.before : Math.round((split.before + split.after) * 100) / 100;
    });
  return {
    Z: dates.map((d) => computePremiumHours(d, "Z", holidays)),
    N: overnight("N"),
    T1: dates.map((d) => computePremiumHours(d, "T1", holidays)),
    T2: dates.map((d) => computePremiumHours(d, "T2", holidays)),
    N8: overnight("N8"),
  };
}

const premiumTableCache = new Map<string, PremiumTable>();

/** Tabel de ore de sărbătoare pentru o lună (0–11), păstrat în memorie pentru reutilizare. */
export function monthPremiumTable(year: number, month: number): PremiumTable {
  const key = `${year}-${month}`;
  let table = premiumTableCache.get(key);
  if (!table) {
    table = buildPremiumTable(monthDays(year, month), holidayMapWithNextYear(year));
    premiumTableCache.set(key, table);
  }
  return table;
}

/**
 * Ore de sărbătoare/weekend care cad în luna curentă din noaptea începută în ultima zi a
 * lunii anterioare (ex.: noaptea de 31 dec. → 1 ian.).
 */
export function carryInPremium(
  previous: Schedule,
  staffId: string,
  year: number,
  month: number,
): number {
  const lastPrevDay = new Date(year, month, 0);
  const shift = previous[shiftKey(staffId, lastPrevDay.getDate() - 1)];
  if (shift !== "N" && shift !== "N8") return 0;
  return computePremiumSplit(lastPrevDay, shift, holidayMapWithNextYear(lastPrevDay.getFullYear()))
    .after;
}

/** Total ore de sărbătoare/weekend ale persoanei în luna anterioară (după data orelor). */
export function previousMonthPremium(
  previous: Schedule,
  staffId: string,
  year: number,
  month: number,
): number {
  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const days = new Date(prevYear, prevMonth + 1, 0).getDate();
  let total = 0;
  let table: PremiumTable | undefined;
  for (let i = 0; i < days; i++) {
    const shift = previous[shiftKey(staffId, i)];
    if (!shift) continue;
    table ??= monthPremiumTable(prevYear, prevMonth);
    total += lookupPremiumHours(table, i, shift);
  }
  return Math.round(total * 100) / 100;
}

export function lookupPremiumHours(
  table: PremiumTable,
  dayIndex: number,
  shift: Shift | undefined,
): number {
  if (shift === "Z") return table.Z[dayIndex] ?? 0;
  if (shift === "N") return table.N[dayIndex] ?? 0;
  if (shift === "T1") return table.T1[dayIndex] ?? 0;
  if (shift === "T2") return table.T2[dayIndex] ?? 0;
  if (shift === "N8") return table.N8[dayIndex] ?? 0;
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
