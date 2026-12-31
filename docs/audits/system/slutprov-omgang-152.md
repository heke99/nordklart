# Kontroll av filbyte och kundkoppling

31 december 2026 · PR 31 · c67b0cf1 och 5fe99fdb

## F17 · den tomma jämförelsen

**Samma avvikelse som i [omgång 151](slutprov-omgang-151.md) gick att återskapa med en korrekt sparad fil.** I omprovet med Z2 laddades 18 005 byte ned men Chromiums felsökningsgränssnitt lämnade noll byte. Filen stämde med det binära objekt som appen skickade till webbläsaren samt med bokföringens rader, saldon och resultat. Den ursprungliga filen från förra omgången finns inte kvar för direkt jämförelse.

I [sex jämförelser](underlag/filstorlek-152.tsv) var protokollets svar tomt alla tre gånger då appens hämtning gick direkt till ett Blob-objekt. Om testet först kopierade svaret med `Response.clone()` motsvarade protokollets byte den sparade filen alla tre gånger. Utfallet följde kopieringen vid båda skärmbredderna. Kolumnen lika jämför protokollet med filen. Alla sex filer stämde med appens Blob.

En [separat kontroll](underlag/protokoll-152.tsv) använde en lokal server som ger 409 följt av 200 och märker varje hämtning med en egen sista byte. Alla tolv sparade filer på 18 005 byte stämde med svaret på begäran nummer två. Utan svarskopia kunde Playwrights `response.body()` ge två missvisande resultat.

- Vid uppdelad överföring blev det noll byte.
- Med angiven Content-Length fick servern en tredje begäran. Playwright returnerade det nya innehållet med samma längd men annan sista byte.

Utfallet upprepades utan komprimering, med gzip och med Brotli. Med en svarskopia stämde jämförelsen i alla sex fall. Dessa observationer gäller de provade versionerna Chromium 151 och Playwright 1.62.1. Det nya appprovet läser den sparade filen och objektet som gavs till `URL.createObjectURL`. Det anropar inte Playwrights `response.body()` på den lyckade exporten.

### Upprepning

Kör `node tests/audit/extended/sie-blob-control.mjs` med Playwright och Chromium tillgängliga för den separata kontrollen. För lastprovet används en ny syntetisk kopia enligt [omgång 150](slutprov-omgang-150.md), med 595 och 596 tillämpade lokalt och befintligt Next-bygge 086030c9. Kör i fixturen `node agency-bursts.mjs --switch --sie --writes --journal --browser-export --inspect-body` tre gånger. Lägg till `--copy-first` i den andra serien. Det växlar vilken bredd som använder svarskopia. Utan diagnostik krävs ingen kopiering av nätverkssvaret.

[Alla sex ändringar av bokföringen](underlag/byrajournal-152.tsv) avbröt pågående export med 409. [Tolv knapptryckningar](underlag/klick-152.tsv) gav sex varningar utan fil och [sex manuella omförsök](underlag/byrasie-152.tsv) med en fil vardera. Omförsöken tog 2 423 ms i median och 3 357 ms som mest. Slutfilens 128 verifikationer och 377 rader stämde. Registret visade rätt 128 verifikationer på tre sidor. Z1–Z7 summerade till 8,61 kr på vardera sidan. Alla 251 företagsval återställdes och testkopian togs bort.

## F09 och F70 · samtidiga användare

| Delprov | Utfall |
|---|---|
| [Hälsa](underlag/byrahalsa-152.tsv) | 90 godkända svar. p95 före last 365 ms, under last 201 ms. |
| [Företagsbyten](underlag/byten-152.tsv) | 12 rätt destinationer, 1 inom tre sekunder. Median 3 523 ms, p95 5 187 ms. |
| [Läsningar](underlag/byralistor-152.tsv) | 252 kompletta svar. Kundlistans p95 låg mellan 2 388 och 4 049 ms. |
| [Företagsval](underlag/byraval-152.tsv) | 30 av 30 sparade val stämde. |

F09 klarade tidskravet lokalt i denna körning. F17 har nu en reproducerad mätavvikelse och ett omprov av filer och bokföringsinnehåll. F70 missade målet i elva byten. Klient och server delade fortfarande maskin. Railway visade endast produktion för Nordklart och Supabase saknade separat utvecklingsgren. F09, F17 och F70 behöver fortsatt omprov med separat lastgenerator och representativ testdatabas.

## Å1 · kund som identifieras efter abonnemanget

Efter 595 kunde en faktura med känt abonnemang och saknat kund-id avvisa ett senare korrekt kund-id. Ett annat okänt kund-id kunde också accepteras vid första beskedet trots att företagets faktureringsprofil angav en annan kund. Tre nya PostgreSQL-prov återskapade felen.

Migrering 596 tillåter komplettering för samma faktura, företag och abonnemang med bekräftad kundprofil. En motstridig kund avvisas. Proven omfattar en öppen faktura som betalas, en betald faktura som får ett sent utkast, upprepade besked och motstridiga kunduppgifter. Efter migrering passerade de tre proven tillsammans med befintliga kontroller. Äldre fakturor behöver ett nytt matchande besked för att kompletteras.

Å1 behöver fortfarande isolerat prov av pris, skatt, direkt webhook och åtkomst. Inga skarpa köp, inlämningar eller ändringar i produktion har gjorts.

## Samlad verifiering

1061 riktade prov i Europe/Stockholm och 946 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 126 PostgreSQL-prov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
