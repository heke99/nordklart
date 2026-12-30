# Omgång 125 · Två på varandra följande bokslut, K2 och SIE

31 december 2026. [PR 31](https://github.com/heke99/nordklart/pull/31) och [återstående kontroller](slutprov.md). Programversion `45c7ebc0`. Endast syntetiska data användes.

## Å4 · Tidigare års resultat låg kvar på 2099

Två på varandra följande bokslut kördes i lokal PostgreSQL med separata periodbundna engångsköp för ett aktiebolag. Det första året slutade 30 juni 2025 och det andra 30 juni 2026. Båda gick att stänga trots att det ingående resultatet aldrig hade förts om. Vid 500 kr i ny vinst blev saldot på 2099 fel i båda fallen.

| Föregående år | Före rättning på 2099 | Efter avstämning på 2098 | Efter avstämning på 2099 |
|---|---:|---:|---:|
| Vinst 1 000 kr | 1 500 kr | 1 000 kr | 500 kr |
| Förlust 1 000 kr | −500 kr | −1 000 kr | 500 kr |

[Migrering 581](../../../supabase/migrations/20261230233000_prior_result_before_closing.sql) lägger till kontrollen `prior_result_on_2099` i den gemensamma kontrollen före stängning. Den gäller öppna aktiebolagsperioder med en kopplad verifikation för ingående balans, ett nettobelopp på 2099 i den verifikationen och ett kvarstående belopp på kontot. Avstämningen omfattar bokförda original och motbokningar. Befintliga kontroller för SIE och historiska underlag ligger kvar.

[Databasproven](../../../lib/core/bookkeeping/__tests__/year-end-atomic-close.pg.test.ts) visade att stängningen stoppades och att ett kvarstående öre räckte för fortsatt stopp. Efter fullständig avstämning blev bokslutet korrekt. Även ett ingående resultat på ett öre provades. Stängningsprovet kontrollerar kontosaldot. Två delomföringar behöver fortfarande granskas separat i K2 om kopplade kapitalhändelser saknas.

**Avgränsning.** Ingen automatisk verifikation skapas. Kontrollen reparerar inte tidigare stängda år och täcker inte historik utan kopplad ingående balans. Det återstår att prova hur användaren utan utdelningsbeslut kan registrera och dokumentera en omföring samt att verifiera återöppning med efterföljande aktivitet. Migreringen är endast körd i lokal testdatabas.

## Å4 · Belopp före och efter avrundning

Föregående års förlust på 10 000,50 kr syntes som 10 001 kr vid omföringen, medan avrundningsutjämningen ändrade balanserat resultat till 10 000 kr. Det gav en falsk differens. [K2-mappning v3](../../../lib/bokslut/ixbrl/k2-mapper.ts) använder nu balanserat resultat sist vid utjämning. Kontot för årets resultat ändras inte vid utjämningen. V1 och v2 kan läsas.

När det tidigare exakta beloppet är tillgängligt jämförs det med ingående 2099 före avrundning. Exempelvis kräver 10 000,51 kr mot 10 000,50 kr granskning även om båda visas som 10 001 kr. En äldre jämförelse med bara hela kronor kan inte verifiera ören. När en oförklarad omfördelning summerar till noll förklarar varningen att fördelningen mellan kolumner behöver kontrolleras.

[Omproven](../../../lib/bokslut/arsredovisning/__tests__/equity-rollforward.test.ts) omfattar förlust, vinst, öresavvikelse, nollnetto och ofullständigt underlag. Vid motsatta tecken kan korrekt avrundade delbelopp avvika från den avrundade summan. Exempelvis blir 15 000 − 10 001 = 4 999 kr medan 4 999,50 kr avrundas till 5 000 kr. Detta kräver fortsatt granskning. Ingen generell tolerans har införts.

## F17 · Samtidig bokföring under SIE-export

En separat kopia av volymdatabasen med 100 000 verifikationer föregående år användes för [samtidighetsprovet](../../../tests/audit/extended/sie-concurrent.mjs). Flaggan `--post` kräver en disponibel kopia märkt med databasinställningen `nordklart.disposable_copy = 'sie_journal'`. Provet skapar Z1 via `commit_journal_entry` med 1,23 kr i debet på 1930 och kredit på 3001. Transaktionen startade före exporten och sparades under saldoberäkningen efter att en annan transaktion redan flyttat fram loggens tidsstämpel.

| Prov | Avbruten export | Nytt försök | Verifikationer | Rader |
|---|---|---|---:|---:|
| Bokföring i kopian | 409 efter 6 579 ms | 200 efter 6 298 ms | 122 | 365 |
| Sen kontoändring i ursprunglig testmiljö | 409 efter 7 670 ms | 200 efter 7 349 ms | 121 | 363 |

[Radkontrollen](../../../tests/audit/extended/sie-previous.mjs) jämförde alla verifikationsnummer, datum, konton, belopp, ingående och utgående saldon samt resultat. Testkopian stängdes av och ursprungsdatabasen kontrollerades utan Z1. Lastprov med separat lastgenerator återstår.

## Samlad verifiering

19 av 19 prov av bokslutsstängning och 474 av 474 rapportprov i 27 filer passerade. Migreringskontrollen i lokal PostgreSQL verifierade 581 filer. ESLint på berörda filer och projektkontroller passerade. Båda SIE-omproven gav fullständiga filer efter ett kontrollerat stopp.
