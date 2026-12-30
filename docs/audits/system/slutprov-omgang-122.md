# Omgång 122 · Årsredovisning, export och kundbyten

30 december 2026. Programversion `2023782e`. Endast lokal testdata. [Status för samtliga fynd](plan-status.md) och [återstående slutprov](slutprov.md).

## Å3 och Å4 · Första årets jämförelsetal

Ett företag som anger att det är första räkenskapsåret ska inte kunna lämna en enstaka siffra från ett jämförelseår i den slutliga K2-rapporten. Förut kontrollerades bara vissa summor. [Fyra nya prov](../../../lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts) visade att nettoomsättning, aktiekapital och ett uttryckligt nollbelopp i eget kapital kunde passera. Även tidigare medelantal anställda i iXBRL kunde sakna jämförelseperiod.

[Kontrollen för K2](../../../lib/bokslut/arsredovisning/k2-integrity.ts) går nu igenom resultat- och balansräkningens rader och summor. Även noll är en lämnad uppgift. Felaktiga underlag stoppar slutlig PDF och iXBRL. Utkast kan fortsatt bearbetas. 449 av 449 prov i 27 filer passerade. Företagets första år i Nordklart är inte nödvändigtvis första räkenskapsåret. Stäm av detta och eventuell revision mot företagsuppgifter enligt [regelunderlaget](plan-arsredovisning.md). K3 och externa filkontroller är fortsatt öppna.

## F09 · Hälsokontroll under blandad last

[Lastprovet](../../../tests/audit/load.js) kördes med k6 1.3.0 på det fristående bygget av `6314f0af` från omgång 121, en Next-process, PostgREST och PostgreSQL i lokal testmiljö. En kärna för k6, tre för Next och en för gateway och PostgREST. Delad maskin med annan testaktivitet. [Samtliga mätserier](underlag/last-122.tsv) visar P95 i millisekunder. HTTP-tiden exkluderar anslutningskö. Klienttiden täcker hela anropet. Percentiler för delsteg kan inte summeras.

| Användare | Profil | HTTP P95 för hälsa | Klientens P95 för hälsa | Antal HTTP 503 |
|---:|---|---:|---:|---:|
| 1 | Enbart hälsa | 209 | 217 | 0 |
| 1 | Blandad | 837 | 858 | 0 |
| 10 | Blandad | 1 756 | 1 761 | 0 |
| 50 | Enbart hälsa, tre serier | 1 280 / 94 / 186 | 1 323 / 309 / 236 | 0 |
| 50 | Blandad, tre serier | 2 595 / 590 / 2 606 | 2 675 / 697 / 2 645 | 25 / 0 / 25 |

Samtliga 50 felsvar gällde hälsokontrollen. I de två serierna med fel loggade appen två avbrutna databasprov. Gatewayen redovisade 4, 15 och 6 ms till svarshuvud i dessa serier. Väntan före Node nådde P95 på 2 361 respektive 2 226 ms. Uppgifterna räcker inte för att fördela fördröjningen exakt. Ingen blandad serie med 50 användare klarade kravet under 500 ms. Upprepa med separat lastgenerator, synkroniserade klockor och driftslik kapacitet.

[Sammanställningen](../../../tests/audit/health-series.py) avvisade tidigare tio användare eftersom den antog 25 anrop per sida. k6 gör då tre varv per användare. Alla 120 svar ingick efter rättningen. [Regressionstestet](../../../tests/audit/health-series-test.py) kräver rätt antal per adress, även om den sammanlagda mängden svar är riktig. Historiska körningar utan de nya mätvärdena visas med streck.

## F17 · Samtidig ändring under export

[Kontrollen i exporten](../../../lib/reports/sie-export.ts) läser den senaste loggtiden för företaget och kontrollerar ändringar av verifikationer, perioder och kontoplan före leverans. Tidigare år kan påverka ingående balans. Ändringar som enbart gäller senare verifikationer ska inte stoppa exporten. En använd projektkod eller ett kostnadsställe som saknas i registret stoppar också leveransen. Sex nya fall föll först. 105 riktade prov passerade efter rättning, inklusive fem prov av bristfällig loggläsning.

[Det lokala samtidighetsprovet](../../../tests/audit/extended/sie-concurrent.mjs) väntar tills en balansfråga körs, byter namn på konto 1930 i Testbolag A och återställer sedan namnet. Före rättning kom en fil med HTTP 200 efter 9 280 ms. API-provet visade att en upptäckt konflikt gav ett allmänt serverfel. Båda exportvägarna använder nu HTTP 409 och koden SIE_EXPORT_CHANGED vid en upptäckt ändring. 41 av 41 riktade prov för API och export gick igenom.

[Omprovet med PostgreSQL och PostgREST](underlag/samtidig-122.tsv) gav HTTP 409 efter 10 042 ms. Vid omförsöket levererades filen efter 8 502 ms med rätt 121 verifikationer, 363 rader, belopp, ingående och utgående balanser samt jämförelseår. Föregående år hade 100 000 verifikationer.

Loggkontrollen är ingen gemensam ögonblicksbild för alla frågor. En transaktion med äldre eller lika tidsstämpel som blir synlig sent kan undgå kontrollen. Den täcker inte alla ändringar av projektnamn eller kostnadsställen. Ett redan saknat konto utan ny loggpost upptäcks inte av tidskontrollen.

## F70 · Byte av aktivt företag

En avbruten begäran som väntade på åtkomstbesked kunde spara ett tidigare företagsval efter ett nytt val. [Bytestjänsten](../../../lib/company/context.ts) kontrollerar nu avbrott före åtkomstläsning och före sparande. Ett redan påbörjat sparande kan fortfarande slutföras och kräver bekräftelse av aktivt företag. [Startsidan](<../../../app/(dashboard)/app/page.tsx>) hämtar högst en rad i sex frågor där endast förekomst används. 11 av 20 prov föll före ändring. Efteråt gick 131 riktade prov med simulerade svar igenom.

## Belastningsprov med 100 000 verifikationer föregående år

Tre serier med två omgångar vardera, 47 listläsare, två webbläsare och en parallell SIE-export i varje omgång. Jämförelse med [omgång 118](slutprov-omgang-118.md) på samma maskin vid olika tider. Tiderna är medianer i millisekunder. Skillnaderna kan inte isoleras till en viss kodändring.

| Kontroll | Omgång 118 | Omgång 122 |
|---|---:|---:|
| [Rätt bolag synligt, tolv byten](underlag/byten-122.tsv) | 6 194,5 | 6 698,5 |
| Byten inom tre sekunder | 0 av 12 | 0 av 12 |
| [Godkända listläsningar](underlag/listor-122.tsv) | 282 av 282 | 282 av 282 |
| [SIE efter första körningen, fyra exporter](underlag/sie-122.tsv) | 5 968,5 | 7 637 |
| SIE vid blandad last, sex exporter | 13 895 | 14 851 |

Alla tolv byten nådde rätt bolag. [Tider för delstegen](underlag/val-122.tsv) visar att både sparande och visning av startsidan bidrar. Efter provet hade alla 250 syntetiska användare ursprungsbolaget valt. Ingen hastighetsvinst är belagd. SIE-kontrollen kräver ytterligare läsningar. Mät dessa separat och jämför med en transaktionsgemensam ögonblicksbild i driftslik testmiljö.

[Sex avbrott](underlag/avbrott-122.txt) med HTTP 503 bevarade tidigare val, vilket bekräftades efter återhämtning. Även gammal webbläsaruppgift, tomt val och samtidigt uttryckligt val provades. [Tre parallella exporter](underlag/parallell-122.tsv) tog 12,7–15,0 sekunder vardera och gav alla 1 502 konton, 121 verifikationer och 363 rader. Testkontona i kontoplanen togs bort efteråt.

En oanvänd import i rapporthjälpen togs bort efter att bygget startat. Den ändringen provades separat med ESLint och 24 godkända API-prov. Bygget saknade nycklar för externa bank- och AI-tillägg. Ingen sådan integration verifierades i byggprovet.

## Samlad verifiering

Bygget av 2023782e skapade 365 av 365 sidor och rutter. 8 923 av 8 923 enhetsprov i 680 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. Lastproven kördes lokalt på en delad maskin. Inga skarpa betalningar, inlämningar eller produktionsändringar.
