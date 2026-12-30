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

## Tionde omgången · register och översikt

**Kontrollera hela urvalet även när första sidan är snabb.** På en lokal, skrivskyddad ögonblicksbild av Testbolag A jämförde vi [kundlistan](../../../app/(dashboard)/customers/page.tsx#L140), [artikellistan](../../../app/(dashboard)/articles/page.tsx#L128) och [leverantörslistan](../../../app/(dashboard)/suppliers/page.tsx#L55) med en provfråga som hämtar 50 rader och ett urval av kolumner. Nuvarande frågor läser alla kolumner, sorterar på namn och möter i labbet en gräns på 1 000 rader. Provfrågan sorterar på namn och id och fortsätter från senaste namn och id. Samtliga tre register gick att läsa med exakt samma ordning och innehåll av id som vid en fullständig SQL-läsning.

| Register | Första svar av total | JSON byte 1 000 → 50 | Median SQL i ms 1 000 → 50 | Sidor | Unika rader totalt |
|---|---:|---:|---:|---:|---:|
| Kunder | 1 000 av 1 216 | 606 311 → 10 963 | 12,32 → 9,06 | 25 | 1 216 |
| Artiklar | 1 000 av 1 219 | 470 007 → 7 932 | 143,31 → 5,58 | 25 | 1 219 |
| Leverantörer | 1 000 av 1 211 | 725 147 → 11 141 | 10,31 → 9,99 | 25 | 1 211 |

[Frågeplaner och mätvärden](underlag/tryck-register.tsv) · [Körbar jämförelse](../../../tests/audit/continuation/listcost.mjs). En uppvärmning och sju mätningar per variant i växlande ordning med EXPLAIN ANALYZE och BUFFERS. Bytestalen gäller PostgreSQL:s JSON-representation före komprimering. Frågorna ändrar samtidigt antal rader, kolumner och ordning. Artiklar fick indexläsning och inkrementell sortering vid det mindre urvalet. För leverantörerna blev skillnaden i databastid liten trots att första svaret krympte kraftigt. Full hämtning av 25 sidor behöver mätas separat. Provet visar inte hur lång tid en användare skulle vänta på en ny vy.

**Föreslagen rättning för F03.** Flytta sökning, aktiva filter och sortering till samma serverfråga som styr sidindelningen. Hämta nästa sida vid behov. Välj stabil sekundärnyckel för varje sorteringsordning. Inkludera precis de fält varje vy behöver. Behåll bolagets urval, visningsregler och maskering. Prova likadana namn, rader med Å, Ä och Ö, 999, 1 000 och 1 001 poster samt tillägg, ändring och arkivering under läsning. Visa totalantal och sidan användaren befinner sig på. Ett direkt uppslag av en kund sist i listan ska inte kräva att alla tidigare sidor laddas.

### Vad som tar tid vid bolagsbyte

[200 kontroller med ägaren](underlag/tryck-tider.tsv) gav följande tider i millisekunder. Median och p95 använder sorterat stickprov och avrundning uppåt av rang. Byte mäts från centrerat tryck eller klick till rätt sidväg och synligt namn. På mobil ingår även öppning av menyn. Efter tidtagningen jämfördes namnet med SQL. De 99 återgångarna per bredd gäller omladdning av listan. Annan lokal testtrafik förekom, med delvis olika belastning under respektive serie.

| Bredd | Byten | Median byte | p95 byte | Till största bolaget | Median återgång | p95 återgång |
|---|---:|---:|---:|---:|---:|---:|
| 390 | 100 | 1 380 | 4 387 | 13 911 | 1 233 | 3 946 |
| 1 440 | 100 | 920 | 3 370 | 7 477 | 838 | 2 777 |

Båda bytena till det största testbolaget gjordes sist. Det är ett enstaka mätvärde på varje bredd. Prova växlande små och stora bolag i varierad ordning under samma belastning. Kontrollera även användbarheten utan automatisk centrering enligt [F116](kundarbete.md).

### Två möjliga besparingar i översikten

1. **Prioritera ingående balans.** [Års- och månadsvärden](../../../app/(dashboard)/app/page.tsx#L160) beräknas parallellt. Båda använder [resultatrapport](../../../lib/reports/resultatrapport.ts#L55) via [saldobalans](../../../lib/reports/trial-balance.ts#L50). När ingående verifikation saknas hämtas [balans för tidigare år](../../../lib/reports/opening-balances.ts#L70). I testbolaget tog en sådan beräkning 1 359 ms i median och gav bara två balanskonton. För resultatet används rörelser på konton i klass 3–8 med undantag av 8999. De separata periodfrågorna gav 49,71 ms för året och 0,72 ms för december, där det saknades rörelser. Rörelser före december tog 28,23 ms. Se [samtliga tider](underlag/tryck-period.tsv), [periodprovet](../../../tests/audit/continuation/periodcost.mjs) och F214 i [knappgranskningen](tryck.md). Under 320 stickprov i hela labbdatabasen var minst två frågor om ingående balans aktiva samtidigt i 163 stickprov och som mest sex. Stickproven började med cirka 125 ms mellanrum plus frågetid. Flera sidbesök kan överlappa. Det går inte att tillskriva ett enskilt klick samtliga frågor.
2. **Undvik att räkna alla rader när en räcker.** [Översikten](../../../app/(dashboard)/app/page.tsx#L68) räknar bland annat alla bokförda verifikationer. [Beräkningen av startläge](../../../lib/dashboard/workspace-state.ts#L40) behöver veta om någon finns. Vid 100 139 bokförda verifikationer tog den exakta räkningen 42,33 ms i median och en existensfråga 14,06 ms. Alla tolv jämförelser gav samma ja eller nej i två bolag och sex tabeller. För transaktioner och SIE blev skillnaden ibland omvänd. [Resultat och delade block](underlag/tryck-oversikt.tsv) · [Prov](../../../tests/audit/continuation/dashcost.mjs). Byt bara för de konsumenter där antalet saknar betydelse.

Den första jämförelsen avser tre mätningar efter uppvärmning per databasfunktion. Den andra avser sju efter uppvärmning per frågevariant. Inga tider ska summeras till en påstådd besparing per sidbesök. Mät en ändring i taget med samma bokföringsdata och jämför visat belopp för både månad och räkenskapsår efter bokning, storno och årsskifte.

## F09 · Lokalt omprov med separat lastgenerator

**Hälsokontrollen missade 500 ms vid blandad last.** Samtliga 470 svar hade status 200 och förväntat innehåll. [Mätvärden per profil](underlag/last-lokal-omprov.tsv) omfattar varje lokal PostgREST-prob och antalet prisfrågor.

| Användare | Anrop | P95 hälsa, ms | P95 före Node, ms | P95 i Node, ms | Databasprober |
|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 80,74 | 14 | 80,70 | 8 |
| 10 | 120 | 509,59 | 513 | 278,54 | 2 |
| 50 | 200 | 880,99 | 611 | 724,54 | 2 |
| 50, bara hälsa | 50 | 465,88 | 475 | 85,66 | 1 |

Next.js fristående produktionsbygge från 15be6879, syntetisk PostgreSQL med 13 perioder och lokal PostgREST. Alla vägar värmdes före provet. k6 1.3.0 kördes i separat process på logisk CPU 0 och Next.js på 1–3 på samma delade maskin. Kör [load.js](../../../tests/audit/load.js) med `--no-usage-report` och `AUDIT_USERS` satt till 1, 10 eller 50. Sätt även `AUDIT_HEALTH_ONLY=1` för kontrollgruppen med 50. Ingen CDN eller extern last.

[Servermätningen](../../../tests/audit/local-http-timing.cjs) använder klientens tidsstämpel strax före GET fram till Nodes request-händelse. Det inkluderar k6, anslutning och schemaläggning. I Node avser tiden från request till finish. Serverns p95 är närmaste rang uppåt medan k6 interpolerar och exkluderar anslutningsfasen från HTTP-tiden. Percentilerna kan därför inte adderas eller subtraheras. Vid 50 blandade användare tog de två HEAD-anropen från lokal gateway till PostgRESTs svarshuvuden 30,73 och 30,67 ms inklusive SQL. SQL-tiden isolerades inte. Även svar som inte behövde fråga databasen fördröjdes.

Vid 50 användare hämtade prissidan samma katalog 50 gånger. Efter mätningen ändrades `lib/commercial/public-pricing.ts` till att dela pågående katalogläsning i samma process. [Enhetsprovet](../../../lib/commercial/__tests__/public-pricing.test.ts) visade en fråga för 50 samtidiga läsningar och ny fråga efter avslutad eller avbruten läsning. HTTP-omprovet nedan visar hur många databasfrågor som behövdes i varje profil.

### F09 · Ombyggd version c307534

**Färre prisfrågor vid samtidig last, men hälsokontrollen missar fortfarande målet.** Vid 50 användare minskade katalogläsningarna från 50 till 4. Prissidans p95 gick från 6 089 till 3 148 ms. Hälsokontrollens p95 ökade från 881 till 1 020 ms under samma blandade profil. Alla 470 innehållskontroller godkändes.

| Användare | Anrop | Prisfrågor före → efter | P95 pris, ms | Median hälsa, ms | P95 hälsa, ms | Under 500 ms vid p95 |
|---:|---:|---:|---:|---:|---:|:---|
| 1 | 100 | 25 → 25 | 806,86 | 14,16 | 803,58 | Nej |
| 10 | 120 | 30 → 11 | 743,54 | 22,98 | 293,74 | Ja |
| 50 | 200 | 50 → 4 | 3 148,11 | 325,34 | 1 019,58 | Nej |
| 50, bara hälsa | 50 | 0 → 0 | – | 190,52 | 196,87 | Ja |

[Ny mätserie](underlag/last-lokal-c307534.tsv) med samma lokala processorfördelning, lastprofiler, mätpunkter och syntetiska databas som [föregående prov](underlag/last-lokal-omprov.tsv). Lasten startade efter föregående testsvit och mobilprovet, före nästa testsvit. Sex sekunders paus efter uppvärmning och före den isolerade kontrollen lät hälsocachen löpa ut. Varje profil kördes en gång på delad maskin. Skillnaden i svarstid kan inte tillskrivas enbart kodändringen.

Vid 50 blandade användare tog 16 av 50 hälsokontroller minst 500 ms fram till Nodes request-händelse. Ingen tog så lång tid från den händelsen till finish. Den enda hälsoproben via PostgREST tog 1,69 ms. Med en användare var däremot två av 25 svar långsamma inne i Node, 940 och 1 117 ms. Den spridningen förklarar varför p95 blev högre än vid tio användare. Fortsätt med upprepade prov på isolerade maskiner och mät händelseloopens fördröjning samt klientens anslutningstid separat.
