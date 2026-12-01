import type { Rules } from "./types.ts";

/** Perechi minim/maxim de acoperire care trebuie să rămână consecvente (min ≤ max). */
export const COVERAGE_PAIRS = [
  ["weekdayDayMin", "weekdayDayMax"],
  ["weekendDayMin", "weekendDayMax"],
  ["weekdayAfternoonMin", "weekdayAfternoonMax"],
  ["weekendAfternoonMin", "weekendAfternoonMax"],
  ["nightMin", "nightMax"],
] as const;

/** Limita superioară a unei valori de acoperire din „Reguli” (secții mari). */
export const MAX_COVERAGE_VALUE = 60;

/**
 * Setează o valoare numerică de reguli și păstrează minimul ≤ maximul: dacă urci un minim peste
 * maxim, maximul îl urmează; dacă cobori un maxim sub minim, minimul coboară odată cu el.
 */
export function setRuleValue(rules: Rules, key: keyof Rules, rawValue: number): Rules {
  const value = Math.max(0, Math.min(MAX_COVERAGE_VALUE, Number.isFinite(rawValue) ? rawValue : 0));
  const next: Rules = { ...rules, [key]: value };
  for (const [minKey, maxKey] of COVERAGE_PAIRS) {
    if (key === minKey && next[minKey] > next[maxKey]) next[maxKey] = next[minKey];
    if (key === maxKey && next[maxKey] < next[minKey]) next[minKey] = next[maxKey];
  }
  return next;
}

/** Corectează orice pereche cu minim > maxim (ex. date importate sau salvate înainte de validare). */
export function reconcileCoverage(rules: Rules): Rules {
  const next: Rules = { ...rules };
  for (const [minKey, maxKey] of COVERAGE_PAIRS) {
    if (next[minKey] > next[maxKey]) next[maxKey] = next[minKey];
  }
  return next;
}
