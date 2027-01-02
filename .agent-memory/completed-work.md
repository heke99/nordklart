# Slutfört arbete

## 2027-01-02 — kassans betalningsbesked

Kundvyn och kassan kräver samma Stripe-inställningar före reservation. Även begränsade testnycklar identifieras som test. Prisvyn skiljer på länkade prisversioner och kassans inställningar.

## 2027-01-02 — omprov av 54 bokslutsfynd

SIE-kontroller vid läsning, byte, låsning och återexport. Avstämning av skatt, fonder, underskott och resultatdisposition i AB. Samordnad K1- och NE-kontroll av tillgångar, andelar, räntefördelning och avgifter. Årsredovisning med avstämd notinformation, förvaltningsberättelse och klassificering i PDF och K2-iXBRL. Migrering 617 korrigerar även 115 BAS-standardkoder i databasen.

## 2027-01-01 — granskad NE och K3 som PDF

Sparad NE med beräkning R12–R48, övriga uppgifter och slutlig SRU. K3 har egna kontroller, jämförelser, noter, skatteavstämning och PDF-arkiv. Utökad kontroll av migrationskvitton för 612 och 613. Höll ihop notrubrik och inledning även vid sidbrytning i K3.

## 2027-01-01 — bokslut och digitala underlag

Rättade SIE och manuell IB, skatteförslag med bokad skatt och fonder, egenavgiftsprognos, signatärroller samt rapportval och SRU-kontroller. Visar INK2 1.1 och 1.2 separat och NE:s balans. Utkast raderar inte längre projektets kontrollpunkter. Lagt till svensk arbetsgång och primärkällor. Se docs/audits/system/bokslut-digital-2027.md.

## 2027-01-01 — efter PR 31

Rättat periodlängd och restvärdesgränser, bokförda avskrivningar och nyttjandetider i K3, fakturarader och moms, rekommenderad prisplan, datumval vid engångsköp och samtidiga Stripe-försök. Uppdaterat Node-bilden, Next och Sharp efter Docker-körning 53031449350. Tog bort anslutningssträngen från utskrifterna vid start av databastest.

## 2026-12-31 — omprov till och med b0974a12

Å1. Svensk standardregistrering aktiverad enbart i Stripe-testkontot. Alla 15 testpriser gav 25 procent moms. Samtliga 20 fakturaförhandsvisningar stämde på öret. Direktleverans och retur till en isolerad Nordklart-installation återstår.

## 2026-12-31 — omprov till och med 3cf51707

Å1. Migrering 612 avvisar fakturor och kassor med motstridiga uppgifter om bolag, kund eller abonnemang. En faktura för fel abonnemang gav tidigare HTTP 200 vid slutförd tilläggskassa. Efter rättningen förblir reservationen öppen utan tilläggsåtkomst. Direktprovet mot Stripe återstår.

## 2026-12-31 — omprov till och med 112240a8

Å1. Migrering 611 avvisar valutaavvikelser mellan kassa och faktura även vid samtidiga besked. Alla åtta tillägg och engångsköpet är provade lokalt med syntetisk moms. Stripe Tax visade not_collecting för samtliga 15 testpriser. Direktprovet återstår.

## 2026-12-31 — omprov till och med de2563d1

F17 lokalt verifierat. Efter begränsning av Auth i testmiljön klarade 4 000 läsningar innehållskontrollen. P95 för 250 samtidiga kundlistor med migrering 610 var 1 389–1 628 ms. Vid samtidig bokföring klarades 968 läsningar och fyra omförsök efter ändrad SIE-export. Å1 har rättad beloppskontroll och spärr för fel vid förnyelse. Direktprov mot Stripe återstår.

## 2026-12-31 — omprov till och med 8cf7a980

F17 i PR 31. Migrering 609 minskade antalet REST-anrop per kundlista från tio till sju. Vid 250 samtidiga kundlistor sjönk medianen av p95 från 2 322,5 till 1 998 ms. Två av fyra faser överskred två sekunder. Å1 kräver fortfarande direktprov i testmiljö.

## 2026-12-31 — omprov till och med b355579d

Å1 och KÖP-5 i PR 31. Kontrollerar nollköp och kräver bekräftad stängning av rätt obetalda kassa. F17 samlar tre menyläsningar. P95 sjönk från 2 537 till 2 406,5 ms vid 250 samtidiga kundlistor. Återanvändning av anslutningar räckte inte för att nå två sekunder.

## 2026-12-31 — omprov till och med 866be068

Å1, BET-3 och BET-4 i PR 31. Kontrollerar att ett nytt basabonnemang är aktivt eller i provperiod före bytet. F17 fick en samlad läsning av bolagsval, behörighet och språk. P95 sjönk från 2 771 till 2 400 ms vid 250 samtidiga kundlistor. Den summerade SQL-tiden steg med 10 procent.

## 2026-12-31 — omprov till och med 91f5a752

Å1 och BET-4 i PR 31. Webhooken verifierar att rätt abonnemang har avslutats även vid förlorat svar. F17 fick en gemensam medlemskontroll per villkor. P95 sjönk från 2 834,5 till 2 518 ms vid 250 samtidiga kundlistor.

## 2026-12-31 — omprov till och med 912b6398

F17 i PR 31. Samlade företagsuppgifter på kundlistan. 4 000 läsningar, 13 anrop per kundlista mot tidigare 16. P95 sjönk från 2,95 till 2,54 sekunder. Alla läsningar godkända efter 33 misslyckade vid lägre anslutningsgräns.

## 2026-12-31 — omprov till och med f18b9280

F70 lokalt verifierat. 2 904 läsningar, 60 godkända blandade listmätningar på appmaskinen och 24 korrekta byten. Sex styrmätningar över två sekunder. F17 fick 12 korrekta SIE-filer efter avbrott vid bokning i 2025 respektive 2026. 250 samtidiga kundlistor återstår.

## 2026-12-31 — omprov till och med cfa8d8ed

F17 och F70. En respektive sex processer i test med åtta virtuella processorer. 5 000 godkända läsningar. Medianen för p95 vid 250 kundlistor sjönk från 5,96 till 2,94 sekunder. 20 av 20 blandade listmätningar med sex processer klarade två sekunder utan samtidig bokföring.

## 2026-12-31 — omprov till och med c373aea6

F17 och F70. Migrering 604 samlar profil, team och plattformsmeny. 5 000 korrekta läsningar. Kundlistan använder 16 REST-anrop mot 18 tidigare. Två extra mätningar gav p95 5,72–6,02 sekunder mellan utskick och HTTP-hanterare. Å1 fortsatt utan skatteregistrering och mottagare i test.

## 2026-12-31 — omprov till och med 5c9bb550

F17 och F70. Migrering 603 väljer ut åtta menyfunktioner samt sidans eventuella extra krav. Alla 4 000 läsningar godkända. Vid 250 kundlistor var medianen för p95 6,90 sekunder. Å1 saknar fortsatt direkt mottagare och skatteregistrering i test.

## 2026-12-31 — omprov till och med dccb8e44

F17 och F70. Rollkontroll per frågedel i migrering 602. Alla 4 000 läsningar godkända och SQL-tid 32 procent kortare vid 250 kundlistor. Medianen för p95 steg från 6,77 till 6,95 sekunder. Båda fynden kvarstår.

## 2026-12-31 — omprov till och med 527007cf

F17 och F70. 6 156 kompletta läsningar, 36 korrekta byten, 18 stoppade exporter och 18 korrekta filer vid manuella omförsök. Vid 250 samtidiga konton och bokföring klarade inga listor tvåsekundersmålet med en eller två approcesser. Inloggning och Chromium låg på appmaskinen. Separat maskin startade läsningar.

## 2026-12-31 — omprov till och med 77d7f64e

F09 verifierat på två separata testmaskiner. Samtliga 18 delserier klarade hälsomålet på 500 ms. Blandad last med 50 användare och två företag gav som högst p95 388,40 ms för hela hälsokontrollen.

## 2026-12-31 — omprov till och med 43be228f

Å1. VIES bekräftade Trafexa Nordic AB och bolagets momsnummer för EU-handel. Kontrollbelopp för svensk företagskund med 25 procent moms finns för 15 testpriser. Produktklassning och externt slutprov återstår.

## 2026-12-31 — omprov till och med 23a0befc

Å1. Sex abonnemang provade från kassan till den första betalda fakturan efter provperioden i lokal PostgreSQL. Händelserna är syntetiska. Externt slutprov återstår.

## 2026-12-31 — omprov till och med dca858c7

F09, F17 och F70. Rätt bolag i 600 byten och 12 vid blandad last. P95 klarades för två konsulter men överskreds vid blandad last. Sex korrekta SIE-filer efter omförsök. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 12bae3a2

Å1 och F70. Webhook och migrering 601 stoppar ofullständiga belopp även för äldre kassasessioner. Anslutningsfel mätta separat för kundlistan i lokal testmiljö. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med a3a063f2

F17 och F70. Migrering 600 räknar synlig kundhistorik per byrå i samma fråga som raderna. Tidigare exakt räkning kvar som standard efter 4 800 svar. Den nya frågan sparar SQL-tid men gav längre väntan vid hög last. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med b3d1c54b

Å1. Okänd moms efter rabatt skiljs från bekräftad nollmoms. Migrering 598 och 599 hindrar att senare besked raderar bekräftade belopp på betalda fakturor. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 011abc4a

Migrering 597 samlar sju aktivitetskontroller på startsidan i en fråga med reservväg. Företagsbyten, kundlistor och SIE-filer omprovade med samtidig bokföring. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 5fe99fdb

Migrering 596 kompletterar saknad kund på fakturor för bekräftat abonnemang och kundprofil. SIE-avvikelsen återskapades i felsökningsgränssnittet. Filen var korrekt i omprovet. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 086030c9

SIE-nedladdning i Chromium vid samtidig bokföring. Separat hantering av andra konflikter än ändrad bokföring. Migrering 595 kompletterar saknad abonnemangskoppling på fakturor efter ett senare matchande besked. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 6e905150

Hela köphistoriken och perioderna kontrolleras före köpbeslut. Startsidan hämtar antal och matchningsförslag samtidigt. SIE-export under samtidig bokföring provades i separat databaskopia. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 172d97cc

Fakturavyn visar nu även äldre fakturor och sorterar odaterade sist. 82 syntetiska fakturor i två företag provades i PostgreSQL. Startförsening redovisas separat vid blandad last med klient och server på olika kärnor. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med f72ef920

Kundlistan mättes med växlande räknemetod i samma testbygge. Rätt knapp och företags-id kontrollerades för varje kund. Köphistoriken visar återbetalade belopp. Alla 15 testpriser stämmer med katalogen men kopplingar saknas. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 890acdcd

Migrering 594 räknar och läser aktiva kunder i samma fråga för en byrå. SQL-medianen med 100 kunder sjönk från 48 till 26 ms. Betalningshistoriken skiljer läsfel från tomt resultat och visar tvister och återbetalningsbesked. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 2ba9cdd5

Migrering 593 återanvänder företagslistan för registerläsningar. Kundlistans SQL-median med 100 kunder sjönk från 49 till 24 ms. Bolagsväljaren skickar färre fält. Äldre betalningsreturer stäms av mot sparat utfall. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 3b10348d

Kassa och betalportal stoppar avvikande bolagsval. Parallella uppslag i kundlistan provades och togs bort efter mätning. Två ytterligare klienter för tjänsteanrop lämnar inga kvarvarande sessionstimers i proven. Inga av 15 aktiva prisversioner har prisreferens. F09, F17 och F70 behöver separat lastvärd och driftslik testdatabas.

## 2026-12-31 — omprov till och med 0dd7faf4

Hälsokontrollen lämnar inga nya sessionstimers efter tre hämtningar. Migrering 592 tillför en förseningsindikator för kundlistan. SQL-medianen i testet med 100 kunder sjönk från 101 till 59 ms. F09, F17 och F70 behöver fortfarande en separat lastvärd och driftslik testdatabas.

## 2026-12-31 — omprov till och med a018daff

Kundlistan delar den dekorativa pilen mellan knapparna. HTML för 100 kunder minskade med 29 900 byte. Tre jämförelser med 250 användare per version och nya prov av val, export och hälsa. F09, F17 och F70 behöver fortfarande en separat lastvärd och driftslik testdatabas.

## 2026-12-31 — omprov till och med 868950e9

Å3 och Å4 är lokalt verifierade för de prövade fallen enligt 5.01 efter förnyade prov och oberoende kodgranskning. Företagsspecifik bedömning kvarstår. Å4 stoppar ofullständiga moderföretagsnoter och motstridiga uppgifter om föregående K2-slutversion. Å1 saknar fortfarande prisbindningar. F17 gav sex fullständiga nedladdningar efter avbrott, 111 570 poster vardera.

## 2026-12-31 — omprov till och med d2ee5d80

Å1 i PR 31. Utgångna länkar vid prisbyte kontrolleras mot ursprungligt pris före nytt köp. Å4 har upplysning om övergång till K2 i båda köpvägarna. F17 hämtar härledd ingående balans i en fråga. Två prov som gav 350 av 351 konton före rättningen ger nu samtliga konton. Sex SIE-filer var identiska.

## 2026-12-31 — omprov till och med 5346da57

Å1 i PR 31. Alla åtta tillägg omprovade med simulerad Stripe-leverans. Samtidiga reservationer för samma tillägg stoppas och avslutade kapacitetsköp tillåter påfyllning. Å4 skiljer tredje räkenskapsåret från en ofullständig fyraårsöversikt vid slutlig export. F70 hämtar vald arbetsyta och behörighet i en gemensam fråga. Med två konsulter klarade 12 av 12 byten tre sekunder. Vid blandad last klarade 0 av 12 målet. F09 och F17 kvarstår.

## 2026-12-31 — omprov till och med 65140b67

Å1 i PR 31. Alla sju grundplaner provade lokalt från prispublicering via kassa och simulerat Stripe-besked till aktivering. Å3 visar en kontrollupplysning vid avvikande koncernunderlag. Å4 kräver synlig kommentar även när avrundning döljer en ändring över 30 procent. Arbetslistan räknade 1 001 dokument i ett anrop. F70 gav 11 av 12 byten inom tre sekunder med två konsulter och 0 av 12 under blandad last. F09 och F17 kvarstår.

## 2026-12-31 — omprov till och med f0b0481f

Å1 och Å4 i PR 31. Stopp för prisvalutor med oförenlig beloppsskala och glapp eller överlapp i K2:s flerårsöversikt. Banksaldot kräver fullständiga SEK-uppgifter och bokförda transaktioner med ogiltiga belopp stoppas före import. F70 delar period och kontoplan inom sidladdningen. 0 av tolv byten klarade tre sekunder. F09 och F17 gav 90 korrekta hälsosvar och sex korrekta SIE-filer.

## 2026-12-31 — omprov till och med ee177081

F70 i PR 31. Bolagsbyte gör fyra anrop i stället för sex. Menyn kan laddas medan kundlistan hämtas och startsidan slipper en extra summering samt visar 0 kr för tomma månader. Sex avbrottsprov godkända. Tolv korrekta byten men inget inom tre sekunder. F17 gav 252 korrekta registerläsningar och sex korrekta SIE-filer. F09 gav 90 korrekta svar men P95 före byte var 666 ms.

## 2026-12-31 — omprov till och med b96b33d3

F17 i PR 31. Migrering 587 låter PostgreSQL återanvända bolagslistan vid läsning av verifikationsrader. 300 381 oförändrade rader. Median för SIE vid blandad last 6 441 ms mot tidigare 12 116 ms. F70 delar medlemsläsningen inom en sidladdning. Inget av tolv byten klarade tre sekunder i det separata databasprovet. F09 gav 90 korrekta hälsosvar men överskred tidsmålet före byten.

## 2026-12-31 — omprov till och med 9374f1c4

F70 och F17 i PR 31. Fortsätt till arbetsytan efter sparat bolagsval utan en ny skrivning. Sena flikkontroller avbryts. SIE-exportens kontroll av ändrade ingående saldon omfattar nu fel under sidläsningen. F09, F17 och F70 mättes tillsammans med 50 inloggade användare lokalt.

## 2026-12-31 — omprov till och med aacfdac3

Å1 i PR 31. Bankgiro som inväntar leverantören ska inte köpas igen. Nio lokala köpfall täcker alla sex grundabonnemang och åtta tillägg. Å3 bevarar decimaltecken vid tangentbordsinmatning. Å4 visar avstämning för ingående tillgångar separat i PDF och iXBRL.

## 2026-12-31 — omprov till och med 752635dd

Å1 i PR 31. Alla 15 testpriser stämde. Stripe tog inte ut moms i de 20 fakturaförhandsvisningarna. Två testabonnemang avslutades. Lokal uppspelning gav rätt användargräns. Å3 förklarar omräkning till tolv månader. Å4 visar avrundningsdifferens i tillgångsnoten för PDF och iXBRL och bevarar kontrollen på öresnivå.

## 2026-12-31 — omprov till och med 6fa9039a

KÖP-6 lokalt verifierad i PR 31. Två betalda kassor och en återbetalning i Stripe-testläge. Händelserna gav samma saldo och ett aktivt köp vid lokal omvänd uppspelning. 586 rättar äldre misslyckanden efter ny återbetalning. Å3 kräver komplettering vid motstridig koncernstorlek före eliminering. Å1 har fortsatt köpstopp.

## 2026-12-31 — omprov till och med ee545363

Å1, Å4, BET-8, KÖP-6, F17 och F70 i PR 31. Valutakontroll i kassan och fakturauppslag efter Stripe Basil. Sparade jämförelsedatum och tydligare perioder för K2. Kontroll av byråkundantal per grupp. SIE-knappen visar väntan och fel. Bankimport visar fel vid bekräftelse och rensar kolumnval för nästa fil.

## 2026-12-31 — omprov till och med f76aef5c

Å1, F09, F17 och F70 i PR 31. SIE hämtar nycklar före avgränsade detaljfrågor och kontrollerar identitet och nummer. Företagsprofil delas under en rendering. Hälsa och priser har tidsgräns även om avbrott ignoreras.

## 2026-12-31 — omprov till och med b81599be

Å4 i PR 31. Aktiekapital, förfall efter fem år och resultatdisposition visas i hela kronor. Ett tidigare genererat förslag som avviker från det godkända stoppas vid slutexport. Den aktuella texten kan jämföras och väljas före sparning. Stripe saknar testleverans och Railway visar bara produktion.

## 2026-12-31 — omprov till och med c893be7e

F17, Å3, Å4 och KÖP-6 i PR 31. Översikten räknar kundfordringar över flera sidor och skiljer förfallna belopp från samtliga obetalda. Koncernens personalunderlag jämförs med moderbolagets. K2-noten bevarar ören och kontrolleras mot båda årens belopp. Försenade Stripe-besked om en misslyckad återbetalning hanteras i ny migrering.

## 2026-12-31 — omprov till och med 2b4e90ae

Å4 i PR 31. Bokslut stoppas när tidigare saldon annars skulle utelämnas vid stängning. Avstämningar räknar överförda saldon en gång. Omföring utan utdelning provades i Chromium med engångsköp och abonnemang mot lokal PostgreSQL.

## 2026-12-31 — omprov till och med 49424151

Å4 i PR 31. Bokslutet erbjuder granskning och bekräftelse av en omföring mellan 2099 och 2098 vid verifierad ingående balans. Vinst och förlust provades med engångsköp och abonnemang. Samtidiga försök gav en enda bokning.

## 2026-12-31 — omprov till och med 45c7ebc0

Å4 och F17 i PR 31. Stängning stoppas när ingående resultat ligger kvar på 2099 i provade AB-perioder. K2 jämför tillgängliga ören före avrundning. En sen bokföring stoppade SIE-exporten och ett nytt försök gav alla 365 rader.

## 2026-12-30 — omprov till och med ac5e1a4d

Å4, KÖP-6, F17 och F70 i PR 31. Historisk avstämning kontrolleras på öret. K2 kan återanvända en verifierad bokförd omföring. Bekräftad full återbetalning av extraköp kvitteras. Sen kontoändring stoppar SIE-export. Alla 282 listläsningar klarades. Inget av tolv företagsbyten nådde tre sekunder.

## 2026-12-30 — omprov till och med 6a1dd735

R3, Å3, Å4, F09, F17 och F70. Årsredovisningens uppgifter om eget kapital första året och saknade kontonamn vid SIE-export och återimport. Förhämtningar vid byte mätta i två webbläsare. Lokalt lastprov med en och tre serverprocesser.

## 2026-12-30 — omprov till och med 2023782e

Å3, Å4, F09, F17 och F70. K2-kontroll av jämförelsetal för första året, nya prov av SIE vid ändring, avbrutna företagsbyten och sex förenklade uppslag på startsidan. Ny lokal lastmätning vid en, tio och 50 samtidiga användare.

## 2026-12-30 — omprov till och med 6314f0af

Å1, KÖP-6 och R3. Migration 580 hindrar en äldre kassalänk från att ersätta ett senare abonnemang. Den måste vara installerad före appen i testmiljön. Migration 579 skyddar bekräftad betalningsstatus och särredovisar tidpunkten för lyckad återbetalning. Nya kontroller för kassa, planbyte, uppsägning, tillägg och omleverans av Stripe-händelser. Sju testpriser jämförda och åtta tillägg provade lokalt.

## 2026-12-30 — omprov till och med 2c509884

Å3 och Å4. Likvidation per årsredovisning visas i PDF och iXBRL vid ja. Ett obesvarat besked eller ja spärrar ny slutversion. Vid likvidation erbjuder Nordklart bara utkast och upplyser om detta före köp. Migration 578 provad lokalt.

## 2026-12-30 — omprov till och med d845b03a

Å3 och Å4. Engångsköp använder sparat regelverk och köpstatus vid samma manuella datum. Soliditet avrundas med heltalsberäkning. PDF och iXBRL har provats med jämförelseår, företagsuppgifter, kontrollbalansräkning och fritext med radbrytningar.

## 2026-12-30 — omprov till och med b7e4ad20

F70 och F17. Bolagsval och åtkomst läses parallellt vid kundbyte och på startsidan när webbläsaren har ett bolags-ID. Databasens val avgör. Två räknare delas inom en serverrendering och kontrollen av om det finns bokförda verifikationer hämtar högst ett ID.

## 2026-12-30 — omprov till och med b49e54f6

F17 och F70. SIE tar med använda inaktiverade konton, kostnadsställen och projekt. Jämförelseårets resultat läses parallellt med ingående balans. Komplett export mätt med 100 000 verifikationer föregående år och vid samtidiga kundbyten.

## 2026-12-30 — omprov till och med c827ade9

Å2 är lokalt verifierad. Skattekontrollen ensam gav differens när förberedd justering räknades in. Den andra feltypen gäller funktionsuppslag vid valutaomvärdering. För R3 stoppar migreringsverktyget automatisk körning vid luckor. Alla 493 registrerade kontrollsummor matchar.

## 2026-12-30 — omprov till och med ad3ecded

Å2, Å3 och Å4. Bekräftat bokslut behåller sin status vid avbruten läsning. Avvikande antal anställda för samma koncern och år kräver avstämning. Årsrubriker upprepas på följande PDF-sidor. Omföring, tillskott, återbetalning och flera utdelningar rättade i iXBRL.

## 2026-12-30 — omprov till och med 162f7d7f

Å1 och KÖP-6. Befintlig bokföringsåtkomst kontrolleras på nytt vid köp. Öppna länkar med ofullständiga momsvillkor lämnas inte tillbaka. Avtalspris och moms visas även när kassan spärrats. Sena återbetalningsbesked prövades mot nytt köp.

## 2026-12-30 — omprov till och med b9a18f50

F70 och F17. Osäkra läsningar stoppas innan ett standardbolag kan ersätta ett sparat val. En samtidig ändring skyddas med villkor vid skrivningen. Kundlistan läser menyuppgifter parallellt med inställningar. Klassificerade fel vid sparande kan jämföras med lokala gatewaytider.

## 2026-12-30 — omprov till och med c4645934

F70 och F17. Osäkert svar vid kundbyte följs av en läsning av den sparade preferensen. Ingen automatisk upprepning av skrivningen. Bolagsval mäts med separata tider för sex lokala anrop och samma läsbelastning i båda riktningarna.

## 2026-12-30 — omprov till och med e523c421

Å4 har nya kontroller av resultatdisposition i PDF och iXBRL. Sparade belopp stäms av i ören, fri överkursfond särredovisas och tomt styrelseförslag stoppar slutversion. R3 har nio matchande kontrollsummor för tio utvalda filer och en kvarstående lucka. Lokalt registerprov återskapade textavvikelsen med tre ändrade XML-element.

## 2026-12-30 — omprov till och med f2484bfd

Å3 har utökat omprov i båda köpsätten. K2-bedömningen går att hämta före köp. Engångskassan sparar årets beslut på reservationen utan ekonomiska svar. En äldre version utan årsval eller byte av regelverk i årsredovisningen kräver ny bekräftelse.

## 2026-12-30 — omprov till och med 710b1e94

R5 är lokalt verifierad som utredning i arbete 6.05. Tre mätfönster omfattade 37 138 anrop på översta nivån och inga nya temporära databasbyte. Inget underlag för index- eller minnesändring. Driftens historiska skrivningar är inte förklarade. F17 och F70 har tider för både bolagsval och startsida. Å1 saknar fortfarande sju prisreferenser. Å4 har utökad kontroll av PDF och iXBRL för två år och båda köpformerna.

## 2026-12-30 — omprov till och med e38d5894

Å1 och KÖP-6 begränsar nya tilläggslänkar vid periodslut. Å2 har kontroller av kvittenser för stängning och återöppning. Å3 hindrar att belopp jämförs med fel gränsvärden när koncernens beräkningsmetod ändras. Å4 behåller saknade jämförelseår i rätt kolumn och avrundar negativ soliditet konsekvent.

## 2026-12-30 — omprov till och med 8de36b6e

F17 skiljer tillfälliga läsfel från databasundantag för kontoplan, verifikationer och leverantörsfakturor. För F70 delar kundlistan och båda layouterna medlemsuppslag inom samma sidvisning. Det går att försöka igen när byråuppgifter saknas på grund av fel. Fördröjda och avbrutna byten mäts per steg utan kunduppgifter.

## 2026-12-30 — omprov till och med 65b88689

F17 och F70 har omprov av avbrutna användaruppslag och tjänsteläsningar. SIE och bokslut skiljer ofullständigt besked från saknad åtkomst. Å1 och KÖP-6 följer upp öppna tilläggslänkar. Trafexa Nordic AB i testläge hade sju matchande priser, sju obetalda kassor och inga registreringar i Stripe Tax. Å4 har lokala omprov av noter vid nollsummeringar och periodnamn.

## 2026-12-30 — omprov till och med 1c028969

F17 och F70 har lokala omprov av kundval utan omrendering av listan. Å1 förtydligar befintligt och kommande pris, planbyte, provtid och uppsägning. Å4 kontrollerar jämförelseperioden även när motposter ger noll i netto.

## 2026-12-30 — omprov till och med e66a1055

F17 och F70 har lokala omprov av sidomeny, kundbyten och startsidans rapporter. Å1 visar provtid och moms enligt beställningen och förklarar köpstopp. Å3 tar hänsyn till frivillig revision och kräver en avgjord bedömning när ett svar saknas.

## 2026-12-30 — omprov till och med 9d166c7c

F17 och F70 stämmer av kundkopplingar mellan två läsningar och delar uppslag inom en och samma rendering. Å3 frågar efter historik vid direkt K3-val. Å4 har skärpt K3-kontroll av historik och jämförelsetal. KÖP-6 och Å1 har omprov av dubbla betalningar, delåterbetalningar och köpstopp med migration 577.

## 2026-12-30 — omprov till och med 0fefca89

F17 och F70 har separata frågor för ett och flera bolag samt entydig sortering efter migration 576. 50 203 rader stämde före och efter. Å4 och F65 följer avskrivningar, vändningar och ersättningar från rapport till försäljning med migration 574. Å1 och KÖP-6 har omprov av förhandsbesked, rabatter och misslyckad momsberäkning.

## 2026-12-30 — omprov till och med 559362cf

Å1 och KÖP-6 stämmer av nya kassasessioner mot erbjudna belopp och provtid med migration 572. Å4 prövar omsättning före avrundning och hämtar avskrivningar från planer med bokförda verifikat. F17 och F70 har omförsök vid två läsuppslag och separata kontroller av tabell och väljare. Å2 och R3 har ny dokumentation av versionshistoriken.

## 2026-12-30 — omprov till och med 3859e7a2

Å3 läser sparat regelverk per år före företagsstandarden. Å4 har nya öreskontroller och versionsmärkt K2-beräkning. Å1 visar samma belopp och valuta i prislista och registrering. Migration 571 för KÖP-6 bevarar ett senare köp vid korrigering av en äldre betalning. F17 och F70 har mindre svarsdata och omprov av kundbyten under samtidig last. Företagsformen i layouten kommer från företagsregistret även om inställningar saknas.

## 2026-12-30 — omprov till och med 440ae04

F140 och F06 lokalt verifierade. Vyn för underskrift skiljer äldre och pågående bekräftelser från giltiga. Kommunlistan avvisar bland annat upprepade sidor och fel år. Å3 har en valfri prövning inför abonnemang. F17 och F70 har färre företagsfrågor, rättad synkronisering mellan flikar och inloggade omprov mot SQL.

## 2026-12-30 — omprov till och med 6ef7519

F05 lokalt verifierat med omprov av kundändring och återläsning. Sen VIES-kontroll stoppas. Å4 har rättad K3-översikt och stopp vid otillräckliga jämförelsetal. KÖP-6 räknar inte obetalda beställningar som mottagna belopp. Revisionsloggen för Å2 visar en förberedd justering som träffar skattekontrollen.

## 2026-12-30 — omprov till och med 1c5f654

Å3 kontrollerar även tidigare år utan länk. B7 och D2 klarade ursprungsfallen lokalt. KÖP-6 gav en behörighet vid dubbelköp med omvänd händelseordning. F09 isolerade upprepade tidsgränsfel vid blandad last. Språktexter levereras nu i cachebar klientkod.

## 2026-12-30 — omprov till och med 7f43570

F100, L1 och F101 verifierades från löneunderlag till fil eller spärr i Chromium. KÖP-8 visar avtalsperiod och misslyckad begäran. R4 validerades lokalt och äldre underhållskod lämnar nu periodregler orörda. Å4 skiljer händelser efter balansdagen från händelser under året i PDF och iXBRL.

## 2026-12-30 — omprov till och med 6eda49a

Å3 kontrollerar årsval i båda köpsätten. D2 kräver att Bolagsverkets kontrollsvar och kvittens hör till rätt företag och handling. B7 stämmer av R28 mot årets upphovsmannaintäkt och två jämförelseår. R32 och R46 har fler gränsprov.

## 2026-12-30 — omprov till och med bac9c72

R2 har fått omprov med saknad frist och sen AGI-kvittens i migration 569. B8 har fått omprov av separat daterad K1-utskrift. Båda är lokalt verifierade. Å1 och KÖP-8 använder produktens momsval i nya prisutkast, beräknar bruttopris och stämmer av rapporterat netto efter rabatt. Migration 570 gäller nya obundna utkast. Å3 har rättad prövning av första året och K3-information. F17 och F70 hämtar hela listor vid lägre sidgräns. F05 kontrollerar 36 beslut mot PostgreSQL.

## 2026-12-30 — omprov till och med 0b660a1

F100 och L1 stämmer av förmåner per AGI-ruta och mottagare. B7 och B8 kontrollerar avdrag, tecken, ören och samtliga bokslutsrader. D2 skiljer en separat revisionsberättelse från årsredovisningen. Å1 och KÖP-8 jämför Stripe-priset med vald plan före köp och byte.

## 2026-12-30 — omprov till och med 2e68b10

F06 stämmer av skattekontot även efter korta svar och använder svensk midnatt. Migration 568 skyddar mot dubbelkoppling. F17 räknar även konteringsrader i SIE, F70 läser hela bolagslistan och F111 delar kontovalet och F127/F142 tar bort dubbla momsrapporter efter rättelse. Å3, Å4 och F140 förtydligar K3, stoppar motstridig historik och skiljer intyget från utkast. KÖP-8 stoppar fel period vid sen uppsägning. Alla 317 fynd har spårbara filhänvisningar i båda beviskolumnerna.

## 2026-12-30 — omprov till och med 0201b81

F17 och F70 stämmer av sidantal och unika nycklar för register, arkiv och byråkö. F09 avbryter ett fastnat databasprov efter två sekunder. R3 har tidslinje för enskild referens och lokalt återspelade migreringar. R5 skiljer själva mätningens temporära block från övriga frågor.

## 2026-12-30 — omprov till och med 035ed1b

F140 stoppar felaktiga intyg i årsredovisningens PDF. F101 och F100 har gemensam bankdagskontroll för lönefiler. F05 kopplar VIES-svar till aktuellt nummer och kontrollerar föregående verifieringstidpunkt. F06 hanterar avstängd momsanslutning och ofullständigt skattekonto efter omförsök.

## 2026-12-30 — omprov till och med 37bb351

Å1 och KÖP-8 har två lokala databasprov av sju prisutkast, med återlästa Stripe-testreferenser och med syntetiska referenser. Båda rullades tillbaka. Kassa och betalningsvy kontrollerar nu provtid på versionen, pris och produktens momskod. Å4 har skärpt avstämning av årets K2-rader mot PDF och rättad nolla i iXBRL. B8 kontrollerar nollställning per konto, läser om K1 vid utskrift och märker direktutskrift som utkast.

## 2026-12-30 — omprov till och med 70171b7

Bokslut Å2 ger nu rätt besked om differens efter bekräftat SIE-saldo och sparar kända kontrollkoder vid stopp. Det äldre valutafelet gick att återskapa även utan valutaposter. Den nuvarande funktionen klarade samma prov. D2 skiljer på uppladdning, avisering och bekräftad status. F100, F101, L1 och R2 omfattar rätt svensk bankfilsdag, beloppskontroll, rättelser och val av AGI-kvitto. KÖP-6 och KÖP-8 hanterar enskild återbetalning och begär omleverans av identifierbar faktura när företagskoppling saknas. Läsprov för Å1, R3 och R4 gav nya belägg. Å1 har nu sju separata testpriser och rättad automatisk moms på sessionsnivå. Å3 och B7 har nya kontroller av K2, koncern, R30 och R1/R2. Alla tretton kvarstår för slutprov.

## 2026-12-30 — omprov till och med 8b72dd2

- F07 och F185 är lokalt verifierade för ursprungsfelen. Vid tjänstebortfall finns förklaring och omförsök. Försenade svar byter inte matchningskandidat. Den nya kommunen är inte längre kopplad till den gamlas tabell. Kommunprovet omfattade 1 267 församlingsrader och 290 kommuner. I de fyra skattevyerna kontrollerades 16 uppläsningar från Orca.
- F05 och F06. Rättat förlorad fakturareferens, kunddublett och samtidig ändring av aviseringsval. Momsvalidering godtog tjänstefel och felbesked utan detaljrader. Panel och adapter läser nu samma kontrollresultat. Äldre utkast utan kontrollresultat behöver sparas om före låsning. Stäm av oklar status före nytt försök.
- B7 och B8. Ett öre kunde försvinna och en hel krona visas som noll. Ändrat år, periodlås och bokslutsverifikat kontrolleras på nytt. Ogiltigt datum stoppar K1-utskrift. Stängd vy tar bort utskriftskopian.
- Å4. När två bokslutsdispositioner tog ut varandra kunde K2 iXBRL förlora rader och nothänvisningar som fanns i PDF. Nu prövas även de enskilda raderna och motsvarande fall i åtta balansgrupper, inklusive jämförelseåret.

## 2026-12-30 — omprov till och med ef8fb2c

- F45. De 31 ursprungliga GET-avvikelserna har omprov med dynamiskt genererad klient mot verklig lokal HTTP. Fullständiga svar godkändes och svar utan rätt hölje avvisades. Ekonomiagenten granskade omprovet separat mot 1.07. Det motiverar lokalt verifierad för just detta fynd. Förhandsvisning av verifikationer tar inte längre nummer. Batch, rättelse och återföring har ytterligare kontrollfall.
- F100 och L1. Avkortade personal- och lönerader stoppar visning, förhandsvisning, bokning, AGI och tillämpliga betalningssteg. Tomt utkast kan öppnas. Betalning per person kräver komplett mottagarlista. Utebliven läsning visas med möjlighet till nytt försök.
- B7. Sparat fördelningsbelopp försvann vid underskott. SKV 306 utgåva 18 s. 9 gav efter ändringen 5 930 kr att spara även när avdraget var noll. NE är fortsatt ett utkast.
- D2 och F140. Intygets undertecknare måste matcha handlingen. Förmedling i produktionsgrenen kräver identiska arkiverade och signerade iXBRL-bytes. Osäker kvittens stoppar omförsök. Migration 566 reserverar ett aktivt ärende per bolag, period och miljö före överföring. Databasen avbryter migreringen vid befintliga konflikter. Ingen historik skrevs om.

## 2026-12-29 — omprov till och med ceebebd

- F23 och F216 är lokalt verifierade för de ursprungliga observationerna. Av 250 granskade förekomster hade 184 fått ett namn och 66 var dolda kopior till namngivna väljare. Orca läste 17 rapportnamn via AT-SPI. Mobilmenyn gav även en lång uppläsning. Provet omfattade inte fysisk mobil eller ljudkontroll. F211 tappade fokus vid sparad anteckning i ett webbprov. Efter rättning återgick fokus vid både 390 och 1 280 px.
- F216 och F45. Årsmoms följer valt räkenskapsår till utkast och status. Ändrat underlag kräver ny granskning. Importmoms och negativa belopp ingår i presentationen. Båda reskontrorna använder samma saldodag i lista, detalj och Excel. Fördröjda svar från föregående årsurval ersatte inte de aktuella värdena.
- F125. En samtidighetskontroll gav först 123,45 kr i differens. Vid avkortat svar läses nu alla konton tillsammans via migration 565. För 2 002 konton summerades debet och kredit till vardera 20 158,45 kr. Separata rapportanrop kan fortfarande avse olika tidpunkter.
- F100 och L1. Avgifter räknas per procentsats. Underlag 21 028 kr gav 6 606 kr vid 31,42 procent. Två sådana underlag tillsammans gav 13 213 kr. Ändringen rättar inte historiska bokningar.
- F45. Två lokala lönekörningar avslöjade att API-schemat inte motsvarade bokningen och att förhandsvisningen räknade en extra verifikation vid nollavgift. Efter rättning stämde fem verifikationer mot SQL. Semesterlöneskulden behöll noll procent. Löneunderlag i flera sidor samt ändrade skatter och avgifter kontrollerades separat.

## 2026-12-29 — omprov på 1e3d650

F72 räknar alla delrader i första IB-verifikationen. Provet gav 375,25 före och 575 kr efter rättningen. F71, Å3, B8 och D1 delar datumkontroll. F100 korrigerar OCR till 13 siffror och F101 stoppar utgångna LB-filer. L1, D2 och B7 har ytterligare kontroller av mottagare, händelsenummer och avdrag. F05 bevarar kundfält och aviseringsval. F45 har tolv specificerade rapporter och rätt status vid omförsök.

## 2026-12-29 — omprov på 114212e

F91 skiljer tekniska avbrott från avvisning och bekräftar status utan att upprepa åtgärden. KÖP-8 kontrollerar bytesperiod, provperiod och fakturans utfärdandedag. F17 avbryter exporten vid en sen post som annars kunde tränga undan en rad. F216 varnar för osäkra EU-konton och stoppar CSV respektive XLSX. Bekräfta faktisk kontoplan och affär innan ruta 38 används. Inga kundposter ändrades.

## 2026-12-29 — omprov på e3df1bb

KÖP-7 verifierades lokalt från simulerat betalningsbesked till köphistorik och periodval för både aktiebolag och enskild firma. Resultatsteget provades separat med syntetiskt avslut. Bokslut, meny, SIE och köphistorik använder samma tidsgräns, återkallelse och krav på betalningsdatum. K1-utskrift kontrollerar även periodens startdatum. Det äldre året hänvisas till extern färdigställning.

## 2026-12-29 — omprov på 1d03805

F24, F25 och F145 verifierades lokalt. Samtliga 72 kombinationer av vy, bredd och språk rymdes i Chromium efter omprov av den engelska personalknappen. Escape återställde fokus. Inbjudningar till bolag och byrå kräver meddelande-id. Återkallelse av bolagsinbjudan måste fortfarande avse samma väntande inbjudan. Se [lokalt leveransprov](inbjudan-omprov.md).

## 2026-12-29 — omprov på 15be687

KÖP-3 och KÖP-5 verifierades lokalt för saknat år och återupptaget köp. L4 stämde över tolv lönekörningar med två syntetiska anställda. M6 kontrollerar köparens uppgivna ROT och RUT för betalningsåret, även hos andra utförare. Varje köpare kräver egen faktura. Beloppen måste kontrolleras på nytt vid ändring och v1 avvisar dessa fakturor.

## 2026-12-29 — omprov på cddee03

F11 fick ett omprov med lokal SMTP och två inloggningar. F84 följde anställd, lön, AGI och simulerad kvittens. F135 och F167 provade samtidiga leveranser och utkast på skattekontot. F118 och F192 provade arbetsytebyten, historik och dialogfokus. Samtliga sex är lokalt verifierade.

## 2026-12-29 — omprov på 38f89d6

L5, F33 och F197 fick omprov för semester, arbetspass och löneförval. F136 täcker Bankgiro med simulerat aktivt tillägg. F108 följde ett periodbundet engångsköp från nekad åtkomst via avstämning till bokslut och nästa års ingående balanser. F45, D2, B7 och F211 har ytterligare rättningar och kvarstående prov.

## 2026-12-29 — omprov på af66a09

F31, F32, F69, F79 och F80 fick lokala omprov. B1 och B2 fick delat skatteunderlag, kontroll av äldsta fond och ny bekräftelse vid ändrade belopp. B7 fick sex års saldon i NE och kontroller för ordinärt underskottsavdrag. B7 är delvis verifierad.

## 2026-12-29 — omprov på b6c08d2

Rättade SIE-arkivering och bankkategorisering vid konkurrens, momssatser efter export, byråinbjudningar, dokumentkollisioner, omtolkningshistorik, AGI-kontroller, schablonintäkt i INK2 och pensionsunderlag i NE. NE-arbetskopian är ett textunderlag för avstämning. Se docs/audits/system/plan-status.md för versions- och provgränser.

## 2026-12-29 — omprov på fa60b26

fa60b26 rättade transaktionellt utkastbyte, omtag av återkommande faktura, import, sena svar, periodval, gräns för omklassificering per konto, återkallelse efter rapportfel och kontroll av äldre K2-år. Elva nya lokalt verifierade poster i bevisfilerna.

## 2026-12-29 — individuella omprov på 53621c8

2dd5443 och 53621c8 innehåller återkoppling av Stripe-session, schema- och fakturafält, kreditlänkar, K2-soliditet, visning av bilagor, NE R38–39 och R44–46, semesterunderlag, arkiv och periodisering vid helkredit och makulering. En individuell bevisrad per fynd i docs/audits/system/bevis-*.md.

## 2026-12-29 — slutprov av lokal kod

Slutprov för applikationskod f384089. Uppdaterade testdata för årsunderskrift och införde kontroll av återgång vid för tidig underskrift. Signaturhistorik finns med i testet för tabeller stängda för vanliga medlemmar.

## 2026-12-29 — sjunde genomförandeomgången

Sju lokala omgångar från 93ccfa7. Efter fe9169b har serverns AB-kassa fått samma K2- och årskontroll som sidan. Väntande deklarationsfält godkänns inte automatiskt. BankID-texten gäller rätt handling utan att föregripa stämman. Databas- och återläsningsprov i docs/audits/system/databas-omprov.md.

## 2026-12-29 — sjätte genomförandeomgången

Särskild löneskatt samordnad mellan INK2 och bokslut, K2-prövning på äldre data, K1-utskrift, återupptaget Bankgiroutkast, versionshantering av underskrifter, jämförelseår i SIE och proformaomprov. Se docs/audits/system/plan-status.md.

## 2026-12-29 — femte genomförandeomgången

Lokala rättningar av K1, årsvis K2-prövning, omsättningskommentar och registrerat säte, avstämning av valuta, API, skatte-, assistent-, inkorgs- och byråflöden, tillgänglighet, prestanda och testdata. Se docs/audits/system/plan-status.md.

## 2026-12-29 — fjärde genomförandeomgången

Lokala ändringar för årsval, jämförelse, upplysningar, utdelningsbeslut, köpår, periodisering, boksluts-API, företagskort, byrå, team och lönebesked. Se docs/audits/system/plan-status.md.

## 2026-12-29 — tredje genomförandeomgången

Lokala rättningar av årsövergång, arkiv, AGI, tillgångar, registrering, periodisering och kreditering, påminnelse och finansiering, import och utlägg. Se docs/audits/system/plan-status.md.

## 2026-12-29 — andra genomförandeomgången

Lokala rättningar av betalningar, import, SIE, rapporter, lön, moms, omöppning och periodgränser. ID och återstående kontroller finns i docs/audits/system/plan-status.md.

## 2026-12-29 — genomförande av åtgärdsplanen

Lokala rättningar i kund- och fakturaflöden, bank, lön, lager, bokslut och INK2. Elva tillkommande migreringar provade i lokal PostgreSQL 17.

## 2026-12-29 — rättningsplan för 317 poster

Sammanställde arbetsordning, checklista med ansvar och omprov, regelunderlag för bokslut, årsredovisning, lön, moms, köp och drift samt ett interaktivt arbetsregister med PDF-utskrift. Rättade felaktigt absoluta formuleringar om avtal på /angerratt och /prisvillkor. Se tests/unit/public-purchase-terms.test.ts. [Plan](../docs/audits/system/plan.md)

## 2026-12-29 — omprov av hela systemet

Körde om bokslut, köp, fakturabelopp, lön, direktlänkar och 352 visningsprov. 9 477 postlänkar hade motsvarande testdata. Uppdaterade sökbart register, Excel, rapport och reproduktionsprov. Produktkod och drift orörda. [Översikt](../docs/audits/system/helhet.md)

## 2026-12-27 — samlat register och fördjupning

Samlade F01–219, driftobservationer, årsgranskning och nya BET-, T-, X- och C-prov. Å7 har förts till F26 med P2. Skapade sökbart register, Excel med omprovskrav och separat PDF. [Översikt](../docs/audits/system/samlat.md)

## 2026-12-27 — årsredovisning, bokslut och köp

Följde upp engångsköp, abonnemang, AB och EF, K2 och K3. Kontrollerade elva sammanställningar i drift samt ÅRL, ABL, BFL, IL och BFN. BAS-tabell och SRU bekräftar 7281 för konto 1930 i F26. [Fördjupning](../docs/audits/system/arskontroll.md)

## 2026-12-27 — produktionsdatabas och kod

Jämförde sex grupper av schemadefinitioner och 494 migrationsfiler med produktionen. Stämde av SIE, verifikationer, perioder och jobb. Spårade nio saknade skrivfält till 29 kodställen. [Resultat och omprov](../docs/audits/system/produktion.md)

## 2026-12-27 — knappar, tangentbord och löneunderlag

Följde upp 1 300 av 1 801 inventerade knappförekomster med tidigare luckor samt 306 andra reglage. Jämförde de båda inventeringarna, följde Tab i formulär och kartlade 14 381 länkar. Provade lönefil och förmåner, bokföring, säljarbete, rapporter och arbetsytor. Mätte SQL för register och översikt. Se [matrisen](../docs/audits/system/matris.md) och [F193–219](../docs/audits/system/tryck.md).

## 2026-12-27 — knappar, belopp och återhämtning

Genomfört 15 provserier med 1 487 kontroller. Avstämt resultatrapporter, PDF, Excel, utlägg, skatteimport, profil och registrering. Prövat 216 menyingångar, verifikationsrader och byten mellan arbetsytor. 1 801 inventerade knappförekomster har nu typ av provkoppling och nästa kontroll. Se [rapporten](../docs/audits/system/knappar.md).

## 2026-12-27 — leverans och avstämning

Genomförde 874 kontroller i två isolerade kopior med Chromium, API, avstämning mot SQL, PDF, ZIP och lokal mottagarsimulator. Alla 17 jobbrutter och fem metoder i inkorgens gemensamma tilläggsrutt fick svar. Kompletterade rapportens register, metodmatris och filter för väntetider och avvikelser vid lyckade HTTP-koder. Se docs/audits/system/leverans.md och tests/audit/README.md.

## 2026-12-26 — kundarbete, perioder och betalningar

Utökade lokala prov och rapport på granskningsgrenen med 13 provserier för kundlivscykel, 100 bolag per enhet, bankkort, team, periodisering, bokslut, SIE, lokala assistentinställningar, rapportfiler, tillägg, matchning och skattebetalning. Lade till sökbara tabeller för tider, knappar per vy och återstående metoder. Inga produktändringar. Se [sjunde omgången](../docs/audits/system/kundarbete.md).

## 2026-12-26 — registrering och bokslut

Fyra parallella spår följde registrering, bolag, nyckeltal, dokument, bank och lön via v1, väntande beslut, bokslut, skatt, utdelning, SIE och årsredovisning. [1 102 nya kontroller](../docs/audits/system/underlag/ar-prov.tsv) och [metodtabellen](../docs/audits/system/underlag/ar-metoder.tsv) ingår i den frysta rapporten. Den bärbara versionen har sökbart prioritetsregister för 98 fynd.

## 2026-12-26 — bokföring och betalningar

Utökade granskningsgrenen med prov för bank, leverantörer, kundfakturor, lager, tillgångar, registerimport, kontoplan, rättelser, arkiv och last. [823 steg](../docs/audits/system/underlag/flode-prov.tsv) och [blandad byrålast](../docs/audits/system/underlag/flode-last.tsv) har egna tabeller. Ny SQL-kontroll omfattar länkar, belopp och tidsordning.

## 2026-12-26 — lön, flöden och API

Utökade granskningen med 791 kontroller och 161 tidigare obelagda metod- och vägkombinationer. Återskapade lönefel med riktiga klick i Chromium och SQL. Jämförde svar med OpenAPI, bank och kalender med SQL samt vilka reglage som går att nå på två bredder. [Samlat underlag](../docs/audits/system/README.md).

## 2026-12-26 — granskning av gränssnitt och flöden

Utökade granskningen med 461 UI-steg, inventering på två bredder med 74 omprov, 36 separata breddmätningar, 18 SQL-mätningar och sex jämförelser av export och bank mot SQL. Testade konsultens kundbyte i två flikar, löneutkast och avbryt. Underlag och omprov finns i [UI-rapporten](../docs/audits/system/granssnitt.md).

## 2026-12-26 — fördjupad systemgranskning

Utökade lokala prov för ytterligare 15 sidmallar, aktiveringsmejl i lokal inkorg, SIE och bank, kundbetalning, lön, AGI, NE, rapporter, anläggningar, bokslutsjusteringar och 250 inloggade byråkonton. Andra återläsningen jämfördes och appen provades mot kopian. Sökbara resultat finns under docs/audits/system. [Fördjupning och omtest](../docs/audits/system/fortsatt.md).

## 2026-12-26 — lokal systemgranskning

Inventerade 151 sidmallar, 636 HTTP-metoder och 494 migrationer. Körde två byggen, enhetstester, pg-real, återläsning, Playwright, k6 och byråvyn med upp till 250 testanvändare. Avstämde rättelse, leverantörsfaktura och två delbetalningar via API, SQL och rapporter. [Underlag och kvarvarande prov](../docs/audits/system/matris.md).

## 2026-07-30 — kanoniska historiska bokslutsunderlag

- Införde en unik, tenant- och periodbunden workpaper-modell ovanpå befintlig
  SIE-huvudbok och historiska stödregister.
- Införde nullable semantik för saknat stödregister och separerade bekräftelse
  från faktisk bokföringsdifferens.
- Införde automatisk refresh/backfill från slutförd SIE-import och explicit
  källhierarki.
- Införde append-only händelser, audit, återimportskonflikt och atomär
  massbekräftelse utan journalverifikation.
- Synkroniserade starkare interna/externa bevis till workpaper efter
  evidensflödet.
- Införde serverförslag för resultatdisposition och bredare explicit
  kontrollkontomappning.
- Samordnade API, readiness och historikvyn med samma status, källa, belopp och
  fokusroute.
- Delade UI i klart, bekräftelse och verkliga fel och lade till selektiv
  massbekräftelse.
- Lade diagnostik, teknisk dokumentation, unit- och pg-real-regressionstester.
- Verifierade typecheck, lint, guards, 6 112 unit-tester, PostgreSQL-parsning,
  migrationsordning och Next-produktionsbygge.

## 2026-07-29 — SIE och historiska bokslutsunderlag

- Etablerade en checksummad baslinje från mottaget projektarkiv.
- Samordnade filgräns, statusmodell, juridisk identitet och parse/execute.
- Införde beständig parse-session och oförändrat SIE-original.
- Införde korrigeringsproveniens för kontomappningar.
- Byggde separata historiska stödregister utan faktura- eller journalbiverkan.
- Införde serverberäknad AR/AP-, bank-, EK-, skatt- och momsavstämning.
- Införde dokumentbevis, idempotens, append-only-historik och invalidation.
- Införde gemensamma explicit konfigurerade kontrollkonton.
- Byggde tenant- och periodbundet API/UI för bokslutsunderlag.
- Införde företagssnapshot, strukturerad resultatdisposition/utdelning och
  synlighetsstyrda anteckningar.
- Kopplade samma kontrollkontrakt till readiness och atomisk stängning.
- Kopplade resultatöverföringen till produktionsflödet.
- Rättade årsredovisningens utdelningsheuristik och fryste juridisk identitet.
- Uppdaterade AR-rapporten till gemensam kontrollkontokonfiguration.
- Lade unit- och pg-real-regressionstester.
- Verifierade unit, typecheck, lint, guards och Next-produktionsbygge.

## 2026-07-29 — tidigare pass

- Införde manuell serververifierad likvidkontoavstämning med dokument,
  invalidation och samma bokslutsblockerare.

## 2026-07-30 — staging, beständig preview och atomisk execute

- Ersatte direktbokning från periodisering, avskrivning och disposition med
  tenant- och periodbunden staging.
- Införde versionsstyrda skatteregler, beständig preview och fyra snapshots.
- Band execute till preview-ID och lade justeringsbokning, stängning, IB,
  reverseringsschema, run-resultat och outbox i en transaktion.
- Gjorde dispositionsbatchen odelbar och tog bort klientstyrda skattesatser.
- Rättade det breda SIE-undantaget till exakt workpaper-/import-/ledger-match.
- Tog bort query- och UI-styrd utdelning från iXBRL/Bolagsverket.
- Lade återöppningsbart slutresultat och beständig granskningsbekräftelse.
- Lade regressionstest för staged preview utan journalföring.
- Verifierade typecheck, 6 114 unit-tester, lint, guards, PostgreSQL-parser och
  Next-produktionsbygge.

## 2026-07-30 — bokslutets slutförandereparation

- Samlade bokslutets kalkylatorer och rapportunderlag på samma projicerade
  huvudbok.
- Införde tom gruppersättning och gemensamma strukturerade API-fel.
- Separade justeringskällor från den reserverade slutstängningen och gjorde
  idempotensåterspelning oberoende av preview-status.
- Implementerade fungerande retry/dead-letter-processorer för återföringar och
  outbox, inklusive korrekt återföring av handlerfel.
- Samordnade v1-rutt och bakgrundskö med genomfört-resultat-med-varning.
- Rättade periodbunden rapportåtkomst, rollåtkomst och hårdkodade skatteregler.
- Verifierade 6 120 unit-tester, typecheck, lint, guards, feature-policy,
  PostgreSQL-syntax och Next-produktionsbygge.

## 2026-07-31 — bokslutets exekveringskontrakt

- Rättade kollisionen mellan generisk `year_end` och det enda kanoniska
  `year_end_closing`-verifikatet med forward-only migration och legacy-guard.
- Synkroniserade source types mellan DB, Zod, TypeScript, etiketter och SIE.
- Införde typade fel utan message-regex, svenska säkra meddelanden, riktiga
  HTTP-statusar och beständig correlation/retry/recovery-data.
- Låste staging, preview, execute och acknowledgement till `service_role` och
  flyttade alla tre staging-routes till verifierade serveranrop.
- Införde stabil klientnyckel, scope-hashad idempotens, advisory lock,
  återläsning efter osäkert svar och strikt Zod-validering av RPC-resultatet.
- Rättade exakt nästa period, återanvändning av korrekt IB, konfliktfall,
  resultatnollställning, UB–IB-kontinuitet, statusövergångar, audit och outbox.
- Lade pg-real-scenario med disposition, skatt och periodisering tillsammans,
  IB-återanvändning, datumglapp och RPC-rättigheter samt nya unit-tester.
- Verifierade lokalt typecheck, 6 128 unit-tester, lint, guards,
  feature-policy, PostgreSQL-syntax och produktionsbygge.
