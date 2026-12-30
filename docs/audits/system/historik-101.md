# Omgång 101 · Historiken för Å2 och R3

Lokalt omprov mot Git vid `087538a2` och tidigare sparade sammanställningar. Alla klockslag är UTC under 2026. Git anger när kod sparades eller sammanfördes. För att tidsbestämma en ändring i drift behövs även en driftsättningslogg eller motsvarande databaslogg.

## Å2 · Valutafelet är dokumenterat i versionshistoriken

Den historiska feltypen är belagd. [Omgång 72](slutprov-omgang-72.md) återgav samma fel för `digest(bytea, unknown)` även utan valutaposter. Versionshistoriken förklarar hur en lyckad stängning kunde föregå liggarposten.

| Tidpunkt | Belägg |
|---|---|
| 31 juli 14.24.02 | `70fbe6f5` lade rättningen `20260731163000_year_end_pgcrypto_search_path_repair.sql` under den dubbla katalogen `supabase/migrations/supabase/migrations/`. Den sökvägen ingick inte i den ordinarie migreringen. |
| 8 augusti 10.19.46 | `git show --summary -M 951ab62b` visar en flytt till rätt katalog med 100 procent identiskt innehåll. Ändringsbeskrivningen namnger felet och anger att produktionen då **redan hade rättats utanför den ordinarie migreringen**. Den anger sökvägen `public, extensions, pg_temp` för både `post_currency_revaluation` och `register_year_end_fx_rate_snapshots`. |
| 9 augusti 19.10.32 och 13 augusti 07.47.22 | Beskrivningarna i `0b678f56` och `f4377721` redovisar 66 tidigare oregistrerade migreringar och att de registrerades i en gemensam transaktion efter jämförelse av databasobjekt. De enskilda filerna räknas inte upp där. |

**Precisering av [ursprungsbedömningen](arskontroll.md#L30).** [Frågan](../../../tests/audit/ars-drift.sql#L50) jämför med liggarens `applied_at`. [Resultatet](underlag/ars-drift.json) visar ett digest-fel före registreringen, noll sådana fel efter den och noll slutförda stängningar efter den. Den lyckade stängningen kan ha skett efter den separata rättningen. Det går inte att tidsbestämma den rättningen eller säkert hänföra just filen till de 66 posterna med detta underlag.

**Kvarstår för SIE-stoppet.** `83c79f6f` innehöll den 30 juli kl. 16.39.40 funktionen för förberedda justeringar. [Testprotokollet](../2026-07-30-canonical-year-end-test-results.md#L20) anger uttryckligen att migreringen i drift inte kördes i det provet. [Omgång 98](slutprov-omgang-98.md) visade att en skattejustering kunde utlösa spärren och därefter rullas tillbaka. För att avgöra om den faktiskt gjorde det behövs funktionsversionen och kontrollutfallet vid det avbrutna försöket. Å2 kvarstår för den historiska händelsekedjan.

## R3 · Versionsbytet i huvudlinjen föregick radens tidsstämpel med 14 minuter och 2 sekunder

`git show -s --format='%h %P %cI %s' 2b86362b 69e6f0e7` visar att ändring #24 sammanfördes den 28 september kl. **13.21.39**. Den föregående versionen längs första föräldralänken var `5e174093`. Nästa sammanslagning #25 kom den 1 oktober. [Den sparade avläsningen](slutprov-omgang-80.md#r3--migrationsliggaren) anger att raden för `horizontal/swedish-e-invoicing/swedish-cius-and-specifics` senast ändrades den 28 september kl. **13.35.41**. Intervallet är en startpunkt för loggsökning. Tidsstämpeln kan även avse en annan kolumn än texten.

### Omprov av exakt filinnehåll

För varje Git-version lästes `.claude/skills/swedish-e-invoicing/references/swedish-cius-and-specifics.md` med `git show`. Efter normalisering från CRLF till LF jämfördes SHA-256 med `scripts/.skill-body-manifest.json` och hela texten söktes i respektive SQL-fil. Båda jämförelserna stämde i alla fyra versionerna. Uppskattningen är `Math.ceil(body.length / 4)`.

| Git | SQL-filens nummer | Textlängd | Manifestversion | Uppskattade token |
|---|---|---:|---:|---:|
| `5e174093` | 20260925131001 | 12 586 | 3 | 3 147 |
| `be9705aa`, `2b86362b`, `1b1bee5b` | 20260925142001 | 12 596 | 4 | 3 149 |

Hela den senare SQL-filen hade samma SHA-256 i de tre versionerna, `4e6261f7309f5c8da60f6535acad6fb00269a6035ece9da2b36b2961ac47892c`.

### Två möjliga skrivvägar prövade mot koden i #24

- **Ordinarie migrering.** I `2b86362b` gav transaktionskontrollen i `scripts/supabase-migrate.cjs` rad 106–107 falskt för båda filerna. Rad 176–198 omsluter då SQL och liggarpost med en gemensam transaktion. Den senare filens `ON CONFLICT` skriver text, version, uppskattning och ändringstid. En lyckad körning skulle ge version 4, 3 149 och liggarposten.
- **Direkt inläsning med skriptet.** I samma version sätter `scripts/lib/atom-discovery.ts` rad 276–292 version 1 på underreferenser och räknar uppskattningen från den aktuella texten. `scripts/seed-agent-atom-registry.ts` rad 60, 64 och 80 skriver båda värdena. Det skulle ge version 1 och 3 149.

**Slutsats.** Den observerade kombinationen av ny text, version 3, 3 147 och saknad liggarpost förklaras inte av någon av dessa två oförändrade körvägar ensam. Senare ändringar kan ha påverkat utfallet. Den tidigare kontrollen av 108 identiska texter står sig. R3 kvarstår för metadata och liggarhistorik. Sök i befintliga driftloggar kring #24 efter körd revision, SQL-filens kontrollsumma och vilka kolumner som faktiskt uppdaterades. Underlaget räcker inte för att efterregistrera migreringen.
