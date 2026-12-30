# Rättningsplan för bokföring, fakturor, moms och lön

**Kontrollerad 29 december 2026.** Utgångspunkt är [fakturaproven M1–M14](hel-belopp.md), [löneproven L1–L9](hel-lon.md) och [hela registret](helhet.md). Rutorna avser återstående arbete. Räkneexemplen är förväntade resultat med angivna förutsättningar.

**Lag** anger skyldigheten. **Norm** avser Bokföringsnämndens vägledning. **Tillämpning** avser Skatteverkets anvisningar och årsdata. Kryssrutorna är **produktval** för Nordklart, inklusive spärrar, BAS-konton och kontrollprov. Avtal kan ändra löneutfallet där lagen tillåter det.

## 1. Säkra bokföringen innan underlagen ändras

**Lag** · [Bokföringslagen][BFL] 4 kap. 1–2 §§ och 5 kap. 1–11 §§. **Norm** · [BFNAR 2013:2][BFA] kap. 2–3, 5–6 och 9.

- [ ] **F01, F02, F42, M13.** Prova ny och befintlig kund via webb och API mot samma migrerade schema. Följ varje affärshändelse från källa till verifikation, reskontra och huvudbok samt tillbaka. Spara verifikationsnummer, sammanställningsdag, händelsedag, innehåll, belopp, motpart och hänvisning till underlag. Dokumentera systemets behandlingsregler.
- [ ] **M13, F102.** Låt `lib/bookkeeping/engine.ts` kontrollera debet mot kredit och att varje händelse bokas en gång. Simulera avbrott mellan sparande och återläsning. Bekräfta först när förväntad bokning kan styrkas. Återförsök ska återge samma resultat. Rättelser av bokförda poster får egen spårbar post med tid, ansvarig och koppling i båda riktningar.
- [ ] **F126, F175.** Prova kontanta in- och utbetalningar senast nästa arbetsdag och övriga händelser så snart det kan ske. Dokumentera tillåtet senareläggande. Prova kontantmetoden vid normalt högst 3 miljoner kronor i årlig nettoomsättning med hänsyn till undantagen. Bokför kvarstående fordringar och skulder vid årets slut. Vid betalning i januari ska de regleras exakt en gång.

## 2. Följ varje kundrad till faktura, betalning och kredit

**Lag** · [Mervärdesskattelagen, ML][ML] 8 kap., 17 kap. 4–29 §§. [Bokföringslagen][BFL] 4 kap. 6 § om redovisningsvaluta.

- [ ] **F63–64, F134, M7.** Pröva faktureringsskyldighet, förskott, byggtjänster och EU-frister. Byggtjänst utförd i mars ska faktureras senast 31 maj. En beskattningsgrundande händelse i mars enligt 17 kap. 17–18 §§ ger frist 15 april. Verifiera förhandsavtal och rutin för godkännande vid självfakturering samt mottagarens godkännande av elektronisk faktura enligt ML. Bevara skatteuppgifter vid proformaomvandling och schemaläggning. Stanna vid okänd momsregistrering.
- [ ] **M1–2, M8, M14.** Kontrollera utfärdandedatum, unikt löpnummer, parternas namn och adresser, säljarens och vid behov köparens momsnummer, art, mängd eller omfattning, relevant leverans- eller betalningsdag, enhetspris exklusive moms, rabatt, underlag per sats eller undantag, sats och momsbelopp. Pröva särskilda texter om självfakturering, undantag och omvänd betalningsskyldighet. Verifiera separat förenklad faktura vid högst 4 000 kr inklusive moms och fallen som utesluts enligt 17 kap. 27 §.
- [ ] **M1–4, M8, M13–14.** Använd samma signerade belopp i `lib/invoices/build-invoice-write.ts`, PDF och `lib/bookkeeping/invoice-entries.ts`. Vid 1 000 − 100 kr med 25 % samt 100 kr med 12 % ska momsen bli 225 + 12 och totalen 1 237 kr. Textrad ger noll. Prova vald öresavrundning. Ändringsfakturan ska identifiera original och ändring. Helkredit före betalning ska nolla varje ursprunglig post. Prova även delkredit och återbetalning efter betalning.
- [ ] **M12, F34, V2.** Bevara valuta, kurskälla och kursdag. Visa även svensk moms i SEK eller i EUR vid euroredovisning enligt 17 kap. 29 §. Av 100 EUR bokförda till kurs 10 reglerar 50 EUR till kurs 11 en kundfordran på 500 kr. Banken ökar 550 kr, kursvinsten blir 50 kr. Stäm av fakturalista, förhandsvisning, betalning och kvarstående saldo.

## 3. Kontrollera moms före deklaration

**Lag** · [ML][ML] 6 kap. 33–35 §§ med undantag, 7 kap. 4–16, 24–33 och 40–42 §§, 9 kap. 2, 5 och 19 §§, 10 kap. 42–46 och 64–67 §§, 13 kap. 6, 24–25 och 29–35 §§, 16 kap. 5, 9, 13 och 17–18 §§. [Skatteförfarandelagen, SFL][SFL] 26 kap. 10–16 och 26–33 §§, 35 kap. 2–9 §§ samt 62 kap. 3 §. **Tillämpning** · [Momssatser][MOMSAT] och [deklarationsfält][FYLL].

- [ ] **M4, F127.** Bestäm vara eller tjänst, köparstatus, etablering, transport, beskattningsland, undantag och betalningsskyldighet före kontoval. Kör tabellen nedan även för kredit och rättelse. Kräv skattespecialist för oklara etableringar, fastighetstjänster, kedjehandel, distansförsäljning och OSS.

| Svenskt företag, typfall | Kontroll i deklarationen |
| --- | --- |
| Undantagen EU-varuförsäljning med giltigt VAT-nummer och transportbevis | Fält 35 och periodisk sammanställning |
| Skattepliktig B2B-tjänst enligt huvudregeln till kund i annat EU-land med omvänd betalningsskyldighet | 39 och periodisk sammanställning |
| Styrkt varuexport utanför EU respektive B2B-tjänst enligt huvudregeln till kund där | 36 respektive 40. Behåll klassningen vid kredit |
| EU-varuförvärv, inköp av huvudregelstjänst inom respektive utanför EU | 20, 21 respektive 22, utgående moms 30–32 och avdragsgill del i 48 |
| Svensk byggtjänst som omfattas av omvänd betalningsskyldighet | Säljare 41. Köpare 24, 30–32 och avdragsgill del i 48 |
| Momsregistrerad importör som redovisar varuimport till Skatteverket | Underlag 50, moms 60–62, avdragsgill del i 48 |

- [ ] **F126–127, F142.** Välj momsperiod efter registrering, metod, förskott och specialregler. Kontrollera bokslutsmetodens gräns på normalt högst 3 miljoner kr i årlig omsättning här i landet enligt ML 7 kap. 16 §. Prova obetald decemberfaktura. Uteslut ingående balans ur periodens omsättning och moms. Stäm av rättad deklaration mot huvudbok utan dubblerat underlag. Prova månad och kvartal för periodisk sammanställning, normalt den 25:e elektroniskt och den 20:e på papper månaden efter perioden. Kontrollera övergångar och helgdagar.
- [ ] **M9–11.** I `lib/bookkeeping/supplier-invoice-entries.ts` ska uttrycklig nollmoms bevaras. Två rader à 1 000 kr med 0 respektive 250 kr moms ska ge skuld 2 250 kr. Fördela direkt hänförliga inköp först och dokumentera skälig grund för gemensamma kostnader. Prova 0, 50 och 100 % avdrag samt läsfel som stoppar bokningen. Vid 1 000 + 250 kr och styrkt halvt avdrag ska kostnaden bli 1 125, ingående moms 125 och skuld 1 250 kr. Helkredit återför samma fördelning.
- [ ] **F19, F165–166.** Spåra privat betalt utlägg i aktiebolag genom formulär, granskning och sparande till skuld till utläggaren. Importera `−14 380,55` med vanligt respektive hårt mellanslag och med olika minustecken. Kräv samma belopp och tecken eller tydligt stopp före sparande.
- [ ] **F163–164.** Registrera representationens syfte, samband, deltagare och tillfälle. Begränsa skäligt momsavdrag för måltid till moms på högst 300 kr exklusive moms per person och tillfälle oavsett radindelning. Två deltagare och en restaurangnota på 1 000 kr plus 120 kr moms ska då ge högst 72 kr i avdrag. Separera inkomstskatteavdrag enligt [inkomstskattelagen, IL][IL] 16 kap. 2 §. Prova livsmedel 12 % 31 mars 2026 och 6 % 1 april 2026–31 december 2027, restaurangtjänst 12 %, sprit, vin och starköl 25 %. Kontrollera nästa regelversion före 2028.

## 4. Pröva ROT och RUT per person och betalningsår

**Lag** · [IL][IL] 67 kap. 11–19 §§ och [lagen om förfarandet vid skattereduktion för hushållsarbete][HUS] 6–9 §§. **Tillämpning** · [ROT][ROT] och [RUT][RUT].

- [ ] **M3, M5–6, M14.** Kontrollera utförare, F-skatt, köpare, bostad, ägande när det krävs, arbetskategori, timmar och elektronisk betalning. Separera arbete efter rabatt inklusive moms från material, resor och text. I `lib/invoices/rot-rut-rules.ts` ska 1 000 + 250 kr berättigat arbete betalt 2026 ge högst 375 kr ROT eller 625 kr RUT. Kundens del blir 875 respektive 625 kr.
- [ ] **M5–6.** Prova två köpare, delbetalning, förskott över årsskiftet och tidigare utnyttjat belopp. Högst 75 000 kr sammanlagt per person och år, varav högst 50 000 kr ROT. Visa osäkerhet om andra utförare och skatteutrymme. För betalning 2026 begränsar [förfarandelagens 7 §][HUS] begäran till kundens betalning för arbetet vid RUT och tre sjundedelar av motsvarande belopp vid ROT.
- [ ] **M3.** Lämna undertecknad elektronisk begäran först efter utfört och betalt arbete. Bevaka lagens frist 31 januari året efter betalningsåret och kontrollera aktuell sista dag. Särredovisa kundfordran och begärt belopp, exempelvis på 1510 och 1513. Stäm av avslag, utbetalning och återkrav. Vid kredit av ett äldre felberäknat underlag, spegla historiska poster och pröva rättelse separat.

## 5. Räkna om lön innan bankfil eller arbetsgivardeklaration skapas

**Lag** · [IL][IL] 10 kap. 8 §, 11 och 61 kap. [SFL][SFL] 10 kap. 2–3 §§, 11 kap. 3–4 och 17–20 §§, 12 kap., 26 kap. 3, 10, 19–19 b, 26, 30 och 32 §§ samt 62 kap. 3 §. **Tillämpning** · [Skattetabeller][TABS], [arbetsgivardeklaration, AGI][AGI] och [inlämningsdagar][AGID].

- [ ] **F27–33, F84, F195–197.** Prova import, tid, OB, deltidsmått, förmåner, slutdatum, rensning och Enter. En nekad ändring bevarar tidigare tid. En godkänd ändring kräver ny beräkning och attest. Samma frånvaro får bara påverka lönen en gång.
- [ ] **L2–3, L6–7, L9.** Jämför `lib/salary/calculation-engine.ts` och `lib/salary/salary-entries.ts` per anställd. Prova rätt skatteår, kolumn, huvudinkomst, sidoinkomst, engångsbelopp, förmån och giltigt jämkningsbeslut. Vid 1 000 kr kontant och beräknat avdrag 1 800 kr kan högst 1 000 kr hållas inne. Flagga differensen. Kontrollera rätt till kvittning enligt [kvittningslagen][KV] 2–6 §§. Skilj återbetalning från avdrag. Två avdrag på 300 och 1 000 kr ska minska både nettolön och bankutbetalning med 1 300 kr. Kontrollera negativ bonus och tidigare skattejustering. Blockera ofullständig årssumma vid läsfel.
- [ ] **L1, F100–102, F193–194.** Decemberlön disponibel 23 januari 2026 tillhör AGI 202601. Prova även december 2026 med deklaration 18 respektive 26 januari 2027 för momsunderlag högst respektive över 40 miljoner kr enligt SFL. Beräkna skattebetalningsdag separat. För större företag gäller normalt den 12:e, i januari den 17:e, med hänsyn till helgdagar. Jämför individuppgifter, huvuduppgift, lönespecifikation, bankfil och bokföring efter föreskriven avrundning. Stoppa saknade eller ogiltiga bankkonton.
- [ ] **L8, F32.** Enligt [lag 2024:1300][VABL] 2–4 §§ från januari 2025 ska ersättningspåverkande frånvaro som kan ge föräldrapenning eller tillfällig föräldrapenning rapporteras per person, typ, datum och omfattning med beaktande av undantaget i 2 §. Informera arbetstagaren senast deklarationsdagen. Prova eftersläpande avdrag, deldag och läsfel i `lib/salary/agi/generate-declaration.ts`. Stanna före export vid osäkerhet. [Skatteverket][AGI] medger varken efterhandskomplettering eller rättelse av dessa frånvarouppgifter efter inlämning.

## 6. Stäm av avgifter, sjuklön, semester och pension mot bokslutet

- [ ] **L1, F100.** [Socialavgiftslagen][SAL] 2 kap. 1, 10–11 och 24–27 §§, [allmän löneavgift][ALLM] 1 och 3 §§, [lag 2026:100][UNGL] 2 §. Prova [normalavgiften][PROC] 31,42 % för 2026 samt åldersundantag. Från 1 april 2026 till 30 september 2027 omfattas den som fyllt 18 men ännu inte 23 vid årets ingång. Testa 20,81 % för 2026 på högst 25 000 kr per person och kalendermånad över två körningar, full avgift på överskottet. [Växa-stöd][VAXA] från januari 2026 kräver separat återbetalningsansökan. Lämna den tidigast när avgifterna redovisats i AGI och inom ett år från månadens utgång enligt [lag 2025:1334][VAXL] 7–15 §§.
- [ ] **F27–33.** [Sjuklönelagen][SjL] 2–8 och 13–16 §§. Kontrollera kvalifikation, schema, anmälan och intyg. Normal sjuklön är 80 % av förlorade förmåner före karens på 20 % av genomsnittlig veckosjuklön. Prova dag 14–15, återinsjuknande inom fem kalenderdagar, högriskskydd och kollektivavtal.
- [ ] **L4–5, L9.** [Semesterlagen][SEM] 2–7, 16–17 b, 18–23 och 26–30 §§. Stäm av intjänandeår, betalda och sparade dagar, skyddad frånvaro och avtalsvillkor. Med sammalöneregeln ger fast månadslön 21 000 kr × 0,43 % × 25 betalda dagar 2 257,50 kr enbart i semestertillägg. Med procentregeln och underlag 21 000 − 1 000 kr efter vanlig obetald ledighet ger 12 % 2 400 kr. Pröva rätt till direkt semesterersättning separat. Stäm av hela skulden och tillhörande avgifter mot [bokslutet](plan-bokslut.md).
- [x] **L4, lokalt omprov 2026.** I `tests/pg/salary-vacation-year.pg.test.ts` betalades hela den ingående tilläggsskulden 8 017,50 kr ut i juni. Efter tolv bokförda körningar ger 21 000 kr × 0,43 % × 25 dagar 2 257,50 kr. Det syntetiska avtalsfallet med 80 % sysselsättningsgrad, 30 dagar, 0,8 % och heltidslön från 30 000 till 35 000 kr i juli ger 6 240 kr. Månadsvis avstämning av 2920 och 2940 godkänd. Årsavgiften vid 31,42 % blev 2 669,92 kr efter avrundning per person mot tidigare 2 669,93 kr. Med procentregeln minskar 3 500 kr i utbetald semesterlön nu 2 520 kr i intjänande till en skuldförändring på −980 kr. Provet täcker löpande avsättning och uttag. Kontrollera återstående dagars värde och avtalsvillkoren inför bokslutet.
- [ ] **T8.** [IL][IL] 28 kap. 3–6 §§, [särskild löneskatt][SLP] 1–2 §§. Skilj pensionsavtalets premie från arbetsgivarens avdragsutrymme enligt huvudregeln, högst 35 % av lönen och 10 prisbasbelopp per arbetstagare. [Årsdata 2026][PRIS] ger prisbasbelopp 59 200 kr och inkomstbasbelopp 83 400 kr. Stäm av premie, underlagets plus- och minusposter, löneskatt 24,26 %, redan bokfört belopp och deklarationsfil. Vid 10 000 kr i underlag och 2 426 kr redan bokfört ska ny bokning bli noll.

**Krav för att stänga en punkt** · Spara syntetiskt underlag, regelversion, förväntat belopp, faktiskt utfall och avstämning före och efter rättning. Låt redovisningskonsult granska moms och bokslutsöverföring samt lönespecialist kontrollera avtal, årsparametrar och AGI. Stoppa berörd export vid saknat regelstöd. Registrera nya fel med eget prov, rätta och kör om angränsande flöden. Bedöm äldre deklarationer och kundunderlag individuellt före rättelse.

[BFL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/bokforingslag-19991078_sfs-1999-1078/
[BFA]: https://www.bfn.se/wp-content/uploads/vl13-2-bokforing.pdf
[ML]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/
[SFL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/skatteforfarandelag-20111244_sfs-2011-1244/
[MOMSAT]: https://www.skatteverket.se/foretag/moms/saljavarorochtjanster/momssatserochundantagfranmoms.4.58d555751259e4d66168000409.html
[FYLL]: https://www.skatteverket.se/foretag/moms/deklareramoms/fyllaimomsdeklarationen.4.3a2a542410ab40a421c80004214.html
[IL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/inkomstskattelag-19991229_sfs-1999-1229/
[HUS]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2009194-om-forfarandet-vid-skattereduktion_sfs-2009-194/
[ROT]: https://www.skatteverket.se/foretag/skatterochavdrag/rotochrut/safungerarrotavdraget.4.2ef18e6a125660db8b080002709.html
[RUT]: https://www.skatteverket.se/foretag/skatterochavdrag/rotochrut/safungerarrutavdraget.4.64a656d113f4c7597011e41.html
[TABS]: https://www.skatteverket.se/foretag/arbetsgivare/arbetsgivaravgifterochskatteavdrag/skattetabeller.4.96cca41179bad4b1aa8a46.html
[AGI]: https://www.skatteverket.se/foretag/arbetsgivare/lamnaarbetsgivardeklaration.4.41f1c61d16193087d7fcaeb.html
[AGID]: https://www.skatteverket.se/foretag/arbetsgivare/lamnaarbetsgivardeklaration/narskajaglamnaarbetsgivardeklaration.4.361dc8c15312eff6fd13c11.html
[KV]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1970215-om-arbetsgivares-kvittningsratt_sfs-1970-215/
[VABL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-20241300-om-uppgiftsskyldighet-i-fraga-om_sfs-2024-1300/
[SAL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/socialavgiftslag-2000980_sfs-2000-980/
[ALLM]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-19941920-om-allman-loneavgift_sfs-1994-1920/
[UNGL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2026100-om-sarskild-berakning-av_sfs-2026-100/
[PROC]: https://www.skatteverket.se/foretag/arbetsgivare/arbetsgivaravgifterochskatteavdrag/arbetsgivaravgifter.4.233f91f71260075abe8800020817.html
[VAXA]: https://www.skatteverket.se/foretag/arbetsgivare/arbetsgivaravgifterochskatteavdrag/vaxastod.4.4a54dc8b19aa6175a151ef6.html
[VAXL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-20251334-om-aterbetalning-av-vissa-avgifter_sfs-2025-1334/
[SjL]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-19911047-om-sjuklon_sfs-1991-1047/
[SEM]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/
[SLP]: https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1991687-om-sarskild-loneskatt-pa_sfs-1991-687/
[PRIS]: https://www.skatteverket.se/privat/skatter/beloppochprocent/2026.4.1522bf3f19aea8075ba21.html

## Tillägg efter AGI-omprov den 29 december 2026

- **Sjuklön.** [Lag (1991:1047) om sjuklön, övergångsbestämmelser till SFS 2024:400 punkterna 1–3](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-19911047-om-sjuklon_sfs-1991-1047/). Från redovisningsperioden juli 2024 ska nya AGI-filer sakna ruta 499. Testet med 4 200 kr kontrollerar att fältet finns i juni och utelämnas i juli. Äldre kostnadsberäkning behöver bedömas separat innan en historisk rättelse görs.
- **Frånvaro.** Enligt [Skatteverket][AGI] får frånvarouppgifter varken läggas till eller rättas efter inlämning. Behåll uppgifterna vid omtag av ett oskickat utkast. Utelämna dem vid rättelse efter inlämning från 202501 och behåll individuppgiftens specifikationsnummer. En tidigare deklaration som väntar på underskrift behöver först få sin status klarlagd. Kontrollera även att den anställda fått information i tid och att eventuella manuella inlämningar registrerats.
- **Flera utbetalningar.** [Skatteverkets ifyllnadsanvisning, ruta 570](https://www.skatteverket.se/foretag/arbetsgivare/lamnaarbetsgivardeklaration/safyllerduiarbetsgivardeklarationen.4.2cf1b5cd163796a5c8b66a8.html) tillåter flera individuppgifter för samma mottagare, arbetsgivare och period med skilda specifikationsnummer. Nordklart stoppar tills vidare överföringen vid flera aktiva körningar. Det är en produktbegränsning. Stäm av samtliga utbetalningar, månadstak och rättelser innan stödet utökas.
- **Omtag.** Kontrollera sparad arbetsgivare, period, körning, inlämningsnummer och kontrollsumma för XML mot det underlag som skickades för kontroll. Äldre överföringar utan kontrollsumma kräver avstämning hos Skatteverket innan nytt försök. En lokal kontroll kan inte visa om en extern signering har skett.
