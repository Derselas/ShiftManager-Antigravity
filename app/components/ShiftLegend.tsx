"use client";

import { useState, type ReactNode } from "react";
import { SHIFT_CYCLE_ORDER, SHIFTS_META, type ShiftMeta } from "@/lib/shifts-meta";

const TURE_12H = SHIFT_CYCLE_ORDER.map((c) => SHIFTS_META[c]).filter((m) => m.group === "12h");
const TURE_8H = SHIFT_CYCLE_ORDER.map((c) => SHIFTS_META[c]).filter((m) => m.group === "8h");
const ABSENTE = SHIFT_CYCLE_ORDER.map((c) => SHIFTS_META[c]).filter((m) => m.group === "off");

function Chip({ spec }: { spec: ShiftMeta }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`grid h-6 w-8 shrink-0 place-items-center rounded-md text-[10px] font-extrabold ${spec.badgeClass}`}
      >
        {spec.code}
      </span>
      <span className="leading-tight">
        <span className="font-bold text-slate-800">{spec.title}</span>
        <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-[9px] text-slate-500">
          {spec.hotkey.toUpperCase()}
        </span>
        <span className="block text-[10px] text-slate-500">{spec.detail}</span>
      </span>
    </div>
  );
}

function Mark({ swatch, title, detail }: { swatch: ReactNode; title: string; detail?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid h-6 w-8 shrink-0 place-items-center">{swatch}</span>
      <span className="leading-tight">
        <span className="font-bold text-slate-800">{title}</span>
        {detail && <span className="block text-[10px] text-slate-500">{detail}</span>}
      </span>
    </div>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
        {title}
      </h4>
      <div className="space-y-1.5">{children}</div>
      {note && <p className="mt-1.5 max-w-[230px] text-[10px] italic text-slate-400">{note}</p>}
    </section>
  );
}

/**
 * Legenda tipurilor de program: un rând subțire, cu un buton care o extinde pentru explicații
 * detaliate (ture, absențe, taste rapide și marcajele din tabel). Pornește restrânsă.
 */
export function ShiftLegend() {
  const [open, setOpen] = useState(false);

  return (
    <div className="no-print border-b border-slate-200 bg-white">
      <div className="flex items-center gap-2 px-4 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto whitespace-nowrap text-[10px] text-slate-500 [scrollbar-width:none]">
          <span className="font-extrabold uppercase tracking-wider text-slate-400">Legendă</span>
          {SHIFT_CYCLE_ORDER.map((code) => {
            const c = SHIFTS_META[code];
            return (
              <span key={c.code} title={`${c.code}: ${c.tooltip}`} className="inline-flex items-center gap-1">
                <span
                  className={`grid h-4 min-w-5 place-items-center rounded px-1 text-[9px] font-extrabold ${c.badgeClass}`}
                >
                  {c.code}
                </span>
                {c.shortTitle}
              </span>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:border-blue-400 hover:text-blue-700"
        >
          {open ? "Restrânge ▴" : "Explicații & Taste ▾"}
        </button>
      </div>

      {open && (
        <div className="border-t border-slate-100 px-4 py-3.5">
          <div className="grid grid-cols-1 gap-x-10 gap-y-4 text-[11px] text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
            <Group
              title="Ture de 12 ore"
              note="Culoarea Z și T1 este culoarea categoriei. Poți trage cu mouse-ul peste mai multe zile când pictezi."
            >
              {TURE_12H.map((c) => (
                <Chip key={c.code} spec={c} />
              ))}
            </Group>

            <Group
              title="Ture de 8 ore"
              note="Taste rapide pe celula focusată: Z, N, 1, 2, 3, C, L, R, Delete (șterge), P (blochează), săgeți (navigare)."
            >
              {TURE_8H.map((c) => (
                <Chip key={c.code} spec={c} />
              ))}
            </Group>

            <Group title="Zile libere și absențe">
              {ABSENTE.map((c) => (
                <Chip key={c.code} spec={c} />
              ))}
            </Group>

            <Group
              title="Marcaje în tabel"
              note="Click dreapta pe o tură o blochează (🔒) pentru regenerare. Alt+Click deschide asistentul de înlocuire."
            >
              <Mark
                swatch={<i className="block h-4 w-6 rounded-sm border border-amber-200 bg-amber-50" />}
                title="Weekend / sărbătoare"
              />
              <Mark
                swatch={<i className="block h-2 w-2 rounded-full bg-rose-500" />}
                title="Sărbătoare legală"
                detail="punct roșu lângă dată"
              />
              <Mark
                swatch={<span className="text-[11px]">🔒</span>}
                title="Tură blocată"
                detail="păstrată intactă la regenerare"
              />
              <Mark
                swatch={<i className="cell-unavail-pattern block h-4 w-6 rounded-sm border border-slate-200" />}
                title="Zi indisponibilă"
              />
              <Mark
                swatch={<i className="block h-4 w-6 rounded-sm border-b-2 border-emerald-400 bg-slate-50" />}
                title="Zi preferată"
              />
              <Mark
                swatch={<i className="block h-4 w-6 rounded-sm ring-2 ring-inset ring-rose-500" />}
                title="Problemă"
                detail="regulă încălcată; click pe avertisment"
              />
            </Group>
          </div>
        </div>
      )}
    </div>
  );
}
