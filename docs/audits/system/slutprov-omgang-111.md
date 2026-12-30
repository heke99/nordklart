# Omgång 111 · Styrelsens förslag och migrationshistorik

30 december 2026 · Programkod `e523c421` · Registerprov `e82310b3` · [Slutprov](slutprov.md)

## Å4 · Resultatdisposition i PDF och iXBRL

I [de första nio proven](../../../lib/bokslut/arsredovisning/__tests__/profit-disposition-export.test.ts) visade åtta fel före rättning. Ett förslag med en annan disposition beslutad på årsstämman redovisades korrekt redan före rättningen. Exemplen använder syntetiska belopp och simulerar läsningen av godkända rader. De visar vad exporten godtog. Databasfunktionen i `20260925130000_profit_disposition_and_dividend_booking.sql` kontrollerar redan utdelning vid ordinarie sparande.

| Underlag | Förut | Efter omprov |
|---|---|---|
| Tomt styrelseförslag, separat stämmobeslut | Slutversion gick att skapa | PDF och iXBRL stoppas. Utkast kan läsas. |
| Fritt eget kapital 26 150 i stället för 25 150, eller resultat 19 839 i stället för 19 844 | Nya belopp kunde räknas fram trots avvikelsen | Sparat underlag jämförs med K2-modellen före avrundning. |
| Balansering 20 149 i stället för 20 150, eller förslag 25 151 mot 25 150 tillgängligt | Exporten kunde dölja avvikelsen eller bara varna | Felaktig fördelning eller otillräcklig täckning stoppar slutversion. |
| En krona saknades i färdig iXBRL-tabell | Tolererades | Summorna måste stämma exakt i hela kronor. |
| 4 306 balanserat och 1 000 i fri överkursfond | PDF-texten kallade hela beloppet 5 306 för balanserat resultat | Den genererade texten särredovisar konto 2097. |
| Förlust 1 000 och ingen utdelning | Felaktig varning om för hög utdelning | Förlusten förs vidare utan utdelningsvarning. |

Samtliga 13 riktade prov passerade efter rättning, inklusive avvikelse på ett öre, negativ utdelning, giltiga öresbelopp och ändrat förslag mellan läsningarna. Det giltiga förslaget om 5 000 kr i utdelning och 20 150 kr i ny räkning jämfördes med återläst PDF-text och iXBRL, tillsammans med stämmans avvikande beslut. Den digitala tabellen använder hela kronor. Sparade källbelopp kontrolleras i ören.

[ÅRL 6 kap. 2 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) behandlar styrelsens förslag. [ABL 17 kap. 3 § och 18 kap. 4 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) behandlar täckning, försiktighet och styrelsens yttrande. Beloppskontrollen gör ingen självständig försiktighetsbedömning. Manuella formuleringar behöver stämmas av mot det faktiska förslaget. Företagets underlag och extern validering mot tillämplig taxonomi återstår.

## R3 · Kontroll av båda registerfilerna och åtta närliggande filer

[Skrivskyddad jämförelse](../../../tests/audit/registry-ledger-111.sql) mot Nordklarts Supabase. Alla nio registrerade filer hade samma kontrollsumma som i projektet. Endast `20260925142001` saknades i urvalet. De sju efterföljande posterna har källan `mcp-deploy` och separata tidpunkter. Hypotesen om en gemensam efterregistrering genom avstämningsskriptet får därmed inget stöd för dessa sju.

| Version | Registrering i UTC |
|---|---|
| 20260925131001 | 25 september 19.56.28 |
| 20260925142000 | 27 september 19.36.25 |
| 20260925142001 | Saknas |
| 20260927100000, 20260927110000, 20260927120000 | 28 september 13.31.48, 13.32.28 och 13.34.37 |
| 20261001100000, 20261001120000, 20261001130000, 20261001140000 | 1 oktober 10.03.44, 11.58.01, 12.40.57 och 14.14.09 |

Registerposten ändrades 13.35.41 den 28 september enligt [tidigare avläsning](slutprov-omgang-80.md). Supabases loggfråga `select source, count(*) from logs group by source` för 13.20–13.50 UTC den dagen gav inga rader. Varken `public.nordklart_deploy_staging` eller `supabase_migrations.schema_migrations` kunde hittas med to_regclass. Detta utesluter inte tidigare händelser.

[Lokalt PostgreSQL-prov](../../../tests/audit/registry-replay.sql) körde de båda originalfilerna och ändrade bara tre XML-element i en temporär kopia av den äldre texten. Alla 108 texter matchade sedan den nyare filen och en rad hade avvikande version och uppskattning. Transaktionen återställdes. En riktad textuppdatering är förenlig med avvikelsen. Ingen sådan historisk driftsåtgärd är bevisad. Se [historiken](historik-101.md). Liggaren har inte ändrats.

## KÖP-6 · Återupptagning efter ändrat beslut

Vid läsgranskning av BillingActions, faktureringssidan och portalrutten hittades ingen annan knapp som lämnar ut en tidigare betalningslänk efter ett ändrat årsbeslut. Återgår kunden till det ursprungliga beslutet kan samma länk återkomma. Redan öppnade länkar kan fortfarande vara betalbara. Ingen session avslutades. Betalning, återbetalning och sena händelser med externa testtjänster återstår.

## Samlad verifiering

Bygget av e523c421 skapade 364 av 364 sidor och rutter. 8 633 av 8 633 enhetstester i 675 filer, typkontroll, ESLint och projektkontroller passerade. Där ingår 13 riktade prov av resultatdisposition. Lokalt registerprov i PostgreSQL med återställning passerade. Ingen migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. De tjänsterna verifierades inte. Inga skarpa betalningar, inlämningar eller driftändringar genomfördes.
