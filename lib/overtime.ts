import { holidayMapWithNextYear, iso, isWorkday, monthDays } from "./holidays.ts";
import { shiftKey, type Schedule } from "./types.ts";

/** Ore suplimentare câștigate pentru fiecare tură Z (12h) lucrată într-o sărbătoare legală. */
export const HOLIDAY_Z_HOURS = 12;
/** Ore recuperate pentru fiecare zi de liber compensator (R) într-o zi lucrătoare. */
export const RECOVERY_DAY_HOURS = 8;

/** Indexul (0-based) zilelor din lună care sunt sărbători legale. */
export function holidayDayIndexes(year: number, month: number): number[] {
  const holidays = holidayMapWithNextYear(year);
  return monthDays(year, month)
    .map((d, i) => (holidays[iso(d.getFullYear(), d.getMonth(), d.getDate())] ? i : -1))
    .filter((i) => i >= 0);
}

export interface MonthOvertime {
  earned: number;
  recovered: number;
}

/**
 * Ore suplimentare ale unei persoane într-o lună: Z lucrat în sărbători legale (câștigate)
 * și zile R în zile lucrătoare (recuperate). Se apelează doar pentru personal pe format 8h.
 */
export function monthOvertime(
  schedule: Schedule,
  staffId: string,
  year: number,
  month: number,
): MonthOvertime {
  const holidays = holidayMapWithNextYear(year);
  let earned = 0;
  let recovered = 0;
  monthDays(year, month).forEach((d, i) => {
    const code = schedule[shiftKey(staffId, i)];
    if (code === "Z" && holidays[iso(d.getFullYear(), d.getMonth(), d.getDate())]) {
      earned += HOLIDAY_Z_HOURS;
    } else if (code === "R" && isWorkday(d, holidays)) {
      recovered += RECOVERY_DAY_HOURS;
    }
  });
  return { earned, recovered };
}
