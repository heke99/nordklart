# Omgång 118 · Kundbyten och avbrott

30 december 2026. F70 och F17. Jämförelse mellan `b49e54f6` och `b7e4ad20` i samma lokala testmiljö som i [omgång 117](slutprov-omgang-117.md). Syntetiska företag, PostgreSQL, PostgREST, lokal inloggning och byggd Next-server. Lastgenerator och server delar maskin.

## F70 · Ändringar och riktade prov

- Vid POST till `/agency/clients/switch` och GET till `/app` kan [mellanprogrammet](../../../lib/supabase/middleware.ts) använda ett giltigt bolags-ID från webbläsaren för att börja läsa åtkomst samtidigt med det sparade valet. Om bolagen skiljer sig läses åtkomsten för databasens bolag separat. Ett gammalt val kan därför medföra ett extra anrop. Kontrollerna av det nya bolaget och sparandet ligger kvar. Fem nya prov föll före rättning. Efteråt godkändes 89 av 89 riktade prov.
- När bolaget har bekräftats kan startsidan hämta menyåtkomst och inställningar parallellt. För att avgöra om bokförda verifikationer finns hämtar sidan högst ett ID. Fyra prov föll före rättning. Efteråt godkändes 19 av 19.
- Meny och startsida delar två räknare inom samma serverrendering för samma klient och bolag. [Renderingsprovet](../../../lib/worklist/__tests__/server-render.mjs) med simulerade databassvar visade fyra anrop före och två efter. Ny rendering, nytt bolag eller ny klient ger nya läsningar. 51 av 51 prov godkändes.
- [Tidsanalysen](../../../tests/audit/agency-gateway.py) räknar överlappande anrop en gång oavsett startordning. Tre av tre prov godkändes. Tidigare mätserier från omgång 112 och 117 gav oförändrade resultat.

## Blandad last

Tre serier per version. Varje serie har två vågor med 47 listläsare, två webbläsare i 390 och 1 440 pixlars bredd samt en SIE-export. Båda webbläsarna byter kund och återgår sedan till ursprungsbolaget. Listproven kontrollerar antal och identiteter. Kundbytet slutar när rätt bolag är synligt. Första enskilda exporten efter appstart redovisas separat från fyra upprepningar. Medianen för jämnt antal observationer är medelvärdet av mittparet. P95 beräknas med närmaste rang uppåt.

| Mätning i millisekunder | Före | Efter |
|---|---:|---:|
| Rätt bolag synligt, median | 6 258 | 6 194,5 |
| Rätt bolag synligt, P95 och högsta värde | 10 417 | 9 198 |
| Klick till start av navigering, median | 3 205 | 2 197,5 |
| Serverns tid för bolagsval, median | 2 624 | 1 771,5 |
| Serverns tid till svarshuvuden för startsidan, median | 1 762,5 | 2 122,5 |
| Första SIE-exporten | 9 622 | 7 404 |
| Fyra upprepade exporter, median | 6 950,5 | 5 968,5 |
| Sex exporter i blandad last, median | 12 997,5 | 13 895 |

[Byten](underlag/byten-118.tsv), [serverns delsteg](underlag/val-118.tsv), [listor](underlag/listor-118.tsv) och [exporter](underlag/sie-118.tsv). Båda versionerna klarade 282 av 282 listprov och 12 av 12 byten. Ingen klarade ett byte inom tre sekunder. Alla 250 sparade val var återställda efter provet. Det nya överlappet syntes i 12 av 12 byten, median 127,5 ms mot noll före. Det beräknas som summan av de sex anropstiderna minus de två kolumnerna för kö och pågående trafik. Det förklarar bara en del av tidsskillnaden. Startsidan och exporten under blandad last tog längre tid i median. De små serierna med delad maskin räcker inte för att avgöra orsak eller varaktig effekt. Delstegens medianer kan inte summeras till en total median.

### Avbrott

[Provet](../../../tests/audit/extended/selection-interruption.mjs) och [utfallet](underlag/avbrott-118.txt). Sex av sex simulerade fel gav 503 med oförändrat val och korrekt bekräftelse efter återhämtning. De täckte läsning av valet med och utan gammalt webbläsarvärde, åtkomst med matchande värde på startsidan och utan värde i kundlistan, sparfel och bruten transport vid skrivning. Ett gammalt värde med fungerande databas gav 200 och rätt kund i svaret. Tomt val fick ett standardbolag. Ett samtidigt uttryckligt val bevarades när en fördröjd standardskrivning släpptes.

## F17 · Bred kontoplan och samtidiga exporter

[Provkod](../../../tests/audit/extended/sie-parallel.mjs) och [tider](underlag/sie-parallell-118.tsv). Efter ordinarie mätning utökades de tre kontona till 1 502 i testbolaget. En ensam hämtning tog 6,15 sekunder. Tre separata inloggningar för samma användare startade inom sju millisekunder och fick filerna efter 11,52–14,66 sekunder. Samtliga fyra filer innehöll exakt rätt kontonummer, 121 verifikationer och 363 konteringsrader. Datum, konton, nettobelopp per rad, räkenskapsår, balanser och resultat stämdes av. Föregående år hade 100 000 verifikationer. Provet återställde och kontrollerade ursprunglig kontoplan.

F17 och F70 förblir delvis verifierade. Nästa steg är att pröva samtidiga ändringar under export och listläsning, upprepa den större belastningen från [omgång 113](slutprov-omgang-113.md) och mäta startsidans väntetid med separat lastgenerator.

## Samlad verifiering

Bygget av b7e4ad20 skapade 365 av 365 sidor och rutter. 8 798 av 8 798 enhetsprov i 678 filer, typkontroll, ESLint på ändrade filer och projektkontroller passerade. 282 av 282 listprov, 12 av 12 kundbyten och sex av sex simulerade avbrott gav rätt resultat. Inget byte klarade tre sekunder. Fyra av fyra SIE-filer med 1 502 konton stämde. Bank- och AI-tjänster var inte konfigurerade lokalt. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.
