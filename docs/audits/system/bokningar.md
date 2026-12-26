# Bokföring och betalningar

**Femte omgången · 26 december 2026 · 1b1bee5**

**Avvakta med godkännande.** Två bankrader bokfördes dubbelt. En leverantörsskuld låg kvar när fakturan tagits bort. En obalanserad fil visades som balanserad. Även med lika mycket debet som kredit kan huvudboken vara fel. För godkännande behöver varje affärshändelse gå att följa från underlag via verifikation till rapport och arkiv.

[Samtliga nya steg](underlag/flode-prov.tsv) · [Avstämning och bokningstider](underlag/flode-kontroll.txt) · [Senaste metodtäckning](underlag/flode-metoder.tsv) · [Blandad byrålast](underlag/flode-last.tsv) · [Sök i resultat](underlag/index.html) · [Översikt](README.md)

Sök på exempelvis BANKING-065 i **Bokföring och betalningar**. Välj **Avvikelse** för att se både fel och krav som behöver beslutas. Flera avvikelser kan ha samma grundorsak. P0 anger att flödet bör stoppas före godkännande. P1 kräver rättning eller uttrycklig hantering av risken. P2 gäller främst vägledning och användbarhet. Prioriteringen bygger på konsekvenser i en lokal kopia med påhittade uppgifter. Förekomst i drift är okänd.

## Resultat och avgränsning

**823 riktade steg gav 653 godkända, 164 avvikande och 6 blockerade utfall.** De innehåller 410 HTTP-svar på 94 metod- och vägkombinationer, däribland 16 svar med status 500. Femte omgången tillförde 50 tidigare omätta kombinationer. Totalt har 398 av 636 svar, varav 310 har minst ett jämfört villkor. 88 har enbart svar och 238 saknar riktat svar. Ett rätt avslag kan vara godkänt. Ett lyckat svar kan innehålla felaktiga belopp.

| Provserie | Godkända | Avviker | Blockerade | Vad serien följer |
|---|---:|---:|---:|---|
| BANKING | 114 | 19 | 0 | Bankrader, historik, gruppbokning, fakturamatchning och avstämning |
| SUPPLIER | 33 | 9 | 0 | Registrering, attest, kredit, återföring och radering |
| TRANSFERS | 26 | 8 | 0 | Betalfiler, urval, nedladdning och simulerade bankkvittenser |
| SALES | 70 | 12 | 0 | Utkast, schema, numrering, proforma, självfaktura och PDF |
| LEDGER | 123 | 17 | 0 | Kontoplan, manuella utkast, serier, kopiering och underlag |
| IMPORTS | 35 | 14 | 1 | Import av tre register, decimaler och SIE-mappning |
| IMPORTUI | 59 | 38 | 0 | Klick i importguiden på 1 440 och 390 pixlar |
| ASSETS | 69 | 16 | 2 | Inventarier, avskrivning, lager, avyttring och moms |
| STOCK, STOCKRETRY, STOCKTRACE | 34 | 10 | 3 | Aktiverade lagerkonton, samtidiga försök och sena svar |
| CORRECTIONS | 59 | 11 | 0 | Datumflytt, radrättelse, storno, nummerserie och rapporter |
| ARCHIVE och ESTIMATES | 25 | 7 | 0 | ZIP, register, SIE och storlekskontroll |
| CROSSCHECK | 6 | 3 | 0 | Separat avstämning av testbolaget i SQL |

Blockeringarna omfattar kundens återimport, två första lagerprov, två tidsgränser samt en stoppmarkering vid avvikande antal lagerbokningar. STOCKRETRY-014 är den sista markeringen i omprovet. Lagerbokning efter aktivering och ett nytt separat samtidighetsprov redovisas under F67. Guidens fysiska inventering efter förkontroll återstår.

**Slutavstämning.** Testbolag A hade 100 229 bokförda och vända verifikationer med 300 605 rader. Debet och kredit var vardera 16 358 943,51 kr. Ingen av dessa verifikationer var obalanserad, hade dubbelt nummer i samma serie och period eller låg utanför sin period. I hela labbet fanns 100 235 sådana verifikationer och 300 619 rader. Siffrorna omfattar även förberedelser och omprov. CROSSCHECK-006–008 fann två registreringar utan leverantörsfaktura med −400 kr på 2440, sex bankrader där direktlänk och grupplänk pekade på olika bokförda verifikationer samt sex matchade betalningar med tom företagsstatus. De sex bankraderna gav totalt 307 910 kr i utflöde mot 615 820 kr på 1930 i de berörda verifikationerna. Dessa antal inkluderar omkörningar. De ska inte läggas till beloppen för enskilda fall nedan.

Följ upp motsvarande avvikelser i en skrivskyddad avstämning av den anslutna driftsmiljön när rätt projekt blir tillgängligt. Utred varje rad med ekonomiansvarig. Radera aldrig bokförda verifikationer för att få avstämningen att gå ihop.

## Bank, avstämning och leverantörsskulder

### F46 · P0 · Samlingsbokning kan bokföras igen

BANKING-037–065. Samla två köp på 63 870,33 och 63 871,67 kr. Databasen fördelade båda till en verifikation. Ny samlingsbokning stoppades med 409. Trots det visade avstämningen noll matchade bankrader, två öppna och en öppen huvudboksrad. I historiken på 1 440 och 390 pixlar stod det **Ej bokförd** med två aktiva Bokför. Ett klick öppnade formuläret. Provet slutförde ombokningen genom de två ordinarie API-vägarna för direktbokning respektive kategorisering. Båda gav 200 och nya verifikationer. Utflödet på konto 1930 blev **255 484 kr för 127 742 kr**.

Samma statusfel syntes när två inbetalningar länkades till en befintlig verifikation. Ombokningen provades enbart för den nya samlingsverifikationen. [Samlingsfunktionen](../../../supabase/migrations/20260602121000_bulk_book_round2_fixes.sql#L196) lagrar fördelningar i transaction_voucher_links. [Bokför](../../../app/api/transactions/%5Bid%5D/book/route.ts#L39), [kategorisering](../../../app/api/transactions/%5Bid%5D/categorize/route.ts#L125), [avstämning](../../../lib/reconciliation/bank-reconciliation.ts#L459) och [historik](../../../components/transactions/TransactionHistoryList.tsx#L232) förlitar sig på direktlänken.

**Rätta och prova om.** Kontrollera samtliga aktiva fördelningar och direktlänkar under samma databaslås innan en bokning skapas. Använd samma beräkning i historik och avstämning. Prova även två samtidiga klick, befintlig länk, delad fördelning, upplöst länk och storno. Kräv en affärshändelse per faktiskt belopp. Stäm av tidigare dubbla länkar manuellt före eventuell rättelse med spårbart storno.

### F47 · P0 · Direktbokning godtar fel bankbelopp

BANKING-066–068. Ett separat köp på 63 890 kr fick en balanserad verifikation med 63 891 kr på bankkontot. HTTP 200 och SQL bekräftar att den bokfördes. [Direktbokningen](../../../app/api/transactions/%5Bid%5D/book/route.ts#L46) skickar de angivna raderna till bokföringsmotorn. Jämför nettot på rätt bankkonto, tecken och valuta med den valda bankraden före bokning. Prova även avvikelse med ett öre, avgift, delning och utländsk valuta.

### F48 · P1 · Betalda fakturor återkommer i Att bokföra

BANKING-077, 083, 097 och 132–133. Två inbetalningar och en leverantörsbetalning gav rätt restbelopp och verifikationslänkar. Alla tre återkom i **Att bokföra**. SQL visade tomt is_business. Se [betalningsfunktionen](../../../supabase/migrations/20260808120000_settlement_creates_its_own_voucher.sql#L312) och [urvalet](../../../app/%28dashboard%29/transactions/page.tsx#L807). Uppdatera klassning och länkar tillsammans. Kontrollera efter omladdning, delbetalning, slutbetalning och återföring. Inget andra betalningsförsök gjordes här.

### F49 · P0 · Ta bort lämnar en bokförd skuld utan faktura

SUPPLIER-001–008 och 035–042. Testbolaget använder fakturametoden. En registrerad faktura på 160 kr plus 40 kr i moms fick automatiskt en bokförd verifikation. Knappen **Ta bort** och bekräftelse gav 200. Både fakturan och dess två rader försvann. SQL visade fortfarande −200 kr på 2440, +40 på 2641 och +160 på 6110. Det går därmed inte längre att förklara skulden med leverantörsreskontran.

[Raderingen](../../../app/api/supplier-invoices/%5Bid%5D/route.ts#L80) läser länken men kontrollerar främst status och kreditnotor. Spärra borttagning när registrering redan bokförts. Erbjud atomisk makulering med bevarat underlag, motbokning och spår. Kontrollera även att ett avbrutet försök lämnar alla rader intakta. Kräv samma belopp i reskontra, momsrapport och huvudbok vid återläsning.

### F50 · P1 · Ändring kringgår kontroller för OCR och datum

SUPPLIER-004–006 och 036–039. Vid registrering avvisades upprepat nummer och samma OCR med extra mellanrum. Vid redigering kunde två aktiva skulder till samma leverantör få identisk OCR. Fakturadatum kunde också flyttas från 10 december till 30 november medan verifikationen stod kvar i december. [Skapa](../../../app/api/supplier-invoices/route.ts#L86) och [ändra](../../../app/api/supplier-invoices/%5Bid%5D/route.ts#L45) behöver gemensam normalisering och dubblettkontroll. Bestäm tillåtna datumskillnader, visa båda datumen och kräv spårbar rättelse vid periodbyte.

### F51 · P2 · Kreditnotan leder till fel adress

SUPPLIER-009–034. Kreditering gick att ångra trots varning om motsatsen. API:t gav en lista medan [detaljvyn](../../../app/%28dashboard%29/supplier-invoices/%5Bid%5D/page.tsx#L537) väntade ett objekt. Länken slutade på /undefined. Med originalet öppnat direkt kunde två omgångar krediteras och ångras med rätt belopp. Fem verifikationer återställde ursprungsskulden. Upprepad ångring gav ingen ny bokning. Rätta relationens form, länken och dialogtexten. Följ länken i båda riktningar i omprovet.

## Betalfil och kvittens

### F52 · P1 · Filstatus kan bli slutbetald på okänd rad

TRANSFERS-017–030. Ett simulerat pain.002 med fel fil-id avvisades. Omvänd ordning på två kända rader och upprepad kvittens fungerade. Ett senare inläst PDNG kunde däremot återställa en redan avräknad rad till väntande. Filen fick sedan status settled av en kvittens med rätt fil-id men en enda okänd betalningsreferens och ingen gruppstatus. Varken skulderna eller bokföringen ändrades. Proven simulerar ankomstordning, ingen tidsstämpel från en riktig bank har verifierats.

[Inläsningen](../../../lib/payments/pain002-parser.ts#L109) räknar gruppstatus före [matchningen](../../../app/api/payment-initiations/%5Bid%5D/status-report/route.ts#L71). Matcha först. Separera okända referenser, tillåt bara giltiga statusövergångar och räkna gruppen från samtliga matchade betalningar. Kräv samma utfall vid omkastade, ofullständiga och upprepade kvittenser.

### F53 · P1 · Urvalet i Att betala skiljer sig från filen

TRANSFERS-001–016 och 031–034. Ett separat bolag hade fem testfakturor. En delbetald skuld på 200 kr med 75 betalda saknades i [flikens urval](../../../app/api/supplier-invoices/route.ts#L33). Nedladdad fil innehöll korrekt 125 kr i rest och en annan faktura på 125,25 kr. Kontrollsumman var 250,25 kr. Webbläsarens fil, API och databas stämde byte för byte. EUR, redan betald och oattesterad ingick inte.

Ett uttryckligt urval med en betald och en betalbar rad exporterade en utan varning. Det kan vara avsiktlig filtrering. Redovisa varje bortvald rad, kvarstående skuld och kontrollsumma före hämtning. Den 32 december gav 500 i [filskapandet](../../../app/api/supplier-invoices/payment-file/route.ts#L34). Validera kalenderdatum före generering. Den synliga vägen för att läsa in kvittens behöver också verifieras. Kvittensprovet använde API. Inga bankanrop gjordes.

## Import och register

### F54 · P0 · Decimalkomma döljer differens och ändrar pris, enhet och moms

IMPORTS-014–026 och 034–041, IMPORTUI-003–008, 018–026, 053–058 och 068–076. I en CSV-fil med semikolon fick konto 1930 saldot 123,45 och 2440 saldot −123,99. Både dator och mobil visade **123,00 mot 123,00, Balanserar och aktiv Bokför**. Differensen på 54 öre försvann. Testet stannade före bokföring. Noll anrop till bokföring av ingående balanser. Även en balanserad fil med 45 öre på båda sidor tappade örena utan varning.

Vid artikelimport via API blev 123,45 kr, st och 12 procent i databasen **123 kr, enhet 45 och 25 procent**. För 0,99 fick förhandsgranskningen noll kr, enhet 99 och 25 procent. Den raden markerades giltig med en varning. Citattecken runt decimalvärdet gav rätt resultat i jämförelsefilerna.

[CSV-läsaren](../../../lib/import/shared/workbook-reader.ts#L36) delar på komma, semikolon och tabb samtidigt. Välj ett avgränsningstecken per fil och blockera rader med fel antal fält. Verifiera heltal, minustecken, citattecken och decimaler innan värden konverteras. Kräv samma belopp i källfil, förhandsvisning, SQL och export. Kontrollera redan importerade priser och öppningsbalanser mot källfiler innan de används.

### F55 · P1 · Tillbaka förlorar rättelser och fel adress kan importeras

IMPORTUI-002, 009–017, 028–043, 052, 059–067 och 079–087. Vid manuell korrigering visades 123,45 på båda sidor i periodsteget. **Tillbaka** återställde 123. När endast en sida korrigerades fungerade spärr och avrundningsrad på 2099. [Guiden](../../../app/%28dashboard%29/import/page.tsx#L1019) behöver behålla det redigerade tillståndet. Gör också Välj fil nåbar i tabbsekvensen.

För leverantören blev gatuadressen Gatan 1, bv uppdelad och orten blev bv i stället för Malmö. Tre rubriker men fyra värden gjorde den riktiga orten otillgänglig i [kolumnvalet](../../../components/import/RegisterColumnMappingStep.tsx#L35). [Slutgranskningen](../../../components/import/SuppliersEditStep.tsx#L111) visade varken adress eller ort. Importera förblev aktiv efter tömt namn. Den genomförda importen med ifyllt namn visade framgång trots fel ort i API och SQL. Prova obligatoriska fält på nytt efter varje redigering och visa alla importerade värden innan sparande. Testleverantören togs bort och kontrollerades i SQL.

### F56 · P1 · SIE-mappning bekräftas utan sparat resultat

IMPORTS-042–050 och CROSSCHECK-009. POST gav 200 och success. Direkt efteråt saknades mappningen i både SQL och GET. PUT med korrekt målkonto sparade däremot 2440 och riktad borttagning återställde antalet. Ogiltigt tvåsiffrigt mål gav 500. [Massparandet](../../../lib/import/sie-import.ts#L1132) lämnar utanför det obligatoriska användarfältet och ignorerar felet från upsert. [Enskild ändring](../../../app/api/import/sie/mappings/route.ts#L50) fyller i fältet. Kontrollera antalet lagrade rader, hantera fel per omgång, returnera valideringsfel för ogiltig inmatning och läs tillbaka även efter ny session.

### F57 · P1 · Kundimporten stannar efter godkänd förhandsgranskning

IMPORTS-027–033. Giltig CSV gav en kundrad men verkställandet svarade 500 och SQL visade noll kunder med testnyckeln. Återimport var därmed blockerad. [Kundimporten](../../../app/api/import/customers/execute/route.ts#L60) använder bland annat address_line2 och default_payment_terms som i F01. Kontrollera samma fält i alla kundvägar mot aktuellt schema. Leverantörsimport med enkla data klarade ny post, dubblett med ändrat skiftläge, hoppa över, uppdatera och två upprepade rader.

## Verifikationer, konton och rättelser

### F58 · P1 · Kopiering och radrättelse tappar konteringsuppgifter

LEDGER-121–126. Från en verifikation med 10 EUR och kurs 12,345 gav **Kopiera → Spara som utkast** rätt 123,45 SEK men tappade kostnadsställe, projekt, skattekod, valuta, belopp i valuta och kurs. CORRECTIONS-025–026, 040–041 och 061–062. En datumflytt mellan öppna år bevarade uppgifterna. I **Rätta rader** räckte det att ändra ett kostnadskonto för att även en orörd motrad skulle förlora projekt, kostnadsställe och valuta med belopp och kurs. Momskoden på kostnadsraden försvann.

[Kopiera](../../../app/%28dashboard%29/bookkeeping/page.tsx#L79) och [radrättelsen](../../../components/bookkeeping/CorrectionEntryDialog.tsx#L65) överför ett urval av fälten. Bevara samtliga relevanta värden på orörda rader. Visa explicit vilka fält som måste omprövas för ett nytt konto. Jämför på radnivå i formulär, revisionslogg, SQL och SIE. En separat läsning av två provserier i SIE 2026 visade dimensioner på fyra av åtta transaktionsrader per serie, i enlighet med förlusten i SQL.

### F59 · P1 · Kontosumman visar minus efter nollställning

CORRECTIONS-031, 046, 055–058 och 063. Efter byte av konto och storno visade account-totals −125 kr på vart och ett av två nollställda kostnadskonton. SQL, huvudbok och saldon gav noll. Felet syntes också per månad. [Summan](../../../app/api/bookkeeping/account-totals/route.ts#L25) filtrerar på posted och tappar det vända originalet. Följ [huvudbokens urval](../../../lib/reports/general-ledger.ts#L103) och rätta även avkortningen i F12. Prova flytt över månad och år med samtliga rapporter. Felet är bekräftat i API. Vilka skärmbilder som använder totalsumman återstår att fastställa.

### F60 · P1 · Avbrutet konto och sent svar kan ändra nästa registrering

LEDGER-007, 011, 017, 028–029 och 048. Fyll i beskrivning, SRU och moms, avbryt och skapa ett annat konto. Alla tre gamla värden sparades i SQL. Inaktiva egna konton försvann från listan. Ett inaktivt BAS-konto visades dessutom som Aktiverat. Återaktivering via API fungerade. Nollställ hela [kontodialogen](../../../components/bookkeeping/AddAccountDialog.tsx#L49) och gör inaktiva konton sökbara i [kontoplanen](../../../components/bookkeeping/ChartOfAccountsManager.tsx#L531).

När inställningssvaret fördröjdes 1,8 sekunder ersattes manuellt vald serie Z av standardserien. Låt [formuläret](../../../components/bookkeeping/JournalEntryForm.tsx#L170) sätta standard endast fram till första manuella valet. Kontrollera faktiskt sparad serie. LEDGER-086–087 bekräftar även F04 med sidstorlek ett.

### F61 · P1 · Utkast blir obalanserat vid avrundning

LEDGER-129–130 och CORRECTIONS-064–070. Två debetrader på 5,005 och kredit 10,01 gav 200 för utkast och lagrade 10,02 mot 10,01. [Motorn](../../../lib/bookkeeping/engine.ts#L35) jämför totalbelopp före radvis avrundning. Databasen stoppade bokföring utan nummerförlust men användaren fick 500. Validera decimalantal eller runda med roundOre per rad före summering och lämna ett begripligt fel. CORRECTIONS-010 och 048–060 visar även 500 vid upprepad bokföring, men samtidiga storno gav ett 200 och ett 409, exakt en motbokning och obrutna nummerserier.

### F62 · P2 · Otydliga svar på borttagna poster och underlagskrav

LEDGER-037, 069, 097, 108 och 119. Uppdatering av raderat konto gav 500. [Anteckning efter radering](../../../app/api/bookkeeping/journal-entries/%5Bid%5D/notes/route.ts#L26) gav 200 utan uppdaterad rad. Kontospärren beskrev utkast som bokförda verifikationer. Två anteckningsknappar saknade tillgängligt namn. Rätta svar vid noll ändrade rader, skilj utkast från bokfört och namnge knapparna. Bestäm också om undantag från underlagskrav får sparas i utkast. Enskilt anrop gjorde det medan gruppflödet och dess förhandsgranskning hoppade över.

## Försäljning

### F63 · P1 · Omvandlad proforma förlorar moms, kontering och varuuppgifter

SALES-068–074. Efter omvandling gav API 200. SQL visade **112 kr totalt, 0 kr kvar** i det nya utkastet före sändning. Varuförsäljning blev tjänst och leveransdatum försvann. Raden med 12 procent moms, 12 kr moms och konto 3001 blev 25 procent, noll och saknat konto. Det framgår inte om restbeloppet skulle räknas om vid sändning. Ingen sådan sändning gjordes.

[Omvandlingen](../../../app/api/invoices/%5Bid%5D/convert/route.ts#L59) kopierar en del av fälten. Använd samma validering och beräkning som för ordinarie fakturor. Avstäm huvud och rader före och efter omvandling, PDF, numrering och betalning. Prova blandad moms, utländsk valuta, upprepad omvandling och avbrott mellan sparande av huvud och rader.

### F64 · P1 · Utkast kan inte uppdateras från editorn och självfaktura hittar inte kunden

SALES-026–031, 049–055 och 078–082 fördjupar F01–02. Ändring med aktivt intäktskonto och utelämnad öresavrundning gav rätt värden i SQL. Samma prov med ore_rounding gav 500. [Editorn](../../../components/invoices/InvoiceEditor.tsx#L980) inkluderar fältet som saknas i labbet. Knappen visade save_changes. Ett konto utanför kontoplanen gav också 500 i stället för valideringsfel. [Självfakturering](../../../app/api/invoices/self-billed/route.ts#L67) returnerade 404 för en befintlig kund när uppslaget begärde det saknade vat_number_validated. Skilj databasfel från saknad kund, samordna fält och verifiera omräkning och omläsning i samma webbläsarflöde.

Återkommande schema klarade skapa, pausa, avbryta, redigera, ladda om, aktivera och ta bort. PDF-förhandsvisningar, inklusive proforma, följesedel och blandad moms, gick att läsa. Numrering utan sändning och makulering provades med förberedda utkast. Schemalagd leverans och mottagarkvittens återstår.

## Inventarier och lager

### F65 · P0 · Avyttring bokförs före inköp och avskrivning föreslås före inköpsåret

ASSETS-034, 037, 040 och 055–056. Ett köp daterat 1 september 2026 på 49 300 kr kunde avyttras den 31 augusti. SQL bekräftade försäljningsverifikationen. En separat inventarie på 60 000 kr köpt 1 januari 2025 gav redan 2024 avskrivningsförslag på 18 000 kr enligt 30-procentsregeln och 12 000 kr med respektive 20-procentsregeln och den provade restvärdesmetoden. Linjär metod gav noll. Förslagen före inköpsåret bokfördes aldrig.

Kräv att [avyttringen](../../../lib/bokslut/assets/asset-service.ts#L428) sker tidigast på anskaffningsdagen och att [avskrivningsmotorn](../../../lib/bokslut/assets/depreciation-engine.ts#L78) kontrollerar anskaffningsåret för alla metoder. Pröva dagen före, på dagen och efter, även vid brutet år och redan avyttrad tillgång. Avvisa för högt restvärde. ASSETS-014 och 022 sparade 61 001 kr vid inköpspris 61 000.

### F66 · P1 · Svensk decimal kan visa försäljningspris noll

ASSETS-060–061 och 073–084. [Avyttringsformuläret](../../../app/%28dashboard%29/assets/%5Bid%5D/dispose/page.tsx#L133) föreslog svenskt talformat men 67500,00 visade noll brutto och moms med aktiv Avyttra. Ingen försäljning till noll slutfördes. Med punkt visades rätt moms. Den genomförda försäljningen gav +67 500 på 1930, −54 000 på 1220 och −13 500 på 2611. Ett nytt försök gav 500 men bara en verifikation. Jämkning gick tillbaka till På. Valet Byggnad saknade [inmatning](../../../components/bookkeeping/assets/CreateAssetDialog.tsx#L235) för [obligatorisk värdefördelning](../../../lib/bokslut/assets/property-rules.ts#L61) och Spara gav 400.

Använd en gemensam svensk beloppsläsare, blockera ogiltig text och visa belopp och moms före bekräftelse. Gör regelstyrda val tydliga och byggnadsfälten tillgängliga. ASSETS-020, 042 och 047–051 gav även 500 vid ogiltigt kalenderdatum, kontokonflikt och upprepat sparande av avskrivningsförslag. Föregående förslag på 12 000 kr fanns kvar. Inget bokslut slutfördes.

### F67 · P0 · Äldre lagerinventering kan skriva över nyare rättelse

ASSETS-001–012 och 087. Felaktiga värden och saknade konton gav valideringsfel utan ny verifikation. Guiden stannade vid bokslutets förkontroll. Efter separat aktivering av 1460 och 4960 via API visade STOCK-001–014 lägsta värdet 950, omförsök utan dubbelbokning, justering till 970 enligt 97-procentsregeln och nedskrivning till noll. Beloppen kontrollerades i SQL och vid omläsning.

STOCK-015–020. Två samtidiga anrop från noll till 950 gav en ny bokning, ett uteblivet svar efter 90 sekunder och ett då kvarliggande utkast. Efter drygt fem minuter var det utkastet avbrutet. STOCKRETRY-001–014 började med ett öppet utkast. Ett nytt anrop överskred tidsgränsen men bokfördes senare. Två par samtidiga anrop från 950 till 900 och tillbaka till 950 gav fyra bokningar i stället för två. Slutbeloppet stämde ändå. Utfallet −1 i steg 012 avser förändringen i antalet öppna utkast.

**STOCKTRACE-005–013 isolerar konsekvensen.** Från 950 kr startades två likadana inventeringar till 920. När SQL visade 920 startades en enda rättelse tillbaka till 950. Den gav 201 innan den andra ursprungliga begäran besvarades. Alla tre anrop gav 201. Verifikationerna i nummerordning ändrade 1460 med −30, +30 och −30. Trots att det senast inmatade värdet var 950 visade både SQL och API **920 kr**. Det är den sist inskickade inventeringen som är facit i detta prov. Det sist anlända svaret hörde till ett tidigare försök. I [SQL-spåret](underlag/flode-kontroll.txt) skapades utkastet för A12 före A11 men bokfördes 75 ms efter A11.

Den [befintliga kontrollen](../../../supabase/migrations/20260925132000_commit_inventory_adjustment.sql#L95) jämför belopp. När samma saldo återkommer kan en äldre beräkning se giltig ut igen. Kontrollera även versionsnummer för lagerrörelserna och låt identiska omförsök dela en operationsnyckel. Kontrollera [hantering av konflikt och bortstädning](../../../lib/bokslut/inventory/book-inventory-adjustment.ts#L99) i samma databasoperation. Kräv ett tydligt svar till båda användarna, exakt en verifikation för ändringen och inga kvarvarande utkast. Verifiera även att inventeringskortet nås efter godkänd förkontroll.

## Arkiv och svarstider

### F68 · P0 · Fullständigt arkiv ger HTTP 200 med fyra trasiga register

ARCHIVE-001–029. I det lilla testbolaget öppnades ZIP-arkivet, filkontrollen passerade och tre SIE-verifikationer över två år stämde mot SQL. Men **fyra av 14 registerfiler** innehöll felobjekt i stället för listor. Två banktransaktioner, en kundfakturarad, en leverantörsfakturarad och en kvittorad gick inte att återläsa från respektive fil. En separat periodexport innehöll som avsett en SIE med två verifikationer, rapporter och revisionsfiler. Båda kördes utan dokumentlagring.

[Registerexporten](../../../lib/reports/full-archive-export.ts#L669) sorterar banktransaktioner på booking_date där labbschemat har date. Den filtrerar tre radtabeller på company_id som saknas direkt på raderna och lägger fel i ZIP-filen. Läs rader genom bolagets huvudposter, använd stabil sortering och avbryt eller märk arkivet tydligt som ofullständigt. Kräv avstämning av radantal, relationer och belopp samt återläsning i tomt testbolag före eventuell radering av källan. De tidigare godkända PostgreSQL-återläsningarna gäller andra säkerhetskopior.

### F69 · P1 · Storlekskontrollen stoppar arkiv för stort år

ESTIMATES-001–003. I det stora testbolaget gav uppskattningen för 2026 svar på 283 ms. För 2025 med 100 000 verifikationer gav båda försöken **500 efter 17,60 respektive 12,83 sekunder**. Ingen ZIP begärdes för det stora året. [Storlekskontrollen](../../../lib/reports/full-archive-export.ts#L207) läser alla id:n och skickar dem vidare i ett enda filter. Exakt felgräns är inte fastställd. Ersätt med summering i databasen per företag och period. Kontrollera även att dokumentantal och storlek stämmer över 1 000 dokument.

I en separat kontroll av rättelser tog SIE för 2024 cirka 0,40 s och för 2026 med ett stort jämförelseår 110,92 s. Dessa enskilda läsningar hade olika datamängder. De ingår inte i tabellen över riktade steg. Följ upp med upprepade prov på samma underlag, mät tid per databasfråga och testa att avbruten export kan återupptas.

### F70 · P1 · Blandat byråarbete ger långa väntetider

[Samtliga mätningar](underlag/flode-last.tsv). Fem lika stora grupper hämtade var sin lista samtidigt. Ett inloggat konto per anrop. Inloggning och utloggning ingår inte i tiderna. Fyra API-listor jämfördes med bolagets SQL-poster. Verifikationsprovet hämtade tio unika rader och kontrollerade periodens totalantal. Byråsidan kontrollerades mot 100 tabellrader, rubrik och kända kundbolag. Alla 415 svar hade förväntat innehåll. Lastproven räknas separat från de riktade stegen.

| Samtidiga konton | Kundfakturor | Leverantörsfakturor | Kontoplan | Verifikationer | Kundbolag |
|---|---:|---:|---:|---:|---:|
| 50 | 1 945 | 1 917 | 1 685 | 2 138 | 3 417 |
| 100 | 4 380 | 4 370 | 4 599 | 4 693 | 5 446 |
| 250 | 9 225 | 9 224 | 9 208 | 9 252 | 15 782 |

Tabellen visar p95 i ms, en omgång per nivå och 10, 20 respektive 50 observationer per uppgift. Vid 250 stod 50 konton för byrålistan, jämfört med alla 250 i F17. Det går därför inte att härleda en förbättring från tidsskillnaden. Mät separat kötid, behörighetsuppslag, databas, datamängd och serverrendering. Pröva mindre listurval och sidindelning med oförändrade krav på sökning och totalsummor. Kör därefter flera omgångar med läsning och skrivning i en driftslik miljö.
