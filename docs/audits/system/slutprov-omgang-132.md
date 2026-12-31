# Dubbelbetalning, återbetalning och koncernstorlek

31 december 2026, kod `6fa9039a`. KÖP-6 är lokalt verifierat. Å1 är fortsatt blockerat och Å3 delvis verifierat. Inga skarpa betalningar, inlämningar eller ändringar i produktion.

## KÖP-6 · Två betalningar för samma år

Två separata engångskassor för Nordklart Bokslut skapades via API i Stripes testläge, med samma syntetiska kund, bolag, planversion och räkenskapsår men skilda beställningar. De sju tidigare obetalda kassorna hade löpt ut. Båda nya kassorna visade Sandbox i webbläsaren. De genomfördes med [Stripes testkort](https://docs.stripe.com/testing). Den första betalningen återbetalades helt med orsaken duplicate. Återbetalningen gjordes i provet, inte automatiskt av Nordklart.

| Order | Stripe betalt | Stripe återbetalt | Stripe netto | PostgreSQL netto | Åtkomst |
| --- | ---: | ---: | ---: | ---: | --- |
| Första | 2 495 kr | 2 495 kr | 0 kr | 0 kr | Ingen egen köprad |
| Andra | 2 495 kr | 0 kr | 2 495 kr | 2 495 kr | En aktiv köprad |

Vi läste tillbaka status från Checkout, debiteringar och återbetalningar. Båda kassorna hade status paid även efter krediteringen. Saldot måste därför stämmas av mot debiteringen och den lyckade återbetalningen. Den andra betalningen är kvar som betald i testkontot.

[Sex händelser från testkontot](../../../tests/pg/stripe-checkout-replay.json) har begränsats till de fält som provet använder. Referenser och kunduppgifter har tagits bort. API-versionen var 2026-07-29.dahlia. Testet knyter händelserna till motsvarande lokala beställningar med nya id och signerar lokalt. En simulerad utgång av den första reservationen gör det möjligt att skapa den andra för samma period. Händelsetiderna är bevarade. De fyra kreditbeskeden har samma sekund och följer ordningen i Stripes svar.

1. Vi skickade charge.refund.updated, refund.updated, charge.refunded och refund.created före köpbeskeden. Alla fyra sparades för nytt försök utan åtkomst.
2. Det andra köpet bekräftades först. Beskedet om den första betalningen kom därefter och fick HTTP 500 med STRIPE_PAID_CHECKOUT_WITHOUT_PURCHASE. Det är en avsiktlig flaggning för manuell avstämning. Även efter kreditering ligger detta köpbesked kvar för granskning.
3. Vid nytt försök fick alla fyra kreditbesked HTTP 200. Ytterligare leveranser identifierades som dubbletter. Kontrollen fann en enda köprad knuten till den andra betalningen, oförändrad åtkomst och nettobelopp enligt tabellen.

Kör [PG-provet](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) i den isolerade migrerade databasen med `npm run test:pg -- duplicate-checkout-refunds -t Dahlia`. Provet använder Nordklarts webhook och riktiga PostgreSQL-funktioner. Den lokala transporten ersätter PostgREST och externa uppslag. Stripes egna testhändelser lästes via API. Webbläsarens retur till den lokala adressen misslyckades eftersom appservern inte kördes. Varken retursidan eller direktleverans från Stripe till en driftsatt app har därmed verifierats.

## KÖP-6 · Äldre besked efter en ny återbetalning

I migrering 585 kunde ett äldre misslyckande på 100 000 öre minska ett nyare bekräftat saldo från 311 875 till 211 875 öre. Det kunde också återställa åtkomst efter en full återbetalning. Sju av åtta nya prov misslyckades före rättning.

[Migrering 586](../../../supabase/migrations/20261231005500_preserve_later_charge_refund.sql) bevarar en strikt senare bekräftad totalsumma och räknar av andra styrkta återföringar som ingick i den. Den täcker även ett lägre nytt belopp. Samma sekund eller saknad totalsumma räcker inte för att anta att en ny kredit skett. Inga gamla saldon har skrivits om.

Skrivskyddad kontroll av Nordklarts Supabase visade noll rader i vardera billing_checkout_sessions, one_time_purchases och stripe_webhook_events. Det fanns därmed inga historiska köp i de kontrollerade registren att korrigera. Produktionsregistret visade 580 migreringar. Den lokala testdatabasen verifierades med 586.

## Å1 · Återstående köpstopp

Båda testkassorna använde SEK och avstängd automatisk valutaomräkning. Automatisk skatt fick status complete med svensk testadress men gav 0 kr i moms. Testet bekräftar beloppen i just denna testmiljö. Det bekräftar inte korrekt svensk moms. Kontrollera säljarens registrering, produktkoder och avtalade belopp i isolerad testinstallation. Å1 kräver även prov av abonnemang och tillägg samt komplett leverans från appens egen kassa via webhook och retur. Inga testreferenser har lagts i produktion.

## Å3 · Koncernens balansomslutning

Vid 51 medelanställda och 48 000 000 kr i balansomslutning före eliminering kunde bedömningen godkänna K2 trots att moderbolaget ensamt redovisade 48 000 000,01 kr. Nu begärs komplettering för det berörda året. Efter eliminering kan ett lägre belopp vara korrekt. Revisionsplikten prövas separat. När koncernens belopp korrigerades till 48 000 000,01 kr för båda åren i provet klassades koncernen som större.

Fem tester återgav felet. Efter rättning passerade 258 tester, inklusive båda köpvägarna och förlängda första räkenskapsår. Bedöm verkliga företagsunderlag, bolagsordning, revisor och omräkning av omsättning till tolv månader före slutligt beslut.

Underlag finns i [ÅRL 1 kap. 3 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/), [ABL 9 kap. 1 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) och [BFNAR 2006:11 punkterna 5–6 och 12–15](https://www.bfn.se/wp-content/uploads/vl-2006-11-gransvarden-kons-2026.pdf). Kontroll av bruttometoden gäller punkt 12A b. Följ även [planens regler för årsredovisning](plan-arsredovisning.md) vid val av K2-version.

## Samlad verifiering

901 riktade enhetstester och 163 PostgreSQL-tester i tio PG-sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister godkända. Två genomförda Stripe-testbetalningar och en full återbetalning stämde mot lokala saldon efter omvänd uppspelning. Direkt webhookleverans och webbläsarretur återstår under Å1.
