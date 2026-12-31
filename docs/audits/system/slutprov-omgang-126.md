# Omgång 126 · Omföring utan utdelning

31 december 2026. [PR 31](https://github.com/heke99/nordklart/pull/31), programversion `49424151`. Å4 kvarstår som delvis verifierad. [Alla öppna kontroller](slutprov.md).

## Vad användaren gör

När bokslutet visar ett kvarstående ingående resultat på 2099 kan användaren välja **Granska omföring**. Förslaget visar första dagen i räkenskapsåret, belopp och konton. Vinst debiteras 2099 och krediteras 2098. Vid förlust är debet och kredit omvända. Användaren får kontrollera uppgifterna, kryssa i bekräftelsen och välja **Bokför omföring**. Det går också att avbryta. Bokslutskontrollerna läses om efter bekräftad bokning.

Omföringen innebär inget utdelningsbeslut. **Bokförd aktivitet utöver ingående balans i det nya året hindrar återöppning av föregående år i nuvarande system.** Granska därför behovet av rättelser före bekräftelse. Gränssnittet visar denna konsekvens innan användaren kan bokföra.

## Hur underlaget kontrolleras

[Databasfunktionen](../../../supabase/migrations/20261230234500_confirm_prior_result.sql) kräver skrivrätt och åtkomst för det nya året. En kopplad, verifierad ingående balans ska stämma på öret mot förra årets bokslutsverifikation. Perioderna ska höra till samma aktiebolag och följa på varandra. Den nya perioden ska ha börjat och vara öppen. Begärd återöppning, låst bokföringsdatum och annan aktivitet på 2099 kräver utredning. En delvis genomförd omföring fylls inte på automatiskt.

Förhandsvisning bokför ingenting. Vid bekräftelse låses perioderna i samma ordning som vid återöppning. Belopp och datum kontrolleras igen. Verifikation och länkad kapitalhändelse skapas i samma transaktion. Vid oklart svar ska användaren kontrollera bokföringen innan nytt försök.

## Omprov

| Prov | Resultat |
|---|---|
| Engångsköp, vinst och förlust på ett öre | Endast köp för målåret gav åtkomst. Årets resultat efter stängning var 500 kr. |
| Aktivt abonnemang, vinst och förlust på 123,45 kr | Båda omföringarna stämde på öret. 2099 innehöll endast årets 500 kr efter stängning. |
| Två samtidiga bekräftelser | En verifikation och en kapitalhändelse. Ytterligare försök stoppades. |
| Ändrat datum, fel belopp, obehörig användare, låst datum eller begärd återöppning | Ingen bokning. |
| Delvis bokförd omföring av 1 000 kr respektive −1 000 kr | Ett kvarstående öre stoppade stängning. Det separata manuella provet slutfördes efter avstämning. |

[PostgreSQL-proven](../../../lib/core/bookkeeping/__tests__/year-end-atomic-close.pg.test.ts) använder syntetiska köp och abonnemang. Den första abonnemangskörningen stoppades av att testet anropade stängningen utan tjänsterollen som bokslutsrutten använder. Omprovet använde samma tjänsteroll och separat aktörskontroll som appen. Inga behörighetskrav ändrades för att få provet godkänt.

[API-proven](../../../app/api/bookkeeping/fiscal-periods/%5Bid%5D/prior-result/__tests__/route.test.ts) simulerar databassvaren. [Chromiumprovet](../../../tests/audit/prior-result.mjs) kör bokslutsguiden med simulerade HTTP-svar för brutet år, båda tecknen, avbryt, ändrat saldo, ofullständigt svar och omläsning.

## Kvar

Verifiera hela kedjan från webbläsare till databas i en avskild miljö med företagets underlag. Pröva importerade år utan kopplad ingående balans, rättelser efter en omföring och motstående avrundningsdifferenser. En import eller ett redan stängt år korrigeras inte av den nya funktionen. Migreringarna 581 och 582 har endast körts i test. Inga skarpa betalningar eller inlämningar har gjorts.

## Samlad verifiering

22 av 22 PostgreSQL-prov av bokslut och 94 av 94 riktade enhetsprov, däribland 32 nya API-prov, godkändes. Chromiumprovet med simulerade svar, typkontroll, ESLint på ändrade filer samt projektkontroller passerade. Testdatabasen verifierade 582 migreringsfiler.
