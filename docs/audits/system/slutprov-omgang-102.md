# Omgång 102 · Bolagslista, avskrivningar och fakturabesked

Den 30 december 2026. Lokal provning med syntetiska bolag och händelser. SQL, PostgreSQL-prov och webhook i `82b34e85`. Gemensam beräkning i `d5cd99ac`. Datumkontroll i `d3c87e71` och slutliga SQL-frågor i `0fefca89`. Ingen driftsättning, inlämning eller skarp betalning.

## F17 och F70 · Bolagslistan

Migration 573 samlar kandidater för direktmedlemskap, byrå och plattform. Ett gemensamt urval ger den högst prioriterade rollen för varje bolag. Före ändringen anropades behörighetsfunktionen en gång per bolag i databasen. Nu kan PostgreSQL behandla listan tillsammans. Båda ingångarna ska ge samma behörigheter. Vid lika rang och källa avgör byrå-ID. Bolag med samma skapandetid sorteras på bolags-ID för reproducerbar sidindelning.

### Kontroll mot föregående version

I en transaktion i den lokala byråkopian sparades alla 14 fält och användar-ID i temporära tabeller före och efter migrationen. Varje varv satte sessionens användar-ID för var och en av de 504 syntetiska användarna. En kontroll med EXCEPT ALL i båda riktningarna gav noll avvikelser. 503 användare fick träffar, en saknade koppling. Båda versionerna gav 50 203 rader.

| Källa och roll | Rader |
|---|---:|
| Byrå, accountant | 50 000 |
| Byrå, company_admin | 99 |
| Direkt, read_only | 1 |
| Direkt, company_owner | 2 |
| Plattform, platform_admin | 101 |

Den första jämförelsen av migration 573 inklusive tillfällig lagring tog 68 135 ms före och 1 355 ms efter. En enskild jämförelse där den andra körningen kan ha nytta av uppvärmd cache. Tiderna avser databasen. Även med autentisering via GoTrue och PostgREST gav GET och POST samma svar för konsult och ägare, 100 och 101 bolag samt ett aktuellt bolag vardera.

I en separat uppgraderad databas med över 18 600 syntetiska bolag missade två prov den förväntade ordningen före ändringen. Plattformsprovet överskred 90 sekunder. Efter ändringen passerade alla tre. Se `tests/pg/accessible-company-list.pg.test.ts`. Det jämför listan med enskilda uppslag för 26 nyinlagda bolag, bland annat begränsat och inaktivt medlemskap, lika prioritet, arkiverade bolag samt återkallad plattformsroll.

### Slutversion och återprov

Efter migration 574 passerade 1 060 av 1 061 databasprov. Kontrollen av fast sökväg för funktioner hittade en ny hjälpfunktion. Migration 575 satte sökvägen. Det gjorde den gemensamma frågan långsam vid upprepade uppslag av enskilda bolag. Migration 576 tog bort hjälpfunktionen och separerade frågorna. Enskilda anrop filtrerar direkt på bolaget medan listan rangordnar alla tillämpliga medlemskap tillsammans. Vid ändrade behörighetsregler måste båda SQL-definitionerna följas upp med jämförelseprovet.

De 33 riktade proven för katalog, bolagslista, roller och försäljning passerade med 576 migreringar. En andra jämförelse med 504 användare gav fortfarande samma 50 203 rader mellan 575 och 576. Separata hastighetsmätningar följer nedan.

## Å4 och F65 · Bokförda avskrivningar

En avskrivningsplan pekar på ursprungsverifikationen. En rättelse kan ha annan dag och annat belopp. I föregående version kunde noten utelämna en rättelse när ursprunget hade status reversed. Beräkningen av nästa års förslag och försäljningen kunde samtidigt räkna med ursprungsbeloppet.

- `lib/bokslut/assets/posted-depreciation.ts` följer länkar till vändningar och ersättningsverifikationer. Vändningen tar bort föregående belopp. Ersättningen räknas som kredit minus debet på tillgångens konto för ackumulerade avskrivningar. Varje belopp hamnar på sin verifikationsdag. En tvetydig kedja stoppar beräkningen.
- Ordinarie rättelse håller vändningen i ursprungsperioden. Ersättningen kan ligga i annat år. En vändning i ett senare år provades även som syntetiskt historikfall.
- Vid anskaffning för 60 000 kr och rättelse från 12 000 till 9 000 kr blir bokfört värde 51 000 kr. Nästa års avskrivning med 30 procent blir 15 300 kr. Vid försäljning för 50 000 kr netto blir förlusten 1 000 kr.
- Migration 574 räknar om saldot före försäljningen. Två nya prov i `tests/pg/asset-disposal.pg.test.ts` visade att tidigare SQL godtog 12 000 kr även efter rättelse eller vändning. Nu krävs 9 000 respektive 0 kr. Försäljning före sista postningen stoppades och kontot för ackumulerade avskrivningar nollställdes efter godkänd försäljning. Både verifikat och saldon provades i PostgreSQL.
- Datumprovet visade att appen kunde skicka vidare ett avyttringsförslag som databasen sedan spärrade. När rättelsen låg dagen efter avyttringen kunde det ge besked om ändrat saldo. Nu kontrollerar appen även framtida avskrivningar för den aktuella tillgången och visar tidigaste möjliga avyttringsdag före anropet. Efter detta passerade 361 av 361 riktade prov i 27 filer.
- I den separata PostgREST-kopian kontrollerades datumgräns och inläsning av en plan utan efterföljande rättelse. Hela kedjan i appen provades med syntetiska svar. Avstämning mot huvudboken krävs för manuella verifikationer som inte går att hänföra till en plan. Företagsunderlag, K3-jämförelsetal och extern taxonomivalidering kvarstår.

## Å1 och KÖP-6 · Stripe

Sex nya prov var röda före rättning. 178 prov i fem filer passerade därefter. Händelserna och databassvaren var simulerade.

- Ett förhandsbesked av typen invoice.upcoming kan sakna faktura-ID. Det ska kvitteras utan att registrera en faktura, även när ett förhands-ID finns.
- En rabatterad faktura med det äldre fältet tax gav netto 799 kr. Rätt utfall är netto 719,10 kr och moms 179,78 kr i provet.
- När automatisk momsberäkning uttryckligen misslyckas eller kundens placering saknas stoppas leveransen för avstämning. Provtid, full rabatt och giltig nollmoms kontrollerades separat.

Sju avtalade prisversioner, momsregistrering, leverantörens faktiska besked, dubbelbetalningar och äldre reservationer kräver fortsatt jämförelse med originalunderlag och tjänsteprov.

## Oberoende omkörning av gamla och slutliga SQL-definitioner

Efter lastserierna lästes hela användaruppsättningen först med de äldre frågorna och sedan med definitionerna från migration 576 i samma transaktion. Transaktionen rullades tillbaka. Alla 50 203 rader överensstämde. Insamlingen för de 504 användarna tog 50,071 sekunder med den äldre definitionen och 1,106 sekunder med den slutliga. Även här kördes den nya frågan efter den äldre.

Separat togs två serier med 500 enskilda uppslag för 250 konsulter och två bolag. Den slutliga frågan kördes först och tog 25,335 respektive 24,995 ms totalt. Den tidigare tog 17,530 respektive 14,686 ms. Slutversionen hade därmed högre kostnad per enskilt uppslag i detta prov, i storleksordningen två hundradels millisekund extra. Det är en tydlig förbättring jämfört med mellanförsöket med den gemensamma funktionen och fast sökväg som tog över en sekund för 500 uppslag på en delad maskin.

## F17, F70 och R5 · Belastning

[Resultat per vy och profil](underlag/byralast-102.tsv). Samma lokala datamängd och innehållskontroller som i [omgång 101](slutprov-omgang-101.md). De två inledande serierna med äldre appbygge delade processor med andra arbeten. De gav 31 respektive 250 fullständiga svar på 250 samtidiga kundlistor. De tas inte med i följande jämförelse.

Efter avslutade övriga testsviter provades den byggda appen från `d5cd99ac` med SQL för bolagslistan från migration 576. Tre omgångar med 250 separata inloggningar per omgång.

| Omgång | Komplett tabell och väljare | P95 kundvy | Blandade anrop godkända | Högsta P95 bland de fem vyerna |
|---|---:|---:|---:|---:|
| 1 | 250/250 | 55,535 s | 250/250 | 16,357 s |
| 2 | 250/250 | 59,746 s | 250/250 | 26,138 s |
| 3 | 250/250 | 64,855 s | 250/250 | 18,061 s |

Föregående omgång gav 719 av 750 fullständiga kundvyer. Den nya gav 750 av 750. Ingen loggad återgång till enbart direkt medlemskap i detta bygge. I ett fjärde prov gav 248 samtidiga listanrop korrekta svar. Konsulten vid 1 440 pixlar bytte till Testkund 1 på 11,223 s och tillbaka på 2,936 s. Vid 390 pixlar tog motsvarande byte till Testkund 99 respektive tillbaka 22,297 och 1,398 s. Båda fick rätt bolag i gränssnitt och databas med en navigering per klick. Två utgående byten räcker inte för en skattning av P95.

Databasstatistik för samma frågeformer från PostgREST över de tre omgångarna och provet med kundbyte. Inloggning och uppvärmning ingår i intervallet. Tiderna omfattar enbart summerad exekvering i PostgreSQL.

| Uppslag | Anrop före och efter | Summerade ms före och efter | Medel i intervallet |
|---|---|---|---:|
| Lista | 7 699 → 8 664 | 4 529 479,844 → 4 548 277,757 | 19,48 ms |
| Enskilt bolag | 49 226 → 52 086 | 366 346,791 → 393 432,903 | 9,47 ms |

Alla elva profiler gav noll nya temporära byte. Ingen ökning av temporära block för dessa två frågeformer. Den historiska fördelningen av 2,12 TB är fortsatt okänd. Det tidigare intervallet med 699 ms för listan omfattade delar av ett annat lastprov och är inte direkt jämförbart.

Server, databas och lastgenerator delade dator. Tidsmålen 2 s för lista och 3 s för byte kvarstår. Mät kötid, session, övriga frågetider och rendering var för sig med separat lastgenerator. Avstämning vid samtidig ändring av kundförteckningen återstår.

## Samlad verifiering

Bygget d5cd99ac skapade 363 av 363 sidor. 8 290 av 8 290 enhetsprov i 664 filer passerade på samma version. Efter datumkontrollen i d3c87e71 passerade 361 av 361 riktade prov i 27 filer, typkontroll och lint. Slutversionen 0fefca89 klarade projektkontrollerna och 1 061 av 1 061 PostgreSQL-prov i 164 filer med 576 migreringar i den lokala kopian. Sex prislänkar, fyra avbrutna databasuppslag och fyra kundbyten verifierades i det byggda gränssnittet. Med slutlig SQL var 750 av 750 kundvyer kompletta och 750 av 750 blandade anrop korrekta. Vid ytterligare 248 samtidiga anrop tog kundbyten 11 respektive 22 sekunder. Tidsmålen kvarstår. Se slutprov-omgang-102.md.
