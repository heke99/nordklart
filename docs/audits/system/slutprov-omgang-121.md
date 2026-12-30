# Omgång 121 · Betalningsbesked och tillägg

30 december 2026. Versioner `884978f4` och `6314f0af`. Å1 är fortsatt blockerad och KÖP-6 delvis verifierad. Stripe och Nordklarts Supabase lästes utan ändringar. Databasskrivningar gjordes bara i lokala testmiljöer.

## Å1 · Katalog och betalning

| Kontroll | Utfall |
|---|---|
| [Aktiva prisversioner i Supabase](underlag/katalog-114.sql) | Sex basplaner, ett engångsköp och åtta tillägg. 0 av 15 hade Stripe-prisreferens och 0 av 15 hade skattekod på produkten. |
| [Sju huvudpriser i testläge](underlag/stripe-test-121.tsv) | Sju aktiva priser och produkter hos Trafexa Nordic AB. Belopp, valuta och intervall stämde mot [Nordklarts katalog](../../../tests/audit/catalog-summary.sql). Produkterna hade testkoden txcd_10103001 och priserna exkluderade moms. |
| Stripe Checkout | Samtliga sju sessioner var öppna och obetalda. Sex hade initialt belopp noll, engångsköpet 2 495 kr. Samtliga väntade på platsuppgifter. Inga skatteregistreringar i testkontot, även med statusfilter all. |
| [Historiska kassor](underlag/kassor-121.sql) | Noll rader i Nordklarts billing_checkout_sessions. Därmed inga tidigare felbelopp att rätta i den tabellen vid läsningen. De sju fristående testkassorna är inte bevis på genomförda köp i Nordklart. |

Beloppen i TSV är öre. Jämförelsen använder uppslagsnycklar från omgång 114. Provdagarna kommer från Supabase. Ett matchande belopp visar inte att momsen blir rätt eller att ett nytt abonnemang förnyas på rätt dag.

### Alla åtta tillägg

[Fråga](underlag/tillagg-121.sql) och [prisunderlag](underlag/tillagg-121.tsv) för tillägg på 49–499 kr per månad exklusive moms. I ett [lokalt SQL-prov](../../../tests/audit/catalog-addon-drafts.sql) skapades, bands och publicerades utkast med syntetiska prisreferenser. Varje plan fick exakt en aktiv version. Alla åtta behöll sina funktioner, gränser och enheter. [Resultatet](underlag/prisprov-121.txt) stämde även mot den [skrivskyddade funktionslistan](underlag/tillaggsfunktioner-121.sql) från Supabase. Transaktionen rullades tillbaka. Skattekoden i provet är ett exempel. De åtta tilläggen saknade egna aktiva priser i testkontot.

### Rättningar

- [Återanvändning av kassan](../../../app/api/billing/checkout/__tests__/route.test.ts). Elva av fjorton nya fall för engångsköp och tillägg föll före ändringen. Avvikande sparad prisreferens, belopp, momsbehandling eller tillämplig momssats stoppar återanvändning. Ett tillägg kontrolleras åter mot basabonnemanget efter läsningen hos Stripe. Äldre reservationer utan offert följer befintlig leverantörskontroll. Redan delade länkar stängs inte automatiskt i bakgrunden. Ett avtal kan fortfarande ändras mellan sista läsningen och betalningen.
- [Planbyte och uppsägning](../../../tests/unit/subscription-change.test.ts). Befintligt pris-ID jämförs med Stripe. För målplanen kontrolleras kundgrupp, belopp och moms. Varje uppsägning behöver bekräfta rätt abonnemang, uppsägning vid periodslut och rätt datum innan nästa begäran görs. Vid avbrott måste redan genomförda uppsägningar stämmas av. En basplan kunde också visas som tillägg och 20 avslutade rader dölja ett äldre aktivt tillägg. Vyn filtrerar före läsningen, kontrollerar antal och visar antal enheter och avtalat enhetspris.
- [Abonnemangshändelser](../../../app/api/stripe/webhook/__tests__/route.test.ts). Fyra prov visade att ett äldre besked kunde registreras vid läsfel eller ofullständigt eller avvikande Stripe-svar. Nu får leverantören försöka igen. Efter återhämtning tillämpas den aktuella statusen en gång. Ett slutligt borttagningsbesked kräver ingen ny läsning. Efter ändringarna för sena basköp godkändes 64 av 64 prov med simulerade svar.

### Å1 · När villkoren ändras efter att länken skapats

15 av 21 nya prov för öppna baskassor föll före rättning. Nu jämförs även basabonnemangets sparade offert med aktuell prisversion. Efter läsningen hos Stripe kontrolleras företagets åtkomst och erbjuden provtid på nytt. En tidigare abonnent kan ha noll dagar även om prisplanen erbjuder provtid. Om provtiden ändrats visas både tidigare och aktuell provtid, kunden uppmanas att avstå från den gamla länken och ingen ny kassa skapas. Alla 319 riktade prov gick igenom.

En redan utlämnad länk kan ändå användas direkt hos Stripe. Fem [databasprov](../../../tests/pg/billing-late-base.pg.test.ts) visade att ett nyare avtal kunde sägas upp eller ett ersatt avtal bli aktivt igen. Två webhookprov föll också. [Migration 580](../../../supabase/migrations/20261230195400_late_base_checkout.sql) sparar vilka basavtal som finns vid reservationen. För äldre länkar utan denna uppgift används avtalets skapelsetid. Om ett nyare avtal finns sparas betalningsbeskedet för avstämning. Inget avtal skickas då till Stripe för uppsägning. Även gratis provperiod, samtidiga köp och omleverans efter ytterligare ett köp ingick i omprovet.

Faktureringsansvariga ser varningen i inställningarna och plattformsadministratören ser den under prisplaner. Webhooken svarar med HTTP 500 och registrerar `STRIPE_BASE_REPLACEMENT_REVIEW`. Omleverans avgör inte vilket avtal kunden ska behålla. Jämför kassa, kund, båda avtalen, provperiod och fakturor i Stripe med Nordklarts avtal innan ärendet avslutas. Kontrollera särskilt om en ny debitering väntar. Ingen automatisk återbetalning eller uppsägning görs vid konflikt. Installera migration 579 och 580 i ordning före appen i isolerad testmiljö. Båda är endast provade lokalt.

## KÖP-6 · Två betalningar för samma år

Tre nya [PostgreSQL-prov](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) föll före ändringen. Ett obetalt besked med samma tidsstämpel som en bekräftad betalning ändrade status till obetald. Dessutom gav en upprepad bekräftelse följd av en misslyckad återbetalning fel återstående belopp. Felet fanns både för betalningen som gav åtkomst och för den extra betalningen.

[Migration 579](../../../supabase/migrations/20261230193500_checkout_replay_balances.sql) bevarar bekräftad betalning när en obetald kassahändelse kommer sent. För återbetalningar hålls tiden för första lyckade beskedet skild från senaste händelsen. När en återbetalning på 1 000 kr misslyckas medan den andra består ska nettot vara 1 000 kr. Tidigare blev det noll. I det separata fallet där 500 kr återstod före den misslyckade återbetalningen ska nettot vara 1 500 kr. Omprovet kontrollerar också åtkomst, sena besked och spärr mot ett tredje köp när betalning återstår att stämma av. För äldre återbetalningsrader används senast kända tid tills tidigare belägg finns. Ingen automatisk historisk omräkning gjordes.

### Återstående slutprov

Koppla en isolerad Nordklart-installation till ett Stripe-testkonto med verifierade produktkoder och momsinställningar. Följ två genomförda testbetalningar, delkrediter, återbetalning, försenade besked och saldo genom den riktiga integrationen. Pröva även tillägg, uppsägning, första förnyelse och planbyte mitt i perioden. Kontrollera åtkomsten till pågående bokslut och första fakturan efter bytet. Ingen skarp betalning eller återbetalning får användas för detta prov.

## R3 · Ny avstämning av historiska migreringar

[Ändringsförslag 24](https://github.com/heke99/nordklart/pull/24) räknar upp fyra migreringar, inklusive `20260925142001_seed_agent_atom_bodies.sql`. GitHub visade fyra godkända kontroller för `4bf9221f`, däribland PostgreSQL-prov i testmiljö. Inga arbetsflödeskörningar returnerades för sammanslagningen `2b86362b` eller källändringen `be9705aa`. Varken ändringslistan eller godkända tester styrker körning i den anslutna databasen.

[Ny skrivskyddad läsning av Nordklarts liggare](underlag/register-121.sql) gav följande resultat i UTC. Liggaren har 493 rader. Supabases separata migreringslista returnerade noll poster.

| Version | Tid registrerad i liggaren | Källa |
|---|---|---|
| 20260925131001 | 2026-09-25 19.56.28 | mcp-deploy |
| 20260925142001 | Saknas | – |
| 20260927100000 | 2026-09-28 13.31.48 | mcp-deploy |
| 20260927110000 | 2026-09-28 13.32.28 | mcp-deploy |
| 20260927120000 | 2026-09-28 13.34.37 | mcp-deploy |

En summering per källa i Supabases loggverktyg för 28 september 2026 kl. 13.15–13.55 UTC gav inga rader. Det visar inte vilka kommandon som kördes. [Spärren mot oavsiktlig omkörning](slutprov-omgang-116.md) kvarstår. För att avgöra hur den saknade registreringen ska hanteras behövs samtida körlogg eller motsvarande beslutsunderlag. Inga historiska rader har ändrats.

## Samlad verifiering

Bygget av 6314f0af skapade 365 av 365 sidor och rutter. 8 894 av 8 894 enhetsprov i 679 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 99 PostgreSQL-prov i åtta filer godkändes med migration 580 inklusive kompletterande testfall. De åtta lokala tilläggsproven kördes i en transaktion som rullades tillbaka. Bygget varnade för saknade nycklar för bank- och AI-tillägg. Extern funktion hos dessa tjänster ingick inte i byggprovet. Supabase och Stripe lästes utan ändringar. Inga betalningar, inlämningar eller produktionsändringar.
