# Omgång 127 · Bokslut efter import och avstämning över årsskiftet

31 december 2026. [PR 31](https://github.com/heke99/nordklart/pull/31) på `audit/nordklart-124`. Å4 är delvis verifierad. [Sju öppna fynd](slutprov.md). De två nya felen nedan följs upp inom Å4. De ingår inte som egna ID i den ursprungliga listan på 317 fynd.

## Bedömning

Omföring utan utdelning är verifierad i två lokala kundflöden. Inför driftsättning behöver berörda historiska bokslut och avstämningar identifieras. Migreringarna ändrar framtida kontroller. De rättar inte redan stängda år, signerade handlingar eller tidigare lämnade rapporter.

## Allvarligt fel · Ingående balans försvann vid stängning

Efter en SIE-import av 2024 och en ny period utan kopplad ingående balans visade rapportberäkningen saldon från 2024. Bokslutet summerade endast verifikationerna för 2025. En försäljning på 500 kr gav därför bara 500 kr på 1930 i 2026 års ingående balans. Systemet satte ändå `continuity_verified` till sant. Detta återskapades med två periodköp i separata provföretag.

| Ingående belopp på 1930 år 2025 | Förväntat 1930 år 2026 | Före rättning | Efter rättning |
|---:|---:|---:|---|
| 25 000 kr | 25 500 kr | 500 kr | Stopp före stängning |
| 26 000 kr | 26 500 kr | 500 kr | Stopp före stängning |

[Migrering 583](../../../supabase/migrations/20261231000500_verify_derived_opening_before_close.sql) använder samma beräkning av tidigare saldon som rapporterna. En öppen period utan kopplad ingående balans får spärren `derived_opening_balance_unverified` om minst ett konto har kvarstående saldo. Verifiera och koppla korrekt ingående balans innan stängning. Lägg inte till nya verifikationer utan att först kontrollera befintligt underlag.

[Databasproven](../../../tests/pg/derived-opening-close.pg.test.ts) använder syntetiska SIE-rader och simulerad arkiveringsstatus. Importens slutsteg, förhandsgranskning och bokslutsanrop går mot PostgreSQL. Efter rättningen förblev 2025 öppet utan stängningsverifikation. Ingen felaktig ingående balans skapades. Ytterligare två prov bekräftade stopp vid ett öres differens per konto och ingen sådan spärr när samtliga konton nollats.

## Allvarligt fel · Ingående balans räknades dubbelt

Efter omföring visade avstämningen 246,90 kr vid vinst på 123,45 kr och −246,90 kr vid lika stor förlust. Underlaget räknade både den äldre bokföringen och ingående balans. Sex [prov över två bokslut](../../../lib/core/bookkeeping/__tests__/year-end-atomic-close.pg.test.ts) återskapade detta. I ett av dem visade bankavstämningen 2 500 kr i stället för 1 500 kr.

[Migrering 584](../../../supabase/migrations/20261231001000_reconcile_opening_once.sql) avgränsar huvudboksraderna från den senaste bokförda, länkade och ej vända ingående balansen på periodens första dag. Det gäller kassa och bank, kontrollkonton, bokslutsunderlag och huvudboksjämförelsen för kund- och leverantörsreskontra. Rörelser på första dagen räknas med. När urvalet ändras kan tidigare avstämningar behöva förnyas. Separata historiska reskontror behöver fortfarande jämföras mot faktiska öppna poster.

## Webbläsare till databas

Lokal Next.js 16.3.2 byggdes från `9f1a393c` med npm och testadresser. Ändringarna fram till `2b4e90ae` gäller SQL, prov och migreringsregister. Chromium gick via inloggningsformuläret, lokal Supabase Auth, appens API, PostgREST och PostgreSQL 17. Båda användarna hade skrivbehörighet. [Testdata](../../../tests/audit/extended/prior-result.sql), [webbläsarprov](../../../tests/audit/extended/prior-result.mjs) och [anropsresultat](underlag/omforing-127.jsonl).

| Test | Bredd | Saldo i API och på skärm efter omladdning | Verifikationer | Rader | Kapitalhändelser |
|---|---:|---:|---:|---:|---:|
| Engångsköp, vinst | 1 280 px | 123,45 kr | 1 | 2 | 1 |
| Abonnemang, förlust | 390 px | −123,45 kr | 1 | 2 | 1 |

I båda fallen gällde omföringen 1 juli 2025. Avbryt gav ingen bokning. En ny granskning krävde aktiv bekräftelse. POST gav 201. Databasen visade rätt belopp, konton, tecken, period och länkad händelse. Spärren för 2099 försvann och förblev borta efter omladdning. Övriga krav på kontoutdrag och eget kapital återstod. Webbläsarprovet omfattar därmed omföringen, inte slutlig stängning.

Första försöket stoppades före bolagsvalet av inaktuella lokala testinställningar. Efter samordning av testtjänsterna genomfördes båda fallen före och efter saldorättningen. Lokala tjänster stoppades och den ursprungliga databasen återställdes och kontrollerades utan testbolagen. Inga kunddata, externa betalningar, myndighetsanrop eller produktionsändringar ingick. En verklig Stripe-betalning, SIE-filens externa arkivering och myndighetsvalidering har inte prövats här.

## Samlad verifiering

56 av 56 riktade PostgreSQL-prov i sex filer passerade. Testdatabasen verifierade 584 migreringsfiler. Båda inloggade Chromiumproven klarade avbryt, bekräftelse, kontroll av verifikationsrader och omläsning av huvudbokssaldot. Bygget genererade 365 av 365 sidor och rutter. ESLint och projektkontroller passerade.
