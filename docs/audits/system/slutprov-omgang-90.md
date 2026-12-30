# Lön, deklarationer, digitala handlingar och betalning

Omprov den 30 december 2026 från `7acbfcc` till `0b660a1`. Samtliga skrivningar skedde lokalt. Nordklarts Supabase lästes endast i skrivskyddade transaktioner. Inga betalningar, inlämningar eller driftsättningar.

## Vad som fortfarande behöver verifieras

[Den skrivskyddade summeringen](../../../tests/audit/remaining-90-readonly.sql) kl. 02.14 UTC gav inga AGI-deklarationer, inga lönerader med de undersökta övriga förmånerna och inga årsredovisningar eller separata revisionsberättelser i inlämningstabellen. Frånvaron av poster ger inget besked om tidigare bankfiler eller handlingar utanför systemet.

Det fanns 18 versioner med status aktiv som saknade både Stripe-pris, produktreferens och produktens momskod. Planernas status och användningsområde förklarar skillnaden mot det tidigare urvalet om sju.

| Urval | Antal | Beslut |
|---|---:|---|
| Start, Plus och Pro för bolag respektive byrå | 6 | Köp fortsatt spärrat |
| Engångsköp av bokslut | 1 | Köp fortsatt spärrat |
| Aktiva tillägg med icke-offentlig plan | 8 | Klarlägg avtal och avsedd försäljningsväg för varje tillägg |
| Arkiverade planer | 3 | Ingen nyförsäljning. Bevara historiken |

## Å1 och KÖP-8 · Pris före köp och planbyte

Före rättning gav kassan 200 för två olika prisavvikelser och ett simulerat avbrott. Fyra planbyten gick vidare trots ändrade villkor. Betalningsvyn visade dessutom ”Välj plan” när endast produktreferensen saknades.

- [Kassan](../../../app/api/billing/checkout/route.ts) kontrollerar nu villkoren före nytt räkenskapsår, kund och reservation. Den skiljer avvikande villkor (409) från avbruten kontroll (503).
- [Priskontrollen](../../../lib/billing/stripe.ts) jämför bland annat produkt, belopp i minsta valutaenhet, valuta, intervall, antal perioder, momskod och om momsen ingår. Den kontrollerar även att pris och produkt är aktiva. [Planbytet](../../../lib/billing/change-target.ts) kontrollerar den nya versionen före schemaläggning. Uppsägning kräver ingen ny målplan.
- [Prisproven](../../../lib/billing/__tests__/price-confirmation.test.ts) använder inspelade katalogvillkor och simulerade API-svar. Lokal PostgREST gav samma fält som SQL för alla sex abonnemangen. Engångsköp avvisades som mål för byte av abonnemang.
- Den nya prisavläsningen innebär ett extra anrop i kassan. Den har åtta sekunders tidsgräns. Prova latens och faktisk behörighet i testmiljön.
- En färsk läsning från Stripe kunde inte bekräftas i denna omgång. Tidigare test gav noll i svensk moms med `not_collecting`. Kontroll av pris och momskod bevisar varken momsregistrering eller rätt skatteutfall. Å1 förblir blockerad tills skatteutfall, betalning och leverans har bekräftats i testläge.

## F100 och L1 · Förmåner och AGI

[Beräkningen](../../../lib/salary/agi/payment.ts) summerar justeringar med tecken inom respektive ruta innan ören tas bort. Kontrollen stämmer av FK012, FK013, FK132 och FK133 per specifikationsnummer. Negativ slutruta eller ogiltigt belopp stoppar processen. Gemensam AGI för flera aktiva körningar är fortsatt spärrad.

| Prov | Före | Efter |
|---|---:|---:|
| FK012 med 2,75 och −1,75 kr | 2 kr i XML | 1 kr i både XML och underlag |
| FK012 med 1,75 och −1,75 kr | 1 kr i XML | 0 kr |
| Två mottagare med 10 514,49 kr kontant och 0,01 kr i förmån vardera | 6 607 kr i månadsbilden | 6 606 kr |

Sexton nya fall återskapade fel före rättning. 329 prov i nio filer godkändes. [Betalningskontrollen](../../../lib/salary/__tests__/agi-payment.test.ts) omfattar även ändrade förmånsrutor med oförändrad totalsumma. Historiska verifikationer, mottagaruppgifter, bankens filkontroll och myndighetens egna testkvitton återstår.

## B7 och B8 · NE och förenklat årsbokslut

- R28 stoppar avdrag över angivet överskott även vid ofullständig kontotyp. R46 visar avvikelser trots saknad avgiftskategori eller felaktig R45. Vid tillgängligt underskott 11 000 kr gav utnyttjade 10 999 respektive 11 000 kr R48 på 1 respektive 0 kr. 11 001 kr stoppade slutbeloppen.
- Kontorader behåller ören. Skillnader mot R11 i hela kronor visas för avstämning. [Rapportvyn](../../../lib/reports/ne-bilaga/__tests__/ne-view.mjs) visade tidigare fel tecken, gamla uppgifter efter byte av år och en aktiv knapp för spärrad SRU-export. Chromium vid 390 och 1 280 pixlar verifierade rättningarna.
- [K1-kontrollen](../../../lib/reports/ne-bilaga/__tests__/k1-route.test.ts) godkände tidigare en balanserad första sida där senare rader innehöll konto 2099. Nu stäms samtliga rader av mot bolag, period, verifikation och bokslutsdag. Även kontonamn på senare sidor hämtas. Integrationsprovet jämförde radidentiteter med SQL på ett aktiebolags bokslut. Det avsåg läsningen, inte behörighet till K1.
- Oberoende kontroll av individens deklarationsunderlag, dagens blankettspecifikationer, val av regelverk och återläsning av en signerad kopia återstår.

## D2 · Handling och kvittens

En separat revisionsberättelse kunde få beslut avsett för årsredovisningen och visas som aktiv handling. Händelsehanteringen och statusläsningen begränsas nu till årsredovisningstyper. Vyn visar dokumentnummer, version och ursprunglig registreringstid i svensk tid. [Sju lokala flödesprov](../../../tests/audit/annual-status-regression.sh) och 59 enhetsprov godkändes. De syntetiska beskeden omfattade fördröjning, motstridigt avslut, äldre nummer, fel miljö och upprepning. Oberoende v2-kvittenser från Bolagsverket återstår.

## Samlad verifiering

Kodversion `5672b83` klarade 8 064 enhetstester i 654 filer och 74 lokala integrationsprov med PostgreSQL och PostgREST. Bygget genererade 363 av 363 statiska sidor. Prisuppslaget saknade svar med syntetisk konfiguration. Efter ändringen av betalningsvyn i `0b660a1` godkändes 154 riktade prov i sju filer. Typkontroll, ESLint på berörda filer och projektkontroller passerade. Ingen ny databasändring i denna omgång.
