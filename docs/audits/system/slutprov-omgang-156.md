# Äldre betalningsbesked och väntan i kundlistan

31 december 2026 · PR 31 · 2d9e5267 och 12bae3a2

## Å1 · ingen aktivering utan bekräftade belopp

**En äldre kassasession utan sparad prisoffert kunde godkännas utan några beloppsuppgifter.** Webhooken släppte igenom beskedet när samtliga belopp saknades. Databasens jämförelser med null stoppade det inte. Därmed kunde det reserverade nettopriset användas som om det var betald totalsumma. Felet reproducerades med syntetiska uppgifter. Ingen slutsats kan dras om enskilda kunders betalningar.

[Webhooken](../../../app/api/stripe/webhook/route.ts) kräver en totalsumma och moms i heltal i valutans minsta enhet. Moms får ligga mellan noll och hela beloppet. Valutan ska ha tre bokstäver. [Migrering 601](../../../supabase/migrations/20261231115500_require_checkout_settlement_amounts.sql) kräver även att valutan stämmer med reservationen och att netto plus moms är lika med totalen. Ett köp som enligt Stripe inte kräver betalning måste ha totalen noll.

- 13 [appfall](../../../app/api/stripe/webhook/__tests__/route.test.ts) föll före rättningen. Ofullständiga besked sparas för uppföljning och ger HTTP 500 före slutbehandling och uppsägning av tidigare avtal.
- Nio databasfall föll före rättningen. [Engångsköpet](../../../tests/pg/checkout-amounts.pg.test.ts) lämnas öppet utan ny behörighet och kan fullföljas vid ett komplett besked. [Befintligt abonnemang](../../../tests/pg/billing-event-ordering.pg.test.ts) behålls utan att någon uppsägning förbereds.
- Provperiod med uttryckligt nollbelopp, äldre rabatt med redovisad moms, obetald väntande session och tidigare behandlad dubblett fungerar fortfarande. Ett uteblivet pris före rabatt hindrar inte ett i övrigt komplett äldre besked.

Om samma ofullständiga händelse skickas igen saknas uppgifterna fortfarande. Stäm av mot originalet i Stripe och kontrollera ett fullständigt verifierat besked före aktivering. Inga befintliga kundposter ändrades. Separat testinstallation med direkt Stripe-besked, bekräftad momsbehandling och uppföljning av leverans och retur krävs för slutprov.

## F70 · tidsfördelning vid kundlistan

**Alla 4 800 uppmätta listor hade rätt innehåll.** Det fanns ändå fel på vägen. I [huvudprovet](underlag/delsteg-156.tsv) registrerades 1 990 misslyckade anropsförsök på 352 av 2 000 svar vid 250 samtidiga konsulter. Inget av 400 svar vid 50 konsulter hade sådana fel. Alla svar hade 18 slutförda anrop utan registrerat fel mot PostgREST, med noll kvarstående anrop. Feltypen mättes först i följdproven.

Tabellen visar medianen av åtta seriers medianer i sekunder för respektive last. Totalkolumnen visar medianen av seriernas p95. Båda historikfrågorna ingår. Delarnas medianer kan inte summeras till en total.

| Konsulter | Före Node | Från Node till sista PostgREST-svar | Därifrån till avslutat serversvar | Hela hämtningen p95 |
|---:|---:|---:|---:|---:|
| 50 | 0,10 | 3,55 | 0,58 | 4,49 |
| 250 | 0,53 | 20,80 | 3,78 | 26,42 |

Tiden fram till sista PostgREST-svaret inkluderar bland annat autentisering, väntan på anslutning, nätverk, omförsök och serverarbete. Den är inte ren SQL-tid. I [databasens mätning](underlag/vaxlande-156.tsv) tog själva historikfrågan i genomsnitt 47,4 ms med tidigare räkning och 20,1 ms med ny räkning vid 250 konsulter. I en enskild serie var även väntan före Node 14,48 s i median. Separat lastgenerator behövs.

### Två följdprov

[Fel per serie](underlag/anslutning-156.tsv) räknar endast observerade felkoder. Båda proven omfattade 1 200 uppmätta svar vardera. Samtliga fel inträffade vid 250 samtidiga konsulter.

| Lokal gateway | Svar med felaktiga försök | UND_ERR_SOCKET | ECONNRESET | Median av p95 vid 250 |
|---|---:|---:|---:|---:|
| [5 sekunders keep-alive](underlag/delsteg-kort-156.tsv) | 27 | 59 | 17 | 24,36 s |
| [120 sekunders keep-alive](underlag/delsteg-lang-156.tsv) | 0 | 0 | 0 | 24,21 s |

Körningarna var separata. Ett felfritt följdprov bevisar inte att längre anslutningstid löser problemet i drift. Tvåsekundersmålet missades även utan registrerade anropsfel. Ingen gatewayinställning ändrades i appen. Tidigare historikfråga kvarstår som standard.

### Upprepning

Använd [mätbygget 7d9d72be](slutprov-omgang-155.md) med lokal testkopia genom migrering 601. Kör server och databas på CPU 0–2 och lastgenerator på CPU 3 med samma klocka. Sätt `AUDIT_AGENCY_TIMING=1` i både [lokal server](../../../tests/audit/local-http-timing.cjs) och [lastgenerator](../../../tests/audit/extended/agency-bursts.mjs). Kör `--compare-history` med fyra växlande par per last, därefter två par per last i vardera följdprovet. Starta om lokal gateway och app inför båda följdproven. Sätt `AUDIT_LONG_KEEPALIVE=1` i den lokala gatewayen enbart i sista provet. För varje körning, analysera klient- och serverlogg med följande kommando.

```sh
node tests/audit/extended/agency-phases.mjs klient.log server.log 18
```

Utan sista argumentet avvisas varje serie med anropsfel. Med 18 redovisas extra försök om varje svar har precis 18 lyckade läsningar. Svarshuvudet kan skickas innan alla läsningar är klara. Klientens sluttid kan ligga före serverns finish-händelse. De första två raderna i varje mätfil är uppvärmning med fem svar vardera, totalt 30 svar utöver de 4 800. Efteråt kontrollerades 251 sparade företagsval och testkopian togs bort.

F09, F17 och F70 behöver fortfarande omprov med separat lastgenerator och driftslik testdatabas. Kundlistans tidsprov ersätter inte företagsbyten, hälsokontroller eller export under samtidig bokföring.

## Samlad verifiering

1128 riktade prov i Europe/Stockholm och 1081 i ett överlappande urval i UTC godkända. Elva prov av lastmätningen, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 203 PostgreSQL-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.
