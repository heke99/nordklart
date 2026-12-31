# Omgång 167 – företagsdata i kundlistan

31 december 2026 · F17 och F70 · app 912b6398 · testinställning 77f33c19

Vid 250 samtidiga kundlistor minskade medianen av p95 från 2 945 till 2 540,5 ms (13,7 %). Samtliga fyra prov med den nya frågan överskred två sekunder (2 403–2 643 ms). F17 är delvis verifierat. Vid blandad last klarade samtliga 40 listmätningar två sekunder på appmaskinen och vid extern styrning.

Alla 4 000 läsningar i omprovet visade rätt innehåll. För 250 kundlistor minskade antalet REST-anrop från 4 000 till 3 250. Den summerade tiden för SQL ökade samtidigt. Mätningen visar kortare svarstid och färre anrop men ger inget stöd för lägre databasbelastning. Mät nästa gång hur mycket tid de återstående 13 anropen tar var för sig samt full överföring till extern webbläsare. Båda testmaskinerna stoppades.

| Variant | Kundlistor av 250 | HTTP p50 | HTTP p95 | Extern styrning p95 | SQL | CPU för appen |
|---|---:|---:|---:|---:|---:|---:|
| A | 250 | 2565,5 | 2945 | 3111,5 | 6761,5 | 9173,5 |
| A | 50 | 1209 | 1282 | 1442,5 | 2420,5 | 3689,5 |
| B | 250 | 2149,5 | 2540,5 | 2783,5 | 7234 | 8546,5 |
| B | 50 | 1082,5 | 1234 | 1382 | 2423,5 | 2984 |

## Hur vi kontrollerade ändringen

På `/agency/clients` läser [layouten](../../../app/(dashboard)/layout.tsx) inställningar, agentprofil och två räknare tillsammans när användaren har läsrätt och aktivt byråmedlemskap. [Databasfunktionen](../../../supabase/migrations/20261231161000_agency_dashboard_summary.sql) körs med anroparens rättigheter. Den räknar bort ignorerade transaktioner. Om svaret inte innehåller exakt en giltig rad för rätt bolag görs de fyra tidigare uppslagen. Samma sak gäller vid kommunikationsfel.

- 16 appfall och tre databasfall föll före rättningen. [Apptesterna](../../../lib/agency/__tests__/directory-layout.test.ts) täcker även saknade uppgifter, felaktiga svar och reservvägen. [Databasproven](../../../tests/pg/agency-dashboard-summary.pg.test.ts) kördes i PostgreSQL 17.
- Vi använde [samma mätmetod som i omgång 165](slutprov-omgang-165.md) med sex Next-processer hela tiden, åtta virtuella processorer, 16 GB minne och lokal gateway. PostgreSQL 18 innehöll migreringarna till och med 605, 100 kundbolag och 100 120 verifikationer. Styrmaskinen hade fyra virtuella processorer och 8 GB minne. Båda kördes i Frankfurt.
- Testbygget läste en tillfällig fil för att växla mellan fyra uppslag (A) och ett (B) i ordningen ABBAABBA. 24 uppvärmningsläsningar per fas ingår inte. De 250 inloggade konsulterna hämtade först varsin kundlista och därefter en av fem listor med 50 läsare per lista. De övriga listorna var kundfakturor, leverantörsfakturor, kontoplan och verifikationer.
- Medianen av fyra faser anges i millisekunder. Extern styrning inkluderar överföring av uppdrag och mätresultat. Hela sidorna kontrollerades på appmaskinen. SQL och CPU är summerad tid för hela steget med 250 läsningar. De blandade raderna delar samma databasvärden. Tiderna överlappar och ska inte adderas.

[App](underlag/bolagsdata-app-167.tsv) · [Styrning](underlag/bolagsdata-styrning-167.tsv) · [Arbetare](underlag/bolagsdata-steg-167.tsv). Kontrollera med `python3 tests/audit/agency-process.py`. [Spårkontrollen](../../../tests/audit/extended/agency-loop-summary.mjs) med `--company-summary` kräver 16 respektive 13 avslutade REST-anrop per kundlista.

Inga samtidiga skrivningar eller exporter i denna jämförelse. Se [föregående prov med skrivningar](slutprov-omgang-166.md). Å1 kräver fortfarande [en isolerad betalningsmiljö](slutprov-omgang-163.md). Vid ny kontroll saknade testkontot skatteregistrering och mottagare för händelser. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Fel vid anslutningsgränsen

I första serien med 175 möjliga PostgreSQL-anslutningar godkändes 3 967 av 4 000 läsningar. I fas fem (index 4, A) misslyckades 33 av 250 kundlistor. PostgreSQL loggade 33 fel av typen `too many clients already`. Auth loggade samma anslutningsproblem. 31 av de 33 misslyckade läsningarna hade spår med HTTP 503 före första REST-anropet. De övriga två saknade motsvarande appspår. Se [appens resultat](underlag/anslutningar-app-167.tsv) och [styrmaskinen](underlag/anslutningar-styrning-167.tsv). Denna serie ingår inte i medianerna.

PostgreSQL startades om med 320 möjliga anslutningar i samma isolerade miljö. En inloggning gav 500 efter omstarten och Auth loggade en avbruten anslutning. Den starten nådde inte mätningen. När tjänsterna åter anslutit kördes hela serien på nytt. För att starta ett nytt sådant labb finns nu `AUDIT_PEAK_LAB=1 bash tests/audit/lab.sh`. Vanliga prov behåller 175. Utfallet räcker inte för att välja gräns i drift. Följ upp anslutningspoolerna för Auth och PostgREST separat.

## Samlad verifiering

101 riktade kodtester, 24 databastester, sju webbläsarprov och 22 prov av mätverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.
