# ShiftManager Web

Aplicație web full-stack pentru planificarea turelor medicale (Next.js App Router + Tailwind CSS + SQLite nativ prin `node:sqlite`).

## Funcționalități

- Generare automată a turelor cu regula de repaus v1.1 (după noapte: ziua ieșirii și următoarea libere, inclusiv la trecerea dintre luni/ani)
- Ajustarea automată a normei lunare și a nopților la zilele de concediu (`C`)
- Calcul exact pe minute al orelor de weekend și sărbători legale din România (inclusiv noaptea de 31 Decembrie → 1 Ianuarie)
- Acoperire zilnică (`☀ / ☾`) fixată în subsolul tabelului, drag-and-drop, Undo/Redo, export Excel (CSV), PDF/Tipărire și backup/import complet JSON (v2 și v3)
- Persistență ACID în SQLite (`data/shiftmanager.db`)
- Versionare automată la fiecare commit Git (`.githooks/pre-commit`)

## Pornire locală

```bash
npm install
npm run dev       # http://localhost:3000
npm run dev:lan   # accesibil și din rețeaua Wi-Fi / LAN
```

## Versionare automată

Hook-ul Git `.githooks/pre-commit` incrementează automat versiunea patch (`1.0.0` → `1.0.1`) în `package.json` și `lib/version.ts` la fiecare `git commit`. Pentru bump manual:

```bash
npm run version:bump   # +0.0.1
npm run version:minor  # +0.1.0
npm run version:major  # +1.0.0
```

© 2026 Negrea Danut. Toate drepturile rezervate.
