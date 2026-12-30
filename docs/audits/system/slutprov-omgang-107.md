# Omgång 107 · Listfel, byråuppslag och kundbyten

30 december 2026. Vi jämförde det tidigare bygget `65b88689` med `8de36b6e` i en isolerad miljö. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## F17 · Avbrott i tre register

Ett kvarstående avbrott i databasanslutningen gav tidigare HTTP 500 för leverantörsfakturor, kontoplan och verifikationer. Samma beteende gick att återskapa i samtliga tre vyer. Det visar en möjlig orsak till felen i [omgång 106](slutprov-omgang-106.md). Loggarna räcker inte för att bevisa att varje historiskt fel hade den orsaken.

- När klientens läsförsök är uttömda identifieras tillfälliga transportfel innan sidindelningen tar bort felkoden. Svaret får HTTP 503, ett begärans-ID, fem sekunders rekommenderad väntan och förbud mot mellanlagring. HTTP 503 betyder att läsningen inte lyckades.
- Ett databasundantag med likadan feltext och ett saknat totalantal ska fortfarande ge 500. Frågor som ändrar data får inga automatiska återförsök.
- Sju av 17 nya testfall misslyckades före åtgärden. Efteråt passerade 60 riktade prov i fyra filer. Se `app/api/bookkeeping/__tests__/list-transport.test.ts`.

## F70 · Byråtillhörighet och kundlista

Tidigare hämtade tre komponenter byråtillhörigheten var för sig. Vid ett bestående avbrott räknade testmiljön tolv anrop. Svaret hade HTTP 200 men saknade en komplett tabell och ett användbart sätt att försöka igen.

Nu delar sidans yttre layout, byrålayouten och kundlistan samma läsning för den inloggade användaren under en och samma rendering. Ett fel hålls skilt från en bekräftat tom lista. Vid fel visas en knapp som laddar om sidan, även utan JavaScript. Ett nytt sidbesök läser medlemskapen på nytt. En komplett lista kräver att samtliga sidor har hämtats.

Tio prov för kundlistan och byrålayouten föll före rättning. Efteråt passerade 14 riktade prov. `tests/audit/agency-memberships.mjs` kontrollerar att tre anrop med samma användare och klient delar en fråga och att ett byte av klient, användare eller rendering gör en ny läsning.

## F70 · Var ett kundbyte tar tid

När ett byte avbryts, misslyckas eller tar minst tre sekunder loggar servern stegen för indata, inloggning, bolagsuppslag, sparande, kaka och svar. Ett slumpmässigt ID knyter samman händelser för samma anrop. Loggen innehåller inga användar- eller bolagsuppgifter. Servern mäter fram till färdigt svar. Webbläsaren behöver fortfarande kontrollera leverans, navigering och visat bolag.

Sparstatus är okänd om skrivningen påbörjats utan bekräftelse. Därför görs inget automatiskt nytt skrivförsök. Vid fel under skrivningen kontrollerar vi även valt bolag direkt i den lokala databasen. 48 riktade prov passerade, däribland samtidiga byten och fel efter bekräftat sparande.

## Webbläsarprov

I `83fce224` uppdaterades testmiljön. Alla sex kombinationer av F17, F70 och F119 med 390 respektive 1 280 pixlar passerade i Chromium. Vid fel i medlemskap, kundöversikt eller kundkopplingar syntes meddelandet i stället för en ofullständig tabell. Enter på knappen Försök igen gav en ny GET till kundlistan. När uppslaget fungerade igen syntes listan.

Sju grupper i `tests/audit/workspace-navigation.mjs` passerade vid 390 × 844 pixlar. Provet omfattade bland annat byte av arbetsyta, historik, teamlänk, tangentbord och nekade val. Next.js visade två varningar om automatisk omladdning i utvecklingsläge. Inga sidfel registrerades. Dessa prov hade simulerade databassvar.

## Lokalt slutprov

Anslutningsproven använder PostgreSQL, GoTrue och PostgREST med syntetiska bolag och användare. Testerna bryter en anslutning åt gången i den lokala testmiljön med `tests/audit/extended/socket-fault.mjs`. Den markerade skrivningen avbryts innan den når databasen. Det fallet kan inte visa vad som händer om ett verkligt svar försvinner efter en genomförd skrivning.

Samtliga [18 nya prov](underlag/avbrott-107.tsv) gav förväntat resultat, jämfört med 14 av 18 i det tidigare bygget. De [15 tidigare avbrottsproven](slutprov-omgang-106.md) passerade också på nytt. För medlemskap sjönk antalet anrop från fyra till två när första anslutningen bröts och från tolv till fyra vid ett bestående avbrott. HTTP 200 vid det senare felet godkändes enbart som felsida med meddelande och möjlighet att försöka igen. I ett lastprov räknas en sådan sida som misslyckad läsning.

De första två raderna i [stegmätningen](underlag/steg-107.tsv) motsvarar avbrott vid sparande. Båda försöken gav 503 och exakt ett skrivförsök per klick. Loggen markerade sparandet som okänt och SQL-kontrollen visade oförändrat aktivt bolag. Ett streck betyder att värdet saknades. Lokala löpnummer ersätter anrops-ID.

Fyra separata tillfälliga avbrott i kundöversikt, kundkopplingar, bolagslista och bolagsuppslag gav korrekt tabell och väljare efter återhämtning. Vid 320, 390, 1 024, 1 280 och 1 440 pixlar visades 100 kundknappar utan horisontellt överflöde. Fyra menybyten på mobil och dator och sex länkar från prissidan passerade.

## F17 och F70 · Blandad last

Förutsättningarna var desamma som i omgång 106 med 250 konsulter, 100 företag och 100 121 verifikationer. Databas, server och lastgenerator delade maskin. Vi följde [kundbyten](underlag/kundbyten-107.tsv) i två webbläsare och gjorde [248 samtidiga läsningar](underlag/byralast-107.tsv) i varje serie. Utan de andra läsarna tog fyra byten 2,31–4,05 sekunder. Ett av fyra klarade tre sekunder.

| Serie | Rätt innehåll | p95 kundlista | Första bytet på mobil | Första bytet på dator |
|---|---:|---:|---:|---:|
| a | 248 av 248 | 20,46 s | 21,55 s | 20,92 s |
| b | 248 av 248 | 17,53 s | 18,56 s | 17,73 s |
| c | 248 av 248 | 16,10 s | 16,65 s | 16,22 s |

Alla tolv byten gav ett bekräftat svar och en navigering vardera. Rätt bolag visades och sparades. Samtliga 250 konsulter hade ursprungsbolaget aktivt efter sista provet. De sex återbytena tog 0,99–2,47 sekunder. Inget första byte klarade tre sekunder. Medianen var 18,15 sekunder mot 49,48 för de fyra lyckade första bytena i omgång 106. Värdena varierar mellan körningar och fastställer inte effekten av en enskild kodändring.

Vid de sex första bytena var medianen från klick till påbörjad navigering 11,04 sekunder. Från navigering till svarshuvud var medianen 6,98 sekunder. Dessa medianer kan inte summeras till en median för hela förloppet. De sex långsamma anrop som servern registrerade tog 4,04–5,99 sekunder inne i själva anropshanteraren. Det intervallet omfattar varken väntan före hanteraren eller tiden att leverera svaret och visa nästa sida.

F17 och F70 är fortsatt öppna. Nästa mätning behöver en separat lastgenerator, tid vid serverns första mottagande, tid när webbläsaren tar emot svaret på valet och tid för den efterföljande startsidan. Jämför samma klick över dessa mätpunkter. Ingen av de fem vyerna klarade två sekunder vid p95.

## Samlad verifiering

Slutbygget 8de36b6e skapade 364 av 364 sidor och rutter. 8 540 av 8 540 enhetstester i 670 filer, typkontroll, ESLint och projektkontroller passerade. Testmiljön uppdaterades i 83fce224. Samtliga 33 avbrottsprov gav förväntat resultat. Under last passerade 744 läsningar och tolv byten, men inget första byte klarade tre sekunder. Ingen SQL ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610.
