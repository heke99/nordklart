# Prioriterade fynd och rättningsförslag

[F10–17 och omtest av grundfynd](fortsatt.md) · Nedan följer grundprovet.

Avser labbet på `1b1bee5`. **P0** stoppar ett kärnflöde, **P1** riskerar ett ofullständigt eller missvisande resultat, **P2** begränsar användningen eller verifieringen. Prioritet och storlek är bedömningar. S är en avgränsad ändring, M berör flera lager och L kräver flera separata leveranser. Befintliga migrationer ska bevaras. Alla föreslagna ändringar nedan återstår.

## F01 · P0 · Ny kund går inte att spara · M

**Bekräftat i två lokala försök.** Logga in som ägare. Skicka `POST /api/customers` med namn och `customer_type=swedish_business`. En kund ska skapas med 30 dagars betalningsvillkor. Svaret blev HTTP 500, `CUSTOMER_CREATE_FAILED`. Registret låg kvar på 1 201 kunder.

PostgREST gav `PGRST204` för `customers.default_payment_terms` vid `req_42a2a1c1-dbf8-47c7-867e-41045dbd72bf`. [Kundrutten](../../../app/api/customers/route.ts#L48) skickar värdet även när användaren utelämnar det. Även `address_line2` och `vat_number_validated` saknas i den migrerade tabellen. Den senare har däremot en tidsstämpel med suffixet `_at`.

**Rätta först.** Jämför mot produktionsschemat med läsbehörighet. Bestäm var betalningsvillkor och adressrad hör hemma. Använd befintligt fält om det har rätt betydelse, annars inför en ny framåtriktad migration med definierat standardvärde och hantering av befintliga kunder. Samordna formulär, validering, import, v1, MCP och genererade typer. Undvik att skapa parallella källor för momsvalidering.

**Godkänn när** ny kund med standardvärde och med egna villkor kan läsas tillbaka och uppdateras via webb och API. Kontrollera en enda rad även efter omförsök, andra adressraden vid export och kundval vid ny faktura.

## F02 · P0 · Fakturautkast misslyckas också med befintlig kund · M

**Bekräftat oberoende av F01.** Välj en redan inlagd kund. Skicka `POST /api/invoices` med `save_as_draft=true`, SEK, 1 augusti 2026, förfallodatum 31 augusti, två enheter à 50 kr, moms 25 %. Väntat utkast är 100 + 25 = 125 kr. Svaret blev HTTP 500, `INVOICE_CREATE_INSERT_FAILED`. Tabellen innehöll noll fakturor efter försöket.

`req_8adf430c-bba2-4983-a6c4-9cf1382848f1` gav `PGRST204` för `invoices.ore_rounding`. [Byggaren](../../../lib/invoices/build-invoice-write.ts#L363) sätter alltid fältet, ibland till null. Fältet finns i `company_settings` men saknas på fakturan. En statisk sökning i direkta insert-objekt missar detta exempel.

**Rätta.** Bestäm hur en fakturas avrundningsval ska bevaras när bolagets inställning ändras. Anpassa modellen, läsning och skrivning konsekvent. Inför ny migration om valet ska lagras på fakturan. Kontrollera standardinställningarna i F05 samtidigt. Bevara historiska belopp och använd projektets `roundOre()`.

**Godkänn när** utkast kan sparas och läsas om med standard, av och på. Prova belopp med ören, PDF, bokföring, delbetalning, kredit och byte av bolagsinställning. Misslyckat försök får inte lämna en ofullständig faktura eller felaktig nummerserie.

## F03 · P1 · Sökning missar kunder, leverantörer och artiklar · M

**Bekräftat i tre gränssnitt och API:er.** Lägg in 1 201 numrerade poster per register. Vid en lokal PostgREST-gräns på 1 000 returnerade respektive listanrop HTTP 200 med 1 000 poster, medan CSV innehöll 1 201. I Chromium gav sökning på nummer 0001 träff i alla tre register. Nummer 1201 gav ingen träff. Data fanns kvar. Kontrollera den verkliga radgränsen innan omfattningen i drift bedöms.

[Kunder](../../../app/%28dashboard%29/customers/page.tsx), [leverantörer](../../../app/%28dashboard%29/suppliers/page.tsx) och [artiklar](../../../app/%28dashboard%29/articles/page.tsx) filtrerar den hämtade delmängden lokalt. List-API:erna är egna anropsvägar. En ändring i enbart API räcker inte.

[Kundsökning](bilder/search-customers.png) · [Leverantörssökning](bilder/search-suppliers.png) · [Artikelsökning](bilder/search-articles.png)

**Rätta.** Flytta sökningen till databasen med företagsfilter före sidindelning, stabil sortering på namn och ID, visat totalantal och konsekvent nästa sida. Använd samma källa i väljare. Kontrollera att export i satser har entydig sortering.

**Godkänn när** 0, 999, 1 000, 1 001, 1 201 och 10 000 poster fungerar. Kontrollera samma namn över sidgränsen, sista posten, omladdning, ändring och att unika ID:n över alla sidor och export stämmer.

## F04 · P1 · Serie B visas som tom · M

**Bekräftat i webbläsare, API och databas.** Skapa 60 äldre B och 60 nyare C under samma år. Välj 2026, senaste datum först och serie B. Gränssnittet fick 0 totalt och 0 rader i stället för 60 och 20. Med `limit=50` gav samma API 0/0 med relaterade poster och 60/50 med `include_related=false`. Inga poster hade försvunnit ur huvudboken.

[Listan](../../../components/bookkeeping/JournalEntryList.tsx#L147) skickar period och serie. [API-rutten](../../../app/api/bookkeeping/journal-entries/route.ts#L51) hämtar en sida via RPC, filtrerar bort andra serier efteråt och använder kvarvarande rader som totalantal.

[Skärmbild av serie B](bilder/search-bookkeeping.png)

**Rätta.** Låt RPC:n filtrera serie före räkning och sidindelning, inklusive avsedd hantering av följdposter över årsskiftet. Behåll skillnaden mellan verifikations- och datumsortering. Synkronisera databasfunktion, API och typer.

**Godkänn när** tre sidor à 20 unika B-poster kan nås i båda datumordningar. Testa tom serie, delvis fylld sista sida, datumintervall, företagsbyte och följdposter i nästa år.

## F05 · P1 · Avvikande kolumnnamn och uteblivna standardvärden · L

[Hela listan med fil och rad](underlag/schemaavvikelser.tsv) innehåller 69 kodreferenser till 33 unika kombinationer av tabell och kolumn i 35 filer. De kommer från 12 335 statiskt igenkända referenser. En träff bevisar en skillnad mot den lokala katalogen. Om koden körs och vilken ekonomisk konsekvens den får måste fastställas för varje väg.

- **Observerat HTTP 400.** [Ny faktura](../../../app/%28dashboard%29/invoices/new/page.tsx#L201) frågar efter `invoice_default_notes`, `clearing_number` och `account_number` som saknas i `company_settings`. Hela frågan kan då förlora även befintliga inställningar för moms, metod och avrundning. Vyn öppnas ändå. Dela upp verkligt skilda datakällor, hantera frågefel uttryckligt och testa mot kända värden. Följ även `InvoiceEditor.tsx`.
- **Risk vid årsredovisning.** [Underlagsbyggaren](../../../lib/bokslut/arsredovisning/build-data.ts#L80) läser `address` och längre ned `aktiekapital`, `antal_aktier`, `kvotvarde`. Verifiera var bolagsuppgifterna för rätt år finns, kontrollera att noten kommer med och skilj saknad uppgift från läsfel.
- **Risk vid periodval och betalning.** `SendInvoiceDialog.tsx:82` använder `start_date/end_date` för en tabell med `period_start/period_end`. `lib/bookkeeping/payment-sync.ts:50` läser `supplier_invoices.total_amount` där `total` finns. Följ särskilt ångrad betalning, matchning och ombokning. En vanlig leverantörsbetalning fungerade i det körda provet.
- **Fortsatt arbete.** Gruppera resterande avvikelser efter ägare och aktiverat tillägg. Bekräfta varje aktiv läsning med ett känt värde och varje skrivning med återläsning. Inför kontraktstest efter tominstallation och uppgradering. Inkludera även indirekt byggda objekt, dynamiska frågor och joins.

## F06 · P1 · Externa tjänster och saknade förutsättningar · M

**Miljöberoende.** Sidan för ny anställd fick 500 från `/api/salary/tax-tables/kommuner`. Rutten hämtar Skatteverkets öppna data. Momsrapport, skatteinställningar, skattekonto och transaktioner fick 503 från lokalt okonfigurerade Skatteverksanrop. Avstämningsvyn fick 400 utan registrerat kassakonto trots att 1930 fanns i kontoplanen. Den senare kontrollen är förväntad i API:t.

Prova med styrda testsvar för aktuellt år, saknad konfiguration, långsamt svar och avbrott. Bekräfta begripligt fel, återförsök och att användaren kan behålla sitt arbete. Visa när kassakonto måste kopplas innan matchning. Verifiera tjänsternas faktiska svar i testmiljö före produktbeslut.

## F07 · P2 · Rendering, mobil och tillgänglighet · M

- **Byrå på mobil.** Vid 390 × 844 i Chromium var dokumentet 259 px för brett i två körningar. Tabellen mätte 732 px. [Skärmbilden](bilder/byra-mobil.png) visar hur kolumner till höger klipps. [Tabellens behållare](../../../app/%28dashboard%29/agency/clients/page.tsx#L90) har `overflow-hidden`. Ge tabellen egen åtkomlig rullning eller en mobil kortvy. Verifiera att sista kolumnen och åtgärden för att öppna kundbolag går att nå för alla 100 bolag.
- **React 418** reproducerades på `/settings/api` på dator och mobil med Chromium. [ApiKeysPanel](../../../components/settings/ApiKeysPanel.tsx#L410) använder en relativ MCP-adress på servern och absolut adress i webbläsaren. Det är en sannolik orsak. Kontrollera första HTML mot första klientrendering, bygg samma initiala värde och verifiera efter omladdning att kopierad URL är korrekt.
- **Firefox 390 × 844** gav 11 px horisontellt överflöde på [avtalssidan](bilder/avtal-mobil.png) `/dpa` och `/personuppgiftsbitradesavtal`. Kontrollera delad rubrik, ord- och radbrytning i 320–390 px samt med zoom. Ny mätning ska rymmas i fönstret utan att dölja text.
- **Tillgänglighet.** 92 av 120 axe-kontroller gav minst en träff. [Regler och exempel](underlag/tillganglighet.tsv) visar bland annat kontrast, namnlösa knappar i rapporter och formulärfält utan namn i plattformens företagsvy. Börja med gemensamma komponenter och kontrollera tangentbord, fokus, läsordning och faktiska namn i skärmläsare. Samma element kan räknas på många sidor.
- **Omdirigeringar.** Fem adresser för chatt och inställningar fick tomt innehåll vid mättillfället under vidare navigering. Kontrollera målsidan när navigeringen stabiliserats innan de klassas som produktfel. Tidiga WebKit-fel vid sidbyte uteblev när varje sida fick en ny flik.

## F08 · P2 · Testresultat som beror på miljön · S–M

- Två PostgreSQL-tester föll med svensk tidszon och passerade i UTC. Granska [bankdatum](../../../tests/pg/get_unlinked_1930_lines.pg.test.ts#L182) och [räkenskapsår](../../../lib/year-end/__tests__/fiscal-year-creation.pg.test.ts#L64). Ett datum utan klockslag kan förskjutas ett dygn vid UTC-konvertering. Jämför SQL-datum som kalenderdagar och kör båda tidszonerna i CI.
- [PDF-testet](../../../lib/bokslut/arsredovisning/__tests__/arsredovisning-k3-pdf.test.ts#L260) underkänner även sidbrytningstecknet som verktyget lägger till. I en separat kopia med `pdftotext -nopgbrk` passerade 9/9. Testa sidbrytningar separat och behåll kontrollen av otillåtna tecken. Inget belägg här för skadad PDF.
- Två bankfilstester och ett utdelningstest återhämtade sig med en arbetare och 30 sekunders tidsgräns. Kontrollera testisolering och mät långsamma importer innan en tidsgräns ändras. Ersätt beroendet av lokala Bokio-filer med avidentifierade referensdata med kända facit.

## F09 · P1 · Lång väntetid vid samtidig last · L

[Detaljer, provstorlek och åtgärdsordning](prestanda.md). Hälsokontrollens lokala p95-mål missades från 50 samtidiga virtuella användare. Reproducera med separat lastgenerator, mät kötid och databasens del och testa därefter en ändring i taget.
