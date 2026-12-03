import { staffLocation } from "./groups.ts";
import {
  shiftKey,
  type Preferences,
  type Schedule,
  type StaffCategory,
  type StaffMember,
  type StaffStats,
} from "./types.ts";

/** Protejează celulele CSV contra CSV Formula Injection în Excel (=, +, -, @, \t, \r). */
export function sanitizeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildScheduleCsv(options: {
  dates: Date[];
  categories: StaffCategory[];
  staff: StaffMember[];
  prefs: Preferences;
  schedule: Schedule;
  stats: Record<string, StaffStats>;
}): string {
  const { dates, categories, staff, prefs, schedule, stats } = options;
  const rows: string[][] = [
    [
      "Categorie",
      "Punct de lucru",
      "Nume",
      ...dates.map((d) => String(d.getDate())),
      "Ore totale",
      "Normă",
      "Nopți",
      "Concedii (C)",
      "Libere (L)",
      "Compensatorii (R)",
      "Ore sărbătoare",
      "Ore suplimentare",
    ],
    ...categories.flatMap((cat) =>
      staff
        .filter((m) => m.categoryId === cat.id)
        .map((member) => {
          const s = stats[member.id];
          return [
            cat.name,
            staffLocation(cat, prefs[member.id])?.name ?? "",
            member.name,
            ...dates.map((_, i) => schedule[shiftKey(member.id, i)] || ""),
            String(s?.total ?? 0),
            String(s?.targetHours ?? 0),
            String(s?.n ?? 0),
            String(s?.c ?? 0),
            String(s?.l ?? 0),
            String(s?.r ?? 0),
            String(s?.premium ?? 0),
            String(s?.overtime ?? 0),
          ];
        }),
    ),
  ];

  return `\uFEFF${rows.map((r) => r.map((x) => sanitizeCsvCell(String(x))).join(";")).join("\n")}`;
}
