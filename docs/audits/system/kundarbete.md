# Kundarbete, betalningar och perioder

**Sjunde omgången · 26 december 2026 · 1b1bee5**

**Avvakta med godkännande.** Den största nya risken är att användaren kan få ett trovärdigt besked trots att beloppet, kundkopplingen eller sparandet är fel. Stäm av de fyra källorna för samma affärshändelse före godkännande. Kontrollera vad användaren ser, vad API:t svarar, vilka poster som finns kvar och vad som faktiskt följer med i filen.

| Händelse | Synligt besked | Oberoende kontroll | Risk |
|---|---|---|---|
| Rätta två gamla inbetalningar | Båda rättade | 1510 är noll, reskontran kräver 875 kr | Kunden kan krävas på nytt |
| Justerad skatt och avgift | 12 898,20 kr i panelen | 12 600 kr i huvudbok och AGI, 12 800 kr i betalfil | Filen skulle betala 200 kr för mycket mot underlaget |
| Ändra F-skatt | Inställningen sparas | Den klara systemfristen är borta, inga nya F-skattefrister | Förlorad historik och utebliven påminnelse |
| Markera periodiserad faktura som skickad | Klart, 360 kr på 2970 | Noll scheman, första månadens intäkt 0 kr i stället för 120 kr | Fel periodresultat |
| SIE vid låst efterföljande år | Operationen lyckades | Importen misslyckades, inga nya verifikationer | Integrationen kan fortsätta på ofullständig bokföring |

[Alla steg](underlag/extra-prov.tsv) · [Metodtäckning](underlag/extra-metoder.tsv) · [Återstående prov per metod](underlag/extra-kvar.tsv) · [Tider för bolagsbyte](underlag/extra-tider.tsv) · [SQL efter körningen](underlag/extra-kontroll.txt) · [Omtest](../../../tests/audit/README.md)

## Resultat och avgränsning

**1 147 steg gav 986 godkända, 158 avvikelser och 3 blockerade.** En avvikelse gäller ett prövat villkor. Samma fel kan påverka flera efterföljande steg. F99–124 är grupperade fynd med föreslagen prioritet, inklusive ett antal riskbedömningar. Tidigare fynd kvarstår. Den lokala kopian började vid slutet av omgång fyra, precis som vid de två föregående omgångarna. En ny kopia förklarar varför totaler i SQL skiljer sig mellan omgångarna.

| Provserie | Godkända | Avviker | Blockerade | Omfattning |
|---|---:|---:|---:|---|
| ROWMOBILE | 103 | 2 | 0 | Kundbyte, vanlig svepning och centrerat tryck vid 390 px |
| ROWDESKTOP | 105 | 0 | 0 | Samma 100 bolag med annan konsult vid 1 440 px |
| ROWACTIONS | 77 | 0 | 2 | Bankkort, menyer, dialoger, bilagor och prov av rollknappar |
| CUSTOMERLIFE | 63 | 47 | 0 | Kundens livscykel, arkiv, fakturaval och borttagning |
| TEAMUI | 174 | 26 | 0 | Fem roller, beslut, inbjudan, byrå, team och avslut |
| ACCRUALCYCLE | 65 | 13 | 0 | Leverantör och kund, upplösning, kreditering, omkörning |
| YEARAPI | 41 | 10 | 1 | Dokumenterat bokslutsflöde, låsning och import |
| YEAROPEN | 43 | 5 | 0 | Kontrollbolag med öppet år vid bokslut |
| ASSISTPREFS | 65 | 4 | 0 | Profil, minne, konversation, lokal FAQ och flikbyten |
| READBACK | 56 | 0 | 0 | Ett separat bolag med en försäljning, register, rapporter och filer |
| ADDON | 46 | 18 | 0 | Bolagsuppgifter, läsning, sparande, omladdning och nytt försök |
| BATCHBOOK | 57 | 16 | 0 | Ingående balans, rättning av gamla betalningar, massmatchning |
| TAXLOCAL | 91 | 17 | 0 | Två löner, AGI, betalfil, markering och skattefrister |

**Metoder.** 392 riktade HTTP-svar på 147 kombinationer av metod och väg, varav 29 svar med 5xx. 41 metoder fick första dokumenterade svaret. Alla 60 som tidigare bara hade ett svar fick nu en jämförelse. Sammanlagt 521 av 636 har minst en jämförelse. Här ingår även fel, avslag och lokala omdirigeringar. För 115 saknas eget svar i mätningen. Tabellen Återstående metoder anger fil, metod och föreslaget prov. Ett lyckat svar kan fortfarande dölja ett fel i följande steg.

**Databas.** Hela labbet, inklusive de första försöken och omprov, hade 100 235 bokförda och vända verifikationer med 300 655 rader. Debet och kredit var vardera 12 960 641,28 kr. Ingen av dessa verifikationer hade färre än två rader eller obalans. Ingen låg i fel bolag eller utanför sitt år i just denna kopia. F71 från den separata sjätte omgången har inte omprövats här. Samtliga tillfälliga integrationsklienter var avslutade. Nio lönekörningar hade genererad AGI, noll hade registrerad inlämning. Upprepade provbolag förklarar fyra återöppnade fakturor i slutkontrollen mot två i det redovisade slutprovet. Summera inte omproven till en skada i drift.

## Betalning, skatt och kalender

### F99 · P0 · Rättning av en dubbelbokning återöppnar betalda fakturor

BATCHBOOK-025–050. Förbered en tidigare fakturabokning och en kontantbokning som upprepar intäkt och moms. Alla verifikationer skapades via appen. Historiska fakturor, betalningar och bankkopplingar lades in som egna provrader. Kör en enskild rättning av 375 kr, sedan massrättning av kvarvarande 500 kr. Båda gav HTTP 200, en rättad och noll misslyckade. Bankens nettobelopp, intäkt 700 kr, moms 175 kr och konto 1510 stämde. Betalningsraderna försvann. Bankraderna tappade fakturakopplingen. Båda fakturorna blev förfallna med noll betalt. Listan över rättningsbehov blev tom. Kundreskontran avvek med **875 kr**.

[Kontanträttelsen](../../../app/api/bookkeeping/fix-cash-mismatch/route.ts) 179, 203–218 förutsätter att betalningen finns kvar. [Återföringen](../../../lib/bookkeeping/engine.ts) 603–608 anropar [betalningssynkroniseringen](../../../lib/bookkeeping/payment-sync.ts) 149–193 som tar bort betalningen före omlänkning. Stoppa användning av rättningsfunktionen tills storno, ny bokning och löpande betalningskoppling kan genomföras tillsammans. Kontrollera att exakt en rad länkats om. Omtesta enskilt, i grupp, efter avbrott och en gång till. Kräv betald status, ursprungligt datum, två betalningar, två banklänkar och noll differens. Bevara bokföringshistoriken.

### F100 · P0 · Skattebetalningens belopp skiljer sig mellan lön, AGI, skärm och betalfil

TAXLOCAL-020–029, 046, 055–065. Justera skatt från 6 300 till 6 100 kr och avgift från 6 598,20 till 6 500 kr. 2710 och 2731 samt AGI-fälten 497 och 487 gav 6 100 och 6 500. Deklarationsraden sparade 6 300 och 6 500. Skärmen summerade de båda ursprungsvärdena. Bankgirofilens betalrad och slutpost gav 12 800 kr. Webbläsarens nedladdning och den separata API-hämtningen var byte för byte identiska. Ingen överföring gjordes.

[AGI-genereringen](../../../lib/salary/agi/generate-declaration.ts) 416–427, 508, 537 och 575 använder delvis körningens tidigare skattesumma. [Lönesidan](../../../app/(dashboard)/salary/runs/[id]/page.tsx) 547–553 läser ursprungsbeloppen. [Betalfilen](../../../app/api/skatteverket/tax-payments/[period]/payment-file/route.ts) 35–50 summerar deklarationsraden. Använd en gemensam beräkning efter justering och stoppa filskapande vid oförklarad differens. Prova skatt och avgift var för sig och tillsammans. Kontrollfallet utan justering hade 12 898,20 i fil mot 12 898 i heltalsfälten i XML, TAXLOCAL-081–084. Fastställ avrundningsregeln separat. Den förklarar inte differensen på 200 kr.

### F101 · P1 · Betalfilen kan ange en lördag och förfallodagen varierar mellan vyer

TAXLOCAL-047, 062, 077, 087–088. Novemberlönen fick 12 december 2026, en lördag, i fil och panel. Appens övriga kalenderregler för provbolaget gav 14 december. För decemberlönen visade panelen 12 januari 2027 mot kalenderns 18 januari. [Betalpanelen](../../../components/salary/TaxPaymentPanel.tsx) 41–49 och [filvägen](../../../app/api/skatteverket/tax-payments/[period]/payment-file/route.ts) 99–102 väljer den tolfte. Den tidigare januaridagen är ett medvetet val i filkoden. Skilj planerad betalningsdag från förfallodag i texten. Jämför [kalenderreglerna](../../../lib/tax/deadline-config.ts) 149–177 och verifiera helg, januari, augusti, årsskifte och bankens regler i testmiljö. Ingen slutsats om bankens faktiska behandling.

### F102 · P1 · Ny betalningsbekräftelse skriver över första tidpunkten

TAXLOCAL-089–101. Första manuella markeringen syntes korrekt efter omladdning. Ett nytt anrop med samma period ändrade första tidpunkten i SQL. [Markera betald](../../../app/api/skatteverket/tax-payments/[period]/mark-paid/route.ts) 43–46 bör bevara befintlig bekräftelse. Verifiera två samtidiga klick och omförsök efter nätverksavbrott. Separat rättelse behöver egen historik.

### F103 · P0 · Avklarad systemfrist raderas när nya datum inte går att skapa

TAXLOCAL-003–010, 102–108. Första genereringen gav 500 och noll nya AGI-frister. Förbered en systemfrist i SQL och markera den klar i appen. Vid ny generering försvann den trots att anropet misslyckades. Samma sak inträffade när F-skatt aktiverades. Inställningen sparades med 200, men nya F-skattefrister saknades. En separat manuell frist fanns kvar.

[Generatorn](../../../lib/tax/deadline-generator.ts) 76–83 raderar även slutförda systemfrister före separat skrivning 139–163. Loggen visade att obligatoriskt user_id saknades. [Inställningarna](../../../app/api/settings/route.ts) 98–116 returnerar ändå framgång. Bevara slutförda poster och uppdatera enbart framtida öppna datum i en databastransaktion. Visa tydlig status vid delvis misslyckat sparande. Omprova automatisk och manuell generering, upprepad inställningsändring och fel mitt i körningen.

## Periodiseringar, bokslut och import

### F104 · P0 · Leverantörsfakturan kostnadsför hela beloppet före avtalstiden

ACCRUALCYCLE-003–008 och 041. Ange tre framtida månader och 1790 på en svensk leverantörsrad med 240 kr netto och 60 kr moms. Registrering gav 200. Alla tre periodfälten saknades i SQL. Inget schema skapades. Konto 1790 fick 0 och 6110 fick 240 kr. Resultatet sjönk med 240 kr direkt. Formuläret saknade den funktion som [periodiseringssidan](../../../app/(dashboard)/bookkeeping/periodiseringar/page.tsx) 233–239 beskriver.

För in uppgifterna i [valideringen](../../../lib/api/schemas.ts) 623–649, formuläret och [registreringen](../../../app/api/supplier-invoices/route.ts) 150–180. Koppla in [schemaskapandet](../../../lib/bookkeeping/accruals/from-invoices.ts) 33 vid bokföring. Omprova utan förberedda rader. Före första månaden ska 240 kr finnas på 1790. Efter tre upplösningar ska 6110 ha tre gånger 80 kr och 1790 noll. Stäm av moms och skuld.

### F105 · P0 · Periodiserad kundintäkt lämnas på 2970

ACCRUALCYCLE-051–068. Vanligt skapande föll åter på F01 och F02. På ett separat syntetiskt utkast fungerade ordinarie radändring med 360 kr över tre månader från innevarande månad. Manuell leveransmarkering gav 200 utan utskick. SQL visade 1510 +450, 2970 −360 och 2611 −90. Antal scheman var noll. Körning av förfallna upplösningar gav 200. Intäkten 120 kr saknades och hela beloppet låg kvar på 2970.

[Markera skickad](../../../app/api/invoices/[id]/mark-sent/route.ts) 92–111, 197–201 behöver anropa [kundens schemaskapande](../../../lib/bookkeeping/accruals/from-invoices.ts) 101 enligt [fakturaradens avtal](../../../lib/invoices/build-invoice-write.ts) 433–448. Kontrollera efter första månaden att 2970 är −240 och 3001 är −120. Upprepa markering och upplösning, inklusive månadsskifte, och kräv exakt ett schema.

### F106 · P0 · Full kreditering lämnar kostnad och negativ periodisering

ACCRUALCYCLE-016–040 och 042–050. Förbered ett eget schema till en annan leverantörsfaktura bokförd på 1790. Två förfallna månader på sammanlagt 200,01 kr, avbruten upplösning och bekräftad upplösning av resterande 200 kr fungerade. Full kredit gav 200 men schemat förblev avslutat med status completed. Saldo 1790 var −400,01 kr och 6110 +400,01 kr. Moms och leverantörsskuld var noll. Rapporten visade fortfarande kostnaden. Detta förutsätter ett befintligt schema och är ett separat prov från F104.

[Krediteringen](../../../app/api/supplier-invoices/[id]/credit/route.ts) 91–188 saknar koppling till [återföring av scheman](../../../lib/bookkeeping/accruals/service.ts) 566–586. Prova hel och delvis kredit före, mitt i och efter upplösning. Kontrollera noll kvar efter full kredit, en spårbar återföring per bokning och korrekt öresrest. I ett annat prov, ACCRUALCYCLE-069–078, hindrade ett saknat konto inte övriga scheman och den försenade posten bokfördes exakt en gång efter rättning.

### F107 · P0 · Integrationens SIE-import rapporterar framgång efter återställd transaktion

YEARAPI-038–050 och YEAROPEN-034–046. Importera en fil med en verifikation på 175,35 kr under 2024 när 2025 är låst respektive stängt. Anropet gav 202. Uppföljningen returnerade status succeeded och samtidigt result.success false. Databasen hade en misslyckad import med SIE_NEXT_PERIOD_LOCKED och noll bokningar i importåret. Kontrollfilen för 2023 med öppet efterföljande år gav en bokning på 175,35 kr. Nytt försök med samma lyckade fil gav avslag och inget nytt original.

[SIE-importen i v1](../../../app/api/v1/companies/[companyId]/imports/sie/route.ts) 375–395 slutför operationen när importfunktionen returnerar även om resultatet anger fel. Pröva resultatflaggan före slutstatus. Säkerställ samma felkod i importlogg, operation och klientbesked. Testa omförsök efter att orsaken till felet lösts.

### F108 · P1 · Dokumenterad ordning för bokslut går inte att slutföra

YEARAPI-020–037. Förslag i öppet år gav 100 kr i resultat. Följ [låsning före bokslut](../../../app/api/v1/companies/[companyId]/fiscal-periods/[id]/year-end/route.ts) 40–49. Kontrolltjänsten svarade redo med noll anmärkningar och balanserad saldobalans. Ny förhandsvisning gav 400. Det tidigare förslaget togs emot med 202 men misslyckades med YEAR_END_FAILED och YE_RESULT_INVALID. Ingen bokslutsverifikation eller nytt år skapades. YEARAPI-034 kunde därför inte verifiera ingående balans. Slutsteget gav 409.

YEAROPEN-020–033. Samma försäljning i ett annat öppet år klarade kontrollen, bokslutet och en ingående balans på 125, −25 och −100 kr. Året blev samtidigt stängt. [Slutsteget](../../../app/api/v1/companies/[companyId]/fiscal-periods/[id]/close/route.ts) 29–42 gav därmed 409 även här. Välj en sammanhängande ordning för lås, hämtning av förslag, bokning och stängning. Verifiera den med en integrationsklient som enbart följer dokumentationen.

I båda proven 003–009 fanns bokslutsprojektet redan från webbens årsskapande. [Projektets förhandsvisning](../../../app/api/v1/companies/[companyId]/year-end/projects/route.ts) 84–89 gav 201 och draft, samma verkliga skapande gav 400 och SQL behöll en rad. Tydliggör om förhandsvisning endast kontrollerar format och låt den upptäcka befintliga projekt.

## Bank och matchning

### F109 · P1 · Massmatchning föreslår ignorerade och redan behandlade rader

BATCHBOOK-049–068. Båda bankraderna i F99 föreslogs igen. I ett separat urval vann en ignorerad inbetalning på 250 kr över en öppen rad på samma belopp. Omkörning gav två nya förslag, med samma fakturor föreslagna på två bankrader vardera. En enskild matchning gav rätt saldo. Den slutbetalda fakturan låg fortfarande som förslag på en annan rad. Inga bokningar uppstod enbart genom förslagen.

[Massmatchningen](../../../app/api/transactions/batch-match-invoices/route.ts) 14–50 behöver filtrera ignorerade och bokförda rader och beakta befintliga förslag i databasen. Rensa inaktuella förslag när en faktura betalas. Omprova med två samtidiga körningar, samma belopp och olika referenser. Kontrollera både föreslagna och bokförda rader.

### F110 · P1 · En äldre exakt träff nås aldrig bakom 50 nyare bankrader

BATCHBOOK-069–073. Lägg 50 nyare rader utan träff framför en äldre exakt träff på 625 kr. Två körningar lämnade den äldre raden utan förslag. Samma urval behandlades igen. [Urvalet](../../../app/api/transactions/batch-match-invoices/route.ts) 14–25 behöver stabil sortering och fortsatt läsning från nästa sida. Verifiera gränserna 49, 50, 51 och 101 samt avbrott mellan två sidor.

### F111 · P1 · Bankrapporten visar en differens men saknar vägen till verifikationen

BATCHBOOK-004–018. Utan koppling till kassakonto gav [status](../../../app/api/reconciliation/bank/status/route.ts) 18–28 differensen −1 000,25 kr för 1930 medan [omatchade poster](../../../app/api/reconciliation/bank/unmatched-entries/route.ts) 24–42 gav 400. Efter en syntetisk kontokoppling fungerade knappen Märk som IB. Datum, nummer, status och saldo 1 000,25 kr behölls. Differensen blev noll och markeringen loggades. Använd samma kontourval i båda läsningarna eller visa hur kontot kopplas. Prova även vid saknat konto, utkast och fel konto.

## Kundregister och fakturaval

### F112 · P1 · Arkiverad kund går att välja för en ny faktura medan en aktiv kund saknas

CUSTOMERLIFE-038–061, 083–086, 098–100. Efter lyckad arkivering via v1 syntes kunden fortfarande i standardsökning och på kundkort utan arkivmarkering. Kunden gick att välja för en ny faktura. Ingen faktura sparades i det steget. Vyn visade 1 000 kunder när SQL räknade 1 212 aktiva. En känd aktiv kund sist i sorteringen saknades i sökning och fakturaval men fanns i CSV. Detta preciserar F03.

Samordna [kundlistan](../../../app/(dashboard)/customers/page.tsx) 140–147 och [fakturaväljaren](../../../app/(dashboard)/invoices/new/page.tsx) 295–301, 797. Sök och sidindela på servern, visa separat arkiv och kontrollera status vid sparande. Testa 999, 1 000 och 1 001 kunder med förekomst i början och slutet. Kontrollera återställning från arkiv.

### F113 · P1 · Borttagning lämnar ett fakturautkast utan kund

CUSTOMERLIFE-051–053, 065–068, 101–107. Ordinarie skapande föll åter på F02. På ett eget SQL-förberett utkast syntes både Utkast och Obetald på kundkortet. Varningen för borttagning nämnde inte fakturan. Borttagning gav 200. Utan bokföring eller utskick låg utkastet kvar med tom kundreferens. Upprepad hämtning och radering gav 404, ändring gav 500.

[Webbens radering](../../../app/api/customers/[id]/route.ts) 149–157 förlitar sig på att referensen stoppar borttagning. [Kärnschemat](../../../supabase/migrations/20240101000001_core_schema.sql) 193 tillåter att kundlänken nollställs. Visa utkast separat från obetalda fakturor. Kräv hantering av beroenden före borttagning eller erbjud arkivering. Kontrollera varje fakturastatus och ett samtidighetsfall där ett nytt utkast tillkommer.

### F114 · P1 · Kundredigering riskerar att ändra språk och Peppol när bara en anteckning ändras

CUSTOMERLIFE-003–028 och 070–082. Tio vanliga fält gick att ändra via webbanrop. Andra adressraden och betalningsvillkor gav var för sig 500. Namn med enbart blanktecken accepterades. Formuläret återgav inte sparat engelskt fakturaspråk eller Peppol-adress. Vid ändring av en anteckning innehöll begäran nytt språk och tom Peppol-adress. En avsiktligt tömd e-postadress utelämnades. **Sparandet gav 500. Värdeförlust i databasen har därför inte visats.**

Komplettera [kundkortets startvärden](../../../app/(dashboard)/customers/[id]/page.tsx) 393–405. Skicka endast ändrade fält, med en uttrycklig rensning där den är tillåten. [Kundformuläret](../../../components/customers/CustomerForm.tsx) 56–89 och 142 behöver ge synlig återkoppling även för noll dagars betalningstid. Återläs samtliga värden efter att F01 är rättat.

### F115 · P2 · Omarkivering flyttar tidpunkten och kundkortet tappar sammanhang

CUSTOMERLIFE-029–047, 064, 088–100. Upprepning med samma referens behöll arkiveringstiden. En ny begäran för en redan arkiverad kund gav 204 och flyttade tidpunkten. Förhandsvisning, flera läsningar och återställning av arkiverad kund gav 500. Dessa tidigare registerhinder omfattas av F01 och F42–43 och behåller sin prioritet. [v1 för kund](../../../app/api/v1/companies/[companyId]/customers/[id]/route.ts) 59, 295–326, 423 och 482–506 behöver stämma med de faktiska kolumnerna och behålla det första arkivdatumet. Kontrollera även att uppdateringsschemat och tillåtna Peppol-fält stämmer överens.

På webben försvann urval och sortering vid Tillbaka. Vid 390 px låg Ta bort utanför kortets synliga bredd. Avbryt, Escape, borttagning av en fristående testkund och omdirigering fungerade. Bevara listläget vid återgång och prova knappar utan automatisk centrering.

## Byrå, team och tillgänglighet

### F116 · P1 · Samtliga 100 Öppna-knappar klipps på mobil

ROWMOBILE-001–105 och ROWDESKTOP-001–105. Två konsulter öppnade 99 mindre provbolag och sist det stora testbolaget. Vid 390 px hade tabellen 732 px innehåll i en 356 px bred behållare med dold horisontell överbredd. Fyra vanliga svep gav noll förflyttning i sidled. Noll av 100 knappar låg inom synlig bredd. På dator var 100 av 100 synliga i sidled.

Efter att testverktyget uttryckligen centrerat knappen fungerade varje enskilt tryck och klick. **200 av 200** gav rätt målvy, synligt bolagsnamn och rätt aktivt bolag i SQL. TEAMUI-102–106 bekräftade problemet även med en enda aktiv kund. Ge [kundtabellen](../../../app/(dashboard)/agency/clients/page.tsx) 90–119 en åtkomlig åtgärd i varje mobilrad eller fungerande horisontell rullning. Verifiera med pekskärm och tangentbord utan programmatisk centrering.

### F117 · P1 · Accepterad inbjudan landar på marknadsföringen

TEAMUI-092–099, 117–122, 189–197. Efter accept av bolagsinbjudan eller byråinbjudan med kund blev medlemskap och vald arbetsyta rätt i SQL. Webbläsaren gick till den publika startsidan. Manuell öppning av /app fungerade. Byrå utan kund gick till /agency. Styr [inbjudningssidan](../../../app/invite/[token]/page.tsx) 98–99 och 202 till den relevanta arbetsytan. Prova gammal och ny användare med och utan aktiv kund. Inbjudningarna var lokalt förberedda. Utskick och leverans är oprövade.

### F118 · P1 · Team visar tre olika sammanhang och byråmenyn tappar sitt läge

TEAMUI-147–154, 184 och 190–197. Två aktiva byråmedarbetare i SQL. Klick på Team i byråmenyn öppnade bolagets inbjudningsformulär i en dialog. Omladdning på samma adress /settings/team visade i stället det personliga teamet med en person. I byrå utan kund saknades länkar till byrå och kunder i mobilmenyn trots rätt arbetsyta i SQL. Efter återbyte till bolag var mobilmenyn fortfarande öppen vid mätningen.

Ge byråns personal en entydig väg i [menybyggaren](../../../lib/navigation/nav-builder.ts) 120–136. Samordna [dialogens sektioner](../../../components/settings/sections/index.ts) 24–39, [helsidan](../../../app/(dashboard)/settings/team/page.tsx) och [arbetsytans menyval](../../../app/(dashboard)/layout.tsx) 92–119. Omtesta direktlänk, klick, omladdning, bakåt och arbetsytebyte. Stäm av rätt grupp, antal personer och roller.

### F119 · P1 · Avslutat byråuppdrag står kvar med aktiv Öppna-knapp

TEAMUI-177–180. Noll aktiva och en avslutad relation i SQL. Kunden syntes fortfarande i listan utan avslutsmarkering och med Öppna. Personen ägde även kundbolaget. Provet visar ett fel i listan och avgör inte vad en konsult utan eget ägarskap kan göra. Filtrera [uppdragslistan](../../../app/(dashboard)/agency/clients/page.tsx) 20–39, 105–118 efter aktiv relation. Visa historik separat och omprova med en konsult och en ägare.

### F120 · P1 · Inbjudan går knappt att fylla i på mobil

TEAMUI-020–022, 092 och 189. Vid skärmbredderna 360, 390 och 430 px återstod 0, 3 respektive 43 px för synlig e-posttext. Exempeltexten behövde cirka 95 px. Byråns inbjudningssida med lång syntetisk adress blev 398 respektive 405 px bred på 390 px. Stapla fälten i [medlemsformuläret](../../../components/settings/CompanyMembersSection.tsx) 217–243 och tillåt brytning av [inbjudans adress](../../../app/invite/[token]/page.tsx) 298–315. Omprova med öppen mobilknappsats och lång adress.

### F121 · P2 · Rollval och borttagningsknappar saknar tillgängliga namn

TEAMUI-011, 026, 030–035, 124–132, 156 och 169. Rollväljare och flera ikonknappar saknade namn för hjälpmedel. En redan utgången bolagsinbjudan beskrevs i framtidsform. Byråvyn markerade utgångsdatum korrekt. Ge [medlemsknapparna](../../../components/settings/CompanyMembersSection.tsx) 230–232, 378–391, 418–440 och [byråns rollval](../../../components/agency/InviteStaffDialog.tsx) 119–123 tillgängliga namn. Prova tangentbord, skärmläsare och båda sidor om utgångstiden.

Godkännande för läsare, medlem, revisor, redovisningskonsult och administratör samt nekat deltagande gav väntat resultat. Tre avslut bevarades i SQL. Återanslutning med ny roll fungerade. Direkt rolländring saknade reglage och ingår inte i det godkända provet.

## Assistent och tillägg

### F122 · P2 · Dolda minnen ligger kvar och tomma minnen godtas

ASSISTPREFS-012–022, 038–069. Gränssnittet spärrade blank text men fyra blanktecken genom API:t gav 200 och en tom post i SQL. Dölj avaktiverade minnet i SQL på båda bredderna. Raden blev kvar trots att Visa dolda var av. Efter omladdning försvann den och gick att återställa. Trimma text före [validering](../../../app/api/agent/memory/route.ts) 34. Tillämpa aktivt filter när [panelen uppdaterar listan](../../../components/settings/AgentMemoryPanel.tsx) 100–116. Prova fäst, redigera, dölj och återställ utan omladdning. Profilbekräftelse, lokal FAQ, arkivering och återställning av konversation fungerade. Ingen extern modell anropades.

### F123 · P1 · Bolagsuppgifter visas som om de sparats trots 500

ADDON-007–026, 040–064. Både ny och ändrad profil och inställningar misslyckades för tillägget general/tic. Sex svar gav 500. [Inställningar](../../../app/api/extensions/[sector]/[slug]/settings/route.ts) 79 och [data](../../../app/api/extensions/[sector]/[slug]/data/route.ts) 89 anger användare, tillägg och nyckel som konfliktmål. [Databasen](../../../supabase/migrations/20260330130000_multi_tenant_company_refactor.sql) 345–348 kräver bolag, tillägg och nyckel.

Förberedda SQL-rader kunde visas, läsas om på mobil och tas bort. Efter borttagningen simulerades själva leverantörssvaret i webbläsaren. Appens verkliga sparanrop gav 500. [Bolagsuppgifter](../../../components/extensions/general/TicWorkspace.tsx) 170–179, 211–231 visade profilen utan varning och SQL saknade raden. Omladdning krävde nytt uppslag. Försök igen gav samma sparfel. Använd samma konfliktmål som i [tilläggens datalager](../../../lib/extensions/context-factory.ts) 64 och hantera utebliven lagring i vyn. Omprova utan förberedda rader efter omstart.

### F124 · P2 · Prefix med understreck omfattar även andra nycklar

ADDON-026–039. Prefixet company_profile returnerade tre poster i stället för två eftersom company-profile också matchade. [Sökningen](../../../app/api/extensions/[sector]/[slug]/data/route.ts) 39 tolkar understrecket som jokertecken. Definiera prefix som bokstavlig början av nyckeln och testa understreck, bindestreck och procenttecken. Upprepad radering skapade ingen extra raderingshändelse i kontrollprovet.

## Vad knapp- och tidmätningen visar

[Knappar per vy](underlag/extra-knappar.tsv) sammanför 352 kombinationer av sökväg, roll och bredd från två omgångar. I första mätningen fanns 1 556 knappförekomster. Fem saknade uppmätt namn. Två låg på ny faktura, två vid bolagsinställningar och en på mobilens fakturaredigering. Kontrollera deras faktiska tillgängliga namn med hjälpmedel. Åtta vyer hade överbredd i hela dokumentet. Ett lokalt klippt element kan ändå förekomma utan överbredd på dokumentsnivå.

Vid den andra mätningen prövades 1 801 knappförekomster. 1 365 gick att nå direkt, 230 var inaktiva och 43 gick att identifiera säkert och nå vid omprov. Övriga 163 fördelades på fyra mätningar. På byråns kundlista gällde det 100 på mobil och tre på dator i ägarrollen. På mobil gällde det även 59 hos läsaren i bankvyn och en hos administratören på plattformen. Båda mätningarna innehåller upprepade knappar. Lägg inte ihop antalen och tolka dem som unika funktioner.

ROWACTIONS-001–079. På 19 mobilkort i läsarrollen provades 19 Bokför, 19 Matcha och 19 Fler åtgärder. Sex matchningar avsåg kunder och tretton leverantörer. Öppning, rätt rad och stängning kontrollerades. Även matchning mot verifikation, delning och titeländring öppnades. Två bilageknappar nådde metadata men saknade tidigare filobjekt. Därför är steg 012 och 038 blockerade. Inga ekonomiska ändringar skickades. Fem återkallandeknappar på plattformen provades för nåbarhet och obligatorisk orsak utan att någon roll drogs in.

Grupperna motsvarar återkommande knappar bland tidigare 163 oidentifierade omprov. Roll, ordning och innehåll kan ha ändrats. Resultaten kan därför inte knytas en och en till alla ursprungliga knappar. I synnerhet går en knapp att nå med ett automatiskt klick trots att den kan vara oåtkomlig med fingret, som i F116.

| Bredd | Kundlista median / p95 | Bolagsbyte median / p95 | Längsta byte |
|---|---:|---:|---:|
| 390 px | 1,90 / 4,00 s | 2,17 / 5,10 s | 14,31 s |
| 1 440 px | 1,77 / 3,94 s | 2,00 / 4,41 s | 21,33 s |

99 återbesök på listan och 100 byten per bredd. För p95 sorterades tiderna och värdet på plats 95 valdes i båda serierna. Byte mäts från klick efter centrering till rätt namn i sidomenyn. På mobil ingår att öppna menyn. SQL kontrollerades efter tidtagning. Andra lokala prov pågick samtidigt. Använd siffrorna för omprov i samma miljö. De kan inte förutsäga produktionstid eller isolera skillnaden mellan enheterna. Mät separat hur mycket tid som går åt till att byta bolag, läsa översikt och rendera menyn. Jämför samma bolag med och utan samtidiga användare före beslut om ändringar.

## Kontrollfall för rapporter

READBACK-001–056. Ett separat tomt bolag fick ett år och en bokförd försäljning i mars med bank 125 kr, försäljning 100 kr och moms 25 kr. SQL-kontroll före och efter 52 läsningar gav samma saldon. Grundbok, konto 1930, resultat, kassaflöde, månadsfördelning, nyckeltal och momsrutor 05, 10 och 49 stämde. Kund- och leverantörsreskontran skulle vara tomma eftersom detta var en manuell verifikation. 13 Excel-filer och fyra PDF-filer lästes med separata verktyg. För tomma underlag kontrollerades blad, rubriker och radantal. I övriga filer jämfördes utvalda belopp och summor. Exempelvis gav huvudbokens tre utgående saldon 125, −25 och −100.

Skattetabellens statusprov kontrollerar att svaret beskriver tillgängligheten konsekvent. Hämtning av extern skattetabell är inte verifierad. Omvärdering provades med enbart SEK och behöver utländska poster med kontrollerade kurser. Prov med en liten huvudbok ersätter inte tidigare avvikelser vid stort urval, export med filter eller periodgränser. Återstående frågor om skarp databas, externa integrationer och verkliga enheter finns kvar i [översikten](README.md) och [flödesmatrisen](matris.md).
