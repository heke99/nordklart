# Prisversioner och belopp i årsredovisning och årsbokslut

Omprov den 30 december 2026 från `0dbfb54` till `37bb351`. Fyra öppna poster har fått ytterligare prov. Inga skarpa köp, inlämningar eller ändringar i drift gjordes.

## Å1 och KÖP-8 — från utkast till kassa

1. [Databasprovet](../../../tests/audit/catalog-drafts.sql) läste [sju verifierade Stripe-testpriser](underlag/stripe-test-75.tsv). De återlästa produkt- och prisreferenserna från testkontot användes enbart som indata i den lokala PostgreSQL-databasen med 567 migrationer. Provet skapade utkast, satte momskod, kopplade Stripe, publicerade lokalt och kontrollerade belopp i öre, valuta, intervall, provtid, momsbehandling och exakt en aktiv version per plan. Alla sju nekade efterföljande koppling till den aktiva versionen. Transaktionen rullades tillbaka. Ett andra prov med syntetiska referenser gav samma resultat.
2. För att upprepa det syntetiska provet, använd psql mot en isolerad lokal testdatabas från repots rot med `-f tests/audit/catalog-drafts.sql`. Provet kräver planerna och deras funktioner från projektets migreringar. Inga anrop görs till Stripe.
3. En skrivskyddad jämförelse i Supabase gav 14 provdagar på både plan och version för de sex abonnemangen, noll för engångsköpet. I det lokala omprovet gav en version med noll eller sju dagar felaktigt planens 14 dagar. 731 godkändes och avtalsvillkoret kunde kortas utan besked. [Kassan](../../../app/api/billing/checkout/route.ts) använder nu vald version och respekterar noll. Ett tidigare abonnemang ger ingen ny provperiod. Administratörsvyn och kassan följer samma gräns på 0–730 hela dagar.
4. Ytterligare två [prov](../../../app/api/billing/checkout/__tests__/route.test.ts) visade att blanksteg som prisreferens eller produktens momskod accepterades. Båda ger nu 409. Köpvyn visar att betalning inte är klar när pris, momskod eller giltig provtid saknas.

**Återstår.** Det tidigare svenska momsprovet gav `not_collecting`. Ingen skatteinställning ändrades. Bekräfta faktisk skattehantering och stäm av fullföljt testköp mot köpbehörighet, villkor, åtkomst och faktura. Den lokala transaktionen styrker hur katalogen fungerar. Den har ingen koppling till ett genomfört köp.

## Å4 — K2 i PDF och iXBRL

- [PDF-provet](../../../lib/bokslut/arsredovisning/__tests__/pdf-amounts.test.ts) ändrade belopp, tecken och rader. Förkontrollen och slutversionen jämför nu även årets visningsrader och båda balanssummorna med en ny beräkning från rapportmodellens belopp. Saknad modell stoppar slutversionen. En ändrad visningsrad ska upptäckas även om samma fel kopierats till PDF-underlaget.
- Vid återläsning av en genererad PDF med pdftotext gav årets och föregående års kolumner nettoomsättning 21 300 respektive 20 000 kr, externa kostnader −1 456 respektive −3 000 kr och resultat 19 844 respektive 17 000 kr. Båda sidor av balansräkningen summerade till 25 150 respektive 17 000 kr.
- [iXBRL-provet](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) anropade exporten med simulerade databassvar för engångsköp respektive abonnemang. Varje utkast innehöll 122 rader för två år. Testet kontrollerade 244 taggade belopp per utkast. Två prov visade minustecken framför noll när fjolårets kostnad höll raden synlig. Nu visas noll utan tecken.

**Återstår.** Exemplen använder testdata. Stäm av faktiska bolagsspecifika upplysningar, skilda jämförelseår, redovisningsprinciper och taxonomi mot oberoende underlag. K3 är fortsatt ett utkast.

## B8 — K1 för underskrift

- [K1-proven](../../../lib/reports/ne-bilaga/__tests__/k1-route.test.ts) visade att rätt nettobelopp på konto 2010 inte garanterade att rätt resultatkonton nollställts. Varje konto stäms nu av. Nollresultat utan 2010 godtas när övriga rader stämmer. Periodlås, tidsgränser och verifikat kontrolleras igen efter läsningen.
- [Chromiumprovet](../../../tests/audit/k1-print.mjs) vid 390 och 1 280 px visade att ett återöppnat år kunde skrivas ut från en tidigare förhandsvisning. Knappen läser nu om underlaget. Vid återöppning eller ändrad företagsuppgift tas den gamla kopian bort. Direktutskrift via webbläsaren märks som utkast både före och efter den kontrollerade utskriften. Testet fångar dokumentet vid anrop till utskrift och granskar en sida via PDF. Ingen skrivare eller signering används.

**Återstår.** Kontrollera undertecknat original, arkivering och återläsning. Äldre år och ordinarie årsbokslut har separat hantering.
