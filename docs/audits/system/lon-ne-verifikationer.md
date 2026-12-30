# Lön, NE och verifikationer den 30 december 2026

Utgångspunkt är `08b1e51`. Proven använder syntetiska data och rör redan registrerade arbeten. De ändrar inte urvalet av 317 ursprungsfynd. Koden är lokalt rättad. Ordinarie utrullning, avstämning av historiska händelser och beslut om slutligt godkännande är separata steg.

## F100 och L1 · Samma löneunderlag från detaljvy till betalning

Lönebokningens API och förhandsvisning läste alla anställda i ett anrop utan att kontrollera om resultatet var avkortat. AGI och skatteavstämning kontrollerade antalet anställda men saknade oberoende räkning av de underliggande löneraderna. Det räcker att förlora en rad med exempelvis en förmån för att underlaget ska kunna avvika.

- I `f52eb9c` jämför `lib/salary/roster.ts` både antalet anställda och antalet rader per anställd mot PostgREST:s räknare i samma läsning. Saknade räknare eller avkortat underlag stoppar bokföring, förhandsvisning, AGI och betalningskontroll. Det går att ha noll lönerader för en person om båda antalen är noll. En tom lönekörning får inte bokföras. Inga delbelopp extrapoleras.
- Vid separat läsgranskning hittade agenten för enskild firma motsvarande problem i lönesammanfattningen och filerna för pain.001 och LB. I sju nya prov gav ursprungskoden bland annat HTTP 200 med saknade rader eller 400 för ett läsfel. Efter `17751be` får ofullständigt underlag 503, ett tomt utkast 200. Lönefilerna använder antal personer och sparad nettolön med ändrat skatteavdrag. De behöver inte läsa individens enskilda lönearter. Den befintliga stoppdagen för LB gäller fortsatt.
- Vid läsfel visas ett meddelande och en knapp för nytt försök. I det simulerade webbläsarprovet fanns inga knappar för AGI eller betalning under felet. Efter omprov laddades samma körning igen. Byte av körning skapar en ny vy så att ett gammalt svar inte ersätter den aktuella körningen.
- Prova med `npm test -- lib/salary/ lifecycle.test.ts skatteverket/tax-payments`, `node tests/audit/month-review.mjs` och `npm run test:pg -- salary-v1-agi.pg.test.ts salary-run-atomic-writes.pg.test.ts` mot den lokala testdatabasen. När kontrollen infördes saknade flera provdubblar det nya räknefältet och stoppades. SQL-provet räknar nu lönerader direkt i testdatabasen, även för en tom lista. Ett separat HTTP-prov med lokal PostgREST hämtar det verkliga inbäddade svaret vid bokning av två löner.
- Ansvarig för ändringarna är huvudagenten. Den oberoende läsgranskningen föregick rättningen av de tre ytterligare läsvägarna. Bankens utförande, tidigare filer och rättelser samt gemensam AGI för flera lönekörningar återstår. Se [belopp och källor](agi-oren.md).

## B7 · Sparad positiv räntefördelning

Agenten för enskild firma följde exemplet på sidan 9 i [SKV 306 utgåva 18](https://www.skatteverket.se/download/18.1522bf3f19aea8075ba503a/1768985736515/deklarera-pa-ne-blanketten-skv306-utgava18.pdf) och [33 kap. 3–8 §§ inkomstskattelagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/inkomstskattelag-19991229_sfs-1999-1229/). Huvudagenten kontrollerade beräkningen och hur den kopplas till NE-utkastet.

- Vid justerat kapital 74 500 kr och underskott 9 200 kr saknades tidigare 5 930 kr i utgående saldo. Årets utnyttjade avdrag är noll i R30, underskottet i R48 är 9 200 kr och beloppet att spara till nästa år är 5 930 kr. Saldot hör till Övriga uppgifter punkt 10 för det prövade deklarationsåret.
- `d31342f` skiljer ingående saldo, årets belopp, kvittning, utnyttjat avdrag och utgående saldo. Det skapar ingen verifikation. Ingående sparat belopp får inte läggas till två gånger i kapitalunderlaget. Utan underlag eller vid upphörande lämnas inget automatiskt besked om överföring till nästa år.
- 46 riktade prov i fyra sviter godkändes. `node tests/audit/ef-form.mjs` godkändes vid 390 och 1 280 px. I arbetskopian gav 79 600 kr plus 2 500 kr minus 5 000 kr ett utgående saldo på 77 100 kr. Deklarationen är fortsatt ett utkast. Stäm av mot föregående års NE, SKV 2196, individuella förutsättningar och rätt års blankett. Ingen automatisk överföring till nästa år.

## F45 · Verifikationsnummer och förhandsvisning

Ekonomiagenten reproducerade felet med v1, lokal HTTP, PostgREST och PostgreSQL. Huvudagenten granskade förändringen i nummerläsning, gemensam validering och omprov.

- Före `9a7eab3` förbrukade två förhandsvisningar nummer 1 och 2 i en tom serie X. Första bokföringen fick nummer 3. Nu läser förhandsvisningen bara serien. Första bokföringen fick nummer 1. Det visade numret är en prognos som kan ändras av en annan bokföring. Tidigare nummer ändras inte. Utred luckor mot journal och historik innan de förklaras.
- Tidigare förhandsvisades fyra av fyra utkast som giltiga men bara ett kunde sparas. Obalans, inaktivt konto och datum utanför året ger nu samma utfall i batchens förhandsvisning som vid skrivning. En identisk rättelse på 100,25 kr förhandsvisades tidigare som möjlig men avvisades därefter med 400. Nu använder de två vägarna samma kontroll. Saldo på 1930 följdes från 100,25 till 80,75 till 0 kr. Stängt år och upprepad återföring provades också.
- 33 riktade journalprov och 61 HTTP-prov godkändes innan klientprovet nedan tillkom. Kör `node_modules/.bin/vitest run --config tests/audit/openapi-recovery.vitest.ts` enligt förutsättningarna i `tests/audit/openapi-recovery.spec.ts`. Det kräver en migrerad lokal testdatabas och en lokal PostgREST-binär.

### Genererad klient och avgränsning

I `d7e0886` hämtas OpenAPI-filen via HTTP. För varje tidigare underkänd GET skapas en klientmetod med sökväg, obligatoriska parametrar och kompilerad svarskontroll ur kontraktet. `compliance/check` saknade obligatoriska frågeparametrar i kontraktet och anger nu både `type` och `fiscal_period_id`. Det lokala provet anropar `voucher_gaps`.

Alla 31 unika metoder gav HTTP 200 och fullständiga svar som klarade schemat. För varje metod avvisades både enbart innehållet i data och ett hölje utan meta. Hela körningen gav 62 av 62 godkända prov. Huvudagenten skrev och körde klientprovet. Ekonomiagenten granskade det mot det ursprungliga TSV-urvalet och godkännandekravet för 1.07.

F45 är lokalt verifierat för de 31 ursprungliga avvikelserna. HTTP-adaptern fördelar anrop enligt samma register och använder syntetisk klientkontext. Återstående skrivningar, autentiserad testklient, separat SDK, produktionsroutning och alla valfria parametrar täcks inte av resultatet.
