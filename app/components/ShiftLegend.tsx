import type { ReactNode } from "react";

interface ChipSpec {
  code: string;
  className: string;
  title: string;
  detail: string;
}

// Aceleași stiluri ca în celulele din tabel.
const CHIP_Z = "border border-blue-300 bg-blue-100/80 text-blue-800";

const TURE_12H: ChipSpec[] = [
  { code: "Z", className: CHIP_Z, title: "Zi", detail: "07–19 · 12h" },
  {
    code: "N",
    className: "border border-violet-200 bg-violet-50 text-violet-700",
    title: "Noapte",
    detail: "19–07 · 12h",
  },
];

const TURE_8H: ChipSpec[] = [
  { code: "T1", className: CHIP_Z, title: "Dimineață", detail: "07–15 · 8h" },
  {
    code: "T2",
    className: "border border-amber-300 bg-amber-100/90 text-amber-900",
    title: "După-masă",
    detail: "14–22 · 8h",
  },
  {
    code: "T3",
    className: "border border-indigo-300 bg-indigo-100 text-indigo-800",
    title: "Noapte",
    detail: "22–07 · 8h",
  },
];

const ABSENTE: ChipSpec[] = [
  {
    code: "C",
    className: "border border-emerald-200 bg-emerald-50 text-emerald-700",
    title: "Concediu",
    detail: "scade norma",
  },
  {
    code: "L",
    className: "border border-slate-300 bg-slate-100 text-slate-600",
    title: "Liber",
    detail: "ocolit la generare",
  },
  {
    code: "R",
    className: "border border-teal-300 bg-teal-50 text-teal-700",
    title: "Liber compensator",
    detail: "recuperează 8h suplimentare",
  },
];

function Chip({ spec }: { spec: ChipSpec }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`grid h-6 w-8 shrink-0 place-items-center rounded-md text-[10px] font-extrabold ${spec.className}`}
      >
        {spec.code}
      </span>
      <span className="leading-tight">
        <span className="font-bold text-slate-800">{spec.title}</span>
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
      {note && <p className="mt-1.5 max-w-[220px] text-[10px] italic text-slate-400">{note}</p>}
    </section>
  );
}

/** Legenda tipurilor de program și a marcajelor din tabel (fără categorii: ele sunt în filele de sus). */
export function ShiftLegend() {
  return (
    <div className="no-print border-b border-slate-200 bg-white px-4 py-3.5">
      <div className="grid grid-cols-1 gap-x-10 gap-y-4 text-[11px] text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
        <Group
          title="Ture de 12 ore"
          note="Culoarea Z și T1 este culoarea categoriei (filele de sus)."
        >
          {TURE_12H.map((c) => (
            <Chip key={c.code} spec={c} />
          ))}
        </Group>

        <Group title="Ture de 8 ore">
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
          note="Un Z lucrat în weekend sau sărbătoare de o persoană pe format 8h este oră suplimentară (+12h, sub Total)."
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
            detail="regulă încălcată; vezi atenționările"
          />
        </Group>
      </div>
    </div>
  );
}
