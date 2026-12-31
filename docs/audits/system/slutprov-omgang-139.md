# Från köp till åtkomst, K2 och arbetslistan

31 december 2026 · PR 31 · 65140b67

## Å1 – sju lokala köp från publicering till rätt behörighet

[PostgreSQL-provet](../../../tests/pg/stripe-checkout-activation.pg.test.ts) publicerar en lokal prisversion med de ordinarie databasfunktionerna. Det anropar kassans POST-rutt, kontrollerar att en ny begäran återanvänder länken och skickar ett lokalt signerat besked till appens webhook. Beskedet måste avse den reservation som kassan faktiskt skapade. Före beskedet saknas åtkomst. Efter aktivering avvisas ett nytt köp med HTTP 409. Ett upprepat besked ger ingen andra aktivering.

* Engångsköpet på 2 495 kr ger rätt till bokslut för den valda perioden. En annan period i samma företag förblir spärrad. [Det avpersonifierade beskedet](../../../tests/pg/stripe-checkout-replay.json) anpassades till reservationens ID.
* Start, Plus och Pro för både företag och byrå fick rätt prisversion och 14 dagars provtid. Ett prenumerationsbesked som kom före kassans slutförande gav HTTP 500 så att det kan skickas igen. Försöket efter slutförandet gav HTTP 200. En enda abonnemangsrad skapades och grundfunktionen för bokföring blev tillgänglig. Alla enskilda tilläggsrättigheter testades inte.

Sju nya prov och 68 tidigare prov för dubbletter och återbetalningar gick igenom. Lokal SQL ersatte PostgREST med verkliga databasroller. Ändringarna rullades tillbaka. Inloggning, trafikbegränsning och Stripe simulerades. De sex abonnemangsbeskeden var syntetiska. [Tidigare testpriser](underlag/stripe-test-133.tsv) användes som referens. Testkontots not_collecting och den antagna skattekoden styrker inte säljarens momsstatus. Å1 förblir blockerad tills de faktiska prisbindningarna, momsbedömningen, direktleveransen från Stripe och återgången till appen har verifierats.

## Å3 och Å4 – vad underlaget behöver visa

**Å3.** [ÅRL 1 kap. 3 §, ABL 9 kap. 1 § och BFNAR 2006:11](slutprov-omgang-132.md) skiljer mellan underlagen för storlek och revision. Vid bruttometoden visas nu en uppmaning att kontrollera samma års belopp om revisionsunderlagets balansomslutning efter eliminering är högre än bruttobeloppet. Det är en rimlighetskontroll. [Två prov](../../../lib/bokslut/arsredovisning/__tests__/framework-assessment.test.ts) visade att upplysningen saknades. De omfattar nu årsredovisningsvyn och köpflödena samt att själva K2- och revisionsbeskeden bevaras. Kontrollen jämför aldrig två olika nettounderlag.

**Å4.** [K2 punkt 5.5](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf) kräver i det prövade fallet en kommentar när nettoomsättningen ändras mer än 30 procent. [Kontrollen](../../../lib/bokslut/arsredovisning/k2-integrity.ts) använder nu aktuellt års belopp före avrundning från den formella modellen när det finns. Osynliga formateringstecken räcker inte som kommentar. Tre av fem nya prov föll före rättning.

| Från 16 400 kr till | Kommentar | Slutlig PDF och iXBRL |
|---|---|---|
| 21 320 kr | Ingen | Godkända i provet |
| 21 320,01 kr | Ingen, översikten visar bara hela kronor | Stopp |
| 21 320,01 kr | Enbart osynliga tecken | Stopp |
| 21 320,01 kr | Förklaring om nytt avtal | Godkända i provet |

[Exportproven](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) bedömer inte om kommentaren är sann och tillräcklig för ett visst bolag. Historikvalet ”Tredje året eller senare” kan heller inte ensamt styrka om ett fjärde års underlag ska finnas. Stäm av mot originalen och verifiera regelval, noter och taxonomi före slutligt godkännande.

## Nytt fynd vid F70 – inkorgen stannade vid 1 000

[Arbetslistan](../../../lib/worklist/categories.ts) läste högst 1 000 inkorgsrader och hämtade därefter dokument i grupper om 150. Med 1 001 aktuella, olänkade dokument gav åtta anrop resultatet 1 000. Nu räknar PostgREST dokument med minst en oanvänd inkorgsrad i samma bolag i ett enda HEAD-anrop. Dubbletter räknas en gång. [Testdata](../../../tests/audit/inbox-count.sql) täcker även inaktuella versioner, redan länkade dokument, förbrukade inkorgsrader och bolagsgränser.

[Omprovet](../../../tests/audit/inbox-count.ts) gav 1 001, 1 och 0 för respektive bolag. PostgreSQL 17.12 och PostgREST 12.2.12 kördes med en separat minimal databas, läsroll och radgräns 1 000. Starta PostgREST på 127.0.0.1 port 58463 med den tomma provdatabasen efter inläsning av SQL-filen. Kör sedan `node_modules/.bin/tsx tests/audit/inbox-count.ts`. I den större lokala kopian verifierades dessutom HTTP 200 och exakt noll för den inloggade ägarens tomma inkorg med befintliga radvillkor. [Enhetstesterna](../../../lib/worklist/__tests__/categories.test.ts) kontrollerar båda bolagsfiltren och att en misslyckad räkning fortfarande loggas och ger noll enligt arbetslistans nuvarande felhantering.

## F70 – tiden efter att användaren valt ett annat bolag

Tre serier med två konsulter följdes av tre med 50 inloggade användare enligt [omgång 135](slutprov-omgang-135.md). Samma lokala bygge f80025e7 i båda profilerna. Mätningen avser felsökning av det bygget och omfattar inte den nya inkorgsfrågan. [Node-mätningen](../../../tests/audit/local-http-timing.cjs) kopplar anrop till rätt navigering med ett lokalt löpnummer. [Sammanställningen](../../../tests/audit/destination-times.py) kräver en unik träff per byte och tidpunkter i ordning. Ett första försök utan mätflaggan i serverprocessen avbröts innan de tre serierna började.

| [Median i ms](underlag/destination-139.tsv) | Två konsulter | Blandad last |
|---|---:|---:|
| Från klick till synligt bolag | 1 336 | 6 185,5 |
| Från mottagen GET /app till andra åtkomstsvarets slut | 154 | 1 674 |
| Från mottagen GET /app till svarshuvuden | 424,5 | 2 257 |
| Från mottagen GET /app till serverns avslutade svar | 647 | 2 319 |
| Byten inom tre sekunder | 11 av 12 | 0 av 12 |

Alla 24 byten gav rätt bolag. Startsidan gjorde 37 anrop via den lokala tjänsten vid byte till kund och 40 vid återgång. I samtliga sex återgångar under blandad last var kontoplanen sist klar. En stor del av väntan inföll redan innan den andra åtkomstkontrollen var klar. Tiden för det steget inkluderar föregående arbete och är därför inte tiden för en enskild databasfråga. Nästa mätning bör särskilja väntan före sändning från väntan på svar för inloggning, inställningar och åtkomst.

[Alla 30 separata sparningar](underlag/byraval-139.tsv) och [tolv byten under last](underlag/byten-139.tsv) kontrollerades. Sex avbrottsfall passerade separat. Ursprungligt bolagsval bekräftades efter provet för 250 konsulter och ägaren.

**F17.** [Alla 252 registerläsningar](underlag/byralistor-139.tsv) stämde. Kundlistans P95 låg mellan 3 906 och 6 597 ms. [Sex SIE-filer](underlag/byrasie-139.tsv) innehöll vardera rätt 122 verifikationer och 365 rader. Medianen var 9 489 ms.

**F09.** [90 hälsosvar](underlag/byrahalsa-139.tsv) var korrekta. P95 var 761 ms före byte och 1 335 ms under blandad last. För de 60 blandade proven var P95 före Node 1 330 ms och i Node 86,66 ms. Percentilerna ska inte summeras. Samtliga klientstarter matchade en unik servermätning inom 3 ms. I ett fall loggade Node slutförandet 8 ms efter klienten, utanför den första tidskontrollens tolerans på 3 ms. Svarstiden hämtas från klienten.

App, databas och lastgenerator delade dator med andra testprocesser. Använd resultaten för att lokalisera väntan. De kan inte styrka en förbättring eller försämring mot tidigare byggen. Upprepa på separat lastgenerator med jämförbar testdatabas och samtidiga bokföringsändringar.

## Samlad verifiering

1187 riktade enhetstester och 75 PostgreSQL-tester i två sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Inloggade Chromium-prov på f80025e7 och separat PostgREST-prov av inkorgen. Inga skarpa betalningar, inlämningar eller produktionsändringar.
