# Lokala granskningstester

[Rapport och fryst underlag](../../docs/audits/system/README.md) för `1b1bee5`. Testerna lever i ett separat npm-paket och använder egna portar. Inga produktberoenden behöver ändras. Verktygen skapar testdata och är endast avsedda för ett nytt lokalt labb med syntetiska identiteter. Resultaten i `results/` ignoreras av Git. Kopiera endast granskade, avidentifierade rapportfiler till dokumentationen.

## Förutsättningar

Använd en ren arbetskopia av testgrenen, en tom miljö för tjänstevariabler och inga riktiga kunduppgifter. Kontrollera att inga produktionskonfigurationer laddas. Kör som vanlig användare i Linux med Bash, Node, npm, Git, curl och tar. Referensen använde Node 24.19.0, npm 11.9, PostgreSQL 17.12 med pgvector, pg_cron och contrib, GoTrue 2.177.0, PostgREST 12.2.12 och k6 1.3.0. Lägg PostgreSQL-verktygen och binärerna `auth`, `postgrest` och `k6` i PATH. GoTrue kräver sina matchande SQL-migrationer. Poppler används av PDF-testet.

Kör följande i projektroten i den isolerade kopian.

```bash
npm ci
npm ci --prefix tests/audit
npm test --prefix tests/audit
npm run inventory --prefix tests/audit
(cd tests/audit && npx playwright install chromium firefox webkit)
```

Installera även webbläsarnas systembibliotek vid behov. `CHROMIUM` kan peka på en installerad binär. Playwright använder 1440 × 900, 820 × 1180 och 390 × 844 i svensk lokal tid. Externa webbläsaranrop blockeras. Servern kan försöka hämta publika data och byggresurser. Använd styrda testsvar för att verifiera externa beroenden.

## Databas- och kodprov

Kör följande från roten i en isolerad kopia. Kontrollera eventuella fel före nästa steg. PostgreSQL-provet skapar två nya instanser på 58432 och 28741, provar tom installation respektive uppgradering, jämför scheman och kör pg-real. Instanserna stängs efter respektive körning. De beständiga filerna ligger i en privat temporär katalog. Vissa baslinjeprov ger avsiktligt synlig felstatus för kvarvarande produkt- eller testfel.

```bash
npm run setup:extensions
npm run typecheck
npm run lint
npm run check:lint
npm run check:guards
npm run check:feature-policy
npm run skills:check
npm run check:skill-provenance
npm run faq:check
npm test -- --maxWorkers=3 --reporter=default --reporter=json --outputFile.json=tests/audit/results/unit.json
npm test -- --maxWorkers=1 --testTimeout=30000 --reporter=default --reporter=json --outputFile.json=tests/audit/results/unit-retest.json \
  lib/bokslut/arsredovisning/__tests__/arsredovisning-k3-pdf.test.ts \
  app/api/import/bank-file/execute/__tests__/route.test.ts \
  'app/api/bookkeeping/fiscal-periods/[id]/dividend/__tests__/route.test.ts'
bash tests/audit/verify-db.sh
```

Justera urvalet för omtest vid andra fel på ny version. Både enhetssviten och pg-real kan ta flera minuter. För ett separat kärnprov ska en andra temporär kopia ha `{"extensions":[]}` i `extensions.config.json`. Bygg med `npm run build` utan VERCEL, starta på port 3421, kontrollera /, /priser, /register, /login, /api/health, /api/v1/openapi.json och /app utan inloggning och stäng sedan processen.

## Webbmiljö och nya prov

1. Sätt `AUTH_MIGRATIONS` till absolut katalog för GoTrues migrationer. Kör `bash tests/audit/lab.sh --check-database` för enbart databas, Auth, REST, gateway och schemajämförelse. Kör därefter `bash tests/audit/lab.sh` för en ny full miljö. Den använder `git archive HEAD`, aktiverar den driftsatta varianten med VERCEL=1 och bygger i en privat katalog. Testa bara en version som finns i HEAD. Portar 3420, 58431, 58433–58435 måste vara lediga. Inga utskickstjänster eller skarpa betalningar konfigureras.
2. Följ den utskrivna source-instruktionen i en separat ren terminal. Den läser en temporär fil med slumpade labbuppgifter. Visa eller dela aldrig filen. Kör sedan `bash tests/audit/run-web.sh` från roten i testgrenen. Återläsning använder 28742. Körningen fortsätter efter enskilda avvikelser och signalerar fel vid slutet. Om dataladdning misslyckas avbryts den direkt.
3. Kör `npm run report --prefix tests/audit` när alla delresultat finns. Kontrollera HTML-tabellerna med `node tests/audit/check-report.mjs`. Den frysta rapporten kan också testas fristående med `node tests/audit/check-report.mjs docs/audits/system/underlag`. Avsluta labbet med Ctrl+C. Ta hand om temporära databaser, loggar, dump och vars-fil som privat testmaterial.

## Hur resultaten ska tolkas

- `inventory.mjs` använder spårade filer och TypeScript-trädet för inventeringen. Komponenter kan återanvändas eller vara inaktiva. `contracts.mjs` jämför enkla direkta fält mot lokal katalog och v1-rutter mot OpenAPI. Den kan missa dynamiska frågor, indirekta skrivobjekt, alias och joins.
- `seed.mjs` och `volume.mjs` skapar grunddata. `journeys.mjs` använder inloggning, HTTP och oberoende SQL. Kör utan argument först, sedan `reports`, `correction` och sist `purchase`. Beloppsfacit beror på denna ordning. Spåren för rättelse och inköp är engångsprov. Radera inga produktposter för att göra om dem.
- `restore.sh` jämför den första ögonblicksbilden innan byrådata, rättelse och inköp. Skillnad i schemadefinition ger felstatus för manuell bedömning även när beloppen matchar.
- `browser.mjs` kontrollerar visning, JS-fel, överbredd, delanrop och ett urval axe-regler. `search.mjs` interagerar med riktiga kontroller. Ett steg med HTTP 400 i ett delanrop kan fortfarande ha visningsstatus PASS. Studera därför fältet för fel i anrop. Omdirigeringar får BLOCKED när den begärda sidan inte kan bedömas. `FILTER` kan begränsa omprov, som då sparas separat.
- `run-load.sh` riktar endast k6 mot lokala publika GET. `agency.mjs` läser byråvyn i PostgreSQL med samma typ av användarkontext som pg-real. Den andra körningen efter k6 används i rapporten.
- Rapportens tabeller bygger på råresultat från den dokumenterade körningen. De beskrivande Markdown-filerna uppdateras efter manuell bedömning. Den ursprungliga körningen gjordes i separata steg, inklusive riktade omprov, innan skalprogrammen sammanställdes. En ny körning kan därför ha andra antal och svarstider.

## Rapport som fungerar offline

Kör `node tests/audit/portable.mjs` med Pandoc installerat för att paketera den granskade ögonblicksbilden i `tests/audit/results/Nordklart-granskning.html`. Filen innehåller skärmbilder, sökbara tabeller och länkar för att spara underlaget. Sammanfattningen och beloppen hör till denna granskning. Vid en ny granskning ska dokumentation och rubriksiffror stämmas av mot det nya underlaget innan en ny rapport byggs.

## Fördjupning efter grundprovet

Kör `bash tests/audit/extended/run.sh` en gång efter steg 2 ovan, innan rapporten skapas och medan labbet är igång. Den här omgången kräver även Python 3, pdftotext och två lediga loopbackportar 58436 och 58437. GoTrue använder den lokala SMTP-mottagaren och projektets bekräftelsemall. Endast testadressen accepteras. Webbläsaren följer bara lokala anrop. Lagringssimuleringen håller små SIE- och bankfiler i minnet. Den saknar ett beständigt arkiv för dokument och fakturor.

- Börja med `consultants.mjs` i ett i övrigt ledigt labb. Det använder 250 separata konton med en samtidig SSR-läsning per konto på högsta nivån. Överlappskörningen i rapporten är en separat historisk mätning. Om den mäts om ska den sparas separat som `results/extended/consultants-overlap.json` före den isolerade körningen.
- `exports.mjs` samlar svar från utvalda GET-metoder på loopback. `formats.py` jämför de lokala rapporterna innan nya bokningar ändrar beloppen. Följ ordningen i skalprogrammet. `sales.mjs` lägger in egna syntetiska utkast för att prova stegen efter felet i utkastvägen. `sole.mjs` och `control.mjs` kontrollerar företagsform och ingående saldon. `closing.mjs` provar upprepat sparande.
- `restore.sh --extended` körs sist och skriver sökvägen till den återlästa kopian. Både en avvikande kontroll och kvarstående skillnad i schematext ger felstatus. Jämför utdragen innan du bedömer utfallet. Stoppa ursprungslabbet med Ctrl+C. I samma terminal som läste in labbvariablerna behövs även `AUTH_MIGRATIONS` och samma binärer som tidigare. Kör `bash tests/audit/extended/recover.sh /tmp/nordklart.XXXXXXXX/source /tmp/nk-restore.XXXXXXXX/pg` med de två verkliga lokala katalogerna. Det startar den byggda appen mot kopian, provar fem funktioner och stänger den efteråt.
- Kör sedan `npm run report --prefix tests/audit` och `node tests/audit/check-report.mjs`. Rapportverktyget slår ihop metoder med registrerat svar från båda omgångarna, skiljer HTTP-utfall från villkorsprov och behåller den ursprungliga sidtabellen. Om ingen återläst app har körts saknas dess fem rader. Granska alltid tabellerna innan de kopieras till dokumentationen.
- Den dokumenterade körningen omfattar även separata omprov och extra testdata. I den återanvändbara körningen har felaktig leverantörsmetod, förväntan på fysisk artikelradering och förväntan vid saknad AGI-telefon korrigerats. Historiska försök ligger kvar i den frysta tabellen. Nya tider, antal och utfall kan därför skilja sig.

## Gränssnitt, arbetsflöden och kontroll mot SQL

Kör den här omgången mot **det isolerade originallabbet efter fördjupningen**, före avstängning. Det ska innehålla bland annat aprilkörningen, testfakturorna och 250 konsultkonton. Verktygen kräver Chromium, Python 3, psql och samma lokala miljö som fördjupningen. Ange sökväg via CHROMIUM om Playwright saknar egen webbläsare. En ny körning kan startas från projektroten med `bash tests/audit/ui/run.sh`. Starta i ett nytt labb med grundprov och fördjupning genomförda. För separata steg, kör från tests/audit enligt nedan. Låt alla prov skriva klart även när en avvikelse ger felstatus.

1. Kör `node ui/source.mjs`, `node ui/balance.mjs` och `node ui/compare.mjs`. De ger underlag för textnycklar, tangentbord, bankhistorik och sex kontroller av Excel och bankstatus mot SQL.
2. Kör i tur och ordning `node ui/navigation.mjs`, `node ui/register.mjs`, `node ui/ekonomi.mjs`, `node ui/journeys.mjs`, `node ui/agency.mjs`, `node ui/invoice.mjs`, `node ui/assistant.mjs` och `node ui/choices.mjs`. Det sista provet använder 26 december 2026 som fast rapportdatum i webbläsaren. Registerprovet skapar och arkiverar egna poster och använder en separat kund för prov efter F01. Löneprovet skapar ett eget utkast i en ledig månad, räknar om, går till granskning, återgår och tar bort utkastet. Konsultprovet växlar aktivt kundbolag för ett eget testkonto. Använd en ny databas vid ny full körning.
3. Kör `node ui/controls.mjs 1440` och `node ui/controls.mjs 390` för inventeringen. Följ upp med `UI_RECHECK=1 node ui/controls.mjs 1440` och motsvarande för 390. Sedan `node ui/mobile.mjs`. För en avbruten inventering i samma labb kan UI_RESUME=1 fortsätta vid första saknade vy. VIEWS begränsar till ett reguljärt uttryck och skriver separat provfil. Pågående omprov och grundomgångar från olika labb får inte blandas. Efter misslyckad navigering kan exempelvis `NAV_ONLY=SET,SETM NAV_RESUME=1 node ui/navigation.mjs` köra om blockerade inställningsval i samma prov.
4. Kör `npm test`, `node report.mjs --ui` och `node check-report.mjs`. Råmaterialet finns i results/ui, de sammanställda tabellerna i results/report. Kopiera enbart manuellt granskade tabeller, sammanfattning, HTML och godkända skärmbilder till dokumentationen. Kör därefter `node portable.mjs` för den granskade ögonblicksbilden. Den byggs från dokumentationen, inte från råfilerna.

Under den redovisade granskningen överlappade flera prov. Tiderna är därför inte isolerade prestandamått. Vid omprov stabiliserades flik- och menyvalen med längre väntan och koppling till nyritade paneler. Inställningsdialogen öppnades från lönevyn. Ett övergående löneutkast gav två 404 under den första mobila mätningen. Omprovet kördes mot den fasta aprilkörningen som nu anges i skriptet. De ursprungliga korta tidsgränserna kan ge andra antal omprov än en ny körning. De separata riktade proven och strukturproven kan avse samma reglage. Summera dem inte som unika knappar.

## Fjärde omgången med lön, flöden och API

Använd samma isolerade labb som efter UI-omgången och kör från tests/audit. Node 24 kan läsa projektets TypeScript-funktioner för belopp. Kontrollerna behöver även psql, pdftotext, Python 3 med jsonschema (provat med 4.26), Chromium och den lokala miljön från fördjupningen. Skripten kräver loopback, den särskilda testporten och testbolaget. Ingen nätansluten databas. Stoppa andra skrivande prov när du jämför med SQL. Räkna med flera minuter per körning av UI och stora exporter.

1. Kör `node continuation/payroll.mjs` följt av `node continuation/screen.mjs`. Dessa skapar var sin syntetisk anställning. Den senare loggar in med Chromium och klickar i septemberkalendern. Båda behöver september 2026 ledig. Skripten tar bort löneutkast och avaktiverar testanställda. Personuppgifter genereras från projektets lokala testvärden. Återanvänd aldrig dessa utanför labbet.
2. Kör `node continuation/transactions.mjs` och `node continuation/planning.mjs`. Det första skapar även lokala testfakturor och bilagornas metadata för följande kontroller. Tidigare testdata och antal leverantörer kan därför skilja mellan körningar. Det andra tar bort egna kalenderposter och har prov av lokala kalenderfiler. Spara inga råa svar eller delningslänkar i rapporten.
3. Kör i tur och ordning `node continuation/registry.mjs`, `node continuation/preview.mjs`, `node continuation/read.mjs`, `node continuation/details.mjs` och `node continuation/help.mjs`. Integrationsproven skapar var sin lokal klient och avslutar den i finally. En avbruten process kan lämna testdata. Kassera då testkopian. Gruppens riktiga registerskrivningar begränsas till testposter. PREVIEW använder enbart förhandsvisning i ekonomirutterna. READ jämför svaren i minnet mot lokalt OpenAPI. DETAILS följer inga externa omdirigeringar. En rapportkörning kräver även den förinlagda utkastfakturan utan momsruta och de namngivna kontrollposterna från tidigare omgångar.
4. Kör `UI_TRIAL=1 node ui/controls.mjs 1440` samt motsvarande med 390. Kör sedan `UI_TRIAL_RECHECK=1 node ui/controls.mjs 1440` och motsvarande med 390. Första omgången simulerar ett möjligt klick eller tryck på reglage med Playwright trial. Omprovet för vyer med hinder centrerar reglaget och väntar upp till 6,5 sekunder mot 2,4 i första omgången. De vanliga menyproven ersätts inte. Kontrollera återupptaget prov med UI_RESUME=1 endast för samma version och testdata.
5. Kör `node continuation/closeout.mjs` när skrivande prov är avslutade. Det återanvänder extended/final.sql och sparar aggregerade kontroller i results/continuation/kontroll.txt. Rapportens frysta kopia heter fort-kontroll.txt.
6. Resultat sparas löpande i results/continuation och results/ui. Exitkod 1 för ett avslutat flödesprov markerar avvikelse eller blockering. Läs alltid sista steget, kontrollera även eventuella undantag och att alla serier är fullständiga. Kör proven var för sig så att ett avvikande resultat inte hoppar över andra prov. Kör sedan `npm test`, `node report.mjs --continuation` och `node check-report.mjs`. Rapporten behåller det äldre underlaget och lägger till sex tabeller med prefixet fort-. Gå igenom avpersonifiering, totalsummor och testförutsättningar före versionshantering. Om den granskade ögonblicksbilden i docs/audits/system uppdaterats kan den exporteras med `node portable.mjs /tmp/Nordklart.html`.

I den dokumenterade körningen överlappade vissa prov. En SIE-begäran gick över 90 sekunder. Den redovisade omkörningen använde 180 sekunders gräns. Verifiera resultatet oberoende av förra provets antal rader. Några prov kräver exakt testperiod, testbelopp och tillägg. 403 för Bankgiro är ett väntat resultat i just det här labbet. Ingen extern betalning, lönesändning eller myndighetsinlämning ingår.

## Femte omgången med bokföring, betalningar och blandad last

Gör en separat kopia av det isolerade labbet efter fjärde omgången med databasen stoppad eller med PostgreSQL:s säkerhetskopiering. Kör på kopian. Använd samma lokala portar och miljö som tidigare. Behåll aggregerade tidigare resultat i results. Testerna kräver Node 24, psql, Chromium, pdftotext och Python 3. Kör från tests/audit. Inloggning och data är syntetiska. Kör aldrig dessa skrivande prov mot anslutna tjänster.

1. Kör med node var och en av filerna i continuation. Börja med ledger.mjs, sales.mjs, supplier.mjs och banking.mjs. De förutsätter testbolaget, aktiva konton, öppna perioder och tillgängliga datum. Ledger kräver lediga provkonton. Försäljningsprovet använder även förberedda utkast. Riktiga verifikationer i labbet behålls.
2. Kör imports.mjs och importui.mjs. Det första läser och utför registerimport och testar en ny mappning. Det andra går till sista steget för ingående balans utan att bokföra och använder en separat leverantör. Därefter körs transfers.mjs i Lab D med fem syntetiska fakturahuvuden. Temporära bankinställningar kommer från testexempel och återställs. Hämtade filer skickas aldrig till bank. Filhistoriken är beständig i kopian.
3. Kör assets.mjs med 1460 och 4960 ännu ej aktiverade och utan tidigare avskrivningsförslag på provåret 2024. Kör corrections.mjs under öppna år. Kör därefter stock.mjs en gång. Det aktiverar nämnda konton och testar beloppsändringar i ett tomt lager. Kör stockretry.mjs bara efter fyra bokningar i stock.mjs. Det gör två separata par samtidiga anrop och återgår till samma saldo. Originalprovet överlappade en stor SIE-läsning. Omprovet startade utan annan aktiv provserie. Följ upp med stocktrace.mjs efter sex till åtta bokförda lagerjusteringar när lagervärdet åter är 950. Det provar två likadana anrop och en senare rättelse. Ett svar kan komma långt efter att klienten slutat vänta. Kontrollera slutläget i SQL.
4. Kör archive.mjs efter transfers.mjs. Det lägger till syntetiska rader i Lab D och kontrollerar nedladdade ZIP-filer i minnet samt uppskattad storlek i det stora bolaget. Inga bildfiler skapas i lagring. Skriptet ger två resultatfiler, archive och estimates.
5. Kör mixed.mjs ensamt efter att alla skrivningar avslutats. Det använder de 250 separata kontona från consultants.mjs med labconsultant249 i gruppen för byrålistan. SQL-facit hämtas före varje steg. Kör sedan crosscheck.mjs, psql -XAtq -f continuation/trace.sql för flode-kontroll.txt och psql -XAtq -f extended/final.sql. Den senare gäller alla testbolag. Antal och belopp varierar med förberedelser, omkörningar och testdata. Granska även prover som inte kom till sista steget.
6. Kör npm test, node report.mjs --flows och node check-report.mjs. Exitkod 1 i ett slutfört flöde kan bero på en avvikelse eller blockering. Kontrollera varje avbrott och varje JSON-fils sista steg innan resultaten används. Publicera bara granskade tabeller, index och sammanfattning. Kör sedan node portable.mjs för den fristående rapporten från den granskade kopian i docs/audits/system. Historiska omgångar och blandad last redovisas separat. Metodtabellen summerar bara riktade svar med entydig metod och väg.

Vid den dokumenterade körningen ingick även förberedande försök och omprov i samma databas. Resultattabellen visar den valda slutkörningen per serie. Kontrollera förändring mot aktuellt startsaldo vid en ny körning. Återställ från en ny labbkopia inför en fullständig upprepning.

## Sjätte omgången med registrering, bokföring och bokslut

Utgå från ytterligare en egen databas- och tjänstekopia av det syntetiska labbet efter fjärde omgången. Behåll mätfilerna från alla föregående omgångar i results för rapportbyggaren. Kör från tests/audit. Inga anslutna externa tjänster, meddelandeköer eller verkliga uppgifter får användas för de här proven. Kontrollera att anropen stannar på loopback. Behåll den lokala appens ordinarie journalmotor och databasregler.

1. Starta den lokala gatewayen med `AUDIT_DOCUMENTS=1` och `AUDIT_SIE_ARCHIVE=1`. Den begränsade filsimuleringen i continuation/localfiles.mjs gäller endast i minnet. Den tillhandahåller inga riktiga signaturer eller garantier om beständighet. Kör `node continuation/documents.mjs` innan gatewayen stängs. Efter en omstart saknas filerna. Återgå då till en färsk labbkopia före omprovet.
2. Kör prices.mjs, onboarding.mjs och pending.mjs med node i continuation. Pristestet fångar upp registreringsbegäran innan den når servern. Övriga två använder egna nya syntetiska konton. Förslag förbereds direkt i provdatabasen. Testerna gäller användarens åtgärder efter att förslagen skapats.
3. Kör journalapi.mjs, bankfile.mjs, matchapi.mjs och wageapi.mjs var för sig. Dessa skapar tillfälliga integrationer i testbolaget och avslutar dem vid normalt slutförande. Fakturaposter förbereds i SQL, bokningar utförs via appen. Löneprovet behöver två lediga månader i maj–december 2026. Betalning är en lokal statusändring. XML genereras utan inlämning.
4. Kör periods.mjs, annual.mjs, closing.mjs och siecycle.mjs. Annual använder Lab D med öppna 2024 och 2025 medan övriga skapar egna bolag. Prov som undersöker årsskiften kräver de angivna årtalen. Den simulerade tidigare inlämningen är endast ett databasläge. Behåll testverifikationer, original och rättelser för avstämning. Kör också redirects.mjs som stannar före extern omdirigering.
5. När alla skrivningar avslutats, kör `psql -XAtq -f continuation/yeartrace.sql` och `psql -XAtq -f extended/final.sql` mot den lokala kopian. Jämför de båda första summeringarna. Kontrollera avvikande perioddatum, låsta utkast, AGI och tillfälliga integrationer. Totalsummor beror på förberedande försök, valda syntetiska belopp och omprov. Stäng labbet när underlaget är verifierat.
6. Kör `npm test`, `node report.mjs --year` och `node check-report.mjs`. Läs exitkod 1 i en avslutad provserie tillsammans med dess JSON. Kontrollera att äldre TSV-filer är oförändrade. Rapportens varning för PATCH av leverantör avser ett historiskt prov med fel metod. Den korrekta metoden PUT har provats separat. Granska de nya tabellerna innan de förs till docs/audits/system/underlag. Den frysta dokumentationen kan paketeras lokalt med `node portable.mjs` och Pandoc. Fyndregistret kräver ett komplett underlag med F01–98. Kör `node check-portable.mjs` för att kontrollera den sammanhållna rapporten på dator- och mobilbredd.

## Sjunde omgången med kundarbete, perioder och betalningar

Resultaten visas i [kundarbete och perioder](../../docs/audits/system/kundarbete.md). Kör i tests/audit. Utgå från ännu en isolerad kopia av det stoppade labbet efter omgång fyra, med dess bankrader, konsulter och 100 kundbolag. För rapportbygget behövs även lokala resultatfiler från omgång fem och sex. Använd separata databaskopior till de olika omgångarna. Starta samma appversion och lokala gateway som i sjätte omgången med lokal filsimulering, lokala tjänster och enbart syntetiska identiteter. Chromium använder pekstöd vid 390 px. För filkontroller krävs Python med openpyxl, reportlab och pdftotext i PATH. Använd inga aktiva leverantörskopplingar. Frågor om skattetabellens tillgänglighet provas enbart som status. Testfall och förväntade datum utgår från december 2026.

1. Kör `node continuation/clientrows.mjs 390` och `node continuation/clientrows.mjs 1440` i varsin process med konsulterna 248 respektive 247. Kör `node continuation/rowactions.mjs` och `node continuation/customerlife.mjs`. Den förra gör inga slutliga bokföringsklick. Den senare arbetar med egna provrader i testbolag A. Autocentrering efter den manuella svepkontrollen är en separat del av provet.
2. Kör teamui.mjs och accrualcycle.mjs med node i continuation. Dessa bygger egna provbolag för medlemskap, lokala inbjudningar och scheman. Kör därefter `node continuation/yearapi.mjs` och efter att den avslutats `node continuation/yearapi.mjs --open`. Kör dessa två i turordning eftersom de tilldelar nästa lediga testkonto ur samma serie. De jämför två sätt att köra bokslut, förkontroll och SIE. En exitkod 1 med fullständig resultatfil kan avse en avvikelse eller blockering. Granska sista steget och kontrollera att tillfälliga klienter har avslutats.
3. Kör assistprefs.mjs, readback.mjs, batchbook.mjs, taxlocal.mjs och addon.mjs med node i continuation. readfile.py läser de syntetiska filerna via standardindata i readback utan att lagra kunddata. batchbook bygger fall med äldre felbokningar i ett nytt bolag. taxlocal hämtar lokalt genererade betalningsfiler. addon simulerar en leverantörs svar i webbläsaren. Följ skillnaden mellan simulerad källa, SQL-förberedda rader och verkliga lokala API-svar i provnamnen.
4. Kör `psql -XAtq -f continuation/roundcheck.sql` och `psql -XAtq -f extended/final.sql` i labbet. Jämför summeringarna. Den första kontrollen inkluderar hela kopian och grupperar även omprov av särskilda fall efter provseriens företagsnummer. Antalet rader påverkas av antal försök. Avsluta labbet när kontrollen är klar.
5. Kör `npm test`, `node report.mjs --extra` och `node check-report.mjs`. Granska att tidigare tabeller är oförändrade, att de 13 grupperna är kompletta och att rapporten endast har sammanfattande mätvärden, mallade vägar och provnamn. De nya tabellerna heter extra-prov, extra-metoder, extra-tider, extra-knappar och extra-kvar. Den sista listar föreslagna kontroller för metoder som ännu inte jämförts. Den är inte ett provresultat.
6. Den frysta rapporten kan byggas oberoende av labbet med Pandoc och `node portable.mjs`. Prova med `node check-portable.mjs`. Ange sökväg till HTML-filen som första argument för egen målfil. `node check-report.mjs ../../docs/audits/system/underlag` provar de inbäddade tabellerna även utan omkörning av scenarier.
