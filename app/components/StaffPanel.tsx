"use client";

import { useState } from "react";
import { MONTHS, parseDays } from "@/lib/holidays";
import { staffLocation } from "@/lib/groups";
import {
  EMPTY_PREFERENCE,
  type Preference,
  type Preferences,
  type StaffCategory,
  type StaffMember,
} from "@/lib/types";

interface StaffPanelProps {
  year: number;
  month: number;
  daysInMonth: number;
  activeCategory: StaffCategory | null;
  categories: StaffCategory[];
  visibleStaff: StaffMember[];
  staffCategoryMap: Map<string, StaffCategory>;
  prefs: Preferences;
  newName: string;
  newMemberCatId: string;
  onNewNameChange: (v: string) => void;
  onNewMemberCatIdChange: (v: string) => void;
  onAddStaff: () => void;
  onRenameStaff: (id: string, name: string) => void;
  onChangeStaffCategory: (id: string, categoryId: string) => void;
  onReorderStaff: (id: string, direction: -1 | 1) => void;
  onUpdatePref: (staffId: string, nextPref: Preference) => void;
  onRemoveStaff: (member: StaffMember) => void;
  onClose: () => void;
}

export function StaffPanel({
  year,
  month,
  daysInMonth,
  activeCategory,
  categories,
  visibleStaff,
  staffCategoryMap,
  prefs,
  newName,
  newMemberCatId,
  onNewNameChange,
  onNewMemberCatIdChange,
  onAddStaff,
  onRenameStaff,
  onChangeStaffCategory,
  onReorderStaff,
  onUpdatePref,
  onRemoveStaff,
  onClose,
}: StaffPanelProps) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = q
    ? visibleStaff.filter((m) => m.name.toLowerCase().includes(q))
    : visibleStaff;

  return (
    <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Personal și preferințe — {activeCategory ? activeCategory.name : "Toate categoriile"} (
            {MONTHS[month]} {year})
          </h3>
          <p className="text-xs text-slate-500">
            Preferințele sunt salvate separat pe fiecare lună · Poți reordona cu ↑/↓ sau muta între categorii
          </p>
        </div>
        <div className="flex items-center gap-2">
          {visibleStaff.length > 6 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Caută persoană…"
              aria-label="Caută persoană în listă"
              className="w-44 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          )}
          <button
            type="button"
            aria-label="Închide panoul Personal"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
          >
            ×
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {filtered.map((member, idx) => {
          const pref = prefs[member.id] ?? EMPTY_PREFERENCE;
          const memberCat = staffCategoryMap.get(member.categoryId);
          return (
            <div
              key={member.id}
              className="grid grid-cols-1 items-center gap-2 rounded-xl border border-slate-200 p-2.5 md:grid-cols-[auto_1.1fr_1fr_0.85fr_0.85fr_1.05fr_auto]"
            >
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={Boolean(q) || idx === 0}
                  aria-label={`Mută ${member.name} mai sus`}
                  title="Mută mai sus"
                  onClick={() => onReorderStaff(member.id, -1)}
                  className="grid h-6 w-6 place-items-center rounded border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={Boolean(q) || idx === filtered.length - 1}
                  aria-label={`Mută ${member.name} mai jos`}
                  title="Mută mai jos"
                  onClick={() => onReorderStaff(member.id, 1)}
                  className="grid h-6 w-6 place-items-center rounded border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                >
                  ↓
                </button>
              </div>
              <input
                value={member.name}
                aria-label={`Nume ${member.name}`}
                onChange={(e) => onRenameStaff(member.id, e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
              <div className="flex flex-col gap-1">
                <select
                  value={member.categoryId}
                  aria-label={`Categorie pentru ${member.name}`}
                  onChange={(e) => onChangeStaffCategory(member.id, e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {memberCat?.locations && memberCat.locations.length > 0 && (
                  <select
                    value={staffLocation(memberCat, pref)?.id}
                    aria-label={`Punct de lucru pentru ${member.name}`}
                    title="Punctul de lucru în această lună"
                    onChange={(e) =>
                      onUpdatePref(member.id, { ...pref, locationId: e.target.value })
                    }
                    className="rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-xs font-semibold text-blue-900"
                  >
                    {memberCat.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <input
                key={`u-${member.id}-${year}-${month}-${pref.unavailable.join(",")}`}
                placeholder="Indisponibil: ex. 3, 12"
                aria-label={`Zile indisponibile pentru ${member.name}`}
                defaultValue={pref.unavailable.join(", ")}
                onBlur={(e) =>
                  onUpdatePref(member.id, {
                    ...pref,
                    unavailable: parseDays(e.target.value, daysInMonth),
                  })
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
              />
              <input
                key={`p-${member.id}-${year}-${month}-${pref.preferred.join(",")}`}
                placeholder="Preferat: ex. 5, 18"
                aria-label={`Zile preferate pentru ${member.name}`}
                defaultValue={pref.preferred.join(", ")}
                onBlur={(e) =>
                  onUpdatePref(member.id, {
                    ...pref,
                    preferred: parseDays(e.target.value, daysInMonth),
                  })
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
              />
              <select
                value={pref.preferredShift}
                aria-label={`Format de lucru pentru ${member.name}`}
                onChange={(e) =>
                  onUpdatePref(member.id, {
                    ...pref,
                    preferredShift: e.target.value as Preference["preferredShift"],
                  })
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
              >
                <option value="any">Ca în categorie</option>
                <option value="Z">Z Z liber liber (12h, fără nopți)</option>
                <option value="T1">Doar T1 (8h 07–15, luni–vineri)</option>
                <option value="T2">Doar T2 (8h 14–22, luni–vineri)</option>
                <option value="T1T2">T1 + T2 (rotație săptămânală)</option>
                <option value="8h">T1 + T2 + T3 (rotație săptămânală, noapte)</option>
              </select>
              <button
                type="button"
                onClick={() => onRemoveStaff(member)}
                className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                Șterge
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
        <input
          value={newName}
          onChange={(e) => onNewNameChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onAddStaff()}
          placeholder="Nume persoană nouă"
          className="w-60 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
        />
        {!activeCategory && (
          <select
            value={newMemberCatId}
            onChange={(e) => onNewMemberCatIdChange(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={onAddStaff}
          className="rounded-lg bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
        >
          + Adaugă
        </button>
      </div>
    </section>
  );
}
