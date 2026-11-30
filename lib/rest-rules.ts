import { shiftKey } from "./types.ts";

export function isWorkShift(shift: string | undefined): shift is "D" | "N" {
  return shift === "D" || shift === "N";
}

/**
 * Indices are dates on which a shift STARTS. A night starting on date i ends
 * on i+1; i+1 and i+2 must have no working shift. Readers may include adjacent
 * months so the same rule applies at month/year boundaries.
 */
export function restConflicts(
  read: (index: number) => string | undefined,
  index: number,
  shift: string | undefined,
): number[] {
  if (!isWorkShift(shift)) return [];
  const conflicts = new Set<number>();
  if (shift === "D") {
    if (read(index - 1) === "D") conflicts.add(index - 1);
    if (read(index + 1) === "D") conflicts.add(index + 1);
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
