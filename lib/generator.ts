import {
  buildPremiumTable,
  holidayMapWithNextYear,
  isSpecialMoment,
  isWorkday,
  lookupPremiumHours,
  monthDays,
  weekKey,
} from "./holidays.ts";
import { computePersonNorm, countMonthWorkingDays } from "./norm.ts";
import { isWorkShift, restConflicts, staffShiftReader } from "./rest-rules.ts";
import {
  shiftKey,
  type Preferences,
  type Rules,
  type Schedule,
  type StaffCategory,
  type StaffMember,
} from "./types.ts";

type WorkShift = "Z" | "T1" | "T2" | "N";

export function generateSchedule(
  year: number,
  month: number,
  pinnedOffDays: Schedule,
  staff: StaffMember[],
  prefs: Preferences,
  rules: Rules,
  previous: Schedule = {},
  following: Schedule = {},
): Schedule {
  if (staff.length === 0) return { ...pinnedOffDays };

  const is8h = rules.shiftHours === 8;
  const dayShift: "Z" | "T1" = is8h ? "T1" : "Z";
  const hasAfternoon =
    is8h && (rules.weekdayAfternoonMax > 0 || rules.weekendAfternoonMax > 0);

  const dates = monthDays(year, month);
  const previousDays = new Date(year, month, 0).getDate();
  const holidays = holidayMapWithNextYear(year);
  const premiumTable = buildPremiumTable(dates, holidays, rules.shiftHours);
  const workingDays = countMonthWorkingDays(dates, holidays);
  const workdays = dates.map((d) => isWorkday(d, holidays));
  const weekKeys = dates.map((d) => weekKey(d));
  const restOpts = {
    shiftHours: rules.shiftHours,
    allowConsecutiveDays: rules.allowConsecutiveDays,
  };

  const out: Schedule = { ...pinnedOffDays };
  const norms = staff.map((member) =>
    computePersonNorm(
      dates,
      holidays,
      pinnedOffDays,
      member.id,
      rules,
      workingDays,
      prefs[member.id],
    ),
  );
  const counts = staff.map(() => ({ d: 0, t2: 0, n: 0, p: 0 }));

  const unavailable = (p: number, di: number): boolean =>
    Boolean(prefs[staff[p].id]?.unavailable.includes(di + 1));

  const prefersDay = (p: number, di: number): boolean =>
    Boolean(prefs[staff[p].id]?.preferred.includes(di + 1));

  const preferredShift = (p: number) => prefs[staff[p].id]?.preferredShift ?? "any";

  const personAllowsShift = (p: number, type: WorkShift): boolean => {
    const ps = preferredShift(p);
    if (type === "N") {
      if (!rules.hasNights) return false;
      if (ps === "Z" || ps === "T1" || ps === "T2") return false;
    }
    if (is8h) {
      if (type === "T1" && ps === "T2") return false;
      if (type === "T2" && (!hasAfternoon || ps === "T1")) return false;
    }
    return true;
  };

  const read = (p: number) =>
    staffShiftReader(out, previous, following, staff[p].id, dates.length, previousDays);

  const dayLoad = (di: number, type: WorkShift): number => {
    let total = 0;
    for (let q = 0; q < staff.length; q++) {
      if (out[shiftKey(staff[q].id, di)] === type) total++;
    }
    return total;
  };

  const dayCap = (di: number): number =>
    workdays[di] ? rules.weekdayDayMax : rules.weekendDayMax;
  const dayMin = (di: number): number =>
    workdays[di] ? rules.weekdayDayMin : rules.weekendDayMin;
  const afternoonCap = (di: number): number =>
    workdays[di] ? rules.weekdayAfternoonMax : rules.weekendAfternoonMax;
  const afternoonMin = (di: number): number =>
    workdays[di] ? rules.weekdayAfternoonMin : rules.weekendAfternoonMin;

  const totalWorked = (p: number) => counts[p].d + counts[p].t2 + counts[p].n;
  const totalDayLike = (p: number) => counts[p].d + counts[p].t2;

  const can = (p: number, di: number, type: WorkShift): boolean => {
    if (!personAllowsShift(p, type)) return false;
    const id = staff[p].id;
    if (out[shiftKey(id, di)] || unavailable(p, di)) return false;
    if (totalWorked(p) >= norms[p].targetShifts) return false;
    if (type === "N") {
      const w = weekKeys[di];
      let weekNights = 0;
      for (let i = 0; i < dates.length; i++) {
        if (weekKeys[i] === w && out[shiftKey(id, i)] === "N") weekNights++;
      }
      if (weekNights >= rules.weeklyNights) return false;
    }
    return restConflicts(read(p), di, type, restOpts).length === 0;
  };

  const validPerson = (p: number): boolean => {
    const id = staff[p].id;
    const reader = read(p);
    const weeks: Record<string, number> = {};
    for (let i = 0; i < dates.length; i++) {
      const s = out[shiftKey(id, i)];
      if (isWorkShift(s)) {
        if (unavailable(p, i)) return false;
        if (!personAllowsShift(p, s)) return false;
      }
      if (s === "N") {
        const w = weekKeys[i];
        weeks[w] = (weeks[w] || 0) + 1;
        if (weeks[w] > rules.weeklyNights) return false;
      }
      if (restConflicts(reader, i, s, restOpts).length > 0) return false;
    }
    return true;
  };

  // Phase 1: Night shifts (when category includes nights)
  if (rules.hasNights && rules.nightMax > 0) {
    const maxTargetNights = Math.max(0, ...norms.map((n) => n.targetNights));
    const nightOrder = staff
      .map((_, p) => p)
      .sort((a, b) => {
        const prefA = preferredShift(a) === "N" ? -1 : 0;
        const prefB = preferredShift(b) === "N" ? -1 : 0;
        return prefA - prefB || a - b;
      });

    for (let round = 0; round < maxTargetNights; round++) {
      for (const p of nightOrder) {
        if (counts[p].n >= norms[p].targetNights) continue;
        const id = staff[p].id;
        const preferredAnchor = (round * 7 + p * 3 + round * p) % dates.length;
        const average = counts.reduce((sum, c) => sum + c.p, 0) / Math.max(1, staff.length);

        const candidates = dates
          .map((_, i) => i)
          .sort((a, b) => {
            const loadDiff = dayLoad(a, "N") - dayLoad(b, "N");
            if (loadDiff !== 0) return loadDiff;
            const pairPremA =
              premiumTable.N[a] + (!is8h && a > 0 ? premiumTable[dayShift][a - 1] : 0);
            const pairPremB =
              premiumTable.N[b] + (!is8h && b > 0 ? premiumTable[dayShift][b - 1] : 0);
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
          if (!can(p, i, "N") || dayLoad(i, "N") >= rules.nightMax) return false;
          if (is8h || i === 0 || totalDayLike(p) >= norms[p].dayTarget) return true;
          return can(p, i - 1, dayShift) && dayLoad(i - 1, dayShift) < dayCap(i - 1);
        });

        if (di !== undefined) {
          if (
            !is8h &&
            di > 0 &&
            totalDayLike(p) < norms[p].dayTarget &&
            can(p, di - 1, dayShift)
          ) {
            out[shiftKey(id, di - 1)] = dayShift;
            counts[p].d++;
            counts[p].p += premiumTable[dayShift][di - 1];
          }
          out[shiftKey(id, di)] = "N";
          counts[p].n++;
          counts[p].p += premiumTable.N[di];
        }
      }
    }
  }

  // Phase 2: Afternoon shifts (T2) in 8h 3-shift mode + Day/Morning shifts (Z / T1)
  const ordered = dates
    .map((_, i) => i)
    .sort((a, b) => {
      if (rules.allowConsecutiveDays) {
        return Number(workdays[b]) - Number(workdays[a]) || a - b;
      }
      return (
        (a % 2) - (b % 2) ||
        Number(isSpecialMoment(dates[b], holidays)) -
          Number(isSpecialMoment(dates[a], holidays)) ||
        a - b
      );
    });

  if (hasAfternoon) {
    // Fill minimum T2 coverage first so every day gets its afternoon coverage
    let guardT2 = 0;
    while (counts.some((_, p) => totalDayLike(p) < norms[p].dayTarget) && guardT2++ < 400) {
      let changed = false;
      for (const di of ordered) {
        if (dayLoad(di, "T2") >= afternoonCap(di)) continue;
        // Prefer filling up to afternoonMin first, then balance with T1
        const needMin = dayLoad(di, "T2") < afternoonMin(di);
        if (!needMin && dayLoad(di, "T1") < dayMin(di)) continue;

        const people = staff
          .map((_, p) => p)
          .filter((p) => totalDayLike(p) < norms[p].dayTarget && can(p, di, "T2"))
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
          out[shiftKey(staff[p].id, di)] = "T2";
          counts[p].t2++;
          counts[p].p += premiumTable.T2[di];
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  // Phase 2b: Fill Day / Morning shifts (Z in 12h mode, T1 in 8h mode)
  let guard = 0;
  while (counts.some((_, p) => totalDayLike(p) < norms[p].dayTarget) && guard++ < 600) {
    let changed = false;
    for (const di of ordered) {
      if (dayLoad(di, dayShift) >= dayCap(di)) continue;
      const people = staff
        .map((_, p) => p)
        .filter((p) => totalDayLike(p) < norms[p].dayTarget && can(p, di, dayShift))
        .sort((a, b) => {
          const an = di + 1 < dates.length && out[shiftKey(staff[a].id, di + 1)] === "N" ? -4 : 0;
          const bn = di + 1 < dates.length && out[shiftKey(staff[b].id, di + 1)] === "N" ? -4 : 0;
          const ap = prefersDay(a, di) ? -2 : 0;
          const bp = prefersDay(b, di) ? -2 : 0;
          const as = preferredShift(a) === dayShift ? -2 : 0;
          const bs = preferredShift(b) === dayShift ? -2 : 0;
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
        out[shiftKey(staff[p].id, di)] = dayShift;
        counts[p].d++;
        counts[p].p += premiumTable[dayShift][di];
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Phase 3: Greedy completion of remaining shifts (dayShift, or T2 in 8h mode)
  for (let p = 0; p < staff.length; p++) {
    for (
      let attempt = 0;
      totalDayLike(p) < norms[p].dayTarget && attempt < dates.length * 2;
      attempt++
    ) {
      const typesToTry: ("Z" | "T1" | "T2")[] = hasAfternoon ? [dayShift, "T2"] : [dayShift];
      let placed = false;
      for (const sType of typesToTry) {
        const capFn = sType === "T2" ? afternoonCap : dayCap;
        const candidates = dates
          .map((_, i) => i)
          .filter((i) => can(p, i, sType))
          .sort((a, b) => {
            const loadA = dayLoad(a, sType);
            const loadB = dayLoad(b, sType);
            return (
              Number(loadA >= capFn(a)) - Number(loadB >= capFn(b)) ||
              loadA - loadB ||
              premiumTable[sType][a] - premiumTable[sType][b]
            );
          });
        const di = candidates.find((i) => dayLoad(i, sType) < capFn(i));
        if (di !== undefined) {
          out[shiftKey(staff[p].id, di)] = sType;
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
    while (totalDayLike(p) < norms[p].dayTarget) {
      let repaired = false;
      for (let di = 0; di < dates.length && !repaired; di++) {
        if (!can(p, di, dayShift)) continue;
        const occupants = staff
          .map((_, q) => q)
          .filter((q) => out[shiftKey(staff[q].id, di)] === dayShift);
        if (occupants.length < dayCap(di)) {
          out[shiftKey(staff[p].id, di)] = dayShift;
          counts[p].d++;
          counts[p].p += premiumTable[dayShift][di];
          repaired = true;
          break;
        }
        for (const q of occupants) {
          const qId = staff[q].id;
          delete out[shiftKey(qId, di)];
          counts[q].d--;
          const replacement = dates.findIndex(
            (_, i) => i !== di && can(q, i, dayShift) && dayLoad(i, dayShift) < dayCap(i),
          );
          if (replacement !== -1) {
            out[shiftKey(qId, replacement)] = dayShift;
            counts[q].d++;
            counts[q].p += premiumTable[dayShift][replacement] - premiumTable[dayShift][di];
            out[shiftKey(staff[p].id, di)] = dayShift;
            counts[p].d++;
            counts[p].p += premiumTable[dayShift][di];
            repaired = true;
            break;
          }
          out[shiftKey(qId, di)] = dayShift;
          counts[q].d++;
        }
      }
      if (!repaired) break;
    }
  }

  // Phase 5a: Move dayShift from days above minimum to understaffed days.
  for (let attempt = 0; attempt < 120; attempt++) {
    const underIndex = dates.findIndex((_, i) => dayLoad(i, dayShift) < dayMin(i));
    if (underIndex === -1) break;
    let moved = false;
    for (let p = 0; p < staff.length && !moved; p++) {
      const id = staff[p].id;
      if (out[shiftKey(id, underIndex)] || unavailable(p, underIndex)) continue;
      for (let source = 0; source < dates.length; source++) {
        if (out[shiftKey(id, source)] !== dayShift) continue;
        if (dayLoad(source, dayShift) <= dayMin(source)) continue;
        delete out[shiftKey(id, source)];
        out[shiftKey(id, underIndex)] = dayShift;
        if (validPerson(p)) {
          moved = true;
          break;
        }
        delete out[shiftKey(id, underIndex)];
        out[shiftKey(id, source)] = dayShift;
      }
    }
    if (!moved) break;
  }

  // Phase 5b: Move T2 shifts if understaffed in 8h mode.
  if (hasAfternoon) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const underIndex = dates.findIndex((_, i) => dayLoad(i, "T2") < afternoonMin(i));
      if (underIndex === -1) break;
      let moved = false;
      for (let p = 0; p < staff.length && !moved; p++) {
        const id = staff[p].id;
        if (out[shiftKey(id, underIndex)] || unavailable(p, underIndex)) continue;
        for (let source = 0; source < dates.length; source++) {
          if (out[shiftKey(id, source)] !== "T2") continue;
          if (dayLoad(source, "T2") <= afternoonMin(source)) continue;
          delete out[shiftKey(id, source)];
          out[shiftKey(id, underIndex)] = "T2";
          if (validPerson(p)) {
            moved = true;
            break;
          }
          delete out[shiftKey(id, underIndex)];
          out[shiftKey(id, source)] = "T2";
        }
      }
      if (!moved) break;
    }
  }

  // Phase 5c: Move Night shifts from nights above nightMin to understaffed nights.
  if (rules.hasNights && rules.nightMin > 0) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const underIndex = dates.findIndex((_, i) => dayLoad(i, "N") < rules.nightMin);
      if (underIndex === -1) break;
      let moved = false;
      for (let p = 0; p < staff.length && !moved; p++) {
        const id = staff[p].id;
        if (out[shiftKey(id, underIndex)] || unavailable(p, underIndex)) continue;
        for (let source = 0; source < dates.length; source++) {
          if (out[shiftKey(id, source)] !== "N") continue;
          if (dayLoad(source, "N") <= rules.nightMin) continue;
          delete out[shiftKey(id, source)];
          out[shiftKey(id, underIndex)] = "N";
          if (validPerson(p)) {
            moved = true;
            break;
          }
          delete out[shiftKey(id, underIndex)];
          out[shiftKey(id, source)] = "N";
        }
      }
      if (!moved) break;
    }
  }

  // Phase 6: Local search pairwise swaps of identical shift type to equalize premium hours.
  const personPremium = (p: number): number => {
    const id = staff[p].id;
    let sum = 0;
    for (let i = 0; i < dates.length; i++) {
      sum += lookupPremiumHours(premiumTable, i, out[shiftKey(id, i)]);
    }
    return sum;
  };

  const fairnessScore = (values: number[]): number => {
    const average = values.reduce((s, x) => s + x, 0) / Math.max(1, values.length);
    const spread = Math.max(...values) - Math.min(...values);
    return spread * 10000 + values.reduce((s, x) => s + (x - average) ** 2, 0);
  };

  for (let attempt = 0; attempt < 120; attempt++) {
    const premiums = staff.map((_, p) => personPremium(p));
    const score = fairnessScore(premiums);
    let best:
      | { p: number; q: number; a: number; b: number; type: WorkShift; score: number }
      | undefined;

    for (let p = 0; p < staff.length; p++) {
      const pId = staff[p].id;
      for (let q = 0; q < staff.length; q++) {
        if (p === q || premiums[p] <= premiums[q]) continue;
        const qId = staff[q].id;
        for (let a = 0; a < dates.length; a++) {
          const type = out[shiftKey(pId, a)];
          if (!isWorkShift(type)) continue;
          const hoursA = premiumTable[type][a];
          if (hoursA === 0 || out[shiftKey(qId, a)]) continue;
          for (let b = 0; b < dates.length; b++) {
            if (out[shiftKey(qId, b)] !== type || out[shiftKey(pId, b)]) continue;
            const hoursB = premiumTable[type][b];
            if (hoursB >= hoursA) continue;

            delete out[shiftKey(pId, a)];
            delete out[shiftKey(qId, b)];
            out[shiftKey(pId, b)] = type;
            out[shiftKey(qId, a)] = type;

            if (validPerson(p) && validPerson(q)) {
              const candidate = [...premiums];
              candidate[p] += hoursB - hoursA;
              candidate[q] += hoursA - hoursB;
              const candidateScore = fairnessScore(candidate);
              if (candidateScore < score && (!best || candidateScore < best.score)) {
                best = { p, q, a, b, type, score: candidateScore };
              }
            }

            delete out[shiftKey(pId, b)];
            delete out[shiftKey(qId, a)];
            out[shiftKey(pId, a)] = type;
            out[shiftKey(qId, b)] = type;
          }
        }
      }
    }

    if (!best) break;
    const pId = staff[best.p].id;
    const qId = staff[best.q].id;
    delete out[shiftKey(pId, best.a)];
    delete out[shiftKey(qId, best.b)];
    out[shiftKey(pId, best.b)] = best.type;
    out[shiftKey(qId, best.a)] = best.type;
  }

  return out;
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
): Schedule {
  const catsToRun = targetCategoryId
    ? categories.filter((c) => c.id === targetCategoryId)
    : categories;
  const affectedStaffIds = new Set(
    staff
      .filter((m) => catsToRun.some((c) => c.id === m.categoryId))
      .map((m) => m.id),
  );

  const result: Schedule = {};
  for (const [k, v] of Object.entries(currentSchedule)) {
    const sep = k.lastIndexOf(":");
    const staffId = sep > 0 ? k.slice(0, sep) : "";
    if (!affectedStaffIds.has(staffId)) {
      result[k] = v;
    }
  }

  for (const cat of catsToRun) {
    const catStaff = staff.filter((m) => m.categoryId === cat.id);
    const catIds = new Set(catStaff.map((m) => m.id));
    const catPinned: Schedule = {};
    for (const [k, v] of Object.entries(currentSchedule)) {
      if (v !== "C" && v !== "L") continue;
      const sep = k.lastIndexOf(":");
      if (sep > 0 && catIds.has(k.slice(0, sep))) {
        catPinned[k] = v;
      }
    }
    const generated = generateSchedule(
      year,
      month,
      catPinned,
      catStaff,
      prefs,
      cat.rules,
      previous,
      following,
    );
    Object.assign(result, generated);
  }

  return result;
}
