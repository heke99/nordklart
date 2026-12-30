# Omgång 120 · Likvidation i årsredovisningen

30 december 2026. Version `2c509884`. Å3 och Å4 är delvis verifierade. [Lokala prov](underlag/likvidation-120.txt) och [planens regelunderlag](plan-arsredovisning.md).

## Rättslig grund och produktbeslut

[Årsredovisningslagen 2 kap. 5 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) kräver att det anges om företaget är i likvidation. [Aktiebolagslagen 25 kap. 37 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) ger likvidatorn ansvar för årsredovisningen under likvidationen. Där finns bland annat särskilda krav på värdering av tillgångar efter försäljningskostnader, uppgifter om aktiekapital och upplysningar vid väsentligt avvikande beräknade belopp för skulder eller likvidationskostnader.

Den vanliga mallen hanterar inte hela den särskilda redovisningen. Därför erbjuder Nordklart endast utkast vid likvidation. Avgränsningen är ett produktbeslut. Årsredovisningsskyldigheten kvarstår. [Köpbeskedet](../../../lib/billing/year-end-purchase.ts) gäller aktiebolag före engångsköp, abonnemang och planbyte.

## Å4 · Från svar till dokument

| Svar för årsredovisningen | K2-PDF, K3-PDF och iXBRL i utkast | Ny slutversion |
|---|---|---|
| Obesvarat, äldre uppgift saknas eller rensad | Ingen uppgift om likvidation antas | Stopp tills ett svar sparats |
| Ja | Försättsbladet visar ”Bolaget är i likvidation.” | Stopp och hänvisning till likvidator |
| Nej | Ingen likvidationstext | Övriga kontroller gäller fortfarande, inklusive spärren för K3 |

Uppgiften följer bolag och räkenskapsår. Ingen automatisk registerkontroll görs. Den digitala upplysningen är synlig text i utkastet. Extern validering mot gällande taxonomi återstår.

- Före ändringen gick tre prov med ja, null och saknat värde förbi [slutkontrollen](../../../lib/bokslut/arsredovisning/__tests__/preflight.test.ts). Samtliga tre stoppas nu. Endast booleskt nej godtas. [API-proven](../../../lib/bokslut/arsredovisning/__tests__/liquidation-narrative.test.ts) omfattar båda åtkomstvägarna.
- [Dokumentproven](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) kontrollerar tolv utkast med de fyra värdena, negativa slutprov och ett bekräftat nej. [K3-mallen](../../../lib/bokslut/arsredovisning/__tests__/arsredovisning-k3-pdf.test.ts) testas även direkt. Ett godkänt mallprov med nej öppnar inte K3-flödet för färdigställande.
- [Webbläsarprovet](../../../tests/audit/annual-navigation.mjs) kör den verkliga årsredovisningssidan med lokalt simulerade API-svar. Vid ändring av enbart verksamhetstext skickade formuläret först med ett inaktuellt svar. Efter att det utelämnats visade formuläret fortfarande det gamla värdet. Nu visas senast inläst svar när fältet är orört. Provet omfattar både mobil och dator. Två samtidiga avsiktliga redigeringar av samma svar ingår inte i detta prov.

## Databas och införande

[Migration 578](../../../supabase/migrations/20261230191041_annual_report_liquidation.sql) lämnar äldre svar okända. Vid ändrat svar nollställs förhandskontrollen för öppna utkast. En ny slutversion kräver nej både i underlaget och i dokumentets ögonblicksbild. [PostgreSQL-provet](../../../tests/pg/annual-liquidation.pg.test.ts) använder den faktiska slutversionsfunktionen. Det prövar saknad rad, olika svar, fel datatyp, ändrad revision, samtidig skrivning och sparat nej. Redan signerade versioner skrivs inte om.

Vid framtida införande måste den nya kolumnen finnas innan appversionen börjar läsa den. Ingen migrering har körts i drift. De två tidigare kända grupperna med kolliderande migreringsnummer och den historiska avvikelsen R3 kräver fortsatt avstämning. Lokala prover ersätter inte företagsunderlag, likvidatorns granskning eller Bolagsverkets kontroll.

## Samlad verifiering

Bygget av 2c509884 skapade 365 av 365 sidor och rutter. 8 837 av 8 837 enhetsprov i 679 filer godkändes. Typkontroll och projektkontroller passerade. ESLint gav inga fel och en befintlig varning om console.warn i version-service.ts. Samtliga 55 PostgreSQL-prov i tio filer godkändes. Chromium-proven av årsredovisningen passerade vid 390 och 1 280 pixlar med simulerade API-svar. Migration 578 provades i en lokal PostgreSQL-instans. Inga produktionsändringar, betalningar eller inlämningar.
