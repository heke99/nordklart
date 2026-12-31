# Moms efter rabatt och sena fakturabesked

31 december 2026 · PR 31 · 224a5248 · Å1 · migrering 598 och 599 i lokal PostgreSQL

**Felet gick att återskapa med syntetiska fakturor.** Ett besked med ordinarie pris 799 kr och total 719,10 kr efter rabatt kunde lagra 799 kr som netto trots att uppgift om moms saknades. Vid ett senare ofullständigt besked kunde tidigare bekräftade belopp dessutom försvinna. Vi har inte undersökt enskilda kunders fakturor.

## Omprov i appen

| Underlag | Verifierat utfall |
|---|---|
| Endast rabatterad total 719,10 kr och pris före rabatt | Netto och moms är okända. Kundvyn visar streck för båda. |
| Total 719,10 kr och bekräftad moms 0 kr | Netto 719,10 kr och moms 0,00 kr. |
| Tom momslista, total 719,10 kr och netto 575,28 kr | Moms 143,82 kr från de två totalsummorna. |
| Två motstridiga momsbelopp eller oförenligt netto och brutto | Beskedet markeras som misslyckat för uppföljning. Ingen faktura skrivs av det beskedet. |
| Betald kassa med delar av beloppsunderlaget men saknad moms eller total | Slutbehandling stoppas innan åtkomst ges. Kontrollera beloppen mot Stripe före nytt försök. |

[Webhookproven](../../../app/api/stripe/webhook/__tests__/route.test.ts) täcker både äldre och nyare fältnamn. Tio fall föll i första omprovet och tre i den skärpta kontrollen av delvisa belopp vid köp. Två [kundvyprov](../../../tests/unit/subscription-change.test.ts) föll eftersom databasens testdubbel gjorde om okända belopp till noll. Vyn hanterade redan okända belopp rätt.

## Omprov i PostgreSQL

[Databasproven](../../../tests/pg/stripe-lifecycle-matrix.pg.test.ts) återgav förlusten av netto och moms på en betald faktura. [Migrering 598](../../../supabase/migrations/20261231110500_preserve_paid_invoice_tax.sql) bevarar en avstämd uppdelning vid statusuppdatering med samma brutto. Vid ett ändrat brutto kopieras den inte.

Fem ytterligare prov föll före [migrering 599](../../../supabase/migrations/20261231111000_check_paid_invoice_evidence.sql). Den ordinarie fakturafunktionen kompletterar saknade belopp, behåller tidigare PDF-länk vid ofullständigt besked och granskar nya uppgifter mot befintlig faktura under radlås. Annan valuta, ändrad betald total, oförenlig fördelning eller felaktig summa avvisas. Proven verifierar att avvisade besked varken skriver över fakturan eller skapar en ekonomihändelse.

Ingen retroaktiv ändring gjordes. Stäm av tidigare avvikelser mot originalfakturor, särskilt när rabatter förekommit. Äldre kassaärenden helt utan beloppsfält omfattas inte av den nya kontrollen av delvisa belopp.

## Externa kontroller

De 15 aktiva testpriserna i Trafexas testkonto matchade [tidigare prisunderlag](underlag/stripe-148.tsv) i prisnyckel, valuta, belopp, intervall och momsinställning. Kontot hade noll skatteregistreringar och noll webhookmottagare. Detta fastställer inte säljarens momsskyldighet eller rätt skattesats. Bekräfta säljaruppgifter och produktklassificering och prova köp, direktlevererat betalningsbesked, aktivering och retur i isolerad installation. Å1 kvarstår.

Railway visade endast produktion för Nordklart och Supabase saknade separata databasgrenar. F09, F17 och F70 kvarstår enligt [omgång 153](slutprov-omgang-153.md). Kundhistoriken räknas fortfarande separat och bör mätas före en ändring av frågan.

## Samlad verifiering

1093 riktade prov i Europe/Stockholm och 1046 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 132 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.
