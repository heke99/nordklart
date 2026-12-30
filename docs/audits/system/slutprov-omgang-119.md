# Omgång 119 · Årsval och årsredovisning

30 december 2026. Å3 och Å4 förblir delvis verifierade. Lokala prov med syntetiska bolag. [Regelunderlag och slutkriterier](plan-arsredovisning.md) och [provresultat](underlag/arsprov-119.txt).

## Å3 · Samma räkenskapsår i båda köpsätten

När en kund valde ett saknat år och angav exakt samma datum som ett befintligt år kunde engångsköpet erbjuda K2 trots sparat K3. Abonnemangets kontroll visade K3. [Formulären](../../../components/billing/BillingActions.tsx) söker nu efter en exakt träff på båda datumen. Vid träff visas årets regelverk och köpstatus. Engångsköpet använder befintligt års-ID och visar att året redan finns. Ett betalt eller reserverat år ska inte utlösa ett nytt köp.

[Webbläsarprovet](../../../tests/audit/subscription-framework.mjs) använder de riktiga formulären och fångar anropen lokalt. Webbläsarens datum är 1 januari 2027 för att kunna prova ett avslutat förlängt år från 1 juli 2025 till 31 december 2026. För ett första räkenskapsår i detta exempel förväntas den nya K2-versionen, för det andra året den tidigare versionen. Båda riktningarna mellan bolagets standard och årets val ingår. Provet omfattar registrerad revisor och tidigare köp, utan Stripe-betalning. Detta prövar formulärens besked och begäran. Företagets faktiska rätt att välja K2 och dess revisionsplikt behöver fortfarande styrkas för året.

## Å4 · Soliditet i flerårsöversikten

Med 200 200 kr i tillgångar, −40 078 kr i eget kapital och 50 350 kr i obeskattade reserver blir det justerade egna kapitalet −100,10 kr vid 20,6 procent skatt. Soliditeten är exakt −0,05 procent. Flyttalsberäkningen kunde ge noll och underkänna ett korrekt jämförelsevärde. [Beräkningen](../../../lib/bokslut/arsredovisning/k2-equity-ratio.ts) använder nu heltalsöre och behåller den exakta andelen 794/1 000 till sista divisionen. Vid en decimal ska resultatet vara −0,1 procent.

Fyra prov föll före rättning. [Gränsproven](../../../lib/bokslut/arsredovisning/__tests__/four-year-overview.test.ts) omfattar båda tecknen och ett öre på respektive sida. [Dokumentprovet](../../../lib/bokslut/arsredovisning/__tests__/overview-export.test.ts) kontrollerar −0,1 i PDF för 2023/24 och värdet 0,1 med negativt tecken i iXBRL för föregående balansdag. Äldre sparade nyckeltal är oförändrade. Vid avvikelse behövs jämförelse med originalet.

## Å4 · Uppgifter och belopp i dokumenten

- [Det gemensamma provet](../../../lib/bokslut/arsredovisning/__tests__/paired-pdf.test.ts) följer två års underlag för engångsköp och abonnemang med simulerade databas- och behörighetssvar. Det jämför 122 rader och 244 beloppsfakta per köpsätt samt fritext i genererad PDF och iXBRL. När underlaget uttryckligen anger att kontrollbalansräkning har upprättats saknades uppgiften i iXBRL. Nu används samma text i båda formaten. Uppgiften härleds inte från negativ soliditet.
- [Dokumentkontrollerna](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) prövar tidigare företagsnamn och säte som egna uppgifter. En ensam förnamnsuppgift blev tidigare även efternamn. Sätet kunde fylla en tom verksamhetsbeskrivning. Ofullständiga uppgifter ger nu utslag vid kontrollerna 1201 och 1051. Radbrytningar bevarar avståndet mellan siffror i XML-texten så att 3 och 12 på olika rader inte blir 312.
- Ett oförklarat byte av aktiekapital från 25 000 till 30 000 eller 20 000 kr fick tidigare etiketten nyemission. I det digitala utkastet visas nu en oklassificerad förändring med rätt tecken och kontrollen K2_SHARE_CAPITAL_MOVEMENT kräver utredning. Underlag för beslut och bokföring behövs innan slutversion.
- [K3-utkastet](../../../lib/bokslut/arsredovisning/__tests__/arsredovisning-k3-pdf.test.ts) saknade tidigare företagsnamn. Extraherad PDF-text kontrolleras även med svenska tecken och negativa belopp i omsättningskommentar och händelser.

Underlaget ersätter inte avstämning mot verkliga bolagshandlingar, beslut och noter eller validering hos Bolagsverket mot rätt taxonomi. K3 är fortsatt ett utkast.

## Rättslig avstämning

- [Årsredovisningslagen 2 kap. 5 § och 6 kap. 2 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) kräver bland annat namn, organisationsnummer och säte för aktiebolag samt specifikation av förändringar i eget kapital. För ett företag i likvidation ska detta anges. Någon särskild kontroll av den uppgiften hittades inte i årsflödet. Följ upp hur statusen ska styrkas och återges innan ett sådant fall godkänns. Tidigare namn testades för att bevara inmatade uppgifter.
- [Aktiebolagslagen 25 kap. 13–14 §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) reglerar när kontrollbalansräkning ska upprättas och hur eget kapital då beräknas. Ett nyckeltal i flerårsöversikten avgör inte om styrelsen har fullgjort sina skyldigheter.

## Samlad verifiering

Bygget av d845b03a skapade 365 av 365 sidor och rutter. 8 813 av 8 813 enhetsprov i 678 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 16 av 16 lokala Chromium-fall för årsval och köp passerade. Kontrollerna av PDF och iXBRL omfattar syntetiska underlag. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.
