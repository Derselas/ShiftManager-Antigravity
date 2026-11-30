import assert from "node:assert/strict";
import test from "node:test";
import {
  addMonthVersion,
  addStaffMember,
  deleteStaffMember,
  exportDatabaseBackup,
  getDb,
  getMonthBundle,
  importDatabaseBackup,
  renameStaffMember,
  replaceMonthSchedule,
  resetDbCacheForTests,
  saveRules,
  saveStaffPreference,
} from "../lib/db.ts";
import { generateSchedule } from "../lib/generator.ts";
import { buildPremiumTable, holidayMapWithNextYear, monthDays } from "../lib/holidays.ts";
import { restConflicts, staffShiftReader } from "../lib/rest-rules.ts";
import { DEFAULT_RULES, shiftKey } from "../lib/types.ts";

test("SQLite repository CRUD, server generation, and backup/import roundtrip", () => {
  resetDbCacheForTests();
  const db = getDb(":memory:");

  const initial = getMonthBundle(2026, 9, db);
  assert.equal(initial.staff.length, 8);
  assert.equal(initial.rules.monthlyNights, 5);

  const added = addStaffMember("Elena Test", db);
  renameStaffMember(added.id, "Elena Nou", db);
  saveStaffPreference(
    2026,
    9,
    added.id,
    { unavailable: [2, 3], preferred: [10], preferredShift: "N" },
    db,
  );
  saveRules({ ...DEFAULT_RULES, nightMax: 2 }, db);

  const afterEdit = getMonthBundle(2026, 9, db);
  assert.equal(afterEdit.staff.length, 9);
  assert.equal(afterEdit.staff.at(-1)?.name, "Elena Nou");
  assert.deepEqual(afterEdit.prefs[added.id].unavailable, [2, 3]);

  // Generate & persist
  const schedule = generateSchedule(
    2026,
    9,
    { [shiftKey(added.id, 0)]: "C" },
    afterEdit.staff,
    afterEdit.prefs,
    afterEdit.rules,
  );
  replaceMonthSchedule(2026, 9, schedule, db);
  addMonthVersion(2026, 9, "Test v1", schedule, db);

  const saved = getMonthBundle(2026, 9, db);
  assert.equal(saved.schedule[shiftKey(added.id, 0)], "C");
  assert.equal(saved.versions.length, 1);

  // Verify rest rules across all staff
  for (const m of saved.staff) {
    const read = staffShiftReader(saved.schedule, {}, {}, m.id, 31, 30);
    for (let d = 0; d < 31; d++) {
      assert.deepEqual(restConflicts(read, d, read(d)), []);
    }
  }

  // Export v3 & import into a fresh DB
  const backup = exportDatabaseBackup(2026, 9, db);
  assert.equal(backup.version, 3);
  assert.ok(backup.months["2026-9"]);

  deleteStaffMember(added.id, db);
  assert.equal(getMonthBundle(2026, 9, db).staff.length, 8);

  const imported = importDatabaseBackup(backup as unknown as Record<string, unknown>, db);
  assert.equal(imported.monthCount, 1);
  assert.equal(getMonthBundle(2026, 9, db).staff.length, 9);

  resetDbCacheForTests();
});

test("Dec 31 night shift recognizes Jan 1 (Anul Nou) as 7h legal holiday", () => {
  const dates = monthDays(2026, 11);
  const holidays = holidayMapWithNextYear(2026);
  const table = buildPremiumTable(dates, holidays);
  assert.equal(table.N[30], 7);
});
