# Svarstider och kapacitet

[Blandad byrålast och arkiv i femte omgången](bokningar.md) · [Mätvärden för fem uppgifter](underlag/flode-last.tsv) · [Inloggad byrålast och stora exporter i andra omgången](fortsatt.md) · Nedan följer grundprovet.

**Störst undersökningsbehov finns vid samtidig webblast.** Vid 250 virtuella användare väntade den långsammaste femprocentgruppen omkring 11–12 sekunder eller längre på varje testad publik väg. Alla svar innehöll det förväntade innehållet. Den lokala maskinen körde både lastgenerator och applikation.

## Publika sidor och hälsokontroll

[Detaljer med p50, p95 och p99](underlag/last.tsv). Tabellen nedan visar p95 i millisekunder. Det betyder att 95 procent av mätningarna på respektive väg var högst ungefär detta värde.

| Virtuella användare | HTTP-anrop | Startsida | Priser | Inloggningssida | Hälsokontroll | Felaktiga svar |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 106 | 84 | 72 | 42 | 0 |
| 10 | 120 | 151 | 192 | 160 | 82 | 0 |
| 50 | 200 | 1 526 | 1 306 | 1 733 | 703 | 0 |
| 100 | 400 | 4 535 | 4 356 | 4 151 | 4 184 | 0 |
| 250 | 1 000 | 11 379 | 11 547 | 11 598 | 12 030 | 0 |

k6 1.3.0 körde fyra GET per varv med 350 ms paus och roterad ordning. Varje användare gjorde 25, 3, 1, 1 respektive 1 varv. Alla 1 820 innehållskontroller passerade. Hälsokontrollens testgräns p95 under 500 ms missades vid 50, 100 och 250. Mätningen avser HTTP-svar i en lokal Next.js-produktionsbyggnad utan CDN. Prov med 50–250 användare är korta samtidiga toppar. Det här mäter varken långvarig belastning eller hur många användare produktion tål.

Vid 250 användare var medianen för hälsokontrollen 61 ms, p99 var 13 527 ms. [Hälsokontrollen](../../../app/api/health/route.ts) delar pågående kontroll och cachar resultat i fem sekunder. Även denna enkla väg blev långsam samtidigt med sidorna. Undersök därför väntan i webbserver, nät och lastgenerator innan en viss SQL-fråga pekas ut. Den första körningen överlappade andra prov. Tabellen bygger på omkörningen efter att huvuddelen av webbläsarproven avslutats.

## Byrå med 100 kundbolag

En byrå, 250 syntetiska konsulter, 99 små kundbolag och ett med 100 121 verifikationer. Varje konsult läste samma vy som [kundlistan](../../../app/%28dashboard%29/agency/clients/page.tsx#L21) använder. Varje läsning verifierade exakt 100 unika företag, rätt byrå och att det stora företaget fanns med. Webbläsarprovet kontrollerade dessutom alla 100 rader med en inloggad ägare.

| Samtidigt startade läsningar | Godkända | p50 ms | p95 ms | p99 ms | p95 efter anslutning, ms |
|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 37 | 37 | 37 | 37 |
| 10 | 10 | 90 | 107 | 107 | 87 |
| 50 | 50 | 226 | 336 | 338 | 238 |
| 100 | 100 | 305 | 516 | 518 | 169 |
| 250 | 250 | 682 | 1 302 | 1 328 | 188 |

Max 24 databasanslutningar. Väntan på anslutning ingår i de tre första tidskolumnerna. Den sista inkluderar transaktionsstart, testroll och läsning. Percentilerna får inte subtraheras för att härleda exakt kötid. Mät per anrop. Vid en eller tio observationer ger höga percentiler mycket begränsad information. **250 samtidiga inloggade webbsessioner med blandade läsningar och skrivningar har inte körts.**

## Rapporternas riktighet och väntetid

Samtliga tolv upprepade prov gav rätt belopp. Tre observationer per kombination mot samma databas. [Spår-ID och tider](underlag/floden.tsv).

| Period och rapport | Första prov under annan aktivitet, ms | Tre separata omtest, ms | Median omtest, ms |
|---|---:|---|---:|
| 2026, 121 verifikationer, resultat | 3 216 | 2 001 · 1 405 · 1 337 | 1 405 |
| 2026 med föregående års ingående balans, balans | 5 377 | 1 552 · 1 305 · 1 314 | 1 314 |
| 2025, 100 000 verifikationer, resultat | 7 967 | 1 392 · 1 404 · 1 293 | 1 392 |
| 2025, 100 000 verifikationer, balans | 6 050 | 1 613 · 1 287 · 1 385 | 1 385 |

De upprepade proven låg under ett preliminärt mål på tre sekunder. Underlaget räcker inte för en stabil p95 eller slutsats om orsaken till skillnaden. Datamängden består av tre konton med likformiga rader. Bredden i verkliga företag behöver också provas.

## Produktion och nästa mätning

Läsning från Vercel, produktionsmiljön, 25 december 2026 kl. 18.00 till 26 december kl. 18.00 UTC. Tjänstens summering visade 2 431 anrop och funktionskörtid p50 **799 ms**, p95 **1 298 ms** och p99 **1 673 ms**. Måttet avser funktioner sammantaget. Det kan inte jämföras direkt med ett webbanrop eller en upplevd sidladdning. Inget lastprov kördes i produktion.

1. Kör lastgeneratorn på separat värd mot en isolerad driftslik miljö. Upprepa stegen minst tre gånger med uppvärmning, stadig last och återhämtning. Samla felandel, genomströmning, p50, p95, p99, CPU, minne, väntan på anslutning och tid per SQL-fråga.
2. Prova realistiska, olika inloggade byråanvändare, kundbyten, sökning, rapporter och samtidiga bokningar med oberoende facit. Följ särskilt dubbletter och att företagsbyte ger rätt data. Avbryt vid oförklarade ekonomiska differenser.
3. Jämför normala respektive stora register, kall och varm cache, liten och bred kontoplan och olika historiklängder. Dokumentera frågeplaner i testmiljön. Prioritera avgränsade frågor och sidindelning före ändrade poolstorlekar eller nya index.
4. Mät LCP, INP och CLS för representativa, fullständigt laddade sidor vid verklig interaktion. Värdena i webbprovet är korta ögonblicksbilder. Upprepa mot samma data och belastning efter varje åtgärd.
