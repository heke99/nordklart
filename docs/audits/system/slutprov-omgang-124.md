# Omgång 124 · Eget kapital, extrabetalningar och SIE

30 december 2026. [PR 31](https://github.com/heke99/nordklart/pull/31) utgår från `d2c3f15c` på main. [Sju öppna fynd](slutprov.md) kvarstår. Underlaget för den här omgången är syntetiskt.

## Å4 · Historiskt eget kapital

Tidigare saknade formuläret fält för kapitalförändringar och API:t ersatte ej angivna belopp med noll. Nu krävs ingående kapital, ökningar, minskningar och årets resultat. Summan ska motsvara det verifierade saldot före uppladdning. Noll anges uttryckligen. Formuläret återställs efter lyckad uppladdning.

13 prov av [formulär och API](../../../tests/unit/historical-equity-evidence.test.ts) med simulerade databassvar kompletterades med [PostgreSQL-provet](../../../tests/pg/historical-equity-amounts.pg.test.ts). Databasen sparade rätt dokument och saldo för 25 000,00 + 100,55 − 1 000,20 − 100,05 = 24 000,30 kr. Ett öres differens i beräkningen respektive mot huvudboken avvisades var för sig.

## Å4 · Redan bokförd omföring i K2

Vid ett lokalt utdelningsbeslut bokfördes 80 000 kr i omföring och 40 000 kr i utdelning. Bara utdelningen hade en länkad kapitalhändelse. K2 kunde då visa en oklassificerad förändring med totalbelopp noll, trots att fördelningen mellan två kolumner gick att förklara.

[Årsredovisningen](../../../lib/bokslut/arsredovisning/equity-rollforward.ts) kan nu redovisa en omföring även när händelsen saknas. Det krävs en enda bokförd och ej vänd omföring för företaget och perioden. Exakt två motsatta rader på 2099 och 2098 ska stämma mot ingående 2099 på öret och föregående års redovisade resultat efter avrundning. En redan länkad verifikation används inte igen. Inga verifikationer eller kapitalhändelser skapas. Avkortad händelselista eller saknat totalantal stoppar rapporten.

Vinst och förlust på 10 000,50 kr samt två ofullständiga läsningar gav fel utfall före ändringen. 146 prov i fem filer godkändes efteråt, inklusive [kapitaltabellen](../../../lib/bokslut/arsredovisning/__tests__/equity-rollforward.test.ts), PDF och iXBRL. Detta verifierar de provade fallen. Bolagets beslut, faktiska noter och taxonomi återstår att kontrollera.

**Kvar vid stängning.** Två separata lokala stängningar med resultat +1 000 och −1 000 kr gav ingående balans på 2099 nästa år utan separat omföring. Det finns då ingen verifikation att återanvända. Kontrollera när omföringen ska göras mot beslut och ordinarie arbetsgång. Vid automatisk bokning måste även återöppning och tidigare importerade omföringar provas. Dagens återöppning begränsar ytterligare bokföring i nästa period.

## KÖP-6 · Två betalningar för samma år

Tre fall gav HTTP 500 även vid bekräftad full återbetalning av extrabetalningen. [Webhooken](../../../app/api/stripe/webhook/route.ts) kräver nu att återbetalningsbeskedet har lyckats och att databasen bekräftar att hela det positiva beloppet återbetalats. Då kvitteras beskedet med HTTP 200. Delbelopp, misslyckanden och oklara uppgifter kräver fortsatt avstämning. Det separata beskedet om själva extrabetalningen utan eget köp ger fortfarande HTTP 500 och kräver granskning.

[Fem integrationsprov](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) använder signerade syntetiska händelser, HTTP-hanteraren och verkliga databasfunktioner. En lokal adapter översätter Supabase-anrop till SQL. Båda betalningsordningarna och olika återbetalningsordningar provades. Rätt köprad behölls. 82 databasprov i fem filer och 74 enhetsprov av webhooken passerade. Externa Stripe-händelser, historiska fall och moms är fortsatt öppna.

## F17 · Sen transaktion under export

[Provet](../../../tests/audit/extended/sie-concurrent.mjs) med `--late` ändrade konto 1930 i en öppen transaktion. En senare transaktion sparades före exportstart. Den första ändringen sparades medan appen räknade saldon. Tidsstämpeln var då äldre än den senaste lästa. Före rättningen levererades en fil med HTTP 200 efter 7 185 ms.

[SIE-exporten](../../../lib/reports/sie-export.ts) läser nu senaste tid och exakt antal poster i företagets ändringslogg tillsammans. Efter läsningen av nya poster ska det nya totalantalet kunna förklaras. En differens kan ge ett försiktigt stopp även för en orelaterad sen ändring. Kontrollen förutsätter en växande logg och täcker endast loggade ändringar med företagskoppling. Enskilda journalrader saknade företags-id i provets logg. En sammanhållen transaktionsbild för hela exporten är ännu inte verifierad.

| Fall | Svar | Nytt försök |
|---|---|---|
| Sen transaktion | 409 efter 8 574 ms | 200 efter 7 673 ms |
| Ordinarie ändring | 409 efter 5 999 ms | 200 efter 5 637 ms |

Båda omproven stämde mot 121 verifikationer och 363 rader med 100 000 verifikationer föregående år. Tre samtidiga exporter med 1 502 konton tog 12 414, 9 877 och 13 072 ms och gav vardera 104 530 byte. De sex avbrotten vid företagsval gav HTTP 503 och det ursprungliga valet fanns kvar efter återhämtning.

## F17 och F70 · Blandad last

| Prov | Omgång 123 | Omgång 124 |
|---|---:|---:|
| Median för fyra varma SIE-exporter utan annan last | 8 434 ms | 5 844 ms |
| Median för sex exporter under blandad last | 13 758 ms | 9 922 ms |
| Median för tolv företagsbyten | 5 694 ms | 4 121 ms |
| Byten inom tre sekunder | 0 av 12 | 0 av 12 |
| Godkända listläsningar | 282 av 282 | 282 av 282 |

Lastgenerator och app delade maskin. Skillnaden mellan körningarna kan bero på mätmiljön. Databasfrågorna var också snabbare. Det går därför inte att tillskriva den ändrade loggkontrollen förbättringen. [SIE](underlag/sie-124.tsv), [byten](underlag/byten-124.tsv), [listor](underlag/listor-124.tsv) och [val av företag](underlag/val-124.tsv).

## Testmiljö

Första GitHub-körningen av betalningsproven föll i Node 20 där inbyggt WebSocket-stöd saknades. Databasjobbet använder nu samma Node 22 som huvudbygget. [Ny körning](https://github.com/heke99/nordklart/actions/runs/52856438202) klarade också sju datumprov i vardera UTC och Europe/Stockholm.

## Samlad verifiering

Bygget av 2a4432da skapade 365 av 365 sidor och rutter. 8 993 av 8 993 enhetsprov i 684 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. På den senare koden passerade 146 riktade årsredovisningsprov och 74 webhookprov. GitHub verifierade ac5e1a4d med 1 097 av 1 097 PostgreSQL-prov i 170 filer. Lastproven kördes lokalt på en delad maskin. Inga nya migreringar. Inga skarpa betalningar eller inlämningar.
