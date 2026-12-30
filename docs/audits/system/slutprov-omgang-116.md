# Omgång 116 · Bokslutsstopp och lucka i migreringshistoriken

30 december 2026. Kod `c827ade9`. Skrivskyddade sammanställningar från Nordklarts Supabase och omprov i separata lokala PostgreSQL-databaser. Inga ändringar i drift, inga betalningar eller inlämningar.

## Å2 · Två olika stopp före ett genomfört bokslut

**Lokalt verifierad enligt [4.03](plan-fynd.md#L593).** Båda felen har nu en förklaring med belägg, rättning och omprov. Beläggen räcker för att skilja den tillfälliga avvikelsen i skatteavstämningen från felet vid valutaomvärdering. De räcker inte för att intyga hela det historiska bokslutets riktighet.

### SIE och skatteavstämning

1. Det sparade felet YE_NOT_READY innehåller exakt ett meddelande om redan bekräftat SIE-saldo. Den [äldre regeln](../../../supabase/migrations/20260730110000_canonical_historical_year_end_workpapers.sql#L1092) kunde samtidigt spärra en differens på minst ett öre och välja bekräftelsetexten på rad 1121. [Stängningsfunktionen](../../../supabase/migrations/20260730213000_canonical_year_end_completion_repair.sql#L267) bokförde förberedda justeringar innan den inre funktionen körde om kontrollerna.
2. [Revisionsloggen](underlag/close-116.tsv) pekar ut en enda giltig förhandsgranskning för samma företag, år och aktör vid stoppet. Loggen visar aktiv status och kontrollsumman för godkänd beredskap. Kontrollsumman för justeringarna motsvarar den entydigt senaste loggade versionen. [Huvudbokens kontrollsumma](underlag/close-ledger-116.tsv) stämmer både vid förhandsgranskningen och vid försöket när kvarvarande verifikationer avgränsas till respektive tidpunkt.
3. [Återberäkningen](underlag/close-controls-116.tsv) gav fyra mappade kontroller med komplett underlag. Ingen differens före justeringen. Med justeringen uppstod en differens enbart i skatt. Precis en spärr med den äldre bekräftelsetexten är därmed förklarad. Transaktionen rullas tillbaka vid stopp. Det förklarar varför den tillfälliga avvikelsen saknades i en senare läsning av huvudboken.
4. [Lokalt prov](../../../lib/core/bookkeeping/__tests__/year-end-historical-support.pg.test.ts#L328) med konstruerade belopp gav 0 kr före, −50 kr under och 0 kr efter återställning. Den rättade kontrollen anger differensen och spärrar stängning. Det tidigare missvisande beskedet är [reproducerat separat](slutprov-omgang-72.md).

Den äldre felrutinen sparade en periodbaserad körningsnyckel och inget förhandsgransknings-ID. Därför är den historiska kopplingen en rekonstruktion. Kontrollsummorna anger vilka indata som matchar. De bevisar inte vilket ID som skickades över nätet eller varje tillfällig ändring i databasen. Det senare lyckade försöket använde en annan förhandsgranskning. För det andra stoppet gav justeringsjämförelsen ingen bekräftad icke-tom träff.

### Valutaomvärdering

Den andra felraden matchar den nyare loggrutinen. Den sparade feltypen är ett misslyckat uppslag av `digest(bytea, unknown)`. [Omprovet](../../../lib/core/bookkeeping/__tests__/year-end-atomic-close.pg.test.ts#L652) visar att den äldre sökvägen ger SQLSTATE 42883 även utan valutaposter. Båda aktuella valutafunktionerna har rätt sökväg för tillägg. [Sex aktuella funktionskroppar](underlag/definitions-116.tsv) matchar motsvarande SQL i projektet. Kolumnen repaired_path avser enbart den specifika sökvägen för valutafunktionerna.

Den [relativa transaktionsordningen](underlag/transactions-116.tsv) ger ytterligare stöd för en separat rättning mellan felet och det lyckade försöket.

| Nuvarande radversion | Relativt transaktionsnummer |
|---|---:|
| Funktioner för bokslutsposter och återföring | −10 |
| SIE-stopp | 0 |
| Förhandsgranskning, justeringar, stängning och felloggning | +12 |
| Fel vid uppslag av digest | +20 |
| Båda valutafunktionerna | +22 |
| Slutfört bokslut | +27 |
| Gemensam registrering av 66 migreringar | +264 |

[Efterregistreringen](underlag/reconciliation-116.tsv) den 13 augusti 2026 kl. 07.37.49 UTC omfattar alla sju filer från 30–31 juli, inklusive rättningen 20260731163000. Den preciseringen kompletterar [historiken från omgång 101](historik-101.md). Liggartiden kan inte användas som tid för när rättningen började gälla.

PostgreSQLs xmin identifierar transaktionen som skrev den synliga radversionen. Skillnaderna visar tilldelningsordning inom samma ögonblicksbild. De anger varken sekunder eller säker ordning för när transaktioner slutfördes. Registrering av exakta transaktionstider var avstängd. Senare omskrivningar kan ersätta tidigare spår. Dagens funktion för bokslutsspärrar har exempelvis en senare radversion, +807.

**Omprov** omfattade 36 av 36 godkända prov i year-end-atomic-close, year-end-historical-support och year-end-journey-matrix. En öppen EUR-faktura gav en omvärdering och en stängning. Kursvinsten vändes första dagen i nästa år. Upprepning av samma begäran gav samma kvittens och en bokslutsverifikation. Tidigare avstämning av [17 balanskonton](arskontroll.md) kvarstår.

## R3 · Automatisk återkörning spärrad, historiken fortsatt öppen

[Hela liggaren](../../../tests/audit/ledger-116.sql) jämfördes med [filnamn och SHA-256](../../../tests/audit/compare-ledger.py) i projektet. Samtliga 493 registrerade filer matchade. Grundversionen `1b1bee5b` innehöll 494 filer. Endast `20260925142001_seed_agent_atom_bodies.sql` saknades i grundversionens liggarjämförelse. Ytterligare 83 filer tillhör den lokala åtgärdsplanen. De har inte installerats i drift.

107 av 108 registerrader har samma skrivande transaktion som registreringen av 20260925131001. Den enda senare raden är den aktuella referenstexten. Dess relativa transaktionsnummer är +74, direkt efter tre liggarrader på +71, +72 och +73. Detta är förenligt med en riktad ändring. En vanlig körning av hela registerfilen uppdaterar alla 108 rader. [Tidigare omprov](slutprov-omgang-111.md) visar skillnaden. Exakt historiskt SQL-kommando och beslut om metadata förblir okända. Den ordinarie körvägen i `scripts/deploy-migration-via-mcp.mjs` vid `2b86362b` skulle även registrera filen i samma transaktion.

- [Regressionstestet](../../../tests/audit/migration-gap.sh) visade före rättning att statuskontrollen missade luckan och att automatisk körning skrev om 108 av 108 provrader.
- [Migreringsverktyget](../../../scripts/supabase-migrate.cjs) granskar nu alla tidigare filnamn och kontrollsummor före körning. En lucka framför en redan registrerad fil stoppar både status och automatisk körning. Efter rättning bevarades 108 av 108 provrader. Även en samtidig avvikande kontrollsumma rapporterades.
- I en separat lokal kopia med exakt 493 motsvarande filnamn och kontrollsummor pekade båda kommandona ut 20260925142001 och lämnade antalet på 493. Status fungerar i skrivskyddat läge även i en tom databas. Nyinstallation, upprepning och tillägg av nya filer sist i ordningen fungerade.
- Den manuella funktionen mark-through är fortsatt tillgänglig. Integritetskontrollen rekommenderar inte längre att luckor fylls automatiskt. Ingen efterregistrering eller omskrivning av historiska migreringar har gjorts. För R3 behövs fortfarande samtida driftsättningsunderlag innan ett beslut om liggaren kan fattas.

## Reproducerbara läsningar

Kör frågorna i skrivskyddade transaktioner. [Fellogg och justeringar](../../../tests/audit/close-116.sql), [huvudbok](../../../tests/audit/close-ledger-116.sql), [avstämningar](../../../tests/audit/close-controls-116.sql), [funktionsdefinitioner](../../../tests/audit/definitions-116.sql), [transaktionsordning](../../../tests/audit/transactions-116.sql) och [efterregistrering](../../../tests/audit/reconciliation-116.sql). Endast sammanställningar ingår i rapporten.

## Samlad verifiering

Lokalt verifierades migreringsverktyget mot en tom databas, en testliggare med lucka, 493 poster från basen och en komplett liggare med 577 poster. I luckprovet bevarades 108 av 108 rader. Registerprovet kördes med återställning. 36 av 36 riktade PostgreSQL-prov, typkontroll, ESLint på ändrade skript och projektkontroller passerade. Applikationskoden är oförändrad sedan ad3ecded där 8 777 enhetsprov och bygget med 365 sidor och rutter passerade. Ingen produktionsändring eller ny migrering.
