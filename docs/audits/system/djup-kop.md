# Sena betalningsbesked, återbetalning och abonnemangsbyte

**Nio lokala förlopp.** Fem prov anropade applikationens riktiga webhookfunktion med simulerade svar från databas och betalleverantör. Fyra andra förlopp kördes i en tillfällig PostgreSQL 17 med de ursprungliga betalningsfunktionerna och fakturautlösaren ur migrationsfilerna, minimala testtabeller och en simulerad tjänsterollskontroll. Ingen betalning, uppsägning eller ändring i drift genomfördes. Beloppen är testvärden. P0 anger att scenariot bör stoppas före godkännande. Förekomsten i drift är okänd.

### BET-1 · P0 · Äldre besked öppnar en redan avgjord tvist och drar in köpet

**Engångsbokslut, SQL-prov a.** En tvist med utfall won den 3 mars följdes av det försenade öppningsbeskedet från 2 mars. Funktionen rapporterade själv stale_event=true, men ändrade ändå köpet till cancelled och satte tid för indragen åtkomst. Återbetalt belopp var noll. Köparen kan förlora bokslutsåtkomst trots att tvisten är avslutad.

I migration 20260801140000 rad 923–962 skyddas senaste händelsetid men inte beslutet om köpstatus och indragning. Vid periodkontrollen på rad 1074–1082 godtas inte statusen cancelled. Håll ordning på besked per tvist och kontrollera aktuell status. Omprova både vinst och förlust i båda leveransordningarna och försök sedan öppna årets slutrapport.

### BET-2 · P0 · Äldre utkast ändrar beloppet på en betald abonnemangsfaktura

**SQL-prov invoice.** En betald faktura med 100 kr exklusive moms och 25 kr moms kom före sitt äldre utkast på 80 kr plus 20 kr. Slutresultatet blev betald, 100 kr inklusive moms och ingen PDF-länk. Fakturans riktiga total var 125 kr. Testet avser Nordklarts lokala fakturakopia.

Migration 20260628190000 rad 628–632 ersätter beloppen och länkarna. Utlösaren i 20260927110000 rad 126–140 bevarar bara status. Sidan `app/(dashboard)/settings/billing/page.tsx` rad 304 visar dessa fält. Bevara hela den slutliga fakturaversionen vid äldre besked. Omprova utkast, slutlig faktura, betald faktura och kredit i varierande ordning. Kontrollera moms och PDF mot samma version.

### BET-3 · P0 · Obetalt ersättningsabonnemang kan utlösa uppsägning

**Simulerat överlapp.** Med ett befintligt aktivt externt abonnemang och ett nytt checkout.session.completed där payment_status var unpaid anropades uppsägning av föregående abonnemang. Svaret blev HTTP 200. Normal köpstart kontrollerar befintlig plan på `app/api/billing/checkout/route.ts` rad 103–117. Provet gäller när en annan plan hunnit bli aktiv före betalningsbeskedet.

Migration 20260628190000 rad 396–401 återvänder för obetald kassa utan att aktivera ersättaren. Trots det fortsätter `app/api/stripe/webhook/route.ts` rad 248–270 med uppsägning. `lib/billing/stripe.ts` rad 387–394 använder direkt avslut. Kräv ett uttryckligt besked om genomfört byte med exakt föregående abonnemang. Omprova sen betalning, utebliven betalning och två besked för samma byte. Den gamla tjänsten ska finnas kvar tills ersättningen är bekräftad.

### BET-4 · P1 · Misslyckad uppsägning markeras som färdigbehandlad

**Simulerat betalt byte.** Vid tidsgränsfel under uppsägningen av den gamla planen gjordes ett anrop, webhooken returnerade 200 och lagringsanropet angav processed. Den äldre debiteringen kan fortsätta. Faktisk dubbeldebitering har inte observerats.

`app/api/stripe/webhook/route.ts` rad 204–211, 263–270 och 309–314 loggar felet och betraktar händelsen som klar. Spara en separat uppgift för betalningsavstämning med det gamla abonnemangets ID före bytet. Omprova en förlorad bekräftelse och ett verkligt avslag. Verifiera ett enda fortsatt abonnemang på nästa faktureringsdag.

### BET-5 · P1 · Kundkredit kan förväxlas med lägre fakturabelopp

**Simulerad abonnemangsfaktura.** Händelsen invoice.paid innehöll subtotal 100 kr, total 125 kr, total_taxes 25 kr och belopp att betala 75 kr efter kredit. Till databasen skickades 75 kr inklusive moms samt null för moms och belopp före moms. Provet gäller just denna form på indata. Kontrollera den avtalade API-versionens fakturaformat i leverantörens testläge.

`app/api/stripe/webhook/route.ts` rad 288–304 hämtar fält som hör till betalningssessionen och faller tillbaka på amount_due. Hantera fakturor separat och skilj kredit, belopp att betala och total. Omprova hel och delvis kredit samt flera momsbelopp mot PDF och faktureringssida.

### BET-6 · P1 · Rättad återbetalning lämnar köpet indraget

**SQL-prov b.** Samma återbetalnings-ID ändrades från succeeded till failed dagen efter. Tabellen över lyckade återbetalningar summerade då till noll, men köpet visade fortfarande 100 kr återbetalt och indragen åtkomst. Detta är ett prov av motstridiga besked, inte ett konstaterande om hur ofta en sådan rättelse förekommer. Som kontroll gav två lyckade delåterbetalningar på 40 och 60 kr med en omleverans av den sista korrekt 100 kr i båda tabellerna i prov c.

Migration 20260801140000 rad 894–947 uppdaterar enskild status men behåller alltid det högsta tidigare totalbeloppet. Stäm av mot leverantörens aktuella saldo och flagga olösta skillnader. Omprova misslyckad återbetalning efter tidigare lyckat besked, omleverans och senare bekräftad återbetalning.

### BET-7 · P1 · Tvistens ID skickas som betalningens ID

**Simulerad tvist.** För en händelse med tvist dp_1 och betalning ch_1 skickades dp_1 som p_charge_id. `app/api/stripe/webhook/route.ts` rad 85–90 väljer objektets ID även för charge.dispute.created. Migration 20260801140000 rad 927–930 kan därmed ersätta kopplingen till betalningen. Skilj tvist och betalning åt. Omprova tvist följd av återbetalning med samma betalningsreferens och verifiera att rätt köp hittas.

### BET-8 · P1 · Återbetalning av abonnemang får upprepade fel utan engångsköp

**Simulerad förnyelse med återbetalning.** För en återbetalning om 25 kr utan motsvarande engångsköp returnerade den simulerade köpfunktionen purchase_not_found. Webhooken svarade 500 och skrev failed. Upprepade leveranser kan inte skapa det engångsköp som saknas för en normal abonnemangsbetalning.

`app/api/stripe/webhook/route.ts` rad 105–113 och 281–288 skickar återbetalningar till samma funktion. Identifiera faktura och betalningstyp före beslut om nytt försök. Omprova först med återbetalning av förnyelse och sedan med ett engångsköp där återbetalningsbeskedet faktiskt kom före köpbeskedet.

## Kör om

Kör från projektroten i en separat kopia med utvecklingsberoenden samt PostgreSQL 17 på sökvägen, som vanlig användare.

```sh
node tests/audit/djup-kop.mjs
python3 tests/audit/djup-kop.py
```

Fem av fem webbprover och samtliga SQL-jämförelser återgav det dokumenterade beteendet. Testerna beskriver nuvarande fel och måste ändras till att kräva rätt resultat vid rättning. SQL-provet startar en separat databas med enbart lokal Unix-socket och stänger den efteråt.
