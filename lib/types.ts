export type Shift = "D" | "N" | "C";

export interface StaffMember {
  id: string;
  name: string;
}

/** Map of `${staffId}:${dayIndex}` -> Shift */
export type Schedule = Record<string, Shift>;

export interface Preference {
  unavailable: number[];
  preferred: number[];
  preferredShift: "any" | "D" | "N";
}

/** Map of `${staffId}` -> Preference (scoped per month) */
export type Preferences = Record<string, Preference>;

export interface Rules {
  weekdayDayMin: number;
  weekdayDayMax: number;
  weekendDayMin: number;
  weekendDayMax: number;
  nightMin: number;
  nightMax: number;
  monthlyNights: number;
  weeklyNights: number;
}

export interface Version {
  id: number;
  label: string;
  schedule: Schedule;
}

export interface StaffStats {
  d: number;
  n: number;
  c: number;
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

export interface FullBackupV3 {
  version: 3;
  exportedAt: string;
  staff: StaffMember[];
  rules: Rules;
  activeYear: number;
  activeMonth: number;
  months: Record<string, MonthData>;
}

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

export const DEFAULT_STAFF: StaffMember[] = DEFAULT_STAFF_NAMES.map((name, i) => ({
  id: `staff-${i + 1}`,
  name,
}));

export const DEFAULT_RULES: Rules = {
  weekdayDayMin: 2,
  weekdayDayMax: 3,
  weekendDayMin: 2,
  weekendDayMax: 2,
  nightMin: 1,
  nightMax: 2,
  monthlyNights: 5,
  weeklyNights: 2,
};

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

export function createStaffId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `staff-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `staff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
