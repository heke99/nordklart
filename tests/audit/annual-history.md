# D2 · Historiska avslut för årsredovisning

**Lokalt resultat på 26a302f.** 23 av 23 syntetiska fall gav förväntat utfall på PostgreSQL 17.12. I det tidigare felet ledde en uppladdning till loggad inlämning och ett avslut utan registrering till loggad registrering. Kontrollfrågan flaggade båda händelserna och versionens saknade lokala registreringsbesked. En senare korrekt registrering med annat handlingsnummer dolde inte den gamla felaktiga händelsen.

Ordinarie fråga på den lokala testdatabasen gav `on|0|0|0|{}`. Där fanns inga avslut att bedöma. Inga verkliga ärenden, externa kvittenser eller produktionsdata ingick. Äldre ärenden behöver fortfarande stämmas av mot Bolagsverkets beslut före aktivering.

## Omprov

Kör från projektroten mot en redan förberedd lokal PostgreSQL 17 med Nordklarts schema och enbart syntetiska data. Ange katalogen för den lokala Unix-socketen. Provet använder port 58495 och databas postgres.

```sh
node tests/audit/annual-history.cjs "$PGHOST"
```

Skriptet kör först den ordinarie frågan och därefter 23 prov där tabelläsningarna ersätts av typade provrader i minnet. Samtliga läsningar körs i en skrivskyddad transaktion med samma ögonblicksbild och avslutande ROLLBACK. Varje prov jämför hela uppsättningen räknare. Inga tabeller skapas eller ändras.

## Tolkning av annual-history.sql

- `closed` räknar avslut utan registrering och `registered` räknar registreringar. Enbart årsredovisningar och kompletta årsredovisningar i databasens miljö `prod` räknas. Här simulerades det värdet i lokala testdata.
- `independent_decisions` räknar separata beslut efter att identiska kopior slagits samman. Den fristående SQL-filen har en tom lista. Därför betyder `no_independent_receipt` att jämförelseunderlag saknas i den körningen. Det säger inget om huruvida Bolagsverket har utfärdat kvittens.
- `counts` räknar träffar per kontroll. Samma ärende kan förekomma i flera kontroller. `submission.independently_matched` gäller endast inlämningsraden. Version, projekt och logghändelser kan ändå ha avvikelser.
- `decision_disagrees` betyder motsatt besked och `contradictory_receipts` betyder flera olika beslut för samma ärende. Upprepade identiska besked räknas en gång. Vid motstridiga besked, saknad versionskoppling eller tvetydigt handlingsnummer krävs manuell kontroll. Korrigera aldrig historik automatiskt utifrån räknarna.
- `unsupported_filing_event` och `unsupported_registration_event` kontrollerar källan till de sparade händelserna. `registered_without_local_receipt` betyder att den registrerade versionen saknar en entydig matchning mot lokal inlämning med rätt dokument, kontrollsumma, handlingsnummer och registreringstid.

Vid separat jämförelse används en parameterbunden JSON-lista i stället för den tomma listan i frågan, enligt provskriptet. Normalisera ett redan verifierat beslut till `company_id`, `fiscal_period_id`, `environment`, `idnummer` och `decision` med värdet `registrerad` eller `avslutad`. Ingen personuppgift, fritext eller originalhandling behövs i frågan. Frågan kontrollerar intern överensstämmelse och har ingen egen anslutning till myndigheten.
