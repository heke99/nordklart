# Bokslut för aktiebolag och enskild firma

**Stoppa automatisk acceptans av skatte- och lagerförslag tills de har stämts av.** I ett prov visade Nordklart 17 510 kr i bolagsskatt. När samma förslag godkändes förbereddes 15 450 kr för bokföring. Felet uppstod före databaslagringen.

Kontrollerna gäller 1b1bee5. När engångsköp respektive abonnemang leder till samma bokslutsrutt gäller samma beräkningsfel. Här provades beräkningssteget med beviljad åtkomst. Inget skarpt köp, bokslut eller deklarationsutskick genomfördes. B1–B9 är separata observationer utanför det tidigare fyndregistret.

## Aktiebolag

### B1 · Stoppa · Beloppet ändras vid godkännande

Balanserad provbok med 110 000 kr intäkt och 10 000 kr ej avdragsgill kostnad på 6072. Behåll föreslagen periodiseringsfond 25 000 kr. Kvar före skatt är 75 000 kr och skatteunderlaget efter återläggning 85 000 kr. Förslaget visar korrekt 17 510 kr. POST förbereder 15 450 kr, en skillnad på **2 060 kr**.

I `lib/bokslut/dispositions-proposal-builder.ts:123–136` återläggs ej avdragsgilla kostnader och fondens schablonintäkt. I `components/bookkeeping/year-end/DispositionsStep.tsx:431–439` skickas en tom justeringslista. I `app/api/bookkeeping/fiscal-periods/[id]/bokslutsdispositioner/route.ts:219–238,260–265` räknas skatten om utan dessa poster. Använd samma serverberäkning för förslag och godkännande. Visa nytt belopp för godkännande om underlaget ändras. Jämför även 8910, 2512 och INK2S efter verklig stängning i testmiljö.

### B2 · Stoppa · För stort förslag till periodiseringsfond

Med intäkter på 200 000 kr och pensionspremier på 100 000 kr på 7410 föreslog både GET och POST fond 25 000 kr och särskild löneskatt 24 260 kr. Med fullt avdragsgill premie och löneskatt samt inga andra justeringar är underlaget före fond 75 740 kr. Enligt IL 30 kap. 5 § blir taket **18 935 kr**. Förslaget överstiger taket med 6 065 kr.

I samma rutt rad 41–49, 201–215 och 272–295 räknas fonden före löneskatten. Samma ordning finns i förslagsbyggaren rad 100–122. Beräkna fondtaket på justerat skattemässigt resultat inklusive avdragsgilla kostnader. Prova även när löneskatten redan bokförts och när användaren väljer bort en disposition.

### B3 · Stoppa · K3 för juridisk person föreslår extra skatt

Med 100 000 kr i kredit på 2125 och inget saldo på 2240 gav beräkningen debet 8940 och kredit 2240 på **20 600 kr** utan att minska 2125. K3 punkt 29.37 föreskriver bruttoredovisning i juridisk person. Uppskjuten skatt som hör till obeskattade reserver ska inte särredovisas där.

Se `lib/bokslut/dispositions-proposal-builder.ts:141–155,201–247` och dispositionsrutten rad 328–339. Ta bort denna automatiska skuld för den juridiska personen. Separera koncernjusteringar och andra temporära skillnader. Kontrollera att en befintlig skuld av annat ursprung inte vänds av samma beräkning.

### B4 · Stoppa · Lager kan övervärderas med 37 000 kr

En varugrupp på 1460 med anskaffningsvärde 100 000 kr och nettoförsäljningsvärde 60 000 kr värderades till **97 000 kr** när 97-procentsregeln valdes. K2 punkt 12.5 med kommentar kräver det lägre värdet i detta fall. Alternativet gäller sammanlagt lager och får inte blandas med värdering av en del till nettoförsäljningsvärde.

I `components/bookkeeping/year-end/InventoryCountCard.tsx:60–70` väljs metod per konto. I `lib/bokslut/inventory/inventory-valuation.ts:69–78,90` beräknas ett lägre värde men justeringen använder det högre. Inventeringsrutten `inventory/route.ts:100–133` skickar värderingarna vidare till bokföring. Pröva metoden för hela tillämpliga lagret. Kräv 60 000 kr här och omprov med två konton, två varugrupper och undantagna tillgångar.

### B5 · Rätta före avvikande räkenskapsår · Schablonintäkt för helår används

Med fondsaldo 100 000 kr och 1,96 procent för 2025 gav beräkningen 1 960 kr. Den får ingen periodlängd. Vid sex hela månader ska jämförelsebeloppet vara 980 kr, vid 18 månader 2 940 kr enligt IL 30 kap. 6 a § andra stycket. Periodvarianterna är beräknade kontrollvärden.

Se `lib/bokslut/reserves/periodiseringsfond-service.ts:263–279`, dispositionsrutten rad 283–290 och `lib/reports/ink2/ink2-engine.ts:148–156`. Använd samma periodjustering i alla tre vägar. Stäm av mot INK2S 4.6a även vid brutet tolvmånadersår.

## Enskild firma

### B6 · Rätta · Guiden och tjänsten talar förbi varandra

I `components/bookkeeping/year-end/EfDeclarationSection.tsx:114–175,367–381` skickas bland annat kapitalunderlag och fondval. Komponenten förväntar sig en lista med beräknade poster. I `app/api/bookkeeping/fiscal-periods/[id]/ef-declaration/route.ts:17–46` ignoreras frågeparametrarna och en annan datastruktur returneras. I `lib/reports/ne-bilaga/ne-engine.ts:181–215` markeras alltid R12–R48 som ofullständiga. Saknade poster blir en tom lista i gränssnittet.

Knappen för förhandsvisning öppnar normalt JSON trots text om nedladdning och uppladdning hos Skatteverket. `app/api/reports/ne-bilaga/route.ts:19–20,60–69` kräver uttryckligt utkast för SRU i detta läge. Behåll exportspärren, visa återstående frågor och verifiera att varje ändring syns efter omladdning. Detta är en kodobservation.

### B7 · Stoppa som deklarationsråd · Andra beräkningsvägen ger fel belopp och rutor

Agentverktyget i `extensions/general/mcp-server/server.ts:8940–8950` använder en annan beräkning än webbrutten. Följande prov gäller den beräkningen.

- Vid 100 000 kr i överskott föreslås först 25 000 kr i schablonavdrag för egenavgifter och därefter högst 22 500 kr i fond. Utan andra justeringar är fondtaket 30 000 kr enligt IL 30 kap. 6 §. Vid fullt utnyttjande och 25 procents schablon blir egenavgiftsavdraget då 17 500 kr.
- För 2025 med 10 000 kr i justerat positivt resultat och kapitalunderlag 1 miljon kr anges 85 500 kr som positiv räntefördelning och 50 000 kr som ökning av expansionsfond. Båda överstiger var för sig resultatet. Kontrollera IL 33 kap. 3 och 5 §§ samt 34 kap. 4 §. Separera årets ingående och utgående kapitalunderlag. Beräkningen använder också samma räntesats oavsett år.
- Enligt projektets egen SRU-tabell `lib/reports/sru/skv-field-codes.ts:233–238` ska negativ räntefördelning ligga i R31, fondavsättning i R34 och ökning respektive minskning av expansionsfond i R36 och R37. Testerna gav R30, R30, R34 och R33. Dessutom anger hjälpfunktionen för återföring av periodiseringsfond R29 i stället för R32.

Se `lib/bokslut/enskild-firma/ef-declaration-preview.ts:56–81`, `rantefordelning-calculator.ts:47–49,94`, `periodiseringsfond-ef.ts:34–36,76–78` och `expansionsfond-calculator.ts:43–60,95`. Beräkna i blankettordning och kontrollera mot fastställd blankett för aktuellt inkomstår. Inget bevis här för att dessa råd faktiskt exporterats.

### B8 · Rätta · Stängd period behöver följas av ett färdigt dokument

`components/bookkeeping/year-end/ResultStep.tsx:89–122,135–178` visar ”Bokslutet är klart” och erbjuder en bekräftelse samt länk till rapporter. I det granskade steget kunde vi inte belägga att ett daterat och underskrivet årsbokslut upprättas. Kontrollera vad användaren får vid extern färdigställning.

För en enskild näringsidkare som får och väljer att använda förenklat årsbokslut gäller normalt högst tre miljoner i årlig nettoomsättning. Kräv resultaträkning och balansräkning enligt K1 punkt 5.1 och bilaga 2, med underskrift och sparat underlag. Annars behövs bedömning av ordinarie årsbokslut med ytterligare upplysningar eller årsredovisning. Se BFL 6 kap. 3–8 §§. För årsbokslut i enskild firma är tidsgränsen sex månader. Visa återstående dokumentsteg och skilj kvittens av periodstängning från underskrift.

## Båda företagsformerna

### B9 · Rätta · Fakturaradernas ordning styr periodiseringsförslaget

En faktura på 100 000 kr netto avsåg installation 90 000 kr i december 2025 och service 10 000 kr under 2026. Med servicen först föreslogs hela 100 000 kr till nästa år. Med installationen först kom inget förslag. Vid dessa förutsättningar ska 10 000 kr flyttas i båda fallen.

`lib/bokslut/accruals/auto-detect.ts:99–125,186–221` tar första träffen och använder hela fakturans nettobelopp. Detta är ett förslag som kräver godkännande. Dela upp underlaget per rad och period, undanta redan periodiserade rader och begär manuell fördelning vid osäkerhet.

## Underlag och omprov

I en tillfällig kopia av 1b1bee5 med installerade beroenden, kopiera `tests/audit/ars-bok.probe` från granskningspaketet till `tests/unit/ars-bok.test.ts`. Kör följande från kopians rot.

```sh
node_modules/.bin/vitest run --project unit ars-bok.test.ts lib/bokslut/formal-report lib/bokslut/accruals lib/core/bookkeeping/__tests__/year-end-service.test.ts lib/bokslut/__tests__ --maxWorkers=2
```

192 av 192 förväntade observationer i 20 filer upprepades. Nio nya prov bekräftar nuvarande beteende, inklusive fel. Övriga 183 är befintliga tester. Vid rättning ska de nio få nya förväntade värden. Databas, åtkomst, ingående saldon och lagring simulerades. Dispositionsrutternas beräkningar och underlaget till lagring kördes i verklig kod med samma förval som i guiden.

Låsning och återöppning kräver även nya databasprov för [F73–75](bokslut.md). Tidigare försök visade 250/150 i nästa balans efter separat låsning, uteblivet ärende vid omöppning och kvarvarande utkast. Kräv 250/250, godkänd kontinuitet först efter avstämning och spårbar återöppning. Upprepa [F104–106](kundarbete.md) med krediterad faktura. Dessa äldre databasförsök kördes inte på nytt i denna del.
