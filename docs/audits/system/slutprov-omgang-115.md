# Omgång 115 · Bokslutskvittenser, revisionsplikt och årsredovisning

Kod `ad3ecded`, 30 december 2026. Å2, Å3 och Å4 är delvis verifierade. Proven gäller lokala data och simulerade störningar. Ingen publicering, betalning, inlämning eller ändring i drift.

## Å2 · Bekräftat bokslut efter avbrott

Sex nya fall föll före rättning i [tjänsteprovet](../../../lib/core/bookkeeping/__tests__/year-end-service.test.ts). Ett sjunde kontrollerar en komplett stängning utan omvärdering.

- Ett avbrott i stängningsanropet kunde leda direkt till felloggning. Vid ett avbrutet svar av typen `fetch failed` söker tjänsten nu efter sparad stängning även när anropet kastar ett undantag.
- Ett godkänt svar måste tillhöra den aktuella förhandsgranskningen. Vid återläsning prövas även att kvittensen avser rätt körningsrad. Läsningen är avgränsad till företag, år, körningsnyckel och stängd status.
- Om en läsning av verifikationerna avbryts **efter bekräftad stängning** bevaras statusen genomförd. Användaren får en varning om ofullständig resultatvy. Detsamma gäller om angiven omvärderingsverifikation inte kan läsas. Något nytt misslyckat bokslut ska då inte registreras.
- Om en verklig stängning misslyckas och även skrivningen av felloggen avbryts redovisas utebliven kvittens med ursprunglig felkod.

104 av 104 riktade enhetsprov i tio filer. 60 av 60 PostgreSQL-prov i sex filer för stängning, tidigare år, samtidighet, avstämning och periodsaldon. Därefter kördes [de 13 överlappande flödesproven](../../../lib/core/bookkeeping/__tests__/year-end-journey-matrix.pg.test.ts) om med en extra kontroll. Samma begäran två gånger gav en sparad stängning. Databasens kvittens stämde mot det första svaret, samma körning och förhandsgranskning återkom vid upprepning och bara en bokslutsverifikation var bokförd.

Detta fastställer inte vilka databasfunktioner som var installerade vid de [äldre stoppen](historik-101.md). Samtida loggar eller motsvarande bokföringsunderlag behövs fortfarande.

## Å3 · Koncernens jämförelseår

[Riksdagens ÅRL 1 kap. 3 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) och [ABL 9 kap. 1 och 1 a §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) kontrollerades i denna omgång. De beloppsmässiga elimineringarna skiljer sig. Båda prövningarna utgår från medelantalet anställda i koncernen. Att kräva avstämning av två olika uppgifter för samma koncern och år är Nordklarts kontroll av underlaget.

| Numerisk prövning | Medelantal över | Balansomslutning över | Nettoomsättning över |
|---|---:|---:|---:|
| Större koncern, efter elimineringar | 50 | 40 000 000 kr | 80 000 000 kr |
| Revisionsplikt för privat moderbolag, koncernprövning | 3 | 1 500 000 kr | 3 000 000 kr |

Mer än ett villkor ska vara uppfyllt under vart och ett av de två senaste räkenskapsåren. Varje villkor prövas över båda åren. Tabellen täcker endast dessa numeriska prövningar. Se även [regelval, andra grunder och övergångsregler](plan-arsredovisning.md).

- Vid 1,6 miljoner kr i balansomslutning och 2,5 miljoner kr i omsättning kunde antalen 4 och 3 tidigare ge besked om att revisionskrav saknades. Nu begärs avstämning för det berörda året. Kontroll med 4 i båda underlagen ger revisionskrav i provet.
- Vid 50 respektive 51 anställda och 40 000 001 kr i balansomslutning kunde K2 godtas trots osäker koncernstorlek. Nu begärs komplettering. Med 4 miljoner kr i omsättning i detta fall är de två beloppsgrunderna för revisionsplikt redan styrkta, varför kravet kvarstår.
- [Beslutsprovet](../../../lib/bokslut/arsredovisning/__tests__/framework-assessment.test.ts) omfattar brutna år och förlängt år. [Leveransprovet](../../../lib/bokslut/arsredovisning/__tests__/framework-delivery.test.ts) prövar engångsköp och abonnemang. För 1 juli 2025–31 december 2026 skiljer det första räkenskapsåret för ett nystartat bolag från omläggning i ett befintligt bolag.

Fyra nya enhetsprov föll före rättning. 291 av 291 prov för bedömning, leverans och kassa gick sedan igenom. [Chromium-provet](../../../lib/bokslut/arsredovisning/__tests__/framework-purchase-years.mjs) körde faktureringskomponenten utan nätverk. Alla åtta kombinationer av fyra periodfall och två köpvägar godkändes. Vid motstridiga medelantal i en etablerad koncern spärrades engångsköpet med K2. Abonnemangets preliminära kontroll förblev frivillig eftersom basplanen även omfattar löpande bokföring. Den nedladdade preliminära bedömningen angav vilket år som behövde stämmas av. Ingen kassa öppnades.

## Å4 · Belopp vid sidbyte och digitala tecken

[PDF för K2](../../../lib/bokslut/arsredovisning/__tests__/paired-pdf.test.ts) och [K3-utkast](../../../lib/bokslut/arsredovisning/__tests__/arsredovisning-k3-pdf.test.ts) framställdes lokalt. Texten lästes tillbaka med `pdftotext`. Tidigare saknade fortsättningssidor rubriker för åren och en lång resultatrad kunde skiljas från beloppen. Årsrubrikerna upprepas nu på fortsättningssidorna och varje beloppsrad hålls ihop.

- K2 omfattade 122 rader och 244 digitala belopp per köpväg. K3-utkastet hade 92 resultatrader och 92 balansrader med motstående belopp som avrundades från ±100,50 och ±200,50 till ±101 respektive ±201. Båda åren summerade till noll i detta prov. 122 av 122 riktade prov i sju filer passerade.
- [iXBRL-provet](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) använde både föregående års vinst och förlust på 1 700 kr samt årets förlust på 800 kr i båda köpvägarna. Omföringen hade rätt synlig presentation men samma digitala tecken i två kolumner. Nu har de motsatta tecken.
- Tillskott och återbetalning om vardera 1 500 kr visas var för sig trots nollnetto. Utdelningsbeslut om 100 och 200 kr ger tillsammans 300 kr i utdelning. Tidigare hamnade det andra beslutet bland övriga förändringar. Fyra prov föll före rättning. 36 av 36 riktade prov i fem filer godkändes därefter.

Provgrupperna kan överlappa. [Lokal K2-taxonomi](../../../lib/bokslut/ixbrl/taxonomy/generated/k2-ab-2024-09-12.json) användes för begrepp och tecken. En oberoende filvalidering för rätt version och avstämning mot bolagets handlingar, noter och revisionsunderlag återstår. K3 är ett utkast.

## Samlad verifiering

Bygget av ad3ecded skapade 365 av 365 sidor och rutter. 8 777 av 8 777 enhetstester i 678 filer samt typkontroll, ESLint på ändrade filer och projektkontroller passerade. 60 av 60 riktade PostgreSQL-prov och omprov av 13 med stärkt kvittenskontroll godkända. Alla åtta lokala Chromium-fall för regelval och de båda köpvägarna passerade. Inga nya migreringar eller ändringar i drift. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte.
