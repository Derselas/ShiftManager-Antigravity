import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  createStaffId,
  DEFAULT_RULES,
  DEFAULT_STAFF,
  monthKey,
  shiftKey,
  type FullBackupV3,
  type MonthData,
  type Preference,
  type Preferences,
  type Rules,
  type Schedule,
  type Shift,
  type StaffMember,
  type Version,
} from "./types.ts";

export interface MonthBundle {
  year: number;
  month: number;
  staff: StaffMember[];
  rules: Rules;
  schedule: Schedule;
  prefs: Preferences;
  versions: Version[];
  previous: Schedule;
  following: Schedule;
}

let cachedDb: DatabaseSync | null = null;
let cachedPath: string | null = null;

function resolveDbPath(): string {
  return process.env.SHIFTMANAGER_DB_PATH || join(process.cwd(), "data", "shiftmanager.db");
}

export function getDb(customPath?: string): DatabaseSync {
  const targetPath = customPath ?? resolveDbPath();
  if (cachedDb && cachedPath === targetPath) return cachedDb;

  if (targetPath !== ":memory:") {
    mkdirSync(dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  if (targetPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS staff (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rules (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shifts (
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      staff_id TEXT NOT NULL,
      day_index INTEGER NOT NULL,
      shift TEXT NOT NULL CHECK (shift IN ('D', 'N', 'C')),
      PRIMARY KEY (year, month, staff_id, day_index)
    );

    CREATE INDEX IF NOT EXISTS idx_shifts_ym ON shifts(year, month);

    CREATE TABLE IF NOT EXISTS preferences (
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      staff_id TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (year, month, staff_id)
    );

    CREATE TABLE IF NOT EXISTS versions (
      id INTEGER PRIMARY KEY,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      label TEXT NOT NULL,
      schedule_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_versions_ym ON versions(year, month, id DESC);
  `);

  // Seed defaults on first run
  const staffCount = db.prepare("SELECT COUNT(*) as count FROM staff").get() as { count: number };
  if (staffCount.count === 0) {
    const insert = db.prepare("INSERT INTO staff (id, name, sort_order) VALUES (?, ?, ?)");
    DEFAULT_STAFF.forEach((m, i) => insert.run(m.id, m.name, i));
  }

  const rulesRow = db.prepare("SELECT data FROM rules WHERE id = 1").get() as
    | { data: string }
    | undefined;
  if (!rulesRow) {
    db.prepare("INSERT INTO rules (id, data) VALUES (1, ?)").run(JSON.stringify(DEFAULT_RULES));
  }

  cachedDb = db;
  cachedPath = targetPath;
  return db;
}

export function resetDbCacheForTests(): void {
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // ignore
    }
  }
  cachedDb = null;
  cachedPath = null;
}

export function getStaff(db = getDb()): StaffMember[] {
  const rows = db
    .prepare("SELECT id, name FROM staff ORDER BY sort_order ASC, id ASC")
    .all() as { id: string; name: string }[];
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

export function addStaffMember(name: string, db = getDb()): StaffMember {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Numele asistentului nu poate fi gol");
  const maxRow = db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) as m FROM staff")
    .get() as { m: number };
  const member: StaffMember = { id: createStaffId(), name: trimmed };
  db.prepare("INSERT INTO staff (id, name, sort_order) VALUES (?, ?, ?)").run(
    member.id,
    member.name,
    maxRow.m + 1,
  );
  return member;
}

export function renameStaffMember(id: string, name: string, db = getDb()): void {
  db.prepare("UPDATE staff SET name = ? WHERE id = ?").run(name, id);
}

export function deleteStaffMember(id: string, db = getDb()): void {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM staff WHERE id = ?").run(id);
    db.prepare("DELETE FROM shifts WHERE staff_id = ?").run(id);
    db.prepare("DELETE FROM preferences WHERE staff_id = ?").run(id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function getRules(db = getDb()): Rules {
  const row = db.prepare("SELECT data FROM rules WHERE id = 1").get() as
    | { data: string }
    | undefined;
  if (!row) return { ...DEFAULT_RULES };
  try {
    return { ...DEFAULT_RULES, ...(JSON.parse(row.data) as Partial<Rules>) };
  } catch {
    return { ...DEFAULT_RULES };
  }
}

export function saveRules(rules: Rules, db = getDb()): Rules {
  const merged: Rules = { ...DEFAULT_RULES, ...rules };
  db.prepare("INSERT OR REPLACE INTO rules (id, data) VALUES (1, ?)").run(JSON.stringify(merged));
  return merged;
}

export function getMonthSchedule(year: number, month: number, db = getDb()): Schedule {
  const rows = db
    .prepare("SELECT staff_id, day_index, shift FROM shifts WHERE year = ? AND month = ?")
    .all(year, month) as { staff_id: string; day_index: number; shift: Shift }[];
  const out: Schedule = {};
  for (const r of rows) {
    out[shiftKey(r.staff_id, r.day_index)] = r.shift;
  }
  return out;
}

export function replaceMonthSchedule(
  year: number,
  month: number,
  schedule: Schedule,
  db = getDb(),
): void {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM shifts WHERE year = ? AND month = ?").run(year, month);
    const insert = db.prepare(
      "INSERT INTO shifts (year, month, staff_id, day_index, shift) VALUES (?, ?, ?, ?, ?)",
    );
    for (const [k, shift] of Object.entries(schedule)) {
      if (shift !== "D" && shift !== "N" && shift !== "C") continue;
      const sep = k.lastIndexOf(":");
      if (sep <= 0) continue;
      const staffId = k.slice(0, sep);
      const dayIndex = Number(k.slice(sep + 1));
      if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 30) continue;
      insert.run(year, month, staffId, dayIndex, shift);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function getMonthPreferences(year: number, month: number, db = getDb()): Preferences {
  const rows = db
    .prepare("SELECT staff_id, data FROM preferences WHERE year = ? AND month = ?")
    .all(year, month) as { staff_id: string; data: string }[];
  const out: Preferences = {};
  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.data) as Partial<Preference>;
      out[r.staff_id] = {
        unavailable: Array.isArray(parsed.unavailable) ? parsed.unavailable.filter(Number.isInteger) : [],
        preferred: Array.isArray(parsed.preferred) ? parsed.preferred.filter(Number.isInteger) : [],
        preferredShift:
          parsed.preferredShift === "D" || parsed.preferredShift === "N"
            ? parsed.preferredShift
            : "any",
      };
    } catch {
      // skip malformed
    }
  }
  return out;
}

export function saveStaffPreference(
  year: number,
  month: number,
  staffId: string,
  pref: Preference,
  db = getDb(),
): void {
  db.prepare(
    "INSERT OR REPLACE INTO preferences (year, month, staff_id, data) VALUES (?, ?, ?, ?)",
  ).run(year, month, staffId, JSON.stringify(pref));
}

export function getMonthVersions(year: number, month: number, db = getDb()): Version[] {
  const rows = db
    .prepare(
      "SELECT id, label, schedule_json FROM versions WHERE year = ? AND month = ? ORDER BY id DESC LIMIT 8",
    )
    .all(year, month) as { id: number; label: string; schedule_json: string }[];
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    schedule: JSON.parse(r.schedule_json) as Schedule,
  }));
}

export function addMonthVersion(
  year: number,
  month: number,
  label: string,
  schedule: Schedule,
  db = getDb(),
): Version {
  const id = Date.now();
  db.prepare(
    "INSERT INTO versions (id, year, month, label, schedule_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, year, month, label, JSON.stringify(schedule), new Date().toISOString());

  // Keep latest 8 versions per month
  db.prepare(
    `DELETE FROM versions WHERE year = ? AND month = ? AND id NOT IN (
      SELECT id FROM versions WHERE year = ? AND month = ? ORDER BY id DESC LIMIT 8
    )`,
  ).run(year, month, year, month);

  return { id, label, schedule };
}

export function getMonthBundle(year: number, month: number, db = getDb()): MonthBundle {
  const prevDate = new Date(year, month - 1, 1);
  const nextDate = new Date(year, month + 1, 1);

  return {
    year,
    month,
    staff: getStaff(db),
    rules: getRules(db),
    schedule: getMonthSchedule(year, month, db),
    prefs: getMonthPreferences(year, month, db),
    versions: getMonthVersions(year, month, db),
    previous: getMonthSchedule(prevDate.getFullYear(), prevDate.getMonth(), db),
    following: getMonthSchedule(nextDate.getFullYear(), nextDate.getMonth(), db),
  };
}

export function exportDatabaseBackup(
  activeYear: number,
  activeMonth: number,
  db = getDb(),
): FullBackupV3 {
  const ymRows = db
    .prepare(
      `SELECT DISTINCT year, month FROM shifts
       UNION SELECT DISTINCT year, month FROM preferences
       UNION SELECT DISTINCT year, month FROM versions`,
    )
    .all() as { year: number; month: number }[];

  const monthSet = new Set<string>([monthKey(activeYear, activeMonth)]);
  for (const r of ymRows) monthSet.add(monthKey(r.year, r.month));

  const months: Record<string, MonthData> = {};
  for (const id of monthSet) {
    const [yStr, mStr] = id.split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    months[id] = {
      schedule: getMonthSchedule(y, m, db),
      prefs: getMonthPreferences(y, m, db),
      versions: getMonthVersions(y, m, db),
    };
  }

  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    staff: getStaff(db),
    rules: getRules(db),
    activeYear,
    activeMonth,
    months,
  };
}

function normalizeStaff(raw: unknown): StaffMember[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_STAFF;
  return raw
    .map((entry, i): StaffMember | null => {
      if (typeof entry === "string") return { id: `staff-${i + 1}`, name: entry };
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as StaffMember).id === "string" &&
        typeof (entry as StaffMember).name === "string"
      ) {
        return { id: (entry as StaffMember).id, name: (entry as StaffMember).name };
      }
      return null;
    })
    .filter((x): x is StaffMember => x !== null);
}

function migrateSchedule(raw: Record<string, unknown>, staff: StaffMember[]): Schedule {
  const out: Schedule = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== "D" && v !== "N" && v !== "C") continue;
    if (k.includes(":")) {
      out[k] = v;
      continue;
    }
    const m = /^(\d+)-(\d+)$/.exec(k);
    if (!m) continue;
    const member = staff[Number(m[1])];
    if (member) out[shiftKey(member.id, Number(m[2]))] = v;
  }
  return out;
}

function migratePrefs(raw: Record<string, unknown>, staff: StaffMember[]): Preferences {
  const out: Preferences = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== "object") continue;
    const p = v as Partial<Preference>;
    const clean: Preference = {
      unavailable: Array.isArray(p.unavailable) ? p.unavailable.filter(Number.isInteger) : [],
      preferred: Array.isArray(p.preferred) ? p.preferred.filter(Number.isInteger) : [],
      preferredShift: p.preferredShift === "D" || p.preferredShift === "N" ? p.preferredShift : "any",
    };
    if (/^\d+$/.test(k)) {
      const member = staff[Number(k)];
      if (member) out[member.id] = clean;
    } else {
      out[k] = clean;
    }
  }
  return out;
}

export function importDatabaseBackup(
  rawData: Record<string, unknown>,
  db = getDb(),
): { targetYear: number; targetMonth: number; monthCount: number } {
  let staff: StaffMember[];
  let rules: Rules;
  const importedMonths: Record<string, MonthData> = {};
  let targetYear: number;
  let targetMonth: number;

  if (
    rawData.version === 3 &&
    Array.isArray(rawData.staff) &&
    rawData.months &&
    typeof rawData.months === "object"
  ) {
    staff = normalizeStaff(rawData.staff);
    rules = { ...DEFAULT_RULES, ...(rawData.rules as Partial<Rules>) };
    for (const [mKey, mdRaw] of Object.entries(rawData.months as Record<string, unknown>)) {
      if (!/^\d{4}-\d{1,2}$/.test(mKey) || !mdRaw || typeof mdRaw !== "object") continue;
      const md = mdRaw as Partial<MonthData>;
      importedMonths[mKey] = {
        schedule: migrateSchedule((md.schedule ?? {}) as Record<string, unknown>, staff),
        prefs: migratePrefs((md.prefs ?? {}) as Record<string, unknown>, staff),
        versions: Array.isArray(md.versions)
          ? md.versions.map((v) => ({
              ...v,
              schedule: migrateSchedule(v.schedule as Record<string, unknown>, staff),
            }))
          : [],
      };
    }
    const keys = Object.keys(importedMonths);
    targetYear = Number.isInteger(rawData.activeYear)
      ? Number(rawData.activeYear)
      : Number(keys[0]?.split("-")[0] ?? new Date().getFullYear());
    targetMonth = Number.isInteger(rawData.activeMonth)
      ? Number(rawData.activeMonth)
      : Number(keys[0]?.split("-")[1] ?? new Date().getMonth());
  } else if (
    rawData.schedule &&
    typeof rawData.schedule === "object" &&
    Array.isArray(rawData.staff) &&
    Number.isInteger(rawData.year) &&
    Number.isInteger(rawData.month)
  ) {
    staff = normalizeStaff(rawData.staff);
    rules = { ...DEFAULT_RULES, ...(rawData.rules as Partial<Rules>) };
    targetYear = Number(rawData.year);
    targetMonth = Number(rawData.month);
    importedMonths[monthKey(targetYear, targetMonth)] = {
      schedule: migrateSchedule(rawData.schedule as Record<string, unknown>, staff),
      prefs: migratePrefs((rawData.prefs ?? {}) as Record<string, unknown>, staff),
      versions: Array.isArray(rawData.versions)
        ? (rawData.versions as Version[]).map((v) => ({
            ...v,
            schedule: migrateSchedule(v.schedule as Record<string, unknown>, staff),
          }))
        : [],
    };
  } else {
    throw new Error("Fișierul nu este o copie ShiftManager validă");
  }

  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM staff").run();
    const insertStaff = db.prepare("INSERT INTO staff (id, name, sort_order) VALUES (?, ?, ?)");
    staff.forEach((m, i) => insertStaff.run(m.id, m.name, i));
    db.prepare("INSERT OR REPLACE INTO rules (id, data) VALUES (1, ?)").run(JSON.stringify(rules));

    const insertShift = db.prepare(
      "INSERT INTO shifts (year, month, staff_id, day_index, shift) VALUES (?, ?, ?, ?, ?)",
    );
    const insertPref = db.prepare(
      "INSERT OR REPLACE INTO preferences (year, month, staff_id, data) VALUES (?, ?, ?, ?)",
    );
    const insertVer = db.prepare(
      "INSERT OR REPLACE INTO versions (id, year, month, label, schedule_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    );

    for (const [mKey, data] of Object.entries(importedMonths)) {
      const [yStr, mStr] = mKey.split("-");
      const y = Number(yStr);
      const m = Number(mStr);

      db.prepare("DELETE FROM shifts WHERE year = ? AND month = ?").run(y, m);
      for (const [k, s] of Object.entries(data.schedule)) {
        const sep = k.lastIndexOf(":");
        if (sep <= 0) continue;
        insertShift.run(y, m, k.slice(0, sep), Number(k.slice(sep + 1)), s);
      }

      db.prepare("DELETE FROM preferences WHERE year = ? AND month = ?").run(y, m);
      for (const [staffId, pref] of Object.entries(data.prefs)) {
        insertPref.run(y, m, staffId, JSON.stringify(pref));
      }

      db.prepare("DELETE FROM versions WHERE year = ? AND month = ?").run(y, m);
      for (const v of data.versions.slice(0, 8)) {
        insertVer.run(v.id, y, m, v.label, JSON.stringify(v.schedule), new Date().toISOString());
      }
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    targetYear,
    targetMonth,
    monthCount: Object.keys(importedMonths).length,
  };
}
