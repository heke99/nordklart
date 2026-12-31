# Omgång 166 – blandad byrålast och SIE över årsskiftet

31 december 2026 · F17 och F70 · appversion f18b9280

**F70 är lokalt verifierat med sex approcesser på åtta virtuella processorer.** Under sex körningar med samtidig bokföring, export och bolagsbyten klarade samtliga 60 listmätningar tvåsekundersmålet i appens HTTP-mätning. Alla 2 904 läsningar hade rätt innehåll. F17 kvarstår. När samtliga 250 i stället öppnade kundlistan i [omgång 165](slutprov-omgang-165.md) låg p95 på 2,72–3,43 sekunder.

## Vad som klarades

Två tillfälliga maskiner i Frankfurt. En med åtta virtuella processorer och 16 GB minne körde sex Next-processer, Chromium, gateway, Auth, PostgREST och PostgreSQL 18 med 604 migreringar. En andra med fyra virtuella processorer och 8 GB minne startade listläsningar genom en kö. För varje riktning användes 242 läsare, fem konsulter som sparade bolagsval, två som bytte via webbläsare samt en ägare som exporterade under bokföring.

I [ursprungsprovet](bokningar.md#f70--p1--blandat-byråarbete-ger-långa-väntetider) läste 50 användare per lista samtidigt. Samma fördelning med 250 läsare prövades fyra gånger med en respektive sex processer i omgång 165. Med sex processer klarades alla 20 mätningar. Med en process klarades ingen. I detta skrivprov användes samma maskinstorlek, kundantal och perioder som i 165. Före skrivningarna hade tidigare år 100 000 verifikationer och aktuellt år 121. Samma databas behölls under alla sex körningar.

| Lista | Läsare per steg | p50 i ms | p95 i ms |
|---|---:|---:|---:|
| Kundfakturor | 49 | 363–942 | 668–1 349 |
| Leverantörsfakturor | 49 | 351–888 | 500–1 383 |
| Kontoplan | 48 | 275–882 | 440–1 268 |
| Verifikationer | 48 | 356–926 | 516–1 382 |
| Kundbolag | 48 | 714–1 604 | 1 121–1 954 |

Intervallen gäller tolv steg med fem grupper. Hela svaret lästes på appmaskinen. Inloggning och kontroll av innehållet låg utanför tiden. Alla 24 bolagsbyten i Chromium vid 390 respektive 1 440 pixlar tog 285–1 164 ms och visade rätt bolag. Alla 60 separata val sparades inom 55 ms. Efteråt hade samtliga 250 konsulter och ägaren Testbolag A aktivt. Se även [tre serier med 200 bolagsbyten](slutprov-omgang-157.md).

Den externa styrningen mätte 1 254–2 366 ms vid p95. Sex av 60 delmätningar översteg två sekunder. Styrningen inkluderar väntan på uppdrag och överför en bekräftelse. Hela webbsidan skickades inte till en extern webbläsare. Upprepa därför i avsedd driftmiljö före ett kapacitetsbeslut. Resultatet visar varken produktionsprestanda eller att varje enskild läsare överlappade själva bokföringsögonblicket.

Databasens räknare gav 3 139–4 477 bekräftade transaktioner, noll återrullningar och 17 513 826–17 527 278 temporära byte per steg. De gäller hela testdatabasen och räknas en gång per steg. [Omgång 161](slutprov-omgang-161.md) med en eller två processer missade målet i samtliga 60 listmätningar under skrivning. Maskinstorlek, kod och processantal har ändrats sedan dess.

## Tolv avbrutna exporter och tolv korrekta omförsök

Varje steg startade en verifikation med debet 1930 och kredit 3001 på 1,23 kr. Den bekräftades när beräkningen för föregående år pågick. Samtliga tolv första försök avbröts med HTTP 409 och SIE_EXPORT_CHANGED efter 2 019–3 033 ms, utan nedladdad fil. Vid manuell omstart kom exakt en fil per försök efter 1 193–1 466 ms. Alla filer stämde byte för byte med webbläsarens Blob. Sex diagnostiska protokolläsningar utan kopiering gav inga byte. I de sex med kopiering stämde även protokollsvaret.

- A–C bokförde sex verifikationer i 2026. Antalet exporterade verifikationer steg från 121 till 127 och konteringsraderna från 363 till 375.
- D–F bokförde sex i 2025 medan 2026 exporterades. Samtliga 127 verifikationer och 375 rader för 2026 förblev oförändrade. Saldona för 1930 i UB föregående år och IB aktuellt år steg till 12 500 007,38 kr. UB aktuellt år blev 12 515 139,76 kr. SIE-resultatraden för 3001 föregående år blev −10 000 007,38 kr och aktuellt år låg kvar på −12 107,38 kr. Kontot 2611 var oförändrat.

Efteråt fanns 100 133 verifikationer. Serie Z hade nummer 1–6 i vardera perioden med 7,38 kr i både debet och kredit per år. Det syntetiska datamaterialet prövar ändrade saldon och samtidighet. Det avgör inte när ett verkligt avslutat år får ändras.

## Underlag

Kör `python3 tests/audit/agency-years.py` mot [appens mätningar](underlag/byra-ar-app-166.json) och [styrmaskinens mätningar](underlag/byra-ar-client-166.json). [Lastprovet](../../../tests/audit/extended/agency-bursts.mjs) har väljaren --peak-writes för 242 läsare. I den temporära provkopian valdes 242 direkt och start av uppdragen skedde som i omgång 161. Använd --switch --sie --writes --journal --browser-export --inspect-body i den isolerade kopian. Kör tre omgångar och lägg till --previous-journal i de sista tre. [Bokningen](../../../tests/audit/extended/agency-journal.mjs) kräver databasens testmarkör mixed_journal. [Filkontrollen](../../../tests/audit/extended/sie-previous.mjs) jämför verifikationer, belopp, år och saldon med testdata.

Båda testmaskinerna stoppades. Å1 har kvar de [externa förutsättningarna](slutprov-omgang-163.md). Inga produktionsändringar, skarpa betalningar eller inlämningar gjordes.

## Samlad verifiering

21 tester av lastverktygen godkända. Sex omgångar med 250 konton på sex approcesser, 12 överlappande bokningar och 60 sparade bolagsval. Chromium-filerna stämde med varje konteringsrad och förväntade saldon.
