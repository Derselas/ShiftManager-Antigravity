import { isWorkday } from "./holidays.ts";
import { shiftKey, type Preference, type Rules, type Schedule } from "./types.ts";

export interface PersonNorm {
  workingDays: number;
  workingLeaveDays: number;
  effectiveWorkingDays: number;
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
    if (schedule[shiftKey(staffId, i)] === "C" && isWorkday(dates[i], holidays)) {
      workingLeaveDays++;
    }
  }
  const shiftHours = rules.shiftHours === 8 ? 8 : 12;
  const effectiveWorkingDays = Math.max(0, workingDays - workingLeaveDays);
  const targetShifts = Math.round((effectiveWorkingDays * 8) / shiftHours);
  const targetHours = targetShifts * shiftHours;

  const noNightsForPerson =
    !rules.hasNights ||
    pref?.preferredShift === "Z" ||
    pref?.preferredShift === "T1" ||
    pref?.preferredShift === "T2";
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
    targetShifts,
    targetHours,
    targetNights,
    dayTarget,
  };
}
