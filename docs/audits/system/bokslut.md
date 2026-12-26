# Registrering, bokföring och bokslut

**Sjätte omgången · 26 december 2026 · 1b1bee5**

**Avvakta med godkännande.** Det gick att bokföra utanför ett räkenskapsår. Exporten dubblerade ingående balans även när alla datum var giltiga. I ett annat prov visade balansräkningen 250 kr i tillgångar mot 150 kr i skulder och eget kapital, trots att kontinuitetskontrollen gav grönt besked. De tre felen kräver var sitt omprov.

[Alla steg](underlag/ar-prov.tsv) · [Metoder efter sex omgångar](underlag/ar-metoder.tsv) · [Sista SQL-kontroll](underlag/ar-kontroll.txt) · [Flödesmatris](matris.md) · [Sök i resultat](underlag/index.html) · [Översikt](README.md)

Välj **Registrering och bokslut** i sökvyn och skriv exempelvis PERIODS-117. Varje prov har ett förväntat och ett uppmätt resultat. Flera avvikelser kan bero på samma fel. P0 innebär att flödet bör stoppas före godkännande. P1 behöver rättas eller hanteras uttryckligen före användning. P2 gäller främst användbarhet, diagnostik och förebyggande kontroller. Förslag om produktbeteende anges som sådana.

## Resultat och avgränsning

**1 102 nya kontroller gav 950 godkända, 149 avvikelser och 3 blockerade steg.** Det ingår 555 HTTP-svar på 143 kombinationer av metod och väg. 33 var serverfel. De tre blockerade stegen gäller kontroll av verifikationsluckor i två flöden och godkännande av omöppning.

| Provserie | Godkända | Avviker | Blockerade | Omfattning |
|---|---:|---:|---:|---|
| PRICES | 73 | 16 | 0 | Priskort, planbyte och begäran i webbläsaren |
| ONBOARDING | 158 | 32 | 0 | Startguide, bolag, moms, tröskelvärden och nyckeltal |
| DOCUMENTS | 62 | 5 | 0 | Koppling, visning, versioner, mobil och integration |
| JOURNALAPI | 94 | 2 | 1 | Utkast, omförsök, fakturakoppling och verifikationsnummer |
| BANKFILE | 45 | 0 | 0 | Bankfil, dubbletter, återföring och gruppbokning |
| MATCHAPI | 44 | 0 | 0 | Bank till kund- och leverantörsreskontra via v1 |
| WAGEAPI | 57 | 4 | 0 | Anställning, lön, bokföring, AGI och rättelse |
| PENDING | 57 | 17 | 0 | Förslag, ändringar, gruppbeslut och sidindelning |
| PERIODS | 127 | 33 | 2 | Årsgränser, IB, bokslut, SIE och kontinuitet |
| ANNUAL | 72 | 19 | 0 | Årsval, jämförelsetal, omklassificering, PDF och iXBRL |
| CLOSING | 59 | 12 | 0 | Skatt, SRU, utdelning, tidigare års rättelser och historik |
| SIECYCLE | 59 | 9 | 0 | Ersättning, ångring och återimport över två år |
| REDIRECTS | 43 | 0 | 0 | Lokala 308-svar och angiven destination för dokumentationslänkar |

**Metodtäckning.** 82 tidigare omätta kombinationer tillkom. Av 636 har 480 ett spårbart svar, 420 minst ett jämfört villkor och 60 enbart svar. För 156 saknas riktat svar. Av de 82 nya är nio lokala dokumentationsvägar med omdirigering enligt `next.config.ts` 71–85. Måladressens innehåll kontrollerades inte. Även avslag och fel räknas som svar. I v1 finns svar för 100 av 124 inklusive specifikationen.

**Databasen.** Slutkontrollen omfattar hela den lokala kopian, även förberedelser och omprov. Av 100 262 bokförda och vända verifikationer med 300 700 rader hade ingen obalans. Både debet och kredit var 12 971 961,28 kr. Tre bokförda poster låg utanför räkenskapsåret i tre olika provbolag. Tre utkast låg i låsta perioder. Två förklaringar avsåg upptagna nummer. Inga tillfälliga labbintegrationer stod aktiva. Två AGI-underlag var markerade som genererade och noll som inskickade. I SQL-filen anger scope per status antalet poster, avvikande bolag och poster utanför året. Antal och belopp gäller testdata.

**Testgränser.** Fyra parallella granskningsspår använde lokala syntetiska bolag. Sjätte omgången utgick från en egen kopia efter fjärde omgången. Därför kan dess saldon inte summeras med den femte omgångens. Förberedda öppna fakturor och väntande förslag användes där respektive tidigare steg inte ingick. Underlag för dokument lagrades tillfälligt i minnet. Ingen extern filförvaring, signering, betalning, AI-tjänst, försändelse eller myndighetskvittens verifierades. Svarstider här avser delat labb och ska inte användas som produktionsmått. Rätt Supabase-projekt saknades i alla fyra anslutna konton vid förnyad kontroll.

## Räkenskapsår och rapporter

### F71 · P0 · Bokföring utanför räkenskapsåret

PERIODS-110–123 och 145–151. Skapa ett sammanhängande 2027, spara ett utkast med datum 10 januari och ändra årets start till 1 februari. Nyregistrering av år med avbrott nekades. Ändring av befintligt år och bokföring av utkastet gav båda 200. SQL hittade en bokförd verifikation utanför det nya intervallet. Periodkontrollen hittade inget år för dagen men angav öppet. SIE placerade en januariverifikation utanför angivet år. Med 900 kr i ingående saldo och 125 kr i rörelse skulle båda sidor visa 1 025 kr. Rapporten visade 1 150 mot 1 050. Även nästa år hade differens i denna kedja. Se F73 för ett separat prov av just årsskiftet.

Jämför `app/api/bookkeeping/fiscal-periods/[id]/route.ts` 52–56 och 113–146, `lib/bookkeeping/engine.ts` 219–240 och 366–387 samt migration 20260808190000 rad 81–109. Rapportens ingående saldo använder datum i `lib/reports/opening-balances.ts` 62–74 medan `trial-balance.ts` 135–146 väljer rörelser via period. Kontrollera obruten följd och befintliga rader när datum ändras. Kontrollera datum mot den aktuella låsta periodraden i samma transaktion som numret tilldelas. Prova samtidig datumändring och bokföring. Kräv noll poster utanför perioden och samma tal i verifikationslista, SQL, balans och SIE.

### F72 · P0 · SIE räknar ingående balans två gånger

PERIODS-137–144. För 2025 gav 750 kr i ingående balans och 150 kr i rörelser 900 kr enligt SQL, huvudbok och balansrapport. Konto 1930 i SIE hade 750 i #IB och 1 650 i #UB. För 2026 fanns enbart den överförda ingående balansen på 900 kr. SIE angav 900 och 1 800. Båda åren hade giltiga datum.

I `lib/reports/sie-export.ts` 73–85, 216–224, 273–289 och 432–446 ingår öppningsverifikationen i rörelserna när ingående saldo redan hämtats. Skilj ingående balans från periodrörelser i export och jämförelseår. Prova eget IB, överfört IB och år utan rörelser. Kontrollera alla konton och läs tillbaka filen i ett nytt bolag. Ett balanserat debet och kredit räcker inte som facit.

### F73 · P0 · Föregående resultat saknas efter låsning utan bokslut

PERIODS-152–162. I separat bolag utan IB bokfördes 125 kr år 2025, varav 100 kr intäkt och 25 kr moms. Lås året utan bokslut, skapa 2026 och upprepa försäljningen. Rapporten 2025 var 125/125. Både råbalans och balansräkning 2026 visade 250/150. Kontinuitetskontrollen angav giltigt med noll differenser. SQL bekräftade två poster, inga utkast och inga felaktiga datum.

Granska `lib/reports/opening-balances.ts` 62–74, migration 20260421180000 rad 75–79, `balance-sheet.ts` 65–87 och `continuity-check.ts` 61–92. Enbart klass 1–2 rullas över medan föregående års resultat ännu inte förts om. Definiera hur preliminärt resultat ska visas. Förhindra ett godkänt besked vid differens. Prova både vinst och förlust före och efter verkligt bokslut. Kräv 250/250 i kontrollfallet och att resultat bara överförs en gång.

### F74 · P1 · Begäran om omöppning skapar inget ärende

PERIODS-057–091. Ett inaktuellt förslag nekades. Efter förnyad avstämning lyckades bokslut, överföring av saldo, kvittens och upprepat försök. Vanlig omöppning och ett lokalt fall med simulerad tidigare inlämning gav båda 500. SQL visade noll ärenden. Godkännande och nytt bokslut kunde inte prövas.

I migration 20260731171000 rad 224, 1113 och 1193 möter en textarray kolumnen `requested_changes` av typen jsonb. PostgreSQL gav 42804. Jämför konverteringen på rad 1216. Rätta med ny migration. Prova öppningsbart respektive spärrat bokslut, korrekt ärendehistorik, beslut och ny stängning.

### F75 · P1 · År låses med utkast och felbesked saknas

PERIODS-018–024, 049–056, 076–077 och 094–108. Låsningen lyckades med utkast kvar. Bokföring av utkastet gav 500 och SQL behöll det som utkast. Nya poster i stängt och låst år gav också 500 utan bokning. När föregående år var öppet fick guiden ett korrekt avslag med 409 men varken förklaring eller knappen **Lås året och skapa** visades. Efter separat låsning fungerade guiden. Saknad manuell bankavstämning gav bara ett generiskt fel vid förhandsvisning.

Jämför `lib/core/bookkeeping/period-service.ts` 37–55, `app/api/bookkeeping/fiscal-periods/[id]/lock/route.ts` 27–30, `fiscal-periods/route.ts` 181–188 och `components/bookkeeping/CreatePeriodDialog.tsx` 133–143. Låt servern returnera blockerande år och orsak, visa kvarvarande utkast och en väg tillbaka. Testa utkast under pågående låsning och saknad avstämning. Behåll spärren mot bokning. PERIODS-015 visar även att ett ogiltigt skottdatum gav 200 och öppet. Validera kalenderdatum innan läsning.

### F76 · P1 · Svensk IB-fil tappar rader och ören

PERIODS-025–035. Två rader på 750,00 kr i semikolonseparerad fil gav en rad, 750 i debet och 0 i kredit. Belopp med mellanslag och decimaler på 1 250,50 kr blev 1 250 på båda sidor. När beloppen citerades stämde rader och ören. En obalanserad IB och ett resultatkonto avvisades. Giltig IB lagrades exakt en gång.

Kontrollera avgränsardetekteringen i `lib/import/shared/workbook-reader.ts` rad 36. Tolka avgränsare och decimaler separat och visa varenda avvisad rad. Prova samma fil med och utan citattecken, positiva och negativa belopp, mellanslag och ören. Jämför enskilda rader även när summorna stämmer.

## Årsredovisning

### F77 · P1 · Godkänd presentationsändring gör rapport och PDF oläsbara

ANNUAL-043–062. I öppet 2025 med 100 kr i ännu ej överfört resultat sparade användaren 17,55 kr i omklassificering på 2611. Servern gav 201 och SQL visade aktiv rad. Årsredovisning och PDF gav därefter 500. Efter omladdning gick det inte att nå **Återkalla**. Separat återkallelse via API återställde båda dokumenten. Huvudboken var oförändrad. I balanserat 2024 gick det att spara och återkalla 20 kr i gränssnittet.

Kontrollera rapportmodellen före lagring eller möjliggör återkallelse även om modellen inte går att bygga. Se `arsredovisning/reclassifications/route.ts` 135–208, `lib/bokslut/arsredovisning/build-data.ts` 335 och `lib/bokslut/formal-report/k2-model.ts` 608–609. Rätta också att vyn på rad 1347 hämtar `source_concept` medan svaret anger `original_presentation`. Prova belopp över, under och på gränsen samt omladdning och PDF efter varje steg.

### F78 · P1 · Fel år kan markeras som verifierat

ANNUAL-068–080. Flerårsraden avsåg 2025 trots 2024 som källperiod. Svar 201 följdes av status manuellt verifierat samtidigt som rapporten fortfarande saknade flerårsdata. Rätt år gav användbar rad, historik och PDF. Validera källperiod, rapportår och varje rad tillsammans innan status sätts. Jämför `arsredovisning/comparatives/route.ts` 23–29 och 106–137 med `lib/bokslut/arsredovisning/comparatives.ts` 44–50.

### F79 · P1 · Årsbyte och komplettering leder inte vidare

ANNUAL-018–023. Utan period i länken försvann årsväljaren när sidan valde senaste året. **Registrera verifierade jämförelsetal**, **Importera fastställd årsredovisning** och **Komplettera flerårsöversikten** visade ett kort meddelande utan formulär eller import. Behåll väljaren och länka varje knapp till motsvarande arbete. Prova två öppna år, direktlänk, bakåtnavigering och omladdning. Se `components/common/FiscalYearSelector.tsx` 118–128 och `app/(dashboard)/bookkeeping/year-end/arsredovisning/page.tsx` 775–818.

### F80 · P1 · Kända hinder ger serverfel

ANNUAL-036–037, 043, 068–069 och 081–084. Ofärdig iXBRL, belopp ett öre för högt, fel år, tom K2-modell, saknade slutdokument och för tidig färdigställning gav 500. Den tomma modellen saknade itererbara noder. Flera andra fel når reservsvaret för oregistrerad felkod. Inga dokument signerades eller skickades. Nio fält, två textversioner och ordinarie PDF kontrollerades.

Se `lib/errors/get-structured-error.ts` 232–239 och 490–498, `lib/bokslut/ixbrl/build-input.ts` 84–88 och `lib/bokslut/formal-report/k2-model.ts` 454–456. Ge klienten skäl och nästa handling för varje förväntat avslag. Verifiera att spärrar består, att ingen slutversion skapas av misstag och att en komplett version kan granskas i en separat testkedja.

## Bolagsskatt, utdelning och lön

### F81 · P0 · Samma skattejustering dubbleras i deklaration och SRU

CLOSING-022–029 och 060–062. Spara en INK2-justering på 125 kr på ett resultat om 10 000 kr. Första läsningen visade 10 125 kr. Spara igen utan ändringar. Båda anropen gav 200 men SQL visade två justeringar på sammanlagt 250 kr. I den lokalt genererade BLANKETTER.SRU stod 250 i fält 7663 och 10 250 i både 7670 och 7104. Inget skickades in.

`app/api/bookkeeping/fiscal-periods/[id]/tax-declaration/route.ts` 119–138 infogar rader som `lib/tax-declaration/adjustments.ts` 56–64 summerar. Ge varje avsedd justering ett stabilt id och återanvänd det vid omsparning. Skilj på omförsök och två avsiktligt lika poster. Kontrollera formulär, SQL, PDF om tillgänglig och alla tre SRU-fälten efter omsparning, ändring och borttagning.

### F82 · P1 · Misslyckad deklarationssparning ändrar ändå belopp

CLOSING-069–071. Två svar på samma fråga i en begäran gav SQLSTATE 21000 och HTTP 500. En justering på 17 kr i ruta 7661 hade redan sparats. Ny läsning av deklarationen innehöll beloppet. Validera frågenycklar före lagring och spara alla delarna i samma transaktion. Se samma rutt på rad 137 och 153–156. Ett avslag ska lämna exakt föregående deklaration. CLOSING-014 visar även 500 vid omsparning av samma bolagsskatt, i linje med tidigare F14.

### F83 · P1 · Avvisat utdelningsbeslut flyttar 7 940 kr

CLOSING-030–041. Ett beslut före fastställd balansräkning gav 409. Ingen utdelning beslutades eller betalades, men 7 940 kr hade redan flyttats från konto 2099 till 2098. `lib/core/bookkeeping/dividend-service.ts` 249–282 gör omföringen som en egen bokföringsåtgärd före slutkontrollen. Omföringen är avsiktligt separat i koden. Risken är den oväntade förändringen efter besked om avslag.

Pröva beslutets villkor före första skrivning. Om omföringen ska kunna göras självständigt behöver användaren få se och bekräfta den separat. Vid avslag ska bokföring och visat resultat stämma överens. Ge begripliga valideringsfel för otillåtna utdelningsförslag i `historical-support/route.ts` 478–493. Två sådana försök gav 500.

**Det som stämde i fortsatt prov.** Beslut efter rätt underlag, delbetalning på 400 kr och slutbetalning på 600 kr bokfördes i testbolaget. För högt belopp och försök efter slutreglering stoppades. Efter tidigare års kostnadsrättelse på 55 kr stämde bank och balansräkning på 11 445 kr. Historiska kund- och leverantörsposter gav ingen extra huvudboksbokning.

### F84 · P0 · Anställning från integrationen blockerar AGI

WAGEAPI-003–008 och 021–056. En provanställning skapad via v1 kunde hämtas och ändras där. Webbens detaljanrop gav 500. Löneberäkning, attest, lokal betalningsmarkering och bokföring gav 21 500 kr brutto, 6 450 kr skatt och 15 050 kr netto. AGI via både v1 och webb gav 500 och ingen markering om genererat underlag. Med en separat webbskapad anställning och samma belopp fungerade detaljanropet och v1 genererade XML för en person. Rättelse av första lönen vände hela bokningen. Ny beräkning gav oförändrade belopp.

Personuppgiftsfältet hanteras olika av `app/api/v1/companies/[companyId]/employees/route.ts` 391–401 och `app/api/salary/employees/route.ts` 66–77. Detaljvyn och `lib/salary/agi/generate-declaration.ts` 177 och 333 förutsätter webbens format. Samla skapande och ändring i samma tjänst, kontrollera läsbarhet före löneattest och utred hur tidigare poster kan rättas. Kör samma anställningsfall från båda ingångarna och jämför XML samt historik utan att skriva ut personuppgifter. Inget lönebesked, bankuppdrag eller myndighetsanrop ingick.

## Registrering och inställningar

### F85 · P1 · Fel prisplan följer med vid byte av målgrupp

PRICES-024–027, 044–047, 064–067 och 084–087. Sex månadspriser och länkar stämde mot databasen. Välj exempelvis Byrå Start och byt till företag på registreringssidan. Rubriken och webbläsarens begäran behöll föregående plans kod och version. Motsatt riktning gav samma resultat på 1 440 och 390 pixlar. Valet saknade maskinläsbart tillstånd. Provet avbröt begäran före registrering. Det visar vad klienten skickar, inte att en feldebitering har skett.

Rensa eller ersätt valda planfält vid byte och validera kombinationen på servern. Använd radioknapp eller motsvarande tillgängligt valt tillstånd. Se `app/(auth)/register/page.tsx` 46–52, 107–122, 172–183, 244–261 och 309–311 samt `app/api/auth/signup-draft/route.ts` 94–114. Pröva bakåtknapp, omladdning och genomfört köp i betalningsleverantörens testläge.

### F86 · P1 · Guiden sparar fel momsnummer och skatteformuläret kan inte rätta det

ONBOARDING-010–018 och 161–178. Ett godkänt tolvsiffrigt organisationsnummer gav 16 tecken i momsnumret i stället för 14. Tiosiffrig inmatning fungerade. Ett eget nytt bolag fick korrekt normaliserat organisationsnummer men felaktigt momsnummer i SQL, API och skattevyn. Omsparning gav 400. Efter manuell korrigering gav formuläret 500. Enbart fältet `preliminary_tax_monthly` med tomt värde räckte för att upprepa felet. Kolumnen saknas. Ett separat anrop med endast korrekt momsnummer gav 200 och rätt värde i vyn och SQL.

Normalisera en gång före härledning och validera även vid lagring. Se `Step4VatAccounting.tsx` 85–93 och `lib/company/actions.ts` 86–91, 154–160. Samordna formulär och faktisk datamodell för preliminärskatt i `TaxSettingsContent.tsx` 87 och `lib/api/schemas.ts` 1097. Verifiera båda inmatningsformerna, byte av bolag och rättning av tidigare felaktig uppgift.

### F87 · P1 · Nyckeltal går inte att spara

ONBOARDING-048 och 060–083. På dator och mobil stängdes dialogen innan PUT gav 500. Det fanns ingen synlig varning, inga rader i databasen och efter omladdning syntes standardvärdena igen. Vid tangentvis inmatning av 1930 försvann varje siffra, medan inmatning av hela strängen fungerade. Sju av sju reglage saknade tillgängliga namn.

`app/api/kpi/preferences/route.ts` 86 hänvisar till en unik nyckel med user_id som byttes till company_id i migration 20260330130000 rad 345–348. Använd gällande bolagsnyckel. Bevara texten under inmatning, sätt namn på reglagen, invänta lyckat svar och lämna dialogen öppen vid fel. Se `KPISettingsDialog.tsx` 47–58, 74–76, 135–138 och 166–169 samt `app/(dashboard)/kpi/page.tsx` 97–99. Prova två bolag och kontrollera omladdning i ny session.

### F88 · P1 · 89 procent sparas som 100

ONBOARDING-135 och 185–190. Markera hela befintliga värdet för automation och skriv 89 tangent för tangent. Fältet visade 100, svaret var 200 och både databas och ny läsning visade 100 procent. Provet återställde 95 procent. Inga verifikationer skapades. `AutomationSettingsContent.tsx` 253–261 begränsar värdet till 50–100 efter varje tangent. Validera först efter färdig inmatning. Prova gränserna, radering, inklistring och vanliga siffertangenter.

### F89 · P2 · Tre knappar leder till översikten

ONBOARDING-036–042, 154 och 158. Första valet **Gör bokslut** fungerade, men **Öppna bokslut**, **Bankautomation** och **Öppna Bankgiro** i den slutförda arbetsytan gick till /app. `CompleteCoreOnboardingButton.tsx` rad 28 prioriterar standardsvaret framför knappens mål. Låt det valda målet styra när slutsteget lyckas och kontrollera den faktiska destinationsvyn. Inga bankansökningar eller kopplingar skapades. Språk, tema, profil och bolagsbyte passerade sina separata prov.

## Förslag, import och dokument

### F90 · P1 · Väntande förslag går inte att redigera

PENDING-016–019. Två ändringar av en föreslagen kostnad gav 500. `app/api/pending-operations/[id]/route.ts` 155–162 försöker skriva om parametrar och förhandsdata som migration 20260504100000 rad 80–106 låser efter skapande. Skapa ett länkat ersättningsförslag med ny beräkning och bevara originalet. Prova fram och tillbaka mellan bankavgift och programvara med olika moms. Kontrollera vilket belopp användaren sedan kan godkänna.

### F91 · P1 · Tekniskt fel registreras som användarens avvisning

PENDING-037–066. Mobilens kundgodkännande gav 500 och ingen kund i SQL. Förslaget fick status avvisat och omförsök gav 409. Vid gruppbeslut gav anropet 200, men två kunder misslyckades och en leverantör lyckades. `lib/pending-operations/commit.ts` 410 använder kundfältet `default_payment_terms` som saknas. Rad 3556–3571 hanterar tekniskt fel som avvisning. Rätta datakontraktet och skilj avvisning från misslyckad körning. Redovisa varje resultat i gruppen och tillåt omförsök för de kvarvarande förslagen. Manuell avvisning med notering och separat mobilt leverantörsgodkännande fungerade.

### F92 · P1 · Fyra av 54 förslag går inte att nå

PENDING-046, 051 och 067–072. Både flik och API räknade 54 väntande. Listan stannade vid 50 utan sidbyte. Nästa API-sida innehöll fyra. Riskfiltret hittade ett av två förslag. Direktlänken till det äldsta förslaget missade raden. Leverantörstypen visades som `create_supplier` även i gruppdialogen. Se `app/(dashboard)/pending/page.tsx` 65–105, 598, 772–789 och 1026–1031 samt `lib/api/schemas.ts` 1406–1410. Gör filter och sortering före sidindelning, hämta länkat id separat och översätt typen. Prova 49, 50, 51 och 101 poster samt beslut mitt i listan.

### F93 · P1 · Importen skapar räntekostnad som intäkt

SIECYCLE-006–012. 1930, 2091 och ränteintäkten fick rätt klassning. Konto 8410 fick intäkt och kredit i stället för kostnad och debet. Andra försöket gav inga dubbletter. Tomt urval gav 500. Jämför `app/api/import/sie/create-accounts/route.ts` 26–29 och 64–68 med `lib/bookkeeping/bas-data/class-8-financial.ts` 1061–1066. Använd kontots BAS-definition, bekräfta oklara konton och kontrollera tecken i resultatrapporten efter en verklig bokning. Effekten på en färdig resultatrapport är ännu inte mätt.

### F94 · P1 · Ångrad SIE lämnar kvar en verifieringsmarkering

SIECYCLE-023–054 och 061–068. Ersättning av 125,25 kr med 238,75 kr gav rätt saldo i 2024 och nästa års IB. Ångring återställde båda nettosaldona till noll och bevarade original, länkar och spegelverifikationer. Upprepad ångring stoppades. Efter återimport och ny ångring stämde saldona fortfarande. Flaggan `continuity_verified` stod kvar trots återtagen IB. Kontrollera vad den ska intyga och räkna om den i samma transaktion. Se migration 20260720123000 rad 228–247. Avvikelsen gäller metadata.

Guiden påstod både att importen inte kan ångras automatiskt och att en ångring raderar poster. Filtypen .si angavs i informationen men saknades i väljarens filter. Synkronisera `app/(dashboard)/import/page.tsx` 2123, `SIEUploadStep.tsx` 70 och 141, `ImportReviewStep.tsx` 403 och `ImportResultStep.tsx` 36 med utfallet i databasen. Testa verkligt filval och bekräftelsedialog.

### F95 · P2 · Misslyckad obokförd import ger fel vid borttagning

SIECYCLE-055–060. Ofullständig mappning stoppades före bokning. Försök att radera den obokförda importposten gav 500. SQL och ny läsning visade posten kvar. `app/api/import/sie/[id]/route.ts` 66–85 möter referensen från analyssessionen i migration 20260729160000 rad 135–139. Svara med förklarad konflikt eller arkivera utan förlorad spårbarhet. Behåll spärren mot radering av bokförda importer.

### F96 · P1 · Konflikter vid dokumentkoppling ger 500

DOCUMENTS-017 och 036–049. Ett redan kopplat underlag kunde inte kopplas om till en annan egen verifikation. En gammal flik kunde inte ersätta en redan ersatt version. Båda fick 500. Första länken bestod och två versioner med exakt en aktuell fanns kvar. Mappa dessa till tydligt konfliktbesked med möjlighet att ladda om. Se `lib/core/documents/document-service.ts` 330, `app/api/documents/[id]/link/route.ts` 77–95 och `versions/route.ts` 39–49.

PDF-filerna kunde läsas och verifieras även efter versionsbyte. Snabbkontrollens 404 för den gamla versionen följer dess urval. Den fullständiga verifieringen och läsningen av filens innehåll passerade. V1-uppladdning, hämtning och länkning samt mobil uppladdning av två bilagor fungerade med lokal lagringssimulering.

### F97 · P2 · Förhandsgranskning och filval saknar fungerande tangentbordsstöd

DOCUMENTS-023, 030 och 059. Förhandsgranskningen saknade tillgängligt namn på båda bredderna. I mobilvyn gick det inte att tabba fram till filvalet. Se `JournalEntryAttachments.tsx` 277 och `DocumentUploadZone.tsx` 208–227. Ge ikonen namn och använd en fokuserbar knapp för filval. Verifiera Tab, Enter, Escape, fokus efter stängning och uppläsning.

### F98 · P2 · V1 sparar en förklaring utan verifikationslucka

JOURNALAPI-087–095. Ett just bokfört nummer fanns inte i listan över luckor. En förklaring för samma nummer fick 201 och blev kvar i SQL utan synlig lucka. Detta är en risk för missvisande historik. Ingen verifikation försvann. Kontrollera att intervallet fortfarande utgör en lucka vid lagring eller definiera ett separat syfte för sådana anteckningar. Se `app/api/v1/companies/[companyId]/voucher-gap-explanations/route.ts` 116–160. Webbens anrop gav 403 i provbolaget. Validering av just numret i webbflödet och en verklig lucka återstår.

## Oberoende kontroll av bank och betalningar

- JOURNALAPI-001–086. Ett öres obalans stoppades. Sex verifikationer fick olika nummer. Befintliga betalningsverifikationer på 51,21 och 75,12 kr kunde kopplas till både kund- och leverantörsfaktura på 126,33 kr. Upprepade försök gav ingen extra bokning. Delbeloppet låg utanför förslagslistans träffgräns. Exakt restbelopp gav förslag. Bank, fordran och skuld nettades till noll.
- MATCHAPI-001–044. Fyra bankrader lästes in, lästes om och matchades i v1. Fel tecken stoppades. Rätt belopp, exakt en betalningsrad och rätt verifikation per steg efter både samma och ny anropsreferens. Registreringsverifikationerna skapades via appen och öppna fakturaposter förbereddes i SQL. Detta kringgår inte kravet att omprova F01–02 från tomt register.
- BANKFILE-001–045. Fyra syntetiska SEB-rader på sammanlagt −5 426,10 kr lästes in. Identisk fil, omvänd ordning och två överlappande rader gav inga ytterligare transaktioner. Kategorisering, återföring, gruppbokning och avstämning gav rätt netto. Ursprungspost och storno ligger på olika datum och behöver följas tillsammans. F46 gäller ett annat flöde med flera bankrader på en gemensam verifikation.

## Rekommenderad ordning för omtest

1. Börja med F71–73, F81–84 och tidigare fel med dubbla eller saknade belopp. Inventera berörda perioder, justeringar och exporter genom skrivskyddad avstämning. Behåll revisionsspår och använd korrekta rättelser för bokförda poster.
2. Kräv att avslag och omförsök bevarar avsett tillstånd i både databas och gränssnitt. Prova samma handling från webb, mobil och integration. Kör om F74–80 och F85–98 med nytt bolag och tidigare historik.
3. Läs tillbaka varje export och stäm av mot oberoende facit. Komplettera med produktionsschemat, verklig testlagring, köp, bank, myndigheternas testtjänster och återstående kombinationer i metodtabellen innan godkännande.
