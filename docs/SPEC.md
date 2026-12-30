# Animal Go – Produktspecifikation

Version 2, 2026-12-25 · @Per

Specen beskriver spelet som det är byggt. Version 1.0 (2026-11-20) finns i git-historiken. Ändringar sedan dess, med skäl, står i `docs/BESLUT.md`; när specen och koden skiljer sig gäller koden och beslutsloggen, och specen rättas.

## Sammanfattning

Animal Go är en GPS-baserad PWA där spelaren går ute, hittar virtuella vilda djur och fotograferar dem, och bygger reservat genom att gå slutna slingor. Stora reservat i rätt miljö lockar sällsyntare djur. Spelet handlar om att utforska, hitta och samla, för barn 8–12 år och för vuxna.

Repo `teknikpraktik/animalgo-se`, Vercel-projektet `animalgo-se`, produktion driftsätts automatiskt från `main`. Outbreak (`teknikpraktik/solosurvival`) ändras aldrig.

### Låsta beslut

| Område | Beslut |
| --- | --- |
| Namn | Animal Go. Databasen heter `animal-go`, lagringsnycklarna `animal-go.*`, exportformatet `animal-go-profile` |
| Marknad | Sverige först, möjligen kommersiellt. Svenska som standard, engelska komplett, även rösten |
| Användare | Barn med egen telefon och familjer med delad telefon. Barn- och vuxenläge per spelare |
| Progression | Inga poäng, titlar, valutor eller uppdrag. Man samlar arter, individer och foton |
| Reservat och djur | Reservatets storlek styr sällsynthet (nivåer), inte antal möten. Effekten gäller i reservatet och 100 m runt det |
| Miljö | Miljön (skog, park, våtmark, vatten, bebyggelse, fjäll) styr vilka arter som kan dyka upp. Möten finns överallt |
| Vatten | Inga djur på vatten. Vattenarter i en zon på land nära vatten. Utter och bäver kan dyka undan |
| Delad värld | Djurindivider seedas deterministiskt per plats och tid, så att två telefoner ser samma djur utan server. Fotostatus sparas per profil |
| Kamera | 2D-utklipp ovanpå kamerabilden, förankrade i världen med gyro och kompass |
| Djurbilder | AI-genererade fotorealistiska utklipp från Per, sex poser per art, i ett manifest |
| Föräldralås | Inget lås och inget hemområde |

## Produktvision

Animal Go ska kännas som ett äventyr med upptäckarlust, inte som en pedagogisk naturapp. Kärnverbet är *hitta och fota*.

- **Målgrupp:** barn från cirka 8 år, familjer och vuxna som gillar GPS-spel och samlande.
- **Ton:** filmisk, lite mystisk, äventyrlig. Fotorealistiska djur. Inte gulligt, ingen skolbokston, inga miljöpolitiska budskap.
- **Ingen våld och ingen jakt.** Kameran är det enda verktyget.
- **Arten är en hemlighet tills fotot.** På kartan är varje djur en ring med frågetecken i klassens metallfärg; namnet syns först i fotoögonblicket.

Spelaren ska tänka: Vad är det där borta? Vad finns i skogen här? Hur stort måste mitt reservat bli för att lodjuret ska komma?

## Kärnloop och spelmekanik

En promenad börjar med **Utforska** och slutar med **Avsluta** i menyn. En promenad är igång eller avslutad (ingen paus); öppnas appen med en promenad igång visas kartan direkt. GPS kräver att appen är öppen och skärmen tänd (wake lock).

1. **Gå.** Sträckan och tiden driver djurgenereringen. Miljön runt spelaren avgör vilka arter som kan dyka upp.
2. **Hör och upptäck.** Djurläten med ungefärlig riktning kommer före synen. Spår på kartan leder till ett djur; formen visar djurgruppen (fågel, klövar, hund, katt, hoppare, fem tår), storleken följer djuret och färgen klassen. Det hemliga djuret har en neutral tass.
3. **Gå fram.** Alla djur går att nå i vanlig gångtakt. Springer man blir djuren rädda och springer en bit bort. Kommer man mycket nära går djuret lugnt undan. Tempot mäts med telefonens rörelsesensor (steg), med GPS-farten som reserv.
4. **Fotografera.** Inom fotoavståndet (30 m) visas kameraknappen. Man behöver inte stå still. Den öppna kameran är förlåtande och stängs först när djuret är längre bort än 35 m, eller om det flyr eller går iväg.
5. **Fotoögonblicket.** Fotot fryses med en blixt och frågetecknet tonas över i artens namn. Ett foto där djuret kommer med i bild räknas som fotat; individen är då fångad och går iväg.
6. **Bygg reservat.** Slutna slingor blir reservat. Ett nytt reservat får direkt en inflyttad individ.
7. **Kom tillbaka.** Större reservat i rätt miljö ger sällsyntare arter. Dygnets tid ändrar vilka arter som är aktiva. Ett reservat på 500 ha väcker det hemliga djuret.

### Startparametrar

Alla värden ligger i `src/engine/config.ts`, `src/engine/levels.ts` och `src/engine/species.ts`.

| Parameter | Värde |
| --- | --- |
| Möten | ett per 130 m i natur, 170 m i blandad miljö, 240 m i bebyggelse, och ett per 150 s med bra position. Högst 6 aktiva djur |
| Avstånd när ett djur dyker upp | 60–220 m från spelaren; syns på kartan inom 400 m |
| Upptäckt | artens radie × klassens lätthet (`EASE`), oro efter tempo (stilla < gång < spring) |
| Fotoavstånd | 30 m för alla arter, kameran stängs efter 35 m. Den ullhåriga noshörningen: 100 m, stängs efter 120 m |
| Bekvämlighetszon | djuret går lugnt undan inom halva upptäcktsradien, minst 12 och högst 20 m |
| GPS-krav vid foto | avtryckaren låses bara av för svag GPS |

### Klasser och metallfärger

Varje art har en klass med en metallfärg (`src/config/medals.ts`), så att man ser vad som är värt mest:

| Metall | Klass | Arter |
| --- | --- | --- |
| Brons | vanlig | ekorre, skogshare, rådjur, rödräv, igelkott, grävling, vildsvin, bäver, tjäder, utter, katt; abborre, gädda, mört, braxen, gös |
| Silver | ovanlig och sällsynt | älg, kronhjort, ren, havsörn; öring, lax |
| Guld | mycket sällsynt | lodjur, varg, brunbjörn; regnbågsöring |
| Diamant | hemligt | ullhårig noshörning |

## Reservat

Ett reservat är den yta en sluten slinga innesluter, sammanslagen med spelarens befintliga reservat. Varje reservat räknas för sig.

### Geometri: "buffra och fyll"

1. Filtrera GPS-spåret och förenkla det.
2. Projicera till lokala metriska koordinater.
3. Buffra spåret med 18 m (slutningstolerans 36 m) och slå ihop med spelarens befintliga reservat (Clipper2 via `clipper2-ts`).
4. Varje inre hål i resultatet är innesluten yta och läggs till reservaten, tillsammans med korridoren runt hålet. Små öglor som fylls av korridoren blir också reservat. Små fickor mellan den gångna linjen och ett befintligt reservat räknas efter själva linjen, från 100 m². Hål i ett reservat på högst 1 ha fylls av sig själva under nästa promenad. Tillskott under 0,1 ha sker i tysthet: inget ljud och inget nytt djur.
5. Reservat som växer ihop blir ett. Areal räknas på den sammanslagna ytan, så inget dubbelräknas.

### Validering

| Regel | Värde |
| --- | --- |
| GPS-noggrannhet för spårpunkter | bättre än 30 m |
| Maxfart | cirka 12 km/h med tolerans för korta avvikelser |
| Minsta nya yta | 0,1 ha (ficka mot ett befintligt reservat: 100 m²) |
| Glapp som överbryggas | under 50 m och tidsmässigt rimligt; annars bryts spåret |
| Max ny yta per promenad | tak 50 ha, skydd mot GPS-fel |

### Reservatsnivåer

Nivån bestäms av reservatets areal och gäller inne i reservatet och 100 m runt det. Den påverkar sällsynthet, inte antal möten.

| Nivå | Areal | Effekt |
| --- | --- | --- |
| 0 | under 2 ha | ingen skillnad |
| 1 | 2 ha | ovanliga arter oftare |
| 2 | 8 ha | sällsynta arter oftare; ett silverdjur flyttar in |
| 3 | 25 ha | sällsynta arter ännu oftare; ett silverdjur flyttar in |
| 4 | 50 ha | silverdjur (ovanliga och sällsynta) ännu oftare; ett silverdjur flyttar in |
| 5 | 100 ha | lodjur och regnbågsöring kan komma; ett lodjur flyttar in |
| 6 | 250 ha | varg och brunbjörn kan komma; ett av dem flyttar in |
| 7 | 500 ha | "något okänt kan vakna": den ullhåriga noshörningen flyttar in |

Mina reservat visar varje reservat, dess nivå och vad som krävs för nästa. Ytan och nivån syns i chipet överst på kartan, och nivåbytet kommer som en notis.

Mina reservat visar också djuren som har flyttat in i reservatet. Spelaren kan ge varje djur ett eget namn (högst 20 tecken), byta det eller ta bort det. Namnet visas i Mina reservat, på djurets kort på kartan och efter ett foto. Så länge arten inte är fotograferad visas djuret med frågetecken och storlek, och det hemliga djuret som "Okänt jättedjur" och texten Inte fotat än. Namn ges först när arten är fotograferad; namn från tiden före den regeln visas ändå. Meddelandet vid inflyttningen nämner inte heller en ofotad art, bara storleken. Namnet är per profil, följer med i säkerhetskopian och påverkar inga regler.

### Direkt återkoppling

När en slinga stängs växer ytan fram med hektartal, och en individ flyttar in i det nya området. Reservaten innebär inte verkligt naturskydd eller äganderätt. Alla marktyper får ingå.

## Djur och spelvärld

Spelet har 16 svenska arter och ett hemligt djur. Miljön styr vilka arter som kan dyka upp, reservatsnivån hur sällsynta och dygnets tid (solens höjd) vilka som är aktiva.

### Arter

| Art | Klass | Miljö | Aktiv | Krav |
| --- | --- | --- | --- | --- |
| Ekorre | vanlig | skog, park, bebyggelse | dag | – |
| Skogshare | vanlig | gräs, åker, skogsbryn | gryning, skymning | – |
| Rådjur | vanlig | åker, gräs, skogsbryn | gryning, skymning | – |
| Rödräv | vanlig | alla, även bebyggelse | dygnet runt | – |
| Igelkott | vanlig | park, villaområde | skymning, natt | – |
| Grävling | vanlig | skog, skogsbryn | skymning, natt | – |
| Bäver | vanlig | nära vatten | skymning | vattenzon (även bäckar) |
| Vildsvin | vanlig | skog, åker | skymning, natt | – |
| Tjäder | vanlig | skog | gryning, dag | – |
| Utter | vanlig | nära vatten | skymning | vattenzon (även bäckar) |
| Katt | vanlig | bebyggelse, park, gårdar (åker, äng) | gryning, skymning, natt | – (mindre skygg, vilar ofta, tittar mot spelaren när den blir uppmärksam) |
| Älg | ovanlig | skog, våtmark | gryning, skymning | – |
| Kronhjort | ovanlig | skog, skogsbryn, åker | gryning, skymning | – |
| Ren | ovanlig | fjäll, gräs, våtmark | gryning, skymning | höglänt terräng: fjällen, eller minst 20 m högre än omgivningen (toppen av en backe) |
| Havsörn | sällsynt | nära stora vatten | dag | kust eller sjö på minst 50 ha |
| Lodjur | mycket sällsynt | skog | skymning | reservatsnivå 5 (100 ha) |
| Varg | mycket sällsynt | skog | skymning | reservatsnivå 6 (250 ha) |
| Brunbjörn | mycket sällsynt | skog | dag, skymning | reservatsnivå 6 (250 ha) |
| Ullhårig noshörning | hemlig | natur i reservatet | dygnet runt | ett reservat på nivå 7 (500 ha) |

Höglänt terräng räknas ur samma höjddata som kartans terrängskuggning (Terrain Tiles, EU-DEM, zoom 12): platsens höjd jämförs med medelhöjden på en ring 400 m runt den. Toppen av Bryngfjordsbacken i Karlstad (34 m fallhöjd) räcker. Utan höjddata gäller bara fjällregionen.

Sex arter har sällsynta varianter (svart ekorre, vit skogshare, stor rådjursbock, mörk räv, stor älgtjur, vit ren), som markeras i Mina djur.

### Det hemliga djuret

Det hemliga diamantdjuret är sedan 2026-12-27 en ullhårig noshörning (förut en mammut; internt heter arten fortfarande `mammoth`, så att sparade spel fungerar). Den lottas aldrig som andra djur. Den flyttar in när ett enskilt reservat når 500 ha och får ett hem i naturen, minst 100 m från byggnader och högst 80 m från en stig. Den finns alltid när spelaren är i reservatet eller inom 100 m från kanten, hörs på 400 m, blir aldrig rädd och stannar kvar efter ett foto. Den räknas inte i arträknaren (som stannar på 16) utan visas som "+1". Namn, bild och silhuett avslöjas aldrig före första fotot, inte heller i skärmläsartext eller data-attribut.

### Miljö

Miljön slås upp i samma vektortiles som kartan (OpenFreeMap, OpenMapTiles-schema): `landcover`, `park`, `landuse`, `water`, `waterway` och höjddata. Varje art har en vikttabell per miljö. Vanliga arter finns överallt där miljön tillåter, även i stan. Observationer av sällsynta arter kan pekas ut längs promenaden.

### Vatten

- Inget djur står, vandrar eller flyr närmare än 12 m till vatten eller ett vattendrag (öppet vatten eller is).
- Vattenarter (bäver, utter, havsörn) placeras i en zon på land nära vatten.
- Utter och bäver flyr mot vatten och försvinner med ett plask vid zonens inre gräns ("dyker undan").
- Havsörn och tjäder flyr genom att lyfta. Lyftet är en animation, ingen rörelse över vatten.
- Ett vattens yta är hela vattnets yta: delar som kartan delar vid rutgränser (samma OSM-id) summeras, och vatten av samma klass inom 30 m från varandra räknas som ett (en älv delad vid broar, en sjö delad av en vägbank). Sjö och älv slås inte ihop.

### Fiske

Fisk räknas som de andra djuren i samlingen: 26 arter, 18 på land och 8 fiskar (Per 2026-12-26; regnbågsöringen, katten och kronhjorten räknas sedan 2026-12-27). Fångst och släpp: fångstbilden sparas och fisken släpps tillbaka. Varje fångst är en ny individ. Fiskarna lottas aldrig på land.

- Man fiskar vid strandkanten, högst 10 m från ett vatten som är stort nog (fälttestet 2026-12-26; förut 12–80 m). En position i vattnet högst 10 m från stranden räknas som stranden (GPS-fel), och kastet går då ut från stranden. Längre ut i vattnet (is, båt) går det inte.
- Nivå efter vattnets yta: minst 1 ha, 5 ha eller 10 ha. Havet räknas bara längs Östersjökusten (öster om longitud 13), som nivå 3. Bäckar, diken och bassänger räknas inte.

| Fisk | Klass | Nappar i |
| --- | --- | --- |
| Abborre, gädda, mört | vanlig | allt fiskevatten (1 ha) |
| Braxen | vanlig | från 5 ha |
| Gös | vanlig | från 10 ha och Östersjökusten |
| Öring | ovanlig | älvar, sjöar från 5 ha, Östersjökusten |
| Lax | sällsynt (silver sedan 2026-12-27) | älvar, sjöar från 10 ha, Östersjökusten |
| Regnbågsöring | mycket sällsynt (guld sedan 2026-12-27) | älvar, sjöar från 5 ha, Östersjökusten; bara i reservat på nivå 5 (100 ha), som lodjuret |

Fisken lottas vid kastet efter vatten och reservatsnivå (`engine/fishing.ts`), och arten avgör hur hårt den drar. Den syns först när den är i land.

**Regnbågsöringen.** Den var en hemlig diamantfångst 2026-12-26 och är sedan 2026-12-27 en vanlig guldfisk (Per: "flytta regnbågsöringen från hemlig fångst till ett gulddjur. flytta ner laxen till ett silverdjur"). Den lottas som de andra fiskarna, med samma vikt som laxen, och syns i Mina djur som en vanlig art.

- Fiskeknappen syns vid en fiskeplats när ingen kameraknapp syns. Fiskevyn har kamerabilden i bakgrunden (vatten om kameran saknas). Man trycker på vattnet för att kasta: högre upp på skärmen når längre ut. Med kompass går kastet bara åt vattnet (högst 60° vid sidan), annars visas en pil. Testsidan finns under Diagnostik → Testa fiskevyn.
- Flötet ligger och guppar. Nappar det dras flötet ner och telefonen vibrerar; ett tryck hugger. Huggfönstret är 1,2 s (barnläget 2,2 s). I vuxenläget kan flötet rycka till före nappet, och ett hugg då skrämmer fisken.
- Man vevar in med veven (medurs). Handtaget ligger under fingret, och en pil runt veven visar riktningen. Fisken rusar ibland och tar lina; vevar man samtidigt stiger spänningen över gränsen och linan går av (barnläget: mätaren är förlåtande, men linan kan gå av även där). Vevar man inte alls tar fisken till slut all lina. En fisk som får kämpa tröttnar: under 65 % uthållighet drar den allt svagare, så att även den största går att få in med lugn vevning (2026-12-29). Utan napp: efter en stund, eller när man vevat in, är kastet tomt.
- I land (AR-fångsten 2026-12-27, i stället för resultatrutan): håven glider upp nerifrån över kamerabilden, fisken ligger levande i vattnet i håven och rör sig lugnt, med ringar och ljusreflexer som egna lager. Kameran syns genom maskorna. Överst står diskret art, vikt och personbästa. Fiskens storlek i håven följer vikten (kubikroten, inom arten). Ingen krok, inget blod, aldrig på land. I barnläget läses artnamnet upp; knapparna är symboler. Fiskarna har inget läte; Om arten visar vattnet de nappar i.
- Fotoknappen tar en bild med samma komposition som skärmen: kamera, håv, fisk och vatten, utan knappar och text. Knappen "Släpp tillbaka" sänker håven, fisken simmar ut och bleknar och ringarna blir kvar; sedan kastar man igen. Fångsten sparas exakt en gång: vid fotot, annars vid släppet (med en bild tagen automatiskt just då). Stängs vyn med fisken i håven släpps den och sparas på samma sätt. Ljud: plask i håven, skvalp då och då, slutarljud och klang vid fotot, ett simljud och en klang vid släppet. Reducerad rörelse: håven syns direkt och släppet tonar bara ut. Utan kamera visas vattenytan bakom håven.
- Sent i kampen (de sista 7 m lina) syns fisken mörk under ytan vid flötet, med huvudet mot linan och stjärtslag (fortare under en rusning), och stjärten ger små ringar. Storleken går att ana, men vikten syns inte.
- Fiskarnas bilder för fisket (/fishing/fish/<art>.webp) är utklippta ur två ark med transparent bakgrund; fältboken behåller sina sidobilder. Håven är en gemensam bild (/fishing/net.webp). Testsidan /field/fishing har en väljare för alla åtta fiskar.
- Uppgraderingen (2026-12-27): spö, lina och flöte ritas ovanpå kamerabilden (canvas) och rör sig naturligt: spöet böjs med spänningen och fjädrar, linan hänger när den är slak, flötet guppar, smånappar darrar eller dyker, och ett riktigt napp drar ner det. Under drillningen rusar fisken, drar åt sidan, vilar eller simmar mot en, och tröttnar; abborren rycker kort, gäddan rusar länge, öring och lax hoppar. Svall, stänk och (nära land) fiskens skugga visar var den är.
- Ett kort tryck kastar som förut; ett långtryck (upp till 1 s) laddar kastet längre ut, och man ser var det landar. Rullen och veven är bilder (nere till höger, minst lika stora som förut); rullen syns svagare medan man väntar och går att veva med. Tar man veven vid nappet räknas det som ett hugg.
- Spänningsmätaren är en smal stapel till vänster med en vit markör och riskgränsen. Vuxenläget visar korta råd ("Veva lugnare", "Ta in slack"); barnläget ingen text. Resultatet visar orsaken också som bild.
- Ljudeffekter (inspelade med ElevenLabs, utom slirbromsens knarr som görs med `scripts/fishing-sfx/creak.py`): kast, landning, smånapp, napp, vevklick i takt med veven, ett lågt knarr från slirbromsen bara när fisken faktiskt drar ut lina, plask och linbrott. Ljud av gäller; slingorna stoppas när vyn stängs eller döljs.
- Valfri sensorstyrning (knapp uppe till höger): flötet ligger kvar på vattnet när man vrider telefonen, med pil vid kanten och "centrera". Sensorerna frågas först när man slår på den; nekas de fungerar fisket som vanligt.
- Fiskvikt och personbästa (2026-12-27): varje fisk har en egen vikt i hela gram, lottad med arten vid kastet ur en högerskev fördelning per art (`FISH_WEIGHT` i engine/fishWeight.ts: intervall med andelar, jämnt inom intervallet, så att ingenting samlas vid maxvikten). Vikten är oberoende av tidigare fångster och ändras inte under kampen; den visas först i land: under 1 kg i gram ("850 g"), annars kilo med två decimaler ("2,35 kg"). Den är fiskens fysiska vikt och har inget med hur ofta arten nappar att göra (`FISH_BITE.weight`).
- Kampen känns av storleken: storleksfaktorn 0,85 (mycket liten) – 1,00 (normal) – 1,10 (stor) – 1,20 (mycket stor) – 1,30 (extremt stor), ur fiskens percentil inom arten och linjär mellan stödpunkterna. En stor fisk rusar längre, tar lina fortare och orkar längre (`FISH_GAME.sizeEffect`); spänningen per rusning är densamma, så att en skicklig spelare kan landa även den största. Ingen vikt eller storlek visas under kampen.
- Personbästa per art och profil räknas ur de sparade fångsterna (observationens `weightG`): antal, största vikt, datum och plats. Lika vikt slår inte rekordet. Fångster från före vikterna räknas i antalet men får aldrig en påhittad vikt. Fångstrutan visar vikten och "Personbästa: X", vid ett nytt rekord "Nytt personbästa!" med tidigare rekord och förbättringen (persikofärgad kant och en andra klang; ingen rörelse med reducerad rörelse), och vid artens första vägda fångst "Första fångsten av arten!". Mina djur visar för fiskarna Fångade, Personbästa, Rekorddatum och Rekordplats (koordinater), med "–" där uppgiften saknas. Inga topplistor, ingen längd.

### Deterministisk värld

Basvärlden är gemensam för alla telefoner utan server.

- Världen delas i rutor (250 × 250 m) och tidsfönster (2 h). Seed = hash(ruta, tidsfönster, världsnyckel). Samma ruta och fönster ger samma individer och startpositioner på alla enheter.
- Fotostatus sparas per profil. Möten är per profil, individerna delade.
- Individer som flyttar in i ett reservat är per profil, eftersom reservaten är per profil.
- Rörelser simuleras lat vid observation (inga bakgrundsberäkningar).

### Generering

- Budget per gången sträcka och per tid med bra position. Snabbare än 3,5 m/s (cykel, bil) ger ingen budget.
- Tak per ruta och tidsfönster, gallring av klumpar (minst 40 m mellan djur).
- Spawn bara på platser som klarar säkerhetskontrollen och inom 60 m från en gångbar linje.

### Beteende

Varje art har gångfart, flyktfart, upptäcktsradie och flyktbenägenhet. Tillstånd: vila → beta → vandra → vaksam → flyr, och efter ett foto går djuret iväg.

- Djuren rör sig nästan hela tiden, i en fart som passar arten, aldrig in i byggnader, vatten, större vägar eller järnväg.
- Ett vaksamt djur vänder sig mot spelaren (bara visuellt).
- Flykt bort från spelaren, viktad mot skog, 40–80 m. De första gångerna stannar djuret där, vaksamt, och flyktvägen syns som spår. När det inte har några flykter kvar springer det vidare bort på kartan och tonas bort.
- Efter ett foto går djuret lugnt 35–60 m bort och tonas bort.
- Upptäckt använder filtrerad position och tempo, inte rå GPS.

## Kamera och fotografering

Fotorealistiska 2D-utklipp ovanpå den riktiga kamerabilden, förankrade i världen med gyro och kompass, med teleobjektivlook.

### Flöde

1. Inom fotoavståndet visas den runda kameraknappen med en kamerasymbol. Man behöver inte stå still.
2. Kameravyn öppnas som ett överlägg på samma route, aldrig via navigering (iOS återkallar kameran vid routebyte i fristående PWA).
3. Djurets riktning i kameran är dess faktiska bäring från spelaren; det står kvar på sin plats när kameran vrids. När djuret är utanför bild visar en pil vid bildkanten åt vilket håll telefonen ska vridas.
4. Teleobjektivet anpassas efter avståndet och djurets storlek, och ett zoomreglage (1–5×) finns till höger. Fötterna står på marken.
5. Avtryckaren slår ihop videobild och djur i en canvas och sparar som JPEG.
6. Fotoögonblicket visar artens namn, sedan resultatrutan med fotot. Inget stjärnbetyg.

### Bilder av djuren

- AI-genererade fotorealistiska utklipp med rätt till kommersiellt bruk, i `public/animals/` med ett manifest.
- Sex poser per art. Bilden följer djurets tillstånd: vilande → liggande, vaksamt → framifrån, annars stående i sin riktning. Posebyten tonas över.
- Varianter ritas med egna bilder där de finns (i dag svart ekorre), annars med artens bilder.

### Look och realism

En filmisk teleobjektivlook döljer att bilden är sammanfogad: kornighet, vinjett, gemensam färgsättning, kontaktskugga och oskärpa på avstånd.

### Spara och dela

- Bilden sparas som Blob i IndexedDB. Canvas tar bort EXIF, så ingen position följer med.
- Spara och dela via Web Share API med filer; reserv: nedladdning.

## Samling och Mina djur

Inga poäng. Samlingen räknar arter, unika individer och foton (en individ identifieras av motorns individ-ID och arten).

**Mina djur** visar alla arter grupperade efter metall: upptäckta med bild, saknade som silhuett, men metallfärgen syns också för saknade arter. Per art: antal individer och foton, hittade varianter, alla foton i större format, dela och spara, och en hopfälld sektion **Om arten** (två fakta, livsmiljö, aktiv tid, lyssna på lätet, läs upp). En saknad art ger en ledtråd utan namn: silhuett, klass, var och när den syns och vad reservatet behöver. Sist ligger det hemliga djurets diamantruta, utan ledtråd före första fotot.

## UX, ljud och visuellt uttryck

Kartan är spelet; allt annat är ett tryck bort. Inga menyträd, inget överlastat HUD.

### Skärmar

1. **Start:** illustrationen, titeln, Utforska, Mina djur och Mina reservat; överst spelaren (med siffrorna: arter, individer, största reservatet och promenerat), Så spelar du och inställningar. I webbläsaren också Installera.
2. **Promenad (karta):** spelarens pil, eget spår, reservat med nivåfärger, djuren, tassavtryck, statusrad (GPS bara när den är för dålig, reservatets yta och nivå, meny).
3. **Kameravy:** överlägg med avtryckare, zoomreglage och pil mot djuret.
4. **Fotoögonblick och resultat:** fotot och artens namn, "ny art" vid första fyndet.
5. **Mina djur, Mina reservat och Inställningar** (spelare, språk, ljud, säkerhetskopia).

### Text och röst

Barnen läser oftast inte, så spelet ger inga uppmaningar som text.

- **Barnläget:** situationshjälp med röst (sparsamt, `src/audio/narrator.ts`), och artnamnet läses upp vid varje foto. Fisket är förlåtande (se Fiske); i övrigt är spelmekaniken densamma.
- **Vuxenläget:** ljudsignatur vid ny art eller variant, och korta förklaringar som text bara där spelet annars är svårt att förstå (vad spåren och frågeteckenringen är, en gång per telefon, och varför kameran stängdes).
- **Båda:** en frivillig introduktion med röst. Händelser (reservatet växte, nytt djur, ny nivå) och varningar (GPS, lagring) visas som text. Allt som sägs finns för skärmläsare.

### Visuellt

- Ljus friluftskarta i målad stil (OpenFreeMap med terrängskuggning), kompass upp som standard.
- Fotorealistiska djur i kameran och i Mina djur. På kartan ringar med frågetecken i metallfärg, och fångade djur som en liten bild i en ring med en liten bock i kanten. Djur som bor i spelarens reservat har dessutom en grön ring utanför och sitt namn under; ett tryck visar kortet, där djuret kan få ett namn. Djur på besök går inte att namnge.
- Utseendet följer designsystemet i [DESIGN.md](DESIGN.md): en illustrerad nordisk äventyrsbok med två material, natt och papper.
- Titel och rubriker i Fraunces, allt annat i Nunito Sans (båda självhostade).
- Reducerad rörelse följer telefonens inställning, tryckytor minst 48 punkter, kontrast enligt WCAG AA.

### Ljud

- Varje art har ett inspelat läte med panorering för ungefärlig riktning; bakgrundsfåglar efter miljö och dygn, glest. Inget ambientbrus.
- Ljud följer appens reglage och telefonens tysta läge. Spelet går att spela utan ljud; i barnläget utan ljud ger kartan och pilarna ledning.

## Säkerhet för barn

Spelet får aldrig kräva att spelaren går in på farliga eller otillgängliga platser, även när ett barn spelar ensamt.

- **Inga djur nära faror:** spawn, vila, flykt och bortgång undviker vatten (12 m), byggnader, större vägar och järnväg.
- **Nåbarhet:** djur hålls inom 60 m från gångbara linjer.
- **Man behöver inte stå still eller smyga.** Alla djur går att fota i gångtakt, så ingen behöver stanna mitt på en stig eller smyga in i terräng.
- **Ingen jakt efter flyende djur:** djuret springer 40–80 m och stannar, och den sista gången går det vidare bort på säker mark och tonas bort. Ett djur som flyr går inte att fota.
- **Titta upp:** Så spelar du påminner om att titta upp när man går. Ljuden gör att man kan hålla blicken uppe.
- **Integritet:** ingen server, inga konton, ingen position i fotofiler. Exportfiler innehåller GPS-spår och varnas för vid delning.

## Profiler, språk och lagring

### Profiler

Flera spelare per telefon. En ny spelare måste vara barn eller vuxen (inget förval) och har eget namn och språk. Inställningarna listar alla spelare; man väljer spelare på startsidan.

### Språk

Svenska och engelska, all användartext på båda (ett test jämför nycklarna). Röstfilerna finns på båda språken (`public/voice/sv` och `public/voice/en`), med samma repliker.

### Lagring

IndexedDB (`animal-go`) med profilens id först i nycklarna, så att en profil kan exporteras eller raderas för sig. `persist()` begärs, och appen varnar när lagringen saknas eller kan rensas. Ingen exportpåminnelse.

### Export och import

En profil exporteras som zip med foton och importeras igen exakt (testat i e2e).

## Teknisk arkitektur

Next.js (statisk export) som PWA, React, MapLibre, IndexedDB, Vitest och Playwright. Motorn (`src/engine`) är ren och deterministisk; sessionen (`src/play`) kopplar ihop GPS, sensorer, motor, ljud och lagring; gränssnittet ligger i `src/app`. Inga servrar.

## Kvarvarande frågor

- Batteriförbrukning under 60 minuter, dokumenterad på iPhone och Android.
- Determinism mellan Safari och Chrome (flyttal), provad med två telefoner.
- Varumärkeskontroll av "Animal Go" (EUIPO/TMview, PRV; klasserna 9, 28, 41) och domäner, före publik lansering.
- Variantbilder för fem varianter och mammutens bilder.

## Utanför spelet

Multiplayer, delade reservat, serverdatabas, molnsynk, inloggning, poäng, topplistor, virtuell valuta, köp i appen, uppdrag, WebXR och bakgrunds-GPS.
