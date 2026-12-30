# Årsredovisning, bokslut, köp, kundregister och svarstider

30 december 2026. [Status per fynd](plan-status.md) och [återstående kontroller](slutprov.md). Programändringar i `0583019`. Inga skarpa betalningar, inlämningar eller produktionsändringar. Endast aggregerade läsningar i Nordklarts Supabase. Alla skrivprov använde lokala syntetiska data.

## Å4 · Flerårsöversikten

Tre tidigare underkända fall i [årsredovisningsproven](../../../lib/bokslut/arsredovisning/__tests__) fick följande utfall efter rättning.

- K3-utkastets nettoomsättning ändrades från 580 000 till 490 000 kr och resultatet efter finansiella poster från 300 000 till 384 000 kr. I denna BAS-uppställning summerar översikten 30–37 för nettoomsättning. Aktiverat arbete och övriga rörelseintäkter tillhör andra rader. Resultat efter finansiella poster använder rörelseresultatet och grupperna 80–87. Bokslutsdispositioner och skatt redovisas senare i resultaträkningen. Översikten hämtar nu beloppen ur samma rapport som PDF-filen.
- En verifierad jämförelse enligt K2 räcker inte för en ofullständig jämförelse enligt K3. K3 visar ”Saknas” och förkontrollen stoppar rapporten.
- När ett K2-bolag uppger minst två tidigare räkenskapsår stoppas slutversionen om bara det aktuella och ett tidigare år finns med i översikten. Det är en minimikontroll. För ett äldre bolag ska uppgifterna fortfarande prövas för hela den tillämpliga perioden.

252 riktade prov passerade i 20 filer. K3 är ett utkast. Jämförelseunderlag, bolagsspecifika noter och taxonomival kräver fortsatt kontroll. Se [ÅRL och BFN-underlaget](plan-arsredovisning.md).

## Å1 och KÖP-6 · En sen betalningshändelse

Två regressionsprov visade att ett sent obetalt besked kunde öppna en redan misslyckad session och att beloppet på beställningen kunde skickas som inbetalt brutto. I [webhooken](../../../app/api/stripe/webhook/route.ts) krävs nu betald session eller att betalning inte behövs för att slutföra köpet. Övriga betalningsbesked går genom tidskontrollen utan ett antaget inbetalt belopp. Kostnadsfri provstart är kvar.

144 riktade prov passerade, däribland simulerad kassa för [de sju prisversionerna](underlag/stripe-test-75.tsv). 30 av 30 prov passerade i [betalningsmatrisen](../../../tests/pg/stripe-lifecycle-matrix.pg.test.ts) med PostgreSQL. Efter misslyckad betalning, ny reservation, sent obetalt besked och nytt lyckat köp hade första försöket noll inbetalt och det andra gav en enda köprätt.

Rättningen avser nya besked. Äldre felregistrerade belopp behöver stämmas av innan eventuell rättelse. Anropet för att lista Stripe-konton gav inget användbart svar innan verktygsanslutningen bröts. Betalningarna har inte verifierats hos Stripe. Tidigare testläge gav `not_collecting`. Kontrollera avtal, skatteregistrering, moms och faktisk leverans separat.

## Å2 · Varför ett bekräftat saldo kan ge stopp

Den äldre feltexten om ett redan bekräftat SIE-saldo förklaras i [omgång 72](slutprov-omgang-72.md). Tre nya skrivskyddade sammanställningar skiljer bokförda belopp från en justering som kan ha ingått endast under försöket.

| Underlag | Iakttagelse |
|---|---|
| [Historiskt saldo](../../../tests/audit/close-history-counts.sql) | Sex bekräftade underlag före stoppet. Fyra ingick i de fem kontrolltyper som kopplades till historiska underlag. Alla fyra hade kontomappning och belopp. Inga upptäckta senare ändringar i de använda verifikationerna. Noll differenser i rekonstruktionen. |
| [Sparad justering](../../../tests/audit/close-staging-counts.sql) | En justering fanns före försöket och uppdaterades senare. Ingen direkt koppling från körningen till en förhandsgranskning. Migrationsliggaren har en post för 20260730170000 men styrker inte att den var registrerad före stoppet. |
| [Revisionslogg](../../../tests/audit/close-audit-counts.sql) | Två händelser för justeringar. En entydigt senaste justering ingick i förhandsgranskning. En förhandsgranskning låg inom tidsfönstret. En enda bekräftad kontroll påverkades av nettot, nämligen skatt. |

I 20260730170000 bokas förberedda justeringar före anropet till den inre stängningsfunktionen. Ett stopp kan då rulla tillbaka samma poster som utlöste kontrollen. I [det lokala provet](../../../lib/core/bookkeeping/__tests__/year-end-historical-support.pg.test.ts) var ett skattesaldo på 1 000 kr accepterat. En skattejustering på 50 kr i samma transaktion gav differens −50 kr, spärr och korrekt avvikelsetext. Efter återställning var differensen noll, kontrollen godkänd och den tillfälliga verifikationen borta. Sju av sju prov passerade. Beloppen är konstruerade.

Detta ger stöd för en tillfällig skattedifferens. Den historiska kodversionen och kopplingen till exakt förhandsgranskning är fortfarande osäkra. Uppgifterna om när en verifikation skapades bevisar inte exakt när den bokfördes. Fallet med saknad valutafunktion kräver också versionslogg. Å2 förblir öppet.

## R5 · Skilj mätningens kostnad från verksamhetslast

[Fem stickprov](underlag/temp-98.tsv) med oförändrad återställningstid för databasen sedan 22 maj och för frågestatistiken sedan 16 juni. Blockstorleken var 8 192 byte och antalet utträngningar fem vid de tre första läsningarna.

- [Med frågestatistik](../../../tests/audit/temp-write-counts.sql) ökade databastotalen med 19 025 947 respektive 22 869 541 byte. De kvarvarande frågornas räknare ökade med exakt 233 block i vardera intervallet. De två tidigare identifierade katalogfrågorna stod kvar på 463 631 block och 315 anrop.
- [Enbart databasvyn](../../../tests/audit/temp-database-only.sql) visade först ytterligare en fil på 1 906 960 byte, motsvarande 233 avrundade block. Under följande 58 sekunder med 31 fler bekräftade transaktioner tillkom inga temporära filer eller byte.

Stickproven tyder på att själva statistikfrågan påverkar mätningen. De förklarar inte hela databasens ökning. Representativ verksamhetslast saknas och ingen indexändring är motiverad av provet.

## F05 · Kundändring och återläsning

Åtta nya prov misslyckades på den tidigare koden. [Den gemensamma kunduppdateringen](../../../lib/customers/update-customer.ts) sparar formulär och VIES-resultat tillsammans. Ett avbrott bevarar ett tidigare verifierat oförändrat nummer. Ett nytt nummer utan bekräftelse visas som overifierat även vid förhandsgranskning. Om ett nyare kontrollbesked kommer medan den gamla kontrollen väntar avvisas den gamla skrivningen med HTTP 409.

167 riktade enhetsprov passerade i tolv filer, inklusive sex dynamiska aviseringsval. Chromium kontrollerade momsnummer vid 390 och 1 280 px och fakturastandarder vid 390 och 1 440 px. Av [PostgREST-proven](../../../tests/audit/openapi-recovery.spec.ts) valdes 16 för F05, F17 och F70. Samtliga 16 passerade med sidgräns 350. Två nya prov följde både webb och v1 genom verklig lokal databastrigger, samtidig ändring, misslyckad kontroll, återställd kontroll och återläsning. VIES-svaren var simulerade.

### Databas och återläsning

[De 36 fältbesluten](schema-floden.md) omfattar samtliga 69 ursprungliga referenser till 33 fältpar och tre tillkommande par. Fem prov i `tests/pg/schema-references.pg.test.ts` och `tests/pg/customer-invoice-fields.pg.test.ts` passerade i var och en av tre lokala PostgreSQL 17-installationer med 570 migrationer. Provet omfattade en nyinstallerad databas, en uppgraderad databas och en återläsning av den uppgraderade databasen i ett nytt kluster.

- Ny och uppgraderad installation hade samma kontrollsummor för samtliga tio objektgrupper i `scripts/schema-fingerprint.mjs summary`.
- Före och efter återläsning med `pg_dump -Fc -Z1` och `pg_restore --single-transaction --exit-on-error` jämfördes antal rader och summerade kontrollsummor per tabell enligt [metoden för databasomprov](databas-omprov.md). Alla 286 tabeller och 1 049 733 syntetiska rader matchade. Kontrollsummorna är ett jämförelseunderlag. De omfattar inte externa filobjekt.
- Det nya klustret saknade `extensions` i sökvägen. Fem av tio grupper matchade före och nio av tio efter att samma sökväg använts i jämförelsesessionerna. Ställ även in sökvägen efter återläsning. Den strikta textjämförelsen rapporterar fortfarande en skillnad.
- En enda avvikelse återstod bland de 1 896 kontrollerade villkoren. I `assets_use_percentages_check` hade PostgreSQL flyttat parenteserna runt de två första delarna av ett AND-uttryck. Båda definitionerna var validerade. [Jämförelsen av de exakta uttrycken](../../../tests/audit/restore-percentages.sql) gav 27 sanna, 270 falska, 27 okända och noll olika utfall av 324. Ingen ändring av databasregeln behövs.

F05 är därmed lokalt verifierat för de aktuella fältnamnen och standardvärdena. Det innebär inte godkännande av hela arbete 1.01. R3 kvarstår. Externa registeruppgifter, faktisk leverans av aviseringar och driftens version ska verifieras separat.

## F09 · En eller tre serverprocesser

Fristående Next-bygge av `0583019`, lokal PostgreSQL och PostgREST samt k6 1.3.0. Samma fyra adresser, väntetid och trösklar som i [omgång 97](slutprov-omgang-97.md). Processerna delade samma tre CPU-kärnor för Next. Lastgeneratorn och servern kördes som separata processer på samma maskin. Vid tre processer fördelade Node inkommande anslutningar i turordning. Varje process hade en egen cache för hälsokontrollen. Ingen driftkonfiguration ändrades.

| Hälsokontrollens p95 i ms | [En process](underlag/last-98-1.tsv) | [Tre processer](underlag/last-98-3.tsv) |
|---|---|---|
| En användare, isolerat | 248 | 819 |
| En användare, blandat | 77 | 52 |
| 50 användare, isolerat | 163, 151, 347 | 132, 99, 203 |
| 50 användare, blandat | 1 039, 858, 552 | 895, 914, 652 |

Samtliga 875 svar per körning klarade innehålls- och HTTP-kontrollerna. Samtliga sex blandade serier med 50 användare missade gränsen 500 ms. Tre processer gav ingen konsekvent förbättring. Inget underlag för att rekommendera fler processer på denna maskin. Ett [inledande prov](underlag/last-98-samtidig.tsv) på föregående bygge med andra testjobb igång redovisas separat. Förbered en isolerad mätning med skilda maskiner och representativa data. Även F17 och F70 behöver inloggad samtidig last.

För reproduktion används `tests/audit/health-workers.cjs` från katalogen med en lokal fristående Next-installation. Kör med HOSTNAME=127.0.0.1, PORT=3420 och AUDIT_WORKERS=1 eller 3. Värm alla fyra adresser en gång per process. Kör `tests/audit/run-health-series.sh` mot den lokala tjänsten med separata loggar för Next och databasens gateway enligt skriptets anvisningar.

## F216 · Sidgränsen för verifikationsrader

När alla 77 integrationsprov kördes med förkortade sidor passerade 76. F216 förväntade 503 kvarvarande rader efter första sidan trots att PostgREST korrekt returnerade 350 av 1 003 och därmed hade 653 kvar. Testet i [openapi-recovery.spec.ts](../../../tests/audit/openapi-recovery.spec.ts) kräver nu 350, 350 och 303 rader i den begränsade profilen samt 500, 500 och 3 med ordinarie tjänst. Listan med alla rad-ID jämförs mot SQL för båda rapportfiltren. Varje markör måste peka på sista mottagna raden eller vara tom vid slutet. Ingen ändring av rapportens beräkning behövdes.

## Samlad verifiering

På 0583019 passerade 8 189 av 8 189 enhetsprov i 658 filer och bygget genererade 363 av 363 sidor. Publika priser gick inte att hämta i den syntetiska byggmiljön. Därefter ändrades bara prov och underlag. Typkontroll, ESLint och projektkontroller passerade. 30 betalningsprov och sju bokslutsprov passerade i lokal PostgreSQL. Fem fältprov passerade i var och en av tre installationer med 570 migrationer. 286 tabeller och 1 049 733 rader gav samma kontrollsummor vid återläsning. Ett villkor med avvikande parenteser gav noll skillnader på 324 värdepar. PostgREST gav 77 av 77 i båda profilerna efter korrigering av testets förväntade sidstorlek. F09 gav 875 korrekta svar per körning men nådde inte tidsmålet i blandad 50-profil. Överlappande prov summeras inte.
