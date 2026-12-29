# Skattebetalning och lönefil den 29 december 2026

**F100, F101 och L1 i arbete 2.04.** Den tidigare beräkningen i Nordklart kunde ge ett 11-siffrigt OCR-nummer för skattekontot. Skatteverkets beräkning gav 13 siffror för samma testunderlag. Detta visar ett fel i koden. Det är okänt om någon har använt en sådan fil eller fått en betalning felregistrerad.

## Äldre filer och markeringar

1. Använd inte en gammal LB-fil för en ny betalning. Ekonomiansvarig bör identifiera vilka skattefiler som skapats från den berörda versionen. Dokumentera företag, period, filversion och beräknat belopp i en behörighetsstyrd avstämning. Undvik att lägga personnummer och OCR i ärendehistoriken.
2. Jämför varje misstänkt fil med [Skatteverkets OCR-beräkning](https://www.skatteverket.se/ocr), bankens betalningshistorik, eventuella väntande uppdrag och [skattekontots](https://www.skatteverket.se/skattekonto) faktiska transaktioner. Kontrollera referens, mottagare, belopp, datum och saldo. AGI är ett deklarationsunderlag. Det belopp som behöver sättas in påverkas av andra transaktioner på skattekontot.
3. En skapad fil eller manuell markering bevisar inte att banken genomfört betalningen. Vid ett oklart eller avvikande utfall, stäm av med banken och Skatteverket innan någon ny betalning övervägs. Dokumentera bekräftat utfall. Bevara originalunderlagen och hantera eventuella bokföringsrättelser spårbart.
4. Inför publicering behöver ansvarig bedöma omfattning, berörda kunder och hur de informeras. Ingen verklig fil, kundtransaktion eller betalningsstatus har ändrats i detta prov.

## Testunderlag för OCR

Skatteverkets [publika beräkningsverktyg](https://www.skatteverket.se/ocr) laddades ned och kördes isolerat i Chromium. Indata skickades inte till myndigheten. Version 1.0.6 av [beräkningsprogrammet](https://www.skatteverket.se/download/18.70685bee19c85dd5dd012f7/1772627452666/ocr-berakning.1.0.6.min.js) hade SHA-256 `0e539275e6787e7328af3baf288c6030b2973eb7e58199b73a156a19c39ccf0f`. Själva programmet distribueras inte här. Testvärdena ska aldrig användas för en verklig inbetalning.

| Indata i provet | Resultat i verktyget |
| --- | --- |
| 5560123456 | 1655601234560 |
| 5560125790 eller 165560125790 | 1655601257900 |
| 5561234567 | 1655612345678 |
| 5599999999 | Inget giltigt resultat |

För de prövade organisationerna används tolvsiffrig identitet inklusive prefix 16 följt av kontrollsiffra. Vid personnummer kräver Nordklart sekel i beräkningsfunktionen. Betalfilen hämtar full identitet från AGI och kontrollerar att arbetsgivaren stämmer överens i huvuduppgift, individuppgifter, eventuella frånvarouppgifter och bolagsregistret i Nordklart. Detta är en kontroll av Nordklarts egna fält. En självständig kontroll av behörighet, personens identitet och aktuellt skattekonto kvarstår.

## Tidsgränser och alternativ

[Bankgirots besked om utfasningen](https://www.bankgirot.se/om-bankgirot/bankgirot-i-korthet/bankgirots-transformationsarbete/bankgiroprodukter-fasas-ut/) anger den 3 december 2026 som sista fildag och den 4 december som sista betalningsdag för Leverantörsbetalningar och Löner. Båda villkoren gäller. Bankgironummer och OCR finns kvar. Gränserna gäller dessa tjänster och avgör inte vilka format en enskild bank kan hantera i sin egen tjänst.

- Direkt LB-export för skatt och lön stoppas i tjänsten och i gränssnittet. Äldre uppgifter och användarens formatval bevaras. För löner kan användaren välja pain.001 om bankavtalet stöder det. För skatt används bankens betalningstjänst med avstämd referens och faktiskt belopp.
- Testet av det äldre formatet simulerar den 1 november 2026. För oktober blev skatten 6 100 kr och avgifterna 6 500 kr. Filen innehöll 1 260 000 öre, datum 261111 och rätt referens i det utfyllda 25-ställiga fältet. Detta är ett historiskt regressionstest.
- Manuell markering kräver en avstämd bokförd lönekörning, positiv summa och oförändrad deklaration. Förväxlade skatteavdrag per specifikationsnummer stoppas även när totalsumman stämmer. Gemensam export för flera körningar är fortsatt spärrad. Avstämningen ersätter inte fullständig XML-validering.
- Lokal kontroll i Chromium med New York som webbläsartid provade gränsen vid svensk midnatt. Skattepanelen testades med historik, läsläge, simulerad markering och avbruten anslutning. Bankens bryttider, accepterat format och genomförandedag återstår att kontrollera mot bankens testmiljö. Inga betalningar genomfördes.

## Kör om lokalt

```sh
npm test -- --maxWorkers=2 --testTimeout=90000 lib/salary/__tests__/agi app/api/skatteverket/tax-payments lib/salary/payment lib/skatteverket/__tests__/skattekonto-ocr.test.ts app/api/salary/runs/*/payment/bg-lb
node tests/audit/salary-payment-cutoff.mjs
node tests/audit/month-review.mjs
```

Det första webbläsarprovet använder de faktiska filpanelerna med simulerade svar. Det andra kontrollerar månadsvyn och bytet mellan spärrat och öppet läge med ersättningskomponenter.

## Skrivskyddad driftkontroll

Den 29 december 2026 omkring 21.46 UTC visade Nordklarts anslutna Supabase-databas noll anställda, noll AGI-deklarationer, noll tidsstämplar för skapad skattefil eller betald skatt och noll registrerade BG-LB-lönefiler. Rader i personal- och AGI-tabellerna filtrerades inte av radregler för denna läsning. Personalens nya referenskolumn fanns ännu inte i drift. Det fanns därmed inga dåvarande personalposter att migrera eller stämma av manuellt. Kör om kontrollen inför eventuell utrullning.

Kontrollen omfattade endast struktur och antal. Den visar inte vad som kan finnas i andra miljöer, äldre exporter, säkerhetskopior eller bankens historik. Frågorna finns samlade för omprov i `tests/audit/period-payroll-counts.sql`. Inga produktionsdata ändrades.
