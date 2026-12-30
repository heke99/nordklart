# Produktionsdatabas och kod den 27 december 2026

**Avvakta med godkännande av 1b1bee5.** Alla 12 berörda tabeller finns i Nordklarts Supabase-projekt. Samtliga [36 fält från testkopian](underlag/tryck-schema.tsv) saknas även i produktion. Det finns alltså en direkt skillnad mellan vad koden förväntar sig och vad databasen tillhandahåller. Bokföringen som redan finns klarade balansprovet.

Granskningen startade 09.13 UTC på PostgreSQL 17.6. Varje kontroll kördes i en separat skrivskyddad transaktion med fem sekunders tidsgräns och 500 ms låsväntan. Resultaten är därför närliggande mätningar. Inga produktionsanrop som sparar data gjordes. [Aggregerade mätvärden](underlag/drift.json) och [29 kodställen med saknade skrivfält](underlag/skrivningar.tsv) kompletterar de 219 tidigare fynden. De räknas inte som 29 nya fel.

## Vad ska rättas först?

1. **Kund och faktura.** I `app/api/customers/route.ts` rad 58 och 65 skickas en andra adressrad och betalningsvillkor. Även vid tomt formulärfält fyller koden i 30 dagar för det saknade fältet `default_payment_terms`. Samma konflikt finns vid import och i v1. Efter EU-kontroll ändras svarsobjektet trots att lagringen av `vat_number_validated` kan ha misslyckats (rad 95–105 och kundens uppdateringsrutt rad 112–131). I `lib/invoices/build-invoice-write.ts` rad 363 ingår dessutom `ore_rounding` även när värdet är null. Bestäm lagringsfält och standardvärden tillsammans för alla vägar. Skapa, läs om, redigera och fakturera samma kund i en isolerad kopia. Kontrollera moms, förfallodag och PDF efter ny inloggning.
2. **Bank och verifikationsluckor.** I v1-rutten för bankimport körs inläsningen före uppdateringen av `bank_file_imports` på rad 289–298. `imported_at` saknas och koden kontrollerar inte returnerat fel. Importen kan därför lämnas utan korrekt slutstatus. Vid en misslyckad automatisk vändning försöker både enskild kategorisering och batch spara `gap_number` och `created_by` som saknas. Hantera databasens returnerade fel även när inget undantag kastas. Prova omstart med samma fil och två samtidiga kategoriseringar. Kräv en uppsättning bokningar, rätt antal och spårbar förklaring.
3. **Arbetsgivardeklaration.** I `lib/salary/agi/generate-declaration.ts` rad 639–660 används `completed_by`, `type` och `period` som saknas på deadlines. Funktionen kan returnera ok utan att fristen ändras. Skilj skapad fil från mottagen kvittens, kontrollera träffad rad och prova utebliven kvittens, rättelse och omförsök.
4. **Inställningar.** 14 av de 36 fälten avser bolagsinställningar. Jämför först med nuvarande lagringsplats för bank, fakturatext, referens och preliminärskatt. Undvik att skapa parallella fält för samma uppgift. Prova varje ändring separat, läs om och jämför med nästa faktura och skatteberäkning. Två skrivfält hör till ett inaktivt push-tillägg. Kontrollera dem före aktivering.

Kodanalysen hittade 3 359 fältreferenser i 251 filer, fördelade på 1 418 unika tabell- och fältpar i 130 tabeller. Nio par saknades på 29 ställen i 14 filer. Analysen täcker direkta insert, update och upsert med uttryckliga objektfält. Dynamiska objekt, hjälpfunktioner, filter, läsningar och SQL kräver separat granskning. Därför är de nio en delmängd av de 36. En kodträff visar var en avvikelse kan påverka ett flöde. Den visar inte vilka anrop som har gjorts i produktion.

## Ekonomisk avstämning

| Kontroll | Utfall | Begränsning |
|---|---|---|
| 2 bolag, 2 perioder, 53 bokförda eller vända verifikationer och 147 rader | Alla balanserade. Inga dubbla nummer inom bolag, period och serie, felaktiga periodkopplingar, datum utanför perioden eller föräldralösa rader | Beloppens sakliga riktighet kräver originalunderlag |
| Perioder och rättelser | Inga överlapp inom bolag eller brutna ömsesidiga länkar bland angivna vändningar | Årsskifte och längre periodkedjor behöver fler prov |
| En slutförd SIE-import | 50 av 50 bokförda, 0 hoppades över, 0 fel. Av 51 länkade poster var en ingående balans | Filens belopp och konton behöver jämföras med originalet |
| Reskontra, bank, lön och inventarier | Inga kunder, leverantörer, fakturor, fakturabetalningar, banktransaktioner, anställda, lönekörningar, AGI eller inventarier i de kontrollerade tabellerna | De tidigare testfelen går inte att bedöma utifrån dessa tomma tabeller |

## Migrationer och drift

Samtliga sex kontrollerade grupper matchar [webbprovets referens](underlag/schema-web.txt) efter normalisering. Det gäller 4 390 kolumner, 1 881 restriktioner, 323 funktioner, 1 233 index, 337 utlösare och 27 vyer. Jämförelsen avser definitioner enligt urvalet i SQL-filen. Rättigheter och åtkomstregler ingår inte. Fyra kolumner i versionsliggaren ligger utanför jämförelsen.

**493 av 494 migrationsfiler** har exakt samma kontrollsumma i projektets egen liggare. Inga extra versioner. Filen `20260925142001_seed_agent_atom_bodies.sql` saknas i liggaren. Alla 20 ID:n finns, men bara två texter matchar filen. De övriga 18 matchar föregående version. Jämfört med båda filerna i ordning skiljer sig totalt 19 av 108 texter, alla 19 aktiva. En ytterligare avvikelse återstår alltså att förklara. Agenten läser texterna från databasen enligt `lib/agent/composer/prewarm.ts`. Jämför med avsedd utgåva och eventuella manuella ändringar i en separat miljö före rättning. Filen skriver över befintliga värden vid konflikt. Markera den inte som körd enbart för att alla ID:n finns.

Inga ogiltiga eller ofärdiga index, inga avstängda användarutlösare och inga registrerade dödlägen sedan statistikstart 22 maj. Två regler väntar på formell validering. Inga befintliga rader bröt vid mätningen mot kraven på månadsslut eller tillåtna inbjudningsroller. Planera validering i en senare migration.

Databasens enda aktiva schemalagda jobb hade 30 körningar på 30 dagar och inga registrerade fel. Vercels jobb ingår inte. Statistik för SQL-frågor återställdes 16 juni. Bland kvarvarande läsfrågor grupperade efter första matchande tabellnamn hade fakturagruppen 195 anrop med medel 54,86 ms och max 83,91 ms. Verifikationsgruppen hade sju med medel 28,51 ms och max 143,90 ms. Databasen har ackumulerat cirka 2,12 TB temporära skrivningar sedan maj. Mät ökningen per tidsintervall och fråga under representativ last innan index eller minne ändras. Dessa mätningar säger inget säkert om sidornas svarstid.

## Kodprov och omkörning

2 890 spårade filer i app, components, lib, extensions, supabase/migrations, tests/unit, hooks och scripts jämfördes byte för byte med testkopian utan skillnad. TypeScript och projektets kodkontroller gick igenom. Enhetssviten gav 6 575 godkända, två överhoppade och ett fel. Samma fel återkom separat i `lib/bokslut/arsredovisning/__tests__/arsredovisning-k3-pdf.test.ts` rad 267. PDF-testet förbjuder tecknet 0x0C som pdftotext lägger in vid sidbrytning. Med flaggan `-nopgbrk` i en tillfällig testkopia gick alla nio prov igenom. Behåll kontrollen av minustecken, sidnummer och utkast när testet justeras. Originaltestet är fortfarande rött.

Kör från projektroten med installerade beroenden.

```sh
npm run typecheck
npm run check:guards
npm test -- --maxWorkers=3
node tests/audit/write-fields.mjs
npm test --prefix tests/audit
```

I ZIP-filen finns frågorna i `tests/audit/produktion.sql`. Använd en läsbehörig anslutning och jämför varje namngivet resultat med motsvarande nyckel i JSON-filen. Fältlistor och kontrollsummor gäller den granskade versionen. För nästa version behövs nya referenser. Återläsning av en verklig säkerhetskopia, skarpa integrationskvittenser och blandad last återstår. Genomför skrivprov och omprov av [prioriterade fel](atgarder.md) i en isolerad miljö före godkännande.
