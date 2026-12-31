# Omgång 165 – hur påverkas kundlistan av antalet approcesser?

31 december 2026 · F17 och F70 · cfa8d8ed · isolerat test

Sex approcesser minskade medianen av p95 för 250 samtidiga kundlistor från 5,96 till 2,94 sekunder. Samtliga 20 mätningar med fem blandade listor klarade högst två sekunder med sex processer, mot noll av 20 med en process. Alla 5 000 läsningar inklusive komprimeringsprovet visade rätt innehåll. F17 och F70 kvarstår. Resultaten gäller denna testmaskin och säger inte hur många instanser som behövs i produktion.

## Svarstid och kapacitet

Median av fyra fasvärden per profil. Tider i ms. Vid blandad last visas kundlistans 50 läsare, med 200 andra samtidiga läsningar. Samtliga fem listor med sex arbetare hade p95 mellan 989 och 1 495 ms.

| Kundlistor | Arbetare | Aktiv tid | Anslutning p95 | Hanterare p95 | I Node p95 | HTTP p95 | Extern styrning p95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 250 | 1 | 97,85 % | 5 406,5 | 60 | 981 | 5 956 | 6 235,5 |
| 250 | 6 | 74,75 % | 632,5 | 141 | 2 796,5 | 2 941 | 3 175 |
| 50 av 250 | 1 | 97,1 % | 2 078,5 | 24,5 | 361 | 2 330,5 | 2 494,5 |
| 50 av 250 | 6 | 76,95 % | 447,5 | 67,5 | 1 097,5 | 1 284,5 | 1 495 |

Vid 250 kundlistor ökade medianen för arbetarnas sammanlagda CPU-tid från 7 718 till 10 184 ms. Sex arbetare kunde ta emot anslutningar tidigare. Mer av väntan låg då efter mottagandet. Nästa steg är att skilja appens arbete från väntan på gateway och databas under samma last. Prova detta med samtidiga bokningar, bolagsbyten och export innan en driftkonfiguration väljs.

## Komprimering

I ett extra prov med sex arbetare kördes fyra omgångar med 250 kundlistor i ordningen ABBA. Innehållskodningen kontrollerades i samtliga svar. A gav gzip i 500 svar med p95 3 246 respektive 2 540 ms. B begärde och fick 500 okomprimerade svar med p95 2 629 respektive 2 586 ms. Det snabbaste och långsammaste provet använde båda gzip. Provet omfattade överföring på samma maskin. Det ger inget stöd för att stänga av komprimering för externa användare. Båda tillfälliga maskinerna stoppades.

## Vad tiden omfattar

I [föregående prov](slutprov-omgang-164.md) syntes långa väntetider före appens HTTP-hanterare. Den nya [mätningen](../../../tests/audit/agency-loop.cjs) skiljer på när Node ger en approcess en anslutning och när den tar emot en HTTP-begäran. Med Node cluster omfattar tiden fram till anslutning även överlämningen från huvudprocessen. Mätningen visar inte när operativsystemet tog emot nätverkspaketen.

- Anslutning avser nya anslutningar från klientens utskick till Node-händelsen connection i arbetaren, minst noll ms. En redan upprättad anslutning ger ingen ny väntan här.
- Hanterare avser tiden från det senare av utskick och anslutning till händelsen request. I Node avser tiden från request till finish. Percentiler redovisas per steg och ska inte summeras.
- Aktiv tid är andelen av arbetarnas samlade tid då händelseloopen var aktiv. CPU är processortid för alla appens arbetare sammanlagt, inklusive övriga trådar. Dessa mått skiljer sig från svarstid. Urvalet börjar vid sista stickprovet före första läsningen och slutar vid första stickprovet efter sista läsningen. Avsett intervall var 100 ms. Det längsta faktiska intervallet finns i underlaget.

## Upplägg

Två tillfälliga Vercel Sandbox-maskiner i Frankfurt. Appmaskinen hade åtta virtuella processorer och 16 GB minne. Den körde Next 16.3.2, PostgreSQL 18 med 604 migreringar, Auth 2.177.0, PostgREST 12.2.12 och en lokal gateway. Den andra maskinen med fyra virtuella processorer och 8 GB minne startade läsningar via en kö. Inloggning och fullständiga svar stannade på appmaskinen. Extern styrning inkluderar överföring av uppdrag och mätresultat.

Samma bygge, 250 inloggade konsulter, 100 kundbolag och 100 120 verifikationer. Huvudprocessen växlade mellan en (A) och sex (B) arbetare i ordningen ABBAABBA. En arbetare låg kvar under hela provet. Fem tillkom vid växling till B och kopplades från vid växling till A. Efter bekräftad start gjordes 24 uppvärmningsläsningar inför varje fas. Sedan kördes 250 kundlistor samtidigt, följt av 50 läsare per lista för kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer. Uppvärmning ingår inte i resultaten.

Databasvärden från pg_stat_statements omfattar hela steget med PostgREST-anrop. De upprepas på de fem blandade raderna och räknas bara en gång. [Sammanställningen](../../../tests/audit/extended/agency-loop-summary.mjs) kontrollerar att alla kundlistor har 16 avslutade REST-anrop utan fel. Kontrollera de sparade serierna med `python3 tests/audit/agency-process.py`.

| Prov | HTTP | Extern styrning | Tidssteg |
|---|---|---|---|
| Processer | [App](underlag/process-app-165.tsv) | [Styrning](underlag/process-styrning-165.tsv) | [Arbetare](underlag/process-steg-165.tsv) |
| Komprimering | [App](underlag/kodning-app-165.tsv) | [Styrning](underlag/kodning-styrning-165.tsv) | [Arbetare](underlag/kodning-steg-165.tsv) |

Inga samtidiga skrivningar eller exporter i detta prov. Externa webbläsaranrop med hela svar återstår. Å1 har fortsatt de [externa förutsättningarna från omgång 163](slutprov-omgang-163.md). Inga produktionsändringar, skarpa betalningar eller inlämningar.

## Samlad verifiering

21 tester av lastverktyg, tidsstämplar och beräkningar godkända. Testbygget med 604 migreringar slutfördes. Alla sparade mätserier kontrollerades mot tidssteg och styrmaskin.
