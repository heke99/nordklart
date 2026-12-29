# Så rättar vi Nordklart

[Genomförande, lokala omprov och öppna kontroller](plan-status.md)

**Beslutsunderlag • 29 december 2026**

**317 registrerade poster • 78 P0 • 188 P1 • 49 P2 • 2 att utreda**

Börja med att skydda nästa utbetalning, bokning, kundkrav och inlämning. Behåll läsåtkomst och möjlighet att hämta befintligt material. Godkänn varje berört flöde först när resultatet är avstämt från ursprungligt underlag till bokföring, fil och verklig slutstatus. Flera fynd kan ha samma grundorsak.

Utgångspunkten är [systemgranskningen](helhet.md) av produktversion `1b1bee5` och registret vid `b7073e5`. De 317 bedömningarna ligger kvar med sin historiska prioritet. [Checklistan med alla ID](plan-fynd.md) har 50 arbeten. Varje punkt har ansvarig roll, källa, regelspår och omprov. Ingen av de 317 har stängts genom denna plan.

## 0. Innan nästa skarpa körning

- [ ] **Driftansvarig** utser ansvarig och granskare per arbete. Inventera aktiva versioner, berörda företag, perioder, jobb i kö och kommande frister med skrivskyddad kontroll. Besluta om avgränsade stopp i berörda utdata. Dokumentera vem som hanterar varje nära förestående betalning eller deklaration manuellt under tiden.
- [ ] **Löneansvarig** kontrollerar mottagare, grundlön, förmåner, frånvaro, nettobelopp, skatteavdrag och utbetalningsmånad mot senaste attest. Jämför faktisk bankfil, lönebesked, konto 1930 och arbetsgivardeklaration (AGI). Stoppa fel mottagare, okänt konto och oförklarade differenser.
- [ ] **Ekonomiansvarig** jämför bankrad, verifikation och kvarstående fordran eller skuld. Pausa osäkra krediter, överlåtelser, avgifter, dubbla betalningar och automatiska utskick. Kontrollera redan exporterade filer mot utförda betalningar innan ett nytt försök görs.
- [ ] **Redovisningsansvarig** stämmer av moms, lager, avyttringar, periodiseringar, bokslut, årsredovisningar och deklarationer mot underlag och sparade kvittenser. Stoppa slutlig export vid ofullständiga data. Utse vem som bevakar myndighetsfrister under stoppet.
- [ ] **Produktansvarig** avgränsar försäljningen till kombinationer med känt pris, rätt företagsform, rätt år och verifierad leverans. Skydda befintliga köpares rätt till underlag. Använd separat godkännande för varje betalnings- och inlämningskanal.

**Tidigare databasprov.** Läskontrollen visade 36 saknade fält i urvalet och sju av sju kontrollerade katalogversioner utan prisreferens. Alla 53 kontrollerade verifikationer med 147 rader balanserade. Avstämningen säger inget säkert om rätt mottagare, moms eller periodbelopp. Ingen ny produktionskontroll eller kundförlust redovisas här.

**Första uppdraget för löneagenten • 2.01**

Återskapa F193–F195 före nästa filtest. Töm båda kontofälten på personalkortet, läs om uppgifterna och kontrollera att ingen fil på 14 000 kr kan skapas. Prova ogiltigt konto på en av flera rader. Prova därefter Enter i förmånspanelen med en osparad lön. Den tidigare förmånen och den sparade lönen ska bestå. Pröva giltig rättning sist och stäm av alla mottagare i själva filen.

## 1–6. Arbetsordning och beroenden

| Steg | Ansvar och ordning | Poster | P0 |
|---|---|---:|---:|
| 1 | Databas och plattform. Bekräfta schema, import, skrivregler, urval, konton och arkiv. | 57 | 13 |
| 2 | Lön och ekonomi. Börja omedelbart med mottagare och nästa betalning. Anslut till verifierade skrivregler i steg 1. | 117 | 38 |
| 3 | Köp. Kör parallellt med 1 och 2. Stäm av pris, betaltjänst, period, abonnemang och leverans före ny försäljning. | 20 | 4 |
| 4 | Bokslut och skatt. Bygg på avstämda saldon från 1–2. Prova åtkomst från 3 för varje år. | 43 | 19 |
| 5 | Årsredovisning. Modell och regelval kan byggas direkt. Slutprov kräver låst version från 4 och båda köpvägarna. | 24 | 4 |
| 6 | Webb och test. Rätta gränssnitt i varje steg. Slutför gemensamma flöden, tillgänglighet, last och återställning. | 56 | 0 |
| **Summa** | **50 arbeten. Prioritera alla öppna P0 före lägre risk i samma beroendekedja.** | **317** | **78** |

- [ ] Ta först **2.01–2.04** om en lönekörning närmar sig och **2.06, 2.08–2.10** före betalning, krav eller kredit. Starta **1.01, 1.04 och 3.01** parallellt. Förbered omedelbart spärrar för **4.03–4.06 och 5.02–5.04**. Låt aldrig en senare stegsiffra fördröja ett nödvändigt stopp.
- [ ] P0 spärrar berörd leverans. Rätta även P1 som påverkar riktighet, åtkomst, avtal eller möjlighet att slutföra före godkännande. Avgränsade övriga P1 och P2 ska ha ägare, målversion och dokumenterat omprov. Stäng hela planen först när alla rader har prövats. R5 och Å2 kräver utredning med belägg.
- [ ] Läs [regelunderlaget](plan-regler.md) tillsammans med [lön, fakturor och moms](plan-lon-moms.md), [bokslut och skatt](plan-bokslut.md) och [årsredovisning](plan-arsredovisning.md). Krav på handlingar och beräkningar bestäms av bolag, verksamhet och period. Betalformen avgör vad kunden köpt.

## Så arbetar varje agent med kända och nya fel

1. **Ta ett avgränsat arbete.** Ange ansvarig person, granskare, ID, berörda filer och gemensamma beroenden. En person samordnar skrivningar i samma modul eller migrering. Granska aktuell anropskedja och senaste schema. Återskapa felet med syntetiska data och spara förväntat respektive faktiskt resultat.
2. **Rätta grundorsaken.** Skriv ett prov som misslyckas först. Följ samma fall från knapp, API och databas till dokument eller kvittens. Rätta samma fel i syskonflöden. Behåll separata omprov för varje ursprungs-ID, även när en ändring löser flera.
3. **Rätta nytillkomna fel direkt under arbetet.** Sök först efter befintligt ID. Registrera annars exempelvis `NY-20261229-002` med koppling till arbetet, allvar, reproduktion, påverkan, ägare och prov. Gör en liten avgränsad rättning i samma arbetspass, kör om både det nya och det ursprungliga fallet och låt en andra person granska. Följ upp även fynd som en annan agent äger genom direkt överlämning och bekräftat omprov.
4. **Hantera hinder utan att tappa arbetet.** Vid osäker regel, tidigare inlämning, externa pengar eller risk för dataförlust ska agenten säkra omprovet, begränsa följdfelet där det går och ange exakt vilket beslut som återstår. Fortsätt med oberoende rättningar. Skicka inga riktiga krav eller filer och ändra inga kundposter som del av testet.
5. **Visa bevis.** Spara anonymiserad testdata, kodversion, eventuell ny migrering, körkommando, resultat före och efter, avstämning, ansvarig och oberoende granskare. En kodändring får status *Rättad lokalt*. *Verifierad* kräver omprov och granskning. Markera *Avskriven* bara med verifierad förklaring. Driftsättning är ett separat beslut.

**NY-20261229-001 • Rättad lokalt, arbete 3.01.** På sidorna om ångerrätt och prisvillkor angavs att accepterade villkor alltid gäller. Texterna skiljer nu företagsköp från tillämpligt konsumentskydd och förklarar tvingande lag. Tre riktade prov i `tests/unit/public-purchase-terms.test.ts` föll före och passerade efter ändringen. Typkontroll och projektets kodkontroller passerade. Separat juridisk bedömning av faktiskt kundsegment och eventuell ångerfunktion kvarstår. Denna post tillhör inte ursprungsregistret.

## Gemensam teknisk lösning

- [ ] **Databas.** Jämför uppgraderad och ny databas med aktuell tjänstekod. Besluta per saknat fält om kod, schema eller båda ska ändras. Lägg till ny migrering. Prova befintliga värden och övergång mellan versioner. Ändra aldrig historiska driftsatta migreringar.
- [ ] **Bokföring.** Samla bokning i `lib/bookkeeping/engine.ts` och databasfunktioner. PostgreSQL validerar bolag, år, periodlås, balans och att samma affärshändelse bokas högst en gång. Använd `roundOre()` i `lib/money.ts` för belopp och namngivna regler för exempelvis helkronor i skattefält. Särskilj okänt, noll och ej tillämpligt.
- [ ] **Åtkomst.** Använd `resolve_company_access` eller `resolve_company_access_for_user` för bolag, `company_feature_access` för funktion och `requireYearEndAccess` för period. Pröva `sie_import` separat. Frågefel ska ge `database_error` och möjlighet till omförsök. Varje fråga, fil och bakgrundsjobb hör till ett bestämt bolag.
- [ ] **Leverans.** Knyt beställning, jobbförsök, dokumentversion och kvittens till stabila referenser. Skilj på skapat, köat, skickat, mottaget, avvisat och slutligt besked. Spara avbrott, stäm av oklart externt utfall och återuppta samma avsikt. Ett lyckat HTTP-svar räcker inte för att visa Klar.

## Provkedja för båda köpvägarna

1. Skapa två likvärdiga uppsättningar testdata. Kör A med SIE och engångsköp, B med abonnemang och motsvarande bokföring. Jämför period, ingående balans (IB), årets rörelser, utgående balans (UB), kontosaldon, reskontra, tillgångar, anställda och upplysningar. Begär saknade uppgifter som SIE inte innehåller.
2. Kör varje berättigat AB-fall i K2 respektive K3, med och utan revisor och med kalenderår, brutet år och första förlängda år. För enskild firma, prova K1, vanligt årsbokslut och gränsen för årsredovisningsplikt. Fel klassificering eller saknat stöd ska ge begripligt stopp redan före betalning.
3. Kontrollera pris, moms, kvitto och rätt period efter omladdning, ny inloggning, dubbelt försök, sent betalningsbesked, återbetalning, uppsägning och bytt bolag. Prova år som saknas, förra året, nästa år och överlappande period.
4. Utför bokslut, skapa tillämplig handling, läs tillbaka PDF, SIE och skattefiler. Jämför numeriska fakta, text, perioder och beslut i alla tillämpliga format. Unika fil-ID och skapandetider får skilja. Ett fel i en fil ska hindra att hela paketet visas som färdigt.
5. Följ underskrift, beslut, eventuell digital kopia, mottagningsbevis och myndighetens slutstatus. Prova avslag, komplettering och omöppning. Bevara originalet och kräv ny granskning när innehållet ändras. Utför extern validering i respektive testtjänst innan funktionen aktiveras.

**Exempel på avstämning.** AB med intäkt 110 000 kr, ej avdragsgill kostnad 10 000 kr och vald fond 25 000 kr ger 75 000 kr före skatt, 85 000 kr i skatteunderlag, 17 510 kr i skatt och 57 490 kr i årsresultat i referensfallet BS03. Kräv samma belopp efter godkännande och omtag i båda köpsätten.

## Matris för försäljning och leverans

| Kundens läge | Vad som ska hända |
|---|---|
| Engångsköp för specifikt år | Kunden ser start- och slutdag, pris, tidsgräns, bokslutsstöd, handling och exportformat. Ett saknat år ska kunna anges före betalning. Köpt period ska nås igen utan ny debitering. |
| Abonnemang med motsvarande funktion | Visa att funktionen ingår. En extra rätt efter uppsägning får bara säljas när mervärde, pris och varaktighet framgår och kunden väljer den. |
| Abonnemang utan funktionen | Visa aktuellt pris och valbar separat rätt. Bevara andra delar av abonnemanget vid köp, återbetalning eller misslyckat byte. |
| Utgången rätt eller återbetalat köp | Visa verkligt giltighetsdatum, separat arkivåtkomst och möjligt omköp. Bevara historik och beakta andra giltiga rättigheter. |
| Oklar betalning eller kvarstående fel | Visa kontroll pågår eller ange fel med nästa steg. Jämför mot betaltjänstens besked före ny betalning. Upprepa aldrig en oklar debitering. |
| Leverans utan inlämning | Ange vilka filer kunden får och vad som återstår. Sälj inte automatisk inlämning, underskrift eller registrering utan verifierad kanal och uttryckligt uppdrag. |

## Historiska fel och driftsättning

- [ ] Skapa en avstämningslista per berört bolag, period, post och extern referens. Klassificera utkast, bokfört, betalt, signerat, inlämnat och registrerat var för sig. Beräkna eventuell skillnad i läskopia. Ett laboratoriefall är ingen bekräftelse på att kunden drabbats.
- [ ] Låt behörig ekonom godkänna rättelsemetod, belopp, datum och följdposter. Bevara bokförda original. Använd spårbar vändning eller rättelse, kredit, korrigerad deklaration eller separat hantering av redan inlämnad årsredovisning efter bedömning. Stäm av nästa IB, reskontra och filhistorik igen. Spara vem som beslutat.
- [ ] Kör riktade tester, `npm run typecheck` och `npm run check:guards`. Kör vid gemensamma ändringar hela `npm test`, `npm run build` och tillämpliga `npm run test:pg` i isolerad testdatabas. Prova nyinstallation och uppgradering, UTC och Europe/Stockholm. Utred tidszonsfallen F08 och sidbrytning R6 utan att försvaga kontrollerna.
- [ ] Prova inventeringens 1 801 knappförekomster, 306 övriga reglage och länkmål mot aktuell version. Lägg till nytillkomna. Kontrollera ägare, läsare, byrå, kund och administratör på mobil och dator. Verifiera slutresultat och återgång även vid avbrott. Redovisa blockerade test separat.
- [ ] **Föreslaget prestandamål.** Mät samma 250-användarlast, stora register och 200 bolagsbyten i tre upprepade prov. Sikta på p95 högst 2 sekunder för vanliga listor och 3 sekunder för bolagsbyte, inga bortfall, ingen felaktig summering och ingen försämring för export. Jämför med tidigare 9,21–9,25 sekunder för fyra listor och 15,78 för kundbolag. Dokumentera maskin, datamängd och samtidiga skrivningar.
- [ ] **Släpp per funktion.** Kräv noll öppna stoppande fel i hela dess beroendekedja, alla obligatoriska omprov, godkänd extern testkvittens där den behövs, ansvarig ekonom eller jurist för regelval och godkänt återställningsprov. Börja med begränsad utrullning efter beslut. Följ upp efter första körningen, efter ett dygn och efter första periodskiftet.
- [ ] Vid fel mottagare, dubblering, saknad bokning, oförklarat belopp eller felaktig slutstatus, pausa berörda jobb. Återgå till kompatibel appversion eller inför korrigerande migrering. Stäm av pågående externa händelser innan något skickas om. Bevara journal och kvittenser.
