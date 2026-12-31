# Omprov av 600 företagsbyten

31 december 2026 · PR 31 · appbygge f41d2391 · provkod dca858c7

**Två konsulter klarade tresekundersmålet vid p95 i alla sex serier. Under blandad last tog samtliga tolv byten längre tid.** Rätt företag visades och sparades vid alla 612 byten. F09, F17 och F70 är fortsatt delvis verifierade.

## F70 · två konsulter

I varje omgång öppnade båda konsulterna 99 mindre testbolag i olika ordning och återgick till Testbolag A. Varje kundknapp provades tre gånger med tryck på mobil och tre gånger med klick på dator. Vid varje byte kontrollerades precis en navigering, rätt synligt företagsnamn, HTTP 200, sparat företagsval i PostgreSQL och motsvarande HttpOnly-kaka i svaret. Tiden omfattar öppning av mobilmenyn för att se företagsnamnet.

| Omgång | Bredd | Inom 3 s | Median byte | p95 byte | p95 tillbaka till kundknapp |
|---|---:|---:|---:|---:|---:|
| 1 | 390 px | 99/100 | 1 046 ms | 2 201 ms | 1 865 ms |
| 1 | 1 440 px | 100/100 | 850 ms | 1 508 ms | 1 677 ms |
| 2 | 390 px | 97/100 | 1 403 ms | 2 757 ms | 2 449 ms |
| 2 | 1 440 px | 100/100 | 1 078 ms | 2 140 ms | 2 752 ms |
| 3 | 390 px | 98/100 | 972 ms | 2 503 ms | 2 060 ms |
| 3 | 1 440 px | 99/100 | 782 ms | 1 870 ms | 1 516 ms |

[Alla 600 byten](underlag/kundbyten-157.tsv) gav en median på 988 ms och p95 på 2 297 ms. 593 av 600 tog högst tre sekunder. I [ursprungliga mätserien](underlag/kundbyten-100.tsv) tog 222 av samma 600 byten högst tre sekunder och p95 var 7 339 ms. Skillnaden går inte att tillskriva en viss ändring. Serierna gjordes på olika byggen vid olika tidpunkter. Medianen beräknas här som medelvärdet av de två mittersta observationerna, p95 som observationen på avrundad position uppåt.

[Avbrottsprovet](../../../tests/audit/extended/agency-switch-recovery.mjs) bekräftade på båda skärmarna att avbrott före sparande lämnade företaget oförändrat och gav en kvarstående varning. Förlorat svar efter sparande gav ett kontrollanrop och en navigering till det sparade företaget. Ingen automatisk extra skrivning gjordes. Båda tidigare valen återställdes.

## F09, F17 och F70 · blandad last

- [12 företagsbyten](underlag/byten-157.tsv) med samtidig läsning, sparande, bokföring och export gav median 4 248 ms och p95 5 632 ms. Median till påbörjad navigering var 1 940 ms, från navigering till svarshuvud 1 643 ms.
- [252 läsningar](underlag/byralistor-157.tsv) och [30 sparade val](underlag/byraval-157.tsv) lyckades. Kundlistans p95 var 3 003–3 824 ms per delserie mot målet 2 000 ms.
- [Hälsa](underlag/byrahalsa-157.tsv) gav 90 korrekta svar. P95 från utskick var 463 ms före last och 341 ms under last. Räknat från planerad start var p95 505 respektive 342 ms. Lastgeneratorn delade maskin med servern.
- [Sex bokningar](underlag/byrajournal-157.tsv) stoppade pågående export med HTTP 409. [Tolv knapptryckningar](underlag/klick-157.tsv) gav sex varningar utan fil och [sex lyckade manuella omförsök](underlag/byrasie-157.tsv). [Sparade filer](underlag/filstorlek-157.tsv) stämde med appens binära innehåll och SQL även när felsökningsgränssnittet visade noll byte. Sista filen hade 128 verifikationer och 377 rader. Registret hade 128 verifikationer på tre sidor. Z1–Z7 balanserade med 8,61 kr per sida.

## Inloggning och mätvillkor

I första försöket stängdes en webbläsarsida under inloggningen. I nästa försök kraschade en sida medan den andra fortsatte med 100 byten. Dessa ingår inte i de 600. Vi kunde separat bekräfta att testmiljöns lokala tjänstenyckel hade gått ut. PostgREST gav 401 och kontrollen av registreringsutkast gav 503. Orsaken till webbläsarkraschen är inte fastställd.

Det tidigare provet godtog vilken sida som helst efter inloggning och kunde sedan öppna kundlistan direkt. [Ny kontroll](../../../tests/audit/extended/agency-login.mjs) för kundbyten, avbrott och SIE-export kräver HTTP 204 för de färdiga testkontona och rätt målsida. Den stoppade den felaktiga körningen med 503 före första byte. Tidigare prov med den äldre kontrollen räcker inte som bevis för lyckad inloggning. Med nya lokalt genererade testuppgifter och nytt bygge passerade alla inloggningskontroller.

Kör [företagsbyten](../../../tests/audit/extended/agency-switch.mjs) med `--all`, `AUDIT_SWITCH_TIMING=1` och den lokala tidsmätningen i ett isolerat Next-bygge. Kontrollera sedan loggen med `node tests/audit/extended/switch-summary.mjs körning.log`. [Kontrollen](../../../tests/audit/extended/switch-summary.mjs) avvisar saknade, extra eller felordnade byten och felaktiga deltider. Upprepa blandad last enligt [omgång 153](slutprov-omgang-153.md). Samtliga prov använde lokal PostgreSQL genom migrering 601 och syntetiska konton. 251 val kontrollerades efter återställning och testkopian togs bort.

Vercels konfiguration för Supabase-adressen omfattar både förhandsmiljö och produktion. Railway visade endast produktion och inga sandlådor för projektet. Supabase saknade separat databasgren. Inget externt lastprov gjordes. För Å1 saknar Stripe-testkontot fortsatt webhookmottagare och skatteregistreringar. Säljarens momsbehandling måste verifieras innan ett testutfall kan godkännas.

## Samlad verifiering

16 prov av testverktygen godkända. Lokalt Next-bygge, typkontroll, ESLint och projektkontroller godkända. Tre serier med 200 företagsbyten och tre med blandad last. Avbrottsprov, SIE-filer och SQL kontrollerade. Ingen ändring i produktion, skarp betalning eller inlämning.
