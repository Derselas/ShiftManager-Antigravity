"use client";

import { DAYS, MONTHS } from "@/lib/holidays";
import { SHIFTS_META } from "@/lib/shifts-meta";
import type { ReplacementCandidate } from "@/lib/replacement";
import type { Shift, StaffMember } from "@/lib/types";

interface ReplacementModalProps {
  year: number;
  month: number;
  dayIndex: number;
  member: StaffMember;
  shift: Shift;
  groupLabel: string;
  candidates: ReplacementCandidate[];
  onReplace: (replacementId: string, markOriginal?: "C" | "L" | "clear") => void;
  onClose: () => void;
}

export function ReplacementModal({
  year,
  month,
  dayIndex,
  member,
  shift,
  groupLabel,
  candidates,
  onReplace,
  onClose,
}: ReplacementModalProps) {
  const date = new Date(year, month, dayIndex + 1);
  const meta = SHIFTS_META[shift];
  const cleanCandidates = candidates.filter((c) => c.clean);
  const cautionCandidates = candidates.filter((c) => !c.clean);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replacement-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 id="replacement-modal-title" className="text-base font-bold text-slate-900">
              Cine poate înlocui pe {member.name}?
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {groupLabel} ·{" "}
              <strong className="text-slate-700">
                {dayIndex + 1} {MONTHS[month]} ({DAYS[date.getDay()]})
              </strong>{" "}
              · Tură{" "}
              <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}>
                {shift}
              </span>{" "}
              ({meta.interval})
            </p>
          </div>
          <button
            type="button"
            aria-label="Închide fereastra"
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200"
          >
            ×
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {candidates.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-600">
              Toți ceilalți colegi din <strong>{groupLabel}</strong> au deja o tură sau zi liberă
              marcată în data de {dayIndex + 1} {MONTHS[month]}.
            </div>
          ) : (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                    ✓ Recomandați — fără conflicte ({cleanCandidates.length})
                  </span>
                  <span className="text-[11px] text-slate-400">Ordonat după lipsă normă & echitate</span>
                </div>
                {cleanCandidates.length === 0 ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Niciun coleg disponibil fără conflicte de repaus. Poți alege unul din lista cu atenționări de mai jos.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {cleanCandidates.map((c) => (
                      <div
                        key={c.member.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900">{c.member.name}</span>
                            {c.prefersDay && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                Zi preferată
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600">
                            Normă: {c.diffBefore >= 0 ? `+${c.diffBefore}h` : `${c.diffBefore}h`} →{" "}
                            <strong className={c.diffAfter === 0 ? "text-emerald-700" : "text-slate-800"}>
                              {c.diffAfter >= 0 ? `+${c.diffAfter}h` : `${c.diffAfter}h`}
                            </strong>{" "}
                            · ★ {c.premiumHours}h sărb.
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onReplace(c.member.id, "clear")}
                            className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                          >
                            Înlocuiește
                          </button>
                          <button
                            type="button"
                            title={`Păstrează Concediu (C) pentru ${member.name}`}
                            onClick={() => onReplace(c.member.id, "C")}
                            className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50"
                          >
                            + Pune C
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {cautionCandidates.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-extrabold uppercase tracking-wider text-amber-700">
                    ⚠ Disponibili cu atenționări ({cautionCandidates.length})
                  </div>
                  <div className="space-y-1.5">
                    {cautionCandidates.map((c) => (
                      <div
                        key={c.member.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800">{c.member.name}</div>
                          <div className="text-[11px] text-rose-600">{c.issues.join(" · ")}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onReplace(c.member.id, "clear")}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          Forțează
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-[11px] text-slate-500">
          <span>Modificarea poate fi anulată oricând cu Undo (↶).</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Închide
          </button>
        </div>
      </div>
    </div>
  );
}
