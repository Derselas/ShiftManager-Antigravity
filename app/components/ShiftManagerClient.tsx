"use client";

import { Fragment, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_THEMES } from "@/lib/category-theme";
import { buildScheduleCsv } from "@/lib/csv";
import { generateForCategories } from "@/lib/generator";
import { buildGroups, rulesForStaff, staffLocation } from "@/lib/groups";
import {
  DAYS,
  holidayMapWithNextYear,
  isSpecialMoment,
  iso,
  MONTHS,
  monthDays,
} from "@/lib/holidays";
import { buildShiftIcs, icsFileName } from "@/lib/ics";
import { countMonthWorkingDays, effectivePersonShiftHours } from "@/lib/norm";
import { monthOvertime } from "@/lib/overtime";
import { findReplacements } from "@/lib/replacement";
import { isWorkShift } from "@/lib/rest-rules";
import { rotationMode } from "@/lib/rotation";
import {
  HOTKEY_TO_SHIFT,
  SHIFT_CYCLE_ORDER,
  SHIFTS_META,
  shiftBadgeStyle,
} from "@/lib/shifts-meta";
import { moveStaff, type StaffMoveTarget } from "@/lib/staff-move";
import {
  ensureMigratedStorage,
  exportFullBackup,
  getLastBackupAt,
  loadMonthData,
  parseBackupJson,
  saveCategoriesAndStaff,
  saveMonthData,
  setLastBackupAt,
} from "@/lib/storage";
import {
  createCategoryId,
  createStaffId,
  DEFAULT_CATEGORIES,
  DEFAULT_STAFF,
  EMPTY_PREFERENCE,
  monthKey,
  normalizeRules,
  shiftKey,
  type CategoryColor,
  type Preference,
  type Preferences,
  type Rules,
  type Schedule,
  type Shift,
  type StaffCategory,
  type StaffMember,
  type ValidationResult,
  type Version,
  type WorkLocation,
} from "@/lib/types";
import { validateSchedule } from "@/lib/validator";
import { APP_AUTHOR, APP_VERSION } from "@/lib/version";
import { buildWhatsAppSummary } from "@/lib/whatsapp";
import { CategoryModal } from "./CategoryModal";
import { ConfirmDialog, type DialogState } from "./ConfirmDialog";
import { ReplacementModal } from "./ReplacementModal";
import { RulesPanel, type RulesTarget } from "./RulesPanel";
import { ShiftLegend } from "./ShiftLegend";
import { StaffPanel } from "./StaffPanel";
import { StatsPanel } from "./StatsPanel";

type PaintMode =
  | "cycle"
  | Shift
  | "clear"
  | "pin"
  | "replace";

interface ReplacementContext {
  member: StaffMember;
  dayIndex: number;
  shift: Shift;
  groupKey: string;
}

interface WarningEntry {
  text: string;
  cellKey?: string;
  staffId?: string;
}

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

function formatBackupFreshness(isoDate: string | null): { label: string; warn: boolean } {
  if (!isoDate) return { label: "Fără backup JSON încă", warn: true };
  const diffDays = Math.floor((Date.now() - new Date(isoDate).getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return { label: "Backup azi", warn: false };
  if (diffDays === 1) return { label: "Backup ieri", warn: false };
  if (diffDays <= 7) return { label: `Backup acum ${diffDays} zile`, warn: false };
  return { label: `Backup acum ${diffDays} zile`, warn: true };
}

export function ShiftManagerClient() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [categories, setCategories] = useState<StaffCategory[]>(DEFAULT_CATEGORIES);
  const [staff, setStaff] = useState<StaffMember[]>(DEFAULT_STAFF);
  const [activePage, setActivePage] = useState<"all" | string>("all");
  const [rulesEditCatId, setRulesEditCatId] = useState<string>(DEFAULT_CATEGORIES[0].id);

  const [schedule, setSchedule] = useState<Schedule>({});
  const [prefs, setPrefs] = useState<Preferences>({});
  const [versions, setVersions] = useState<Version[]>([]);
  const [pinnedCells, setPinnedCells] = useState<Set<string>>(() => new Set());
  const [adjacent, setAdjacent] = useState<{ previous: Schedule; following: Schedule }>({
    previous: {},
    following: {},
  });

  const [panel, setPanel] = useState<"staff" | "rules" | "stats" | null>(null);
  const [paintShift, setPaintShift] = useState<PaintMode>("cycle");
  const [staffSearch, setStaffSearch] = useState("");
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const [flashTarget, setFlashTarget] = useState<string | null>(null);
  const [variantSeed, setVariantSeed] = useState(0);
  const [lastBackupAt, setLastBackupAtState] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newMemberCatId, setNewMemberCatId] = useState<string>(DEFAULT_CATEGORIES[0].id);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragStaffId, setDragStaffId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{
    staffId?: string;
    groupKey?: string;
    after?: boolean;
  } | null>(null);
  const [status, setStatus] = useState("Salvat local în browser");
  const [past, setPast] = useState<Schedule[]>([]);
  const [future, setFuture] = useState<Schedule[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [replacementCtx, setReplacementCtx] = useState<ReplacementContext | null>(null);
  const [categoryModal, setCategoryModal] = useState<
    { open: true; editing: StaffCategory | null } | { open: false }
  >({ open: false });

  // Stări interne pentru hidratare curată (fără race condition pe `staff`) și pictare continuă.
  const [globalHydrated, setGlobalHydrated] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const loadedMonthRef = useRef<string | null>(null);
  const staffRef = useRef<StaffMember[]>(staff);
  const scheduleRef = useRef<Schedule>(schedule);
  const paintingRef = useRef<{ active: boolean; mode: PaintMode } | null>(null);

  useEffect(() => {
    staffRef.current = staff;
  }, [staff]);

  useEffect(() => {
    scheduleRef.current = schedule;
  }, [schedule]);

  const activeMonthId = monthKey(year, month);
  const dates = useMemo(() => monthDays(year, month), [year, month]);
  const holidays = useMemo(() => holidayMapWithNextYear(year), [year]);
  const workingDays = useMemo(() => countMonthWorkingDays(dates, holidays), [dates, holidays]);

  const activeCategory = useMemo(
    () => (activePage === "all" ? null : categories.find((c) => c.id === activePage) ?? null),
    [activePage, categories],
  );

  const visibleCategories = useMemo(
    () => (activeCategory ? [activeCategory] : categories),
    [activeCategory, categories],
  );

  const visibleStaff = useMemo(
    () => (activeCategory ? staff.filter((m) => m.categoryId === activeCategory.id) : staff),
    [activeCategory, staff],
  );

  const searchNorm = staffSearch.trim().toLowerCase();

  const rulesTargets: RulesTarget[] = useMemo(() => {
    const list: RulesTarget[] = [];
    for (const c of visibleCategories) {
      if (c.locations && c.locations.length > 0) {
        for (const l of c.locations) {
          list.push({
            key: `${c.id}:${l.id}`,
            label: `${c.name} · ${l.name}`,
            categoryId: c.id,
            locationId: l.id,
            rules: l.rules,
          });
        }
      } else {
        list.push({ key: c.id, label: c.name, categoryId: c.id, rules: c.rules });
      }
    }
    return list;
  }, [visibleCategories]);
  const rulesTarget = rulesTargets.find((t) => t.key === rulesEditCatId) ?? rulesTargets[0];

  const staffCategoryMap = useMemo(() => {
    const map = new Map<string, StaffCategory>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  // 1. Hydrate global categories & staff once on mount.
  useEffect(() => {
    try {
      const migrated = ensureMigratedStorage(localStorage);
      staffRef.current = migrated.staff;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time browser localStorage hydration on mount
      setCategories(migrated.categories);
      setStaff(migrated.staff);
      if (migrated.categories[0]) {
        setRulesEditCatId(migrated.categories[0].id);
        setNewMemberCatId(migrated.categories[0].id);
      }
      setLastBackupAtState(getLastBackupAt(localStorage));
    } catch {
      // Fallback to defaults
    }
    setGlobalHydrated(true);
  }, []);

  // 2. Load selected month + adjacent months ONLY when month changes (NOT when staff edits happen!).
  useEffect(() => {
    if (!globalHydrated) return;
    loadedMonthRef.current = null;
    const currentStaff = staffRef.current;
    try {
      const current = loadMonthData(localStorage, year, month, currentStaff);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loading month state from browser localStorage
      setSchedule(current.schedule);
      setVersions(current.versions);
      setPinnedCells(new Set(current.pinned ?? []));

      const prevDate = new Date(year, month - 1, 1);
      const nextDate = new Date(year, month + 1, 1);
      const previousData = loadMonthData(
        localStorage,
        prevDate.getFullYear(),
        prevDate.getMonth(),
        currentStaff,
      );
      const previous = previousData.schedule;
      const inheritedPrefs = { ...current.prefs };
      for (const [id, p] of Object.entries(previousData.prefs)) {
        if (p.locationId && !inheritedPrefs[id]?.locationId) {
          inheritedPrefs[id] = {
            ...(inheritedPrefs[id] ?? EMPTY_PREFERENCE),
            locationId: p.locationId,
          };
        }
      }
      setPrefs(inheritedPrefs);
      const following = loadMonthData(
        localStorage,
        nextDate.getFullYear(),
        nextDate.getMonth(),
        currentStaff,
      ).schedule;
      setAdjacent({ previous, following });
    } catch {
      setSchedule({});
      setPrefs({});
      setVersions([]);
      setPinnedCells(new Set());
      setAdjacent({ previous: {}, following: {} });
    }
    setPast([]);
    setFuture([]);
    setVariantSeed(0);
    const timer = setTimeout(() => {
      loadedMonthRef.current = activeMonthId;
    }, 0);
    return () => clearTimeout(timer);
  }, [globalHydrated, year, month, activeMonthId]);

  // 3. Persist current month
  useEffect(() => {
    if (loadedMonthRef.current !== activeMonthId) return;
    try {
      saveMonthData(localStorage, year, month, {
        schedule,
        prefs,
        versions,
        pinned: [...pinnedCells],
      });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- surface storage quota error in status bar
      setStatus("Spațiu localStorage plin — exportă backup JSON");
    }
  }, [schedule, prefs, versions, pinnedCells, year, month, activeMonthId]);

  // 4. Persist categories & staff
  useEffect(() => {
    if (!globalHydrated) return;
    try {
      saveCategoriesAndStaff(localStorage, categories, staff);
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- surface storage quota error in status bar
      setStatus("Eroare la salvarea setărilor");
    }
  }, [globalHydrated, categories, staff]);

  // End click-drag painting on mouseup anywhere
  useEffect(() => {
    const stopPaint = () => {
      paintingRef.current = null;
    };
    window.addEventListener("mouseup", stopPaint);
    return () => window.removeEventListener("mouseup", stopPaint);
  }, []);

  const groups = useMemo(
    () => buildGroups(visibleCategories, staff, prefs),
    [visibleCategories, staff, prefs],
  );

  const validationsByGroup = useMemo(() => {
    const map: Record<string, ValidationResult> = {};
    for (const g of groups) {
      map[g.key] = validateSchedule(
        year,
        month,
        schedule,
        g.staff,
        prefs,
        g.rules,
        adjacent.previous,
        adjacent.following,
        groups.length > 1 ? g.label : "",
      );
    }
    return map;
  }, [groups, year, month, schedule, prefs, adjacent]);

  const combinedCellWarnings = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const g of groups) {
      Object.assign(out, validationsByGroup[g.key]?.cellWarnings ?? {});
    }
    return out;
  }, [groups, validationsByGroup]);

  const combinedStats = useMemo(() => {
    const out: ValidationResult["stats"] = {};
    for (const g of groups) {
      Object.assign(out, validationsByGroup[g.key]?.stats ?? {});
    }
    return out;
  }, [groups, validationsByGroup]);

  // Construim lista de avertismente cu legătură către celula/persoana afectată pentru jump-to-cell.
  const warningEntries: WarningEntry[] = useMemo(() => {
    const entries: WarningEntry[] = [];
    for (const g of groups) {
      const val = validationsByGroup[g.key];
      if (!val) continue;
      const cellMap = new Map<string, string>();
      for (const [k, msgs] of Object.entries(val.cellWarnings)) {
        for (const msg of msgs) cellMap.set(msg, k);
      }
      const prefix = groups.length > 1 ? `[${g.label}] ` : "";
      for (const text of val.warnings) {
        const clean = prefix && text.startsWith(prefix) ? text.slice(prefix.length) : text;
        const cellKey = cellMap.get(clean);
        const matchedStaff = cellKey
          ? cellKey.slice(0, cellKey.lastIndexOf(":"))
          : g.staff.find((m) => clean.startsWith(m.name))?.id;
        entries.push({ text, cellKey, staffId: matchedStaff });
      }
    }
    return entries;
  }, [groups, validationsByGroup]);

  // Ore suplimentare din ultimele 24 luni (memoizat fără recalcul inutil la alte schimbări).
  const overtimeHistory = useMemo(() => {
    const earned: Record<string, number> = {};
    const recovered: Record<string, number> = {};
    if (!globalHydrated) return { earned, recovered };
    const eligible = staff.filter((m) => {
      const cat = staffCategoryMap.get(m.categoryId);
      if (!cat) return false;
      return effectivePersonShiftHours(rulesForStaff(cat, prefs[m.id]), prefs[m.id]) === 8;
    });
    if (eligible.length === 0) return { earned, recovered };
    for (let back = 1; back <= 24; back++) {
      const d = new Date(year, month - back, 1);
      let data: Schedule;
      try {
        data = loadMonthData(localStorage, d.getFullYear(), d.getMonth(), staff).schedule;
      } catch {
        continue;
      }
      if (Object.keys(data).length === 0) continue;
      for (const m of eligible) {
        const o = monthOvertime(data, m.id, d.getFullYear(), d.getMonth());
        earned[m.id] = (earned[m.id] ?? 0) + o.earned;
        recovered[m.id] = (recovered[m.id] ?? 0) + o.recovered;
      }
    }
    return { earned, recovered };
  }, [globalHydrated, staff, staffCategoryMap, prefs, year, month]);

  const commit = useCallback(
    (next: Schedule, label = "Salvat local în browser") => {
      setPast((p) => [...p.slice(-39), scheduleRef.current]);
      setFuture([]);
      setSchedule(next);
      setStatus(label);
    },
    [],
  );

  const undo = useCallback(() => {
    const prev = past.at(-1);
    if (!prev) return;
    setFuture((f) => [scheduleRef.current, ...f]);
    setSchedule(prev);
    setPast((p) => p.slice(0, -1));
    setStatus("Modificare anulată");
  }, [past]);

  const redo = useCallback(() => {
    const next = future[0];
    if (!next) return;
    setPast((p) => [...p, scheduleRef.current]);
    setSchedule(next);
    setFuture((f) => f.slice(1));
    setStatus("Modificare refăcută");
  }, [future]);

  const handleExportBackup = useCallback(() => {
    const backup = exportFullBackup(localStorage, categories, staff, year, month, {
      schedule,
      prefs,
      versions,
      pinned: [...pinnedCells],
    });
    downloadFile(
      `ShiftPulse-backup-${year}-${String(month + 1).padStart(2, "0")}.json`,
      JSON.stringify(backup, null, 2),
      "application/json",
    );
    try {
      const nowIso = new Date().toISOString();
      setLastBackupAt(localStorage, nowIso);
      setLastBackupAtState(nowIso);
    } catch {
      // ignore
    }
    const count = Object.keys(backup.months).length;
    setStatus(`Backup exportat (${count} ${count === 1 ? "lună" : "luni"})`);
  }, [categories, staff, year, month, schedule, prefs, versions, pinnedCells]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const editing = el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
      if (e.key === "Escape") {
        if (replacementCtx) setReplacementCtx(null);
        else if (categoryModal.open) setCategoryModal({ open: false });
        else if (dialog) setDialog(null);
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
  }, [replacementCtx, categoryModal.open, dialog, handleExportBackup, undo, redo]);

  const changeMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const togglePin = useCallback((k: string) => {
    const shift = scheduleRef.current[k];
    if (!shift) {
      setStatus("Doar celulele cu o tură pot fi blocate");
      return;
    }
    setPinnedCells((prev) => {
      const next = new Set(prev);
      if (next.has(k)) {
        next.delete(k);
        setStatus("Tură deblocată");
      } else {
        next.add(k);
        setStatus("🔒 Tură blocată (se păstrează la regenerare)");
      }
      return next;
    });
  }, []);

  const applyPaintToCell = useCallback(
    (k: string, mode: PaintMode, pushUndo: boolean) => {
      const curr = scheduleRef.current;
      const existing = curr[k];
      const next = { ...curr };

      if (mode === "clear") {
        if (!existing) return;
        delete next[k];
        setPinnedCells((prev) => {
          if (!prev.has(k)) return prev;
          const copy = new Set(prev);
          copy.delete(k);
          return copy;
        });
      } else if (mode === "cycle") {
        if (!existing) {
          next[k] = SHIFT_CYCLE_ORDER[0];
        } else {
          const idx = SHIFT_CYCLE_ORDER.indexOf(existing);
          if (idx === -1 || idx === SHIFT_CYCLE_ORDER.length - 1) {
            delete next[k];
            setPinnedCells((prev) => {
              if (!prev.has(k)) return prev;
              const copy = new Set(prev);
              copy.delete(k);
              return copy;
            });
          } else {
            next[k] = SHIFT_CYCLE_ORDER[idx + 1];
          }
        }
      } else if (mode !== "pin" && mode !== "replace") {
        if (pushUndo && existing === mode) {
          delete next[k];
          setPinnedCells((prev) => {
            if (!prev.has(k)) return prev;
            const copy = new Set(prev);
            copy.delete(k);
            return copy;
          });
        } else if (existing === mode) {
          return;
        } else {
          next[k] = mode;
        }
      } else {
        return;
      }

      if (pushUndo) {
        commit(next);
      } else {
        setSchedule(next);
      }
    },
    [commit],
  );

  const openReplacement = (member: StaffMember, dayIndex: number, groupKeyStr: string) => {
    const k = shiftKey(member.id, dayIndex);
    const shift = schedule[k];
    if (!isWorkShift(shift)) {
      setStatus("Selectează o tură de lucru (Z, N, T1, T2, T3) pentru a căuta înlocuitor");
      return;
    }
    setReplacementCtx({ member, dayIndex, shift, groupKey: groupKeyStr });
  };

  const handleCellMouseDown = (
    e: React.MouseEvent,
    member: StaffMember,
    dayIndex: number,
    groupKeyStr: string,
  ) => {
    if (e.button !== 0) return;
    const k = shiftKey(member.id, dayIndex);

    if (e.altKey || paintShift === "replace") {
      e.preventDefault();
      openReplacement(member, dayIndex, groupKeyStr);
      return;
    }

    if (paintShift === "pin") {
      e.preventDefault();
      togglePin(k);
      return;
    }

    if (paintShift !== "cycle") {
      e.preventDefault();
      paintingRef.current = { active: true, mode: paintShift };
      applyPaintToCell(k, paintShift, true);
    }
  };

  const handleCellMouseEnter = (member: StaffMember, dayIndex: number) => {
    setHoverDay(dayIndex);
    const paint = paintingRef.current;
    if (!paint?.active) return;
    applyPaintToCell(shiftKey(member.id, dayIndex), paint.mode, false);
  };

  const handleCellClick = (member: StaffMember, dayIndex: number) => {
    if (paintShift === "cycle") {
      applyPaintToCell(shiftKey(member.id, dayIndex), "cycle", true);
    }
  };

  // Lista ordonată a persoanelor afișate pentru navigare cu săgeți sus/jos.
  const displayedStaffIds = useMemo(() => {
    const ids: string[] = [];
    for (const g of groups) {
      for (const m of g.staff) {
        if (!searchNorm || m.name.toLowerCase().includes(searchNorm)) ids.push(m.id);
      }
    }
    return ids;
  }, [groups, searchNorm]);

  const handleCellKeyDown = (
    e: ReactKeyboardEvent<HTMLButtonElement>,
    member: StaffMember,
    dayIndex: number,
  ) => {
    const k = shiftKey(member.id, dayIndex);
    const key = e.key.toLowerCase();

    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      let nextRow = displayedStaffIds.indexOf(member.id);
      let nextDay = dayIndex;
      if (e.key === "ArrowLeft") nextDay = Math.max(0, dayIndex - 1);
      if (e.key === "ArrowRight") nextDay = Math.min(dates.length - 1, dayIndex + 1);
      if (e.key === "ArrowUp") nextRow = Math.max(0, nextRow - 1);
      if (e.key === "ArrowDown") nextRow = Math.min(displayedStaffIds.length - 1, nextRow + 1);
      const targetId = displayedStaffIds[nextRow];
      if (targetId) {
        const btn = document.querySelector<HTMLButtonElement>(
          `button[data-cell="${CSS.escape(shiftKey(targetId, nextDay))}"]`,
        );
        btn?.focus();
      }
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      applyPaintToCell(k, "clear", true);
      return;
    }

    if (key === "p") {
      e.preventDefault();
      togglePin(k);
      return;
    }

    const mapped = HOTKEY_TO_SHIFT[key];
    if (mapped && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      applyPaintToCell(k, mapped, true);
    }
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

  const runGenerate = (opts?: { seed?: number; targetLocationId?: string; labelOverride?: string }) => {
    const seed = opts?.seed ?? 0;
    const t0 = performance.now();
    const next = generateForCategories(
      year,
      month,
      schedule,
      categories,
      staff,
      prefs,
      adjacent.previous,
      adjacent.following,
      activeCategory?.id,
      overtimeHistory.earned,
      {
        seed,
        pinnedKeys: pinnedCells,
        targetLocationId: opts?.targetLocationId,
      },
    );
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
    const scopeLabel =
      opts?.labelOverride ?? (activeCategory ? activeCategory.name : "toate categoriile");
    const suffix = seed > 0 ? ` · varianta #${seed + 1}` : "";
    commit(next, `Generat: ${scopeLabel}${suffix} (${elapsedMs} ms)`);
    setVersions((v) =>
      [
        {
          id: Date.now(),
          label: `${opts?.labelOverride ?? (activeCategory ? activeCategory.name : "Toate")}${
            seed > 0 ? ` #${seed + 1}` : ""
          } · ${new Date().toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })}`,
          schedule: next,
        },
        ...v,
      ].slice(0, 8),
    );
  };

  const handleGenerate = () => {
    setVariantSeed(0);
    runGenerate({ seed: 0 });
  };

  const handleGenerateVariant = () => {
    const nextSeed = variantSeed + 1;
    setVariantSeed(nextSeed);
    runGenerate({ seed: nextSeed });
  };

  const handleSaveCategory = (payload: {
    id?: string;
    name: string;
    color: CategoryColor;
    rules: Rules;
    locations?: WorkLocation[];
  }) => {
    const locations = payload.locations?.map((l) => ({ ...l, rules: normalizeRules(l.rules) }));
    if (payload.id) {
      setCategories((prev) =>
        prev.map((c) => {
          if (c.id !== payload.id) return c;
          const { locations: _old, ...rest } = c;
          void _old;
          return {
            ...rest,
            name: payload.name,
            color: payload.color,
            rules: normalizeRules(payload.rules),
            ...(locations && locations.length > 0 ? { locations } : {}),
          };
        }),
      );
      setStatus(`Categoria „${payload.name}” actualizată`);
    } else {
      const created: StaffCategory = {
        id: createCategoryId(),
        name: payload.name,
        color: payload.color,
        rules: normalizeRules(payload.rules),
        ...(locations && locations.length > 0 ? { locations } : {}),
      };
      setCategories((prev) => [...prev, created]);
      setActivePage(created.id);
      setRulesEditCatId(created.id);
      setNewMemberCatId(created.id);
      setStatus(`Categoria „${created.name}” a fost creată`);
    }
  };

  const handleDeleteCategory = (cat: StaffCategory) => {
    if (categories.length <= 1) return;
    const catStaffCount = staff.filter((m) => m.categoryId === cat.id).length;
    setDialog({
      title: "Șterge categoria",
      message: `Sigur ștergi categoria „${cat.name}”${
        catStaffCount > 0 ? ` și cele ${catStaffCount} persoane din ea` : ""
      }?`,
      confirmLabel: "Șterge categoria",
      danger: true,
      onConfirm: () => {
        const removedIds = new Set(
          staff.filter((m) => m.categoryId === cat.id).map((m) => m.id),
        );
        const nextSchedule: Schedule = {};
        for (const [k, v] of Object.entries(schedule)) {
          const sep = k.lastIndexOf(":");
          if (sep > 0 && !removedIds.has(k.slice(0, sep))) nextSchedule[k] = v;
        }
        commit(nextSchedule, `Categoria „${cat.name}” a fost ștearsă`);
        setStaff((s) => s.filter((m) => m.categoryId !== cat.id));
        setCategories((prev) => prev.filter((c) => c.id !== cat.id));
        if (activePage === cat.id) setActivePage("all");
      },
    });
  };

  const handleUpdateTargetRules = (
    target: { categoryId: string; locationId?: string },
    nextRules: Rules,
  ) => {
    const clean = normalizeRules(nextRules);
    setCategories((prev) =>
      prev.map((c) => {
        if (c.id !== target.categoryId) return c;
        if (!target.locationId || !c.locations) return { ...c, rules: clean };
        const locations = c.locations.map((l) =>
          l.id === target.locationId ? { ...l, rules: clean } : l,
        );
        return {
          ...c,
          locations,
          rules: locations[0].id === target.locationId ? clean : c.rules,
        };
      }),
    );
    setStatus(
      target.locationId ? "Reguli salvate pentru punctul de lucru" : "Reguli salvate pentru categorie",
    );
  };

  const handleAddStaff = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const targetCat = activeCategory?.id ?? newMemberCatId ?? categories[0]?.id;
    if (!targetCat) return;
    setStaff((s) => [...s, { id: createStaffId(), name: trimmed, categoryId: targetCat }]);
    setNewName("");
    setStatus(`${trimmed} adăugat în echipă`);
  };

  const handleRenameStaff = (id: string, name: string) => {
    setStaff((s) => s.map((m) => (m.id === id ? { ...m, name } : m)));
  };

  const handleMoveStaff = (target: StaffMoveTarget) => {
    const id = dragStaffId;
    setDragStaffId(null);
    setDropHint(null);
    if (!id) return;
    const result = moveStaff(staff, prefs, id, target);
    if (!result) return;
    setStaff(result.staff);
    setPrefs(result.prefs);
    const member = staff.find((m) => m.id === id);
    const cat = categories.find((x) => x.id === target.categoryId);
    const loc = cat?.locations?.find((l) => l.id === target.locationId);
    setStatus(
      `${member?.name ?? "Persoana"} mutată${cat ? ` în ${cat.name}${loc ? ` · ${loc.name}` : ""}` : ""}`,
    );
  };

  const handleReorderStaff = (id: string, direction: -1 | 1) => {
    const list = visibleStaff;
    const idx = list.findIndex((m) => m.id === id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    const neighbor = list[targetIdx];
    const cat = staffCategoryMap.get(neighbor.categoryId);
    const loc = cat ? staffLocation(cat, prefs[neighbor.id]) : undefined;
    const result = moveStaff(staff, prefs, id, {
      staffId: neighbor.id,
      after: direction === 1,
      categoryId: neighbor.categoryId,
      locationId: loc?.id,
    });
    if (!result) return;
    setStaff(result.staff);
    setPrefs(result.prefs);
    setStatus("Ordinea echipei a fost actualizată");
  };

  const handleChangeStaffCategory = (id: string, categoryId: string) => {
    setStaff((s) => s.map((m) => (m.id === id ? { ...m, categoryId } : m)));
    setPrefs((p) => {
      const current = p[id];
      if (!current?.locationId) return p;
      const { locationId: _removed, ...rest } = current;
      void _removed;
      return { ...p, [id]: rest };
    });
    setStatus("Categorie actualizată");
  };

  const handleRemoveStaff = (member: StaffMember) => {
    setDialog({
      title: "Șterge persoană",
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
        setPinnedCells((prev) => {
          const next = new Set<string>();
          for (const k of prev) if (!k.startsWith(prefix)) next.add(k);
          return next;
        });
      },
    });
  };

  const handleUpdatePref = (staffId: string, nextPref: Preference) => {
    setPrefs((prev) => ({ ...prev, [staffId]: nextPref }));
    setStatus("Preferințe salvate local");
  };

  const handleExportCsv = () => {
    const csv = buildScheduleCsv({
      dates,
      categories: visibleCategories,
      staff,
      prefs,
      schedule,
      stats: combinedStats,
    });
    const suffix = activeCategory ? `-${activeCategory.name}` : "-Toate";
    downloadFile(`Program-${MONTHS[month]}-${year}${suffix}.csv`, csv, "text/csv;charset=utf-8");
    setStatus("Export Excel (CSV) descărcat");
  };

  const handleExportIcs = (member: StaffMember) => {
    const { text, eventCount } = buildShiftIcs({
      staffId: member.id,
      staffName: member.name,
      year,
      month,
      schedule,
    });
    if (eventCount === 0) {
      setStatus(`${member.name} nu are ture în ${MONTHS[month]} ${year}`);
      return;
    }
    downloadFile(icsFileName(member.name, year, month), text, "text/calendar;charset=utf-8");
    setStatus(`Calendar .ics descărcat pentru ${member.name} (${eventCount} evenimente)`);
  };

  const handleCopyWhatsApp = async (member: StaffMember, locationName?: string) => {
    const summary = buildWhatsAppSummary({
      staffName: member.name,
      year,
      month,
      schedule,
      staffId: member.id,
      stats: combinedStats[member.id],
      locationName,
    });
    try {
      await navigator.clipboard.writeText(summary);
      setStatus(`Programul lui ${member.name} copiat pentru WhatsApp`);
    } catch {
      setDialog({
        title: `Program ${member.name} (WhatsApp)`,
        message: summary,
        infoOnly: true,
        confirmLabel: "Închide",
      });
    }
  };

  const handleImportBackup = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = parseBackupJson(String(reader.result));
        setDialog({
          title: "Confirmă importul backup-ului JSON",
          message: `Fișierul conține ${result.categories.length} categorii, ${result.staff.length} persoane și ${result.monthCount} ${
            result.monthCount === 1 ? "lună" : "luni"
          }.\nDatele din lunile incluse în fișier vor înlocui programul actual din browser.`,
          confirmLabel: "Importă acum",
          onConfirm: () => {
            saveCategoriesAndStaff(localStorage, result.categories, result.staff);
            for (const [mKey, data] of Object.entries(result.importedMonths)) {
              const [yStr, mStr] = mKey.split("-");
              saveMonthData(localStorage, Number(yStr), Number(mStr), data);
            }
            staffRef.current = result.staff;
            setCategories(result.categories);
            setStaff(result.staff);
            setActivePage("all");
            const targetId = monthKey(result.targetYear, result.targetMonth);
            const importedActive = result.importedMonths[targetId];
            if (result.targetYear === year && result.targetMonth === month && importedActive) {
              commit(
                importedActive.schedule,
                `Backup importat (${result.monthCount} ${result.monthCount === 1 ? "lună" : "luni"})`,
              );
              setPrefs(importedActive.prefs);
              setVersions(importedActive.versions);
              setPinnedCells(new Set(importedActive.pinned ?? []));
            } else {
              setYear(result.targetYear);
              setMonth(result.targetMonth);
              setStatus(
                `Backup importat (${result.monthCount} ${result.monthCount === 1 ? "lună" : "luni"})`,
              );
            }
          },
        });
      } catch {
        setDialog({
          title: "Import eșuat",
          message: "Fișierul selectat nu este o copie ShiftPulse validă (v2, v3 sau v4).",
          infoOnly: true,
        });
      }
    };
    reader.readAsText(f);
    e.target.value = "";
  };

  const handleClearScope = () => {
    const scopeName = activeCategory
      ? `categoria „${activeCategory.name}”`
      : `toate categoriile`;
    setDialog({
      title: "Șterge turele lunii",
      message: `Sigur ștergi turele din ${MONTHS[month]} ${year} pentru ${scopeName}? Poți reveni cu Undo (↶).`,
      confirmLabel: "Șterge turele",
      danger: true,
      onConfirm: () => {
        if (!activeCategory) {
          commit({}, "Turele lunii au fost șterse");
          setPinnedCells(new Set());
          return;
        }
        const catIds = new Set(
          staff.filter((m) => m.categoryId === activeCategory.id).map((m) => m.id),
        );
        const next: Schedule = {};
        for (const [k, v] of Object.entries(schedule)) {
          const sep = k.lastIndexOf(":");
          if (sep > 0 && !catIds.has(k.slice(0, sep))) next[k] = v;
        }
        commit(next, `Turele pentru ${activeCategory.name} au fost șterse`);
        setPinnedCells((prev) => {
          const keep = new Set<string>();
          for (const k of prev) {
            const sep = k.lastIndexOf(":");
            if (sep > 0 && !catIds.has(k.slice(0, sep))) keep.add(k);
          }
          return keep;
        });
      },
    });
  };

  const jumpToWarning = (entry: WarningEntry) => {
    const target = entry.cellKey ?? (entry.staffId ? `row-${entry.staffId}` : null);
    if (!target) return;
    if (staffSearch) setStaffSearch("");
    setFlashTarget(target);
    setTimeout(() => {
      const selector = entry.cellKey
        ? `button[data-cell="${CSS.escape(entry.cellKey)}"]`
        : `tr[data-staff-row="${CSS.escape(entry.staffId ?? "")}"]`;
      const el = document.querySelector<HTMLElement>(selector);
      el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      if (el instanceof HTMLButtonElement) el.focus();
    }, 30);
    setTimeout(() => setFlashTarget((curr) => (curr === target ? null : curr)), 2700);
  };

  // Datele pentru modalul de înlocuire ("Cine poate înlocui?")
  const replacementModalData = useMemo(() => {
    if (!replacementCtx) return null;
    const group = groups.find((g) => g.key === replacementCtx.groupKey);
    if (!group) return null;
    const candidates = findReplacements({
      year,
      month,
      dayIndex: replacementCtx.dayIndex,
      targetStaffId: replacementCtx.member.id,
      shift: replacementCtx.shift,
      schedule,
      staff: group.staff,
      prefs,
      rules: group.rules,
      previous: adjacent.previous,
      following: adjacent.following,
    });
    return { group, candidates };
  }, [replacementCtx, groups, year, month, schedule, prefs, adjacent]);

  const handleApplyReplacement = (replacementId: string, markOriginal: "C" | "L" | "clear" = "clear") => {
    if (!replacementCtx) return;
    const { member, dayIndex, shift } = replacementCtx;
    const fromKey = shiftKey(member.id, dayIndex);
    const toKey = shiftKey(replacementId, dayIndex);
    const next = { ...schedule };
    if (markOriginal === "clear") delete next[fromKey];
    else next[fromKey] = markOriginal;
    next[toKey] = shift;
    const replName = staff.find((m) => m.id === replacementId)?.name ?? "coleg";
    commit(next, `${replName} a preluat tura ${shift} de la ${member.name} (ziua ${dayIndex + 1})`);
    setReplacementCtx(null);
  };

  const activeTheme = activeCategory ? CATEGORY_THEMES[activeCategory.color] : null;
  const activeHasLocations = Boolean(activeCategory?.locations?.length);
  const normHoursForActive = activeCategory
    ? Math.round((workingDays * 8) / activeCategory.rules.shiftHours) *
      activeCategory.rules.shiftHours
    : workingDays * 8;
  const backupInfo = formatBackupFreshness(lastBackupAt);

  // Card 2 (Noapte): informație exactă pentru 8h vs 12h vs fără nopți
  const nightCardTitle = activeHasLocations
    ? "Reguli separate pe punct"
    : activeCategory && !activeCategory.rules.hasNights
      ? "Fără ture de noapte"
      : activeCategory?.rules.shiftHours === 8
        ? "22:00 — 07:00 (T3 · 8h)"
        : "19:00 — 07:00 (N · 12h)";
  const nightCardSubtitle = activeHasLocations
    ? "Acoperire și format pentru fiecare punct de lucru"
    : activeCategory && !activeCategory.rules.hasNights
      ? "Categoria lucrează exclusiv pe ture de zi"
      : activeCategory?.rules.shiftHours === 8
        ? rotationMode(activeCategory.rules) === "weekly"
          ? "Săptămâni alternate (T1 → T2 → T3)"
          : "După T3: ziua următoare liberă"
        : activeCategory?.rules.allowShortNightRest
          ? "2 zile libere (excepție izolată 1 zi activă)"
          : "După noapte: 2 zile libere obligatoriu";

  return (
    <div className="flex min-h-screen flex-col">
      {/* Print-Only Hospital Header */}
      <div className="print-only mb-3 border-b border-slate-400 pb-2">
        <div className="flex items-baseline justify-between">
          <h1 className="text-base font-extrabold text-slate-900">
            GRAFIC DE LUCRU — {MONTHS[month].toUpperCase()} {year}
          </h1>
          <span className="text-xs font-semibold text-slate-700">
            {activeCategory ? activeCategory.name : "Toate categoriile"} · {workingDays} zile lucrătoare
          </span>
        </div>
      </div>

      {/* Top Navbar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/logo.png`}
              alt="ShiftPulse"
              width={40}
              height={40}
              className="h-10 w-10 rounded-xl shadow-md shadow-blue-600/25"
            />
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                Shift<span className="text-blue-600">Pulse</span>{" "}
                <span className="ml-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  v2 Preview
                </span>
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                Planificare pe specialități · date private salvate local în browser
              </p>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="flex max-w-[55vw] items-center gap-2 truncate rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-600"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
            <span className="truncate">{status}</span>
          </div>
        </div>

        {/* Multi-Page Category Navigation Bar */}
        <div className="border-t border-slate-100 bg-slate-50/80">
          <div className="mx-auto flex max-w-[1600px] items-center gap-2 overflow-x-auto px-4 py-2.5 sm:px-8">
            <button
              type="button"
              onClick={() => setActivePage("all")}
              className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition ${
                activePage === "all"
                  ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>Toate categoriile</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  activePage === "all" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                }`}
              >
                {staff.length}
              </span>
            </button>

            <span className="h-5 w-px shrink-0 bg-slate-200" />

            {categories.map((cat) => {
              const t = CATEGORY_THEMES[cat.color];
              const isSelected = activePage === cat.id;
              const count = staff.filter((m) => m.categoryId === cat.id).length;
              return (
                <div key={cat.id} className="flex shrink-0 items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePage(cat.id);
                      setRulesEditCatId(cat.id);
                      setNewMemberCatId(cat.id);
                    }}
                    className={`flex items-center gap-2 rounded-l-xl border px-3 py-1.5 text-xs font-bold transition ${
                      isSelected ? t.tabActive : t.tabInactive
                    }`}
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${isSelected ? "bg-white" : t.dot}`}
                    />
                    <span>{cat.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                        isSelected ? "bg-white/20 text-white" : "bg-white/70 text-slate-600"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Editează categoria ${cat.name}`}
                    title={`Editează categoria ${cat.name}`}
                    onClick={() => setCategoryModal({ open: true, editing: cat })}
                    className={`rounded-r-xl border border-l-0 px-2 py-1.5 text-xs font-bold transition ${
                      isSelected
                        ? `${t.tabActive} opacity-90 hover:opacity-100`
                        : `${t.tabInactive} opacity-75 hover:opacity-100`
                    }`}
                  >
                    ✎
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setCategoryModal({ open: true, editing: null })}
              className="ml-auto flex shrink-0 items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-blue-400 hover:text-blue-700"
            >
              + Categorie nouă
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-8">
        {/* Month Nav & Primary Actions */}
        <section className="no-print mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-xl font-semibold text-slate-700 hover:bg-slate-50"
              aria-label="Luna anterioară"
            >
              ‹
            </button>
            <div className="min-w-[210px] text-center">
              <h2 className="text-xl font-bold text-slate-900">
                {MONTHS[month]} {year}
              </h2>
              <p className="text-xs text-slate-500">
                {workingDays} zile lucrătoare ·{" "}
                {activeCategory
                  ? activeHasLocations
                    ? `${activeCategory.name} · ${activeCategory.locations!.length} puncte de lucru`
                    : `${activeCategory.name} · normă ${normHoursForActive}h (${activeCategory.rules.shiftHours}h/tură)`
                  : `${categories.length} categorii · grafic comun`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-xl font-semibold text-slate-700 hover:bg-slate-50"
              aria-label="Luna următoare"
            >
              ›
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={undo}
              disabled={!past.length}
              aria-label="Anulează ultima modificare"
              title="Anulează (⌘/Ctrl+Z)"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-35"
            >
              ↶
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!future.length}
              aria-label="Refă modificarea anulată"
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
              className={`rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm transition ${
                activeTheme ? activeTheme.primaryBtn : "bg-blue-600 hover:bg-blue-700 shadow-blue-600/30"
              }`}
            >
              ✦ {activeCategory ? `Generează (${activeCategory.name})` : "Generează tot"}
            </button>
            <button
              type="button"
              onClick={handleGenerateVariant}
              title="Generează o altă variantă validă (păstrează C, L, R și turele blocate 🔒)"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              ↻ Altă variantă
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
            ↓ PDF / Tipărire (Landscape)
          </button>

          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              backupInfo.warn
                ? "border border-amber-200 bg-amber-50 text-amber-800"
                : "border border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
            title="Datele sunt salvate local în browser. Exportă periodic un backup JSON."
          >
            {backupInfo.warn ? "⚠ " : "✓ "}
            {backupInfo.label}
          </span>

          {pinnedCells.size > 0 && (
            <button
              type="button"
              onClick={() => {
                setPinnedCells(new Set());
                setStatus("Toate turele blocate au fost eliberate");
              }}
              className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
              title="Deblochează toate celulele blocate din această lună"
            >
              🔒 {pinnedCells.size} blocate · Deblochează
            </button>
          )}

          {versions.length > 0 && (
            <select
              defaultValue=""
              aria-label="Restaurează o versiune salvată"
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
          <StaffPanel
            year={year}
            month={month}
            daysInMonth={dates.length}
            activeCategory={activeCategory}
            categories={categories}
            visibleStaff={visibleStaff}
            staffCategoryMap={staffCategoryMap}
            prefs={prefs}
            newName={newName}
            newMemberCatId={newMemberCatId}
            onNewNameChange={setNewName}
            onNewMemberCatIdChange={setNewMemberCatId}
            onAddStaff={handleAddStaff}
            onRenameStaff={handleRenameStaff}
            onChangeStaffCategory={handleChangeStaffCategory}
            onReorderStaff={handleReorderStaff}
            onUpdatePref={handleUpdatePref}
            onRemoveStaff={handleRemoveStaff}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === "rules" && rulesTarget && (
          <RulesPanel
            targets={rulesTargets}
            selectedTarget={rulesTarget}
            onSelectTargetKey={setRulesEditCatId}
            onUpdateRules={handleUpdateTargetRules}
            onClose={() => setPanel(null)}
          />
        )}

        {panel === "stats" && (
          <StatsPanel
            visibleStaff={visibleStaff}
            staffCategoryMap={staffCategoryMap}
            prefs={prefs}
            combinedStats={combinedStats}
            overtimeHistory={overtimeHistory}
            onClose={() => setPanel(null)}
          />
        )}

        {/* Summary Cards */}
        <section className="no-print mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-base text-blue-600">
              ☀
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">
                {activeHasLocations
                  ? `${activeCategory!.locations!.length} puncte de lucru`
                  : activeCategory
                    ? activeCategory.rules.shiftHours === 8
                      ? "07:00 — 15:00 (8h)"
                      : "07:00 — 19:00 (12h)"
                    : "Reguli distincte pe categorii"}
              </div>
              <div className="text-[11px] text-slate-500">
                {activeHasLocations
                  ? activeCategory!.locations!.map((l) => l.name).join(" · ")
                  : activeCategory
                    ? activeCategory.rules.allowConsecutiveDays
                      ? "Zile consecutive permise"
                      : "Zi → Noapte permis (24h)"
                    : `${categories.length} specialități active în grafic`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-50 text-base text-violet-600">
              ☾
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">{nightCardTitle}</div>
              <div className="text-[11px] text-slate-500">{nightCardSubtitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-50 text-base text-amber-600">
              ★
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">Calcul exact sărbători & weekend</div>
              <div className="text-[11px] text-slate-500">Inclusiv 31 Dec → 1 Ian & ora de vară/iarnă</div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-base font-bold ${
                warningEntries.length
                  ? "bg-rose-50 text-rose-600"
                  : "bg-emerald-50 text-emerald-600"
              }`}
            >
              {warningEntries.length ? "!" : "✓"}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900">
                {warningEntries.length ? `${warningEntries.length} atenționări` : "Program valid"}
              </div>
              <div
                className="truncate text-[11px] text-slate-500"
                title={warningEntries.map((w) => w.text).join("\n")}
              >
                {warningEntries[0]?.text || "Toate regulile sunt respectate"}
              </div>
            </div>
          </div>
        </section>

        {/* Unified / Per-Category Calendar Table */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* Quick-Paint Universal Shift Bar + Search */}
          <div className="no-print flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-[11px]">
            <span className="mr-1 font-bold text-slate-500">Instrument:</span>
            {(
              [
                ["cycle", "Ciclic", "Click ciclează turele · trage turele între celule"],
                ...SHIFT_CYCLE_ORDER.map(
                  (code) =>
                    [
                      code,
                      `${code} (${SHIFTS_META[code].shortTitle})`,
                      `${SHIFTS_META[code].tooltip} · trage cu mouse-ul peste mai multe zile`,
                    ] as const,
                ),
                ["clear", "✕ Șterge", "Șterge tura din celulă (trage peste mai multe zile)"],
                ["pin", "🔒 Blochează", "Click pe o tură o blochează/deblochează (sau Click Dreapta)"],
                ["replace", "🔄 Înlocuire", "Click pe o tură (sau Alt+Click) pentru a găsi cine poate înlocui"],
              ] as readonly (readonly [PaintMode, string, string])[]
            ).map(([mode, label, title]) => {
              const active = paintShift === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  title={title}
                  onClick={() => setPaintShift(mode)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                    active
                      ? mode === "replace"
                        ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                        : mode === "pin"
                          ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                          : "border-slate-900 bg-slate-900 text-white shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              );
            })}

            <div className="ml-auto flex items-center gap-1.5">
              <input
                type="search"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Filtrează personal…"
                aria-label="Filtrează personalul din tabel"
                className="w-40 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-800 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <ShiftLegend />

          <div
            className="print-table-wrap max-h-[calc(100vh-330px)] overflow-auto"
            onMouseLeave={() => setHoverDay(null)}
          >
            <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-center text-[11px]">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-20 min-w-[195px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left font-bold text-slate-700">
                    Personal
                  </th>
                  {dates.map((d, i) => {
                    const holiday = holidays[iso(year, month, i + 1)];
                    const special = isSpecialMoment(d, holidays);
                    const isHoveredCol = hoverDay === i;
                    return (
                      <th
                        key={i}
                        title={holiday || ""}
                        className={`sticky top-0 z-10 border-b border-r border-slate-200 px-1 py-2 transition-colors ${
                          isHoveredCol
                            ? "border-t-2 border-t-blue-500 bg-blue-100/80 text-blue-900"
                            : special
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
                {visibleCategories.map((cat) => {
                  const catTheme = CATEGORY_THEMES[cat.color];
                  const catGroups = groups.filter((g) => g.category.id === cat.id);
                  const catStaffCount = catGroups.reduce((n, g) => n + g.staff.length, 0);
                  const catRules = catGroups[0]?.rules ?? cat.rules;

                  return (
                    <Fragment key={cat.id}>
                      {/* Category Group Banner Row */}
                      <tr
                        onDragOver={(e) => {
                          if (dragStaffId) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          if (!dragStaffId) return;
                          e.preventDefault();
                          handleMoveStaff({ categoryId: cat.id });
                        }}
                      >
                        <td
                          colSpan={dates.length + 4}
                          className={`px-3 py-2 text-left ${catTheme.groupRow}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className={`flex items-center gap-2 text-xs font-extrabold ${catTheme.groupText}`}>
                              <span className={`h-2.5 w-2.5 rounded-full ${catTheme.dot}`} />
                              <span>{cat.name}</span>
                              <span className="font-medium opacity-75">
                                {cat.locations && cat.locations.length > 0
                                  ? `(${catStaffCount} pers. · ${cat.locations.length} puncte de lucru)`
                                  : `(${catStaffCount} pers. · ${catRules.shiftHours}h/tură · ${
                                      catRules.hasNights
                                        ? `zi ${catRules.weekdayDayMin}–${catRules.weekdayDayMax}, noapte ${catRules.nightMin}–${catRules.nightMax}`
                                        : `doar zi ${catRules.weekdayDayMin}–${catRules.weekdayDayMax}`
                                    })`}
                              </span>
                            </div>
                            {activePage === "all" && (
                              <button
                                type="button"
                                onClick={() => setActivePage(cat.id)}
                                className={`no-print rounded-md bg-white/80 px-2 py-0.5 text-[10px] font-bold ${catTheme.groupText} hover:bg-white`}
                              >
                                Deschide pagina →
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {catGroups.map((group) => {
                        const filteredGroupStaff = searchNorm
                          ? group.staff.filter((m) => m.name.toLowerCase().includes(searchNorm))
                          : group.staff;
                        const catVal = validationsByGroup[group.key];
                        return (
                          <Fragment key={group.key}>
                            {group.location && (
                              <tr
                                onDragOver={(e) => {
                                  if (!dragStaffId) return;
                                  e.preventDefault();
                                  setDropHint((h) =>
                                    h?.groupKey === group.key && !h.staffId
                                      ? h
                                      : { groupKey: group.key },
                                  );
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  handleMoveStaff({
                                    categoryId: cat.id,
                                    locationId: group.location?.id,
                                  });
                                }}
                              >
                                <td
                                  colSpan={dates.length + 4}
                                  className={`border-b border-slate-200 px-3 py-1.5 text-left ${
                                    dropHint?.groupKey === group.key && !dropHint.staffId
                                      ? "bg-blue-100"
                                      : dragStaffId
                                        ? "bg-blue-50/70"
                                        : "bg-white"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div>
                                      <span className={`text-[11px] font-extrabold ${catTheme.groupText}`}>
                                        ▸ {group.location.name}
                                      </span>{" "}
                                      <span className="text-[11px] font-medium text-slate-500">
                                        ({group.staff.length} pers. · {group.rules.shiftHours}h/tură ·{" "}
                                        {group.rules.hasNights
                                          ? `zi ${group.rules.weekdayDayMin}–${group.rules.weekdayDayMax}, noapte ${group.rules.nightMin}–${group.rules.nightMax}`
                                          : `doar zi ${group.rules.weekdayDayMin}–${group.rules.weekdayDayMax}`}
                                        )
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        runGenerate({
                                          targetLocationId: group.location?.id,
                                          labelOverride: group.label,
                                        })
                                      }
                                      className="no-print rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
                                    >
                                      ✦ Generează punct
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}

                            {group.staff.length === 0 && (
                              <tr
                                onDragOver={(e) => {
                                  if (!dragStaffId) return;
                                  e.preventDefault();
                                  setDropHint((h) =>
                                    h?.groupKey === group.key && !h.staffId
                                      ? h
                                      : { groupKey: group.key },
                                  );
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  handleMoveStaff({
                                    categoryId: cat.id,
                                    locationId: group.location?.id,
                                  });
                                }}
                              >
                                <td
                                  colSpan={dates.length + 4}
                                  className={`border-b border-slate-100 py-4 text-xs text-slate-400 ${
                                    dropHint?.groupKey === group.key && !dropHint.staffId
                                      ? "bg-blue-100"
                                      : ""
                                  }`}
                                >
                                  Nicio persoană în „{group.label}”. Apasă pe „Personal” pentru a
                                  adăuga sau a muta persoane.
                                </td>
                              </tr>
                            )}

                            {filteredGroupStaff.map((member) => {
                              const s = combinedStats[member.id];
                              const memberPref = prefs[member.id];
                              const initials = member.name
                                .split(" ")
                                .filter(Boolean)
                                .map((x) => x[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase();
                              const rowFlash = flashTarget === `row-${member.id}`;

                              return (
                                <tr
                                  key={member.id}
                                  data-staff-row={member.id}
                                  className={`hover:bg-blue-50/30 ${
                                    dragStaffId === member.id ? "opacity-40" : ""
                                  } ${rowFlash ? "bg-blue-50" : ""} ${
                                    dropHint?.staffId === member.id
                                      ? dropHint.after
                                        ? "[&>*]:shadow-[inset_0_-3px_0_0_#2563eb]"
                                        : "[&>*]:shadow-[inset_0_3px_0_0_#2563eb]"
                                      : ""
                                  }`}
                                  onDragOver={(e) => {
                                    if (!dragStaffId || dragStaffId === member.id) return;
                                    e.preventDefault();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const after = e.clientY > rect.top + rect.height / 2;
                                    setDropHint((h) =>
                                      h?.staffId === member.id && h.after === after
                                        ? h
                                        : { staffId: member.id, after },
                                    );
                                  }}
                                  onDrop={(e) => {
                                    if (!dragStaffId) return;
                                    e.preventDefault();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    handleMoveStaff({
                                      staffId: member.id,
                                      after: e.clientY > rect.top + rect.height / 2,
                                      categoryId: member.categoryId,
                                      locationId: group.location?.id,
                                    });
                                  }}
                                >
                                  <th
                                    draggable
                                    onDragStart={(e) => {
                                      setDragStaffId(member.id);
                                      e.dataTransfer.effectAllowed = "move";
                                      e.dataTransfer.setData("text/plain", member.id);
                                    }}
                                    onDragEnd={() => {
                                      setDragStaffId(null);
                                      setDropHint(null);
                                    }}
                                    title="Trage numele ca să reordonezi sau să muți persoana în alt punct sau altă categorie"
                                    className="sticky left-0 z-10 cursor-grab border-b border-r border-slate-200 bg-white px-2.5 py-2 text-left font-semibold text-slate-800 active:cursor-grabbing"
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <div className="flex min-w-0 items-center">
                                        <span
                                          className={`no-print mr-2 inline-grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[10px] font-extrabold ${catTheme.avatar}`}
                                        >
                                          {initials || "?"}
                                        </span>
                                        <span className="truncate">{member.name}</span>
                                      </div>
                                      <div className="no-print flex shrink-0 items-center gap-1">
                                        <button
                                          type="button"
                                          title={`Copiază programul lui ${member.name} pentru WhatsApp`}
                                          aria-label={`Copiază programul lui ${member.name} pentru WhatsApp`}
                                          onClick={() =>
                                            handleCopyWhatsApp(member, group.location?.name)
                                          }
                                          className="inline-grid h-6 w-6 place-items-center rounded-md border border-slate-200 bg-white text-[11px] text-slate-500 hover:border-emerald-400 hover:text-emerald-700"
                                        >
                                          📋
                                        </button>
                                        <button
                                          type="button"
                                          title={`Descarcă programul lui ${member.name} (.ics) pentru calendar`}
                                          aria-label={`Descarcă calendarul .ics pentru ${member.name}`}
                                          onClick={() => handleExportIcs(member)}
                                          className="inline-grid h-6 w-6 place-items-center rounded-md border border-slate-200 bg-white text-[11px] text-slate-500 hover:border-blue-400 hover:text-blue-700"
                                        >
                                          📅
                                        </button>
                                      </div>
                                    </div>
                                  </th>

                                  {dates.map((d, i) => {
                                    const k = shiftKey(member.id, i);
                                    const shift = schedule[k];
                                    const isPinned = pinnedCells.has(k);
                                    const problem = combinedCellWarnings[k]?.join("\n");
                                    const isUnavail = Boolean(memberPref?.unavailable.includes(i + 1));
                                    const isPref = Boolean(memberPref?.preferred.includes(i + 1));
                                    const holiday = holidays[iso(year, month, i + 1)];
                                    const special = isSpecialMoment(d, holidays);
                                    const isFlashing = flashTarget === k;

                                    const tips = [
                                      problem,
                                      isPinned ? "🔒 Tură blocată (păstrată la regenerare)" : "",
                                      shift ? SHIFTS_META[shift].tooltip : "",
                                      isUnavail ? "Zi indisponibilă" : "",
                                      isPref ? "Zi preferată" : "",
                                      holiday,
                                      shift && isWorkShift(shift)
                                        ? "Click dreapta: blochează · Alt+Click: caută înlocuitor"
                                        : "",
                                    ].filter(Boolean);

                                    const style = shiftBadgeStyle(shift, catTheme.dayShift);

                                    return (
                                      <td
                                        key={i}
                                        title={tips.join("\n")}
                                        onDragOver={(e) => {
                                          if (dragKey) e.preventDefault();
                                        }}
                                        onDrop={() => {
                                          if (dragKey) handleDrop(k);
                                        }}
                                        onMouseEnter={() => handleCellMouseEnter(member, i)}
                                        className={`relative border-b border-r border-slate-100 p-1 ${
                                          hoverDay === i
                                            ? "bg-blue-50/40"
                                            : special
                                              ? "bg-amber-50/60"
                                              : ""
                                        } ${isUnavail ? "cell-unavail-pattern" : ""} ${
                                          !isUnavail && isPref
                                            ? "border-b-2 border-b-emerald-400"
                                            : ""
                                        } ${problem ? "ring-2 ring-inset ring-rose-500" : ""} ${
                                          isFlashing ? "cell-flash" : ""
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          data-cell={k}
                                          draggable={paintShift === "cycle" && isWorkShift(shift)}
                                          onDragStart={() => setDragKey(k)}
                                          onMouseDown={(e) =>
                                            handleCellMouseDown(e, member, i, group.key)
                                          }
                                          onClick={() => handleCellClick(member, i)}
                                          onContextMenu={(e) => {
                                            e.preventDefault();
                                            togglePin(k);
                                          }}
                                          onKeyDown={(e) => handleCellKeyDown(e, member, i)}
                                          aria-label={`${member.name}, ziua ${i + 1}: ${
                                            shift ? SHIFTS_META[shift].title : "liber"
                                          }${isPinned ? ", blocată" : ""}`}
                                          className={`relative h-8 w-8 select-none rounded-lg text-[11px] font-extrabold transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${style} ${
                                            paintShift === "replace" && isWorkShift(shift)
                                              ? "cursor-pointer hover:ring-2 hover:ring-blue-500"
                                              : ""
                                          }`}
                                        >
                                          {shift || ""}
                                          {isPinned && shift && (
                                            <span
                                              aria-hidden="true"
                                              className="no-print absolute -right-0.5 -top-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-amber-500 text-[7px] text-white shadow-sm"
                                            >
                                              🔒
                                            </span>
                                          )}
                                        </button>
                                      </td>
                                    );
                                  })}

                                  <td
                                    className="border-b border-r border-slate-100 bg-slate-50/60 px-1.5"
                                    title={s ? `Normă: ${s.targetHours}h` : ""}
                                  >
                                    <div className="font-bold text-slate-800">{s?.total ?? 0}h</div>
                                    {s && s.overtime > 0 && (
                                      <div
                                        className="text-[10px] font-bold text-rose-600"
                                        title="Ore suplimentare (Z în weekend sau sărbători), de recuperat cu zile R"
                                      >
                                        +{s.overtime}h supl.
                                      </div>
                                    )}
                                    {(!s || s.overtime === 0 || s.diff !== 0) && (
                                      <div
                                        className={`text-[10px] ${
                                          s && s.diff !== 0
                                            ? "font-bold text-rose-600"
                                            : "text-slate-400"
                                        }`}
                                      >
                                        {s && s.diff > 0 ? "+" : ""}
                                        {s?.diff ?? 0}h
                                      </div>
                                    )}
                                  </td>
                                  <td className="border-b border-r border-slate-100 bg-slate-50/60 px-1.5 font-bold">
                                    {group.rules.hasNights ? (
                                      <span
                                        className={
                                          s && s.n !== s.targetNights
                                            ? "text-rose-600"
                                            : "text-slate-700"
                                        }
                                      >
                                        {s?.n ?? 0}/{s?.targetNights ?? 0}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </td>
                                  <td className="border-b border-slate-100 bg-amber-50/50 px-1.5 font-bold text-amber-700">
                                    {s?.premium ?? 0}h
                                  </td>
                                </tr>
                              );
                            })}

                            {/* Per-Category Daily Coverage Summary Row */}
                            {catVal && (
                              <tr>
                                <th className="sticky left-0 z-10 border-b-2 border-r border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-[10px] font-bold text-slate-600">
                                  Acoperire{" "}
                                  {group.location ? group.location.name : cat.name.split(" ")[0]} (☀
                                  {group.rules.shiftHours === 8 &&
                                  (group.rules.weekdayAfternoonMax > 0 ||
                                    group.rules.weekendAfternoonMax > 0)
                                    ? " / ⛅"
                                    : ""}
                                  {group.rules.hasNights ? " / ☾" : ""})
                                </th>
                                {catVal.dayCoverage.map((cov) => {
                                  const showT2 =
                                    group.rules.shiftHours === 8 &&
                                    (group.rules.weekdayAfternoonMax > 0 ||
                                      group.rules.weekendAfternoonMax > 0);
                                  return (
                                    <td
                                      key={cov.dayIndex}
                                      title={`${group.label} · Ziua ${cov.dayIndex + 1}: ${cov.d} ${
                                        group.rules.shiftHours === 8 ? "T1" : "Z"
                                      } (${cov.minD}–${cov.maxD})${
                                        showT2 ? `, ${cov.t2} T2 (${cov.minT2}–${cov.maxT2})` : ""
                                      }${
                                        group.rules.hasNights
                                          ? `, ${cov.n} N (${cov.minN}–${cov.maxN})`
                                          : ""
                                      }`}
                                      className="border-b-2 border-r border-slate-200 bg-slate-50 px-0.5 py-1"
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
                                      {showT2 && (
                                        <span
                                          className={`mt-0.5 block rounded text-[10px] font-bold ${
                                            cov.afternoonOk
                                              ? "bg-emerald-50 text-emerald-700"
                                              : "bg-rose-100 text-rose-700"
                                          }`}
                                        >
                                          ⛅{cov.t2}
                                        </span>
                                      )}
                                      {group.rules.hasNights && (
                                        <span
                                          className={`mt-0.5 block rounded text-[10px] font-bold ${
                                            cov.nightOk
                                              ? "bg-emerald-50 text-emerald-700"
                                              : "bg-rose-100 text-rose-700"
                                          }`}
                                        >
                                          ☾{cov.n}
                                        </span>
                                      )}
                                    </td>
                                  );
                                })}
                                <td
                                  colSpan={3}
                                  className="border-b-2 border-slate-200 bg-slate-100 text-[11px] font-bold text-slate-600"
                                >
                                  {
                                    catVal.dayCoverage.filter(
                                      (c) => c.dayOk && c.afternoonOk && c.nightOk,
                                    ).length
                                  }
                                  /{catVal.dayCoverage.length} zile OK
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Print-Only Hospital Signatures */}
        <div className="print-only mt-6 grid grid-cols-3 gap-8 pt-2 text-[10px] text-slate-700">
          <div>
            <div className="font-bold">Întocmit,</div>
            <div className="mt-6 border-t border-slate-400 pt-1">Asistent șef / Coordonator</div>
          </div>
          <div>
            <div className="font-bold">Verificat,</div>
            <div className="mt-6 border-t border-slate-400 pt-1">Șef secție / Compartiment</div>
          </div>
          <div>
            <div className="font-bold">Aprobat,</div>
            <div className="mt-6 border-t border-slate-400 pt-1">Director îngrijiri / Manager</div>
          </div>
        </div>

        {/* Interactive Warnings Accordion */}
        {warningEntries.length > 0 && (
          <details className="no-print mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <summary className="cursor-pointer font-bold">
              Vezi toate cele {warningEntries.length} atenționări (click pe o atenționare pentru a
              sări la celulă)
            </summary>
            <ul className="mt-2 max-h-60 list-disc columns-1 space-y-1 overflow-y-auto pl-5 md:columns-2">
              {warningEntries.map((entry, i) => {
                const clickable = Boolean(entry.cellKey || entry.staffId);
                return (
                  <li key={i} className="break-inside-avoid">
                    {clickable ? (
                      <button
                        type="button"
                        onClick={() => jumpToWarning(entry)}
                        className="text-left underline decoration-rose-300 underline-offset-2 hover:text-rose-950 hover:decoration-rose-700"
                      >
                        {entry.text}
                      </button>
                    ) : (
                      entry.text
                    )}
                  </li>
                );
              })}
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
            v{APP_VERSION}-v2
          </span>
          <span className="hidden text-slate-400 sm:inline">·</span>
          <span className="text-slate-500">
            Scurtături: Săgeți + Z/N/1/2/3/C/L/R/Del/P · Click dreapta = 🔒 · Alt+Click = 🔄
            Înlocuire · ⌘/Ctrl+Z (Undo) · ⌘/Ctrl+S (Backup)
          </span>
        </div>
        <button
          type="button"
          onClick={handleClearScope}
          className="font-semibold text-rose-600 hover:underline"
        >
          {activeCategory ? `Șterge luna (${activeCategory.name})` : "Șterge luna"}
        </button>
      </footer>

      {/* Category Create/Edit Modal */}
      {categoryModal.open && (
        <CategoryModal
          initial={categoryModal.editing}
          canDelete={categories.length > 1}
          onSave={handleSaveCategory}
          onDelete={handleDeleteCategory}
          onClose={() => setCategoryModal({ open: false })}
        />
      )}

      {/* Replacement Assistant Modal */}
      {replacementCtx && replacementModalData && (
        <ReplacementModal
          year={year}
          month={month}
          dayIndex={replacementCtx.dayIndex}
          member={replacementCtx.member}
          shift={replacementCtx.shift}
          groupLabel={replacementModalData.group.label}
          candidates={replacementModalData.candidates}
          onReplace={handleApplyReplacement}
          onClose={() => setReplacementCtx(null)}
        />
      )}

      {/* Confirmation Modal */}
      {dialog && <ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
