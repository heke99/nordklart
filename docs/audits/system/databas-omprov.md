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
