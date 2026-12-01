"use client";

import { useState } from "react";
import { CATEGORY_THEMES, COLOR_OPTIONS } from "@/lib/category-theme";
import {
  RULES_12H_FULL,
  RULES_8H_DAY_ONLY,
  RULES_8H_THREE_SHIFTS,
  RULES_8H_TWO_SHIFTS,
  type CategoryColor,
  type Rules,
  type StaffCategory,
} from "@/lib/types";

interface CategoryModalProps {
  initial?: StaffCategory | null;
  onSave: (payload: { id?: string; name: string; color: CategoryColor; rules: Rules }) => void;
  onDelete?: (cat: StaffCategory) => void;
  canDelete?: boolean;
  onClose: () => void;
}

type PresetId = "12h-full" | "8h-three" | "8h-two" | "8h-day" | "12h-day";

const PRESETS: { id: PresetId; title: string; desc: string; rules: Rules }[] = [
  {
    id: "12h-full",
    title: "Ture 12h (Zi Z + Noapte N)",
    desc: "07–19 / 19–07, repaus 2 zile după noapte, fără 2 zile consecutive",
    rules: { ...RULES_12H_FULL },
  },
  {
    id: "8h-three",
    title: "Ture 8h în 3 schimburi (T1 + T2 + N)",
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
    desc: "07–15 fără nopți, zile consecutive permise",
    rules: { ...RULES_8H_DAY_ONLY },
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

export function CategoryModal({
  initial,
  onSave,
  onDelete,
  canDelete = false,
  onClose,
}: CategoryModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState<CategoryColor>(initial?.color ?? "blue");
  const initialPreset: PresetId = initial
    ? initial.rules.shiftHours === 8
      ? initial.rules.hasNights
        ? "8h-three"
        : initial.rules.weekdayAfternoonMax > 0 || initial.rules.weekendAfternoonMax > 0
          ? "8h-two"
          : "8h-day"
      : initial.rules.hasNights
        ? "12h-full"
        : "12h-day"
    : "12h-full";
  const [preset, setPreset] = useState<PresetId>(initialPreset);
  const formatChanged = Boolean(initial) && preset !== initialPreset;
  const [allowShortRest, setAllowShortRest] = useState<boolean>(
    Boolean(initial?.rules.allowShortNightRest),
  );
  const supportsShortRest = preset === "12h-full";
  const supports8hHoliday = preset === "8h-three" || preset === "8h-two" || preset === "8h-day";
  const supportsRotation = preset === "8h-three" || preset === "8h-two" || preset === "12h-day";
  const [strictRot, setStrictRot] = useState<boolean>(
    initial ? Boolean(initial.rules.strictRotation) : true,
  );
  const [holidayZ, setHolidayZ] = useState<boolean>(Boolean(initial?.rules.holidayZOvertime));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    // La editare, regulile personalizate se păstrează dacă formatul nu a fost schimbat.
    const chosenRules =
      initial && !formatChanged
        ? initial.rules
        : PRESETS.find((p) => p.id === preset)?.rules ?? { ...RULES_12H_FULL };
    onSave({
      id: initial?.id,
      name: trimmed,
      color,
      rules: {
        ...chosenRules,
        allowShortNightRest: supportsShortRest && allowShortRest,
        strictRotation: supportsRotation && strictRot,
        holidayZOvertime: supports8hHoliday && holidayZ,
      },
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {initial ? "Editează categoria" : "Categorie nouă de personal"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
          >
            ×
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Nume categorie / specialitate
            </label>
            <input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ex. Asistenți medicali, Brancardieri, Îngrijitoare"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">Culoare categorie</label>
            <div className="grid grid-cols-3 gap-2">
              {COLOR_OPTIONS.map((c) => {
                const t = CATEGORY_THEMES[c];
                const selected = color === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      selected
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className={`h-3 w-3 rounded-full ${t.dot}`} />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                {initial
                  ? "Formatul de lucru al categoriei"
                  : "Format de lucru (reglabil ulterior din „Reguli”)"}
              </label>
              <div className="space-y-2">
                {PRESETS.map((p) => (
                  <label
                    key={p.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${
                      preset === p.id
                        ? "border-blue-500 bg-blue-50/50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="preset"
                      checked={preset === p.id}
                      onChange={() => {
                        setPreset(p.id);
                        // La schimbarea formatului, rotația strictă pornește activată.
                        if (p.id !== preset) setStrictRot(true);
                      }}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">{p.title}</div>
                      <div className="text-[11px] text-slate-500">{p.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
              {supportsRotation && (
                <label className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-2.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={strictRot}
                    onChange={(e) => setStrictRot(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">Rotație strictă</div>
                    <div className="text-[11px] text-slate-500">
                      {preset === "12h-day"
                        ? "Z, Z, liber, liber, în ciclu continuu (și între luni), persoanele decalate între ele."
                        : preset === "8h-two"
                          ? "O săptămână dimineață (T1), o săptămână după-masă (T2), în grupe decalate. Weekendurile și sărbătorile se acoperă cu Z (12h) suplimentar, recuperat cu R."
                          : "O săptămână T1, o săptămână T2, o săptămână noapte (T3), în grupe decalate. Weekendurile și sărbătorile se acoperă cu Z (12h) suplimentar, recuperat cu R."}
                    </div>
                  </div>
                </label>
              )}
              {supportsShortRest && (
                <label className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-2.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={allowShortRest}
                    onChange={(e) => setAllowShortRest(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Permite excepție de repaus după noapte (izolat)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Doar pentru completarea normei: o tură în a doua zi după noapte (1 zi liberă
                      în loc de 2), maxim o dată pe lună pentru fiecare persoană.
                    </div>
                  </div>
                </label>
              )}
              {supports8hHoliday && (
                <label className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-2.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={holidayZ}
                    onChange={(e) => setHolidayZ(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Lucrează în sărbători legale pe Z (12h), în rotație
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Sărbătorile legale se acoperă cu tură Z de 12h, pe rând între persoane. Orele
                      sunt suplimentare (nu consumă norma) și se recuperează cu zile de liber
                      compensator (R), în luna curentă sau în lunile următoare.
                    </div>
                  </div>
                </label>
              )}
              {formatChanged && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  Schimbarea formatului resetează regulile de acoperire la valorile standard ale
                  formatului ales. Turele deja puse în grafic nu se șterg: regenerează graficul
                  categoriei. Preferințele individuale ale persoanelor rămân neschimbate.
                </p>
              )}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-2">
          <div>
            {initial && canDelete && onDelete && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDelete(initial);
                }}
                className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                Șterge categoria
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Anulează
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
            >
              {initial ? "Salvează" : "Creează categoria"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
