import assert from "node:assert/strict";
import test from "node:test";
import { generateForCategories, generateSchedule } from "../lib/generator.ts";
import { buildPremiumTable, holidayMapWithNextYear, monthDays } from "../lib/holidays.ts";
import { restConflicts, staffShiftReader } from "../lib/rest-rules.ts";
import {
  ensureMigratedStorage,
  exportFullBackup,
  loadMonthData,
  parseBackupJson,
} from "../lib/storage.ts";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_STAFF,
  RULES_8H_THREE_SHIFTS,
  shiftKey,
} from "../lib/types.ts";
import { validateSchedule } from "../lib/validator.ts";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

test("generates Z for 12h categories and preserves L (liber) without reducing monthly norm", () => {
  const asistenti = DEFAULT_STAFF.filter((m) => m.categoryId === "cat-asistenti");
  const liberKey1 = shiftKey(asistenti[0].id, 4);
  const liberKey2 = shiftKey(asistenti[0].id, 12);

  const t0 = performance.now();
  const schedule = generateForCategories(
    2026,
    9,
    { [liberKey1]: "L", [liberKey2]: "L" },
    DEFAULT_CATEGORIES,
    DEFAULT_STAFF,
    {},
  );
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 400, `Expected <400ms for all 3 categories, got ${elapsed.toFixed(1)}ms`);

  assert.equal(schedule[liberKey1], "L");
  assert.equal(schedule[liberKey2], "L");

  const asistentiCat = DEFAULT_CATEGORIES.find((c) => c.id === "cat-asistenti")!;
  const asistentiVal = validateSchedule(2026, 9, schedule, asistenti, {}, asistentiCat.rules);
  assert.equal(asistentiVal.stats[asistenti[0].id].l, 2);
  assert.equal(
    asistentiVal.stats[asistenti[0].id].targetHours,
    asistentiVal.stats[asistenti[1].id].targetHours,
  );
  for (const m of asistenti) {
    assert.ok(asistentiVal.stats[m.id].z > 0);
    const read = staffShiftReader(schedule, {}, {}, m.id, 31, 30);
    for (let d = 0; d < 31; d++) {
      assert.deepEqual(
        restConflicts(read, d, read(d), { shiftHours: 12, allowConsecutiveDays: false }),
        [],
      );
    }
  }
});

test("8h 3-shift mode generates T1, T2, N respecting T2->T1 rest and individual preferences", () => {
  const team = DEFAULT_STAFF.filter((m) => m.categoryId === "cat-ingrijitoare");
  const prefs = {
    [team[0].id]: { unavailable: [], preferred: [], preferredShift: "T1" as const },
  };
  const schedule = generateSchedule(2026, 9, {}, team, prefs, RULES_8H_THREE_SHIFTS);
  const val = validateSchedule(2026, 9, schedule, team, prefs, RULES_8H_THREE_SHIFTS);

  // Person set to Doar Dimineață (T1) gets only T1 (0 T2, 0 N)
  assert.ok(val.stats[team[0].id].t1 > 0);
  assert.equal(val.stats[team[0].id].t2, 0);
  assert.equal(val.stats[team[0].id].n, 0);

  // Team overall has T1, T2, and N shifts, with zero 8h rest conflicts (no T2->T1, no work day after N)
  const totalT2 = team.reduce((sum, m) => sum + val.stats[m.id].t2, 0);
  const totalN = team.reduce((sum, m) => sum + val.stats[m.id].n, 0);
  assert.ok(totalT2 > 0, "8h 3-shift schedule must generate T2 afternoon shifts");
  assert.ok(totalN > 0, "8h 3-shift schedule must generate N night shifts");

  for (const m of team) {
    const read = staffShiftReader(schedule, {}, {}, m.id, 31, 30);
    for (let d = 0; d < 31; d++) {
      assert.deepEqual(
        restConflicts(read, d, read(d), { shiftHours: 8, allowConsecutiveDays: true }),
        [],
      );
    }
  }
});

test("Dec 31 night shift recognizes Jan 1 (Anul Nou) as 7h legal holiday", () => {
  const dates = monthDays(2026, 11);
  const holidays = holidayMapWithNextYear(2026);
  const table = buildPremiumTable(dates, holidays);
  assert.equal(table.N[30], 7);
});

test("migrates legacy D shifts to Z and preserves T1/T2/L in v4 backup/import", () => {
  const storage = new MemoryStorage();
  storage.setItem("shift-manager-staff", JSON.stringify(["Ana", "Ion"]));
  storage.setItem(
    "shift-manager-2026-9",
    JSON.stringify({ "0-0": "D", "1-1": "N", "0-2": "L", "1-3": "T2" }),
  );

  const { categories, staff } = ensureMigratedStorage(storage);
  const oct = loadMonthData(storage, 2026, 9, staff);
  assert.equal(oct.schedule["staff-1:0"], "Z");
  assert.equal(oct.schedule["staff-2:1"], "N");
  assert.equal(oct.schedule["staff-1:2"], "L");
  assert.equal(oct.schedule["staff-2:3"], "T2");

  const backup = exportFullBackup(storage, categories, staff, 2026, 9, oct);
  const parsed = parseBackupJson(JSON.stringify(backup));
  assert.equal(parsed.importedMonths["2026-9"].schedule["staff-2:3"], "T2");
});

test("person set to Doar Zi (preferredShift: Z) never receives night shifts", () => {
  const asistenti = DEFAULT_STAFF.filter((m) => m.categoryId === "cat-asistenti");
  const dayOnlyPerson = asistenti[0];
  const prefs = {
    [dayOnlyPerson.id]: { unavailable: [], preferred: [], preferredShift: "Z" as const },
  };
  const schedule = generateForCategories(
    2026,
    9,
    {},
    DEFAULT_CATEGORIES,
    DEFAULT_STAFF,
    prefs,
    {},
    {},
    "cat-asistenti",
  );
  const asistentiCat = DEFAULT_CATEGORIES.find((c) => c.id === "cat-asistenti")!;
  const val = validateSchedule(2026, 9, schedule, asistenti, prefs, asistentiCat.rules);
  assert.equal(val.stats[dayOnlyPerson.id].n, 0);
  assert.equal(val.stats[dayOnlyPerson.id].targetNights, 0);
  assert.ok(val.stats[dayOnlyPerson.id].z > 0);
});

test("mixed team supports T1, T2, T1+T2 (no nights), and 8h 3-shift (T1+T2+N8) alongside 12h staff", () => {
  const asistenti = DEFAULT_STAFF.filter((m) => m.categoryId === "cat-asistenti");
  const prefs = {
    [asistenti[0].id]: { unavailable: [], preferred: [], preferredShift: "T1" as const },
    [asistenti[1].id]: { unavailable: [], preferred: [], preferredShift: "T1T2" as const },
    [asistenti[2].id]: { unavailable: [], preferred: [], preferredShift: "8h" as const },
  };
  const schedule = generateForCategories(
    2026,
    9,
    {},
    DEFAULT_CATEGORIES,
    DEFAULT_STAFF,
    prefs,
    {},
    {},
    "cat-asistenti",
  );
  const asistentiCat = DEFAULT_CATEGORIES.find((c) => c.id === "cat-asistenti")!;
  const val = validateSchedule(2026, 9, schedule, asistenti, prefs, asistentiCat.rules);
  assert.ok(val.stats[asistenti[0].id].t1 > 0, "T1 person gets T1 shifts");
  assert.equal(val.stats[asistenti[0].id].n, 0);
  assert.ok(val.stats[asistenti[1].id].t1 > 0 && val.stats[asistenti[1].id].t2 > 0, "T1T2 person gets both T1 and T2");
  assert.equal(val.stats[asistenti[1].id].n, 0, "T1T2 person gets 0 nights");
  assert.ok(val.stats[asistenti[2].id].n8 > 0, "8h 3-shift person gets N8 (22-07) shifts");
});
