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

  const dates = monthDays(year, month);
  const previousDays = new Date(year, month, 0).getDate();
  const holidays = holidayMapWithNextYear(year);
  const premiumTable = buildPremiumTable(dates, holidays, rules.shiftHours);
  const workingDays = countMonthWorkingDays(dates, holidays);
  const workdays = dates.map((d) => isWorkday(d, holidays));
  const weekKeys = dates.map((d) => weekKey(d));
  const restOpts = { allowConsecutiveDays: rules.allowConsecutiveDays };

  // Preserves both C (concediu) and L (liber) — neither can be overwritten by work shifts.
  // Only C reduces the monthly norm (handled inside computePersonNorm).
  const out: Schedule = { ...pinnedOffDays };
  const norms = staff.map((member) =>
    computePersonNorm(dates, holidays, pinnedOffDays, member.id, rules, workingDays, prefs[member.id]),
  );
  const counts = staff.map(() => ({ z: 0, n: 0, p: 0 }));

  const unavailable = (p: number, di: number): boolean =>
    Boolean(prefs[staff[p].id]?.unavailable.includes(di + 1));

  const prefersDay = (p: number, di: number): boolean =>
    Boolean(prefs[staff[p].id]?.preferred.includes(di + 1));

  const preferredShift = (p: number) => prefs[staff[p].id]?.preferredShift ?? "any";

  const read = (p: number) =>
    staffShiftReader(out, previous, following, staff[p].id, dates.length, previousDays);

  const dayLoad = (di: number, type: "Z" | "N"): number => {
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

  const can = (p: number, di: number, type: "Z" | "N"): boolean => {
    if (type === "N" && (!rules.hasNights || preferredShift(p) === "Z")) return false;
    const id = staff[p].id;
    if (out[shiftKey(id, di)] || unavailable(p, di)) return false;
    if (counts[p].z + counts[p].n >= norms[p].targetShifts) return false;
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
      if (isWorkShift(s) && unavailable(p, i)) return false;
      if (s === "N") {
        if (!rules.hasNights || preferredShift(p) === "Z") return false;
        const w = weekKeys[i];
        weeks[w] = (weeks[w] || 0) + 1;
        if (weeks[w] > rules.weeklyNights) return false;
      }
      if (restConflicts(reader, i, s, restOpts).length > 0) return false;
    }
    return true;
  };

  // Phase 1: Night shifts (only when category includes nights)
  if (rules.hasNights && rules.nightMax > 0) {
    const maxTargetNights = Math.max(0, ...norms.map((n) => n.targetNights));
    const nightOrder = staff
      .map((_, p) => p)
      .sort((a, b) => {
        const prefA = preferredShift(a) === "N" ? -1 : preferredShift(a) === "Z" ? 1 : 0;
        const prefB = preferredShift(b) === "N" ? -1 : preferredShift(b) === "Z" ? 1 : 0;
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
            const pairPremA = premiumTable.N[a] + (a > 0 ? premiumTable.Z[a - 1] : 0);
            const pairPremB = premiumTable.N[b] + (b > 0 ? premiumTable.Z[b - 1] : 0);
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
          if (i === 0 || counts[p].z >= norms[p].dayTarget) return true;
          return can(p, i - 1, "Z") && dayLoad(i - 1, "Z") < dayCap(i - 1);
        });

        if (di !== undefined) {
          if (di > 0 && counts[p].z < norms[p].dayTarget && can(p, di - 1, "Z")) {
            out[shiftKey(id, di - 1)] = "Z";
            counts[p].z++;
            counts[p].p += premiumTable.Z[di - 1];
          }
          out[shiftKey(id, di)] = "N";
          counts[p].n++;
          counts[p].p += premiumTable.N[di];
        }
      }
    }
  }

  // Phase 2: Day shifts (Z)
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

  let guard = 0;
  while (counts.some((c, p) => c.z < norms[p].dayTarget) && guard++ < 600) {
    let changed = false;
    for (const di of ordered) {
      if (dayLoad(di, "Z") >= dayCap(di)) continue;
      const people = staff
        .map((_, p) => p)
        .filter((p) => counts[p].z < norms[p].dayTarget && can(p, di, "Z"))
        .sort((a, b) => {
          const an = di + 1 < dates.length && out[shiftKey(staff[a].id, di + 1)] === "N" ? -4 : 0;
          const bn = di + 1 < dates.length && out[shiftKey(staff[b].id, di + 1)] === "N" ? -4 : 0;
          const ap = prefersDay(a, di) ? -2 : 0;
          const bp = prefersDay(b, di) ? -2 : 0;
          const as = preferredShift(a) === "Z" ? -1 : 0;
          const bs = preferredShift(b) === "Z" ? -1 : 0;
          return (
            an - bn ||
            ap - bp ||
            as - bs ||
            counts[a].z - counts[b].z ||
            counts[a].p - counts[b].p
          );
        });
      if (people.length > 0) {
        const p = people[0];
        out[shiftKey(staff[p].id, di)] = "Z";
        counts[p].z++;
        counts[p].p += premiumTable.Z[di];
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Phase 3: Greedy completion of remaining day shifts without exceeding capacity.
  for (let p = 0; p < staff.length; p++) {
    for (let attempt = 0; counts[p].z < norms[p].dayTarget && attempt < dates.length * 2; attempt++) {
      const candidates = dates
        .map((_, i) => i)
        .filter((i) => can(p, i, "Z"))
        .sort((a, b) => {
          const loadA = dayLoad(a, "Z");
          const loadB = dayLoad(b, "Z");
          return (
            Number(loadA >= dayCap(a)) - Number(loadB >= dayCap(b)) ||
            loadA - loadB ||
            premiumTable.Z[a] - premiumTable.Z[b]
          );
        });
      const di = candidates.find((i) => dayLoad(i, "Z") < dayCap(i));
      if (di === undefined) break;
      out[shiftKey(staff[p].id, di)] = "Z";
      counts[p].z++;
      counts[p].p += premiumTable.Z[di];
    }
  }

  // Phase 4: 1-hop displacement repair if a day is at capacity.
  for (let p = 0; p < staff.length; p++) {
    while (counts[p].z < norms[p].dayTarget) {
      let repaired = false;
      for (let di = 0; di < dates.length && !repaired; di++) {
        if (!can(p, di, "Z")) continue;
        const occupants = staff
          .map((_, q) => q)
          .filter((q) => out[shiftKey(staff[q].id, di)] === "Z");
        if (occupants.length < dayCap(di)) {
          out[shiftKey(staff[p].id, di)] = "Z";
          counts[p].z++;
          counts[p].p += premiumTable.Z[di];
          repaired = true;
          break;
        }
        for (const q of occupants) {
          const qId = staff[q].id;
          delete out[shiftKey(qId, di)];
          counts[q].z--;
          const replacement = dates.findIndex(
            (_, i) => i !== di && can(q, i, "Z") && dayLoad(i, "Z") < dayCap(i),
          );
          if (replacement !== -1) {
            out[shiftKey(qId, replacement)] = "Z";
            counts[q].z++;
            counts[q].p += premiumTable.Z[replacement] - premiumTable.Z[di];
            out[shiftKey(staff[p].id, di)] = "Z";
            counts[p].z++;
            counts[p].p += premiumTable.Z[di];
            repaired = true;
            break;
          }
          out[shiftKey(qId, di)] = "Z";
          counts[q].z++;
        }
      }
      if (!repaired) break;
    }
  }

  // Phase 5a: Move Day shifts from days above minimum to understaffed days.
  for (let attempt = 0; attempt < 120; attempt++) {
    const underIndex = dates.findIndex((_, i) => dayLoad(i, "Z") < dayMin(i));
    if (underIndex === -1) break;
    let moved = false;
    for (let p = 0; p < staff.length && !moved; p++) {
      const id = staff[p].id;
      if (out[shiftKey(id, underIndex)] || unavailable(p, underIndex)) continue;
      for (let source = 0; source < dates.length; source++) {
        if (out[shiftKey(id, source)] !== "Z") continue;
        if (dayLoad(source, "Z") <= dayMin(source)) continue;
        delete out[shiftKey(id, source)];
        out[shiftKey(id, underIndex)] = "Z";
        if (validPerson(p)) {
          moved = true;
          break;
        }
        delete out[shiftKey(id, underIndex)];
        out[shiftKey(id, source)] = "Z";
      }
    }
    if (!moved) break;
  }

  // Phase 5b: Move Night shifts from nights above nightMin to understaffed nights.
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
      | { p: number; q: number; a: number; b: number; type: "Z" | "N"; score: number }
      | undefined;

    for (let p = 0; p < staff.length; p++) {
      const pId = staff[p].id;
      for (let q = 0; q < staff.length; q++) {
        if (p === q || premiums[p] <= premiums[q]) continue;
        const qId = staff[q].id;
        for (let a = 0; a < dates.length; a++) {
          const type = out[shiftKey(pId, a)];
          if (type !== "Z" && type !== "N") continue;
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

/**
 * Generates shifts either for a single category (preserving other categories untouched)
 * or for all categories simultaneously, each obeying its own rules.
 * Preserves both C (concediu) and L (liber) cells so they are skipped during generation.
 */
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

  // Preserve shifts of untouched categories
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
