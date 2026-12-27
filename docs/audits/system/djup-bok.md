# Från stängt aktiebolagsår till deklarationsfil

**Stoppa slutlig export om underlag saknas eller om obligatorisk granskning återstår.** I provet försvann en godkänd skattejustering på 25 000 kr vid ett simulerat läsfel. Samtidigt rapporterade tjänsten att filen var redo för export.

Underlaget gäller 1b1bee5. Vi körde beräkningen, den lokala INK2-rutten, valideringen och ZIP-genereringen. Proven öppnar den returnerade ZIP-filen och läser BLANKETTER.SRU. Databasens svar, användarkontext, kommersiell åtkomst och registrering av exporten simulerades. Testerna gäller båda köpsätten när de når samma rutt. Ingen fil skickades till Skatteverket. Beloppen är exempel. Fälthänvisningar bygger på projektets tabell för 2025P4, `lib/reports/sru/skv-field-codes.ts:1–19`. Verifiera aktuell blankettversion innan rättningar godkänns.

### T1 · P0 · Spärrat underskott når inte huvudblanketten

Med resultat 100 000 kr, föregående underskott 40 000 kr i 7763 och spärrad del 20 000 kr i 7672 fick vi exportklar fil. I filen stod 80 000 kr i 7104 och 20 000 kr i 7672. Fält 7114 saknades. Enligt fälttabellen rad 167 ska beloppet från 4.14c även tas upp i 1.2.

I `lib/reports/ink2/ink2-engine.ts:415–426` hämtas 7114 endast från 7770. I `lib/reports/ink2/sru-generator.ts:155–164` försvinner nollfält. Prova mot Skatteverkets exempel för både överskott och kvarstående förlust. Kontrollera även att spärrat belopp följer med till nästa år.

### T2 · P0 · Väntande granskning tar bort automatisk återläggning

Vid intäkt 100 000 kr och ej avdragsgill kostnad 10 000 kr på 6072 stod 100 000 kr i 7104. Lägg samma kostnad som ännu ej godkänd justering för 7653. Svaret blev `needs_review`, men vanlig ZIP-export gav 200, saknade 7653 och visade **90 000 kr** i 7104.

Se `lib/reports/ink2/ink2-engine.ts:398–408,451–460`, `lib/tax-declaration/adjustments.ts:56–69` och `app/api/reports/ink2/route.ts:59–68`. Bara godkänd ersättning ska slå ut automatiken. Spärra slutlig export vid obligatorisk granskning. Prova väntande, avslagen, godkänd och uttrycklig nolljustering.

### T3 · P0 · Läsfel ger exportklar deklaration utan godkänd justering

Med 100 000 kr i resultat och en justering på 25 000 kr i 7663 innehöll ZIP-filen 125 000 kr i 7104. Ett simulerat frågefel vid läsning av justeringarna gav i stället **100 000 kr**, status `ready_to_export` och ZIP med HTTP 200.

I `lib/tax-declaration/adjustments.ts:21–40` blir läsfelet en tom lista. Se även `lib/reports/ink2/ink2-engine.ts:385–399`. Skilj läsfel från tomt resultat. Kräv blockering vid läsfel och exakt 125 000 kr vid lyckat omförsök.

### T4 · P1 · Samma fond kan räknas vid varje tidigare årsskifte

Utan fondrad i årets ingående balans summerar `lib/reports/ink2/ink2-engine.ts:122–145` alla tidigare rader på fondkontona. Med två historiska krediter på 100 000 kr, en avsättning och samma belopp överfört som nästa års ingående balans, gav filen **3 920 kr** i 7654. En oförändrad fond på 100 000 kr vid årets början ger 1 960 kr vid 1,96 procent. Detta är ett prov av reservberäkningen med simulerad historik.

Utgå från senast verifierade utgående balans eller stoppa när den inte kan styrkas. Prova tre på varandra följande år med öppningsposter, utebliven ingående balans, återföring och en ny avsättning. Jämför varje års slut med nästa års början.

### T5 · P1 · Första fondavsättningen blockerar export med missvisande besked

Förutsättningen var inga ingående fonder, årets avsättning 25 000 kr på 8811/2125 och tillgänglig ränta 1,96 procent. Vanlig export gav HTTP 409 med `periodiseringsfond_schablon_missing`. Räntan efterfrågades aldrig. Vid noll i ingående fonder ska schablonintäkten vara noll enligt IL 30 kap. 6 a §.

Se `lib/reports/ink2/ink2-engine.ts:146–156,462–466`. Skilj ej tillämplig ränta från saknad ränta. Prova första avsättning och nästa år med oförändrat saldo. Första året ska sakna just denna spärr och nästa år kräva beräkning.

### T6 · P0 · Full återföring döljer saknad ränta

Med ingående fond på 100 000 kr och full återföring under året gav 1,96 procent **1 960 kr** i 7654. När årets ränta saknades fick vi ändå `ready_to_export` och en fil utan 7654. Enligt IL 30 kap. 6 a § gäller ingående fond även vid full återföring.

I `lib/reports/ink2/ink2-engine.ts:148–156,410–413,462–466` styr utgående 7321 varningen. Kontrollera i stället ingående fond och blockera vid saknat underlag. Prova både saknad regelrad och läsfel, följt av lyckad export med 1 960 kr.

### T7 · P1 · Saknat organisationsnummer ersätts med tolv nollor

Med tomt organisationsnummer gav tjänsten `ready_to_export` och HTTP 200. Alla tre identitetsrader innehöll tolv nollor. Ingen mottagarkontroll kördes.

Se `lib/reports/ink2/sru-generator.ts:96–100,134–138,277–286` och `lib/reports/ink2/ink2-engine.ts:228–250`. Kräv verifierade bolagsuppgifter före export. Prova saknade inställningar, läsfel och en giltig providentitet som ska vara samma på samtliga blanketter.

### T8 · P0 · Redan bokförd löneskatt föreslås igen och pensionsunderlaget saknas i filen

Vid pensionspremie 100 000 kr på 7410 och redan bokförd särskild löneskatt 24 260 kr på 7533/2514 gav kalkylatorn ytterligare 24 260 kr. Om förslaget godtas blir summan **48 520 kr**. I ett separat exportprov på ursprungligt saldo stod 124 260 kr i personalkostnader 7514. Trots exportklar status saknades 7132 och 8022 för det rena premieexemplet där hela premien ingår i underlaget.

Löneflödet skapar dessa rader i `lib/salary/salary-entries.ts:417–466`. Bokslutet använder endast premierna i `lib/bokslut/dispositions-proposal-builder.ts:114–121`. Huvudblanketten saknar stöd för 7132 i `lib/reports/ink2/types.ts:103–109`. 8022 är ett manuellt upplysningsfält enligt rad 158–181. Beräkna kvarstående differens efter avstämning av premiebas och periodens bokförda skatt. Kräv att användaren bekräftar underlaget eller kompletterar utanför tjänsten. Prova ingen, delvis och full tidigare bokning samt negativt underlag.

### T9 · P1 · Minus i underskottsfältet ökar överskottet

Ett föregående underskott inmatat som −10 000 kr i 7763 gav `ready_to_export`, samma minustecken i ZIP-filen och **110 000 kr** i överskott på ett resultat om 100 000 kr. Projektets tabell klassar 7763 som ej negativt. Ett avdragsgillt underskott på 10 000 kr utan spärr skulle här ge 90 000 kr.

Se `app/api/bookkeeping/fiscal-periods/[id]/tax-declaration/route.ts:22–35`, `lib/reports/ink2/ink2-engine.ts:415–418` och `lib/reports/ink2/sru-generator.ts:289–304`. Tillämpa fältets datatyp vid inmatning och export. Avvisa minustecken i sådana beloppsrutor med förklaring. Prova båda tecknen och noll.

### T10 · P2 · Utkast och slutlig fil för olika perioder får identiskt namn

För januari–juni 2025 och juli 2025–juni 2026 blev blanketterna korrekt märkta 2025P2 respektive 2026P2. ZIP-filerna fick ändå samma namn. Det öppna andra året gav först korrekt 409 men ett uttryckligt utkast saknade även utkastmarkering i filnamnet.

Se `lib/reports/ink2/sru-generator.ts:342–345` och `app/api/reports/ink2/route.ts:59–68,86–101`. Använd startdatum, slutdatum och tydligt utkastprefix. Kontrollera att två efterföljande perioder och ett utkast kan sparas samtidigt utan namnkonflikt.

## Upprepa proven

Kopiera `tests/audit/djup-bok.probe` från underlaget till `tests/unit/djup-bok.test.ts` i en tillfällig kopia av 1b1bee5 med installerade beroenden. Kör `node_modules/.bin/vitest run --project unit djup-bok.test.ts lib/reports/ink2 --maxWorkers=2`. Samtliga 98 prov i fyra filer gav förväntat utfall. De tio nya proven beskriver observerade avvikelser och ska få ändrade förväntningar när felen rättas.
