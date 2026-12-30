# Leverans och avstämning

**Åttonde omgången · 26–27 december 2026 svensk tid · Produktversion 1b1bee5**

**Avvakta med godkännande.** Efter omöppning var det deklarerade överskottet dubbelt så stort som det bokförda. En såld faktura gick att registrera som vanlig kundinbetalning. En delbetalning syntes i påminnelsen men försvann på svarssidan. Händelserna gick att följa till webbsidan, filen eller bokföringen i lokala testbolag.

[Samtliga prov](underlag/leverans-prov.tsv) · [Senaste metodtäckning](underlag/leverans-metoder.tsv) · [Återstående metoder](underlag/leverans-kvar.tsv) · [Databasavstämning](underlag/leverans-kontroll.txt) · [37 områden och nio sammanhängande flöden](matris.md)

| Affärshändelse | Väntat | Uppmätt i labbet | Följd |
|---|---|---|---|
| Omöppning och nytt bokslut | 10 000 kr i resultat | 20 000 kr i INK2 och SRU-utkast | Fel deklarationsunderlag |
| Januari före årets första inköp | Ingen ny moms | 2 500 kr i ruta 10 och 49 | Föregående år tas med igen |
| Delvis rättad omvänd moms | 1 000 kr i ruta 21 | 1 400 kr och tom kontrollista | Felet ser löst ut |
| Sälja fordran utan regress | Öppen fordran 0 kr | Reskontra 1 250,25 kr trots 0 kr på 1510 | Ny betalning kan bokas |
| Såld fordran markeras betald | Bank 1 212,74 kr | Bank 2 462,99 kr och 1510 på −1 250,25 kr | Dubbel bokförd inbetalning |
| Delbetalning på 50 kr | 135,41 kr inklusive avgift och ränta | 185,41 kr i svarsvyn | Kunden ser för högt krav |
| Omtag för samma 50 dagar gamla skuld | En avgift på 60 kr | Nivå 3, 2 och 1 samma dag, totalt 180 kr | Tre skickade påminnelser i simulatorn |

## Så läses underlaget

**874 steg i 11 provserier gav 705 godkända, 167 avvikelser och två blockerade.** De två blockerade stegen var Bankgiroformuläret och fullständig kontroll av kopierade filer. Vi registrerade 389 svar för 113 metodkombinationer. 25 svar var 5xx, inklusive förväntade avslag vid avstängda tjänster. Antalet metodkombinationer med minst en jämförelse ökade med 64 till 585 av 636. Av dessa var 115 av 124 inom v1. Ytterligare 51 metodkombinationer saknar registrerat svar totalt.

Av 305 svar i 2xx-serien gav 46 ett avvikande utfall för det prövade villkoret, fördelat på 27 metodkombinationer. Välj **2xx med avvikelse** i tabellen för att hitta dessa fall. Det är ett riktat urval av bland annat felvägar, gränsfall och omtag. Procentsatser från urvalet kan inte användas som felfrekvens i drift.

Varje provkod nedan är sökbar i tabellen Leverans och avstämning. Flera avvikelser kan ha samma grundorsak. Prioriteringen avser vad som bör stoppa det aktuella flödet inför driftsättning. En kontrollerad felrespons är ett genomfört prov. Den bevisar inte att en lyckad leverans fungerar. En metod i tilläggens gemensamma rutt kan förekomma i många olika arbetsflöden.

Två isolerade kopior av samma syntetiska databas användes i tur och ordning. Den första avsåg bland annat bokslut, finansiering och inbjudningar. Den andra användes för bland annat meddelanden, inkommande dokument, avbrott och schemakörningar. Summorna ska inte adderas. Flera egna bolag från förprov och omprov finns med i slutavstämningen. Svenskt kalenderdygn bytte datum under granskningen medan datumet i UTC var 26 december. Inga verkliga mottagare, banköverföringar, myndighetsinlämningar eller signeringar ingick.

## Bokslut och moms

### F125 · P0 · Omöppning fördubblar resultatet i deklarationen

ANNUALFIX-045–074. Knappen för att begära omöppning gav 500 enligt F74. Vi lade därför upp ett separat väntande provärende i SQL och godkände det i gränssnittet. Efter omöppning visade resultatrapporten 20 000 kr. Förslaget till ny stängning visade samma belopp men konterade 10 000 kr. Efter stängning var resultatet på 2099 och ingående balans 10 000 kr. INK2S 7670 och båda överskottsfälten 7670 och 7104 i SRU-utkastet visade 20 000 kr.

[Rapportens konton](../../../lib/reports/period-account-nets.ts) 13–34 och [kontosummorna](../../../supabase/migrations/20260925124000_ledger_indexes_and_account_sums.sql) 56–61 utesluter bokslutsposten medan dess storno räknas med. Stäm av [stängningen](../../../lib/core/bookkeeping/year-end-service.ts) 334–354 och 416–438 mot [INK2](../../../lib/reports/ink2/ink2-engine.ts) 258–260. Behandla bokslut och dess vändning tillsammans. Kräv samma belopp i förslag, verifikation, rapport och export efter två omöppningar, både med vinst och förlust.

### F126 · P0 · Ingående balans blir ny moms

ANNUALFIX-084–088, 099 och 103. I januari fanns 2 500 kr i ingående balans på 2611. Före första köpet visade deklarationen 2 500 kr i både ruta 10 och 49. Även källraderna för ruta 10 tog med beloppet. En annan momsrättelse ändrade inte avvikelsen.

Använd samma urval av periodens momsgrundande rörelser i [deklarationen](../../../lib/reports/vat-declaration.ts) 268–277 och [källraderna](../../../app/api/reports/vat-declaration/ruta/[ruta]/sources/route.ts) 89–108. Prova första rapportperioden med enbart ingående balans, ordinarie köp och försäljning samt brutet räkenskapsår.

### F127 · P0 · Automatisk rättelse överdriver underlaget för omvänd moms

ANNUALFIX-092–129. Knappen Korrigera fungerade för ett helt saknat underlag på 1 000 kr. När 400 kr redan var bokfört lade den till 1 000 kr i stället för 600 kr. SQL och ruta 21 visade 1 400 kr och kontrollistan blev tom. I ett annat prov gav 250 kr i kredit och 50 kr i debet på 2614 ett korrekt förslag på 800 kr. Bokningen och ruta 21 blev 1 000 kr. Separata prov med ören och 12 respektive 6 procent stämde.

Låt [förslaget](../../../lib/reports/rc-basis-gaps.ts) 153–174 och [rättelsen](../../../app/api/reports/vat-declaration/rc-basis-gaps/fix/route.ts) 94–165 använda samma nettobelopp och redan bokad bas. Kontrollera på nytt vid sparande och avvisa om förslaget hunnit bli inaktuellt. Jämför förslag, ändring på 4535 och 4598 samt deklarationsrutan. Ett nytt klick ska lämna beloppet oförändrat.

## Fakturafinansiering och påminnelser

### F128 · P0 · En överlåten fordran ligger kvar och kan betalas två gånger i bokföringen

FINLOCAL-009–030. Vid försäljning utan regress för 1 250,25 kr bokfördes 1 212,74 kr på bank och 37,51 kr i avgift. Konto 1510 blev noll. Fakturan stod ändå som skickad med full rest i reskontran. Markera betald gav 200 och ökade banksaldot till 2 462,99 kr. Konto 1510 blev negativt med hela fakturabeloppet.

[Finansieringstjänsten](../../../lib/invoice-financing/service.ts) 385–436, [konteringen](../../../lib/invoice-financing/accounting.ts) 11–20 och [betalningsvägen](../../../app/api/invoices/[id]/mark-paid/route.ts) 31–50 behöver ett gemensamt tillstånd för överlåtelsen. Avsluta den öppna kundfordran och styr eventuell betalning från kunden till särskild avräkning. Omprova reskontra, bank, påminnelseurval och oförändrad moms. Kontrollera belåning med regress separat.

### F129 · P0 · Gammalt erbjudande betalar ut pengar på en redan betald faktura i simulatorn

FINLOCAL-051–058. Efter ansökan betalade kunden hela 1 875 kr. Ny kontroll visade att fakturan inte längre kvalificerade. Accept av det tidigare erbjudandet genom v1 gav 200. Ytterligare 1 818,75 kr bokfördes på bank och 56,25 kr i avgift. Bank blev 3 693,75 kr och 1510 blev −1 875 kr.

[Accepten](../../../lib/invoice-financing/service.ts) 317–390 gör utbetalningssteget före ny fakturaläsning. Kontrollera och reservera aktuell rest och status innan leverantören anropas. Släpp reservation vid avslag och stäm av oklart utfall innan ett nytt försök. Testa helbetalning, delbetalning, kredit och samtidig accept. En inaktuell offert ska ge noll utbetalningar och noll nya bokföringsrader.

### F130 · P0 · Omtag ger tre avgifter och påminnelser i omvänd ordning

REMINDERLAB-018–024 och 049–060. För en 50 dagar förfallen provfaktura skapades nivå tre. Två omkörningar samma dag gav nivå två och sedan ett. Tre leveranser accepterades lokalt och tre avgifter på sammanlagt 180 kr bokfördes på 3990. Nästa körning gav inget ytterligare utskick. Detta upprepades på tre separata provfakturor. En avvisad leverans gav däremot ingen avgift och kunde skickas en gång efter adressrättning.

[Nivåvalet](../../../lib/invoices/reminder-processor.ts) 51–72 och 269–272 letar efter en ännu oanvänd nivå. Avgiftskontrollen 341–351 tillämpas per utskick. Tillåt endast framåtriktad eskalering och kontrollera redan bokad avgift för fordran. Kör samma jobb flera gånger, även parallellt, och kräv en leverans och en korrekt avgift för samma förfallohändelse.

### F131 · P0 · Svarssidan kräver den redan betalda delen igen

REMINDERLAB-014–035. Vi bokade 50 kr på en faktura om 125 kr med balanserade konteringsrader. SQL visade 75 kr kvar. Texten i den simulerade försändelsen visade 75 + 60 + 0,41 = 135,41 kr. Både API och mobilvyn visade 185,41 kr. Kontrollfakturan utan delbetalning hade samma belopp på båda ställena.

[Svarsunderlaget](../../../app/api/invoices/reminders/action/route.ts) 228–244 utgår från ursprunglig totalsumma. [Vyn](../../../app/(public)/invoice-action/[token]/page.tsx) 199–223 visar resultatet. Använd aktuell rest med specificerade avgifter, ränta och avräknad betalning. Testa även att betalning efter skickad påminnelse uppdaterar svarssidan.

### F132 · P0 · Årets skattejobb rapporterar framgång utan att skapa frister

JOBCYCLE-001–009. Två körningar gav 200 med success satt till sant och noll behandlade bolag. Nästa års arbetsgivardeklarationer saknades i SQL för provbolag med lön aktiverad. Loggen visade 23502 för obligatoriskt user_id. Vanliga datum flyttades korrekt till försenat eller nära förestående. Klara manuella datum lämnades orörda.

Detta visar hur [F103](kundarbete.md) slår i årskörningen. [Generatorn](../../../lib/tax/deadline-generator.ts) 228–268 fångar felen per bolag. [Jobbet](../../../app/api/tax-deadlines/cron/route.ts) 23–35 ger ändå framgång. Bevara historik vid fel, redovisa antal misslyckade och larma om planerade frister uteblir. Jämför per bolag med föregående års sista löneperiod. En andra körning ska skapa noll dubletter.

## Leverans, knappar och återhämtning

### F133 · P1 · Kunden möts av inloggning och båda svarsknapparna misslyckas

REMINDERLAB-025–047. Både mobil och dator hamnade på inloggning när vi öppnade en färsk länk i en tom webbläsare. Med inloggat testkonto rymdes sidan på skärmen. Jag har betalat och Kontakta avsändaren gav båda 500. Återläsning visade inget svar. Ingen invändning sparades och ingen betalning skapades.

Stäm av [vägvalet](../../../lib/supabase/middleware.ts) 98–129 med mottagarflödet. Vid [sparande](../../../app/api/invoices/reminders/action/route.ts) 91–108 uppstod PostgreSQL 42703. Kolumnen action_token_used finns i tabellen, men det lokalt genererade SQL-uttrycket filtrerade även det returnerade urvalet som bara innehöll id. Verifiera med samma PostgREST-version som i drift. Spara svaret och dess affärshändelse atomiskt. Kräv en fungerande mottagarresa, ett svar trots omtag och rätt status efter omladdning.

### F134 · P1 · Schemat sparas men ingen återkommande faktura skapas

REMINDERLAB-061–069. Ett aktivt schema med en förekomst, dagens datum och automatisk leverans avstängd sparades med 201. Vid både ordinarie körning och omtag misslyckades samtliga tre förfallna scheman i kopian. Noll utkast skapades. SQL angav saknad ore_rounding i fakturatabellen för alla tre. Jobbet redovisade antal fel med HTTP 200.

[Underlaget](../../../lib/invoices/build-invoice-write.ts) 362–363 förs in i [schematjänsten](../../../lib/invoices/recurring-schedule-service.ts) 227–240. Samordna fälten med schema och kontrollera produktionsversionen separat. Omprova från skapat schema till en enda förekomst, korrekt antal och slutstatus även efter omtag.

### F135 · P1 · Leverans i v1 stannar före förhandsvisningen

OUTBOX-006–038. Samma typ av provutkast gick att skicka genom webbflödet. För v1 stoppades både förhandsvisning och sändning med 500 före leveransförsöket. Den lokala mottagaren registrerade noll e-post och fakturorna låg kvar som utkast. Loggen visade 42703 för den valda kundkolumnen address_line2.

Anpassa [leveransens kundurval](../../../app/api/v1/companies/[companyId]/invoices/[id]/send/route.ts) runt 155 tillsammans med F01–02. Omprova med och utan andra adressrad. Kräv att förhandsvisningen lämnar data orörda och att omtag av lyckad sändning inte dubblerar bokningen.

### F136 · P1 · Bankgiro visar felsida även efter aktiverat tillägg

FINLOCAL-088–111. Utan tillägg ledde webben till fakturering och v1 gav 403. Med separat testtillägg svarade sidan med 200 men visade Något gick fel. Samma problem vid återbesök efter sparande i v1. Loggen angav att onWheel inte kunde skickas från serverkomponenten. Formulärknapparna kunde därför inte följas till sparat resultat.

Kontrollera gränsen mellan [Bankgirosidan](../../../app/(dashboard)/payments/bankgiro/page.tsx) 189–225 och [inmatningsfältet](../../../components/ui/input.tsx) 7–29. Testa synligt formulär, tangentbord, spara, återuppta och skicka med ett aktivt provtillägg.

### F137 · P1 · Förhandsreferens ger skenbart inskickad Bankgiroansökan

FINLOCAL-098–106. Utkast om 12 345,67 kr sparades. När den efterföljande ansökan använde samma referens som förhandsvisningen visade svaret submitted för 250 000,75 kr men återgav förhandsläget och SQL visade noll inskickade. Ny referens fungerade och omtag duplicerade inte ansökan. Inga externa bankkontakter eller mandat ingick.

[Återanvändning av svar](../../../lib/api/v1/with-api-v1.ts) 450–500 ska skilja förhandsvisning från verkställande eller ge tydlig konflikt vid ändrat innehåll. Kontrollera samma referens, ny referens och dubbelklick mot sparad status och antal.

### F138 · P1 · Ogiltigt regressval blir ansökan utan regress

FINLOCAL-084–086. Värdet true som text gav 400 i v1. [Webbmetoden](../../../app/api/invoices/[id]/financing/route.ts) 101–115 accepterade samma feltyp och SQL visade en ansökan utan regress. Provet avser anropets validering. Kräv en uttrycklig giltig typ i båda vägarna och verifiera att fel inte skapar en ansökan.

### F139 · P2 · Lånet beskrivs som försäljning och en utgången offert blockerar omstart

FINLOCAL-031–050 och 078–082. Konteringen för belåning och omtag stämde. [Dialogen](../../../components/invoices/InvoiceFinancingDialog.tsx) 222–227 beskrev ändå den belånade fordran som överlåten. Vid utgången offert hänvisades kunden till ny ansökan som gav 409 tills den gamla avbröts. Skilj texterna och erbjud tydlig omstart. FINLOCAL-073 ligger nära skiftet mellan UTC och svensk kalenderdag och räknas inte som ett fastställt separat fel.

### F140 · P1 · Framtida underskrift godkänns och en felaktig dag går inte att rätta

ANNUALFIX-015–044. Manuell markering och avbryt fungerade för ordinarie provdag. Datumet 2099-01-10 sparades som undertecknat, passerade signaturkontrollen och syntes i PDF-utkastet. På balansdagen 2025-12-31 gick markeringen igenom men förkontrollen anmärkte efteråt. Ett försök att rätta gav 409. Nytt utkast ärvde den felaktiga underskriften.

Samordna [registrering](../../../app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/signatures/[signatureId]/route.ts) 18–28 och 83–96 med [förkontroll](../../../lib/bokslut/arsredovisning/preflight.ts) 227–267 och [PDF](../../../lib/bokslut/arsredovisning/arsredovisning-pdf.tsx) 424–432. Validera före markering och tillåt spårbar ersättning med ny version. Prova balansdagen, dagen efter, i dag och i morgon.

### F141 · P1 · Ett andra godkännande av samma omöppning ger serverfel

ANNUALFIX-050–063. Vid omtag efter ett riktigt godkännande av det förberedda ärendet gav servern 500. Inget andra bokföringsbeslut genomfördes. [Godkännandet](../../../app/api/bookkeeping/fiscal-periods/[id]/reopen/[requestId]/approve/route.ts) 44–48 använder en kod som saknar väntad hantering i [felöversättningen](../../../lib/errors/get-structured-error.ts) 232–240. Returnera befintligt beslut eller en begriplig konflikt. Testa två öppna flikar.

### F142 · P1 · Rättning av blandad moms släcker rapportvyn

ANNUALFIX-090 och 130–141. Rättelse av varuimport och en verifikation med två skattesatser gav 500. I det blandade exemplet visades två Korrigera. Efter klick försvann perioden och Hämta med React-fel 31. Omladdning återställde vyn. SQL visade ingen ny felbokning. Endast anslutningsstatusen i webbläsaren var simulerad.

Avgränsa [möjliga rättelser](../../../app/api/reports/vat-declaration/rc-basis-gaps/fix/route.ts) 98–127 redan i kontrollistan. Visa text ur felet i [panelen](../../../components/reports/SkatteverketPanel.tsx) 176 och 614. Hänvisa till manuell rättning och bevara periodvalet. Omprova utan omladdning.

### F143 · P1 · Historisk valutakurs ersätts utan varning vid avbrott

PROVIDERSTATES-023–037. Med extern nättrafik avstängd begärdes kurser för 2025-02-04. EUR, USD, GBP, NOK och DKK gav 200 med 11,50, 10,50, 13,50, 1,00 respektive 1,55 och datumet 2026-12-26. Uppgift om reservvärde saknades. I leverantörsformuläret verifierade vi datumet både på skärmen och i anropet. EUR-fältet fylldes med 11,50 utan varning. Manuell rättning behölls. Ingen leverantörsfaktura sparades.

[Valutakällan](../../../lib/currency/riksbanken.ts) 43–54 och 98–125, [kursanropet](../../../app/api/currency/rate/route.ts) 31–44 och [formuläret](../../../app/(dashboard)/supplier-invoices/new/page.tsx) 540–565 behöver visa källa, kursdatum och status. Kräv uttrycklig bekräftelse eller manuell kurs när historisk kurs saknas. Prova helg, gammal faktura och avbrott.

### F144 · P2 · Kursdatum och kommunlista ger svårtolkade fel

PROVIDERSTATES-021 och 033. Omöjligt datum 2025-13-40 gav 500 från kursanropet. [Kommunlistan](../../../app/api/salary/tax-tables/kommuner/route.ts) gav också 500 i det isolerade avbrottsprovet. Validera datum som kalenderdag och skilj saknad extern källa från programfel. Prova begriplig återgång utan att rensa formuläret. Endast avbrottsläget för den externa källan har prövats här.

## Team, byrå och inkorg

### F145 · P1 · Inbjudan visas som skickad trots avvisad leverans

INVITELOCAL-036–049 och 069–082. För både bolag och byrå avvisade simulatorn meddelandet. Leveransjournalen visade failed men API gav 200 eller 201 med väntande inbjudan och gränssnittet uppgav att den var skickad. Direkt omförsök gav 409 utan ny leverans. Efter simulerad utgång gick förnyelse igenom i båda fallen.

Skilj skapad inbjudan från mottagen leverans i [medlemsvägen](../../../app/api/company/members/invite/route.ts) 192–216 och [byråvägen](../../../app/api/agency/staff/invite/route.ts) 150–176. Visa misslyckad leverans med åtgärd för rättad adress och omsändning. Kontrollera en aktiv inbjudan med rätt antal försök.

### F146 · P1 · Avslutad eller nekad byråkoppling kan inte begäras på nytt

INVITELOCAL-103–104, 112–115, 121 och 130. Ändring till Revision sparades. Efter avslut gick kunden inte att välja för nytt uppdrag. Ny begäran gav 409 och ended efter direktanslutning, återkallad begäran och även efter ett nej utan föregående godkännande.

[Urvalet](../../../app/(dashboard)/agency/clients/page.tsx) 46–58 och [kopplingen](../../../app/api/agency/clients/route.ts) 114–126 bör skilja historiska ärenden från aktiva. Erbjud en ny förfrågan med nytt beslut och bevara avslutade uppdrag. Verifiera båda parters vyer före och efter en ny inbjudan.

### F147 · P2 · Kundvalet saknar namn och ett nej beskrivs som återkallad åtkomst

INVITELOCAL-084 och 126–128. [Kundväljaren](../../../components/agency/AddClientDialog.tsx) 117–121 saknade tillgängligt namn. [Bekräftelsen](../../../components/settings/CompanyAgencyLinksSection.tsx) 62–73 och 132–134 varnade för förlorad åtkomst trots att SQL inte visade något godkännande. Läs upp fältnamnet och skilj ett avslag från ett avslutat uppdrag. Omprova med tangentbord och skärmläsare.

### F148 · P1 · Dubblettvarning saknas i dokumentlistan

INBOXLOCAL-005–006 och 024. SQL och enskild hämtning visade en möjlig dubblett. Listans svar och gränssnittet saknade varningen. Ta med samma uppgift i [inkorgens urval](../../../extensions/general/invoice-inbox/index.ts) 556–562 som [arbetsytan](../../../components/extensions/general/InvoiceInboxWorkspace.tsx) 1117–1127 förväntar sig. Kontrollera att varningen finns före matchning, även efter filterbyte.

### F149 · P1 · Omtolkning sparas utan händelse och lämnar dokumentet i felkön

INBOXLOCAL-010–014, 066 och 081–082. En lyckad ändring saknades både i SQL-historik och hämtad historik. Typen DocumentExtractionOverridden saknades i händelsetabellen som [historikens främmande nyckel](../../../supabase/migrations/20260418130000_processing_history.sql) 85 pekar på. Ytterligare en lyckad omtolkning behöll status error.

Registrera händelsetypen och använd dokumentets ursprungliga historikreferens i [tillägget](../../../extensions/general/invoice-inbox/index.ts) 175, 353, 603 och 793–814. Stäm av ändring, köstatus och historik som ett sammanhängande resultat. Testa även avbruten historikskrivning.

### F150 · P1 · Omöjligt datum och ogiltig valuta sparas i inkorgen

INBOXLOCAL-016–018, 067 och 079–080. Datumet 2026-02-30 sparades. Valutan SE avvisades vid deländring men accepterades vid full omtolkning och ersatte SEK. Dela validering mellan [båda vägarna](../../../extensions/general/invoice-inbox/index.ts) 93–126 och 739–740. Omprova med skottår, ogiltig månad och kända valutakoder. Felaktiga värden ska lämna tidigare fält orörda.

### F151 · P1 · Transaktionen behåller dokumentlänken efter byte och radering

INBOXLOCAL-037–049 och 060–076. Vanlig matchning och ångring fungerade. Vid direkt byte låg första länken kvar även efter ånger. På mobil gick det att ta bort en kopplad inkorgspost trots uppmaning att först koppla loss. Posten försvann och transaktionen behöll document_id. Dokumentet saknades i listan över kopplade.

Samordna [matchning och radering](../../../extensions/general/invoice-inbox/index.ts) 1058–1140 och 1670–1698 med [knapparna](../../../components/extensions/general/InvoiceInboxWorkspace.tsx) 1456–1457 och 1704–1719. Gör byte och borttagning atomiska eller stoppa dem med tydlig åtgärd. Verifiera båda transaktionerna efter omladdning.

### F152 · P1 · Åtgärder på borttagen inkorgspost ger motstridiga besked

INBOXLOCAL-055 och 058. Läsning efter borttagning gav 500 medan koppling av leverantör på samma borttagna post gav 200. [Läsning och ändring](../../../extensions/general/invoice-inbox/index.ts) 623–631 och 1000–1009 behöver kontrollera att rätt rad finns och faktiskt påverkades. Öppna två flikar, radera i en och verifiera ett begripligt besked och uppdaterad lista i den andra.

## Lön, bolagsregister och administration

### F153 · P1 · Namnar skriver över varandras lönebesked i ZIP-filen

SLIPLOCAL-014 och 019–048. Attesterad lön för fyra anställda gav 90 000 kr brutto, 27 000 kr i skatt och 63 000 kr netto. I det isolerade namntestet gav samtliga fyra enskilda PDF-hämtningar 200. Med två lika namn innehöll ZIP-filen tre dokument. Kvittot uppgav fyra. När en av namnarna bytte efternamn hittade vi alla fyra förväntade nettolöner exakt en gång i arkivet.

Ge filerna unika namn med exempelvis löpnummer i [lönevyn](../../../app/(dashboard)/salary/runs/[id]/page.tsx) 211–235. Räkna faktiskt tillagda filer och visa vilka besked som saknas. Prova likadana namn, namn som blir lika efter filnamnsanpassning och ett avbrutet anrop.

### F154 · P1 · Bokstaven Ł i efternamnet stoppar PDF-svaret

SLIPLOCAL-019–022, 026–028, 034–036 och 039–041. Ett individuellt besked gav 500. Loggen visade att tecknet med värde 321 inte kunde användas i svarshuvudet. Med både det namnet och två namnar fick både mobil och dator tre lyckade PDF-svar men bara två filer i arkivet. Ändrat efternamn på den tredje provpersonen gav 200 och rätt nettolön.

Skilj dokumentets text från [nedladdningens filnamn](../../../app/api/salary/runs/[id]/payslips/[employeeId]/pdf/route.ts) 163–171. Använd ett kompatibelt reservnamn och en UTF-8-kodad filnamnsparameter. Testa svenska, polska och andra namn i både enskild hämtning och arkiv.

### F155 · P2 · Personalformuläret utlovar ett avstängt utskick

SLIPLOCAL-015–018, 024, 030, 032 och 038. [Utskicket](../../../app/api/salary/runs/[id]/payslips/send/route.ts) 23–32 är avsiktligt avstängt och gav 503. Ingen knapp i lönevyn, leverans i journalen eller kontakt med simulatorn. [Personalformuläret](../../../app/(dashboard)/salary/employees/new/page.tsx) 132 säger ändå att e-post behövs för att skicka besked. Visa samma tillgänglighet i hjälptext och lönevy och hänvisa till fungerande nedladdning.

### F156 · P1 · Uppgifter från första företaget följer med vid byte av organisationsnummer

REGISTRYLOCAL-054–059. Efter ett simulerat första sökresultat fick nummer två ett verkligt lokalt svar om otillgänglig leverantör. Resultatkortet försvann. Namn, adress, postnummer och ort från första bolaget låg kvar både vid bytet och när numret tömdes. Ingen registrering skickades.

Knyt automatiskt ifyllda data till sökningen i [registreringen](../../../app/(auth)/register/page.tsx) 124–137 och 174–180 samt [uppslaget](../../../components/company-registry/useCompanyRegistryLookup.ts) 51–58 och 86–93. Rensa ersatta förslag, bevara egna ändringar och testa snabba byten med svar i fel ordning.

### F157 · P1 · Misslyckad registerimport markeras med tillämpade fält

REGISTRYLOCAL-028–045. Jämförelsevyn simulerades för att nå importknappen. Båda riktiga importförsöken gav 503. Inställningar och sparad registerkopia var oförändrade. Båda loggraderna angav unavailable men satte applied_safe_fields till sant. Manuell ort gick att ändra, läsa tillbaka och återställa.

[Synkroniseringen](../../../app/api/company-registry/bolagsverket/sync/route.ts) 34–42 och 99–114 bör skilja begärda uppdateringar från genomförda. Stäm av logg, inställningar och visad bekräftelse vid avbrott, delvis fel och framgång.

### F158 · P2 · Avbruten läsning visas som att registerkopian saknas

REGISTRYLOCAL-024–027. Vid simulerad avbruten läsning visades Inga registeruppgifter har sparats ännu. SQL visade en kopia och nästa sidbesök visade den igen. [Hämtningen](../../../components/settings/BolagsverketRegistrySection.tsx) 34–46 och [resultatvyn](../../../components/settings/BolagsverketRegistryView.tsx) 124–127 bör ha separata lägen för tomt svar och fel. Erbjud att läsa den sparade kopian igen utan ny import.

### F159 · P1 · Administratören kan inte nå alla bolag och kontrollfiltret missar träffar

OFFICELOCAL-004–014 och 048–058. SQL visade 121 respektive 122 bolag vid mätningarna under pågående prov. Listan stannade vid 100 kort utan nästa sida. Av fyra bolag med kontrollpunkter visades tre. Visar angav hela antalet bolag. Filtrering på det egna bolaget utan kontrollpunkter gav Visar 1 och en tom lista. Organisationsnummer med bindestreck gav noll av en väntad träff.

[Bolagsurvalet](../../../lib/platform/company-overview.ts) 130–156 begränsar resultatet före filtrering. [Listan](../../../app/(dashboard)/platform/companies/page.tsx) 62 och 98–130 behöver samma urval för räknare och kort, stabil sortering, sidbyte och normaliserad sökning. Omprova över 100 bolag med kontrollpunkter på båda sidor om gränsen.

### F160 · P1 · Skapat räkenskapsår visas som fel

OFFICELOCAL-023–032. Efter Skapa räkenskapsår visade bolagskortet NEXT_REDIRECT som fel. SQL innehöll rätt år och Administrera bokslut öppnade rätt bolag och period. Även de två lokala felsökningsrapporterna och deras loggposter stämde.

[Serveråtgärden](../../../app/(dashboard)/platform/companies/[companyId]/actions.ts) 7–12 och 192–198 fångar den lyckade omdirigeringen som ett fel. Lägg framgångssteget utanför felhanteringen. Omprova bekräftelse, omladdning och omtag utan dubbla räkenskapsår.

### F161 · P2 · Alla bolag försvinner utanför mobilens högra kant

OFFICELOCAL-065–067. Vid 390 px var bolagskortet 42 px för brett. Före automatisk centrering syntes 100 procent av Felsökningsrapport, 87 procent av Administrera bokslut och 0 procent av Alla bolag. Testverktygets tryck fungerade efter förflyttning.

Tillåt radbrytning av [åtgärderna](../../../app/(dashboard)/platform/companies/[companyId]/page.tsx) 68–75 inom [sidramen](../../../components/nordklart/NordklartShell.tsx) 14–21. Prova första visningen med 320, 390 och 430 px, större text samt vanlig vertikal rullning.

### F162 · P2 · Avbryt och Escape ger olika resultat i supporten

OFFICELOCAL-003, 034–047 och 068–079. Avbryt behöll text och aktiv Skicka när dialogen öppnades på nytt. Escape tömde texten. Inledande och avslutande blanksteg runt F-skatt gav noll sökträffar i stället för tre. Superadmin aktiv såg ut som en knapp utan synlig respons. Hjälpen öppnades via tangentbord och de båda nedladdade mallarna motsvarade källfilerna byte för byte. Inga supportmeddelanden skickades.

Gör [stängningsvägarna](../../../components/ui/support-link.tsx) 69–73 och 137 konsekventa och ange om ett utkast sparas. Normalisera [hjälpsökningen](../../../app/(dashboard)/help/page.tsx) 306–312 och visa [statusen](../../../app/(dashboard)/platform/page.tsx) 46 som status. Omprova med tangentbord, mus och pekskärm.

## Vad fungerade och var tog proven slut

- **Leverans och periodisering.** OUTBOX-008–025 och 039–054. Vid 390 och 1 440 px fungerade avbryt och bekräfta. Lokal mottagare registrerade PDF, ämne och innehåll. En faktura på 125 kr gav en enda bokning även vid medveten omsändning. Efter avvisad leverans gick adressen att rätta med bibehållet nummer. F105 återkom vid e-postleverans med 100 kr på 2970 och noll scheman. JOBCYCLE-010–016 visar att ett separat förberett schema bokade exakt 33,33 kr en gång trots omtag.
- **Dokument.** INBOXLOCAL-083–088. Markering, avmarkering, avbruten och bekräftad gruppborttagning fungerade på mobil med syntetiska dokumentuppgifter. Filförhandsvisning, verklig tolkning och inkommande e-post ingick inte i de proven. JOBCYCLE-020–021 omfattade 40 dokument. Av dem verifierades 18, övriga 22 saknade tillgänglig fil i den tillfälliga lagringen. Ingen slutsats om förlorade produktionsfiler kan dras.
- **Scheman.** Alla 17 lokala jobbrutter och deras 21 metodkombinationer fick svar. JOBCYCLE-017–035 täcker bland annat bokslut, prisaktivering, tomma anslutningar, leveransköer och underhåll. Debet, kredit och antal bokförda rader var oförändrade efter de övriga jobben. Faktisk tidsstyrning i drift, inkopplad bank, externa kvittenser och verkliga leveranser återstår.
- **Abonnemang.** PROVIDERSTATES-001–019. Ett nytt önskemål om planbyte sparades en gång. Dubblett och konkurrerande uppsägning avvisades. Aktiv plan låg kvar. Kassa och kundportal gav väntat avslag utan betalleverantör. Ingen debitering genomfördes.
- **Databas.** Första kopian innehöll 100 258 bokförda eller vända verifikationer och 300 770 rader. Andra kopian innehöll 100 200 sådana verifikationer och 300 562 rader. Båda hade noll obalanserade verifikationer, noll periodavvikelser och noll registrerade AGI-inlämningar. En separat summering av kopia två gav samma 12 724 484,74 kr i debet och kredit. Rätt belopp i reskontra, deklaration och enskild fil måste ändå kontrolleras för varje affärshändelse.

## Svarstider och effektivitet

Bland de 389 uppmätta stegen med HTTP-svar låg medianen på 90 ms och den 95:e percentilen på 685 ms. Nio tog minst en sekund. Filtrera på **Minst en sekund** för att se stegen. De fyra längsta var bokslutets förslag och stängning före och efter omöppning, från 2 172 till 2 995 ms. Provserierna blandar direkta anrop, klick fram till svar och väntan på lokala tjänster. Flera prov kördes samtidigt. Tiderna beskriver labbet och är inte ett kapacitetsmått för drift.

[Befintliga lastprov](prestanda.md) visar större väntetider vid samtidiga byråuppgifter. Börja med att mäta de långsamma stegen separat vid 1, 25, 100 och 250 användare. Mät från klick till användbar vy och mät databasens del av tiden separat. Kontrollera samtidigt fullständiga urval, rätt företag och rätt belopp. Jämför samma datamängd före och efter en förändring. Kortare svarstid med saknade rader räknas som fel.

## Prioriterad rättning och nytt godkännande

1. **Ekonomi och rapporter.** Stoppa berörda automatiska förlopp inför användning. Stäm av kundfordringar mot 1510 och bank. Kontrollera alla avgifter per faktura, resultat efter omöppning, momsens ingående balans, rättelser och saknade frister. Kontrollera förekomsten i verklig miljö med läsbehörighet före beslut om rättning.
2. **Applikation och databas.** Följ varje belopp från klick till SQL och slutrapport. Lägg in regressionsprov för ordinarie flöde, avbrott, omtag och parallell körning. Rätta bokförda belopp med spårbar vändning enligt projektets regler. Jämför verklig schemaversion och tjänsteversion innan lokala schemafel klassas som driftfel.
3. **Gränssnitt och drift.** Kräv rätt status efter omladdning, rätt antal och innehåll i filer samt användbara knappar utan automatisk centrering. Kör integrationer i respektive leverantörs testmiljö. Kontrollera tidpunkt, leveransstatus, kvittens och återhämtning. Följ upp de återstående metoderna och tidigare blockerade steg i matrisen.
