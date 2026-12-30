# Omgång 104 · Kundbyten, köp och revisor

30 december 2026. Lokal provning med syntetiska företag. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Å1 · Pris och provperiod

Faktureringssidan och kontrollen på servern använder en gemensam beräkning av priset i öre. Priser inklusive moms visas som sådana. För priser exklusive moms visas ett räkneexempel när momssatsen är känd. Erbjuden provtid beror på företagets historik. Statusen för en befintlig beställning ger inte i sig ett säkert datum för när en provperiod upphör.

- Ett pausat eller obetalt abonnemang ska inte leda till ett nytt basköp. Tillägg kräver aktivt basabonnemang. Kunden får kontaktväg om beställningen är stoppad eller Stripe Tax saknar konfiguration.
- Före ändringen föll 18 prov. Efter ändringen i `e85b247c` passerade 171 prov i sex sviter samt fyra Chromium-fall för aktiebolag och enskild firma. Se `tests/unit/subscription-change.test.ts` och `tests/audit/subscription-framework.mjs`.
- De [sju tidigare testpriserna](underlag/stripe-test-75.tsv) prövades med simulerade svar. Företagspriser i den lokala grundkopian skiljer sig från dessa testpriser. Tidigare testkonto gav `not_collecting`. Produktägare och ekonomi behöver bekräfta avtal, produktkoder och momsregistrering innan hela köpkedjan kan godkännas. Å1 förblir öppet.

## Å3 · Revision och årsredovisning

En revisor kan ha valts frivilligt även om bolagsordningen tillåter att bolaget saknar revisor. Frågan avser det aktuella räkenskapsåret. Se [aktiebolagslagen 9 kap. 1, 1 a, 5 och 28 §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/#K9). Revisorns hänvisning och revisionsberättelse behöver hanteras med revisorn utanför Nordklart.

- Tio av 18 nya prov föll före första ändringen. 185 riktade prov passerade därefter. K2 och K3 prövades i Chromium vid 390 och 1 280 px. Bedömningen av revision hålls skild från om K2 får tillämpas.
- En separat kontroll visade att ett obesvarat fält ändå behandlades som ett nej. Åtta ytterligare fall föll i kassa, bedömning och slutkontroll, även med äldre sparade uppgifter. Chromium visade också felaktigt att inget revisionskrav hade identifierats.
- I `cd0693de` blir bedömningen oavgjord om uppgiften behövs och saknas. Ett klart revisionskrav kvarstår. Utkast gick att spara. Engångskassan gav HTTP 422 för oavgjort underlag utan val av extern hantering. Slutkontrollen gav `FRAMEWORK_ASSESSMENT_REQUIRED` i båda köpsätten. 299 prov i tio filer och sex Chromium-fall passerade. Ändrat, rensat och tidigare dolt svar provades.
- Bolagsverkets tekniska specifikation för komplett respektive separat inlämning kunde inte verifieras. Varningen innebär ingen ny spärr för uppladdning. Kontrollera revisorns hantering, faktisk fil och tillämplig taxonomi före användning. K3 är ett utkast.

## F17 och F70 · Kundbyte och startsida

Fyra riktade prov föll före rättning. Två gällde sparandet av bolagsval och två startsidans rapporter. I `e85b247c` provade vi att skjuta upp skrivningen av företagets cookie till nästa sidladdning. Kundlistan lästes fortfarande åtta gånger vid fyra byten. I `753f5778` återställdes omedelbar cookie efter lyckat sparande och vi tog bort automatisk förhämtning för sidomenyns länkar. Ett misslyckat sparande ger besked om att försöka igen. Oberoende uppslag på startsidan kan starta medan räkenskapsåret läses. Under första månaden kan samma rapport användas för månaden och året. Efter rättning passerade 89 riktade prov.

[Byten per skärmbredd](underlag/kundbyten-104.tsv) och [listor under last](underlag/byralast-104.tsv) avser samma lokala maskin. Databasen hade 100 bolag, 250 konsulter och 100 121 verifikationer. Två Chromium-fönster på 390 respektive 1 440 px kontrollerade alla 100 kundnamn, öppnade olika kunder och återvände till ursprungsbolaget. Varje lyckat byte kräver ett åtgärdsanrop, en navigering och överensstämmelse mellan visat namn, sparat bolag och ID i HttpOnly-cookien på svaret från /app. Testet avser utfärdad cookie över lokal HTTP. Lagring över HTTPS behöver kontrolleras separat.

Tiden mäts från klick till synligt bolag inklusive menyöppning på mobil. Delarna visar tid till navigering, till första svarshuvud, till DOMContentLoaded och till synligt namn. De är avrundade var för sig. Återgång till listan redovisas separat. Vid blandad last startar 248 läsare när båda webbläsarna är redo för det första bytet. Returbytet kan ske efter lasttoppen.

### Jämförelse per version

| Prov utan extra läsare | Före 9d166c7c | Mellan e85b247c | Efter 56c686d0 |
|---|---:|---:|---:|
| Uppslag av inloggad användare | 160 | 150 | 70 |
| Läsningar av användarval | 154 | 144 | 64 |
| Läsningar av kundöversikt | 8 | 8 | 8 |
| Sparade val | 4 | 4 | 4 |
| Byten inom tre sekunder | 0 av 4 | 1 av 4 | 4 av 4 |
| Tid i millisekunder | 3 120–3 591 | 2 724–3 237 | 1 397–2 261 |

Räkningen av hela förloppet börjar före två inloggningar och slutar när båda fönstren stängts. Antalet bakgrundsanrop beror även på tidpunkten då sidan lämnas. I sista jämförelsen förhämtades teamvyn noll gånger. Ett separat klick öppnade rätt rubrik och URL från byråmenyn. Första versionen av klickprovet letade i kundens meny och korrigerades i `28457ad8`.

Vid laststart var tiderna betydligt sämre. Medianen för första bytet var 9,71 sekunder före (fyra byten), 20,64 sekunder i mellanbygget (sex) och 18,72 sekunder efter menyändringen (sex). Alla sex första byten efter menyändringen missade tresekundersmålet. Medianen från klick till startad navigering var då 16,13 sekunder. Alla sex returbyten klarade målet. Små urval och delad maskin gör att resultaten inte visar någon säker förbättring under samtidig last.

I mellanbygget fastnade mätverktyget under det sista returbytet i serie new104c. Alla 250 val var återställda i databasen. Bara tre fullständigt observerade byten från den serien ingår i tabellen över enskilda mätningar. Observationen av svarsstorleken togs bort i `56c686d0`. Den användes inte i tidsberäkningen.

Vid separat belastning av `56c686d0` gav 250 av 250 kundlistor och 250 av 250 blandade läsningar rätt innehåll. P95 för kundlistan var 39,04 sekunder och för de blandade vyerna 18,51–19,75 sekunder. Målet två sekunder kvarstår. Ingen ökning av temporära byte eller temporära skrivblock i de två följda bolagsuppslagen under dessa mätningar. Detta förklarar inte den äldre avvikelsen R5.

### Avbrott vid användaruppslag

I tre serier med 248 samtidiga läsare på `56c686d0` gav första och tredje serien 248 godkända vardera. Den andra gav 149 godkända, 80 HTTP 401 för fyra API-vyer och 19 HTTP 503 för kundlistan. Orsaken till varje enskilt avbrott kan inte avgöras ur statistiken.

Ett kontrollerat omprov visade ett separat fel. När den lokala testtjänsten avsiktligt svarade HTTP 503 på användaruppslaget returnerade API:t HTTP 401. Fyra enhetsprov föll. Efter ändringen i `e66a1055` används samma bedömning av tillfälliga avbrott i API, sidrendering och mellanprogram. En avvisad eller saknad inloggning ger fortsatt 401. Inga verksamhetsdata skrivs om användaruppslaget misslyckas. 307 riktade prov passerade.

I det byggda systemet provades kundfakturor, leverantörsfakturor, kontoplan och verifikationer med samma inloggning före, under och efter ett avbrott i testtjänstens användaruppslag. Varje vy gav 200 → 401 → 200 i `56c686d0` och 200 → 503 → 200 i `e66a1055`. Testet återskapar felklassningen. Det styrker inte varför 99 anrop avbröts i den tidigare lastserien.

Sista omprovet gav 248 av 248 godkända läsningar. Kundbytena vid laststart tog 20,22 respektive 21,11 sekunder. Av dessa gick 15,09 respektive 14,95 sekunder före navigeringen. Returerna tog 2,23 och 3,15 sekunder. Vid separat funktionskontroll medan enhetstesterna fortfarande kördes tog fyra byten 2,88–4,35 sekunder. Följ upp väntan före navigering och upprepad rendering av kundlistan med separat lastgenerator.

## Samlad verifiering

Slutbygget e66a1055 skapade 363 av 363 sidor. 8 385 av 8 385 enhetsprov i 667 filer passerade. Typkontroll och projektkontroller passerade. ESLint gav tre tidigare konsolvarningar och inga fel. Inga SQL-ändringar i denna omgång. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken, fyra avbrutna databasuppslag och fyra API-vyer med simulerat tjänsteavbrott provades lokalt. Sista serien gav 248 av 248 godkända läsningar men de första kundbytena tog 20,22 och 21,11 sekunder. Se slutprov-omgang-104.md.
