# Lokalt SQL-omprov för 6.05

[Grundprov och HTTP-mätningar](prestanda.md) · [Körbart SQL-prov](../../../tests/audit/synthetic-query-cost.mjs)

## Vad som mättes

En lokal PostgreSQL 17.12-anslutning skapade egna temporära tabeller med syntetiska rader i en transaktion. Varje frågepar läste samma data på samma maskin. Efter en uppvärmning växlade provet ordning mellan alternativen under 21 mätningar per alternativ. Tiderna är PostgreSQLs exekveringstid enligt `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)`. p95 är det näst högsta värdet av 21. Andra processer delade CPU med provet. Alla kontroller av antal, jämförda id och belopp gick igenom.

| Prov | Urval | p50 ms | p95 ms | Max temporära block skrivna |
|---|---|---:|---:|---:|
| F09 | Räkna 100 000 perioder | 12,556 | 19,722 | 0 |
| F09 | Läs högst ett period-id | 0,014 | 0,017 | 0 |
| F17 | Historik, sida 31 av 40 med offset | 26,203 | 115,741 | 0 |
| F17 | Samma 500 id efter föregående sidas sista tid och id | 0,424 | 2,432 | 0 |
| F17 och R5 | Sortera 300 000 rader efter verifikation | 116,326 | 230,057 | 959 |
| F17 och R5 | Summera 100 000 verifikationer till tre konton | 106,208 | 465,401 | 0 |
| F70 | 100 företag med beräkning av bankgirostatus | 0,879 | 3,108 | 0 |
| F70 | Samma 100 företag utan den oanvända beräkningen | 0,054 | 0,272 | 0 |

## Tolkning

- **F09** – En kontroll av databasens nåbarhet behöver inte räkna alla perioder. Ett separat enhetsprov kontrollerar att 250 samtidiga anrop till samma process delar en fråga och att ett nytt anrop efter fem sekunder gör en ny kontroll. HTTP-köer och samtidig rendering av publika sidor återstår.
- **F17** – Behandlingshistoriken strömmas i sidor om 500 rader med en inledande antalskontroll. Flera rader med samma tid sorteras även på id. Ett avbrott avslutar strömmen och en ny nedladdning startar från början. En lång export omfattar flera läsningar och ger därför ingen garanti om en gemensam databasögonblicksbild vid samtidiga sena transaktioner. Prova detta tillsammans med återupptagning och minnesmätning vid full exportstorlek.
- **F17 och R5** – SIE använder PostgreSQLs kontosummor för jämförelseåret. I provet minskade datamängden från 300 000 rader till tre saldon. p95 ökade samtidigt för summeringen. Det går därför inte att hävda att SQL-frågan alltid blev snabbare. Den förenklade frågan saknar den fulla rapportens kopplingar, behörighetskontroller, nät och serialisering.
- **F70** – Byråvyn läser enbart de kolumner sidan behöver och fortsätter förbi första sidan i stabil ordning. Provet isolerade kostnaden för en korrelerad underfråga utan sparad status. Den fulla byråvyn har fler villkor och kan också ha sparade statusvärden. Återupprepa blandningen av fem arbetsuppgifter med fristående lastgenerator, 1–250 olika inloggade användare och separata mätningar för kö, behörighetskontroll, databas och rendering.
- **R5** – Vid 4 MB `work_mem` och 8 192 byte per block skrev modellens sortering som mest 959 temporära block, cirka 7,5 MiB. Summeringen skrev inga. Det går inte att tillskriva denna fråga de tidigare observerade 2,12 TB i produktion. För det krävs differenser per tidsintervall och fråga under representativ last, med gemensamma mätgränser för databasstatistik och lästa respektive skrivna temporära block. Inga produktionsinställningar eller index ändrades.

## Kör om

Ange en lokal testsockets katalog i `PGHOST`, port i `PGPORT` och testdatabas i `PGDATABASE`. Kör `node tests/audit/synthetic-query-cost.mjs` från projektroten. Provet hämtar inga applikationsdata, använder en anslutning och avslutas med återställning av transaktionen.
