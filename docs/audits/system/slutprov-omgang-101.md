# Omgång 101 · Köp, avskrivningar och fullständiga kundlistor

30 december 2026. Lokal kod i `aa81c9f7` och typning av test i `559362cf`. Isolerade testkonton och lokala databaser. Inga betalningar, inlämningar eller ändringar i drift.

## Å1 och KÖP-6 · Pris vid beställning och betalning

17 av 23 nya PostgreSQL-prov var röda före rättningen. Samtliga 23 gick igenom efteråt. De ingår i 85 godkända databasprov i sex filer. Dessutom passerade 162 enhetsprov i fem filer. Se `tests/pg/checkout-amounts.pg.test.ts`, kassans och betalningsmottagarens testfiler samt migration 572.

- Nya kassasessioner bevarar prisuppgift, momsbehandling och faktisk provtid. Både kassakoden och migrationen behövs för att kontrollera samma uppgifter vid betalning.
- En differens på ett öre, fel valuta, en omotiverad nollsumma och en återbetalning som överstiger debiteringen ska stoppas. Provfallen omfattar även full rabatt, provtid, sen rättelse och rapporterad moms på 12 respektive 0 procent.
- Kontroll av beloppssamband avgör inte vilken moms kunden ska betala. Det krävs fortfarande en separat jämförelse med sju avtalade prisversioner, momsregistreringen, Stripe Tax och leverantörens faktiska besked. Äldre reservationer utan sparad prisuppgift går bara att rimlighetskontrollera och jämföra mot tidigare bekräftade belopp. Dubbelbetalning och sena händelser kräver fortsatt tjänsteprov.

## Å4 · K2

- Förändring i nettoomsättningen prövas före avrundning till hela kronor. Från 100 kr till 130,01 eller 69,99 kr krävs förklaring. Detsamma gäller 100,40 till 70,27 och noll till 0,01. Exakt 30 procent från 100,40 till 130,52 utlöser inget krav.
- En egen fritextnot med rubriken Anläggningstillgångar ska få finnas utan att räknas som den automatiska anläggningsnoten.
- Ett inköp på 60 000 kr med 12 000 kr bokförd avskrivning gav 48 041,07 kr enligt den tidigare tidsmodellen. Nu blir värdet 48 000 kr i testet. Noten hämtar avskrivningsplanens belopp när länkat verifikat i samma bolag har status bokförd. Verifikationsdatum styr ingående belopp och årets avskrivning. Upplysningen återger även 18 månader och degressiv metod i stället för att avrunda till två år och alltid ange linjär metod.
- 290 prov i 23 filer för årsredovisning, formell rapport och iXBRL passerade. I en separat lokal PostgREST-kontroll länkades en syntetisk planpost på 12 000 kr till en befintlig testverifikation. Noll träffar per 31 december 2024 och en träff med rätt belopp per 1 januari 2025 bekräftade datumgräns och relation. Provet omfattade inte avstämning mot verifikationsrader.
- Stäm fortfarande av historiska korrigeringar och belopp mot huvudbok, äldre underlag utan ören, bolagets upplysningar och rätt taxonomi. K3 är ett utkast med kvarstående kontroll av jämförelsetal.

## Å2 och R3 · Historik

[Belägg och tidslinje](historik-101.md) förklarar hur en separat rättning av valutafunktionen kunde föregå registreringen. Den avgör inte orsaken till det enskilda SIE-stoppet. De prövade importvägarna för kontoregistret gav andra kombinationer av version och radantal än de observerade 3 och 3 147. Det behövs ursprungliga loggar för båda händelserna.

## F17 och F70 · Kundtabell och företagsväljare

Den första innehållskontrollen omfattade bara tabellens 100 namn, länkar och celler. Nu läser `tests/audit/extended/agency-table.mjs` även företagsväljarens data i sidsvaret. `agency-bursts.mjs` jämför urvalet med en separat SQL-fråga efter unika bolags-ID och namn. Webbläsarproven kontrollerar även faktiskt byte.

De två stabila och skrivskyddade funktionerna `list_accessible_companies` och `resolve_company_access` anropas nu med GET. Det gör att Supabase kan upprepa läsningen när en anslutning bryts. Inga ändrade omförsök för skrivningar. Med konsult respektive ägare gav tidigare POST och nya GET samma 100 respektive 101 företag och identiskt svar om det aktiva bolaget. Två prov i `lib/access/__tests__/company-read.test.ts` gick från rött till grönt.

I den lokala testförmedlaren stängdes den första anslutningen för ett uppslag åt gången. Tabellen nedan gäller en användare. Alla svar hade HTTP 200.

| Avbrutet uppslag | Före, bb3c5cf4 | Efter, 559362cf |
|---|---|---|
| Inget | Båda kompletta | Båda kompletta |
| agency_client_overview_v | Båda kompletta | Båda kompletta |
| agency_clients | Båda kompletta | Båda kompletta |
| list_accessible_companies | Tabellen komplett, väljaren tom | Båda kompletta |
| resolve_company_access | Båda kompletta | Båda kompletta |

För båda RPC-anropen visade loggen först GET och sedan GET med omförsök nummer ett. Den äldre versionen återgick till en ofullständig bolagslista efter det avbrutna POST-anropet. Testet avser ett kort avbrott. Ett längre avbrott kan fortfarande ge ofullständigt underlag.

### Lastprov

[Utfall per vy och körning](underlag/byralast-101.tsv). 250 lokala användare med egna sessioner. 100 kundbolag och 100 121 verifikationer i det aktiva företaget. Tidsgräns 90 sekunder. Blandad last fördelar anrop över kundfakturor, leverantörsfakturor, kontoplan, verifikationer och kundbolag. Databasförändringen visas en gång per profil. Server, databas och lastgenerator delade dator med fyra processorkärnor tillgängliga.

Det första referensprovet under konkurrerande arbete gav 250 tidsavbrott vid samtidig öppning av kundlistan. Vid upprepning före rättningen klarade 192 av 250 båda innehållskraven. 39 svar gav HTTP 200 med ofullständig tabell, 17 hade fullständig tabell men ofullständig väljare och två gav HTTP 503. Alla 250 blandade anrop i upprepningen passerade.

| Ny körning | Kompletta kundvyer | Kundvy P95 | Blandade svar godkända |
|---|---:|---:|---:|
| 1 | 221/250 | 68,767 s | 250/250 |
| 2 | 250/250 | 60,934 s | 250/250 |
| 3 | 248/250 | 64,846 s | 250/250 |

Totalt 26 ofullständiga tabeller med HTTP 200 och fem HTTP 503. Ingen separat väljaravvikelse hittades bland svaren med fullständig tabell. Hög variation mellan körningarna utesluter en säker slutsats om hastighetsvinst. Första omgången loggade 24 avbrott med PGRST003 vid uppslag av enskilt bolag. Koden betyder att PostgREST inte fick en ledig anslutning i tid. Poolen hade 24 anslutningar. Det går inte att koppla varje enskilt fel till en bestämd begäran i mätningen.

Två konsulter bytte till varsin kund och tillbaka i Chromium vid 390 respektive 1 440 pixlar. Aktivt bolag i databasen och namn i gränssnittet stämde efter varje byte. Varje klick gav en navigering. I ett separat omprov med 248 samtidiga listanrop passerade samtliga listor. Byten till Testkund 99 respektive Testkund 1 tog 34,051 och 32,082 sekunder. Byten tillbaka till Testbolag A tog 4,380 och 4,512 sekunder. Både listor och byten överskred tidsmålen.

### Databastid och R5

Skillnad i pg_stat_statements från pågående andra körning till efter kundbytet, inklusive övriga anrop under intervallet. Raderna avser två frågeformer från PostgREST. Tiderna mäter summerad exekvering i databasen. De inkluderar inte väntan på en ledig anslutning.

| Uppslag | Anrop före och efter | Summerade ms före och efter | Medel i intervallet |
|---|---|---|---:|
| list_accessible_companies | 6 537 → 7 082 | 3 838 312,424 → 4 219 081,045 | 699 ms |
| resolve_company_access | 45 693 → 47 460 | 323 157,156 → 339 347,156 | 9 ms |

Listfunktionen anropar behörighetsfunktionen per bolag via LATERAL. Nästa lokala arbete är att jämföra en mängdbaserad fråga med exakt samma bolag, roller och rättigheter för direkt- och byråmedlemmar. Kontrollera även att vald ordning är entydig vid sidbrytning. Omprova sedan med separat lastgenerator. Den här mätningen förklarar inte hela svarstiden.

Alla elva profiler gav noll nya temporära byte. De tre nya huvudkörningarna hade samma antal skrivna temporära block före och efter, 18 525. Ingen slutsats om de historiska 2,12 TB följer av detta.

## Samlad verifiering

Bygget 559362cf skapade 363 av 363 sidor. 8 264 av 8 264 enhetsprov i 662 filer och 1 056 av 1 056 PostgreSQL-prov i 163 filer passerade med 572 migrationer i den lokala databasen. Typkontroll och projektkontroller passerade. Efter borttagning av en oanvänd testimport passerade lint och båda berörda proven igen. Sex lokala prislänkar, fyra avbrutna databasuppslag och fyra kundbyten vid 390 och 1 440 pixlar gav rätt innehåll. Kundvyn var komplett i 719 av 750 fall, blandade anrop i 750 av 750. Två kundbyten med 248 övriga anrop tog 32 och 34 sekunder. Tidsmålen missades. Se slutprov-omgang-101.md.
