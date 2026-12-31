# Startsidan efter företagsbyte

31 december 2026 · PR 31 · 011abc4a · migrering 597 i test

**Alla tolv byten öppnade rätt företag. Inget klarade tre sekunder.** Startsidan gjorde sex färre anrop varje gång. Den sammanlagda mediantiden för ett byte ökade med 479 ms. Det går inte att belägga en tidsvinst för användaren.

## F70 · från val till synligt företag

Startsidan hämtar nu sju ja- eller nejsvar i samma databasfråga. Den använder anroparens behörighet och kontrollerar företagsåtkomsten. Ett fel eller ofullständigt svar gör att sidan använder de sju tidigare läsningarna. Två nya databasprov och 15 appfall föll före rättningen och passerade efteråt. Proven omfattar bland annat företagsgränser, avslutat byråuppdrag och reservvägen.

Samma syntetiska utgångsläge och kommandon som i [omgång 152](slutprov-omgang-152.md) med tillägg av migrering 597. Tre serier på 390 och 1 440 pixlar med samtidiga läsningar, företagsval, bokföring och SIE-export. [Serveranrop per sidvisning](underlag/arbetsyta-153.tsv) matchades mot navigeringen. PostgreSQL registrerade 12 anrop till den nya frågan med sammanlagd exekveringstid 1 634 ms.

| Mätpunkt | [Före](underlag/byten-152.tsv) | [Efter](underlag/byten-153.tsv) |
|---|---:|---:|
| Anrop på startsidan vid byte och återgång | 35 och 38 | 29 och 32 |
| Median till svarshuvud på målsidan från serverns mottagning | 1 419 ms | 1 274 ms |
| Median för navigering | 1 519 ms | 1 525 ms |
| Median för att spara valet i webbläsarflödet | 1 298 ms | 1 647 ms |
| Median för hela bytet | 3 523 ms | 4 001 ms |
| p95 för hela bytet | 5 187 ms | 4 697 ms |

Valet görs före navigeringen och tog längre tid i den senare serien. Delarnas medianer kan inte summeras till totalens median. Testklient och server delade maskin. Kör växelvis med och utan ändringen på separat testinfrastruktur och mät även väntan vid företagsvalet.

[252 läsningar](underlag/byralistor-153.tsv) och [30 sparade val](underlag/byraval-153.tsv) lyckades. Kundlistans p95 i de sex delserierna låg mellan 2 690 och 3 625 ms. Målet är 2 000 ms.

## F09 · hälsokontroll

[90 av 90 svar](underlag/byrahalsa-153.tsv) var korrekta. Före last var p95 560 ms och under last 166 ms. Gränsen 500 ms överskreds före last. I serie d före last registrerade servern slutet på prov två 22 ms efter klientens mätning. Båda värdena finns kvar. Upprepa med separat lastgenerator.

## F17 · bokföring under export

[Sex samtidiga bokningar](underlag/byrajournal-153.tsv) gav [sex stopp med HTTP 409 utan fil](underlag/klick-153.tsv). [Sex manuella omförsök](underlag/byrasie-153.tsv) gav varsin korrekt fil på mellan 18 005 och 18 515 byte. [Felsökningsgränssnittets tomma svar](underlag/filstorlek-153.tsv) återkom tre gånger utan svarskopia. Nedladdade filer stämde med appens binära objekt och SQL. Sista filen innehöll 128 verifikationer och 377 rader. Registret visade 128 verifikationer över tre sidor. Z1–Z7 balanserade med 8,61 kr på vardera sidan. Alla 251 företagsval återställdes och testkopian togs bort. Omprov i driftslik testmiljö återstår.

## Samlad verifiering

1075 riktade prov i Europe/Stockholm och 1028 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 8 PostgreSQL-prov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
