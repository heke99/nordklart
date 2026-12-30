# Knappar, arbetsflöden och svarstider

**26 december 2026 · Tredje provomgången på 1b1bee5**

**Avvakta med godkännande.** Huvudboken visade ett enda konto men Excel-filen innehöll 16. Vägen från kvitto till privat utlägg tappade förvalet. De tidigare stoppen för registrering, kund och fakturautkast samt felaktig delbetalning kvarstår som högsta prioritet. [Grundfynd F01–09](fynd.md) och [fördjupning F10–17](fortsatt.md) beskriver dem.

[Sök i resultaten](underlag/index.html) · [461 riktade UI-prov](underlag/ui-klick.tsv) · [Visade knappar, länkar och fält](underlag/ui-reglage.tsv) · [Alla vyer](underlag/ui-vyer.tsv) · [Flödesmatris](matris.md)

## Resultat och avgränsning

| Prov | Godkända | Avvikelser | Blockerade | Vad som faktiskt kontrollerades |
|---|---:|---:|---:|---|
| NAV | 160 | 14 | 0 | Publika länkar, prisval, sidomeny, sökkommandon, mobil och inställningar |
| REG | 79 | 12 | 1 | Kunder, leverantörer, artiklar och faktura från lista till försök att spara |
| EK | 71 | 11 | 1 | Verifikationer, kontoplan, rapporter, bank och matchning |
| UI | 22 | 4 | 0 | Lön, kvitton, utlägg och avyttringsvy |
| BY | 10 | 0 | 0 | Konsult, 100 kundbolag, två flikar och två byten efter första valet |
| IBAN | 5 | 1 | 0 | Riktat omprov av REG022, banklista, internationella fält och avbryt |
| FAQ | 8 | 0 | 0 | Flikval i aktiv dialog, adress, innehåll och Escape på två bredder |
| VAL | 62 | 0 | 0 | Hjälp, åtta vägar till formulär med avbryt och datumval i fyra rapporter |
| **Summa** | **417** | **42** | **2** | **461 steg** |

[Navigering](underlag/ui-navigation.tsv) · [Register och faktura](underlag/ui-register.tsv) · [Ekonomi](underlag/ui-ekonomi.tsv)

En rad kan vara en avläsning, flera klick eller en kontroll mot databasen. Samma fel kan ge flera avvikelser. REG022 står kvar som blockerat i ursprungsprovet. IBAN-01–06 förklarar hindret och visar en fungerande väg. EKB-01 avbröts efter drygt fem minuter. Åtta tidigare tidsgränser i navigeringen gick igenom vid omprov. En öppnad skatteinställning kan samtidigt ha ett misslyckat leverantörsanrop.

### Så långt räcker underlaget för knapparna

- **352 mätningar.** 151 sidmallar med ytterligare rapportvarianter och nio läsarvyer gav 176 kombinationer per bredd i Chromium. Vid både 1 440 och 390 px blev 142 öppnade, 25 omdirigerade och nio externa dokumentationsmål registrerade utan vidare besök. Testroller var besökare, ny användare, ägare, läsare och plattformsadministratör. Konsulten har egna riktade prov. [74 omprov](underlag/ui-omprov.tsv) ersätter den första mätningen för samma vy, roll och bredd.
- **16 696 förekomster** i det renderade gränssnittet, inklusive 1 556 med typen button och 14 381 länkar. Listor, samma meny på flera sidor och två bredder ger upprepningar. Tabellen grupperar likadana reglage och visar antalet. De [3 130 interaktiva kodställena](underlag/kontroller.tsv) är en annan enhet. De går inte att använda som nämnare för klicktäckning.
- **281 prov av [flikar och menyer](underlag/ui-menyer.tsv).** 160 väljare, 54 flikar, 35 menyer och 32 expanderbara rader. 279 gav väntat öppet eller valt läge. Båda tidsgränserna gällde FAQ. Efter valet Kompetens öppnades en inställningsdialog över helsidan. I den synliga dialogen fungerade FAQ och Minne. Escape återgick till den tidigare lönevyn. Dessa prov kontrollerar öppning och val. Varje underalternativ och efterföljande lagring behöver egna prov.
- **Begränsningar.** OPEN anger att sidan gick att mäta. Nätverket hann inte bli stilla inom mätfönstret i 60 fall. Tomma, skyddade och villkorade lägen kan därför sakna reglage. En ogiltig inbjudan och en omdirigering efter inloggning är egna testfall. Det går inte att intyga samtliga kombinationer av roll, bolag, period, tillägg och dataläge. Sök på en vy i både Visade reglage och Riktade UI-prov. Tomt klickfält i reglaget betyder att flik- och menyprovet saknar utfall för just det reglaget.

## F18 · P1 · Huvudbokens Excel-fil innehåller fler konton än vyn

**Återskapa med EKR-07–10.** Öppna resultatrapport 2026, tryck på 3001 och kontrollera att huvudbokens båda gränser visar 3001. Vyn visade ett konto. Välj Exportera och Ladda ner Excel. Kolumn A innehöll 16 konton, bland annat 1930. Filen kan därmed lämna ut fler konton från det egna bolaget än användaren avsett att dela. Ingen fil skickades externt.

**Isolering.** [Direkta exportprov](underlag/ui-kontrollprov.tsv) med gränserna 3001–3001 gav bara konto 3001 med 127 periodrader. 1930–1930 gav bara 1930 med 134 rader. 9999–9999 gav ingen kontorad. Utan gränser återkom alla 16 konton. Konto, antal rader, debet och kredit per konto stämde mot SQL i samtliga fyra filer. Ingående och utgående summeringsrader ingår inte i radantalet.

**Rätta och verifiera.** [Exportlänken](../../../components/reports/views/index.tsx#L1901) skickar bara period. [Excel-rutten](../../../app/api/reports/general-ledger/xlsx/route.ts#L36) stöder redan account_from och account_to. Bind exporten till det senast tillämpade intervallet. Behåll filtren när 9999 ger en tom lista. [Tidig retur](../../../components/reports/views/index.tsx#L1889) dolde båda fälten. Testa också nya ännu ej tillämpade inmatningar, ensidig gräns, inläsning, periodbyte och återställning. Kontrollera filens innehåll. För effektivitet bör även [hämtningen](../../../lib/reports/general-ledger.ts#L90) kunna begränsa konton före gruppering. Behåll ingående saldon och rättelser.

## F19 · P1 · Kvitto och privat utlägg leder fel

| Val från Kvitton | Observerat i UI-19–23 | Åtgärd och omprov |
|---|---|---|
| Ladda upp kvitto | /import öppnades. Importfliken saknade val för kvitto, underlag eller dokumentinkorg. | Koppla [knappen](../../../app/(dashboard)/receipts/page.tsx#L15) till [dokumentinkorgens uppladdning](../../../components/extensions/general/InvoiceInboxWorkspace.tsx#L448). Kontrollera avbruten fil, omförsök och en enda dokumentkoppling i testlagring. |
| Öppna underlag | Dokumentinkorgen öppnades med rätt rubrik. | Följ filen från inkorg till verifikation med kontrollerat arkiv. |
| Skapa utlägg | [Omdirigeringen](../../../app/(dashboard)/expenses/new/page.tsx#L13) satte paid_with_private_funds=true. Kryssrutan var avmarkerad. Efter manuellt val visades Registrera utlägg. | [Formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx#L247) läser inbox_item_id och [startar med false](../../../app/(dashboard)/supplier-invoices/new/page.tsx#L317). Hantera förvalet uttryckligen. Prova vanlig leverantörsfaktura och privat utlägg sida vid sida i AB och enskild firma. Stäm av motkonto, moms och kvitto. |
| Öppna bolagskontroll | Vanlig ägare ser en länk avsedd för superadmin. Länken går mot plattformen och omdirigeras vidare. | Visa valet för rätt roll eller förklara begränsningen före klick. Testet avser synlighet. |

Inget utlägg godkändes i detta prov. Felkontering av ett färdigt utlägg har därmed inte visats.

## F20 · P1 · En valfri leverantörsuppgift stoppar sparandet

REG057–060 visade två fält märkta Standardkonto. Det andra gäller valuta. Tomt standardkonto gav HTTP 400, öppen dialog och noll sparade leverantörer. När konto 6110 angavs blev svaret 200. [Formuläret](../../../components/suppliers/SupplierForm.tsx#L77) använder tom sträng. [API-schemat](../../../lib/api/schemas.ts#L611) accepterar utelämnat värde eller konto. Skilj i kontraktet mellan att utelämna och att uttryckligen rensa. Ge [valutafältet](../../../components/suppliers/SupplierForm.tsx#L246) rätt etikett. Prova skapa, ändra, rensa och läsa om med både giltigt och ogiltigt konto.

## F21 · P1 · Historiken blockerar bankavstämningens datumfält

EKB-01 visade laddningsläge utan något synligt datumfält efter 324 678 ms under samtidig labbtrafik. [Bankvyn](../../../components/reports/BankReconciliationView.tsx#L247) inväntar fyra anrop och [laddningsläget](../../../components/reports/BankReconciliationView.tsx#L553) ersätter filtren. Från-datum saknas vid start. [Statusberäkningen](../../../lib/reconciliation/bank-reconciliation.ts#L389) läser historiken i [sekventiella sidor om 1 000](../../../lib/supabase/fetch-all.ts#L23).

| Konto 1930 till 26 december 2026 | Valda rader | Beräknade sidor | Första sidan | Sista sidan | Enkel SQL-summa |
|---|---:|---:|---:|---:|---:|
| Hela historiken | 100 134 | 101 | 60,8 ms | 1 299,5 ms | 524,8 ms |
| Från 1 januari 2026 | 134 | 1 | 4,6 ms | 2,1 ms | 1,9 ms |

[18 lokala SQL-mätningar](underlag/ui-bank.tsv) ger medianen av tre per variant. Första och sista är samma urval när allt ryms på en sida. Listan omfattar bokförda och vända poster. Summan tar enbart bokförda. Varken nätverk, bankmatchning eller alla regler för rättelser ingår i SQL-tiderna. De kan inte förklara hela väntetiden. Med [uttryckliga datum i status-API:t](underlag/ui-kontrollprov.tsv) stämde nettot −46 000 kr och rörelsen −46 125 kr för 2026, samt 375 kr för båda från 1 augusti.

**Rätta och verifiera.** Visa datumväljaren under hämtning. Avbryt föråldrade anrop, separera summering från detaljlista och sidindela detaljer med stabil nyckel. Bevara hela historiken som val. Jämför nettot, ingående balans, rättelser, diff och omatchade rader före och efter. Mät första användbara kontroll och färdig avstämning separat, med ensam användare och blandad last. Följ även [F17](fortsatt.md).

## F22 · P1 · Aktivering av Bankgiro öppnar fel inställning

NAV-BILL-001–002, NAV-DESK-010 och NAV-MOB-017. Klick på Aktivera öppnade företagsformuläret på båda bredderna. Omladdning av exakt samma adress /settings/billing gav Bankgiro och Autogiro. [Sidomenyn](../../../components/dashboard/DashboardNav.tsx#L111) använder faktureringssidan. [Inställningsdialogen](../../../components/settings/SettingsModal.tsx#L26) faller tillbaka till företag när [sektionsregistret](../../../components/settings/sections/index.ts#L24) saknar billing.

**Rätta och verifiera.** Gör faktureringssidan nåbar direkt även via intern navigering. Prova låst och aktivt tillägg på båda bredderna. Kontrollera rubrik och innehåll efter klick, omladdning, bakåt och Escape. Testet gick fram till inställningen. Inget avtal tecknades.

## F23 · P1 · Rapporter och mobilmeny är svåra att använda med tangentbord

- **Rapporter.** EKR-01–02. Av 17 rapportval kunde inget fokuseras med Tab. [Rapportbiblioteket](../../../components/reports/ReportLibrary.tsx#L43) har klickbara rader. Använd en namngiven länk eller knapp per rapport. Testa Tab, Enter, synlig fokusmarkering och återgång till vald rad. Upprepa på inbäddade rapportlänkar.
- **Mobilmeny.** NAV-MOB-002–007. Fokus stannade utanför, kunde gå bakom menyn och återställdes inte efter stängning med kryss. Escape och tryck utanför lämnade menyn öppen. Ge [menyn](../../../components/dashboard/DashboardNav.tsx#L260) en tydlig fokusordning, stängningsvägar och återgång till öppningsknappen.
- **Namngivning.** EKK-03 och REG018 bekräftar tre reglage utan tillgängligt namn på [kontoraden](../../../components/bookkeeping/ChartOfAccountsManager.tsx#L403) och två namnlösa [ta bort-knappar](../../../app/(dashboard)/invoices/new/page.tsx#L967) när fakturan har två rader. Ange handling och rad i namnet. Markera aktivt sökresultat i [kommandomenyn](../../../components/common/CommandPalette.tsx#L174) med fokus eller aria-activedescendant.
- **Fortsatt urval.** Chromium rapporterade tomt tillgängligt namn vid 184 förekomster, varav 95 kombinationsrutor och fem av typen button. 66 gick inte att koppla till ett namn i tillgänglighetsträdet. [24 kodställen](underlag/ui-tangentbord.tsv) med onClick behöver manuell kontroll av tangentbordsstöd. Det finns möjliga alternativa länkar och ärvda egenskaper. DOM-proven är inte ett fullständigt test med extern skärmläsare.

## F24 · P1 · Saknade texter och åtgärder utanför skärmen

[Språkkontrollen](underlag/ui-texter.tsv) gick igenom 1 721 källfiler och analyserade 297 närmare. Bland 3 521 anrop med fast nyckel saknades 91 unika nycklar vid 99 kodställen i både svenska och engelska. 70 dynamiska anrop behöver egna prov. Fördelningen är 32 anrop på artikelkortet, 51 i fakturaredigeraren, 14 i periodiseringsväljaren och två i fakturadetaljen. 24 saknade nycklar syntes som text i minst en sidmätning. REG045 hittade 16 synliga nycklar vid eget besök på artikelkortet.

[Skärmbild av artikelkortet på mobil](bilder/artikel-mobil.png) · [36 mätningar vid fyra bredder](underlag/ui-mobil.tsv)

| Vy vid 390 px | Dokumentets överbredd | Reglage helt till höger om skärmen innan rullning |
|---|---:|---:|
| Artikelkort | 414 px | 2 |
| Byråns kundlista | 259 px | 100 |
| Skattekonto | 171 px | 1 |
| Plattformens bolagskort | 42 px | 1 |
| Resultatrapport | 36 px | 0 |
| Saldobalans | 19 px | 0 |
| Verifikationsdetalj | 15 px | 0 |
| Plattformens skattevy | 11 px | 0 |
| Anställda | 0 px | 0 |

Både [artikelhuvudet](../../../app/(dashboard)/articles/[id]/page.tsx#L178) och [byråtabellen](../../../app/(dashboard)/agency/clients/page.tsx#L90) har åtgärder utanför den första skärmen även vid 768 px. Samtliga nio vyer rymdes vid 1 440 px. Fyll först i översättningarna. Bryt etiketter, flytta åtgärder till egen rad och ge breda tabeller en synlig, åtkomlig rullning eller kortvy. Kontrollera sedan på svenska och engelska vid 320, 390, 768 och 1 440 px, med långa namn och zoom.

En avvikande mittpunkt betyder inte alltid att ett tryck misslyckas. Sju aktiva förekomster större än en pixel saknade träff i mitten efter automatisk rullning. På anställdsidan gick det ändå att trycka på en radbruten länk och nå rätt person. 5 612 aktiva förekomster hade minsta sidan mellan 2 och 23 hela pixlar. Många ligger i upprepade listor. Kontrollera avstånd, radbrytning och alternativa träffytor innan varje fall bedöms.

## F25 · P2 · Genvägar och formulär behöver tydligare beteende

| Prov | Utfall | Åtgärd och omprov |
|---|---|---|
| NAV-CMD-010 och 012 | Lägg till kund öppnade listan utan dialog. Visa resultaträkning öppnade biblioteket. | Knyt [kommandona](../../../components/common/CommandPalette.tsx#L40) till öppnat formulär respektive den valda rapporten. Testa med Enter och klick. |
| NAV-PUB-025 och 062 | Boka byrådemo på startsidan gick till byråregistrering. Samma text på byråsidan öppnade bokning. | Samordna [startsidan](../../../components/marketing/NordklartPublicDashboard.tsx#L339) med /boka-demo eller ändra texten så att den beskriver målet. |
| NAV-PUBM-001–006 | På 390 px saknades inloggning och produktmeny i sidhuvudet. Länken i sidfoten och Glömt lösenord fungerade. | Lägg en synlig väg till inloggning och produktval i mobilens sidhuvud. |
| REG022 och IBAN-01–06 | [Banklistan](../../../components/settings/BankNameCombobox.tsx#L148) öppnades vid fokus och täckte mitten av Internationella betalningar. Efter tryck på dialogens rubrik gick IBAN och BIC att visa och dölja. Avbryt behöll fakturaraden. | Öppna listan på aktiv begäran eller ge tydlig stängning och ledigt utrymme. Testa både mus och tangentbord utan att spara bankuppgifter. |
| FAQ-01–08 | Första flikbytet från assistentens helsida lade en dialog över sidan. FAQ-fliken fungerade sedan. Escape gick tillbaka till /salary där försöket startade. | Bestäm om [flikval](../../../components/settings/sections/AssistantSettingsContent.tsx#L21) ska byta visningssätt. Kontrollera historik och fokus efter omladdning. Inget meddelande skickades. |

## F26 · Utred före deklarationsprov · Olika SRU-koder för 1930

EKK-08 visade 7281 i Mina konton och 7212 i BAS-katalogen. Jämför [BAS](../../../lib/bookkeeping/bas-data/class-1-assets.ts#L2520) och [INK2-mappningen](../../../lib/reports/ink2/account-mappings.ts#L77). Skillnaden gäller visningen. Inget fel i en inlämnad deklaration har påvisats. Låt redovisningsansvarig bekräfta regelverk, år och eventuellt företagsval. Visa vilken källa som gäller, prova nyupplagt och befintligt konto samt jämför genererad fil mot fastställt facit.

## Tidigare fel som nu har starkare belägg

- **F01–03.** REG084 och REG089–090 gav 500 både vid skapande och ändring av kund. Vid ändring var databas och kundkort oförändrade. REG026–027 gav 500 för 125 kr i utkast, noll nya fakturor, återkoppling och bibehållna uppgifter. REG014 visade 1 000 val av 1 202 tillgängliga kunder. REG043, 062 och 085 visade utebliven träff efter omladdning för artikel, leverantör och en separat förinlagd kund.
- **F04.** EKV-08–13 gav 12 av 20 för A, 0 av 60 för B och 8 av 60 för C. [API:t](../../../app/api/bookkeeping/journal-entries/route.ts#L73) filtrerar den hämtade sidan. Även vid tomt resultat måste [serieväljaren](../../../components/bookkeeping/JournalEntryList.tsx#L222) finnas kvar. Flytta urvalet före sidindelningen och stäm av både antal och alla ID:n mot SQL.
- **F05–07.** Företagsinställningar gav 400 vid ny och redigerad faktura. Kommunlistan gav 500 och flera skatteanrop 503 i det isolerade labbet. Inställningar för API gav ett JS-fel per bredd. Se befintligt grundprov för skillnaden mellan produktfel och miljöberoenden.
- **F13.** Löneformuläret visade två identiska val för samma syntetiska person. En ny körning med en person gav 20 000 kr brutto, 6 000 kr skatt och 14 000 kr netto två gånger. Beloppen fanns kvar efter omladdning. Förhandsgranskning, övergång till granskning och återgång fungerade. Efter radering av det egna utkastet var både körningen och dess personalrader borta.

## Fungerande steg att behålla i omtestet

- VAL-01–30 kontrollerade sex kategorier och Alla mot ordlistan, öppnade och stängde 22 uppslagsord samt provade tom sökning och återställning. VAL-31–38 öppnade och avbröt formulär för byråpersonal, kundkoppling, deadlines via två ingångar, transaktion, nyckeltal, bokföringsmall och löneförmån. Ingen inbjudan eller ny kundkoppling skickades.
- VAL-39–62 jämförde datumval i resultatrapport, balansrapport, resultaträkning och balansräkning. Med 26 december 2026 som referens gav månad, föregående månad, kvartal, hittills i år och hela året rätt period, datumparametrar och HTTP 200 i samtliga fyra rapporter. Anpassat efter hela året visade 1 januari till 26 december i varje vy. Dessa prov gäller datumvalet. Belopp och export behöver stämmas av separat.
- Samtliga 22 transaktionsprov passerade. Förhandsvisningen visade 6110 debet 60, 2641 debet 15 och 1930 kredit 75. Efter avbruten matchning var bankraderna fortfarande obokförda. Även 21 detaljprov för verifikationer passerade, inklusive kopia, mallval, avbryt och varning vid saknat underlag.
- Fakturalistans åtta filter stämde mot SQL. Extra rad, borttagning, momsbyte, ROT, proforma, följesedel och växling till självfaktura gick att prova utan att bokföra. På tillgångssidan gick det att öppna och stänga en ny post och nå avyttring av en aktiv inventarie. En redan avyttrad inventarie saknade ny avyttringsknapp.
- En separat konsult fick 100 kundrader och 100 öppningsknappar. Byte mellan testkund 99, 98 och åter till 99 gav rätt namn och aktivt bolag i SQL även efter omladdning. Den andra fliken följde båda bytena. Medgivande, pågående arbete och avslut av uppdrag återstår.

## Kvar före godkännande

Börja med F01–02 och F10–11. Följ sedan de ekonomiska urvalen, kvitton, bankavstämning och registren. Prova varje rättning med samma versionsmärkta data. Kör om mobil, tangentbord och översättningar parallellt. Kontrollera [alla nio kedjor](matris.md) från början med fungerande förutsättningar. Den anslutna Supabase-listan saknade fortfarande Nordklarts projekt. Produktionsschema och data, beständig dokumentlagring samt verkliga kvittenser från externa testtjänster ingår inte i dessa lokala resultat. Inga produktändringar, publiceringar, verkliga betalningar eller externa utskick gjordes.
