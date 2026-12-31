# Räkning av byråns kundhistorik

31 december 2026 · PR 31 · F17 och F70 · mätbygge 7d9d72be · migrering 600 i test

**Behåll den tidigare frågan som standard.** Alla 4 800 uppmätta svar klarade innehållskontrollen. Den nya frågan halverade antalet träffar i PostgreSQL:s delade buffertar. Vid 250 samtidiga konsulter ökade ändå medianen för hela svaret i båda proven. Ingen mätt serie klarade målet två sekunder vid p95.

## Resultat

Tabellen visar medianen av fyra seriers p50 respektive p95 för hela kundlistan i sekunder. SQL-kolumnen visar sammanlagd körtid för just historikfrågan delad med antalet svar i millisekunder.

| CPU-fördelning | Konsulter | Räkning | p50 (s) | p95 (s) | SQL (ms) |
|---|---:|---|---:|---:|---:|
| Delad | 50 | Tidigare | 3,12 | 3,54 | 35,1 |
| Delad | 50 | Ny | 3,78 | 3,85 | 14,2 |
| Delad | 250 | Tidigare | 12,41 | 20,81 | 32,8 |
| Delad | 250 | Ny | 23,87 | 24,23 | 18,4 |
| Uppdelad | 50 | Tidigare | 4,58 | 5,43 | 38,9 |
| Uppdelad | 50 | Ny | 4,18 | 4,54 | 17,3 |
| Uppdelad | 250 | Tidigare | 20,72 | 25,04 | 43,1 |
| Uppdelad | 250 | Ny | 25,43 | 25,75 | 19,4 |

Både med [delade kärnor](underlag/vaxlande-155.tsv) och med [uppdelade kärnor](underlag/vaxlande-separat-155.tsv) hade den nya frågan lägre p95 i två av fyra par vid respektive last. Träffarna i databascachen minskade från cirka 804–805 till 402 per svar. Resultaten räcker inte för att avgöra varför sidans svarstider varierar så mycket.

## Utförande

- Lokal testkopia med 100 aktiva kundföretag, 250 inloggade syntetiska konsulter och samma PostgreSQL, PostgREST och Next-bygge inom varje prov. Andra provet körde server och databas på CPU 0–2 och lastgenerator på CPU 3. Hela miljön delade fortfarande maskin och CPU-kvot.
- [Lastprovet](../../../tests/audit/extended/agency-bursts.mjs) kördes med `--compare-history`. I den isolerade byggkopian 7d9d72be importerades `readFileSync` från `node:fs`. Villkoret direkt framför `const view = 'agency_client_history_v'` fick tillägget `&& readFileSync('/tmp/nordklart-155-mode', 'utf8').trim() === 'window'`. Skapa markörfilen med innehållet `exact` före första begäran. Den aktiva kundlistan använde samma vy i båda fallen.
- Par 0 värmde upp båda alternativen med fem svar var. De 20 uppvärmningssvaren räknas separat. Fyra mätpar per last och prov växlade startordning. Differenser i pg_stat_statements bekräftade en historikfråga per svar med avsedd metod. Svarskontrollen omfattade kundrader, namn, företags-id och aktiverade knappar. Provet mätte hämtning av sidan. Klick och företagsbyten provades separat i [omgång 153](slutprov-omgang-153.md).
- Efter provet kontrollerades 251 sparade företagsval. Testkopian stängdes och togs bort.

## Riktighet och nästa kontroll

Två nya PostgreSQL-prov föll före [migrering 600](../../../supabase/migrations/20261231112500_agency_client_history.sql) och passerade efteråt. [Proven](../../../tests/pg/agency-history.pg.test.ts) jämförde synliga rader för användare med olika åtkomst, två byråer, samtliga fem statusar, lika tidsstämplar och sidgränser. Tio appfall föll före rättningen och två ytterligare fall före valet av standardläge.

I slutversionen krävs `AGENCY_HISTORY_WINDOW=true` på servern för att prova den nya frågan. Den är avstängd som standard. Vid flera byråer i en grupp eller saknad historikvy används tidigare exakt räkning. Felaktigt antal, fel byrå eller läsfel ger felvy. Kontroll av kundidentiteter mellan historik och aktiva uppdrag finns kvar.

Upprepa på separat lastgenerator och representativ testdatabas innan standardläget ändras. Mät också tiden i serverrenderingen och i kön före den. F17 kräver dessutom SIE-export med samtidig bokföring och F70 kräver företagsbyten under last. Å1 och F09 är oförändrade.

## Samlad verifiering

1106 riktade prov i Europe/Stockholm och 1059 i ett överlappande urval i UTC godkända. Lokalt Next-bygge med testmarkör, fem prov av lastmätningen, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 9 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.
