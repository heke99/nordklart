# Omgång 103 · Kundbyten, dubbelbetalningar och K3

30 december 2026. Byrå och kundlista i `e488a67f`, K3 i `27ee7c55`, databasprov för samtidiga ändringar i `11226836` och köp i `75f06610`. Alla prov kördes lokalt med syntetiska uppgifter. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## KÖP-6 och Å1 · Två betalningar för samma år

En extra debitering för ett redan köpt år kan sakna egen köprätt. I den äldre versionen registrerades den sammanlagda återbetalningen men enskilda återbetalningsbesked för den extra debiteringen kunde lämna återbetalt belopp på noll. Om det ordinarie köpet återbetalats gick det dessutom att reservera ett tredje köp medan den extra debiteringen hade ett saldo kvar.

Fyra nya PostgreSQL-prov och ett prov av kassans besked var röda före rättningen. Migration 577 och kassans nya kundbesked provades med 64 godkända PostgreSQL-prov i fyra filer och 121 godkända enhetsprov för kassa och webhook. Se `tests/pg/duplicate-checkout-refunds.pg.test.ts` och `app/api/billing/checkout/__tests__/route.test.ts`.

- Två kassor för samma räkenskapsår slutfördes i båda ordningarna. Den extra betalningens återbetalningar följer nu kassan utan att ändra det ordinarie köpets belopp eller behörighet. Upprepade besked ger ingen dubbel kreditering. Samma återbetalnings-ID kan inte registreras för båda debiteringarna.
- Ett sammanlagt besked om 3 118,75 kr anlände före delbeskeden. Efter att en del om 2 118,75 kr återkallats ska 1 000 kr vara återbetalt och nettot 2 118,75 kr. En äldre sammanställning som anländer på nytt ska inte återställa det högre beloppet. Ersättningsköpet behöll sin behörighet.
- När den ordinarie betalningen har återbetalats och en extra betalning fortfarande har saldo spärras ny reservation. Kassan ger HTTP 409 och besked om avstämning. Efter full återbetalning av den extra debiteringen accepterades en ny reservation.

Dubbelbetalningen kräver fortsatt manuell avstämning. Systemet gör ingen automatisk återbetalning och flyttar ingen köprätt. Verkliga händelser och tidigare saldon, sju avtalade prisversioner och kundspecifik moms återstår att kontrollera. Databasproven anropar funktionerna direkt och styrker inte hela leveranskedjan från Stripe.

## Å4 · K3 och historiska nyckeltal

Fem av sex inledande prov var röda. Felaktigt resultat, fel soliditet och historik utan tillhörande rapport kunde godtas. Jämförelseår utan periodlänk och en obalans på 600 000 mot 599 999 kr passerade också. Efter rättning passerade 117 riktade prov i sex filer.

- Flerårsöversikten stäms av mot källrapporten även i K3. Verifierade K2-nyckeltal får användas i översikten. K2-källan ger ingen verifiering av K3:s jämförelsekolumner på kontonivå.
- Slutkontrollen fångar ofullständiga jämförelser även när periodkopplingen saknas men historiken visar tidigare år. Den kontrollerar år, balansrader och summor. Ett verkligt första år kräver inget tidigare år.
- K3 är ett utkast. Lagringen av verifierade rapporter stöder K2. Verifierade K3-belopp, övergångsupplysningar och slutleverans kräver fortsatt arbete. Testerna använde simulerade databassvar. Digital K3-inlämning är fortsatt spärrad.

## F17 och F70 · Kundlistan under ändring

Två nya prov i `lib/agency/__tests__/client-list.test.ts` var röda. När en kund ersattes av en annan mellan läsningen av översikt och historik kunde den nya kunden saknas utan besked trots oförändrat antal kunder.

Sidan jämför nu par av byrå-ID och bolags-ID och läser om den berörda gruppen högst en gång. Vid bestående skillnad visas en varning och bara bekräftade kundkopplingar kan öppnas. Ny inbjudan från sidan väntar tills listorna stämmer. Olika sorteringsordning utlöser inget extra anrop. Alla tre fallen passerade. Detta ger en kontroll mellan två läsningar. En senare ändring kan fortfarande inträffa efter sista läsningen.

### Arbetsyta och rendering

Layout, startsida och byrålista delar val av arbetsyta och företagsuppslag inom samma serverrendering. Ett läsfel för det aktiva bolagsvalet stoppar sidbygget. Nästa sidbegäran gör en ny kontroll. Tre prov med Reacts serverrenderare och simulerad transport i `tests/audit/dashboard-render.mjs` bekräftade separata klienter, ny läsning i nästa rendering och sex sidor totalt för tre konsumenter av 2 001 bolag med 350 per sida.

Tabellens återkommande stilar ligger i en separat stilmall. Varje öppningsknapp skickar felbesked direkt utan att prenumerera på alla aviseringar. Enhetstestets 100 kunder gav tidigare 259 736 byte HTML. Nu ryms tabellen under 110 000 byte med alla 800 celler, 100 namngivna knappar och 300 statusfält kvar. Den mätningen gäller enbart tabellen.

## Å3 · Regelversion vid direkt K3-val

På årsredovisningssidan saknades frågan om bolagets historik när användaren valde K3 direkt. Det gick då inte alltid att bestämma regelversion för ett förlängt första räkenskapsår. I `1b30f1ed` visas frågan även för K3. Sparat första eller andra år som motsägs av tillgängliga jämförelseår i översikten rensas i formuläret för ny bedömning.

| Period | Omständighet | Förväntat och observerat |
|---|---|---|
| 30 juni 2025 – 31 december 2026 | Förlängt första år | Stopp, över 18 månader |
| 1 juli 2025 – 31 december 2026 | Första året | Ny regelversion |
| 1 juli 2025 – 31 december 2026 | Omläggning | Tidigare regelversion |
| 1 juli 2025 – 30 november 2026 | Första året | Tidigare regelversion |

Se bokföringslagen 3 kap. 3 § och [tidigare prövning av övergången](slutprov-omgang-95.md). Riktad kontroll av bedömning, kassa och årsbehörighet gav 151 godkända prov i tre filer med simulerade svar. Vid 390 och 1 280 pixlar i Chromium kontrollerades val av historik och att sparbegäran för K3 bara innehöll datum och historik i bedömningsdelen. Se `tests/audit/annual-navigation.mjs`. Bolagets faktiska historik, storlek och revisionsplikt måste fortfarande styrkas för respektive räkenskapsår.

## Kontroll i webbläsaren

I den lokalt byggda appen kontrollerades kundlistan i Chromium med 320, 390, 1 024, 1 280 och 1 440 pixlars bredd. Samtliga hade 100 öppningsknappar och ingen horisontell överströmning av dokumentet. Första radens och cellernas mått, knappens, statusfältets och mobilrubrikens mått och beräknade färger var oförändrade vid varje bredd. Vid fyra avbrutna databasuppslag fick både kundtabellen och företagsväljaren rätt innehåll efter ett nytt läsförsök. Vid 390 och 1 440 pixlar bytte två konsulter till varsin kund och tillbaka med en navigering per klick. Alla fyra valen bekräftades mot SQL. Sex lokala prislänkar ledde rätt.

## F17 och F70 · Två anslutningar till samma databas

I `tests/pg/agency-list-change.pg.test.ts` läste en konsult översikten när första kunden var aktiv. En separat anslutning pausade den kopplingen och aktiverade den andra i en gemensam SQL-sats. Ändringen blev synlig innan konsulten hämtade historiken. Den första läsningen hade rätt antal men fel kund. Den andra läsningen gav en komplett lista med enbart den nya kunden. Provet ingick i den godkända PostgreSQL-sviten.

## Jämförelse av hela sidans svar

Samma lokala konsult, 100 kundbolag och 100 121 verifikationer i aktivt bolag. En uppvärmning följd av tio läsningar per sida. Äldre appbygge från `d5cd99ac` och nytt från `27ee7c55` använde samma lokala listfunktion från migration 576. Svarsdata gäller sista läsningen. Gzip är uppmätt med lokal komprimering av HTML-svaret och inkluderar inte externa stilmallar eller skript.

| Mått | Kundlista före | Kundlista efter | Startsida före | Startsida efter |
|---|---:|---:|---:|---:|
| Byte | 391 587 | 230 008 | 96 083 | 96 083 |
| Byte med gzip | 21 064 | 19 984 | 15 688 | 15 688 |
| Anrop via testförmedlaren | 24 | 23 | 46 | 45 |
| Median i ms | 543 | 258 | 619 | 549,5 |
| Längsta tid i ms | 887 | 2 621 | 819 | 1 268 |

På båda sidorna minskade antalet läsningar av user_preferences från tre till två. Två uppslag av enskilt bolag sågs fortfarande i hela flödet, där även anrop före sidrenderingen ingår. De tio mätningarna är för få för säkra slutsatser om svarstid och kördes vid skilda tidpunkter.

### Samtidiga användare

[Alla utfall per vy och profil](underlag/byralast-103.tsv). Fyra lokala CPU-kärnor delades mellan lastgenerator, server och databas. Egna sessioner och samma innehållskontroller som i [omgång 102](slutprov-omgang-102.md). Övriga testsviter hade avslutats före mätning.

| Omgång | Komplett tabell och väljare | Kundlista P95 | Blandade anrop godkända | Högsta P95 bland de fem vyerna |
|---|---:|---:|---:|---:|
| 1 | 248/250 | 42,916 s | 250/250 | 19,351 s |
| 2 | 250/250 | 41,717 s | 250/250 | 14,649 s |
| 3 | 250/250 | 42,855 s | 250/250 | 13,993 s |
| Extra omprov med utökad felrapportering | 250/250 | 42,549 s | 250/250 | 15,181 s |

I de tre ordinarie körningarna gav 748 av 750 en komplett kundvy. Två svar med HTTP 200 saknade komplett tabell. I samma körning loggades två tidsavbrott. De kan inte med säkerhet knytas till just de två svaren. Tiderna för kundlistan var lägre än i omgång 102, där 750 av 750 svar var fullständiga. Tidsmålet är fortfarande 2 sekunder.

Ett separat omprov av avbrott i inloggningstjänsten gav HTTP 503 vid det första uppslaget och HTTP 200 med felbesked vid det andra. Nästa normala läsning gav i båda fallen fullständiga kunduppgifter. Kontrollverktyget i `9d166c7c` skiljer nu inloggningsfel, obekräftade kopplingar, saknad sida, ofullständig tabell och ofullständig väljare. Verktyget sparar bara felkategorin. Extraprovet ändrar inte de två tidigare utfallen.

Vid 248 samtidiga listanrop som alla passerade tog bytena till respektive kund 35,373 s vid 1 440 pixlar och 36,011 s vid 390 pixlar. Återgång till Testbolag A tog 2,005 respektive 2,209 s. Namn och sparat bolag stämde i alla fyra fallen. De båda utgående bytena överskred målet 3 s och var långsammare än i omgång 102. Mät särskilt väntan på serveråtgärden och navigationen till startsidan var för sig på separata maskiner.

### R5 · Temporära skrivningar

Samtliga nio profiler gav noll nya temporära byte. De två uppslagen skrev inga temporära block under de tre ordinarie omgångarna och provet med kundbyte. PostgreSQL redovisade 963 listuppslag med 16 006,506 ms sammanlagd exekveringstid och 2 877 enskilda bolagsuppslag med 23 539,695 ms. Inloggning och uppvärmning ingår i intervallet. Statistikens historiska 2,12 TB kräver fortfarande uppdelning efter tid och verksamhet.

## Samlad verifiering

Slutbygget 9d166c7c skapade 363 av 363 sidor. 8 323 av 8 323 enhetsprov i 665 filer passerade. 1 066 av 1 066 PostgreSQL-prov i 166 filer passerade med 577 migreringar vid 75f06610. Inga efterföljande SQL-ändringar. Typkontroll och projektkontroller passerade på 1b30f1ed. Lint och kategoriprovet för det efterföljande mätverktyget passerade också. Sex prislänkar, fem skärmbredder och två simulerade sessionsavbrott kontrollerades igen i slutbygget. Lastproven på 27ee7c55 gav 748 av 750 kompletta kundvyer och 750 av 750 blandade svar. Extraprovet gav 250 av 250 i vardera gruppen. Kundbyten under samtidig last tog 35 och 36 sekunder. Se slutprov-omgang-103.md.
