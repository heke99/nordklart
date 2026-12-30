# Omgång 114 · Kassalänkar, avtalspriser och återbetalningar

30 december 2026. Kod `162f7d7f`. Å1 är fortsatt blockerad och KÖP-6 delvis verifierad. Ingen produktionsändring, betalning, återbetalning eller inlämning gjordes.

## Å1 · Vad som hindrar ett köp

[Supabase, skrivskyddad kontroll](underlag/katalog-114.sql) med aktiva produkter, planer och versioner. Belopp i SEK exklusive moms.

| Typ | Versioner | Publika | Pris per period | Med prisreferens | Med skattekod på produkten |
|---|---:|---:|---|---:|---:|
| Företag och byrå | 6 | 6 | 799–3 999 per månad | 0 | 0 |
| Bokslut | 1 | 0 | 2 495 en gång | 0 | 0 |
| Tillägg | 8 | 0 | 49–499 per månad | 0 | 0 |

[De sju huvudplanerna](../../../tests/audit/catalog-summary.sql) jämfördes med [testpriser och kassarader](underlag/stripe-test-114.tsv) hos Trafexa Nordic AB i Stripes testläge. Varje plan hade en aktiv version. Valuta, belopp och intervall stämde för alla sju. Priserna var aktiva och angavs exklusive moms. Varje kassa innehöll en enhet. Produkterna var aktiva med testkoden `txcd_10103001`. De sex abonnemangen har 14 provdagar i databasen och noll i första kassabeloppet. Engångskassan visade 2 495 kr. Uppgifterna bevisar varken avtalsvillkoren eller framtida debitering.

Alla sju kassor var öppna och obetalda. Adress krävdes, insamling av skatte-ID var aktiverad och automatisk moms väntade på platsuppgifter. Listan över skatteregistreringar i testkontot var tom även med status `all`. Inget slutligt momsbelopp kunde verifieras. Det tidigare utfallet `not_collecting` gäller det separata beräkningsprovet i omgång 75.

- [Omspelning](underlag/prisprov-114.txt) med avidentifierade prisfält och simulerat HTTP-svar. Kopiera temporärt till `lib/billing/__tests__/replay114.test.ts` och kör `npx vitest run lib/billing/__tests__/replay114.test.ts`. Applikationen godkände sju matchande testpriser och avvisade samtliga efter en ökning med ett öre i lokalt underlag.
- [Lokalt databasprov](../../../tests/audit/catalog-drafts.sql) med de sju återlästa testreferenserna. Samtliga bindningar, publiceringar och spärrar mot ny bindning på aktiv version passerade. Transaktionen rullades tillbaka. Testets antagande om 25 procent och produktkoden behöver bekräftas per avtal.
- För slutprov behövs ett isolerat Nordklart med matchande testkonfiguration, verifierad momsregistrering och bekräftade produktkoder. Slutför testköpen där och följ även första förnyelsen efter provperioden. Stäm av de åtta tilläggen separat. Koppla aldrig testreferenser i drift.

## Å1 · Rättade fel

- För sex basplaner gav en äldre sida tidigare tillgång till köp trots manuell åtkomst, kommersiell tilldelning eller läsfel. 24 nya fall föll före rättning, inklusive sex där kontrollen uteblev för utgången rätt. Kassan kontrollerar nu bokföringsåtkomst även före återanvändning. Aktiv åtkomst ger 409, läsfel 503 och utgången åtkomst tillåter fortsatt prövning. En redan utdelad extern länk stängs inte av denna kontroll.
- Sju fall med bristande momsvillkor gav tidigare tillbaka en öppen länk. Nu krävs automatisk moms utan rapporterat fel, obligatorisk fakturaadress och insamling av skatte-ID. En kassa som inväntar adress kan återupptas. Utgångna länkar kan avstämmas och en felaktig tilläggslänk kan identifieras för stängning. 217 av 217 prov i checkout och checkout-recovery godkändes.
- Fyra tidigare fel i prisvisningen rättades. Ett syntetiskt årsavtal på 100,02 euro netto visar 125,03 euro inklusive moms även när betalning är spärrad. Vid okänd inkluderad moms visas behovet av bekräftelse på kortet och inför planbyte. Ogiltigt valutaformat på avtalet ger ”Pris saknas” med bibehållen möjlighet att säga upp. 84 av 84 riktade prov i subscription-change, pricing-year-end och year-end-offer godkändes.

## KÖP-6 · Återbetalningar

70 av 70 lokala PostgreSQL-prov i duplicate-checkout-refunds, stripe-lifecycle-matrix, checkout-amounts och year-end-checkout-review. [Tre nya fall](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) visade att omlevererade betalningsbesked och äldre återbetalningssummor efter full kreditering inte ändrade åtkomst eller saldo för ett nytt köp på 2 875 kr. Kvarstående belopp på första köpet spärrade nytt köp tills det avstämda saldot blev noll. Händelserna var simulerade. Två genomförda testbetalningar, återbetalning och sena besked från betalningsleverantören återstår.

## Samlad verifiering

Bygget av 162f7d7f skapade 365 av 365 sidor och rutter. 8 751 av 8 751 enhetstester i 678 filer samt typkontroll, ESLint på ändrade filer och projektkontroller passerade. 70 riktade PostgreSQL-prov godkända. Sju testpriser stämde mot Supabase, sju lokala omspelningar och sju bindningar i återställd testtransaktion godkända. Alla sju kassor var obetalda. Ingen ändring i drift eller ny migrering. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.
