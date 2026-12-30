# Omgång 100 · Årsval, köp, K2 och byrålast

Den 30 december 2026. Lokala ändringar i `c655983f`, `1d87417d` och `750a1555`. Samtliga betalningshändelser spelades upp i testkod eller en isolerad databas. Ingen ändring i drift, skarp betalning eller inlämning.

## Å1 · Pris från prislista till registrering

Prissidan avrundade belopp till hela kronor. Registreringen återanvände vyns text, som även skrev kr vid andra valutor. Ett syntetiskt pris på 199,50 kr visades som 200 kr. Ett årsbelopp på 349,01 euro visades som 349 kr. Priskortet och etiketten i registreringssvaret använder nu belopp, valuta och intervall från samma prisversion. Priser med ören visar båda decimalerna. Lägsta månadspris visas bara för jämförbara valutor inom målgruppen. En ofullständig rad får inte bli ett erbjudande för noll kronor.

Enhetsprov i `lib/commercial/__tests__/public-pricing.test.ts` och `tests/unit/pricing-year-end.test.ts`. Det första jämförelseprovet misslyckades med den äldre koden. Den underliggande äldre SQL-vyns text är oförändrad. Webbflödena bygger nu etiketten från sifferkolumnen.

Den lokala grundkopian har sex publicerade abonnemang. Företagspriser 199, 399 och 799 kr skiljer sig från de tidigare observerade [Stripe-testpriserna](underlag/stripe-test-75.tsv) för version 2 på 799, 999 och 1 399 kr. Byråpriser 799, 1 999 och 3 999 kr är lika. Detta visar en skillnad mellan testunderlag. Det avgör inte vilka avtalade priser som ska gälla. Å1 förblir blockerad i väntan på avtal, momshantering och jämförelse av samtliga sju prisversioner i rätt tjänstemiljö.

## Å3 · Räkenskapsårets val före köp

En sparad K3-inställning för ett visst år kunde saknas i kassan när företagets standard var K2. Även det omvända fallet prövades. För både engångsköp och förprövning inför abonnemang gäller nu årets val före standarden. Omförsök med ett äldre år gör samma prövning. Ofullständiga revisionsuppgifter och återanvändning av gamla AB-svar för enskild firma ger stopp i berörda flöden.

- Nio röda enhetsprov före rättningen. Därefter 145 av 145 i kassa, årserbjudande, bedömning och leverans. Delar av denna körning ingår också i köpomproven nedan.
- Lokal PostgreSQL 17 och PostgREST med två perioder i Testbolag A. År 2025 hade ett sparat K3-val, 2026 saknade eget val. Både en inloggad konsult och den lokala serverklienten fick rätt koppling i listan och vid läsning av respektive enskilt år. Båda frågorna avgränsade både period och årsuppgift på företaget. Året utan val fanns kvar med tom relation.
- För verkligt beslut kvarstår företagets underlag om storlek, verksamhet, koncern, revisionsplikt och övergångsregler. Se [slutproven](slutprov.md). En abonnemangsbeställning i sig avgör inte vilket regelverk som gäller.

## Å4 · K2, belopp och jämförelseår

- Konton med motsatt tecken och halvkronor gav en kronas differens i grupper som skulle summera till noll. I omprovet gav både PDF-text och iXBRL rätt tecken och belopp på ±101 och ±201 vid 100,50 och 200,50. Grupperna summerade till noll och aktiekapitalet blev 25 000.
- En verklig differens på 2099 kunde tidigare döljas genom att omsättning eller aktiekapital ändrades. Nu prövas saldona i ören före fördelning av en avrundningskrona. Fall med ±1 kr och ±0,01 kr gav stopp vid slutversion. Enbart en post med öresdel som faktiskt bidragit till avrundningsskillnaden får justeras. Det skyddade i provet aktiekapital på 25 000 och försäljning på 50 000 mot en felaktig ökning.
- Negativ halvkrona i en tidigare flerårsöversikt återgavs först som −99 och −120 för −99,50 och −120,50. Omprovet gav −100 och −121. Den sparade källan ändrades inte.
- Nya beräkningar använder `k2-bas-2026-v2`. Version 1 kan fortfarande läsas. Modell och taxonomi är oförändrade. Äldre rapporter utan öresuppgifter måste stämmas av mot sin ursprungliga huvudbok.

277 godkända prov i 23 filer efter höjd tidsgräns för två tidigare överskridanden och 400 extra lokala öresfall. Se bland annat `lib/bokslut/arsredovisning/__tests__/{annual-decision,pdf-amounts,k2-integrity}.test.ts`. Separat omprov av historik och priser omfattade 14 prov. Företagsspecifika noter, fritext och extern taxonomivalidering kvarstår. K3 är ett utkast.

## KÖP-6 · Återbetalning när en ny köprätt finns

Tre fel i första databasprovet. En sen misslyckad återbetalning eller en vunnen tvist på den första betalningen försökte skapa två aktiva rättigheter för samma år. Ett äldre besked kunde också skriva över det korrigerade återbetalda beloppet på 23 750 öre med 123 750 öre.

Migration 571, `20261230070000_repurchase_corrections.sql`, bevarar den senare köprätten och markerar den tidigare betalningen för avstämning. Historiken visar avstämningsbehovet. Ett tredje köp stoppas i både kassan och databasen under avstämningen. Vid omleverans av återbetalningsbeskedet stod det korrigerade beloppet kvar.

50 riktade databasprov och 119 enhetsprov godkändes i delomprovet. Se `tests/pg/stripe-lifecycle-matrix.pg.test.ts`. Migrationen är endast körd i en lokal kopia och rättar inte historiska belopp automatiskt. Upprepa händelseordningen med separata betalningar i Stripes testläge, och stäm av äldre sessioner innan någon korrigering görs.

## F17 och F70 · Kundlista och sessionsavbrott

Den äldre versionen gav först 800 tabellceller i HTML och ytterligare 800 cellbeskrivningar i Next.js siddata. Tabellen har nu en gemensam gräns mellan server- och klientkomponenter. HTML innehåller fortsatt samtliga 800 celler, 100 unika namn och lika många öppningsknappar. Siddata innehåller kundraderna i stället för en fullständig kopia av komponentträdet. `tests/audit/extended/agency-payload.mjs` gav först fel på 800 upprepningar och passerade efter rättning.

| Avkodat innehåll | Före | Efter |
|---|---:|---:|
| Hela svaret i byte | 634 020 | 391 264 |
| Skriptdelen i byte | 352 381 | 109 625 |
| Övrig HTML i byte | 281 639 | 281 639 |

Fyra läsningar per version gav samma längd inom respektive version. Storleken minskade 38,3 procent före transportkomprimering. Det säger inte i sig hur lång tid det tar att visa sidan.

En styrd lokal tjänst returnerade 503 vid olika tidpunkter i en redan inloggad session. När den första kontrollen lyckades och nästa misslyckades skickade den gamla appen konsulten till /login med 307. Samma begäran i slutbygget gav en felsida med knappen Försök igen och inga kundrader. HTTP-statusen vid fel under rendering är 200, vilket gör innehållskontrollen nödvändig. Om den första kontrollen misslyckades gav mellanprogrammet 503. När tjänsten återställdes kom hela kundlistan tillbaka utan ny inloggning.

- Layout och byråvyer använder samma kontroll inom den aktuella serverrenderingen. Ingen användardata delas mellan anrop. Vid stängd anslutning under läsning av aktuell användare görs högst ett extra GET-anrop. HTTP-felsvar och skrivningar upprepas inte.
- `lib/supabase/__tests__/dashboard-session.test.ts` omfattar bland annat avbruten läsning, 401, 403, 429 och 503. Samtliga 14 webbkontroller i `tests/audit/agency-controls.mjs` passerade vid 390 och 1 280 pixlar, inklusive avbrott och återhämtning.
- I samma slutbygge jämförde `tests/audit/extended/public-plan-links.mjs` sex lokala priskort med SQL, registreringslänkar och det publika registreringssvaret. Samtliga sex stämde. Ingen registrering eller betalning gjordes.

### Belastning och samtidiga byten

Samma lokala PostgreSQL 17-kopia som i [omgång 99](slutprov-omgang-99.md) med 100 kundbolag, 100 121 verifikationer och samma 250 användare. Testklient, PostgREST, GoTrue, databas och Next.js delade en maskin med fyra CPU-kärnor tilldelade. [Alla 89 mätserier](underlag/byralast-100.tsv) använder samma SQL-kontroller och 90 sekunders tidsgräns. Transaktionsräknare och temporära byte anges en gång per laststeg. Tid anges för alla svar, även omdirigeringar och felaktigt innehåll. Viss parallell testaktivitet förekom under den första mätningen. Den andra mätningen började efter slutförd byggning och testsvit. En ensam omgång och olika felandelar räcker inte för att tillskriva en viss kodändring hela skillnaden.

| Vid 250 samtidiga | Före, 36e9fa0 | Efter, 750a1555 |
|---|---:|---:|
| Enbart kundlista, kompletta svar | 170 av 250 | 229 av 250 |
| Enbart kundlista, p95 | 41 414 ms | 88 140 ms |
| Blandad last, kompletta svar | 236 av 250 | 250 av 250 |
| Kundfakturor, p95 | 25 543 ms | 11 041 ms |
| Leverantörsfakturor, p95 | 25 556 ms | 11 004 ms |
| Kontoplan, p95 | 25 550 ms | 11 057 ms |
| Verifikationer, p95 | 25 565 ms | 11 069 ms |
| Kundlista vid blandad last, p95 | 29 655 ms | 18 964 ms |

Över alla nivåer kom 732 av 826 fullständiga svar före och 805 av 826 efter. Före ändringen gav 94 svar HTTP 307. Efter ändringen gav alla 826 svar HTTP 200 men 21 saknade komplett innehåll vid ren byrålast. Loggen visar bland annat avbrutna anslutningar och tidsgränsfel. Exakt felorsak per ofullständigt svar är inte belagd. Hela den blandade serien efter ändringen gav 415 av 415 kompletta svar.

Med `tests/audit/extended/agency-bursts.mjs --switch` fick 248 separata konsulter rätt listor medan två andra bytte kund i Chromium. Varje klick gav en enda navigering, korrekt visat namn och korrekt aktivt bolag i SQL. Vid 390 pixlar tog bytet 27 360 ms och bytet tillbaka 8 501 ms. Vid 1 440 pixlar tog bytena 26 466 respektive 10 223 ms. Den första omgången av byten gjordes under listlast. Båda bytena tillbaka gjordes efter den.

### Tre omgångar med 200 kundbyten vardera

`tests/audit/extended/agency-switch.mjs --all` öppnade 99 mindre kundbolag i varierad ordning och därefter det stora bolaget på vardera skärmstorleken. Två olika konsulter arbetade parallellt. Chromium använde vanlig HTTP-cache och en lokal proxyinställning som stoppade extern trafik. De längre omgångarna kördes separat från listlasten. Tiden för ett byte går från klick eller tryck till rätt sidväg och synligt valt kundnamn, på mobil inklusive öppnad meny. Återgång är tiden till nästa förberedda kundknapp i listan. SQL-kontrollen gjordes efter tidtagning för varje byte.

| Omgång | Bredd | Rätt bolag | Median byte, ms | p95 byte, ms | p95 återgång, ms |
|---|---:|---:|---:|---:|---:|
| 1 | 390 | 100 av 100 | 3 631 | 8 044 | 5 278 |
| 1 | 1 440 | 100 av 100 | 3 055 | 6 988 | 5 579 |
| 2 | 390 | 100 av 100 | 3 707 | 8 226 | 6 474 |
| 2 | 1 440 | 100 av 100 | 3 649 | 6 764 | 6 382 |
| 3 | 390 | 100 av 100 | 3 273 | 7 080 | 4 963 |
| 3 | 1 440 | 100 av 100 | 3 164 | 5 801 | 4 989 |

[Alla 600 mätningar](underlag/kundbyten-100.tsv) gav exakt en navigering och rätt bolag i gränssnittet och SQL. Ingen omgång klarade det föreslagna målet tre sekunder vid p95. F17 och F70 är fortsatt öppna. Tidigare ägarprov med en användare och olika skärmbredder är inte direkt jämförbara med två parallella konsulter.

### Upprepade läsprov med 250 konsulter

De två sista upprepningarna körde bara nivå 250 med samma blandning och tidsgräns. I tredje omgångens ofullständiga svar saknades den särskilda texten om avbrott i inloggningstjänsten. HTTP 200 säger inte att allt innehåll kom fram.

| Omgång | Enbart kundlista | p95 kundlista | Blandad last | p95 för fyra API-listor | p95 för kundbolag i blandad last |
|---|---:|---:|---:|---:|---:|
| 1 | 229 av 250 | 88 140 ms | 250 av 250 | 11 004–11 069 ms | 18 964 ms |
| 2 | 250 av 250 | 52 433 ms | 250 av 250 | 12 494–12 548 ms | 19 200 ms |
| 3 | 249 av 250 | 80 498 ms | 250 av 250 | 19 104–19 406 ms | 20 508 ms |

Summan är 728 av 750 kompletta svar vid enbart kundlistor och 750 av 750 vid blandad last. Samtliga tre upprepningar missade tvåsekundersmålet. Ingen av de två sista upprepningarna ökade de temporära filerna eller antalet skrivna temporära block.

### Efterkontroll av företagsinställningar i bb3c5cf4

En separat fyrabyteskörning med lokal HTTP-loggning visade åtta HTTP 406 för company_settings och åtta ytterligare återställda transaktioner i databasen. Alla 99 mindre kundbolag var aktiebolag utan egen inställningsrad. Den gamla layouten antog enskild firma om inställningarna inte angav en form. Två läsningar krävde dessutom exakt en inställningsrad.

Den registrerade företagsformen läses nu från den redan hämtade raden i companies och prövas med samma kontroll som i getCompanyEntityType. Saknad eller okänd form ger stopp. Layouten och startsidan delar en läsning av de tre inställningar de använder inom samma rendering. Frånvaro av rad tillåts. Ett faktiskt databasfel avbryter läsningen.

Vid upprepning med samma konsulter, samma två mindre bolag och samma återgång till Testbolag A stämde kundnamn, sparat bolag och en enda navigering för varje byte. Alla tolv läsningar av inställningar gav HTTP 200. Före ändringen gav åtta av sexton läsningar HTTP 406. Efter ändringen stod återställningsräknaren still på 2 419. Provets fyra kundbyten genomfördes under parallella enhetsprov och används inte som en prestandajämförelse. De tidigare 600 bytena avser bygget 750a1555.

Fyra nya storleksprov i slutbygget gav 391 261 byte per svar med alla kundrader. Avbrottsprovet och de sex prislänkarna gav samma korrekta resultat som ovan.

### Slutbygget och den lokala anslutningstiden

Ytterligare två prov med 250 samtidiga användare per profil kördes på bb3c5cf4. Tidsgränsen för ett listsvar var fortsatt 90 sekunder. Jämförelsen gäller hur länge den lokala HTTP-servern håller en inaktiv anslutning öppen mellan anrop.

| Testserver | Kundlista | p95 kundlista | Blandad last | p95 kundbolag i blandad last |
|---|---:|---:|---:|---:|
| Node 24, förvalda 5 sekunder | 230 av 250 | 62 705 ms | 250 av 250 | 17 376 ms |
| 120 sekunder efter omstart | 250 av 250 | 55 668 ms | 250 av 250 | 19 280 ms |

I första provet loggades 20 misslyckade hämtningar i byråsidans parallella läsning av kundöversikt och kopplingar. Loggen visade även 154 fall där företagsuppslaget använde reservvägen och ett misslyckat anrop för väntande arbetsuppgifter. Inget sådant hämtningsfel eller reservuppslag syntes i det andra provet. En omstart och naturlig variation kan påverka resultatet. Provet styrker inte att en ändrad tidsgräns i drift skulle avhjälpa problemet.

För upprepning används `tests/audit/extended/agency-bursts.mjs --peak` i den isolerade miljön. Sätt `AUDIT_LONG_KEEPALIVE=1` enbart vid start av den lokala testgatewayen för den andra varianten. Inget standardvärde har ändrats. Nästa mätning behöver en separat lastgenerator, tid per hämtning och jämförelse med den faktiska testmiljöns anslutningsinställningar.

## Samlad verifiering

Slutbygget bb3c5cf4 skapade 363 av 363 sidor. 8 247 av 8 247 enhetsprov i 661 filer och 1 033 av 1 033 PostgreSQL-prov i 162 filer passerade. Databasproven kördes på c655983f med 571 migrationer i den uppgraderade lokala kopian. Inga senare SQL-ändringar. Typkontroll, lint och projektkontroller passerade. Sex lokala prislänkar och fyra kundbyten omprovades efter sista appändringen. I föregående bygge gav 600 kundbyten rätt bolag. Av tre lastomgångar på nivå 250 gav blandad trafik 750 av 750 korrekta svar och enbart kundlistor 728 av 750. Tidsmålen missades. Se slutprov-omgang-100.md för versioner, mätvärden och externa begränsningar.
