import { EMPTY_PREFERENCE, type Preferences, type StaffMember } from "./types.ts";

/** Unde se lasă o persoană trasă: lângă o altă persoană sau într-un grup (categorie / punct). */
export interface StaffMoveTarget {
  /** Persoana lângă care se inserează (lipsă = la sfârșitul categoriei). */
  staffId?: string;
  /** Inserare după persoana țintă (altfel înaintea ei). */
  after?: boolean;
  categoryId: string;
  /** Punctul de lucru țintă (lipsă = fără punct explicit, adică primul punct al categoriei). */
  locationId?: string;
}

export interface StaffMoveResult {
  staff: StaffMember[];
  prefs: Preferences;
}

/**
 * Mută sau reordonează o persoană. Ordinea din listă contează: determină ordinea afișată și
 * decalarea rotațiilor. Returnează null dacă nu se schimbă nimic.
 */
export function moveStaff(
  staff: StaffMember[],
  prefs: Preferences,
  dragId: string,
  target: StaffMoveTarget,
): StaffMoveResult | null {
  const dragged = staff.find((m) => m.id === dragId);
  if (!dragged || target.staffId === dragId) return null;

  const moved: StaffMember = { ...dragged, categoryId: target.categoryId };
  const without = staff.filter((m) => m.id !== dragId);
  let at: number;
  const targetIndex = target.staffId ? without.findIndex((m) => m.id === target.staffId) : -1;
  if (targetIndex >= 0) {
    at = targetIndex + (target.after ? 1 : 0);
  } else {
    let last = -1;
    without.forEach((m, i) => {
      if (m.categoryId === target.categoryId) last = i;
    });
    at = last >= 0 ? last + 1 : without.length;
  }
  const nextStaff = [...without.slice(0, at), moved, ...without.slice(at)];

  // Punctul de lucru: cel țintă, sau fără punct explicit (se alege din nou primul punct).
  const current = prefs[dragId];
  const wantedLocation = target.locationId;
  let nextPrefs = prefs;
  if ((current?.locationId ?? undefined) !== wantedLocation) {
    const { locationId: _removed, ...rest } = current ?? EMPTY_PREFERENCE;
    void _removed;
    nextPrefs = {
      ...prefs,
      [dragId]: wantedLocation ? { ...rest, locationId: wantedLocation } : rest,
    };
  }

  const sameOrder = nextStaff.every((m, i) => m.id === staff[i]?.id);
  const sameCategory = dragged.categoryId === target.categoryId;
  if (sameOrder && sameCategory && nextPrefs === prefs) return null;
  return { staff: nextStaff, prefs: nextPrefs };
}
