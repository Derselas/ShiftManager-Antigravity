import assert from "node:assert/strict";
import test from "node:test";
import { generateSchedule } from "../lib/generator.ts";
import { buildPremiumTable, holidayMapWithNextYear, monthDays } from "../lib/holidays.ts";
import { restConflicts, staffShiftReader } from "../lib/rest-rules.ts";
import {
  ensureMigratedStorage,
  exportFullBackup,
  loadMonthData,
  parseBackupJson,
} from "../lib/storage.ts";
import { DEFAULT_RULES, DEFAULT_STAFF } from "../lib/types.ts";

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

test("generates valid schedule respecting extended night rest in under 250ms", () => {
  const t0 = performance.now();
  const schedule = generateSchedule(2026, 9, {}, DEFAULT_STAFF, {}, DEFAULT_RULES);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 250, `Expected <250ms, got ${elapsed.toFixed(1)}ms`);
  for (const m of DEFAULT_STAFF) {
    const read = staffShiftReader(schedule, {}, {}, m.id, 31, 30);
    for (let d = 0; d < 31; d++) {
      assert.deepEqual(restConflicts(read, d, read(d)), []);
    }
  }
});

test("Dec 31 night shift recognizes Jan 1 (Anul Nou) as 7h legal holiday", () => {
  const dates = monthDays(2026, 11);
  const holidays = holidayMapWithNextYear(2026);
  const table = buildPremiumTable(dates, holidays);
  assert.equal(table.N[30], 7);
});

test("localStorage migration and multi-month v3 backup/import work cleanly", () => {
  const storage = new MemoryStorage();
  storage.setItem("shift-manager-staff", JSON.stringify(["Ana", "Ion"]));
  storage.setItem("shift-manager-2026-9", JSON.stringify({ "0-0": "D", "1-1": "N" }));
  const { staff, rules } = ensureMigratedStorage(storage);
  const oct = loadMonthData(storage, 2026, 9, staff);
  assert.equal(oct.schedule["staff-1:0"], "D");
  assert.equal(oct.schedule["staff-2:1"], "N");

  const backup = exportFullBackup(storage, staff, rules, 2026, 9, oct);
  const parsed = parseBackupJson(JSON.stringify(backup));
  assert.equal(parsed.monthCount, 1);
  assert.equal(parsed.importedMonths["2026-9"].schedule["staff-1:0"], "D");
});
