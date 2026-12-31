# Omgång 128 · Kundfordringar, koncernuppgifter, anläggningsnot och återbetalningar

31 december 2026. [PR 31](https://github.com/heke99/nordklart/pull/31). Ursprungliga 317 observationer i 50 arbeten. [Sju öppna slutprov](slutprov.md). De nya felen nedan följs inom befintliga arbeten. Ingen produktionsändring, betalning eller inlämning ingick.

## F17 · Kundfordringar i större bolag

Översikten hämtade alla öppna fakturor i ett enda svar. En gräns på 1 000 rader kunde därför kapa både summan och antalet. Påminnelsen för förfallna fakturor visade antalet förfallna men summan för samtliga obetalda. Med två obetalda på totalt 123 kr var bara en på 47 kr förfallen. Renderingsprovet misslyckades före rättningen och visar nu 47 kr i påminnelsen.

[Översikten](../../../lib/dashboard/receivables.ts) läser i ID-ordning, fortsätter efter senaste ID och jämför med antalet från första svaret. Varje sida filtreras på samma företag, dokumenttyp, kreditkoppling och öppna statusar. Varje sida summeras direkt. En ofullständig läsning eller saknad valutakurs ger felmeddelande. En samtidig ändring som bevarar antalet kan fortfarande påverka resultatet mellan sidorna.

[Provet](../../../lib/dashboard/__tests__/receivables.test.ts) använder Supabase-klienten med simulerade HTTP-svar. Tusen delbetalda med 10 kr kvar vardera och en förfallen med 10 euro kvar till bokförd kurs 11 gav 10 110 kr totalt och 110 kr förfallet. Även tom lista, kort sida, senare läsfel, ändrat radantal, upprepad rad, saknad kurs och öresavrundning provades. 18 tester godkändes i översikt och betalningsurval. Detta mäter inte svarstiden under last.

## Å3 · Koncernens medelantal anställda

[Regelprövningen](../../../lib/bokslut/arsredovisning/framework-assessment.ts) kunde godta tre anställda för koncernen i båda formulären trots fyra i moderbolaget under samma jämförelseår. Vid 1,6 miljoner i koncernens balansomslutning och 2,5 miljoner i omsättning kunde resultatet bli K2 och inget revisionskrav. Nu måste avvikelsen stämmas av för rätt år. Fyra i båda underlagen för båda åren ger i provet revisionskrav.

Detta är en rimlighetskontroll för jämförbara perioder. De befintliga gränserna enligt ÅRL 1 kap. 3 § och ABL 9 kap. 1 § är oförändrade. Självständigt belagda hinder kvarstår. Fyra nya prov misslyckades före ändringen. 346 tester av regelval, leverans, förhandskontroll och kassa gick därefter igenom. Faktiska koncernförhållanden och bolagets revisionsplikt behöver fortfarande granskas.

## Å4 · Anläggningsnot i K2

Ingående 10 000,40 kr och inköp 1 000,40 kr visades som 10 000 + 1 000 med slutsumman 11 001. [Noten](../../../lib/bokslut/arsredovisning/anlaggningstillgangar-note.ts) visar nu 10 000 + 1 000 samt en avrundningsdifferens på 1 kr, totalt 11 001. En verklig differens i källdata anges aldrig som avrundning. Balansräkningens presentation är oförändrad. Ingående värde kontrolleras mot föregående års utgående värde och utgående värde mot årets balansräkning före avrundning när exakta belopp finns. Äldre jämförelseunderlag med enbart hela kronor prövas på den precisionen.

[Kontrollen](../../../lib/bokslut/arsredovisning/__tests__/k2-integrity.test.ts) upptäcker nu även en differens på ett öre i respektive år.
Punkt 3.9 i BFNAR 2016:10 anger hela kronor eller tusental kronor för redovisning i SEK. Se [äldre vägledning](https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf) och [vägledning för 2026](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf), kapitel 3. En första lokal version skrev ut ören i noten. Efter källkontroll ändrades den till hela kronor. En separat rad för en faktisk avrundningsdifferens är Nordklarts presentationsval. [Utdataprovet](../../../lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts) granskar både PDF och iXBRL. Oberoende notgranskning och myndighetsvalidering återstår.

## KÖP-6 · Återbetalning som först bekräftas och sedan misslyckas

Ett äldre samlat belopp kunde göra att köpet på 3 000 kr bedömdes som helt återbetalat och att åtkomsten drogs in. Det inträffade när beskedet om misslyckad återbetalning kom före det äldre positiva beskedet och totalsumman. För en extrabetalning kunde en annan, korrekt delåterbetalning samtidigt få fel belopp.

[Migrering 585](../../../supabase/migrations/20261231003500_reconcile_failed_refund_order.sql) skiljer beloppet i Stripes tidigare totalsumma från det avstämda beloppet. Tidpunkterna för bekräftelse och misslyckande används för att identifiera återbetalningen som ingick i totalsumman. Befintliga historiska köp räknas inte om. De kräver separat avstämning.

[PostgreSQL-proven](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) omfattar sex leveransordningar via lokalt signerade webhookar, tre ordningar för en extrabetalning och alla 24 ordningar när en extra bekräftelse också ingår. Mot den ursprungliga funktionen misslyckades 22 av de 33 nya proven. 115 tester i fem filer gick igenom efter rättning. Två betalningar och återbetalning i Stripes egen testmiljö återstår.

## Samlad verifiering

490 tester av årsredovisning, formella rapporter och iXBRL i 28 filer, 18 tester av översikt och betalningsurval samt 115 PostgreSQL-tester i fem köpsviter passerade. Beloppen i anläggningsnoten har provats i PDF och iXBRL i hela kronor. ESLint för ändrade filer och projektkontroller passerade. Registret omfattar 585 migreringar.
