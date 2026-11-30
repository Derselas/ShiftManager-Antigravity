import { shiftKey } from "./types.ts";

export interface RestRuleOptions {
  allowConsecutiveDays?: boolean;
}

export function isWorkShift(shift: string | undefined): shift is "Z" | "N" {
  return shift === "Z" || shift === "N";
}

/**
 * Indices are dates on which a shift STARTS. A night starting on date i ends
 * on i+1; i+1 and i+2 must have no working shift. For 12h schedules, consecutive
 * Day shifts (Z->Z) are forbidden; for 8h schedules (`allowConsecutiveDays: true`),
 * consecutive Day shifts are permitted. C (concediu) and L (liber) are rest days.
 */
export function restConflicts(
  read: (index: number) => string | undefined,
  index: number,
  shift: string | undefined,
  options: RestRuleOptions = {},
): number[] {
  if (!isWorkShift(shift)) return [];
  const conflicts = new Set<number>();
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
