# Designsystemet

Animal Go ska kännas som en illustrerad nordisk äventyrsbok som blivit levande: för barn 6–12 år, varm och påkostad, aldrig barnslig. Illustrationerna och djuren bär upplevelsen; gränssnittet är tyst runt dem.

Värdena finns på ett ställe, `src/app/styles/tokens.css`. Det som inte kan läsa CSS-variabler (kartlager, SVG i kartan) använder `src/config/palette.ts`. `src/tests/unit/design.test.ts` kontrollerar att de stämmer överens, att texten har minst 4,5:1 i kontrast och att alla variabler finns.

## Två material

| Material | Var | Botten | Text |
| --- | --- | --- | --- |
| **Natt** (världen) | startsidan, sidhuvuden, kartans kontroller, kameran, fisket, laddningsvyn | blåbärsnatt `#211B50` | månsken `#FFF3DC` |
| **Papper** (boken) | Mina djur, Mina reservat, inställningar, fältsidorna, alla dialoger | ljust papper `#FFF9F0` | blåbärsnatt |

Materialen sätter samma semantiska variabler (`--bg`, `--surface`, `--ink`, `--action`, `--good` …). En komponent använder bara dem och fungerar därför på båda. En ny komponent får inte ha egna färgvärden.

## Färger

| Namn | Värde | Roll |
| --- | --- | --- |
| Syren, med kant i mörk syren | `#C3A6F2`, `#7E5FC0` | den primära handlingen, en per vy; texten på den är blåbärsnatt |
| Sjöglas | `#85D5D5` (text på papper `#1C6A73`) | det som är valt på natt, goda besked, fiskeknappen, fotograferade djur på kartan |
| Persikohimmel | `#FFAB91` | ny art, personbästa, råd och varningar på natt |
| Skymningsblå | `#5065AC` | mätare, fokus och accent på papper |
| Midnattsblå | `#152D52` | avatarer, diamantrutan |

- **Sällsynthet** (brons, silver, guld, diamant) används bara för djurens klasser. Formen säger samma sak som färgen: en, två eller tre prickar, eller en slipad sten (`Medal` i `icons.tsx`).
- **Reservatens nivåer** går från sjöblått genom indigo till lila; nivå 7 är diamantblå (`LEVEL_COLOR`). Samma skala på kartan och i Mina reservat.
- **Rött och rosa** betyder fel, radering eller fara (`--bad`, fiskets spänningsmätare) och används aldrig för knappar, reservat eller spår.
- Naturligt grönt finns i kartans skog och i illustrationerna, aldrig i gränssnittet.

## Typografi

- **Fraunces** (mjuka hörn) i titeln och rubrikerna. De lutande formerna (WONK) bara i titeln, så att rubrikerna är lättlästa.
- **Nunito Sans** i allt annat. Minst 15 px, i nivåstegens siffror 14 px.
- Båda är självhostade delmängder (`public/fonts/README.md`) och finns utan nät efter första besöket. Inga versala rubriker.

## Form och djup

- Knappen är en yta med en 3 px underkant och sjunker när den trycks. Ingen suddig skugga, inget glas. `Utforska` har 6 px.
- Hörn: 8, 12 eller 20 px; helt runt bara för ikonknappar, chips och `Utforska`.
- Avdelningar på en sida skiljs åt med luft och en linje. En ruta finns bara när något går att trycka på eller ligger ovanpå kartan.
- En enda mjuk skugga (`--shadow`), för det som ligger ovanpå kartan.
- Tryckytor minst 48 × 48 px (testas i `e2e/a11y.e2e.mjs`).

## Ikoner

Alla ikoner finns i `src/app/_client/icons.tsx`: 24 × 24, 2 px rundade streck i textens färg. Inga emojier eller tecken som ikoner. **Aldrig fyruddiga stjärnor eller gnistor**, inte heller för diamanten. Boken och ön på startsidan är tecknade med lätt ojämna linjer.

## Rörelse

Tryck 120 ms, övergångar 220 ms, upptäckter 450 ms. Inget pulserar för att locka. Undantag: pilarna i kameran och runt veven rör sig tills man har hittat rätt, eftersom de ersätter text för barn som inte läser. Reducerad rörelse stänger av allt.

## Startsidan

Illustrationen (862 × 1824) förvrängs aldrig. `e2e/start.e2e.mjs` kontrollerar i åtta storlekar att varken titeln eller knapparna ligger över djurens ansikten.

- **Stående telefon:** full bredd. På låga skärmar skjuts bilden upp högst 40 px; räcker inte det får sidan rulla.
- **Stående surfplatta:** full bredd, uppskjuten så att örnen hamnar bredvid titeln.
- **Liggande och dator:** ett uppslag, med illustrationen till vänster och titeln och knapparna till höger. En egen liggande illustration läggs in som en `<source media>` i `Home.tsx` när den finns.

## Bilder och ikoner

`scripts/make-brand-assets.py` gör alla filer ur originalen i `docs/design/original/`. Filnamnen har ett versionsnummer (`hem-1`, `utter-1`): byts en bild, höj numret och uppdatera `HOME_ART`, manifestet, `layout.tsx` och `IDENTITY` i `public/sw.js`. Då hämtar installerade appar den nya filen utan att cachen med djurbilder och ljud behöver tömmas.
