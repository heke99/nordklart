# Knappar och löneunderlag

**Tionde omgången · 27 december 2026 svensk tid · Produktversion 1b1bee5**

**Avvakta med berörda lönefiler, ändringar i förmånspanelen och avyttringar av inventarier.** En tömning lämnade den tidigare mottagaren i en ny fil för 14 000 kr. I ett annat prov ändrade Enter både en redan registrerad förmån och grundlönen. Följ upp eventuella berörda personer mot godkänt löneunderlag, registrerade konton och de filer som faktiskt ska användas. Vid avyttring gav decimalkomma en förlust på 48 000 kr i stället för en försäljning till bokfört värde. Se F217. Alla belopp här är från lokala, syntetiska testfall. Ingen överföring till bank eller myndighet har gjorts.

[Prov för prov](underlag/tryck-prov.tsv) · [Knappar efter omprov](underlag/tryck-lage.tsv) · [Svar per metod](underlag/tryck-metoder.tsv) · [Öppna acceptansprov](underlag/tryck-kvar.tsv) · [Databasavstämning](underlag/tryck-kontroll.txt) · [Bytestider](underlag/tryck-tider.tsv) · [Föregående urval](knappar.md) · [Kör om](../../../tests/audit/README.md)

## Så läser du resultatet

[Knappkoderna K0001–K1801](underlag/tryck-lage.tsv) följer radordningen i [föregående knappinventering](underlag/knapp-lage.tsv). [R0001–R0306](underlag/tryck-falt.tsv) följer övriga reglage i [samma urval](underlag/fort-reglage.tsv). Sök på koden i provtabellen. Läs också stegen runt omkring för att se om till exempel en fil stämde eller en ändring överlevde omladdning. Koderna avser förekomster. Samma handling kan förekomma på flera sidor, i många tabellrader eller på två bredder.

**23 provserier gav 2 381 steg.** 2 114 godkända, 221 avvikelser och 46 blockerade försök. De 46 gäller sex K-steg och 40 R-steg. Alla kunde följas upp, även när ett omprov krävde ytterligare ett försök. De redovisas under ursprungligt utfall. Inga K- eller R-koder står kvar som blockerade i det senaste steget. Avvikelserna inkluderar upprepningar, problem med provmiljön och olika följder av samma fel. De gav tillsammans med separata mätningar 27 numrerade fynd, varav fyra P0.

Tabellen visar 131 separata HTTP-svar för 32 metoder med uppgift om metod, väg och status. Fyra försök att spara ett fakturautkast gav 500 och sex avslag i ett frånkopplat register gav förväntat 503. Sex jämförelser avvek trots 2xx. Andra svar ingår endast som värden i sammansatta webbläsarprov. Ett lyckat svar kan därför ha flera underkända följdsteg. Tangentbordsinventeringen och kostnadsmätningarna är separata underlag.

**Knappurvalet.** I 352 mätningar över 167 vyer med roller och bredder innehöll 234 mätningar av 108 vyer minst ett av de 2 107 valda reglagen. Av knapparna hade 216 redan prov för menyn, 108 riktade prov och 177 prov på radgruppsnivå. För de 617 som tidigare saknade koppling och 683 som bara hade prov med ett annat urval finns nu en ny uppföljning per förekomst.

| Senaste prov för de 1 300 knapparna | Antal | Avvikelse i det steget |
|---|---:|---:|
| Klick eller tryck | 752 | 22 |
| Öppning eller avbrytande av dialog | 267 | 0 |
| Kontroll av inaktivt läge | 216 | 0 |
| Visning, namn eller placering | 52 | 3 |
| Simulerat svar | 13 | 0 |
| Totalt | 1 300 | 25 |

Klick inkluderar programmatisk centrering av bolagsval och prov av enskilda åtgärder. Ett öppnat fönster verifierar inte att slutligt sparande, betalning eller radering fungerar. Ett godkänt klick kan följas av en misslyckad kontroll av filen eller databasen. Bara avvikelser i själva K-steget räknas i tabellen. De övriga 501 knapparna redovisas med sitt tidigare underlag och saknar nytt K-utfall.

**Övriga reglage.** 180 kombinationsrutor, 78 flikar, 38 strömbrytare och tio kryssrutor ingick över 52 vyer, med 155 förekomster vid 390 px och 151 vid 1 440 px.

De tre serierna FIELDPRESS, FIELDAGAIN och FIELDDETAIL innehåller 348 försök på R-koder. Först prövades alla 306, sedan 35 respektive sju. I senaste läget klarade 302 det avsedda momentet och fyra avvek. Av 128 menyprov avvek två före kundval, R0089 och R0097. Av 34 växlingar avvek R0004 och R0008 vid jämkning. Alla 78 flikprov, 52 prov med ändrat och återställt val och 14 simulerade avslag klarade respektive enskilt villkor. Läs även F217–219 och följdkontrollerna nedan.

- **Utskriftsinställningar.** Varje reglage gav ett simulerat avslag på direktlagring. Vid prövningen behölls tidigare läge och feltext syntes. Det visar inte att en ny avisering lästes upp efter varje val. Kontrollera också lyckad lagring och PDF efter omladdning.
- **Tillgänglighet.** [110 förekomster i 30 vyer](underlag/tryck-namn.tsv) saknade avläsbart namn i Playwrights ARIA-ögonblicksbild vid minst ett prov, däribland 96 kombinationsrutor och 14 växlar i utskriftsinställningarna. Tre koder återkom i två prov. Resultatet är en signal att följa upp med hjälpmedel. En synlig text i inventeringen kan vara själva värdet.
- **Inställningar.** Vid omprov väntade vi in räkenskapsår och laddning av stora listor. FIELDDETAIL-001 verifierade inställningsdialogens 13 val. FIELDAGAIN-020 verifierade att byte till K3 krävde bekräftelse och kunde avbrytas med oförändrat K2.
- **Assistenten.** FIELDDETAIL-002–015 nådde rätt flik och innehåll i förgrunden på båda bredderna. I fem av sex sekvenser öppnades en extra inställningsdialog vid minst ett flikbyte från helsidan. I båda proven med Minne gick Escape till Lön. Jämför [F25](granssnitt.md). Behåll helsidan vid [flikval](../../../components/settings/sections/AssistantSettingsContent.tsx#L17) och kontrollera vilken sida [stängning](../../../components/settings/SettingsModal.tsx#L35) återgår till. Ingen förlust av data påvisades i dessa steg.

**Jämförelse med första inventeringen.** I [samtliga visade reglage](underlag/ui-reglage.tsv) fanns 1 859 förekomster av de fem jämförbara typerna. När vy, roll, bredd, område, typ, text och antal jämfördes stämde 1 847 med det senare urvalet. Där tillkom 260. [Tolv saknade en exakt motsvarighet](underlag/tryck-skillnad.tsv), varav åtta knappar. Det rör bland annat ändrade antal på bank- och avvisningsflikar, föreslaget verifikationsnummer, laddningsläge samt olika lägen i inställningar. Skillnaderna bevisar inget fel i sig. Ingen identitet mellan enskilda rader med samma text förutsätts.

**Formulär utanför knappurvalet.** [Tangentbordsprovet](underlag/tryck-tab.tsv) utgick från 456 förekomster i 85 mätningar över 38 vyer. De 328 inmatningsfälten, 16 textrutorna och 44 aktiva vanliga vallistorna fick samtliga fokus med Tab. Av dessa 388 saknade 62 ett namn i Chromiums tillgänglighetsträd. Fem rymdes inte helt på skärmen när fokus uppmättes. Det visar var ytterligare kontroll behövs. Två vallistor var inaktiva. Av 66 små hjälpfält med negativt tabbsteg kunde 54 matchas igen. För tolv på fakturasidorna saknades exakt matchning. Dessa tolv gäller ett annat urval än de tolv reglagen i föregående jämförelse.

I 17 mätningar upprepades provet med längre väntan, totalt 182 förekomster. Kolumnen Tidigare försök anger första läget. Ordningen i urvalet skiljer inte identiska fält åt. Steg till fokus gäller Tab från dokumentets början eller den aktiva dialogen, inklusive eventuella delsteg i datumfält. Inga uppgifter matades in eller skickades i tangentbordsprovet. Anrop som kunde ändra data stoppades i webbläsaren efter inloggningen.

**Länkar.** De [14 381 länkförekomsterna](underlag/tryck-lankar.tsv) fördelas på 144 grupper efter normalisering. Här ingår 137 mål kopplade till sidmallar, fyra till GET-metoder med registrerat svar, två filer i källträdet och en gemensam grupp för externa mål. Sex länkförekomster saknade namn, två till översikten och fyra till lönekörningar. Mappningen säger inget om rätt objekt, ankare eller sökvillkor efter klick.

**Sidmallar att följa upp.** Av 151 [tidigt prövade sidmallar](underlag/sidprov.tsv) saknade 37 minst en godkänd vanlig visning. I [nästa inventering](underlag/ui-vyer.tsv) gav 22 av dem omdirigeringar och nio gällde extern dokumentation. Sex öppnades med fel i delanrop eller JavaScript. Ett av dessa gällde en avsiktligt ogiltig inbjudan. Bland de 269 länkförekomster som pekar på elva av de 37 finns följande utfall.

| Senare observation för målsidan | Förekomster | Följ upp |
|---|---:|---|
| Omdirigering från inställningar, säkerhetskopia, introduktion, utlägg eller Bankgiro | 112 | Jämför djuplänk och intern navigation med samma aktör och startdata. Kontrollera avsett mål och kvarstående förval. Se F19 och F22. |
| Transaktioner, skatteinställningar eller skattekonto med frånkopplat delanrop | 130 | Prova även med ansluten testtjänst, tomt konto, avbrott och omtag. |
| Ny anställd med 500 på kommunlistan | 4 | Kontrollera både faktisk tabell och reservval för rätt år. |
| API-inställningar med JavaScript-fel | 21 | Se F07. Kontrollera samma första rendering vid direktbesök och efter menyval. |
| Extern dokumentation om webhooks | 2 | Läs och verifiera målsidan i rätt dokumentationsversion. |

## Lön, betalfil och personalkort

### F193 · P0 · Rensat lönekonto används i nästa betalfil

PAYPRESS-033–041 och 077–085. En ändring till ett annat testkonto fick genomslag i filen. Därefter rensades både clearingnummer och konto i samma formulär. Svaret blev 200 och sidan visade ”Anställd uppdaterad” med två tomma fält. Vid omladdning kom båda värdena tillbaka. SQL bekräftade att de aldrig försvunnit. Nästa LB-fil innehöll samma mottagarkonto och 14 000 kr.

[Personalkortet](../../../app/(dashboard)/salary/employees/[id]/page.tsx#L81) omvandlar tomma värden till `undefined`. De utelämnas när formuläret skickas. [Uppdateringen](../../../app/api/salary/employees/[id]/route.ts#L84) bevarar de tidigare uppgifterna. Gör en uttrycklig skillnad mellan utelämnat och rensat fält. Stöd tömning av båda delarna i validering och lagring. Återge de sparade uppgifterna efter svar. Stoppa filen om den avsedda mottagaren saknar komplett konto och gör det tydligt vilken person som måste rättas.

**Omprov.** Spara giltigt konto, töm, ladda om, kontrollera tomma värden i databasen och kräv att ingen betalfil kan hämtas. Rätta till ett annat giltigt konto. Kontrollera varje mottagarpost och slutpost även efter omtag. PAYFOLLOW-034–043 och 076–085 visar att ett uttryckligt byte mellan två numeriska testkonton slog igenom på båda bredderna. Filen innehöll 16 800 kr efter 24 000 kr brutto och 7 200 kr skatt i det separata provet.

### F194 · P0 · Ett ogiltigt kontonummer blir tio nollor i betalfilen

PAYPRESS-042–046 och 086–090. Texten ”saknas” godtogs som kontonummer med HTTP 200 och låg kvar i SQL. Ny export gav 200. Clearingnumret följdes av tio nollor i kontodelen av en betalningspost på 14 000 kr. Detta visar vad filen innehöll. Hur en bank skulle behandla den har inte prövats.

[Anställningsschemat](../../../lib/api/schemas.ts#L1543) begränsar fältens längd. [Filrutten](../../../app/api/salary/runs/[id]/payment/bg-lb/route.ts#L77) och [formateringen](../../../lib/salary/payment/bg-lb-generator.ts#L281) släpper tillsammans igenom ett värde som saknar siffror. Validera stödda bankformat före sparande och före export även för äldre uppgifter. Avvisa ofullständiga, ogiltiga och för långa värden innan filen byggs. Prova både giltiga inledande nollor och felaktiga nollvärden, olika clearingformat samt en felaktig rad bland flera korrekta mottagare.

### F195 · P0 · Enter tar bort en befintlig förmån och sparar en osparad lön

PAYFOLLOW-026–033 och 068–075. Med en registrerad cykelförmån om 100 kr per månad öppnades Lägg till förmån. Grundlönen ändrades från 24 000 till 24 700 kr utan att sparas. Enter i den nya förmånens beskrivning utlöste både DELETE och PATCH med 200. Efter omladdning och i SQL återstod noll förmåner och lönen 24 700 kr. Vid uttrycklig borttagning sparades också en oavsiktlig ändring från 22 000 till 25 000 kr i PAYPRESS-151–158 och 222–229. Ytterligare ett prov gav 24 600 kr i PAYFOLLOW-022–025 och 064–067.

[Förmånspanelen](../../../components/salary/EmployeeBenefitsPanel.tsx#L173) ligger i [personalkortets formulär](../../../app/(dashboard)/salary/employees/[id]/page.tsx#L163). När panelen är öppen är papperskorgen den första knappen som kan skicka formuläret. [Basknappen](../../../components/ui/button.tsx#L46) sätter ingen annan standardtyp. Separera formulären utan nästlade formulärelement. Ange `type="button"` på lokala åtgärder och låt bara avsett sparande skicka respektive formulär. Bekräfta borttagning med förmånens namn. Prova Enter i varje fält, avbryt, dubbeltryck och misslyckad borttagning med osparad lön. Stäm av både förmåner och lön efter omladdning och omräkning, även mot [F30](integration.md). I våra klickprov på Lägg till, Avbryt och Spara förmån sågs ingen samtidig löneändring.

### F196 · P1 · Slutdatum, e-post och telefon ligger kvar efter rensning

PAYPRESS-146–150 och 217–221. Ändringen av lönen till 22 000 kr gick igenom. Kontaktfälten och slutdatumet stod kvar i databasen och återkom på skärmen. [Hjälptexten](../../../app/(dashboard)/salary/employees/[id]/page.tsx#L249) säger att en pågående anställning ska ha tomt slutdatum. Hantera uttrycklig rensning på samma sätt som i F193 även för [övriga valfria fält](../../../app/(dashboard)/salary/employees/[id]/page.tsx#L68). Prova återgång från avslutad till pågående anställning och kontrollera att rätt personer erbjuds i nästa lönekörning.

**Bokföring och skattedag.** PAYPRESS-016 och 060 gav skatt 6 000 kr på 2710, avgift 6 284 kr på 2731, netto 14 000 kr på 1930 och noll differens. Den separata skattefilen summerade till 12 284 kr. PAYPRESS-029 fick fredagen 12 juni 2026. För junilönen fick 073 söndagen 12 juli 2026. Följ upp [F101](kundarbete.md) i [betalningsfilen](../../../app/api/skatteverket/tax-payments/[period]/payment-file/route.ts#L99) mot fastställd kalender. Lokal markering av betalning är inte ett bankkvitto.

## Inställningar och sparande

### F197 · P1 · Löneinställningarna går att välja men försvinner vid omladdning

PREFPRESS-084–085 och 173–175. Valen L, sammalöneregeln och 0,8 procent gav inga sparanrop. Vid nästa öppning visades A, procentregeln och 0,43 procent. [Formuläret](../../../components/settings/sections/SalarySettingsContent.tsx#L21) innehåller fasta standardvärden på rad 21, 51 och 59. Koppla valen till bolagets inställningar och förklara när de börjar gälla. Prova att öppna från en annan webbläsare och jämför nästa verifikation och semesterberäkning med valen. Påverkan på redan gjorda lönekörningar är inte visad. I Tab-provet på dator saknade de tre valen även tillgängliga namn. Bind varje etikett till respektive vallista.

### F198 · P1 · Manuell verifikationsserie avvisas på grund av 14 dolda val

PREFPRESS-097–098 och 187–188. Valet E på dator och F på mobil skickades med 21 typer för manuella och andra verifikationer. Servern gav 400 med 14 ytterligare typer som saknades. Omladdning och SQL visade A. Jämför [standardvärdena](../../../supabase/migrations/20260526120700_voucher_series_defaults.sql#L15), [formuläret](../../../components/settings/VoucherSeriesPerSourceTypeForm.tsx#L61) och [valideringen](../../../lib/api/schemas.ts#L1142). Zod 4 kräver samtliga nycklar vid användning av en enum med `record`. Bestäm om kartan ska vara partiell. Tillåt då delmängder och slå ihop ändringen med befintliga val. Alternativt fyll i alla typer med överenskomna standardvärden. Kontrollera att ny manuell verifikation får E respektive F och att andra typer behåller sina tidigare serier.

### F199 · P1 · Fakturainställningar ger serverfel även när bara betalningsfristen ändras

PREFPRESS-195–198 och 201–204. Förhandsvisningen gav läsbar PDF utan ny faktura. Spara med 16 dagar på dator eller 11 på mobil gav 500 och lämnade 30 dagar i SQL och vid omladdning. I den lokala kopians `company_settings` saknas `bank_name`, `clearing_number`, `account_number` och `invoice_default_notes`. [Formuläret](../../../components/settings/sections/InvoicingSettingsContent.tsx#L33) skickar även dessa fält och [rutten](../../../app/api/settings/route.ts#L87) försöker uppdatera uppgifterna tillsammans.

Jämför först med avsedd lagringsplats och driftschema. Anpassa fälten eller skapa en ny migration där lagring faktiskt saknas. Prova ändring av en uppgift åt gången, avslag och omladdning. Jämför nästa utkast och PDF med sparade villkor.

### F200 · P1 · Noll dagars betalningsfrist skickas som 30 dagar

PREFPRESS-198 och 204. Inmatningen godtog 0 men den skickade begäran innehöll redan 30. F199 stoppade därefter sparandet. Det finns därför inget belägg för en ändrad förfallodag på en utfärdad faktura. Både [fältets utgångsvärde](../../../components/settings/InvoiceSettingsForm.tsx#L42) och [koden som skickar](../../../components/settings/sections/InvoicingSettingsContent.tsx#L41) använder 30 när värdet är noll. Skilj på tomt, ogiltigt och noll. Prova 0, 1, 30 och tomt med kontroll av utgående värde, SQL, omladdning och förfallodatum på en ny faktura.

### F201 · P1 · Maxbelopp för automatisk bokföring ändras från noll till en krona

PREFPRESS-075–077 och 164–166. Inmatningsfältet tillåter noll. Formuläret ändrade värdet till 1 och servern sparade 1 med 200 i båda fallen. [Inmatningen](../../../components/settings/sections/AutomationSettingsContent.tsx#L284) använder både noll som minimum och `Math.max(1, …)`. Definiera om noll ska stoppa automatisk bokföring eller avvisas. Visa den regeln före sparande. Prova tomt värde, noll och en krona mot nästa förslag. Inget belopp bokfördes automatiskt i detta gränsprov.

## Försäljning och leverantörer

### F202 · P1 · En intern länk tappar fakturaändringar efter sparfel

SALESFOLLOW-009–039 och 046–076. En ny artikel sparades separat en gång. Två försök att uppdatera ett befintligt utkast med 3 × 84 kr, ny text och artikellänk gav 500. Både text och belopp låg kvar i redigeraren. SQL innehöll hela tiden originalet 1 × 100 kr plus 25 kr moms utan artikellänk. Avbruten omladdning behöll arbetet efter varning. Länken till Bokföring i samma dokument gav ingen varning. Efter Tillbaka syntes bara originalet. Kontrollen gjordes i ett eget testbolag på båda bredderna.

[Skyddet för osparade ändringar](../../../lib/hooks/use-unsaved-changes.ts#L9) lyssnar på `beforeunload`. Hantera också intern navigering i [redigeraren](../../../components/invoices/InvoiceEditor.tsx#L312) och låt ändrat tillstånd vara kvar tills sparandet har bekräftats. Erbjud Stanna kvar och Lämna utan att spara. Prova menylänkar, bakåt, avbryt och lyckat omförsök. Kontrollera att artikeln varken tappas eller skapas dubbelt.

**Befintliga stopp.** SALESPRESS-001, 019–023, 033–036, 098–102 och 112–115 bekräftar [F02](fynd.md) och [F64](bokningar.md). Nytt utkast gav 500 utan ny rad. Ett förberett utkast fick 500 vid ändring och behöll 125 kr och en rad. `invoices.ore_rounding` saknas i den lokala kopian. Se [skrivunderlaget](../../../lib/invoices/build-invoice-write.ts#L363) och [uppdateringen](../../../app/api/invoices/[id]/route.ts#L210). Kontrollera alla fyra leden från skapande till redigering, granskning och bokföring när fältfrågan lösts.

### F203 · P1 · Detaljvyn saknar en synlig väg till redigering av ett utkast

SALESPRESS-022–023 och 101–102. Ett eget onumrerat utkast gick att öppna direkt i [redigeraren](../../../app/(dashboard)/invoices/[id]/edit/page.tsx#L53). [Detaljvyn](../../../app/(dashboard)/invoices/[id]/page.tsx#L597) erbjöd ingen sådan väg. Visa Redigera med samma villkor på kortet som i redigeraren. Prova ett eget onumrerat utkast, numrerad och bokförd faktura samt läsroll. Kontrollera återgången till rätt dokument efter avbryt och sparande.

### F204 · P1 · Ny faktura från en leverantör öppnar ett tomt leverantörsval

BOOKPRESS-027 och 064 samt BOOKAGAIN-007–008 och 015–016. Knappen leder till formuläret men leverantören från kortet följer inte med. [Länken](../../../app/(dashboard)/suppliers/[id]/page.tsx#L252) saknar vald leverantör. [Formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx#L306) börjar utan den kopplingen. För över ett entydigt val, kontrollera det i aktuellt bolag och låt användaren bekräfta mottagaren. Prova två liknande namn, arkiverad leverantör och avbruten registrering. Ingen felaktig skuld skapades i detta prov.

**Register och återkommande fakturor.** SALESPRESS-051–079, 130–145 och 151–184 förstärker [F03](fynd.md). Högst 1 000 kunder syntes av 1 216 och 1 000 artiklar av 1 218–1 219. Sökning efter en egen aktiv post sist i alfabetet gav noll träffar. Sortering av två kända poster fungerade. Utkast, betalning och verifikation kontrollerades separat. Återkommande scheman kunde skapas och pausas med automatisk sändning avstängd. Det löser inte det tidigare felet vid automatisk körning i [F134](leverans.md). Kredit och borttagning avbröts före bekräftelse.

## Bokföring, rapporter och bank

### F205 · P1 · Excel tappar varningen för en obalanserad balansräkning

BALANCEPRESS-001–011. I provet hade 2025 ett öppet resultat på 10 000 000 kr enligt SQL. Differensen på skärmen för följande år var lika stor. I båda skärmlägena syntes ”Balanserar ej” och [PDF-exporten](../../../app/api/reports/balance-sheet/pdf/route.ts#L60) stoppades med 400. [Excel-exporten](../../../app/api/reports/balance-sheet/xlsx/route.ts#L56) gav en fil med 12 514 125 kr i tillgångar och 2 514 125 kr i eget kapital och skulder. Vid läsning av samtliga blad hittades ingen varning eller särskild differensrad. Detta avser export av ett avsiktligt ofullständigt år. Provets verifikationer balanserar var för sig.

Använd en gemensam bedömning i filerna och [vyn](../../../components/reports/views/index.tsx#L637). Stoppa även ordinarie Excel-export vid denna differens eller ge en separat arbetsfil märkt som ej avstämd, med differens, period och orsak. Prova före och efter bokslut, vid öresdifferenser och på båda sidor om avrundningsgränsen. Jämför [F15](fortsatt.md) och [F72](bokslut.md).

**Huvudbok.** FILEPRESS-015–017 och 077–079 bekräftar [F18](granssnitt.md). Vyn visade bara konto 3001. Excel innehöll 16 konton, bland annat 1930. Filtypen och nedladdningen stämde. Kontourvalet måste kontrolleras även om knappen får ett godkänt resultat.

### F206 · P1 · Bokför hamnar utanför skärmen vid markering av flera bankrader

BANKPRESS-062–063 samt BANKFIT-001–017. Efter markering av två rader låg 90, 70, 55 respektive 35 pixlar av Bokför utanför vyn vid bredderna 320, 360, 390 och 430. Vanlig svepning hjälpte inte. Mittpunkten var utanför tryckytan vid de tre minsta bredderna. Vid 768 och 1 440 syntes alla fyra valen. Inaktiva val undantogs från träffprovet. Ingen bokning skickades från raden.

Låt [åtgärdsraden](../../../app/(dashboard)/transactions/page.tsx#L1898) bryta över flera rader eller samla mindre vanliga val i en tillgänglig meny. Behåll valt antal synligt. Prova med ett och flera val, långa belopp, förstoring, skärmtangentbord och avbrott. Bekräfta i separat bokningsprov att bara markerade rader påverkas.

**Skattekonto.** OTHERPRESS-082 visade att även Synkronisera nu kräver förflyttning i sidled vid 390 px. Följ upp F24 med ordinarie svep och synlig fokus.

**Bilagor.** Två äldre testposter saknade filinnehåll i det nystartade lokala filminnet. BANKPRESS-009, 031, 076, 098, 147 och 169 gav 500. De räknas som avvikelser i miljön. CASHFILE-001–013 med en ny provfil klarade uppladdning, koppling, öppning, kontroll av filinnehåll och frånkoppling. Dokumentet fanns kvar och bankraden var obokförd. Det säger inget om tillgången till gamla filer i produktion.

### F207 · P1 · Felaktigt datum återgår tyst till föregående bokföringsfilter

BOOKPRESS-003, 040, 076 och 081. Den 16 mars 2026 stämde urvalet med SQL. När startdagen ändrades till 31 februari försvann den felaktiga inmatningen utan felmarkering för både ägare och läsare. [Listan](../../../components/bookkeeping/JournalEntryList.tsx#L94) ersätter ett ogiltigt värde med det föregående. Behåll det användaren skrev, visa ett tydligt fel och ange vilket intervall resultatet fortfarande avser. Prova även skottdag, omvänt intervall och borttaget slutdatum.

## Knapptexter, tangentbord och återkoppling

### F208 · P2 · Ny faktauppgift visas trots att Preferenser är valt

PREFPRESS-065 och 154. Den nya faktauppgiften lades omedelbart in i den filtrerade vyn. [Minnespanelen](../../../components/settings/AgentMemoryPanel.tsx#L119) lägger svaret först i listan utan att tillämpa filtret. Hämta om det aktiva urvalet eller filtrera listan på nytt. Prova alla kategorier och jämför före och efter omladdning.

### F209 · P2 · Fakturaradens inmatningar och felmeddelande saknar begripliga namn

SALESPRESS-015, 026, 032, 094, 105 och 111 samt SALESFOLLOW-005–008, 015–018, 042–045 och 052–055. Antal och pris saknar koppling till de synliga etiketterna. Papperskorgen och stängknappen saknar namn. Flera kommandon och rubriken vid sparfel visar översättningsnycklar. Själva förklaringen var på svenska och det fanns ett fält för uppläsning i sidans struktur. Ingen fysisk skärmläsare användes.

Koppla etikett och fält med unika radnummer i [redigeraren](../../../components/invoices/InvoiceEditor.tsx#L1441). Ge [stängknappen](../../../components/ui/toast.tsx#L74) och varje åtgärd ett namn. Kontrollera översättningar, fokus, uppläst fel och rätt rad vid omordning på båda bredderna. Även de fyra reglagen R0072, R0077, R0079 och R0084 i redigeraren visade språknycklar.

### F210 · P2 · Bekräftelsen vid avaktivering av artikel saknar artikelns namn

SALESPRESS-062, 065, 135 och 138. Redigera och avaktivera visade översättningsnycklar. Bekräftelsen identifierade inte den valda artikeln. Motsvarande kundprov visade kundens namn. Rätta [artikelkortets](../../../app/(dashboard)/articles/[id]/page.tsx#L132) texter och namnparameter. Prova två liknande artiklar och kontrollera att rätt namn och nummer visas innan beslut och att avbryt bevarar status. Se även [F24](granssnitt.md).

### F211 · P2 · Anteckningens två ikonknappar saknar namn

BOOKAGAIN-001–002 och 009–010. Det gick att öppna anteckningen och avbryta utan ändring i SQL. Ingendera ikonen hade text, tillgängligt namn eller titel. Lägg till namnen Avbryt och Spara anteckning i [verifikationsvyn](../../../app/(dashboard)/bookkeeping/[id]/page.tsx#L356). Kontrollera fokus efter båda valen, avslag och dubbelt tryck. PREFPRESS-090 och 180 bekräftar också tidigare [F121](kundarbete.md) på [teamets borttagningsknapp](../../../components/settings/CompanyMembersSection.tsx#L378).

### F212 · P2 · Valda alternativ och utfällda bokföringsmallar saknar maskinläsbart läge

OTHERPRESS-004–011 och 019–026. Alla fyra valen vid registrering markerades visuellt utan motsvarande markerat läge för hjälpmedel. FILEPRESS-049, 051, 111 och 113. Förenklad och Detaljerad gav rätt kolumner och 16 konton men inget markerat läge. PREFPRESS-061 och 150. Ingen av 26 mallknappar angav utfällt läge vid respektive mätning.

Använd radioval eller en konsekvent väljarknapp med status i [registreringen](../../../app/(auth)/register/page.tsx#L244) och [saldobalansen](../../../components/reports/views/index.tsx#L149). Koppla [mallarna](../../../components/settings/BookingTemplatesPanel.tsx#L281) till sina paneler med `aria-expanded` och `aria-controls`. Prova piltangenter, Enter, mellanslag, fokus och uppläsning. Överbredden vid 390 px var fortfarande 36 px för resultatrapport och 19 px för saldobalans enligt FILEPRESS-105 och 117.

### F213 · P2 · Superadmin aktiv ser ut som en åtgärd

OTHERPRESS-041 och 052. Knappen gick att trycka på utan ändring av vy eller markerat läge. [Plattformens startsida](../../../app/(dashboard)/platform/page.tsx#L46) använder en knapp för en status utan klickfunktion. Visa status med text eller märke. Prova att den går att läsa utan att bli ett extra steg i tangentbordsordningen.

## Tid för översikten

### F214 · P2 · Översikten beräknar samma ingående balans två gånger

[Översikten](../../../app/(dashboard)/app/page.tsx#L160) begär resultat för både månaden och året. I testfallet saknades en särskild ingående verifikation. Båda anropen gick enligt koden via [saldobalans](../../../lib/reports/trial-balance.ts#L50) till [samma beräkning](../../../lib/reports/opening-balances.ts#L70). Tre mätningar per fråga gav median 1 359 ms enbart för ingående balans. Den innehöll två balanskonton. Resultatsiffrorna bygger på [periodens rörelser](../../../lib/reports/resultatrapport.ts#L123). Vid samtidiga sidbesök förekom överlappande beräkningar. Se [mätningarna](prestanda.md).

Prova först att dela samma läsning inom en enskild sidförfrågan för samma bolag och räkenskapsår. Jämför därefter med en beräkning begränsad till aktuella resultatkonton och datumintervall. Bevara reglerna för bokslutsverifikationer, ingående verifikation, klass 8 och 8999. Stäm av mot oberoende radsummor vid brutet år, avsaknad av inledande balans, omöppning och rättelser. Mät antal frågor, faktisk tid till färdig vy och databasbelastning före och efter ändring.

## Fältnamn för tangentbord och hjälpmedel

### F215 · P2 · Företagskortets datum och flera listval saknar namn

På [plattformens företagskort](../../../app/(dashboard)/platform/companies/[companyId]/page.tsx#L129) gick det att tabba till sju inmatningsfält och tre vallistor utan tillgängligt namn vid både 390 och 1 440 px. Det gäller bland annat periodens slut, antal och datum för räkenskapsåret. Namnet på ett valt alternativ förklarar inte vilken uppgift som ändras. Inget formulär skickades. Se [Tab i formulär](underlag/tryck-tab.tsv) med filtret Utan namn och med fokus.

Ge varje fält en synlig etikett med unik koppling till fältet. Skilj slutdatum för abonnemang från slutdatum för tillägg. Gruppera start och slut under rätt rubrik. Prova framåt och bakåt med Tab och kontrollera att skärmläsaren identifierar både ändamål och aktuellt värde även på mobil.

### F216 · P2 · Periodvalen i två skatterapporter saknar koppling till rubrikerna

På båda bredderna nåddes alla sex vallistorna med Tab. Chromium saknade namn för samtliga trots synliga rubriker för periodicitet, år och period. Se [momsdeklarationen](../../../components/reports/views/index.tsx#L1159) och [periodisk sammanställning](../../../components/reports/PeriodiskSammanstallningView.tsx#L131). Koppla varje etikett med `htmlFor` och ett unikt `id`. Säkerställ att valet av räkenskapsår också får namn när fälten ändras. Prova månad, kvartal och år med tangentbord, kontrollera uppläsning och jämför visad period med underlaget.

## Avyttring, moms och bokförda belopp

### F217 · P0 · Decimaltecknet avgör om en försäljning bokförs som förlust

**Avvakta med avyttring.** ASSETDECIMAL-001–065 följer åtta nya inventarier i ett separat syntetiskt aktiebolag. Inköp 2 januari 2026 för 48 000 kr plus 12 000 kr ingående moms. Den 2 december såldes varje inventarie för 60 000 kr inklusive moms. Ingen avskrivning var bokförd. Vi ändrade enbart sättet att skriva belopp i de två fälten. Resultaten var identiska vid 390 och 1 440 px. Alla åtta avyttringar gav HTTP 200 och inventarien visades som avyttrad vid nästa öppning. Sex av de åtta gav andra verifikationsrader än kontrollfallet.

| Inskrivet pris | Inskriven ingående moms | Bank 1930 debet | Moms 2611 kredit | Jämkning 2641 kredit och 6991 debet | Förlust 7973 debet | SQL-prov |
|---|---|---:|---:|---:|---:|---|
| `60000.00` | `12000.00` | 60 000 | 12 000 | 9 800 | 0 | 008 och 040 |
| `60000,00` | `12000.00` | 0 | 0 | 9 800 | 48 000 | 016 och 048 |
| `60000.00` | `12000,00` | 60 000 | 12 000 | 0 | 0 | 024 och 056 |
| `60000,00` | `12000,00` | 0 | 0 | 0 | 48 000 | 032 och 064 |

I samtliga fall krediterades 1220 med 48 000 kr och verifikationen balanserade. Felaktig förlust på sammanlagt 192 000 kr i fyra testfall går att se i [separat summering per konto](underlag/tryck-kontroll.txt). De 9 800 kronorna kommer från programmet med jämkning vald och 49 av 60 månader kvar. Kontrollfallet gäller konsekvens vid lika belopp. Om jämkning ska ske vid en viss verklig försäljning kräver en separat momsbedömning.

[Formuläret](../../../app/(dashboard)/assets/[id]/dispose/page.tsx#L133) gör både försäljningspris och [ingående moms](../../../app/(dashboard)/assets/[id]/dispose/page.tsx#L179) till tal med `Number` och ersätter ogiltiga värden med noll. Då ser knappens kontroll redan ett tal. Vid noll i beräknad jämkning [utelämnas uppgifterna](../../../app/(dashboard)/assets/[id]/dispose/page.tsx#L204). [Bokföringen](../../../lib/bokslut/assets/asset-service.ts#L442) utgår från de belopp som kommit fram. Detta är den bokförda konsekvensen av [F66](bokningar.md) och ett separat fel i jämkningsfältet.

FIELDPRESS-038 och 179 samt FIELDAGAIN-003–006 och 023–026 bekräftar även att [avmarkerad jämkning återaktiveras](../../../app/(dashboard)/assets/[id]/dispose/page.tsx#L168). Provet såg På, Av och omedelbart På igen. Besluta när valet ska vara obligatoriskt och förklara det i så fall. Om valet är frivilligt ska användarens senaste val respekteras.

**Rättning och omprov.** Tolka svenska belopp konsekvent innan moms, vinst och förlust beräknas. Skilj på tomt, ogiltigt och uttryckligt nollbelopp. Stoppa ogiltiga belopp och kräv ett tydligt val vid avyttring utan ersättning. Visa pris, moms, jämkning och resultat tillsammans innan användaren bekräftar. Kräv samma belopp genom samtliga led för alla fyra skrivsätt. Prova även mellanslag, ören, ett avsiktligt nollpris och felaktig text. Stäm av tidigare avyttringar mot faktura, betalning, anläggningsregister och bokföring. Gör eventuella rättelser genom spårbara rättelseverifikationer.

### F218 · P2 · Momsmenyn öppnas utan några val på ny faktura

FIELDAGAIN-008–010 och 029–031. Före kundval gick det att öppna och stänga en tom lista. Efter ett svenskt kundval fanns 25, 12, 6 och 0 procent. Byte till 12 och tillbaka till 25 fungerade på båda bredderna. [Reglerna](../../../app/(dashboard)/invoices/new/page.tsx#L349) ger en tom lista tills kund är vald. [Formuläret](../../../app/(dashboard)/invoices/new/page.tsx#L938) spärrar menyn vid precis ett val. Visa att kund behöver väljas först och bind etiketten till rätt rad. Kontrollera kundbyte, en låst momssats, flera möjliga satser och rätt belopp på samtliga rader.

### F219 · P2 · Första fliken för leverantörsfakturor klipps på mobil

FIELDPRESS-167 och 312–313 samt FIELDAGAIN-021. Valet Alla fungerade i det automatiska provet. Vid 390 px var 26 av 49 px klippta, även mittpunkten. Innehållet var 388 px brett och utrymmet 358 px. Vid rullposition noll började knappen vid −10 px medan det synliga området började vid 16 px. [Fliklistan](../../../app/(dashboard)/supplier-invoices/page.tsx#L170) använder [centrering även vid överbredd](../../../components/ui/tabs.tsx#L13). Vänsterställ vid överbredd och rulla fram valt alternativ vid fokusbyte. Prova samtliga fem flikar med svep, piltangenter och förstoring. Säkerställ att första och sista valet kan läsas och nås utan särskild centrering.

## Täckning, tider och återstående arbete

**Kundbyte och meny.** CLIENTMOBILE-001–106 och CLIENTDESKTOP-001–106 avser samma ägarroll som i inventeringen. Samtliga 200 prov gav rätt bolagsnamn i vyn och rätt aktivt bolag i databasen. Testbolag A återvaldes sist. På mobilen var tabellen 732 px bred i ett utrymme på 356 px med dold horisontell överbredd. Ingen av de 100 knapparna syntes efter de vanliga svepen. Koderna för mobilens individuella klick avser därför enbart den andra delen av provet med programmatisk centrering. F116 kvarstår. På dator syntes alla 100 utan åtgärd. Median, p95 och avgränsningar finns i [prestandarapporten](prestanda.md).

**Arbetsyta och utloggning.** SIDEPRESSVIEWER, SIDEPRESSADMIN och SIDEPRESSOWNER omfattade 9, 39 respektive 258 knappar i sidomenyn vid 1 440 px. Alla 99 aktiva arbetsytebyten gav väntad vy och rätt läge i SQL. Samtliga 99 val för redan aktiv arbetsyta var markerade och inaktiva. 108 utloggningar ledde till inloggningsformuläret. Bolag A var återvalt för alla tre användarna. Vid besöken på /settings/api uppstod två JavaScript-fel för ägaren enligt SIDEPRESSOWNER-261. Jämför F07.

**Omtag och provmiljö.** I BOOKPRESS väntade anteckningsprovet först på text i två ikonknappar. Omprovet använde avbrytikonen. I importguiden inväntades samtliga fem leverantörer innan återgång. För historikvyn kontrollerades både förklaringen vid saknat år och ett fullständigt anrop med valt bolag och räkenskapsår. Båda bredderna fick då 200. I FILEPRESS väntade provet först på en PDF-nedladdning trots att servern avvisade den. BALANCEPRESS verifierade både avslaget och arbetsboken. Tio koder har två steg och redovisar det senaste utfallet på knappraden. Första försöket finns kvar i provtabellen.

**Integrationsgränser.** REGISTRYCHECK-001–007 avser tre tidigare omätta läsanrop för Bolagsverket, med frånkopplad tjänst i labbet. Tre första försök och tre omtag gav väntat 503. Inställningarna var oförändrade. Svaren ger inget besked om en fungerande anslutning. [Återstående metoder](underlag/tryck-kvar.tsv) kräver bland annat separata kontoflöden och testmiljöer för identifiering, bank, myndigheter och meddelanden. Externa initieringar simulerades lokalt eller avbröts före bekräftelse. De åtta avyttringarna i ASSETDECIMAL bekräftades och bokfördes i testbolaget. Ingen verklig identifiering, myndighetsinlämning, banköverföring, extern e-post eller ändring av skarpa data ingick.

**Databas.** [Summeringen av hela kopian](underlag/tryck-kontroll.txt) gav 100 171 bokförda och en vänd verifikation med totalt 300 503 rader och 13 801 933,08 kr på varje sida. Ingen hade obalans eller färre än två rader. En fristående summering direkt över raderna gav samma antal och belopp. Ingen verifikation låg utanför sitt företags period. Sex körningar hade AGI genererad och ingen hade AGI inskickad. Totalsummorna omfattar även förprov och återställningar i labbet. Lön och bankkonto återställdes uttryckligen efter flera av testen. De mellanliggande felen visas i respektive provserie.

**Vad som återstår.** Kör om efter rättning med verkliga testtjänster och godkända testmottagare, flera roller, riktiga mobiler och skärmläsare. Följ varje resultat från synlig bekräftelse till omöppning, bokföring, rättelser och filinnehåll. Gå också igenom kontroller som blir synliga först efter ett val eller nya data. De 16 696 förekomsterna i den tidigare, bredare inventeringen omfattar även länkar och fält. De båda inventeringarna överlappar och ska inte summeras.
