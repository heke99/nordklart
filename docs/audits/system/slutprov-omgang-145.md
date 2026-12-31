# Företagsval vid köp och återgång till kundlistan

31 december 2026 · PR 31 · försök bfd3187e · slutlig kod 3b10348d

## Å1 – en gammal köpsida kunde starta en beställning för fel företag

En användare som hanterar två företag kan öppna en köpsida för A och sedan byta till B på en annan enhet. Före rättningen kunde kassan använda det nya valet B trots att användaren såg erbjudandet för A. I lokala prov gav abonnemang, tillägg, nytt räkenskapsår och portal HTTP 200 i den situationen.

* [Köpvyn](../../../components/billing/BillingActions.tsx) skickar företagets id. [Kassan](../../../app/api/billing/checkout/route.ts) och [betalportalen](../../../app/api/billing/portal/route.ts) kräver att värdet stämmer med det aktiva bolag som servern hämtar. Avvikelse ger HTTP 409 före beställning och portalöppning. Saknat eller ogiltigt id ger 422. Äldre öppna sidor behöver laddas om. Behörighetskontrollen för köp finns kvar.
* [Betalningssidan](../../../app/(dashboard)/settings/billing/page.tsx) avgränsar förval från registreringen till det aktuella företaget. Både avbruten och slutförd kassa länkar tillbaka med ett beställnings-id. Vid återkomst kontrolleras att beställningen hör till företaget. En äldre obunden länk eller en okänd beställning ger en uppmaning att kontrollera företag och betalningsstatus. En retur aktiverar ingen tjänst.
* [Kassaprov](../../../app/api/billing/checkout/__tests__/route.test.ts), [portalprov](../../../app/api/billing/portal/__tests__/route.test.ts) och [sidprov](../../../tests/unit/subscription-change.test.ts) ingick i ett urval där 16 prov föll före rättningen och 372 gick igenom efteråt.
* [Lokala databasprov](../../../tests/pg/stripe-checkout-activation.pg.test.ts) omfattade engångsköp, sex basplaner och åtta tillägg. En avvikande företagsreferens gav 409 utan kassareservation eller Stripe-formulär. De ordinarie försöken kontrollerade returadresserna. Tillsammans med [återbetalningsproven](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) gick 83 prov igenom med verklig PostgreSQL och simulerad Stripe-trafik.

I Chromium godkändes samtliga 28 fall i [nytt försök](../../../tests/audit/checkout-retry.mjs), [abonnemang](../../../tests/audit/subscription-framework.mjs) och [räkenskapsår](../../../lib/bokslut/arsredovisning/__tests__/framework-purchase-years.mjs). Dessa prov använder lokalt simulerade svar.

En skrivskyddad kontroll i Nordklarts Supabase gav 15 aktiva prisversioner på aktiva planer, varav sex publika. Noll hade Stripe-prisreferens. Ingen separat gren fanns. Den ordinarie databasen hade inte heller indikatorn från migrering 592. Å1 kräver fortfarande en separat testmiljö med prisbindningar, momsbedömning, direktavisering från Stripe och återgång till appen.

## F09 – förnyelsetimers

Två klienter för tjänsteanrop förnyade sessioner i bakgrunden trots att ingen användarsession behövdes. Rättningen gäller den [fördjupade hälsokontrollen](../../../app/api/health/deep/route.ts) och [klienten utan kakor](../../../lib/auth/api-keys.ts) som bland annat används för anropsbegränsning via PostgreSQL.

Både [hälsoprovet](../../../app/api/health/deep/__tests__/transport.test.ts) och [provet för anropsbegränsning](../../../lib/auth/__tests__/service-client-timers.test.ts) använde verklig Supabase SDK 2.108.2 med simulerade nätverkssvar och 30 sekunders steg på testklockan. Före ändringen lämnade anropen kvar en, två och tre extra timers. Efter ändringen fanns inga extra timers efter något av de tre anropen. Det vanliga bolagsbytet använder en annan klient. Dessa två rättningar förklarar därför inte förändringar i svarstid för bytet.

## F70 – återgång till kundlistan

I försöksversionen kunde mellanprogrammet vid GET av kundlistan påbörja uppslag av det företag som anges i kakan samtidigt som det hämtar det sparade företaget. Ett svar används bara om det hör till det sparade valet. En inaktuell kaka kan medföra ett extra uppslag. Misslyckas läsningen av det sparade valet eller den relevanta behörigheten ger sidan 503. POST för själva bytet är oförändrad.

Fyra [prov](../../../lib/supabase/__tests__/middleware-company-selection.test.ts) visade att kundlistan väntade på det sparade valet innan behörighetsuppslaget startade. Efter ändringen gick alla 33 prov igenom. De omfattar överlappande läsningar, inaktuellt företagsval, saknad eller ogiltig kaka och avbrott.

**Försöket togs bort i 3b10348d.** [Återgången till kundlistan](underlag/atergang-145.tsv) mättes från navigering till dess att knappen för nästa val var tillgänglig och inrullad i vyn. Sex återgångar per profil och bygge gav följande medianer.

| Profil | Föregående version | Försök |
|---|---:|---:|
| Två konsulter | 973,5 ms | 1 179 ms |
| Serie med blandad last | 1 249,5 ms | 1 423,5 ms |

Återgången sker före nästa synkroniserade lastomgång. Små urval och delade resurser ger osäkerhet. Det fanns ingen påvisad vinst för den avsedda åtgärden som motiverade ytterligare anrop vid en gammal kaka. Slutversionens mellanprogram och tillhörande tester är identiska med 287275ad. Rättningarna för Å1 och F09 finns kvar.

## Mätningar på försöksversionen bfd3187e

Nedanstående resultat gäller enbart försöket. För senaste jämförbara prov av den behållna läsordningen, se [omgång 144](slutprov-omgang-144.md).

* **F70**. Samtliga [24 byten](underlag/destination-145.tsv) valde rätt företag. Tolv av tolv klarade tre sekunder med två konsulter. Noll av tolv klarade målet vid 50 användare, med [median 3 818 ms](underlag/byten-145.tsv). Fem ytterligare konsulter sparade [30 rätta val](underlag/byraval-145.tsv). Efter återställningen hade alla 250 konsulter och ägaren sina ursprungliga företag.
* **F17**. Alla [1 500 läsningar](underlag/last-145.tsv) vid 250 användare var kompletta. Kundlistans p95 låg på 27 811–37 614 ms vid samtidig öppning av listan och 8 556–14 765 ms vid läsning av fem register. Vid 50 användare blev [252 läsningar](underlag/byralistor-145.tsv) och [sex SIE-exporter](underlag/byrasie-145.tsv) fullständiga. Exporternas median var 6 037 ms. Skrivningarna avsåg bolagsval.
* **F09**. Alla [90 hälsoprov](underlag/byrahalsa-145.tsv) svarade korrekt. Median och p95 var 25 och 643 ms före blandad last respektive 85 och 573 ms under last. Tiden före Node under last hade p95 på 568 ms. [Processorkvoten](underlag/cpu-145.tsv) delas mellan lastgenerator och tjänster. Båda profilerna överskred 500 ms i denna omgång.

F09, F17 och F70 behöver fortfarande provas med separat lastgenerator, driftslik testdatabas och samtidig bokföring.

## Samlad verifiering

842 riktade prov i Europe/Stockholm och 728 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 83 PostgreSQL-prov för köp och återbetalningar samt 28 köpfall i Chromium godkända. Lokalt bygge och lastprov av försöksversionen. Inga skarpa betalningar, inlämningar eller produktionsändringar.
