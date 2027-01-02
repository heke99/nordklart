# Verifieringsmatris

## 2027-01-02 — kassans betalningsbesked

På main 41d816f9 passerade 10 038 enhetstester och 1 273 databastester. För den kompletterade kassan passerade 493 lokala tester för betalning, webhook och integrationsstatus samt 102 PostgreSQL-tester för köp och återbetalning. Abonnemangssidans testdata saknade rätt format och webhook. Med tydliga testinställningar passerade 197 fall inklusive saknad webhook. I Chromium på 390 och 1 280 pixlar var köpknapparna avstängda utan webhook eller moms och skickade rätt underlag till ett simulerat API vid komplett konfiguration. Se GitHub Actions på det aktuella ändringsförslaget för helsviterna.

## 2027-01-02 — omprov av 54 bokslutsfynd

Se docs/audits/system/omprov-54.md. 98 lokala EF-körningar gav 67 återlästa SRU-paket och 31 väntade stopp. 29 SRU-paket och två stopp för AB. 92 K2/K3-fall gav 67 PDF, 33 iXBRL och 25 väntade stopp. 124 riktade PostgreSQL-prov och 6 prov av BAS/SRU passerade. Chromium med simulerade API-svar. Verklig SQL mot syntetiska bolag. Se GitHub Actions för helsviterna.

## 2027-01-01 — granskad NE och K3 som PDF

31 riktade PostgreSQL-prov i sex filer, 133 K3-prov i fem filer samt 15 NE-API-fall godkända. Riktig PDF-rendering, återläsning av SRU och Chromium med simulerade svar. Samtliga 613 migreringar och tre databasfunktioner jämförda med produktion. Inga skarpa deklarationer. Separata lokala prov via PostgREST av NE i mobilvyn och K3 i arkivet beskrivs i docs/audits/system/bokslut-digital-2027.md.

## 2027-01-01 — bokslut och digitala underlag

236 riktade tester för deklaration och import, 111 PostgreSQL-prov, 362 SIE- och periodprov samt tre nya Chromium-fall för deklarationsvyn godkända. K2/K3 provades med 15 scenarier och återöppning. Syntetiska data, inga myndighetsärenden eller Stripe-debiteringar. Se även CI för slutlig revision. Se docs/audits/system/bokslut-digital-2027.md.

## 2027-01-01 — efter PR 31

Riktade kontroller med Vitest gav 39 godkända avskrivningstest och 143 godkända webhooktest. Chromium provade köp och regelverksval i 20 scenarier med testdata. tests/audit/stripe-tax.py verifierade historiska testbelopp för 15 priser och 20 fakturaförhandsvisningar. Det visar inte att Stripe levererat en ny händelse.

## 2026-12-31 — omprov till och med b0974a12

Stripe Tax för 15 produkter och 20 fakturaförhandsvisningar verifierade med tests/audit/stripe-tax.py. Inga pengar har dragits.

## 2026-12-31 — omprov till och med 3cf51707

196 riktade PostgreSQL-prov godkända. Sju av dem kördes även separat. Migreringskontroll, typkontroll, ESLint, projektkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med 112240a8

189 riktade PostgreSQL-prov godkända. Migreringskontroll, typkontroll, ESLint, projektkontroller, funktionspolicy och avstämning av 15 testpriser godkända.

## 2026-12-31 — omprov till och med de2563d1

232 enhetsprov för byråflöden, 624 enhetsprov för betalningar, 60 databasprov för byrå och bolagsval, 15 för kassan och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med 8cf7a980

133 layoutprov, 57 PostgreSQL-prov, åtta webbläsarprov och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med b355579d

583 betalningsprov, 101 layoutprov, 55 + 121 PostgreSQL-prov, sju webbläsarprov och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med 866be068

557 riktade betalningstester, 72 tester av Supabase-klienten och mellanprogrammet, 53 + 68 PostgreSQL-tester, 23 tester av lastverktygen samt typkontroll, kodkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med 91f5a752

549 riktade betalningstester, 51 PostgreSQL-tester, 23 tester av lastverktygen samt typkontroll, kodkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med 912b6398

101 riktade kodtester, 24 databastester, sju webbläsarprov och 22 prov av mätverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.

## 2026-12-31 — omprov till och med f18b9280

21 tester av lastverktygen godkända. Sex omgångar med 250 konton på sex approcesser, 12 överlappande bokningar och 60 sparade bolagsval. Chromium-filerna stämde med varje konteringsrad och förväntade saldon.

## 2026-12-31 — omprov till och med cfa8d8ed

21 tester av lastverktyg, tidsstämplar och beräkningar godkända. Testbygget med 604 migreringar slutfördes. Alla sparade mätserier kontrollerades mot tidssteg och styrmaskin.

## 2026-12-31 — omprov till och med c373aea6

18 PostgreSQL-test i fyra filer, 78 riktade enhetstest, 18 test av mätverktyg och sju navigationsprov i Chromium godkända. Typkontroll, ESLint för berörd TypeScript, skyddskontroller, funktionsregler och testbygge godkända.

## 2026-12-31 — omprov till och med 5c9bb550

26 PostgreSQL-test, 62 riktade enhetstest och sju Chromium-prov godkända. Navigationstestet gav först HTTP 500 när testdubbeln saknade dashboard_workspace. Efter rättning fungerade byrå, företag, plattform, historik, tangentbord och nekat byte. Typkontroll, ESLint för berörda appfiler, skyddskontroller och funktionsregler godkända.

## 2026-12-31 — omprov till och med dccb8e44

30 PostgreSQL-test i sju filer och 13 test av belastningsverktygen godkända. Typkontroll, migreringskontroller, ESLint och verifiering av mätserier godkända.

## 2026-12-31 — omprov till och med 527007cf

13 prov av testverktygen, typkontroll och projektkontroller godkända. Next-bygge och 601 migreringar i test. Båda maskinernas resultat, 16 SQL-mätningar och 139 verifikationer avstämda. Testmaskinerna stoppade.

## 2026-12-31 — omprov till och med 77d7f64e

1 990 godkända svar varav 760 hälsosvar. Båda resultattabellerna återskapade med tests/audit/health-separated.py. Kontroll av saknade och dubbla sidor godkänd. Inga produktionsändringar, skarpa betalningar eller inlämningar.

## 2026-12-31 — omprov till och med 43be228f

VIES, mervärdesskattelagen, Skatteverkets vägledning och Stripes kodlista kontrollerade. 15 kontrollbelopp omräknade med heltalsören och decimaler. Sju huvudpriser jämförda mot tidigare underlag. Inga betalningar eller inlämningar.

## 2026-12-31 — omprov till och med 23a0befc

203 PostgreSQL-prov godkända i nio filer efter utökningen av sex fall. Typkontroll, ESLint och projektkontroller godkända. Inga produktionsändringar, skarpa betalningar eller inlämningar.

## 2026-12-31 — omprov till och med dca858c7

16 prov av testverktygen godkända. Lokalt Next-bygge, typkontroll, ESLint och projektkontroller godkända. Tre serier med 200 företagsbyten och tre med blandad last. Avbrottsprov, SIE-filer och SQL kontrollerade. Ingen ändring i produktion, skarp betalning eller inlämning.

## 2026-12-31 — omprov till och med 12bae3a2

1128 riktade prov i Europe/Stockholm och 1081 i ett överlappande urval i UTC godkända. Elva prov av lastmätningen, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 203 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med a3a063f2

1106 riktade prov i Europe/Stockholm och 1059 i ett överlappande urval i UTC godkända. Lokalt Next-bygge med testmarkör, fem prov av lastmätningen, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 9 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med b3d1c54b

1093 riktade prov i Europe/Stockholm och 1046 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 132 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 011abc4a

1075 riktade prov i Europe/Stockholm och 1028 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 8 PostgreSQL-prov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 5fe99fdb

1061 riktade prov i Europe/Stockholm och 946 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 126 PostgreSQL-prov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 086030c9

1061 riktade prov i Europe/Stockholm och 946 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 122 PostgreSQL-prov samt separat körning av fem fakturaprov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 6e905150

972 riktade prov i Europe/Stockholm och 857 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 172d97cc

936 riktade prov i Europe/Stockholm och 822 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Blandad last med skilda CPU-kärnor för klient och server. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med f72ef920

930 riktade prov i Europe/Stockholm och 816 i ett överlappande urval i UTC godkända. 118 PostgreSQL-prov och fyra tester av kundlistans svarskontroll godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Växlande mätning i isolerat bygge av byrålistan. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 890acdcd

908 riktade prov i Europe/Stockholm och 794 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 43 riktade PostgreSQL-prov, bygge och lastprov i lokal testmiljö godkända avseende funktion. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 2ba9cdd5

878 riktade prov i Europe/Stockholm och 764 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 42 riktade PostgreSQL-prov, bygge och lastprov i lokal testmiljö godkända avseende funktion. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 3b10348d

842 riktade prov i Europe/Stockholm och 728 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 83 PostgreSQL-prov för köp och återbetalningar samt 28 köpfall i Chromium godkända. Lokalt bygge och lastprov av försöksversionen. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 0dd7faf4

276 riktade prov i Europe/Stockholm och 158 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Bygge, tre PostgreSQL-prov, navigeringsprov i Chromium och lastprov i lokal testmiljö genomförda. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med a018daff

273 riktade prov i Europe/Stockholm och 156 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Bygge, navigeringsprov i Chromium och lastprov i lokal testmiljö genomförda. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 868950e9

1105 riktade prov i Europe/Stockholm och 238 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Sex fullständiga nedladdningar av behandlingshistorik. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med d2ee5d80

1911 riktade enhetstester och 57 PostgreSQL-tester godkända. Databasen i migreringsprovet hade 591 migreringar. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Sex byteidentiska SIE-filer i en separat lokal testmiljö. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 5346da57

1439 riktade enhetstester och 263 PostgreSQL-tester med 589 migreringar passerade. Efter migrering 590 passerade 25 riktade PostgreSQL-prov, varav 20 ingår även i det tidigare urvalet. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Inloggade Chromium-prov på 06f4a9b6. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 65140b67

1187 riktade enhetstester och 75 PostgreSQL-tester i två sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Inloggade Chromium-prov på f80025e7 och separat PostgREST-prov av inkorgen. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med f0b0481f

1253 riktade enhetstester och 243 PostgreSQL-tester i 43 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Lokalt Next-bygge och inloggade Chromium-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med ee177081

290 riktade enhetstester och 115 PostgreSQL-tester i 22 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Lokalt Next-bygge och inloggade Chromium-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med b96b33d3

462 riktade enhetstester och 115 PostgreSQL-tester i 22 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Separat prov med Reacts serverrenderare godkänt. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 9374f1c4

450 riktade enhetstester och 81 PostgreSQL-tester i fjorton sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Separat prov av kundlistans innehåll och lokalt Next-bygge godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med aacfdac3

1018 riktade enhetstester och 172 PostgreSQL-tester i tio sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Nio kombinationer av basabonnemang och tillägg prövades med lokalt signerade besked. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 752635dd

904 riktade enhetstester och 164 PostgreSQL-tester i tio sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Katalogproven gav 23 verifierade rader och tre återställda transaktioner. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-31 — omprov till och med 6fa9039a

901 riktade enhetstester och 163 PostgreSQL-tester i tio PG-sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister godkända. Två genomförda Stripe-testbetalningar och en full återbetalning stämde mot lokala saldon efter omvänd uppspelning. Direkt webhookleverans och webbläsarretur återstår under Å1.

## 2026-12-31 — omprov till och med ee545363

1 247 riktade tester i 46 filer passerade. Delsviterna ingår i totalsiffran. Typkontroll, ESLint på ändrade filer, projektkontroller och bygge av 365 sidor passerade. Chromium på ee545363 visade fel och återhämtning för banklistan, avgränsade kolumnval till rätt fil och hämtade SIE-filen på 66 809 ms med samma 14 588 971 jämförda byte. Bankimportens svar simulerades. SIE-exporten gick mot lokal PostgreSQL.

## 2026-12-31 — omprov till och med f76aef5c

579 tester i 49 filer passerade. Separat volymkörning med SIE_VOLUME_ROWS=100000 gav 25 godkända tester. Den inloggade exporten av 100 000 verifikationer och 300 000 rader gav en byteidentisk PC8-fil på 14 589 062 byte. Tolv av tolv företagsbyten efter ändringen tog högst tre sekunder. Typkontroll, ESLint på ändrade filer, projektkontroller och bygge av 365 sidor passerade. Lastproven gäller den lokala miljön.

## 2026-12-31 — omprov till och med b81599be

514 tester i 29 filer passerade. Chromium vid 390 och 1 280 px provade K2-val och jämförelse av resultatdisposition i isolerade formulär. Förhandsvisning, låst formulär, tangentbordsval, belopp och utebliven automatisk sparning kontrollerades. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. Kör `python3 tests/audit/forms.py formsars3 formsdisposition` för formulärproven.

## 2026-12-31 — omprov till och med c893be7e

490 tester av årsredovisning, formella rapporter och iXBRL i 28 filer, 18 tester av översikt och betalningsurval samt 115 PostgreSQL-tester i fem köpsviter passerade. Beloppen i anläggningsnoten har provats i PDF och iXBRL i hela kronor. ESLint för ändrade filer och projektkontroller passerade. Registret omfattar 585 migreringar.

## 2026-12-31 — omprov till och med 2b4e90ae

56 av 56 riktade PostgreSQL-prov i sex filer passerade. Testdatabasen verifierade 584 migreringsfiler. Båda inloggade Chromiumproven klarade avbryt, bekräftelse, kontroll av verifikationsrader och omläsning av huvudbokssaldot. Bygget genererade 365 av 365 sidor och rutter. ESLint och projektkontroller passerade.

## 2026-12-31 — omprov till och med 49424151

22 av 22 PostgreSQL-prov av bokslut och 94 av 94 riktade enhetsprov, däribland 32 nya API-prov, godkändes. Chromiumprovet med simulerade svar, typkontroll, ESLint på ändrade filer samt projektkontroller passerade. Testdatabasen verifierade 582 migreringsfiler.

## 2026-12-31 — omprov till och med 45c7ebc0

19 av 19 prov av bokslutsstängning och 474 av 474 rapportprov i 27 filer passerade. Migreringskontrollen i lokal PostgreSQL verifierade 581 filer. ESLint på berörda filer och projektkontroller passerade. Båda SIE-omproven gav fullständiga filer efter ett kontrollerat stopp.

## 2026-12-30 — omprov till och med ac5e1a4d

Bygget av 2a4432da skapade 365 av 365 sidor och rutter. 8 993 av 8 993 enhetsprov i 684 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. På den senare koden passerade 146 riktade årsredovisningsprov och 74 webhookprov. GitHub verifierade ac5e1a4d med 1 097 av 1 097 PostgreSQL-prov i 170 filer. Lastproven kördes lokalt på en delad maskin. Inga nya migreringar. Inga skarpa betalningar eller inlämningar.

## 2026-12-30 — omprov till och med 6a1dd735

Bygget av 6a1dd735 skapade 365 av 365 sidor och rutter. 8 945 av 8 945 enhetsprov i 681 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 1 091 av 1 091 separata PostgreSQL-prov godkända. Lastproven kördes lokalt på en delad maskin. Produktionsdatabasen har 580 verifierade migreringsposter. Inga skarpa betalningar eller inlämningar.

## 2026-12-30 — omprov till och med 2023782e

Bygget av 2023782e skapade 365 av 365 sidor och rutter. 8 923 av 8 923 enhetsprov i 680 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. Lastproven kördes lokalt på en delad maskin. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## 2026-12-30 — omprov till och med 6314f0af

Bygget av 6314f0af skapade 365 av 365 sidor och rutter. 8 894 av 8 894 enhetsprov i 679 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 99 PostgreSQL-prov i åtta filer godkändes med migration 580 inklusive kompletterande testfall. De åtta lokala tilläggsproven kördes i en transaktion som rullades tillbaka. Bygget varnade för saknade nycklar för bank- och AI-tillägg. Extern funktion hos dessa tjänster ingick inte i byggprovet. Supabase och Stripe lästes utan ändringar. Inga betalningar, inlämningar eller produktionsändringar.

## 2026-12-30 — omprov till och med 2c509884

Bygget av 2c509884 skapade 365 av 365 sidor och rutter. 8 837 av 8 837 enhetsprov i 679 filer godkändes. Typkontroll och projektkontroller passerade. ESLint gav inga fel och en befintlig varning om console.warn i version-service.ts. Samtliga 55 PostgreSQL-prov i tio filer godkändes. Chromium-proven av årsredovisningen passerade vid 390 och 1 280 pixlar med simulerade API-svar. Migration 578 provades i en lokal PostgreSQL-instans. Inga produktionsändringar, betalningar eller inlämningar.

## 2026-12-30 — omprov till och med d845b03a

Bygget av d845b03a skapade 365 av 365 sidor och rutter. 8 813 av 8 813 enhetsprov i 678 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 16 av 16 lokala Chromium-fall för årsval och köp passerade. Kontrollerna av PDF och iXBRL omfattar syntetiska underlag. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.

## 2026-12-30 — omprov till och med b7e4ad20

Bygget av b7e4ad20 skapade 365 av 365 sidor och rutter. 8 798 av 8 798 enhetsprov i 678 filer, typkontroll, ESLint på ändrade filer och projektkontroller passerade. 282 av 282 listprov, 12 av 12 kundbyten och sex av sex simulerade avbrott gav rätt resultat. Inget byte klarade tre sekunder. Fyra av fyra SIE-filer med 1 502 konton stämde. Bank- och AI-tjänster var inte konfigurerade lokalt. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.

## 2026-12-30 — omprov till och med b49e54f6

Bygget av b49e54f6 skapade 365 av 365 sidor och rutter. 8 780 av 8 780 enhetsprov i 678 filer, typkontroll, ESLint på ändrade filer och projektkontroller passerade. 23 SIE-filer kontrollerades före och efter ändringen. Medianen för fyra upprepade exporter per version sjönk från 14,19 till 6,95 sekunder. Efter ändringen klarades 282 av 282 listkontroller och 12 av 12 kundbyten, men inget byte klarade tre sekunder. Bank- och AI-tjänster var inte konfigurerade lokalt. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.

## 2026-12-30 — omprov till och med c827ade9

Lokalt verifierades migreringsverktyget mot en tom databas, en testliggare med lucka, 493 poster från basen och en komplett liggare med 577 poster. I luckprovet bevarades 108 av 108 rader. Registerprovet kördes med återställning. 36 av 36 riktade PostgreSQL-prov, typkontroll, ESLint på ändrade skript och projektkontroller passerade. Applikationskoden är oförändrad sedan ad3ecded där 8 777 enhetsprov och bygget med 365 sidor och rutter passerade. Ingen produktionsändring eller ny migrering.

## 2026-12-30 — omprov till och med ad3ecded

Bygget av ad3ecded skapade 365 av 365 sidor och rutter. 8 777 av 8 777 enhetstester i 678 filer samt typkontroll, ESLint på ändrade filer och projektkontroller passerade. 60 av 60 riktade PostgreSQL-prov och omprov av 13 med stärkt kvittenskontroll godkända. Alla åtta lokala Chromium-fall för regelval och de båda köpvägarna passerade. Inga nya migreringar eller ändringar i drift. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.

## 2026-12-30 — omprov till och med 162f7d7f

Bygget av 162f7d7f skapade 365 av 365 sidor och rutter. 8 751 av 8 751 enhetstester i 678 filer samt typkontroll, ESLint på ändrade filer och projektkontroller passerade. 70 riktade PostgreSQL-prov godkända. Sju testpriser stämde mot Supabase, sju lokala omspelningar och sju bindningar i återställd testtransaktion godkända. Alla sju kassor var obetalda. Ingen ändring i drift eller ny migrering. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.

## 2026-12-30 — omprov till och med b9a18f50

Bygget av b9a18f50 skapade 365 av 365 sidor och rutter. 8 701 av 8 701 enhetstester i 678 filer, typkontroll, ESLint och projektkontroller passerade. Sex lokala prov av val, avbrott och samtidighet samt fyra avbrottsfall i Chromium godkändes. Alla 2 976 läsningar hade rätt innehåll. Vid last lyckades 10 av 12 kundbyten med standardinställning och 12 av 12 med längre anslutningstid. Inget klarade tre sekunder. Två transportfel i standardserien. Alla 250 användare återställdes. Inga migreringar, produktionsändringar, skarpa betalningar eller inlämningar. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.

## 2026-12-30 — omprov till och med c4645934

Bygget av c4645934 skapade 365 av 365 sidor och rutter. 8 656 av 8 656 enhetstester i 676 filer, typkontroll, ESLint och projektkontroller passerade. Fyra avbrottsfall i Chromium godkändes. Alla 1 488 samtidiga läsningar över sex serier godkändes för innehåll. 11 av 12 kundbyten under last lyckades och inget klarade tre sekunder. Ett återbyte gav 503. Alla 250 syntetiska användare återställdes efter ett separat nytt försök. Ingen migrering ändrades. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte. Inga produktionsändringar, skarpa betalningar eller inlämningar.

## 2026-12-30 — omprov till och med e523c421

Bygget av e523c421 skapade 364 av 364 sidor och rutter. 8 633 av 8 633 enhetstester i 675 filer, typkontroll, ESLint och projektkontroller passerade. Där ingår 13 riktade prov av resultatdisposition. Lokalt registerprov i PostgreSQL med återställning passerade. Ingen migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. De tjänsterna verifierades inte. Inga skarpa betalningar, inlämningar eller driftändringar genomfördes.

## 2026-12-30 — omprov till och med f2484bfd

Bygget av f2484bfd skapade 364 av 364 sidor och rutter. Typkontroll, ESLint och projektkontroller passerade. Vid omprov godkändes 8 620 av 8 620 enhetstester i 674 filer. Nio miljöberoende prov rättades och passerade med och utan lokal Supabase-konfiguration. Chromium klarade 8 av 8 fall. Fem riktade PostgreSQL-prov passerade. Ingen migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. Externa tjänster verifierades inte i denna körning.

## 2026-12-30 — omprov till och med 710b1e94

Applikationskod och migreringar är oförändrade sedan e38d5894. I omgång 109 passerade 19 riktade dokumentprov och 141 regel- och rapportprov med delvis överlappande urval, två prov av statistikjämförelsen, typkontroll, ESLint och projektkontroller. 744 av 744 läsningar och tolv av tolv kundbyten lyckades. Medianen för de sex första bytena var 16,87 sekunder. Inget klarade tre sekunder. Föregående fullständiga enhetssvit gav 8 592 av 8 592 och bygget 364 av 364 i omgång 108.

## 2026-12-30 — omprov till och med e38d5894

Bygget av e38d5894 skapade 364 av 364 sidor och rutter. 8 592 av 8 592 enhetstester i 673 filer, typkontroll, ESLint och projektkontroller passerade. 19 av 19 riktade PostgreSQL-prov passerade. Ingen SQL-migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Chromium kontrollerade köpformulären och årsredovisningssidan, inklusive kvittensprovet i 6dc9c41f. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. Dessa integrationer prövades inte externt.

## 2026-12-30 — omprov till och med 8de36b6e

Slutbygget 8de36b6e skapade 364 av 364 sidor och rutter. 8 540 av 8 540 enhetstester i 670 filer, typkontroll, ESLint och projektkontroller passerade. Testmiljön uppdaterades i 83fce224. Samtliga 33 avbrottsprov gav förväntat resultat. Under last passerade 744 läsningar och tolv byten, men inget första byte klarade tre sekunder. Ingen SQL ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610.

## 2026-12-30 — omprov till och med 65b88689

Slutbygget 65b88689 skapade 364 av 364 sidor och rutter. Alla 8 498 enhetstester i 668 filer passerade. Typkontroll, ESLint och projektkontroller passerade. Ingen SQL ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken och fyra simulerade fel vid databasläsning omprovades. Alla 15 avbrottsprov gav förväntat svar. Under blandad last godkändes 739 av 744 läsningar och åtta av tio påbörjade byten. Fyra HTTP 500, en ofullständig kundlista och två misslyckade byten kvarstår. Ingen av de sex första växlingarna klarade tre sekunder.

## 2026-12-30 — omprov till och med 1c028969

Slutbygget 11b8a488 skapade 364 av 364 sidor och rutter. 8 434 av 8 434 enhetsprov i 668 filer passerade. Typkontroll, ESLint och projektkontroller passerade. Inga SQL-ändringar. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken och fyra avbrutna databasuppslag omprovades. Vid fyra kundbyten minskade antalet läsningar av kundöversikten från åtta till fyra. Under samtidig last gav 742 av 744 läsningar rätt innehåll på slutversionen. Två gav HTTP 503. Ett av elva påbörjade kundbyten nådde inte startsidan inom 90 sekunder. Se slutprov-omgang-105.md.

## 2026-12-30 — omprov till och med e66a1055

Slutbygget e66a1055 skapade 363 av 363 sidor. 8 385 av 8 385 enhetsprov i 667 filer passerade. Typkontroll och projektkontroller passerade. ESLint gav tre tidigare konsolvarningar och inga fel. Inga SQL-ändringar i denna omgång. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken, fyra avbrutna databasuppslag och fyra API-vyer med simulerat tjänsteavbrott provades lokalt. Sista serien gav 248 av 248 godkända läsningar men de första kundbytena tog 20,22 och 21,11 sekunder. Se slutprov-omgang-104.md.

## 2026-12-30 — omprov till och med 9d166c7c

Slutbygget 9d166c7c skapade 363 av 363 sidor. 8 323 av 8 323 enhetsprov i 665 filer passerade. 1 066 av 1 066 PostgreSQL-prov i 166 filer passerade med 577 migreringar vid 75f06610. Inga efterföljande SQL-ändringar. Typkontroll och projektkontroller passerade på 1b30f1ed. Lint och kategoriprovet för det efterföljande mätverktyget passerade också. Sex prislänkar, fem skärmbredder och två simulerade sessionsavbrott kontrollerades igen i slutbygget. Lastproven på 27ee7c55 gav 748 av 750 kompletta kundvyer och 750 av 750 blandade svar. Extraprovet gav 250 av 250 i vardera gruppen. Kundbyten under samtidig last tog 35 och 36 sekunder. Se slutprov-omgang-103.md.

## 2026-12-30 — omprov till och med 0fefca89

Bygget d5cd99ac skapade 363 av 363 sidor. 8 290 av 8 290 enhetsprov i 664 filer passerade på samma version. Efter datumkontrollen i d3c87e71 passerade 361 av 361 riktade prov i 27 filer, typkontroll och lint. Slutversionen 0fefca89 klarade projektkontrollerna och 1 061 av 1 061 PostgreSQL-prov i 164 filer med 576 migreringar i den lokala kopian. Sex prislänkar, fyra avbrutna databasuppslag och fyra kundbyten verifierades i det byggda gränssnittet. Med slutlig SQL var 750 av 750 kundvyer kompletta och 750 av 750 blandade anrop korrekta. Vid ytterligare 248 samtidiga anrop tog kundbyten 11 respektive 22 sekunder. Tidsmålen kvarstår. Se slutprov-omgang-102.md.

## 2026-12-30 — omprov till och med 559362cf

Bygget 559362cf skapade 363 av 363 sidor. 8 264 av 8 264 enhetsprov i 662 filer och 1 056 av 1 056 PostgreSQL-prov i 163 filer passerade med 572 migrationer i den lokala databasen. Typkontroll och projektkontroller passerade. Efter borttagning av en oanvänd testimport passerade lint och båda berörda proven igen. Sex lokala prislänkar, fyra avbrutna databasuppslag och fyra kundbyten vid 390 och 1 440 pixlar gav rätt innehåll. Kundvyn var komplett i 719 av 750 fall, blandade anrop i 750 av 750. Två kundbyten med 248 övriga anrop tog 32 och 34 sekunder. Tidsmålen missades. Se slutprov-omgang-101.md.

## 2026-12-30 — omprov till och med 3859e7a2

Slutbygget bb3c5cf4 skapade 363 av 363 sidor. 8 247 av 8 247 enhetsprov i 661 filer och 1 033 av 1 033 PostgreSQL-prov i 162 filer passerade. Databasproven kördes på c655983f med 571 migrationer i den uppgraderade lokala kopian. Inga senare SQL-ändringar. Typkontroll, lint och projektkontroller passerade. Sex lokala prislänkar och fyra kundbyten omprovades efter sista appändringen. I föregående bygge gav 600 kundbyten rätt bolag. Av tre lastomgångar på nivå 250 gav blandad trafik 750 av 750 korrekta svar och enbart kundlistor 728 av 750. Tidsmålen missades. Se slutprov-omgang-100.md för versioner, mätvärden och externa begränsningar.

## 2026-12-30 — omprov till och med 440ae04

Slutbygge 36e9fa0 med 363 av 363 sidor och 8 205 godkända enhetsprov i 660 filer. Syntetisk byggnyckel gav PGRST301 för prislistan. Typkontroll, projektkontroller och lint på berörda filer godkända. Nio riktade PostgreSQL-prov för underskrift. Båda lastserierna gav 826 av 826 korrekta svar. Vid 250 samtidiga kundlistor steg p95 från 58,8 till 62,9 sekunder. Blandad last fick lägre p95 för varje vy. Separat omprov av arbetslistan gav 100 118 saknade underlag på 249 ms mot tidigare 15 591 ms. Fyra kundbyten i slutbygget med rätt bolag och ingen ökning av temporära byte. Rapportens 112 hänvisningar öppnades utan nätanslutning vid både 390 och 1 280 pixlar.

## 2026-12-30 — omprov till och med 6ef7519

På 0583019 passerade 8 189 av 8 189 enhetsprov i 658 filer och bygget genererade 363 av 363 sidor. Publika priser gick inte att hämta i den syntetiska byggmiljön. Därefter ändrades bara prov och underlag. Typkontroll, ESLint och projektkontroller passerade. 30 betalningsprov och sju bokslutsprov passerade i lokal PostgreSQL. Fem fältprov passerade i var och en av tre installationer med 570 migrationer. 286 tabeller och 1 049 733 rader gav samma kontrollsummor vid återläsning. Ett villkor med avvikande parenteser gav noll skillnader på 324 värdepar. PostgREST gav 77 av 77 i båda profilerna efter korrigering av testets förväntade sidstorlek. F09 gav 875 korrekta svar per körning men nådde inte tidsmålet i blandad 50-profil. Överlappande prov summeras inte.

## 2026-12-30 — omprov till och med 1c5f654

På 2a72de5 passerade 8 151 av 8 151 enhetsprov i 657 filer. Bygget genererade 363 av 363 sidor. Publika priser gick inte att hämta i den syntetiska byggmiljön. På 1c5f654 efter en ändrad typ för barnkomponenten och motsvarande testanrop passerade tre riktade språkprov, typkontroll, ESLint och projektets skyddskontroller. På lokal PostgreSQL med 570 migrationer passerade 29 betalningsprov och ett separat återförsök efter negativt årsbesked. Sju statussteg passerade även i Chromium. F09 gav 0 fel av 600 svar efter ändring mot 75 före i blandad 50-profil. Hälsans p95 på 707–1 183 ms överskred målet 500 ms. Överlappande prov summeras inte.

## 2026-12-30 — omprov till och med 7f43570

På 02a9b57 passerade 8 124 av 8 124 enhetsprov i 656 filer. Därefter tillkom två kontrollfall inom löneprovet, en typkorrigering i rapportprovet och Playwright som utvecklingsberoende. Första isolerade bygget saknade Playwright. Efter rättning passerade 32 rapportprov, sex lönefall med Chromium i isolerad katalog, typkontroll och npm ci --dry-run. ESLint och projektets skyddskontroller godkända. Bygget på 7f43570 genererade 363 av 363 sidor. Den syntetiska miljön kunde inte hämta publika priser. Två riktade R4-prov godkända på lokal PostgreSQL med 570 migrationer. Överlappande prov summeras inte.

## 2026-12-30 — omprov till och med 6eda49a

Riktad körning under arbetet gav 1 026 godkända prov. Chromium godkände NE vid 390 och 1 280 px. På a48b9cc byggdes 363 av 363 sidor. Den simulerade miljön kunde inte hämta publika priser. Hela enhetssviten gav 8 119 av 8 120. MCP-beskrivningarna uppskattades till 36 053 token mot gränsen 36 000. Efter förkortning i 6eda49a passerade 335 av 335 prov i 34 filer för MCP och NE, inklusive storlekskontrollen. Gränsen ändrades inte. Hela sviten och bygget upprepades inte efter textändringen. Typkontroll och projektets skyddskontroller godkända. ESLint gav 17 varningar om oanvända namn och inga fel. Ingen ny databasändring.

## 2026-12-30 — omprov till och med bac9c72

Enhetssviten på 235d49a gav 8 086 av 8 086 i 655 filer. Bygget på samma kod genererade 363 av 363 sidor. Den syntetiska miljön saknade flera externa inställningar och hämtningen av publika priser misslyckades. Därefter tillkom migration 570 och prov i bac9c72. PostgreSQL med 569 migrationer gav 1 021 av 1 021 och med 570 migrationer 1 022 av 1 022 i 161 filer. Båda lokala databaserna har nu 570 migrationer. Tio riktade prov gick igenom efter uppgradering av den första kopian. PostgreSQL och PostgREST gav 75 av 75 efter att jämförelsen för planbyte även tog med momssatsen. Fem riktade prov med korta sidor passerade. K1 och regelval provades i Chromium vid 390 och 1 280 px. ESLint för ändrade filer, typkontroll och projektets skyddskontroller godkända. Överlappande körningar summeras inte.

## 2026-12-30 — omprov till och med 0b660a1

Kodversion `5672b83` klarade 8 064 enhetstester i 654 filer och 74 lokala integrationsprov med PostgreSQL och PostgREST. Bygget genererade 363 av 363 statiska sidor. Prisuppslaget saknade svar med syntetisk konfiguration. Efter ändringen av betalningsvyn i `0b660a1` godkändes 154 riktade prov i sju filer. Typkontroll, ESLint på berörda filer och projektkontroller passerade. Ingen ny databasändring i denna omgång.

## 2026-12-30 — omprov till och med 2e68b10

Omprovet av kodversion `2e68b10` omfattade 7 998 av 7 998 godkända enhetsprov i 653 filer. PostgreSQL gav 1 017 av 1 017 godkända i 160 filer efter migration 568. Alla 73 integrationsprov godkändes med lokal PostgREST, liksom fyra särskilda prov med högst 350 rader per svar. Samtliga tolv webbläsarskript godkändes efter omprov av berörda vyer. Bygget med syntetisk konfiguration gav 363 av 363 statiska sidor. Prisuppslaget saknade svar i den miljön. Typkontroll och projektkontroller passerade. ESLint rapporterade tre befintliga varningar för fetchData i andra rapportvyer.

## 2026-12-30 — omprov till och med 0201b81

111 enhetsprov i 16 filer och 70 integrationsprov med PostgreSQL och PostgREST godkända. Separat omprov med 350 rader per svar gav alla 1 001 kunder och 1 001 banktransaktioner i ZIP. HTTP-provet gav 50 av 50 svar efter avbrott och 50 av 50 efter återhämtning. Typkontroll, ESLint på ändrad kod och check:guards godkända. Se docs/audits/system/slutprov-omgang-80.md.

## 2026-12-30 — omprov till och med 035ed1b

464 riktade enhetsprov i 43 filer och 69 lokala integrationsprov i PostgreSQL och PostgREST godkända. Typkontroll, ESLint på ändrade filer och check:guards godkända. Chromium omfattade företagsformulär, moms, skattekonto och lön. Tre VIES-svar med syntetiska nummer. Se docs/audits/system/slutprov-omgang-78.md.

## 2026-12-30 — omprov till och med 37bb351

345 av 345 riktade enhetsprov i 29 filer. Typkontroll, ESLint på ändrad kod och check:guards godkända. K1 i Chromium vid 390 och 1 280 px, inklusive PDF-utskrift. Två omgångar med sju prisversioner i lokal PostgreSQL med 567 migrationer. Skrivskyddad jämförelse av provdagar i Supabase. Se docs/audits/system/slutprov-omgang-76.md.

## 2026-12-30 — omprov till och med 70171b7

Breda körningar startade vid 5431ac8. 7 837 enhetsprov i 642 filer och 1 015 PostgreSQL-prov i 160 filer gick igenom. Bygget genererade 363 av 363 sidor med testinställningar. Hämtning av publika priser misslyckades i byggmiljön. De breda körningarna föregick de sista ändringarna. Efter migration 567 passerade 71 databasprov i fem filer på en andra lokal databas. Separata körningar omfattade 47 prov för bokslutsdiagnostik, 92 för bankfiler och skatt, 119 för AGI, 59 för digital inlämning, 86 för betalflöden, 209 för årsredovisning och kassa samt 80 för NE med angränsande flöden. Sviterna överlappar. Sju obetalda Stripe-testkassor öppnades direkt via API. Momsprovet gav not_collecting. Typkontroll, ESLint på ändrad kod och check:guards gick igenom.

## 2026-12-30 — omprov till och med 8b72dd2

Den breda enhetskörningen under arbetet gav 7 786 godkända prov i 641 filer. Den startade före de sista ändringarna i NE, iXBRL och moms. Därefter godkändes 217 riktade prov i 17 filer på 3658698. På baaf10a godkändes 1 013 PostgreSQL-prov i 160 filer med 566 migrationsfiler. Inga nya databasändringar sedan dess.

Första typkontrollen saknade default_our_reference i tests/helpers.ts. Efter komplettering gick npm run typecheck igenom. npm run check:guards godkändes. ESLint för ändrade filer gav noll fel och 16 varningar om effektberoenden, oanvänd kod och React Hook Form. Det isolerade bygget av 1daa6f2 med kompletterad testdata från 3658698 skapade 363 av 363 sidor. Två CSS-färger stämde. Bygget använde syntetisk konfiguration utan anslutna tjänster. Publika priser gick inte att hämta. Efter ett avvikande pekskärmsprov inväntar 8b72dd2 både färdig filtrering och tabell innan värdet kontrolleras. Två omgångar gav 20 av 20 godkända val med byggd CSS.

Separata omprov omfattade 68 HTTP-prov med PostgreSQL och PostgREST, 72 intervjuprov, 67 moms- och integrationsprov, 59 för NE och förhandsgranskning och 63 för årsredovisning. Dessa antal ska inte summeras med de breda sviterna. Chromiumproven omfattade intervju, fakturastandarder, skattekonto, transaktioner, skatt, moms, K1 och NE vid 390 och 1 280 px eller 1 440 px för fakturor. Svar från externa tjänster simulerades. Kommunprovet använde offentliga data för 2026.

## 2026-12-30 — omprov till och med ef8fb2c

Första PostgreSQL-körningen gav 1 011 godkända och ett stopp i F84. SQL-adaptern saknade det nya radantalet. Efter rättning och migration 566 godkändes 1 013 av 1 013 prov i 160 filer. Första breda enhetskörningen gav 7 720 godkända och två stopp i äldre lönefilstester. Testdata kompletterades med faktiskt antal personer. De 14 riktade omproven gick igenom.

På ef8fb2c godkändes samtliga 7 722 enhetsprov i 639 filer och produktionsbygget skapade 363 av 363 sidor. Båda förväntade färgerna fanns i byggd CSS. Bygget kördes isolerat med syntetisk konfiguration och avstängd filcache för Turbopack. Den publika prislistan kunde inte hämtas. PostgreSQL-provet omfattade migration 566 men startade före den sista ändringen i lönesidans klient och kompletteringen av OpenAPI-parametrar.

Separata omprov omfattade 62 lokala HTTP-prov inklusive alla 31 tidigare avvikelser, 545 löneprov, sju nya kontroller av ofullständigt underlag, sex webbläsarfall i lönevyn, 46 prov kring enskild firma och sju lokala scenarier med årsredovisningsstatus. Dessa körningar överlappar bredare prov. Typkontroll och projektets kontroller godkändes. ESLint rapporterade 18 varningar och inga fel. Rapportfiltret provades vid 390 och 1 280 px.

## 2026-12-29 — omprov till och med ceebebd

Den första breda enhetskörningen med start på 853cc2e gav 7 682 godkända och ett fel. Uppskattningen för MCP:s verktygslista var 36 003 mot gränsen under 36 000. Momstexterna kortades utan ändring av gränsen. 207 riktade prov gick igenom. Med start på f4da42e godkändes samtliga 7 689 enhetsprov i 637 filer och 1 012 PostgreSQL-prov i 159 filer. Alla 565 lokala migrationer fanns. Två tidigare kända kollisioner i migrationsnumreringen kvarstår.

Lönerättningarna i ceebebd tillkom medan de breda sviterna kördes. De omfattas av egna omprov med 63 godkända enhetsprov och 58 godkända HTTP-prov mot lokal PostgREST och PostgreSQL. Tidigare riktade omprov omfattade även 322 löneprov och sex tester av saldodag och Excel. Antalen överlappar. Typkontroll och projektets kontroller gick igenom. ESLint rapporterade 22 varningar och inga fel för den första ändringsgruppen. Den sista löneändringen gav inga lintanmärkningar.

Produktionsbygget av ceebebd skapade 363 av 363 sidor. Båda förväntade färgvärdena fanns i byggd CSS. Bygget använde en isolerad kopia, syntetisk konfiguration och avstängd filcache för Turbopack. Publika priser gick inte att hämta. Bygget verifierar därför inte den externa prislistan.

## 2026-12-29 — omprov på 1e3d650

7 626 enhetsprov i 633 filer godkända på en fryst kopia av 36f2c4e. Första körningen blandade ändrade tester med äldre moduler. 16 prov i sex filer föll. Efter omstart passerade 97 riktade prov och den nya helkörningen. 1 010 PostgreSQL-prov i 159 filer godkända med 564 migreringar på 43be7be. Projektets spärrkontroller och typkontroll passerade efter att fältvalet i aviseringarna preciserats. ESLint på ändrad TypeScript-kod gav noll fel och 62 varningar. Separat kontroll av sex senare filer gav noll fel och nio varningar. 21 riktade prov för tillgänglighet och ingående balans passerade på 185321a. Bygget 1e3d650 genererade 363 av 363 statiska sidor. Turbopacks filsystemscache för bygge stängdes av enbart i den lokala byggkopian efter avvikande CSS i ett äldre bygge. Båda kontrollfärgerna stämde. Det lokala prisuppslaget gav PGRST301 och använde reservvärden. Av 120 webbfall på 185321a hade ett fortfarande en kontrastträff. Efter färgrättning gav samtliga tolv riktade omprov på 1e3d650 noll axe-träffar. Fyra vyer hade fortsatt 503 i delanrop till skattetjänster. Typkontroll och projektets spärrkontroller passerade, liksom 439 riktade prov i 34 filer. 53 HTTP-prov passerade och rapportbelopp för 1 000, 2 000 och 2 002 konton stämde mot direkt SQL i separat lokalt prov.

## 2026-12-29 — omprov på 114212e

7 514 av 7 514 enhetsprov i 626 filer och 1 007 av 1 007 PostgreSQL-prov i 157 filer godkändes på 114212e. Under den första helkörningen ändrades momskoden och tre prov i två filer läste äldre kontomappning. Efter 129 riktade omprov och 25 separata ruttprov gjordes en ny helkörning. Projektets spärrkontroller och typkontroll passerade. ESLint på ändrad TypeScript-kod i två urval gav noll fel och 17 respektive tre varningar. Isolerat bygge gav 363 av 363 statiska sidor. Efter detta fick tabellen på /privacy tangentbordsfokus. På 11dbdd3 gick bygget inklusive typkontroll åter igenom med 363 sidor. 22 publika sidor per webbläsare klarade axe-urvalet i Chromium och Firefox. Inga nya migreringar. Lokalt manifest och databas omfattar 561 filer.

## 2026-12-29 — omprov på e3df1bb

7 461 av 7 461 enhetsprov i 623 filer och 1 007 av 1 007 PostgreSQL-prov i 157 filer godkändes på e3df1bb. Första körningen pågick medan tidsavläsningen för köphistoriken ändrades efter en ESLint-anmärkning. Det nya testet hittade inte funktionen i den äldre inlästa modulen. Vid omprov godkändes 70 riktade enhetsprov och 45 PostgreSQL-prov före den nya helkörningen. Typkontroll och projektets spärrkontroller gick igenom. ESLint på ändrade TypeScript-filer gav noll fel och 17 varningar. Isolerat produktionsbygge gav 363 av 363 statiska sidor. Inga nya migreringar. Den lokala databasen och manifestet omfattar 561 filer.

## 2026-12-29 — omprov på 1d03805

7 441 av 7 441 enhetsprov i 623 filer och 1 005 av 1 005 PostgreSQL-prov i 157 filer godkändes på 1d03805. Den första körningen under pågående kodändringar gav fem fel i mejlprovet. Alla nio prov i filen godkändes vid riktat omprov. På c307534 godkändes typkontroll, projektets spärrkontroller och produktionsbygge med 363 av 363 statiska sidor. ESLint på ändrade TypeScript-filer gav noll fel och sju varningar. Efter bygget tillkom enbart ett PostgreSQL-prov för samtidig granskning. 561 migreringar gav samma schema från tom databas som vid uppgradering av den lokala PostgreSQL 17-databasen.

## 2026-12-29 — omprov på 15be687

7 415 av 7 415 enhetsprov i 621 filer och 1 003 av 1 003 PostgreSQL-prov i 157 filer godkändes i helkörningen som startades på 5193e15. Första typkontrollen och bygget föll på typen för JSON-värdet i lönehistoriken och ett uttryck i PDF-provet. Efter rättning på 15be687 godkändes 152 riktade enhetsprov och 14 PostgreSQL-prov. Typkontroll och projektets spärrkontroller passerade. ESLint på ändrade TypeScript-filer gav noll fel och sex varningar. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Samma 560 migreringar som på cddee03. Manifestet stämde med den lokala PostgreSQL 17-databasen.

## 2026-12-29 — omprov på cddee03

7 369 av 7 369 enhetsprov i 620 filer och 1 000 av 1 000 PostgreSQL-prov i 156 filer godkändes på cddee03. Typkontroll, ESLint på ändrade TypeScript-filer och projektets spärrkontroller passerade. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Ny PostgreSQL 17 och uppgradering från 494 migreringar gav samma tio schemakontroller för 560 filer.

## 2026-12-29 — omprov på 38f89d6

7 364 av 7 364 enhetsprov i 619 filer och 997 av 997 PostgreSQL-prov i 155 filer godkändes på 38f89d6. Den första parallellkörningen på uppgraderad databas gav 995 godkända och två tidsgränsfel i L5 och F33 samt ett tidsgränsfel i avslutande testkod. Alla 12 prov i samma fil passerade sedan separat på båda databaserna med oförändrade tidsgränser. Hela sviten med 997 godkända kördes på nyinstallerad databas. Typkontroll och projektets spärrkontroller passerade. ESLint på ändrade TypeScript-filer gav 0 fel och 17 varningar i MCP-servern. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Ny och uppgraderad PostgreSQL 17 från 494 migreringar gav samma tio schemakontroller för 558 filer.

## 2026-12-29 — omprov på af66a09

7 353 av 7 353 enhetsprov i 619 filer och 995 av 995 PostgreSQL-prov i 155 filer godkändes på af66a09. Typkontroll och projektets spärrkontroller passerade. ESLint på ändrade TypeScript-filer gav 0 fel och 18 varningar. Isolerat produktionsbygge skapade 363 av 363 statiska sidor. Lokal migrationsliggare och manifest omfattade 557 filer. Ingen ny migrering i omgången.

## 2026-12-29 — omprov på b6c08d2

7 326 enhetsprov i 616 filer på b6c08d2 och 994 PostgreSQL-prov i 155 filer på d33f33b godkändes. Versionerna skiljer sig bara i ett simulerat svar i ett MCP-prov. Typkontroll och projektets spärrkontroller godkändes. ESLint på ändrade TypeScript-filer gav noll fel och 43 varningar. Det isolerade bygget skapade 363 av 363 statiska sidor. 557 migreringar gav samma schema efter nyinstallation och uppgradering.

## 2026-12-29 — omprov på fa60b26

fa60b26 gav 7 282/7 282 enhetsprov, 993/993 PostgreSQL-prov, 363/363 byggda sidor, godkänd typkontroll och guards. 556 migreringar jämförda på två installationsvägar. Tre importprov via lokal PostgREST samt riktade Chromiumprov.

## 2026-12-29 — individuella omprov på 53621c8

53621c8 gav 7 264/7 264 enhetsprov och 990/990 PostgreSQL-prov. Typecheck och guards godkända. Nyinstallation och uppgradering gav samma tio schemasummeringar vid 554 migreringar. Bygge 363/363 med testvärden och varningar om priser, bank och AI. Se plan-status.md för webbläsarprov.

## 2026-12-29 — slutprov av lokal kod

Hela sviten i UTC 7 172/7 172 i 605 filer. PostgreSQL 977/977 i 150 filer på separat lokal uppgradering. npm run typecheck, check:guards, build med 363 sidor och python3 tests/audit/plan-status.py godkända. Prislista ej nåbar i byggmiljön. Se docs/audits/system/databas-omprov.md för återläsning.

## 2026-12-29 — sjunde genomförandeomgången

Typecheck och guards godkända. 7 127 godkända och 12 fel under ändring, därefter 124 av 124 godkända i 13 berörda filer. 42 PG-prov på nyinstallation, 12 valutaprov. Bygge av mellankopia 363 sidor med lokala värden utan åtkomst till publika priser. Se plan-status.md för avgränsningar.

## 2026-12-29 — sjätte genomförandeomgången

34 av 34 PG på uppdaterad kopia. 125 årsredovisningsprov, 100 INK2-prov i UTC och 19 bokslutsprov godkända i riktade körningar. Projektkontroller inklusive migrationsmanifest godkända. Inga totalsummor över överlappande körningar.

## 2026-12-29 — femte genomförandeomgången

202 riktade års- och kassaprov, 85 NE/INK2/API, 29 rapportprov, 7+7 datumprov samt 2 SIE-prov godkända. Tidigare helsvit 6864 godkända, 2 överhoppade och 13 middlewarefel som passerade omprov. Produktionsbygge på tidigare kopia klart med simulerade miljövärden. Ny bred körning pågår.

## 2026-12-29 — fjärde genomförandeomgången

950 av 953 PG på tidigare kopia. 18 av 18 vid omprov av betalningskontroller. 13 av 13 vid omprov av middleware. 18 PG för utdelningsflödet, två för köpår och ett för samtidiga periodiseringar.

## 2026-12-29 — tredje genomförandeomgången

25/25 PG vid omprov av de fyra berörda filerna. 103 riktade inklusive kassaflöde. 440 rapport- och periodprov, två överhoppade. Arkivets 1 001 dokument summerar till 501 501 byte. Övriga delprov i plan-status.md.

## 2026-12-29 — andra genomförandeomgången

Betalningar 20 PG och 58 unit. Import/SIE 622. Perioder, kontosummor och bankdatum 12 PG i UTC. Se plan-status.md för fler delprov. Separata körningar kan överlappa.

## 2026-12-29 — genomförande av åtgärdsplanen

Se docs/audits/system/plan-status.md för riktade prov. Chromium 390 och 1280 med simulerat API för personalkort. Separata lagerprov gav 23 enhetsprov och 6 PostgreSQL-prov godkända. Full körning pågår.

## 2026-12-29 — rättningsplan för 317 poster

NY-20261229-001 i ren arbetskopia med matchande beroenden. npm test -- tests/unit/public-purchase-terms.test.ts gav 3 fel före och 3 godkända efter. npm run typecheck, npm run check:guards och ESLint för de tre berörda filerna godkända. npm test --prefix tests/audit gav 42/42. tests/audit/plan.py kontrollerade 317/317, prioriteter, 50 arbeten och källrader. plan_check.py provade filter, arbetsstatus, kryss, säkerhetskopia och mobil i Chromium. Avläst PDF med 317 ID och 40 sidor. Full produktsvit, produktionsprov och externa omprov ingick inte i detta planpass. [Plan](../docs/audits/system/plan.md)

## 2026-12-29 — omprov av hela systemet

TypeScript och check:guards godkända. Enhetsprov 6 575 godkända inklusive nio i kontrollkopia, två överhoppade och ett PDF-fel. PostgreSQL 901/903 i svensk tidszon, 903/903 i UTC. Två datumkontroller i F08. 42/42 kontroller av underlaget. Register verifierat vid 390 och 1 440 px. [Översikt](../docs/audits/system/helhet.md)

## 2026-12-27 — samlat register och fördjupning

Omprov med 113 Vitest-fall för INK2 och kassaflöde, fyra dokumentprov, fem simulerade webbhändelser och fyra PostgreSQL-förlopp. 36 rapporttester godkända. Kontroll av 279 poster, 65 stoppkrav, 36 fält och 29 skrivställen. Flera testfall dokumenterar fel genom att förvänta sig dagens utfall. [Översikt](../docs/audits/system/samlat.md)

## 2026-12-27 — årsredovisning, bokslut och köp

192 bokslutsprov, 63 köpprov och fem digitala prov återgav väntade observationer. PDF och SRU provades tre gånger per kalenderår 2025 och 2026. Trigger verifierad i lokal PostgreSQL 17.12. Alla 36 tester av granskningsverktygen godkända. Gröna observationsprov kan reproducera fel. [Fördjupning](../docs/audits/system/arskontroll.md)

## 2026-12-27 — produktionsdatabas och kod

Typecheck, check:guards och 36 av 36 rapporttester godkända. Enhetstester 6 575 godkända, två hoppades över och ett PDF-test föll på sidbrytning. Med -nopgbrk i tillfällig kopia gick 9 av 9 PDF-prov igenom. [Resultat och omprov](../docs/audits/system/produktion.md)

## 2026-12-27 — knappar, tangentbord och löneunderlag

2 381 steg gav 2 114 godkända, 221 avvikelser och 46 blockerade försök. Alla blockerade reglage följdes upp. 100 172 bokförda och vända verifikationer med 300 503 rader balanserade. 33 tester av granskningsverktygen godkända. 598 av 636 metoder med registrerat svar och jämförelse. 200 av 200 centrerade bolagsval gav rätt bolag i vy och SQL. Mobilens vanliga svep nådde ingen av 100 knappar. Se [provtabellen](../docs/audits/system/underlag/tryck-prov.tsv) och [omprov per knapp](../docs/audits/system/underlag/tryck-lage.tsv).

## 2026-12-27 — knappar, belopp och återhämtning

Nionde omgången gav 1 322 godkända, 165 avvikelser och noll blockerade i urvalet. 595 av 636 metoder har svar och jämförelse. 100 176 bokförda och vända verifikationer med 300 540 rader. Två summeringar stämde. 21 tester av granskningsverktygen godkända. Typkontroll och projektets guards passerade. Se [provtabellen](../docs/audits/system/underlag/knapp-prov.tsv).

## 2026-12-27 — leverans och avstämning

874 steg gav 705 PASS, 167 FAIL och 2 BLOCKED. 389 svar på 113 metodkombinationer inklusive 25 med 5xx och 46 avvikelser med 2xx. Totalt 585/636 med jämförelse, varav 115/124 i v1. Två slutavstämningar omfattade 100 258 respektive 100 200 bokförda och vända verifikationer, utan obalans. Typkontroll och projektets nio kontroller godkända i byggkopian. 17/17 tester för granskningsverktygen godkända. Rapport och tabeller verifierade vid 390 och 1 440 px.

## 2026-12-26 — kundarbete, perioder och betalningar

1 147 steg gav 986 PASS, 158 FAIL och 3 BLOCKED. 392 HTTP-svar på 147 metoder, 29 med 5xx. Samlat 521/636 med jämförelse, 115 saknar svar. 200/200 centrerade byten stämde mot SQL men noll av 100 knappar gick att svepa fram på mobil. READBACK 56/56 med 17 rapportfiler. SQL 100 235 bokförda och vända verifikationer, 300 655 rader, noll i obalans. Ingen inlämnad AGI. [Nya steg](../docs/audits/system/underlag/extra-prov.tsv) och [SQL](../docs/audits/system/underlag/extra-kontroll.txt).

## 2026-12-26 — registrering och bokslut

1 102 steg gav 950 PASS, 149 FAIL, 3 BLOCKED. 555 HTTP-svar i 143 metoder, 33 serverfel. Totalt 480/636 med svar inklusive nio lokala dokumentationsomdirigeringar och 420 med jämförelse. [SQL efter prov](../docs/audits/system/underlag/ar-kontroll.txt) visar 100 262 balanserade verifikationer men tre utanför årsgräns. 11/11 rapporttester godkända. Rapportfilter och länkar kontrollerades vid 1 440 och 390 pixlar.

## 2026-12-26 — bokföring och betalningar

823 steg gav 653 PASS, 164 FAIL och 6 BLOCKED. 410 HTTP-svar i omgången, totalt 398/636 metoder med svar och 310 med jämförelse. Blandad last 415/415 rätt innehåll. Vid 250 samtidiga nådde kundbolagsgruppen p95 15,78 s. [Avstämning](../docs/audits/system/underlag/flode-kontroll.txt) visar 100 229 balanserade verifikationer i A trots beloppsfel. Rapportens tio enhetstester, lint och filter vid 1 440 och 390 pixlar passerade.

## 2026-12-26 — lön, flöden och API

791 nya steg gav 709 PASS, 77 FAIL, 5 BLOCKED. 453 HTTP-svar i omgången, samlat 348/636 metoder med svar och 244 med jämförelse. 31 JSON-svar avvek från 31 kontrollerande scheman för fullständigt svar. 2 107 reglage i 352 vyer, 31 omprov av vyer med 397 nåbara reglage och 49 inaktiva. [SQL efter prov](../docs/audits/system/underlag/fort-kontroll.txt) gav 100 146 verifikationer utan obalans.

## 2026-12-26 — granskning av gränssnitt och flöden

461 riktade UI-steg gav 417 PASS, 42 FAIL och 2 BLOCKED. REG022 följdes upp separat med IBAN-01–06. EKB-01 kvarstår. 352 mätningar gav 284 öppnade vyer, 50 omdirigeringar och 18 externa mål. 279/281 menyprov gick igenom, båda FAQ-fallen klarade separat prov i dialogen. 6/6 jämförelser av export och bank mot SQL passerade. Testpaketets 7/7 prov samt lint och rapportkontroller på 390 och 1 440 px godkända.

## 2026-12-26 — fördjupad systemgranskning

Av 151 provade sidmallar har 114 minst en godkänd vanlig visning. 187/636 metoder har riktat svar, 72 minst ett villkorsprov. 319 nya steg gav 134 PASS, 27 FAIL, 138 HTTP_OK, 18 HTTP_OTHER och 2 BLOCKED. 23/23 kontrollrader matchade efter återläsning och 5/5 appkontroller passerade på kopian. Inloggad byrålast gav 250/250 med p95 39 656 ms i isolerat prov. [Fördjupning och omtest](../docs/audits/system/fortsatt.md).

## 2026-12-26 — lokal systemgranskning

| Kontroll | Utfall |
|---|---|
| Enhetstester | 6 563 godkända, 4 fel, 2 överhoppade. Riktat omtest 21/22 |
| PostgreSQL | 901/903 svensk tidszon, 903/903 UTC. 494 migrationer |
| Webbläsare | 136/151 mallar provade, 105 med minst ett godkänt visningsprov |
| Riktade prov | 37/44 godkända API- och SQL-steg, 6 fel och 1 blockerat. 4 sök- och filterfel i UI |
| Byggen och last | Två byggen passerade. k6 missade p95-gränsen från 50 användare |

[Rapport och råvärden](../docs/audits/system/README.md). Produktionsdatabasen ingick inte i dessa lokala resultat.

## Äldre lägesbild

| Kontroll | Kommando/metod | Utfall |
|---|---|---|
| Typkontroll | `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` | PASS, 0 fel |
| Riktade workpaper/readiness-tester | 2 filer | PASS, 16/16 |
| Full unit-svit | `npm test` | PASS, 6 112 pass / 2 skip |
| Ändrade filer ESLint | `npx eslint <ändrade ts/tsx>` | PASS, 0 fel |
| Lintbaseline | `npm run check:lint` | PASS |
| Guards | `npm run check:guards` | PASS, avrundning −13 |
| Produktionsbygge | generatorer + `next build`, build-only fontmocks | PASS, 355 sidor |
| PostgreSQL-syntax | `pgsql-parser` | PASS, 44 statements |
| Migrationsordning | `npm run db:migrate:list` | PASS, ny migration #420 |
| Gamla migrationer | Git-diff mot mottagen baslinje | PASS, inga gamla migrationsfiler ändrade |
| Dubbla migrationsversioner | lokal versionskontroll | FAIL, 2 befintliga dubletter |
| Migrationsstatus | `npm run db:migrate:status` | NOT RUN, DB-URL saknas |
| pg-real/RLS | `npm run test:pg` | NOT RUN, `ECONNREFUSED :5432` |
| Import/bokslut/återimport | pg-real-scenarier tillagda | NOT RUN, PostgreSQL saknas |
| Routing | Next route-manifest + readiness unit-test | PASS, sida/API och period/company/focus finns |

Ej körda kontroller räknas inte som godkända.

## Kanonisk bokslutskedja 2026-07-30

| Kontroll | Kommando/metod | Utfall |
|---|---|---|
| Typkontroll | `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` | PASS, 0 fel |
| Riktade bokslutstester | 4 filer | PASS, 47/47 |
| Full unit-svit | `npm test` | PASS, 6 114 pass / 2 skip |
| Lintbaseline | `npm run check:lint` | PASS, 0 nya fel |
| Guards | `npm run check:guards` | PASS |
| PostgreSQL-syntax | `libpg-query` | PASS, 49 statements |
| Produktionsbygge | `NODE_OPTIONS=--max-old-space-size=4096 npx next build` | PASS, 355 sidor |
| Git whitespace | `git diff --check` | PASS |
| Live migration | `npm run db:migrate` | NOT RUN, DB-URL saknas |
| pg-real/RLS/transaktion | `npm run test:pg` | NOT RUN, PostgreSQL saknas |

## Slutförandereparation 2026-07-30

| Kontroll | Kommando/metod | Utfall |
|---|---|---|
| Typkontroll | `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` | PASS, 0 fel |
| Full unit-svit | `npm test` | PASS, 488 filer / 6 120 tester; 1 fil och 2 tester skip |
| Lintbaseline | `npm run check:lint` | PASS, 0 nya fel |
| Guards | `npm run check:guards` | PASS, naiv öresavrundning −15 |
| Feature-policy | direkt körning av kontrollskriptet | PASS, 465 routes / 296 operationer |
| PostgreSQL-syntax | `pgsql-parser` | PASS, 35 statements |
| Migrationsordning | `npm run db:migrate:list` | PASS, migration 423 sist |
| Produktionsbygge | generatorer + `next build` | PASS, 356 routes/sidor |
| Live migration | `npm run db:migrate` | NOT RUN, DB-URL saknas |
| pg-real/processorer | `npm run test:pg` | NOT RUN, PostgreSQL saknas |

## Exekveringskontrakt 2026-07-31

| Kontroll | Kommando/metod | Utfall |
|---|---|---|
| Installation | `npm ci --cache /tmp/nordklart-npm-cache` | PASS, 1 120 paket |
| Typkontroll | `NODE_OPTIONS=--max-old-space-size=6144 npm run typecheck` | PASS, 0 fel |
| Full unit-svit | `npm test -- --run` | PASS, 490 filer / 6 128 tester; 1 fil och 2 tester skip |
| Ändrade filer ESLint | `npx eslint <ändrade ts/tsx>` | PASS, 0 fel/varningar |
| Full lint | `npm run lint` | PASS, 0 fel; 226 befintliga varningar |
| Guards | `npm run check:guards` | PASS, naiv öresavrundning −15 |
| Feature-policy | `node --import tsx scripts/check-feature-policy-coverage.ts` | PASS, 465 routes / 296 operationer |
| PostgreSQL-syntax | `pgsql-parser` | PASS, 42 statements |
| Produktionsbygge | generatorer via `node --import tsx` + `next build` | PASS, 356 routes/sidor |
| Migrationsstatus | `npm run db:migrate:status` | BLOCKED, DB-URL saknas |
| pg-real | `npm run test:pg` | BLOCKED, `ECONNREFUSED localhost:5432`; 75 filer ej körda |

Blockerade kontroller räknas inte som godkända.
