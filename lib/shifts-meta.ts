import type { Shift } from "./types.ts";

export interface ShiftMeta {
  code: Shift;
  shortTitle: string;
  title: string;
  interval: string;
  hours: number;
  detail: string;
  tooltip: string;
  /** Clasa Tailwind pentru badge (pentru Z și T1 tabelul folosește tema categoriei). */
  badgeClass: string;
  group: "12h" | "8h" | "off";
  /** Tasta rapidă pentru editare din tastatură pe o celulă selectată. */
  hotkey: string;
}

export const DEFAULT_DAY_CHIP_CLASS = "border border-blue-300 bg-blue-100/80 text-blue-800";

export const SHIFTS_META: Record<Shift, ShiftMeta> = {
  Z: {
    code: "Z",
    shortTitle: "07–19",
    title: "Zi",
    interval: "07:00–19:00",
    hours: 12,
    detail: "07–19 · 12h",
    tooltip: "Zi 07:00–19:00 (12h)",
    badgeClass: DEFAULT_DAY_CHIP_CLASS,
    group: "12h",
    hotkey: "z",
  },
  N: {
    code: "N",
    shortTitle: "19–07",
    title: "Noapte",
    interval: "19:00–07:00",
    hours: 12,
    detail: "19–07 · 12h",
    tooltip: "Noapte 19:00–07:00 (12h)",
    badgeClass: "border border-violet-200 bg-violet-50 text-violet-700",
    group: "12h",
    hotkey: "n",
  },
  T1: {
    code: "T1",
    shortTitle: "07–15",
    title: "Dimineață",
    interval: "07:00–15:00",
    hours: 8,
    detail: "07–15 · 8h",
    tooltip: "Dimineață 07:00–15:00 (8h)",
    badgeClass: DEFAULT_DAY_CHIP_CLASS,
    group: "8h",
    hotkey: "1",
  },
  T2: {
    code: "T2",
    shortTitle: "14–22",
    title: "După-masă",
    interval: "14:00–22:00",
    hours: 8,
    detail: "14–22 · 8h",
    tooltip: "După-masă 14:00–22:00 (8h)",
    badgeClass: "border border-amber-300 bg-amber-100/90 text-amber-900",
    group: "8h",
    hotkey: "2",
  },
  T3: {
    code: "T3",
    shortTitle: "22–07",
    title: "Noapte",
    interval: "22:00–07:00",
    hours: 8,
    detail: "22–07 · 8h",
    tooltip: "T3 noapte 22:00–07:00 (8h)",
    badgeClass: "border border-indigo-300 bg-indigo-100 text-indigo-800",
    group: "8h",
    hotkey: "3",
  },
  C: {
    code: "C",
    shortTitle: "concediu",
    title: "Concediu",
    interval: "Toată ziua",
    hours: 0,
    detail: "scade norma",
    tooltip: "Concediu (scade norma)",
    badgeClass: "border border-emerald-200 bg-emerald-50 text-emerald-700",
    group: "off",
    hotkey: "c",
  },
  L: {
    code: "L",
    shortTitle: "liber",
    title: "Liber",
    interval: "Toată ziua",
    hours: 0,
    detail: "ocolit la generare",
    tooltip: "Liber (zi ocolită la generare)",
    badgeClass: "border border-slate-300 bg-slate-100 text-slate-600",
    group: "off",
    hotkey: "l",
  },
  R: {
    code: "R",
    shortTitle: "compensator",
    title: "Liber compensator",
    interval: "Toată ziua",
    hours: 0,
    detail: "recuperează 8h suplimentare",
    tooltip: "Liber compensator (recuperează 8h suplimentare)",
    badgeClass: "border border-teal-300 bg-teal-50 text-teal-700",
    group: "off",
    hotkey: "r",
  },
};

export const SHIFT_CYCLE_ORDER: Shift[] = ["Z", "N", "T1", "T2", "T3", "C", "L", "R"];

export const HOTKEY_TO_SHIFT: Record<string, Shift> = Object.fromEntries(
  SHIFT_CYCLE_ORDER.map((code) => [SHIFTS_META[code].hotkey, code]),
);

export function shiftBadgeStyle(shift: Shift | undefined, dayShiftClass: string): string {
  if (!shift) return "bg-transparent hover:bg-slate-100";
  if (shift === "Z" || shift === "T1") return dayShiftClass;
  return SHIFTS_META[shift].badgeClass;
}
