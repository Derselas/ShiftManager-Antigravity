import {
  buildPremiumTable,
  holidayMapWithNextYear,
  isWorkday,
  lookupPremiumHours,
  monthDays,
  weekKey,
} from "./holidays.ts";
import { computePersonNorm, countMonthWorkingDays } from "./norm.ts";
import { isWorkShift, restConflicts, staffShiftReader } from "./rest-rules.ts";
import {
  shiftKey,
  type DayCoverage,
  type Preferences,
  type Rules,
  type Schedule,
  type StaffMember,
  type StaffStats,
  type ValidationResult,
} from "./types.ts";

export function validateSchedule(
  year: number,
  month: number,
  schedule: Schedule,
  staff: StaffMember[],
  prefs: Preferences,
  rules: Rules,
  previous: Schedule = {},
  following: Schedule = {},
  categoryPrefix = "",
): ValidationResult {
  const is8h = rules.shiftHours === 8;
  const hasAfternoon =
    is8h && (rules.weekdayAfternoonMax > 0 || rules.weekendAfternoonMax > 0);
  const dates = monthDays(year, month);
  const previousDays = new Date(year, month, 0).getDate();
  const holidays = holidayMapWithNextYear(year);
  const premiumTable = buildPremiumTable(dates, holidays, rules.shiftHours);
  const monthWorkingDays = countMonthWorkingDays(dates, holidays);
  const restOpts = {
    shiftHours: rules.shiftHours,
    allowConsecutiveDays: rules.allowConsecutiveDays,
  };
  const prefix = categoryPrefix ? `[${categoryPrefix}] ` : "";

  const stats: Record<string, StaffStats> = {};
  const cellWarnings: Record<string, string[]> = {};
  const warnings: string[] = [];

  const warn = (k: string, msg: string) => {
    (cellWarnings[k] ??= []).push(msg);
    warnings.push(`${prefix}${msg}`);
  };

  for (const member of staff) {
    let z = 0;
    let t1 = 0;
    let t2 = 0;
    let n = 0;
    let c = 0;
    let l = 0;
    let premium = 0;

    for (let i = 0; i < dates.length; i++) {
      const s = schedule[shiftKey(member.id, i)];
      if (s === "Z") z++;
      if (s === "T1") t1++;
      if (s === "T2") t2++;
      if (s === "N") n++;
      if (s === "C") c++;
      if (s === "L") l++;
      premium += lookupPremiumHours(premiumTable, i, s);
    }

    const memberPref = prefs[member.id];
    const norm = computePersonNorm(
      dates,
      holidays,
      schedule,
      member.id,
      rules,
      monthWorkingDays,
      memberPref,
    );
    const total = (z + t1 + t2 + n) * rules.shiftHours;
    const diff = total - norm.targetHours;
    stats[member.id] = {
      z,
      t1,
      t2,
      n,
      c,
      l,
      workingLeaveDays: norm.workingLeaveDays,
      premium: Math.round(premium * 100) / 100,
      total,
      targetShifts: norm.targetShifts,
      targetHours: norm.targetHours,
      targetNights: norm.targetNights,
      diff,
    };

    const weeks: Record<string, number[]> = {};
    const reader = staffShiftReader(
      schedule,
      previous,
      following,
      member.id,
      dates.length,
      previousDays,
    );

    for (let i = 0; i < dates.length; i++) {
      const k = shiftKey(member.id, i);
      const s = schedule[k];
      if (s === "N") {
        if (!rules.hasNights) {
          warn(k, `${member.name}: categoria nu include ture de noapte (ziua ${i + 1})`);
        } else if (
          memberPref?.preferredShift === "Z" ||
          memberPref?.preferredShift === "T1" ||
          memberPref?.preferredShift === "T2"
        ) {
          warn(k, `${member.name}: este setat(ă) fără nopți (ziua ${i + 1})`);
        }
        (weeks[weekKey(dates[i])] ??= []).push(i);
      }
      if (prefs[member.id]?.unavailable.includes(i + 1) && isWorkShift(s)) {
        warn(k, `${member.name} lucrează într-o zi indisponibilă (${i + 1})`);
      }

      for (const other of restConflicts(reader, i, s, restOpts)) {
        if (other >= 0 && other < dates.length && other < i) continue;
        const otherShift = reader(other);
        const night = s === "N" || otherShift === "N";
        const t2ToT1 = (s === "T2" && otherShift === "T1") || (s === "T1" && otherShift === "T2");
        const otherDate = new Date(year, month, other + 1).toLocaleDateString("ro-RO");
        warn(
          k,
          night
            ? is8h
              ? `${member.name}: după noapte (8h), ziua următoare trebuie liberă (${i + 1} / ${otherDate})`
              : `${member.name}: după noapte, ziua ieșirii și următoarea trebuie libere (conflict ${i + 1} / ${otherDate})`
            : t2ToT1
              ? `${member.name}: repaus sub 12h între T2 (după-masă) și T1 (dimineață) (${i + 1} / ${otherDate})`
              : `${member.name}: repaus sub 24h după tura de zi (${i + 1} / ${otherDate})`,
        );
        if (other >= 0 && other < dates.length) {
          (cellWarnings[shiftKey(member.id, other)] ??= []).push("Repaus insuficient");
        }
      }
    }

    if (rules.hasNights) {
      for (const [w, list] of Object.entries(weeks)) {
        if (list.length > rules.weeklyNights) {
          for (const i of list) {
            warn(shiftKey(member.id, i), `${member.name}: ${list.length} nopți în săptămâna ${w}`);
          }
        }
      }
      if (n !== norm.targetNights) {
        warnings.push(`${prefix}${member.name}: ${n} nopți din ${norm.targetNights}`);
      }
    }

    if (diff !== 0) {
      warnings.push(
        `${prefix}${member.name}: ${diff > 0 ? "depășire" : "lipsă"} de ${Math.abs(diff)}h față de normă`,
      );
    }
  }

  const dayCoverage: DayCoverage[] = dates.map((date, i) => {
    const wd = isWorkday(date, holidays);
    let d = 0;
    let t2 = 0;
    let n = 0;
    for (const member of staff) {
      const s = schedule[shiftKey(member.id, i)];
      if (s === "Z" || s === "T1") d++;
      if (s === "T2") t2++;
      if (s === "N") n++;
    }
    const minD = wd ? rules.weekdayDayMin : rules.weekendDayMin;
    const maxD = wd ? rules.weekdayDayMax : rules.weekendDayMax;
    const minT2 = hasAfternoon ? (wd ? rules.weekdayAfternoonMin : rules.weekendAfternoonMin) : 0;
    const maxT2 = hasAfternoon ? (wd ? rules.weekdayAfternoonMax : rules.weekendAfternoonMax) : 0;
    const dayOk = d >= minD && d <= maxD;
    const afternoonOk = !hasAfternoon || (t2 >= minT2 && t2 <= maxT2);
    const nightOk = !rules.hasNights ? n === 0 : n >= rules.nightMin && n <= rules.nightMax;

    if (!dayOk) {
      warnings.push(
        `${prefix}Ziua ${i + 1}: ${d} în tura de ${is8h ? "dimineață (T1)" : "zi (Z)"} (necesar ${minD}–${maxD})`,
      );
    }
    if (!afternoonOk) {
      warnings.push(
        `${prefix}Ziua ${i + 1}: ${t2} în tura de după-masă (T2) (necesar ${minT2}–${maxT2})`,
      );
    }
    if (!nightOk) {
      warnings.push(
        `${prefix}Ziua ${i + 1}: ${n} în tura de noapte (necesar ${rules.nightMin}–${rules.nightMax})`,
      );
    }
    return {
      dayIndex: i,
      d,
      t2,
      n,
      minD,
      maxD,
      minT2,
      maxT2,
      minN: rules.hasNights ? rules.nightMin : 0,
      maxN: rules.hasNights ? rules.nightMax : 0,
      dayOk,
      afternoonOk,
      nightOk,
    };
  });

  const activePremiums = staff
    .filter((m) => (stats[m.id]?.targetShifts ?? 0) > 0)
    .map((m) => stats[m.id].premium);
  const premiumSpread =
    activePremiums.length > 1
      ? Math.round((Math.max(...activePremiums) - Math.min(...activePremiums)) * 100) / 100
      : 0;
  if (premiumSpread > 0) {
    warnings.push(`${prefix}Diferență de ${premiumSpread}h între orele de sărbătoare`);
  }

  return { warnings, cellWarnings, stats, dayCoverage, premiumSpread };
}
