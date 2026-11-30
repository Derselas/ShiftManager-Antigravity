import {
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

const STAFF_KEY = "shift-manager-staff";
const RULES_KEY = "shift-manager-rules";
const LEGACY_PREFS_KEY = "shift-manager-prefs";
const SCHEMA_VERSION_KEY = "shift-manager-schema-version";

const SCHEDULE_PREFIX = "shift-manager-";
const VERSIONS_PREFIX = "shift-manager-versions-";
const PREFS_PREFIX = "shift-manager-prefs-";

export function scheduleStorageKey(year: number, month: number): string {
  return `${SCHEDULE_PREFIX}${year}-${month}`;
}

export function versionsStorageKey(year: number, month: number): string {
  return `${VERSIONS_PREFIX}${year}-${month}`;
}

export function prefsStorageKey(year: number, month: number): string {
  return `${PREFS_PREFIX}${year}-${month}`;
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isShift(value: unknown): value is Shift {
  return value === "D" || value === "N" || value === "C";
}

export function normalizeStaffList(raw: unknown): StaffMember[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_STAFF;
  return raw
    .map((entry, i): StaffMember | null => {
      if (typeof entry === "string") {
        return { id: `staff-${i + 1}`, name: entry };
      }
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

/**
 * Converts legacy index-based keys (`"0-15"`) into stable ID keys (`"staff-1:15"`).
 * Keys already in `${staffId}:${dayIndex}` format are preserved as-is.
 */
export function migrateScheduleKeys(
  raw: Record<string, unknown>,
  staff: StaffMember[],
): Schedule {
  const out: Schedule = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isShift(v)) continue;
    if (k.includes(":")) {
      out[k] = v;
      continue;
    }
    const match = /^(\d+)-(\d+)$/.exec(k);
    if (!match) continue;
    const index = Number(match[1]);
    const day = Number(match[2]);
    const member = staff[index];
    if (member) {
      out[shiftKey(member.id, day)] = v;
    }
  }
  return out;
}

export function migratePreferencesKeys(
  raw: Record<string, unknown>,
  staff: StaffMember[],
): Preferences {
  const out: Preferences = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== "object") continue;
    const pref = v as Partial<Preference>;
    const normalized: Preference = {
      unavailable: Array.isArray(pref.unavailable) ? pref.unavailable.filter(Number.isInteger) : [],
      preferred: Array.isArray(pref.preferred) ? pref.preferred.filter(Number.isInteger) : [],
      preferredShift:
        pref.preferredShift === "D" || pref.preferredShift === "N" ? pref.preferredShift : "any",
    };
    if (/^\d+$/.test(k)) {
      const member = staff[Number(k)];
      if (member) out[member.id] = normalized;
    } else {
      out[k] = normalized;
    }
  }
  return out;
}

/**
 * Runs one-time non-destructive migration of localStorage from v1/v2 (index-based)
 * to v3 (stable staff IDs + per-month preferences).
 */
export function ensureMigratedStorage(storage: Storage): {
  staff: StaffMember[];
  rules: Rules;
} {
  const rawStaff = safeParse<unknown>(storage.getItem(STAFF_KEY), DEFAULT_STAFF);
  const staff = normalizeStaffList(rawStaff);
  const rawRules = safeParse<Partial<Rules>>(storage.getItem(RULES_KEY), {});
  const rules: Rules = { ...DEFAULT_RULES, ...rawRules };

  if (storage.getItem(SCHEMA_VERSION_KEY) === "3") {
    return { staff, rules };
  }

  storage.setItem(STAFF_KEY, JSON.stringify(staff));
  storage.setItem(RULES_KEY, JSON.stringify(rules));

  const legacyPrefsRaw = safeParse<Record<string, unknown>>(
    storage.getItem(LEGACY_PREFS_KEY),
    {},
  );
  const migratedLegacyPrefs = migratePreferencesKeys(legacyPrefsRaw, staff);
  const hasLegacyPrefs = Object.keys(migratedLegacyPrefs).length > 0;

  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }

  for (const key of keys) {
    const schedMatch = /^shift-manager-(\d{4})-(\d{1,2})$/.exec(key);
    if (schedMatch) {
      const raw = safeParse<Record<string, unknown>>(storage.getItem(key), {});
      const migrated = migrateScheduleKeys(raw, staff);
      storage.setItem(key, JSON.stringify(migrated));
      const pKey = `${PREFS_PREFIX}${schedMatch[1]}-${schedMatch[2]}`;
      if (hasLegacyPrefs && !storage.getItem(pKey)) {
        storage.setItem(pKey, JSON.stringify(migratedLegacyPrefs));
      }
      continue;
    }
    const verMatch = /^shift-manager-versions-(\d{4})-(\d{1,2})$/.exec(key);
    if (verMatch) {
      const raw = safeParse<Version[]>(storage.getItem(key), []);
      const migrated = Array.isArray(raw)
        ? raw.map((v) => ({
            ...v,
            schedule: migrateScheduleKeys(v.schedule as Record<string, unknown>, staff),
          }))
        : [];
      storage.setItem(key, JSON.stringify(migrated));
    }
  }

  storage.setItem(SCHEMA_VERSION_KEY, "3");
  return { staff, rules };
}

export function loadMonthData(
  storage: Storage,
  year: number,
  month: number,
  staff: StaffMember[],
): MonthData {
  const rawSched = safeParse<Record<string, unknown>>(
    storage.getItem(scheduleStorageKey(year, month)),
    {},
  );
  const rawPrefs = safeParse<Record<string, unknown>>(
    storage.getItem(prefsStorageKey(year, month)),
    {},
  );
  const rawVersions = safeParse<Version[]>(
    storage.getItem(versionsStorageKey(year, month)),
    [],
  );

  return {
    schedule: migrateScheduleKeys(rawSched, staff),
    prefs: migratePreferencesKeys(rawPrefs, staff),
    versions: Array.isArray(rawVersions)
      ? rawVersions.map((v) => ({
          ...v,
          schedule: migrateScheduleKeys(v.schedule as Record<string, unknown>, staff),
        }))
      : [],
  };
}

export function saveMonthData(
  storage: Storage,
  year: number,
  month: number,
  data: MonthData,
): void {
  storage.setItem(scheduleStorageKey(year, month), JSON.stringify(data.schedule));
  storage.setItem(prefsStorageKey(year, month), JSON.stringify(data.prefs));
  storage.setItem(versionsStorageKey(year, month), JSON.stringify(data.versions));
}

export function saveStaffAndRules(
  storage: Storage,
  staff: StaffMember[],
  rules: Rules,
): void {
  storage.setItem(STAFF_KEY, JSON.stringify(staff));
  storage.setItem(RULES_KEY, JSON.stringify(rules));
  storage.setItem(SCHEMA_VERSION_KEY, "3");
}

export function exportFullBackup(
  storage: Storage,
  staff: StaffMember[],
  rules: Rules,
  activeYear: number,
  activeMonth: number,
  currentMonthData: MonthData,
): FullBackupV3 {
  const months: Record<string, MonthData> = {};
  const monthIds = new Set<string>([monthKey(activeYear, activeMonth)]);

  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const m =
      /^shift-manager-(\d{4})-(\d{1,2})$/.exec(key) ??
      /^shift-manager-prefs-(\d{4})-(\d{1,2})$/.exec(key) ??
      /^shift-manager-versions-(\d{4})-(\d{1,2})$/.exec(key);
    if (m) monthIds.add(`${m[1]}-${m[2]}`);
  }

  for (const id of monthIds) {
    const [yStr, mStr] = id.split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    if (y === activeYear && m === activeMonth) {
      months[id] = currentMonthData;
    } else {
      months[id] = loadMonthData(storage, y, m, staff);
    }
  }

  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    staff,
    rules,
    activeYear,
    activeMonth,
    months,
  };
}

export interface ImportedBackupResult {
  staff: StaffMember[];
  rules: Rules;
  targetYear: number;
  targetMonth: number;
  importedMonths: Record<string, MonthData>;
  monthCount: number;
}

/**
 * Parses either a v3 full backup (multi-month) or a legacy v2 single-month backup.
 */
export function parseBackupJson(rawText: string): ImportedBackupResult {
  const data = JSON.parse(rawText) as Record<string, unknown>;

  if (
    data.version === 3 &&
    Array.isArray(data.staff) &&
    data.months &&
    typeof data.months === "object"
  ) {
    const staff = normalizeStaffList(data.staff);
    const rules: Rules = { ...DEFAULT_RULES, ...(data.rules as Partial<Rules>) };
    const importedMonths: Record<string, MonthData> = {};
    for (const [mKey, rawMonth] of Object.entries(data.months as Record<string, unknown>)) {
      if (!/^\d{4}-\d{1,2}$/.test(mKey) || !rawMonth || typeof rawMonth !== "object") continue;
      const md = rawMonth as Partial<MonthData>;
      importedMonths[mKey] = {
        schedule: migrateScheduleKeys((md.schedule ?? {}) as Record<string, unknown>, staff),
        prefs: migratePreferencesKeys((md.prefs ?? {}) as Record<string, unknown>, staff),
        versions: Array.isArray(md.versions)
          ? md.versions.map((v) => ({
              ...v,
              schedule: migrateScheduleKeys(v.schedule as Record<string, unknown>, staff),
            }))
          : [],
      };
    }
    const keys = Object.keys(importedMonths);
    const targetYear = Number.isInteger(data.activeYear)
      ? Number(data.activeYear)
      : Number(keys[0]?.split("-")[0] ?? new Date().getFullYear());
    const targetMonth = Number.isInteger(data.activeMonth)
      ? Number(data.activeMonth)
      : Number(keys[0]?.split("-")[1] ?? new Date().getMonth());

    return {
      staff,
      rules,
      targetYear,
      targetMonth,
      importedMonths,
      monthCount: keys.length,
    };
  }

  // Legacy v2 single-month format
  if (
    data.schedule &&
    typeof data.schedule === "object" &&
    Array.isArray(data.staff) &&
    Number.isInteger(data.year) &&
    Number.isInteger(data.month)
  ) {
    const staff = normalizeStaffList(data.staff);
    const rules: Rules = { ...DEFAULT_RULES, ...(data.rules as Partial<Rules>) };
    const year = Number(data.year);
    const month = Number(data.month);
    const mKey = monthKey(year, month);
    const versions = Array.isArray(data.versions)
      ? (data.versions as Version[]).map((v) => ({
          ...v,
          schedule: migrateScheduleKeys(v.schedule as Record<string, unknown>, staff),
        }))
      : [];

    return {
      staff,
      rules,
      targetYear: year,
      targetMonth: month,
      importedMonths: {
        [mKey]: {
          schedule: migrateScheduleKeys(data.schedule as Record<string, unknown>, staff),
          prefs: migratePreferencesKeys((data.prefs ?? {}) as Record<string, unknown>, staff),
          versions,
        },
      },
      monthCount: 1,
    };
  }

  throw new Error("Fișierul nu este o copie ShiftManager validă");
}
