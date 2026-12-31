# Tilläggsköp, K2 och bolagsbyten

31 december 2026 · PR 31 · 5346da57

## Å1 – ett köp i taget för samma tillägg

Vid omköp av AI eller API/webhooks skapade kassan en ny betalningslänk trots att avtalet fortfarande gällde. Ett andra avtal gav ingen extra funktion. [Kassan](../../../app/api/billing/checkout/route.ts) läser nu det aktuella avtalet både före och efter reservationen. Ett befintligt avtal med status trialing, active, past_due eller paused ger HTTP 409 för de två funktionerna och Bankgiro. Faktureringssidan skiljer pausade avtal från aktiva. Äldre Bankgiro-koder avser samma tjänst. Ett byte av prisversion öppnar ingen ny betalning.

[Det lokala köpprovet](../../../tests/pg/stripe-checkout-activation.pg.test.ts) omfattar nu engångsköpet, sex basplaner och alla åtta tillägg. Det kontrollerar även återköp efter avslutat avtal och nytt köp av kapacitet efter slutförd betalning. Exempelvis ökar löneutrymmet från 25 till 30 och antalet byråkunder från 25 till 35. Stripe och inloggningen simulerades. Databasroller och transaktioner kördes i PostgreSQL med samma avgränsningar som i [omgång 139](slutprov-omgang-139.md).

Två samtidiga anrop kunde båda reservera samma tillägg. [Migrering 589](../../../supabase/migrations/20261231052000_reserve_feature_addon.sql) hämtar tjänstens kod från prisversionen och begränsar öppna reservationer för AI, API och Bankgiro per bolag. [Migrering 590](../../../supabase/migrations/20261231052500_reserve_capacity_addon.sql) omfattar även kapacitet. [Konkurrensprovet](../../../tests/pg/addon-reservation.pg.test.ts) gav en godkänd reservation och ett unikt indexfel per tillägg. Andra företag och andra tjänster i samma företag kunde samtidigt reservera. En utgången reservation släppte spärren.

**Inför migrering.** Kontrollera flera rader med status created eller open för samma företag och tillägg över samtliga prisversioner. Räkna båda Bankgiro-koderna tillsammans. Stäm av mot betalningsleverantören innan någon status ändras. De tre dubbelparen i första provet fick hela 589 att rulla tillbaka. Alla sex låg kvar. Endast i den lokala testkopian markerades en syntetisk reservation per par som utgången, även för tre senare provpar med extra användare inför 590. Inga av dessa hade Stripe-session. De kvarvarande öppna raderna fick rätt tjänstekod i kontrollen efter 589.

Å1 kvarstår tills rätt testmiljö visar hur prisbindning, skattebedömning, leverans direkt från Stripe och återgång till appen fungerar tillsammans.

## Å4 – när tre redovisade år räcker

För de prövade privata aktiebolagen utgår flerårsöversikten från räkenskapsåret och de tre föregående åren enligt [BFNAR 2016:10 punkt 5.5](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf) och [äldre K2](https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf). Ett bolag som bara har tre räkenskapsår ska inte få ett påhittat fjärde år. Det tidigare svaret ”Tredje året eller senare” räckte samtidigt inte för att upptäcka en ofullständig import.

* Med tre år i översikten behöver användaren nu bekräfta att det är tredje året före slutlig export. Vid fjärde året eller senare behövs fyra år. Fyra styrkta år kräver inget nytt svar.
* Äldre jämförelsebelopp, även noll, eller en längre tidigare översikt kan motsäga svaret. Om ytterligare ett år tillkommer mellan PDF och iXBRL prövas svaret igen.
* [Kontrollen](../../../lib/bokslut/arsredovisning/k2-integrity.ts) gäller slutliga handlingar. Den tillför inget köpvillkor och ändrar inte beslutet om K2 eller revision.

[Exportproven](../../../lib/bokslut/arsredovisning/__tests__/overview-export.test.ts) omfattar engångsköp och abonnemang med syntetiska underlag för 2025 och ett kort år 1 januari–30 september 2026. Stäm av verkliga årsredovisningar, övergångsregler i kapitel 20, noter och taxonomi mot respektive företag. Å3 och Å4 förblir delvis verifierade.

## F70 – sparat bolag och aktuell behörighet

[Startsidan](../../../lib/supabase/dashboard-session.ts) hämtar nu bolagsval och aktuell behörighet i [ett databasanrop](../../../supabase/migrations/20261231051500_dashboard_workspace.sql). När funktionen saknas i ett äldre schema används de tidigare två läsningarna. [Åtta renderingsprov](../../../tests/audit/dashboard-render.mjs) och [ett PostgreSQL-prov](../../../tests/pg/dashboard-workspace.pg.test.ts) omfattar bland annat behörighetsändring och återkallad åtkomst. Den första kontrollen i middleware ligger kvar.

Bygget 06f4a9b6 kördes med migrering 588. De senare ändringarna i kassan och K2 ingick inte i tidmätningen. Separata anrop mot den lokala PostgREST-tjänsten gav HTTP 200 för de två nya frågorna om tilläggsplaner. Det visar att relationerna och filtren kunde användas. Belopp och aktivering provades genom SQL i köpprovet ovan.

[Avbrottsproven](../../../tests/audit/extended/agency-switch-recovery.mjs) kördes i Chromium vid 390 och 1 440 pixlar. Efter avbrott före sparning låg det gamla valet kvar. Ett förlorat svar efter sparning följdes av kontroll av aktivt bolag. Avbruten navigering efter lyckat byte kunde återupptas utan en andra POST. Samtliga sex prov gick igenom.

[Alla 24 byten](underlag/destination-140.tsv) gav rätt företag och använde den nya frågan. Vid byte till kund gjorde startsidan 36 anrop och vid återgång 39, ett färre i varje riktning än i [omgång 139](slutprov-omgang-139.md). [Mätprogrammet](../../../tests/audit/destination-times.py) kopplar anrop till navigeringen och kontrollerar att alla steg har giltiga tider.

| Medianer i ms | Två konsulter | 50 inloggade med blandad last |
|---|---:|---:|
| Från klick till korrekt bolag | 1 735 | 4 744,5 |
| Från mottagen GET /app till att andra användarkontrollen skapas | 105,5 | 829 |
| Väntan på att skicka den kontrollen | 8 | 110 |
| Från sändning till svar på användarkontrollen | 16 | 131 |
| Därefter tills frågan om arbetsytan skapas | 3,5 | 3 |
| Väntan på att skicka frågan om arbetsytan | 2,5 | 67 |
| Från sändning till svar om arbetsytan | 21,5 | 96 |
| Från mottagen GET /app till avslutat svar | 682 | 1 841,5 |
| Byten inom tre sekunder | 12 av 12 | 0 av 12 |

Vid blandad last inföll en betydande del av väntan före den andra användarkontrollen. Mät nästa gång även kötiden före första kontrollen och före renderingen. [De 30 separata sparningarna](underlag/byraval-140.tsv) hade medianen 2 884 ms. [De tolv bytena under last](underlag/byten-140.tsv) hade medianen 1 375 ms för själva valet. Det är olika urval. Efter provet bekräftades ursprungliga val för 250 konsulter och ägaren.

**F17.** [252 registerläsningar](underlag/byralistor-140.tsv) gav väntat resultat. Kundlistans P95 varierade från 2 952 till 4 975 ms. [Sex SIE-exporter](underlag/byrasie-140.tsv) innehöll vardera 122 verifikationer och 365 rader, 17 903 byte. Medianen var 7 744 ms.

**F09.** [90 hälsosvar](underlag/byrahalsa-140.tsv) var korrekta. P95 var 792 ms för 30 prov före byten och 369 ms för 60 under blandad last. I den andra gruppen var P95 före Node 362 ms och i Node 25,78 ms. Målet under 500 ms uppnåddes bara i den ena gruppen.

Medianer och percentiler ska inte summeras. App, databas och lastgenerator delade dator. De breda testerna avslutades före mätningen. Belastningen skiljer sig från omgång 139 och tidsskillnader kan därför inte tillskrivas kodändringen. Upprepa med separat lastgenerator, driftslik testdatabas och samtidiga bokföringsskrivningar.

## Samlad verifiering

1439 riktade enhetstester och 263 PostgreSQL-tester med 589 migreringar passerade. Efter migrering 590 passerade 25 riktade PostgreSQL-prov, varav 20 ingår även i det tidigare urvalet. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Inloggade Chromium-prov på 06f4a9b6. Inga skarpa betalningar, inlämningar eller produktionsändringar.
