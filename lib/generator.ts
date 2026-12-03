import {
  carryInPremium,
  holidayMapWithNextYear,
  isSpecialMoment,
  isWorkday,
  lookupPremiumHours,
  monthDays,
  monthPremiumTable,
  previousMonthPremium,
  weekKey,
} from "./holidays.ts";
import { computePersonNorm, countMonthWorkingDays, withNightCapacity } from "./norm.ts";
import { HOLIDAY_Z_HOURS, holidayDayIndexes } from "./overtime.ts";
import { rotationMode } from "./rotation.ts";
import { generateRotationSchedule, personPatterns, placePatterns } from "./rotation-generator.ts";
import { buildGroups } from "./groups.ts";
import { validateSchedule } from "./validator.ts";
import {
  isWorkShift,
  restConflicts,
  shortDayRestDays,
  shortNightRestDays,
  staffShiftReader,
} from "./rest-rules.ts";
import {
  shiftKey,
  type Preferences,
  type Rules,
  type Schedule,
  type Shift,
  type StaffCategory,
  type StaffMember,
} from "./types.ts";

type WorkShift = "Z" | "N" | "T1" | "T2" | "T3";

export interface GenerateOptions {
  /** Variantă diferită deterministă (0 = implicit; 1, 2, ... = alte variante). */
  seed?: number;
  /** Chei `${staffId}:${dayIndex}` blocate manual: păstrate intacte la regenerare. */
  pinnedKeys?: ReadonlySet<string>;
  /** Regenerează doar un singur punct de lucru (când categoria are puncte). */
  targetLocationId?: string;
}

function generateScheduleOnce(
  year: number,
  month: number,
  pinnedSchedule: Schedule,
  staff: StaffMember[],
  prefs: Preferences,
  rules: Rules,
  previous: Schedule = {},
  following: Schedule = {},
  /** Ore suplimentare de sărbători câștigate în lunile anterioare, pe persoană (pentru rotație). */
  holidayHistory: Record<string, number> = {},
  seed = 0,
): Schedule {
  if (staff.length === 0) return { ...pinnedSchedule };
  rules = withNightCapacity(rules, staff, prefs, new Date(year, month + 1, 0).getDate());
  if (rotationMode(rules)) {
    return generateRotationSchedule(
      year,
      month,
      pinnedSchedule,
      staff,
      prefs,
      rules,
      previous,
      following,
      holidayHistory,
    );
  }

  const dates = monthDays(year, month);
  const numDays = dates.length;
  const previousDays = new Date(year, month, 0).getDate();
  const holidays = holidayMapWithNextYear(year);
  const premiumTable = monthPremiumTable(year, month);
  const workingDays = countMonthWorkingDays(dates, holidays);
  const workdays = dates.map((d) => isWorkday(d, holidays));
  const weekKeys = dates.map((d) => weekKey(d));

  // Index numeric compact al săptămânii (0..5) pentru verificări O(1) de nopți/săptămână.
  const weekToIdx = new Map<string, number>();
  const dayWeekIdx = new Int8Array(numDays);
  for (let i = 0; i < numDays; i++) {
    let idx = weekToIdx.get(weekKeys[i]);
    if (idx === undefined) {
      idx = weekToIdx.size;
      weekToIdx.set(weekKeys[i], idx);
    }
    dayWeekIdx[i] = idx;
  }
  const numWeeks = Math.max(1, weekToIdx.size);

  // Format 8h cu sărbători legale pe Z (12h) în rotație: orele sunt suplimentare.
  const holidayZOn = Boolean(rules.holidayZOvertime) && rules.shiftHours === 8;
  const isHolidayDay = new Uint8Array(numDays);
  if (holidayZOn) for (const i of holidayDayIndexes(year, month)) isHolidayDay[i] = 1;

  const restOpts = {
    shiftHours: rules.shiftHours,
    allowConsecutiveDays: rules.allowConsecutiveDays,
  };
  // Excepție de repaus după noapte: activă doar în faza finală, pentru completarea normei.
  const shortRestOpts = { ...restOpts, allowShortNightRest: true };
  const shortRestEnabled = Boolean(rules.allowShortNightRest) && rules.hasNights;
  // Excepție după Z (Z Z consecutiv): doar la 12h, unde Z consecutive sunt altfel interzise.
  const shortDayOpts = { ...restOpts, allowShortDayRest: true };
  const shortDayEnabled =
    Boolean(rules.allowShortDayRest) && rules.shiftHours === 12 && !rules.allowConsecutiveDays;
  const lenientOpts = {
    ...restOpts,
    allowShortNightRest: shortRestEnabled,
    allowShortDayRest: shortDayEnabled,
  };
  let shortRestPhase = false;

  const out: Schedule = { ...pinnedSchedule };
  const pinnedCellKeys = new Set<string>(Object.keys(pinnedSchedule));
  const staffIds = staff.map((m) => m.id);
  const staffKeyGrid: string[][] = staffIds.map((id) =>
    Array.from({ length: numDays }, (_, di) => shiftKey(id, di)),
  );
  const keyAt = (p: number, di: number) => staffKeyGrid[p][di];

  // Contoare incrementale O(1) pe zi și nopți/săptămână pe persoană.
  const dayLoad = new Int16Array(numDays);
  const t2Load = new Int16Array(numDays);
  const nightLoad = new Int16Array(numDays);
  const weekNightCounts = new Int16Array(staff.length * numWeeks);

  const adjustLoads = (p: number, di: number, shift: Shift | undefined, delta: 1 | -1) => {
    if (!shift) return;
    if (shift === "Z" || shift === "T1") dayLoad[di] += delta;
    else if (shift === "T2") t2Load[di] += delta;
    else if (shift === "N" || shift === "T3") {
      nightLoad[di] += delta;
      weekNightCounts[p * numWeeks + dayWeekIdx[di]] += delta;
    }
  };

  const setCell = (p: number, di: number, shift: Shift) => {
    const k = keyAt(p, di);
    const prev = out[k];
    if (prev) adjustLoads(p, di, prev, -1);
    out[k] = shift;
    adjustLoads(p, di, shift, 1);
  };

  const clearCell = (p: number, di: number) => {
    const k = keyAt(p, di);
    const prev = out[k];
    if (!prev) return;
    adjustLoads(p, di, prev, -1);
    delete out[k];
  };

  const norms = staff.map((member) =>
    computePersonNorm(
      dates,
      holidays,
      pinnedSchedule,
      member.id,
      rules,
      workingDays,
      prefs[member.id],
    ),
  );
  // Noaptea din ultima zi a lunii anterioare cade (parțial) în luna curentă; totalul lunii
  // anterioare se folosește doar la echilibrarea finală (faza 6), care nu afectează acoperirea.
  const carryIn = staff.map((m) => carryInPremium(previous, m.id, year, month));
  const previousPremium = staff.map((m) => previousMonthPremium(previous, m.id, year, month));
  const counts = staff.map((_, p) => ({ d: 0, t2: 0, n: 0, p: carryIn[p] }));

  // Seturi O(1) pentru indisponibilități și zile preferate.
  const unavailSets = staff.map((m) => new Set(prefs[m.id]?.unavailable ?? []));
  const prefSets = staff.map((m) => new Set(prefs[m.id]?.preferred ?? []));
  const unavailable = (p: number, di: number): boolean => unavailSets[p].has(di + 1);
  const prefersDay = (p: number, di: number): boolean => prefSets[p].has(di + 1);
  const preferredShifts = staff.map((m) => prefs[m.id]?.preferredShift ?? "any");
  const preferredShift = (p: number) => preferredShifts[p];

  const personIs8h = (p: number) => norms[p].shiftHours === 8;
  const personDayShift = (p: number): "Z" | "T1" => (personIs8h(p) ? "T1" : "Z");
  const personNightShift = (p: number): "N" | "T3" => (personIs8h(p) ? "T3" : "N");

  // Contabilizează turele de lucru deja blocate în `pinnedSchedule`.
  for (let p = 0; p < staff.length; p++) {
    for (let di = 0; di < numDays; di++) {
      const s = out[keyAt(p, di)];
      if (!s) continue;
      adjustLoads(p, di, s, 1);
      if (isWorkShift(s)) {
        const isHolidayOvertimeZ = holidayZOn && personIs8h(p) && isHolidayDay[di] === 1 && s === "Z";
        if (!isHolidayOvertimeZ) {
          if (s === "Z" || s === "T1") counts[p].d++;
          else if (s === "T2") counts[p].t2++;
          else if (s === "N" || s === "T3") counts[p].n++;
        }
        counts[p].p += lookupPremiumHours(premiumTable, di, s);
      }
    }
  }

  const hasAfternoon =
    rules.weekdayAfternoonMax > 0 ||
    rules.weekendAfternoonMax > 0 ||
    staff.some(
      (_, p) =>
        preferredShift(p) === "T2" ||
        preferredShift(p) === "T1T2" ||
        preferredShift(p) === "8h",
    );

  const personAllowsShift = (p: number, type: WorkShift): boolean => {
    const ps = preferredShift(p);
    if (type === "N" || type === "T3") {
      if (type === "N" && personIs8h(p)) return false;
      if (type === "T3" && !personIs8h(p)) return false;
      if (!rules.hasNights && ps !== "8h") return false;
      if (ps === "Z" || ps === "T1" || ps === "T2" || ps === "T1T2") return false;
      return true;
    }
    if (type === "Z") return !personIs8h(p);
    if (type === "T1") return personIs8h(p) && ps !== "T2";
    if (type === "T2") return personIs8h(p) && ps !== "T1" && hasAfternoon;
    return false;
  };

  // Pre-alocăm câte un reader pe persoană (evită alocări repetate în buclele fierbinți).
  const readers = staffIds.map((id) =>
    staffShiftReader(out, previous, following, id, numDays, previousDays),
  );
  const read = (p: number) => readers[p];

  // Persoane cu model fix (Z Z liber liber, blocuri T1/T2/T3): puse primele, nu mai sunt mutate.
  const patterns = personPatterns(staff, prefs, rules);
  const fixed = patterns.map((x) => x !== null);
  const fixedPeople = staff.map((_, p) => p).filter((p) => fixed[p]);

  const coverageLoad = (di: number, bucket: "day" | "t2" | "night"): number =>
    bucket === "day" ? dayLoad[di] : bucket === "t2" ? t2Load[di] : nightLoad[di];

  const dayCaps = Int16Array.from(workdays, (wd) => (wd ? rules.weekdayDayMax : rules.weekendDayMax));
  const dayMins = Int16Array.from(workdays, (wd) => (wd ? rules.weekdayDayMin : rules.weekendDayMin));
  const afternoonCaps = Int16Array.from(workdays, (wd, di) => {
    if (holidayZOn && isHolidayDay[di]) return 0;
    const configured = wd ? rules.weekdayAfternoonMax : rules.weekendAfternoonMax;
    return configured > 0 ? configured : hasAfternoon ? 2 : 0;
  });
  const afternoonMins = Int16Array.from(workdays, (wd, di) =>
    holidayZOn && isHolidayDay[di] ? 0 : wd ? rules.weekdayAfternoonMin : rules.weekendAfternoonMin,
  );

  const dayCap = (di: number): number => dayCaps[di];
  const dayMin = (di: number): number => dayMins[di];
  const afternoonCap = (di: number): number => afternoonCaps[di];
  const afternoonMin = (di: number): number => afternoonMins[di];

  const totalWorked = (p: number) => counts[p].d + counts[p].t2 + counts[p].n;
  const totalDayLike = (p: number) => counts[p].d + counts[p].t2;

  const can = (
    p: number,
    di: number,
    type: WorkShift,
    opts: typeof restOpts & { allowShortNightRest?: boolean; allowShortDayRest?: boolean } = restOpts,
  ): boolean => {
    if (fixed[p] || !personAllowsShift(p, type)) return false;
    if (out[keyAt(p, di)] || unavailable(p, di)) return false;
    if (holidayZOn && isHolidayDay[di] && personIs8h(p) && type !== "N" && type !== "T3") {
      return false; // sărbătorile se acoperă cu Z (12h) în rotație, nu cu T1/T2
    }
    if (totalWorked(p) >= norms[p].targetShifts) return false;
    if (type === "N" || type === "T3") {
      if (weekNightCounts[p * numWeeks + dayWeekIdx[di]] >= rules.weeklyNights) return false;
    }
    return restConflicts(read(p), di, type, opts).length === 0;
  };

  const validPerson = (p: number): boolean => {
    const reader = read(p);
    const activeOpts = shortRestPhase ? lenientOpts : restOpts;
    for (let w = 0; w < numWeeks; w++) {
      if (weekNightCounts[p * numWeeks + w] > rules.weeklyNights) return false;
    }
    for (let i = 0; i < numDays; i++) {
      const s = out[keyAt(p, i)];
      if (!s) continue;
      if (isWorkShift(s)) {
        if (unavailable(p, i)) return false;
        const holidayZ = holidayZOn && personIs8h(p) && isHolidayDay[i] === 1;
        if (holidayZ ? s !== "Z" && s !== "T3" : !personAllowsShift(p, s)) return false;
      }
      if (restConflicts(reader, i, s, activeOpts).length > 0) {
        return false;
      }
    }
    if (shortRestPhase && shortRestEnabled && shortNightRestDays(reader, numDays).length > 1) {
      return false;
    }
    if (shortRestPhase && shortDayEnabled && shortDayRestDays(reader, numDays).length > 1) {
      return false;
    }
    return true;
  };

  if (fixedPeople.length > 0) {
    placePatterns({ year, month, staff, prefs, rules, previous, following, out }, fixedPeople);
    // Sincronizează contoarele O(1) după plasarea modelelor fixe.
    dayLoad.fill(0);
    t2Load.fill(0);
    nightLoad.fill(0);
    weekNightCounts.fill(0);
    for (let p = 0; p < staff.length; p++) {
      for (let di = 0; di < numDays; di++) {
        adjustLoads(p, di, out[keyAt(p, di)], 1);
      }
    }
  }

  // Phase 0: sărbători legale pe Z (12h), în rotație între persoanele pe format 8h.
  // Turele nu consumă norma (sunt ore suplimentare) și nu intră în `counts`.
  if (holidayZOn) {
    const holidayCount = staff.map(() => 0);
    const eligibleForHoliday = staff.map((_, p) => p).filter((p) => personIs8h(p));
    for (let di = 0; di < numDays; di++) {
      if (!isHolidayDay[di]) continue;
      const needed = dayMin(di);
      const already = dayLoad[di];
      for (let slot = already; slot < needed; slot++) {
        const candidates = eligibleForHoliday
          .filter(
            (p) =>
              !out[keyAt(p, di)] &&
              !unavailable(p, di) &&
              restConflicts(read(p), di, "Z", restOpts).length === 0,
          )
          .sort(
            (a, b) =>
              (holidayHistory[staffIds[a]] ?? 0) +
                holidayCount[a] * HOLIDAY_Z_HOURS -
                ((holidayHistory[staffIds[b]] ?? 0) + holidayCount[b] * HOLIDAY_Z_HOURS) ||
              Number(prefersDay(b, di)) - Number(prefersDay(a, di)) ||
              a - b,
          );
        if (candidates.length === 0) break;
        const p = candidates[0];
        setCell(p, di, "Z");
        holidayCount[p]++;
        counts[p].p += premiumTable.Z[di];
      }
    }
  }

  // Phase 1: Night shifts (N for 12h staff, T3 for 8h staff)
  const maxTargetNights = Math.max(0, ...norms.map((n) => n.targetNights));
  if (maxTargetNights > 0) {
    const nightCap = Math.max(1, rules.nightMax);
    const nightOrder = staff.map((_, p) => p);
    const dayIndexes = Array.from({ length: numDays }, (_, i) => i);

    for (let round = 0; round < maxTargetNights; round++) {
      for (const p of nightOrder) {
        if (fixed[p] || counts[p].n >= norms[p].targetNights) continue;
        const nType = personNightShift(p);
        const dType = personDayShift(p);
        const preferredAnchor = (round * 7 + p * 3 + round * p + seed * 5) % numDays;
        const average = counts.reduce((sum, c) => sum + c.p, 0) / Math.max(1, staff.length);

        const candidates = [...dayIndexes].sort((a, b) => {
          const loadDiff = nightLoad[a] - nightLoad[b];
          if (loadDiff !== 0) return loadDiff;
          const pairPremA =
            premiumTable[nType][a] + (!personIs8h(p) && a > 0 ? premiumTable[dType][a - 1] : 0);
          const pairPremB =
            premiumTable[nType][b] + (!personIs8h(p) && b > 0 ? premiumTable[dType][b - 1] : 0);
          const balDiff =
            Math.abs(counts[p].p + pairPremA - average) -
            Math.abs(counts[p].p + pairPremB - average);
          if (balDiff !== 0) return balDiff;
          const prefA = prefersDay(p, a) ? -2 : 0;
          const prefB = prefersDay(p, b) ? -2 : 0;
          if (prefA !== prefB) return prefA - prefB;
          return Math.abs(a - preferredAnchor) - Math.abs(b - preferredAnchor);
        });

        const di = candidates.find((i) => {
          if (!can(p, i, nType) || nightLoad[i] >= nightCap) return false;
          if (personIs8h(p) || i === 0 || totalDayLike(p) >= norms[p].dayTarget) return true;
          return can(p, i - 1, dType) && dayLoad[i - 1] < dayCap(i - 1);
        });

        if (di !== undefined) {
          if (
            !personIs8h(p) &&
            di > 0 &&
            totalDayLike(p) < norms[p].dayTarget &&
            can(p, di - 1, dType)
          ) {
            setCell(p, di - 1, dType);
            counts[p].d++;
            counts[p].p += premiumTable[dType][di - 1];
          }
          setCell(p, di, nType);
          counts[p].n++;
          counts[p].p += premiumTable[nType][di];
        }
      }
    }
  }

  // Phase 2: Afternoon shifts (T2) + Day/Morning shifts (Z / T1)
  const ordered = dates
    .map((_, i) => i)
    .sort((a, b) => {
      if (rules.allowConsecutiveDays) {
        return Number(workdays[b]) - Number(workdays[a]) || a - b;
      }
      return (
        ((a + seed) % 2) - ((b + seed) % 2) ||
        Number(isSpecialMoment(dates[b], holidays)) -
          Number(isSpecialMoment(dates[a], holidays)) ||
        a - b
      );
    });

  if (hasAfternoon) {
    let guardT2 = 0;
    while (counts.some((_, p) => !fixed[p] && totalDayLike(p) < norms[p].dayTarget) && guardT2++ < 400) {
      let changed = false;
      for (const di of ordered) {
        if (t2Load[di] >= afternoonCap(di)) continue;
        const needMin = t2Load[di] < afternoonMin(di);
        const people = staff
          .map((_, p) => p)
          .filter(
            (p) =>
              totalDayLike(p) < norms[p].dayTarget &&
              can(p, di, "T2") &&
              (needMin ||
                preferredShift(p) === "T2" ||
                (preferredShift(p) === "T1T2" && counts[p].t2 <= counts[p].d) ||
                dayLoad[di] >= dayMin(di)),
          )
          .sort((a, b) => {
            const prefA = preferredShift(a) === "T2" ? -4 : 0;
            const prefB = preferredShift(b) === "T2" ? -4 : 0;
            const ap = prefersDay(a, di) ? -2 : 0;
            const bp = prefersDay(b, di) ? -2 : 0;
            return (
              prefA - prefB ||
              ap - bp ||
              counts[a].t2 - counts[b].t2 ||
              totalDayLike(a) - totalDayLike(b) ||
              counts[a].p - counts[b].p
            );
          });

        if (people.length > 0) {
          const p = people[0];
          setCell(p, di, "T2");
          counts[p].t2++;
          counts[p].p += premiumTable.T2[di];
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  // Phase 2b: Fill Day / Morning shifts (Z for 12h staff, T1 for 8h staff)
  let guard = 0;
  while (counts.some((_, p) => !fixed[p] && totalDayLike(p) < norms[p].dayTarget) && guard++ < 600) {
    let changed = false;
    for (const di of ordered) {
      if (dayLoad[di] >= dayCap(di)) continue;
      const people = staff
        .map((_, p) => p)
        .filter((p) => totalDayLike(p) < norms[p].dayTarget && can(p, di, personDayShift(p)))
        .sort((a, b) => {
          const an = di + 1 < numDays && out[keyAt(a, di + 1)] === "N" ? -4 : 0;
          const bn = di + 1 < numDays && out[keyAt(b, di + 1)] === "N" ? -4 : 0;
          const ap = prefersDay(a, di) ? -2 : 0;
          const bp = prefersDay(b, di) ? -2 : 0;
          const as = preferredShift(a) === personDayShift(a) ? -2 : 0;
          const bs = preferredShift(b) === personDayShift(b) ? -2 : 0;
          return (
            an - bn ||
            ap - bp ||
            as - bs ||
            counts[a].d - counts[b].d ||
            totalDayLike(a) - totalDayLike(b) ||
            counts[a].p - counts[b].p
          );
        });
      if (people.length > 0) {
        const p = people[0];
        const dType = personDayShift(p);
        setCell(p, di, dType);
        counts[p].d++;
        counts[p].p += premiumTable[dType][di];
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Phase 3: Greedy completion of remaining shifts
  for (let p = 0; p < staff.length; p++) {
    if (fixed[p]) continue;
    const dType = personDayShift(p);
    for (
      let attempt = 0;
      totalDayLike(p) < norms[p].dayTarget && attempt < numDays * 2;
      attempt++
    ) {
      const typesToTry: ("Z" | "T1" | "T2")[] =
        personIs8h(p) && hasAfternoon ? [dType, "T2"] : [dType];
      let placed = false;
      for (const sType of typesToTry) {
        const bucket = sType === "T2" ? "t2" : "day";
        const capFn = sType === "T2" ? afternoonCap : dayCap;
        const candidates = dates
          .map((_, i) => i)
          .filter((i) => can(p, i, sType))
          .sort((a, b) => {
            const loadA = coverageLoad(a, bucket);
            const loadB = coverageLoad(b, bucket);
            return (
              Number(loadA >= capFn(a)) - Number(loadB >= capFn(b)) ||
              loadA - loadB ||
              premiumTable[sType][a] - premiumTable[sType][b]
            );
          });
        const di = candidates.find((i) => coverageLoad(i, bucket) < capFn(i));
        if (di !== undefined) {
          setCell(p, di, sType);
          if (sType === "T2") counts[p].t2++;
          else counts[p].d++;
          counts[p].p += premiumTable[sType][di];
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }
  }

  // Phase 4: 1-hop displacement repair if a day is at capacity.
  for (let p = 0; p < staff.length; p++) {
    if (fixed[p]) continue;
    const dType = personDayShift(p);
    while (totalDayLike(p) < norms[p].dayTarget) {
      let repaired = false;
      for (let di = 0; di < numDays && !repaired; di++) {
        if (!can(p, di, dType)) continue;
        if (dayLoad[di] < dayCap(di)) {
          setCell(p, di, dType);
          counts[p].d++;
          counts[p].p += premiumTable[dType][di];
          repaired = true;
          break;
        }
        for (let q = 0; q < staff.length; q++) {
          if (fixed[q]) continue;
          const qk = keyAt(q, di);
          if (pinnedCellKeys.has(qk)) continue;
          const qType = out[qk];
          if (qType !== "Z" && qType !== "T1") continue;
          clearCell(q, di);
          counts[q].d--;
          const replacement = dates.findIndex(
            (_, i) => i !== di && can(q, i, qType) && dayLoad[i] < dayCap(i),
          );
          if (replacement !== -1) {
            setCell(q, replacement, qType);
            counts[q].d++;
            counts[q].p += premiumTable[qType][replacement] - premiumTable[qType][di];
            setCell(p, di, dType);
            counts[p].d++;
            counts[p].p += premiumTable[dType][di];
            repaired = true;
            break;
          }
          setCell(q, di, qType);
          counts[q].d++;
        }
      }
      if (!repaired) break;
    }
  }

  // Phase 5a: Move day/morning shifts from days above minimum to understaffed days.
  for (let attempt = 0; attempt < 120; attempt++) {
    let underIndex = -1;
    for (let i = 0; i < numDays; i++) {
      if (dayLoad[i] < dayMins[i]) {
        underIndex = i;
        break;
      }
    }
    if (underIndex === -1) break;
    let moved = false;
    for (let p = 0; p < staff.length && !moved; p++) {
      if (fixed[p]) continue;
      const dType = personDayShift(p);
      if (out[keyAt(p, underIndex)] || unavailable(p, underIndex)) continue;
      for (let source = 0; source < numDays; source++) {
        const sk = keyAt(p, source);
        if (pinnedCellKeys.has(sk) || out[sk] !== dType) continue;
        if (dayLoad[source] <= dayMins[source]) continue;
        clearCell(p, source);
        setCell(p, underIndex, dType);
        if (validPerson(p)) {
          moved = true;
          break;
        }
        clearCell(p, underIndex);
        setCell(p, source, dType);
      }
    }
    if (!moved) break;
  }

  // Phase 5b: Move T2 shifts if understaffed.
  if (hasAfternoon) {
    for (let attempt = 0; attempt < 120; attempt++) {
      let underIndex = -1;
      for (let i = 0; i < numDays; i++) {
        if (t2Load[i] < afternoonMins[i]) {
          underIndex = i;
          break;
        }
      }
      if (underIndex === -1) break;
      let moved = false;
      for (let p = 0; p < staff.length && !moved; p++) {
        if (fixed[p]) continue;
        if (out[keyAt(p, underIndex)] || unavailable(p, underIndex)) continue;
        for (let source = 0; source < numDays; source++) {
          const sk = keyAt(p, source);
          if (pinnedCellKeys.has(sk) || out[sk] !== "T2") continue;
          if (t2Load[source] <= afternoonMins[source]) continue;
          clearCell(p, source);
          setCell(p, underIndex, "T2");
          if (validPerson(p)) {
            moved = true;
            break;
          }
          clearCell(p, underIndex);
          setCell(p, source, "T2");
        }
      }
      if (!moved) break;
    }
  }

  // Phase 5c: Move Night shifts from nights above nightMin to understaffed nights.
  if (rules.hasNights && rules.nightMin > 0) {
    for (let attempt = 0; attempt < 120; attempt++) {
      let underIndex = -1;
      for (let i = 0; i < numDays; i++) {
        if (nightLoad[i] < rules.nightMin) {
          underIndex = i;
          break;
        }
      }
      if (underIndex === -1) break;
      let moved = false;
      for (let p = 0; p < staff.length && !moved; p++) {
        if (fixed[p]) continue;
        const nType = personNightShift(p);
        if (out[keyAt(p, underIndex)] || unavailable(p, underIndex)) continue;
        for (let source = 0; source < numDays; source++) {
          const sk = keyAt(p, source);
          if (pinnedCellKeys.has(sk) || out[sk] !== nType) continue;
          if (nightLoad[source] <= rules.nightMin) continue;
          clearCell(p, source);
          setCell(p, underIndex, nType);
          if (validPerson(p)) {
            moved = true;
            break;
          }
          clearCell(p, underIndex);
          setCell(p, source, nType);
        }
      }
      if (!moved) break;
    }
  }

  // Phase 5d: excepție izolată (max 1/lună/persoană) — tură în ziua i+2 după noapte,
  // doar dacă norma nu s-a putut completa altfel.
  if (shortRestEnabled || shortDayEnabled) shortRestPhase = true;
  if (shortRestEnabled) {
    for (let p = 0; p < staff.length; p++) {
      if (fixed[p] || personIs8h(p) || totalDayLike(p) >= norms[p].dayTarget) continue;
      if (shortNightRestDays(read(p), numDays).length >= 1) continue;
      const dType = personDayShift(p);
      const candidates = dates
        .map((_, i) => i)
        .filter((i) => dayLoad[i] < dayCap(i) && can(p, i, dType, shortRestOpts))
        .sort((a, b) => dayLoad[a] - dayLoad[b] || premiumTable[dType][a] - premiumTable[dType][b]);
      for (const di of candidates) {
        setCell(p, di, dType);
        if (shortNightRestDays(read(p), numDays).length === 1) {
          counts[p].d++;
          counts[p].p += premiumTable[dType][di];
          break;
        }
        clearCell(p, di);
      }
    }
  }

  // Phase 5e: excepție izolată (max 1/lună/persoană) — Z chiar în ziua de după o tură Z,
  // doar dacă norma nu s-a putut completa altfel.
  if (shortDayEnabled) {
    for (let p = 0; p < staff.length; p++) {
      if (fixed[p] || personIs8h(p) || totalDayLike(p) >= norms[p].dayTarget) continue;
      if (shortDayRestDays(read(p), numDays).length >= 1) continue;
      const candidates = dates
        .map((_, i) => i)
        .filter((i) => dayLoad[i] < dayCap(i) && can(p, i, "Z", shortDayOpts))
        .sort((a, b) => dayLoad[a] - dayLoad[b] || premiumTable.Z[a] - premiumTable.Z[b]);
      for (const di of candidates) {
        setCell(p, di, "Z");
        if (shortDayRestDays(read(p), numDays).length === 1) {
          counts[p].d++;
          counts[p].p += premiumTable.Z[di];
          break;
        }
        clearCell(p, di);
      }
    }
  }

  // Phase 6: Local search pairwise swaps of identical shift type to equalize premium hours.
  // Evaluează doar persoanele active (cu targetShifts > 0) și fără model fix, în O(1) pe swap.
  const activeFairIndices: number[] = [];
  for (let p = 0; p < staff.length; p++) {
    if (!fixed[p] && norms[p].targetShifts > 0) activeFairIndices.push(p);
  }

  if (activeFairIndices.length > 1) {
    const activeRestOpts = shortRestPhase ? lenientOpts : restOpts;
    const premiums = new Float64Array(staff.length);
    for (let p = 0; p < staff.length; p++) {
      let sum = carryIn[p] + previousPremium[p];
      for (let i = 0; i < numDays; i++) {
        sum += lookupPremiumHours(premiumTable, i, out[keyAt(p, i)]);
      }
      premiums[p] = sum;
    }

    const computeFairness = (
      modP = -1,
      deltaP = 0,
      modQ = -1,
      deltaQ = 0,
    ): number => {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      const len = activeFairIndices.length;
      for (let idx = 0; idx < len; idx++) {
        const i = activeFairIndices[idx];
        const v = premiums[i] + (i === modP ? deltaP : i === modQ ? deltaQ : 0);
        if (v < min) min = v;
        if (v > max) max = v;
        sum += v;
      }
      const avg = sum / len;
      let sq = 0;
      for (let idx = 0; idx < len; idx++) {
        const i = activeFairIndices[idx];
        const diff = premiums[i] + (i === modP ? deltaP : i === modQ ? deltaQ : 0) - avg;
        sq += diff * diff;
      }
      return (max - min) * 10000 + sq;
    };

    const allowedForCell = (p: number, di: number, s: WorkShift): boolean => {
      if (unavailable(p, di)) return false;
      const holidayZ = holidayZOn && personIs8h(p) && isHolidayDay[di] === 1;
      return holidayZ ? s === "Z" || s === "T3" : personAllowsShift(p, s);
    };

    for (let attempt = 0; attempt < 120; attempt++) {
      const score = computeFairness();
      let best:
        | { p: number; q: number; a: number; b: number; type: WorkShift; delta: number; score: number }
        | undefined;

      for (let pi = 0; pi < activeFairIndices.length; pi++) {
        const p = activeFairIndices[pi];
        for (let qi = 0; qi < activeFairIndices.length; qi++) {
          const q = activeFairIndices[qi];
          if (p === q || premiums[p] <= premiums[q]) continue;

          for (let a = 0; a < numDays; a++) {
            const pka = keyAt(p, a);
            if (pinnedCellKeys.has(pka)) continue;
            const type = out[pka];
            if (!isWorkShift(type)) continue;
            const hoursA = premiumTable[type][a];
            if (hoursA === 0 || out[keyAt(q, a)]) continue;
            if (!allowedForCell(q, a, type)) continue;

            const isNight = type === "N" || type === "T3";
            const wA = dayWeekIdx[a];

            for (let b = 0; b < numDays; b++) {
              const qkb = keyAt(q, b);
              if (out[qkb] !== type || out[keyAt(p, b)] || pinnedCellKeys.has(qkb)) continue;
              const hoursB = premiumTable[type][b];
              if (hoursB >= hoursA) continue;
              if (!allowedForCell(p, b, type)) continue;

              const wB = dayWeekIdx[b];
              if (isNight && wA !== wB) {
                if (weekNightCounts[p * numWeeks + wB] + 1 > rules.weeklyNights) continue;
                if (weekNightCounts[q * numWeeks + wA] + 1 > rules.weeklyNights) continue;
              }

              const delta = hoursA - hoursB;
              const candidateScore = computeFairness(p, -delta, q, delta);
              if (candidateScore >= score || (best && candidateScore >= best.score)) continue;

              // Validare locală O(1) pe celulele modificate
              delete out[pka];
              delete out[qkb];
              out[keyAt(p, b)] = type;
              out[keyAt(q, a)] = type;

              let ok =
                restConflicts(read(p), b, type, activeRestOpts).length === 0 &&
                restConflicts(read(q), a, type, activeRestOpts).length === 0;
              if (ok && shortRestPhase) {
                if (shortRestEnabled) {
                  ok =
                    shortNightRestDays(read(p), numDays).length <= 1 &&
                    shortNightRestDays(read(q), numDays).length <= 1;
                }
                if (ok && shortDayEnabled) {
                  ok =
                    shortDayRestDays(read(p), numDays).length <= 1 &&
                    shortDayRestDays(read(q), numDays).length <= 1;
                }
              }

              delete out[keyAt(p, b)];
              delete out[keyAt(q, a)];
              out[pka] = type;
              out[qkb] = type;

              if (ok) {
                best = { p, q, a, b, type, delta, score: candidateScore };
              }
            }
          }
        }
      }

      if (!best) break;
      clearCell(best.p, best.a);
      clearCell(best.q, best.b);
      setCell(best.p, best.b, best.type);
      setCell(best.q, best.a, best.type);
      premiums[best.p] -= best.delta;
      premiums[best.q] += best.delta;
    }
  }

  return out;
}

/**
 * Generează programul încercând mai multe ordini ale persoanelor (euristica depinde de ordine)
 * și îl păstrează pe cel cu cele mai puține lipsuri de normă și goluri de acoperire.
 * Nu se aplică rotațiilor sau persoanelor cu model fix: ciclul lor depinde de poziția în listă.
 */
export function generateSchedule(
  year: number,
  month: number,
  pinnedOffDays: Schedule,
  staff: StaffMember[],
  prefs: Preferences,
  rules: Rules,
  previous: Schedule = {},
  following: Schedule = {},
  holidayHistory: Record<string, number> = {},
  options: GenerateOptions = {},
): Schedule {
  const seed = options.seed ?? 0;
  const hasPattern = personPatterns(staff, prefs, rules).some((x) => x !== null);
  const canRotateOrder = staff.length >= 3 && !hasPattern && !rotationMode(rules);

  const initialShift = canRotateOrder && seed > 0 ? seed % staff.length : 0;
  const baseStaff =
    initialShift > 0 ? [...staff.slice(initialShift), ...staff.slice(0, initialShift)] : staff;

  const first = generateScheduleOnce(
    year,
    month,
    pinnedOffDays,
    baseStaff,
    prefs,
    rules,
    previous,
    following,
    holidayHistory,
    seed,
  );
  if (!canRotateOrder) return first;

  const score = (schedule: Schedule): number => {
    const v = validateSchedule(year, month, schedule, staff, prefs, rules, previous, following);
    let total = 0;
    for (const member of staff) total += Math.abs(v.stats[member.id]?.diff ?? 0);
    for (const w of v.warnings) {
      if (w.startsWith("Ziua")) total += 100;
      else if (w.includes("nopți din")) total += 12;
    }
    return total;
  };

  let best = first;
  let bestScore = score(first);
  const attempts = Math.min(staff.length - 1, 7);
  for (let k = 1; k <= attempts && bestScore > 0; k++) {
    const rot = (initialShift + k) % staff.length;
    const rotated = [...staff.slice(rot), ...staff.slice(0, rot)];
    const candidate = generateScheduleOnce(
      year,
      month,
      pinnedOffDays,
      rotated,
      prefs,
      rules,
      previous,
      following,
      holidayHistory,
      seed,
    );
    const candidateScore = score(candidate);
    if (candidateScore < bestScore) {
      best = candidate;
      bestScore = candidateScore;
    }
  }
  return best;
}

export function generateForCategories(
  year: number,
  month: number,
  currentSchedule: Schedule,
  categories: StaffCategory[],
  staff: StaffMember[],
  prefs: Preferences,
  previous: Schedule = {},
  following: Schedule = {},
  targetCategoryId?: string,
  holidayHistory: Record<string, number> = {},
  options: GenerateOptions = {},
): Schedule {
  const catsToRun = targetCategoryId
    ? categories.filter((c) => c.id === targetCategoryId)
    : categories;
  const groupsToRun = buildGroups(catsToRun, staff, prefs).filter(
    (g) => !options.targetLocationId || g.location?.id === options.targetLocationId,
  );
  const affectedStaffIds = new Set(groupsToRun.flatMap((g) => g.staff.map((m) => m.id)));

  const result: Schedule = {};
  for (const [k, v] of Object.entries(currentSchedule)) {
    const sep = k.lastIndexOf(":");
    const staffId = sep > 0 ? k.slice(0, sep) : "";
    if (!affectedStaffIds.has(staffId)) {
      result[k] = v;
    }
  }

  const pinnedKeys = options.pinnedKeys;

  // Fiecare punct de lucru (sau categoria, dacă nu are puncte) se generează separat, cu regulile lui.
  for (const group of groupsToRun) {
    const groupIds = new Set(group.staff.map((m) => m.id));
    const groupPinned: Schedule = {};
    for (const [k, v] of Object.entries(currentSchedule)) {
      const keepOffDay = v === "C" || v === "L" || v === "R";
      const keepPinned = Boolean(pinnedKeys?.has(k));
      if (!keepOffDay && !keepPinned) continue;
      const sep = k.lastIndexOf(":");
      if (sep > 0 && groupIds.has(k.slice(0, sep))) {
        groupPinned[k] = v;
      }
    }
    const generated = generateSchedule(
      year,
      month,
      groupPinned,
      group.staff,
      prefs,
      group.rules,
      previous,
      following,
      holidayHistory,
      options,
    );
    Object.assign(result, generated);
  }

  return result;
}
