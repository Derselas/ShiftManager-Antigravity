"use client";

import { isT1OnlyFormat, supportsStrictRotation } from "@/lib/rotation";
import type { Rules } from "@/lib/types";

export interface RulesTarget {
  key: string;
  label: string;
  categoryId: string;
  locationId?: string;
  rules: Rules;
}

const NUMERIC_RULE_FIELDS: [string, keyof Rules, "day" | "afternoon" | "night"][] = [
  ["Zi / Dimineață lucrătoare min", "weekdayDayMin", "day"],
  ["Zi / Dimineață lucrătoare max", "weekdayDayMax", "day"],
  ["Zi / Dimineață weekend min", "weekendDayMin", "day"],
  ["Zi / Dimineață weekend max", "weekendDayMax", "day"],
  ["După-masă (T2) lucrătoare min", "weekdayAfternoonMin", "afternoon"],
  ["După-masă (T2) lucrătoare max", "weekdayAfternoonMax", "afternoon"],
  ["După-masă (T2) weekend min", "weekendAfternoonMin", "afternoon"],
  ["După-masă (T2) weekend max", "weekendAfternoonMax", "afternoon"],
  ["Noapte minim", "nightMin", "night"],
  ["Noapte maxim", "nightMax", "night"],
  ["Nopți / lună", "monthlyNights", "night"],
  ["Nopți / săptămână", "weeklyNights", "night"],
];

interface RulesPanelProps {
  targets: RulesTarget[];
  selectedTarget: RulesTarget;
  onSelectTargetKey: (key: string) => void;
  onUpdateRules: (target: { categoryId: string; locationId?: string }, next: Rules) => void;
  onClose: () => void;
}

export function RulesPanel({
  targets,
  selectedTarget,
  onSelectTargetKey,
  onUpdateRules,
  onClose,
}: RulesPanelProps) {
  const r = selectedTarget.rules;

  return (
    <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Reguli de lucru — {selectedTarget.label}
          </h3>
          <p className="text-xs text-slate-500">
            Fiecare categorie sau punct de lucru are propriul format și limite de acoperire (min ≤ max se sincronizează automat)
          </p>
        </div>
        <div className="flex items-center gap-2">
          {targets.length > 1 && (
            <select
              value={selectedTarget.key}
              aria-label="Alege categoria sau punctul de lucru"
              onChange={(e) => onSelectTargetKey(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {targets.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            aria-label="Închide panoul Reguli"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
          >
            ×
          </button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-slate-700">Tip program (ore / tură)</span>
          <select
            value={r.shiftHours}
            onChange={(e) => {
              const to8h = Number(e.target.value) === 8;
              onUpdateRules(
                selectedTarget,
                to8h
                  ? {
                      ...r,
                      shiftHours: 8,
                      allowConsecutiveDays: true,
                      weekdayAfternoonMin: Math.max(1, r.weekdayAfternoonMin),
                      weekdayAfternoonMax: Math.max(2, r.weekdayAfternoonMax),
                      weekendAfternoonMin: Math.max(1, r.weekendAfternoonMin),
                      weekendAfternoonMax: Math.max(1, r.weekendAfternoonMax),
                    }
                  : {
                      ...r,
                      shiftHours: 12,
                      allowConsecutiveDays: false,
                      weekdayAfternoonMin: 0,
                      weekdayAfternoonMax: 0,
                      weekendAfternoonMin: 0,
                      weekendAfternoonMax: 0,
                    },
              );
            }}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 font-bold text-slate-900"
          >
            <option value={12}>12 ore (Z / N)</option>
            <option value={8}>8 ore (T1 / T2 / T3)</option>
          </select>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-slate-700">Include ture de noapte</span>
          <input
            type="checkbox"
            checked={r.hasNights}
            onChange={(e) =>
              onUpdateRules(selectedTarget, {
                ...r,
                hasNights: e.target.checked,
                nightMin: e.target.checked ? Math.max(1, r.nightMin) : 0,
                nightMax: e.target.checked ? Math.max(1, r.nightMax) : 0,
                monthlyNights: e.target.checked ? Math.max(4, r.monthlyNights) : 0,
                weeklyNights: e.target.checked ? Math.max(2, r.weeklyNights) : 0,
              })
            }
            className="h-4 w-4 accent-blue-600"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-slate-700">Permite zile consecutive (Z→Z)</span>
          <input
            type="checkbox"
            checked={r.allowConsecutiveDays}
            onChange={(e) =>
              onUpdateRules(selectedTarget, {
                ...r,
                allowConsecutiveDays: e.target.checked,
              })
            }
            className="h-4 w-4 accent-blue-600"
          />
        </label>

        {supportsStrictRotation(r) !== null && !isT1OnlyFormat(r) && (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">
              {r.shiftHours === 12
                ? "Rotație strictă: Z, Z, liber, liber"
                : "Rotație strictă: săptămâni alternate T1 / T2 / T3, weekend pe Z suplimentar"}
            </span>
            <input
              type="checkbox"
              checked={Boolean(r.strictRotation)}
              onChange={(e) =>
                onUpdateRules(selectedTarget, {
                  ...r,
                  strictRotation: e.target.checked,
                })
              }
              className="h-4 w-4 shrink-0 accent-blue-600"
            />
          </label>
        )}

        {r.shiftHours === 8 && (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">
              Sărbători legale pe Z (12h) în rotație, ore suplimentare recuperate cu liber (R)
            </span>
            <input
              type="checkbox"
              checked={Boolean(r.holidayZOvertime)}
              onChange={(e) =>
                onUpdateRules(selectedTarget, {
                  ...r,
                  holidayZOvertime: e.target.checked,
                })
              }
              className="h-4 w-4 shrink-0 accent-blue-600"
            />
          </label>
        )}

        {r.shiftHours === 12 && !r.allowConsecutiveDays && (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">
              Excepție repaus după tura de zi (Z Z, izolat, max 1/lună/persoană, doar pentru normă)
            </span>
            <input
              type="checkbox"
              checked={Boolean(r.allowShortDayRest)}
              onChange={(e) =>
                onUpdateRules(selectedTarget, {
                  ...r,
                  allowShortDayRest: e.target.checked,
                })
              }
              className="h-4 w-4 shrink-0 accent-blue-600"
            />
          </label>
        )}

        {r.shiftHours === 12 && r.hasNights && (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">
              Excepție repaus după noapte (izolat, max 1/lună/persoană, doar pentru normă)
            </span>
            <input
              type="checkbox"
              checked={Boolean(r.allowShortNightRest)}
              onChange={(e) =>
                onUpdateRules(selectedTarget, {
                  ...r,
                  allowShortNightRest: e.target.checked,
                })
              }
              className="h-4 w-4 shrink-0 accent-blue-600"
            />
          </label>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {NUMERIC_RULE_FIELDS.filter(
          ([, , group]) => group !== "afternoon" || r.shiftHours === 8,
        ).map(([label, key, group]) => {
          const disabled = group === "night" && !r.hasNights;
          return (
            <label
              key={key}
              className={`flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-600 ${
                disabled ? "opacity-45" : ""
              }`}
            >
              <span>{label}</span>
              <input
                type="number"
                min={0}
                max={30}
                disabled={disabled}
                value={Number(r[key])}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  const clamped = Number.isNaN(v) ? 0 : Math.max(0, Math.min(30, v));
                  onUpdateRules(selectedTarget, {
                    ...r,
                    [key]: clamped,
                  });
                }}
                className="w-14 rounded-md border border-slate-200 px-2 py-1 text-center font-bold text-slate-900"
              />
            </label>
          );
        })}
      </div>
    </section>
  );
}
