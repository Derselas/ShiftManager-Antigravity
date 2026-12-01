# ShiftPulse

Aplicație web pentru planificarea turelor medicale (Next.js App Router + Tailwind CSS), unde **fiecare utilizator lucrează privat și local în propriul browser** (`localStorage`), fără conturi și fără interferențe între echipe.

## Link public (GitHub Pages)

După activarea **Settings → Pages → Source: GitHub Actions**, aplicația se publică automat la fiecare push pe `main` la adresa:

`https://derselas.github.io/ShiftManager-Antigravity/`

## Funcționalități

- Generare rapidă (zeci de milisecunde, încearcă mai multe ordini ale personalului) a turelor cu regula de repaus v1.1 (după noapte: ziua ieșirii și următoarea libere, inclusiv între luni/ani)
- Ajustarea automată a normei lunare și a nopților la zilele de concediu (`C`)
- Calcul exact pe minute al orelor de weekend și sărbători legale din România (inclusiv noaptea de 31 Decembrie → 1 Ianuarie)
- Acoperire zilnică (`☀ / ☾`) în subsolul tabelului, drag-and-drop, Undo/Redo, export Excel (CSV), PDF/Tipărire și backup/import complet JSON (v2 și v3)
- Versionare automată la fiecare commit Git (`.githooks/pre-commit`)

## Pornire locală

```bash
npm install
npm run dev       # http://localhost:3000
npm run build     # generează build-ul static în ./out
```

© 2026 Negrea Danut. Toate drepturile rezervate.
