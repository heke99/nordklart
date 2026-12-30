# Omgång 113 · Samtidiga bolagsval och mätning vid sparande

30 december 2026 · Programkod `b9a18f50` · [Föregående prov](slutprov-omgang-112.md) · [Återstående slutprov](slutprov.md)

## F70 · Tidigare val låg kvar vid läsfel och konkurrerande skrivningar

En tillfälligt misslyckad läsning av bolagsval eller behörighet kunde tidigare leda till att det första bolaget i katalogen sparades som aktivt. Skrivningen tog heller ingen hänsyn till ett nyare val i en annan flik. Före rättningen föll nio av nio nya enhetsprov för läsfel och villkorade skrivningar. Med det äldre bygget i den lokala miljön gav ett simulerat fel vid läsning av preferensen HTTP 500.

- Vid avbrott ger mellanprogrammet nu HTTP 503 och ber användaren försöka igen. Det skriver inget nytt bolag på grund av avbrottet.
- En verifierad standard måste sparas med samma tidigare bolag eller tomma fält som lästes. En ny rad får inte ersätta en rad som skapades under tiden. Ingen ny bolagskaka bekräftas utan svar för rätt rad.
- [29 enhetsprov](../../../lib/supabase/__tests__/middleware-company-selection.test.ts) i två filer omfattade bland annat läsfel, verifierat val, uteblivet svar och en ofullständig katalog när åtkomstfunktionen saknas.
- [Lokalt prov](../../../tests/audit/extended/selection-interruption.mjs) mot två klientförlopp, Next, GoTrue, PostgREST och PostgreSQL. [Sex godkända fall](underlag/bolagsval-113.txt). Vid avbrott i läsning av preferens, läsning av åtkomst, sparande respektive transport bestod valet. En verkligt tom preferens fick ett standardbolag. I sista provet höll den lokala gatewayen kvar en villkorad uppdatering tills en separat skrivning hade sparat ett uttryckligt val. Det senare valet bestod och den äldre begäran gav 503.
- [Fyra webbläsarprov](underlag/avbrott-113.jsonl) godkändes på mobil och dator. Vid tappat svar efter sparande kontrollerades valet utan upprepad POST. Båda användarna bytte sedan tillbaka.

## F17 · Kundlista och meny

På kundlistan hämtas menybehörigheter och engångsköp parallellt med inställningarna efter bekräftad byråtillhörighet och företagsåtkomst. De uppgifterna behövs vid navigering tillbaka till företagsmenyn. Antalet anrop är oförändrat. [Fem riktade prov](../../../lib/agency/__tests__/directory-layout.test.ts) kontrollerar bland annat att samma sidlayout kan återanvändas med bibehållen köpinformation och räknare. Inga behörighetskontroller togs bort.

## Var uppstod 503?

I omgång 112 hade gatewayen tre bekräftade svar vid fyra byten i sista serien. Loggen skrevs först när PostgREST svarade. Det går därför inte att klassificera just det tidigare felet i efterhand.

I denna omgång skiljer applikationen på fasta felkategorier vid 503. I separata simulerade försök gav PGRST003 kategorin `postgrest_pool_timeout` och avbruten nätverkskontakt gav `transport`. En lokal [mätning vid gatewayen](../../../tests/audit/extended/gateway-timing.mjs) registrerar när skrivbegäran kommer fram och när PostgREST svarar. [Sammanställningen](../../../tests/audit/agency-save.py) kopplar ihop mätningarna med ett tillfälligt löpnummer.

Med ordinarie lokal inställning fick [två återbyten i serie c](underlag/val-113.failures.tsv) 503. Både mobil och dator registrerade `UND_ERR_SOCKET` under sparandet. Applikationens logg gav `transport` för båda. Ingen motsvarande POST registrerades i gatewayen. De fem föregående anropen för respektive byte hade HTTP 200. [Mätningarna för sparande](underlag/spara-113.tsv) visar streck i svarsfälten när ingen bekräftelse kom fram. Vi har inte visat exakt var anslutningen bröts.

Föregående kund låg kvar för båda användarna, inga felaktiga navigeringar och knapparna var åter tillgängliga. Efter avläsning av rätt föregående bolag återställdes båda med var sitt nytt uttryckligt byte efter lasten. 250 av 250 hade ursprungsbolaget aktivt. De två nya försöken räknas inte som lyckade lastprov.

## Jämförelse med längre tid för inaktiva anslutningar

Mätkod och utfall finns i `f4ac2b55`. Samma lokala bygge och syntetiska databas med 250 konsulter, 100 kundbolag och två webbläsare. Tre serier per inställning med 248 samtidiga läsningar vid första val och 248 vid återbyte. I andra körningen sattes `AUDIT_LONG_KEEPALIVE=1` i testgatewayen och HTTP-svaret bekräftade 120 sekunder. Inga simulerade fel var aktiva under lasten.

| Inställning | Läsningar med godkänt innehåll | Byten med rätt kund | Inom tre sekunder | Median första val | Median lyckat återbyte |
|---|---:|---:|---:|---:|---:|
| [Standard](underlag/byralast-113.tsv) | 1 488 av 1 488 | 10 av 12 | 0 av 12 | 15,34 s i Node, 25,02 s totalt | 6,95 s |
| [120 sekunder](underlag/byralast-lang-113.tsv) | 1 488 av 1 488 | 12 av 12 | 0 av 12 | 12,80 s i Node, 21,12 s totalt | 8,81 s |

Tiden i Node i tabellen avser enbart POST fram till svarshuvud. Totalen mäts från klick till synligt bolag. [Standardtider](underlag/val-113.tsv) och [längre anslutningstider](underlag/val-lang-113.tsv) redovisar lyckade byten. [Sparande med 120 sekunder](underlag/spara-lang-113.tsv) hade svar för alla tolv byten. Utan parallell lässerie klarade [ett av fyra](underlag/val-utan-last-113.tsv) respektive [fyra av fyra](underlag/val-lang-utan-last-113.tsv) tre sekunder.

**Avgränsning** De två transportfelen uteblev med längre anslutningstid i denna körning. Det räcker inte för att bevisa att en inaktiv anslutning orsakade felen. Belastningsgenerator, webbläsare, gateway och server delade maskin. Serierna kördes i fast ordning och två misslyckade återbyten ingår inte i medianen. Inget underlag för att påstå en varaktig hastighetsvinst eller ändra driftens anslutningar. Alla 250 användare var återställda vid sista kontrollen.

F09, F17 och F70 är fortsatt öppna. Nästa mätning bör växla ordningen mellan inställningarna och använda separat lastgenerator. Mät även vid mottagaren om anslutningen redan hade stängts innan applikationen började skicka. Håll kvar en enda skrivning per användarval vid transportavbrott.

## Samlad verifiering

Bygget av b9a18f50 skapade 365 av 365 sidor och rutter. 8 701 av 8 701 enhetstester i 678 filer, typkontroll, ESLint och projektkontroller passerade. Sex lokala prov av val, avbrott och samtidighet samt fyra avbrottsfall i Chromium godkändes. Alla 2 976 läsningar hade rätt innehåll. Vid last lyckades 10 av 12 kundbyten med standardinställning och 12 av 12 med längre anslutningstid. Inget klarade tre sekunder. Två transportfel i standardserien. Alla 250 användare återställdes. Inga migreringar, produktionsändringar, skarpa betalningar eller inlämningar. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.
