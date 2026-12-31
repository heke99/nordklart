# Mindre upprepat arbete vid rapporter och byråbesök

31 december 2026 · PR 31 · F09, F17 och F70

## F17 – summering av verifikationsrader

I provet med 100 000 verifikationer föregående år kontrollerade PostgreSQL 17.12 sammanlagt 300 000 rader. Den första planen läste listan över användarens bolag en gång men gick sedan igenom den om och om igen. En hash join mot moderverifikationen kördes 300 000 gånger.

[Migrering 587](../../../supabase/migrations/20261231040000_reuse_journal_line_membership.sql) gör det befintliga medlemsvillkoret uttryckligt med IS TRUE. Både falskt och okänt utesluts som förut. Den uppmätta planen använder nu ett uppslag mot en gemensam mängd bolag under frågan. Uppslaget mot moderverifikationen finns kvar för varje rad. Ingen behörighet sparas mellan anrop. Om det installerade läsvillkoret skiljer sig från projektets tidigare definition stoppar migreringen för granskning. Skrivvillkoren ändras inte.

[Det lokala SQL-provet](../../../tests/audit/journal-line-aggregate.sql) kördes som inloggad testägare på data127 och jämförde i båda riktningar med EXCEPT ALL. Samma 300 381 rader med samma rad-ID, verifikation, konto, debet och kredit. Den förenklade summeringen av 2025 års rader tog 10 668 ms före och 2 052 ms efter i samma transaktion. Provet rullades tillbaka. Därefter kördes migreringen i den lokala kopian för HTTP-proven.

[Medlemskapsprovet](../../../tests/pg/journal-line-membership.pg.test.ts) följde en användare med ett bolag, ett ytterligare uppdrag som läsare och därefter borttaget uppdrag. Användaren såg två, fyra och sedan två rader med rätt belopp. Det separata PostgreSQL-provet kördes mot en databas med samtliga 587 migrationsfiler. Lastmiljön data127 saknar projektets migreringsregister.

### Nedladdning utan samtidig byrålast

Appbygge f780f582, samma testägare, period och lokala databas före och efter. Varje SIE-fil jämfördes radvis mot databasen och byte för byte mot den första filen. Alla sex bestod av 17 903 byte med 122 verifikationer och 365 rader.

| Variant | Första provet | Andra | Tredje | Median |
|---|---:|---:|---:|---:|
| Före | 8 039 ms | 7 953 ms | 11 145 ms | 8 039 ms |
| Efter | 5 636 ms | 3 837 ms | 3 393 ms | 3 837 ms |

## F70 – byråmedlemskap under sidladdning

Byråöversikten läste samma medlemskap på två ställen och teamsidan på tre. Nu delar sidlayouten och dessa vyer en läsning per klient, användare och serverrendering. Personalfrågan, kontroll av bolagsbehörighet och efterföljande sidladdningar gör fortfarande egna kontroller. Ett läsfel ska visas som otillgänglig tjänst. Ett bekräftat tomt medlemskap leder till arbetsytan.

Sex nya [tester](../../../lib/agency/__tests__/directory-layout.test.ts) föll före rättning. Ett separat [prov med Reacts serverrenderare](../../../tests/audit/agency-memberships.mjs) verifierade att nästa laddning läser på nytt även efter avbrott. Denna kodändring ingår inte i mätserierna med f780f582. De använder samma appbygge som i [omgång 135](slutprov-omgang-135.md) för att isolera databasändringen.

## Tre serier med 50 inloggade användare

Samma [prov och fördelning av användare som i omgång 135](slutprov-omgang-135.md). Riktning 1 är byte till kund, 2 är återgång och 0 är hälsoprov före bytena. Värdena gäller millisekunder. För hälsa används P95, i övrigt median.

| Mätning | Antal per omgång | Före | Efter |
|---|---:|---:|---:|
| [SIE-export](underlag/byrasie-136.tsv) | 6 | 12 116 | 6 441 |
| Beräkning av ingående saldon i PostgreSQL | 6 | 6 469,5 | 1 509 |
| Beräkning av jämförelseresultat i PostgreSQL | 6 | 6 911,5 | 1 770,5 |
| [Bolagsbyte till synlig arbetsyta](underlag/byten-136.tsv) | 12 | 4 781,5 | 4 660 |
| [Separat sparande av bolagsval](underlag/byraval-136.tsv) | 30 | 2 365 | 3 204,5 |
| [Hälsa före byte, P95](underlag/byrahalsa-136.tsv) | 30 | 587 | 697 |
| Hälsa under byråarbete, P95 | 60 | 269 | 485 |

**F17.** Exportens median sjönk med 47 procent. Samtliga sex filer stämde mot 122 verifikationer och 365 rader. Frågorna om ingående saldon och jämförelseresultat körs parallellt. Deras tider kan inte adderas. [Samtliga 252 registerläsningar](underlag/byralistor-136.tsv) stämde med databasen. Kundlistans P95 per serie låg mellan 3 082 och 5 463 ms. Återstår att mäta på aktuell kopia med separat lastgenerator, större antal bolag och samtidiga bokföringsändringar.

**F70.** Alla tolv bolagsbyten visade rätt företag och de 30 separata sparningarna stämde. Ingen av de tolv navigeringarna klarade tre sekunder. Medianen var 2 146 ms fram till navigering och 1 453,5 ms från navigering till svarshuvuden. Separata sparningar tog längre tid än i omgång 135. Alla 250 konsulter och ägaren hade tillbaka sina ursprungliga val.

**F09.** Alla 90 svar var korrekta. P95 för hälsosvaret var över målet 500 ms före bytet och strax under vid blandad last. Under blandad last var P95 före Node 481 ms och i Node 43,77 ms. Percentilerna beskriver olika mätpunkter. För ett av de 90 proven skilde sig rekonstruerad starttid från klientens klocka med 10,26 ms. Alla 90 hade en unik träff inom 15 ms. Total tid kommer direkt från klienten.

App och lastgenerator delade dator. Förbättringen av summeringarna är tydlig i de lokala serierna. De få proven och varierande väntetiderna räcker inte för att förutsäga svarstider i drift eller förklara de långsammare sparningarna.

## Samlad verifiering

462 riktade enhetstester och 115 PostgreSQL-tester i 22 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Separat prov med Reacts serverrenderare godkänt. Inga skarpa betalningar, inlämningar eller produktionsändringar.
