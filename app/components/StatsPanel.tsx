"use client";

import { CATEGORY_THEMES } from "@/lib/category-theme";
import { rulesForStaff, staffLocation } from "@/lib/groups";
import { effectivePersonShiftHours } from "@/lib/norm";
import type { Preferences, StaffCategory, StaffMember, StaffStats } from "@/lib/types";

interface StatsPanelProps {
  visibleStaff: StaffMember[];
  staffCategoryMap: Map<string, StaffCategory>;
  prefs: Preferences;
  combinedStats: Record<string, StaffStats>;
  overtimeHistory: { earned: Record<string, number>; recovered: Record<string, number> };
  onClose: () => void;
}

export function StatsPanel({
  visibleStaff,
  staffCategoryMap,
  prefs,
  combinedStats,
  overtimeHistory,
  onClose,
}: StatsPanelProps) {
  const overtimeRows = visibleStaff
    .map((m) => {
      const s = combinedStats[m.id];
      const cat = staffCategoryMap.get(m.categoryId);
      const mRules = cat ? rulesForStaff(cat, prefs[m.id]) : undefined;
      const mHours = mRules ? effectivePersonShiftHours(mRules, prefs[m.id]) : 12;
      if (!s || mHours !== 8) return null;
      const prevEarned = overtimeHistory.earned[m.id] ?? 0;
      const prevRecovered = overtimeHistory.recovered[m.id] ?? 0;
      const balance = prevEarned - prevRecovered + s.overtime - s.recovered;
      if (balance === 0 && s.overtime === 0 && s.recovered === 0 && !mRules?.holidayZOvertime) {
        return null;
      }
      return { member: m, s, prevEarned, prevRecovered, balance };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <section className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Statistici lunare & Sold ore suplimentare</h3>
          <p className="text-xs text-slate-500">
            Ore lucrate, normă ajustată la concedii și ore de sărbătoare per persoană
          </p>
        </div>
        <button
          type="button"
          aria-label="Închide panoul Statistici"
          onClick={onClose}
          className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
        >
          ×
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleStaff.map((m) => {
          const s = combinedStats[m.id];
          const cat = staffCategoryMap.get(m.categoryId);
          const mRules = cat ? rulesForStaff(cat, prefs[m.id]) : undefined;
          const mHours = mRules ? effectivePersonShiftHours(mRules, prefs[m.id]) : 12;
          const mLocation = cat ? staffLocation(cat, prefs[m.id]) : undefined;
          const t = cat ? CATEGORY_THEMES[cat.color] : CATEGORY_THEMES.blue;
          if (!s) return null;
          return (
            <div key={m.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-slate-900">{m.name}</span>
                <span
                  className={`text-xs font-bold ${s.diff === 0 ? "text-emerald-600" : "text-rose-600"}`}
                >
                  {s.diff > 0 ? "+" : ""}
                  {s.diff}h
                </span>
              </div>
              {cat && (
                <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${t.badge}`}>
                  {cat.name}
                  {mLocation ? ` · ${mLocation.name}` : ""}
                </span>
              )}
              <div className="mt-1 text-base font-extrabold text-slate-800">
                {s.total}h <span className="text-xs font-normal text-slate-400">/ {s.targetHours}h</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {mHours === 8
                  ? `${s.t1} dim. (T1) · ${s.t2} d.m. (T2)${s.t3 > 0 ? ` · ${s.t3} T3` : ""}${
                      s.z > 0 ? ` · ${s.z} Z (12h)` : ""
                    }`
                  : `${s.z} zile (12h)`}{" "}
                · {s.targetNights > 0 || s.n > 0 ? `${s.n}/${s.targetNights} nopți · ` : ""}
                {s.c} concedii{s.l > 0 ? ` · ${s.l} libere` : ""}
                {s.r > 0 ? ` · ${s.r} R` : ""} · ★ {s.premium}h
              </div>
              {mHours === 8 &&
                (s.overtime > 0 || s.recovered > 0 || mRules?.holidayZOvertime) && (
                  <div className="mt-1 text-[11px] font-semibold text-teal-700">
                    {(() => {
                      const balance =
                        (overtimeHistory.earned[m.id] ?? 0) -
                        (overtimeHistory.recovered[m.id] ?? 0) +
                        s.overtime -
                        s.recovered;
                      return `Suplimentare: +${s.overtime}h · recup. ${s.recovered}h (${s.r} R) · sold ${balance}h`;
                    })()}
                  </div>
                )}
            </div>
          );
        })}
      </div>

      {overtimeRows.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-teal-200 bg-teal-50/40 p-3">
          <div className="mb-2 text-xs font-extrabold text-teal-900">
            Centralizator ore suplimentare vs. libere compensatorii (R) — ultimele 24 luni + luna curentă
          </div>
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-teal-200 text-teal-800">
                <th className="py-1 pr-3 font-bold">Persoană</th>
                <th className="px-2 py-1 text-right font-bold">Câștigate anterior</th>
                <th className="px-2 py-1 text-right font-bold">Luna curentă (+Z)</th>
                <th className="px-2 py-1 text-right font-bold">Recuperate (R)</th>
                <th className="pl-2 py-1 text-right font-bold">Sold de recuperat</th>
              </tr>
            </thead>
            <tbody>
              {overtimeRows.map(({ member, s, prevEarned, prevRecovered, balance }) => (
                <tr key={member.id} className="border-b border-teal-100/80 last:border-0">
                  <td className="py-1 pr-3 font-semibold text-slate-800">{member.name}</td>
                  <td className="px-2 py-1 text-right text-slate-600">
                    {prevEarned - prevRecovered}h
                  </td>
                  <td className="px-2 py-1 text-right font-semibold text-teal-700">+{s.overtime}h</td>
                  <td className="px-2 py-1 text-right text-slate-600">
                    -{s.recovered}h ({s.r} R)
                  </td>
                  <td
                    className={`pl-2 py-1 text-right font-extrabold ${
                      balance > 0 ? "text-amber-700" : balance < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {balance}h {balance >= 8 ? `(${Math.floor(balance / 8)} zile R)` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
