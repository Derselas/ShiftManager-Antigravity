import {
  holidayMapWithNextYear,
  isWorkday,
  monthDays,
  monthPremiumTable,
  lookupPremiumHours,
} from "./holidays.ts";
import { computePersonNorm, countMonthWorkingDays, effectivePersonShiftHours } from "./norm.ts";
import { isWorkShift, restConflicts, staffShiftReader } from "./rest-rules.ts";
import { personPattern, rotationMode } from "./rotation.ts";
import {
  shiftKey,
  type Preferences,
  type Rules,
  type Schedule,
  type Shift,
  type StaffMember,
} from "./types.ts";

export interface ReplacementCandidate {
  member: StaffMember;
  /** Diferența actuală față de norma lunară (negativ = are ore de completat). */
  diffBefore: number;
  /** Diferența estimată după preluarea turei. */
  diffAfter: number;
  /** Ore de sărbătoare/weekend acumulate în lună. */
  premiumHours: number;
  /** Persoana a marcat ziua ca preferată. */
  prefersDay: boolean;
  /** Tura curentă a persoanei în acea zi (undefined = liberă). */
  currentShift?: Shift;
  /** Motive pentru care ar exista o atenționare (gol = înlocuire 100% curată). */
  issues: string[];
  /** Recomandare curată (zero conflicte de repaus și nu e indisponibilă). */
  clean: boolean;
}

/**
 * Găsește colegii din același grup/punct de lucru care pot prelua o tură dată într-o zi,
 * verificând regulile de repaus (inclusiv lunile adiacente), disponibilitatea și norma.
 */
export function findReplacements(options: {
  year: number;
  month: number;
  dayIndex: number;
  targetStaffId: string;
  shift: Shift;
  schedule: Schedule;
  staff: StaffMember[];
  prefs: Preferences;
  rules: Rules;
  previous?: Schedule;
  following?: Schedule;
}): ReplacementCandidate[] {
  const {
    year,
    month,
    dayIndex,
    targetStaffId,
    shift,
    schedule,
    staff,
    prefs,
    rules,
    previous = {},
    following = {},
  } = options;

  if (!isWorkShift(shift)) return [];

  const dates = monthDays(year, month);
  const previousDays = new Date(year, month, 0).getDate();
  const holidays = holidayMapWithNextYear(year);
  const monthWorkingDays = countMonthWorkingDays(dates, holidays);
  const premiumTable = monthPremiumTable(year, month);
  const shiftHours = shift === "Z" || shift === "N" ? 12 : 8;
  const rotation = rotationMode(rules);
  const weeklyRotation = rotation === "weekly";
  const baseRestOpts = {
    shiftHours: rules.shiftHours,
    allowConsecutiveDays: rules.allowConsecutiveDays || Boolean(rotation),
    allowShortNightRest: Boolean(rules.allowShortNightRest) && rules.hasNights,
    allowShortDayRest:
      Boolean(rules.allowShortDayRest) &&
      rules.shiftHours === 12 &&
      !rules.allowConsecutiveDays &&
      !rotation,
    allowConsecutiveNights: weeklyRotation && rules.hasNights,
  };

  const results: ReplacementCandidate[] = [];

  for (const member of staff) {
    if (member.id === targetStaffId) continue;

    const currentShift = schedule[shiftKey(member.id, dayIndex)];
    // Nu propunem colegi care au deja tură sau concediu/liber/compensator în acea zi.
    if (currentShift) continue;

    const pref = prefs[member.id];
    const issues: string[] = [];

    if (pref?.unavailable.includes(dayIndex + 1)) {
      issues.push("Zi marcată ca indisponibilă");
    }

    const ps = pref?.preferredShift ?? "any";
    if ((shift === "N" || shift === "T3") && (ps === "Z" || ps === "T1" || ps === "T2" || ps === "T1T2")) {
      issues.push("Persoana este setată fără nopți");
    }

    const memberHours = effectivePersonShiftHours(rules, pref);
    if (memberHours === 8 && shift === "N") {
      issues.push("Format personal 8h (nu 12h noapte)");
    }
    if (memberHours === 12 && (shift === "T1" || shift === "T2" || shift === "T3")) {
      issues.push("Format personal 12h (nu 8h)");
    }

    const pattern = personPattern(rules, ps);
    if (
      pattern?.type === "weekly" &&
      (shift === "T1" || shift === "T2" || shift === "T3") &&
      !isWorkday(dates[dayIndex], holidays)
    ) {
      issues.push("În weekend/sărbători lucrează doar Z suplimentar");
    }

    const memberRestOpts = pattern
      ? {
          ...baseRestOpts,
          allowConsecutiveDays: true,
          allowConsecutiveNights: pattern.type === "weekly" && pattern.kinds.includes("T3"),
        }
      : baseRestOpts;

    const reader = staffShiftReader(
      schedule,
      previous,
      following,
      member.id,
      dates.length,
      previousDays,
    );
    const conflicts = restConflicts(reader, dayIndex, shift, memberRestOpts);
    if (conflicts.length > 0) {
      const daysLabel = conflicts
        .map((c) => new Date(year, month, c + 1).toLocaleDateString("ro-RO"))
        .join(", ");
      issues.push(`Conflict de repaus cu ${daysLabel}`);
    }

    // Calculează orele curente și orele de sărbătoare ale colegului
    let workedHours = 0;
    let premiumHours = 0;
    for (let i = 0; i < dates.length; i++) {
      const s = schedule[shiftKey(member.id, i)];
      if (s === "Z" || s === "N") workedHours += 12;
      else if (s === "T1" || s === "T2" || s === "T3") workedHours += 8;
      premiumHours += lookupPremiumHours(premiumTable, i, s);
    }
    const norm = computePersonNorm(
      dates,
      holidays,
      schedule,
      member.id,
      rules,
      monthWorkingDays,
      pref,
    );
    const diffBefore = workedHours - norm.targetHours;
    const isOvertimeZ =
      memberHours === 8 && shift === "Z" && !isWorkday(dates[dayIndex], holidays);
    const diffAfter = isOvertimeZ ? diffBefore : diffBefore + shiftHours;

    results.push({
      member,
      diffBefore,
      diffAfter,
      premiumHours: Math.round(premiumHours * 100) / 100,
      prefersDay: Boolean(pref?.preferred.includes(dayIndex + 1)),
      currentShift,
      issues,
      clean: issues.length === 0,
    });
  }

  return results.sort(
    (a, b) =>
      Number(b.clean) - Number(a.clean) ||
      a.issues.length - b.issues.length ||
      Number(b.prefersDay) - Number(a.prefersDay) ||
      a.diffBefore - b.diffBefore ||
      a.premiumHours - b.premiumHours ||
      a.member.name.localeCompare(b.member.name, "ro"),
  );
}
