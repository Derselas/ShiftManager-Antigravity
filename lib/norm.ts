import { isWorkday } from "./holidays.ts";
import { shiftKey, type Preference, type Rules, type Schedule } from "./types.ts";

export interface PersonNorm {
  workingDays: number;
  workingLeaveDays: number;
  effectiveWorkingDays: number;
  shiftHours: 8 | 12;
  targetShifts: number;
  targetHours: number;
  targetNights: number;
  dayTarget: number;
}

export function countMonthWorkingDays(
  dates: Date[],
  holidays: Record<string, string>,
): number {
  return dates.filter((d) => isWorkday(d, holidays)).length;
}

export function effectivePersonShiftHours(rules: Rules, pref?: Preference): 8 | 12 {
  const ps = pref?.preferredShift;
  if (ps === "T1" || ps === "T2" || ps === "T1T2" || ps === "8h") return 8;
  if (ps === "Z") return 12;
  return rules.shiftHours === 8 ? 8 : 12;
}

export function computePersonNorm(
  dates: Date[],
  holidays: Record<string, string>,
  schedule: Schedule,
  staffId: string,
  rules: Rules,
  monthWorkingDays?: number,
  pref?: Preference,
): PersonNorm {
  const workingDays = monthWorkingDays ?? countMonthWorkingDays(dates, holidays);
  let workingLeaveDays = 0;
  for (let i = 0; i < dates.length; i++) {
    const code = schedule[shiftKey(staffId, i)];
    if ((code === "C" || code === "R") && isWorkday(dates[i], holidays)) {
      workingLeaveDays++;
    }
  }
  const shiftHours = effectivePersonShiftHours(rules, pref);
  const effectiveWorkingDays = Math.max(0, workingDays - workingLeaveDays);
  const targetShifts = Math.round((effectiveWorkingDays * 8) / shiftHours);
  const targetHours = targetShifts * shiftHours;

  const ps = pref?.preferredShift;
  const noNightsForPerson =
    (!rules.hasNights && ps !== "8h") ||
    ps === "Z" ||
    ps === "T1" ||
    ps === "T2" ||
    ps === "T1T2";

  const targetNights = noNightsForPerson
    ? 0
    : workingLeaveDays === 0
      ? Math.min(rules.monthlyNights, targetShifts)
      : Math.min(
          rules.monthlyNights,
          targetShifts,
          Math.round((rules.monthlyNights * effectiveWorkingDays) / Math.max(1, workingDays)),
        );
  const dayTarget = Math.max(0, targetShifts - targetNights);

  return {
    workingDays,
    workingLeaveDays,
    effectiveWorkingDays,
    shiftHours,
    targetShifts,
    targetHours,
    targetNights,
    dayTarget,
  };
}
