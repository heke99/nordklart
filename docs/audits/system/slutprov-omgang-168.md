# Omgång 168 – byråmedlemskap och uppsägning

31 december 2026 · F17, F70, Å1 och BET-4 · c66b6abb och 91f5a752

## F17 · 250 samtidiga kundlistor

Med den nya medlemskontrollen sjönk medianen av p95 från 2 834,5 till 2 518 ms (11,2 %) och summerad SQL-tid från 8 763 till 6 041,5 ms (31,1 %). Alla fyra faser med B låg över tvåsekundersmålet, från 2 370 till 2 613 ms. Snabbaste enskilda fasen med A var 2 171 ms. F17 är fortfarande delvis verifierat. Procenttalen gäller jämförelsen inom denna körning och kan inte adderas till föregående omgångs förbättring.

Samtliga 4 000 läsningar hade rätt innehåll. Alla 40 mätningar med blandade listor klarade två sekunder både på appmaskinen och vid extern styrning. Inga samtidiga skrivningar eller exporter i detta prov. Båda tillfälliga maskinerna stoppades.

Median av fyra fasvärden i ms per variant och last. Vid blandad last visas kundlistans 50 läsare.

| Variant | Kundlistor av 250 | HTTP p50 | HTTP p95 | Extern styrning p95 | SQL | CPU för appen |
|---|---:|---:|---:|---:|---:|---:|
| A | 250 | 2612,5 | 2834,5 | 3069 | 8763 | 9753 |
| A | 50 | 1156 | 1300 | 1502,5 | 2817 | 4258 |
| B | 250 | 2219 | 2518 | 2786,5 | 6041,5 | 9351 |
| B | 50 | 1035,5 | 1147,5 | 1308,5 | 2459,5 | 3630,5 |

Katalogen för menybehörigheter var bland de sista REST-svaren på 678 av 1 000 sidor med B vid 250 samtidiga kundlistor. Medianen av p95 för starttiden var 1 525 ms efter att HTTP-hanteraren tog emot begäran. Själva anropets p95 var 280 ms. [Layouten](../../../app/(dashboard)/layout.tsx) läser redan menyn parallellt med inställningar och engångsköp efter kontroll av bolag och byrå. Mät därför vad som fördröjer företagsvalet och kontrollera vilka uppgifter som kan läsas tillsammans med oförändrade behörighetskontroller. Full överföring till extern webbläsare återstår.

## Vad som mättes

Samma [testupplägg som i omgång 167](slutprov-omgang-167.md) med 320 möjliga databasanslutningar, 250 inloggade konsulter, 100 kundbolag och 100 120 verifikationer. Samma appbygge från 05b4743e i båda fallen. A använde villkoren i migrering 602. B använde [migrering 606](../../../supabase/migrations/20261231163500_agency_membership_set.sql). Före varje fas växlades båda SQL-definitionerna i en transaktion i testdatabasen. Efter 24 uppvärmningsläsningar per fas kördes 250 kundlistor och därefter 50 av vardera fem listor, i ordningen ABBAABBA. Ett första startförsök stoppades före mätning då tillägget pg_stat_statements behövde aktiveras.

- [Databasprovet](../../../tests/pg/agency-list-change.pg.test.ts) föll före ändringen. Efteråt visade PostgreSQL 17 en genomgång av medlemskapen för historiken och två för den aktiva listan, en för varje villkor i policyn och vyn. Läsrätten ändrades redan vid nästa fråga efter att en medlem lagts till eller tagits bort. Ägare och administratörer med direkt åtkomst såg sina bolag.
- [App](underlag/medlemskap-app-168.tsv), [styrning](underlag/medlemskap-styrning-168.tsv) och [arbetare](underlag/medlemskap-steg-168.tsv) visar värden för varje fas. Summorna för PostgreSQL och appens CPU omfattar hela steget med 250 läsningar. De blandade listornas databasvärden upprepas och räknas en gång. Styrmaskinen fick mätresultaten. Hela svaret lästes på appmaskinen.
- [Anrop](underlag/medlemskap-anrop-168.tsv) visar p95 i ms från HTTP-hanterarens start till att ett anrop skapas, tid före utskick, väntan på svarshuvud, överföring av svaret och totalt från skapat till avslutat anrop. Två av 13 anrop per sida hamnade i gruppen `other` och kan inte särskiljas i denna mätning. Kolumnen sist räknar alla svar som avslutades sista millisekunden, även vid lika tider. Parallella anrop överlappar. Summera inte percentilerna. Kontrollera filerna med `python3 tests/audit/agency-process.py`.

## Å1 och BET-4 · byte av abonnemang

Vid ersättning av ett basabonnemang kunde [webhooken](../../../app/api/stripe/webhook/route.ts) godta ett tomt svar, ett annat abonnemang eller ett fortsatt aktivt abonnemang med framtida uppsägning. Efter ändring c66b6abb krävs både rätt id och status `canceled`. Vid fel under uppsägningen hämtas abonnemanget igen. Om bekräftelsen saknas markeras händelsen som misslyckad och går att leverera igen.

Sex nya [testfall](../../../app/api/stripe/webhook/__tests__/route.test.ts) föll före ändringen och godkändes efteråt. De använde simulerade svar. Å1 förblir blockerad i väntan på [direktprov och säljarens momsunderlag](slutprov-omgang-163.md). Inga produktionsändringar, skarpa betalningar eller inlämningar.

## Samlad verifiering

549 riktade betalningstester, 51 PostgreSQL-tester, 23 tester av lastverktygen samt typkontroll, kodkontroller och funktionspolicy godkända.
