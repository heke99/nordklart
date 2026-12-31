# Prisbyte, övergång till K2 och ingående balans

31 december 2026 · PR 31 · d2ee5d80

## Å1 – när en gammal betalningslänk har gått ut

En tidigare prisversion kunde blockera beställningen efter att länken gått ut om aviseringen aldrig kom fram. För engångsköp sökte [kassan](../../../app/api/billing/checkout/route.ts) efter dagens prisversion trots att databasens reservation gäller hela räkenskapsåret.

Kassan söker nu efter en pågående betalning för rätt bolag och räkenskapsår. Vid prisbyte jämförs den reserverade offerten med den ursprungliga katalogversionen. [Stripe-kontrollen](../../../lib/billing/stripe.ts) måste även styrka rätt pris för en utgången äldre länk. När länken är utgången och obetald kvitteras det med HTTP 409. Kunden kan därefter själv beställa till det nya priset. Ingen betalning startas automatiskt. Om reservationen ändras under kontrollen får den inte skrivas över.

[33 lokala fall](../../../app/api/billing/checkout/__tests__/route.test.ts) omfattar engångsköp, abonnemang och tillägg. 29 föll före rättning. Simulerade svar omfattar även saknat lokalt sessions-id, aktiv eller genomförd betalning, fel pris och oklara svar. En annan skapare, kund eller koppling till grundabonnemang kräver fortsatt avisering eller avstämning. Å1 förblir blockerad för slutprov av faktisk skattehantering, direktleverans från Stripe och retur till appen.

## Å3 och Å4 – vad som går att styrka

[Historisk databasavstämning](underlag/ars-drift.json) visade att 17 av 17 balanskonton stämde mellan bokförd utgående balans och den följande periodens bokförda ingående balans. Det gäller ett enskilt årsskifte. Förekomst av registrerade företagsuppgifter och frånvaro av motstridiga regelverksfält styrker inte riktigheten mot original. [En senare kontroll](slutprov-omgang-72.md) saknade årsredovisningsversioner. Inga verifierbara original för jämförelsen hittades i projektets provunderlag.

[Äldre K2](https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf) och [K2 för nya perioder](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf), punkterna 20.1 och 20.10, ligger till grund för [övergångsupplysningen](../../../lib/bokslut/arsredovisning/k2-transition.ts). Vid övergång till K2 anger noten om redovisningsprinciper att jämförbarheten kan brista. För äldre perioder skiljer modellen första tillämpning från återgång. Nybildade företag får ingen övergångstext. Externt verifierade jämförelsetal fastställer inte i sig vilket regelverk som användes föregående år. Det behöver då anges före slutversionen.

Tre nya prov föll före rättning. [PDF-texten](../../../lib/bokslut/arsredovisning/__tests__/pdf-amounts.test.ts) och [iXBRL-faktumet](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) kontrollerades för både engångsköp och abonnemang. Borttagen upplysning stoppade digital fil. Kontrollera fortfarande bytet mot tidigare års regelverk, rätten att byta, ingående eget kapital, eventuella omräkningar och bilagor samt företagets faktiska revisionsplikt.

## F17 – ingående balans och jämförelse med SIE

Med en svarslimit på 350 konton läste vanliga rapporter bara 350 av 351 både från en bokförd öppningsverifikation och från beräknad historik. [Två prov](../../../lib/reports/__tests__/sie-counted.test.ts) återskapade bortfallet. SIE hade redan en kontroll av antalet men historiken kunde beräknas på nytt för varje sida.

[Rapportläsaren](../../../lib/reports/opening-balances.ts) stämmer nu av varje sida för bokförda öppningsverifikationer. [Migrering 591](../../../supabase/migrations/20261231054500_prior_balance_snapshot.sql) ger alla beräknade ingående saldon i ett svar under anroparens databasroll. Om funktionen saknas används kontrollerad sidindelning. Saknade svar, upprepade konton och ogiltiga belopp i den beräknade historiken avbryter läsningen. [PostgreSQL-provet](../../../tests/pg/prior-balances.pg.test.ts) kontrollerade 1 502 konton inklusive ören samt att det andra företagets användare inte fick några rader.

[Sex mätningar](underlag/sie-141.tsv) växlade mellan äldre schema och migrering 591 i den lokala volymmiljön. [Provet](../../../tests/audit/extended/sie-opening-snapshot.mjs) använde en inloggad klient, lokal PostgREST och 100 000 verifikationer föregående år. SIE-generering och PC8-kodning gav sex byteidentiska filer med 122 verifikationer och 365 rader. Medianerna var 2 715 ms med sidindelning och 2 611 ms med den nya funktionen. Båda fick plats i ett anrop för just detta bolag. Provet omfattade inte webbläsarnedladdning eller blandad last. Tre mätningar per metod kan inte belägga en prestandavinst. F09 och F70 har inga nya mätningar sedan [omgång 140](slutprov-omgang-140.md).

## Samlad verifiering

1911 riktade enhetstester och 57 PostgreSQL-tester godkända. Databasen i migreringsprovet hade 591 migreringar. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Sex byteidentiska SIE-filer i en separat lokal testmiljö. Inga skarpa betalningar, inlämningar eller produktionsändringar.
