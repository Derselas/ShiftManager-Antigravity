import assert from "node:assert/strict";
import test from "node:test";
import { generateForCategories } from "../lib/generator.ts";
import { buildPremiumTable, holidayMapWithNextYear, monthDays } from "../lib/holidays.ts";
import { restConflicts, staffShiftReader } from "../lib/rest-rules.ts";
import {
  ensureMigratedStorage,
  exportFullBackup,
  loadMonthData,
  parseBackupJson,
} from "../lib/storage.ts";
import { DEFAULT_CATEGORIES, DEFAULT_STAFF, shiftKey } from "../lib/types.ts";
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

test("generates multi-category schedule: 12h with nights vs 8h day-only without nights", () => {
  const t0 = performance.now();
  const schedule = generateForCategories(
    2026,
    9,
    {},
    DEFAULT_CATEGORIES,
    DEFAULT_STAFF,
    {},
  );
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 400, `Expected <400ms for all 3 categories, got ${elapsed.toFixed(1)}ms`);

  // Asistenți medicali: strict rest rules (no consecutive D, 2 days off after N)
  const asistenti = DEFAULT_STAFF.filter((m) => m.categoryId === "cat-asistenti");
  for (const m of asistenti) {
    const read = staffShiftReader(schedule, {}, {}, m.id, 31, 30);
    for (let d = 0; d < 31; d++) {
      assert.deepEqual(restConflicts(read, d, read(d), { allowConsecutiveDays: false }), []);
    }
  }

  // Îngrijitoare: 8h day-only, 0 nights, consecutive days allowed
  const ingCat = DEFAULT_CATEGORIES.find((c) => c.id === "cat-ingrijitoare")!;
  const ingStaff = DEFAULT_STAFF.filter((m) => m.categoryId === "cat-ingrijitoare");
  const ingValidation = validateSchedule(2026, 9, schedule, ingStaff, {}, ingCat.rules);
  for (const m of ingStaff) {
    assert.equal(ingValidation.stats[m.id].n, 0, "Îngrijitoare must have 0 night shifts");
    assert.ok(ingValidation.stats[m.id].d > 0, "Îngrijitoare must have day shifts");
  }

  // Single-category generation preserves other categories untouched
  const sentinelKey = shiftKey(ingStaff[0].id, 0);
  const beforeIng = schedule[sentinelKey];
  const regenAsistentiOnly = generateForCategories(
    2026,
    9,
    schedule,
    DEFAULT_CATEGORIES,
    DEFAULT_STAFF,
    {},
    {},
    {},
    "cat-asistenti",
  );
  assert.equal(regenAsistentiOnly[sentinelKey], beforeIng);
});

test("Dec 31 night shift recognizes Jan 1 (Anul Nou) as 7h legal holiday", () => {
  const dates = monthDays(2026, 11);
  const holidays = holidayMapWithNextYear(2026);
  const table = buildPremiumTable(dates, holidays);
  assert.equal(table.N[30], 7);
});

test("migrates v3 localStorage to v4 multi-category and roundtrips v4 backup", () => {
  const storage = new MemoryStorage();
  storage.setItem("shift-manager-staff", JSON.stringify(["Ana", "Ion"]));
  storage.setItem("shift-manager-2026-9", JSON.stringify({ "0-0": "D", "1-1": "N" }));

  const { categories, staff } = ensureMigratedStorage(storage);
  assert.equal(categories.length, 3);
  assert.equal(categories[0].color, "blue");
  assert.equal(categories[1].color, "green");
  assert.equal(categories[2].color, "lightblue");
  assert.equal(staff[0].categoryId, "cat-asistenti");

  const oct = loadMonthData(storage, 2026, 9, staff);
  assert.equal(oct.schedule["staff-1:0"], "D");
  assert.equal(oct.schedule["staff-2:1"], "N");

  const backup = exportFullBackup(storage, categories, staff, 2026, 9, oct);
  assert.equal(backup.version, 4);
  const parsed = parseBackupJson(JSON.stringify(backup));
  assert.equal(parsed.categories.length, 3);
  assert.equal(parsed.importedMonths["2026-9"].schedule["staff-1:0"], "D");
});
