# Klick, bokföring och återhämtning

**Nionde omgången · 27 december 2026 svensk tid · Produktversion 1b1bee5**

**Avvakta med godkännande.** För 4–6 april visade resultaträkning, PDF och Excel 9 700 kr. I bokföringen fanns 300 kr. Vid snabba periodbyten kunde dessutom ett äldre svar ersätta rätt belopp på skärmen. Två prov med samma kvitto gav olika momsavdrag beroende på hur beloppet delades upp. En importerad avgift bytte tecken. Ett privat utlägg hamnade på leverantörsskulder när användaren följde förvalet. De berörda verifikationerna balanserade ändå.

[Alla steg](underlag/knapp-prov.tsv) · [Uppföljning per knapp](underlag/knapp-lage.tsv) · [Menyprov per vy och roll](underlag/knapp-meny.tsv) · [Kontroll mot SQL](underlag/knapp-kontroll.txt) · [Metodtäckning](underlag/knapp-metoder.tsv) · [Återstående prov](underlag/knapp-kvar.tsv)

**1 487 kontroller i 15 provserier** gav 1 322 godkända, 165 avvikelser och inga blockerade steg i det valda urvalet. 231 steg registrerade ett eget HTTP-svar på sammanlagt 39 metoder. Tio avvikelser hade ett svar i 2xx-serien. Totalt 15 svar var i 5xx-serien. Där ingår förväntade avslag när tjänster var avstängda. 41 av projektets 636 metoder saknar fortfarande egna svar i hela granskningen.

**Sex nya fynd med högsta prioritet** gäller momsavdrag vid uppdelning av representation och i formuläret, privat betalning, tecken vid import, fel period i resultaträkningen och föråldrat svar vid periodbyte. Kontrollera F163–166 och F188–189 först.

Två SQL-summeringar gav 100 176 bokförda och vända verifikationer, 300 540 rader och 12 737 617,08 kr på vardera sidan. Samtliga balanserade och låg i sina räkenskapsår. Ett utkast ingår separat. Kontrolluttaget omfattar även förprov, däribland KR1 och KR2 utöver de tio slutliga måltidsfallen. Samma labb användes före och efter omstart med lokalt aktiverad skattefunktion och anonym demo.

Belopp och tillstånd har kontrollerats i ett separat lokalt labb med syntetiska bolag. Upprepade kontroller av samma avvikelse räknas som flera prov. Prioritet gäller det berörda arbetsflödet. Schemat i produktion är fortfarande obekräftat. Inga verkliga myndighetsärenden, betalningar, villkorsgodkännanden eller meddelanden har skickats.

## Vilka knappar har eget underlag?

[Uppföljningen](underlag/knapp-lage.tsv) visar varje knappförekomst i den andra inventeringen med vy, roll, bredd, tidigare index, etikett, hänvisning och nästa kontroll. En och samma komponent kan finnas på många sidor. Sök på ett provnummer i motsvarande tabell. När en hänvisning har tre punkter anger den första och sista träff för gruppen. Mellanliggande nummer kan tillhöra andra roller eller kontroller.

| Koppling | Antal | Vad underlaget visar |
|---|---:|---|
| Menyprov | 216 | Eget provpar för öppning, aktivt bolag och stängning. Sidfel redovisas också. |
| Riktat prov | 108 | 48 datumval, 58 ordlistekontroller och två försök att spara skatt. En koppling finns även när utfallet var fel. |
| Radgrupp | 177 | 80 bokföringsrader, 38 rapportknappar och 59 bankknappar i läsarroll på mobil. Kontrollerna gäller respektive grupp. Samma enskilda rad kan inte säkert identifieras mellan mätningarna. Två bilagor hade bara metadata. |
| Annat urval | 683 | 200 kundbolagsknappar, 177 bankknappar och 306 knappar för arbetsyta och utloggning. Motsvarande funktion prövades i annat sammanhang. Omprov behövs för aktuell sida, roll eller bredd. |
| Utan koppling | 617 | Ingen tydlig provhänvisning i denna sammanställning. Börja med inställningar, lön och kundfakturor som står för 186, 112 respektive 76 av dessa förekomster. |

Detta ger **324 förekomster med riktat prov inklusive menyer**, 177 med gemensamt underlag för en radgrupp och 1 300 där bara ett annat urval eller ingen tydlig koppling finns. För samtliga grupper återstår också olika tillstånd, roller, enheter och omförsök. Beredskapen i tabellen kommer från tidigare mätningar. Den beskriver om ett reglage var nåbart vid mättillfället. Fem knappar saknade namn och 230 var inaktiva. Inaktiva knappar kan vara korrekta för det aktuella läget.

Läs [knappkontrollerna](underlag/knapp-prov.tsv) tillsammans med [byrå- och bankkontrollerna](underlag/extra-prov.tsv) samt [ordlistekontrollerna](underlag/fort-prov.tsv). Hänvisningarna är ett konservativt urval ur dessa serier. Övriga prov i granskningen har inte automatiskt tilldelats knappar med liknande namn.

## Beloppsfel att rätta först

### F163 · P0 · Samma måltid ger olika moms beroende på radindelningen

MEALROWS-006–045. Samma måltid, två uttryckligen angivna deltagare, 1 000 kr exklusive moms och 12 procent moms. Enligt [projektets momsregel](../../../lib/vat/representation.ts) 19–39 är underlaget högst 300 kr per deltagare i detta fall. Det ger 72 kr i ingående moms för hela tillfället. Kostnad och moms kontrollerades i SQL. Konto 2893 krediterades alltid med 1 120 kr.

| Rader i kronor | Kostnad 6071 | Moms 2641 | För högt avdrag | Varning från API |
|---|---:|---:|---:|---|
| 1 000 | 1 048 | 72 | 0 | Ja |
| 500 + 500 | 1 000 | 120 | 48 | Nej |
| 300 + 300 + 400 | 1 000 | 120 | 48 | Nej |
| 700 + 300 | 1 012 | 108 | 36 | Ja |

Vid 450 kr netto blev momsen 54 kr. Vid 600 kr blev den 72 kr. Båda kontrollbeloppen stämde på en, två och tre rader. [Registreringen](../../../app/api/supplier-invoices/route.ts) 190–205 beräknar begränsningen rad för rad. Beräkna kvarvarande avdragsutrymme per representationstillfälle och fördela överskjutande belopp spårbart. Kräv samma totala avdrag efter uppdelning, sammanslagning och ändrad radordning. Stäm av blandade momssatser och separata tillfällen med redovisningsansvarig.

### F164 · P0 · Utläggsformuläret saknar antal deltagare och visar inte momsvarningen

EXPENSEUI-075–078 och 146–149. Vid samma måltid för två personer gick det inte att ange antalet i formuläret. Svaret innehöll varningen REPRESENTATION_VAT_CAP. Användaren såg ingen varning och 120 kr hamnade på 2641. Provet gäller både 390 och 1 440 px.

[Formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx) 708–738 och 876–882 behöver fråga efter underlag när representationskontot väljs, visa beräknad kostnad och avdragsgill moms före bekräftelse samt hantera varningar i svaret. Omprova utan uppgift, med två deltagare, med flera rader och vid redigering efter förhandsvisning.

### F165 · P0 · Privat utlägg blir obetald leverantörsskuld

EXPENSEUI-006, 009, 049, 056–057, 080, 083, 120 och 127–128. [F19](granssnitt.md) hade visat att det privata förvalet försvann. Nu följde vi orört förval via Granska och Bekräfta ända till SQL på dator och mobil. I ett aktiebolag med faktureringsmetoden blev 125 kr obetalt och hela beloppet krediterades 2440. På 2893 blev det noll. Vid manuellt markerad privat betalning med fyra momssatser blev debet 400 på 6110, debet 43 på 2641 och kredit 443 på 2893, som väntat.

[Utläggsgenvägen](../../../app/(dashboard)/expenses/new/page.tsx) skickar ett förval. Följ det genom [formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx) och [registreringen](../../../app/api/supplier-invoices/route.ts) 250–268 och 355–406. Visa uttrycklig betalare och motkonto före bokföring. Bekräfta att ett privat kvitto får noll kvar att betala och inte blir valbart för bankbetalning.

### F166 · P0 · Negativt tusental tolkas som positiv insättning

TAXIMPORT-024–026. Klistra in `2026-07-14 Avgift -14 380,55` med ett vanligt mellanslag mellan fälten. Servern gav 200 och SQL sparade +380,55 kr. Efter omladdning innehöll beskrivningen Avgift -14. Skillnaden mot avsett belopp var **14 761,10 kr**. Ingen verifikation bokfördes för raden.

Denna rad prövar [reservtolkningen](../../../extensions/general/skatteverket/lib/skattekonto-manual-import.ts) 65–76, utanför de tydligt avgränsade formaten. Den använder sista ordet som belopp. Läs hela det signerade beloppet eller avvisa tvetydiga rader före lagring. Visa tolkad text, tecken och summa för kontroll. Prova vanliga och fasta tusentalsmellanslag, tabulator, semikolon och en beskrivning som slutar med siffror.

## Skatteinställningar och skattekonto

### F167 · P1 · Skattekontot kallar en obokförd verifikation bokförd

TAXIMPORT-009–016 och 021. Matcha utan träff gav en begriplig förklaring. Avbryt lämnade två rader omatchade. Bokför skapade ett utkast med 14 380,55 kr i debet på 1630 och kredit på 1930. Visa verifikat öppnade rätt utkast. Efter omladdning kallades det Bokförd på båda bredderna. SQL visade draft.

[Skapandet](../../../extensions/general/skatteverket/lib/skattekonto-booking.ts) 296–304 producerar ett utkast. [Listan](../../../app/(dashboard)/skattekonto/page.tsx) 543 och 571–574 använder enbart förekomsten av en länk. Visa länkad verifikations faktiska status och särskilj utkast, bokförd, vänd och borttagen post. Prova omladdning efter varje övergång.

### F168 · P1 · Dubbletter räknas som nya importer och ogiltig kalenderdag ger serverfel

TAXIMPORT-004–008 och 017–023. Två korrekt avgränsade rader stämde till 13 130,30 kr netto. Den 31 februari gav 500 utan ny rad. En rättad rad och en otolkbar rad gav en införd och en avvisad. När de två ursprungsraderna lästes in igen uppgavs två importerade. SQL stod kvar på tre rader, 13 090,29 kr och en länkad verifikation.

[Importen](../../../extensions/general/skatteverket/index.ts) 1982–2001 och [bekräftelsen](../../../app/(dashboard)/skattekonto/page.tsx) 759–763 ska räkna faktiska insättningar i databasen. Redovisa redan existerande och ogiltiga rader separat. Validera kalenderdag före skrivning. Prova samma fil två gånger och en blandad fil.

### F169 · P1 · Ett saknat skattefält hindrar även sparande av kontaktuppgifter

TAXVIEW-013–015 och 038–040 samt TAXSAVE-001–011. Vid giltigt formulär med momsnummer, månadsperiod, avdragsprocent, kontakt och preliminärskatt gav Spara 500. SQL och formuläret efter omladdning saknade ändringen. Att bara spara namnet gav 200 och rätt värde. När preliminary_tax_monthly följde med fick vi 500 för vart och ett av värdena 1 234, tomt värde och 0. Alla tre fel pekade på samma kolumn. Katalogkontrollen visar att den saknas i den lokala databasen.

[Skatteformuläret](../../../components/settings/sections/TaxSettingsContent.tsx) 66–88 skickar alltid fältet. [Sparandet](../../../app/api/settings/route.ts) 87–96 skriver hela ändringen tillsammans. Stäm av aktivt schema och avtalad datatyp. Bevara skillnaden mellan noll och ej angivet. Omprova ändringar av endast kontakt samt alla fält med ny läsning från annan flik.

### F170 · P1 · Otillgänglig skattetjänst visas som tomt konto

TAXVIEW-005–008, 016–017, 030–033 och 041–042. Med modulen avstängd gav status, saldo och transaktioner 503. [Anslutningspanelen](../../../components/settings/SkatteverketConnectPanel.tsx) 48–50, 117 och 131 visade aktiv Anslut med BankID utan förklaring. [Skattekontot](../../../app/(dashboard)/skattekonto/page.tsx) 78–99 och 320 visade tom lista vid hämtfel.

Skilj tomt konto, frånkopplad tjänst, avstängd modul och tillfälligt avbrott. Visa förklaring och relevant åtgärd. Prova igen med korrekt tomt svar och med tidigare lästa rader. Ett separat avbrottsfall med 401 simulerades bara i webbläsaren. Ingen BankID-åtgärd utfördes.

### F171 · P2 · Synkronisering hamnar utanför mobilskärmen

TAXVIEW-018 och 043. På 390 px hamnade synkknappens högerkant 171 px utanför vyn. Tillåt radbrytning av åtgärderna i [sidhuvudet](../../../app/(dashboard)/skattekonto/page.tsx) 275–285 och 364. Omprova utan automatisk centrering och vid ökad textstorlek.

## Datum, betalning och rättelse av kvitton

### F172 · P1 · Samma privata betalning har två datum och en dold förfallodag

EXPENSEUI-036–038 och 107–109. Betalningsraden fick kvittots datum 26 mars. Dokumentets paid_at fick registreringstidens datum. Trots att förfallofältet döljs sparades 24 april, 29 kalenderdagar efter kvittot. Det senare utfallet uppstod över övergången till sommartid. Vi har inte visat att datumskillnaden ändrade bokföringsperioden i detta prov.

Skilj händelsedag och registreringstid i [API](../../../app/api/supplier-invoices/route.ts) 268 och 395. Bestäm om förfallodag alls ska användas för ett redan betalt kvitto. Vid kalenderaritmetik i [formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx) 483–487 och 710–714 ska datum inte förskjutas vid tidsomställning. Prova kvitto och registrering i skilda månader samt båda tidsomställningarna.

### F173 · P1 · Genvägen till betalda utlägg visar också obetalda

EXPENSEUI-058–060 och 129–131. Länken från utlägg aktiverade inte betalfiltret. Kontrollfakturan med obetald skuld låg kvar. Manuell filtrering tog bort den. Följ filtervärdet från [utlägg](../../../app/(dashboard)/expenses/page.tsx) 25 till [mottagande lista](../../../app/(dashboard)/supplier-invoices/page.tsx) 51–79. Kräv samma urval via genväg, manuell filtrering, omladdning och tillbaka.

### F174 · P1 · Utläggets detaljvy förklarar inte genomförd rättelse

EXPENSEUI-067–074 och 138–145. En ombokning av 400 kr från 6110 till 6210 fick avsedd nettoeffekt i SQL med oförändrad moms och skuld. Utlägget länkade fortfarande till ursprunget utan besked om rättelsen. [Detaljsidan](../../../app/(dashboard)/supplier-invoices/[id]/page.tsx) 663–690 och 777–786 bör visa ursprung, vändning och gällande verifikation i samma kedja. Kontrollera efter två rättelser och omladdning. Bevara bokförda original.

### F175 · P2 · Fel metodtext och ett otillåtet momsval

EXPENSEUI-026–028, 044, 100–102 och 115. Detaljsidan angav kontantmetoden i ett bolag med faktureringsmetoden. Privat betalning och omvänd moms gick att välja ihop. Servern avvisade kombinationen med 400 utan kvarlämnat underlag. Använd en metodneutral eller korrekt anpassad förklaring på [detaljsidan](../../../app/(dashboard)/supplier-invoices/[id]/page.tsx) 774. Visa regeln i [formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx) 1357–1373 redan vid valet och testa i båda riktningar mot [serverregeln](../../../app/api/supplier-invoices/route.ts) 65–72.

### F176 · P2 · Kontoförslagen ryms inte på mobil

EXPENSEUI-094. Kontots förslagslista gick utanför skärmen vid 390 px. Anpassa bredd och placering i [kontofältet](../../../components/bookkeeping/AccountCombobox.tsx) 219. Prova sökning och val av långa kontonamn med tangentbord och pekskärm.

Positiva kontroller finns i EXPENSEUI-029–041, 062–066 och 133–137. Saknat konto 2641 lämnade ingen halv bokning. Efter tillägg av kontot gick det att bekräfta kvittot. Uppladdad PDF gick att läsa tillbaka med identiskt innehåll i den lokala lagringen.

## Registrering, inbjudan och första arbetsyta

### F177 · P1 · Varje provat startval gick via reservvägen i databasen

WORKSPACEUI-001–072. Alla tio val gav 200 och sparades. Serverloggen visade PostgreSQL 42702 när funktionen select_onboarding_start_path kördes. Namnet session_id var tvetydigt. Efteråt hade samtliga tio poster källan dashboard_start_choice_fallback i SQL. Ett lyckat svar bekräftar därför bara reservvägen i denna körning.

Kvalificera tvetydiga kolumner i en ny migration utifrån [funktionens definition](../../../supabase/migrations/20260628160000_nordklart_dashboard_workspace_onboarding.sql) 88–109 och 176. Kontrollera [reservvägen](../../../app/api/onboarding/select-path/route.ts) 148–169 särskilt. Kräv ett val per session även vid omförsök och testa att normalfallet använder avsedd funktion.

### F178 · P2 · Även byråknappen leder till vanlig översikt

WORKSPACEUI-013, 020, 027, 034, 049, 056, 063 och 070. Öppna byråöversikten gick till /app i stället för /agency. Samma beteende bekräftar [F89](bokslut.md) för bankautomation, bokslut och Bankgiro. Öppna översikten gick rätt. Välj annat senare behöll pågående val. Vid avslut blev exakt en session klar per försök.

[Knappen](../../../components/onboarding/CompleteCoreOnboardingButton.tsx) 20–31 prioriterar dashboard_href före [sidans mål](../../../app/(onboarding)/onboarding/workspace/page.tsx) 12–52. Låt servern returnera det avsedda tillgängliga målet och kontrollera både adress och rubrik efter alla fem val på båda bredderna.

### F179 · P2 · Pågående installation beskrivs som misslyckad

RECOVERYUI-003 och 018. Med tillståndet provisioning stod både Installationen pågår och Arbetsytan blev inte klar. Skilj på pågående och misslyckad installation i [problemvyn](../../../app/(onboarding)/onboarding/problem/page.tsx) 31–57. Prova ett långsamt men framgångsrikt svar och ett verkligt avbrott. Vid försöken från förberedda feltillstånd gav upprepade klick på nytt försök 200 och ett bolag, ett medlemskap och en introduktion per konto. Det gäller redan inloggade testkonton. Den tidigare registreringskedjan F11 är fortfarande öppen.

### F180 · P1 · En avbruten demo lämnar ett tomt exempelbolag

DEMOUI-003–011 och 015–023. Anonym lokal inloggning lyckades. Två försök gav 500 vid skapandet av exempeldata. Det blev två sandlådebolag med inställningar, noll kunder och noll fakturor i SQL. Lokalt saknas customers.default_payment_terms, samma beroende som i F01. [Demostarten](../../../app/sandbox/page.tsx) 43–54 loggar ut vid fel. [Skapandet](../../../app/api/sandbox/seed/route.ts) 178–230 och 929–935 behöver kunna återuppta samma prov eller städa upp just det ofullständiga försöket. Prova avbrott tidigt och sent, nytt försök samt ordinarie utgång och städning.

**Inbjudan och villkor.** JOINUI-010–018 och 028–036 bekräftar [F117](kundarbete.md) även för nyregistrering från inbjudan. Efter 201 fanns godkända dokument, aktivt medlemskap och valt bolag. [Användaren skickades](../../../app/invite/[token]/page.tsx) till publika startsidan. Direkt öppning av /app fungerade. Alla 58 TERMSUI-kontroller passerade, däribland två dokument, växling, avbrutet godkännande, utloggning, ny inloggning, simulerat nätavbrott och omförsök med bevarat adressfilter.

## Assistent, profil och konversationer

### F181 · P1 · En osparad anteckning försvinner vid bekräftelse

GUIDEUI-034–040. En anteckning med 2 080 tecken gav 400. Bekräftelsen gick ändå igenom med 200, profilen markerades som verifierad och anteckningen saknades i SQL. Ingen synlig varning. Visa teckengränsen och invänta lyckat sparande eller ett uttryckligt val att avstå i [granskningen](../../../components/onboarding/agent/ReviewCard.tsx) 153–178 och 418–425. Prova precis under, på och över gränsen samt efter rättelse.

### F182 · P1 · Omförsök efter nätavbrott dubblerar anteckningen

GUIDEUI-051–056. En giltig anteckning sparades. Vi avbröt verifieringen lokalt i webbläsaren. Efter nytt försök fanns två likadana anteckningar i databasen. Koppla omförsök till samma sparoperation i [granskningen](../../../components/onboarding/agent/ReviewCard.tsx) och [minneslagringen](../../../app/api/agent/memory/route.ts) 118–133. Kontrollera både avbrutet svar och dubbelt klick. Två avsiktligt skilda anteckningar måste förbli möjliga.

### F183 · P1 · Sparade profilval saknas när guiden öppnas igen

GUIDEUI-043–053. Sammanfattningen fanns kvar. Varken det sparade namnet, vald avatar, någon av sex manuella korrigeringar eller de nio valda kunskaperna visades korrekt. Nytt avatarval raderade namnet i SQL. De övriga avvikelserna avser visningen. Läs tillbaka hela [profilen](../../../app/(onboarding)/onboarding/agent/page.tsx) 65–108 och initiera [guiden](../../../components/onboarding/agent/AgentOnboarding.tsx) 82–96 med sparade fält. Ändra ett fält i taget och jämför alla övriga före och efter.

### F184 · P1 · Reservprofil registreras som ett svar från en AI-modell

GUIDEUI-009–013. Med leverantören avstängd kom en lokal standardprofil. SQL angav Claude som modell trots utebliven modellkörning. [Strömmen](../../../app/api/agent/onboarding/stream/route.ts) 168–196 och 216 bör spara faktisk källa och skilja lokalt innehåll från modellsvar. Kontrollera normal körning, avstängd leverantör och avbrott före färdigt svar.

### F185 · P2 · En avstängd intervju erbjuds ändå

GUIDEUI-002–005, 019, 041 och 057–061. Översikten och guiden erbjöd en intervju. Försöket skickade användaren tillbaka till /app utan förklaring. API gav förväntat 503. Samordna [snabbstart](../../../components/dashboard/QuickStartPanel.tsx), [bekräftelse](../../../components/onboarding/agent/ReviewCard.tsx) och [chattens tillgänglighet](../../../app/(dashboard)/chat/layout.tsx) 21–30. Kontrollera avstängd tjänst, aktiv tjänst och sandlåda.

### F186 · P1 · Fästning och arkivering ser sparade ut efter avbrott

GUIDEUI-096–099. Vid lokalt avbrutna PATCH-anrop såg en konversation fäst ut och en annan rad försvann ur listan. SQL var oförändrad. Omladdning återställde vyn. Återställ tidigare läge och visa möjlighet till omförsök vid misslyckat svar i [sidolistan](../../../components/agent/ChatSidebar.tsx) 133–151. Öppning, sökning, fästning, stängning, arkivering och återgång fungerade med normalt lokalt svar i GUIDEUI-063–095.

### F187 · P2 · Namn och väg tillbaka saknas i assistentens gränssnitt

GUIDEUI-017, 029, 103 och 106. Inget av åtta avatarval angav maskinläsbart vilket som var aktivt. Sex ändringsfält saknade namn för hjälpmedel. På mobil saknades återgång till listan från ny chatt och intervju. Märk fälten i [granskningskortet](../../../components/onboarding/agent/ReviewCard.tsx) 248–259 och 529–543. Lägg till samma väg tillbaka i ChatNewStarter och ChatIntakeStarter som i ChatConversationView. Prova med tangentbord, skärmläsare och tryck. Bildleverans och extern AI återstår.

## Rapporternas datumknappar och belopp

### F188 · P0 · Resultaträkning, PDF och Excel tar med belopp före vald period

DATEBUTTONS-003–008, 012, 067, 085, 141 och 156–157. Både datumknappar och svarets datum var rätt. Beloppet i resultaträkningen blev ändå fel. Två olika rapporter jämfördes med en egen summering av bokföringsrader inom datumgränserna.

| Period 2026 | SQL och resultatrapport | Resultaträkning | Kontroll av innehåll |
|---|---:|---:|---|
| Helår | −16 938,08 | −16 938,08 | Båda anropen stämde |
| 1–31 december | 0,00 | −16 938,08 | Fel syntes på både 390 och 1 440 px |
| 4–6 april | 300,00 | 9 700,00 | Även PDF och Excel visade 9 700 kr |

[Saldoarbetet](../../../lib/reports/trial-balance.ts) 54–108 och 195–214 för över tidigare månader till ingående balans. [Resultaträkningen](../../../lib/reports/income-statement.ts) 171–177 använder closing där [resultatrapporten](../../../lib/reports/resultatrapport.ts) 119–124 använder periodens rörelse. Kontrollera även [PDF](../../../app/api/reports/income-statement/pdf/route.ts) 67–76 och 187 samt [Excel](../../../app/api/reports/income-statement/xlsx/route.ts) 80–88 och 119–120.

Rätta beräkningen för resultatkonton och verifiera balanskontonas utgående saldon separat. För samma urval ska period, radsummor och netto stämma mot SQL i vyn och båda filerna. Kräv även att summan av årets månadsrapporter motsvarar helåret vid samma bokföringsurval.

### F189 · P0 · Ett äldre svar ersätter det valda periodbeloppet utan varning

DATEBUTTONS-155. I resultatrapporten på 390 px valdes Förra månaden, Hela året och Denna månad. Webbläsaren höll kvar ett riktigt helårssvar lokalt utan att ändra innehållet. April visade först rätt belopp, −26 438,08 kr. När det äldre svaret släpptes byttes siffran till −16 938,08 kr. Denna månad var fortfarande markerad. Båda svaren hade status 200. Skillnaden var 9 500 kr. Provet visar ett fel i vyn. Export vid just denna svarsordning återstår att kontrollera.

DATEBUTTONS-024, 045, 062, 079, 097, 118, 135 och 153. I resultaträkning, balansräkning, resultatrapport och balansrapport på båda bredderna kunde ett fördröjt 400 för 9–2 oktober ersätta en korrekt visning för 9–23 oktober med ett fel. Exportera försvann.

I [rapportvyerna](../../../components/reports/views/index.tsx) 388–423, 549–568, 675–694 och 818–837 räcker det inte att avbryta timern. Avbryt föråldrade hämtningar och uppdatera innehåll, fel, laddningsstatus och export endast för senaste begäran. Prova snabba växlingar med både giltiga och ogiltiga urval i omvänd svarsordning.

### F190 · P1 · Anpassat övergår till helår vid omladdning

DATEBUTTONS-025, 046, 063, 080, 098, 119, 136 och 154. Efter omladdning av 9–23 oktober visades Anpassat med två tomma fält och en rapport för 1 januari–31 december. Samma utfall i alla åtta kombinationer. Spara hela urvalet i [datumväljaren](../../../components/common/ReportDateRange.tsx) 141–164 och [rapporten](../../../components/reports/FocusedReport.tsx) 48 och 86, eller välj ett tydligt märkt helår när datum saknas. Prova omladdning, bakåtnavigering och byte av räkenskapsår.

### F191 · P2 · Rapportval och datumfält saknar tillräcklig märkning

DATEBUTTONS-016–017, 037–038, 054–055, 071–072, 089–090, 110–111, 127–128 och 145–146. Aktivt val exponerades inte för hjälpmedel och inget av de två datumfälten hade maskinläsbart namn. Märk de sex [förvalen](../../../components/common/ReportDateRange.tsx) 201–239 med valt läge samt datumfälten med Från och Till. Prova uppläsning, ändring och felmeddelande med tangentbord och skärmläsare.

Alla fyra rapporterna skickade rätt intervall för provade val. Även bytet över svensk kvartalsgräns från 31 mars 23.59 till 1 april 00.01 i resultaträkningen gav rätt intervall på båda bredderna. Webbläsarklockan styrdes lokalt. DATEBUTTONS är sammanställd från två delkörningar med 63 respektive 94 kontroller.

## Verifikat och menyer

**Verifikationsrader.** VOUCHERBUTTONS gav 204 godkända av 205. Ägare och läsare fick rätt nummer, datum, beskrivning, debet, kredit och länk på de provade raderna. Alla 80 Testpost, 38 tidigare inventerade Visa verifikat och ytterligare 38 för läsrollen kontrollerades. Tolv öppningar av reskontrarader visade fakturor som enligt SQL saknade registreringsverifikation. Vid 64 öppningar i saldobalans jämfördes totalt 1 648 radvisningar. Fyra länkar följdes till detaljsidan. SQL var oförändrad efter läsningarna.

VOUCHERBUTTONS-049 jämförde ordningen direkt efter Föregående på dator. Vid omprov efter serversvar stämde samtliga 100 radpositioner. Första avvikelsen ligger kvar i provtabellen. Inget bestående sorteringsfel är belagt. Provens ordning inom de två rollerna kan variera.

**Huvudmenyn.** NAVMATRIX jämförde 216 ingångar på 99 sidmallar med [tidigare inventering](underlag/fort-reglage.tsv). På varje bredd ingick 86 ägarvyer, 13 administratörsvyer och nio läsarvyer. Varje besök kontrollerade rätt vy, aktivt bolag, markerat val, länk till bolagssidan, bredd, val av redan aktivt bolag och stängning. På mobil öppnades och stängdes också huvudmenyn. Alla 216 slutbesök klarade de momenten utan någon begäran om bolagsbyte. 214 klarade samtliga villkor. NAVMATRIX-335 och 337 registrerade även ett sidfel på /settings/api, samma vy som i [F07](fynd.md).

28 besök gjordes om, varav sju en andra gång. Första omgångens 17 tidsgränser vid stängning på inställningssidor inkluderade också sidans separata inställningsmeny i testets sökvillkor. När provet avgränsades till huvudmenyn fungerade stängning. Övriga tidsgränser och ändrade adresser vid sidstart omprovades med längre väntan och lägre parallellitet.

| Tid i den lokala webbläsaren | Antal | Median | P95 | Längst |
|---|---:|---:|---:|---:|
| Öppna mobilmenyn | 108 | 718 ms | 2 709 ms | 3 195 ms |
| Öppna bolagslistan på mobil | 108 | 681 ms | 3 195 ms | 4 324 ms |
| Öppna bolagslistan på dator | 108 | 693 ms | 2 229 ms | 3 208 ms |

Tiden omfattar webbläsarens väntan på åtgärd och synligt val. Urvalet använder sista provet per ingång och innefattar varierande samtidighet på samma testmaskin. Siffrorna är därför olämpliga som prognos för drift. Mät separat från tryck till nästa visning på fysisk mobil, med kall och varm sida. Jämför nätverk, huvudtrådens arbete och rendering med det lokala omprovet innan en optimering väljs.

[Menyprov per knapp](underlag/knapp-meny.tsv) behåller alla 1 801 inventerade knappförekomster. För 1 585 av dem gäller ingen slutsats från just menyprovet. Andra serier prövar exempelvis verifikationsrader, datumval, arbetsytor och [200 kundbolagsbyten](kundarbete.md). Inventering, synlighet, klick, sparande och fullständig verifiering är separata steg.

### F192 · P2 · Mobilmenyn ligger kvar vid byte och går inte att stänga från bakgrunden

MODEBUTTONS-002–004, 008, 013, 034–036, 048–050, 054 och 059. På 390 px gick det att stänga med krysset. Ett tryck i den fria ytan bredvid menyn och Escape lämnade den öppen för alla tre rollerna. Efter stängning låg fokus inte på öppningsknappen. När administratören växlade till plattformsdelen och ägaren till byrån låg menyn kvar framför målsidan. Det gällde även på vägen tillbaka till bolaget.

[Huvudmenyn](../../../components/dashboard/DashboardNav.tsx) 210–216 och 267–278 har ett lager över bakgrundsknappen. Begränsa träffytan för menyinnehållet till själva menyn. Hantera Escape, fokus vid stängning och lyckat byte från [arbetsytans knappar](../../../components/dashboard/WorkspaceSwitcher.tsx) 118–137. Kontrollera med skärmläsare och tangentbord samt genom att trycka på fri yta. Misslyckade byten ska lämna förklaringen synlig.

Samtliga åtta byten mellan arbetsytor ledde till rätt adress. Aktiv arbetsyta och bolag stämde i SQL och vid omladdning. Läsaren fick inget extra val. Alla sex utloggningar i huvudmenyn gav 200 och öppnade inloggningssidan. Ingen global utloggning utfördes.

## Nästa verifiering

Stäm först av produktionsschemat med läsbehörighet. Bekräfta om berörda fält och funktioner överensstämmer med labbet. Rätta grundorsakerna och kontrollera historiska fall mot originalunderlag. Bokförda original ska bevaras vid rättelse. Upprepa beloppsfallen med oberoende summor före och efter, inklusive tidigare år, gränsdatum, sena svar, omförsök och filinnehåll.

Följ därefter de [41 återstående metoderna](underlag/knapp-kvar.tsv), alla [37 områden och nio kedjor](matris.md) samt återstående knappvarianter från användarens val till bestående resultat. Verifiera externa steg i godkända testmiljöer med testkvittenser. En godkänd lokal kontroll av ett menyval eller ett API-svar räcker inte för att godkänna ett arbetsflöde.
