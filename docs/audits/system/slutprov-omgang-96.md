# Lön, planbyte, databaskrav och årsredovisning

Lokala omprov den 30 december 2026. Koden i `ed8d55d` och `02a9b57` prövades med syntetiska uppgifter. Inga ändringar i drift, banköverföringar, köp eller myndighetsinlämningar. Lokalt verifierad avser den ursprungliga avvikelsen. Separata kontroller före skarp användning finns i [slutproven](slutprov.md).

## F100 och L1 · Lönebelopp och utbetalningsmånad

Den tidigare avvikelsen på 200 kr uppstod när justerad skatt inte följde med till deklarationsraden. `tests/audit/payroll-chain.spec.ts` jämför nu samma fall i bokningsförslag, AGI-generator, insättningsargument, XML, betalningsvy och hämtad fil. Databassvar och användarkontext är simulerade. Provet kör verklig beräkningskod och genererar filen lokalt. Kör med `node_modules/.bin/vitest run --config tests/audit/payroll-chain.vitest.ts` och Chromium.

| Underlag | Skatt 2710 och FK497 | Avgift 2731 och FK487 | Total i kronor |
|---|---:|---:|---:|
| Ursprungligt | 6 300 | 6 598 | 12 898 |
| Ändrad skatt | 6 100 | 6 598 | 12 698 |
| Ändrad avgift | 6 300 | 6 500 | 12 800 |
| Båda ändrade | 6 100 | 6 500 | 12 600 |

Avgiftsunderlaget i kontrollfallet gav 6 598,20 före hantering i hela kronor. Betalrad och slutpost stämde överens i samtliga fyra fall. Chromium hämtade byteidentisk fil med den separata API-hämtningen. Det avser ett simulerat datum när LB fortfarande var öppet.

Arbetsperiod december 2025 med utbetalning 23 januari 2026 gav 202601 både i huvuduppgiftens och individuppgiftens FK006 och i sparanropet. En annan körnings deklaration och två separata lönekörningar samma månad prövas var för sig. Båda ska stoppa före infogning eller ändring av deklaration. Spärren innebär att gemensam AGI för flera körningar kräver separat handläggning. För rättslig grund och hantering av rättelser, se [lön och moms](plan-lon-moms.md).

## F101 · Planerad betalning och förfallodag

| Utbetalning | Planerad dag | Frist | LB |
|---|---|---|---|
| 23 januari 2026 | 11 februari | 12 februari | Testfil |
| 25 november 2026 | 11 december | 14 december | Spärrad |
| 23 december 2026 | 15 januari 2027 | 18 januari 2027 | Spärrad |

Kalender, API och panel gav samma frister. Efter stängningen visades ingen knapp för LB och filanrop gav 409. Bankens genomförandedag, bryttider och ersättningstjänst behöver verifieras i bankens miljö.

## KÖP-8 · Byte under pågående abonnemang

Prisvillkor och inställningar beskriver nu begäran och granskning, nuvarande pris perioden ut och nytt pris från nästa period efter godkänt byte. Provperiodens slut flyttas inte. Vid sen handläggning ska datum och eventuell debitering stämmas av. En misslyckad ändring doldes tidigare. Nu syns datum och typ av begäran för aktuellt abonnemang. Ett senare besked ersätter varningen. En rekommenderad plan förväljs utan att lova direkt aktivering.

Sex prov föll före rättning. Därefter gick 33 av 33 igenom i `tests/unit/subscription-change.test.ts` och `tests/unit/year-end-offer.test.ts`. Det innefattar simulerad schemaläggning, periodgräns, pris och faktura. Faktiska kundavtal och leverantörens fakturor har inte ändrats eller bekräftats.

## R4 · Formell validering i lokal databas

Migration 517 validerar befintlig månadsslutsregel och inbjudningsroller utan att skriva om data. På lokal PostgreSQL med 570 migrationer var båda validerade. Överlappning kontrolleras per företag. Tidigaste periodens start behöver inte vara månadens första dag. Det tidigare [återläsningsprovet](databas-omprov.md) jämfördes igen. Alla 286 tabellsummeringar stämde, inklusive 1 786 perioder och 20 inbjudningar.

Ett äldre manuellt skript tog bort reglerna, återinförde överlappningskontroll per användare och återställde en avvecklad startregel samt ovalidaterade villkor. Ändringen lämnar reglerna orörda. `tests/pg/period-invitation-validation.pg.test.ts` kontrollerar databasen och läser skriptet statiskt. Skriptprovet föll före rättningen och båda proven passerade därefter. Rensningsskriptet kördes inte och övrigt raderingsbeteende har inte godkänts. Formell validering i drift återstår efter separat beslut.

## Å4 · Händelser efter balansdagen

I två prov hamnade en filialöppning efter balansdagen även i iXBRL-faktumet för väsentliga händelser under året. Med en separat not upprepade också PDF-texten samma uppgift. Nu visas texten en gång i noten. Äldre underlag utan motsvarande not får behålla en separat rubrik i båda formaten. Omsättningskommentaren och årets händelser finns kvar. `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts` jämför extraherad PDF-text med genererad iXBRL. Båda tidigare röda fall passerade i en körning med 325 godkända prov. Bolagsspecifika noter och fullständig digital granskning återstår.

## Samlade kontroller

På 02a9b57 passerade 8 124 av 8 124 enhetsprov i 656 filer. Därefter tillkom två kontrollfall inom löneprovet, en typkorrigering i rapportprovet och Playwright som utvecklingsberoende. Första isolerade bygget saknade Playwright. Efter rättning passerade 32 rapportprov, sex lönefall med Chromium i isolerad katalog, typkontroll och npm ci --dry-run. ESLint och projektets skyddskontroller godkända. Bygget på 7f43570 genererade 363 av 363 sidor. Den syntetiska miljön kunde inte hämta publika priser. Två riktade R4-prov godkända på lokal PostgreSQL med 570 migrationer. Överlappande prov summeras inte.
