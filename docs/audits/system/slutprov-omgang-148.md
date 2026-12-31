# Växlande lastprov och återbetalade belopp

31 december 2026 · PR 31 · 6c443abc och f72ef920

**313 av 317 poster är lokalt verifierade.** Å1 är blockerad. F09, F17 och F70 är delvis verifierade. Inga produktionsändringar, skarpa betalningar eller inlämningar gjordes.

## Å1 · vad kunden ser efter en återbetalning

Köphistoriken visar debiterat belopp, återbetalning med minustecken och beloppet efter återbetalning. De två ackumulerade beloppen på köpet är källan. Båda kolumnerna finns i Supabase som bigint. Upprepade aviseringar summeras aldrig. Vid orimliga eller ofullständiga belopp utelämnas beräkningen. Ingen moms på återbetalningen uppskattas. Abonnemang utan lagrat återbetalningsbelopp omfattas inte av den nya beloppsvisningen.

Fakturor visar lagrad status även vid sena aviseringar. Utkast, öppen, betald, makulerad, osäker fordran och okänd status särskiljs. 186 riktade tester i subscription-change och year-end-offer passerade, inklusive full och partiell återbetalning, återtag, felaktiga underlag och valutaenheter för SEK, JPY, KWD, ISK och UGX.

[Prisjämförelsen](underlag/stripe-148.tsv) omfattar sex grundplaner, ett engångsköp och åtta tillägg. Vid läsning av Trafexa Nordic AB i Stripes testläge matchade samtliga 15 aktiva testpriser katalogens plankod via uppslagsnyckel, belopp i öre, SEK, period och pris exklusive skatt. Ingen av de 15 aktiva versionerna under aktiva planer i Nordklart hade kopplat Stripe-pris. Ingen separat databasgren syntes. Testkontot saknade registrerade skatteuppgifter och webhookmottagare. Katalogens 25 procent bevisar inte debiterad moms.

För att stänga Å1 krävs isolerad app och databas med testpriser, skatt och direkt webhook. Följ köp och abonnemang genom kassa, kvitto, behörighet, återbetalning och återkomst till appen. Stäm av moms och belopp mot faktiskt testutfall.

## F17 och F70 · kundlistan

Samtliga 2 400 mätta svar och tio uppvärmningssvar klarade kontrollen. Varje kundrad ska innehålla åtta celler, rätt namn, en aktiverad knapp och rätt företags-id i siddata jämfört med aktiva kunder i SQL. Kontrollen fångar även sena fel i svaret. Fyra tester av kontrollen passerade. Svarskontrollen bevisar inte att varje knapp klickades.

| Samtidiga konsulter | Metod | Median av p50 | Median av p95 | Cacheträffar per svar | SQL-tid per svar |
| --- | --- | ---: | ---: | ---: | ---: |
| 50 | Tidigare | 5 076 ms | 5 138 ms | 3 472 | 224 ms |
| 50 | Fönsterfunktion | 3 572 ms | 4 211 ms | 1 745 | 106 ms |
| 250 | Tidigare | 18 983 ms | 23 703 ms | 3 467 | 270 ms |
| 250 | Fönsterfunktion | 23 756 ms | 23 975 ms | 1 745 | 167 ms |

[Samtliga mätserier](underlag/vaxlande-148.tsv) visar lägre p95 med migrering 594 i fyra av fyra par vid 50 konsulter och ett av fyra vid 250. Inget par nådde tvåsekundersmålet. Antalet träffar i PostgreSQL:s delade buffertar halverades ungefär. Detta mäter logisk åtkomst till cachade block. SQL-tiden är summan av frågornas körtid delad med antalet svar. Vid 250 konsulter finns inget stabilt stöd för kortare svarstid på hela sidan. Behåll 594 i test.

### Så upprepas jämförelsen

Använd isolerad kopia av b8c14780 med lokal PostgreSQL till och med 594, pg_stat_statements, PostgREST, autentisering, 250 inloggade testkonsulter och 100 kundföretag. Lägg i testkopian före Next-bygget till följande import i `app/(dashboard)/agency/clients/page.tsx` och ersätt villkoret `if (ids.length === 1) {` med raden nedan.

```ts
import { readFileSync } from 'node:fs'

if (ids.length === 1 && readFileSync('/tmp/nordklart-148-mode', 'utf8').trim() === 'window') {
```

Kör `node tests/audit/extended/agency-bursts.mjs --compare` från f72ef920 mot samma lokala app och databas genom hela provet. Markörfilen används bara i den isolerade kopian. Par 0 värmer upp och ingår inte i statistiken. Övriga fyra par växlar startmetod. Kontrollera differensen i frågeantal för båda vyerna per serie. Varje svar använde avsedd vy exakt en gång.

Lastgeneratorn delade CPU-kvot med app och databas. Mät igen med separat lastgenerator, representativa datamängder och samtidig bokföring. För F09 och blandad last gäller fortsatt [föregående omprov](slutprov-omgang-147.md).

## Samlad verifiering

930 riktade prov i Europe/Stockholm och 816 i ett överlappande urval i UTC godkända. 118 PostgreSQL-prov och fyra tester av kundlistans svarskontroll godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Växlande mätning i isolerat bygge av byrålistan. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
