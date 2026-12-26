# Fördjupad granskning av Nordklart

**26 december 2026 · Version 1b1bee5 · Beslutet är att avvakta med godkännande.**

Samma version som i grundprovet kördes med syntetiska användare och verklig lokal bokföringsmotor. Vi har nu följt varje sidmall till en visning, felbild eller omdirigering. Nyregistrering, försäljning, kontosummor och bokslutsjusteringar har kvarstående fel. Produktionsdatabasen var fortfarande utom räckhåll.

[319 nya kontroller](underlag/fordjupning.tsv) · [151 sidmallar](underlag/sidprov.tsv) · [636 metoder](underlag/tackning.tsv) · [Byrålast](underlag/byralast.tsv) · [Grundfynd F01–09](fynd.md) · [Sök i tabellerna](underlag/index.html)

## Beslut per flöde

| Prioritet | Vad som hände | Föreslagen ansvarig och godkännandekrav |
|---|---|---|
| P0 · F01–02 | Omtestet gav 500 både för ny kund och fakturautkast. Inga fakturor sparades via detta flöde. | Databas och fakturering jämför fälten i produktion skrivskyddat. Kräv samma korrekta spara- och läsaresultat vid nyinstallation och uppgradering. |
| P0 · F10 | En delbetalning på 50 kr bokförde 125 kr när anropet angav enbart belopp. | Fakturering rättar kontraktet och jämför begärt belopp, bankkonto, kundfordran och restsaldo efter varje steg. |
| P0 · F11 | Tre e-postbekräftelser följdes av omdirigering till inloggning före lösenordsvalet. | Kontoansvariga reproducerar med driftlik Auth och verifierar ny inloggning samt onboarding från en ny webbläsare. |
| P1 · F12 | Kontosumman för 2025 blev 1 procent av verklig debet. | Bokföring jämför databas, API och det som konsumerar siffrorna vid 999, 1 000, 1 001 och 100 000 verifikationer. |
| P1 · F13 | Samma anställd registrerades två gånger. | Lön provar nytt och upprepat sparande samt samtidig registrering i samma bolag. |
| P1 · F14–16 | Bokslutsjusteringar gav 500 vid omsparning. En periodkontroll såg grön ut efter noll kontrollerade konton. Vissa saknade underlag gav 500. | Bokslut bekräftar omförsök, belopp, krav på underlag och obruten koppling mellan år. |
| P1 · F09, F17 | Långa svarstider för en inloggad byrå och stora exporter. | Drift och utveckling mäter delsteg under representativ last och kontrollerar att alla rader följer med. |

Prioriteringen är en bedömning av konsekvens i labbet. Inget av beloppsfelen har belagts i skarpa kunddata.

## F10 · Betalning på 50 kr slutbetalade 125 kr

Eftersom F02 blockerade vanliga utkast lade testet in onumrerade utkast direkt i den isolerade databasen. Alla var i SEK med 100 kr plus 25 kr moms. Appen numrerade dem, markerade manuellt som skickade och skapade verifikationer. Faktura-PDF hade rätt filsignatur. Ingen e-post eller banköverföring gjordes.

| Indata i POST till mark-paid | Första betalning | Andra betalning | Kontroll mot konto 1930 |
|---|---|---|---|
| Endast belopp och datum | 50 kr gav HTTP 200, betald 125, kvar 0 | 75 kr avvisades med 400 | Debet 125 kr redan vid första betalningen. Även 1510 krediterades med 125 kr. |
| Konteringsrader och datum enligt webbformuläret | 50 kr gav delbetald, kvar 75 | 75 kr gav betald, kvar 0 | Debet 50 kr och sedan ytterligare 75 kr |

Felet upprepades på två olika fakturor. Sök på `pay.50` i fördjupningen för att jämföra `sales` och `sales-lines`. Omtestets spår är `req_ec1a6630-8c07-4a41-ae18-e2760ec3cfe2`. [Schemat](../../../lib/api/schemas.ts#L536) accepterar amount. [Rutten](../../../app/api/invoices/[id]/mark-paid/route.ts#L75) tar bara vidare datum, kursdifferens, rader och force. Utan rader blir betalningen hela restbeloppet. [Dialogen](../../../components/invoices/PaymentBookingDialog.tsx#L213) använder rader. Detta prov förklarar ett fel i det interna API:t. En användare som fyller i webbformuläret har en annan väg.

**Åtgärd.** Använd ett validerat belopp om det finns, kontrollera att belopp och konteringsrader stämmer när båda skickas och använd hela restbeloppet endast när indata verkligen saknas. Prova delbetalning, slutbetalning, överbetalning, ören och samma begäran två gånger. Stäm av både faktura och huvudbok direkt efter varje anrop.

## F11 · E-post bekräftas men lösenordsval uteblir

Formuläret för enskild firma skickade tre separata registreringar i Chromium. En lokal SMTP-mottagare tog emot [projektets mall](../../supabase-auth-email-templates.md). GoTrue 2.177.0 bekräftade adresserna. Webbläsaren följde `/auth/callback` med 307 till `/account/set-password`, fick ytterligare 307 till `/login` och landade där med 200. Tre utkast blev kvar i `email_verified_pending_password`. Slutkontrollen finns i [databasutdraget](underlag/slutprov.txt). Ett separat Firefox-försök fastnade före första formulärsteget och har inte räknats som ett bekräftat fel.

**Åtgärd.** Följ [övergången efter verifiering](../../../app/(auth)/auth/callback/route.ts#L171) och [omdirigeringen på nästa sidladdning](../../../lib/supabase/middleware.ts#L116) i ett verifierat testprojekt med samma domänupplägg, mall och Auth-version som produktion. Kontrollera att användaren kan välja lösenord, återkomma, logga in och skapa exakt ett bolag. Grundorsaken är öppen. Lokal HTTP på loopback skiljer sig från skarp HTTPS.

## F12 · Kontosummorna blir ofullständiga utan felmeddelande

`GET /api/bookkeeping/account-totals` med from och to lika med 1930, hela 2025 och group_by lika med month gav 200. SQL med samma bolag, status posted, konto och datum gav **12 500 000 kr** i debet. API:t gav **125 000 kr**, både i total och som summa av månadsraderna. Differensen är 12 375 000 kr. För 2026 stämde 15 500 kr i debet och 14 250 kr i kredit vid det provtillfället.

[Urvalet av verifikationer](../../../app/api/bookkeeping/account-totals/route.ts#L20) saknar sidindelning. Testmiljön begränsade PostgREST till 1 000 rader. Efterföljande hämtning i grupper om 200 kan inte återställa de 99 000 verifikationer som saknas. Inget direkt anrop från en annan TypeScript-fil hittades. Exponeringen mot befintliga vyer är okänd. Större rapporter som läser på andra sätt gick att stämma av.

**Åtgärd.** Summera i PostgreSQL med samma bolags-, status- och datumurval som rapporterna. Kontrollera dessutom urval med mer än 1 000 rader i en enskild grupp, flera konton, rättelser och månadsskiften. Om metoden saknar konsumenter, besluta om den ska avvecklas. Kombinera omprovet med F03 och F04.

## F13 · Dubbla aktiva anställda

Två identiska POST till `/api/salary/employees` gav 201 och två aktiva rader. [Anställningsrutten](../../../app/api/salary/employees/route.ts#L66) avser att returnera 409 för befintligt personnummer. Kolumnens lagrade värde varierar mellan sparningar och unikhetsvillkoret på bolag och den kolumnen identifierar därför inte alltid samma person.

**Åtgärd.** Inför en bolagsbunden dubblettkontroll för normaliserad identitet som fungerar även när två sparningar sker samtidigt. Behåll skyddet för personnummer och visa möjliga befintliga dubbletter för manuell bedömning innan någon sammanslagning. Särskilj en annan person med samma fyra sista siffror, återanställning och anställning i annat bolag. Att lägga till exakt samma anställningsrad en andra gång i samma lönekörning stoppades korrekt med 409. Ingen dubbel lön har påvisats.

## F14 · Bokslutsjusteringar kan inte sparas om

- Inventarie 60 000 kr, linjärt över 60 månader, gav 12 000 kr i föreslagen avskrivning. En manuell upplupen kostnad på 1 200,25 kr sparades med 1 200 kr i konteringsförslaget. [Beräkningen](../../../lib/bokslut/accruals/accrual-detector.ts#L257) avrundar till hel krona. Besluta om det är avsett och visa i så fall avrundningen före godkännande. Ingen av justeringarna bokfördes i förtid.
- Första sparningen gav 200. Identisk andra sparning gav 500 för båda grupperna. Serverloggen anger ett unikt villkor för bolag, period och idempotensnyckel. En godkänd rad kvarstod i respektive grupp. [Databasfunktionen](../../../supabase/migrations/20260730170000_canonical_year_end_staging_preview_execute.sql#L325) ska kunna känna igen oförändrade förslag innan nya rader skapas. Prova dubbelklick, ändra belopp, spara igen, återgå till föregående belopp och kontrollera versionshistoriken.
- Försäljning av en andra tillgång för 62 500 kr inklusive 12 500 kr moms gav rätt bokning på 1220, 1930 och 2611. Fel moms avvisades med 400. [Upprepad avyttring](../../../lib/bokslut/assets/asset-service.ts#L430) gav 500 för redan avyttrad tillgång. Ge ett tydligt konfliktsvar eller återge tidigare resultat.

## F15 · Övergång mellan år och SIE

**Stort testbolag.** År 2025 hade 10 miljoner kr i öppet resultat. År 2026 saknade uttrycklig länk till föregående år. [Kontinuitetskontrollen](../../../lib/reports/continuity-check.ts#L39) svarade giltig efter noll jämförda konton. Samtidigt använde [balansberäkningen](../../../lib/reports/opening-balances.ts) en tidigare period. Tillgångarna var 12 515 250 kr och skulder plus eget kapital 2 515 250 kr före lönekörningen. Balansräkningens PDF stoppades med 400. Differensen motsvarar exakt det öppna resultatet i testmaterialet. Det är inte bevis för förlorade verifikationer.

**Import med öppet resultat.** Ett tidigare SIE-år med 100 kr i vinst och redan befintligt efterföljande år passerade förhandskontrollen. Verkställandet avbröts med 400 när 2099 fick olika utgående och ingående balans. Den nya perioden blev kvar med noll verifikationer. En tidigare provkörning med ofullständig lokal arkivsimulering lämnade även en partiell import i ett separat bolag.

**Balanserad kontroll.** Ytterligare ett bolag importerade 125 kr på 1930 mot 2091 via SIE. En identisk fil fick 409. Exporten innehöll en verifikation. Nästa år fick en periodlänk och ingående balans. Två konton jämfördes. En försäljning på 125 kr gav därefter resultat 100 kr, balansomslutning 250 kr på båda sidor och fungerande PDF.

**Åtgärd.** Använd samma periodbestämning i kontroller och rapporter. Visa att jämförelse saknas när en tidigare period finns men kopplingen saknas. Förhandskontrollera oavslutat resultat mot nästa års ingående balans före import. Behåll databasens avstämningskrav och prova omstart efter import- och arkivfel.

## F16 · Felkod vid saknat bokslutsunderlag och fel bolagsform

Både [iXBRL](../../../app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/route.ts#L78) och [validering](../../../app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/validate/route.ts#L48) svarade 500 även vid omtest. Loggen angav att bokslutskörning saknades. Bokslutsvyns förkontroll gav 409. Två NE-anrop för aktiebolag gav 500. För en momsregistrerad enskild firma gav samma rapporter 200 och R1 och R11 blev 100 kr vardera. Ordinarie SRU-export med ofullständigt underlag gav 409. Uttryckligt utkast gav ZIP-signatur. CSV för periodisk sammanställning innehöll SKV574008 med kompletta kontaktuppgifter.

**Åtgärd.** Visa förutsättningar i gränssnittet och returnera en särskild 4xx-kod med nästa åtgärd vid fel bolagsform eller saknat underlag. Kör om iXBRL med ett färdigt bokslut och kontrollera filens värden samt mottagarens testkvittens.

## F17 · Svarstider vid inloggad last och export

250 separata lokala konton loggade in före tidtagningen. Varje konto i ett steg begärde byråns kundlista en gång samtidigt med de andra. Ett komplett svar krävde 200, rätt rubrik, två kontrollnamn och 100 tabellrader. Tiden gäller HTTP inklusive hela svaret. Inloggning, rendering i webbläsaren och fortsatt arbete ingår inte.

| Samtidiga konton | Kompletta svar i isolerat prov | Median | p95 | p95 vid annan testtrafik |
|---:|---:|---:|---:|---:|
| 1 | 1 | 1,39 s | 1,39 s | 1,10 s |
| 10 | 10 | 2,23 s | 2,26 s | 2,70 s |
| 50 | 50 | 8,10 s | 8,28 s | 9,93 s |
| 100 | 100 | 15,07 s | 15,27 s | 17,12 s |
| 250 | 250 | 39,23 s | 39,66 s | 44,16 s |

I första omgången med annan testtrafik var 242 av 250 svar kompletta på högsta nivån. Alla fyra sparade felexempel var 307. Orsaken till övriga fyra avvikelser är okänd. Den rena omkörningen gav 411 av 411 kompletta svar över de fem nivåerna. [Grundprovets SQL-mätning](prestanda.md) gav p95 på 1,30 s vid 250. Mätningarna använder olika arbetsuppgifter på en delad testmaskin och är inga produktionstider.

- [Behandlingshistorik](../../../app/api/reports/audit-trail/route.ts#L46) gav 131 979 350 byte, cirka 126 MiB, på 53,54 s. Den samlar sidor om 500 poster i minnet. Strömma ett stabilt sorterat urval eller bygg en nedladdningsbar fil i bakgrunden. Kontrollera rader, minnesbehov och återupptagning.
- [SIE-export](../../../lib/reports/sie-export.ts#L314) med 100 000 verifikationer året före överskred först en tidsgräns på 90 s. En längre omkörning gav 200 på 106,53 s med samtliga 132 verifikationer och 393 rader i aktuellt år. Mät hämtning av jämförelseår separat och summera i databasen när endast saldon behövs.
- **Omtest.** Mät väntan på anslutning, bolagsuppslag, databasfrågor, rendering och svarsstorlek per steg. Kör flera omgångar med kalla och varma cacheminnen. Följ 307 och faktisk målsida för varje avvikelse. Godkänn först när både riktighet och överenskomna svarstider håller vid blandad läsning och skrivning.

## Kontroller som gick igenom

- **Lön.** 20 000 kr i sidoinkomst gav 6 000 kr skatt och 14 000 kr netto även efter ny beräkning. Granskning, godkännande, lokal betalmarkering, bokföring och PDF-signatur kontrollerades. Saknad telefon stoppade AGI. Med telefon innehöll XML-svaret bruttolön och skatt. Ingen lön betalades ut och ingen deklaration skickades.
- **Register och bank.** Leverantör kunde ändras med PUT och tas bort. Artikel inaktiverades vid borttagning. Återkommande faktura med automatisk sändning avstängd kunde sparas och ändras. Två Nordea-rader på −50 och −75 kr gav två transaktioner på totalt −125 kr även efter upprepad körning. Ny uppladdning av samma fil fick 409. Filförvaring för SIE och bank var en lokal simulering.
- **Rapporter.** I kontrollen före lön och efter leverantörsbetalningarna balanserade 127 verifikationer med 15 875 kr på vardera sidan. Intäkter 12 300 kr, kostnader 100 kr, resultat 12 200 kr. Momsrutorna 05, 10, 48 och 49 stämde med 12 300, 3 075, 25 respektive 3 050 kr. Fyra PDF-filer textkontrollerades. Tretton Excel-filer strukturkontrollerades och sex jämfördes med utvalda belopp i JSON. Av 34 kontroller passerade 30. Fyra avvikelser hör till F15.
- **Återläsning efter de nya flödena.** Totalt 100 146 bokförda och vända verifikationer, 300 426 rader, 12 719 313,08 kr i såväl debet som kredit. Inga obalanser, föräldralösa rader eller bokförda dubblettnummer i kontrollen. Alla 23 rader i [slutprovet](underlag/slutprov.txt) matchade [efter återläsning](underlag/slutprov-aterlast.txt). Samma kvarvarande skillnad i definitionstext som vid [första återläsningen](databas.md). Med samma sökväg matchade 9 av 10 schemagrupper. Appen startades mot den återlästa kopian. Aktivt bolag, betalda fakturor, bokförd lön, inventarier och resultat −16 938,08 kr klarade 5 av 5 omprov. Beloppen hör till ett senare läge med fler bokningar och flera testbolag. Extern fillagring återställdes inte.

## Hur mycket är granskat?

- Av **151 sidmallar** klarade 105 en visning i grundprovet och ytterligare nio i fördjupningen. Bland de övriga sex nya proven visades två korrekta felmeddelanden för ogiltiga länkar, ett äldre utlägg ledde till rätt leverantörsfaktura och två dokumentationslänkar gav 308 till extern dokumentation. Chatten omdirigerades till /app. Totalt 37 saknar fortfarande godkänd vanlig visning. En öppnad vy kan ha fel i delanrop. Fakturaredigeringen gav 400 mot company_settings och lönevyn gav 503 mot Skatteverkets status.
- **187 av 636 HTTP-metoder** har ett eget svar i de två omgångarnas riktade underlag. För 72 jämfördes minst ett villkor, ibland enbart en statuskod. 115 har bara svar och 449 saknar separat belägg här. Övriga kan förekomma i enhetstester och visningsprov. Alla 26 serveråtgärder och 3 130 möjliga kontroller har ännu inte provats var för sig.
- **319 nya steg** gav 134 godkända jämförelser, 27 avvikelser, 138 svar med 2xx utan separat facit, 18 andra HTTP-svar utan facit och två tidsgränser. Båda tidsgränserna följdes upp. Bankstatus svarade 200 med begränsat datumintervall. SIE-resultatet beskrivs i F17. Avvikelserna inkluderar följdfel och felaktiga testantaganden, bland annat PATCH i stället för PUT för leverantörer, fysisk radering av artiklar och saknad telefon för AGI. De ska inte räknas som 27 oberoende produktfel.
- **Drift.** Vercel visade samma READY-version som i grundprovet. Från 25 december kl. 19.00 till 26 december kl. 19.00 UTC fanns 5 977 informationsposter, 30 varningar och sex felposter. Alla sex gällde startsidan och meddelandet ”Failed to find Server Action”. Kontrollera om gammal klientkod eller skilda distributionsversioner finns kvar och följ antalet unika drabbade anrop. Loggarna visar inte hur många personer som berördes.
- **Återstår.** Inget av fyra anslutna Supabase-konton listade produktionsprojektet. Jämför schema, migrationshistorik, aggregerade belopp, frågetider och återställningsmöjligheter med läsbehörighet. Genomför kvarvarande steg i [de 37 områdena och nio kedjorna](matris.md), inklusive skarpa motsvarigheter i leverantörernas testmiljöer för BankID, betalningar, dokument, meddelanden och myndighetskvittens. Inga produktändringar, publiceringar eller produktionsskrivningar gjordes.
