export type Shift = "Z" | "N" | "C" | "L";

export type CategoryColor = "blue" | "green" | "lightblue" | "violet" | "amber" | "rose";

export interface Rules {
  shiftHours: 8 | 12;
  hasNights: boolean;
  allowConsecutiveDays: boolean;
  weekdayDayMin: number;
  weekdayDayMax: number;
  weekendDayMin: number;
  weekendDayMax: number;
  nightMin: number;
  nightMax: number;
  monthlyNights: number;
  weeklyNights: number;
}

export interface StaffCategory {
  id: string;
  name: string;
  color: CategoryColor;
  rules: Rules;
}

export interface StaffMember {
  id: string;
  name: string;
  categoryId: string;
}

/** Map of `${staffId}:${dayIndex}` -> Shift */
export type Schedule = Record<string, Shift>;

export interface Preference {
  unavailable: number[];
  preferred: number[];
  preferredShift: "any" | "Z" | "N";
}

/** Map of `${staffId}` -> Preference (scoped per month) */
export type Preferences = Record<string, Preference>;

export interface Version {
  id: number;
  label: string;
  schedule: Schedule;
}

export interface StaffStats {
  z: number;
  n: number;
  c: number;
  l: number;
  workingLeaveDays: number;
  premium: number;
  total: number;
  targetShifts: number;
  targetHours: number;
  targetNights: number;
  diff: number;
}

export interface DayCoverage {
  dayIndex: number;
  d: number;
  n: number;
  minD: number;
  maxD: number;
  minN: number;
  maxN: number;
  dayOk: boolean;
  nightOk: boolean;
}

export interface ValidationResult {
  warnings: string[];
  cellWarnings: Record<string, string[]>;
  stats: Record<string, StaffStats>;
  dayCoverage: DayCoverage[];
  premiumSpread: number;
}

export interface MonthData {
  schedule: Schedule;
  prefs: Preferences;
  versions: Version[];
}

export interface FullBackupV4 {
  version: 4;
  exportedAt: string;
  categories: StaffCategory[];
  staff: StaffMember[];
  activeYear: number;
  activeMonth: number;
  months: Record<string, MonthData>;
}

export const RULES_12H_FULL: Rules = {
  shiftHours: 12,
  hasNights: true,
  allowConsecutiveDays: false,
  weekdayDayMin: 2,
  weekdayDayMax: 3,
  weekendDayMin: 2,
  weekendDayMax: 2,
  nightMin: 1,
  nightMax: 2,
  monthlyNights: 5,
  weeklyNights: 2,
};

export const RULES_12H_INFIRMIERE: Rules = {
  shiftHours: 12,
  hasNights: true,
  allowConsecutiveDays: false,
  weekdayDayMin: 1,
  weekdayDayMax: 2,
  weekendDayMin: 1,
  weekendDayMax: 2,
  nightMin: 1,
  nightMax: 1,
  monthlyNights: 4,
  weeklyNights: 2,
};

export const RULES_8H_DAY_ONLY: Rules = {
  shiftHours: 8,
  hasNights: false,
  allowConsecutiveDays: true,
  weekdayDayMin: 2,
  weekdayDayMax: 3,
  weekendDayMin: 1,
  weekendDayMax: 1,
  nightMin: 0,
  nightMax: 0,
  monthlyNights: 0,
  weeklyNights: 0,
};

export const DEFAULT_RULES: Rules = RULES_12H_FULL;

export const DEFAULT_CATEGORIES: StaffCategory[] = [
  {
    id: "cat-asistenti",
    name: "Asistenți medicali",
    color: "blue",
    rules: { ...RULES_12H_FULL },
  },
  {
    id: "cat-infirmiere",
    name: "Infirmiere și brancardieri",
    color: "green",
    rules: { ...RULES_12H_INFIRMIERE },
  },
  {
    id: "cat-ingrijitoare",
    name: "Îngrijitoare",
    color: "lightblue",
    rules: { ...RULES_8H_DAY_ONLY },
  },
];

export const DEFAULT_STAFF_NAMES = [
  "Camelia",
  "Erika Bock",
  "Eniko",
  "Maria",
  "Katalin",
  "Maier",
  "Raul",
  "Erica Pop",
];

export const DEFAULT_STAFF: StaffMember[] = [
  ...DEFAULT_STAFF_NAMES.map((name, i) => ({
    id: `staff-${i + 1}`,
    name,
    categoryId: "cat-asistenti",
  })),
  { id: "staff-inf-1", name: "Ioana M.", categoryId: "cat-infirmiere" },
  { id: "staff-inf-2", name: "Vasile B.", categoryId: "cat-infirmiere" },
  { id: "staff-inf-3", name: "Elena D.", categoryId: "cat-infirmiere" },
  { id: "staff-inf-4", name: "Marius P.", categoryId: "cat-infirmiere" },
  { id: "staff-inf-5", name: "Doina S.", categoryId: "cat-infirmiere" },
  { id: "staff-ing-1", name: "Rodica C.", categoryId: "cat-ingrijitoare" },
  { id: "staff-ing-2", name: "Livia T.", categoryId: "cat-ingrijitoare" },
  { id: "staff-ing-3", name: "Mariana V.", categoryId: "cat-ingrijitoare" },
];

export const EMPTY_PREFERENCE: Preference = {
  unavailable: [],
  preferred: [],
  preferredShift: "any",
};

export function shiftKey(staffId: string, dayIndex: number): string {
  return `${staffId}:${dayIndex}`;
}

export function monthKey(year: number, month: number): string {
  return `${year}-${month}`;
}

export function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createStaffId(): string {
  return createId("staff");
}

export function createCategoryId(): string {
  return createId("cat");
}

export function normalizeRules(partial?: Partial<Rules>): Rules {
  const merged: Rules = { ...DEFAULT_RULES, ...(partial ?? {}) };
  merged.shiftHours = merged.shiftHours === 8 ? 8 : 12;
  merged.hasNights = Boolean(merged.hasNights);
  merged.allowConsecutiveDays = Boolean(merged.allowConsecutiveDays);
  if (!merged.hasNights) {
    merged.nightMin = 0;
    merged.nightMax = 0;
    merged.monthlyNights = 0;
    merged.weeklyNights = 0;
  }
  return merged;
}
