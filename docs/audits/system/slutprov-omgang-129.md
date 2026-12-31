# Omgång 129 · K2-noter och sparad resultatdisposition

31 december 2026. Kod i `b81599be`, [PR 31](https://github.com/heke99/nordklart/pull/31). [Sju kvarstående slutprov](slutprov.md). De nya felen följs inom Å4. Ingen ändring av produktionsdata, betalning eller inlämning ingick.

## Regelunderlag

- [ÅRL 6 kap. 2 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) kräver ett förslag till disposition av aktiebolagets vinst eller förlust i förvaltningsberättelsen.
- [BFNAR 2016:10 punkt 3.9 och 5.8, vägledning för 2026](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf) anger att förslaget avser summan av posterna under fritt eget kapital. Förslaget i SEK anges i hela kronor. Jämför [äldre vägledning](https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf), punkt 3.9. Välj tillämplig version utifrån räkenskapsåret.
- Nordklart stämmer av de bokförda beloppen före avrundning. Fördelningen av avrundningsdifferenser och spärren vid gamla förslag är produktens egna kontroller. Ett korrekt formaterat förslag innebär inget godkännande av utdelningsutrymmet eller styrelsens försiktighetsbedömning.

## Å4 · Resultatdisposition i PDF och iXBRL

En sparad text visades före det aktuella genererade förslaget. Före rättning godtog kontrollen, PDF och iXBRL tre tidigare genererade texter med andra belopp. När den godkända raden saknades gick PDF-kontrollen dessutom igenom med gammal text. Vid en positiv utdelning på 0,49 kr kunde avrundningen ändra innebörden till ingen utdelning.

[Slutkontrollen](../../../lib/bokslut/arsredovisning/k2-integrity.ts) stoppar ett avvikande förslag i Nordklarts textmall. PDF och iXBRL jämför det aktuella förslaget med balansräkningen. Vid utdelning som skulle försvinna stoppar [beloppskontrollen](../../../lib/bokslut/arsredovisning/disposition.ts) färdigställandet. Särskilj styrelsens förslag från stämmans beslut. Äldre underlag utan känt belopp per aktie kan bara stämmas av på totalnivå. Manuellt formulerad text och styrelsens yttrande kräver separat granskning.

| [Dokumentprov](../../../lib/bokslut/arsredovisning/__tests__/profit-disposition-export.test.ts) | Resultat efter rättning |
|---|---|
| 4 000 kr eller ingen utdelning i sparad text mot 5 000 kr godkänt | Slutlig PDF och iXBRL stoppas. Utkast kan läsas. |
| Sparat årsresultat 19 845 kr mot aktuellt 19 844 kr | Samma stopp för båda formaten. |
| 15 kr per aktie i sparad text mot 10 kr i aktuellt förslag | Stopp före slutversion. Rätt text klarar kontrollen. |
| Fritt eget kapital 25 150,41 kr och utdelning 5 000,50 kr | PDF, iXBRL-text och digitala belopp visar 5 001 kr i utdelning och 20 149 kr i ny räkning, totalt 25 150 kr. Underlagets 20 149,91 kr bevaras. |

Den [nya jämförelsen](../../../components/bookkeeping/year-end/DispositionReview.tsx) visar aktuellt förslag bredvid utkastet. Användaren kan välja att ersätta texten och sedan spara. Belopp per aktie med ören utelämnas från den genererade K2-texten för att undvika att en annan utdelning per aktie anges. Exakt belopp hör till det separata utdelningsförslaget.

## Å4 · Noter

[Modell- och PDF-proven](../../../lib/bokslut/arsredovisning/__tests__/arsredovisning-k3.test.ts) omfattar aktiekapital och förfall efter fem år. När 2081 ensamt ligger till grund för aktiekapitalet följer noten balansräkningens visningsbelopp. I ett prov gav 50 000,49 kr efter fördelad avrundningsdifferens 50 001 i balansräkningen och tidigare 50 000 i noten. Nu visar båda 50 001. Med separat 2080 hålls det beloppet utanför noten om 2081. Stäm av kontoklassificering och registrerat kapital mot bolagets underlag. Förfall på 2 345,50 kr visas som 2 346 kr. Positivt belopp under 50 öre avrundas till noll utan påstående att skulder saknas.

## Kvarstående externa kontroller

- Å1 och KÖP-6. Skrivskyddad kontroll av Stripe i testläge visade sju aktiva huvudpriser och sju öppna obetalda kassor. Ingen av kassorna hade appens köpmetadata. Inga betalningar, återbetalningar, abonnemang, tilläggspriser, registrerade webhookmottagare eller momsregistreringar hittades. Appens testleverans är därmed obevisad. Kopplingen kan skapa kassor men saknar funktion för att slutföra dem. Prov kräver en isolerad app, bekräftad klassificering, testregistrering för moms när tillämpligt och en ansluten testmottagare. Se [Stripe Tax](https://docs.stripe.com/tax/testing) och [återbetalningsprov](https://docs.stripe.com/testing#refunds).
- F09, F17 och F70. Railway-projektet visar endast produktion. Ingen belastning riktades dit. En separat lastgenerator och en driftslik testinstallation med syntetiska uppgifter behövs.
- Å3 och Å4. K3 är utkast. Bolagets förhållanden, revisionsplikt, egna upplysningar, historiska uppgifter och myndighetsvalidering återstår.

## Samlad verifiering

514 tester i 29 filer passerade. Chromium vid 390 och 1 280 px provade K2-val och jämförelse av resultatdisposition i isolerade formulär. Förhandsvisning, låst formulär, tangentbordsval, belopp och utebliven automatisk sparning kontrollerades. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. Kör `python3 tests/audit/forms.py formsars3 formsdisposition` för formulärproven.
