# F100 och L1 – hela kronor i AGI

## Regel och rättning

[Skatteförfarandeförordningen (2011:1261), 22 kap. 1 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/skatteforfarandeforordning-20111261_sfs-2011-1261/) anger hela kronor med bortfall av öretal. Enligt [Skatteverket, avsnittet Avrunda](https://www.skatteverket.se/foretag/arbetsgivare/lamnaarbetsgivardeklaration.4.41f1c61d16193087d7fcaeb.html) beräknas arbetsgivaravgiften för varje procentsats för sig. Ören tas bort efter varje sådan beräkning. Därefter summeras grupperna i ruta 487.

- `lib/salary/agi/payment.ts` beräknar från individernas hela underlag och håller kvar tiotusendels kronor per avgiftssats. En explicit avgiftsjustering bevaras som belopp. Körningens beräkning, summering, nya bokningar, AGI och betalningskontroll använder samma funktion. Enskilda kostnadsuppgifter kan fortfarande visas i ören.
- Avdragen skatt i ruta 001 ingår i ruta 497. Nya skatteavdrag görs i hela kronor innan nettolönen beräknas. Äldre obokade rader med öresavdrag kräver avstämning före bokföring. Vid exakt 33,50 procent ska tabell 33 väljas enligt 13 kap. 5 § i samma förordning.
- [Rutorna i AGI](https://www.skatteverket.se/foretag/arbetsgivare/lamnaarbetsgivardeklaration/safyllerduiarbetsgivardeklarationen.4.2cf1b5cd163796a5c8b66a8.html) innebär att kostförmån och övriga förmåner summeras före öresbortfall i 012 eller 132. Den tidigare separata kostrutan 015 eller 139 har tagits bort. Drivmedel vid bilförmån kräver 018 eller 134 och eventuell egen betalning i 098. För avgiftsunderlag används (018 − 098) / 1,2 med bortfall av ören. Löneregistret saknar separata drivmedelsrader. Gränssnittet varnar för att använda bil eller övrig förmån som ersättning. Identifierade drivmedelsrader stoppas inför bokföring och AGI. Fri text i fel kategori kan inte upptäckas säkert.
- [Växa-stöd](https://www.skatteverket.se/foretag/arbetsgivare/arbetsgivaravgifterochskatteavdrag/vaxastod.4.4a54dc8b19aa6175a151ef6.html) söks som återbetalning från redovisningsperiod januari 2026. Då utelämnas 062 och 063. Kvarvarande äldre växa-kategori för sådan period kräver omräkning.

## Lokala kontrollfall

| Underlag | Förväntat utfall |
|---|---|
| 21 028 kr × 31,42 % | 6 606,9976 ger 6 606 kr. Tidigare mellanavrundning gav 6 607 kr. Två sådana underlag tillsammans ger 13 213 kr. |
| 21 028,99 kr i lön, 6 308 kr skatt | 14 720,99 kr netto, kredit 2710 på 6 308 kr, debet 7510 och kredit 2731 på 6 606 kr. Historisk LB-fil har 1 291 400 öre i betalrad och slutpost. En kronas fel ger 409 före filmarkering. |
| April, ungdom, två utbetalningar om 20 000 och 10 000 kr | 25 000 × 20,81 % ger 5 202 kr. 5 000 × 31,42 % ger 1 571 kr. Summa 6 773 kr. Semesteravsättning och tillhörande avgift på 2920 och 2940 behåller ören. |
| Kost 120,50 kr och annan förmån 50,50 kr | 171 kr i en gemensam ruta. Ingen separat kostpost. |

Det riktade lokala omprovet gav 322 godkända prov i 11 filer, inklusive AGI, beräkning, bokning, v1 och skattebetalningsfil. Kör bredare omprov med `npm test -- --maxWorkers=1 lib/salary/__tests__ app/api/skatteverket/tax-payments app/api/salary/runs app/api/v1/companies/[companyId]/salary-runs`. Det lokala databasprovet `tests/pg/salary-vacation-year.pg.test.ts` följer 2731 och semesterkontona separat.

Flera aktiva lönekörningar samma utbetalningsmånad blockerar fortfarande AGI och betalning. Separata bokningar kan tillsammans avvika en krona eller mer från en gemensam månadsberäkning. Stäm av dessa och tidigare bokningar innan betalning. Inga gamla verifikationer har ändrats. Varken bankens mottagning eller Skatteverkets godkännande har prövats.
