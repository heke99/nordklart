# Lön, bokföring och arbetsgivardeklaration

Kör `python3 tests/audit/hel-lon.py` i projektroten med installerade beroenden. [Verktyget](../../../tests/audit/hel-lon.py) återanvänder projektets testhjälpare och kör Vitest med en arbetare. Alla nio prov lyckades. Gröna prov visar att avvikelserna går att upprepa i `1b1bee5`. Efter rättning behöver förväntade värden ändras.

Proven kör löneberäkningen, valda bokföringsförslag och AGI-generatorn lokalt med syntetiska uppgifter. Databas, personnummeruppslag, lönekonfiguration, händelsebuss och lagring av verifikationsutkast är simulerade. Belopp vid sparande avser argument till `persist_salary_run_calculation`. Jämför `supabase/migrations/20260925120000_salary_run_atomic_writes.sql:161–189`. Ingen faktisk bokning, filöverföring, myndighetskvittens eller kontroll av en enskild anställd ingår. Normalfallet är 21 000 kr i månadslön, sidoinkomst med 30 % avdrag och inga särskilda avtalsvillkor. Regeljämförelserna behöver slutkontrolleras med löneansvarig.

### L1 · P0 · AGI följer arbetsmånaden när lönen betalas nästa år

December 2025 med utbetalning 23 januari 2026 passerade indataschemat. Beräkningen valde skatteår 2026 och verifikationsutkastet 23 januari. Både XML och deklarationens insättningsanrop angav 202512. Om lönen blev tillgänglig först i januari ska den normalt ingå i 202601. Se [inkomstskattelagen 10 kap. 8 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/inkomstskattelag-19991229_sfs-1999-1229/) om när inkomsten tas upp och [skatteförfarandelagen 10 kap. 2 § samt 26 kap. 10, 19 och 19 a §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/skatteforfarandelag-20111244_sfs-2011-1244/) om utbetalning, redovisningsperiod och deklarationsuppgifter.

`lib/api/schemas.ts:1730–1736`, `lib/salary/agi/generate-declaration.ts:191–192,462–466,527–534`. Skilj arbetsperiod från redovisningsperiod. Kontrollera efterskottslön, årsskifte och två löner med samma utbetalningsmånad så att den ena deklarationen inte ersätter den andra.

### L2 · P0 · Negativ nettolön ger fel totalsumma på bankkontot i bokföringsförslaget

Med 1 000 kr kontant och bilförmån 5 000 kr räknade systemet av 1 800 kr i skatt. Nettot blev −800 kr och verifikationsförslaget saknade 800 kr i debet. Tillsammans med en annan nettolön på 14 700 kr balanserade förslaget men konto 1930 krediterades bara 13 900 kr. Betalrutternas urval av positiva belopp ger 14 700 kr. Provet upprepar urvalet i minnet. Ingen bankfil skapades.

`lib/salary/calculation-engine.ts:439–444,486`, `lib/salary/salary-entries.ts:264–294`, `app/api/salary/runs/[id]/payment/pain001/route.ts:99–102` och `payment/bg-lb/route.ts:108–111`. Begränsa faktiskt skatteavdrag till tillgänglig kontant ersättning och behåll avgiftsunderlaget. Stoppa oförklarade negativa nettolöner per mottagare. Prova även noll i kontantlön och stäm av 1930 mot båda filformaten.

### L3 · P0 · Två nettoavdrag kvittas i lön men summeras vid bokning

Indataschemat godtog fackavgift −300 och förskott +1 000. Motorn drog 700 kr, gav netto 14 000 och bokföringsförslaget fick 600 kr för mycket kredit. Två positiva belopp gav avdrag 1 300, netto 13 400 och balans. Det här gäller vägen till bokning, utöver förhandsvisningen i F31.

`app/api/salary/runs/[id]/lines/route.ts:55–71`, `lib/salary/calculation-engine.ts:476–477`, `lib/salary/salary-entries.ts:211–222`. Bestäm tecken per radtyp och skilj återbetalning från avdrag. Prova båda tecknen var för sig och tillsammans. Kontrollera 1610, 2790 och 1930.

### L4 · P1 · Avsättningar på 2920 täcker inte årets tillägg

Sammalöneregeln gav 107,50 kr i kredit på 2920 för en månad. Tolv likadana avsättningar blir 1 290 kr. För 25 fullt intjänade betalda dagar och oförändrad lön blir enbart tillägget 21 000 × 0,0043 × 25 = 2 257,50 kr. Differensen är 967,50 kr före socialavgifter. Detta är en framskrivning av en månads bokföringsutkast. Uttag och eventuella bokslutsjusteringar ingår inte.

`lib/salary/calculation-engine.ts:590–603` använder dagslön och hela årets dagantal varje månad. `lib/salary/salary-entries.ts:368–398` för beloppet vidare. Beräkna intjänat tillägg på månadslönen enligt [semesterlagen 16 a §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/) och periodisera efter intjänande. Prova tolv körningar, löneändring och uttag mot 2920 och 2940.

### L5 · P0 · Obetald ledighet ger full semesterersättning

En hel dag vanlig tjänstledighet utan lön sänkte den intjänade lönen från 21 000 till 20 000 kr. Vid procentregeln blev avsättningen ändå 2 520 kr i stället för 2 400. I läget direkt semesterersättning blev brutto 22 520 i stället för 22 400 kr. Fallet avser ledighet utan semesterlönegrundande skäl. Antalet timmar är konstant och skiljer sig därmed från F33.

`lib/salary/derive-absence-line-items.ts:341–360` markerar raden som ej semestergrundande. `lib/salary/calculation-engine.ts:129–134,370–373,558,580–583` utgår från full grundlön och hoppar över minskningen. Utgå från förfallen lön med separata tillägg för semesterlönegrundande frånvaro enligt [semesterlagen 16 b och 17–17 b §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/). Kontrollera båda lägena mot en och flera hela dagar samt ett fall med skyddad frånvaro. Rätten att betala ut direkt behöver bedömas separat.

### L6 · P1 · Nästa lönebesked tappar föregående skattejustering

En tidigare bokförd lön med skatten ändrad från 6 300 till 6 100 ger 14 900 netto enligt bokföringsfunktionen. Nästa ordinarie körning skickade 12 600 i ackumulerad skatt och 29 400 netto till lagring. Summering av de båda bokföringsunderlagen ger 12 400 och 29 600. Här följs en justering vidare till nästa period, utöver F100.

`lib/salary/run-calculation.ts:234–254,645–647`, `lib/salary/booking-employee.ts:25–32`, `app/api/salary/runs/[id]/payslips/[employeeId]/pdf/route.ts:155–157`. Läs samma effektiva belopp som vid bokning. Stäm av två på varandra följande lönebesked och årssumman efter justering i båda riktningarna. PDF-kopplingen är kodgranskad.

### L7 · P1 · Fel vid läsning av tidigare löner nollställer historiken i årssumman

Vid simulerat databasfel enbart i historikfrågan returnerade beräkningen framgång. Underlaget för lagring angav 21 000 brutto, 6 300 skatt och 14 700 netto för hela året. Värdena motsvarar enbart aktuell månad. Tidigare rader raderades inte.

`lib/salary/run-calculation.ts:236–246,613,645–647`. Kontrollera fel före summering och hämta samtliga sidor. Prova tomt år, misslyckad läsning och historik över sidgränsen. Vid fel ska inget nytt helårsbelopp sparas.

### L8 · P0 · AGI skapas utan frånvarouppgifter vid läsfel

Med en syntetisk VAB-dag i löneunderlaget och lyckad hämtning innehöll XML ett `Franvarouppgift`-element. När endast dagfrågan returnerade ett simulerat fel fick generatorn ändå framgång och skickade XML till lagring utan elementet. Detta prov börjar med redan registrerad frånvaro, efter steget i F32.

`lib/salary/agi/generate-declaration.ts:215–236,526–538` och `lib/salary/agi/xml-generator.ts:578–591`. Stoppa genereringen vid läsfel och saknade specifikationsnummer. Prova VAB, föräldraledighet och ett legitimt tomt svar. Vid fel ska en befintlig deklaration förbli oförändrad.

### L9 · P1 · Negativ bonus sänker enbart semesterunderlaget

En bonus på +1 000 kr gav 22 000 brutto och 2 640 i semesteravsättning. En bonus på −1 000 godkändes av schemat och gav oförändrat brutto 21 000 men avsättning 2 400 i stället för 2 520 kr vid oförändrad lön. Det saknas en konsekvent hantering av en rättad bonus.

`lib/api/schemas.ts:1743–1757`, `lib/salary/calculation-engine.ts:129–134,314–326`. Avvisa negativa bonusrader med hänvisning till rättelseraden eller låt beloppet påverka båda underlagen konsekvent. Prova positiv bonus, återtag och rättelse var för sig och tillsammans.
