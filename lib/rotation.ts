import type { PreferredShift, Rules } from "./types.ts";

/**
 * Rotație strictă:
 * - "weekly": format 8h cu cel puțin două ture (T1+T2 sau T1+T2+N8): o săptămână T1, următoarea T2,
 *   apoi N8 (dacă există), în grupe decalate. Weekendurile și sărbătorile se acoperă cu Z (12h) suplimentar.
 * - "twoOnTwoOff": format 12h fără nopți („Doar Z”): Z, Z, liber, liber, în ciclu continuu.
 */
export type RotationMode = "weekly" | "twoOnTwoOff";
export type RotationShift = "T1" | "T2" | "N8";

export function hasAfternoonShift(rules: Rules): boolean {
  return rules.weekdayAfternoonMax > 0 || rules.weekendAfternoonMax > 0;
}

/** Turele din rotația săptămânală, în ordinea dimineață → după-masă → noapte. */
export function weeklyRotationKinds(rules: Rules): RotationShift[] {
  const kinds: RotationShift[] = ["T1"];
  if (hasAfternoonShift(rules)) kinds.push("T2");
  if (rules.hasNights) kinds.push("N8");
  return kinds;
}

/** Formatul permite rotație strictă (independent de bifa activată). */
export function supportsStrictRotation(rules: Rules): RotationMode | null {
  if (rules.shiftHours === 8 && weeklyRotationKinds(rules).length >= 2) return "weekly";
  if (rules.shiftHours === 12 && !rules.hasNights) return "twoOnTwoOff";
  return null;
}

/** Modul de rotație activ (bifat și suportat de format), altfel null. */
export function rotationMode(rules: Rules): RotationMode | null {
  return rules.strictRotation ? supportsStrictRotation(rules) : null;
}

/** Turele între care alternează o persoană, în funcție de preferința ei. */
export function personRotationKinds(rules: Rules, preferred: PreferredShift): RotationShift[] {
  if (preferred === "Z") return [];
  if (preferred === "T1") return ["T1"];
  if (preferred === "T2") return ["T2"];
  const kinds = weeklyRotationKinds(rules);
  return preferred === "T1T2" ? kinds.filter((k) => k !== "N8") : kinds;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// Luni, 1 ianuarie 2024: ancora absolută a săptămânilor și zilelor (ciclul continuă între luni).
const EPOCH_MONDAY = Date.UTC(2024, 0, 1);

function utcDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Numărul absolut al săptămânii (luni–duminică) față de ancoră. */
export function absoluteWeek(date: Date): number {
  return Math.floor((utcDay(date) - EPOCH_MONDAY) / (7 * DAY_MS));
}

/** Numărul absolut al zilei față de ancoră. */
export function absoluteDay(date: Date): number {
  return Math.round((utcDay(date) - EPOCH_MONDAY) / DAY_MS);
}

export function positiveMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}
