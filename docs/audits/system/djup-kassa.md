# Kassaflöde som stämmer totalt men blir fel per rad

**Fem avvikelser passerade avstämningen mot banken.** För varje prov kontrollerades först att ingående balans och varje verifikation balanserade. De faktiska förändringarna på 1930 stämde mot både rapportens summa och ett separat facit. Skillnaderna gäller hur betalningarna presenteras. Rapporten anger indirekt metod enligt K3. [BFNAR 2012:1, kapitel 7](https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2026.pdf) är utgångspunkt för de konstruerade exemplen för 2026. Vi antar väsentliga belopp och inga relevanta undantag.

Räkneexemplen isolerar betalningarna utan moms. Ingångsvärden och saldobalans är syntetiska. Nordklarts ordinarie beräkning och separata PDF-rendering kördes. K3-utkast använder samma beräkningsresultat i `lib/bokslut/arsredovisning/build-data.ts:262–281`. Det gäller oavsett köpväg när rapporten är åtkomlig. Ingen inlämning provades.

### C1 · P1 · Försäljningsbetalningen delas fel mellan rörelse och investering

Inventarier med bokfört värde 40 000 kr såldes för 60 000 kr på bankkontot. Vinsten på 3973 var 20 000 kr. Rapporten tog upp 40 000 kr som avyttring och 20 000 kr från den löpande verksamheten. Här ska investeringen visa 60 000 kr och rörelsen noll. Se K3 7.6, 7.9 och kommentaren om realisationsresultat.

I `lib/reports/kassaflodesanalys.ts:160–173,198–208` ligger vinsten kvar i resultatet och investeringsdelen bygger på det bokförda nettovärdet. Knyt inbetalningen till avyttringen, justera resultatet och prova både vinst, förlust och betalning efter årsskiftet. Skilj från F217 som gäller själva försäljningspriset vid registrering.

### C2 · P1 · Två väsentliga betalningar försvinner när nettot blir noll

En gammal inventarie såldes för bokfört värde 60 000 kr. En annan maskin köptes för 60 000 kr. Två bankrörelser gav noll på både förvärv och avyttring. Rätt presentation i exemplet är −60 000 kr i förvärv och +60 000 kr i avyttring. K3 7.11–12 kräver bruttoredovisning när de särskilda undantagen inte gäller.

`lib/reports/kassaflodesanalys.ts:198–210` nettar alla konton och väljer sedan tecken. Summera förvärv respektive avyttring från betalningsunderlaget. Prova olika belopp i båda ordningsföljderna och säkerställ att varje bruttoflöde finns med.

### C3 · P1 · Kvittning av lån visas som kontant emission och återbetalning

En skuld på 50 000 kr omvandlades till aktiekapital utan betalning. Bankkontot var oförändrat. Rapporten visade −50 000 kr i lån och +50 000 kr i nyemission. Kommentaren efter K3 7.17 nämner uttryckligen konvertering av skuld till eget kapital som en transaktion utan kassaflöde.

`lib/reports/kassaflodesanalys.ts:212–232` använder förändring på skulder och eget kapital. Undanta kvittning från kassaflödet. Prova mot en faktisk emission följd av en bankamortering med samma slutbalanser. Fallen ska ge olika betalningsrader.

### C4 · P1 · Inbetald och utbetald ränta framgår inte separat

Banken tog emot 11 000 kr i ränta och betalade 9 000 kr i ränta. Nettot 2 000 kr ingick i rörelsen. PDF-utdraget saknade både ränterubriker och de två bruttobeloppen. Enligt K3 7.14–15 ska ränteflöden redovisas separat. Valet av kategori behöver tillämpas konsekvent.

`lib/reports/kassaflodesanalys.ts:160–195` och `lib/reports/kassaflodesanalys-pdf-template.tsx:225–328` saknar uppdelningen. Identifiera verkliga betalningar och testa också upplupen men obetald ränta, erhållen utdelning och blandade betalningar. Läs tillbaka separata belopp i både fristående PDF och K3-utkast.

### C5 · P1 · Uppskjuten skatt blir betald inkomstskatt

En icke likvid justering på 20 600 kr i debet på 8940 och kredit på 2240 visades som −20 600 kr i betald skatt och +20 600 kr i övriga justeringar. Inga pengar betalades. Provet avser en temporär skillnad och fungerar även om felet i B3 om obeskattade reserver rättas. Se K3 7.9 och 7.17.

`lib/reports/kassaflodesanalys.ts:169–186` tar med 8940 i betald skatt och 2240 i avsättningar. Separera aktuell skatt, uppskjuten skatt och verklig betalning. Prova upplupen, delvis betald och återbetald skatt. Kontrollera även att betalning över skattekontot bara räknas en gång.

## Reproduktion

Kopiera `tests/audit/djup-kassa.probe` till `lib/reports/__tests__/djup-kassa.test.ts` i en isolerad kopia av 1b1bee5. Kör med pdftotext installerat.

```sh
node_modules/.bin/vitest run --project unit djup-kassa.test.ts kassaflodesanalys.test.ts --maxWorkers=1
```

15 prov återgav väntat beteende, nio befintliga och sex nya. Ett rent kontantköp på 20 000 kr redovisades korrekt. De fem övriga nya proven bekräftar avvikelserna ovan. Byt förväntat utfall för dessa efter rättning. Enbart saldon kan inte skilja alla scenarier åt. Behåll därför kontrollen av summan och lägg till självständiga kontroller per betalning och rapportkategori.
