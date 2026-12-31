# Bolagsbyte och nyckeltal på startsidan

31 december 2026 · PR 31 · ee177081 · F70, F17 och F09

## F70 – från valt bolag till synlig arbetsyta

I [omgång 136](slutprov-omgang-136.md) tog bytet i median 4 660 ms. Av tolv byten skulle bara ett ha klarat tre sekunder även om kontrollen av målbolaget och sparandet hade gått på nolltid enligt de enskilda mätningarna. Den uppskattningen förutsätter att alla andra tider är oförändrade.

* [Vid ett uttryckligt byte](../../../lib/supabase/middleware.ts) slipper servern läsa det förra bolaget och sparade inställningar. Tidigare kunde den även skriva ett reservval innan målbolaget var kontrollerat. [Proven för bolagsval](../../../lib/supabase/__tests__/middleware-company-selection.test.ts) skiljer på POST och efterföljande GET. Inloggning och villkor kontrolleras fortfarande. När [tvåfaktorskravet](../../../lib/supabase/__tests__/middleware-mfa.test.ts) är aktivt gäller det även vid byte utan tidigare bolagsval. Begärt bolag kontrolleras i växlingsrutten och måste sparas innan den sätter kakan.
* [Menyn](../../../app/(dashboard)/layout.tsx) kan börja laddas så snart åtkomsten har kontrollerats, även om listan med kundbolag har fler sidor kvar. [Två prov](../../../lib/agency/__tests__/directory-layout.test.ts) föll före rättningen. Ett tredje kontrollerar att ett fel från kundlistan når sidan.
* [Nyckeltalen](../../../lib/reports/resultatrapport.ts) läser månadens rörelser utan att dessutom summera tidigare månader. År och månad kräver nu två summeringar när perioderna skiljer sig och en när de sammanfaller. [Resultatrapporten och saldobalansen](../../../lib/reports/__tests__/dashboard-movements.test.ts) behåller sina vanliga beräkningar. Kontoplan och perioduppgifter kan fortfarande läsas separat för båda rapporterna.
* [Startsidan](../../../app/(dashboard)/app/__tests__/page.test.ts) visar 0 kr i kostnader för en tom månad. En kreditering på 28,75 kr ger fortfarande −28,75 kr.

## Sex avbrottsprov i Chromium

[Återhämtning vid byte](../../../tests/audit/extended/agency-switch-recovery.mjs) kördes med två testkonsulter, 390 och 1 440 pixlars bredd. Vid avbrott före sparande bekräftade ett nytt anrop det gamla valet och varningen låg kvar. När svaret försvann efter sparande bekräftade samma kontroll det nya valet och öppnade arbetsytan. Vid avbruten navigering gick det att fortsätta till rätt arbetsyta med ett enda POST-anrop i varje prov.

## Tre serier med 50 inloggade användare

Samma [prov med blandad last](slutprov-omgang-135.md) som i omgång 136. Den lokala databasen har kvar ändringen från migrering 587. Bygget omfattar även föregående omgångs ändring av medlemsläsningen. Första riktningen går till kundbolaget, andra tillbaka. Riktning 0 avser hälsa före byten. Tiderna anges i millisekunder.

| Mätning | Antal per omgång | 136 | 137 |
|---|---:|---:|---:|
| [Byte till synlig arbetsyta, median](underlag/byten-137.tsv) | 12 | 4 660 | 4 532,5 |
| Längsta byte | 12 | 6 823 | 5 943 |
| Före navigering, median | 12 | 2 146 | 1 595 |
| Navigering till svarshuvuden, median | 12 | 1 453,5 | 2 067,5 |
| [Separata sparningar, median](underlag/byraval-137.tsv) | 30 | 3 204,5 | 2 425 |
| [SIE-export, median](underlag/byrasie-137.tsv) | 6 | 6 441 | 7 183,5 |
| [Hälsa före byte, P95](underlag/byrahalsa-137.tsv) | 30 | 697 | 666 |
| Hälsa under byråarbete, P95 | 60 | 485 | 410 |

**F70.** I samtliga tolv POST-anrop försvann en kontroll av det tidigare bolaget och en läsning av inställningar. Fyra anrop återstod, två för inloggningen, ett för målbolaget och ett för sparandet. Samtliga byten och separata sparningar gav rätt bolag. Inget byte klarade tre sekunder. Medianen i Node för POST sjönk från 1 619 till 1 033 ms medan tiden för destinationssidan ökade från 1 371 till 1 733,5 ms. Mät nästa gång vilka frågor som fördröjer svaret från /app. Medianerna för enskilda steg kan inte summeras. Efter återställning kontrollerades de ursprungliga valen för alla 250 konsulter och ägaren.

**F17.** [Alla 252 registerläsningar](underlag/byralistor-137.tsv) stämde. Kundlistans P95 varierade mellan 2 994 och 5 180 ms. Samtliga sex SIE-filer innehöll rätt 122 verifikationer och 365 rader och var 17 903 byte. Exportens median ökade med 742,5 ms.

**F09.** Alla 90 svar stämde. Under blandad last var P95 före Node 372 ms och i Node 30,62 ms. Den längsta totala svarstiden var 1 018 ms. Före bytena låg P95 fortfarande över målet 500 ms. Varje mätning kunde matchas mot ett unikt serveranrop inom 15 ms.

Appen och lastgeneratorn delade dator. Serierna visar variationen på den datorn och räcker inte för att avgöra vad som orsakat skillnaderna. De samtidiga skrivningarna avsåg bolagsval. För slutprov behövs separat lastgenerator, driftslik testdatabas och samtidiga bokföringsändringar.

## Samlad verifiering

290 riktade enhetstester och 115 PostgreSQL-tester i 22 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Lokalt Next-bygge och inloggade Chromium-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.
