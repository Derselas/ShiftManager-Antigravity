"use client";
/* eslint-disable react-hooks/set-state-in-effect -- localStorage is loaded when the selected month changes */

import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { generateSchedule } from "@/lib/generator";
import {
  DAYS,
  holidayMapWithNextYear,
  isSpecialMoment,
  iso,
  MONTHS,
  monthDays,
  parseDays,
} from "@/lib/holidays";
import { countMonthWorkingDays } from "@/lib/norm";
import {
  ensureMigratedStorage,
  exportFullBackup,
  loadMonthData,
  parseBackupJson,
  saveMonthData,
  saveStaffAndRules,
} from "@/lib/storage";
import {
  createStaffId,
  DEFAULT_RULES,
  DEFAULT_STAFF,
  EMPTY_PREFERENCE,
  monthKey,
  shiftKey,
  type Preference,
  type Preferences,
  type Rules,
  type Schedule,
  type StaffMember,
  type Version,
} from "@/lib/types";
import { validateSchedule } from "@/lib/validator";
import { APP_AUTHOR, APP_VERSION } from "@/lib/version";

interface DialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  infoOnly?: boolean;
  onConfirm?: () => void;
}

const RULE_FIELDS: [string, keyof Rules][] = [
  ["Zi lucrătoare minim", "weekdayDayMin"],
  ["Zi lucrătoare maxim", "weekdayDayMax"],
  ["Weekend minim", "weekendDayMin"],
  ["Weekend maxim", "weekendDayMax"],
  ["Noapte minim", "nightMin"],
  ["Noapte maxim", "nightMax"],
  ["Nopți / lună", "monthlyNights"],
  ["Nopți / săptămână", "weeklyNights"],
];

function downloadFile(name: string, text: string, type: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text], { type }));
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ShiftManagerClient() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [staff, setStaff] = useState<StaffMember[]>(DEFAULT_STAFF);
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [schedule, setSchedule] = useState<Schedule>({});
  const [prefs, setPrefs] = useState<Preferences>({});
  const [versions, setVersions] = useState<Version[]>([]);
  const [adjacent, setAdjacent] = useState<{ previous: Schedule; following: Schedule }>({
    previous: {},
    following: {},
  });

  const [panel, setPanel] = useState<"staff" | "rules" | "stats" | null>(null);
  const [newName, setNewName] = useState("");
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [status, setStatus] = useState("Salvat local în browser");
  const [past, setPast] = useState<Schedule[]>([]);
  const [future, setFuture] = useState<Schedule[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const hydratedGlobalRef = useRef(false);
  const loadedMonthRef = useRef<string | null>(null);
  const activeMonthId = monthKey(year, month);

  const dates = useMemo(() => monthDays(year, month), [year, month]);
  const holidays = useMemo(() => holidayMapWithNextYear(year), [year]);
  const workingDays = useMemo(() => countMonthWorkingDays(dates, holidays), [dates, holidays]);
  const baseTargetShifts = Math.round((workingDays * 8) / 12);

  // Hydrate staff & rules from browser localStorage
  useEffect(() => {
    hydratedGlobalRef.current = false;
    try {
      const migrated = ensureMigratedStorage(localStorage);
      setStaff(migrated.staff);
      setRules(migrated.rules);
    } catch {
      // Fallback to defaults
    }
    const timer = setTimeout(() => {
      hydratedGlobalRef.current = true;
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Load selected month + adjacent months from browser localStorage
  useEffect(() => {
    loadedMonthRef.current = null;
    try {
      const current = loadMonthData(localStorage, year, month, staff);
      setSchedule(current.schedule);
      setPrefs(current.prefs);
      setVersions(current.versions);

      const prevDate = new Date(year, month - 1, 1);
      const nextDate = new Date(year, month + 1, 1);
      const previous = loadMonthData(
        localStorage,
        prevDate.getFullYear(),
        prevDate.getMonth(),
        staff,
      ).schedule;
      const following = loadMonthData(
        localStorage,
        nextDate.getFullYear(),
        nextDate.getMonth(),
        staff,
      ).schedule;
      setAdjacent({ previous, following });
    } catch {
      setSchedule({});
      setPrefs({});
      setVersions([]);
      setAdjacent({ previous: {}, following: {} });
    }
    setPast([]);
    setFuture([]);
    const timer = setTimeout(() => {
      loadedMonthRef.current = activeMonthId;
    }, 0);
    return () => clearTimeout(timer);
  }, [year, month, activeMonthId, staff]);

  // Persist current month
  useEffect(() => {
    if (loadedMonthRef.current !== activeMonthId) return;
    try {
      saveMonthData(localStorage, year, month, { schedule, prefs, versions });
    } catch {
      setStatus("Eroare la salvarea locală");
    }
  }, [schedule, prefs, versions, year, month, activeMonthId]);

  // Persist staff & rules
  useEffect(() => {
    if (!hydratedGlobalRef.current) return;
    try {
      saveStaffAndRules(localStorage, staff, rules);
    } catch {
      setStatus("Eroare la salvarea setărilor");
    }
  }, [staff, rules]);

  const validation = useMemo(
    () =>
      validateSchedule(
        year,
        month,
        schedule,
        staff,
        prefs,
        rules,
        adjacent.previous,
        adjacent.following,
      ),
    [year, month, schedule, staff, prefs, rules, adjacent],
  );

  const commit = useCallback(
    (next: Schedule, label = "Salvat local în browser") => {
      setPast((p) => [...p.slice(-39), schedule]);
      setFuture([]);
      setSchedule(next);
      setStatus(label);
    },
    [schedule],
  );

  const undo = useCallback(() => {
    const prev = past.at(-1);
    if (!prev) return;
    setFuture((f) => [schedule, ...f]);
    setSchedule(prev);
    setPast((p) => p.slice(0, -1));
    setStatus("Modificare anulată");
  }, [past, schedule]);

  const redo = useCallback(() => {
    const next = future[0];
    if (!next) return;
    setPast((p) => [...p, schedule]);
    setSchedule(next);
    setFuture((f) => f.slice(1));
    setStatus("Modificare refăcută");
  }, [future, schedule]);

  const handleExportBackup = useCallback(() => {
    const backup = exportFullBackup(localStorage, staff, rules, year, month, {
      schedule,
      prefs,
      versions,
    });
    downloadFile(
      `ShiftManager-backup-${year}-${String(month + 1).padStart(2, "0")}.json`,
      JSON.stringify(backup, null, 2),
      "application/json",
    );
    const count = Object.keys(backup.months).length;
    setStatus(`Backup exportat (${count} ${count === 1 ? "lună" : "luni"})`);
  }, [staff, rules, year, month, schedule, prefs, versions]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const editing = el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
      if (e.key === "Escape") {
        if (dialog) setDialog(null);
        else setPanel(null);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        handleExportBackup();
        return;
      }
      if (editing) return;
      if (k === "z" && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if (k === "z") {
        e.preventDefault();
        undo();
      } else if (k === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialog, handleExportBackup, undo, redo]);

  const changeMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const handleCycle = (staffId: string, dayIndex: number) => {
    const next = { ...schedule };
    const k = shiftKey(staffId, dayIndex);
    const v = next[k];
    if (!v) next[k] = "D";
    else if (v === "D") next[k] = "N";
    else if (v === "N") next[k] = "C";
    else delete next[k];
    commit(next);
  };

  const handleDrop = (targetKey: string) => {
    if (!dragKey || dragKey === targetKey) return;
    const next = { ...schedule };
    const a = next[dragKey];
    const b = next[targetKey];
    if (a) next[targetKey] = a;
    else delete next[targetKey];
    if (b) next[dragKey] = b;
    else delete next[dragKey];
    commit(next, "Tură mutată");
    setDragKey(null);
  };

  const handleGenerate = () => {
    const t0 = performance.now();
    const leaves = Object.fromEntries(
      Object.entries(schedule).filter(([, v]) => v === "C"),
    ) as Schedule;
    const next = generateSchedule(
      year,
      month,
      leaves,
      staff,
      prefs,
      rules,
      adjacent.previous,
      adjacent.following,
    );
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
    commit(next, `Program generat (${elapsedMs} ms)`);
    setVersions((v) =>
      [
        {
          id: Date.now(),
          label: `Generat ${new Date().toLocaleTimeString("ro-RO", {
            hour: "2-digit",
            minute: "2-digit",
          })}`,
          schedule: next,
        },
        ...v,
      ].slice(0, 8),
    );
  };

  const handleAddStaff = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setStaff((s) => [...s, { id: createStaffId(), name: trimmed }]);
    setNewName("");
    setStatus(`${trimmed} adăugat în echipă`);
  };

  const handleRenameStaff = (id: string, name: string) => {
    setStaff((s) => s.map((m) => (m.id === id ? { ...m, name } : m)));
  };

  const handleRemoveStaff = (member: StaffMember) => {
    setDialog({
      title: "Șterge asistent",
      message: `Sigur ștergi „${member.name}” din echipă? Turele colegilor din toate lunile rămân intacte.`,
      confirmLabel: "Șterge",
      danger: true,
      onConfirm: () => {
        const prefix = `${member.id}:`;
        const nextSchedule: Schedule = {};
        for (const [k, v] of Object.entries(schedule)) {
          if (!k.startsWith(prefix)) nextSchedule[k] = v;
        }
        commit(nextSchedule, `${member.name} eliminat`);
        setStaff((s) => s.filter((m) => m.id !== member.id));
        setPrefs((old) => {
          const next = { ...old };
          delete next[member.id];
          return next;
        });
      },
    });
  };

  const handleUpdatePref = (staffId: string, nextPref: Preference) => {
    setPrefs((prev) => ({ ...prev, [staffId]: nextPref }));
    setStatus("Preferințe salvate local");
  };

  const handleUpdateRules = (nextRules: Rules) => {
    setRules(nextRules);
    setStatus("Reguli salvate local");
  };

  const handleExportCsv = () => {
    const rows = [
      [
        "Asistent",
        ...dates.map((d) => String(d.getDate())),
        "Ore totale",
        "Normă",
        "Nopți",
        "Concedii",
        "Ore sărbătoare",
      ],
      ...staff.map((member) => {
        const s = validation.stats[member.id];
        return [
          member.name,
          ...dates.map((_, i) => schedule[shiftKey(member.id, i)] || ""),
          String(s?.total ?? 0),
          String(s?.targetHours ?? 0),
          String(s?.n ?? 0),
          String(s?.c ?? 0),
          String(s?.premium ?? 0),
        ];
      }),
    ];
    downloadFile(
      `Program-${MONTHS[month]}-${year}.csv`,
      `\uFEFF${rows.map((r) => r.map((x) => `"${String(x).replaceAll('"', '""')}"`).join(";")).join("\n")}`,
      "text/csv;charset=utf-8",
    );
    setStatus("Export Excel (CSV) descărcat");
  };

  const handleImportBackup = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = parseBackupJson(String(reader.result));
        saveStaffAndRules(localStorage, result.staff, result.rules);
        for (const [mKey, data] of Object.entries(result.importedMonths)) {
          const [yStr, mStr] = mKey.split("-");
          saveMonthData(localStorage, Number(yStr), Number(mStr), data);
        }
        setStaff(result.staff);
        setRules(result.rules);
        const targetId = monthKey(result.targetYear, result.targetMonth);
        const importedActive = result.importedMonths[targetId];
        if (result.targetYear === year && result.targetMonth === month && importedActive) {
          commit(
            importedActive.schedule,
            `Backup importat (${result.monthCount} ${result.monthCount === 1 ? "lună" : "luni"})`,
          );
          setPrefs(importedActive.prefs);
          setVersions(importedActive.versions);
        } else {
          setYear(result.targetYear);
          setMonth(result.targetMonth);
          setStatus(
            `Backup importat (${result.monthCount} ${result.monthCount === 1 ? "lună" : "luni"})`,
          );
        }
      } catch {
        setDialog({
          title: "Import eșuat",
          message: "Fișierul selectat nu este o copie ShiftManager validă (v2 sau v3).",
          infoOnly: true,
        });
      }
    };
    reader.readAsText(f);
    e.target.value = "";
  };

  const handleClearMonth = () => {
    setDialog({
      title: "Șterge luna curentă",
      message: `Sigur ștergi toate turele din ${MONTHS[month]} ${year}? Poți reveni cu Undo (↶).`,
      confirmLabel: "Șterge toate turele",
      danger: true,
      onConfirm: () => commit({}, "Turele lunii au fost șterse"),
    });
  };

  const getPref = (id: string): Preference => prefs[id] ?? EMPTY_PREFERENCE;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-700 text-lg font-black text-white shadow-md shadow-blue-600/25">
              SM
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                Shift<span className="text-blue-600">Manager</span>{" "}
                <span className="ml-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  Web · Local
                </span>
              </h1>
              <p className="text-xs text-slate-500">
                Planificare inteligentă a turelor medicale · date private salvate în browserul tău
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-600">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>{status}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-8">
        {/* Month Nav & Primary Actions */}
        <section className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              className="no-print grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-xl font-semibold text-slate-700 hover:bg-slate-50"
              aria-label="Luna anterioară"
            >
              ‹
            </button>
            <div className="min-w-[190px] text-center">
              <h2 className="text-xl font-bold text-slate-900">
                {MONTHS[month]} {year}
              </h2>
              <p className="text-xs text-slate-500">
                {workingDays} zile lucrătoare · normă {baseTargetShifts * 12}h
              </p>
            </div>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              className="no-print grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-xl font-semibold text-slate-700 hover:bg-slate-50"
              aria-label="Luna următoare"
            >
              ›
            </button>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={undo}
              disabled={!past.length}
              title="Anulează (⌘/Ctrl+Z)"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-35"
            >
              ↶
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!future.length}
              title="Refă (⌘/Ctrl+Shift+Z)"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-35"
            >
              ↷
            </button>
            {(
              [
                ["staff", "Personal"],
                ["rules", "Reguli"],
                ["stats", "Statistici"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPanel(panel === key ? null : key)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-bold transition ${
                  panel === key
                    ? "border-blue-300 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={handleGenerate}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-700"
            >
              ✦ Generează
            </button>
          </div>
        </section>

        {/* File & Versions Bar */}
        <section className="no-print mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            ↓ Backup complet JSON
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            ↑ Importă JSON
          </button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={handleImportBackup} />
          <button
            type="button"
            onClick={handleExportCsv}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            ↓ Excel (CSV)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            ↓ PDF / Tipărire
          </button>

          {versions.length > 0 && (
            <select
              defaultValue=""
              onChange={(e) => {
                const v = versions.find((x) => x.id === Number(e.target.value));
                if (v) commit(v.schedule, "Versiune restaurată");
                e.target.value = "";
              }}
              className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600"
            >
              <option value="">Versiuni salvate ({versions.length})…</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          )}
        </section>

        {/* Expandable Management Panels */}
        {panel === "staff" && (
          <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Personal și preferințe — {MONTHS[month]} {year}
                </h3>
                <p className="text-xs text-slate-500">
                  Preferințele sunt salvate separat pentru fiecare lună în browserul tău
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
              >
                ×
              </button>
            </div>

            <div className="space-y-2">
              {staff.map((member) => {
                const pref = getPref(member.id);
                return (
                  <div
                    key={member.id}
                    className="grid grid-cols-1 items-center gap-2 rounded-xl border border-slate-200 p-2.5 md:grid-cols-[1.2fr_1fr_1fr_0.8fr_auto]"
                  >
                    <input
                      value={member.name}
                      onChange={(e) => handleRenameStaff(member.id, e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900"
                    />
                    <input
                      key={`u-${member.id}-${year}-${month}-${pref.unavailable.join(",")}`}
                      placeholder="Indisponibil: ex. 3, 12"
                      defaultValue={pref.unavailable.join(", ")}
                      onBlur={(e) =>
                        handleUpdatePref(member.id, {
                          ...pref,
                          unavailable: parseDays(e.target.value, dates.length),
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                    />
                    <input
                      key={`p-${member.id}-${year}-${month}-${pref.preferred.join(",")}`}
                      placeholder="Preferat: ex. 5, 18"
                      defaultValue={pref.preferred.join(", ")}
                      onBlur={(e) =>
                        handleUpdatePref(member.id, {
                          ...pref,
                          preferred: parseDays(e.target.value, dates.length),
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                    />
                    <select
                      value={pref.preferredShift}
                      onChange={(e) =>
                        handleUpdatePref(member.id, {
                          ...pref,
                          preferredShift: e.target.value as Preference["preferredShift"],
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      <option value="any">Tură: Oricare</option>
                      <option value="D">Tură: Zi</option>
                      <option value="N">Tură: Noapte</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleRemoveStaff(member)}
                      className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      Șterge
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex gap-2 border-t border-slate-200 pt-4">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddStaff()}
                placeholder="Nume asistent nou"
                className="w-64 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />
              <button
                type="button"
                onClick={handleAddStaff}
                className="rounded-lg bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
              >
                + Adaugă
              </button>
            </div>
          </section>
        )}

        {panel === "rules" && (
          <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Necesar și reguli</h3>
                <p className="text-xs text-slate-500">Valorile sunt folosite la generare și validare</p>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
              >
                ×
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {RULE_FIELDS.map(([label, key]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-600"
                >
                  <span>{label}</span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={rules[key]}
                    onChange={(e) => {
                      const v = Number.parseInt(e.target.value, 10);
                      const clamped = Number.isNaN(v) ? 0 : Math.max(0, Math.min(15, v));
                      handleUpdateRules({ ...rules, [key]: clamped });
                    }}
                    className="w-14 rounded-md border border-slate-200 px-2 py-1 text-center font-bold text-slate-900"
                  />
                </label>
              ))}
            </div>
          </section>
        )}

        {panel === "stats" && (
          <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Statistici lunare</h3>
                <p className="text-xs text-slate-500">
                  Ore lucrate, normă ajustată la concedii și ore de sărbătoare
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
              >
                ×
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {staff.map((m) => {
                const s = validation.stats[m.id];
                if (!s) return null;
                return (
                  <div key={m.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{m.name}</span>
                      <span
                        className={`text-xs font-bold ${s.diff === 0 ? "text-emerald-600" : "text-rose-600"}`}
                      >
                        {s.diff > 0 ? "+" : ""}
                        {s.diff}h
                      </span>
                    </div>
                    <div className="mt-1 text-base font-extrabold text-slate-800">
                      {s.total}h <span className="text-xs font-normal text-slate-400">/ {s.targetHours}h</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {s.d} zile · {s.n}/{s.targetNights} nopți · {s.c} concedii · ★ {s.premium}h
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Summary Cards */}
        <section className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-base text-blue-600">
              ☀
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">07:00 — 19:00</div>
              <div className="text-[11px] text-slate-500">Zi → Noapte permis (24h)</div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-50 text-base text-violet-600">
              ☾
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">19:00 — 07:00</div>
              <div className="text-[11px] text-slate-500">
                După noapte: 2 zile libere · Max {rules.monthlyNights}/lună
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-50 text-base text-amber-600">
              ★
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">Calcul exact pe minute</div>
              <div className="text-[11px] text-slate-500">Weekend + sărbători (incl. 1 Ianuarie)</div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-base font-bold ${
                validation.warnings.length
                  ? "bg-rose-50 text-rose-600"
                  : "bg-emerald-50 text-emerald-600"
              }`}
            >
              {validation.warnings.length ? "!" : "✓"}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900">
                {validation.warnings.length
                  ? `${validation.warnings.length} atenționări`
                  : "Program valid"}
              </div>
              <div
                className="truncate text-[11px] text-slate-500"
                title={validation.warnings.join("\n")}
              >
                {validation.warnings[0] || "Toate regulile sunt respectate"}
              </div>
            </div>
          </div>
        </section>

        {/* Calendar Table */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="no-print flex flex-wrap items-center gap-4 border-b border-slate-200 px-4 py-2.5 text-[11px] text-slate-600">
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-blue-500" /> Zi
            </span>
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-violet-500" /> Noapte
            </span>
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Concediu
            </span>
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-rose-500" /> Problemă
            </span>
            <span className="ml-auto text-slate-400">
              Click: D → N → C → liber · trage pentru mutare
            </span>
          </div>

          <div className="print-table-wrap max-h-[calc(100vh-320px)] overflow-auto">
            <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-center text-[11px]">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-20 min-w-[160px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left font-bold text-slate-700">
                    Asistent
                  </th>
                  {dates.map((d, i) => {
                    const holiday = holidays[iso(year, month, i + 1)];
                    const special = isSpecialMoment(d, holidays);
                    return (
                      <th
                        key={i}
                        title={holiday || ""}
                        className={`sticky top-0 z-10 border-b border-r border-slate-200 px-1 py-2 ${
                          special
                            ? "border-t-2 border-t-amber-400 bg-amber-50/90 text-amber-900"
                            : "bg-slate-50 text-slate-600"
                        }`}
                      >
                        <div className="font-bold leading-tight">
                          {i + 1}
                          {holiday && <span className="ml-0.5 text-rose-500">•</span>}
                        </div>
                        <div className="text-[10px] font-normal opacity-75">{DAYS[d.getDay()]}</div>
                      </th>
                    );
                  })}
                  <th className="sticky top-0 z-10 min-w-[60px] border-b border-r border-slate-200 bg-slate-50 px-2 font-bold text-slate-700">
                    Total
                  </th>
                  <th className="sticky top-0 z-10 min-w-[54px] border-b border-r border-slate-200 bg-slate-50 px-2 font-bold text-slate-700">
                    Nopți
                  </th>
                  <th className="sticky top-0 z-10 min-w-[64px] border-b border-slate-200 bg-amber-50 px-2 font-bold text-amber-800">
                    ★ Sărb.
                  </th>
                </tr>
              </thead>

              <tbody>
                {staff.map((member) => {
                  const s = validation.stats[member.id];
                  const memberPref = prefs[member.id];
                  const initials = member.name
                    .split(" ")
                    .filter(Boolean)
                    .map((x) => x[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase();

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/50">
                      <th className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-3 py-2 text-left font-semibold text-slate-800">
                        <span className="mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-blue-50 text-[10px] font-extrabold text-blue-700">
                          {initials || "?"}
                        </span>
                        {member.name}
                      </th>

                      {dates.map((d, i) => {
                        const k = shiftKey(member.id, i);
                        const shift = schedule[k];
                        const problem = validation.cellWarnings[k]?.join("\n");
                        const isUnavail = Boolean(memberPref?.unavailable.includes(i + 1));
                        const isPref = Boolean(memberPref?.preferred.includes(i + 1));
                        const holiday = holidays[iso(year, month, i + 1)];
                        const special = isSpecialMoment(d, holidays);

                        const tips = [
                          problem,
                          isUnavail ? "Zi indisponibilă" : "",
                          isPref ? "Zi preferată" : "",
                          holiday,
                        ].filter(Boolean);

                        const shiftStyle =
                          shift === "D"
                            ? "border border-blue-200 bg-blue-50 text-blue-700"
                            : shift === "N"
                              ? "border border-violet-200 bg-violet-50 text-violet-700"
                              : shift === "C"
                                ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "bg-transparent hover:bg-slate-100";

                        return (
                          <td
                            key={i}
                            title={tips.join("\n")}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => handleDrop(k)}
                            className={`relative border-b border-r border-slate-100 p-1 ${
                              special ? "bg-amber-50/60" : ""
                            } ${isUnavail ? "cell-unavail-pattern" : ""} ${
                              !isUnavail && isPref ? "border-b-2 border-b-emerald-400" : ""
                            } ${problem ? "ring-2 ring-inset ring-rose-500" : ""}`}
                          >
                            <button
                              type="button"
                              draggable={Boolean(shift && shift !== "C")}
                              onDragStart={() => setDragKey(k)}
                              onClick={() => handleCycle(member.id, i)}
                              className={`h-8 w-8 rounded-lg text-xs font-extrabold transition ${shiftStyle}`}
                            >
                              {shift || ""}
                            </button>
                          </td>
                        );
                      })}

                      <td
                        className="border-b border-r border-slate-100 bg-slate-50/60 px-1.5"
                        title={s ? `Normă: ${s.targetHours}h` : ""}
                      >
                        <div className="font-bold text-slate-800">{s?.total ?? 0}h</div>
                        <div
                          className={`text-[10px] ${s && s.diff !== 0 ? "font-bold text-rose-600" : "text-slate-400"}`}
                        >
                          {s && s.diff > 0 ? "+" : ""}
                          {s?.diff ?? 0}h
                        </div>
                      </td>
                      <td className="border-b border-r border-slate-100 bg-slate-50/60 px-1.5 font-bold">
                        <span className={s && s.n !== s.targetNights ? "text-rose-600" : "text-slate-700"}>
                          {s?.n ?? 0}/{s?.targetNights ?? 0}
                        </span>
                      </td>
                      <td className="border-b border-slate-100 bg-amber-50/50 px-1.5 font-bold text-amber-700">
                        {s?.premium ?? 0}h
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              <tfoot>
                <tr>
                  <th className="sticky bottom-0 left-0 z-20 border-r border-t-2 border-slate-200 bg-slate-50 px-3 py-2 text-left text-[11px] font-bold text-slate-600">
                    Acoperire (☀ / ☾)
                  </th>
                  {validation.dayCoverage.map((cov) => (
                    <td
                      key={cov.dayIndex}
                      title={`Ziua ${cov.dayIndex + 1}: ${cov.d} zi (${cov.minD}–${cov.maxD}), ${cov.n} noapte (${cov.minN}–${cov.maxN})`}
                      className="sticky bottom-0 z-10 border-r border-t-2 border-slate-200 bg-slate-50 px-0.5 py-1"
                    >
                      <span
                        className={`block rounded text-[10px] font-bold ${
                          cov.dayOk
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-100 text-rose-700"
                        }`}
                      >
                        ☀{cov.d}
                      </span>
                      <span
                        className={`mt-0.5 block rounded text-[10px] font-bold ${
                          cov.nightOk
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-100 text-rose-700"
                        }`}
                      >
                        ☾{cov.n}
                      </span>
                    </td>
                  ))}
                  <td
                    colSpan={3}
                    className="sticky bottom-0 z-10 border-t-2 border-slate-200 bg-slate-100 text-xs font-bold text-slate-600"
                  >
                    {validation.dayCoverage.filter((c) => c.dayOk && c.nightOk).length}/
                    {validation.dayCoverage.length} zile OK
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Warnings Accordion */}
        {validation.warnings.length > 0 && (
          <details className="no-print mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <summary className="cursor-pointer font-bold">
              Vezi toate cele {validation.warnings.length} atenționări
            </summary>
            <ul className="mt-2 list-disc columns-1 space-y-1 pl-5 md:columns-2">
              {validation.warnings.slice(0, 80).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
      </main>

      <footer className="no-print mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 pb-6 pt-4 text-xs text-slate-500 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold text-slate-700">
            © {new Date().getFullYear()} {APP_AUTHOR}. Toate drepturile rezervate.
          </span>
          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
            v{APP_VERSION}
          </span>
          <span className="hidden text-slate-400 sm:inline">·</span>
          <span className="text-slate-500">
            Date salvate privat în browser · Scurtături: ⌘/Ctrl+Z (Undo), ⌘/Ctrl+S (Backup)
          </span>
        </div>
        <button
          type="button"
          onClick={handleClearMonth}
          className="font-semibold text-rose-600 hover:underline"
        >
          Șterge luna
        </button>
      </footer>

      {/* Confirmation Modal */}
      {dialog && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setDialog(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">{dialog.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{dialog.message}</p>
            <div className="mt-5 flex justify-end gap-2">
              {!dialog.infoOnly && (
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Anulează
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  dialog.onConfirm?.();
                  setDialog(null);
                }}
                className={`rounded-lg px-4 py-2 text-xs font-bold text-white ${
                  dialog.danger ? "bg-rose-600 hover:bg-rose-700" : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {dialog.confirmLabel ?? (dialog.infoOnly ? "Am înțeles" : "Confirmă")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
