# Kundlistans storlek och svarstider vid samtidig användning

31 december 2026 · PR 31 · a018daff

## Vad ändrades?

[Öppna-knappen](../../../components/agency/OpenClientWorkspaceButton.tsx) använder nu en [gemensam pil i stilmallen](../../../components/agency/client-list.css). Vid pågående byte ersätts pilen av laddningsindikatorn. Knappens namn, tangentbordsstöd och meddelanden är oförändrade. Ett [storleksprov](../../../tests/unit/accessible-controls.test.ts) kräver nu under 75 000 byte för 100 kunder med 800 celler och 100 namngivna knappar.

| Tabell med 100 kunder | Före | Efter |
|---|---:|---:|
| HTML i byte | 98 751 | 68 851 |
| Median av processortid per rendering i ms | 2,804 | 1,588 |

[Renderingsprovet](underlag/rendering-143.tsv) använde kundlistan ur storleksprovet, React i produktionsläge och renderToStaticMarkup. Båda varianterna kördes i samma Node-process med 30 uppvärmningar vardera. Därefter kördes 12 par i växlande ordning med 50 renderingar per mätpunkt. Processortiden omfattar användar- och systemtid. HTML var identisk sedan pilarnas SVG tagits bort från det äldre svaret. Minskningen på 30 procent avser den okomprimerade tabellen. Sidans övriga innehåll, stilmallen och nätverkstiden ingår inte.

## F17 och F70 vid 250 samtidiga användare

[Lastprovet](../../../tests/audit/extended/agency-bursts.mjs) med flaggan `--peak` använde samma lokala testdatabas och 250 inloggade konsulter. Varje serie började med att alla öppnade kundlistan. Därefter hämtade 50 konsulter vardera kundlistan, kundfakturor, leverantörsfakturor, kontoplanen och verifikationer. [Mätvärden](underlag/last-143.tsv) visar median, p95, max och utfall per vy. Databasens räknare avser hela profilen och står bara på dess första rad.

Referensbygget 06f4a9b6 och kandidatbygget a018daff skiljer sig även i annan kod, bland annat för bokslut och köp. Båda kördes lokalt med omstart mellan versionerna, alltid referensen först. [Processorkvoten](underlag/cpu-143.tsv) delades av lastgenerator, app och databas. Räknarna inkluderar även inloggning och utloggning. Tiden för strypning summeras över processorer och är inte en enskild användares väntetid.

| Kundlista | P95 serie A i ms | P95 serie B i ms | P95 serie C i ms |
|---|---:|---:|---:|
| Före, 250 på kundlistan | 45 590 | 31 012 | 43 423 |
| Efter, 250 på kundlistan | 45 110 | 45 677 | 36 264 |
| Före, 50 på kundlistan och 200 i övriga register | 17 776 | 14 330 | 13 327 |
| Efter, 50 på kundlistan och 200 i övriga register | 14 981 | 19 250 | 15 307 |

Båda byggena gav 750 av 750 fullständiga svar vid enbart kundlistan och 750 av 750 vid blandad läsning. Svarstiderna ligger klart över två sekunder. Medianen av de tre p95-värdena steg i båda profilerna. Samtidigt var processorkvoten begränsande under 44–52 procent av mätperioderna i samtliga serier. Försöket visar ingen säker tidsvinst för hela sidan. Behåll storleksvinsten och mät kötid och databasarbete med separat lastgenerator.

## Bolagsbyten, export och hälsa

[Webbläsarprovet](../../../tests/audit/extended/agency-switch.mjs) i Chromium kontrollerade hundra namngivna knappar, pilens stil, aktivt företag och sparat val vid 390 och 1 440 pixlars bredd. Ett separat prov täckte dubbelklick, andra fliken, avbruten navigering och återhämtning utan ny skrivning.

* **F70**. Med två konsulter klarade 12 av 12 bolagsbyten tre sekunder. Med femtio användare klarade 0 av 12 målet trots rätt företag varje gång. [Tiden från klick](underlag/destination-143.tsv) hade medianen 1 168 respektive 4 592 ms. Vid blandad last tog [valet och navigeringen](underlag/byten-143.tsv) i median 1 663 respektive 2 046 ms. Ytterligare fem konsulter sparade [30 korrekta bolagsval](underlag/byraval-143.tsv). Skrivningarna gällde bolagsval. Ingen ny bokföring skedde i denna serie.
* **F17**. Fyrtiotvå läsare per omgång fick [252 fullständiga svar](underlag/byralistor-143.tsv) över sex omgångar. Ägaren fick [sex fullständiga SIE-filer](underlag/byrasie-143.tsv) med medianen 7 164 ms. Även vid denna lägre last tog kundlistan 3 559–5 256 ms vid p95.
* **F09**. Alla [90 hälsoprov](underlag/byrahalsa-143.tsv) lyckades. De 30 proven före blandad last hade median 18 ms och p95 543 ms. De 60 under last hade median 126 ms och p95 649 ms. Tiden före Node var då 614 ms vid p95 och tiden i Node 40 ms vid p95. Percentilerna gäller skilda fördelningar och ska inte summeras. Båda profilerna överskred 500 ms.

Efter återställning hade alla 250 konsulter Testbolag A och ägaren sitt ursprungliga testföretag. För F09, F17 och F70 återstår mätning med separat lastgenerator, driftslik testdatabas och blandad läsning och skrivning. Å1 har samma externa hinder som i [föregående kontroll](slutprov-omgang-142.md). Ingen status ändrades.

## Samlad verifiering

273 riktade prov i Europe/Stockholm och 156 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Bygge, navigeringsprov i Chromium och lastprov i lokal testmiljö genomförda. Inga skarpa betalningar, inlämningar eller produktionsändringar.
