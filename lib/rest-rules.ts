import { shiftKey } from "./types.ts";

export interface RestRuleOptions {
  shiftHours?: 8 | 12;
  allowConsecutiveDays?: boolean;
}

export function isWorkShift(shift: string | undefined): shift is "Z" | "T1" | "T2" | "N" {
  return shift === "Z" || shift === "T1" || shift === "T2" || shift === "N";
}

/**
 * Rest rules:
 * - 12h mode (Z 07-19, N 19-07):
 *   - No consecutive Z->Z (unless allowConsecutiveDays is true)
 *   - After N on day i, days i+1 and i+2 must have no working shift (v1.1 rule)
 * - 8h 3-shift mode (T1 07-15, T2 15-23, N 23-07):
 *   - T2 (ends 23:00) cannot be followed by T1 (starts 07:00 next day, only 8h rest)
 *   - After N (ends 07:00 next day), day i+1 must have no working shift (min 24h rest)
 *   - C (concediu) and L (liber) are always rest days.
 */
export function restConflicts(
  read: (index: number) => string | undefined,
  index: number,
  shift: string | undefined,
  options: RestRuleOptions = {},
): number[] {
  if (!isWorkShift(shift)) return [];
  const is8h = options.shiftHours === 8 || shift === "T1" || shift === "T2";
  const conflicts = new Set<number>();

  if (is8h) {
    // T2 (15-23) -> T1 (07-15) gives only 8h rest (<12h legal minimum)
    if (shift === "T1" && read(index - 1) === "T2") conflicts.add(index - 1);
    if (shift === "T2" && read(index + 1) === "T1") conflicts.add(index + 1);

    // After an 8h night (23-07), next day (i+1) must be free of work shifts
    if (read(index - 1) === "N") conflicts.add(index - 1);
    if (shift === "N" && isWorkShift(read(index + 1))) conflicts.add(index + 1);

    // If consecutive days are explicitly disallowed even in 8h mode
    if (!options.allowConsecutiveDays && (shift === "T1" || shift === "T2" || shift === "Z")) {
      const prev = read(index - 1);
      const next = read(index + 1);
      if (prev === "T1" || prev === "T2" || prev === "Z") conflicts.add(index - 1);
      if (next === "T1" || next === "T2" || next === "Z") conflicts.add(index + 1);
    }
    return [...conflicts];
  }

  // 12h mode
  if (shift === "Z" && !options.allowConsecutiveDays) {
    if (read(index - 1) === "Z") conflicts.add(index - 1);
    if (read(index + 1) === "Z") conflicts.add(index + 1);
  }
  for (const offset of [1, 2]) {
    if (read(index - offset) === "N") conflicts.add(index - offset);
    if (shift === "N" && isWorkShift(read(index + offset))) {
      conflicts.add(index + offset);
    }
  }
  return [...conflicts];
}

export function staffShiftReader(
  schedule: Record<string, string>,
  previous: Record<string, string>,
  following: Record<string, string>,
  staffId: string,
  days: number,
  previousDays: number,
): (index: number) => string | undefined {
  return (index: number) => {
    if (index < 0) return previous[shiftKey(staffId, previousDays + index)];
    if (index >= days) return following[shiftKey(staffId, index - days)];
    return schedule[shiftKey(staffId, index)];
  };
}
