# Omgång 172 – kundhistorik och förnyelsefakturor

31 december 2026 · F17, F70 och Å1 · de2563d1 och 7fb854d5

**F17 är lokalt verifierat för hela HTTP-svar i den angivna testmiljön.** Alla fyra faser med 250 samtidiga kundlistor i B klarade två sekunder efter att anslutningspoolen begränsats. P95 var 1 622, 1 389, 1 586 och 1 628 ms. Motsvarande p95 för extern styrning var 1 835, 1 740, 1 765 och 1 798 ms. [Ursprungsprovet](fortsatt.md) mätte HTTP inklusive hela svaret. Rendering i extern webbläsare och produktionskapacitet ingår inte i godkännandet.

## Omprov med begränsad anslutningspool

4 000 av 4 000 svar hade rätt innehåll. A gjorde sju REST-anrop per kundlista. B gjorde sex. B minskade spridningen och förbättrade den blandade lastens svarstid. Vid 250 kundlistor var medianen av p95 däremot 19 ms högre i B och även summerad SQL-tid steg. B behålls för den gemensamma ögonblicksbilden, färre anrop och lägre högsta p95. Båda varianterna klarade alla lokala HTTP-mål med begränsad pool. Styrmaskinen mätte över två sekunder i första fasen med A.

Median av fyra fasvärden per variant och last i ms. Vid blandad last visas kundlistans 50 läsare, med 200 andra samtidiga läsningar.

| Variant | Kundlistor av 250 | HTTP p50 | HTTP p95 | Extern styrning p95 | SQL | CPU för appen | Till sista REST-svar p95 | Därefter p95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 250 | 1373 | 1585 | 1858,5 | 5083 | 7079,5 | 669,5 | 638 |
| A | 50 | 649 | 737,5 | 928 | 2243,5 | 2924,5 | 532 | 232,5 |
| B | 250 | 1298 | 1604 | 1781,5 | 5752 | 6820,5 | 657,5 | 683 |
| B | 50 | 592 | 646 | 822,5 | 2435,5 | 2752,5 | 406 | 256,5 |

## När databasen fick slut på anslutningar

I [första serien](underlag/utanpool-app-172.tsv) fick en av 50 läsare av verifikationer HTTP 503 i fas 2 med B. [Styrningen](underlag/utanpool-styrning-172.tsv) bekräftar 49 av 50 i det steget. Totalt 3 999 av 4 000. Appen rapporterade att inloggningen inte kunde bekräftas. Auth rapporterade att PostgreSQL vägrade fler anslutningar. Alla fyra omgångar med 250 kundlistor i B klarade två sekunder (1 838–1 978 ms), men serien som helhet underkändes.

[GoTrue 2.177](https://github.com/supabase/auth/blob/v2.177.0/internal/conf/configuration.go) har som standard ingen övre gräns för anslutningspoolen. I [testmiljön](../../../tests/audit/lab.sh) begränsas nu Auth till 32 anslutningar varav högst 16 vilande. PostgREST har 24. Databasens tak var 175 i båda serierna. Endast Auth startades om inför den andra serien. Resultatskillnaden mellan serierna kan även påverkas av uppvärmning. Jämför A med B inom respektive serie.

## Blandad läsning och skrivning

Ett första försök saknade den förväntade verifikationen i serie A och avbröts innan bokföringen kunde provas. Den påbörjade kundlistmätningen gav p95 på 2 001 ms. Försöket ingår inte i de två fullständiga proven. En grundverifikation på 125 kr inklusive 25 kr moms lades till via commit_journal_entry i den tillfälliga databasen. Det gav samma 121 verifikationer för 2026 som i [omgång 166](slutprov-omgang-166.md).

Med B och begränsad pool kördes [skrivprovet](../../../tests/audit/extended/agency-bursts.mjs) med --peak-writes --switch --sie --writes --journal --browser-export --inspect-body. Första körningen bokförde i aktuellt år och andra med --previous-journal i föregående år. A och B i skrivprovets filer anger dessa två körningar. Båda använde den nya kundlistan.

- 968 av 968 läsningar godkända. Alla 20 p95-värden på appmaskinen var 596–1 063 ms. Styrmaskinen mätte 1 064–1 790 ms.
- Åtta byten i Chromium vid 390 och 1 440 pixlar tog 242–1 060 ms. 20 sparade bolagsval tog 24–53 ms. Efteråt hade alla 251 användare ursprungsbolaget aktivt.
- Fyra samtidiga bokningar gav fyra avbrutna exporter med HTTP 409 utan fil. Alla omförsök gav en fil vardera på 1 218–1 331 ms. De innehöll 122, 123, 123 respektive 123 verifikationer. Belopp och jämförelsesaldon kontrollerades. Filerna jämfördes byte för byte med webbläsarens innehåll.
- Databasen registrerade en återställning i första steget av vardera körningen och ingen i de andra stegen. Räknaren avser hela databasen och visar inte vilken transaktion det gällde. Ingen av de förväntade bokningarna eller sparade bolagsvalen saknades. Följ upp med separat transaktionslogg före kapacitetsbeslut.

Kontrollera [appens mätningar](underlag/byra-ar-app-172.json) och [styrmaskinen](underlag/byra-ar-client-172.json) med `python3 tests/audit/agency-years.py`. Båda testmaskinerna är stoppade.

## Kundlistan

[Byråns kundsida](../../../app/(dashboard)/agency/clients/page.tsx) läser medlemskap och [kundlistan med historik](../../../supabase/migrations/20261231175500_agency_client_snapshot.sql) parallellt. Funktionen utgår från den inloggade användarens aktiva medlemskap, utan byråval från webbläsaren. Den körs med anroparens rättigheter. Två ordnade listor läses i samma ögonblicksbild. Appen kontrollerar att byrå, kundidentiteter och aktiva länkar stämmer överens.

På gränsen 200 rader returneras hela listan. Vid 201 rader, flera byråer eller frånvarande funktion används tidigare sidindelade frågor. Om de aktiva länkarna avviker görs ny kontroll med de tidigare läsningarna. Vid fel byrå eller dubbletter visas felmeddelande. Databasproven täcker bland annat gränserna, byråer med gemensamma kundkopplingar samt pausade och återkallade medlemskap.

## Mätning

Samma [arbetslast som i omgång 171](slutprov-omgang-171.md). A använder separata uppslag och B samlad läsning. 250 inloggade konsulter, 100 kundbolag, 100 120 verifikationer, sex Next-processer och PostgreSQL 18. Appmaskinen hade åtta virtuella processorer och 16 GB minne, styrmaskinen fyra och 8 GB. Båda i Frankfurt. Varje fas i ABBAABBA började med 24 uppvärmningsläsningar utanför mätningen. Därefter 250 samtidiga kundlistor och sedan 50 användare per lista för kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer.

[App](underlag/kundhistorik-app-172.tsv) · [Styrning](underlag/kundhistorik-styrning-172.tsv) · [Arbetare](underlag/kundhistorik-steg-172.tsv) · [Anrop](underlag/kundhistorik-anrop-172.tsv). Kontrollera med `python3 tests/audit/agency-process.py`. SQL och CPU gäller stegets alla 250 läsningar. Den blandade lastens databasvärden upprepas på fem rader och räknas bara en gång. Percentilerna för olika steg ska inte adderas. Styrmaskinen fick mätresultaten medan hela svaret lästes på appmaskinen. I dessa två serier pågick inga samtidiga skrivningar eller exporter. Mätning av hela sidan i extern webbläsare återstår.

## Å1 · återbetalning och förnyelse

[Retursidan](../../../app/(dashboard)/settings/billing/page.tsx) kunde visa full återbetalning när det lagrade bruttobeloppet och kassans slutbelopp var olika. När slutbeloppet finns måste det stämma på öret. Motstridiga uppgifter ger ett osäkert besked.

[Betalningsmottagaren](../../../app/api/stripe/webhook/route.ts) kunde låta databasen fylla i SEK när valutan saknades. Den stoppar nu fakturor med belopp eller betald status om valutakoden saknas eller har fel format. Betalda fakturor med uttryckligen misslyckad automatisk momsberäkning eller ofullständigt platsunderlag stoppas också.

17 av 23 nya enhetsprov föll före rättning. I de lokala [databasproven](../../../tests/pg/stripe-checkout-activation.pg.test.ts) för sex abonnemang sparades de två felaktiga beskeden per förnyelse som misslyckade. Ingen faktura eller ekonomihändelse skapades. Rättat besked godtogs en gång och upprepad leverans kvitterades som dubblett.

Proven använder simulerade Stripe-besked. [Direktprovet](slutprov-omgang-163.md) återstår med verifierat momsunderlag, ansluten testkassa och registrerad mottagare enligt [avstämningen i omgång 171](slutprov-omgang-171.md). Inga ändringar i produktion, skarpa betalningar eller inlämningar.

## Samlad verifiering

232 enhetsprov för byråflöden, 624 enhetsprov för betalningar, 60 databasprov för byrå och bolagsval, 15 för kassan och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.
