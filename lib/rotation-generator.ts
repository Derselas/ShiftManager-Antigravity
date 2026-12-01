import { holidayMapWithNextYear, isWorkday, monthDays } from "./holidays.ts";
import { effectivePersonShiftHours } from "./norm.ts";
import { HOLIDAY_Z_HOURS } from "./overtime.ts";
import { restConflicts, staffShiftReader } from "./rest-rules.ts";
import {
  absoluteDay,
  absoluteWeek,
  personRotationKinds,
  positiveMod,
  rotationMode,
} from "./rotation.ts";
import { shiftKey, type Preferences, type Rules, type Schedule, type StaffMember } from "./types.ts";

/**
 * Generator pentru rotația strictă (vezi `rotation.ts`). Programul depinde doar de calendar și de
 * poziția persoanei în listă, deci ciclul continuă de la o lună la alta fără întrerupere.
 */
export function generateRotationSchedule(
  year: number,
  month: number,
  pinnedOffDays: Schedule,
  staff: StaffMember[],
  prefs: Preferences,
  rules: Rules,
  previous: Schedule,
  following: Schedule,
  holidayHistory: Record<string, number>,
): Schedule {
  const mode = rotationMode(rules);
  const out: Schedule = { ...pinnedOffDays };
  if (!mode || staff.length === 0) return out;

  const dates = monthDays(year, month);
  const previousDays = new Date(year, month, 0).getDate();
  const holidays = holidayMapWithNextYear(year);
  const workdays = dates.map((d) => isWorkday(d, holidays));
  const restOpts = {
    shiftHours: rules.shiftHours,
    allowConsecutiveDays: true,
    allowConsecutiveNights: true,
  };
  const read = (p: number) =>
    staffShiftReader(out, previous, following, staff[p].id, dates.length, previousDays);
  const unavailable = (p: number, di: number) =>
    Boolean(prefs[staff[p].id]?.unavailable.includes(di + 1));
  const free = (p: number, di: number) => !out[shiftKey(staff[p].id, di)] && !unavailable(p, di);

  if (mode === "twoOnTwoOff") {
    staff.forEach((member, p) => {
      const phase = p % 4;
      dates.forEach((date, di) => {
        if (positiveMod(absoluteDay(date) + phase, 4) >= 2) return;
        if (!free(p, di)) return;
        if (restConflicts(read(p), di, "Z", restOpts).length > 0) return;
        out[shiftKey(member.id, di)] = "Z";
      });
    });
    return out;
  }

  // Rotație săptămânală (8h): grupe decalate, pe zile lucrătoare.
  const eligible: number[] = [];
  const phases = new Map<number, number>();
  const groupCounters = new Map<number, number>();
  staff.forEach((member, p) => {
    if (effectivePersonShiftHours(rules, prefs[member.id]) !== 8) return;
    eligible.push(p);
    const kinds = personRotationKinds(rules, prefs[member.id]?.preferredShift ?? "any");
    if (kinds.length === 0) return;
    const seen = groupCounters.get(kinds.length) ?? 0;
    groupCounters.set(kinds.length, seen + 1);
    phases.set(p, seen);
  });

  dates.forEach((date, di) => {
    if (!workdays[di]) return;
    const week = absoluteWeek(date);
    for (const p of eligible) {
      const kinds = personRotationKinds(rules, prefs[staff[p].id]?.preferredShift ?? "any");
      if (kinds.length === 0 || !free(p, di)) continue;
      const shift = kinds[positiveMod(week + (phases.get(p) ?? 0), kinds.length)];
      if (restConflicts(read(p), di, shift, restOpts).length > 0) continue;
      out[shiftKey(staff[p].id, di)] = shift;
    }
  });

  // Weekenduri și sărbători: tură Z (12h) suplimentară, în rotație echitabilă între persoane.
  const count = staff.map(() => 0);
  const needed = Math.max(0, rules.weekendDayMin);
  dates.forEach((_, di) => {
    if (workdays[di]) return;
    for (let slot = 0; slot < needed; slot++) {
      const candidates = eligible
        .filter(
          (p) =>
            personRotationKinds(rules, prefs[staff[p].id]?.preferredShift ?? "any").length > 0 &&
            free(p, di) &&
            restConflicts(read(p), di, "Z", restOpts).length === 0,
        )
        .sort(
          (a, b) =>
            (holidayHistory[staff[a].id] ?? 0) +
              count[a] * HOLIDAY_Z_HOURS -
              ((holidayHistory[staff[b].id] ?? 0) + count[b] * HOLIDAY_Z_HOURS) || a - b,
        );
      if (candidates.length === 0) break;
      const p = candidates[0];
      out[shiftKey(staff[p].id, di)] = "Z";
      count[p]++;
    }
  });

  return out;
}
