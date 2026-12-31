# Underlag för återstående slutprov

Ögonblicksbild efter omprov till och med `65140b67` den 31 december 2026. Inget av nedanstående slutprov är godkänt i sin helhet. Föreslagna ansvariga är roller. Se [Köp, K2 och arbetslistan](slutprov-omgang-139.md), [Prisvalutor, flerårsöversikt och banksaldo](slutprov-omgang-138.md), [Bolagsbyte och nyckeltal](slutprov-omgang-137.md), [Summeringar och byråbesök](slutprov-omgang-136.md), [Bolagsbyte, SIE och blandad last](slutprov-omgang-135.md), [Bankgiro, decimaler och jämförelseår](slutprov-omgang-134.md), [Provtid, tillägg och avrundning](slutprov-omgang-133.md), [Dubbelbetalning, återbetalning och koncernstorlek](slutprov-omgang-132.md), [Betalning, jämförelseår, byrå och filhantering](slutprov-omgang-131.md), [SIE, företagsbyten och svarstider](slutprov-omgang-130.md), [K2-noter och sparad resultatdisposition](slutprov-omgang-129.md), [omprov av kundfordringar, K2 och återbetalningar](slutprov-omgang-128.md), [bokslut efter import och avstämning](slutprov-omgang-127.md), [omföring utan utdelning](slutprov-omgang-126.md), [två bokslut och samtidig bokföring](slutprov-omgang-125.md), [omföring, återbetalning och SIE](slutprov-omgang-124.md), [eget kapital, kontonamn och svarstider](slutprov-omgang-123.md), [årsredovisning, export och kundbyten](slutprov-omgang-122.md), [betalningsbesked och tillägg](slutprov-omgang-121.md), [likvidation](slutprov-omgang-120.md), [årsval och årsredovisning](slutprov-omgang-119.md), [kundbyten och avbrott](slutprov-omgang-118.md), [SIE-export och samtidiga kundbyten](slutprov-omgang-117.md), [bokslutsstopp och lucka i migreringshistoriken](slutprov-omgang-116.md), [bokslutskvittenser, revisionsplikt och årsredovisning](slutprov-omgang-115.md), [kassalänkar, avtalspriser och återbetalningar](slutprov-omgang-114.md), [samtidiga bolagsval och mätning vid sparande](slutprov-omgang-113.md), [kundbyte efter avbrott och väntetider](slutprov-omgang-112.md), [resultatdisposition och migrationshistorik](slutprov-omgang-111.md), [regelval före köp och byte av regelverk](slutprov-omgang-110.md), [frågetider, kundbyten och två års belopp](slutprov-omgang-109.md), [tilläggsköp, återöppning, K2 och flerårsöversikt](slutprov-omgang-108.md), [listfel, byråuppslag och kundbyten](slutprov-omgang-107.md), [tjänsteavbrott, tilläggsköp och noter](slutprov-omgang-106.md), [kundval, prisbesked och jämförelseår](slutprov-omgang-105.md), [kundbyten, köp och revisor](slutprov-omgang-104.md), [kundbyten, dubbelbetalningar och K3](slutprov-omgang-103.md), [bolagslistor, rättelser och fakturabesked](slutprov-omgang-102.md), [köp, avskrivningar och fullständiga kundlistor](slutprov-omgang-101.md), [årsval, köp, K2 och byrålast](slutprov-omgang-100.md), [underskrifter, skatteuppgifter, köp och byrå](slutprov-omgang-99.md), [årsredovisning, bokslut, köp och kundregister](slutprov-omgang-98.md), [årshistorik, NE, kvittenser och last](slutprov-omgang-97.md), [lön, planbyte och årsredovisning](slutprov-omgang-96.md), [årsval, kvittens och NE](slutprov-omgang-95.md), [frister, K1 och moms](slutprov-omgang-94.md), [lön, NE och priser](slutprov-omgang-90.md), [skattekonto, SIE och intyg](slutprov-omgang-84.md), [register och drift](slutprov-omgang-80.md), [intyg, lönefiler, VIES och Skatteverket](slutprov-omgang-78.md), [pris- och rapportprov](slutprov-omgang-76.md) samt [omprov och databasbelägg](slutprov-omgang-72.md), [senaste status per ID](plan-status.md) och [åtgärdsplanen](plan.md) för rättningar, regelunderlag och krav på oberoende granskning.

Använd isolerade testkonton och syntetiska företag för tjänsteprov. För historisk avstämning behövs befintliga, vid behov avidentifierade, originalunderlag. Dokumentera version, miljö, testperiod, förväntat och faktiskt utfall, avvikelse och granskare. Registrera aldrig ny betalning eller skicka in en handling för att kontrollera en gammal händelse.

## Ett öppet P0

| ID | Ansvar | Underlag och godkänt utfall |
|---|---|---|
| Å1 | Produkt och ekonomi | Sex basplaner, engångsköpet och åtta tillägg saknade prisreferens och produktens skattekod i omgång 121. Trafexa Nordic AB i testläge gav tidigare not_collecting. Alla sju testpriser stämde mot Supabase i omgång 121 men kontot saknade skatteregistreringar. Kontrollera även redan öppna tilläggslänkar vid periodslut. Samtliga 15 utkast provades lokalt i omgång 133. Start för företag och en extra användare provades i testkassan med lokal uppspelning. Omgång 139 gav sju godkända lokala prov från prispublicering till aktivering via kassan med simulerat Stripe-besked. Direktleverans och moms återstår. Stäm av momsregistrering och produktkoder. Jämför sju prisversioner mot avtal, valuta, intervall och moms. Testa ett engångsköp samt Start, Plus och Pro för företag respektive byrå. Varje beställning ska ge exakt avtalad åtkomst och belopp. Verifiera fortsatt köpstopp utan pris. Klargör även avtalen för åtta aktiva tillägg. Publicering beslutas separat. |

## Avtal, rapporter och tjänster

| ID | Ansvar | Underlag och godkänt utfall |
|---|---|---|
| Å3 | Redovisning | Dokumentera regelverk och revisionsplikt per företag och räkenskapsår före köp. Manuell datumträff över 2025–2026 omprovad i båda köpsätten. Kontrollera företagets underlag för första respektive senare år. Pröva även äldre uppgifter som saknar svar om frivillig revisor. Verifiera revisorns hänvisning, revisionsberättelse och filkrav med Bolagsverket. K3 är ett utkast. |
| Å4 | Redovisning | Kontrollera likvidationsbesked mot företagsuppgifter. Vid likvidation är endast utkast tillgängligt. Jämför bolagsspecifika noter, jämförelsetal, förändrad omsättning och fritext mot underlag. Stäm även av sparad soliditet nära avrundningsgränser samt eget kapital mot beslut. Följ varje relevant beloppsrad i PDF och iXBRL. Stäm av historiska bokslut med härledd IB, tidigare bank- och kapitalavstämningar samt rättelser efter omföring. Kontrollera även grupper med noll i netto och validera för rätt taxonomi. |

## Drift och last

| ID | Ansvar | Underlag och godkänt utfall |
|---|---|---|
| F09 | Prestanda | Separera lastgenerator och server. Upprepa hälsa isolerat och under blandad last med en respektive 50 användare på jämförbar databas. Redovisa P95 mot 500 ms samt tid före Node. |
| F17 | Prestanda | Komplett SIE-export med 100 000 verifikationer året före provades i omgång 117. Tre omstarter av app och databas är provade. Tre samtidiga exporter med 1 502 konton klarades i omgång 118. Ändrat kontonamn gav HTTP 409 i omgång 122. Sen kontoändring gav HTTP 409 i omgång 124. Samtidig bokföring omprovades i omgång 125. Mät med separat lastgenerator i en driftslik miljö. |
| F70 | Byrå | I omgång 139 klarade 11 av 12 byten tre sekunder med två konsulter och 0 av 12 vid blandad last. Sex avbrottsfall bevarade valet. Jämför stegtiderna från omgång 107 och kontrollera att aktivt bolag överensstämmer efter avbrott. Mät separat väntetid, serverrendering och databas i en driftslik testmiljö. |

## Uppföljning efter lokalt godkänt omprov

KÖP-6 har [två betalningar och en återbetalning i Stripes testläge](slutprov-omgang-132.md). Uppspelningen mot lokal databas stämde. Bekräfta direktleverans och retur till appen vid slutprov av Å1. En extra betalning utan egen köprad kräver manuell avstämning.

- **Å2** · Historisk [rekonstruktion och omprov](slutprov-omgang-116.md) verifierade lokalt. Det ursprungliga anropets ID saknas. Bevara direkt koppling och kontrollkod vid framtida stopp.

- **R5** · Databas. Följ upp de historiska 2,12 TB separat. Ta synkroniserade differenser under representativ driftslast före eventuell optimering. Särredovisa mätningens egna temporära block. Se [lokalt underlag och avgränsning](slutprov-omgang-109.md).

- **F140** · Firmatecknare och redovisning. Kontrollera elektronisk underskrift på oförändrat original, företrädare, individuell dag, stämma, intyg och arkiverad kopia. Ett ändrat original kräver ny kontroll.
- **F06** · Integration. Upprepa dubblettkontroll inför 568. Bekräfta separata testanslutningar, behörigheter, momsstatus och skattekontohändelser. Pröva avbrott och omförsök mot testtjänst. Stäm av senaste utkast innan omsparning.

- **F05** · Ekonomi och integration. Följ kvarvarande dynamiska frågor från inmatning till återläsning. Jämför bolagsuppgifter med register och bekräfta positiv VIES-kontroll av relevant registrering samt leverans av valda aviseringar. Se [tabellförteckningen](schema-floden.md).

Även B7 och D2 har P0-krav inför skarp användning. För D2 behöver dessutom historiska ärenden stämmas av mot originalkvittenser.

- **B7** · Redovisningskunnig för EF. Stäm av fondhistorik, fördelningsunderlag, kvalificerat överskott i R28, R46 och individuella avdragsvillkor mot en oberoende beräkning för rätt år. Jämför arbetskopia, NE-rutor, INK1 och SRU, inklusive förlust och öresgränser. Behåll utkastläge.
- **D2** · Årsredovisning och integration. Använd oberoende v2-testkvittenser från Bolagsverket för registrerad respektive avslutad utan registrering. Kontrollera även försenat och upprepat besked. Rätt version, ärende, status och tid ska vara identiska i databas och vy. Kontrollera historiska samtidiga ärenden innan migration 566. Se [kvittenserna](ars-kvittenser.md).

Dessa kontroller kvarstår före respektive skarpt flöde, inklusive lönefallen F100 och L1 med prioritet P0.

- **F100** · Lön och ekonomi. Stäm av tidigare löneunderlag, skatt, avgift, verifikation och bankfil. Kör december med januaribetalning. Varje krona ska kunna följas till samma redovisningsmånad och mottagare i AGI, gränssnitt, bokföring och bankens filkontroll. Utred avvikelse före varje nytt försök.
- **L1** · Lön. Pröva original, rättelse, borttag och förmåner med kända FK570 i Skatteverkets testmiljö. En mottagare med flera utbetalningar får inte dubbelräknas. Behåll spärr för gemensam AGI vid flera aktiva körningar tills detta har självständigt stöd. Kontrollera underskrift och kvittens.
- **KÖP-8** · Avtal. Jämför kundavtal, prisvy, nästa faktura och provtid vid planbyte, sen handläggning och uppsägning. Kontrollera flera enheter och avbrott mellan två tillägg.
- **F101** · Bank. Kontrollera ersättningstjänst, bankkalender och bryttid mot bankens provsvar. Filens planerade dag och verkligt genomförandedatum måste särskiljas.
- **R4** · Databas. Kontrollera period- och inbjudningsreglernas avvikelser på nytt. Efter separat godkänd utrullning krävs formellt validerade regler och oförändrade giltiga data.

- R2 har verifierats för skapad fil, uteblivet besked och sen kvittens. Kontrollera historisk omsättningsklass och orörda äldre deklarationer separat. Extern signering och mottagningskvitto ingår i L1.
- B8 har verifierats för den daterade K1-utskriften från 2026 och vägledningen om separat färdigställning. Kontrollera underskrift, arkivering och återläsning mot rätt låst verifikat. Äldre år och ordinarie årsbokslut behöver färdigställas separat.
