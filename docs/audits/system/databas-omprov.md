# Databasprov den 29 december 2026

Lokalt i PostgreSQL 17 med syntetiska data, separata kluster och inaktiverade schemalagda jobb. Gäller koden med 550 migreringar till och med `20261229200300_signature_history_references.sql`. Drift har inte ändrats.

## Nyinstallation och uppgradering

1. Starta en tom lokal databas med `tests/pg/bootstrap-plain-postgres.sql` och `tests/pg/bootstrap.sql`. Kör `npm run db:migrate` och `npm run check:migrations:db` med anslutningen riktad mot testklustret.
2. Upprepa på en separat kopia med 494 tidigare migreringar. Där tillkom 56. Båda fick 550 poster i `public.nordklart_schema_migrations`. Supabases separata liggare ingår inte i denna lokala miljö. De två historiska filnamnskollisionerna i manifestet kvarstår.
3. Jämför utdata från `node scripts/schema-fingerprint.mjs summary | psql -XAt -v ON_ERROR_STOP=1` med samma sökväg för databasscheman. Samtliga tio rader matchade mellan nyinstallation och uppgradering.

| Objekt | Antal i båda |
|---|---:|
| Kolumner | 4 430 |
| Villkor | 1 895 |
| Funktioner | 376 |
| Funktionsbehörigheter | 610 |
| Index | 1 247 |
| Policyer | 746 |
| Tabeller i kontrollen av radåtkomst | 282 |
| Tabellbehörigheter | 3 523 |
| Triggers | 376 |
| Vyer | 27 |

Även den äldre utvecklingskopian jämfördes. Den saknade `20261229165000_supplier_exchange_rate_source.sql` eftersom migreringar där provats i delar. Efter lokal komplettering stämde alla tio rader. 159 äldre leverantörsfakturor saknade fortsatt uppgift om kurskälla. En transaktion provade `manual`, `riksbanken` och ett ogiltigt värde och rullades tillbaka. Endast de två tillåtna värdena godtogs.

På nyinstallationen godkändes 42 prov i nio filer under `tests/pg` för leverantörsfakturor, deklaration, årsrapportens ändringshistorik, signaturer, bilagebyte, funktionskontrakt, index och Bankgiroutkast. Tolv separata valutakursprov godkändes.

## Återläsning

- Utgå från utvecklingskopian med syntetiskt innehåll. Ta `pg_dump -Fc -Z1` och återläs med `pg_restore --single-transaction --exit-on-error` till en ny lokal databas med testrollerna skapade.
- Återställ även inställningen för databasens sökväg enligt `tests/pg/bootstrap-plain-postgres.sql` och anslut på nytt. En återläsning i befintlig databas med standardinställning saknade `extensions` i sökvägen. Detta påverkade jämförelsen av fem objektgrupper.
- För varje tabell i `public`, `auth` och `storage` jämfördes antal rader och summan av `hashtextextended(to_jsonb(t)::text, 0)::numeric` före och efter. Alla 286 tabeller och 114 947 rader gav matchande sammanställningar. Detta är ett stickprov på innehållens integritet med kontrollsummor. Externa filobjekt, återställningstid i drift och leverantörernas egna data ingår inte.
- Nio av tio sammanställningar av schemat blev identiska efter återläsning. Den enda avvikande definitionen av 1 895 villkor var `assets_use_percentages_check`. PostgreSQL hade flyttat parenteserna runt de två första AND-villkoren. Samma gränser och avrundning kvarstod. En jämförelse med `IS DISTINCT FROM` över 16 × 16 kombinationer med null, negativa tal, gränsvärden och decimaler gav noll skillnader. Behåll den strikta textkontrollen.

## Innan driftsättning

Utred den saknade historikposten och metadataskillnaden i R3 separat. Kontrollera R4 på nytt inför validering. Dokumentera återgång, externa filkopior, perioder med historiska fel och behörigt beslut om utrullning enligt [planen](plan.md).

## Senare omprov med 552 och 553 migreringar

Samma två installationsvägar som ovan kördes var för sig på PostgreSQL 17 efter ändringarna av aviseringar och återkoppling av Stripe-session, sedan en gång till efter kontrollen av periodiseringsanspråk. Vid 553 migreringar hade uppgraderingen från 494 lagt till 59. Manifest och lokal migrationsliggare stämde. Alla tio summeringar var parvis identiska i båda jämförelserna. Vid 553 ingick 4 431 kolumner, 1 895 villkor, 378 funktioner, 612 funktionsrättigheter, 1 247 index, 746 policyer, 282 poster för radskydd, 3 523 tabellrättigheter, 377 utlösare och 27 vyer.

Detta jämför schema. Återläsningen av data ovan gäller den tidigare versionen. Supabases historiska liggare och levande företagsdata ingår inte i omprovet.

## Makulering av leverantörsfaktura med periodisering

Efter `20261229200700_cancel_registered_accruals.sql` matchade åter alla tio summeringar vid 554 migreringar på nyinstallation och uppgradering från 494. Funktionen behåller tidigare kontroller och anropar befintlig återföring även för periodiseringens bokförda upplösningar i samma transaktion. Följande fall ingick i de tolv godkända proven i `tests/pg/accrual-credit.pg.test.ts` och `tests/pg/payment-corrections.pg.test.ts` — vanliga makuleringar, två upplösta och två väntande månader, gemensam slutverifikation och redan vänd verifikation. Kreditproven använde databasadapter för HTTP-lagret.

## Fakturautkast och årsredovisning efter 556 migreringar

Den 29 december 2026 kördes nyinstallation och uppgradering från 494 igen. Samma tio schemasummeringar i båda fallen, inklusive 380 funktioner. Den nya funktionen i `20261229200800_replace_invoice_draft.sql` ersätter huvud och rader tillsammans. I felprovet stannade beloppet på 125 kr efter ett underkänt radbyte och blev 315 kr efter ett lyckat försök. Lokal PostgREST på den uppgraderade databasen gav tre godkända prov i `tests/audit/import-roundtrip.spec.ts`. Två databasprov av fakturor och kopiering på samma installation gick igenom.

`20261229200900_annual_presentation_snapshot.sql` låser årsredovisningsprojektet under lagringen och jämför aktiva ändringar med de ID som gällde inför modellkontrollen. I `tests/pg/annual-presentation-snapshot.pg.test.ts` tävlade två försök på 17,55 kr om 20 kr. Bara ett gick igenom. Därefter avvisades 2,46 kr och 2,45 accepterades. En återkallad rad behölls i historiken och det gamla underlaget avvisades. Huvudboken ändrades inte av presentationsändringen. Detta prov använder ett angivet debetsaldo. Ändringar av själva huvudboken under modellbygget ingick inte.
