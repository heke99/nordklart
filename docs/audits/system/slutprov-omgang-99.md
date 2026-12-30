# Omprov av underskrift, skatteuppgifter, köp och byrå

Den 30 december 2026. Kod i `90e1ad0` och `bbb4ba9`. Lokala prov med syntetiska bolag, sparade öppna data och styrda tjänstesvar. Inga betalningar, inlämningar eller ändringar i produktion.

## F140 · Underskrift och rätt handling

Sju av tio inledande webbläsarfall visade fel. Vyn kunde godta bekräftelse från ett äldre underlag, framtida datum eller en pågående begäran. Ett tjänstefel såg ut som en tom lista. Kontrollera förfrågan, bolag, roll, period, datum, status och version före visning av en giltig underskrift. Vid läsfel får användaren nu ett felbesked.

- 13 av 13 fall i `tests/audit/annual-signature-view.mjs` med simulerat BankID och API. Det omfattar bland annat framtida datum 2099 och ofullständigt besked.
- 78 av 78 riktade enhetsprov med utökad tidsgräns efter två tidsöverskridanden.
- 9 av 9 PostgreSQL-prov i `annual-signature-version`, `bankid-consent-signature-atomicity` och `annual-report-audit-trigger` under `tests/pg`.

Detta kompletterar tidigare omprov av balansdag, svensk kalenderdag och intyg. Den lokala rättningen är verifierad. Kontrollera behörig företrädare och verklig elektronisk underskrift på oförändrat original separat. Ett simulerat svar styrker inte en verklig underskrift.

## F06 · Kommuner, moms och skattekonto

Fyra felaktiga leverantörssvar gav först HTTP 200. Fel inkomstår, upprepad resultatsida, motstridiga tabellnummer och tomt eller oanvändbart innehåll ger nu 503 och möjlighet till nytt försök. Ett fel får inte bli ett sparat lyckat svar. Sökningen med texten Kal fanns kvar efter 35 sekunders väntan. Anslutningens miljö, giltighetstid och avstängningsflagga prövas också.

- 50 riktade enhetsprov, bland annat `app/api/salary/tax-tables/kommuner/__tests__/provider-retry.test.ts`. Sparat öppet underlag för 2026 med 1 267 rader och 290 kommuner jämfördes med en separat heltalskontroll.
- `tests/audit/replay/fxskvbrowser.mjs` i Chromium vid 390 och 1 440 pixlar omfattade Kalmar, ny anställd, inställningar, moms, skattekonto, transaktioner och avstämning. 24 automatiska tillgänglighetskontroller utan rapporterade avvikelser.

Den lokala felhanteringen är omprovad. För ett produktbeslut krävs separata testanslutningar till myndighetstjänsterna med rätt behörigheter, momsstatus och skattekontohändelser.

## Å3 · Val av regelverk

Fem inledande prov misslyckades. Engångsköp och abonnemang förklarar nu vad K3-utkastet kräver för färdigställande och inlämning. Vid abonnemang kan köparen pröva K2 för valt år före köp. Årsbyte nollställer svaren. Allmän bokföring kräver ingen sådan prövning och den vanliga abonnemangskassan får bara planvalet.

- 68 av 68 enhetsprov för pris, årserbjudande, offentlig prislista och kassa.
- 8 av 8 webbläsarprov med `tests/audit/subscription-framework.mjs` och `tests/audit/checkout-retry.mjs` vid 390 och 1 280 pixlar.

Å3 kvarstår delvis. Vilket regelverk som är tillåtet och om revision krävs måste styrkas för företaget och det aktuella räkenskapsåret.

## F17, F70 och R5 · Byråns kundlista och kundbyte

En konsult med enbart aktiva kundkopplingar hämtade tidigare företagslistan en extra gång. Den extra läsningen är borttagen i det fallet. Administratörer och inaktiva kopplingar behåller den kompletterande hämtningen. 14 av 14 kontroller passerade i `tests/audit/agency-controls.mjs` vid 390 och 1 280 pixlar. Tillfälliga fel under sessionskontroll ger nu 503 utan mellanlagring. Vid verklig utloggning gäller fortfarande omdirigering till inloggning. 17 av 17 riktade tester passerade.

Vid kundbyte utlöste samma flik två navigeringar till /app på både mobil och dator trots korrekt sparat bolag i SQL. En gemensam BroadcastChannel per dokument hindrar mottagning av flikens eget meddelande. `tests/audit/company-switch-tabs.mjs` verifierade synkronisering åt båda håll i Chromium samt efter avregistrering.

### Mätmetod

Den gamla räknaren läste bara första tbody i strömmad HTML. Nu räknas alla 800 dataceller och samtliga 100 unika kundnamn och öppningsknappar mot SQL. Provet räknar felaktigt innehåll även vid HTTP 200 som avvikelse. En tidig körning under samtidig annan testtrafik gav vid 100 anrop bara ett komplett svar, 81 tidsöverskridanden och 18 omdirigeringar. Den ingår inte i jämförelsen.

`tests/audit/extended/agency-bursts.mjs` kör ett anrop per redan inloggad konsult, högst 250, med 90 sekunders tidsgräns. Blandad last fördelas lika mellan kundfakturor, leverantörsfakturor, kontoplan, verifikationer och kundbolag. Kontroll mot SQL omfattar företag, ID och antal, för verifikationer tio unika rader samt periodens totalantal. Lokalt underlag med 100 kundbolag, 100 121 verifikationer och 20 fakturor av vardera slaget. Testklient, server och PostgreSQL 17 delar maskin. En körning per nivå ger ingen kapacitetsgaranti.

### Resultat

Båda versionerna levererade 411 av 411 kompletta kundlistor och 415 av 415 korrekta svar i det blandade provet. Vid omstart av PostgreSQL för frågestatistik tappade inloggningstjänsten två gamla anslutningar och gav 500 före tidtagningen. Efter omstart av tjänsten kunde samtliga testkonton logga in. Båda versionerna värmdes upp före mätning. Den senare hade dessutom visat kundbytet i Chromium. [Alla mätvärden](underlag/byralast-99.tsv) omfattar median, p95, max samt databasens räknardifferenser en gång per laststeg.

| p95 i ms | Före, 0583019 | Efter, bbb4ba9 |
|---|---:|---:|
| Kundlista, 1 konsult | 859 | 1 503 |
| Kundlista, 10 | 5 176 | 3 670 |
| Kundlista, 50 | 19 467 | 16 588 |
| Kundlista, 100 | 31 677 | 31 242 |
| Kundlista, 250 | 58 781 | 62 869 |
| Blandad, 250, kundfakturor | 26 224 | 19 728 |
| Blandad, 250, leverantörsfakturor | 26 260 | 19 742 |
| Blandad, 250, kontoplan | 26 463 | 19 698 |
| Blandad, 250, verifikationer | 26 511 | 19 962 |
| Blandad, 250, kundbolag | 27 464 | 20 895 |

Kundlistan tog längre tid vid 1 och 250 samtidiga konsulter. Alla fem vyer hade lägre p95 i den blandade serien vid 250. Servern loggade reservvägen för företagsåtkomst sju gånger före och två gånger efter, inklusive trafik utanför tidtagningen. Upprepa serierna med separat lastgenerator, export, ändringar och kundbyten under pågående last innan F17 och F70 stängs.

`tests/audit/extended/agency-switch.mjs` provade två samtidiga inloggade konsulter vid 390 och 1 440 pixlar. Den ena öppnade Testkund 99 och den andra Testkund 1. Båda gick tillbaka till Testbolag A. Varje klick gav en enda navigering och både aktivt namn i vyn och lagrat kundval i SQL stämde vid alla fyra byten. Detta prov kördes separat från laststegen.

### R5 · Nytt fynd i arbetslistan

Under själva listserierna ökade varken temporära byte eller skrivna temporära block. Mellan serierna, när bland annat kundbytet kördes, tillkom 34 258 944 byte över 17 filer. En fråga om verifikations-id hade 204 anrop och 4 199 skrivna temporära block. Block och filstorlek är olika mått. Statistikens återställningstid var oförändrad och inga frågor föll ur statistiken.

`countVerifikatMissingDocument` i `lib/worklist/categories.ts` hämtade tre listor och jämförde alla ID i serverminnet. Med 100 121 verifikationer behövde den ena listan över hundra sidfrågor. Från `36e9fa0` räknar PostgreSQL direkt genom ett enda PostgREST-anrop. Det använder företagets bokförda verifikationer av relevanta typer, saknad aktuell bilaga och saknat undantag. Varje relation filtreras på företaget. Resultatet hämtas med HEAD och exakt antal.

För omprov i den isolerade kopian användes de fyra första bokförda manuella verifikationerna i id-ordning. Nummer ett och två fick undantag. Två och tre fick vardera två aktuella bilagor. Fyra fick två äldre bilagor. Separat SQL med två NOT EXISTS och båda kodversionerna gav 100 118 saknade underlag. `tests/audit/extended/document-count.mjs` jämför den verkliga funktionen med SQL genom en inloggad konsult. Alla 20 enhetsprov för arbetslistan passerade.

| En körning per funktion på samma data | Tid | Tillkomna temporära filer | Byte | Skrivna temporära block |
|---|---:|---:|---:|---:|
| Tidigare sidläsning | 15 591 ms | 58 | 116 883 456 | 14 326 |
| Exakt antal i databasen | 249 ms | 0 | 0 | 0 |

Mätningen använder `tests/audit/temp-write-counts.sql` och pg_stat_statements med blockstorlek 8 192 byte och oförändrad återställningstid. Databasens filräknare omfattar all aktivitet i mätintervallet. Resultatet gäller räknaren separat. Lasttabellen ovan föregår denna ändring. Historiska 2,12 TB kan inte tillskrivas denna fråga utifrån lokal reproduktion. R5 kvarstår.

I slutbygget med den nya räknaren gick alla fyra kundbyten åter igenom med en navigering och rätt bolag. Under provet var filantalet 166 och byteantalet 325 009 408 både före och efter. Inga fel från räknaren loggades. Databasens globala återställningsräknare för transaktioner ökade med åtta, precis som vid föregående kundbytesprov. Orsaken är inte fastställd. Ingen ny post med ERROR syntes i PostgreSQL-loggen.

Byggena använde en isolerad kopia med Turbopacks filcache avstängd, lokal Supabase-adress och syntetiska byggvärden. Prislistan fick PGRST301 under statisk generering. Därför styrker bygget inte aktuella priser. Separata integrationsprov krävs för Stripe och externa tjänster. Testfilens variabelnamn ändrades i `440ae04` efter lintanmärkning. Inga ändringar av appkoden efter `36e9fa0`.

## Samlad verifiering

Slutbygge 36e9fa0 med 363 av 363 sidor och 8 205 godkända enhetsprov i 660 filer. Syntetisk byggnyckel gav PGRST301 för prislistan. Typkontroll, projektkontroller och lint på berörda filer godkända. Nio riktade PostgreSQL-prov för underskrift. Båda lastserierna gav 826 av 826 korrekta svar. Vid 250 samtidiga kundlistor steg p95 från 58,8 till 62,9 sekunder. Blandad last fick lägre p95 för varje vy. Separat omprov av arbetslistan gav 100 118 saknade underlag på 249 ms mot tidigare 15 591 ms. Fyra kundbyten i slutbygget med rätt bolag och ingen ökning av temporära byte. Rapportens 112 hänvisningar öppnades utan nätanslutning vid både 390 och 1 280 pixlar.
