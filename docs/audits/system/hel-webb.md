# Knappar, länkar och visade belopp

I Chromium följde vi länkmålen till rätt vy och kontrollerade aktiv flik, filter, räknare och belopp. [Direktproven](../../../tests/audit/hel/deep-links.mjs) använder den byggda appen, en lokal testanvändare och styrda svar på enskilda läsanrop. Testet av länkmålet börjar på den adress som avsändaren ger. Det innebär att vi kan skilja fel i den mottagande sidan från hur en knapp fungerar. Inget skickades för bokföring.

### V1 · P1 · Genvägen till obetalda kundfakturor visar även betalda

På både mobil och dator öppnade `/invoices?status=unpaid` fliken Alla. En betald faktura syntes tillsammans med en obetald. Efter manuellt val av Obetalda återstod rätt faktura. Vid omladdning av samma adress kom den betalda tillbaka.

Fem hänvisningar finns i `components/dashboard/DashboardContent.tsx` 99, 120, 241, `components/dashboard/AttGoraSection.tsx` 347 och `app/(dashboard)/deadlines/page.tsx` 237. Mottagaren `app/(dashboard)/invoices/page.tsx` 78, 123–138, 223–249 startar med alla. Läs status vid ankomst och håll URL och filter synkroniserade även vid bakåtknappen. Omprova med delbetalning, kredit och förfallen faktura. F173 gäller den separata leverantörslistan.

### V2 · P1 · Fakturalistan räknar 100 euro som 100 kronor

En öppen faktura på 100 EUR till kurs 11 gav **100 kr att få in** på båda bredderna. Fakturans belopp i kronor var 1 100. Den andra fakturan var redan betald. Det här är ett visningsfel på 1 000 kr i provet. Vi har inte visat att huvudboken får samma differens.

`lib/invoices/build-invoice-write.ts` 347–353 lagrar rest i fakturans valuta. `app/(dashboard)/invoices/page.tsx` 143–155, 194–200 tar rest före kronbelopp utan omräkning och visar summan som kronor. Samordna med omräkningen på `app/(dashboard)/app/page.tsx` 189–215. Vid halverad rest ska 550 kr återstå vid samma bokförda kurs. Prova även flera valutor, separat valutavinst och kredit.

### V3 · P1 · Uppgiften om saknade underlag öppnar en ofiltrerad lista

På `/bookkeeping?missingUnderlag=true` var reglaget Visa saknade underlag avstängt. Det gick att slå på för hand. Vid ny hämtning av adressen var det åter avstängt.

`components/dashboard/AttGoraSection.tsx` 323 länkar med filtret. `app/(dashboard)/bookkeeping/page.tsx` 39–46 läser kopieringsval och `components/bookkeeping/JournalEntryList.tsx` 55 startar alltid med filtret av. Låt parametern styra reglaget. Omprova direktbesök, klick från översikten och omladdning med samma bolag och period.

### V4 · P1 · Antalet saknade underlag växlar mellan noll och ett vid sidbyte

21 manuella bokförda verifikationer, 20 med bilaga. På första sidan stod det **Visa saknade underlag 0**. Efter Nästa stod det **1**. Sista verifikationen var den som saknade bilaga. Nollan på sida 1 säger alltså ingenting om hela urvalet.

`components/bookkeeping/JournalEntryList.tsx` 64, 144–168, 238–264 och 670–690 avgränsar till 20 rader före kontroll av bilagor. Filtrera och räkna i samma databasfråga före sidindelning. Kräv att den enda träffen visas direkt oavsett sortering. Jämför även ett undantaget underlag. F04 gäller filtrering efter serie.

### V5 · P1 · Läsfel för bilagor får 20 kompletta verifikationer att se ofullständiga ut

Samma provlista med samma 20 bilagor på första sidan. När endast bilageräkningen svarade HTTP 503 visade filtret 20 saknade underlag. Ingen feltext upptäcktes i huvudinnehållet. Ingen bilaga togs bort.

`components/bookkeeping/JournalEntryList.tsx` 108–119 och 238–244 ersätter frånvarande data med ett tomt objekt och tolkar okänt antal som noll bilagor. Kräv lyckat svar innan listan klassificeras. Prova timeout, ofullständigt svar och lyckat omförsök. Vid fel ska räknaren visa att uppgiften är okänd.

### V6 · P2 · Exportlänken inför kontoavslut leder till rapportbiblioteket

Adressen `/reports?type=sie` visade rubriken Rapporter och inget synligt exportformulär. Med samma läsbara period och rapportkatalogens adress `/import?view=export#sie-export` syntes formuläret. Provet omfattade ingen uppsägning eller radering.

Använd samma mål i `components/settings/AccountDangerZone.tsx` 145 och `lib/reports/catalog.ts` 244–249. `app/(dashboard)/reports/page.tsx` 23–48 startar biblioteket. Omprova från avslutsvyn och kontrollera att användaren kan välja år, ladda ned SIE och återvända utan att ha påbörjat en radering.

### V7 · P1 · Rapportsidan uppmanar till att skapa ett år när läsningen misslyckas

Vid styrt HTTP 503 för räkenskapsår visades **Inget räkenskapsår valt** och **Skapa ett räkenskapsår för att kunna se rapporter**. När samma läsning returnerade 2026 gick det att öppna biblioteket. Detta är ett separat felprov som kan upprepas utan beroende av ett specifikt databasfel.

`components/common/FiscalYearSelector.tsx` 91–102 meddelar att laddningen är klar även efter felsvar. `app/(dashboard)/reports/page.tsx` 49–81 saknar eget feltillstånd. Skilj misslyckad läsning från lyckat tomt svar. Visa Försök igen vid fel och skapandelänk bara när perioden faktiskt saknas.

### V8 · P1 · Verifikationer från sida två står kvar under rubriken för sida ett

Från sida två tryckte vi Föregående och lät hämtningen av sida ett svara HTTP 503. Sidindikatorn ändrades till **Sida 1 av 2**. Verifikation 21 från sida två stod kvar och felmeddelande saknades i huvudinnehållet. Här misslyckas listan, till skillnad från bilageräkningen i V5.

`components/bookkeeping/JournalEntryList.tsx` 144–168, 670–690 ändrar sidval före svar och lämnar gamla rader vid fel. Byt rader och sidnummer tillsammans när resultatet är känt. Omprova 503, långsamt svar och två snabba sidbyten i motsatt riktning. Verifikation 21 ska aldrig presenteras som en rad från första sidan i detta prov.
