# Årsredovisning för aktiebolag • bygg- och rättningsplan

**Underlag granskat 29 december 2026.** Börja med mindre privata svenska aktiebolag. Kontrollera samma företag och år genom både engångsköp och abonnemang. Rätt till tjänsten avgörs av köpet. Vilka handlingar som krävs avgörs av företaget, räkenskapsåret och reglerna. Rutorna nedan är öppna tills angivet prov har dokumenterats.

## 1. Stoppa felaktig leverans först

- [ ] **Dokumentansvarig, P0.** Stoppa färdigställande vid motstridiga jämförelsetal, obalanser, avvikande anläggningsnot eller ofullständigt underlag. Tillåt tydligt märkta utkast med länk till varje fel. Använd samma kontroll i webb, API, PDF, iXBRL och förmedling. Se [X1–X4](djup-digital.md) och [F77–80](bokslut.md).
- [ ] **Ansvarig för inlämning, P0.** Spärra intyg utan styrkt fastställelse eller när beslutet inte kan återges korrekt. Stoppa automatisk registreringsstatus på generella avslut. Separera dessa två spärrar så att ett fungerande pappersflöde kan användas självständigt. Se [D1–D4](ars-digital.md).
- [ ] **Redovisningsansvarig.** Inventera berörda versioner per bolag och år. Jämför sparad handling, stämmoprotokoll, bokföring och faktisk kvittens. Markera saknade bevis som oklara. Bevara original och logg. Bedöm beslutad, inlämnad eller registrerad handling individuellt med bolaget, eventuell revisor och vid behov Bolagsverket innan någon rättelse skickas.

## 2. Bestäm regelverk innan kunden betalar

**Lag.** Aktiebolag ska upprätta årsredovisning även vid vila eller låg omsättning. Bokslut och inkomstdeklaration är separata steg. Se [BFL 6 kap. 1–2 §§][bfl], [ÅRL 1 kap. 3–4 §§, 2 kap. 1 §][arl] och [ABL 9 kap. 1 §][abl].

- [ ] Läs företagstyp, koncernroll, marknadsnotering, verksamhet, startdag, period, tidigare års siffror och valt regelverk. Hänvisa enskild näringsidkare till rätt bokslutsprövning. Avgränsa specialreglerade företag, koncernredovisning, hållbarhetsrapportering och andra fall utan verifierat stöd före köp. Se [Å3](arskontroll.md) och [KÖP-1–4, KÖP-7](ars-kop.md).
- [ ] Pröva större företag separat vid handel på reglerad marknad eller motsvarande utanför EES. I storlekstestet ska minst två av samma tre villkor vara uppfyllda vart och ett av de två senaste åren. Gränserna är **över** 50 medelanställda, 40 miljoner kr i balansomslutning respektive 80 miljoner kr i nettoomsättning. Pröva koncernen för sig. Skilj saknat jämförelseår i ett nytt bolag från misslyckad inläsning.
- [ ] Avgör revision separat. Kontrollera bolagsordning och koncern. Ett privat AB som hade registrerad revisor vid årets slut ska ha revisionsberättelse för det året. För möjligheten att välja bort revisor gäller motsvarande tvåårstest med gränserna 3 anställda, 1,5 miljoner respektive 3 miljoner kr.

**Norm.** Välj en hel version enligt [BFN:s periodtabell][bfn]. Spara regelverk, version, tillämpningsskäl och svar med året. Läs övergångsreglerna vid byte. Testa följande gränser med samma bolagsuppgifter.

| Räkenskapsår | Version och förväntat utfall |
|---|---|
| Inlett 1 juli 2024–31 december 2025, inklusive kalenderår 2025 | [K2 tidigare][k2a] eller [K3 tidigare][k3a], med undantaget nedan. Äldre perioder kräver egen versionskontroll. |
| Nystart efter 30 juni 2025, förlängt första år som slutar 31 december 2026 eller senare | [K2 ny][k2] eller [K3 ny][k3] redan första året. Prova 1 juli 2025–31 december 2026. |
| Inlett efter 31 december 2025 | Nya versionerna. Ett annars K2-berättigat AB med utländsk filial under året får inte längre välja K2. |

- [ ] **Nya K2 1.1–1.1A.** Uteslut bland annat publikt AB, moderföretag i större koncern, moderföretag i mindre koncern som upprättar koncernredovisning, bostadsrätts- och bostadsföreningar, utlandsfilial, aktierelaterade ersättningar för förvärv, angivna sammansatta instrument och kryptotillgångar. Pröva undantaget för enstaka användning eller mottagande av krypto som betalningsmedel.
- [ ] **Nya K2 1.1B–C.** Utgå från senast färdigställda årsredovisning för väsentlig uppskjuten skatteskuld enligt 1.1B eller byggnader som genererar minst 75 procent av nettoomsättningen. Dessa hinder gäller inte vid högst ett överskridet tvåårsvillkor enligt 1.1C (3, 1,5 miljoner, 3 miljoner) eller om företaget tillämpade K2 föregående år och normalt inte omfattas av 1.1B. Undantagen gäller bara 1.1B. Testa 74,99 och 75 procent med och utan undantag.
- [ ] **Produktval.** Ersätt tyst K2-val i `lib/bokslut/arsredovisning/build-data.ts` med ett motiverat beslut eller en begäran om komplettering. Bevara vald version när bolagsinställningen ändras. Visa K3 som utkast så länge `version-service.ts` stoppar leverans. Kräv särskild prövning av ingångsbalans, jämförelser och övergångsupplysningar enligt K3 kap. 35 före första K3-leverans.

## 3. Bygg en gemensam årsredovisning

- [ ] **Produktval.** Använd samma bolags- och periodkontroll i samtliga steg. Visa exakt vilket år som verifieras och vad som behöver kompletteras. Prova årsväxling, återgång till utkast och stängt år utan läsbart resultat. Returnera begripliga fel för känt hinder, inklusive saknat bokslut vid iXBRL-export. Se [E1–E7](hel-kop.md), [F16, F77–80, F140](matris.md).
- [ ] Frys ett versionsbundet underlag med ingående balanser, årets rörelser, bokslutsposter, fastställd jämförelse, anläggningsregister per balansdag, noter och manuella beslut. Registrera källa och justering per rad. Beräkna i ören, avrunda för presentation och stäm av både före och efter avrundning. Redovisa varje differens öppet.
- [ ] Använd en gemensam modell för skärm, PDF och digital kopia. Varje fält får villkor, källa, värde, enhet, period och hänvisning till regel. Tillåt svaren ja, nej, ej tillämpligt med skäl och okänt. Stoppa väsentliga okända uppgifter. Ett läsfel får aldrig bli ett nekande svar.

**Lag och norm.** Följ [ÅRL 2 kap. 1–6 §§, 3–6 kap. och bilagorna][arl]. Ordningen följer K2 3.2, 4.9–12, kap. 5, 18 och 21 eller K3 3.10 och kap. 4–8. Kräv överskådlighet, god redovisningssed och rättvisande bild.

| Del | Vad byggaren ska visa och stämma av |
|---|---|
| Identitet | Årsredovisning, registrerat namn, organisationsnummer, säte, eventuell likvidation, period, balansdag, svenska, redovisningsvaluta och enhet. Säte hämtas separat från postort. Äldre K2 3.6 kräver namn, organisationsnummer, eventuell likvidation och sidnummer på varje sida. Punkten är upphävd i nya K2. Behåll uppgifterna i PDF som produktval. |
| Förvaltningsberättelse | Verksamhet, utveckling, ställning, resultat, väsentliga händelser under året, egna aktier och andra tillämpliga upplysningar. Specificera alla förändringar i eget kapital i K2. K3 med separat räkning placerar den efter balansräkningen. Visa styrelsens och eventuell VD:s förslag till disposition av hela fria egna kapitalet, inklusive förlust. K2 5.8 kräver hela kronor eller euro i dispositionen enligt 3.9. |
| Flerårsöversikt i K2 | Visa aktuellt och tre föregående år i tillämplig omfattning. Stäm av nettoomsättning, resultat efter finansiella poster och soliditet (justerat eget kapital delat med balansomslutningen). Hantera nollbas särskilt. Begär kommentar vid mer än 30 procents omsättningsvariation. Prova 100 till 130 respektive 131. Förkortad resultaträkning visar bruttoresultat. Nya 5.5 undantar då uttryckligen kommentaren. Äldre 5.5 saknar den meningen, så pröva äldre fall separat. |
| Resultaträkning | Mappa varje konto till tillåten uppställning. Kontrollera intäkter, kostnader, avskrivningar, finansnetto, bokslutsdispositioner, skatt och årets resultat mot bokslutet, inklusive föregående år. Uteslut dubbelräkning av resultatöverföringen. |
| Balansräkning | Dela upp tillgångar, eget kapital, obeskattade reserver, avsättningar och skulder. Stäm av båda åren och förklara omklassificeringar. K3 29.37 kräver bruttoredovisning av obeskattade reserver och bokslutsdispositioner i juridisk person. Särredovisa inte uppskjuten skatt på just dessa reserver. Se [B3](ars-bok.md). |
| Kassaflödesanalys | Obligatorisk för större företag och bostadsrättsföreningar. Ett mindre AB kan välja K3 utan att kravet uppstår. Placera eventuell analys före noterna. Separera löpande verksamhet, investering och finansiering. Prova bruttoflöden, kvittningar, räntor och betald skatt mot likvida medel. Se [C1–C5](djup-kassa.md). |
| Noter | Ange principer, värderingsmetoder, noter till enskilda poster i rätt ordning med hänvisningar, därefter övriga noter enligt K2 18.2. Pröva bland annat anläggningstillgångar, skulder efter fem år, säkerheter, eventualförpliktelser, exceptionella poster, medelantal anställda, moderföretag och händelser efter balansdagen. Utöka efter storlek och förhållanden enligt ÅRL 5 kap. |

- [ ] **Å5.** Justera redovisningen för senare händelser som bekräftar förhållanden på balansdagen enligt nya K2 2.11–2.11A eller K3 32.3. En väsentlig brand som uppkom efter balansdagen med skada 125 000 kr ska i provet beskrivas i not med art och ekonomisk effekt. Om effekten inte kan uppskattas anges detta enligt nya K2 18.20A eller K3 32.4. Se även ÅRL 5 kap. 22 § och K2 18.20. Prova en heltidsanställd från 1 december. Ett avrundat medelantal på noll får inte bli texten ”inga anställda”.
- [ ] **X1–X4.** Stoppa konflikter mellan fjolårsvärdena 9 876/4 321 och 100/100. Köp och försäljning 2026 får inte ändra 2025 års innehav. Stoppa en anläggningsnot på 48 041 kr mot noll i balansräkningen samt jämförelsebalans 35 000 mot 25 100 kr. Visa differensen 9 900 kr och berörda konton.
- [ ] **Rättelser.** Tillämpa rätt års regler. Äldre K2 2.12 anger resultaträkningen eller vid rent balansfel balansräkningen. Nya 2.12 tillåter också omräknad ingående balans. Räkna då inte om föregående års flerårsöversikt, se kommentaren till 5.5. Pröva K3-fel separat enligt kap. 10. Bevara original, rättelseunderlag och versionshistorik.

## 4. Från underskrift till fastställelse

- [ ] **ÅRL 2 kap. 7 §.** Lås innehållet och dokumentera dagen då det bestämdes. Samla varje styrelseledamots och eventuell VD:s underskrift och respektive dag. Bifoga protokollförd avvikande mening. Elektroniskt original kräver avancerade elektroniska underskrifter. Kontrollera bevisen mot rätt version. Vid ändring krävs ny prövning och nya underskrifter på ändrad handling. Prova beslutsdag 29 april, underskrifter 30 april och 2 maj samt framtida signeringsdatum.
- [ ] **Å6.** Beräkna kalenderfrister enligt [lagen om beräkning av lagstadgad tid 1–2 §§][tid]. Årsstämman ska hållas inom sex månader från årets slut. För balansdag 31 december 2025 och stämma 30 juni 2026 ska årsredovisningen vid revision lämnas till revisorn senast 19 maj (sex veckor före), revisionsberättelsen till styrelsen senast 9 juni (tre veckor) och handlingarna hållas tillgängliga för aktieägarna senast 16 juni (två veckor). Pröva även kallelse enligt bolagsordning och ABL 7 kap. 18–24 §§. Se ÅRL 8 kap. 2 § och ABL 7 kap. 10, 25 §§, 9 kap. 28 §.
- [ ] **ABL 7 kap. 11 §, 17 kap. 3 § och 18 kap. 1–4 §§.** Registrera faktisk fastställelse av båda räkningarna, resultatdisposition och beslut om ansvarsfrihet. Kontrollera utdelningsutrymme, försiktighetsregel och styrelsens motiverade yttrande. Bevara ursprungligt förslag. Vid 100 kr i vinst, föreslagna 50 kr i utdelning, avslag och protokollfört beslut att balansera 100 kr ska intyget återge det beslutet. Saknas dispositionsbeslut ska intyget stoppas. Vid avvisad bokning ska 7 940 kr ligga kvar orörda enligt [F83](bokslut.md).
- [ ] **ÅRL 8 kap. 3–3 a, 5–6 §§.** Styrelseledamot eller VD intygar fastställelse, datum och verklig disposition på inlämningskopian. Skilj intyget från originalets underskrifter. Kräv bestyrkta handlingar och eventuell revisionsberättelse. De ska ha kommit in inom en månad från fastställelsen, här senast 30 juli. Ordinarie sjumånadersgräns för förseningsavgift är 31 juli. Visa båda datumen och hantera särskilda undantag separat.

- [ ] **Kapitalbrist.** Visa en omedelbar varning när det finns skäl att anta att eget kapital enligt ABL 25 kap. 14 § understiger hälften av registrerat aktiekapital. Pröva även resultatlös utmätning enligt 13 §. Hänvisa till styrelsens ansvar, kontrollbalansräkning, eventuell revisor och särskilda frister enligt 13–20 §§. Vänta aldrig till ordinarie årsredovisning. En vanlig balansräkning ersätter inte kontrollbalansräkningen.

## 5. Godkänn digital leverans separat

- [ ] **Produktval, D1–D4.** Ersätt fast godkännandetext i `ixbrl/document/k2-document.ts`. Utöka `arsredovisning/core-amounts.ts` bortom åtta belopp. Läs tillbaka färdig PDF och XHTML. Jämför synlig text, märkta fakta, tecken, perioder, enheter, noter, beslutsvariant, datum och personer mot låst version. Prova bifall, avslag, ändrad utdelning, förlust och uteblivet beslut. Blockera om rätt taxonomibegrepp saknas.
- [ ] **Databas och förmedling.** Ändra `extensions/general/bolagsverket/lib/submission-service.ts` och inför en ny migration för statusövergångarna. Bevara undertecknat original, kopia, intyg, överföringsfil, kontrollsummor och kvittenser separat. Skilj uppladdat, mottaget, komplettering, registrerat och avslutat utan registrering. Endast positivt registreringsbesked ger registreringstid. Prova dubbla och försenade svar samt avbruten lokal lagring efter uppladdning. Stäm av kvittensen före nytt försök.
- [ ] **Extern bekräftelse.** [Bolagsverkets vägledning][bv] och [svenska taxonomier][tax] krävde besökskontroll vid granskningen. Hämta gällande föreskrifter, accepterad taxonomiversion, filkrav, valideringsregler, signeringsflöde och statuskoder från myndigheten. Dokumentera godkända prov i dess testmiljö innan digital tjänst erbjuds. ÅRL 8 kap. 3 a § medger elektronisk överföring. Den bestämmelsen verifierar inte Nordklarts iXBRL-filer.
- [ ] **Slutprov.** Kör samtliga tillämpliga fall med båda köpsätten, rätt och fel år, K2 och K3, med och utan revisor. Spara anonymiserade indata, förväntade belopp, faktiska handlingar, kontrollresultat och avvikelser per fynd. Kräv oberoende redovisningsgranskning och teknisk kontroll för varje kombination som säljs. Håll övriga kombinationer tydligt avgränsade.

## 6. Exempel på färdig rapportkedja

**Utöka BS03 med ett separat balansprov.** Anta ett mindre AB med 25 000 kr i ingående bankmedel och aktiekapital, inget annat ingående saldo och inga äldre fonder. Intäkten har betalats, kostnaden är betald och eventuell moms har reglerats. Anta att ingen inkomstskatt har betalats i förskott. Inga andra rörelser eller beslut finns i provet.

| Stäm av | Förväntat belopp i kronor |
|---|---|
| Resultat | 110 000 i intäkt minus 10 000 i kostnad ger 100 000 före disposition. Efter fond 25 000 och skatt 17 510 återstår 57 490. |
| Tillgångar | Bank 25 000 + 110 000 − 10 000 = 125 000. Fondavsättning och beräknad skatt är inte utbetalningar. |
| Eget kapital och skulder | Aktiekapital 25 000 + årets resultat 57 490 + obeskattad reserv 25 000 + skatteskuld 17 510 = 125 000. |
| Förändring i eget kapital | 25 000 vid början + årets resultat 57 490 = 82 490 vid slutet. Inga utdelningar eller tillskott. |
| Förslag | Fritt eget kapital 57 490. Styrelsens förslag är att balansera 57 490. Intyget ska lämnas öppet tills fastställelse och faktiskt dispositionsbeslut finns. |

- [ ] Spåra varje belopp till unika verifikationsrader eller manuella upplysningar. För varje rad lagras tecken, avrundning, källa, regelpunkt, jämförelseperiod, eventuell not, visningsrad och tillämpligt digitalt begrepp. Stäm av att inga relevanta saldon har utelämnats eller räknats två gånger.
- [ ] Upprepa via engångsköp och abonnemang. Byt sedan ut ett underlag efter granskning. Visa den gamla versionen som historik, markera berörda steg för ny attest och förhindra att äldre underskrifter eller kvittenser förs till den nya versionen.

[bfl]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/bokforingslag-19991078_sfs-1999-1078/
[arl]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/
[abl]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/
[tid]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1930173-om-berakning-av-lagstadgad-tid_sfs-1930-173/
[bfn]: https://www.bfn.se/redovisningsregler/vagledningar/k-regelverk/
[k2a]: https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf
[k3a]: https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2024.pdf
[k2]: https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf
[k3]: https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2026.pdf
[bv]: https://bolagsverket.se/ff/foretagsformer/aktiebolag/arsredovisning/ta-fram-en-arsredovisning
[tax]: https://taxonomier.se/
