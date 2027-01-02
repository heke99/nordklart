# Sessionslogg

## 2027-01-02 — kassans betalningsbesked

Vid driftkontrollen efter PR 35 upptäcktes att kassan kunde öppnas utan konfigurerad mottagning av betalningsbesked. Samordnade kontroller i kundvyn, betalningsrutten och plattformens status. Endast miljövariablernas namn kontrollerades i Vercel.

## 2027-01-02 — omprov av 54 bokslutsfynd

Parallella omprov av S1–S12, A1–A13, N1–N11, Å1–Å12 och F1–F6. Fann även en för tidig länk vid engångsköp och olika SRU-koder mellan klient och databas. Produktionsmigrering 20270102144132 applicerade 614–617 i en transaktion. Verifierade registrering, 617 kontrollsummor, fem ändrade funktioner och tre nya triggers. Inga ändrade verifikationer, skarpa köp eller inlämningar.

## 2027-01-01 — granskad NE och K3 som PDF

Delad granskning av NE, K3, UI och arkiv. Rättade även separat provberäkning, K3-länkar, R28 för naturvårdskonto och migreringskontrollen. Provkörningen fångade en äldre kvittofunktion före driftsättning. Korrigerad migration 20270101214500_k3_pdf_and_ne_review.sql verifierades lokalt och driftsattes med kvitto 20270101215438. Sidbrytning rättad efter visuell kontroll av K3-PDF. Test med 42 noter inklusive en flersidig not.

## 2027-01-01 — bokslut och digitala underlag

Efter PR 32. Parallell omgranskning av engångsköp och SIE, bokslut och årsredovisning. Jämförde SKV 269 för 2026P4, lade till kontroll av avsändare, fält och överförda summor, läste tillbaka paketet och prövade rapportval i Chromium. Ingen ändring av schema eller kundbokföring. Se docs/audits/system/bokslut-digital-2027.md.

## 2027-01-01 — efter PR 31

Granskning efter PR 31. Kontrollerade inkomstskattelagen 18 kap. 13 och 17 §§ mot riksdagens SFS 1999:1229. Degressiv planavskrivning med 20 procent av kvarvarande värde ska inte kallas kompletteringsregeln. Hela räkenskapsmånader räknas i tolftedelar för degressiva förslag. Linjär avskrivning följer dagfördelningen. K3-utkast visar bokförda belopp och markerar när fördelning per komponent saknas. Ingen skarp betalning eller inlämning.

## 2026-12-31 — omprov till och med b0974a12

316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1. Svensk standardregistrering aktiverad enbart i Stripe-testkontot. Alla 15 testpriser gav 25 procent moms. Samtliga 20 fakturaförhandsvisningar stämde på öret. Direktleverans och retur till en isolerad Nordklart-installation återstår.

## 2026-12-31 — omprov till och med 3cf51707

316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1. Migrering 612 avvisar fakturor och kassor med motstridiga uppgifter om bolag, kund eller abonnemang. En faktura för fel abonnemang gav tidigare HTTP 200 vid slutförd tilläggskassa. Efter rättningen förblir reservationen öppen utan tilläggsåtkomst. Direktprovet mot Stripe återstår.

## 2026-12-31 — omprov till och med 112240a8

316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1. Migrering 611 avvisar valutaavvikelser mellan kassa och faktura även vid samtidiga besked. Alla åtta tillägg och engångsköpet är provade lokalt med syntetisk moms. Stripe Tax visade not_collecting för samtliga 15 testpriser. Direktprovet återstår.

## 2026-12-31 — omprov till och med de2563d1

316 lokalt verifierade och en blockerad. Å1 är enda öppna fyndet och har prioritet P0. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 lokalt verifierat. Efter begränsning av Auth i testmiljön klarade 4 000 läsningar innehållskontrollen. P95 för 250 samtidiga kundlistor med migrering 610 var 1 389–1 628 ms. Vid samtidig bokföring klarades 968 läsningar och fyra omförsök efter ändrad SIE-export. Å1 har rättad beloppskontroll och spärr för fel vid förnyelse. Direktprov mot Stripe återstår.

## 2026-12-31 — omprov till och med 8cf7a980

315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 i PR 31. Migrering 609 minskade antalet REST-anrop per kundlista från tio till sju. Vid 250 samtidiga kundlistor sjönk medianen av p95 från 2 322,5 till 1 998 ms. Två av fyra faser överskred två sekunder. Å1 kräver fortfarande direktprov i testmiljö.

## 2026-12-31 — omprov till och med b355579d

315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och KÖP-5 i PR 31. Kontrollerar nollköp och kräver bekräftad stängning av rätt obetalda kassa. F17 samlar tre menyläsningar. P95 sjönk från 2 537 till 2 406,5 ms vid 250 samtidiga kundlistor. Återanvändning av anslutningar räckte inte för att nå två sekunder.

## 2026-12-31 — omprov till och med 866be068

315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1, BET-3 och BET-4 i PR 31. Kontrollerar att ett nytt basabonnemang är aktivt eller i provperiod före bytet. F17 fick en samlad läsning av bolagsval, behörighet och språk. P95 sjönk från 2 771 till 2 400 ms vid 250 samtidiga kundlistor. Den summerade SQL-tiden steg med 10 procent.

## 2026-12-31 — omprov till och med 91f5a752

315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och BET-4 i PR 31. Webhooken verifierar att rätt abonnemang har avslutats även vid förlorat svar. F17 fick en gemensam medlemskontroll per villkor. P95 sjönk från 2 834,5 till 2 518 ms vid 250 samtidiga kundlistor.

## 2026-12-31 — omprov till och med 912b6398

315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 i PR 31. Samlade företagsuppgifter på kundlistan. 4 000 läsningar, 13 anrop per kundlista mot tidigare 16. P95 sjönk från 2,95 till 2,54 sekunder. Alla läsningar godkända efter 33 misslyckade vid lägre anslutningsgräns.

## 2026-12-31 — omprov till och med f18b9280

315 verifierade i test, en delvis verifierad och en blockerad. 2 återstår, varav en P0 och en P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F70 lokalt verifierat. 2 904 läsningar, 60 godkända blandade listmätningar på appmaskinen och 24 korrekta byten. Sex styrmätningar över två sekunder. F17 fick 12 korrekta SIE-filer efter avbrott vid bokning i 2025 respektive 2026. 250 samtidiga kundlistor återstår.

## 2026-12-31 — omprov till och med cfa8d8ed

314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. En respektive sex processer i test med åtta virtuella processorer. 5 000 godkända läsningar. Medianen för p95 vid 250 kundlistor sjönk från 5,96 till 2,94 sekunder. 20 av 20 blandade listmätningar med sex processer klarade två sekunder utan samtidig bokföring.

## 2026-12-31 — omprov till och med c373aea6

314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. Migrering 604 samlar profil, team och plattformsmeny. 5 000 korrekta läsningar. Kundlistan använder 16 REST-anrop mot 18 tidigare. Två extra mätningar gav p95 5,72–6,02 sekunder mellan utskick och HTTP-hanterare. Å1 fortsatt utan skatteregistrering och mottagare i test.

## 2026-12-31 — omprov till och med 5c9bb550

314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. Migrering 603 väljer ut åtta menyfunktioner samt sidans eventuella extra krav. Alla 4 000 läsningar godkända. Vid 250 kundlistor var medianen för p95 6,90 sekunder. Å1 saknar fortsatt direkt mottagare och skatteregistrering i test.

## 2026-12-31 — omprov till och med dccb8e44

314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. Rollkontroll per frågedel i migrering 602. Alla 4 000 läsningar godkända och SQL-tid 32 procent kortare vid 250 kundlistor. Medianen för p95 steg från 6,77 till 6,95 sekunder. Båda fynden kvarstår.

## 2026-12-31 — omprov till och med 527007cf

314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. 6 156 kompletta läsningar, 36 korrekta byten, 18 stoppade exporter och 18 korrekta filer vid manuella omförsök. Vid 250 samtidiga konton och bokföring klarade inga listor tvåsekundersmålet med en eller två approcesser. Inloggning och Chromium låg på appmaskinen. Separat maskin startade läsningar.

## 2026-12-31 — omprov till och med 77d7f64e

314 verifierade i test, 2 delvis verifierade och en blockerad. 3 återstår, varav en P0 och två P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F09 verifierat på två separata testmaskiner. Samtliga 18 delserier klarade hälsomålet på 500 ms. Blandad last med 50 användare och två företag gav som högst p95 388,40 ms för hela hälsokontrollen.

## 2026-12-31 — omprov till och med 43be228f

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1. VIES bekräftade Trafexa Nordic AB och bolagets momsnummer för EU-handel. Kontrollbelopp för svensk företagskund med 25 procent moms finns för 15 testpriser. Produktklassning och externt slutprov återstår.

## 2026-12-31 — omprov till och med 23a0befc

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1. Sex abonnemang provade från kassan till den första betalda fakturan efter provperioden i lokal PostgreSQL. Händelserna är syntetiska. Externt slutprov återstår.

## 2026-12-31 — omprov till och med dca858c7

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F09, F17 och F70. Rätt bolag i 600 byten och 12 vid blandad last. P95 klarades för två konsulter men överskreds vid blandad last. Sex korrekta SIE-filer efter omförsök. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 12bae3a2

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och F70. Webhook och migrering 601 stoppar ofullständiga belopp även för äldre kassasessioner. Anslutningsfel mätta separat för kundlistan i lokal testmiljö. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med a3a063f2

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. Migrering 600 räknar synlig kundhistorik per byrå i samma fråga som raderna. Tidigare exakt räkning kvar som standard efter 4 800 svar. Den nya frågan sparar SQL-tid men gav längre väntan vid hög last. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med b3d1c54b

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1. Okänd moms efter rabatt skiljs från bekräftad nollmoms. Migrering 598 och 599 hindrar att senare besked raderar bekräftade belopp på betalda fakturor. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 011abc4a

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Migrering 597 samlar sju aktivitetskontroller på startsidan i en fråga med reservväg. Företagsbyten, kundlistor och SIE-filer omprovade med samtidig bokföring. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 5fe99fdb

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Migrering 596 kompletterar saknad kund på fakturor för bekräftat abonnemang och kundprofil. SIE-avvikelsen återskapades i felsökningsgränssnittet. Filen var korrekt i omprovet. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 086030c9

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

SIE-nedladdning i Chromium vid samtidig bokföring. Separat hantering av andra konflikter än ändrad bokföring. Migrering 595 kompletterar saknad abonnemangskoppling på fakturor efter ett senare matchande besked. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 6e905150

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Hela köphistoriken och perioderna kontrolleras före köpbeslut. Startsidan hämtar antal och matchningsförslag samtidigt. SIE-export under samtidig bokföring provades i separat databaskopia. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 172d97cc

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Fakturavyn visar nu även äldre fakturor och sorterar odaterade sist. 82 syntetiska fakturor i två företag provades i PostgreSQL. Startförsening redovisas separat vid blandad last med klient och server på olika kärnor. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med f72ef920

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Kundlistan mättes med växlande räknemetod i samma testbygge. Rätt knapp och företags-id kontrollerades för varje kund. Köphistoriken visar återbetalade belopp. Alla 15 testpriser stämmer med katalogen men kopplingar saknas. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 890acdcd

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Migrering 594 räknar och läser aktiva kunder i samma fråga för en byrå. SQL-medianen med 100 kunder sjönk från 48 till 26 ms. Betalningshistoriken skiljer läsfel från tomt resultat och visar tvister och återbetalningsbesked. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 2ba9cdd5

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Migrering 593 återanvänder företagslistan för registerläsningar. Kundlistans SQL-median med 100 kunder sjönk från 49 till 24 ms. Bolagsväljaren skickar färre fält. Äldre betalningsreturer stäms av mot sparat utfall. Externa slutprov kvarstår.

## 2026-12-31 — omprov till och med 3b10348d

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Kassa och betalportal stoppar avvikande bolagsval. Parallella uppslag i kundlistan provades och togs bort efter mätning. Två ytterligare klienter för tjänsteanrop lämnar inga kvarvarande sessionstimers i proven. Inga av 15 aktiva prisversioner har prisreferens. F09, F17 och F70 behöver separat lastvärd och driftslik testdatabas.

## 2026-12-31 — omprov till och med 0dd7faf4

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Hälsokontrollen lämnar inga nya sessionstimers efter tre hämtningar. Migrering 592 tillför en förseningsindikator för kundlistan. SQL-medianen i testet med 100 kunder sjönk från 101 till 59 ms. F09, F17 och F70 behöver fortfarande en separat lastvärd och driftslik testdatabas.

## 2026-12-31 — omprov till och med a018daff

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Kundlistan delar den dekorativa pilen mellan knapparna. HTML för 100 kunder minskade med 29 900 byte. Tre jämförelser med 250 användare per version och nya prov av val, export och hälsa. F09, F17 och F70 behöver fortfarande en separat lastvärd och driftslik testdatabas.

## 2026-12-31 — omprov till och med 868950e9

313 lokalt verifierade, 3 delvis verifierade och en blockerad. 4 återstår, varav en P0 och tre P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 och Å4 är lokalt verifierade för de prövade fallen enligt 5.01 efter förnyade prov och oberoende kodgranskning. Företagsspecifik bedömning kvarstår. Å4 stoppar ofullständiga moderföretagsnoter och motstridiga uppgifter om föregående K2-slutversion. Å1 saknar fortfarande prisbindningar. F17 gav sex fullständiga nedladdningar efter avbrott, 111 570 poster vardera.

## 2026-12-31 — omprov till och med d2ee5d80

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 i PR 31. Utgångna länkar vid prisbyte kontrolleras mot ursprungligt pris före nytt köp. Å4 har upplysning om övergång till K2 i båda köpvägarna. F17 hämtar härledd ingående balans i en fråga. Två prov som gav 350 av 351 konton före rättningen ger nu samtliga konton. Sex SIE-filer var identiska.

## 2026-12-31 — omprov till och med 5346da57

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 i PR 31. Alla åtta tillägg omprovade med simulerad Stripe-leverans. Samtidiga reservationer för samma tillägg stoppas och avslutade kapacitetsköp tillåter påfyllning. Å4 skiljer tredje räkenskapsåret från en ofullständig fyraårsöversikt vid slutlig export. F70 hämtar vald arbetsyta och behörighet i en gemensam fråga. Med två konsulter klarade 12 av 12 byten tre sekunder. Vid blandad last klarade 0 av 12 målet. F09 och F17 kvarstår.

## 2026-12-31 — omprov till och med 65140b67

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 i PR 31. Alla sju grundplaner provade lokalt från prispublicering via kassa och simulerat Stripe-besked till aktivering. Å3 visar en kontrollupplysning vid avvikande koncernunderlag. Å4 kräver synlig kommentar även när avrundning döljer en ändring över 30 procent. Arbetslistan räknade 1 001 dokument i ett anrop. F70 gav 11 av 12 byten inom tre sekunder med två konsulter och 0 av 12 under blandad last. F09 och F17 kvarstår.

## 2026-12-31 — omprov till och med f0b0481f

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och Å4 i PR 31. Stopp för prisvalutor med oförenlig beloppsskala och glapp eller överlapp i K2:s flerårsöversikt. Banksaldot kräver fullständiga SEK-uppgifter och bokförda transaktioner med ogiltiga belopp stoppas före import. F70 delar period och kontoplan inom sidladdningen. 0 av tolv byten klarade tre sekunder. F09 och F17 gav 90 korrekta hälsosvar och sex korrekta SIE-filer.

## 2026-12-31 — omprov till och med ee177081

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F70 i PR 31. Bolagsbyte gör fyra anrop i stället för sex. Menyn kan laddas medan kundlistan hämtas och startsidan slipper en extra summering samt visar 0 kr för tomma månader. Sex avbrottsprov godkända. Tolv korrekta byten men inget inom tre sekunder. F17 gav 252 korrekta registerläsningar och sex korrekta SIE-filer. F09 gav 90 korrekta svar men P95 före byte var 666 ms.

## 2026-12-31 — omprov till och med b96b33d3

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 i PR 31. Migrering 587 låter PostgreSQL återanvända bolagslistan vid läsning av verifikationsrader. 300 381 oförändrade rader. Median för SIE vid blandad last 6 441 ms mot tidigare 12 116 ms. F70 delar medlemsläsningen inom en sidladdning. Inget av tolv byten klarade tre sekunder i det separata databasprovet. F09 gav 90 korrekta hälsosvar men överskred tidsmålet före byten.

## 2026-12-31 — omprov till och med 9374f1c4

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F70 och F17 i PR 31. Fortsätt till arbetsytan efter sparat bolagsval utan en ny skrivning. Sena flikkontroller avbryts. SIE-exportens kontroll av ändrade ingående saldon omfattar nu fel under sidläsningen. F09, F17 och F70 mättes tillsammans med 50 inloggade användare lokalt.

## 2026-12-31 — omprov till och med aacfdac3

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 i PR 31. Bankgiro som inväntar leverantören ska inte köpas igen. Nio lokala köpfall täcker alla sex grundabonnemang och åtta tillägg. Å3 bevarar decimaltecken vid tangentbordsinmatning. Å4 visar avstämning för ingående tillgångar separat i PDF och iXBRL.

## 2026-12-31 — omprov till och med 752635dd

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 i PR 31. Alla 15 testpriser stämde. Stripe tog inte ut moms i de 20 fakturaförhandsvisningarna. Två testabonnemang avslutades. Lokal uppspelning gav rätt användargräns. Å3 förklarar omräkning till tolv månader. Å4 visar avrundningsdifferens i tillgångsnoten för PDF och iXBRL och bevarar kontrollen på öresnivå.

## 2026-12-31 — omprov till och med 6fa9039a

311 lokalt verifierade, 5 delvis verifierade och en blockerad. 6 återstår, varav en P0 och fem P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

KÖP-6 lokalt verifierad i PR 31. Två betalda kassor och en återbetalning i Stripe-testläge. Händelserna gav samma saldo och ett aktivt köp vid lokal omvänd uppspelning. 586 rättar äldre misslyckanden efter ny återbetalning. Å3 kräver komplettering vid motstridig koncernstorlek före eliminering. Å1 har fortsatt köpstopp.

## 2026-12-31 — omprov till och med ee545363

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1, Å4, BET-8, KÖP-6, F17 och F70 i PR 31. Valutakontroll i kassan och fakturauppslag efter Stripe Basil. Sparade jämförelsedatum och tydligare perioder för K2. Kontroll av byråkundantal per grupp. SIE-knappen visar väntan och fel. Bankimport visar fel vid bekräftelse och rensar kolumnval för nästa fil.

## 2026-12-31 — omprov till och med f76aef5c

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1, F09, F17 och F70 i PR 31. SIE hämtar nycklar före avgränsade detaljfrågor och kontrollerar identitet och nummer. Företagsprofil delas under en rendering. Hälsa och priser har tidsgräns även om avbrott ignoreras.

## 2026-12-31 — omprov till och med b81599be

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å4 i PR 31. Aktiekapital, förfall efter fem år och resultatdisposition visas i hela kronor. Ett tidigare genererat förslag som avviker från det godkända stoppas vid slutexport. Den aktuella texten kan jämföras och väljas före sparning. Stripe saknar testleverans och Railway visar bara produktion.

## 2026-12-31 — omprov till och med c893be7e

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17, Å3, Å4 och KÖP-6 i PR 31. Översikten räknar kundfordringar över flera sidor och skiljer förfallna belopp från samtliga obetalda. Koncernens personalunderlag jämförs med moderbolagets. K2-noten bevarar ören och kontrolleras mot båda årens belopp. Försenade Stripe-besked om en misslyckad återbetalning hanteras i ny migrering.

## 2026-12-31 — omprov till och med 2b4e90ae

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å4 i PR 31. Bokslut stoppas när tidigare saldon annars skulle utelämnas vid stängning. Avstämningar räknar överförda saldon en gång. Omföring utan utdelning provades i Chromium med engångsköp och abonnemang mot lokal PostgreSQL.

## 2026-12-31 — omprov till och med 49424151

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å4 i PR 31. Bokslutet erbjuder granskning och bekräftelse av en omföring mellan 2099 och 2098 vid verifierad ingående balans. Vinst och förlust provades med engångsköp och abonnemang. Samtidiga försök gav en enda bokning.

## 2026-12-31 — omprov till och med 45c7ebc0

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å4 och F17 i PR 31. Stängning stoppas när ingående resultat ligger kvar på 2099 i provade AB-perioder. K2 jämför tillgängliga ören före avrundning. En sen bokföring stoppade SIE-exporten och ett nytt försök gav alla 365 rader.

## 2026-12-30 — omprov till och med ac5e1a4d

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å4, KÖP-6, F17 och F70 i PR 31. Historisk avstämning kontrolleras på öret. K2 kan återanvända en verifierad bokförd omföring. Bekräftad full återbetalning av extraköp kvitteras. Sen kontoändring stoppar SIE-export. Alla 282 listläsningar klarades. Inget av tolv företagsbyten nådde tre sekunder.

## 2026-12-30 — omprov till och med 6a1dd735

310 lokalt verifierade, 6 delvis verifierade och en blockerad. 7 återstår, varav en P0 och sex P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

R3, Å3, Å4, F09, F17 och F70. Årsredovisningens uppgifter om eget kapital första året och saknade kontonamn vid SIE-export och återimport. Förhämtningar vid byte mätta i två webbläsare. Lokalt lastprov med en och tre serverprocesser.

## 2026-12-30 — omprov till och med 2023782e

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3, Å4, F09, F17 och F70. K2-kontroll av jämförelsetal för första året, nya prov av SIE vid ändring, avbrutna företagsbyten och sex förenklade uppslag på startsidan. Ny lokal lastmätning vid en, tio och 50 samtidiga användare.

## 2026-12-30 — omprov till och med 6314f0af

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1, KÖP-6 och R3. Migration 580 hindrar en äldre kassalänk från att ersätta ett senare abonnemang. Den måste vara installerad före appen i testmiljön. Migration 579 skyddar bekräftad betalningsstatus och särredovisar tidpunkten för lyckad återbetalning. Nya kontroller för kassa, planbyte, uppsägning, tillägg och omleverans av Stripe-händelser. Sju testpriser jämförda och åtta tillägg provade lokalt.

## 2026-12-30 — omprov till och med 2c509884

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 och Å4. Likvidation per årsredovisning visas i PDF och iXBRL vid ja. Ett obesvarat besked eller ja spärrar ny slutversion. Vid likvidation erbjuder Nordklart bara utkast och upplyser om detta före köp. Migration 578 provad lokalt.

## 2026-12-30 — omprov till och med d845b03a

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 och Å4. Engångsköp använder sparat regelverk och köpstatus vid samma manuella datum. Soliditet avrundas med heltalsberäkning. PDF och iXBRL har provats med jämförelseår, företagsuppgifter, kontrollbalansräkning och fritext med radbrytningar.

## 2026-12-30 — omprov till och med b7e4ad20

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F70 och F17. Bolagsval och åtkomst läses parallellt vid kundbyte och på startsidan när webbläsaren har ett bolags-ID. Databasens val avgör. Två räknare delas inom en serverrendering och kontrollen av om det finns bokförda verifikationer hämtar högst ett ID.

## 2026-12-30 — omprov till och med b49e54f6

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70. SIE tar med använda inaktiverade konton, kostnadsställen och projekt. Jämförelseårets resultat läses parallellt med ingående balans. Komplett export mätt med 100 000 verifikationer föregående år och vid samtidiga kundbyten.

## 2026-12-30 — omprov till och med c827ade9

309 lokalt verifierade, 7 delvis verifierade och en blockerad. 8 återstår, varav en P0 och sju P1. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å2 är lokalt verifierad. Skattekontrollen ensam gav differens när förberedd justering räknades in. Den andra feltypen gäller funktionsuppslag vid valutaomvärdering. För R3 stoppar migreringsverktyget automatisk körning vid luckor. Alla 493 registrerade kontrollsummor matchar.

## 2026-12-30 — omprov till och med ad3ecded

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å2, Å3 och Å4. Bekräftat bokslut behåller sin status vid avbruten läsning. Avvikande antal anställda för samma koncern och år kräver avstämning. Årsrubriker upprepas på följande PDF-sidor. Omföring, tillskott, återbetalning och flera utdelningar rättade i iXBRL.

## 2026-12-30 — omprov till och med 162f7d7f

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och KÖP-6. Befintlig bokföringsåtkomst kontrolleras på nytt vid köp. Öppna länkar med ofullständiga momsvillkor lämnas inte tillbaka. Avtalspris och moms visas även när kassan spärrats. Sena återbetalningsbesked prövades mot nytt köp.

## 2026-12-30 — omprov till och med b9a18f50

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F70 och F17. Osäkra läsningar stoppas innan ett standardbolag kan ersätta ett sparat val. En samtidig ändring skyddas med villkor vid skrivningen. Kundlistan läser menyuppgifter parallellt med inställningar. Klassificerade fel vid sparande kan jämföras med lokala gatewaytider.

## 2026-12-30 — omprov till och med c4645934

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F70 och F17. Osäkert svar vid kundbyte följs av en läsning av den sparade preferensen. Ingen automatisk upprepning av skrivningen. Bolagsval mäts med separata tider för sex lokala anrop och samma läsbelastning i båda riktningarna.

## 2026-12-30 — omprov till och med e523c421

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å4 har nya kontroller av resultatdisposition i PDF och iXBRL. Sparade belopp stäms av i ören, fri överkursfond särredovisas och tomt styrelseförslag stoppar slutversion. R3 har nio matchande kontrollsummor för tio utvalda filer och en kvarstående lucka. Lokalt registerprov återskapade textavvikelsen med tre ändrade XML-element.

## 2026-12-30 — omprov till och med f2484bfd

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 har utökat omprov i båda köpsätten. K2-bedömningen går att hämta före köp. Engångskassan sparar årets beslut på reservationen utan ekonomiska svar. En äldre version utan årsval eller byte av regelverk i årsredovisningen kräver ny bekräftelse.

## 2026-12-30 — omprov till och med 710b1e94

308 lokalt verifierade, 8 delvis verifierade och en blockerad. 9 återstår, varav en P0, sju P1 och en utredning. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

R5 är lokalt verifierad som utredning i arbete 6.05. Tre mätfönster omfattade 37 138 anrop på översta nivån och inga nya temporära databasbyte. Inget underlag för index- eller minnesändring. Driftens historiska skrivningar är inte förklarade. F17 och F70 har tider för både bolagsval och startsida. Å1 saknar fortfarande sju prisreferenser. Å4 har utökad kontroll av PDF och iXBRL för två år och båda köpformerna.

## 2026-12-30 — omprov till och med e38d5894

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och KÖP-6 begränsar nya tilläggslänkar vid periodslut. Å2 har kontroller av kvittenser för stängning och återöppning. Å3 hindrar att belopp jämförs med fel gränsvärden när koncernens beräkningsmetod ändras. Å4 behåller saknade jämförelseår i rätt kolumn och avrundar negativ soliditet konsekvent.

## 2026-12-30 — omprov till och med 8de36b6e

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 skiljer tillfälliga läsfel från databasundantag för kontoplan, verifikationer och leverantörsfakturor. För F70 delar kundlistan och båda layouterna medlemsuppslag inom samma sidvisning. Det går att försöka igen när byråuppgifter saknas på grund av fel. Fördröjda och avbrutna byten mäts per steg utan kunduppgifter.

## 2026-12-30 — omprov till och med 65b88689

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70 har omprov av avbrutna användaruppslag och tjänsteläsningar. SIE och bokslut skiljer ofullständigt besked från saknad åtkomst. Å1 och KÖP-6 följer upp öppna tilläggslänkar. Trafexa Nordic AB i testläge hade sju matchande priser, sju obetalda kassor och inga registreringar i Stripe Tax. Å4 har lokala omprov av noter vid nollsummeringar och periodnamn.

## 2026-12-30 — omprov till och med 1c028969

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70 har lokala omprov av kundval utan omrendering av listan. Å1 förtydligar befintligt och kommande pris, planbyte, provtid och uppsägning. Å4 kontrollerar jämförelseperioden även när motposter ger noll i netto.

## 2026-12-30 — omprov till och med e66a1055

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70 har lokala omprov av sidomeny, kundbyten och startsidans rapporter. Å1 visar provtid och moms enligt beställningen och förklarar köpstopp. Å3 tar hänsyn till frivillig revision och kräver en avgjord bedömning när ett svar saknas.

## 2026-12-30 — omprov till och med 9d166c7c

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70 stämmer av kundkopplingar mellan två läsningar och delar uppslag inom en och samma rendering. Å3 frågar efter historik vid direkt K3-val. Å4 har skärpt K3-kontroll av historik och jämförelsetal. KÖP-6 och Å1 har omprov av dubbla betalningar, delåterbetalningar och köpstopp med migration 577.

## 2026-12-30 — omprov till och med 0fefca89

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70 har separata frågor för ett och flera bolag samt entydig sortering efter migration 576. 50 203 rader stämde före och efter. Å4 och F65 följer avskrivningar, vändningar och ersättningar från rapport till försäljning med migration 574. Å1 och KÖP-6 har omprov av förhandsbesked, rabatter och misslyckad momsberäkning.

## 2026-12-30 — omprov till och med 559362cf

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och KÖP-6 stämmer av nya kassasessioner mot erbjudna belopp och provtid med migration 572. Å4 prövar omsättning före avrundning och hämtar avskrivningar från planer med bokförda verifikat. F17 och F70 har omförsök vid två läsuppslag och separata kontroller av tabell och väljare. Å2 och R3 har ny dokumentation av versionshistoriken.

## 2026-12-30 — omprov till och med 3859e7a2

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 läser sparat regelverk per år före företagsstandarden. Å4 har nya öreskontroller och versionsmärkt K2-beräkning. Å1 visar samma belopp och valuta i prislista och registrering. Migration 571 för KÖP-6 bevarar ett senare köp vid korrigering av en äldre betalning. F17 och F70 har mindre svarsdata och omprov av kundbyten under samtidig last. Företagsformen i layouten kommer från företagsregistret även om inställningar saknas.

## 2026-12-30 — omprov till och med 440ae04

307 lokalt verifierade, 9 delvis verifierade och en blockerad. 10 återstår, varav en P0, sju P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F140 och F06 lokalt verifierade. Vyn för underskrift skiljer äldre och pågående bekräftelser från giltiga. Kommunlistan avvisar bland annat upprepade sidor och fel år. Å3 har en valfri prövning inför abonnemang. F17 och F70 har färre företagsfrågor, rättad synkronisering mellan flikar och inloggade omprov mot SQL.

## 2026-12-30 — omprov till och med 6ef7519

305 lokalt verifierade, 11 delvis verifierade och en blockerad. 12 återstår, varav en P0, nio P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F05 lokalt verifierat med omprov av kundändring och återläsning. Sen VIES-kontroll stoppas. Å4 har rättad K3-översikt och stopp vid otillräckliga jämförelsetal. KÖP-6 räknar inte obetalda beställningar som mottagna belopp. Revisionsloggen för Å2 visar en förberedd justering som träffar skattekontrollen.

## 2026-12-30 — omprov till och med 1c5f654

304 lokalt verifierade, 12 delvis verifierade och en blockerad. 13 återstår, varav en P0, tio P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 kontrollerar även tidigare år utan länk. B7 och D2 klarade ursprungsfallen lokalt. KÖP-6 gav en behörighet vid dubbelköp med omvänd händelseordning. F09 isolerade upprepade tidsgränsfel vid blandad last. Språktexter levereras nu i cachebar klientkod.

## 2026-12-30 — omprov till och med 7f43570

302 lokalt verifierade, 14 delvis verifierade och en blockerad. 15 återstår, varav tre P0, tio P1 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F100, L1 och F101 verifierades från löneunderlag till fil eller spärr i Chromium. KÖP-8 visar avtalsperiod och misslyckad begäran. R4 validerades lokalt och äldre underhållskod lämnar nu periodregler orörda. Å4 skiljer händelser efter balansdagen från händelser under året i PDF och iXBRL.

## 2026-12-30 — omprov till och med 6eda49a

297 lokalt verifierade, 19 delvis verifierade och en blockerad. 20 återstår, varav fem P0, 12 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å3 kontrollerar årsval i båda köpsätten. D2 kräver att Bolagsverkets kontrollsvar och kvittens hör till rätt företag och handling. B7 stämmer av R28 mot årets upphovsmannaintäkt och två jämförelseår. R32 och R46 har fler gränsprov.

## 2026-12-30 — omprov till och med bac9c72

297 lokalt verifierade, 19 delvis verifierade och en blockerad. 20 återstår, varav fem P0, 12 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

R2 har fått omprov med saknad frist och sen AGI-kvittens i migration 569. B8 har fått omprov av separat daterad K1-utskrift. Båda är lokalt verifierade. Å1 och KÖP-8 använder produktens momsval i nya prisutkast, beräknar bruttopris och stämmer av rapporterat netto efter rabatt. Migration 570 gäller nya obundna utkast. Å3 har rättad prövning av första året och K3-information. F17 och F70 hämtar hela listor vid lägre sidgräns. F05 kontrollerar 36 beslut mot PostgreSQL.

## 2026-12-30 — omprov till och med 0b660a1

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F100 och L1 stämmer av förmåner per AGI-ruta och mottagare. B7 och B8 kontrollerar avdrag, tecken, ören och samtliga bokslutsrader. D2 skiljer en separat revisionsberättelse från årsredovisningen. Å1 och KÖP-8 jämför Stripe-priset med vald plan före köp och byte.

## 2026-12-30 — omprov till och med 2e68b10

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F06 stämmer av skattekontot även efter korta svar och använder svensk midnatt. Migration 568 skyddar mot dubbelkoppling. F17 räknar även konteringsrader i SIE, F70 läser hela bolagslistan och F111 delar kontovalet och F127/F142 tar bort dubbla momsrapporter efter rättelse. Å3, Å4 och F140 förtydligar K3, stoppar motstridig historik och skiljer intyget från utkast. KÖP-8 stoppar fel period vid sen uppsägning. Alla 317 fynd har spårbara filhänvisningar i båda beviskolumnerna.

## 2026-12-30 — omprov till och med 0201b81

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F17 och F70 stämmer av sidantal och unika nycklar för register, arkiv och byråkö. F09 avbryter ett fastnat databasprov efter två sekunder. R3 har tidslinje för enskild referens och lokalt återspelade migreringar. R5 skiljer själva mätningens temporära block från övriga frågor.

## 2026-12-30 — omprov till och med 035ed1b

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

F140 stoppar felaktiga intyg i årsredovisningens PDF. F101 och F100 har gemensam bankdagskontroll för lönefiler. F05 kopplar VIES-svar till aktuellt nummer och kontrollerar föregående verifieringstidpunkt. F06 hanterar avstängd momsanslutning och ofullständigt skattekonto efter omförsök.

## 2026-12-30 — omprov till och med 37bb351

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Å1 och KÖP-8 har två lokala databasprov av sju prisutkast, med återlästa Stripe-testreferenser och med syntetiska referenser. Båda rullades tillbaka. Kassa och betalningsvy kontrollerar nu provtid på versionen, pris och produktens momskod. Å4 har skärpt avstämning av årets K2-rader mot PDF och rättad nolla i iXBRL. B8 kontrollerar nollställning per konto, läser om K1 vid utskrift och märker direktutskrift som utkast.

## 2026-12-30 — omprov till och med 70171b7

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

Bokslut Å2 ger nu rätt besked om differens efter bekräftat SIE-saldo och sparar kända kontrollkoder vid stopp. Det äldre valutafelet gick att återskapa även utan valutaposter. Den nuvarande funktionen klarade samma prov. D2 skiljer på uppladdning, avisering och bekräftad status. F100, F101, L1 och R2 omfattar rätt svensk bankfilsdag, beloppskontroll, rättelser och val av AGI-kvitto. KÖP-6 och KÖP-8 hanterar enskild återbetalning och begär omleverans av identifierbar faktura när företagskoppling saknas. Läsprov för Å1, R3 och R4 gav nya belägg. Å1 har nu sju separata testpriser och rättad automatisk moms på sessionsnivå. Å3 och B7 har nya kontroller av K2, koncern, R30 och R1/R2. Alla tretton kvarstår för slutprov.

## 2026-12-30 — omprov till och med 8b72dd2

295 lokalt verifierade, 21 delvis verifierade och en blockerad. 22 återstår, varav fem P0, 14 P1, en P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md och slutprov.md.

- F07 och F185 är lokalt verifierade för ursprungsfelen. Vid tjänstebortfall finns förklaring och omförsök. Försenade svar byter inte matchningskandidat. Den nya kommunen är inte längre kopplad till den gamlas tabell. Kommunprovet omfattade 1 267 församlingsrader och 290 kommuner. I de fyra skattevyerna kontrollerades 16 uppläsningar från Orca.
- F05 och F06. Rättat förlorad fakturareferens, kunddublett och samtidig ändring av aviseringsval. Momsvalidering godtog tjänstefel och felbesked utan detaljrader. Panel och adapter läser nu samma kontrollresultat. Äldre utkast utan kontrollresultat behöver sparas om före låsning. Stäm av oklar status före nytt försök.
- B7 och B8. Ett öre kunde försvinna och en hel krona visas som noll. Ändrat år, periodlås och bokslutsverifikat kontrolleras på nytt. Ogiltigt datum stoppar K1-utskrift. Stängd vy tar bort utskriftskopian.
- Å4. När två bokslutsdispositioner tog ut varandra kunde K2 iXBRL förlora rader och nothänvisningar som fanns i PDF. Nu prövas även de enskilda raderna och motsvarande fall i åtta balansgrupper, inklusive jämförelseåret.

## 2026-12-30 — omprov till och med ef8fb2c

293 lokalt verifierade, 23 delvis verifierade och en blockerad. 24 återstår, varav fem P0, 14 P1, tre P2 och två utredningar. Alla 317 fynd är spårade i 50 arbeten. Inget fynd är avskrivet. Se docs/audits/system/plan-status.md, lon-ne-verifikationer.md och ars-kvittenser.md.

- F45. De 31 ursprungliga GET-avvikelserna har omprov med dynamiskt genererad klient mot verklig lokal HTTP. Fullständiga svar godkändes och svar utan rätt hölje avvisades. Ekonomiagenten granskade omprovet separat mot 1.07. Det motiverar lokalt verifierad för just detta fynd. Förhandsvisning av verifikationer tar inte längre nummer. Batch, rättelse och återföring har ytterligare kontrollfall.
- F100 och L1. Avkortade personal- och lönerader stoppar visning, förhandsvisning, bokning, AGI och tillämpliga betalningssteg. Tomt utkast kan öppnas. Betalning per person kräver komplett mottagarlista. Utebliven läsning visas med möjlighet till nytt försök.
- B7. Sparat fördelningsbelopp försvann vid underskott. SKV 306 utgåva 18 s. 9 gav efter ändringen 5 930 kr att spara även när avdraget var noll. NE är fortsatt ett utkast.
- D2 och F140. Intygets undertecknare måste matcha handlingen. Förmedling i produktionsgrenen kräver identiska arkiverade och signerade iXBRL-bytes. Osäker kvittens stoppar omförsök. Migration 566 reserverar ett aktivt ärende per bolag, period och miljö före överföring. Databasen avbryter migreringen vid befintliga konflikter. Ingen historik skrevs om.

## 2026-12-29 — omprov till och med ceebebd

292 lokalt verifierade, 24 delvis verifierade och en blockerad. Samtliga 317 fynd i 50 arbeten har en egen rad. Inget fynd är avskrivet. 25 återstår, varav fem P0, 15 P1, tre P2 och två utredningar. Se docs/audits/system/plan-status.md för underlag och versionsgränser.

- F23 och F216 är lokalt verifierade för de ursprungliga observationerna. Av 250 granskade förekomster hade 184 fått ett namn och 66 var dolda kopior till namngivna väljare. Orca läste 17 rapportnamn via AT-SPI. Mobilmenyn gav även en lång uppläsning. Provet omfattade inte fysisk mobil eller ljudkontroll. F211 tappade fokus vid sparad anteckning i ett webbprov. Efter rättning återgick fokus vid både 390 och 1 280 px.
- F216 och F45. Årsmoms följer valt räkenskapsår till utkast och status. Ändrat underlag kräver ny granskning. Importmoms och negativa belopp ingår i presentationen. Båda reskontrorna använder samma saldodag i lista, detalj och Excel. Fördröjda svar från föregående årsurval ersatte inte de aktuella värdena.
- F125. En samtidighetskontroll gav först 123,45 kr i differens. Vid avkortat svar läses nu alla konton tillsammans via migration 565. För 2 002 konton summerades debet och kredit till vardera 20 158,45 kr. Separata rapportanrop kan fortfarande avse olika tidpunkter.
- F100 och L1. Avgifter räknas per procentsats. Underlag 21 028 kr gav 6 606 kr vid 31,42 procent. Två sådana underlag tillsammans gav 13 213 kr. Ändringen rättar inte historiska bokningar.
- F45. Två lokala lönekörningar avslöjade att API-schemat inte motsvarade bokningen och att förhandsvisningen räknade en extra verifikation vid nollavgift. Efter rättning stämde fem verifikationer mot SQL. Semesterlöneskulden behöll noll procent. Löneunderlag i flera sidor samt ändrade skatter och avgifter kontrollerades separat.

## 2026-12-29 — omprov på 1e3d650

F13 kunde verifieras efter att skrivskyddad kontroll av Nordklart visat noll anställda. R5 har nu fyra mätpunkter och två identifierade katalogfrågor. De förklarar inte hela den historiska volymen. R4 hade noll regelkonflikter, båda reglerna väntar på formell validering i drift. I R3 skiljer sig versionsmetadata trots att alla 108 texter matchar. Ingen driftliggare ändrad. Bygget 1e3d650 genererade 363 av 363 statiska sidor. Turbopacks filsystemscache för bygge stängdes av enbart i den lokala byggkopian efter avvikande CSS i ett äldre bygge. Båda kontrollfärgerna stämde. Det lokala prisuppslaget gav PGRST301 och använde reservvärden. Av 120 webbfall på 185321a hade ett fortfarande en kontrastträff. Efter färgrättning gav samtliga tolv riktade omprov på 1e3d650 noll axe-träffar. Fyra vyer hade fortsatt 503 i delanrop till skattetjänster. Typkontroll och projektets spärrkontroller passerade, liksom 439 riktade prov i 34 filer. 53 HTTP-prov passerade och rapportbelopp för 1 000, 2 000 och 2 002 konton stämde mot direkt SQL i separat lokalt prov.

## 2026-12-29 — omprov på 114212e

F97, F147, F187, F191, F209, F211, F212 och F215 fick lokala omprov med tangentbord och Orcas talutdata. Rättningar omfattar redigering av profil, fakturaraders ordning, bestående sparfel, namngivna mallknappar och PDF i separat flik. F216 fick även uppläsningsprov men kräver fortsatt avstämning av skatteunderlaget.

## 2026-12-29 — omprov på e3df1bb

B7 fick separata underlag, kontotyp och kontroll av återföring vid avslut utan övertagande. R30 gav 35 000 kr vid upphörande mot 5 000 kr vid fortsatt drift i exemplet i [bokslutsplanen](plan-bokslut.md). Å4 fick manuella nothänvisningar provade i K2-PDF och iXBRL samt K3-utkast. D2 fick en skrivskyddad historikkontroll med 23 syntetiska fall. [Underlag per fynd](bevis-ar.md).

## 2026-12-29 — omprov på 1d03805

L1 och F100 har månadsavstämning före export och kontroll av betalningsvyn mot löner och XML. April gav 6 773,50 kr på konto 2731 vid 30 000 kr i två utbetalningar. Två samtidiga granskningar för samma ungdomsrabatt lämnade en körning i utkast. F05 och F45 fick tre nya skrivprov för kund, leverantör och artikel. 22 svarskoder korrigerades och upprepad arkivering bevarar tidsstämplarna. Samtliga 36 lokala HTTP-prov i tests/audit/openapi-recovery.spec.ts passerade mot PostgREST med syntetisk kontext.

## 2026-12-29 — omprov på 15be687

För KÖP-6 gav två simulerade betalda besked utan köprad tidigare 200. Efter rättning gav de 500 med sparad felorsak. Återbetalning av en annan betalning påverkade inte den ursprungliga köprätten. Å4 fick fem noter jämförda mellan PDF, iXBRL och underlag. Båda fynden är fortsatt delvis verifierade.

## 2026-12-29 — omprov på cddee03

F17 och F70. Ett bolagsurval för en användare med ett bolag gick igenom 1 705 bolag. Efter 20261229201200 väljs kandidater före samma kontroll. Det riktade semesterprovet gick från 48,62 till 1,89 s på en kopia av samma syntetiska databas. Migration 20261229201300 skapar och kopplar skattekontoutkast atomiskt. Båda tillämpades endast lokalt.

## 2026-12-29 — omprov på 38f89d6

F45 provade 31 tidigare avvikande läsanrop och binär SIE mot lokala API-hanterare. F211 tappade fokus vid misslyckad lagring och rättades. Tolv Chromium-prov i controls604.mjs passerade. D2 skiljer uppladdad, inkommen och registrerad handling. Databasändringen i 20261229201100 tillämpades bara lokalt. Sex simulerade statusar provades genom händelsehanterare, isolerad PostgreSQL, API och webbkomponent.

## 2026-12-29 — omprov på af66a09

En arkivkörning fick PGRST003 med en enda anslutning. Med fyra anslutningar lyckades omprovet. Både stor och liten period hörde till samma syntetiska bolag. Filer med avvikande kontrollsumma och inaktuella lönebesked stoppades i lokala omprov. Testklustren stängdes av efter körning.

## 2026-12-29 — omprov på b6c08d2

En första körning under parallella ändringar blandade äldre kod och migreringar med nya prov för bank och dokument. Nästa körning på d33f33b visade att ett äldre MCP-prov fortfarande simulerade en tom returrad vid lyckad uppdatering. b6c08d2 rättade provsvaret. Det separata provet för förlorad skrivning kräver fortsatt avslag.

## 2026-12-29 — omprov på fa60b26

Första riktade årsrapportkörningen föll på saknad order-metod i testdubbeln och fem sekunders tidsgräns för PDF. Kompletterade dubbeln, provade fel vid läsning av signeringsunderlag och upplysningar. Hela sviten godkänd med 90 sekunders gräns. Arbetslista med 78 kvarvarande ID kontrollerad mot alla 317.

## 2026-12-29 — individuella omprov på 53621c8

Första fulla körningen med pågående filändringar gav två fel i löneprov. Tidigare NE-omprov nådde tidsgräns. Båda grupperna godkända på fast kod. Arkivomprov återläste 14 register och tre bilagor. Nya PostgreSQL-prov omfattade makulering och konkurrerande upplösningar. Inga externa transaktioner.

## 2026-12-29 — slutprov av lokal kod

Första fulla körningen på 550-filers nyinstallation stoppade underskrifter före balansdagen och krävde uttryckligt beslut om historiktabellen. Uppdaterade två PG-provfiler, 17 riktade godkända och sedan 977 av 977 i hela databassviten på uppgraderad kopia. Applikationskod oförändrad efter f384089.

## 2026-12-29 — sjunde genomförandeomgången

Databasens nyinstallation och uppgradering gav samma tio sammanställningar. Den äldre utvecklingskopian kompletterades med 165000. Vid återläsning krävdes samma sökväg för scheman. Ett villkor återgavs med andra parenteser, 256 uttrycksjämförelser matchade. Kontrollsummor för 286 tabeller matchade.

## 2026-12-29 — sjätte genomförandeomgången

Första breda PG-provet på mellankopia gav 967 godkända och 3 fel. Bilagebyte och medlemskontroll för Bankgiro korrigerades. Ny signaturhistorik fick två index. Sju berörda testfiler gick igenom efter uppgradering av samma kopia.

## 2026-12-29 — femte genomförandeomgången

Första nya valutaprovet stoppades när SEK-saldot efter omvärdering jämfördes med ursprungskurs. Avgränsad rättning i 153100 och PG-omprov godkänt. Ny kontroll av liggaren fann felaktig historisk textjämförelse. Två tidigare överhoppade SIE-prov har nu syntetiska data.

## 2026-12-29 — fjärde genomförandeomgången

Databasomgång på tidigare kopia med 524 migreringar gav tre fel. Ny kontroll av ordningen mellan faktura- och betalningsvillkor. Rättade även en gammal testdubbel för påminnelselänk.

## 2026-12-29 — tredje genomförandeomgången

Första breda omprovet gav fyra PG-fel och åtta kassaflödesfel på en äldre kodkopia. Korrigerade datumkontrollens körordning och gamla testförutsättningar. Nytt omprov på gemensam kopia med 524 migreringar.

## 2026-12-29 — andra genomförandeomgången

Reproducerade dubblerad IB, tredubblat resultat efter två omöppningar, typfel vid ändringsbegäran, datumglapp och tre sena betalningshändelser. Rättningar testade med syntetiska data.

## 2026-12-29 — genomförande av åtgärdsplanen

Parallella ändringar för bank och lager, löner, fakturor, API, skatt och bokslut. Se docs/audits/system/plan-status.md. Isolerad PostgreSQL och syntetiska testunderlag.

## 2026-12-29 — rättningsplan för 317 poster

Tre parallella dokumentgranskningar och gemensam plan med sex steg. Kontrollerade de 317 ID mot arkivets HTML och TSV. Ett ytterligare textfel på två sidor rättades med tre regressionstester. Ingen ändring av migreringar, produktion eller betalningar. HTML och PDF byggda lokalt. [Plan](../docs/audits/system/plan.md)

## 2026-12-29 — omprov av hela systemet

Aktiverade granskningen igen. Jämförde 2 890 filer i testkopian, granskade drift med fyra aggregerade läsningar och upprepade prov efter omstart av lokal testmiljö. E1 har även verifierats med svensk klocka vid kalenderår och brutet år. Samma produktversion som den 27 december. [Översikt](../docs/audits/system/helhet.md)

## 2026-12-27 — samlat register och fördjupning

Fördjupade fyra spår med syntetiska data i projektkopia. Upprepade alla nya observationer och kontrollerade registret i två bredder. Inga nya produktionsfrågor, produktändringar eller publiceringar. [Översikt](../docs/audits/system/samlat.md)

## 2026-12-27 — årsredovisning, bokslut och köp

Arbetade på 1b1bee5 med separata spår för kommersiella villkor, bokslut, digital leverans och handlingarnas innehåll. Två historiska fel följdes av ett stängt år. 17/17 balanskonton överfördes rätt. Tillägget med observationer är separat från F01–219. [Fördjupning](../docs/audits/system/arskontroll.md)

## 2026-12-27 — produktionsdatabas och kod

Körde 21 skrivskyddade kontroller mot Nordklarts Supabase, lokala enhetsprov och statisk jämförelse av 1 418 tabell- och fältpar. Sparade aggregerat underlag, SQL och omprov. Ingen produktionsskrivning. [Resultat och omprov](../docs/audits/system/produktion.md)

## 2026-12-27 — knappar, tangentbord och löneunderlag

Fördelade arbetet på menyer, register, ekonomi och reglage. Provade parallellt löneunderlag och betalfil, kompletterade med en tangentbordsgenomgång och knöt testerna till frysta inventeringar. Använde lokal pgflow10 från omgång fyra med blockerad extern trafik, minneslagring och postsimulering. Bokförde åtta syntetiska avyttringar, jämförde SQL och stängde labbet. Inga verkliga transaktioner, utskick, personuppgifter eller produktionsändringar ingick.

## 2026-12-27 — knappar, belopp och återhämtning

Fördelade arbetet på registrering och menyer, verifikationsknappar, datumval samt utlägg och skatt. Återanvände syntetisk kopia pgflow9 före och efter lokal omstart med manuell skatteimport och anonym demo. Validerade provrader mot 15 råserier, stämde av med SQL och stängde labbet. Produktkoden, produktionen och externa tjänster är oförändrade.

## 2026-12-27 — leverans och avstämning

Arbetade på granskningsgrenen med tre parallella granskare. Provade bland annat normala klick, negativa svar, omtag, tomma köer, simulerad leverans och återläsning av filer. En lokal miljöinställning behövde läsas in efter gemensam testkonfiguration innan jobben kunde provas. Endast avslutade provserier ingår i leverans-prov.tsv. Alla 874 rader jämfördes med källfilerna. Båda lokala provmiljöerna stoppades. Inga verkliga utskick, myndighetsinlämningar, publiceringar eller ändringar av produktkod.

## 2026-12-26 — kundarbete, perioder och betalningar

Ny lokal kopia efter omgång fyra, tre parallella granskare och egna kontroller i Chromium, API och PostgreSQL. F99–124 tillkom. Kontrollerade samtliga 1 147 steg mot resultatfilerna, 636 metodpar mot inventering och jämförde tidigare tabeller. 14 separata testfall för granskningsverktygen godkända. Rapporter provade vid 390 och 1 440 px. Teststacken avstängd. Inga ändringar av produkt, produktion eller externa konton. Ingen push eller publicering.

## 2026-12-26 — registrering och bokslut

Utgick från en ny isolerad kopia efter fjärde omgången. Kontrollerade samtliga 13 provserier mot rapporttabellen, följde samma skattejustering till lokalt SRU-utkast och skilde SIE-dubblering från felaktiga årsdateringar. Tidigare kontroller förblev separata. Inga aktiva tillfälliga integrationer vid slutkontroll. Lokalt labb avstängt. Ingen ändring av drift, inga externa sändningar eller underskrifter.

## 2026-12-26 — bokföring och betalningar

Arbetade på separat granskningsgren i en disponibel kopia av det lokala labbet. Upprepade bank- och lagerprov med kontroller i SQL. En tidigare begäran om 920 kr bokfördes 75 ms efter rättelsen till 950 kr. Dokumenterade [F46–70](../docs/audits/system/bokningar.md) och uppdaterade flödesmatrisen. Bokförda provspår bevarades i labbet. Ingen produktändring, extern leverans eller publicering.

## 2026-12-26 — lön, flöden och API

Arbetade på granskningsgrenen med separata prov för lön, transaktioner, planering, API och webb. Följde upp 21 000 kr i grundlön med en sjukdag som gav 19 449,24 kr vid omräkning. Avslutade lokala integrationsklienter, rensade egna löneutkast och avaktiverade provanställningar. [Prov och status](../docs/audits/system/integration.md).

## 2026-12-26 — granskning av gränssnitt och flöden

Granskade UI, register och ekonomi parallellt i samma lokala labb. Fryste [resultat](../docs/audits/system/underlag/index.html) och uppdaterade matrisen. Första genomgångens tillfälliga löneutkast ersattes i omprovet av aprilkörningen. 16 696 reglageförekomster räknar upprepningar. Statisk kod, sidvisning och faktisk interaktion redovisas var för sig. Inga externa utskick, produktionsskrivningar eller rättningar.

## 2026-12-26 — fördjupad systemgranskning

Fördjupade granskningen av 1b1bee5 med syntetiska testdata. Vercels loggar visade sex felposter för Server Action på startsidan under mätperioden. Produktionsprojektet saknades fortsatt i anslutna Supabase-konton. Byggen och fullständiga enhets- och pg-real-sviter återanvändes från grundprovet. Inga produktändringar, publiceringar eller skrivningar i drift. [Fördjupning och omtest](../docs/audits/system/fortsatt.md).

## 2026-12-26 — lokal systemgranskning

Arbetade på separat testgren med `1b1bee5` som bas. Granskade lokala flöden och ekonomiskt facit med syntetiska data. Läste aggregerad Vercel-statistik. Bekräftade två lokala stoppfel och dokumenterade återstående luckor. [Rapport](../docs/audits/system/README.md) och [omkörning](../tests/audit/README.md). Inga ändringar i produkt eller drift.

## 2026-07-29

- Läste hela målbeskrivningen, projektreglerna och befintlig bokslutsarkitektur.
- Checksummade 417 befintliga migrationer och lämnade dem orörda.
- Implementerade tre forward-only migrationer för SIE-identitet/sessioner,
  stödregister samt bokslut/årsredovisning.
- Samordnade dashboard- och v1-SIE-importen med samma identitet, storleksgräns,
  arkiv och statusmodell.
- Byggde historiskt stödregister-API och en period-/företagsbunden arbetsyta.
- Kopplade kontrollstatus, snapshot, disposition och anteckningar till
  bokslutsguiden och årsredovisningen.
- Rättade AR-kontrollkontodrift och utdelningsklassificering.
- Lade unit- och pg-real-tester.
- Installerade låsta npm-beroenden med skrivbar cache.
- Körde 6 109 unit-tester, typecheck, ändrad-fil-lint, lintbaseline, guards och
  produktionsbygge.
- Försökte köra pg-real och migrationsstatus; dokumenterade de verkliga
  miljöblockeringarna utan att markera dem som passerade.

## 2026-07-30

- Kartlade kvarvarande falska blockerare i det historiska bokslutsflödet.
- Införde kanoniska workpapers, källprioritet, append-only historik,
  återimportskonflikt, automatisk refresh och idempotent backfill.
- Samordnade status/belopp/källa mellan databas, API, readiness och UI.
- Lade massbekräftelse utan journal, klassificerad manuell justering,
  resultatdispositionsförslag och explicit kontrollkontomappning.
- Uppdaterade evidensflödet så starkare källor synkroniseras till workpaper.
- Lade diagnostik, teknisk leveransrapport och regressionstester.
- Körde 6 112 unit-tester, typecheck, ändrad-fil-lint, lintbaseline, guards,
  PostgreSQL-parser, migrationslista och produktionsbygge.
- Försökte köra pg-real; dokumenterade `ECONNREFUSED :5432` som
  miljöblockering.
- Återställde mottagen projektbaslinje och etablerade exakt lokal Git-diff.
- Kartlade direktbokning, delbatch, flyktig preview, klientstyrd utdelning och
  det breda SIE-undantaget som konkreta P0-avvikelser.
- Byggde staging → beständig preview → atomisk execute med versionsbundna
  snapshots, reverseringsschema, run-resultat och outbox.
- Samordnade API, wizard, iXBRL och Bolagsverket med den kanoniska kedjan.
- Lade serverbaserad resultatbekräftelse och återläsning av stängd körning.
- Körde typecheck, lintbaseline, guards, 6 114 unit-tester,
  PostgreSQL-parser och produktionsbygge med godkänt resultat.
- Slutförde gemensam projicerad huvudbok, tom gruppersättning, strukturerad
  API-felhantering och periodbunden rapportåtkomst.
- Lade migration 423 med separata justeringskällor, idempotensåterspelning och
  retry/dead-letter-processorer för återföring och outbox.
- Rättade processorns transaktionsgränser, handlerfel och de sista API-/kö-
  kompatibilitetsfallen.
- Slutverifierade 6 120 unit-tester, typecheck, lintbaseline, guards,
  feature-policy, 35 PostgreSQL-statements, migrationsordning och ett komplett
  produktionsbygge med 356 routes/sidor.
- Dokumenterade live-DB och pg-real som ej körda eftersom databas-URL saknas.

## 2026-07-31

- Kartlade execute-kedjan från wizard via route/service till preview, staged
  adjustments, run-tabell, final close, nästa period och IB.
- Identifierade felaktigt partiellt index, för breda RPC-grants, saknad
  `retryable`, textbaserad felklassificering, gissade RPC-resultat, första
  framtida period och blockerad återanvändning av korrekt IB.
- Implementerade migration 424, typade fel/resultat, scope-idempotens,
  statusmaskin, recovery, full audit/outbox och UI-återläsning.
- Upptäckte i andra granskningsvarvet att serverlåsta staging-RPC:er fortfarande
  anropades med användarklient i tre routes och rättade samtliga.
- Lade kombinerat pg-real-scenario för två dispositioner, skatt och
  periodisering samt regressioner för IB, datumglapp och grants.
- Körde och godkände typecheck, 6 128 unit-tester, ändrad-fil-lint, full lint,
  guards, feature-policy, PostgreSQL-parser och produktionsbygge.
- Försökte migrationsstatus och pg-real; dokumenterade saknad DB-URL och
  `ECONNREFUSED localhost:5432` utan att räkna dem som godkända.

## 2026-08-07 — Remediation av systemkonsistensauditen 2026-08-06

Utgångspunkt: `origin/main` @ `a8dee572` (= auditens baseline). Auditrapporten
låg bara på auditbranchen `audit/nordklart-system-consistency-2026-08-06`
(`63849a9d`) och hämtades därifrån; ingen produktionskod ändrades där.

Verifierade varje fynd själv i stället för att lita på rapporten. Resultat som
avviker från auditen:

- **H-04 inte reproducerbar** — produktionsdatabasen är ren och pre-launch;
  de ovillkorliga unika indexen finns redan.
- **M-02 delvis felaktig** — proveniens saknades inte, den härledda TSV:n var
  föråldrad.
- **M-03 delvis felaktig** — den citerade raden i `mark-paid-service.ts` är ett
  balanspredikat i öre, inte en beloppsberäkning.
- **H-06 avgjord empiriskt** — produktion har ingen Supabase-CLI-historik alls,
  så det finns bara en migrationssanning där.
- **R-01 bekräftad som exploaterbar**, men som privilegieeskalering inom en
  tenant (viewer → skriv på bokslutslåsning), inte som cross-tenant-bypass.

Nya fynd som auditen inte hade:

1. pg-real är rött på `main`: 36/501 failar (baslinje 37). Osynligt eftersom
   pg-real bara kördes på `pull_request` och inga PR:er fanns.
2. Migrationsliggaren i produktion saknar 68 rader trots att SQL:en är
   applicerad — och `--db`-kontrollen kunde aldrig se det, eftersom riktningen
   repo→registry beräknades men aldrig jämfördes.
3. Repo-wide typecheck-fel på `main` som `next build` inte fångar.
4. `requireYearEndReportAccess()` hade samma bypassform som R-01.

Kört: `npm ci`, `npx tsc --noEmit` (grönt), `npm run check:guards` (grönt),
`npm run check:skill-provenance` (grönt), unit-tester för berörda områden
(grönt), samt full pg-real mot lokal PostgreSQL 16 med alla 427 migrationer
applicerade — 36 failar, alla pre-existerande (baslinje utan 2026-08-07-
migrationen: 37, dvs. migrationen fixar ett test och bryter inget).

Ej gjort: H-03 (betalningsatomicitet) och H-05 (utbyggd testmatris). Att bygga
ut sviten innan de 36 befintliga failen är rättade ger inget bevisvärde.

## 2026-08-07 (forts.) — pg-real från 37 till 12, fyra riktiga produktionsbuggar

Fortsatte enligt egen prioritering: pg-real före H-03/H-05. Att köra sviten mot
en riktig PostgreSQL visade sig vara det som faktiskt hittade buggar — fyra av
de fem fixarna nedan är verifierade som trasiga även i produktion.

1. **Föräldralös migration.** `20260731163000_year_end_pgcrypto_search_path_repair.sql`
   låg i `supabase/migrations/supabase/migrations/` — en nästlad dubblett.
   Alla konsumenter globbar `supabase/migrations/*.sql`, så runnern, manifestet
   och pg-real-bootstrappen hoppade över den. Den var git-spårad och såg därmed
   levererad ut. Den reparerar `digest`-incidenten; produktion hade fixen
   manuellt applicerad, repot hade den aldrig. Flyttad in i kedjan + ny guard
   som failar på .sql i underkatalog.

2. **SIE undo/replace trasigt i produktion.** `__sie_reverse_import_entries()`
   committar med `commit_method = 'sie_import_reversal'`, men
   `journal_entries_commit_method_check` tillåter inte värdet. Varje undo och
   varje replace rullar tillbaka. Verifierat i produktion. Värdet tillagt i
   vokabulären (migration 20260807130000).

3. **`mark_entry_as_opening_balance` trasigt i produktion.** RPC:n sätter
   `nordklart.allow_source_type_retag`, men härdningsmigrationen 20260801140000
   skrev om `enforce_journal_entry_immutability()` och tappade carve-outen som
   läser flaggan. Återställd verbatim i omfattning (20260807140000).

4. **`delete_last_voucher` trasigt i produktion.** Kontrollerad un-reversal
   sätter `status='posted', reversed_by_id=NULL`, men diff-kontrollen avvisade
   allt utom `status`. `reversed_by_id` är nu undantagen och måste bli NULL.

5. Föråldrade fixtures/assertions: org_number, company_settings, manuell
   kassaavstämning, `YE_READINESS_BLOCKED`-kontraktet, och tre sviter som
   fejkade en reversering med en naken status-UPDATE (numera
   `reversePostedEntry()` som skapar en riktig länkad storno).

Ingen produktionskod försvagades, inget test avstängdes. Varje carve-out som
återställdes är den snävaste som får den parade RPC:n att fungera.

## 2026-08-07 (forts. 2) — pg-real 501/501, tre produktionsbuggar till

Phase 1 avslutad: `npm run test:pg` är **0 failures** (501/501) från en ren
replay av samtliga 433 migrationer. Tre av de sista tolv var riktiga produktfel:

6. **Batchallokering av bank var omöjlig.** H-04-härdningen la
   UNIQUE (company_id, transaction_id) på invoice_payments och
   supplier_invoice_payments samt en trigger som avvisade en transaktion som
   redan hade NÅGON betalningsrad i NÅGON av tabellerna. Men
   `match_batch_allocate()` skapar en betalningsrad per faktura med samma
   transaction_id — en bankgirobetalning som reglerar flera leverantörsfakturor
   är helt normalt. Varje flerfaktura-allokering föll på
   BANK_TRANSACTION_ALREADY_ALLOCATED. Verifierat trasigt i produktion.
   Unikheten är nu per (transaktion, faktura). Belopps-invarianten är orörd:
   allokeringen måste redan exakt motsvara ABS(transaktionsbeloppet).

7. **`is_reconciled` blev NULL för korrekt återskapad AR/AP.**
   `__year_end_open_item_reconciliation_json()` hämtar den valfria externa
   avstämningen med en icke-aggregerande `SELECT ... INTO`. Utan extern
   registrering returneras ingen rad och PL/pgSQL nollställer ALLA målvariabler,
   vilket raderade `:= false` på v_invalidated och
   v_external_source_invalidated. `is_reconciled` är en AND-kedja, så ett NULL
   gör hela uttrycket NULL. Saknad evidens dolde felet (NULL AND false = false);
   i samma stund som sista underlaget bifogades slog resultatet om från false
   till NULL i stället för true — kontrollen blev omöjlig att uppfylla och
   bokslutet permanent blockerat utan något användaren kunde göra.

8. **`imported_from_sie` tappades ur SIE-precedensen** (se separat commit).

Verifierat: replay-grenen i `execute_year_end_closing` returnerar det lagrade
resultatet före varje readiness-kontroll, så äkta idempotent replay kör aldrig
om readiness. Tidigare `manual_cash_reconciliation_missing` vid replay kom från
previewordningen i testet, inte från RPC:n. Ett preview snapshotar readiness och
måste därför skapas EFTER att blockerare är åtgärdade.

Unit: 47 → 43. Se open-blockers punkt 1 för ordningsanmärkningen mot H-03.

## 2026-08-07 (forts. 3) — H-03 påbörjad, total betalningsutestängning hittad

Nionde och tionde produktionsbuggen, och de allvarligaste hittills:
`settle_customer_invoice()` och `settle_supplier_invoice()` committar med
`commit_method` `'atomic_customer_settlement'` / `'atomic_supplier_settlement'`.
Ingetdera värdet lades till i `journal_entries_commit_method_check` i samma
migration. **Varje** kund- och leverantörsbetalning avbryts därför med
constraintbrott och hela transaktionen rullas tillbaka — kärnflödet "markera
faktura betald" fungerar inte alls i produktion. Verifierat mot livedatabasen.

Tredje förekomsten av samma defektform (jfr SIE-reverseringen): en funktion och
den constraint som styr dess skrivningar införs i samma migration och är ändå
oense.

Dolt eftersom pg-real bara körde ROLLBACK-vägen för settlement-kontraktet.
Ingen test drev någonsin en settlement till framgång. Nu täckt av
`settlement-atomicity.pg.test.ts`: postat verifikat med verifikationsnummer, en
betalningsrad kopplad till det, korrekt paid_amount/remaining_amount/status/
paid_at, delbetalning, idempotent replay, payload-hash-återanvändning,
cross-company-nekande, valutamismatch, stale expected-remaining och icke
betalbar status. Bevisat med ren A/B-replay: utan migrationen failar 4 tester
med constraintbrottet, med den 8/8 gröna.

`tests/pg/setup.ts` har nu `withServiceRole()` — de finansiella RPC:erna kräver
`require_service_role()`, som läser JWT-claim, inte PostgreSQL-rollen.

pg-real: 509/509. Unit: oförändrat 43.

## 2026-08-07 (forts. 4) — build grön, unit-baslinjen mätt mot main

`npm run build` kördes till slut: **exit 0**. Det var den sista overifierade
punkten i Definition of Done som gick att köra här.

Mätte unit-sviten på `origin/main` för att avgöra om grenen är mergebar:
main har **47 failures i 8 filer**, grenen har **43 i 6 filer**. Felen är alltså
ärvda, och grenen är strikt bättre på varje mätt axel. CI på main har varit röd
utan att någon sett det — vilket var remediationens första fynd.

Lade grunden för de återstående 43 (commit 9e97822): separat service-klientkö,
settlement-helpers och modulmockar som sprider `importOriginal`. Ingen ändring i
antal fel — kvarvarande arbete är per-test query-sekvensering. Metoden för att
härleda routernas verkliga läsordning finns i `open-blockers.md` punkt 1.

Obs: `git checkout origin/main -- .` återintroducerar den nästlade
`supabase/migrations/supabase/migrations/`-filen. Den togs bort igen och
`check:migrations` (som nu har en guard mot nästlade .sql) passerar.

## 2026-08-07 (forts. 5) — unit 47 -> 19, tre produktionsbuggar till

`match-invoice` är helt grön (31/31). pg-real 509/509. Alla guards, typecheck,
lint, build gröna. Unit: 19 kvar.

Tre nya produktionsbuggar, alla hittade genom att spåra vad routen FAKTISKT gör
i stället för att anta att testet var föråldrat:

11. **Force-override var dokumenterad men aldrig implementerad.**
    `MatchInvoiceSchema` tar `force` + `expected_journal_entry_id`, validerar att
    det andra krävs när det första är satt, och beskriver kontraktet i detalj —
    servern ska omdetektera kandidaten och bara godta override om id:t stämmer.
    Routen läste aldrig `expected_journal_entry_id` och använde `force` enbart
    till `forceIgnored: Boolean(force)`. Soft-duplicate-guarden är heuristisk
    (samma belopp, samma datum), så falska positiva är väntade — en användare som
    granskat verifikatet och korrekt svarat "detta är inte samma betalning" kunde
    **aldrig** slutföra matchningen. Nu implementerad som confirm-what-you-saw.

12. **FX-residual tappades när en SEK-skuld betalas i utländsk valuta.**
    `exchangeRateDifference` nycklades på FAKTURANS valuta:
    `invoiceCurrency === 'SEK' ? 0 : ...`. Omvända fallet — SEK-faktura betald
    från ett valutakonto där `amount_sek` skiljer sig — gav 0. Att betala en
    1 000 SEK-skuld med en kortrörelse värd 1 063 SEK är en realiserad förlust på
    63 SEK som aldrig nådde 7960/3960. Beräknas nu alltid som
    `roundOre(bookedSek - actualBankSek)`; vid SEK/SEK är de lika och värdet 0,
    och byggaren lägger bara en FX-rad vid nollskilt värde.

13. **Saknad `exchange_rate` tolkades som paritet.** `Number(invoice.exchange_rate ?? 1)`
    bokade en 25 USD-skuld som 25 SEK. Frånvaron är nu explicit: utan kurs kan
    AP-bokat SEK inte härledas, så betalningen bokas till faktiskt bankbelopp och
    ingen FX-differens attribueras.

Dessutom återställd FX-proveniens (`exchange_rate` + `rate_source`) i
matchningens audit trail, och `overpayment_amount` i felsvaret vid
cross-currency-överbetalning.

Testinfrastruktur: `enqueueFor()` gör mocken nycklad på relation/RPC-namn i
stället för positionell FIFO. Den positionella kön var grundorsaken till att en
rutinmässig omordning i routen svälte 18 tester och gav orelaterade
assertionsfel långt från orsaken.

## 2026-08-07 (forts. 6) — unit-sviten grön (0 av 6163), femtonde produktionsbuggen

`npm test`: 6163 passerade, 0 failade, 3 skippade (samma tre som tidigare —
orörda). Utgångsläget var 47 failures och `origin/main` har fortfarande 47.
pg-real 509/509. typecheck, lint, guards, feature-policy, skills, provenance
och build gröna.

15. **`supplier_invoice.paid` slutade emitteras.** `127bcf1` flyttade
    leverantörsbetalning bakom `settleSupplierInvoiceAtomic` och tog i samma veva
    bort `eventBus.emit` ur BÅDA mark-paid-routerna (dashboard + v1). Eventet
    står som `delivered: true` i `lib/webhooks/event-catalog.ts` och är den enda
    signal en integratör får för en leverantörsbetalning; kundsidan behöll sitt
    `invoice.paid` inne i sin service, så bortfallet var ensidigt och tyst.
    Återställt i servicen i stället för i routerna, så alla fyra anropare beter
    sig lika. Placerat under idempotens-short-circuiten: ett omförsök löser upp
    till samma committade betalning och får inte leverera ett andra event.
    Payloaden hydreras från den committade raden, med den obetalda snapshoten
    sammanslagen med RPC-resultatet som fallback.

De fyra sista testfilerna klassade före åtgärd:

- **v1 invoices mark-paid (3) och v1 supplier-invoices (3) — MOCK_STALE.**
  Båda sviterna mockar API-nyckelklienten (`createServiceClientNoCookies`) men
  inte `createServiceClient`, som settlement-servicen faktiskt använder. Routen
  byggde en riktig Supabase-klient och föll på saknade credentials. Varje svit
  har nu en egen settlement-klient som täcker replay-uppslaget, settle-RPC:n och
  hydreringsläsningen. Kundsidans ekar tillbaka `p_draft_journal_entry_id` så
  accrual- och kontantfallen fortsatt bevisar att de stagar olika verifikat.
- **stripe/webhook (2) — TEST_STALE.** En slutförd checkout kör numera två
  RPC:er: finalisering plus engångsköpets livscykel. Testet låste totalen till
  1. Nu låses den exakta ordnade sekvensen i stället, så det fortfarande failar
  om något anrop tappas, dubbleras eller byter ordning.
- **supplier-invoices mark-paid (2) — 1 PRODUCT_BUG (bug 15 ovan), 1
  TEST_STALE** (routen läser `company_settings` före servicen gör det, så den
  positionella kön gav accounting_method-raden till fel läsare).

Kontraktet från bug 15 är nu låst på servicenivå i
`lib/supplier-invoices/__tests__/mark-paid-service.test.ts`: emitteras vid
verklig settlement, emitteras INTE vid replay, faller tillbaka korrekt när
hydreringen är tom, och en trasig event-bus får inte fälla en redan committad
betalning.

## 2026-08-08 — H-03 stängd: settlement skapar sitt eget verifikat

Unit 6163/6163, pg-real 529/529 (var 509), typecheck/lint/guards/feature-policy/
skills/provenance/build gröna.

`settle_customer_invoice` / `settle_supplier_invoice` tog ett draftverifikat som
applikationen redan hade committat i en EGEN transaktion, och annullerade det
efteråt om settlementet rullade tillbaka. Den kompensationen är per definition
best effort: en process som dör mellan de två satserna lämnar ett verifikat utan
betalning bakom sig. Det var det tredje tillståndet H-03 handlade om.

Genomfört exakt enligt designen i `decisions.md` (2026-08-07):

1. `plan*`-varianter av alla fyra radbyggarna returnerar `CreateJournalEntryInput`
   utan att skriva. `create*` är kvar som tunna wrappar — alla andra anropare är
   orörda och beteendet är oförändrat.
2. `20260808120000_settlement_creates_its_own_voucher.sql`:
   `create_planned_draft_entry()` (delad, service-role, låser perioden, slår upp
   `account_id` mot företagets kontoplan, avvisar okända konton och obalanserade
   planer) plus `settle_customer_invoice_v2` / `settle_supplier_invoice_v2`.
   Allt efter verifikatskapandet är byte-identiskt med v1. v1 ligger kvar.
3. Servicelagren skickar planen som `p_journal` och resolvar voucher-serien som
   en läsning. Draft-annulleringen är borttagen.

Radlogiken flyttades INTE till PL/pgSQL. RPC:n persisterar en plan den får; den
avgör aldrig vilka konton en betalning träffar.

`settlement-v2-atomicity.pg.test.ts` (20 tester) bevakar rätt invariant: inte att
happy path fungerar, utan att ett avvisat settlement inte lämnar NÅGOT verifikat
kvar — inte ens ett annullerat. Åtta av testerna avvisar via olika vägar (ej
betalbar, stale remaining, fel företag, obalanserad plan, konto utanför
kontoplanen, fel `source_id`, fel `source_type`, låst period) och kräver att
`journal_entries` för källan är tom efteråt.

`check:financial-hardening` kräver nu v2-anropen och förbjuder `createDraftEntry(`
och `from('journal_entries')` i båda servicelagren, så mönstret inte kan smyga
tillbaka.

Testklassning för de sex sviter som behövde ändras: samtliga TEST_STALE mot ett
avsiktligt ändrat kontrakt (planering i stället för staging). Inga assertions
försvagades — argumentindex flyttades där signaturen tappade `userId`/`options`,
och v1-sviternas `journal_entry_id` härleds nu ur planens `source_type`, vilket
fortfarande skiljer accrual- och kontantvägen åt.

## 2026-08-08 (forts.) — H-05, Stripe, redefinitionsgranskning och FYRA säkerhetsfynd

unit 6175/6175, pg-real 640/640 (var 529), typecheck/lint/guards/build gröna.

### Nya produktionsbuggar

16. **`__year_end_prior_result_transfer` committade med `commit_method='system'`**
    som CHECK-constraintet förbjöd → 23514. Tredje instansen av samma klass.
    Träffar andra på varandra följande bokslut för ett AB (omföring 2099→2098).
    Alla befintliga bokslutstester stänger ett FÖRSTA år, som saknar 2099-saldo
    — samma success-path-blindfläck som de två settlement-incidenterna.
    Hittad av drift-guarden som byggdes för att fånga just detta.

17. **Fyra vyer läckte över tenantgränsen.** En vy kör med ÄGARENS rättigheter
    om den inte har `security_invoker = true`. `customer_ar_balances`,
    `company_commercial_usage_v`, `company_effective_commercial_limits_v` och
    `agency_commercial_usage_v` saknade tenantfilter, ägdes av superuser och var
    SELECT-grantade till `authenticated`. Mätt som vanlig medlem i ett företag:
    388 / 4 433 / 22 165 / 104 främmande rader. `customer_ar_balances` innehåller
    kundreskontra per företag — varje tenants orderbok läsbar för alla andra.

18. **`commit_journal_entry` saknade auktorisering helt.** SECURITY DEFINER,
    EXECUTE till anon+authenticated via PUBLIC-granten, och `auth.uid()` användes
    bara som attributionsfallback. En autentiserad medlem i vilket företag som
    helst kunde posta ett annat företags utkastverifikat. Postade verifikat är
    oföränderliga enligt lag — offret kan bara stornera, så båda verifikaten
    ligger kvar permanent. Samma anrop som `anon` nådde också
    verifikationsnumret; det stoppades en sats senare enbart av att en
    icke-definer-trigger saknar SELECT på `journal_entry_lines` för den rollen.

19. **147 write-policies auktoriserade på läsmedlemskap.** `company_id IN
    (SELECT user_company_ids())` betyder "är medlem", vilket en viewer är. 57
    tabeller — leverantörsfakturor, betalningar, lönekörningar, kontoplanen,
    räkenskapsår — lät en viewer INSERT/UPDATE/DELETE. Supabase publicerar
    PostgREST med användarens egen JWT, så appens `requireWrite` är inte
    kontrollen: en viewer kan PATCH:a `/rest/v1/supplier_invoices` direkt.
    `invoices`/`journal_entries` hade redan rätt predikat; ändringen hade aldrig
    spridits vidare.

### Redefinitionsgranskningen (P10/P11)

253 objekt är definierade i mer än en migration. 41 kritiska spåras nu i
`supabase/critical-object-redefinitions.json`. Två pass: kronologisk
token-diff, och — den avgörande — tokens som finns i historiken men saknas i
den definition som faktiskt överlevde. Fyra flaggade, alla fyra verifierade
individuellt och benigna (delegationskedjor, uppgradering till den kanoniska
resolvern, ett medvetet hårdfel). `npm run check:redefinition` failar nu bygget
när antalet definitioner för ett spårat objekt ändras.

### Nya guards som inte kan tystna

- `commit-method-provenance` jämför varje `commit_method`-literal som någon
  live-funktion skriver mot CHECK-constraintet.
- `security-definer-search-path` kräver pinnad search_path på alla SECURITY
  DEFINER och att pgcrypto-anropare behåller `extensions` på vägen.
- `view-tenant-isolation` failar på ny definer-vy som är tenantläsbar.
- `tenant-isolation-matrix` failar på write-policy som auktoriserar på
  läsmedlemskap.

Samtliga läser live-katalogen, inte migrationstexten, så de bedömer den
definition som överlevde alla senare redefinitioner.

## 2026-08-21 — P0-härdning deployad till produktion

unit 6193/6193, pg-real 696/696 (96 filer), typecheck/lint/7 guards/feature-policy
gröna, 454 migrationer replayar rent från tom databas.

Fyra migrationer deployade via `deploy-migration-via-mcp.mjs` + Supabase MCP,
i versionsordning, med checksumverifiering i databasen före varje `EXECUTE`.
Liggaren står på **454**, staging tömd.

### Vad som rättades

1. **MFA-bypass.** `shouldEnforceMfa` undantog varje konto med `bankid_linked`.
   `POST /bankid/link` sätter den flaggan på ett befintligt lösenordskonto, och
   flaggan säger ingenting om hur den *aktuella* sessionen upprättades — så att
   länka BankID tog bort andra faktorn från lösenordsinloggningen. Undantaget
   kräver nu också att kontot saknar eget lösenord.

2. **Storno/rättelse var inte atomiska.** `reverseEntry` gjorde 5+ skrivningar,
   allokerade verifikationsnumret i förväg (varje senare fel brände ett nummer)
   och postade med rå `UPDATE status='posted'` — förbi `commit_journal_entry`
   och därmed förbi anon-guarden och skrivkontrollen från 20260808190000.
   `reverse_journal_entry_v2` gör allt i en transaktion. Planen byggs i TS.

3. **Falsk betalvägg.** Vy-fallbacken i `listCompanyFeatureAccess` tappade
   `reason`; layouten litade på `enabled === false`. Degraderade rader
   om-verifieras nu via `checkFeatureAccess`.

4. **Personnummer.** `customers.personal_number` skrevs aldrig av någon
   kodväg — formuläret samlade in det och båda routes utelämnade det. Nu
   inkopplat och krypterat (`_enc` + `_last4`); klartextkolumnen borttagen
   efter att migrationen bevisat att den var tom (0 rader i produktion).

5. **Signaturbevis.** `markSignatureSigned` fyllde aldrig
   `signer_personnummer_hash`/`_encrypted`, och felet sväljdes — samtycket
   registrerades, sessionen blev `complete`, signaturbegäran stod kvar
   `pending`. `record_bankid_consent_v1` skriver allt i en transaktion.

### Produktionsbugg som hittades på vägen

`audit_annual_report_document_change` delas av tre tabeller men läste
`NEW.created_by`, som bara en har. TG_TABLE_NAME-guarden skyddar inte:
PL/pgSQL cachar planen på funktionen, inte per radtyp. När en backend kört
triggern för `annual_report_presentation_reclassifications` dog nästa skrivning
mot `arsredovisning_signature_requests` eller `arsredovisning_narratives` på
samma connection med `record "new" has no field "created_by"`. Årsredovisnings-
signering gick alltså sönder beroende på vad den poolade anslutningen råkat
röra först. Testet reproducerades mot den gamla definitionen före fixen.

### Verifiering mot produktion efter deploy

Content-fingerprint mot ren replay: `column`, `constraint`, `index`, `policy`,
`rls`, `trigger`, `view` identiska. `function` identisk (**283 /
c3212a5026000b9eb0304bafd00c1061**) när extension-ägda objekt exkluderas —
produktion installerar `btree_gist` i `public` (188 funktioner), den lokala
bootstrappen i `extensions`. Det är miljöskillnad, inte drift.

**Ny observation, ej åtgärdad:** grant-raderna skiljer sig (`table_grant`
2 395 lokalt mot 6 198 i produktion, `function_grant` 632 mot 703). Det är
Supabases default-grants. De är verkningslösa här — `anon` har `rolbypassrls`
= false, 0 av 279 tabeller saknar RLS, och **0 policies nämner `anon`**, så
anon matchar ingen policy och ser ingenting. Men det betyder att den lokala
pg-real-replayen grantar *mindre* än produktion: ett test kan passera lokalt
för att granten saknas, medan produktion bara har RLS som grind. Bör tas upp i
nästa granskningspass.

Nya funktioners rättigheter verifierade i produktion:
`reverse_journal_entry_v2`, `record_bankid_consent_v1` och
`create_planned_draft_entry` är service_role-only; `commit_journal_entry` är
fortsatt `authenticated` (den bär sin egen anon-guard och skrivkontroll).

### Nya guards

- `internal-links` — failar på intern länk utan route bakom sig. Reproducerar
  båda 404:orna (`/documents`, `/inbox`) mot den gamla koden.
- `financial-hardening` kräver storno-RPC:n och förbjuder både postning utanför
  `commit_journal_entry` och förhandsallokerat verifikationsnummer i motorerna.
- Tre nya service-role-anropsställen granskade i
  `docs/audits/2026-08-21-service-role-additions.md`.

## 2026-08-21 (forts.) — BankID-konvergens, Skatteverket-ombud, röjning

Tre commits till på `claude/nordklart-production-ready-w4szxu`, fem migrationer
deployade till produktion (ledger 454 → 459, staging-tabellen tom efteråt).

### BankID (`2a428a5`, migrationer 20260821160000/170000/180000)

Login var det enda BankID-flödet som inte gick via `getBankIdProvider()`.
Konsekvenserna: `NEXT_PUBLIC_BANKID_ENABLED` stängde av samtyckessignering men
inte inloggning; en hostad deploy med trasig provider-registrering hade inget
skydd mot att falla igenom till mock; och det enda flöde som delar ut en
session lämnade inget spår. Start/poll/complete/link/cancel går nu genom
providern. `BankIdProvider` fick `result()` — en idempotent läsning av ett
avslutat ärende, eftersom completion-steget måste härleda utfallet från
providern i stället för att tro på webbläsaren, och `collect()` konsumerar
progress.

`bankid_sessions.user_id` är nullbar för `purpose='auth'` (CHECK), eftersom ett
login-ärende startar innan kontot är känt. RLS behövde ingen ändring:
`user_id = auth.uid()` är aldrig sant för NULL. Oanspråkade rader städas efter
30 dagar från dygnscronen.

`bankIdStartCooldowns` (in-memory Map, per instans, tom efter varje cold start)
ersatt av `checkDurableRateLimit`: Upstash när det finns, annars fixed-window i
Postgres, **fail-closed** — varje start är en debiterad TIC-session och rutten
är oautentiserad.

QR-koden räknade `setInterval`-tick sedan mount. BankID:s `time`-fält är
sekunder sedan *ordern skapades på servern*. Skillnaden är starttiden, varje
långsam HMAC, och tiotals sekunder i en bakgrundsflik där intervallet stryps —
varefter varje skanning misslyckades. Nu klockbaserat mot ett serveransatt
ankare.

Borttaget: BankID-signup (ingen entry point, skapade konto utan avtal, plan
eller bolag — CWE-287-guarden är nu strukturell i stället för en gren),
`user_identity_verifications` (tom i både replay och produktion, aldrig
skriven, dubblerade `bankid_sessions`).

### Skatteverket (`bba74ef`, migrationer 20260821190000/200000)

`skatteverket_ombud_authorizations`: `status='active'` går bara att nå genom ett
observerat providersvar. Inga skrivgrants till anon/authenticated, RLS bara
SELECT, skrivning via service-role-RPC som *härleder* status ur observationen,
CHECK-villkor som binder status till bevis, och en trigger som vägrar varje
skrivning RPC:n inte gjort — så en framtida service-role-väg kan inte heller
sätta den för hand. Verifierat i produktion: `authenticated` kan varken köra
RPC:n eller INSERT:a.

Verdikt härleds bara ur två svar: lyckat anrop → `active`, 403 med
behörighetstext → `denied`. En 500, en 401, en utgången session eller ett
saknat scope säger ingenting om behörighet, och `denied` ur något av dem hade
strandat ett giltigt ombud.

Retry: `skvSysorgRequest` hade ingen alls. Nu bounded, med två regler — aldrig
POST (Skatteverket har ingen idempotensheader; en timad POST kan redan ha
lämnat in, och ett lyckat andra försök ger två deklarationer), och bara
timeout/429/502/503/504 med exponentiell backoff + full jitter.
`skatteverket_api_requests` fick `idempotency_key`, `attempt_count`,
`next_retry_at`.

Även: `getSkvSysorgAccessToken()` gate:ar nu på samma predikat som
readiness-panelen, och de två moms-övergångarna krävde bara `if (data)` — ett
200 med tom kropp hade flyttat en inlämning till `signed_submitted`.

### Röjning

Rotartefakterna borta (`nordklart-canonical-year-end.patch` — verifierat att
den varken applicerar eller reverserar — plus `apply.sh`, som `rm -rf`:ade
sökvägar i vilken katalog den än pekades mot). `findings.md` (116 KB, frusen
2026-04-22) statusmärkt och flyttad till `docs/audits/`.

`.env.example` fanns inte, och `docker-entrypoint.sh` hänvisade till en
`.env.docker.example` som aldrig legat i repot. Nu finns filen, och
`scripts/checks/env-example.mjs` failar när kod läser en variabel den inte
nämner. Guarden ser även indirekta läsningar (`firstEnv`/`boolEnv`,
`aliases:`-listorna, `env.NAME` i readiness-registret) — det var de ~23
Skatteverket-variablerna en `process.env.NAME`-scan missar helt.

### Kvar till nästa pass

Grant-divergensen mot produktion (se ovan) är fortfarande bara antecknad.
`enforceSkvRateLimit` i `lib/skatteverket/sysorg/client.ts` är samma
per-instans-räknare som BankID-cooldownen var; den är en artighetsstrypning mot
SKV, inte en säkerhetskontroll, och byts bara om granskningen visar att det
spelar roll.

### Andra granskningen (§90) — ett kritiskt fynd

Granskningen började med att göra pg-real-replayen *trogen* i stället för
smickrande. `tests/pg/bootstrap-plain-postgres.sql` grantade default-privilegier
till `authenticated, service_role` och utelämnade `anon`, medan produktionen
grantar anon allt. Replayen var alltså säkrare än produktionen — den farliga
riktningen: en saknad kontroll var onåbar lokalt och öppen live, och sviten blev
grön i båda fallen.

Med anon tillagd syntes det direkt: **144 SECURITY DEFINER-funktioner i
`public` kunde köras av anon**, varav 39 utan någon egen kontroll.
Reproducerat: `SET ROLE anon; SELECT public.company_entity_type('<valfritt
bolag>')` → `aktiebolag`. Även `check_email_exists` (användarenumerering) och
skrivande funktioner som `seed_chart_of_accounts` och `finalize_sie_import`.

Åtgärdat i `20260821210000` genom att ta bort granten i stället för att lappa 39
funktionskroppar — inget i produkten anropar en SECURITY DEFINER-funktion som
anon (verifierat över `app/`, `lib/`, `components/`, `extensions/`).
Produktionen: 144 → 0. `authenticated` (160) och `service_role` (223) orörda,
`user_company_ids` fortsatt körbar för authenticated, prisvyerna fortsatt
läsbara för anon.

Notera: `ALTER DEFAULT PRIVILEGES … REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`
gör **inte** vad man tror. PostgreSQL lägger sin inbyggda `GRANT EXECUTE TO
PUBLIC` ovanpå `pg_default_acl`, så en nyskapad funktion kommer ut
anon-körbar oavsett. Det som håller ytan stängd är
`tests/pg/anon-security-definer-surface.pg.test.ts`, som failar så fort någon
SECURITY DEFINER-funktion i `public` blir anon-körbar igen. Ett av testfallen
skapar med flit en sådan funktion och verifierar att den ÄR öppen, så skälet
till att per-funktions-REVOKE är obligatoriskt står skrivet där nästa person
läser det.

Grant-divergensen som stod som "ej åtgärdad" i förra anteckningen är därmed
avklarad: den lokala replayen har numera produktionens grant-hållning, och de
invarianter som gör tabellgranten verkningslös (RLS på alla tabeller, ingen
policy nämner anon) är testade i stället för antecknade.
