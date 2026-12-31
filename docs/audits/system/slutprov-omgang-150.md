# Bokföring under export och köp över flera sidor

31 december 2026 · PR 31

## Å1 · köp och räkenskapsår

Två prov återskapade att en kapad köphistorik eller periodlista kunde dölja ett äldre köp eller dess öppningslänk. Köpkontrollen läser nu alla företagets köp och avslutade perioder i stabil ordning och kontrollerar antal och id över sidgränserna. Vyn visar 20 köp per sida. Vid läsfel på en senare sida varnar vyn och spärrar nytt bokslutsköp. Ett nytt köp mellan två sidvisningar kan förskjuta sidgränsen.

Alla 200 riktade prov i subscription-change, year-end-offer och economy-navigation passerade. Urvalet omfattar 1 001 nyare köp, äldre betalda och reserverade år samt fel på andra sidan. För den externa kassan, faktisk moms och leverans via webhook gäller fortsatt [omgång 148](slutprov-omgang-148.md).

## F17 · samtidig bokföring och export

Använd en separat, förbrukningsbar kopia av den stoppade lokala databasen från [omgång 149](slutprov-omgang-149.md). Endast den syntetiska kopian ska ha databasinställningen `nordklart.agency_write` satt till `mixed_journal`. Kör samma isolerade bygge b8c14780 med markören `window`, 594 migreringar, server på CPU 0–1 och klient på CPU 2–3. I byråfixturen körs `node agency-bursts.mjs --switch --sie --writes --journal`. Varje riktning bokför en ny verifikation via commit_journal_entry med 1,23 kr i debet på 1930 och kredit på 3001. Transaktionen bekräftas när en fråga för ingående balans eller jämförelseresultat körs. Provet använder databasfunktionen direkt och omfattar inte manuell inmatning via webben.

Kopian innehöll Z1 innan provet. Förserien med Z2 och Z3 hölls utanför mätningen. Därefter skärptes kontrollen så att verifikationslistans totalantal måste omfatta alla bokföringar som redan var bekräftade vid läsningens start. Pågående bokföring får komma med eller saknas. Jämför varje omförsöks samtliga transaktioner med SQL och kontrollera saldon, resultat och unika verifikationsnummer. Efter sista serien körs `node agency-journal-read.mjs` för att jämföra alla sidor i verifikationsregistret med databasen.

I första mätningen bokfördes Z4–Z9. [Samtliga sex exporter](underlag/byrajournal-150.tsv) stoppades med 409 och SIE_EXPORT_CHANGED utan att lämna ut en fil. [Samtliga sex omförsök](underlag/byrasie-150.tsv) stämde rad för rad. Sista exporten innehöll 130 verifikationer och 381 rader. Det inloggade registret visade rätt 130 verifikationer över tre sidor. Z1–Z9 summerade till 11,07 kr i såväl debet som kredit.

## F70 · matchningsförslag på startsidan

Tidigare gjorde startsidan två anrop med samma filter för att räkna förslag och visa de fem första. Nu hämtar en fråga både exakt totalantal och rader. Totalantalet räknas före begränsningen och före kontroll av vilka fakturor som finns kvar. Vid läsfel eller saknat, ogiltigt eller för lågt totalantal görs en separat räkning. Ett anrop till API:t för enbart antal behöver fortfarande bara svarshuvuden.

I de riktade proven kontrollerades bland annat en borttagen faktura, en begränsad lista och ett saknat totalantal. Första bygget upptäckte att Supabases typkontroll inte kunde tolka kolumnvalet. I 6e905150 anges kolumnerna separat för de två frågorna.

## Omprov på nytt bygge

Bygg 6e905150 med Next utan markörfil. Kör om samma tre serier med kopian i behåll. [Z10–Z15](underlag/byrajournal-150after.tsv) gav sex stopp och [sex korrekta omförsök](underlag/byrasie-150after.tsv). Sista filen innehöll 136 verifikationer och 393 rader. Alla 136 verifikationer stämde på tre API-sidor. Z1–Z15 summerade till 18,45 kr vardera i debet och kredit. Båda byggens prov avslutades med återställda företagsval för alla 251 testkonton. Ingen bokföring skedde utanför testkopian.

| Mätvärde | b8c14780 | 6e905150 |
|---|---:|---:|
| Anrop till transactions per startsida | 5 | 4 |
| Totalt antal anrop vid byte respektive återgång | 36 / 39 | 35 / 38 |
| Median för byte i Chromium | 3 855 ms | 3 908 ms |
| Byten inom tre sekunder | 0 av 12 | 0 av 12 |
| p95 för hälsosvar före last | 539 ms | 506 ms |
| p95 för hälsosvar vid blandad last | 459 ms | 692 ms |
| Median för SIE-stopp | 5 334 ms | 5 233 ms |
| Median för lyckat omförsök | 2 272 ms | 2 233 ms |

[Serverloggen för de 24 arbetsytorna](underlag/arbetsyta-150.tsv) bekräftar ett sparat anrop i varje uppmätt fall. Ingen säker tidsvinst för hela sidan. Byggena kördes i följd med växande bokföring och delad CPU-kvot. Det går inte att tillskriva skillnaderna i svarstid en enskild kodändring.

- [Byten före](underlag/byten-150.tsv) och [efter](underlag/byten-150after.tsv) visar rätt destination vid både 390 och 1 440 pixlar.
- [Läsningar före](underlag/byralistor-150.tsv) och [efter](underlag/byralistor-150after.tsv) omfattar 252 svar per bygge. Alla klarade innehållskontrollen.
- [Företagsval före](underlag/byraval-150.tsv) och [efter](underlag/byraval-150after.tsv) omfattar 30 sparade val per bygge utöver webbläsarbytena.
- [Hälsa före](underlag/byrahalsa-150.tsv) och [efter](underlag/byrahalsa-150after.tsv) visar klientens svarstid från faktisk start för 90 godkända svar per bygge. I det nya bygget avvek beräknad serverstart med 19 ms i referensprov d/10. Den överskred toleransen 15 ms. Serverkolumnerna har därför NA. I första riktningen i b och d registrerades finish för prov 3 först 25 respektive 38 ms efter klientens avslut. Inga servertider används för p95.

F09, F17 och F70 är fortsatt delvis verifierade. För slutprov krävs separat lastgenerator och representativ databas. F09 behöver stabil p95 under 500 ms. F17 behöver dessutom nedladdning i webbläsare under last. F70 behöver byten inom tre sekunder. Å1 är fortsatt blockerad.

## Samlad verifiering

972 riktade prov i Europe/Stockholm och 857 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
