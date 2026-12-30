# Bokslut och årsredovisning för engångsköp och abonnemang

**27 december 2026 · Nordklart 1b1bee5 · Avvakta med lansering av båda köpvägarna.** Nya självbetjäningsköp stoppas av prisinställningarna. Efter beviljad åtkomst delar köparna samma beräknings- och dokumentkod. I lokal provning ändrades skatten vid godkännande, ett avslag på utdelning blev ett godkännande i intyget och ett ärende utan registrering fick status registrerat. Inga köp, betalningar eller inlämningar har gjorts i produktion.

[Pris, köp och åtkomst](ars-kop.md) · [Skatt, lager och bokslut](ars-bok.md) · [Intyg och kvittens](ars-digital.md) · [Mätvärden från drift](underlag/ars-drift.json)

## Rättningsordning

| När | Konsekvens i provet | Krav för godkännande |
|---|---|---|
| Före försäljning | 0 av 7 prisversioner redo för kassan. Fel dokumentlista för enskild firma och risk för extra köp | Visa rätt år, företagsform och ingående funktioner före köp. Prova pris, moms, kvitto, avbrott, återköp och planbyte i betalningsleverantörens testläge |
| Före bokföring | 17 510 kr i skatt blev 15 450 kr vid godkännande. Lager värt 60 000 kr blev 97 000 kr. K3 fick en extra skuld på 20 600 kr | Samma beräkningsunderlag i förslag, godkännande, verifikation och deklaration. Om något ändras ska användaren godkänna på nytt |
| Före underskrift | K3-utkast förnekade en inmatad brand. En decemberanställning blev ”inga anställda” i båda mallarna | Läs tillbaka PDF och iXBRL. Kontrollera fakta, belopp, noter, datum och samtliga undertecknare mot låst version |
| Före inlämning | Avslag på 50 kr i utdelning återgavs som godkännande i iXBRL trots åtta korrekta belopp | Prova bifall, avslag och ändrat beslut. Avbryt vid skillnad mellan protokoll, intyg och fil |
| Efter inlämning | En avslutad inlämning utan registrering markerades registrerad i isolerat databasprov | Kräv positivt myndighetsbesked för status registrerad. Separera uppladdning, mottagning, komplettering och slutbesked |

Det här är ett tillägg till [de 219 tidigare fynden](README.md). KÖP, B, D och Å används för att kunna följa resultaten utan att räkna samma fel flera gånger. Proven visar risker och avvikelser i de prövade fallen. De utgör ingen revisionsberättelse eller fullständig juridisk bedömning för ett visst bolag.

## Å1 · Katalog och kassa

I databasen var aktuellt pris **2 495 kr exklusive moms** för ett engångsköp. Abonnemangens månadspriser exklusive moms var 799, 999 och 1 399 kr för företag respektive 799, 1 999 och 3 999 kr för byrå, i ordningen Start, Plus, Pro. Samtliga sju hade bokslutsprojekt och iXBRL markerade. De sex abonnemangen hade även rapporter och löpande bokföring. Rätten för en viss kund måste fortfarande prövas för rätt bolag och period.

Ingen av de sju aktiva katalogversionerna hade publicerad Stripe-prisreferens i databasen. Det kan vara avsiktligt före lansering. I `settings/billing/page.tsx` 184–210 och `BillingActions.tsx` 129–130 ger detta inaktiv knapp. Med simulerad konfigurerad betaltjänst gav `app/api/billing/checkout/route.ts` 64 HTTP 409 för både engångs- och månadspris. Ett tidigare konfigurationsstopp kan ge 503. Jag har inte kontrollerat vilka priser som finns hos Stripe. KÖP-1 och övriga prov med aktiverad kassa beskriver vad som kan inträffa när priset finns. Behandla rättighets- och dubbelköpsfrågorna före aktivering.

## Å2 · Verkliga engångsfel och årsskifte

Elva skrivskyddade sammanställningar mot Supabase finns i `tests/audit/ars-drift.sql`. Ett bokslutsprojekt, tre körningar, en stängd och låst period. Två försök misslyckades en gång vardera. Ingen av felraderna hade länk till stängnings- eller öppningsverifikation. Samma period stängdes därefter.

- **YE_NOT_READY** indikerar en blockerande kontroll. Det kan vara korrekt beteende. Vilken kontroll som stoppade försöket är inte fastställt.
- **YE_UNKNOWN** innehöll ett fel om att funktionen digest inte hittades. Felet inträffade före migration 20260731163000 som ändrade sökväg för två valutafunktioner. Den lyckade stängningen inträffade också före migrationen. Inga stängningar efteråt finns här som belägg för att felet är avhjälpt. Återskapa med valutaomvärdering och efterföljande återföring i isolerad kopia. Kontrollera att ett nytt försök ger exakt ett bokslut.
- Bokslutsverifikationen och nästa års öppning var bokförda. Nästa period började dagen efter den förra. **17 av 17 balanskonton** stämde mellan UB och IB med bokförda och vända poster inkluderade. Inga andra konton hade icke-nollbelopp i IB. Det bekräftar överföringen i den här kedjan. Det avgör inte om skatt, lagervärde eller underlag var rätt.

Inga rader fanns i de kontrollerade köp-, abonnemangs-, årsredovisningsversions- eller inlämningstabellerna. Noll i dessa tabeller utesluter inte andra tilldelningar. Inga belägg för att ett felaktigt intyg faktiskt skickats. Den låsta företagsbilden hade namn, organisationsnummer och säte. Öppna perioder utan sådan bild kan påverkas av att `company_settings.address` saknas i drift. Läsningen i `build-data.ts` 79–82 ignorerar felet medan 124–153 använder reservvärden.

## Å3 · Vilket regelverk ska användas?

Betalningsformen styr tillgången till tjänsten. Företagsform, storlek, verksamhet och räkenskapsår styr redovisningen. Nedan avses främst mindre privata svenska aktiebolag och enskilda näringsidkare.

- **Aktiebolag** ska upprätta årsredovisning även om omsättningen är låg. Ett stängt år eller en INK2 ersätter inte årsredovisningen. Fastställ först om bolaget är större enligt ÅRL 1 kap. 3 §. För storleksprövningen gäller mer än ett av kriterierna över 50 anställda i medeltal, över 40 miljoner kr i balansomslutning och över 80 miljoner kr i nettoomsättning, där respektive villkor uppfylls vart och ett av de två senaste åren. Reglerad marknad och koncernförhållanden kräver separat prövning.
- **K2 eller K3** ska avgöras före köp. För år som inleds efter 31 december 2025 gäller ändrade regler. Även nystart efter 30 juni 2025 med förlängt första år som slutar 31 december 2026 eller senare omfattas. För ett normalt kalenderår 2025 gäller den tidigare versionen. I nya K2 punkt 1.1A–C måste exempelvis utländsk filial, vissa kryptoinnehav, sammansatta instrument, fastighetsintäkter och väsentlig uppskjuten skatt bedömas med respektive undantag. En ensam procentsats räcker inte för bedömningen.
- **Kodrisk.** `lib/bokslut/arsredovisning/build-data.ts` 84–90 och 138–144 väljer K2 när företagets ramverk saknas eller inte kan läsas. Jag fann ingen fullständig årsberoende behörighetsprövning i den kedjan. Lås regelverk och regelversion för varje år. Prova exempelvis ett mindre AB med utländsk filial för 2025 och 2026, en nystartad verksamhet med förlängt år och en ändring av bolagsinställningen efter stängning. Kräv begripligt stopp om underlag saknas.
- **K3** kan ge utkast men det gemensamma färdigställandet stoppas i `version-service.ts` 139–153. Tjänsten kan därför inte här lova färdig K3-leverans. Kassaflödesanalys krävs enligt ÅRL 2 kap. 1 § för större företag och bostadsrättsföreningar. Även ett mindre AB kan välja K3 utan att det i sig utlöser kravet. Kodens generella krav i `build-data.ts` 262–293 är strängare.
- **Enskild firma** upprättar normalt årsbokslut. Vid högst tre miljoner kr i normal årlig nettoomsättning och utan skyldighet till årsredovisning får förenklat årsbokslut väljas. K1 punkt 5.1 och bilaga 2 anger uppställningen. Kontrollera undertecknande och datum, resultat- och balansräkning, underlag och separat NE. För vanligt årsbokslut kräver BFL 6 kap. 5 § även värderingsprinciper, beräkning av anläggningsposter, skulder efter ett år, säkerheter, eventualförpliktelser och ändrade principer med skäl. Färdigställ normalt senast inom sex månader. Se B6–B8.

## Å4 · Vad årsredovisningen ska innehålla

| Kontroll | Rättslig utgångspunkt och prov |
|---|---|
| Identitet och period | Namn, organisationsnummer, säte och i förekommande fall likvidation. Kontrollera period, språk och valuta. Säkerställ att postort inte ersätter registrerat säte. ÅRL 2 kap. 5–6 §§ |
| Förvaltningsberättelse | Verksamhetens utveckling, ställning, resultat, väsentliga omständigheter och händelser under året. Styrelsens förslag till vinst- eller förlustdisposition samt specifikation av eget kapital i berättelsen eller egen räkning. ÅRL 6 kap. 1–2 §§ |
| Flerårsöversikt | K2 punkt 5.5 avser aktuellt år och tre föregående år i tillämplig omfattning. Stäm av nettoomsättning, resultat efter finansiella poster och soliditet. Vid mer än 30 procents omsättningsvariation krävs kommentar, med undantag för förkortad resultaträkning. Förkontrollen begärde ingen sådan kommentar vid 100 till 150 i provet. Kontrollera också 30 procent exakt |
| Resultat och balans | Föreskriven uppställning, tillämpliga jämförelsetal, korrekt tecken, avrundning, stängningsposter och noter vid berörda poster. ÅRL 3 kap. och 5 kap. 3 §. K3-vägen i `build-data.ts` 388–395 laddar inte beloppen i raderna från föregående modell. PDF kan visa streck under jämförelseåret. Granska även F77–80 |
| Noter | Ange tillämpade principer och relevanta värderingsmetoder, anläggningstillgångar, skulder efter fem år, säkerheter, eventualförpliktelser, medelantal anställda, väsentliga händelser efter året och övriga tillämpliga upplysningar. ÅRL 5 kap. 3–4, 8, 13–15, 20 och 22 §§. Knyt hänvisningar till respektive post. I PDF-mallarna finns en separat notlista men ingen generell koppling av numret till respektive beloppsrad |
| Underskrift och datering | Ange datum då slutligt innehåll bestämdes och respektive underskriftsdag. Samtliga styrelseledamöter och eventuell VD ska skriva under. Kontrollera avvikande mening och bilaga när det krävs. Elektroniskt original kräver avancerad elektronisk underskrift. En manuell statusmarkering bevisar inte underskrift. ÅRL 2 kap. 7 § |
| Stämma och intyg | Kontrollera verkligt fastställelsedatum, fastställd resultat- och balansräkning samt faktiskt beslut om vinst eller förlust. Styrelseledamot eller VD intygar. Stäm av revisionsberättelse när sådan krävs. Håll original, inlämningskopia, fastställelseintyg och kvittens åtskilda. ÅRL 8 kap. 2–3 §§ |

## Å5 · Händelser, personal och förvalda svar

För kalenderåren 2025 och 2026 matades en väsentlig brand efter balansdagen med en bedömd skada på 125 000 kr in i rapportbyggaren. Antag att händelsen inte redan redovisats i resultat eller balans. En person arbetade heltid från 1 december. Rapportkällorna simulerades. Riktiga PDF-mallar och textextraktion användes. Tre körningar per år gav samma utfall.

| Fråga | K2-utkast | K3-utkast |
|---|---|---|
| Finns branden med? | Ja, i förvaltningsberättelsen. Upplysningen saknas bland noterna | Nej. Not 7 påstår att inga sådana väsentliga händelser inträffat |
| Beskrivs anställningen korrekt? | Nej, not 2 uppger att ingen varit anställd | Nej, samma besked i not 3 |
| Är okända säkerheter tydligt okända? | Tomt värde blev ”Inga.” | Samma utfall |

**Rätta samma uppgift i samtliga handlingar.** ÅRL 5 kap. 22 § och K2 punkt 18.20 kräver här en not om art och ekonomisk effekt. Enligt nya K2 18.20A ska det framgå om effekten inte kan uppskattas. K2 lägger texten i berättelsen på PDF-rad 284. K3 har ett fast nekande i `build-data.ts` 1244–1249. I K3 anger dessutom `k3-noter-builder.ts` 90 en standardorsak till uppskjuten skatt som strider mot bruttoredovisningen i K3 29.37 när den avser obeskattade reserver i juridisk person. Se B3.

`lib/salary/medelantal.ts` avrundar årsgenomsnittet. Ett avrundat nolltal styr sedan ett påstående om att det saknats anställningar i `build-data.ts` 918–939 och 1179–1201. Redovisa beräknat medelantal enligt tillämplig metod och skilj antal personer från avrundade heltidstjänster. Stoppa felaktiga nollbesked vid läsfel. Kräv aktivt svar om långfristiga skulder, säkerheter och eventualförpliktelser. Listan över obekräftade standardtexter var tom i provet trots obesvarade notfrågor. Det innebär inte att hela dokumentet gick att färdigställa.

## Å6 · Datum och ordningsföljd

Vid kalenderår som slutar 31 december 2025 ska årsstämman hållas senast 30 juni 2026 enligt ABL 7 kap. 10 §. Med revisor ska handlingarna lämnas till revisorn senast sex veckor före ordinarie stämma. Vid stämma 20 maj ska bestyrkta handlingar normalt vara inne inom en månad från fastställelsen, med tillämpliga regler om helgdagar. Sju månader från räkenskapsårets utgång är den normala gränsen för förseningsavgift enligt ÅRL 8 kap. 6 §. En tidig stämma kan alltså ge en tidigare inlämningsfrist.

Med stämma **1 juli** året efter 31 december uteblev varningen för överskriden sexmånadersgräns i båda årsproven. `build-data.ts` 445–454 använder setUTCMonth som flyttar 31 juni till 1 juli och anger fel lag i varningstexten. Använd sista giltiga kalenderdag och hantera helgregler per frist. Bevara faktiska sena datum, visa förseningen och förhindra orimlig ordning. D1–D4 beskriver intyg och underskrifter. F140 om framtida underskrift kräver fortfarande omprov efter rättning.

## Å7 · Tidigare enstaka observationer

**F26 är avgränsat till katalogen i det nya provet.** För konto 1930 visade BAS-katalogen i projektet 7212. INK2-motorn valde 7281 och den genererade SRU-filen innehöll `#UPPGIFT 7281 123456` med provbeloppet. Det överensstämmer med [BAS kopplingstabell för INK2](https://www.bas.se/wp-content/uploads/2024/11/INK2_P1_intervall-241119.pdf), ruta 2.26 för 19xx. Rätta visningen och versionsmärk källan. Detta är inte ett godkännande av övriga SRU-rutor eller senare blankettutgåvor.

Tidigare PDF-test föll på extraktionsverktygets sidbrytning. Med -nopgbrk kunde dokumentens verkliga text granskas separat. [Tidigare lokala bokslutsprov](bokslut.md), [datumprovet](leverans.md) och [första produktionskontrollen](produktion.md) är fortsatt relevanta. Övriga enstaka observationer utanför årsflödena har inte körts om här.

## Källor och omprov

- [Årsredovisningslagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/), [bokföringslagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/bokforingslag-19991078_sfs-1999-1078/), [aktiebolagslagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) och [inkomstskattelagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/inkomstskattelag-19991229_sfs-1999-1229/), särskilt IL 30 kap. 5–6 a §§, 33 kap. 5 § och 34 kap. 4–5 §§.
- [BFN:s tabell över tillämpliga utgåvor](https://www.bfn.se/redovisningsregler/vagledningar/k-regelverk/), [K2 för 2025](https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf), [K2 för 2026](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf), [K3 för 2026](https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2026.pdf), [K1 för enskilda](https://www.bfn.se/wp-content/uploads/vl06-1-k1enskilda-kons2026.pdf) och [årsbokslut](https://www.bfn.se/wp-content/uploads/vl17-3-ab-kons2024.pdf). BFNAR 2017:3 har en separat uppdatering som normalt börjar tillämpas för år som inleds efter 31 december 2026, med möjlighet till tidigare tillämpning enligt BFN.
- I en isolerad kopia av 1b1bee5 med installerade beroenden och pdftotext, kör `python3 tests/audit/ars-pdf.py` samt `AUDIT_YEAR=2026 python3 tests/audit/ars-pdf.py`. Ange valfritt AUDIT_OUT som befintlig tom katalog för utkast. Resultaten avser syntetiska exempel. Övriga prov beskrivs i respektive delrapport. Gröna observationsprov bekräftar att en avvikelse går att återskapa.
- Före godkännande, kör varje kedja med engångsköp respektive abonnemang i testmiljö. Prova även avbruten betalning, nekad registrering, ändrat stämmobeslut och omöppnat år. Kräv samma belopp och upplysningar hela vägen samt kvittens för exakt inlämnad version. Låt redovisningsansvarig granska verkligt underlag och relevanta undantag. Myndighetsvalidering, signeringstjänst, verkliga betalningar och extern leverans är inte verifierade.
