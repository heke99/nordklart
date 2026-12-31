# Genomförande av åtgärdsplanen

Arbetslogg från 29 december 2026 med start i `93ccfa7`. [Planens kriterier](plan.md) och [samtliga 317 observationer](plan-fynd.md) gäller fortfarande. Samtliga 317 ID omfattas av arbetsloggen. Grupperade prov kan omfatta flera ID. Ett lokalt omprov ger underlag för granskning. För avslut behövs också den oberoende kontroll och de slutbevis som anges i respektive arbete.

Kör `python3 tests/audit/plan-status.py` för att kontrollera att alla ID finns med och har både underlag och nästa kontroll.

## Individuella omprov

De senaste resultaten per ID står i [grundflöden](bevis-1.md), [ekonomi](bevis-ekonomi.md), [köp, bokslut och årsredovisning](bevis-ar.md) och [lön, webb och drift](bevis-lon-webb.md). De har företräde framför de tidigare gruppanteckningarna nedan. Lokalt verifierad gäller precis den prövade situationen. Delvis anger ett kvarstående steg i fyndet. Blockerad kräver ett externt underlag. För avskrivning behövs ett dokumenterat motbevis.

- Kör `python3 tests/audit/plan-status.py --export ../` från projektroten för att kontrollera unika ID, arbetsnummer och obligatoriska fält samt skapa ett sökbart HTML-register och semikolonseparerade CSV-filer. `Nordklart-kvar.csv` innehåller bara delvis verifierade och blockerade fynd i prioritetsordning. Kontrollen avser täckning. Den avgör inte om rättningen är ekonomiskt riktig.
- Kör `python3 tests/audit/plan-browser.py` efter export för att kontrollera filtrering och att underlagen öppnas utan nätanslutning i Chromium.
- Kör `python3 tests/audit/forms.py` med Python Playwright, Chromium och installerade projektberoenden för att bygga och prova sju formulärgrupper lokalt. En grupp kan anges som argument, exempelvis `formsars3` för K2. Testerna använder simulerade svar. Ange vid behov sökvägen till Chromium med `CHROMIUM`.
- Behåll tidigare röda prov, externa hinder och manuella kontroller i bedömningen. Rapportera separat resultat för riktade prov och hela sviter. Lägg inte ihop överlappande körningar.

## Verifiering till och med b0974a12 den 31 december 2026

**316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [ett öppet fynd och externa kontroller](slutprov.md) och [Svensk moms i testkontot](slutprov-omgang-175.md).

Å1. Svensk standardregistrering aktiverad enbart i Stripe-testkontot. Alla 15 testpriser gav 25 procent moms. Samtliga 20 fakturaförhandsvisningar stämde på öret. Direktleverans och retur till en isolerad Nordklart-installation återstår.

Stripe Tax för 15 produkter och 20 fakturaförhandsvisningar verifierade med tests/audit/stripe-tax.py. Inga pengar har dragits.

Se docs/audits/system/slutprov.md för ett öppet fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. Kontrollera hela sidan i extern webbläsare och följ upp de två transaktionsåterställningarna före kapacitetsbeslut.

Migreringarna 581–612 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 3cf51707 den 31 december 2026

**316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [ett öppet fynd och externa kontroller](slutprov.md) och [Faktura före kassabesked](slutprov-omgang-174.md).

Å1. Migrering 612 avvisar fakturor och kassor med motstridiga uppgifter om bolag, kund eller abonnemang. En faktura för fel abonnemang gav tidigare HTTP 200 vid slutförd tilläggskassa. Efter rättningen förblir reservationen öppen utan tilläggsåtkomst. Direktprovet mot Stripe återstår.

196 riktade PostgreSQL-prov godkända. Sju av dem kördes även separat. Migreringskontroll, typkontroll, ESLint, projektkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för ett öppet fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. Kontrollera hela sidan i extern webbläsare och följ upp de två transaktionsåterställningarna före kapacitetsbeslut.

Migreringarna 581–612 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 112240a8 den 31 december 2026

**316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [ett öppet fynd och externa kontroller](slutprov.md) och [Fakturavaluta och moms](slutprov-omgang-173.md).

Å1. Migrering 611 avvisar valutaavvikelser mellan kassa och faktura även vid samtidiga besked. Alla åtta tillägg och engångsköpet är provade lokalt med syntetisk moms. Stripe Tax visade not_collecting för samtliga 15 testpriser. Direktprovet återstår.

189 riktade PostgreSQL-prov godkända. Migreringskontroll, typkontroll, ESLint, projektkontroller, funktionspolicy och avstämning av 15 testpriser godkända.

Se docs/audits/system/slutprov.md för ett öppet fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. Kontrollera hela sidan i extern webbläsare och följ upp de två transaktionsåterställningarna före kapacitetsbeslut.

Migreringarna 581–611 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med de2563d1 den 31 december 2026

**316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [ett öppet fynd och externa kontroller](slutprov.md) och [Kundhistorik och förnyelsefakturor](slutprov-omgang-172.md).

F17 lokalt verifierat. Efter begränsning av Auth i testmiljön klarade 4 000 läsningar innehållskontrollen. P95 för 250 samtidiga kundlistor med migrering 610 var 1 389–1 628 ms. Vid samtidig bokföring klarades 968 läsningar och fyra omförsök efter ändrad SIE-export. Å1 har rättad beloppskontroll och spärr för fel vid förnyelse. Direktprov mot Stripe återstår.

232 enhetsprov för byråflöden, 624 enhetsprov för betalningar, 60 databasprov för byrå och bolagsval, 15 för kassan och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för ett öppet fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. Kontrollera hela sidan i extern webbläsare och följ upp de två transaktionsåterställningarna före kapacitetsbeslut.

Migreringarna 581–610 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 8cf7a980 den 31 december 2026

**315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [två öppna fynd och externa kontroller](slutprov.md) och [Byråns bolagsval och svarstid](slutprov-omgang-171.md).

F17 i PR 31. Migrering 609 minskade antalet REST-anrop per kundlista från tio till sju. Vid 250 samtidiga kundlistor sjönk medianen av p95 från 2 322,5 till 1 998 ms. Två av fyra faser överskred två sekunder. Å1 kräver fortfarande direktprov i testmiljö.

133 layoutprov, 57 PostgreSQL-prov, åtta webbläsarprov och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för två öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 behöver kortare tid vid 250 samtidiga kundlistor. Kontrollera extern webbläsare och export före kapacitetsbeslut.

Migreringarna 581–609 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med b355579d den 31 december 2026

**315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [två öppna fynd och externa kontroller](slutprov.md) och [Menyåtkomst och bekräftade nollköp](slutprov-omgang-170.md).

Å1 och KÖP-5 i PR 31. Kontrollerar nollköp och kräver bekräftad stängning av rätt obetalda kassa. F17 samlar tre menyläsningar. P95 sjönk från 2 537 till 2 406,5 ms vid 250 samtidiga kundlistor. Återanvändning av anslutningar räckte inte för att nå två sekunder.

583 betalningsprov, 101 layoutprov, 55 + 121 PostgreSQL-prov, sju webbläsarprov och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för två öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 behöver kortare tid vid 250 samtidiga kundlistor. Kontrollera extern webbläsare och export före kapacitetsbeslut.

Migreringarna 581–608 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 866be068 den 31 december 2026

**315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [två öppna fynd och externa kontroller](slutprov.md) och [Bolagsval och försenad betalning](slutprov-omgang-169.md).

Å1, BET-3 och BET-4 i PR 31. Kontrollerar att ett nytt basabonnemang är aktivt eller i provperiod före bytet. F17 fick en samlad läsning av bolagsval, behörighet och språk. P95 sjönk från 2 771 till 2 400 ms vid 250 samtidiga kundlistor. Den summerade SQL-tiden steg med 10 procent.

557 riktade betalningstester, 72 tester av Supabase-klienten och mellanprogrammet, 53 + 68 PostgreSQL-tester, 23 tester av lastverktygen samt typkontroll, kodkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för två öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 behöver kortare tid vid 250 samtidiga kundlistor. Kontrollera extern webbläsare och export före kapacitetsbeslut.

Migreringarna 581–607 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 91f5a752 den 31 december 2026

**315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [två öppna fynd och externa kontroller](slutprov.md) och [Byråmedlemskap och uppsägning](slutprov-omgang-168.md).

Å1 och BET-4 i PR 31. Webhooken verifierar att rätt abonnemang har avslutats även vid förlorat svar. F17 fick en gemensam medlemskontroll per villkor. P95 sjönk från 2 834,5 till 2 518 ms vid 250 samtidiga kundlistor.

549 riktade betalningstester, 51 PostgreSQL-tester, 23 tester av lastverktygen samt typkontroll, kodkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för två öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 behöver kortare tid vid 250 samtidiga kundlistor. Kontrollera extern webbläsare och export före kapacitetsbeslut.

Migreringarna 581–606 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 912b6398 den 31 december 2026

**315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [två öppna fynd och externa kontroller](slutprov.md) och [Företagsdata i kundlistan](slutprov-omgang-167.md).

F17 i PR 31. Samlade företagsuppgifter på kundlistan. 4 000 läsningar, 13 anrop per kundlista mot tidigare 16. P95 sjönk från 2,95 till 2,54 sekunder. Alla läsningar godkända efter 33 misslyckade vid lägre anslutningsgräns.

101 riktade kodtester, 24 databastester, sju webbläsarprov och 22 prov av mätverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

Se docs/audits/system/slutprov.md för två öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 behöver kortare tid vid 250 samtidiga kundlistor. Kontrollera extern webbläsare och export före kapacitetsbeslut.

Migreringarna 581–605 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med f18b9280 den 31 december 2026

**315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [två öppna fynd och externa kontroller](slutprov.md) och [Blandad last och årsskifte](slutprov-omgang-166.md).

F70 lokalt verifierat. 2 904 läsningar, 60 godkända blandade listmätningar på appmaskinen och 24 korrekta byten. Sex styrmätningar över två sekunder. F17 fick 12 korrekta SIE-filer efter avbrott vid bokning i 2025 respektive 2026. 250 samtidiga kundlistor återstår.

21 tester av lastverktygen godkända. Sex omgångar med 250 konton på sex approcesser, 12 överlappande bokningar och 60 sparade bolagsval. Chromium-filerna stämde med varje konteringsrad och förväntade saldon.

Se docs/audits/system/slutprov.md för två öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 behöver kortare tid vid 250 samtidiga kundlistor. Kontrollera extern webbläsare och export före kapacitetsbeslut.

Migreringarna 581–604 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med cfa8d8ed den 31 december 2026

**314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tre öppna fynd och externa kontroller](slutprov.md) och [En och sex processer](slutprov-omgang-165.md).

F17 och F70. En respektive sex processer i test med åtta virtuella processorer. 5 000 godkända läsningar. Medianen för p95 vid 250 kundlistor sjönk från 5,96 till 2,94 sekunder. 20 av 20 blandade listmätningar med sex processer klarade två sekunder utan samtidig bokföring.

21 tester av lastverktyg, tidsstämplar och beräkningar godkända. Testbygget med 604 migreringar slutfördes. Alla sparade mätserier kontrollerades mot tidssteg och styrmaskin.

Se docs/audits/system/slutprov.md för tre öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 och F70 behöver kortare listtider med 250 användare och kontroll med extern webbläsare.

Migreringarna 581–604 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med c373aea6 den 31 december 2026

**314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tre öppna fynd och externa kontroller](slutprov.md) och [Väntan på kundlistan](slutprov-omgang-164.md).

F17 och F70. Migrering 604 samlar profil, team och plattformsmeny. 5 000 korrekta läsningar. Kundlistan använder 16 REST-anrop mot 18 tidigare. Två extra mätningar gav p95 5,72–6,02 sekunder mellan utskick och HTTP-hanterare. Å1 fortsatt utan skatteregistrering och mottagare i test.

18 PostgreSQL-test i fyra filer, 78 riktade enhetstest, 18 test av mätverktyg och sju navigationsprov i Chromium godkända. Typkontroll, ESLint för berörd TypeScript, skyddskontroller, funktionsregler och testbygge godkända.

Se docs/audits/system/slutprov.md för tre öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 och F70 behöver kortare listtider med 250 användare och kontroll med extern webbläsare.

Migreringarna 581–604 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 5c9bb550 den 31 december 2026

**314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tre öppna fynd och externa kontroller](slutprov.md) och [Meny och testkassa](slutprov-omgang-163.md).

F17 och F70. Migrering 603 väljer ut åtta menyfunktioner samt sidans eventuella extra krav. Alla 4 000 läsningar godkända. Vid 250 kundlistor var medianen för p95 6,90 sekunder. Å1 saknar fortsatt direkt mottagare och skatteregistrering i test.

26 PostgreSQL-test, 62 riktade enhetstest och sju Chromium-prov godkända. Navigationstestet gav först HTTP 500 när testdubbeln saknade dashboard_workspace. Efter rättning fungerade byrå, företag, plattform, historik, tangentbord och nekat byte. Typkontroll, ESLint för berörda appfiler, skyddskontroller och funktionsregler godkända.

Se docs/audits/system/slutprov.md för tre öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 och F70 behöver kortare listtider med 250 användare och kontroll med extern webbläsare.

Migreringarna 581–603 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med dccb8e44 den 31 december 2026

**314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tre öppna fynd och externa kontroller](slutprov.md) och [Rollkontroll i kundlistan](slutprov-omgang-162.md).

F17 och F70. Rollkontroll per frågedel i migrering 602. Alla 4 000 läsningar godkända och SQL-tid 32 procent kortare vid 250 kundlistor. Medianen för p95 steg från 6,77 till 6,95 sekunder. Båda fynden kvarstår.

30 PostgreSQL-test i sju filer och 13 test av belastningsverktygen godkända. Typkontroll, migreringskontroller, ESLint och verifiering av mätserier godkända.

Se docs/audits/system/slutprov.md för tre öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 och F70 behöver kortare listtider med 250 användare och kontroll med extern webbläsare.

Migreringarna 581–602 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 527007cf den 31 december 2026

**314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tre öppna fynd och externa kontroller](slutprov.md) och [Inloggad last och SIE](slutprov-omgang-161.md).

F17 och F70. 6 156 kompletta läsningar, 36 korrekta byten, 18 stoppade exporter och 18 korrekta filer vid manuella omförsök. Vid 250 samtidiga konton och bokföring klarade inga listor tvåsekundersmålet med en eller två approcesser. Inloggning och Chromium låg på appmaskinen. Separat maskin startade läsningar.

13 prov av testverktygen, typkontroll och projektkontroller godkända. Next-bygge och 601 migreringar i test. Båda maskinernas resultat, 16 SQL-mätningar och 139 verifikationer avstämda. Testmaskinerna stoppade.

Se docs/audits/system/slutprov.md för tre öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. F17 och F70 behöver kortare listtider med 250 användare och kontroll med extern webbläsare.

Migreringarna 581–601 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 77d7f64e den 31 december 2026

**314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tre öppna fynd och externa kontroller](slutprov.md) och [Hälsokontroll med separat lastgenerator](slutprov-omgang-160.md).

F09 verifierat på två separata testmaskiner. Samtliga 18 delserier klarade hälsomålet på 500 ms. Blandad last med 50 användare och två företag gav som högst p95 388,40 ms för hela hälsokontrollen.

1 990 godkända svar varav 760 hälsosvar. Båda resultattabellerna återskapade med tests/audit/health-separated.py. Kontroll av saknade och dubbla sidor godkänd. Inga produktionsändringar, skarpa betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för tre öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–601 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 43be228f den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Säljarens momsnummer och kontrollbelopp](slutprov-omgang-159.md).

Å1. VIES bekräftade Trafexa Nordic AB och bolagets momsnummer för EU-handel. Kontrollbelopp för svensk företagskund med 25 procent moms finns för 15 testpriser. Produktklassning och externt slutprov återstår.

VIES, mervärdesskattelagen, Skatteverkets vägledning och Stripes kodlista kontrollerade. 15 kontrollbelopp omräknade med heltalsören och decimaler. Sju huvudpriser jämförda mot tidigare underlag. Inga betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–601 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 23a0befc den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Första fakturan efter provperioden](slutprov-omgang-158.md).

Å1. Sex abonnemang provade från kassan till den första betalda fakturan efter provperioden i lokal PostgreSQL. Händelserna är syntetiska. Externt slutprov återstår.

203 PostgreSQL-prov godkända i nio filer efter utökningen av sex fall. Typkontroll, ESLint och projektkontroller godkända. Inga produktionsändringar, skarpa betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–601 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med dca858c7 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Omprov av 600 företagsbyten](slutprov-omgang-157.md).

F09, F17 och F70. Rätt bolag i 600 byten och 12 vid blandad last. P95 klarades för två konsulter men överskreds vid blandad last. Sex korrekta SIE-filer efter omförsök. Externa slutprov kvarstår.

16 prov av testverktygen godkända. Lokalt Next-bygge, typkontroll, ESLint och projektkontroller godkända. Tre serier med 200 företagsbyten och tre med blandad last. Avbrottsprov, SIE-filer och SQL kontrollerade. Ingen ändring i produktion, skarp betalning eller inlämning.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–601 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 12bae3a2 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Äldre betalningsbesked och väntan i kundlistan](slutprov-omgang-156.md).

Å1 och F70. Webhook och migrering 601 stoppar ofullständiga belopp även för äldre kassasessioner. Anslutningsfel mätta separat för kundlistan i lokal testmiljö. Externa slutprov kvarstår.

1128 riktade prov i Europe/Stockholm och 1081 i ett överlappande urval i UTC godkända. Elva prov av lastmätningen, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 203 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–601 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med a3a063f2 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Räkning av byråns kundhistorik](slutprov-omgang-155.md).

F17 och F70. Migrering 600 räknar synlig kundhistorik per byrå i samma fråga som raderna. Tidigare exakt räkning kvar som standard efter 4 800 svar. Den nya frågan sparar SQL-tid men gav längre väntan vid hög last. Externa slutprov kvarstår.

1106 riktade prov i Europe/Stockholm och 1059 i ett överlappande urval i UTC godkända. Lokalt Next-bygge med testmarkör, fem prov av lastmätningen, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 9 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–600 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med b3d1c54b den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Moms efter rabatt och sena fakturabesked](slutprov-omgang-154.md).

Å1. Okänd moms efter rabatt skiljs från bekräftad nollmoms. Migrering 598 och 599 hindrar att senare besked raderar bekräftade belopp på betalda fakturor. Externa slutprov kvarstår.

1093 riktade prov i Europe/Stockholm och 1046 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 132 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–599 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 011abc4a den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Startsidan efter företagsbyte](slutprov-omgang-153.md).

Migrering 597 samlar sju aktivitetskontroller på startsidan i en fråga med reservväg. Företagsbyten, kundlistor och SIE-filer omprovade med samtidig bokföring. Externa slutprov kvarstår.

1075 riktade prov i Europe/Stockholm och 1028 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 8 PostgreSQL-prov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–597 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 5fe99fdb den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Kontroll av filbyte och kundkoppling](slutprov-omgang-152.md).

Migrering 596 kompletterar saknad kund på fakturor för bekräftat abonnemang och kundprofil. SIE-avvikelsen återskapades i felsökningsgränssnittet. Filen var korrekt i omprovet. Externa slutprov kvarstår.

1061 riktade prov i Europe/Stockholm och 946 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 126 PostgreSQL-prov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–596 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 086030c9 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [SIE i webbläsaren och sena fakturabesked](slutprov-omgang-151.md).

SIE-nedladdning i Chromium vid samtidig bokföring. Separat hantering av andra konflikter än ändrad bokföring. Migrering 595 kompletterar saknad abonnemangskoppling på fakturor efter ett senare matchande besked. Externa slutprov kvarstår.

1061 riktade prov i Europe/Stockholm och 946 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 122 PostgreSQL-prov samt separat körning av fem fakturaprov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–595 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 6e905150 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Bokföring under export och köp över flera sidor](slutprov-omgang-150.md).

Hela köphistoriken och perioderna kontrolleras före köpbeslut. Startsidan hämtar antal och matchningsförslag samtidigt. SIE-export under samtidig bokföring provades i separat databaskopia. Externa slutprov kvarstår.

972 riktade prov i Europe/Stockholm och 857 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–594 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 172d97cc den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Fakturasidor och blandad last](slutprov-omgang-149.md).

Fakturavyn visar nu även äldre fakturor och sorterar odaterade sist. 82 syntetiska fakturor i två företag provades i PostgreSQL. Startförsening redovisas separat vid blandad last med klient och server på olika kärnor. Externa slutprov kvarstår.

936 riktade prov i Europe/Stockholm och 822 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Blandad last med skilda CPU-kärnor för klient och server. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–594 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med f72ef920 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Växlande lastprov och återbetalade belopp](slutprov-omgang-148.md).

Kundlistan mättes med växlande räknemetod i samma testbygge. Rätt knapp och företags-id kontrollerades för varje kund. Köphistoriken visar återbetalade belopp. Alla 15 testpriser stämmer med katalogen men kopplingar saknas. Externa slutprov kvarstår.

930 riktade prov i Europe/Stockholm och 816 i ett överlappande urval i UTC godkända. 118 PostgreSQL-prov och fyra tester av kundlistans svarskontroll godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Växlande mätning i isolerat bygge av byrålistan. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–594 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 890acdcd den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Kundlistans antal och betalningshistorik](slutprov-omgang-147.md).

Migrering 594 räknar och läser aktiva kunder i samma fråga för en byrå. SQL-medianen med 100 kunder sjönk från 48 till 26 ms. Betalningshistoriken skiljer läsfel från tomt resultat och visar tvister och återbetalningsbesked. Externa slutprov kvarstår.

908 riktade prov i Europe/Stockholm och 794 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 43 riktade PostgreSQL-prov, bygge och lastprov i lokal testmiljö godkända avseende funktion. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–594 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 2ba9cdd5 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Företagslistan under last och äldre betalningsreturer](slutprov-omgang-146.md).

Migrering 593 återanvänder företagslistan för registerläsningar. Kundlistans SQL-median med 100 kunder sjönk från 49 till 24 ms. Bolagsväljaren skickar färre fält. Äldre betalningsreturer stäms av mot sparat utfall. Externa slutprov kvarstår.

878 riktade prov i Europe/Stockholm och 764 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 42 riktade PostgreSQL-prov, bygge och lastprov i lokal testmiljö godkända avseende funktion. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–593 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 3b10348d den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Företagsval vid köp och återgång till kundlistan](slutprov-omgang-145.md).

Kassa och betalportal stoppar avvikande bolagsval. Parallella uppslag i kundlistan provades och togs bort efter mätning. Två ytterligare klienter för tjänsteanrop lämnar inga kvarvarande sessionstimers i proven. Inga av 15 aktiva prisversioner har prisreferens. F09, F17 och F70 behöver separat lastvärd och driftslik testdatabas.

842 riktade prov i Europe/Stockholm och 728 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 83 PostgreSQL-prov för köp och återbetalningar samt 28 köpfall i Chromium godkända. Lokalt bygge och lastprov av försöksversionen. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–592 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 0dd7faf4 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Hälsokontroll och försenade fakturor i kundlistan](slutprov-omgang-144.md).

Hälsokontrollen lämnar inga nya sessionstimers efter tre hämtningar. Migrering 592 tillför en förseningsindikator för kundlistan. SQL-medianen i testet med 100 kunder sjönk från 101 till 59 ms. F09, F17 och F70 behöver fortfarande en separat lastvärd och driftslik testdatabas.

276 riktade prov i Europe/Stockholm och 158 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Bygge, tre PostgreSQL-prov, navigeringsprov i Chromium och lastprov i lokal testmiljö genomförda. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–592 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med a018daff den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Kundlistans storlek och svarstider vid samtidig användning](slutprov-omgang-143.md).

Kundlistan delar den dekorativa pilen mellan knapparna. HTML för 100 kunder minskade med 29 900 byte. Tre jämförelser med 250 användare per version och nya prov av val, export och hälsa. F09, F17 och F70 behöver fortfarande en separat lastvärd och driftslik testdatabas.

273 riktade prov i Europe/Stockholm och 156 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Bygge, navigeringsprov i Chromium och lastprov i lokal testmiljö genomförda. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–591 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 868950e9 den 31 december 2026

**313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [fyra öppna fynd och externa kontroller](slutprov.md) och [Regelprövning, jämförelseunderlag och behandlingshistorik](slutprov-omgang-142.md).

Å3 och Å4 är lokalt verifierade för de prövade fallen enligt 5.01 efter förnyade prov och oberoende kodgranskning. Företagsspecifik bedömning kvarstår. Å4 stoppar ofullständiga moderföretagsnoter och motstridiga uppgifter om föregående K2-slutversion. Å1 saknar fortfarande prisbindningar. F17 gav sex fullständiga nedladdningar efter avbrott, 111 570 poster vardera.

1105 riktade prov i Europe/Stockholm och 238 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Sex fullständiga nedladdningar av behandlingshistorik. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för fyra öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–591 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med d2ee5d80 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Prisbyte, övergång till K2 och ingående balans](slutprov-omgang-141.md).

Å1 i PR 31. Utgångna länkar vid prisbyte kontrolleras mot ursprungligt pris före nytt köp. Å4 har upplysning om övergång till K2 i båda köpvägarna. F17 hämtar härledd ingående balans i en fråga. Två prov som gav 350 av 351 konton före rättningen ger nu samtliga konton. Sex SIE-filer var identiska.

1911 riktade enhetstester och 57 PostgreSQL-tester godkända. Databasen i migreringsprovet hade 591 migreringar. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Sex byteidentiska SIE-filer i en separat lokal testmiljö. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–591 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 5346da57 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Tilläggsköp, K2 och bolagsbyten](slutprov-omgang-140.md).

Å1 i PR 31. Alla åtta tillägg omprovade med simulerad Stripe-leverans. Samtidiga reservationer för samma tillägg stoppas och avslutade kapacitetsköp tillåter påfyllning. Å4 skiljer tredje räkenskapsåret från en ofullständig fyraårsöversikt vid slutlig export. F70 hämtar vald arbetsyta och behörighet i en gemensam fråga. Med två konsulter klarade 12 av 12 byten tre sekunder. Vid blandad last klarade 0 av 12 målet. F09 och F17 kvarstår.

1439 riktade enhetstester och 263 PostgreSQL-tester med 589 migreringar passerade. Efter migrering 590 passerade 25 riktade PostgreSQL-prov, varav 20 ingår även i det tidigare urvalet. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Inloggade Chromium-prov på 06f4a9b6. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–590 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 65140b67 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Köp, K2 och arbetslistan](slutprov-omgang-139.md).

Å1 i PR 31. Alla sju grundplaner provade lokalt från prispublicering via kassa och simulerat Stripe-besked till aktivering. Å3 visar en kontrollupplysning vid avvikande koncernunderlag. Å4 kräver synlig kommentar även när avrundning döljer en ändring över 30 procent. Arbetslistan räknade 1 001 dokument i ett anrop. F70 gav 11 av 12 byten inom tre sekunder med två konsulter och 0 av 12 under blandad last. F09 och F17 kvarstår.

1187 riktade enhetstester och 75 PostgreSQL-tester i två sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Inloggade Chromium-prov på f80025e7 och separat PostgREST-prov av inkorgen. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–587 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med f0b0481f den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Prisvalutor, flerårsöversikt och banksaldo](slutprov-omgang-138.md).

Å1 och Å4 i PR 31. Stopp för prisvalutor med oförenlig beloppsskala och glapp eller överlapp i K2:s flerårsöversikt. Banksaldot kräver fullständiga SEK-uppgifter och bokförda transaktioner med ogiltiga belopp stoppas före import. F70 delar period och kontoplan inom sidladdningen. 0 av tolv byten klarade tre sekunder. F09 och F17 gav 90 korrekta hälsosvar och sex korrekta SIE-filer.

1253 riktade enhetstester och 243 PostgreSQL-tester i 43 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Lokalt Next-bygge och inloggade Chromium-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–587 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med ee177081 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Bolagsbyte och nyckeltal](slutprov-omgang-137.md).

F70 i PR 31. Bolagsbyte gör fyra anrop i stället för sex. Menyn kan laddas medan kundlistan hämtas och startsidan slipper en extra summering samt visar 0 kr för tomma månader. Sex avbrottsprov godkända. Tolv korrekta byten men inget inom tre sekunder. F17 gav 252 korrekta registerläsningar och sex korrekta SIE-filer. F09 gav 90 korrekta svar men P95 före byte var 666 ms.

290 riktade enhetstester och 115 PostgreSQL-tester i 22 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Lokalt Next-bygge och inloggade Chromium-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–587 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med b96b33d3 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Summeringar och byråbesök](slutprov-omgang-136.md).

F17 i PR 31. Migrering 587 låter PostgreSQL återanvända bolagslistan vid läsning av verifikationsrader. 300 381 oförändrade rader. Median för SIE vid blandad last 6 441 ms mot tidigare 12 116 ms. F70 delar medlemsläsningen inom en sidladdning. Inget av tolv byten klarade tre sekunder i det separata databasprovet. F09 gav 90 korrekta hälsosvar men överskred tidsmålet före byten.

462 riktade enhetstester och 115 PostgreSQL-tester i 22 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Separat prov med Reacts serverrenderare godkänt. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–587 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 9374f1c4 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Bolagsbyte, SIE och blandad last](slutprov-omgang-135.md).

F70 och F17 i PR 31. Fortsätt till arbetsytan efter sparat bolagsval utan en ny skrivning. Sena flikkontroller avbryts. SIE-exportens kontroll av ändrade ingående saldon omfattar nu fel under sidläsningen. F09, F17 och F70 mättes tillsammans med 50 inloggade användare lokalt.

450 riktade enhetstester och 81 PostgreSQL-tester i fjorton sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Separat prov av kundlistans innehåll och lokalt Next-bygge godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–586 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med aacfdac3 den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Bankgiro, decimaler och jämförelseår](slutprov-omgang-134.md).

Å1 i PR 31. Bankgiro som inväntar leverantören ska inte köpas igen. Nio lokala köpfall täcker alla sex grundabonnemang och åtta tillägg. Å3 bevarar decimaltecken vid tangentbordsinmatning. Å4 visar avstämning för ingående tillgångar separat i PDF och iXBRL.

1018 riktade enhetstester och 172 PostgreSQL-tester i tio sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Nio kombinationer av basabonnemang och tillägg prövades med lokalt signerade besked. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–586 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 752635dd den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Provtid, tillägg och avrundning](slutprov-omgang-133.md).

Å1 i PR 31. Alla 15 testpriser stämde. Stripe tog inte ut moms i de 20 fakturaförhandsvisningarna. Två testabonnemang avslutades. Lokal uppspelning gav rätt användargräns. Å3 förklarar omräkning till tolv månader. Å4 visar avrundningsdifferens i tillgångsnoten för PDF och iXBRL och bevarar kontrollen på öresnivå.

904 riktade enhetstester och 164 PostgreSQL-tester i tio sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Katalogproven gav 23 verifierade rader och tre återställda transaktioner. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–586 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 6fa9039a den 31 december 2026

**311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sex öppna fynd och externa kontroller](slutprov.md) och [Dubbelbetalning, återbetalning och koncernstorlek](slutprov-omgang-132.md).

KÖP-6 lokalt verifierad i PR 31. Två betalda kassor och en återbetalning i Stripe-testläge. Händelserna gav samma saldo och ett aktivt köp vid lokal omvänd uppspelning. 586 rättar äldre misslyckanden efter ny återbetalning. Å3 kräver komplettering vid motstridig koncernstorlek före eliminering. Å1 har fortsatt köpstopp.

901 riktade enhetstester och 163 PostgreSQL-tester i tio PG-sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister godkända. Två genomförda Stripe-testbetalningar och en full återbetalning stämde mot lokala saldon efter omvänd uppspelning. Direkt webhookleverans och webbläsarretur återstår under Å1.

Se docs/audits/system/slutprov.md för sex öppna fynd och externa kontroller. Verifiera Å1 från appens kassa till leverans, moms, direkt webhook och retur i separat testmiljö. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–586 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med ee545363 den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Betalning, jämförelseår, byrå och filhantering](slutprov-omgang-131.md).

Å1, Å4, BET-8, KÖP-6, F17 och F70 i PR 31. Valutakontroll i kassan och fakturauppslag efter Stripe Basil. Sparade jämförelsedatum och tydligare perioder för K2. Kontroll av byråkundantal per grupp. SIE-knappen visar väntan och fel. Bankimport visar fel vid bekräftelse och rensar kolumnval för nästa fil.

1 247 riktade tester i 46 filer passerade. Delsviterna ingår i totalsiffran. Typkontroll, ESLint på ändrade filer, projektkontroller och bygge av 365 sidor passerade. Chromium på ee545363 visade fel och återhämtning för banklistan, avgränsade kolumnval till rätt fil och hämtade SIE-filen på 66 809 ms med samma 14 588 971 jämförda byte. Bankimportens svar simulerades. SIE-exporten gick mot lokal PostgreSQL.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–585 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med f76aef5c den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [SIE, företagsbyten och svarstider](slutprov-omgang-130.md).

Å1, F09, F17 och F70 i PR 31. SIE hämtar nycklar före avgränsade detaljfrågor och kontrollerar identitet och nummer. Företagsprofil delas under en rendering. Hälsa och priser har tidsgräns även om avbrott ignoreras.

579 tester i 49 filer passerade. Separat volymkörning med SIE_VOLUME_ROWS=100000 gav 25 godkända tester. Den inloggade exporten av 100 000 verifikationer och 300 000 rader gav en byteidentisk PC8-fil på 14 589 062 byte. Tolv av tolv företagsbyten efter ändringen tog högst tre sekunder. Typkontroll, ESLint på ändrade filer, projektkontroller och bygge av 365 sidor passerade. Lastproven gäller den lokala miljön.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–585 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med b81599be den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [K2-noter och sparad resultatdisposition](slutprov-omgang-129.md).

Å4 i PR 31. Aktiekapital, förfall efter fem år och resultatdisposition visas i hela kronor. Ett tidigare genererat förslag som avviker från det godkända stoppas vid slutexport. Den aktuella texten kan jämföras och väljas före sparning. Stripe saknar testleverans och Railway visar bara produktion.

514 tester i 29 filer passerade. Chromium vid 390 och 1 280 px provade K2-val och jämförelse av resultatdisposition i isolerade formulär. Förhandsvisning, låst formulär, tangentbordsval, belopp och utebliven automatisk sparning kontrollerades. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. Kör `python3 tests/audit/forms.py formsars3 formsdisposition` för formulärproven.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–585 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med c893be7e den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Kundfordringar, K2 och återbetalningar](slutprov-omgang-128.md).

F17, Å3, Å4 och KÖP-6 i PR 31. Översikten räknar kundfordringar över flera sidor och skiljer förfallna belopp från samtliga obetalda. Koncernens personalunderlag jämförs med moderbolagets. K2-noten bevarar ören och kontrolleras mot båda årens belopp. Försenade Stripe-besked om en misslyckad återbetalning hanteras i ny migrering.

490 tester av årsredovisning, formella rapporter och iXBRL i 28 filer, 18 tester av översikt och betalningsurval samt 115 PostgreSQL-tester i fem köpsviter passerade. Beloppen i anläggningsnoten har provats i PDF och iXBRL i hela kronor. ESLint för ändrade filer och projektkontroller passerade. Registret omfattar 585 migreringar.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–585 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 2b4e90ae den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Bokslut efter import och avstämning över årsskiftet](slutprov-omgang-127.md).

Å4 i PR 31. Bokslut stoppas när tidigare saldon annars skulle utelämnas vid stängning. Avstämningar räknar överförda saldon en gång. Omföring utan utdelning provades i Chromium med engångsköp och abonnemang mot lokal PostgreSQL.

56 av 56 riktade PostgreSQL-prov i sex filer passerade. Testdatabasen verifierade 584 migreringsfiler. Båda inloggade Chromiumproven klarade avbryt, bekräftelse, kontroll av verifikationsrader och omläsning av huvudbokssaldot. Bygget genererade 365 av 365 sidor och rutter. ESLint och projektkontroller passerade.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581–584 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Stäm av tidigare stängda år, ingående balanser och historiska avstämningar mot företagsunderlag. Kontrollera rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 49424151 den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Omföring utan utdelning](slutprov-omgang-126.md).

Å4 i PR 31. Bokslutet erbjuder granskning och bekräftelse av en omföring mellan 2099 och 2098 vid verifierad ingående balans. Vinst och förlust provades med engångsköp och abonnemang. Samtidiga försök gav en enda bokning.

22 av 22 PostgreSQL-prov av bokslut och 94 av 94 riktade enhetsprov, däribland 32 nya API-prov, godkändes. Chromiumprovet med simulerade svar, typkontroll, ESLint på ändrade filer samt projektkontroller passerade. Testdatabasen verifierade 582 migreringsfiler.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migreringarna 581 och 582 är endast körda i test. Inga produktionsändringar, skarpa betalningar eller inlämningar. Kontrollera även importerad IB utan länk, rättelser efter omföring och motsatta tecken vid avrundning.

## Tidigare verifiering till och med 45c7ebc0 den 31 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Två bokslut, K2 och samtidig bokföring](slutprov-omgang-125.md).

Å4 och F17 i PR 31. Stängning stoppas när ingående resultat ligger kvar på 2099 i provade AB-perioder. K2 jämför tillgängliga ören före avrundning. En sen bokföring stoppade SIE-exporten och ett nytt försök gav alla 365 rader.

19 av 19 prov av bokslutsstängning och 474 av 474 rapportprov i 27 filer passerade. Migreringskontrollen i lokal PostgreSQL verifierade 581 filer. ESLint på berörda filer och projektkontroller passerade. Båda SIE-omproven gav fullständiga filer efter ett kontrollerat stopp.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Migrering 581 är endast körd lokalt. Inga produktionsändringar, skarpa betalningar eller inlämningar. Kontrollera även ingående saldo utan kopplad IB, omföring utan utdelning, motsatta tecken vid avrundning samt återöppning.

## Tidigare verifiering till och med ac5e1a4d den 30 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Eget kapital, återbetalningar och samtidiga ändringar](slutprov-omgang-124.md).

Å4, KÖP-6, F17 och F70 i PR 31. Historisk avstämning kontrolleras på öret. K2 kan återanvända en verifierad bokförd omföring. Bekräftad full återbetalning av extraköp kvitteras. Sen kontoändring stoppar SIE-export. Alla 282 listläsningar klarades. Inget av tolv företagsbyten nådde tre sekunder.

Bygget av 2a4432da skapade 365 av 365 sidor och rutter. 8 993 av 8 993 enhetsprov i 684 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. På den senare koden passerade 146 riktade årsredovisningsprov och 74 webhookprov. GitHub verifierade ac5e1a4d med 1 097 av 1 097 PostgreSQL-prov i 170 filer. Lastproven kördes lokalt på en delad maskin. Inga nya migreringar. Inga skarpa betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller produktionsändringar i denna omgång. Extern Stripe-avstämning och bolagsspecifika underlag återstår. En stängning utan bokförd omföring kräver separat kontroll. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 6a1dd735 den 30 december 2026

**310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [sju öppna fynd och externa kontroller](slutprov.md) och [Eget kapital, kontonamn och svarstider](slutprov-omgang-123.md).

R3, Å3, Å4, F09, F17 och F70. Årsredovisningens uppgifter om eget kapital första året och saknade kontonamn vid SIE-export och återimport. Förhämtningar vid byte mätta i två webbläsare. Lokalt lastprov med en och tre serverprocesser.

Bygget av 6a1dd735 skapade 365 av 365 sidor och rutter. 8 945 av 8 945 enhetsprov i 681 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 1 091 av 1 091 separata PostgreSQL-prov godkända. Lastproven kördes lokalt på en delad maskin. Produktionsdatabasen har 580 verifierade migreringsposter. Inga skarpa betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för sju öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar eller inlämningar. Produktionsdatabasen uppdaterades med uttryckligt godkännande. En betalningskonflikt på ett basavtal kräver manuell avstämning i Stripe. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Stripe-testkontot saknar skatteregistrering. Kassaregistret var tomt vid läsning i omgång 121. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Kontrollera likvidationsstatus med företaget och låt likvidatorn hantera eventuell likvidation. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. R3 avstämd i produktion med 580 av 580 kontrollsummor och 108 av 108 registerrader. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 2023782e den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [Årsredovisning, export och kundbyten](slutprov-omgang-122.md).

Å3, Å4, F09, F17 och F70. K2-kontroll av jämförelsetal för första året, nya prov av SIE vid ändring, avbrutna företagsbyten och sex förenklade uppslag på startsidan. Ny lokal lastmätning vid en, tio och 50 samtidiga användare.

Bygget av 2023782e skapade 365 av 365 sidor och rutter. 8 923 av 8 923 enhetsprov i 680 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. Lastproven kördes lokalt på en delad maskin. Inga skarpa betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. En betalningskonflikt på ett basavtal kräver manuell avstämning i Stripe. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Stripe-testkontot saknar skatteregistrering. Kassaregistret var tomt vid läsning i omgång 121. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Kontrollera likvidationsstatus med företaget och låt likvidatorn hantera eventuell likvidation. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 6314f0af den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [Betalningsbesked och tillägg](slutprov-omgang-121.md).

Å1, KÖP-6 och R3. Migration 580 hindrar en äldre kassalänk från att ersätta ett senare abonnemang. Den måste vara installerad före appen i testmiljön. Migration 579 skyddar bekräftad betalningsstatus och särredovisar tidpunkten för lyckad återbetalning. Nya kontroller för kassa, planbyte, uppsägning, tillägg och omleverans av Stripe-händelser. Sju testpriser jämförda och åtta tillägg provade lokalt.

Bygget av 6314f0af skapade 365 av 365 sidor och rutter. 8 894 av 8 894 enhetsprov i 679 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 99 PostgreSQL-prov i åtta filer godkändes med migration 580 inklusive kompletterande testfall. De åtta lokala tilläggsproven kördes i en transaktion som rullades tillbaka. Bygget varnade för saknade nycklar för bank- och AI-tillägg. Extern funktion hos dessa tjänster ingick inte i byggprovet. Supabase och Stripe lästes utan ändringar. Inga betalningar, inlämningar eller produktionsändringar.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. En betalningskonflikt på ett basavtal kräver manuell avstämning i Stripe. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Stripe-testkontot saknar skatteregistrering. Kassaregistret var tomt vid läsning. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Kontrollera likvidationsstatus med företaget och låt likvidatorn hantera eventuell likvidation. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 2c509884 den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [Likvidation i årsredovisningen](slutprov-omgang-120.md).

Å3 och Å4. Likvidation per årsredovisning visas i PDF och iXBRL vid ja. Ett obesvarat besked eller ja spärrar ny slutversion. Vid likvidation erbjuder Nordklart bara utkast och upplyser om detta före köp. Migration 578 provad lokalt.

Bygget av 2c509884 skapade 365 av 365 sidor och rutter. 8 837 av 8 837 enhetsprov i 679 filer godkändes. Typkontroll och projektkontroller passerade. ESLint gav inga fel och en befintlig varning om console.warn i version-service.ts. Samtliga 55 PostgreSQL-prov i tio filer godkändes. Chromium-proven av årsredovisningen passerade vid 390 och 1 280 pixlar med simulerade API-svar. Migration 578 provades i en lokal PostgreSQL-instans. Inga produktionsändringar, betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Kontrollera likvidationsstatus med företaget och låt likvidatorn hantera eventuell likvidation. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med d845b03a den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [Årsval och årsredovisning](slutprov-omgang-119.md).

Å3 och Å4. Engångsköp använder sparat regelverk och köpstatus vid samma manuella datum. Soliditet avrundas med heltalsberäkning. PDF och iXBRL har provats med jämförelseår, företagsuppgifter, kontrollbalansräkning och fritext med radbrytningar.

Bygget av d845b03a skapade 365 av 365 sidor och rutter. 8 813 av 8 813 enhetsprov i 678 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 16 av 16 lokala Chromium-fall för årsval och köp passerade. Kontrollerna av PDF och iXBRL omfattar syntetiska underlag. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med b7e4ad20 den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [Kundbyten och avbrott](slutprov-omgang-118.md).

F70 och F17. Bolagsval och åtkomst läses parallellt vid kundbyte och på startsidan när webbläsaren har ett bolags-ID. Databasens val avgör. Två räknare delas inom en serverrendering och kontrollen av om det finns bokförda verifikationer hämtar högst ett ID.

Bygget av b7e4ad20 skapade 365 av 365 sidor och rutter. 8 798 av 8 798 enhetsprov i 678 filer, typkontroll, ESLint på ändrade filer och projektkontroller passerade. 282 av 282 listprov, 12 av 12 kundbyten och sex av sex simulerade avbrott gav rätt resultat. Inget byte klarade tre sekunder. Fyra av fyra SIE-filer med 1 502 konton stämde. Bank- och AI-tjänster var inte konfigurerade lokalt. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med b49e54f6 den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [SIE-export och samtidiga kundbyten](slutprov-omgang-117.md).

F17 och F70. SIE tar med använda inaktiverade konton, kostnadsställen och projekt. Jämförelseårets resultat läses parallellt med ingående balans. Komplett export mätt med 100 000 verifikationer föregående år och vid samtidiga kundbyten.

Bygget av b49e54f6 skapade 365 av 365 sidor och rutter. 8 780 av 8 780 enhetsprov i 678 filer, typkontroll, ESLint på ändrade filer och projektkontroller passerade. 23 SIE-filer kontrollerades före och efter ändringen. Medianen för fyra upprepade exporter per version sjönk från 14,19 till 6,95 sekunder. Efter ändringen klarades 282 av 282 listkontroller och 12 av 12 kundbyten, men inget byte klarade tre sekunder. Bank- och AI-tjänster var inte konfigurerade lokalt. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med c827ade9 den 30 december 2026

**309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [åtta öppna fynd och externa kontroller](slutprov.md) och [bokslutsstopp och lucka i migreringshistoriken](slutprov-omgang-116.md).

Å2 är lokalt verifierad. Skattekontrollen ensam gav differens när förberedd justering räknades in. Den andra feltypen gäller funktionsuppslag vid valutaomvärdering. För R3 stoppar migreringsverktyget automatisk körning vid luckor. Alla 493 registrerade kontrollsummor matchar.

Lokalt verifierades migreringsverktyget mot en tom databas, en testliggare med lucka, 493 poster från basen och en komplett liggare med 577 poster. I luckprovet bevarades 108 av 108 rader. Registerprovet kördes med återställning. 36 av 36 riktade PostgreSQL-prov, typkontroll, ESLint på ändrade skript och projektkontroller passerade. Applikationskoden är oförändrad sedan ad3ecded där 8 777 enhetsprov och bygget med 365 sidor och rutter passerade. Ingen produktionsändring eller ny migrering.

Se docs/audits/system/slutprov.md för åtta öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, R3 mot historiska loggar och F09 med separat lastgenerator. Mät F17 och F70 i driftslik testmiljö med läsningar och skrivningar.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Förhandsgranskningens ID vid SIE-stoppet är rekonstruerat, inte sparat i felraden. Registeravvikelsen R3 kräver driftsättningsunderlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med ad3ecded den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [bokslutskvittenser, revisionsplikt och årsredovisning](slutprov-omgang-115.md).

Å2, Å3 och Å4. Bekräftat bokslut behåller sin status vid avbruten läsning. Avvikande antal anställda för samma koncern och år kräver avstämning. Årsrubriker upprepas på följande PDF-sidor. Omföring, tillskott, återbetalning och flera utdelningar rättade i iXBRL.

Bygget av ad3ecded skapade 365 av 365 sidor och rutter. 8 777 av 8 777 enhetstester i 678 filer samt typkontroll, ESLint på ändrade filer och projektkontroller passerade. 60 av 60 riktade PostgreSQL-prov och omprov av 13 med stärkt kvittenskontroll godkända. Alla åtta lokala Chromium-fall för regelval och de båda köpvägarna passerade. Inga nya migreringar eller ändringar i drift. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp och registeravvikelser behöver kontrolleras mot ursprungliga underlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 162f7d7f den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [kassalänkar, avtalspriser och återbetalningar](slutprov-omgang-114.md).

Å1 och KÖP-6. Befintlig bokföringsåtkomst kontrolleras på nytt vid köp. Öppna länkar med ofullständiga momsvillkor lämnas inte tillbaka. Avtalspris och moms visas även när kassan spärrats. Sena återbetalningsbesked prövades mot nytt köp.

Bygget av 162f7d7f skapade 365 av 365 sidor och rutter. 8 751 av 8 751 enhetstester i 678 filer samt typkontroll, ESLint på ändrade filer och projektkontroller passerade. 70 riktade PostgreSQL-prov godkända. Sju testpriser stämde mot Supabase, sju lokala omspelningar och sju bindningar i återställd testtransaktion godkända. Alla sju kassor var obetalda. Ingen ändring i drift eller ny migrering. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. De sju huvudplanerna och åtta tillägg saknar prisreferens och produktens skattekod. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp och registeravvikelser behöver kontrolleras mot ursprungliga underlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med b9a18f50 den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [samtidiga bolagsval och mätning vid sparande](slutprov-omgang-113.md).

F70 och F17. Osäkra läsningar stoppas innan ett standardbolag kan ersätta ett sparat val. En samtidig ändring skyddas med villkor vid skrivningen. Kundlistan läser menyuppgifter parallellt med inställningar. Klassificerade fel vid sparande kan jämföras med lokala gatewaytider.

Bygget av b9a18f50 skapade 365 av 365 sidor och rutter. 8 701 av 8 701 enhetstester i 678 filer, typkontroll, ESLint och projektkontroller passerade. Sex lokala prov av val, avbrott och samtidighet samt fyra avbrottsfall i Chromium godkändes. Alla 2 976 läsningar hade rätt innehåll. Vid last lyckades 10 av 12 kundbyten med standardinställning och 12 av 12 med längre anslutningstid. Inget klarade tre sekunder. Två transportfel i standardserien. Alla 250 användare återställdes. Inga migreringar, produktionsändringar, skarpa betalningar eller inlämningar. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. Nordklart saknar sju prisreferenser. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp och registeravvikelser behöver kontrolleras mot ursprungliga underlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med c4645934 den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [kundbyte efter avbrott och väntetider](slutprov-omgang-112.md).

F70 och F17. Osäkert svar vid kundbyte följs av en läsning av den sparade preferensen. Ingen automatisk upprepning av skrivningen. Bolagsval mäts med separata tider för sex lokala anrop och samma läsbelastning i båda riktningarna.

Bygget av c4645934 skapade 365 av 365 sidor och rutter. 8 656 av 8 656 enhetstester i 676 filer, typkontroll, ESLint och projektkontroller passerade. Fyra avbrottsfall i Chromium godkändes. Alla 1 488 samtidiga läsningar över sex serier godkändes för innehåll. 11 av 12 kundbyten under last lyckades och inget klarade tre sekunder. Ett återbyte gav 503. Alla 250 syntetiska användare återställdes efter ett separat nytt försök. Ingen migrering ändrades. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte. Inga produktionsändringar, skarpa betalningar eller inlämningar.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. Nordklart saknar sju prisreferenser. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp och registeravvikelser behöver kontrolleras mot ursprungliga underlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med e523c421 den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [resultatdisposition och migrationshistorik](slutprov-omgang-111.md).

Å4 har nya kontroller av resultatdisposition i PDF och iXBRL. Sparade belopp stäms av i ören, fri överkursfond särredovisas och tomt styrelseförslag stoppar slutversion. R3 har nio matchande kontrollsummor för tio utvalda filer och en kvarstående lucka. Lokalt registerprov återskapade textavvikelsen med tre ändrade XML-element.

Bygget av e523c421 skapade 364 av 364 sidor och rutter. 8 633 av 8 633 enhetstester i 675 filer, typkontroll, ESLint och projektkontroller passerade. Där ingår 13 riktade prov av resultatdisposition. Lokalt registerprov i PostgreSQL med återställning passerade. Ingen migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. De tjänsterna verifierades inte. Inga skarpa betalningar, inlämningar eller driftändringar genomfördes.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. Nordklart saknar sju prisreferenser. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp och registeravvikelser behöver kontrolleras mot ursprungliga underlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med f2484bfd den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [regelval före köp och byte av regelverk](slutprov-omgang-110.md).

Å3 har utökat omprov i båda köpsätten. K2-bedömningen går att hämta före köp. Engångskassan sparar årets beslut på reservationen utan ekonomiska svar. En äldre version utan årsval eller byte av regelverk i årsredovisningen kräver ny bekräftelse.

Bygget av f2484bfd skapade 364 av 364 sidor och rutter. Typkontroll, ESLint och projektkontroller passerade. Vid omprov godkändes 8 620 av 8 620 enhetstester i 674 filer. Nio miljöberoende prov rättades och passerade med och utan lokal Supabase-konfiguration. Chromium klarade 8 av 8 fall. Fem riktade PostgreSQL-prov passerade. Ingen migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. Externa tjänster verifierades inte i denna körning.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Ett ändrat beslut stänger inte en redan utdelad betalningslänk. Nordklart saknar sju prisreferenser. Momsregistrering och äldre reservationer behöver stämmas av. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp och registeravvikelser behöver kontrolleras mot ursprungliga underlag. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 710b1e94 den 30 december 2026

**308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [nio öppna fynd och externa kontroller](slutprov.md) och [frågetider, kundbyten och avstämning av två års belopp](slutprov-omgang-109.md).

R5 är lokalt verifierad som utredning i arbete 6.05. Tre mätfönster omfattade 37 138 anrop på översta nivån och inga nya temporära databasbyte. Inget underlag för index- eller minnesändring. Driftens historiska skrivningar är inte förklarade. F17 och F70 har tider för både bolagsval och startsida. Å1 saknar fortfarande sju prisreferenser. Å4 har utökad kontroll av PDF och iXBRL för två år och båda köpformerna.

Applikationskod och migreringar är oförändrade sedan e38d5894. I omgång 109 passerade 19 riktade dokumentprov och 141 regel- och rapportprov med delvis överlappande urval, två prov av statistikjämförelsen, typkontroll, ESLint och projektkontroller. 744 av 744 läsningar och tolv av tolv kundbyten lyckades. Medianen för de sex första bytena var 16,87 sekunder. Inget klarade tre sekunder. Föregående fullständiga enhetssvit gav 8 592 av 8 592 och bygget 364 av 364 i omgång 108.

Se docs/audits/system/slutprov.md för nio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. Revisorns hänvisning och revisionsberättelse hanteras utanför Nordklart. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med e38d5894 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [tilläggsköp, återöppning, K2 och flerårsöversikt](slutprov-omgang-108.md).

Å1 och KÖP-6 begränsar nya tilläggslänkar vid periodslut. Å2 har kontroller av kvittenser för stängning och återöppning. Å3 hindrar att belopp jämförs med fel gränsvärden när koncernens beräkningsmetod ändras. Å4 behåller saknade jämförelseår i rätt kolumn och avrundar negativ soliditet konsekvent.

Bygget av e38d5894 skapade 364 av 364 sidor och rutter. 8 592 av 8 592 enhetstester i 673 filer, typkontroll, ESLint och projektkontroller passerade. 19 av 19 riktade PostgreSQL-prov passerade. Ingen SQL-migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Chromium kontrollerade köpformulären och årsredovisningssidan, inklusive kvittensprovet i 6dc9c41f. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. Dessa integrationer prövades inte externt.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. Revisorns hänvisning och revisionsberättelse hanteras utanför Nordklart. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 8de36b6e den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [listfel, byråuppslag och kundbyten](slutprov-omgang-107.md).

F17 skiljer tillfälliga läsfel från databasundantag för kontoplan, verifikationer och leverantörsfakturor. För F70 delar kundlistan och båda layouterna medlemsuppslag inom samma sidvisning. Det går att försöka igen när byråuppgifter saknas på grund av fel. Fördröjda och avbrutna byten mäts per steg utan kunduppgifter.

Slutbygget 8de36b6e skapade 364 av 364 sidor och rutter. 8 540 av 8 540 enhetstester i 670 filer, typkontroll, ESLint och projektkontroller passerade. Testmiljön uppdaterades i 83fce224. Samtliga 33 avbrottsprov gav förväntat resultat. Under last passerade 744 läsningar och tolv byten, men inget första byte klarade tre sekunder. Ingen SQL ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. Revisorns hänvisning och revisionsberättelse hanteras utanför Nordklart. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 65b88689 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [tjänsteavbrott, tilläggsköp och noter](slutprov-omgang-106.md).

F17 och F70 har omprov av avbrutna användaruppslag och tjänsteläsningar. SIE och bokslut skiljer ofullständigt besked från saknad åtkomst. Å1 och KÖP-6 följer upp öppna tilläggslänkar. Trafexa Nordic AB i testläge hade sju matchande priser, sju obetalda kassor och inga registreringar i Stripe Tax. Å4 har lokala omprov av noter vid nollsummeringar och periodnamn.

Slutbygget 65b88689 skapade 364 av 364 sidor och rutter. Alla 8 498 enhetstester i 668 filer passerade. Typkontroll, ESLint och projektkontroller passerade. Ingen SQL ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken och fyra simulerade fel vid databasläsning omprovades. Alla 15 avbrottsprov gav förväntat svar. Under blandad last godkändes 739 av 744 läsningar och åtta av tio påbörjade byten. Fyra HTTP 500, en ofullständig kundlista och två misslyckade byten kvarstår. Ingen av de sex första växlingarna klarade tre sekunder.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. Revisorns hänvisning och revisionsberättelse hanteras utanför Nordklart. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 1c028969 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [kundval, prisbesked och jämförelseår](slutprov-omgang-105.md).

F17 och F70 har lokala omprov av kundval utan omrendering av listan. Å1 förtydligar befintligt och kommande pris, planbyte, provtid och uppsägning. Å4 kontrollerar jämförelseperioden även när motposter ger noll i netto.

Slutbygget 11b8a488 skapade 364 av 364 sidor och rutter. 8 434 av 8 434 enhetsprov i 668 filer passerade. Typkontroll, ESLint och projektkontroller passerade. Inga SQL-ändringar. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken och fyra avbrutna databasuppslag omprovades. Vid fyra kundbyten minskade antalet läsningar av kundöversikten från åtta till fyra. Under samtidig last gav 742 av 744 läsningar rätt innehåll på slutversionen. Två gav HTTP 503. Ett av elva påbörjade kundbyten nådde inte startsidan inom 90 sekunder. Se slutprov-omgang-105.md.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. Revisorns hänvisning och revisionsberättelse hanteras utanför Nordklart. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med e66a1055 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [kundbyten, köp och revisor](slutprov-omgang-104.md).

F17 och F70 har lokala omprov av sidomeny, kundbyten och startsidans rapporter. Å1 visar provtid och moms enligt beställningen och förklarar köpstopp. Å3 tar hänsyn till frivillig revision och kräver en avgjord bedömning när ett svar saknas.

Slutbygget e66a1055 skapade 363 av 363 sidor. 8 385 av 8 385 enhetsprov i 667 filer passerade. Typkontroll och projektkontroller passerade. ESLint gav tre tidigare konsolvarningar och inga fel. Inga SQL-ändringar i denna omgång. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken, fyra avbrutna databasuppslag och fyra API-vyer med simulerat tjänsteavbrott provades lokalt. Sista serien gav 248 av 248 godkända läsningar men de första kundbytena tog 20,22 och 21,11 sekunder. Se slutprov-omgang-104.md.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. Revisorns hänvisning och revisionsberättelse hanteras utanför Nordklart. Bolagsverkets filkrav är inte verifierade. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 9d166c7c den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [kundbyten, dubbelbetalningar och K3](slutprov-omgang-103.md).

F17 och F70 stämmer av kundkopplingar mellan två läsningar och delar uppslag inom en och samma rendering. Å3 frågar efter historik vid direkt K3-val. Å4 har skärpt K3-kontroll av historik och jämförelsetal. KÖP-6 och Å1 har omprov av dubbla betalningar, delåterbetalningar och köpstopp med migration 577.

Slutbygget 9d166c7c skapade 363 av 363 sidor. 8 323 av 8 323 enhetsprov i 665 filer passerade. 1 066 av 1 066 PostgreSQL-prov i 166 filer passerade med 577 migreringar vid 75f06610. Inga efterföljande SQL-ändringar. Typkontroll och projektkontroller passerade på 1b30f1ed. Lint och kategoriprovet för det efterföljande mätverktyget passerade också. Sex prislänkar, fem skärmbredder och två simulerade sessionsavbrott kontrollerades igen i slutbygget. Lastproven på 27ee7c55 gav 748 av 750 kompletta kundvyer och 750 av 750 blandade svar. Extraprovet gav 250 av 250 i vardera gruppen. Kundbyten under samtidig last tog 35 och 36 sekunder. Se slutprov-omgang-103.md.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 0fefca89 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [bolagslistor, rättelser och fakturabesked](slutprov-omgang-102.md).

F17 och F70 har separata frågor för ett och flera bolag samt entydig sortering efter migration 576. 50 203 rader stämde före och efter. Å4 och F65 följer avskrivningar, vändningar och ersättningar från rapport till försäljning med migration 574. Å1 och KÖP-6 har omprov av förhandsbesked, rabatter och misslyckad momsberäkning.

Bygget d5cd99ac skapade 363 av 363 sidor. 8 290 av 8 290 enhetsprov i 664 filer passerade på samma version. Efter datumkontrollen i d3c87e71 passerade 361 av 361 riktade prov i 27 filer, typkontroll och lint. Slutversionen 0fefca89 klarade projektkontrollerna och 1 061 av 1 061 PostgreSQL-prov i 164 filer med 576 migreringar i den lokala kopian. Sex prislänkar, fyra avbrutna databasuppslag och fyra kundbyten verifierades i det byggda gränssnittet. Med slutlig SQL var 750 av 750 kundvyer kompletta och 750 av 750 blandade anrop korrekta. Vid ytterligare 248 samtidiga anrop tog kundbyten 11 respektive 22 sekunder. Tidsmålen kvarstår. Se slutprov-omgang-102.md.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 559362cf den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [köp, avskrivningar och fullständiga kundlistor](slutprov-omgang-101.md).

Å1 och KÖP-6 stämmer av nya kassasessioner mot erbjudna belopp och provtid med migration 572. Å4 prövar omsättning före avrundning och hämtar avskrivningar från planer med bokförda verifikat. F17 och F70 har omförsök vid två läsuppslag och separata kontroller av tabell och väljare. Å2 och R3 har ny dokumentation av versionshistoriken.

Bygget 559362cf skapade 363 av 363 sidor. 8 264 av 8 264 enhetsprov i 662 filer och 1 056 av 1 056 PostgreSQL-prov i 163 filer passerade med 572 migrationer i den lokala databasen. Typkontroll och projektkontroller passerade. Efter borttagning av en oanvänd testimport passerade lint och båda berörda proven igen. Sex lokala prislänkar, fyra avbrutna databasuppslag och fyra kundbyten vid 390 och 1 440 pixlar gav rätt innehåll. Kundvyn var komplett i 719 av 750 fall, blandade anrop i 750 av 750. Två kundbyten med 248 övriga anrop tog 32 och 34 sekunder. Tidsmålen missades. Se slutprov-omgang-101.md.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Avtalspriser, momsregistrering och äldre reservationer behöver separat avstämning. K3 är ett utkast. Historiska stopp, registeravvikelse och temporära skrivningar saknar fullständig förklaring. Lastgenerator och server delade maskin.

## Tidigare verifiering till och med 3859e7a2 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [årsval, köp, K2 och byrålast](slutprov-omgang-100.md).

Å3 läser sparat regelverk per år före företagsstandarden. Å4 har nya öreskontroller och versionsmärkt K2-beräkning. Å1 visar samma belopp och valuta i prislista och registrering. Migration 571 för KÖP-6 bevarar ett senare köp vid korrigering av en äldre betalning. F17 och F70 har mindre svarsdata och omprov av kundbyten under samtidig last. Företagsformen i layouten kommer från företagsregistret även om inställningar saknas.

Slutbygget bb3c5cf4 skapade 363 av 363 sidor. 8 247 av 8 247 enhetsprov i 661 filer och 1 033 av 1 033 PostgreSQL-prov i 162 filer passerade. Databasproven kördes på c655983f med 571 migrationer i den uppgraderade lokala kopian. Inga senare SQL-ändringar. Typkontroll, lint och projektkontroller passerade. Sex lokala prislänkar och fyra kundbyten omprovades efter sista appändringen. I föregående bygge gav 600 kundbyten rätt bolag. Av tre lastomgångar på nivå 250 gav blandad trafik 750 av 750 korrekta svar och enbart kundlistor 728 av 750. Tidsmålen missades. Se slutprov-omgang-100.md för versioner, mätvärden och externa begränsningar.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. BankID och myndighetsanslutningar behöver separata tjänsteprov. Å1 kräver moms- och avtalsunderlag. K3 är ett utkast. Lastgenerator och server delade maskin. R5 saknar historisk fördelning av temporära skrivningar.

## Tidigare verifiering till och med 440ae04 den 30 december 2026

**307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [tio öppna fynd och externa kontroller](slutprov.md) och [underskrift, skatteuppgifter, köp och byrå](slutprov-omgang-99.md).

F140 och F06 lokalt verifierade. Vyn för underskrift skiljer äldre och pågående bekräftelser från giltiga. Kommunlistan avvisar bland annat upprepade sidor och fel år. Å3 har en valfri prövning inför abonnemang. F17 och F70 har färre företagsfrågor, rättad synkronisering mellan flikar och inloggade omprov mot SQL.

Slutbygge 36e9fa0 med 363 av 363 sidor och 8 205 godkända enhetsprov i 660 filer. Syntetisk byggnyckel gav PGRST301 för prislistan. Typkontroll, projektkontroller och lint på berörda filer godkända. Nio riktade PostgreSQL-prov för underskrift. Båda lastserierna gav 826 av 826 korrekta svar. Vid 250 samtidiga kundlistor steg p95 från 58,8 till 62,9 sekunder. Blandad last fick lägre p95 för varje vy. Separat omprov av arbetslistan gav 100 118 saknade underlag på 249 ms mot tidigare 15 591 ms. Fyra kundbyten i slutbygget med rätt bolag och ingen ökning av temporära byte. Rapportens 112 hänvisningar öppnades utan nätanslutning vid både 390 och 1 280 pixlar.

Se docs/audits/system/slutprov.md för tio öppna fynd och externa kontroller. Stäm av Å1 och KÖP-6 med separat testkonto. Kontrollera Å3 och Å4 mot företagsunderlag, Å2 och R3 mot historiska loggar samt F09, F17 och F70 med separat lastgenerator.

Inga skarpa betalningar, inlämningar eller ändringar i drift. BankID och myndighetsanslutningar behöver separata tjänsteprov. Å1 kräver moms- och avtalsunderlag. K3 är ett utkast. Lastgenerator och server delade maskin. R5 saknar historisk fördelning av temporära skrivningar.

## Tidigare verifiering till och med 6ef7519 den 30 december 2026

**305 lokalt verifierade, 11 delvis verifierade och en blockerad. 12 återstår, varav en P0, nio P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [12 öppna fynd och externa kontroller](slutprov.md) och [årsredovisning, bokslut, köp och kundregister](slutprov-omgang-98.md).

F05 lokalt verifierat med omprov av kundändring och återläsning. Sen VIES-kontroll stoppas. Å4 har rättad K3-översikt och stopp vid otillräckliga jämförelsetal. KÖP-6 räknar inte obetalda beställningar som mottagna belopp. Revisionsloggen för Å2 visar en förberedd justering som träffar skattekontrollen.

På 0583019 passerade 8 189 av 8 189 enhetsprov i 658 filer och bygget genererade 363 av 363 sidor. Publika priser gick inte att hämta i den syntetiska byggmiljön. Därefter ändrades bara prov och underlag. Typkontroll, ESLint och projektkontroller passerade. 30 betalningsprov och sju bokslutsprov passerade i lokal PostgreSQL. Fem fältprov passerade i var och en av tre installationer med 570 migrationer. 286 tabeller och 1 049 733 rader gav samma kontrollsummor vid återläsning. Ett villkor med avvikande parenteser gav noll skillnader på 324 värdepar. PostgREST gav 77 av 77 i båda profilerna efter korrigering av testets förväntade sidstorlek. F09 gav 875 korrekta svar per körning men nådde inte tidsmålet i blandad 50-profil. Överlappande prov summeras inte.

Se docs/audits/system/slutprov.md för 12 återstående ID och separata driftvillkor. Prioritera Å1 och KÖP-6 med separat testkonto. Stäm av äldre obetalda sessioner före eventuell korrigering. För Å2 jämför kodversion med migrationsliggare och förhandsgranskning. För R5 jämför enkel databasvy med frågeräknare vid representativ last.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Å1 kräver moms- och avtalsunderlag. Stripe-kontolistan gav inget nytt verifierbart resultat. F05 behöver externa register- och leveransprov. K3 är ett utkast. Å2 saknar entydig historisk koppling till förhandsgranskning. F09 missade 500 ms med både en och tre serverprocesser.

## Tidigare verifiering till och med 1c5f654 den 30 december 2026

**304 lokalt verifierade, 12 delvis verifierade och en blockerad. 13 återstår, varav en P0, tio P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [13 öppna fynd och externa kontroller](slutprov.md) och [årshistorik, NE, kvittenser och last](slutprov-omgang-97.md).

Å3 kontrollerar även tidigare år utan länk. B7 och D2 klarade ursprungsfallen lokalt. KÖP-6 gav en behörighet vid dubbelköp med omvänd händelseordning. F09 isolerade upprepade tidsgränsfel vid blandad last. Språktexter levereras nu i cachebar klientkod.

På 2a72de5 passerade 8 151 av 8 151 enhetsprov i 657 filer. Bygget genererade 363 av 363 sidor. Publika priser gick inte att hämta i den syntetiska byggmiljön. På 1c5f654 efter en ändrad typ för barnkomponenten och motsvarande testanrop passerade tre riktade språkprov, typkontroll, ESLint och projektets skyddskontroller. På lokal PostgreSQL med 570 migrationer passerade 29 betalningsprov och ett separat återförsök efter negativt årsbesked. Sju statussteg passerade även i Chromium. F09 gav 0 fel av 600 svar efter ändring mot 75 före i blandad 50-profil. Hälsans p95 på 707–1 183 ms överskred målet 500 ms. Överlappande prov summeras inte.

Se docs/audits/system/slutprov.md för 13 återstående ID och separata driftvillkor. Prioritera moms och full testleverans Å1 samt dubbelbetalning i testläge KÖP-6. Behåll spärrar för ej godkänd slutexport och följ upp blandad last på skilda maskiner.

Inga skarpa betalningar, inlämningar eller ändringar i drift. B7 och D2 behöver oberoende NE-kontroll och v2-kvittenser före skarp användning. Å1 kräver moms- och avtalsunderlag. F09 mättes på delad maskin.

## Tidigare verifiering till och med 7f43570 den 30 december 2026

**302 lokalt verifierade, 14 delvis verifierade och en blockerad. 15 återstår, varav tre P0, tio P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [15 öppna fynd och externa kontroller](slutprov.md) och [lön, planbyte, periodregler och årsredovisning](slutprov-omgang-96.md).

F100, L1 och F101 verifierades från löneunderlag till fil eller spärr i Chromium. KÖP-8 visar avtalsperiod och misslyckad begäran. R4 validerades lokalt och äldre underhållskod lämnar nu periodregler orörda. Å4 skiljer händelser efter balansdagen från händelser under året i PDF och iXBRL.

På 02a9b57 passerade 8 124 av 8 124 enhetsprov i 656 filer. Därefter tillkom två kontrollfall inom löneprovet, en typkorrigering i rapportprovet och Playwright som utvecklingsberoende. Första isolerade bygget saknade Playwright. Efter rättning passerade 32 rapportprov, sex lönefall med Chromium i isolerad katalog, typkontroll och npm ci --dry-run. ESLint och projektets skyddskontroller godkända. Bygget på 7f43570 genererade 363 av 363 sidor. Den syntetiska miljön kunde inte hämta publika priser. Två riktade R4-prov godkända på lokal PostgreSQL med 570 migrationer. Överlappande prov summeras inte.

Se docs/audits/system/slutprov.md för 15 återstående ID och separata driftvillkor. Prioritera moms och full testleverans Å1, oberoende NE-kontroll B7 och v2-kvittenser D2. F100 och L1 behöver fortfarande externa P0-kontroller före skarp lön.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Lokal verifiering av F100, L1, F101, KÖP-8 och R4 lämnar externa prov kvar före respektive skarpt flöde. Dessa gäller historisk avstämning, bankens och Skatteverkets svar, faktiska avtal och fakturor samt formell validering i drift.

## Tidigare verifiering till och med 6eda49a den 30 december 2026

**297 lokalt verifierade, 19 delvis verifierade och en blockerad. 20 återstår, varav fem P0, 12 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 20 slutprov](slutprov.md) och [årsval, kvittens och NE](slutprov-omgang-95.md).

Å3 kontrollerar årsval i båda köpsätten. D2 kräver att Bolagsverkets kontrollsvar och kvittens hör till rätt företag och handling. B7 stämmer av R28 mot årets upphovsmannaintäkt och två jämförelseår. R32 och R46 har fler gränsprov.

Riktad körning under arbetet gav 1 026 godkända prov. Chromium godkände NE vid 390 och 1 280 px. På a48b9cc byggdes 363 av 363 sidor. Den simulerade miljön kunde inte hämta publika priser. Hela enhetssviten gav 8 119 av 8 120. MCP-beskrivningarna uppskattades till 36 053 token mot gränsen 36 000. Efter förkortning i 6eda49a passerade 335 av 335 prov i 34 filer för MCP och NE, inklusive storlekskontrollen. Gränsen ändrades inte. Hela sviten och bygget upprepades inte efter textändringen. Typkontroll och projektets skyddskontroller godkända. ESLint gav 17 varningar om oanvända namn och inga fel. Ingen ny databasändring.

Se docs/audits/system/slutprov.md för 20 återstående ID. Prioritera lönehistorik och bankfiler F100, signerat AGI-prov L1, moms och full testleverans Å1, oberoende NE-kontroll B7 och v2-kvittenser D2.

Inga skarpa betalningar, myndighetsinlämningar eller ändringar i drift. Kontoläsning i Stripe avbröts innan den gav svar. För KÖP-6 återstår prov med två testbetalningar och återbetalning. D2 behöver oberoende myndighetskvittenser. B7 behöver avstämning med verkligt underlag.

## Tidigare verifiering till och med bac9c72 den 30 december 2026

**297 lokalt verifierade, 19 delvis verifierade och en blockerad. 20 återstår, varav fem P0, 12 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 20 slutprov](slutprov.md) och [frister, K1, moms och stora listor](slutprov-omgang-94.md).

R2 har fått omprov med saknad frist och sen AGI-kvittens i migration 569. B8 har fått omprov av separat daterad K1-utskrift. Båda är lokalt verifierade. Å1 och KÖP-8 använder produktens momsval i nya prisutkast, beräknar bruttopris och stämmer av rapporterat netto efter rabatt. Migration 570 gäller nya obundna utkast. Å3 har rättad prövning av första året och K3-information. F17 och F70 hämtar hela listor vid lägre sidgräns. F05 kontrollerar 36 beslut mot PostgreSQL.

Enhetssviten på 235d49a gav 8 086 av 8 086 i 655 filer. Bygget på samma kod genererade 363 av 363 sidor. Den syntetiska miljön saknade flera externa inställningar och hämtningen av publika priser misslyckades. Därefter tillkom migration 570 och prov i bac9c72. PostgreSQL med 569 migrationer gav 1 021 av 1 021 och med 570 migrationer 1 022 av 1 022 i 161 filer. Båda lokala databaserna har nu 570 migrationer. Tio riktade prov gick igenom efter uppgradering av den första kopian. PostgreSQL och PostgREST gav 75 av 75 efter att jämförelsen för planbyte även tog med momssatsen. Fem riktade prov med korta sidor passerade. K1 och regelval provades i Chromium vid 390 och 1 280 px. ESLint för ändrade filer, typkontroll och projektets skyddskontroller godkända. Överlappande körningar summeras inte.

Se docs/audits/system/slutprov.md för 20 återstående ID. Prioritera lönehistorik och bankfiler F100, signerat AGI-prov L1, moms och full testleverans Å1, oberoende NE-kontroll B7 och v2-kvittenser D2.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Endast lokala migrationer 569 och 570. Bekräfta historisk omsättningsklass och orörda äldre AGI-frister samt verklig underskrift och arkivering av K1 separat. Befintliga prisversioner är oförändrade. Sju huvudpriser saknar senast kända kopplingar i drift och momsprovet i Stripe gav not_collecting.

## Tidigare verifiering till och med 0b660a1 den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 22 slutprov](slutprov.md) och [AGI, NE, K1, digitala handlingar och betalning](slutprov-omgang-90.md).

F100 och L1 stämmer av förmåner per AGI-ruta och mottagare. B7 och B8 kontrollerar avdrag, tecken, ören och samtliga bokslutsrader. D2 skiljer en separat revisionsberättelse från årsredovisningen. Å1 och KÖP-8 jämför Stripe-priset med vald plan före köp och byte.

Kodversion `5672b83` klarade 8 064 enhetstester i 654 filer och 74 lokala integrationsprov med PostgreSQL och PostgREST. Bygget genererade 363 av 363 statiska sidor. Prisuppslaget saknade svar med syntetisk konfiguration. Efter ändringen av betalningsvyn i `0b660a1` godkändes 154 riktade prov i sju filer. Typkontroll, ESLint på berörda filer och projektkontroller passerade. Ingen ny databasändring i denna omgång.

Se docs/audits/system/slutprov.md för 22 återstående ID. Prioritera lönehistorik och bankfiler F100, signerat AGI-prov L1, moms och full testleverans Å1, oberoende NE-kontroll B7 och v2-kvittenser D2.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Skrivskyddad summering 02.14 UTC saknade historiska AGI- och inlämningsrader. Sju huvuderbjudanden och åtta aktiva tillägg saknade Stripe-kopplingar. Tre ytterligare versioner tillhör arkiverade planer. Senast verifierade momsprovet gav not_collecting.

## Tidigare verifiering till och med 2e68b10 den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 22 slutprov](slutprov.md) och [skattekonto, SIE, årsredovisning och abonnemang](slutprov-omgang-84.md).

F06 stämmer av skattekontot även efter korta svar och använder svensk midnatt. Migration 568 skyddar mot dubbelkoppling. F17 räknar även konteringsrader i SIE, F70 läser hela bolagslistan och F111 delar kontovalet och F127/F142 tar bort dubbla momsrapporter efter rättelse. Å3, Å4 och F140 förtydligar K3, stoppar motstridig historik och skiljer intyget från utkast. KÖP-8 stoppar fel period vid sen uppsägning. Alla 317 fynd har spårbara filhänvisningar i båda beviskolumnerna.

Omprovet av kodversion `2e68b10` omfattade 7 998 av 7 998 godkända enhetsprov i 653 filer. PostgreSQL gav 1 017 av 1 017 godkända i 160 filer efter migration 568. Alla 73 integrationsprov godkändes med lokal PostgREST, liksom fyra särskilda prov med högst 350 rader per svar. Samtliga tolv webbläsarskript godkändes efter omprov av berörda vyer. Bygget med syntetisk konfiguration gav 363 av 363 statiska sidor. Prisuppslaget saknade svar i den miljön. Typkontroll och projektkontroller passerade. ESLint rapporterade tre befintliga varningar för fetchData i andra rapportvyer.

Se docs/audits/system/slutprov.md för 22 återstående ID. Prioritera historisk löneavstämning F100, AGI-kvittens L1, moms och leverans Å1, oberoende NE-kontroll B7 och v2-kvittenser D2.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Skrivskyddad summering 01.46 UTC gav noll kopplade skattekontorader. Upprepa dubblettkontrollen före installation av 568. Exakta sidantal ger ingen gemensam ögonblicksbild. Testpriserna hos Stripe saknar fortfarande verifierad moms och full leverans.

## Tidigare verifiering till och med 0201b81 den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 22 slutprov](slutprov.md) och [register, byråkö, svarstider och databashistorik](slutprov-omgang-80.md).

F17 och F70 stämmer av sidantal och unika nycklar för register, arkiv och byråkö. F09 avbryter ett fastnat databasprov efter två sekunder. R3 har tidslinje för enskild referens och lokalt återspelade migreringar. R5 skiljer själva mätningens temporära block från övriga frågor.

111 enhetsprov i 16 filer och 70 integrationsprov med PostgreSQL och PostgREST godkända. Separat omprov med 350 rader per svar gav alla 1 001 kunder och 1 001 banktransaktioner i ZIP. HTTP-provet gav 50 av 50 svar efter avbrott och 50 av 50 efter återhämtning. Typkontroll, ESLint på ändrad kod och check:guards godkända. Se docs/audits/system/slutprov-omgang-80.md.

Se docs/audits/system/slutprov.md för 22 återstående ID. Prioritera historisk avstämning av lön F100, AGI-kvittens L1, moms och fullföljt testköp Å1, individuellt NE-underlag B7 samt oberoende v2-kvitto D2.

Skrivskyddade produktionsavläsningar, inga betalningar eller inlämningar. Separat lastmaskin och representativ databas saknas. Räkning per sida garanterar inte en gemensam ögonblicksbild vid ändringar. För R3 behövs driftsättningsloggar och för R5 jämförbar verksamhetslast. Å1 kräver fortfarande momsprov.

## Tidigare verifiering till och med 035ed1b den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 22 slutprov](slutprov.md) och [intyg, lönefiler, VIES och Skatteverket](slutprov-omgang-78.md).

F140 stoppar felaktiga intyg i årsredovisningens PDF. F101 och F100 har gemensam bankdagskontroll för lönefiler. F05 kopplar VIES-svar till aktuellt nummer och kontrollerar föregående verifieringstidpunkt. F06 hanterar avstängd momsanslutning och ofullständigt skattekonto efter omförsök.

464 riktade enhetsprov i 43 filer och 69 lokala integrationsprov i PostgreSQL och PostgREST godkända. Typkontroll, ESLint på ändrade filer och check:guards godkända. Chromium omfattade företagsformulär, moms, skattekonto och lön. Tre VIES-svar med syntetiska nummer. Se docs/audits/system/slutprov-omgang-78.md.

Se docs/audits/system/slutprov.md för 22 återstående ID. Prioritera historisk avstämning av lön F100, AGI-kvittens L1, moms och fullföljt testköp Å1, individuellt NE-underlag B7 samt oberoende v2-kvitto D2.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Syntetiska VIES-frågor gav externa svar. Verkliga kunduppgifter, bankvillkor, elektroniska underskrifter och Skatteverkets anslutning är inte verifierade. Å1 är fortsatt blockerad av obekräftad moms och uteblivet slutprov.

## Tidigare verifiering till och med 37bb351 den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 22 slutprov](slutprov.md) och [prisversioner, PDF, iXBRL och K1](slutprov-omgang-76.md).

Å1 och KÖP-8 har två lokala databasprov av sju prisutkast, med återlästa Stripe-testreferenser och med syntetiska referenser. Båda rullades tillbaka. Kassa och betalningsvy kontrollerar nu provtid på versionen, pris och produktens momskod. Å4 har skärpt avstämning av årets K2-rader mot PDF och rättad nolla i iXBRL. B8 kontrollerar nollställning per konto, läser om K1 vid utskrift och märker direktutskrift som utkast.

345 av 345 riktade enhetsprov i 29 filer. Typkontroll, ESLint på ändrad kod och check:guards godkända. K1 i Chromium vid 390 och 1 280 px, inklusive PDF-utskrift. Två omgångar med sju prisversioner i lokal PostgreSQL med 567 migrationer. Skrivskyddad jämförelse av provdagar i Supabase. Se docs/audits/system/slutprov-omgang-76.md.

Se docs/audits/system/slutprov.md för 22 återstående ID. Stäm av testmoms och faktiska avtalsvillkor före köp. Behåll spärrar för ej verifierade flöden. Prioritera även lönehistorik F100, AGI-kvittens L1, individuellt NE-underlag B7 och oberoende v2-kvitto D2.

Ingen publicering i drift, betalning eller inlämning. Å1 är fortsatt blockerad av obekräftad moms och uteblivet slutprov. Den lokala priskopplingen är provad. KÖP-8 behöver avstämning mot avtal och faktura, Å4 oberoende rapportkontroll och B8 undertecknat arkivexemplar.

## Tidigare verifiering till och med 70171b7 den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

Se [samtliga 22 slutprov](slutprov.md) och [omprov av bokslut, lön, köp och digital inlämning](slutprov-omgang-72.md).

Bokslut Å2 ger nu rätt besked om differens efter bekräftat SIE-saldo och sparar kända kontrollkoder vid stopp. Det äldre valutafelet gick att återskapa även utan valutaposter. Den nuvarande funktionen klarade samma prov. D2 skiljer på uppladdning, avisering och bekräftad status. F100, F101, L1 och R2 omfattar rätt svensk bankfilsdag, beloppskontroll, rättelser och val av AGI-kvitto. KÖP-6 och KÖP-8 hanterar enskild återbetalning och begär omleverans av identifierbar faktura när företagskoppling saknas. Läsprov för Å1, R3 och R4 gav nya belägg. Å1 har nu sju separata testpriser och rättad automatisk moms på sessionsnivå. Å3 och B7 har nya kontroller av K2, koncern, R30 och R1/R2. Alla tretton kvarstår för slutprov.

Breda körningar startade vid 5431ac8. 7 837 enhetsprov i 642 filer och 1 015 PostgreSQL-prov i 160 filer gick igenom. Bygget genererade 363 av 363 sidor med testinställningar. Hämtning av publika priser misslyckades i byggmiljön. De breda körningarna föregick de sista ändringarna. Efter migration 567 passerade 71 databasprov i fem filer på en andra lokal databas. Separata körningar omfattade 47 prov för bokslutsdiagnostik, 92 för bankfiler och skatt, 119 för AGI, 59 för digital inlämning, 86 för betalflöden, 209 för årsredovisning och kassa samt 80 för NE med angränsande flöden. Sviterna överlappar. Sju obetalda Stripe-testkassor öppnades direkt via API. Momsprovet gav not_collecting. Typkontroll, ESLint på ändrad kod och check:guards gick igenom.

Se docs/audits/system/slutprov.md för samtliga 22 kvarstående ID. F100 och L1 kräver historisk avstämning och prov mot bank och Skatteverket. Behåll spärren vid flera aktiva lönekörningar per månad. Å1 kräver korrekt momsprov och isolerad koppling till nya prisutkast. Trafexa Nordic AB i testläge gav not_collecting. Inga testpriser får kopplas i drift. B7 kräver individuppgifter, fondhistorik och rätt års underlag för NE. D2 kräver oberoende v2-kvitto och historikkontroll före utrullning.

Inga skarpa betalningar, inlämningar eller ändringar i drift. Migration 567 finns lokalt. Historisk version vid bokslutsstoppet är okänd. Nordklarts Supabase saknar fortsatt sju prisreferenser och liggarpost 20260925142001. Två databasregler har noll observerade avvikelser men saknar formell validering. Ingen separat testgren hittades. Stripe-testkontot gav noll i moms med not_collecting. Sju testkassor öppnades utan betalning.

## Tidigare verifiering till och med 8b72dd2 den 30 december 2026

**295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

[Slutprov per ansvarig roll](slutprov.md) omfattar alla 22 öppna poster. [Schema och fakturastandarder](schema-floden.md), [intervju](intervju-omprov.md), [skattekonto](skattekonto-vyer.md) samt [kommunval och moms](kommun-moms-omprov.md) beskriver fel, rättningar och omprov.

- F07 och F185 är lokalt verifierade för ursprungsfelen. Vid tjänstebortfall finns förklaring och omförsök. Försenade svar byter inte matchningskandidat. Den nya kommunen är inte längre kopplad till den gamlas tabell. Kommunprovet omfattade 1 267 församlingsrader och 290 kommuner. I de fyra skattevyerna kontrollerades 16 uppläsningar från Orca.
- F05 och F06. Rättat förlorad fakturareferens, kunddublett och samtidig ändring av aviseringsval. Momsvalidering godtog tjänstefel och felbesked utan detaljrader. Panel och adapter läser nu samma kontrollresultat. Äldre utkast utan kontrollresultat behöver sparas om före låsning. Stäm av oklar status före nytt försök.
- B7 och B8. Ett öre kunde försvinna och en hel krona visas som noll. Ändrat år, periodlås och bokslutsverifikat kontrolleras på nytt. Ogiltigt datum stoppar K1-utskrift. Stängd vy tar bort utskriftskopian.
- Å4. När två bokslutsdispositioner tog ut varandra kunde K2 iXBRL förlora rader och nothänvisningar som fanns i PDF. Nu prövas även de enskilda raderna och motsvarande fall i åtta balansgrupper, inklusive jämförelseåret.

Den breda enhetskörningen under arbetet gav 7 786 godkända prov i 641 filer. Den startade före de sista ändringarna i NE, iXBRL och moms. Därefter godkändes 217 riktade prov i 17 filer på 3658698. På baaf10a godkändes 1 013 PostgreSQL-prov i 160 filer med 566 migrationsfiler. Inga nya databasändringar sedan dess.

Första typkontrollen saknade default_our_reference i tests/helpers.ts. Efter komplettering gick npm run typecheck igenom. npm run check:guards godkändes. ESLint för ändrade filer gav noll fel och 16 varningar om effektberoenden, oanvänd kod och React Hook Form. Det isolerade bygget av 1daa6f2 med kompletterad testdata från 3658698 skapade 363 av 363 sidor. Två CSS-färger stämde. Bygget använde syntetisk konfiguration utan anslutna tjänster. Publika priser gick inte att hämta. Efter ett avvikande pekskärmsprov inväntar 8b72dd2 både färdig filtrering och tabell innan värdet kontrolleras. Två omgångar gav 20 av 20 godkända val med byggd CSS.

Separata omprov omfattade 68 HTTP-prov med PostgreSQL och PostgREST, 72 intervjuprov, 67 moms- och integrationsprov, 59 för NE och förhandsgranskning och 63 för årsredovisning. Dessa antal ska inte summeras med de breda sviterna. Chromiumproven omfattade intervju, fakturastandarder, skattekonto, transaktioner, skatt, moms, K1 och NE vid 390 och 1 280 px eller 1 440 px för fakturor. Svar från externa tjänster simulerades. Kommunprovet använde offentliga data för 2026.

Se docs/audits/system/slutprov.md för samtliga 22 kvarstående ID. F100 och L1 kräver historisk avstämning och prov mot bank och Skatteverket. Behåll spärren vid flera aktiva lönekörningar per månad. Å1 kräver identifierat Stripe-testkonto och sju testpriser. B7 kräver individuppgifter, fondhistorik och rätt års underlag för NE. D2 kräver oberoende v2-kvitto och historikkontroll före utrullning.

Inga skarpa betalningar, myndighetsinlämningar eller produktionsändringar. Inga nya migrationer i denna omgång. Migrationerna 565 och 566 krävs före utrullning av tidigare ändringar. Kontrollera samtidiga ärenden mot originalkvittenser före migrering. Två tidigare kända kollisioner i migrationsnumreringen kvarstår. K3 och NE är utkast.

## Tidigare verifiering till och med ef8fb2c den 30 december 2026

**293 lokalt verifierade, 23 delvis verifierade och en blockerad. 24 återstår, varav fem P0, 14 P1, tre P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet.**

- F45. De 31 ursprungliga GET-avvikelserna har omprov med dynamiskt genererad klient mot verklig lokal HTTP. Fullständiga svar godkändes och svar utan rätt hölje avvisades. Ekonomiagenten granskade omprovet separat mot 1.07. Det motiverar lokalt verifierad för just detta fynd. Förhandsvisning av verifikationer tar inte längre nummer. Batch, rättelse och återföring har ytterligare kontrollfall.
- F100 och L1. Avkortade personal- och lönerader stoppar visning, förhandsvisning, bokning, AGI och tillämpliga betalningssteg. Tomt utkast kan öppnas. Betalning per person kräver komplett mottagarlista. Utebliven läsning visas med möjlighet till nytt försök.
- B7. Sparat fördelningsbelopp försvann vid underskott. SKV 306 utgåva 18 s. 9 gav efter ändringen 5 930 kr att spara även när avdraget var noll. NE är fortsatt ett utkast.
- D2 och F140. Intygets undertecknare måste matcha handlingen. Förmedling i produktionsgrenen kräver identiska arkiverade och signerade iXBRL-bytes. Osäker kvittens stoppar omförsök. Migration 566 reserverar ett aktivt ärende per bolag, period och miljö före överföring. Databasen avbryter migreringen vid befintliga konflikter. Ingen historik skrevs om.

Se [lön, NE och verifikationer](lon-ne-verifikationer.md) och [intyg, arkiv och kvittenser](ars-kvittenser.md) för regler, belopp, ansvar och omprov.

Första PostgreSQL-körningen gav 1 011 godkända och ett stopp i F84. SQL-adaptern saknade det nya radantalet. Efter rättning och migration 566 godkändes 1 013 av 1 013 prov i 160 filer. Första breda enhetskörningen gav 7 720 godkända och två stopp i äldre lönefilstester. Testdata kompletterades med faktiskt antal personer. De 14 riktade omproven gick igenom.

På ef8fb2c godkändes samtliga 7 722 enhetsprov i 639 filer och produktionsbygget skapade 363 av 363 sidor. Båda förväntade färgerna fanns i byggd CSS. Bygget kördes isolerat med syntetisk konfiguration och avstängd filcache för Turbopack. Den publika prislistan kunde inte hämtas. PostgreSQL-provet omfattade migration 566 men startade före den sista ändringen i lönesidans klient och kompletteringen av OpenAPI-parametrar.

Separata omprov omfattade 62 lokala HTTP-prov inklusive alla 31 tidigare avvikelser, 545 löneprov, sju nya kontroller av ofullständigt underlag, sex webbläsarfall i lönevyn, 46 prov kring enskild firma och sju lokala scenarier med årsredovisningsstatus. Dessa körningar överlappar bredare prov. Typkontroll och projektets kontroller godkändes. ESLint rapporterade 18 varningar och inga fel. Rapportfiltret provades vid 390 och 1 280 px.

F100 och L1 kräver historisk avstämning, rättelser och test mot bank och Skatteverket. Behåll spärren vid flera aktiva körningar per månad. Å1 kräver identifierat Stripe-testkonto och sju testpriser. B7 kräver individuppgifter, fondhistorik och rätt års underlag för NE. D2 kräver oberoende v2-kvitto och kontroll före utrullning. Behåll även F140 för verklig elektronisk underskrift. Fortsätt med kvarvarande lokala omprov för F05, F07 och F185. Se respektive rad för externa beroenden.

Inga skarpa betalningar, myndighetsinlämningar eller produktionsändringar. Före utrullning behöver migrationerna 565 och 566 finnas. Stäm av eventuella samtidiga ärenden mot originalkvittenser före migrering. Två tidigare kända kollisioner i migrationsnumreringen kvarstår. Lokal tid för behandling av en handling är inte ett bevis på rättidig inlämning.

## Tidigare verifiering till och med ceebebd den 29 december 2026

**292 lokalt verifierade, 24 delvis verifierade och en blockerad. Samtliga 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet. 25 återstår, varav fem P0, 15 P1, tre P2 och två utredningar.**

- F23 och F216 är lokalt verifierade för de ursprungliga observationerna. Av 250 granskade förekomster hade 184 fått ett namn och 66 var dolda kopior till namngivna väljare. Orca läste 17 rapportnamn via AT-SPI. Mobilmenyn gav även en lång uppläsning. Provet omfattade inte fysisk mobil eller ljudkontroll. F211 tappade fokus vid sparad anteckning i ett webbprov. Efter rättning återgick fokus vid både 390 och 1 280 px.
- F216 och F45. Årsmoms följer valt räkenskapsår till utkast och status. Ändrat underlag kräver ny granskning. Importmoms och negativa belopp ingår i presentationen. Båda reskontrorna använder samma saldodag i lista, detalj och Excel. Fördröjda svar från föregående årsurval ersatte inte de aktuella värdena.
- F125. En samtidighetskontroll gav först 123,45 kr i differens. Vid avkortat svar läses nu alla konton tillsammans via migration 565. För 2 002 konton summerades debet och kredit till vardera 20 158,45 kr. Separata rapportanrop kan fortfarande avse olika tidpunkter.
- F100 och L1. Avgifter räknas per procentsats. Underlag 21 028 kr gav 6 606 kr vid 31,42 procent. Två sådana underlag tillsammans gav 13 213 kr. Ändringen rättar inte historiska bokningar.
- F45. Två lokala lönekörningar avslöjade att API-schemat inte motsvarade bokningen och att förhandsvisningen räknade en extra verifikation vid nollavgift. Efter rättning stämde fem verifikationer mot SQL. Semesterlöneskulden behöll noll procent. Löneunderlag i flera sidor samt ändrade skatter och avgifter kontrollerades separat.

Se [moms och reskontra](moms-reskontra-omprov.md), [lön och ören](agi-oren.md) och [reglage och skärmläsare](reglage-omprov.md) för konkreta testfall och begränsningar.

Den första breda enhetskörningen med start på 853cc2e gav 7 682 godkända och ett fel. Uppskattningen för MCP:s verktygslista var 36 003 mot gränsen under 36 000. Momstexterna kortades utan ändring av gränsen. 207 riktade prov gick igenom. Med start på f4da42e godkändes samtliga 7 689 enhetsprov i 637 filer och 1 012 PostgreSQL-prov i 159 filer. Alla 565 lokala migrationer fanns. Två tidigare kända kollisioner i migrationsnumreringen kvarstår.

Lönerättningarna i ceebebd tillkom medan de breda sviterna kördes. De omfattas av egna omprov med 63 godkända enhetsprov och 58 godkända HTTP-prov mot lokal PostgREST och PostgreSQL. Tidigare riktade omprov omfattade även 322 löneprov och sex tester av saldodag och Excel. Antalen överlappar. Typkontroll och projektets kontroller gick igenom. ESLint rapporterade 22 varningar och inga fel för den första ändringsgruppen. Den sista löneändringen gav inga lintanmärkningar.

Produktionsbygget av ceebebd skapade 363 av 363 sidor. Båda förväntade färgvärdena fanns i byggd CSS. Bygget använde en isolerad kopia, syntetisk konfiguration och avstängd filcache för Turbopack. Publika priser gick inte att hämta. Bygget verifierar därför inte den externa prislistan.

Kontrollera F100 och L1 mot tidigare bokningar, skattefiler och eventuella betalningar. Behåll spärren vid flera lönekörningar samma månad. Å1 kräver identifierat Stripe-testkonto och testpriser. B7 är fortfarande ett utkast för enskild firma och behöver avstämning mot individuella deklarationsunderlag. D2 kräver oberoende v2-testkvitto. Fortsätt lokalt med F45 för återstående skrivningar och autentiserad testklient.

Inga skarpa betalningar, myndighetsinlämningar eller produktionsändringar. Migration 565 behöver finnas före utrullning av rapportändringen. Ett avkortat svar utan den nya funktionen stoppar rapporten. Externa testtjänster, verkliga avtal, myndighetsbesked och jämförbar belastningsmiljö återstår enligt respektive rad i registret.

## Tidigare verifiering till och med 1e3d650 den 29 december 2026

**290 lokalt verifierade, 26 delvis verifierade och en blockerad. Samtliga 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 27 återstår, varav fem P0, 16 P1, fyra P2 och två utredningar.

- **Helkörningar.** 7 626 enhetsprov i 633 filer godkända på en fryst kopia av 36f2c4e. Första körningen blandade ändrade tester med äldre moduler. 16 prov i sex filer föll. Efter omstart passerade 97 riktade prov och den nya helkörningen. 1 010 PostgreSQL-prov i 159 filer godkända med 564 migreringar på 43be7be. Projektets spärrkontroller och typkontroll passerade efter att fältvalet i aviseringarna preciserats. ESLint på ändrad TypeScript-kod gav noll fel och 62 varningar. Separat kontroll av sex senare filer gav noll fel och nio varningar. 21 riktade prov för tillgänglighet och ingående balans passerade på 185321a. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag. Riktade prov överlappar helkörningarna.
- **[Räkenskapsår](rakenskapsar-omprov.md) och [skattebetalning](skattebetalning-omprov.md).** F72 räknar alla delrader i första IB-verifikationen. Provet gav 375,25 före och 575 kr efter rättningen. F71, Å3, B8 och D1 delar datumkontroll. F100 korrigerar OCR till 13 siffror och F101 stoppar utgångna LB-filer. L1, D2 och B7 har ytterligare kontroller av mottagare, händelsenummer och avdrag. F05 bevarar kundfält och aviseringsval. F45 har tolv specificerade rapporter och rätt status vid omförsök.
- **[Webbprov](webb-omprov.md).** Bygget 1e3d650 genererade 363 av 363 statiska sidor. Turbopacks filsystemscache för bygge stängdes av enbart i den lokala byggkopian efter avvikande CSS i ett äldre bygge. Båda kontrollfärgerna stämde. Det lokala prisuppslaget gav PGRST301 och använde reservvärden. Av 120 webbfall på 185321a hade ett fortfarande en kontrastträff. Efter färgrättning gav samtliga tolv riktade omprov på 1e3d650 noll axe-träffar. Fyra vyer hade fortsatt 503 i delanrop till skattetjänster. Typkontroll och projektets spärrkontroller passerade, liksom 439 riktade prov i 34 filer. 53 HTTP-prov passerade och rapportbelopp för 1 000, 2 000 och 2 002 konton stämde mot direkt SQL i separat lokalt prov.
- **Skrivskyddade kontroller och [mätning](prestanda-omprov.md).** F13 kunde verifieras efter att skrivskyddad kontroll av Nordklart visat noll anställda. R5 har nu fyra mätpunkter och två identifierade katalogfrågor. De förklarar inte hela den historiska volymen. R4 hade noll regelkonflikter, båda reglerna väntar på formell validering i drift. I R3 skiljer sig versionsmetadata trots att alla 108 texter matchar. Ingen driftliggare ändrad.
- **Nästa verifiering.** Prioritera de fem kvarvarande P0-fynden F100, L1, Å1, B7 och D2. Stäm av eventuella äldre skattefiler mot bank och skattekonto före ny betalning. Ansluten drift visade noll AGI- och inlämningsposter. Kontrollera åter före utrullning. Behåll spärrar för gemensam AGI och slutlig EF-export. Verifiera med oberoende myndighetsbesked, bankens och Stripes testmiljöer samt deklarationsunderlag för aktuell period. Följ sista kolumnen i bevisfilerna för resterande poster.
- **Driftgräns.** Å1 saknar bekräftat Stripe-testkonto och testpriser. Det lokala bygget saknade prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar, utskick eller produktionsändringar.

## Tidigare verifiering på 114212e och 11dbdd3 den 29 december 2026

**289 lokalt verifierade, 26 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 28 återstår, varav fem P0, 17 P1, fyra P2 och två utredningar.

- **Helkörning.** 7 514 av 7 514 enhetsprov i 626 filer och 1 007 av 1 007 PostgreSQL-prov i 157 filer godkändes på 114212e. Under den första helkörningen ändrades momskoden och tre prov i två filer läste äldre kontomappning. Efter 129 riktade omprov och 25 separata ruttprov gjordes en ny helkörning. Projektets spärrkontroller och typkontroll passerade. ESLint på ändrad TypeScript-kod i två urval gav noll fel och 17 respektive tre varningar. Isolerat bygge gav 363 av 363 statiska sidor. Efter detta fick tabellen på /privacy tangentbordsfokus. På 11dbdd3 gick bygget inklusive typkontroll åter igenom med 363 sidor. 22 publika sidor per webbläsare klarade axe-urvalet i Chromium och Firefox. Inga nya migreringar. Lokalt manifest och databas omfattar 561 filer. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag.
- **Avbrott, abonnemang, moms och [samtidig export](prestanda-omprov.md).** F91 skiljer tekniska avbrott från avvisning och bekräftar status utan att upprepa åtgärden. KÖP-8 kontrollerar bytesperiod, provperiod och fakturans utfärdandedag. F17 avbryter exporten vid en sen post som annars kunde tränga undan en rad. F216 varnar för osäkra EU-konton och stoppar CSV respektive XLSX. Bekräfta faktisk kontoplan och affär innan ruta 38 används. Inga kundposter ändrades.
- **[Skärmläsarprov](omprov-hjalpmedel.md).** F97, F147, F187, F191, F209, F211, F212 och F215 fick lokala omprov med tangentbord och Orcas talutdata. Rättningar omfattar redigering av profil, fakturaraders ordning, bestående sparfel, namngivna mallknappar och PDF i separat flik. F216 fick även uppläsningsprov men kräver fortsatt avstämning av skatteunderlaget.
- **Nästa verifiering.** Prioritera öppna P0 F100, L1, Å1, B7 och D2. För L1 krävs en samlad AGI med stabila specifikationsnummer, rättelser, frånvaro och kvittenser. Behåll spärren vid flera aktiva körningar. Stäm av F100 med bankens och Skatteverkets testmiljöer. Kontrollera B7 mot deklarationer, konto- och saldobesked, särskilda avdragsvillkor, R46 och aktuell NE, INK1 och SRU. Slutexport är spärrad. Stäm av historiska avslut för D2 mot oberoende myndighetsbeslut. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på e3df1bb den 29 december 2026

**280 lokalt verifierade, 35 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 37 återstår, varav fem P0, 18 P1, tolv P2 och två utredningar.

- **Helkörning.** 7 461 av 7 461 enhetsprov i 623 filer och 1 007 av 1 007 PostgreSQL-prov i 157 filer godkändes på e3df1bb. Första körningen pågick medan tidsavläsningen för köphistoriken ändrades efter en ESLint-anmärkning. Det nya testet hittade inte funktionen i den äldre inlästa modulen. Vid omprov godkändes 70 riktade enhetsprov och 45 PostgreSQL-prov före den nya helkörningen. Typkontroll och projektets spärrkontroller gick igenom. ESLint på ändrade TypeScript-filer gav noll fel och 17 varningar. Isolerat produktionsbygge gav 363 av 363 statiska sidor. Inga nya migreringar. Den lokala databasen och manifestet omfattar 561 filer. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag.
- **Engångsköp och årsbokslut.** KÖP-7 verifierades lokalt från simulerat betalningsbesked till köphistorik och periodval för både aktiebolag och enskild firma. Resultatsteget provades separat med syntetiskt avslut. Bokslut, meny, SIE och köphistorik använder samma tidsgräns, återkallelse och krav på betalningsdatum. K1-utskrift kontrollerar även periodens startdatum. Det äldre året hänvisas till extern färdigställning.
- **Deklaration och årsredovisning.** B7 fick separata underlag, kontotyp och kontroll av återföring vid avslut utan övertagande. R30 gav 35 000 kr vid upphörande mot 5 000 kr vid fortsatt drift i exemplet i [bokslutsplanen](plan-bokslut.md). Å4 fick manuella nothänvisningar provade i K2-PDF och iXBRL samt K3-utkast. D2 fick en skrivskyddad historikkontroll med 23 syntetiska fall. [Underlag per fynd](bevis-ar.md).
- **Nästa verifiering.** Prioritera öppna P0 F100, L1, Å1, B7 och D2. För L1 krävs en samlad AGI med stabila specifikationsnummer, rättelser, frånvaro och kvittenser. Behåll spärren vid flera aktiva körningar. Stäm av F100 med bankens och Skatteverkets testmiljöer. Kontrollera B7 mot deklarationer, konto- och saldobesked, särskilda avdragsvillkor, R46 och aktuell NE, INK1 och SRU. Slutexport är spärrad. Stäm av historiska avslut för D2 mot oberoende myndighetsbeslut. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på 1d03805 den 29 december 2026

**279 lokalt verifierade, 36 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 38 återstår, varav fem P0, 19 P1, tolv P2 och två utredningar.

- **Helkörning.** 7 441 av 7 441 enhetsprov i 623 filer och 1 005 av 1 005 PostgreSQL-prov i 157 filer godkändes på 1d03805. Den första körningen under pågående kodändringar gav fem fel i mejlprovet. Alla nio prov i filen godkändes vid riktat omprov. På c307534 godkändes typkontroll, projektets spärrkontroller och produktionsbygge med 363 av 363 statiska sidor. ESLint på ändrade TypeScript-filer gav noll fel och sju varningar. Efter bygget tillkom enbart ett PostgreSQL-prov för samtidig granskning. 561 migreringar gav samma schema från tom databas som vid uppgradering av den lokala PostgreSQL 17-databasen. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag.
- **Webb och inbjudningar.** F24, F25 och F145 verifierades lokalt. Samtliga 72 kombinationer av vy, bredd och språk rymdes i Chromium efter omprov av den engelska personalknappen. Escape återställde fokus. Inbjudningar till bolag och byrå kräver meddelande-id. Återkallelse av bolagsinbjudan måste fortfarande avse samma väntande inbjudan. Se [lokalt leveransprov](inbjudan-omprov.md). [Prestandaproven](prestanda.md) är lokala och kan inte användas som kapacitetslöfte.
- **Löner och API.** L1 och F100 har månadsavstämning före export och kontroll av betalningsvyn mot löner och XML. April gav 6 773,50 kr på konto 2731 vid 30 000 kr i två utbetalningar. Två samtidiga granskningar för samma ungdomsrabatt lämnade en körning i utkast. F05 och F45 fick tre nya skrivprov för kund, leverantör och artikel. 22 svarskoder korrigerades och upprepad arkivering bevarar tidsstämplarna. Samtliga 36 lokala HTTP-prov i tests/audit/openapi-recovery.spec.ts passerade mot PostgREST med syntetisk kontext. Se [lön och webb](bevis-lon-webb.md) och [grundflöden](bevis-1.md).
- **Nästa verifiering.** Prioritera öppna P0 F100, L1, Å1, B7 och D2. För L1 krävs en samlad AGI med stabila specifikationsnummer, rättelser, frånvaro och kvittenser. Behåll spärren vid flera aktiva körningar. Stäm av F100 med bankens och Skatteverkets testmiljöer. För B7 återstår saldon, undantag, R46, aktuella blanketter och SRU. Slutexport är spärrad. D2 kräver externa testkvittenser och separat genomgång av äldre statusar. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på 15be687 den 29 december 2026

**276 lokalt verifierade, 39 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 41 återstår, varav fem P0, 21 P1, 13 P2 och två utredningar.

- **Helkörning.** 7 415 av 7 415 enhetsprov i 621 filer och 1 003 av 1 003 PostgreSQL-prov i 157 filer godkändes i helkörningen som startades på 5193e15. Första typkontrollen och bygget föll på typen för JSON-värdet i lönehistoriken och ett uttryck i PDF-provet. Efter rättning på 15be687 godkändes 152 riktade enhetsprov och 14 PostgreSQL-prov. Typkontroll och projektets spärrkontroller passerade. ESLint på ändrade TypeScript-filer gav noll fel och sex varningar. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Samma 560 migreringar som på cddee03. Manifestet stämde med den lokala PostgreSQL 17-databasen. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag.
- **Fyra nya lokala omprov.** KÖP-3 och KÖP-5 verifierades lokalt för saknat år och återupptaget köp. L4 stämde över tolv lönekörningar med två syntetiska anställda. M6 kontrollerar köparens uppgivna ROT och RUT för betalningsåret, även hos andra utförare. Varje köpare kräver egen faktura. Beloppen måste kontrolleras på nytt vid ändring och v1 avvisar dessa fakturor. Avstämningen av betalningslänk söker högst tre sidor om 100 svar för samma kund. Endast en entydig matchning kan återanvändas. Vid ofullständigt svar hålls reservationen kvar för avstämning. `tests/audit/checkout-retry.mjs` följde omförsök efter nätverksfel i Chromium på 390 och 1 280 px för båda företagsformerna.
- **Betalningar och årsredovisning.** För KÖP-6 gav två simulerade betalda besked utan köprad tidigare 200. Efter rättning gav de 500 med sparad felorsak. Återbetalning av en annan betalning påverkade inte den ursprungliga köprätten. Å4 fick fem noter jämförda mellan PDF, iXBRL och underlag. Båda fynden är fortsatt delvis verifierade. Leverantörssvaren simulerades. Två externa testbetalningar och omvända besked återstår. En omatchad betalning återbetalas inte automatiskt. K3 är ett utkast och kräver fortsatt granskning. Se [köp, bokslut och årsredovisning](bevis-ar.md).
- **Nästa verifiering.** Prioritera öppna P0 F100, L1, Å1, B7 och D2. För L1 krävs avstämning av flera aktiva utbetalningar och rättelser med månadstak per person. Behåll spärren tills gemensam AGI har verifierats. För B7 återstår saldon, undantag, R46, aktuella blanketter och SRU. Slutexport är spärrad. D2 kräver externa testkvittenser och separat genomgång av äldre statusar. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på cddee03 den 29 december 2026

**272 lokalt verifierade, 43 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 45 återstår, varav fem P0, 25 P1, 13 P2 och två utredningar.

- **Helkörning.** 7 369 av 7 369 enhetsprov i 620 filer och 1 000 av 1 000 PostgreSQL-prov i 156 filer godkändes på cddee03. Typkontroll, ESLint på ändrade TypeScript-filer och projektets spärrkontroller passerade. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Ny PostgreSQL 17 och uppgradering från 494 migreringar gav samma tio schemakontroller för 560 filer. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag.
- **Sex nya lokala omprov.** F11 fick ett omprov med lokal SMTP och två inloggningar. F84 följde anställd, lön, AGI och simulerad kvittens. F135 och F167 provade samtidiga leveranser och utkast på skattekontot. F118 och F192 provade arbetsytebyten, historik och dialogfokus. Samtliga sex är lokalt verifierade. F11 använde GoTrue med projektets mall och lokal HTTP. Lösenordsvalet fungerade efter bekräftelse och vid återkomst fanns exakt ett bolag. I F84 godtogs tidigare en kvittens för en annan period. Arbetsgivare, period och aktuell deklaration kontrolleras nu före databasuppdatering. Inga myndighetskvittenser hämtades.
- **Databas.** F17 och F70. Ett bolagsurval för en användare med ett bolag gick igenom 1 705 bolag. Efter 20261229201200 väljs kandidater före samma kontroll. Det riktade semesterprovet gick från 48,62 till 1,89 s på en kopia av samma syntetiska databas. Migration 20261229201300 skapar och kopplar skattekontoutkast atomiskt. Båda tillämpades endast lokalt. Jämförelsen i `tests/audit/company-list-cost.mjs` körde 21 mätningar per variant med växlande ordning efter uppvärmning. 1 729 bolag gav en median på 221,56 respektive 2,076 ms för ett direkt medlemskap. Efter ytterligare 99 bolag gav 100 byråuppdrag med en överlappande direktroll 289,387 respektive 18,243 ms. Båda varianterna gav samma bolags-ID utan dubbletter. Mätningen avser SQL och inkluderar ingen nätverkstid.
- **Nästa verifiering.** Prioritera öppna P0 F100, L1, Å1, B7 och D2. För L1 krävs avstämning av flera aktiva utbetalningar och rättelser med månadstak per person. Behåll spärren tills gemensam AGI har verifierats. För B7 återstår saldon, undantag, R46, aktuella blanketter och SRU. Slutexport är spärrad. D2 kräver externa testkvittenser och separat genomgång av äldre statusar. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på 38f89d6 den 29 december 2026

**266 lokalt verifierade, 49 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 51 återstår, varav sju P0, 28 P1, 14 P2 och två utredningar.

- **Helkörning.** 7 364 av 7 364 enhetsprov i 619 filer och 997 av 997 PostgreSQL-prov i 155 filer godkändes på 38f89d6. Den första parallellkörningen på uppgraderad databas gav 995 godkända och två tidsgränsfel i L5 och F33 samt ett tidsgränsfel i avslutande testkod. Alla 12 prov i samma fil passerade sedan separat på båda databaserna med oförändrade tidsgränser. Hela sviten med 997 godkända kördes på nyinstallerad databas. Typkontroll och projektets spärrkontroller passerade. ESLint på ändrade TypeScript-filer gav 0 fel och 17 varningar i MCP-servern. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Ny och uppgraderad PostgreSQL 17 från 494 migreringar gav samma tio schemakontroller för 558 filer. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med syntetiska bolag.
- **Fem nya lokala omprov.** L5, F33 och F197 fick omprov för semester, arbetspass och löneförval. F136 täcker Bankgiro med simulerat aktivt tillägg. F108 följde ett periodbundet engångsköp från nekad åtkomst via avstämning till bokslut och nästa års ingående balanser. F45, D2, B7 och F211 har ytterligare rättningar och kvarstående prov.
- **Testmiljö.** F45 provade 31 tidigare avvikande läsanrop och binär SIE mot lokala API-hanterare. F211 tappade fokus vid misslyckad lagring och rättades. Tolv Chromium-prov i controls604.mjs passerade. D2 skiljer uppladdad, inkommen och registrerad handling. Databasändringen i 20261229201100 tillämpades bara lokalt. Sex simulerade statusar provades genom händelsehanterare, isolerad PostgreSQL, API och webbkomponent. Semesterprovet använde 21 genomsnittsdagar. Bedöm individuella avtal separat. API-proven simulerade inloggad kontext och händelsebuss.
- **Bokslut.** [Lagstöd och räkneexempel](plan-bokslut.md) visar de nya justeringarna R13–R28 med delsummor. Arbetskopian provades i Chromium vid 390 och 1 280 px. Skatteverkets exempel gav underskott 9 200 kr och hänvisning till INK1 10.4 i enhetsprovet. Netto tillsammans med specificerade belopp stoppades.
- **Nästa verifiering.** Prioritera öppna P0 F11, F84, F100, L1, Å1, B7 och D2. För L1 krävs avstämning av flera aktiva utbetalningar och rättelser med månadstak per person. Behåll spärren tills gemensam AGI har verifierats. För B7 återstår avstämning av saldon, undantag, R46, aktuella blanketter och SRU. Slutexport är spärrad. D2 kräver externa testkvittenser och separat genomgång av äldre statusar. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på af66a09 den 29 december 2026

**261 lokalt verifierade, 54 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** 56 återstår, varav åtta P0, 32 P1, 14 P2 och två utredningar.

- **Helkörning.** 7 353 av 7 353 enhetsprov i 619 filer och 995 av 995 PostgreSQL-prov i 155 filer godkändes på af66a09. Typkontroll och projektets spärrkontroller passerade. ESLint på ändrade TypeScript-filer gav 0 fel och 18 varningar. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Lokal migrationsliggare och manifest omfattade 557 filer. Ingen ny migrering i omgången. Körkommandona var `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` med PostgreSQL 17 och syntetiska bolag.
- **Fem nya lokala omprov.** F31 jämförde lönebesked och bokföringsutkast efter manuell ändring. F32 prövade VAB och föräldraledighet från återtag till AGI med lokala frånvarorader och simulerad lagring av deklarationen. F79 prövade årsbyte, direktlänk, Bakåt och omladdning med simulerad navigering. F80 prövade avslag och arkiverade PDF- och iXBRL-filer. F69 prövade arkiv för 100 000 verifikationer och avvisade för stora filer även utan bilagor.
- **Testmiljö.** En arkivkörning fick PGRST003 med en enda anslutning. Med fyra anslutningar lyckades omprovet. Både stor och liten period hörde till samma syntetiska bolag. Filer med avvikande kontrollsumma och inaktuella lönebesked stoppades i lokala omprov. Testklustren stängdes av efter körning. Ett litet arkiv med 1 000 verifikationer gick att öppna och stämma av. För det större året avser mätningen 1,18–1,51 sekunder storlekskontrollen. Nedladdningen stoppades före ZIP.
- **Bokslut.** [Lagstöd och räkneexempel](plan-bokslut.md) redovisar höjt fondtak från 25 000 till 27 500 kr i provet med ej avdragsgill kostnad. Vald lägre fond ger fortfarande 17 510 kr i skatt. `python3 tests/audit/forms.py formsT8` kontrollerade att beloppsändring kräver ny bekräftelse. `tests/audit/ef-form.mjs` följde sex saldon genom omladdning till NE-arbetskopia på 390 och 1 280 px.
- **Nästa verifiering.** Prioritera öppna P0 F11, L5, F84, F100, L1, Å1, B7 och D2. För L1 krävs avstämning av flera aktiva utbetalningar och rättelser med månadstak per person. Behåll spärren tills gemensam AGI har verifierats. För B7 återstår specificerade R13–R28, avstämning av angivna saldon, undantag, R46, aktuella blanketter och överföringen till INK1. Slutexport är spärrad. Fortsätt med sista kolumnen i bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 behöver driftstatistik per fråga. Bygget saknade lokal prislista samt bank- och AI-konfiguration. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på b6c08d2 den 29 december 2026

**256 lokalt verifierade, 59 delvis verifierade och två blockerade. Alla 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet.** Av 78 P0 är 70 lokalt verifierade, sju delvis verifierade och ett blockerat. Totalsiffrorna avser lokala prov. Detaljer om öppna kontroller finns per ID.

- **17 nya lokala omprov.** F15, R1 och V6 gäller import, bank och arkiv. B5 och B6 gäller schablonintäkt och NE-guiden. F62, F96, F115, F139, F149 och F218 gäller ekonomi och dokument. F89, F119, F123, F159, F161 och F169 gäller webb, byrå och inställningar.
- **Helkörning.** 7 326 enhetsprov i 616 filer på b6c08d2 och 994 PostgreSQL-prov i 155 filer på d33f33b godkändes. Versionerna skiljer sig bara i ett simulerat svar i ett MCP-prov. Typkontroll och projektets spärrkontroller godkändes. ESLint på ändrade TypeScript-filer gav noll fel och 43 varningar. Det isolerade bygget skapade 363 av 363 statiska sidor. 557 migreringar gav samma schema efter nyinstallation och uppgradering. Körkommandona var `TZ=UTC npm test -- --testTimeout=90000 --maxWorkers=3` och `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` i lokal PostgreSQL 17 med syntetiska bolag.
- **Tidigare felutfall.** En första körning under parallella ändringar blandade äldre kod och migreringar med nya prov för bank och dokument. Nästa körning på d33f33b visade att ett äldre MCP-prov fortfarande simulerade en tom returrad vid lyckad uppdatering. b6c08d2 rättade provsvaret. Det separata provet för förlorad skrivning kräver fortsatt avslag.
- **Riktade kontroller.** `tests/audit/import-recovery.spec.ts` prövade samma bankrad i två samtidiga anrop och återarkivering av en PC8-fil. `tests/audit/document-recovery.cjs` provade samtidiga dokumentversioner och avbruten historik. `tests/audit/ef-form.mjs` använde riktiga beräkningar från simulerade kontosaldon. NE-arbetskopian är märkt för kontroll och kan inte lämnas in. `invoice-controls.cjs`, `agency-controls.mjs`, `destinations.mjs`, `sie-archive-dialog.mjs` och `tax-contact.cjs` använder lokala data och simulerade tjänster i Chromium.
- **Regler.** [AGI och frånvaro](plan-lon-moms.md) omfattar juni och juli 2024 samt första inlämning och senare rättelse. [Bokslut och NE](plan-bokslut.md) omfattar IL 30 kap. 6 a § och IL 59 kap. 3–6 §§. Äldre SIE-filer utan verifierbar originalsession och äldre AGI-överföringar utan kontrollsumma kräver manuell avstämning.
- **Återstår.** P0 omfattar F11, L5, F84, F100, L1, Å1, B7 och D2. För L1 krävs en samlad AGI med kontroller för rättelser, specifikationsnummer och avgiftstak per person och månad. Behåll spärren vid flera aktiva körningar. För B7 återstår bland annat fondhistorik, underlag för avdrag, kontroll av årets blankett och individuell bedömning. Slutexport är spärrad. Fortsätt enligt sista kolumnen i de fyra bevisfilerna.
- **Driftgräns.** Å1 saknar bekräftade testpriser och rätt konto. R5 kräver frågestatistik från drift. Prislistan gick inte att läsa i det lokala bygget. Bank- och AI-konfiguration saknades. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Tidigare verifiering på fa60b26 den 29 december 2026

**239 lokalt verifierade, 76 delvis verifierade och två blockerade.** De elva nya lokala omproven gäller F55, F57, F58, F64, F77, F134, F162, F168, F202, F210 och F219. Av de 78 återstående posterna är åtta P0, 47 P1, 21 P2 och två under utredning. P0-listan i föregående omgång är oförändrad. De individuella bevisraderna anger också vilka fortsatta kontroller som gäller efter lokalt godkända prov.

- Helkörning av fast version med samma testkommandon som nedan. 7 282 av 7 282 enhetsprov i 612 filer och 993 av 993 PostgreSQL-prov i 155 filer. Typkontroll och projektets automatiska kontroller godkända efter komplettering av testmiljön för import. Isolerat bygge gav 363 av 363 sidor. Med lokala testvärden var den externa prislistan otillgänglig och bank- och AI-inställningar saknades. Separata lokala PostgREST-prov och två installationsvägar finns i [databasomprovet](databas-omprov.md).
- Före omprovet kunde en misslyckad läsning av signaturer eller upplysningar se ut som tomma uppgifter. När vi lät läsfelet stoppa bygget visade sig en saknad databasmetod i testdubbeln. Vi kompletterade den och lade till uttryckliga felprov. Ett PDF-prov gick också över fem sekunder. Båda grupperna godkändes i helkörningen med gränsen 90 sekunder.
- I fyrårsfallet var tillgångarna 100 000 kr varje år och obeskattade reserver 10 000 kr. Eget kapital steg från 20 000 till 50 000 kr i steg om 10 000. Justeringen för reserver var 7 940 kr varje år. Flerårsöversikten stämdes av mot 27,9, 37,9, 47,9 och 57,9 procent. Noter och hänvisningar behöver fortsatt oberoende granskning.
- `node tests/audit/annual-recovery.mjs` provade äldre presentationsändringar. `tests/audit/controls604.mjs`, `tests/audit/register-edit.mjs` och `tests/audit/invoice-editor.cjs` omfattade bland annat sena svar, intervallfel, registerredigering och omtag av fakturautkast. Komponentproven använde simulerade svar. Manuell skärmläsarkontroll och leverans till externa mottagare återstår.

## Tidigare verifiering på 53621c8 den 29 december 2026

**228 lokalt verifierade, 87 delvis verifierade och 2 blockerade.** Inget fynd är avskrivet. Av 78 P0 återstår sju delvis verifierade och ett blockerat. F11 gäller mejl till ny inloggning. L5 gäller avtal och individuella frånvarovillkor. L1, F84 och F100 kräver fortsatt AGI- och betalningskontroll. B7 behöver en avstämning av NE och historik. D2 kräver testkvittenser från mottagaren. Å1 är blockerat av sju saknade prisreferenser. Det andra blockerade fyndet R5 behöver driftstatistik för att knyta tillfälliga skrivningar till rätt databasfråga.

- På fast applikationskod passerade 7 264 av 7 264 enhetsprov i 611 filer med `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000`. I den tidigare parallella körningen föll två prov om frånvarohistorik medan samma filer ändrades. Den fasta körningen inkluderar båda. NE-gruppens tidigare timeout följdes av 9 av 9 godkända i separat körning.
- 990 av 990 PostgreSQL-prov i 152 filer med `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` i lokal PostgreSQL 17 efter 554 migreringar. Se [jämförelsen av nyinstallation och uppgradering](databas-omprov.md).
- `npm run typecheck` godkänt efter rättning av provets valfria andra pass och miljötyp för lokal PostgREST. `npm run check:guards` godkänt. Nytt isolerat `npm run build` genererade 363 av 363 sidor. Syntetiska lokala anslutningsvärden medförde varningar för ej nåbar publik prislista och saknade bank- och AI-inställningar.
- Chromium på lokalt bygge via 127.0.0.1 port 58490 gav godkända publika länkprov i `tests/audit/public-navigation.mjs`. De sex grupperna i `tests/audit/forms.py`, `tests/audit/verify604.mjs`, `tests/audit/ef-form.mjs` och `tests/audit/salary-calendar.mjs` provade komponenter med simulerade svar. HTML-registret kontrollerades vid 390 och 1 280 px inklusive P0-filter, delvis, återställning och sökning efter Å1 och R5.
- Inga skarpa betalningar, myndighetsinlämningar eller produktionsändringar. Köp utan sparat sessions-id kan återknytas efter ett matchande verifierat Stripe-besked. Om även beskedet uteblir krävs avstämning. Godkända lokala prov täcker inte externa system eller en fullständig juridisk bedömning.

## Tidigare lokala rättningar och nästa kontroll

| ID | Ändring och bevis | Återstår |
|---|---|---|
| F01–02, F05 delvis, F41–43, F57, F114, F199–200 | Kundfält, momsvalidering, fakturainställningar, noll dagars betalningstid och förhandsgranskning. Se `customer-invoice-fields.pg.test.ts`, `customer-contract.test.ts` och v1-tester. | Jämför övriga schemaavvikelser och prova samma kund i webb, API, import och utskick. |
| F13, F84, F169, F193–198 | Personalkort, löneförval, bankkontroller, dubbletter och historik. Chromium vid 390 och 1280 px med simulerat API för F193, F195 och F196. Se `salary-form.mjs`, `employee-contract.test.ts`, `employee-bank.test.ts`. | Granska äldre anställningar utan identitetsreferens. Stäm av hel lönekörning, AGI och bankens filkontroll med testdata. |
| F10, F46–47 | Koppling mellan bankrad och bokning vid enskild och gemensam hantering. Riktade prov i PostgreSQL, inklusive `bulk-book-transactions.pg.test.ts`. | Vändning och nytt försök i hela användarflödet. |
| M1–4, M7–11, M13–14 | Kund- och leverantörskrediter, moms, rabatt, avrundning och minustecken i PDF. Se `credit-note.test.ts` och `supplier-invoice-entries.test.ts`. | Stäm av alla ingångar inklusive externa integrationer. |
| B4, F67 | Pröva lägsta värdet mot tillåtet 97-procentsalternativ. 100 000 i anskaffningsvärde och 60 000 i nettoförsäljningsvärde ger 60 000. Versionskontroll av inventering. 23 enhetsprov och 6 databasprov lokalt. | Kontrollera webbläsaren samt avgränsning av hela det tillåtna lagret. |
| B1–3 | `dispositions-approval.test.ts` jämför förslag och godkännande. Skatt 17 510 kr i båda stegen, fondtak 18 935 efter SLP 24 260. `k3-framework-dispositions.test.ts` kontrollerar bruttoredovisning i juridisk person. | Stäm av sparade äldre förslag före stängning och jämför huvudbok med årsredovisning. |
| B5, T4–6, T8 delvis | Gemensamt ingående fondsaldo, periodlängd och avräkning av bokförd löneskatt på 7533. Se `periodiseringsfond-service.test.ts` och `dispositions-approval.test.ts`. | Del av månad kräver bedömning. Se även T8 nedan för omprov. |
| T1–3, T7, T9–10 | Förlustöverföring, ej granskade justeringar, läsfel, identitet och filnamn. Se `ink2/__tests__/release.test.ts` och `sru-generator.test.ts`. | Verifiera slutfil mot rätt års kontrollprogram och verkligt giltiga identiteter i testmiljö. |
| R6 | PDF-provet för K3 kontrollerar varje sida med sidbrytningar bevarade. | Läs igenom faktiska dokument för bägge regelverken. |
| F48–49, F99 | Rättelse med bevarade reskontralänkar och makulering av registrerad leverantörsfaktura. Fyra PostgreSQL-prov i `payment-corrections.pg.test.ts`. | Kontrollera historiska differenser separat, särskilt andra valutor och låsta perioder. |
| M5–6 | ROT och RUT utgår från arbetskostnad och faktisk moms. 1 000 + 250 kr ger 375 respektive 625 kr. Separata kontroller av delbetalning. | Formuläret stöder en köpare. Kontrollera ägande, faktiskt utrymme och ansökan separat. |
| L2–4, L6–7, F31 delvis | Gemensamt löneunderlag för bokning och förhandsvisning, historik och semester. 120 riktade prov och 19 efter avdragsändring. | Kontrollera avtal, kvittning, semesterlöneskuld och pensionsflöde. |
| F81–82 | En transaktion för projekt, justeringar och svar. Samma formulär, fält och källa ersätts tillsammans. Två sparningar av 125 kr ger 125 kr. Fel i svar återställer hela ändringen i `tax-declaration-save.pg.test.ts`. | Kontrollera befintliga dubbletter och tydliggör ersättningsregeln i klienter. |
| B6–7 | Samma beräkning i guide, API och MCP. R34 30 000, R42 70 000, R43 17 500 och R47 52 500. 54 riktade prov och Chromium i två skärmstorlekar. | Utkast för hela kalenderår 2025–26. Kontrollera R38–39, R44–46, villkor och fondhistorik före slutexport. Se även B8 nedan. |
| KÖP-1, KÖP-4–8, F85 | Åtkomst kontrolleras före köp. En reservation för parallella försök per företag och år. En utgången rätt kan ersättas. Avbruten retur ger ingen falsk betalstatus. Kontroll av arbetsyta vid planval. Se `period-checkout.pg.test.ts`, `checkout/__tests__/route.test.ts` och `registration-plan.test.ts`. | Verifiera avstämning av okända betalningsutfall i Stripe-testmiljö. Granska ändrade prisvillkor och leverans per företagsform. Priskopplingarna Å1 och start utan period KÖP-3 kvarstår. |
| E1–2, KÖP-2 | Aktivt val av avslutat räkenskapsår i köpflödet, behållet periodval och periodbundna rapportlänkar. 44 riktade prov inklusive XLSX. Chromium med simulerade API-svar för båda köpsätten. | Verifiera verklig inloggning och historiska slutversioner i arkiv. |
| X1–4 | Kontroll av jämförelser och anläggningsnot i båda formaten. Se `k2-integrity.test.ts`. | Kontrollera utfall med samtliga stämmovarianter och tillämplig taxonomiversion. |
| D1–4, F140 delvis | Beslutstext från stämman i iXBRL. Separat årsredovisningsdatum. Kontroll av fastställelse, intygsdatum och signering. Se `annual-decision.test.ts` och `tests/audit/annual-status-regression.sh`. Ett avslut utan registrering ger ingen registreringstid. | Stäm av historiskt felaktiga statusar och underskrifter. Kontrollera egen version vid rättning och externa myndighetsprov före skarp förmedling. |
| BET-1–8 | Betald faktura behåller belopp och länk vid sen händelse. Avslutad tvist och korrigerad återbetalning avstäms. Abonnemangsbyte använder sparad lista. Tre nya röda prov före ändring, 20 gröna i PostgreSQL och 58 riktade enhetstester efteråt. | Testa samtidiga återbetalningar och avbrutna byten i Stripe-testmiljö. Stäm av tidigare avvikelser. |
| F54–55, F76, F166, F168 | Avgränsare i CSV, belopp, redigerade rader, datum och dubblettantal. Se tester av workbook-reader och skattekonto. | Omprov med stora exporter från flera banker och ändrade ingångsvärden. |
| F71–72, F74, F125 | Tomma årsgränser får inga glapp. Verifikationer inklusive utkast stoppar datumbyte. Omöppning sparar ändringslista. Bokslut och vändning utesluts tillsammans. Två omöppningar gav tidigare ±30 000 i stället för ±10 000. Explicit IB 750 och försäljning 150 ger UB 900. 12 PG-prov och 622 import- och SIE-prov. | Kontrollera tidigare avvikande perioder, hel kedja med godkännande, INK2 och jämförelser. Se F73 nedan. |
| F12, F18, F59, F188–191, F205, F207, V7–8 | Kontosummor före sidindelning, filter och rapportexport. 63 riktade prov, omprov med 1 001 verifikationer, Chromium 390 och 1 440 px samt PDF och Excel med april 300 kr och UB 9 700 kr. | Prova driftlik datamängd och jämför med oberoende huvudbok. |
| C1–5 | Kassaflöde utifrån faktiska betalningar. 48 riktade prov, 11 momsprov och läskontroll av PDF. | Manuella verifikationer med flera betalningar behöver granskas separat. |
| F27–33, L5, L8–9 | Sjukavdrag och kalender i löneflödet. Kontrollfallet ger 20 224,62 kr. 189 enhetsprov och nio PG-prov. | Kontrollera andra scheman än fem lika långa dagar och tillämpliga avtal. |
| F126–127, F142 | Rättning och omhämtning för moms, manuell hantering vid blandade underlag. 83 tester samt Chromium med simulerade svar, april ändras från 600 till 1 000. | Stäm av exporter och tidigare redovisade perioder separat. |
| F11, F89, F117, F177–180 | Registrering, inbjudan och återupptaget startval. Demodata i en transaktion. 40 enhetstester, 24 PG och Chromium 390 och 1 280 px med simulerad Auth. | Kontrollera hela mejlflödet. Äldre demobolag stoppas av bokföringsskydd vid automatisk städning. Bevara historiken. |
| F15, F56, F93–95, F107, R1 | Förhandskontroll av öppet resultat, återtag av verifiering och skilda importutfall. 396 enhetsprov, 162 vid omprov samt 24 PG. Chromium 360 och 1 280 px med simulerade svar. Saknad årslänk ska inte ge godkänd kontinuitet. | Kör verklig webbläsarimport, återstart och kontroll av föregående år efter bokslut. |
| F65–66, F217 | Tillgångspris, datum och avyttring. 105 enhetsprov, 20 PG och 8 Chromium med simulerade svar. Komma och punkt i båda fält. | Bedöm jämkning och historiska avskrivningar från underlag. |
| F68–69, V6 | Registerrader via huvudpost, datum för transaktioner, stabil sortering, kontrollfil med antal och byte. Avbryt vid registerfel. 23 prov, 15 vid omprov. PostgreSQL räknade 1 001 dokument till 501 501 byte. Exportlänken öppnar SIE-formuläret. | Omprov av 100 000 verifikationer och provåterställning i separat företag. Storleksuppskattningen har fortfarande schablon för övriga filer. |
| F73, F75, F141 | Preliminärt resultat från låst år visas separat tills bokslutet för över beloppet. ±250 på båda sidor i provet. Låsning hindras vid utkast. Upprepat godkännande ger 409. 440 enhetsprov, två överhoppade, 24 riktade prov och 18 PG med svensk tid. Fyra tidigare röda databasfall ingick i 25 gröna omprov. | Prova omöppning med faktisk årsredovisning och omräkning efter ombokning, inklusive avstämningsbesked i alla vyer. |
| F100–103, L1, L8, R2 | Utbetalningsmånad, frånvaro, första kvittens, betalfil och transaktion för frister. 212 enhetstester, 18 LB/API, tre PG med bland annat 24 datum. 12 600 kr i LB och 409 vid 200 kr differens. | Flera aktiva körningar samma månad blockeras i väntan på sammanslagen AGI. Bekräfta avrundning, Skatteverkets mottagning och bankens bryttid. Planeringen antar en bankdag i förväg. |
| F104–106, B9 | Radbundet schema och konto, kreditering återför upplösningar. B9 ger 10 000 i båda ordningarna, 28 prov. 103 riktade tester inklusive kundflöde och kassaflöde. Leverantörsprov i PG med simulerad radkö ger 240 på 1790, 60 på 2641, tre upplösningar à 80 och slutligen 240 på 6110. | Kontrollera sammanhängande kreditering före, under och efter schemat, inklusive parallella körningar. Stäm av eventuella gamla dubbla scheman före unikhetsindex. |
| F128–133, F138–139 | Påminnelse och svar, avgiftsvillkor, försäljning, regress, skattejobb. 85 enhetsprov och tio PG. Chromium med simulerat API 360 och 1 280 px. | Kontrollera avtal, oklara utbetalningar och vidare avräkning vid regress. |
| F163–165, F172–176 | Privat utlägg, representation, betalstatus, rättelse och mobil. 487 enhetsprov och 287 vid omprov inklusive F104. Chromium med simulerat API och två PG för konteringar. | V1 avvisar privatbetalning. Särskild hantering krävs för periodisering vid omvänd moms eller begränsad avdragsrätt. |
| Å1 blockerad | Skrivskyddad kontroll av Nordklarts Supabase-katalog 2026-12-29. Engångsversionen 2 495 kr och sex publika månadspriser saknar prisreferens. Kassa ska ge 409 när pris saknas och kassan i övrigt är konfigurerad. | Bekräfta matchande priser, skatt och miljö hos rätt Stripe-konto. Publicering är en separat driftåtgärd. |
| KÖP-3 | Aktiv bekräftelse skapar tomt år före betalning, även brutet år. Två samtidiga anrop återanvänder året. 13 kassaprov, två PostgreSQL-prov och Chromium 390 och 1 280 px mot simulerade svar. | Året kvarstår vid avbrott, utan köprätt. Kontrollera avbruten och betald session i rätt testkonto när Å1 är löst. |
| F16, F77–80 | Kontrollerad omklassificering före sparande, felkod för fel bolagsform, ofullständigt underlag och ogiltig jämförelse. Årsväljare och granskningssteg före sparande från föregående år eller JSON. | Prova med verklig tidigare årsrapport. JSON kräver matchande Nordklart-år och organisationsnummer. Ingen import av PDF. |
| Å3 delvis, Å4 delvis, Å5, Å6 delvis | Stoppa saknat ramverk. Markera K3-utkast. Personal trots avrundning till noll, brand efter balansdagen, obesvarade noter och kalendergräns 30 juni efter 31 december. Riktade årsprov i två omgångar 171 och 121. | Kontrollera K3, flerårsöversikt, samtliga stämmovillkor och färdiga dokument mot oberoende facit. |
| F83 | Omföringen från 2099 och beslutet bokförs i samma transaktion. 18 PG inklusive utebliven fastställelse, ändrat saldo, fel kontering och nytt försök. | Kör hela kedjan från signerad årsredovisning till utbetalning i testbolag. |
| F14 | Samma sparande returnerar samma ID och hash. 125,49 kr bevaras. PG med två samtidiga anrop, ändring, återgång och rensning. 24 enhetsprov för periodisering och utdelning. | Prova upprepat godkännande i öppet år genom gränssnittet och verifiera återföring nästa år. |
| F108, F160 | Ändrad låsningsordning i dokumentationen, förhandsvisning i v1 och låskontroll. Bolagskortet bevarar Nexts navigeringsbesked. | Omprov med genererad klient och webbläsare mot sammanhängande testmiljö. |
| F36–37, F60, F88, F201 | Nollvärden, procenttal och avbrutna kontoval. 316 enhetsprov och Chromium 390 och 1 280 px för F60, F88 och F201. | Prova med fördröjt svar i flera öppna flikar. |
| F153–155 | Lönebesked med samma namn, teckensnitt och besked om avstängda utskick. 36 enhetsprov och Chromium 360 och 1 280 px inklusive delvis misslyckad ZIP. | Kontrollera typsnitt och arkiv från produktionsbygge med syntetiska mottagare. |
| E3–7 | Förnyad kontroll, läsfel, avslutad hämtning och räkning av faktiska exportpaket. 67 enhetsprov och fem simulerade webbläsarfall. | Bekräfta i samma flöde mot sparade körningar och hämtade filer. |
| F06 delvis, F45, F111, F143–144 | Kassakonto, länkar till verifikation, valutakurskälla, kommunlista och API-svar. 427 riktade prov, 32 klientprov mot lokala hanterare och syntetisk databas samt Chromium 390 och 1 440 px. | Kör om klientproven med nya förhandsvisningen. Kontrollera externa tjänster separat. |
| F86–87, F123–124, F156–159, F118–121, F145–147 | Bolagsbyte, lagring, byrårelationer, team och inbjudan. 395 enhetsprov, sex PG och Chromium 360–1 280 px med simulerade svar. | Prova e-post, inloggning och skärmläsare. Äldre bolag kan visa kort ID när namnet inte är läsbart. |
| R3 delvis avskriven | Nytt skrivskyddat prov mot Nordklart via `tests/audit/agent-register-check.py`. PostgreSQL tolkar hela filen och ger 108 av 108 identiska texter. Den äldre jämförelsen använde fel textunderlag. | Liggaren saknar fortfarande `20260925142001_seed_agent_atom_bodies.sql`. För swedish-cius-and-specifics har drift version 3 och 3 147 uppskattade token mot filens 4 och 3 149. Fastställ historiken före en eventuell komplettering. Inget har skrivits i drift. |
| R4 | Läsning i Supabase gav noll avvikelser i månadsslut och inbjudningsroller. Båda reglerna formellt validerade i PG17 via 153000. | Ingen validering i drift. Kontrollera åter före planerad migrering. |
| F04, F44, F58, F61, F98 | Verifikationsserier, obligatoriska fält, kopiering, avrundning och faktisk lucka. 126 enhetsprov och sju PG. | Kontrollera full återimport av SIE efter kopiering. |
| F34, F50, F52–53, F109–110, M12, V1–2, F19 | Valuta och delbetalning, OCR, filurval, träffar, listor och genvägar till kvitton. 163 och 220 enhetsprov samt 20 PG. | Extern avstämning av betalfil och partiella bankutfall återstår. |
| F38–40, F167, F170 | Ångra, skattefält, kalender, status och borttagna länkar. 300 enhetsprov, sju midnattsprov, PG och Chromium 390 och 1 280 px. | Bortkopplingar loggas framåt. Tidigare okända länkar kan inte härledas. Skapa och koppla utkast sker i två steg med manuell kontroll vid fel. |
| F03, F20, F112–113, F204, F115 | Sökning, valfria fält, arkivstatus, fakturautkast och förval. Ett PG-prov för kundarkivering. Samlat omprov med bland annat betalning, proforma och bilagefilter gav 25 godkända. | Kontrollera sökning och arkiverade kunder genom verkligt sidbyte i testbolag. |
| F63–64, F134–135, F202–203, F51, F62, F218 | Proforma, utkast, återkommande faktura, momsval, kreditlänk, förhandsvisning och felbesked. Samtidig omvandling provad i PG. 224 av 226 följt av rättade testdata och omprov 26 och 53. Chromium F202. | Följ schemalagd faktura genom leveranskvittens i testmiljö. |
| F35, F96, F148–152, V3–5 | Bilagor, bortkoppling, datum, valuta, dokumentstatus och globalt filter. 158 enhetsprov, 18 vid omprov samt ett och sex PG. | Kontrollera stora inkorgar, återkoppling och samtliga filter i sammanhängande testmiljö. |
| F21–22, F136–137 | Bankavstämning, aktivering, förhandsreferens och återupptaget Bankgiroutkast. Chromium F21, PG för omtag och avvikande partner. | Kontrollera mot bankens testmiljö. Ingen ansökan skickad. |
| Å2 delvis | En syntetisk fordran 100 EUR till kurs 10 omvärderades till 11. Saknad kurs stoppade försöket. Nytt fel i avstämning mot ursprungskurs rättat via 153100. Nytt försök gav exakt en omvärdering, en bokslutsverifikation och 100 kr återfört följande dag. | Den historiska orsaken till YE_NOT_READY kan inte avgöras av dagens prov. Kör även leverantörsskuld, förlust och ersättning av tidigare omvärdering. |
| F26 | BAS 19xx får 7281 enligt INK2R 2.26, kopplingstabell 241119. NE B9 behåller 7280. Automatisk jämförelse för samtliga katalograder i gruppen. | Befintliga användarredigerade konton ändras inte. Granska nya blankettversioner separat. |
| B8 delvis | Separat K1-utskrift från 2026 enligt BFNAR 2006:1 bilaga 2 ändrad genom 2026:3. Särskild avstämning mot bokfört resultat före utskrift. Chromium 390 och 1 280 px, A4 med syntetiska värden. 85 prov för NE, K1, INK2 och API. Därefter 27 riktade prov inklusive faktisk balans, rubriker och resultatkontroll. | Manuell underskrift och arkivering, äldre versioner och ordinarie årsbokslut externt. Oberoende granskning av underlag och slutlig handling återstår. |
| Å3–4 delvis | K2-prövning på lämnade svar och separat revisionsbedömning. Val och regelversion per år, K3 utkast. Registrerat säte utan postort som reserv. Kommentar vid större variation än 30 procent för full resultaträkning i K2, med samma uppgift i PDF och iXBRL. 30 regelprov och 202 kombinerade inklusive dessa, Chromium 390 och 1 280 px. | Förköpskontrollen är preliminär. Kunder kan välja bokslut med extern färdigställning. Kontrollera lagrad prövning, revisorsintyg och alla fyra åren mot externa facit. |
| F90–92, F181–187, F122, F208, F211 | Förslagsstatus, redigering, minne, anteckningar, filter, profil och reservsvar. 258 enhetsprov, 40 API-prov, två PG, Chromium 390 och 1 280 px. | Följ upp osäkra sidoeffekter manuellt innan nytt försök. Prov med verklig modell och nätavbrott återstår. |
| F23–25, F116, F206, F07, F97, F161–162, F171, F192, F209–210, F212–213, F215–216, F219 delvis | Meny, formulär, språk, filval, länkar och rapporter. Chromium 320–1 440 px med syntetiska svar. 100 kundknappar, 17 rapportval och tangentbord. | Återstår bland annat alla nio vyer F24, övriga klickytor F23, FAQ F25, förhandsgranskning F97, samtliga formulär F209/212/215/216, Firefox och skärmläsare. |
| F09, F17, F70, F214, R5 delvis | Delad läsning av ingående balans inom en sidförfrågan, separat kopia per rapport. 29 riktade prov. 74 ytterligare tester samt syntetiska [SQL-mätningar](prestanda-omprov.md). | Verifiera p95 för jämförelseår under jämförbar belastning. Full blandad inloggad last kräver jämförbar miljö och separat lastgenerator. Ursprunget till temporära skrivningar i drift är inte fastställt. |
| F08 | 7 av 7 datumprov både i UTC och Europe/Stockholm. CI kör båda. Två syntetiska balanserade SIE-fall med respektive utan 8999 ersätter lokalt filberoende. | Följ upp stabilitet i full CI med normal tidsgräns. |

## Fördjupade omprov

| ID | Ändring och bevis | Återstår |
|---|---|---|
| T8 | Enligt 2 § [lag 1991:687](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1991687-om-sarskild-loneskatt-pa_sfs-1991-687/) granskas plusposter, minusposter och tidigare negativt underlag. INK2 7132/7133 och INK2S 8022 sparas tillsammans. PG verifierar bytet från positivt till negativt. 100 INK2-prov och 19 bokslutsprov. Simulerad inmatning vid 390 och 1 280 px gav 3 001 kr negativt underlag vid 100 000 − 85 000,60 − 18 000,40. Vid 80 000 kr i godkänt underlag blir skatten 19 408 kr. Överbokning kräver avstämning. | Kontrollera inmatade delbelopp mot redovisningen och negativa underlag mot föregående deklaration. Externt facit och kontrollprogram för rätt beskattningsår återstår. |
| F136–137 | Bankgiroutkast kräver både medlems- och tjänstekontroll. 23 PG-prov omfattar även databasens funktionskontrakt och index. | Verifiera partnerns faktiska godkännande i testmiljö. |
| Å3 | Åldre K2-underlag utan uppgifter om behörighet för regelverket behöver kompletteras. Omprov med beslutsdatum och PDF gav 125 godkända. | Verifiera svar och revisionskrav för det enskilda företaget. |
| F140, Å6 | Tidigare underskriftsunderlag bevaras vid ny version. Tidigare id får ingen effekt på nytt utkast. Datum i svensk tid. Ett PG-prov vardera i `annual-signature-version.pg.test.ts` och `annual-report-audit-trigger.pg.test.ts`. Dessutom 140 års- och iXBRL-prov, 18 riktade prov inklusive sju för signeringsanropet och Chromium för privat och publikt AB. BankID-texten påstår inte längre att stämman redan ägt rum. | Kontrollera verkligt signeringsflöde i leverantörens testmiljö och lagstadgade frister mot externt facit. |
| F09, F17, F70 | SIE hämtar jämförelseårets resultat i ett anrop. 53 enhetsprov och 2 PG-prov. 7 000 resultatkonton gav rätt belopp på cirka 2,49 s i en belastad testmiljö. | Full last med 100 000 verifikationer och separat lastgenerator, se [mätningar](prestanda-omprov.md). |
| T2, T8 | En begäran om granskning utan uttryckligt godkännande markeras som väntande. Tre nya API-prov i `tax-adjustment-review.test.ts`, inklusive dubbla värden och felaktig blankett. | Kontrollera importerade justeringar med flera källor mot verkligt deklarationsunderlag. |
| Å3, KÖP-3 | För AB kontrollerar kassan på servern bolagsform, regelverk och samma årsgränser innan K2-köp. Alternativet extern färdigställning kräver aktiv bekräftelse. 18 kassaprov inklusive fem AB-fall, Chromium 390 och 1 280 px mot simulerad kassa. | Å1, testkonto och prov av hela kedjan till bokslut krävs. Svaren måste granskas på nytt vid årsredovisningen. |
| R3, R4, F143 | Nyinstallation och uppgradering från 494 till 550 filer gav lika schema. Återläsning gav lika kontrollsummor för 286 tabeller. Kurskälla bevarad som okänd för 159 äldre testfakturor. 42 PG-prov och 12 valutaprov. | Se [databasprovet](databas-omprov.md) för skillnaden i villkorstext, historik och återstående driftkontroller. |

## Driftgräns

Manifestet omfattar 550 migreringar. Nyinstallation och uppgradering gav samma resultat i tio schemakontroller. [Databasprovet](databas-omprov.md) beskriver återläsning, kontrollsummor och ett textuellt avvikande villkor. Kontrollera historiska data och graderad utrullning före eventuell driftändring. En läsning av prisuppgifter i Supabase ingår. Inga skarpa betalningar, inlämningar eller databasändringar ingår i denna körning. Se [bokslutsunderlaget](plan-bokslut.md) och [årsredovisningsunderlaget](plan-arsredovisning.md) för rättskällor och beloppsprov.

## Granskad serveråtgärd för F90

`app/api/pending-operations/[id]/route.ts` kräver skrivrätt via `withRouteContext`, läser förslaget och transaktionen i det valda företaget och beräknar förhandsvisningen på servern. Serverklienten används för ett anrop till `replace_pending_category` med användaren från sessionskontexten. Funktionen i migration 192500 kontrollerar skrivrätt igen, låser rätt företags väntande kategoriförslag och kräver samma transaktion och ändringstid samt avsaknad av bokföringslänk. Den nya raden och den gamla radens ersättningsbesked sparas tillsammans. Två samtidiga redigeringar får högst en efterföljare.

## Tidigare samlade prov den 29 december 2026

- `npm run typecheck` godkänt efter rättning av typningen i pensionsprovet. `npm run check:guards` godkänt inklusive manifest och interna länkar.
- Hela enhetssviten på `f384089` med `TZ=UTC npm test -- --maxWorkers=3 --testTimeout=90000` gav **7 172 godkända av 7 172** i 605 filer. I en tidigare körning under förändring misslyckades 12 SIE- och INK2-prov. Alla dessa ingår i den godkända körningen.
- Hela PostgreSQL-sviten med `npm run test:pg -- --maxWorkers=1 --testTimeout=90000` gav **977 godkända av 977** i 150 filer på den uppgraderade databasen. På nyinstallation fick vi först 972 godkända och fyra testfel. De enda kodändringarna efter `f384089` i denna omgång gäller två PG-testfiler. Signeringsprovens räkenskapsår slutar nu före signering. Ett nytt prov bekräftar att underskrift på balansdagen stoppas och samtycket rullas tillbaka. Signaturhistoriken ingår i kontrollen av tabeller utan läsrätt för medlemmar. Riktat omprov gav 17 av 17 godkända före den godkända helkörningen.
- Produktionsbygget på en isolerad kopia av `f384089` med `npm run build` genererade 363 av 363 sidor. Syntetiska miljövärden användes. Publika priser kunde inte hämtas och riktiga bank- och AI-anslutningar ingick inte. Verifiera konfiguration och tjänster i rätt testmiljö inför release.
- Fyndloggens sökning och prioriteringsfilter samt K2-kassa, extern färdigställning och pensionsunderlag kontrollerades i Chromium vid 390 och 1 280 px. Nätverksanropen var simulerade.
