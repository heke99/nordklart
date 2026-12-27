# Från köp till bokslut och årsredovisning

**Granskad version 1b1bee5.** Säljvyn kan erbjuda extra betalning för en redan inkluderad funktion. En köpare som bara har bokslut kan samtidigt hänvisas till ytterligare köp från knappen för rapporter. Inget belopp debiterades i provet. Det finns inget underlag för att påstå att kunder har dubbeldebiterats.

## Vad kunden får

| Moment | Separat köp | Abonnemang med bokslut |
|---|---|---|
| Köp | Välj ett befintligt räkenskapsår i rätt bolag. Betalning per köp | Abonnemang för bolaget. Funktionerna avgörs av den aktuella planversionen och eventuella separata tilldelningar |
| SIE | Det köpta året i testet | SIE godtogs även med enbart bokslutsfunktionen i testet |
| Skapa annat år | Tilldelat köp medger inte nytt år. Ett aktivt köp utan period kan knytas till ett år | Godtogs i funktionsprovet, med förbehåll för normala periodregler |
| Årsredovisning | Knappen skickar med period. Versioner och signaturer prövas för det köpta året | Samma vy och samma dokumentkod. Skillnaden ligger i hur rätten till året fastställs |
| Rapporter | Resultat, balans och huvudbok har stöd för köpt år i API. Den generella rapportvyn kräver ytterligare funktion | Rapportvyn fungerar kommersiellt när reports.core ingår |
| Leverans | Köpkortet utlovar underlag för granskning. Automatisk inlämning utlovas inte | Varken betalning eller planbyte är bevis på inlämning, underskrift eller myndighetskvittens |

Migrationsfil 20260625120000 rad 27 har ett ursprungligt engångspris på 2 495 kr. Det är också provbeloppet. Se [kontrollen av driftkatalogen](arskontroll.md). Vid mätningen saknade samtliga sju versioner prisreferens och köpknappen var inaktiv i motsvarande komponentprov. KÖP-1 förutsätter en publicerad prisreferens. Skatteberäkning hos betalningsleverantören återstår att verifiera. Sidan hämtar pris exklusive moms från planversionen medan kassan använder dess externa pris-ID. Jämför visat belopp, valuta, momssats, totalsumma och kvitto för samma version före försäljning. Se `app/(dashboard)/settings/billing/page.tsx` 184–208, `components/billing/BillingActions.tsx` 43–48 och `app/api/billing/checkout/route.ts` 221–258.

De sex företags- och byråplanerna Start, Plus och Pro tilldelas bokslut i migration 20260630150000 rad 239–303 och digital årsredovisning i 20260715120000 rad 32–63. Engångsplanen listas i 20260628172000 rad 108–111. Kontrollera alltid faktiska funktioner för aktuell kund. Periodbeslutet i 20260801140000 rad 1065–1112 stöder både abonnemang med bokslut och betalt periodköp.

## Prioriterade avvikelser och omprov

### KÖP-1 · P1 · Extra betalning erbjuds befintlig abonnent

**Visat i komponentprov.** Med aktiv basplan, tillgängligt pris och befintligt räkenskapsår visades en aktiverad knapp för bokslutsköp. Endast kostnadsfri full åtkomst döljer engångskortet av dessa tillstånd. Varken kort eller köpväg prövar här om kunden redan får samma period genom planen. Det gör att även kunder med bokslut i planen kan erbjudas ett extra köp. Se `BillingActions.tsx` 123–137 och `checkout/route.ts` 134–154. Kontrollera faktisk funktion före erbjudande och betalning. Om separat köp ger fortsatt åtkomst efter uppsägning ska merkostnad och giltighet visas uttryckligen. Prova aktiv plan, provtid, uppsagd plan under återstående betaltid samt avslutad plan.

### KÖP-2 · P1 · Rapportknappen kan leda tillbaka till betalning

**Ruttprov och kodspårning.** Både `app/(dashboard)/year-end/page.tsx` 115–122 och `components/bookkeeping/year-end/ResultStep.tsx` 161–184 länkar till /reports. Ruttprovet gav reports.core för rapporter, bookkeeping.core för bokföring och year_end.projects för årsredovisningen. I `app/(dashboard)/layout.tsx` 273–310 gäller undantaget för engångsköpare bara bokslut och import. Utan separat rapportfunktion omdirigeras ett direkt besök till köp. Periodens API stöder redan detta köp i `app/api/reports/income-statement/route.ts` rad 22, balance-sheet rad 22 och general-ledger rad 23. Ge kunden en särskild rapportvy för köpt period. Följ båda länkarna, ladda om och öppna exporter i ny inloggning. Kontrollera att period, belopp och lagrad slutversion följer med.

### KÖP-3 · P1 · Låsning om rätt år saknas

**Visat i separata funktionsprov.** Utan valbar period inaktiverades köpknappen. Utan köp eller abonnemang godtogs varken SIE eller årsskapande. Med ett redan periodbundet köp gick det att importera SIE för just det året men inte skapa nästa år i bokslutsflödet. Det kan låsa en kund som vill köpa ett saknat historiskt år. Provet visar inte hur ofta nyregistrering ger detta läge. Se `lib/onboarding/paths.ts` 43–49, `lib/year-end/period-access.ts` 163–238, `lib/import/access.ts` 130–206 och `checkout/route.ts` 134–142. Låt kunden först specificera avsedd period, kontrollera år och överlapp och knyt köp och period entydigt till varandra. Prova nystart, brutet år och ett saknat tidigare år.

### KÖP-4 · P1 · Utgånget köp visas som aktivt och spärrar omköp

**Visat med ett syntetiskt betalt köp som löpte ut 1 oktober 2025.** Den 1 januari 2026 bedömde periodfunktionen köpet som inaktivt. Med faktureringssidans statusfilter visade kortet ändå aktiv åtkomst och köpvägen svarade 409. Villkoren i `app/(public)/bokslut/villkor/page.tsx` 29–31 tillåter både tidsbegränsad och permanent åtkomst. Den vanliga betalningsrutinen i 20260628190000 rad 462–475 sätter inget slutdatum. Avvikelsen gäller tidsbegränsade köp som har kvar betalstatus. Se `app/(dashboard)/settings/billing/page.tsx` 125 och 295 samt `checkout/route.ts` 144–152. Visa verklig giltighet och skilj förlängning från dubblett. Prova före, vid och efter utgång, även efter återbetalning.

### KÖP-5 · P1 · Kassan fortsätter efter databasfel och kan fastna vid lagringsfel

**Två simulerade databasfel.** Vid misslyckad kontroll av tidigare köp returnerade köpvägen HTTP 200 med simulerad betalningslänk. Vid fel då den nya betalningslänken skulle sparas blev svaret 500. `checkout/route.ts` 144–152 läser bara data. Rad 263–276 returnerar direkt vid lagringsfel. Då kan den lokala raden bli kvar som created och spärra nytt försök enligt rad 187–205. Utgångshändelsen söker på det externa ID som kan saknas enligt 20260628180000 rad 548–553. Stoppa ny betalning när tidigare köp inte kan kontrolleras. Behåll koppling och återuppta samma betalning efter avstämning. Prova fel före och efter extern betalningsstart samt två samtidiga försök.

### KÖP-6 · P1 · Avbrott och sena betalningsbesked behöver stämmas av

**Risk i kod och SQL, ej genomförd dubbelbetalning.** Avbryt i `settings/billing/page.tsx` 79–96 markerar den lokala raden som misslyckad. Ett efterföljande betalt besked kan ändå slutföras enligt 20260628190000 rad 380–401. Två betalningar för samma år kan ge en enda köprad genom ON CONFLICT DO NOTHING på rad 474–475. Händelsehanteringen i 20260801140000 rad 863–871 och 927–930 kan välja köpraden via bolag och period och byta dess betalningsreferens. Stäm av både extern och lokal status innan ett nytt försök tillåts. I betalningsleverantörens testläge bör två separata besked och återbetalning provas i omvänd ordning. Kräv spårbar hantering av båda beloppen och exakt en aktiv period.

### KÖP-7 · P1 · Fel dokumentlöfte för enskild firma

**Komponentprov och kod.** Samma kort erbjuder INK2 och årsredovisningsunderlag utan uppgift om företagsform. Registreringen erbjuder även enskild firma. Den separata vägen i `app/api/bookkeeping/fiscal-periods/[id]/ef-declaration/route.ts` 9–37 tar fram NE. Anpassa köpkort, slutknapp och kvitto till företagsformen. Visa vilka kontroller som återstår innan ett underlag får användas. Prova AB och enskild firma med samma saldon och verifiera att varje köpare får rätt dokumentlista.

### KÖP-8 · P1 · Prisvillkor och planbyte ger olika besked

**Text och kod.** `app/(public)/prisvillkor/page.tsx` 29 utlovar direkt aktivering och proportionell prisjustering vid uppgradering. `BillingActions.tsx` 120 beskriver granskning och nästa faktureringsperiod. `app/api/billing/subscription-changes/route.ts` 35–43 svarar att begäran har registrerats. Migration 20260628190000 rad 192–200 skapar en begäran. Klarlägg tidpunkten och provkör ett byte mitt i månaden. Stäm av användarens funktioner för pågående bokslut, prisjustering och nästa faktura mot accepterade villkor.

## Reproduktion

Kör `node tests/audit/ars-kop.mjs` från roten i en isolerad kopia med projektets utvecklingsberoenden. Verktyget lägger till två tillfälliga testfiler och städar bort dem efter körning. Det använder befintliga testhjälpare och simulerar databas samt betalningsleverantör. Sex testfiler och 63 av 63 testfall gick igenom, varav elva riktade prov dokumenterar aktuellt beteende. Ett godkänt prov kan alltså återge ett fel. Ändra förväntat utfall när felet rättas. Inga verkliga köp, återbetalningar eller myndighetsanrop ingick.
