# Avbrutet bolagsbyte och samtidiga ändringar vid SIE-export

31 december 2026 · PR 31 · F09, F17 och F70

## F70 – sparat val när navigeringen avbryts

Ett lyckat bolagsbyte följt av ett tomt HTTP 204-svar från arbetsytan lämnade den gamla kundlistan låst. Den valda raden erbjuder nu **Fortsätt till aktiv arbetsyta**. Länken hämtar arbetsytan utan att skriva bolagsvalet eller meddela övriga flikar en gång till. Vid flera samtidiga kontroller av aktivt bolag avbryts äldre läsningar så att en sen respons inte laddar om fel vy. Ett uttryckligt null-värde betyder fortfarande att inget bolag är valt.

[Komponentprovet](../../../components/agency/__tests__/workspace-navigation.mjs) använder två flikar och simulerade svar. Dubbla klick och ett klick på annan rad gav en enda skrivning. [Flikkontrollerna](../../../components/dashboard/__tests__/company-tab-sync.test.ts) omfattar bland annat fördröjda och ofullständiga svar. Fem prov och komponentprovet föll före rättning.

[Det inloggade Chromium-provet](../../../tests/audit/extended/agency-switch-recovery.mjs) använde en separat lokal installation med 100 testkunder. Den första metoden med en dialog för att lämna sidan gav ingen dialog i Chromium. För ett reproducerbart avbrott ersattes bara destinationens första navigeringssvar efter sparandet med HTTP 204. Bygget 29779bff saknade länken trots att bolaget redan var sparat. Testet körs med `--cancel-navigation` och kontrollerar även bortfall före sparande och förlorad bekräftelse efter sparande.

## F17 – ingående balans ändras under exporten

När sidantalet ändrades under hämtningen av ingående saldon kunde ett läsfel avbryta exporten före den avslutande ändringskontrollen. Nu kontrolleras ändringshistoriken även vid detta fel. Om den bekräftar en konflikt returnerar exporten HTTP 409 med SIE_EXPORT_CHANGED utan fil. Ett läsfel utan bekräftad konflikt behåller sitt ursprungliga fel.

[Tre tidigare röda prov](../../../lib/reports/__tests__/sie-counted.test.ts) omfattar bland annat tillkommen och borttagen rad på andra sidan. Fyra scenarier med ändrade data, inklusive beloppsändring och sent slutförd transaktion, gav 409 genom exportens GET-hanterare. Vid nytt försök gav alla fyra HTTP 200 med balanserade belopp i #IB 0, #UB -1 och #UB 0. Oförändrat år, ändring i framtida period och otillgänglig logg behöll läsfelet. Dessa samtidighetsfall använde simulerade databassvar.

## F09, F17 och F70 – lokal mätning med 50 inloggade användare

[Lastprovet](../../../tests/audit/extended/agency-bursts.mjs) körs med `--switch --sie --writes` i den isolerade byråmiljön. Två konsulter byter bolag i Chromium vid 390 och 1 440 pixlars bredd. Fem andra sparar var sitt bolagsval via samma HTTP-tjänst. 42 läser kundlistan, kundfakturor, leverantörsfakturor, kontoplanen eller verifikationer. En användare exporterar SIE. En [separat tråd](../../../tests/audit/extended/agency-health.mjs) kontrollerar hälsosvaret tio gånger med 400 ms mellan starterna per mätserie. Den räknas inte som inloggad användare.

Mätningen skiljer svarstid från tid före Node och tid inne i Node. Tiderna för bolagsbyte börjar vid klicket och slutar när rätt bolagsnamn har visats. På mobil ingår även öppning av menyn. Den sparade inställningen kontrolleras separat. Alla processer delar samma maskin. Det begränsar jämförbarheten med drift. En separat lastgenerator, driftslik kapacitet och blandat arbete med bokföringsskrivningar återstår.

## Fel före mätserierna

- Den första kontrollen av den nya länken väntade på knappnamnet Öppna trots att namnet efter bekräftelse är Valt. Det korrigerade provet kontrollerade att Valt var inaktiverad. Båda bredderna klarade därefter alla tre avbrottsfall. Endast en skrivning registrerades per sparat byte när navigeringen avbröts.
- Testägaren hade kvar ett annat aktivt bolag från ett tidigare prov och fick HTTP 403 vid SIE-export. Bolaget valdes om via appen. Lastprovet kontrollerar nu det sparade valet innan mätningen börjar.
- Den lokala kopian innehöll verifikation Z1 från det tidigare samtidighetsprovet. Exporten var riktig. Kontrollfilen saknade 1,23 kr. [Granskningen av SIE-filen](../../../tests/audit/extended/sie-previous.mjs) verifierar nu datumet 1 juni 2026 och exakt två rader på kontona 1930 och 3001 om Z1 finns från början. En ytterligare Z-rad godtas inte. Samtliga rader jämförs med databasen. Inga verifikationer ändrades.

De avbrutna försöken ingår inte i nedanstående tre kompletta mätserier.

## Tre serier på f780f582

Varje serie omfattar ett byte ut och ett tillbaka. Riktning 1 är ut och 2 är tillbaka. Riktning 0 är hälsoprovet före start av webbläsarna. Tider anges i millisekunder. P95 är närmaste rang uppåt. Separata medianer och percentiler kan inte adderas.

| Mätning | Antal | Median | P95 | Max |
|---|---:|---:|---:|---:|
| [Synligt bolagsbyte](underlag/byten-135.tsv) | 12 | 4 781,5 | 6 185 | 6 185 |
| [Sparade bolagsval via API](underlag/byraval-135.tsv) | 30 | 2 365 | 3 494 | 3 496 |
| [SIE med 100 000 verifikationer året före](underlag/byrasie-135.tsv) | 6 | 12 116 | 15 112 | 15 112 |
| [Hälsa före byte](underlag/byrahalsa-135.tsv) | 30 | 17 | 587 | 761 |
| Hälsa under byråarbete | 60 | 99,5 | 269 | 398 |

**F70.** Alla tolv navigeringar visade rätt bolag med rätt sparat val. Ingen klarade tre sekunder. Medianen från klick till start av navigering var 2 105,5 ms. Därefter tog det i median 1 759,5 ms till svarshuvuden för arbetsytan. Inne i Node tog val och arbetsyta i median 1 763 respektive 1 573,5 ms fram till svarshuvuden. Båda anropen behöver undersökas vid fortsatt optimering. De 30 övriga bolagsvalen stämde också. Alla 250 konsultkonton och ägaren hade tillbaka sina ursprungliga val efter provet.

**F17.** [Registerläsningarna](underlag/byralistor-135.tsv) gav rätt innehåll i 252 av 252 svar. Kundlistans P95 per omgång varierade mellan 3 063 och 4 560 ms. Varje SIE-fil innehöll 122 verifikationer och 365 rader på 17 903 byte. Mätningen av ingående saldon och jämförelseresultat i PostgreSQL visar två anrop per export, vardera cirka 6–9 sekunder. De körs parallellt. Mätvärdena är differenser i databasens samlade statistik för respektive funktion.

**F09.** Samtliga 90 hälsosvar var korrekta. P95 överskred gränsen 500 ms före byten och låg under den under blandat arbete. P95 för väntan före Node var 393 respektive 264 ms och för hantering i Node 174,31 respektive 32,37 ms. Provet före bytet följde efter inloggning och uppvärmning. Resultaten räcker inte för att dra slutsatsen att tjänsten blir snabbare med last. Trafikmönstret skiljer sig från [omgång 130](slutprov-omgang-130.md).

Den disponibla byrådatabasen data127 saknar projektets migreringsregister. Kontroll av 586 migrationsfiler och databasprov gjordes i en separat lokal PostgreSQL-installation. Ingen slutsats om prestanda på senaste produktionsschema dras från data127.

## Samlad verifiering

450 riktade enhetstester och 81 PostgreSQL-tester i fjorton sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Separat prov av kundlistans innehåll och lokalt Next-bygge godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.
