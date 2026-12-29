# Från fakturarad till PDF, verifikation och kredit

**Underlag 1b1bee5.** Alla 14 prov återgav felen på 36,75 sekunder. Syntetiska belopp och kunder. P0 betyder stoppa det berörda flödet inför godkännande. P1 betyder rätta och prova innan flödet används för berörda fall. Inga produktionsdata, betalningar eller verkliga personnummer användes. Förekomsten i drift är okänd.

[Proven M1–M14](../../../tests/audit/hel-belopp.probe) använder riktiga beräkningsfunktioner. För kundfakturor körs inmatningsschemat och fakturabyggaren. Kreditproven anropar även POST-funktionen lokalt. Användarkontext, personnummerhantering, period, databas, händelser och periodiseringsservice är simulerade. Belopp vid bokföring avser de verifikationsrader som skickades till den ersatta skrivfunktionen. SQL-regler, beständig lagring och eventuella efterföljande rättelser ingår inte. PDF-proven renderar verkliga PDF-filer i minnet och läser beloppen med Popplers `pdftotext`.

Kör i en tillfällig arbetskopia med projektets beroenden installerade. Grönt återger nuvarande fel. Ändra förväntningarna till omprovens värden när respektive fel rättas.

```sh
cp tests/audit/hel-belopp.probe tests/unit/hel-belopp.test.ts
node_modules/.bin/vitest run --testTimeout=30000 --project unit hel-belopp.test.ts --maxWorkers=1
```

### M1 · P0 · Helkredit efter rabatt bokar 250 kr mer än kreditfakturan

Försäljning 1 000 kr och rabatt −100 kr vid 25 procent, plus 100 kr vid 12 procent, gav faktura 1 237 kr. Kreditens huvud blev −1 237 kr men konteringen krediterade 1510 med 1 487 kr. Original och kredit lämnade 250 kr i kredit på 1510 och 50 kr i debet på 2611. Rabattens tecken vändes fel.

`app/api/invoices/route.ts` rad 305–313 och 332–351 samt `lib/bookkeeping/invoice-entries.ts` rad 532–581. Negera ursprungsradens signerade belopp exakt en gång. Omprova kredit med och utan rabatt samt rabatt på separat konto. Varje konto ska summera till noll och huvud, rader och 1510 stämma på öret.

### M2 · P0 · PDF visar för hög moms per skattesats efter rabatt

Samma underlag som M1 gav rätt huvud med netto 1 000 kr, moms 237 kr och att betala 1 237 kr. I kundens PDF stod 1 100 kr och 275 kr för gruppen 25 procent. Korrekt är 900 kr och 225 kr. Avvikelsen uppstår redan vid försäljning, före kreditering.

`lib/invoices/pdf-template.tsx` rad 648–656 och 866–884 summerar absolutbelopp. Summera med tecken inom varje grupp. Kontrollera att PDF visar 225 + 12 kr i moms och att alla delbelopp stämmer med huvud och verifikation även på kredit.

### M3 · P0 · Krediterad ROT-faktura lämnar fordran på Skatteverket

Obetald faktura 1 250 kr med programmets ROT-belopp 300 kr bokades med 950 kr på 1510 och 300 kr på 1513. Helkrediten vände allt mot 1510. Nettot blev kredit 300 kr på 1510 och debet 300 kr på 1513. Felet består oberoende av procentsatsen i M5.

`lib/bookkeeping/invoice-entries.ts` rad 314–336 och 532–581. Vänd originalets fördelning mellan betalare. Omprova obetald helkredit för ROT och RUT med noll kvar på båda kontona. Prova separata rättelser när kunden eller myndigheten redan har betalat.

### M4 · P0 · Varuexport krediteras som tjänst

Varor för 1 000 kr till företag utanför EU krediterades i provet. Kreditens insättningsdata saknade `sale_type`. Bokföringsfunktionen valde standardvärdet tjänst. Kvar på 3105 fanns 1 000 kr i kredit och på 3305 lika mycket i debet. Varu- och tjänsteunderlag kan därmed hamna i olika momsrutor.

`app/api/invoices/route.ts` rad 292–320 och `lib/bookkeeping/invoice-entries.ts` rad 532–535. Även migration `20260708120000_vat_invoice_compliance_batch1.sql` rad 39 anger tjänst som standard. Kopiera ursprunglig försäljningstyp. Omprova inom och utanför EU och kontrollera att konto och momsunderlag tar ut varandra per kategori.

### M5 · P1 · ROT och RUT beräknas på arbetspris exklusive moms

För enbart avdragsgillt arbete 1 000 kr plus 250 kr moms gav byggaren ROT 300 kr och kundandel 950 kr, respektive RUT 500 kr och kundandel 750 kr. Vid fullt utrymme enligt 2026 års regler blir maximala belopp 375 respektive 625 kr och kundandelar 875 respektive 625 kr. Detta visar en lägre beräknad reduktion än möjlig. Kundens faktiska rätt prövades inte. Enligt [7 § lagen om förfarandet vid skattereduktion för hushållsarbete](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2009194-om-forfarandet-vid-skattereduktion_sfs-2009-194/) ingår moms. Vid ROT blir tre sjundedelar av 875 kr just 375 kr.

`lib/invoices/rot-rut-rules.ts` rad 94–103 och `lib/invoices/build-invoice-write.ts` rad 215–235 och 278–299. Beräkna på berättigad arbetskostnad inklusive moms. Omprova med separat materialrad och stäm av editor, kundandel, PDF och 1513 tillsammans.

### M6 · P1 · ROT och RUT överskrider tillsammans personens tak utan varning

En person, två rader. Programmet gav 45 000 kr ROT och 50 000 kr RUT utan fel eller varning. Summan överstiger det gemensamma taket 75 000 kr med 20 000 kr redan på den enskilda fakturan. Detta går att upptäcka utan uppgift om tidigare utnyttjat belopp.

`lib/invoices/rot-rut-rules.ts` rad 173–189 och `lib/invoices/build-invoice-write.ts` rad 285–299. Kontrollera även summan och för vidare varningen till användaren. Omprova 75 000 och 75 001 kr, separat ROT-gräns och manuellt lägre avdrag. Regelreferens för M5–M6 är [inkomstskattelagen, 67 kap. 18–19 §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/inkomstskattelag-19991229_sfs-1999-1229/).

### M7 · P1 · Läsfel vid momsregistrering kan lägga 250 kr på fakturan

Samma inskickade rad med 25 procent moms gav totalt 1 000 kr när företagets inställning var ej momsregistrerat. Med simulerat databasfel vid läsning accepterades 1 250 kr. Provet förutsätter att indata innehåller momssats, exempelvis från en tidigare inställning. Det visar vad servern godtar.

`lib/invoices/build-invoice-write.ts` rad 175–182. Stoppa slutlig beräkning vid läsfel och låt användaren försöka igen. Omprova läsfel, saknad inställning och båda kända registreringslägena.

### M8 · P1 · PDF avrundar trots uttryckligt val på fakturan

Fakturabyggaren gav 100,50 kr och `ore_rounding=false`. När bolagets standard var på visade PDF 101,00 kr. Provet går direkt från byggaren till PDF och är fristående från det tidigare sparfelet F64.

`lib/invoices/rounding.ts` rad 22–35 och `lib/invoices/pdf-template.tsx` rad 897–910. Låt fakturans uttryckliga val ha företräde. Omprova båda kombinationerna av motsatta värden samt tomt val som ärver företagsinställningen. Kontrollera samma betalbelopp i listan, PDF och betalflödet.

### M9 · P0 · Leverantörskredit återför dubbelt så mycket moms som företaget drog av

M9–M11 kör leverantörens radschema och verifikationsfunktioner direkt med simulerade bolagsinställningar. Belopp i fakturahuvudet och raderna följer API-formatet. Vid 50 procents avdragsrätt på 1 000 kr plus 250 kr moms bokades 1 125 kr på 6110 och 125 kr på 2641. Efter helkredit var 2440 noll, men 125 kr låg kvar i debet på 6110 och i kredit på 2641.

`lib/bookkeeping/supplier-invoice-entries.ts` rad 206–228 och 819–845 samt `app/api/supplier-invoices/[id]/credit/route.ts` rad 81–98 och 121–126. Spegelvänd den faktiskt bokförda moms- och kostnadsfördelningen. Omprova 0, 50 och 100 procents avdragsrätt och ändrad inställning efter registrering. Kontrollera även momsrapportens ruta 48.

### M10 · P0 · Uttryckligen nollställd radmoms återkommer som leverantörsskuld

Två rader à 1 000 kr med momssatsen 0,25 och manuella momsbelopp 0 respektive 250 kr passerade schemat. Summan enligt raderna var 2 250 kr. Konteringen gav 500 kr i ingående moms och skuld 2 500 kr. Den andra raden med moms gör att båda raderna räknas om i momsgrupperingen.

`lib/api/schemas.ts` rad 623–661, `app/api/supplier-invoices/route.ts` rad 150–160 och 227–234 samt `lib/bookkeeping/supplier-invoice-entries.ts` rad 875–895. Skilj registrerad nolla från saknat historiskt belopp. Omprova samma rader i båda ordningarna och stäm av 2641 mot 250 kr och 2440 mot 2 250 kr.

### M11 · P0 · Läsfel vid blandad verksamhet ger fullt momsavdrag

Vid läsbar avdragsrätt 50 procent bokade leverantörsfunktionen 125 kr på 2641. Med simulerat fel när samma inställning hämtades blev beloppet 250 kr. Att hela verifikationen balanserar fångar inte avvikelsen.

`lib/vat/deduction.ts` rad 26–44 och `lib/bookkeeping/supplier-invoice-entries.ts` rad 152–155 och 206–228. Håll isär läsfel och verifierat standardvärde. Omprova tidsgränsfel följt av lyckad läsning. Endast en verifikation med 125 kr på 2641 ska kunna skapas.

### M12 · P1 · Förhandsvisning av delbetalning i euro utelämnar valutavinst

Faktura 100 EUR bokad till 10 kr per euro, delbetalning 50 EUR till kurs 11. Förhandsvisningens beräkningsfunktion visade 550 kr för både bank och 1510. Samma betalning gav i bokföringsplanen 550 kr bank, 500 kr på 1510 och 50 kr på 3960. Provet körde båda funktionerna och matade bokföringsplanen med differensen enligt betalrutten. Ingen bankmatchning sparades.

`lib/bookkeeping/invoice-payment-lines.ts` rad 142–157, `app/api/transactions/[id]/match-invoice/preview/route.ts` rad 256–273, motsvarande `match-invoice/route.ts` rad 200–213 och `lib/bookkeeping/invoice-entries.ts` rad 419–457. Använd samma beräkning på båda ställena. Omprova vinst, förlust och oförändrad kurs på del- och slutbetalning. Jämför varje rad mot slutlig verifikation.

### M13 · P0 · Kredit kan markeras färdig utan verifikation när återläsning misslyckas

Kundkreditens huvud och rader accepterades av databasdubbeln. Simulerat läsfel precis efteråt gav HTTP 200 med `data: null`. Rutten begärde ändå att originalet skulle markeras krediterat. Bara ursprungsverifikationen nådde skrivfunktionen trots faktureringsmetod. Provet visar ordningen på anropen och svaret.

`app/api/invoices/route.ts` rad 382–407 och 443–454. Kräv fullständigt kreditunderlag och bekräftad verifikation före statusändring. Gör avbrott återupptagbara. Omprova exakt samma läsfel och nytt försök. Det ska finnas en kredit, en vändning och en enda slutlig statusändring.

### M14 · P1 · Textrad kan sänka restbeloppet utan avdrag på någon bokförd rad

En vanlig rad på 1 000 kr plus moms kombinerades med en textrad där tidigare pris 1 000 kr och RUT-markering fanns kvar i indata. Schemat accepterade kombinationen. Byggaren räknade 500 kr i avdrag på huvudet men noll på båda sparraderna. Kundens rest blev 750 kr medan 1510 fick 1 250 kr. Provet visar ett fel i serverberäkningen. Om editorn skickar sådana kvarvarande fält vid radbyte är oprövat.

`lib/invoices/build-invoice-write.ts` rad 278–299, 349–354 och 372–395 samt `lib/bookkeeping/invoice-entries.ts` rad 199–215. Nollställ textrader innan någon summa eller validering räknas. Omprova byte från RUT till text, tom textrad och vanlig produkt. Rest och 1510 ska båda bli 1 250 kr i provet.

## Kontroll efter rättning

Kör om samtliga 14 prov med korrigerade förväntningar. Följ därefter varje sparad post i isolerad databas genom kund- eller leverantörsreskontra, huvudbok, PDF och momsrapport. Vid full kreditering före betalning ska original och kredit ta ut varandra per konto, skattesats och motpart. Ett rent balansprov missar bland annat M3, M4 och M9.
