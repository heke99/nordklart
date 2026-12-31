# Omgång 164 – var uppstår väntan på kundlistan?

31 december 2026 · F17 och F70 · c373aea6

## Profil, team och plattformsmeny

[Layouten](../../../app/(dashboard)/layout.tsx) läser användarens profil, team och plattformsroll parallellt med aktivt företag. [Migrering 604](../../../supabase/migrations/20261231150500_dashboard_user_context.sql) använder den inloggades identitet och befintliga radregler. Om en användare har flera team väljs det tidigaste medlemskapet och vid lika tid det lägsta team-id:t. Tidigare saknades uttrycklig ordning. Endast teamets fem avsedda fält skickas vidare. Destinationerna gör fortfarande egna åtkomstkontroller.

Vid anropsfel används de separata läsningarna. Vid fel användare, fel team eller felaktigt format i ett lyckat svar stoppas menyn. [Databastest](../../../tests/pg/dashboard-user-context.pg.test.ts) täcker saknad profil, borttaget medlemskap, återkallad roll och flera team. [Layouttest](../../../lib/agency/__tests__/directory-layout.test.ts) täcker bland annat reservvägen och felaktiga svar.

## Jämförelse

Två tillfälliga testmaskiner i Frankfurt med vardera fyra virtuella processorer och 8 GB minne. Samma metod som i [omgång 163](slutprov-omgang-163.md). 250 inloggade konsulter utan eget team, 100 kundkopplingar, 100 120 verifikationer. I ett separat testbygge valde en lokal markering mellan reservvägen utan misslyckat nätanrop (A) och nya funktionen (B). Ordningen var ABBAABBA med 250 kundlistor följt av fem listor med 50 läsare vardera per fas. Inga samtidiga skrivningar. Alla 4 000 läsningar gav förväntat innehåll.

Median av fyra fasvärden per variant i ms. SQL-tiden summerar endast profil-, team- och rollfrågorna under hela steget. Värden för ett blandat steg upprepas på fem rader och räknas en gång.

| Kundlistor | Läsning | Profilanrop | SQL totalt | HTTP p50 | HTTP p95 | Extern styrning p95 |
|---|---|---:|---:|---:|---:|---:|
| 250 | A | 750 | 26,5 | 3 614,5 | 6 539 | 6 712 |
| 250 | B | 250 | 85,5 | 3 568 | 6 659,5 | 6 953 |
| 50 av 250 | A | 150 | 5,5 | 1 307 | 2 162,5 | 2 327 |
| 50 av 250 | B | 50 | 14,5 | 1 290,5 | 2 125 | 2 351 |

Antalet REST-anrop per kundlista sjönk från 18 till 16. Den samlade SQL-frågan tog längre tid än de tre separata tillsammans. Den lilla skillnaden i HTTP-tid gick åt olika håll i de två profilerna. Tvåsekundersmålet kvarstår.

## Uppdelning av väntan

[Mätverktyget](../../../tests/audit/local-http-timing.cjs) följde tidigare bara port 58488. Standardmiljön använder 58431. Regressionstestet gav noll anrop före rättning och förväntade fyra respektive två efteråt. I testbygget användes port 58431. Äldre HTTP-tider och SQL-räknare påverkas inte av portvalet. Den nya [klientmätningen](../../../tests/audit/extended/agency-dispatch.mjs) registrerar när Undici börjar skicka anropets huvuden. Den sparar inga huvudvärden.

I huvudprovet med B och 250 kundlistor var medianen av p95 fram till appens HTTP-hanterare 6 046 ms. I två extra faser med B kontrollerades ytterligare 1 000 läsningar med separat tidpunkt för utskick. Samtliga klarade innehållsproven. Här är p95 för varje steg i ms.

| Kundlistor | Till utskick | Utskick till HTTP-hanterare | Hanterare till sista REST-svar | Därefter till serversvar | Hela HTTP-läsningen |
|---|---:|---:|---:|---:|---:|
| 250 | 6 | 6 020 | 749 | 543 | 6 638 |
| 50 av 250 | 2 | 2 397 | 283 | 191 | 2 618 |
| 250 | 1 | 5 717 | 510 | 367 | 6 323 |
| 50 av 250 | 1 | 1 803 | 384 | 260 | 2 039 |

Percentilerna kan avse olika anrop och ska inte summeras. Hela läsningen använder en annan klocka än delstegen och kan avvika någon millisekund. Tiden efter utskick inkluderar socket, anslutningskö och väntan på Node. Arbete med tidigare anrop kan försena mottagandet av nästa. Tiden till sista REST-svar omfattar även annan appkod. Mätningen pekar därför inte ut en enskild orsak.

Nästa prov behöver mäta när anslutningen tas emot och hur länge serverprocessens händelseloop är upptagen. Jämför samma last med flera processer och tillräcklig processorkapacitet. Extern styrning startade uppdrag men överförde inte hela sidor till en separat webbläsare. Upprepa även med skrivningar, bolagsbyten och export innan F17 och F70 stängs. Båda tillfälliga maskinerna stoppades.

Kontrollera mätserierna med `python3 tests/audit/agency-role.py`. Se [app](underlag/profil-app-164.tsv), [styrning](underlag/profil-styrning-164.tsv), [tidssteg](underlag/profil-steg-164.tsv) samt extra provets [app](underlag/profil-extra-app-164.tsv), [styrning](underlag/profil-extra-styrning-164.tsv) och [utskick](underlag/profil-extra-steg-164.tsv).

Å1 kvarstår. Testkontot saknar fortfarande skatteregistrering, webhookmottagare och händelsedestination. Se [externa förutsättningar](slutprov-omgang-163.md). Inga skarpa betalningar, inlämningar eller produktionsändringar gjordes.

## Samlad verifiering

18 PostgreSQL-test i fyra filer, 78 riktade enhetstest, 18 test av mätverktyg och sju navigationsprov i Chromium godkända. Typkontroll, ESLint för berörd TypeScript, skyddskontroller, funktionsregler och testbygge godkända.
