# Hälsokontroll med separat lastgenerator

31 december 2026 · F09 · bygge 749488f6 · två tillfälliga Vercel Sandbox-maskiner i Frankfurt

**F09 klarade målet för offentlig trafik.** Alla 18 delserier klarade p95 under 500 ms för hälsokontrollen, även när anslutningstiden räknades in. De 1 990 svaren hade HTTP 200 och godkänt innehåll enligt [k6-provet](../../../tests/audit/load.js). Av dessa var 760 hälsosvar. Detta säger inget om kapaciteten för inloggade kunder, export eller bokföring.

## Resultat med två syntetiska företag

Tiderna är p95 i millisekunder. Tre värden på samma rad avser tre delserier i körordning.

| Profil | Användare | HTTP hälsa | Hela anropet | Före Node, uppskattning | I Node |
|---|---:|---:|---:|---:|---:|
| Hälsa | 1 | 35,28 | 44,20 | 29 | 10,82 |
| Blandad | 1 | 18,30 | 18,60 | 10 | 6,35 |
| Blandad | 10 | 52,43 | 63,55 | 57 | 5,02 |
| Hälsa | 50 | 50,43 / 40,55 / 34,57 | 87,55 / 78,20 / 71,55 | 83 / 76 / 69 | 3,82 / 3,27 / 2,21 |
| Blandad | 50 | 297,00 / 355,37 / 339,03 | 340,30 / 388,40 / 354,30 | 339 / 403 / 353 | 2,09 / 2,81 / 2,02 |

[Resultat med företag](underlag/health-summary-actual-160.tsv) visar 16 anrop från lokal gateway till PostgREST för periodkontrollen på 1,36–6,72 ms med HTTP 200. De omfattar transport och databas. Hälsokontrollen delar pågående fråga och använder cache i fem sekunder. [Föregående serie utan företag](underlag/health-summary-first-160.tsv) gav som högst 459 ms för hela anropets p95. Skillnaden kan inte tillskrivas datamängden.

Före Node beräknas från k6:s starttid och appens mottagningstid på olika maskiner. Transport, proxy och kö ingår. Klockorna har inte kalibrerats mot varandra. Därför kan en uppskattning vara större än klientens tid. Percentilerna får inte adderas. Bedömningen bygger på klientens egna tider.

## Testmiljö och upprepning

1. Använd två tillfälliga maskiner utan produktionsinställningar. Appen hade fyra virtuella processorer och 8 GB RAM. Lastgeneratorn hade två virtuella processorer och 4 GB RAM. Båda kördes i fra1. Ingen skarp tjänst tog emot last.
2. På appmaskinen användes Node 24.24.0, npm ci, lokalt genererade värden från [local-env.cjs](../../../tests/audit/local-env.cjs), npm run build och Next 16.3.2 i fristående läge med [tidsmätning](../../../tests/audit/local-http-timing.cjs). PostgreSQL 18.7 med pg_cron och pgvector förbereddes med båda bootstrapfilerna i tests/pg. Alla 601 migreringar kontrollerades. PostgREST 12.2.12 och [gatewayen](../../../tests/audit/gateway.mjs) kördes på samma maskin som appen. Endast GET för startsida, priser, inloggningssida och hälsokontroll vidarebefordrades till appen. Inga inloggningsuppgifter skickades.
3. Värm de fyra sidorna. Kör k6 1.3.0 från andra maskinen i ordningen och med pauserna i [körschemat](../../../tests/audit/run-health-series.sh). I en tillfällig kopia ändrades bara målet från loopback till testmaskinens tillfälliga HTTPS-adress. Mät 25 anrop per sida med en användare, 30 med tio och 50 med femtio användare. Varje serie ger 995 svar.
4. Kör först utan företag. Lägg sedan in två syntetiska företag med en räkenskapsperiod var och upprepa serien. Antal företag, perioder, prisplaner och publika prisplaner var 2, 2, 19 och 6 i både test och den skrivskyddade jämförelsen mot Supabase. Endast antal lästes. Produktionsdatabasens version, nätverk, övriga tabeller och övrig trafik återskapades inte. Båda maskinerna stoppades efter provet.
5. Kör `python3 tests/audit/health-separated.py` från projektroten. Kontrollen delar in svaren vid mittpunkten i respektive sexsekunderspaus, kontrollerar alla sidantal och jämför med båda resultattabellerna. [Körning ett](underlag/health-first-160.json) och [två](underlag/health-actual-160.json) har sparade k6-mått med [första](underlag/health-first-160.tsv) och [andra](underlag/health-actual-160.tsv) serverloggen. [Tidsstämplar för databasanrop](underlag/health-db-160.tsv) finns endast för andra serien.

F17 och F70 kräver separata inloggade prov med samtidig bokföring. För Å1 krävs kontrollerad mottagning av Stripe-händelser och fastställd momsbehandling. Det publika provet omfattade inga betalningar eller inlämningar.

## Samlad verifiering

1 990 godkända svar varav 760 hälsosvar. Båda resultattabellerna återskapade med tests/audit/health-separated.py. Kontroll av saknade och dubbla sidor godkänd. Inga produktionsändringar, skarpa betalningar eller inlämningar.
