import { shiftKey } from "./types.ts";

export interface RestRuleOptions {
  shiftHours?: 8 | 12;
  allowConsecutiveDays?: boolean;
  /** Excepție: după N (12h) doar ziua i+1 e obligatoriu liberă; i+2 poate avea tură. */
  allowShortNightRest?: boolean;
  /** Excepție: după Z (12h) se poate lucra Z și a doua zi (Z Z consecutiv). */
  allowShortDayRest?: boolean;
  /** Rotația de noapte (T3): nopți una după alta în aceeași săptămână; tura de zi rămâne interzisă. */
  allowConsecutiveNights?: boolean;
}

export function isWorkShift(shift: string | undefined): shift is "Z" | "N" | "T1" | "T2" | "T3" {
  return shift === "Z" || shift === "N" || shift === "T1" || shift === "T2" || shift === "T3";
}

export function shiftDurationHours(shift: string | undefined): number {
  if (shift === "Z" || shift === "N") return 12;
  if (shift === "T1" || shift === "T2" || shift === "T3") return 8;
  return 0;
}

/**
 * Universal rest rules across mixed 12h and 8h shifts:
 * - Z (07-19, 12h): no consecutive Z->Z (unless allowConsecutiveDays)
 * - N (19-07, 12h): days i+1 and i+2 must have no working shift (v1.1 rule)
 * - T1 (07-15, 8h): consecutive T1 allowed; cannot follow T2 (14-22, only 9h rest)
 * - T2 (14-22, 8h): cannot be followed by T1 or Z next morning (only 9h rest)
 * - T3 (22-07, 8h): day i+1 must have no working shift (ends 07:00 next morning)
 * - C (concediu) and L (liber) are always rest days.
 */
export function restConflicts(
  read: (index: number) => string | undefined,
  index: number,
  shift: string | undefined,
  options: RestRuleOptions = {},
): number[] {
  if (!isWorkShift(shift)) return [];
  const conflicts = new Set<number>();

  // 12h Day shift (Z): no consecutive Z->Z unless explicitly allowed
  if (shift === "Z" && !options.allowConsecutiveDays && !options.allowShortDayRest) {
    if (read(index - 1) === "Z") conflicts.add(index - 1);
    if (read(index + 1) === "Z") conflicts.add(index + 1);
  }

  // T2 (14:00-22:00) followed by morning shift (T1 or Z starting 07:00) gives only 9h rest (<12h)
  if ((shift === "T1" || shift === "Z") && read(index - 1) === "T2") {
    conflicts.add(index - 1);
  }
  if (shift === "T2" && (read(index + 1) === "T1" || read(index + 1) === "Z")) {
    conflicts.add(index + 1);
  }

  // 12h Night (N: 19:00-07:00): i+1 and i+2 must be free
  for (const offset of [1, 2]) {
    if (offset === 2 && options.allowShortNightRest) continue;
    if (read(index - offset) === "N") conflicts.add(index - offset);
    if (shift === "N" && isWorkShift(read(index + offset))) {
      conflicts.add(index + offset);
    }
  }

  // 8h Night (T3: 22:00-07:00): next day (i+1) must be free of work shifts
  if (read(index - 1) === "T3" && !(options.allowConsecutiveNights && shift === "T3")) {
    conflicts.add(index - 1);
  }
  if (
    shift === "T3" &&
    isWorkShift(read(index + 1)) &&
    !(options.allowConsecutiveNights && read(index + 1) === "T3")
  ) {
    conflicts.add(index + 1);
  }

  return [...conflicts];
}

/**
 * Zilele (index în lună) în care o tură vine după o noapte N cu o singură zi liberă între ele
 * (N în ziua i, i+1 liberă, tură în i+2). Numără și excepțiile care încep în luna anterioară.
 */
export function shortNightRestDays(
  read: (index: number) => string | undefined,
  days: number,
): number[] {
  const result: number[] = [];
  for (let work = 0; work < days; work++) {
    if (read(work - 2) === "N" && !isWorkShift(read(work - 1)) && isWorkShift(read(work))) {
      result.push(work);
    }
  }
  return result;
}

/**
 * Zilele (index în lună) în care o tură Z vine imediat după o altă tură Z (Z Z consecutiv).
 * Numără și cazul în care prima tură Z e în ultima zi a lunii anterioare.
 */
export function shortDayRestDays(
  read: (index: number) => string | undefined,
  days: number,
): number[] {
  const result: number[] = [];
  for (let day = 0; day < days; day++) {
    if (read(day) === "Z" && read(day - 1) === "Z") result.push(day);
  }
  return result;
}

export function staffShiftReader(
  schedule: Record<string, string>,
  previous: Record<string, string>,
  following: Record<string, string>,
  staffId: string,
  days: number,
  previousDays: number,
): (index: number) => string | undefined {
  // Cheile se calculează o singură dată pe zi (citirile sunt foarte frecvente în generator).
  const keys: string[] = [];
  return (index: number) => {
    if (index < 0) return previous[shiftKey(staffId, previousDays + index)];
    if (index >= days) return following[shiftKey(staffId, index - days)];
    return schedule[(keys[index] ??= shiftKey(staffId, index))];
  };
}
