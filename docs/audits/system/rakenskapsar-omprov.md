# Räkenskapsårets gränser och första året

Den 29 december 2026 kontrollerades ett nytt fynd i arbetena 1.04, 4.06, 5.01 och 5.04. Samma period används från registrering till bokslut och rapportering. Både abonnemang och engångsköp behöver rätt period i rapportunderlaget.

## Rättslig kontroll

[Bokföringslag (1999:1078), 3 kap. 1–3 §§, Riksdagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/bokforingslag-19991078_sfs-1999-1078/) lästes den 29 december 2026.

- **1 §** innebär normalt tolv kalendermånader. Fysiska personer ska normalt använda kalenderåret. Aktiebolag kan ha brutet räkenskapsår.
- **2 §** medger särskilda undantag efter beslut av Skatteverket. Nordklarts standardflöde för enskild firma utgår från kalenderåret. Ett individuellt undantag kräver separat kontroll.
- **3 §** tillåter kortare tid än tolv månader eller högst arton månader när bokföringsskyldigheten inträder eller året läggs om. Det får även kortas när skyldigheten upphör. Det tidigare sexmånaderskravet i registret saknade stöd i paragrafen. En ändring av befintligt räkenskapsår behöver bedömas separat, bland annat enligt 6 §. En giltig datumlängd innebär inte att en omläggning har godkänts.
- Bolagets faktiska startdag, registrerade räkenskapsår och förutsättningarna för kort eller långt år måste styrkas. Föreslagna datum i registreringen behöver kontrolleras. Nordklarts upplägg kräver ett senare slutdatum och månadsslut. Specialfall som en enda dag eller avslut mitt i månaden kräver separat hantering.

## Vad som provades i 756b524

1. **Första året.** Formuläret för AB erbjuder korta alternativ och den delade valideringen saknar sexmånadersgräns. I Chromium valdes 10 oktober–31 december 2026 för AB vid 390 px och enskild firma vid 1 280 px. Alternativet till 31 december 2027 fanns också. Testet i `tests/audit/first-fiscal-year.mjs` kontrollerar data fram till nästa steg. Inget företag skapades.
2. **Pågående år.** För ett AB med startmånad juli strax före svensk midnatt den 30 juni 2026 blir perioden 1 juli 2025–30 juni 2026. Vid midnatt byter den till 1 juli 2026–30 juni 2027. När första året är markerat får saknade datum inte ersättas med ett normalår. Serveråtgärden kontrollerar perioderna innan företaget skapas.
3. **Bokslut och årsredovisning.** Tilldelning av kalendermånad i JavaScript kunde flytta 31 augusti plus 18 månader in i mars. Den delade kontrollen i `lib/bookkeeping/validate-period-duration.ts` jämför datumens beståndsdelar. Exempel i K1 och regelprövning testar gränsen februari–mars med och utan skottdag. Testerna avser längd, inte tillstånd att använda brutet år i enskild firma. Digital förkontroll skiljer ogiltig datumföljd från överskriden längd.
4. **Begränsning.** Datumkontroll och regelval ersätter inte kontroll av historiska bokföringsposter, registreringsbevis, avtal, avskrivningsplaner och jämförelsetal. Ingen historisk period har flyttats. Vid fel ska ansvarig bedöma om redan skickade handlingar eller deklarationer påverkas innan någon rättelse görs.

## Lokal reproduktion

```sh
npm test -- --maxWorkers=1 --testTimeout=90000 lib/bookkeeping/__tests__/validate-period-duration lib/company/__tests__/actions.test.ts lib/company/__tests__/fiscal-year-start lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts lib/bokslut/arsredovisning/__tests__/framework-assessment lib/reports/ne-bilaga/__tests__/k1.test.ts
node tests/audit/first-fiscal-year.mjs
```

Samtliga 95 tester i de sex filerna godkändes. De omfattar även tidigare fall. Webbläsarproven använder isolerade komponenter och simulerad övergång till nästa steg.
