# Plan fas 3: en mer uppslukande upplevelse

Godkänd av Per 2026-12-11. Målet är en ren, intuitiv och uppslukande upplevelse: **högre kvalitet, inte fler funktioner**. Befintlig visuell identitet och alla fungerande spelmekanismer bevaras. Inga orelaterade refaktoreringar eller interna namnbyten.

Fas 1 byggs nu. Fas 2 är godkänd som inriktning men påbörjas först efter fälttest 3.

## Barn- och vuxenläge

Profilens typ (`Profile.kind`) styr. Spelmekanik, svårighet, djurvärld, gränssnitt och fotoanimation är **identiska**. Inga nya inställningar och inget svårighetsreglage (behovet prövas i fälttest 3).

| | Barn | Vuxen |
| --- | --- | --- |
| Introduktion (frivillig, kan spelas igen från Så spelar du) | Erbjuds | Erbjuds |
| Situationshjälp med röst | Ja, sparsamt | Nej |
| Artnamnet läses upp | Vid varje lyckat foto | Nej |
| Ljud efter avtryckaren (högst ett) | Artnamnet | Ljudsignatur vid ny art eller variant |
| Upplästa fakta i Mina djur (fas 2) | Knapp | Knapp |
| Förklaringar som text (2026-12-25) | Nej | Bara där spelet annars är svårt att förstå |

Rösten följer appens ljudreglage och telefonens tysta läge. Sedan 2026-12-25 visas det rösten säger inte som text (barnen läser oftast inte); det finns för skärmläsare. Vuxenläget, som saknar röstguidning, får i stället korta förklaringar som text där spelet annars är svårt att förstå. Se `docs/BESLUT.md`.

## Fas 1

Ordning: 1A → 1B → 1C → 1D → 1E → 1F. Varje del är en avgränsad ändring med tester, regressionskontroll (typkontroll, lint, enhetstester, bygge, e2e) och en rad i `docs/BESLUT.md`.

### 1A Lägen och röststruktur
- En modul samlar skillnaderna mellan lägena.
- Man måste välja barn eller vuxen när en spelare skapas (förut var barn förvalt).
- Röstfiler i `public/voice/<språk>/<replik>.mp3`. Bara svenska tas fram nu; strukturen klarar fler språk. Ett språk aktiveras först när alla dess filer finns, och ett test kontrollerar att varje replik har en fil och att inga filer är överblivna.

Klart när: bara röst och ljud efter avtryckaren skiljer lägena; en spelare kan inte skapas utan typ; en profil vars språk saknar röst spelar som i dag.

### 1B Tillgänglighet
Reducerad rörelse (telefonens inställning), tryckytor minst 44 punkter, text minst 14 px (utom kartans källhänvisning), kontrast enligt WCAG AA, korta meddelanden läses upp av skärmläsare. Samma färger, typsnitt och layout.

### 1C Levande djur
- Bilden följer djurets tillstånd: vilar → liggande, betar och strövar → stående i gångriktningen, går iväg → bort från spelaren.
- Vaksamt djur stannar och **vänder sig mot spelaren** (bilden framifrån; snett framifrån där den saknas). Bara visuellt: inga nya regler, inget frys-moment, spelaren behöver aldrig stå still.
- Posebyten tonas över (cirka 300 ms), högst ett byte per 1,5 s. Ingen skalningsbaserad andning.
- Djurläten i kameran anpassas efter art, situation och övrigt ljud, i stället för att spelas varje gång ett djur kommer i bild.
- Kartmarkeringen och dess återkoppling är oförändrade. Inga orosmätare, symboler eller paneler.
- Inga nya vaksamhetsbilder före fälttest 3.

### 1D Variantbilder
- En variant ritas med egna bilder i kameran, i fotot, på kartan och i Mina djur. Saknas en pose används variantens närmaste pose, aldrig den vanliga individens bild. Varianter utan bilder visas som i dag.
- Pilot: **svart ekorre**, alla sex poser, kvalitetssäkras innan övriga bilder tas fram (32 bilder totalt: svart ekorre 6, mörk räv 6, stor älgtjur 6, vit skogshare 6, stor rådjursbock 4, vit ren 4).

### 1E Fotoögonblicket
Samma korta animation i båda lägena (högst cirka 0,8 s): blixt, frysning, frågetecknet tonas över i artens namn ovanpå fotot (tunn ljusring vid ny art eller variant), därefter den befintliga resultatrutan. Högst ett ljud efter avtryckaren. Kort vibration vid ny art eller variant där telefonen stöder det. Med reducerad rörelse en enkel övertoning.

### 1F Röstguidning
Tre slags repliker:
1. **Introduktion** (4): erbjuds en gång, går att hoppa över, blockerar inget.
2. **Situationshjälp** (barn, 8 situationer, 14 filer): spår syns, djur på kartan, djuret blir vaksamt, djuret flyr, kameraknappen visas, djuret utanför bild, kameran stängdes, djuret kom inte med.
3. **Artnamn** (barn, 16): vid varje lyckat foto.

Regler för situationshjälpen (aldrig dominera, men inte tystna för alltid):
- De första 3 gångerna en situation uppstår (per profil) sägs repliken.
- Därefter högst en gång per promenad och situation, och bara när situationen har hänt minst två gånger under promenaden.
- Samma tips upprepas inte inom 3 minuter.
- Mellan två olika repliker: minst 20 s i allmänhet, men en ny relevant händelse i ett pågående djurmöte (vaksam, flykt, kameran, utanför bild, kom inte med) får komma efter 6 s.
- Inaktuella tips köas inte. Rösten pratar aldrig samtidigt med ljudet efter avtryckaren, och djurläten sänks medan den talar.

Röst: varm, lugn, naturlig och lätt äventyrlig, inte barnslig eller överdrivet entusiastisk. Tre röstprover tas fram för bedömning; inga slutliga filer skapas före godkänt prov och manus.

### Resurser fas 1
- Ljud (svenska): introduktion 4, situationshjälp 14, artnamn 16, ljudsignaturer 2 (ny art, variant). Cirka 0,5 MB.
- Bilder: 32 variantbilder, piloten först. Inga vaksamhetsbilder.

## Fälttest 3
Minst två barnfamiljer (barn 5–7 och 9–12 år) och några vuxna; två promenader per deltagare, varav en med två telefoner tillsammans; en vuxen observerar utan att hjälpa. Utvärdera: förstår barnen utan att läsa, hjälper eller tjatar rösten, behövs mer förlåtande smygande för barn, märks vaksamheten, ser posebytena naturliga ut, fotoögonblicket (tid och reaktion), ljud på eller av, delad värld, varianten. Beslut efter testet: svårighetsreglage, vaksamhetsbilder, röstfrekvens, ljudsignatur.

## Fas 2 (efter fälttest 3)
- **Mina djur:** dina foton först; hopfälld "Om arten" med två fakta, livsmiljö, aktiv tid, lyssna på lätet och läs upp fakta (båda lägena); spårbild; hittade utseenden; ledtråd för arter som inte är hittade, räknad ur artdatan. Ingen ny navigeringsnivå, inget samlarkortssystem.
- **Mina reservat:** namn på reservaten; arter som flyttat in (per art, inte per individ). Ingen namngivning av djur.
- **Årstider:** två zoner efter latitud; börja med vit vinterpäls hos skogshare och rådjur med kid, utöka med fler ungar om resultatet motiverar det; igelkott och brunbjörn 20 % av normalt på vintern (november–mars) om balanssimuleringen ger rimliga resultat. Ingen art blir omöjlig att hitta.
- Resurser: 32 upplästa fakta, 16 spårbilder (stilrena, enhetliga, biologiskt korrekta, i naturguidestil), bilder av rådjur med kid och övriga ungar efter behov.

## Strukna eller senarelagda
Strukna: dagliga uppdrag, poäng, topplistor, märken och spelserier, maskotar och namngivna berättare, syntetiska fotsteg och hjärtslag, namngivning av djur, konstant bakgrundsmusik, separat familjeläge. Senarelagda: delningsbara vykort, avancerade orosindikatorer, större talbibliotek.
