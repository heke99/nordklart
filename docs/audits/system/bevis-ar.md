# Omprov av köp, bokslut och årsredovisning

Lokalt verifierad innebär att den angivna kontrollen passerat i testmiljön. Källfilerna ligger i projektet. Ett godkänt prov ersätter varken ekonomisk granskning eller extern kvittens. Se också [körningarnas omfattning](plan-status.md).

## 3.01 · Katalog, pris och omfattning

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| Å1 | 3.01 | Blockerad | Kassan stoppar köp utan publicerat pris. `app/api/billing/checkout/route.ts` | Läsning av katalogen bekräftade sju saknade prisreferenser. Ingen betalning startades. `docs/audits/system/arskontroll.md` | Bekräfta konto, testpriser, moms och prisversioner. Separat beslut om publicering. |
| F85 | 3.01 | Lokalt verifierad | Filtrera plan efter vald målgrupp. `lib/onboarding/registration-plan.ts` | Plan för tidigare målgrupp följer inte med efter byte. `tests/unit/registration-plan.test.ts` | Kontrollera aktiva priser när katalogen publiceras. |
| KÖP-1 | 3.01 | Lokalt verifierad | Kontrollera faktisk bokslutsåtkomst före köp. `app/api/billing/checkout/route.ts` | Ingår tjänsten redan stoppas köpet med 409. `app/api/billing/checkout/__tests__/route.test.ts` | Kontrollera även vid verklig planändring i testkonto. |
| KÖP-7 | 3.01 | Delvis | Skilj AB:s INK2 och årsredovisning från NE och K1 för enskild firma. `components/billing/BillingActions.tsx` | K1 provat lokalt. Köptexten anger företagsform och startår. `tests/unit/year-end-offer.test.ts` | Följ båda bolagsformerna till kvitto och slutdokument. |
| KÖP-8 | 3.01 | Delvis | Villkor för begäran om planbyte samordnade med betalningssidan. `app/(public)/prisvillkor/page.tsx` | Textjämförelse mot gränssnitt. Planbyte kräver handläggning. `tests/unit/year-end-offer.test.ts` | Bekräfta avtalsvillkor, faktureringsdag och prisjustering mot provfaktura. |

## 3.02 · År, rättigheter och omköp

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| KÖP-2 | 3.02 | Lokalt verifierad | Rapportlänk behåller bolag och år. `lib/year-end/period-selection.ts` | Länken öppnade rapportområdet för köpt år. `lib/year-end/__tests__/period-selection.test.ts` | Testa med verkligt aktiverad rätt i testkonto. |
| KÖP-3 | 3.02 | Delvis | Bekräftat år skapas före betalning. AB väljer granskad K2 eller extern färdigställning. `supabase/migrations/20261229150700_prepare_purchase_year.sql` | Samtidig start skapade ett enda brutet år utan köprätt. `tests/pg/period-checkout.pg.test.ts` | Tomt år kvarstår vid avbrott. Bekräfta leverans efter betalning. |
| KÖP-4 | 3.02 | Lokalt verifierad | Utgången tidsbegränsad rätt spärrar inte omköp. `lib/billing/year-end-purchase.ts` | Utgången rad avslutades. Permanent betalt år avvisade nytt köp. `tests/pg/period-checkout.pg.test.ts` | Kontrollera tidigare köp mot leverantörens register. |
| E1 | 3.02 | Lokalt verifierad | Valt år ersätts inte av ett annat vid saknad träff. `lib/year-end/period-selection.ts` | Direktval och otillgänglig länk återgav rätt år respektive tomt val. `lib/year-end/__tests__/period-selection.test.ts` | Upprepa med historiska köprätter. |
| E2 | 3.02 | Lokalt verifierad | Prioritera nästa öppna avslutade period. `lib/year-end/period-selection.ts` | Äldsta öppna år föreslogs när tidigare år var stängda. `lib/year-end/__tests__/period-selection.test.ts` | Kontrollera årsbyte efter verklig avslutning. |

## 3.03 · Betalningsstart och avbrott

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| KÖP-5 | 3.03 | Delvis | Bryt vid läsfel. Försök stänga en extern betalningslänk som inte kan lagras. `app/api/billing/checkout/route.ts` | Läsfel gav 503 och misslyckad lagring anropade stängning. `app/api/billing/checkout/__tests__/route.test.ts` | Betalningsförsök utan leverantörssvar och utan senare besked behöver manuell avstämning. |
| KÖP-6 | 3.03 | Delvis | Matcha verifierat besked med bolag, kund, plan, år och reservation om svaret vid skapande försvann. `supabase/migrations/20261229200500_recover_checkout_reference.sql` | Två parallella besked band samma id. Utgång frigav året. Dubbel leverans av betalt besked gav en köprad. Sen utgång ändrade inget. `tests/pg/stripe-lifecycle-matrix.pg.test.ts` | Omvänt ordnade besked och återbetalning av två verkliga testbetalningar kräver Stripe-testkonto. |

## 3.04 · Abonnemang och planbyte

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| BET-2 | 3.04 | Lokalt verifierad | Bevara betald fakturas belopp, skatt och länkar. `supabase/migrations/20261229140000_billing_corrections.sql` | Äldre utkast kunde inte ändra betald faktura. `tests/pg/stripe-lifecycle-matrix.pg.test.ts` | Kontrollera historiska abonnemangsfakturor. |
| BET-3 | 3.04 | Lokalt verifierad | Kräv betalt eller betalningsfritt byte innan tidigare abonnemang avslutas. `app/api/stripe/webhook/route.ts` | Obetalt byte lämnade föregående plan aktiv. `app/api/stripe/webhook/__tests__/route.test.ts` | Bekräfta provperiod hos leverantör. |
| BET-4 | 3.04 | Lokalt verifierad | Behåll samma uppsägningsmål vid nytt försök. `app/api/stripe/webhook/route.ts` | Fel vid uppsägning blev möjligt att köra om. `app/api/stripe/webhook/__tests__/route.test.ts` | Prova avbrott mellan två externa uppsägningar. |
| BET-5 | 3.04 | Lokalt verifierad | Särskilj fakturavärde från belopp efter kundkredit. `app/api/stripe/webhook/route.ts` | Fakturans hela värde före kredit registrerades. `app/api/stripe/webhook/__tests__/route.test.ts` | Stäm av faktura och kredit i testkonto. |

## 3.05 · Tvist och återbetalning

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| BET-1 | 3.05 | Lokalt verifierad | Skydda avgjord tvist mot äldre startbesked. `supabase/migrations/20261229140000_billing_corrections.sql` | Vunnen tvist behöll utfallet efter sen öppning. `tests/pg/stripe-lifecycle-matrix.pg.test.ts` | Stäm av tidigare indragna köp. |
| BET-6 | 3.05 | Lokalt verifierad | Räkna om rätt efter korrigerad återbetalning. `supabase/migrations/20261229140000_billing_corrections.sql` | Misslyckad återbetalning återställde åtkomst utom vid kvarstående tvist. `tests/pg/stripe-lifecycle-matrix.pg.test.ts` | Verifiera parallella återbetalningar externt. |
| BET-7 | 3.05 | Lokalt verifierad | Använd betalningsreferens för tvist. `app/api/stripe/webhook/route.ts` | Betalningens id skickades och tvistebeloppet ersatte inte betalningen. `app/api/stripe/webhook/__tests__/route.test.ts` | Kontrollera mot testhändelse. |
| BET-8 | 3.05 | Lokalt verifierad | Särskilj abonnemangsfaktura och okänt engångsköp. `app/api/stripe/webhook/route.ts` | Känd abonnemangsfaktura hanterades separat från saknad köprad. `app/api/stripe/webhook/__tests__/route.test.ts` | Följ upp gamla fel i leverantörens kö. |

## 4.01 · Tillgångar och lager

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| F65 | 4.01 | Lokalt verifierad | Stoppa avskrivning före inköpsår och avyttring före inköpsdag. `lib/bokslut/assets/depreciation-engine.ts` | Avyttring före inköp avvisades. Även depreciation-engine.test.ts passerade. `lib/bokslut/assets/__tests__/dispose-vat.test.ts` | Stäm av gamla tillgångar. |
| F67 | 4.01 | Lokalt verifierad | Kontrollera inventeringens version innan ny bokning. `supabase/migrations/20261229121000_inventory_revision.sql` | Inaktuell ändring kunde inte skriva över en rättelse. `tests/pg/commit-inventory-adjustment.pg.test.ts` | Upprepa med två användare. |
| F217 | 4.01 | Lokalt verifierad | Normalisera svensk decimal i försäljningsbelopp. `lib/bokslut/assets/amounts.ts` | Komma och punkt gav samma belopp och resultat. `lib/bokslut/assets/__tests__/dispose-vat.test.ts` | Kontrollera äldre konteringar. |
| B4 | 4.01 | Lokalt verifierad | Begränsa lagervärdet även vid 97-procentsalternativet. `lib/bokslut/inventory/inventory-valuation.ts` | Anskaffning 100 000 och nettoförsäljningsvärde 60 000 gav 60 000 kr. `lib/bokslut/inventory/__tests__/inventory-valuation.test.ts` | Bedöm tillåtna varugrupper mot underlag. |
| F66 | 4.01 | Lokalt verifierad | Använd samma inmatning vid visning och sparande. `app/(dashboard)/assets/[id]/dispose/page.tsx` | Decimalpris med komma gav rätt belopp. Chromium bekräftade båda skrivsätten. `lib/bokslut/assets/__tests__/dispose-vat.test.ts` | Kontrollera avrundning mot faktura. |

## 4.02 · Periodisering och kredit

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| F104 | 4.02 | Lokalt verifierad | Fördela periodiserad nettokostnad från leverantörsfaktura. `lib/bookkeeping/accruals/supplier-registration.ts` | 240 på 1790, 60 på 2641, tre upplösningar à 80 till 6110. `tests/pg/supplier-accrual.pg.test.ts` Sex nya prov i webb- och v1-rutternas `supplier-invoices/__tests__/route.test.ts` gav 400 vid omvänd moms och 0 eller 50 procents avdragsrätt. | För dessa fall krävs separat hantering. Pröva med bokförare före utökat stöd. |
| F105 | 4.02 | Lokalt verifierad | Knyt intäktsplan till rätt fakturarad. `lib/bookkeeping/accruals/service.ts` | En intäktsplan skapades och återanvändes vid omtag. `lib/bookkeeping/__tests__/invoice-accrual-booking.test.ts` | Stäm av 2970 efter sista upplösning i kundflödet. |
| F106 | 4.02 | Lokalt verifierad | Vänd upplösningar även för v1-kredit och avvisa delvis tilldelade slutupplösningar i databasen. `lib/bookkeeping/accruals/service.ts`, `supabase/migrations/20261229200600_accrual_claim_consistency.sql` | `tests/pg/accrual-credit.pg.test.ts` gav noll på 1790, 6110, 2440 och 2641 efter 0, 2 eller 4 upplösningar av 400,01 kr totalt. Två samtidighetsfall och omkörning utan dubblett provades med PG-adapter. Makulering stänger även planen och återför respektive verifikation en gång i samma transaktion i `supabase/migrations/20261229200700_cancel_registered_accruals.sql`. 12 PG-prov och 99 enhetsprov godkända. | Prova samma helkredit med verklig HTTP-hantering i testmiljö. Delkredit ingick inte. Följ varningen vid ofullständig återföring. |
| B9 | 4.02 | Lokalt verifierad | Utgå från konterad rad vid periodiseringsförslag. `lib/bokslut/accruals/auto-detect.ts` | 10 000 kr i båda radordningarna. `lib/bokslut/accruals/__tests__/auto-detect.test.ts` | Granska gamla förslag vid ändrad rad. |

## 4.03 · Stängning, omöppning och historik

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| F73 | 4.03 | Lokalt verifierad | Visa preliminärt resultat från låst år utan avslut separat. `lib/reports/trial-balance.ts` | Resultat om 250 kr med båda tecken togs med i balansprovet. `lib/reports/__tests__/trial-balance.test.ts` | Stäm av ingående balans efter efterföljande stängning. |
| F125 | 4.03 | Lokalt verifierad | Ta bort bokslutspost och vändning tillsammans inför deklaration. `lib/reports/account-sums.ts` | Omöppning gav 10 000 i stället för 30 000 i provet. `tests/pg/account-period-sums.pg.test.ts` | Jämför historiska deklarationer. |
| F14 | 4.03 | Lokalt verifierad | Återanvänd samma sparande och behåll ändringshistorik. `supabase/migrations/20261229150900_retry_staged_adjustments.sql` | Samtidig sparning, ändring, återgång och rensning bevarade 125,49 kr. `tests/pg/staged-retry.pg.test.ts` | Kontrollera godkännande och nästa års vändning i gränssnittet. |
| F74 | 4.03 | Lokalt verifierad | Spara begäran och ändringslista vid omöppning. `supabase/migrations/20261229142000_reopen_and_report.sql` | Begäran och omöppning med rapportomräkning fungerade. `tests/pg/account-period-sums.pg.test.ts` | Prova med signerad handling i testbolag. |
| F75 | 4.03 | Lokalt verifierad | Stoppa låsning med utkast. `supabase/migrations/20261229145000_period_lock_drafts.sql` | Period med utkast kunde inte låsas. Omprov efter borttaget utkast godkänt. `tests/pg/period-date-edit.pg.test.ts` | Kontrollera användarmeddelande i publicerad klient. |
| F108 | 4.03 | Lokalt verifierad | `app/api/v1/companies/[companyId]/fiscal-periods/[id]/year-end/preview/route.ts` ger 409 vid saknad avstämning. `year-end/route.ts` kräver skrivrätt och beskriver 202, preview_id och Idempotency-Key. | `tests/audit/openapi-recovery.spec.ts` godkänd. Lokal HTTP-klient utifrån OpenAPI, Next-hanterare och riktig PostgREST med syntetiskt AB. Utan köp 403, periodbundet engångsköp utan avstämning 409, efter avstämning förhandsvisning 200, bokslut 202 och hämtad status succeeded. SQL bekräftade låsning, resultat 100 kr och IB 1930 +125, 2099 −100, 2611 −25. Ny förhandsvisning 409. | Klientens autentiserade kontext och händelsebuss var simulerade. Ingen extern drift eller betalning provades. |
| F141 | 4.03 | Lokalt verifierad | Returnera konflikt vid upprepat godkännande. `app/api/bookkeeping/fiscal-periods/[id]/reopen/[requestId]/approve/route.ts` | Andra godkännandet gav 409. `app/api/bookkeeping/fiscal-periods/__tests__/reopen.test.ts` | Kontrollera två samtidiga handläggare. |
| F160 | 4.03 | Lokalt verifierad | Bevara Nexts omdirigering efter årsskapande. `app/(dashboard)/platform/companies/[companyId]/actions.ts` | Lyckat och avvisat år skickades till respektive besked. `app/(dashboard)/platform/companies/[companyId]/__tests__/actions.test.ts` | Omladdning i bolagskort. |
| Å2 | 4.03 | Delvis | Stäm av öppna valutaposter före omvärdering. `supabase/migrations/20261229153100_reconcile_open_items_before_fx.sql` | Öppen EUR-faktura omvärderades och året stängdes en gång. Vinsten vändes nästa år. `lib/core/bookkeeping/__tests__/year-end-atomic-close.pg.test.ts` | Fastställ orsaken till båda historiska avbrotten i drift. |

## 4.04 · Periodiseringsfond och skatt i AB

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| B1 | 4.04 | Lokalt verifierad | Dela underlag mellan förslag och godkännande av skatt. `lib/bokslut/dispositions-proposal-builder.ts` | Maximal fond 27 500 gav skatt 16 995 i båda stegen. Vald fond 25 000 gav 17 510 kr. Ändrat skattebelopp krävde bekräftelse före sparande på 390 och 1 280 px i `tests/audit/formsT8/ui.py`. `tests/unit/dispositions-approval.test.ts` | Kontrollera tidigare sparade förslag. |
| B2 | 4.04 | Lokalt verifierad | Beräkna fondtak efter löneskatt och skattemässiga justeringar. Stoppa återföring i fel ordning och avvisa EF i aktiebolagets sparväg. `lib/bokslut/dispositions-proposal-builder.ts` | Löneskatt 24 260 gav tak 18 935. Granskat underlag 80 000 gav tak 20 148. `tests/unit/dispositions-approval.test.ts` | Stäm av mot slutlig huvudbok. |
| B3 | 4.04 | Lokalt verifierad | Hantera obeskattad reserv brutto i juridisk person. `lib/bokslut/tax-provision/bolagsskatt-calculator.ts` | K3-förslag för juridisk person gav ingen extra uppdelning. `lib/bokslut/__tests__/k3-framework-dispositions.test.ts` | Separat prövning för koncern och K3-handling. |
| T6 | 4.04 | Lokalt verifierad | Utgå från ingående fond även vid full återföring. `lib/reports/ink2/ink2-engine.ts` | Saknad ränta stoppade slutförande trots utgående nollsaldo. `lib/reports/ink2/__tests__/release.test.ts` | Bekräfta ränta per beskattningsår. |
| T8 | 4.04 | Lokalt verifierad | Dra av bokförd löneskatt och håll skattebas och kostnad åtskilda. `lib/reports/ink2/pension.ts` | 100 000 i premier och 24 260 på 7533 gav noll differens. Negativt underlag gick till 7133, kostnad till 8022. `lib/reports/ink2/__tests__/release.test.ts` | Kontrollera särskilda pensionsutfästelser och årsfil i externt kontrollprogram. |
| B5 | 4.04 | Lokalt verifierad | Justera ingående fond efter periodlängd och ränta med golv 0,5 procent i bokslut och INK2. `lib/bokslut/reserves/periodiseringsfond-service.ts`, `lib/reports/ink2/ink2-engine.ts` | 100 000 kr vid 1,96 procent gav 980, 1 960 och 2 940 för 6, 12 och 18 månader. Vid 2,55 procent gav även INK2S 7654 och SRU 1 275, 2 550 och 3 825. Golvprovet för sex månader gav först 50, sedan 250 kr. `lib/reports/ink2/__tests__/fund-income.test.ts`, `lib/reports/ink2/__tests__/release.test.ts` | Del av månad stoppas för manuell bedömning. Saknat årsunderlag blockerar slutexport. |
| T4 | 4.04 | Lokalt verifierad | Använd föregående års utgående saldo en gång. `lib/bokslut/reserves/periodiseringsfond-service.ts` | Två överföringar av samma fond gav en schablonintäkt om 1 960. `lib/reports/ink2/__tests__/release.test.ts` | Kontrollera historiska ingående saldon vid import. |
| T5 | 4.04 | Lokalt verifierad | Kräv ränta först när ingående fond finns. `lib/reports/ink2/ink2-engine.ts` | Första avsättning passerade utan tidigare saldo. `lib/reports/ink2/__tests__/release.test.ts` | Kontrollera efterföljande års ingående saldo. |

## 4.05 · INK2 och SRU

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| F81 | 4.05 | Lokalt verifierad | Ersätt aktiv justering för samma blankett, fält och källa. `supabase/migrations/20261229123000_save_tax_declaration.sql` | Två sparningar av 125 gav en aktiv rad. `tests/pg/tax-declaration-save.pg.test.ts` | Avstämning av historiska dubbletter. |
| T1 | 4.05 | Lokalt verifierad | För över spärrat underskott till huvudblanketten. `lib/reports/ink2/ink2-engine.ts` | Spärrat underskott nådde 1.2 även med skattepliktigt överskott. `lib/reports/ink2/__tests__/release.test.ts` | Granska spärrorsak och belopp med ekonom. |
| T2 | 4.05 | Lokalt verifierad | Låt väntande justering vara ogranskad om godkännande saknas. `app/api/bookkeeping/fiscal-periods/[id]/tax-declaration/route.ts` | Ingen automatisk attest. I release.test.ts kvarstod automatisk återläggning och slutexport blockerades. `tests/unit/tax-adjustment-review.test.ts` | Stäm av justeringar från flera källor. |
| T3 | 4.05 | Lokalt verifierad | Avbryt vid läsfel i skattejusteringar. `lib/tax-declaration/adjustments.ts` | Simulerat fel gav ingen exportklar deklaration. `lib/reports/ink2/__tests__/release.test.ts` | Omprov vid driftstörning i testmiljö. |
| F82 | 4.05 | Lokalt verifierad | Spara svar och justeringar i samma transaktion. `supabase/migrations/20261229123000_save_tax_declaration.sql` | Dubblett och ogiltigt svar lämnade föregående belopp orört. `tests/pg/tax-declaration-save.pg.test.ts` | Kontrollera äldre ärenden. |
| T7 | 4.05 | Lokalt verifierad | Stoppa fil utan identifierat bolag. `lib/reports/ink2/sru-generator.ts` | Tomt organisationsnummer gav fel i stället för fiktiv identitet. `lib/reports/ink2/__tests__/release.test.ts` | Verifiera godkänd exempelfil hos mottagaren. |
| T9 | 4.05 | Lokalt verifierad | Avvisa negativt överfört underskott. `lib/reports/ink2/ink2-engine.ts` | Minus 10 000 i 7763 höjde inte 100 000 i överskott. `lib/reports/ink2/__tests__/release.test.ts` | Granska äldre inmatningar. |
| F26 | 4.05 | Lokalt verifierad | Tilldela INK2R-kod 7281 för kassa och bank. NE använder eget fält. `lib/bookkeeping/bas-data/class-1-assets.ts` | 1900, 1930 och 1999 gav 7281. `lib/reports/ink2/__tests__/ink2-engine.test.ts` | Kontrollera ändrade kundkonton separat. |
| T10 | 4.05 | Lokalt verifierad | Ta med båda periodgränserna och märk utkast i filnamn. `lib/reports/ink2/sru-generator.ts` | Slutfil innehöll start och slut. Utkast slutade med _UTKAST.zip. `lib/reports/ink2/__tests__/sru-generator.test.ts` | Kontrollera kundens arkivrutin. |

## 4.06 · Enskild firma och NE

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| B7 | 4.06 | Delvis | Separata justeringar R13–R28 och stopp vid samtidigt netto. Gemensam beräkning i API och MCP med sex års fondhistorik, äldst först. Angivet pensionsunderlag kontrolleras mot 35 procent och tio prisbasbelopp. `lib/bokslut/enskild-firma/ef-declaration-preview.ts` | SKV 306 utgåva 18 gav R48 9 200 och INK1 10.4. Webbprov gav R17 100 000, R21 98 000 och R29 97 500. R34 30 000 gav R42 70 000, R43 17 500 och R47 52 500. Med pension och sjukpenning enligt exemplet i plan-bokslut.md blev R42 88 000 och R47 68 000. Separat underskottsfall gav R48 10 000. Vid inkomstunderlag 40 001 kr godtogs R38 14 000, medan 14 001 stoppades. R32 17 000 gav R34 35 100 och R47 61 425. R45 för nystartad aktiv verksamhet provades vid 100 000 och 100 001 kr samt år fem och sex. `tests/audit/ef-form.mjs`, `lib/bokslut/__tests__/ef-declaration-preview.test.ts` | Utkast. Stäm av inmatade saldon, tidig återföring, R13–R28, avdragsvillkor och årets NE och INK1 före slutexport. |
| B6 | 4.06 | Lokalt verifierad | Guiden använder tjänstens fält och visar återstående frågor. Arbetskopian är en textfil märkt som ej inlämningsbar. `components/bookkeeping/year-end/EfDeclarationSection.tsx` | `tests/audit/ef-form.mjs` körde NE-motorn med syntetiska 1930 och 3001. Efter omladdning på 390 och 1280 px visade filen R11 100 000, R34 30 000, R39 1 213, R42 58 787, R43 14 696 och R47 46 091. Ogiltiga värden stoppade hämtning. | Slutlig SRU spärrad tills frågorna under B7 är utredda. HTTP och databas simulerades. |
| B8 | 4.06 | Delvis | Generera separat K1-utskrift från 2026 med resultatkontroll. `components/bookkeeping/year-end/SoleTraderStatement.tsx` | Års- och resultatkontroll samt utskrift på en A4-sida provade. `lib/reports/ne-bilaga/__tests__/k1-route.test.ts` | Äldre år och ordinarie årsbokslut externt. Underskrift och arkivering manuella. |

## 4.07 · Projekt, resultat och paket

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| E3 | 4.07 | Lokalt verifierad | Visa läsfel skilt från noll avvikelser. `app/(dashboard)/year-end/page.tsx` | Fel och tomma listor gav olika utfall för båda åtkomstvägarna. `lib/year-end/__tests__/project-results.test.ts` | Testa med verkligt konto. |
| E6 | 4.07 | Lokalt verifierad | Särskilj avslut utan körning, ofullständigt resultat och läsfel. `app/api/bookkeeping/fiscal-periods/[id]/year-end/runs/route.ts` | Historisk stängning och återhämtning efter läsfel gav separata utfall. `lib/year-end/__tests__/project-results.test.ts` | Kontrollera äldre års underlag. |
| E7 | 4.07 | Lokalt verifierad | Räkna färdiga paket och inte ingående filer. `app/(dashboard)/year-end/page.tsx` | Misslyckat och pågående paket gav noll, färdigt gav ett. `lib/year-end/__tests__/project-results.test.ts` | Matcha mot nedladdad filförteckning. |
| E4 | 4.07 | Lokalt verifierad | Nytt försök laddar resultatet och rensar tidigare fel. `components/bookkeeping/year-end/ResultStep.tsx` | Resultat efter nytt försök visades i simulerat webbläsarprov. Tjänsteprovet täcker läsåterhämtning. `lib/year-end/__tests__/project-results.test.ts` | Upprepa med verkligt sparad körning. |
| E5 | 4.07 | Lokalt verifierad | Stoppa hämtning vid avslut och undvik överlapp. `lib/year-end/run-monitor.ts` | Slutförd körning slutade fråga. Långsamma anrop överlappade inte. `lib/year-end/__tests__/run-monitor.test.ts` | Kontrollera latens vid många samtidiga användare. |

## 5.01 · Regelval och modell

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| F16 | 5.01 | Lokalt verifierad | Registrera fel för ej färdigt underlag och fel bolagsform. `lib/errors/structured-errors.ts` | Ej färdig iXBRL gav 409 och fel företagsform för NE gav 422. `lib/errors/__tests__/annual-rejections.test.ts` | Testa med fullständiga och ofullständiga klientbolag. |
| F77 | 5.01 | Lokalt verifierad | Kontrollera återstående debet per konto och aktiva rader före lagring i `20261229200900_annual_presentation_snapshot.sql`. Visa separat återkallelse vid rapportfel i `components/bookkeeping/year-end/PresentationRecovery.tsx`. | `tests/unit/annual-presentation.test.ts` provade 17,55, 20, 20,01, decimaler och differens 100. `tests/pg/annual-presentation-snapshot.pg.test.ts` gav en av två samtidiga ändringar, sedan 2,45 kvar. Återkallelse bevarade historiken utan bokning. `tests/audit/annual-recovery.mjs` provade låsning, omladdning, avslag och nytt försök vid 390 och 1 280 px. | Komponentprovet hade simulerade svar. Prova kundens historiska underlag från omladdning till ny PDF i full testmiljö. |
| F78 | 5.01 | Lokalt verifierad | Koppla år och siffror till föregående period och stoppa vid läsfel. `app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/comparatives/route.ts` | Rätt år gav 201. Fel år eller soliditet gav 422. Läsfel sparade ingenting. `tests/unit/annual-presentation.test.ts` | Omprov mot ett fastställt underlag. |
| F79 | 5.01 | Lokalt verifierad | Manuell växling lägger året i historiken i `app/(dashboard)/bookkeeping/year-end/arsredovisning/page.tsx`. Väljaren finns kvar och tre åtgärder öppnar `components/bookkeeping/year-end/ComparativeReview.tsx`. | ✓ `tests/audit/annual-navigation.mjs` i Chromium, 390 och 1 280 px. Automatval 2025, byte till öppet 2024, Bakåt till 2025, omladdning och direktlänkar till båda med rätt bolag. Alla tre knappar nådde granskning med källår eller JSON och krävde bekräftelse före POST. | Lokal API-fixtur och webbläsarhistorik ersatte Next-routern. Importen gäller Nordklarts JSON. |
| F80 | 5.01 | Lokalt verifierad | `lib/errors/structured-errors.ts` och `lib/bokslut/ixbrl/build-input.ts` ger begripliga avslag. `lib/bokslut/arsredovisning/version-service.ts` blockerar ersatta slutversioner och kräver att filens kontrollsumma matchar både bilagan och versionen. Omklassificering visar högsta tillåtna belopp. | ✓ `lib/bokslut/arsredovisning/__tests__/annual-routes.test.ts` prövade 409 eller 422 för ofärdig iXBRL, ett öre för mycket, fel år, tom K2-modell, saknade slutdokument och för tidig eller upprepad färdigställning utan ny version. Både PDF och iXBRL gav 200 med rätt arkivfil och 409 vid avvikelse. `annual-decision.test.ts` jämförde stämmobeslut i genererade dokument. | Lokala prov med simulerad lagring och databas. Ingen extern signering eller mottagarkontroll. |
| Å3 | 5.01 | Delvis | Pröva rätt K2-version, storlek, undantag och revisionskrav för året. `lib/bokslut/arsredovisning/framework-assessment.ts` | Tvåårstal, koncerngränser, saknade uppgifter och 75-procentsgränsen provade. K3 saknar slutversion. `lib/bokslut/arsredovisning/__tests__/framework-assessment.test.ts` | K3 är endast utkast. Bekräfta regelval och revision för varje bolag. |
| Å4 | 5.01 | Delvis | `lib/bokslut/arsredovisning/build-data.ts` återanvänder aktuellt K2-underlag och kontrollerar även äldre jämförelser mot respektive års rapport. Läsfel för underskrifter, kontrollunderlag och upplysningar stoppar rapportbygget. | `lib/bokslut/arsredovisning/__tests__/four-year-overview.test.ts` gav soliditet 27,9, 37,9, 47,9 och 57,9 procent. Felaktig omsättning, resultat, soliditet och markerat bortfall för det äldsta året gav saknat underlag. `k2-integrity.test.ts` och `preflight.test.ts` prövade nollbas och 30-procentsgränsen. | Oberoende notgranskning och kontroll av varje hänvisning i PDF och digital handling återstår. |
| Å5 | 5.01 | Lokalt verifierad | Behåll faktiska händelser och skilj saknat svar från inga händelser. `lib/bokslut/arsredovisning/disclosure-checks.ts` | Brand 125 000, en anställd med medeltal noll och obesvarad not gav olika utskrifter för 2025 och 2026. `lib/bokslut/arsredovisning/__tests__/disclosure-checks.test.ts` | Ekonomisk bedömning av väsentlighet. |

## 5.02 · Jämförelser och anläggningsnot

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| X3 | 5.02 | Lokalt verifierad | Stäm av anläggningsnoten per grupp mot balansräkningen. `lib/bokslut/arsredovisning/k2-integrity.ts` | 48 041 kr i not mot noll i gruppen upptäcktes liksom saknat register. `lib/bokslut/arsredovisning/__tests__/k2-integrity.test.ts` | Verifiera importerat anläggningsregister. |
| X4 | 5.02 | Lokalt verifierad | Summera om poster och pröva balans oberoende av lagrad total. `lib/bokslut/arsredovisning/k2-integrity.ts` | Ändrad total och post samt saknad eller ändrad rad stoppades. `lib/bokslut/arsredovisning/__tests__/k2-integrity.test.ts` | Kontrollera fastställt jämförelseår i kundfil. |
| X1 | 5.02 | Lokalt verifierad | Jämför översikt och resultaträkning för samma år i PDF och iXBRL. `lib/bokslut/arsredovisning/k2-integrity.ts` | Året 2023/24 passerade. Annat år, ändrad omsättning eller resultat stoppades. `lib/bokslut/arsredovisning/__tests__/k2-integrity.test.ts` | Kontrollera mottagarens renderade handling. |
| X2 | 5.02 | Lokalt verifierad | Använd balansdagens bestånd vid avskrivningsnot. `lib/bokslut/arsredovisning/anlaggningstillgangar-note.ts` | Efterföljande köp och avyttring ändrade inte tidigare års två noter. `lib/bokslut/arsredovisning/__tests__/arsredovisning-k3.test.ts` | Stäm av historiska försäljningar. |

## 5.03 · Kassaflöde

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| C1 | 5.03 | Lokalt verifierad | Försäljningsbetalning till investering även med vinst eller förlust. `lib/reports/cash-payments.ts` | 60 000 placerades helt i investering och noll i rörelsen. Faktura betalad nästa år ingick först då. `lib/reports/__tests__/cash-payments.test.ts` | Kontrollera blandade manuella betalningar. |
| C2 | 5.03 | Lokalt verifierad | Redovisa köp och försäljning var för sig. `lib/reports/cash-payments.ts` | Plus och minus 60 000 syntes trots nollnetto. Omvänd ordning provad. `lib/reports/__tests__/cash-payments.test.ts` | Granska manuella samlingsverifikationer. |
| C3 | 5.03 | Lokalt verifierad | Ta bara med faktiska betalningar vid lån och emission. `lib/reports/cash-payments.ts` | Kvittning av lån 50 000 gav ingen betalning. Kontant kapital hölls separat. `lib/reports/__tests__/cash-payments.test.ts` | Bedöm övriga apporttransaktioner. |
| C4 | 5.03 | Lokalt verifierad | Separera mottagen och betald ränta från amortering. `lib/reports/kassaflodesanalys-pdf-template.tsx` | PDF-text och ränterader verifierade. Upplupen ränta exkluderades. `lib/reports/__tests__/cash-payments.test.ts` | Kontrollera bankens sammanförda amorteringar. |
| C5 | 5.03 | Lokalt verifierad | Exkludera uppskjuten skatt från betald skatt. `lib/reports/cash-payments.ts` | 1630-belopp och återbetalning räknades en gång, uppskjuten skatt ingen gång. `lib/reports/__tests__/cash-payments.test.ts` | Stäm av mot skattekontoutdrag. |

## 5.04 · Stämma, intyg och mottagande

| ID | Arbete | Status | Rättning och kod | Prov och utfall | Återstår |
|---|---|---|---|---|---|
| D1 | 5.04 | Lokalt verifierad | Använd stämmans faktiska beslut i intyget. `lib/bokslut/ixbrl/document/k2-document.ts` | Avslagen utdelning återgavs lika i PDF och iXBRL. `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts` | Kontroll mot stämmoprotokoll och extern testmottagare. |
| D2 | 5.04 | Delvis | `20261229201100_annual_submission_receipts.sql` behåller signerad version vid uppladdning. Inkommet underlag räknas som inlämnat. Endast positivt registreringsbesked ger registreringstid. `extensions/general/bolagsverket/lib/submission-service.ts` kopplar besked till handling och miljö. `AnnualReceipt.tsx` visar utfallet på årsredovisningssidan. | ✓ `tests/audit/annual-status-regression.sh` och `annual-status.cjs` körde simulerade besked genom händelsehanterare, isolerade PostgreSQL-tabeller med riktiga utlösare, årsredovisningens GET och statuskomponenten i Chromium. Sex statusar, dubbla och försenade besked, testmiljö och spärr mot nytt utkast vid väntande underskrift. En positiv registreringshändelse och ingen vid negativt avslut. | Stäm av mot Bolagsverkets testkvittenser och eventuella tidigare avslut före aktivering. Ingen extern inlämning. |
| F83 | 5.04 | Lokalt verifierad | Knyt överföring av 2099 och beslut till en transaktion. `supabase/migrations/20261229150800_atomic_dividend_transfer.sql` | Avslag före fastställelse och felaktig verifikation avvisades. Godkänt beslut kunde betalas upp till beslutat belopp. `tests/pg/profit-disposition-and-dividend.pg.test.ts` | Stäm av externa utbetalningar och tidigare omföringar. |
| F140 | 5.04 | Delvis | Blockera ogiltigt datum och byt förfrågnings-id vid nytt utkast utan att skriva över bevis. `supabase/migrations/20261229170800_annual_report_signature_generation.sql` | Gamla id kunde inte ändra nytt utkast. BankID-provet återställde även samtycke vid för tidig underskrift. `tests/pg/annual-signature-version.pg.test.ts` | Verklig elektronisk underskrift på originalhandling och extern identitetskontroll. |
| Å6 | 5.04 | Lokalt verifierad | Beräkna stämma, kallelse, revision och inlämning var för sig. `lib/bokslut/arsredovisning/annual-deadlines.ts` | 31 december 2025 gav 30 juni 2026. Helg vid 30 juni 2024 gav 1 juli 2024. `lib/bokslut/arsredovisning/__tests__/annual-deadlines.test.ts` | Bolagsordning, fortsatt stämma och undantag prövas särskilt. |
| D3 | 5.04 | Lokalt verifierad | Kräv faktisk fastställelse innan intyg färdigställs. `lib/bokslut/ixbrl/validate/rules.ts` | Ej fastställd handling stoppades i förkontroll och fristående iXBRL. `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts` | Verifiera extern testinlämning. |
| D4 | 5.04 | Lokalt verifierad | Håll isär handlingens datum, underskrifter och fastställelseintyg. `lib/bokslut/arsredovisning/arsredovisning-pdf.tsx` | Skilda datum bevarades och intyg före stämman avvisades. `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts` | Stäm av med elektroniska original. |
