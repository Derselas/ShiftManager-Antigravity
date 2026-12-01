import type { Preferences, Preference, Rules, StaffCategory, StaffMember, WorkLocation } from "./types.ts";

/** Grup de lucru: persoanele unui punct de lucru (sau ale întregii categorii, dacă nu are puncte). */
export interface WorkGroup {
  key: string;
  category: StaffCategory;
  location?: WorkLocation;
  rules: Rules;
  staff: StaffMember[];
  /** Eticheta pentru mesaje și titluri: „Categorie · Punct” sau doar „Categorie”. */
  label: string;
}

export function categoryLocations(category: StaffCategory): WorkLocation[] {
  return category.locations ?? [];
}

/** Punctul de lucru al unei persoane în luna respectivă (implicit, primul punct al categoriei). */
export function staffLocation(
  category: StaffCategory,
  pref: Preference | undefined,
): WorkLocation | undefined {
  const locations = categoryLocations(category);
  if (locations.length === 0) return undefined;
  return locations.find((l) => l.id === pref?.locationId) ?? locations[0];
}

/** Regulile care se aplică unei persoane: ale punctului ei de lucru sau ale categoriei. */
export function rulesForStaff(category: StaffCategory, pref: Preference | undefined): Rules {
  return staffLocation(category, pref)?.rules ?? category.rules;
}

export function groupKey(categoryId: string, locationId?: string): string {
  return locationId ? `${categoryId}:${locationId}` : categoryId;
}

/** Grupurile de lucru ale unei categorii (unul pe punct de lucru, sau unul singur). */
export function buildCategoryGroups(
  category: StaffCategory,
  staff: StaffMember[],
  prefs: Preferences,
): WorkGroup[] {
  const members = staff.filter((m) => m.categoryId === category.id);
  const locations = categoryLocations(category);
  if (locations.length === 0) {
    return [
      {
        key: groupKey(category.id),
        category,
        rules: category.rules,
        staff: members,
        label: category.name,
      },
    ];
  }
  return locations.map((location) => ({
    key: groupKey(category.id, location.id),
    category,
    location,
    rules: location.rules,
    staff: members.filter((m) => staffLocation(category, prefs[m.id])?.id === location.id),
    label: `${category.name} · ${location.name}`,
  }));
}

export function buildGroups(
  categories: StaffCategory[],
  staff: StaffMember[],
  prefs: Preferences,
): WorkGroup[] {
  return categories.flatMap((c) => buildCategoryGroups(c, staff, prefs));
}
