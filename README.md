# Animal Go – Wildlife Adventure

GPS-baserat mobilspel (PWA) där spelaren utforskar verkliga omgivningar, upptäcker och fotograferar virtuella vilda djur i en AR-liknande kameravy och skapar egna naturreservat genom att gå slutna slingor.

*Animal Go hette tidigare SPÅR och utvecklades först under arbetsnamnet Tiptoe.* Sedan 2026-12-11 heter även koden, lagringen och paketet `animal-go` (se [Namn och identifierare](#namn-och-identifierare)).

Produktion: <https://animalgo-se.vercel.app> (Vercel-projektet `animalgo-se`, deployas från `main`). Repo: `teknikpraktik/animalgo-se`.

- Produktspecifikation: [`docs/SPEC.md`](docs/SPEC.md)
- Arbetsinstruktion för fas 1: [`docs/PROMPT-FAS1.md`](docs/PROMPT-FAS1.md)
- Beslut efter fas 1: [`docs/BESLUT.md`](docs/BESLUT.md)
- Status: [`docs/STATUS-FAS1.md`](docs/STATUS-FAS1.md), [`docs/STATUS-FAS2.md`](docs/STATUS-FAS2.md)

Utvecklingen sker via PR mot `main`. Ingen kod ligger på `main` förrän första PR:en är granskad och mergad.

## Utveckling

Node 22.

```bash
npm ci
npm run dev            # utvecklingsserver
npm run typecheck      # tsc
npm run lint           # tsc --noUnusedLocals --noUnusedParameters
npm test               # Vitest
npm run build          # statisk export till out/
npm run e2e            # Playwright mot out/ med mockad GPS och fixtur-tiles (kräver build)
```

Felsökningsläge: `localStorage["animal-go.debug"] = "on"` (ger `window.__animalGo`).

Kod som kopierats från Outbreak (`teknikpraktik/solosurvival@033a121`) har en rad `// Origin: …` överst. Outbreak ändras aldrig.

## Namn och identifierare

Produktens namn och texter finns i `src/config/brand.ts` (Animal Go; logotypen visas i versaler). Interna identifierare heter `animal-go`:

| Identifierare | Var | Anmärkning |
| --- | --- | --- |
| IndexedDB-databasen `animal-go` | `src/storage/idb.ts` | Profiler, promenader, GPS-spår, reservat, observationer, foton |
| localStorage `animal-go.lang`, `animal-go.sound`, `animal-go.debug`, `animal-go.hint.*` | `src/app/_client/` | Inställningar och visade tips |
| Exportformatet `animal-go-profile` | `src/storage/transfer.ts` | Står i exportfilens manifest och kontrolleras vid import |
| Världsnyckeln `animal-go-world-v1` | `src/engine/config.ts` | Fröet för den delade världen. Ändras den byts alla djur ut |
| Cachenamn `animal-go-static-*`, `animal-go-pages-*` | `public/sw.js` | Bara filcacher |
| `window.__animalGo` | felsökning och e2e | Internt |
| Paketnamnet `animal-go`, CI-jobbet | `package.json`, `.github/workflows/ci.yml` | |
| Repo `teknikpraktik/animalgo-se`, Vercel-projektet `animalgo-se` | GitHub, Vercel | Gamla repoadresser (`tiptoe`, `animalgo`, `animal-go`) skickas vidare av GitHub. `animal-go.vercel.app` var upptagen |

De fyra första bär spelarnas data eller den delade världen. När det finns spelare byts de bara med en testad migrering. `src/tests/unit/brand.test.ts` kontrollerar att det gamla arbetsnamnet inte finns kvar i koden.
