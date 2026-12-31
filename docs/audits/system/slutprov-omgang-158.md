# Första fakturan efter provperioden

31 december 2026 · Å1 · lokal PostgreSQL med 601 migreringar

[Integrationsprovet](../../../tests/pg/stripe-checkout-activation.pg.test.ts) följer sex månadsabonnemang från kassan genom 14 kostnadsfria dagar till första betalda period. Det använder signerade syntetiska händelser med periodgränser i nyttolasten. Databasens klocka flyttas inte. Varje test rullas tillbaka.

## Förväntade och kontrollerade belopp i kronor

Priserna kommer från [testkatalogen](underlag/stripe-test-133.tsv). Vi använder 25 procent moms som räkneexempel. Stripe-testkontot visade `not_collecting`. Hur säljaren ska debitera moms återstår att belägga.

| Plan | Vid köp | Netto | Moms i provet | Första fakturan |
|---|---:|---:|---:|---:|
| agency_plus | 0,00 | 1999,00 | 499,75 | 2498,75 |
| agency_pro | 0,00 | 3999,00 | 999,75 | 4998,75 |
| agency_start | 0,00 | 799,00 | 199,75 | 998,75 |
| company_plus | 0,00 | 999,00 | 249,75 | 1248,75 |
| company_pro | 0,00 | 1399,00 | 349,75 | 1748,75 |
| company_start | 0,00 | 799,00 | 199,75 | 998,75 |

## Vad som kontrollerades

- Efter `customer.subscription.updated` och `invoice.paid` har rätt abonnemang status `active`. Den nya månadsperioden börjar när provperioden slutar.
- Köparen kan läsa fakturan för rätt företag, Stripe-kund och abonnemang. Fakturadatum följer den slutliga fakturan. Valuta, belopp och PDF-adress stämmer.
- Upprepad leverans av samma betalningsbesked ger en faktura och en fakturahändelse. Den ursprungliga kassan står kvar på noll kronor.

Kör med `npm run test:pg -- stripe-checkout-activation --maxWorkers=1` mot projektets isolerade testdatabas. Provet omfattar appens kassafunktion, webhook och databasfunktioner. Ingen PDF hämtades och ingen extern betalning genomfördes.

Å1 är fortsatt blockerad. Testkontot saknar skatteregistreringar och mottagare för direktleverans. Ett fullständigt omprov kräver verifierade säljaruppgifter och en separat mottagarmiljö. F09, F17 och F70 behöver fortsatt en separat lastgenerator och en driftslik testmiljö.

## Samlad verifiering

203 PostgreSQL-prov godkända i nio filer efter utökningen av sex fall. Typkontroll, ESLint och projektkontroller godkända. Inga produktionsändringar, skarpa betalningar eller inlämningar.
