import {
  RULES_12H_FULL,
  RULES_8H_DAY_ONLY,
  RULES_8H_THREE_SHIFTS,
  RULES_8H_TWO_SHIFTS,
  type Rules,
} from "./types.ts";

export type PresetId = "12h-full" | "8h-three" | "8h-two" | "8h-day" | "12h-day";

export interface FormatPreset {
  id: PresetId;
  title: string;
  desc: string;
  rules: Rules;
}

export const PRESETS: FormatPreset[] = [
  {
    id: "12h-full",
    title: "Ture 12h (Zi Z + Noapte N)",
    desc: "07–19 / 19–07, repaus 2 zile după noapte, fără 2 zile consecutive",
    rules: { ...RULES_12H_FULL },
  },
  {
    id: "8h-three",
    title: "Ture 8h în 3 schimburi (T1 + T2 + T3)",
    desc: "Dimineață 07–15 (T1), După-masă 14–22 (T2), Noapte 22–07 (T3)",
    rules: { ...RULES_8H_THREE_SHIFTS, strictRotation: true },
  },
  {
    id: "8h-two",
    title: "Ture 8h în 2 schimburi (T1 + T2, fără nopți)",
    desc: "Dimineață 07–15 (T1) și După-masă 14–22 (T2), zile consecutive permise",
    rules: { ...RULES_8H_TWO_SHIFTS, strictRotation: true },
  },
  {
    id: "8h-day",
    title: "Program 8h (doar Dimineață T1)",
    desc: "07–15 luni–vineri, fără nopți; weekend și sărbători doar Z suplimentar",
    rules: { ...RULES_8H_DAY_ONLY, strictRotation: true },
  },
  {
    id: "12h-day",
    title: "Ture 12h (doar Zi Z)",
    desc: "07–19 fără nopți; cu rotație strictă: Z, Z, liber, liber",
    rules: {
      ...RULES_12H_FULL,
      strictRotation: true,
      hasNights: false,
      nightMin: 0,
      nightMax: 0,
      monthlyNights: 0,
      weeklyNights: 0,
    },
  },
];

/** Presetul care corespunde unor reguli existente. */
export function detectPresetId(rules: Rules): PresetId {
  if (rules.shiftHours === 8) {
    if (rules.hasNights) return "8h-three";
    return rules.weekdayAfternoonMax > 0 || rules.weekendAfternoonMax > 0 ? "8h-two" : "8h-day";
  }
  return rules.hasNights ? "12h-full" : "12h-day";
}

/**
 * Regulile unui punct de lucru pornind de la un format: acoperire minimă 1 pe zi, 1 pe noapte
 * (dacă se lucrează și noaptea) și 1 după-masă (dacă există T2). Unde se lucrează doar Z: minim 1 de zi.
 */
export function locationRulesFromPreset(id: PresetId): Rules {
  const base = { ...(PRESETS.find((p) => p.id === id) ?? PRESETS[0]).rules };
  const hasAfternoon = base.weekdayAfternoonMax > 0 || base.weekendAfternoonMax > 0;
  const rules: Rules = {
    ...base,
    weekdayDayMin: 1,
    weekendDayMin: 1,
    weekdayAfternoonMin: hasAfternoon ? 1 : 0,
    weekendAfternoonMin: hasAfternoon ? 1 : 0,
    nightMin: base.hasNights ? 1 : 0,
  };
  rules.weekdayDayMax = Math.max(rules.weekdayDayMax, rules.weekdayDayMin);
  rules.weekendDayMax = Math.max(rules.weekendDayMax, rules.weekendDayMin);
  rules.nightMax = base.hasNights ? Math.max(rules.nightMax, rules.nightMin) : 0;
  return rules;
}
