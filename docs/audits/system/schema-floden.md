# F05 · Kolumner och sparade standardvärden

Lokalt omprov i arbetskopian från `f640292`. [Ursprungslistan](underlag/schemaavvikelser.tsv) omfattar 69 referenser i 35 filer och 33 skilda kombinationer av tabell och kolumn. [Skrivlistan](underlag/skrivningar.tsv) följer 29 träffar i 14 filer. Antalen nedan gäller referenser i ursprungslistan.

| Tabell | Antal | Beslut |
|---|---:|---|
| company_settings | 20 | Migrerade fakturafält, separata adressfält och medlemsprofiler. Använd löneinställningen där den räcker. Antal anställda är okänt utan underlag. För K2/K3 används bokfört 2081 med uppmaning att kontrollera aktieuppgifterna. |
| customers | 21 | Spara adressrad två och även noll betalningsdagar. Härled momsbesked ur valideringstidpunkten. |
| fiscal_periods | 7 | Använd period_start, period_end, stängnings- och låsfälten samt företagets låsdatum. |
| invoices, supplier_invoices | 5 | Läs total och använd tidpunkten för invoice.sent ur händelseloggen. |
| notification_settings | 5 | Spara val per användare inklusive missing_underlag_enabled. |
| voucher_gap_explanations | 4 | Ta bort felaktiga skrivningar. Hantera konflikter med storno. |
| deadlines | 3 | Lämna fristen öppen när AGI skapas utan kvittens. |
| journal_entry_lines, bank_file_imports | 2 | Läs line_description. Uppdatera importens räknare och updated_at. |
| webhook_deliveries, webhooks | 2 | Läs error. Logga automatisk avstängning som systemhändelse. |

## Kontroller

[Integrationsprovet](../../../tests/audit/openapi-recovery.spec.ts) gav 68 av 68 godkända med lokal PostgreSQL och PostgREST. De sex nya fallen använde syntetiska användare och återläsning i SQL.

- 63–64. Två bankrader om totalt 129,75 kr bokfördes mot 6570 och 1930. Dubbelimport stoppades. Efter återtagen leverantörsbetalning återstod 1 130,75 kr. Samma rad kunde matchas igen.
- 65–66. Kundimport skapade en dubblett när en tidigare rad bytt e-postadress. Nu uppdaterar båda raderna samma kund. Adress, momsbesked och noll betalningsdagar kontrollerades även genom webb, förslag och v1.
- 67. Aktiverat aviseringstillägg använder sin befintliga anslutning. Två samtidiga val och ett senare bortval bevarades på en rad.
- 68. Standardreferensen försvann trots HTTP 200. Efter rättning stämde sparande, hämtning och SQL. MCP visade rätt fakturabelopp och sändningstid.

[Chromiumprovet](../../../tests/audit/invoice-defaults.mjs) vid 390 och 1 440 px använde simulerade svar. Fakturavyn stoppade redigering vid läsfel. Nytt försök hämtade standardvärden och befintligt utkast behöll egna värden.

## Avgränsning

VIES och händelsehantering simulerades. Faktisk leverans, registeruppgifter och samtliga dynamiska alternativ återstår att bekräfta. Se [tidigare bevis för F05, R3 och R4](bevis-1.md). Nyinstallation, uppgradering och återställning upprepades inte här. Godkännande av hela [1.01](plan-fynd.md) kräver separat bedömning av dessa prov och drifthistoriken.

## Avstämning av de två listorna den 30 december 2026

`python3 tests/audit/schema-coverage.py` jämför tabell och fält i båda riktningarna. Alla 33 kombinationer i [ursprungslistan](underlag/schemaavvikelser.tsv) finns i [den utökade listan](underlag/tryck-schema.tsv). Följande tre finns bara i den utökade listan med 36 kombinationer.

| Tabell och kolumn | Lokalt beslut | Migration |
|---|---|---|
| company_settings.bank_name | Banknamn sparas i bolagets inställningar | 20261229110000_customer_invoice_contract.sql |
| invoices.ore_rounding | Fakturans eget avrundningsval är valfritt för äldre poster | 20261229110000_customer_invoice_contract.sql |
| company_settings.preliminary_tax_monthly | Noll kronor skiljs från saknat månadsbelopp | 20261229192200_preliminary_tax_monthly.sql |

Jämförelsen gäller fältlistornas täckning. Den avgör inte vilka dynamiska alternativ eller externa uppgifter som gäller i drift.

## Senaste omprov av F05

[Omgång 98](slutprov-omgang-98.md) följde dynamiska kunduppdateringar i webb och v1 via lokal PostgREST till databasen och tillbaka. Sex aviseringsval provades med båda värdena. Fältkontrollerna passerade i nyinstallerad, uppgraderad och återställd databas med 570 migrationer. Avgränsningen ovan beskriver tidigare prov. Registerdata och faktisk leverans behöver fortfarande extern kontroll.
