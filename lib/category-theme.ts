import type { CategoryColor } from "./types.ts";

export interface CategoryTheme {
  label: string;
  dot: string;
  tabActive: string;
  tabInactive: string;
  groupRow: string;
  groupText: string;
  avatar: string;
  dayShift: string;
  primaryBtn: string;
  badge: string;
}

export const CATEGORY_THEMES: Record<CategoryColor, CategoryTheme> = {
  blue: {
    label: "Albastru",
    dot: "bg-blue-600",
    tabActive: "border-blue-600 bg-blue-600 text-white shadow-sm shadow-blue-600/25",
    tabInactive: "border-blue-200 bg-blue-50/60 text-blue-800 hover:bg-blue-100/70",
    groupRow: "bg-blue-50 border-y border-blue-200",
    groupText: "text-blue-900",
    avatar: "bg-blue-100 text-blue-800",
    dayShift: "border border-blue-300 bg-blue-100/80 text-blue-800",
    primaryBtn: "bg-blue-600 hover:bg-blue-700 shadow-blue-600/30",
    badge: "bg-blue-100 text-blue-800",
  },
  green: {
    label: "Verde",
    dot: "bg-emerald-600",
    tabActive: "border-emerald-600 bg-emerald-600 text-white shadow-sm shadow-emerald-600/25",
    tabInactive: "border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-100/70",
    groupRow: "bg-emerald-50 border-y border-emerald-200",
    groupText: "text-emerald-900",
    avatar: "bg-emerald-100 text-emerald-800",
    dayShift: "border border-emerald-300 bg-emerald-100/80 text-emerald-800",
    primaryBtn: "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30",
    badge: "bg-emerald-100 text-emerald-800",
  },
  lightblue: {
    label: "Light Blue",
    dot: "bg-sky-400",
    tabActive: "border-sky-500 bg-sky-500 text-white shadow-sm shadow-sky-500/25",
    tabInactive: "border-sky-200 bg-sky-50/80 text-sky-800 hover:bg-sky-100/80",
    groupRow: "bg-sky-50 border-y border-sky-200",
    groupText: "text-sky-900",
    avatar: "bg-sky-100 text-sky-800",
    dayShift: "border border-sky-300 bg-sky-100/90 text-sky-800",
    primaryBtn: "bg-sky-500 hover:bg-sky-600 shadow-sky-500/30",
    badge: "bg-sky-100 text-sky-800",
  },
  violet: {
    label: "Violet",
    dot: "bg-violet-600",
    tabActive: "border-violet-600 bg-violet-600 text-white shadow-sm shadow-violet-600/25",
    tabInactive: "border-violet-200 bg-violet-50/60 text-violet-800 hover:bg-violet-100/70",
    groupRow: "bg-violet-50 border-y border-violet-200",
    groupText: "text-violet-900",
    avatar: "bg-violet-100 text-violet-800",
    dayShift: "border border-violet-300 bg-violet-100/80 text-violet-800",
    primaryBtn: "bg-violet-600 hover:bg-violet-700 shadow-violet-600/30",
    badge: "bg-violet-100 text-violet-800",
  },
  amber: {
    label: "Chihlimbar",
    dot: "bg-amber-500",
    tabActive: "border-amber-500 bg-amber-500 text-white shadow-sm shadow-amber-500/25",
    tabInactive: "border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/70",
    groupRow: "bg-amber-50 border-y border-amber-200",
    groupText: "text-amber-900",
    avatar: "bg-amber-100 text-amber-800",
    dayShift: "border border-amber-300 bg-amber-100/80 text-amber-900",
    primaryBtn: "bg-amber-600 hover:bg-amber-700 shadow-amber-600/30",
    badge: "bg-amber-100 text-amber-800",
  },
  rose: {
    label: "Roz",
    dot: "bg-rose-500",
    tabActive: "border-rose-600 bg-rose-600 text-white shadow-sm shadow-rose-600/25",
    tabInactive: "border-rose-200 bg-rose-50/60 text-rose-800 hover:bg-rose-100/70",
    groupRow: "bg-rose-50 border-y border-rose-200",
    groupText: "text-rose-900",
    avatar: "bg-rose-100 text-rose-800",
    dayShift: "border border-rose-300 bg-rose-100/80 text-rose-800",
    primaryBtn: "bg-rose-600 hover:bg-rose-700 shadow-rose-600/30",
    badge: "bg-rose-100 text-rose-800",
  },
};

export const COLOR_OPTIONS: CategoryColor[] = [
  "blue",
  "green",
  "lightblue",
  "violet",
  "amber",
  "rose",
];
