# Inloggad last, företagsbyten och samtidiga SIE-exporter

31 december 2026 · F17 och F70 · bygge 6c3a5bb2 · två tillfälliga Vercel Sandbox-maskiner i Frankfurt

**Alla 6 156 läsningar gav komplett innehåll och samtliga 36 företagsbyten visade rätt företag inom tre sekunder.** När 250 konton arbetade samtidigt och bokföring pågick missade alla 60 delmätningar av listor målet på högst två sekunder vid p95. Båda fynden kvarstår.

## Vad två approcesser ändrade

[Appens mätningar](underlag/byra-app-161.json) följer hela HTTP-svaret inne på testvärden. Tabellen visar intervallet för p95 över tre upprepningar per konfiguration i millisekunder. För blandade listor avser intervallet även de olika listtyperna.

| Profil | En process | Två processer |
|---|---:|---:|
| 250 läsningar av byråns kundlista | 6 596–7 280 | 5 037–6 028 |
| 250 läsningar jämnt fördelade på fem listor | 1 745–2 116 | 1 701–1 962 |
| 242 läsningar samtidigt med åtta andra uppgifter | 2 778–3 579 | 2 144–3 126 |

För kundlistan med 250 läsare låg medianerna per serie på 3 678–4 316 respektive 3 074–4 082 ms. Medianen av de tre p95-värdena sjönk från 7 254 till 5 106 ms. Vid 50 konton med en process och samtidiga skrivningar låg listornas p95 på 588–1 356 ms. Äldre mätningar i [F17](fortsatt.md#f17--svarstider-vid-inloggad-last-och-export) och [F70](bokningar.md#f70--p1--blandat-byråarbete-ger-långa-väntetider) gjordes på andra maskiner.

Samma databas och appbygge användes genomgående. Vi startade om Next inför den högre lasten och sedan med två processer via Node cluster. Den andra konfigurationen kördes sist. Varmare databas, startordning och ändrat antal Z-verifikationer kan påverka skillnaden. Databasens arbete mäts över hela laststeget. Samma räknare upprepas för de fem listorna och ska räknas en gång. Ingen driftändring rekommenderas utifrån enbart dessa mätningar.

## Bolagsval och export

| Grupp | Konton | Processer | Median byte | P95 byte | Median för ny export | P95 för ny export |
|---|---:|---:|---:|---:|---:|---:|
| A–C | 50 | 1 | 1 083 | 1 333 | 1 270,5 | 1 381 |
| D–F | 250 | 1 | 678,5 | 886 | 1 868,5 | 2 059 |
| S–U | 250 | 2 | 1 109,5 | 1 424 | 1 319 | 1 730 |

Varje grupp omfattade tolv byten och sex nya exporter efter avbrott. Vid så små urval är p95 med avrundning uppåt det största värdet. Alla 90 sparanden med fem särskilda konsulter kontrollerades mot SQL. Efter provet stod de 250 konsulterna och ägaren på Testbolag A.

[Destinationen i D–F](underlag/byra-destination-161.json) tog 107–541 ms i Node. Under 70–307 ms pågick minst ett anrop via gatewayen. Sex HTTP 206 gällde sidindelade verifikationer. Övriga svar var 200. Tiderna omfattar överlappande arbete och kan inte direkt subtraheras för att mäta enbart rendering. Den första gruppen saknar gatewaytider eftersom mätningen använde en annan lokal port. Före D–F ändrades mätporten från 58488 till labbets 58431. Knapptiderna finns för alla grupper.

Vid varje bokning stoppade appen pågående export med HTTP 409 och SIE_EXPORT_CHANGED. Ingen fil laddades ned då. Ett manuellt omförsök gav en fil som stämde byte för byte med webbläsarens Blob och rad för rad med SQL. Ett tomt svar från webbläsarens felsökningsgränssnitt förekom när ingen extra kopia togs. Det påverkar inte kontrollen av den sparade filen. Sista filen innehöll 139 verifikationer och 399 rader. [Efterkontrollen](../../../tests/audit/extended/agency-journal-read.mjs) hittade 139 verifikationer på tre sidor. Z1–Z18 balanserade med 22,14 kr i debet och lika mycket i kredit.

## Frågor som kostar tid

PostgreSQL registrerade 2 472 anrop av agency_active_directory_v med i genomsnitt 20,64 ms och 2 526 anrop av company_feature_access_catalog med 15,76 ms. De skrev inga temporära block. För 36 anrop vardera skrev sie_comparative_result 30 564 och compute_prior_opening_balances_snapshot 26 604 temporära block om 8 KiB. Detta avser hela provet. Parallella exekveringstider får inte summeras till användarens väntetid.

I ett separat [skrivskyddat SQL-prov](../../../tests/audit/extended/agency-export-memory.mjs) jämfördes 4 och 16 MB work_mem i växlande ordning inom en transaktion. [Samtliga 16 mätningar](underlag/byra-minne-161.tsv) gav samma belopp för respektive fråga. För ingående balanser sjönk temporära skrivningar från 739 till noll block per fråga och medianen från 773 till 758 ms. Föregående års resultat gick från 849 till 846 block och från 906 till 898 ms. Inställningen gällde bara provtransaktionen. Nästa steg är att mäta antalet lästa block och upprepade uppslag i de underliggande frågorna.

## Mätvillkor och kontroll

- Starta [labbet](../../../tests/audit/lab.sh) med syntetiska konton, PostgreSQL 18, pg_stat_statements, PostgREST 12.2.12 och GoTrue 2.177.0. Använd projektets 601 migreringar, [grunddata](../../../tests/audit/seed.mjs) och [volymdata](../../../tests/audit/volume.mjs). Lägg till 100 kundbolag totalt, 250 konsulter, 20 kundfakturor, 20 leverantörsfakturor och en bokförd A-verifikation på 125 kronor. Föregående period har 100 000 verifikationer, aktuell period 121 före provet. Sätt nordklart.agency_write till mixed_journal i testkopian.
- Båda maskinerna hade fyra virtuella processorer och 8 GB RAM. Den automatiska granskningen stoppade en begäran som även skulle läsa ut syntetiska inloggningsuppgifter. Vi behöll inloggning, Chromium, HTTP-anrop och validering på appmaskinen. Den andra maskinen startade förutbestämda läsningar via en tillfällig kö med ett engångs-ID per uppgift och tog bara emot utfall, typ och tid. Den kunde inte ange egna frågor eller välja konton. [Styrmaskinens mått](underlag/byra-client-161.json) inkluderar även transport av uppgift och utfall. Varje grupp anger listnamn, antal, godkända, p50, p95 och maximum. Detta är ingen mätning av full sidöverföring till en extern webbläsare.
- I en temporär kopia av [lastprovet](../../../tests/audit/extended/agency-bursts.mjs) ersattes lokal start av parallella läsningar med samma uppgifter startade av styrmaskinen. P och Q omfattar en respektive två upprepningar med en process. R omfattar tre med två processer. Varje upprepning har en ren kundlista och fem jämnt fördelade listor. A–F och S–U kördes med företagsbyten, SIE, skrivningar, bokföring och webbläsare. 42 eller 242 läsare delade laststeget med fem sparanden, två webbläsarbyten och ägarens export under bokföring. Den externa startsignalen kan göra att läsningarna når appen efter att bytena har börjat. Resultaten visar inte att fler användare i sig gör byten snabbare.
- Kör `python3 tests/audit/agency-separated.py` för att stämma av båda maskinernas sparade resultat. Båda maskinerna är stoppade. Ingen produktionsändring, skarp betalning eller inlämning.

## Samlad verifiering

13 prov av testverktygen, typkontroll och projektkontroller godkända. Next-bygge och 601 migreringar i test. Båda maskinernas resultat, 16 SQL-mätningar och 139 verifikationer avstämda. Testmaskinerna stoppade.
