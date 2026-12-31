# Regelprövning, jämförelseunderlag och behandlingshistorik

31 december 2026 · PR 31 · 868950e9

## Å1 – försäljningsstoppet kvarstår

En ny skrivskyddad sammanställning i Nordklarts Supabase gav följande resultat för aktiva versioner under aktiva planer.

| Katalog | Antal | Kopplade Stripe-priser |
|---|---:|---:|
| Publika månadsplaner | 6 | 0 |
| Engångsköp | 1 | 0 |
| Övriga månadsplaner | 8 | 0 |

I Trafexa Nordic AB:s testläge matchade alla 15 aktiva priser de tidigare [testbeloppen](underlag/stripe-test-133.tsv) för respektive prisnyckel, valuta, intervall och pris exklusive skatt. Avläsningarna GetWebhookEndpoints och GetTaxRegistrations gav båda tomma listor. Ingen separat Supabase-gren fanns i den anslutna Nordklart-miljön. Sju köp från appen genom en separat testkassa med direktavisering, momsbedömning och återgång återstår. Inga testreferenser lades in i den skarpa katalogen.

## Å3 – lokalt verifierad enligt arbete 5.01

En separat agent som inte hade skrivit rättningarna granskade [ursprungsfyndet](arskontroll.md), [godkännandekraven](plan-fynd.md) samt kod och prov. Ändringen från delvis till lokalt verifierad avser den prövade situationen för privata aktiebolag. Den följer samma uppdelning mellan lokalt omprov och extern granskning som övriga registerposter.

* [Regelprövningen](../../../lib/bokslut/arsredovisning/framework-assessment.ts) skiljer perioderna 2025 och 2026, förlängt första år, utländsk filial, storleksgränser, undantag och revisionskrav. [Gränsproven](../../../lib/bokslut/arsredovisning/__tests__/framework-assessment.test.ts) omfattar bland annat skillnaden mellan 30 och 31 december 2026 som sista dag för ett förlängt första år från 1 juli 2025.
* [Rapportbygget](../../../lib/bokslut/arsredovisning/build-data.ts) stoppar fel företagsform och saknat regelverk. [Slutkontrollen](../../../lib/bokslut/arsredovisning/k2-integrity.ts) kräver rätt period, tillåten regelversion och klar bedömning av revisionsplikt. [Versionshanteringen](../../../lib/bokslut/arsredovisning/version-service.ts) stoppar slutlig K3. K3 är endast ett utkast.
* [Engångsköpet](../../../app/api/billing/checkout/route.ts) gäller ett valt år, med möjlighet att bekräfta externt färdigställande. Vid ett generellt [abonnemang](../../../components/billing/BillingActions.tsx) är förprövningen frivillig och sparas inte. Den slutliga prövningen för respektive år kvarstår. [Leveransproven](../../../lib/bokslut/arsredovisning/__tests__/framework-delivery.test.ts) täcker båda köpvägarna.

Den tidigare bedömningen samlade lokala kontroller och verifiering av ett verkligt företags uppgifter i samma status. Dokumentera fortfarande vilket regelverk som faktiskt tillämpats, bolagets rätt att byta och revisorns underlag. [Slutprovet](slutprov.md) omfattar även myndigheternas krav på handlingar och leverans. Ingen oberoende juridisk eller redovisningsmässig attest har utfärdats.

## Å4 – när föregående års regelverk och jämförelsetal motsäger varandra

Ett nej på frågan om bolaget använde K2 föregående år kunde kombineras med jämförelsetal från en egen K2-slutversion. Då kunde rapporten felaktigt ange att K2 används för första gången. [Två prov](../../../lib/bokslut/arsredovisning/__tests__/pdf-amounts.test.ts) saknade stopp före ändringen. [Kontrollen](../../../lib/bokslut/arsredovisning/k2-transition.ts) ber nu användaren stämma av jämförelsetalen mot den fastställda årsredovisningen. Den sparade versionen kan avvika från vad bolaget faktiskt fastställde. Svaret skrivs därför inte över. Utkast är fortfarande tillgängliga.

### Moderföretag i PDF och iXBRL

[ÅRL 5 kap. 21 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) gäller det moderföretag som upprättar koncernredovisning för den minsta koncern där bolaget ingår som dotterföretag. Tidigare kunde enbart namn ge en ofullständig not, medan endast nummer och säte kunde falla bort.

* [Formuläret](../../../app/(dashboard)/bookkeeping/year-end/arsredovisning/page.tsx) frågar även ett moderföretag som kan ingå i en överordnad koncern. Ett nej rensar gamla moderuppgifter. När frågan är tillämplig och svaret saknas måste användaren komplettera före slutversion.
* [Kontrollen](../../../lib/bokslut/arsredovisning/parent-disclosure.ts) kräver synligt namn och säte samt ett svenskt organisationsnummer med giltig kontrollsiffra. Normaliserade nummer jämförs så att bolaget inte kan vara sitt eget moderföretag. Andra identifierare behöver hanteras externt.
* [Båda köpvägarna](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) gav rätt text i PDF. Motsvarande digital upplysning saknade först eget faktum i båda fallen. Den märks nu med NotUpplysningModerforetag för rapportperioden enligt den lokala taxonomin.
* [Regressionsprov](../../../lib/bokslut/arsredovisning/__tests__/parent-disclosure.test.ts) stoppade också osynliga uppgifter, tre skrivsätt för bolagets eget nummer och en inaktuell not. [API-provet](../../../lib/bokslut/arsredovisning/__tests__/liquidation-narrative.test.ts) samt [Chromium vid 390 och 1 280 pixlar](../../../tests/audit/annual-navigation.mjs) kontrollerade att annan text kan sparas utan att skicka tillbaka äldre svar om moderföretag och regelverk. Det finns ingen garanti för två samtidiga ändringar av samma fält.

Å4 anges som lokalt verifierad efter omprov och förnyad oberoende kodgranskning inom arbete 5.01. Avgränsningen är prövade K2-fall med svenska juridiska personer. Kontrollera fortfarande faktiska koncernförhållanden, beslutade jämförelsetal och eget kapital, bolagets övriga noter, PDF och iXBRL mot original samt accepterad taxonomi och extern validering. K3-jämförelser kan inte färdigställas i tjänsten.

## F17 – komplett behandlingshistorik efter avbrott

[Provet](../../../tests/audit/extended/history-download.mjs) hämtade behandlingshistorik som JSON via lokal Next, GoTrue, PostgREST och PostgreSQL. Appbygget var 06f4a9b6. Exportens kod var oförändrad i 21f14a3e. Klienten avbröt efter första delen av svaret och startade en ny hämtning efter två sekunder. Den jämförde kontrollsumman av alla JSON-poster i ordning med en separat SQL-läsning sorterad på tid och id, båda fallande. Ett första försök jämförde UTC med svensk tid. Samma tidpunkt fick då olika text. SQL-läsningen sattes till Europe/Stockholm före de sex redovisade körningarna.

[Alla sex svar](underlag/historik-142.tsv) innehöll exakt 111 570 poster och 141 436 018 byte per fil. Inga rader saknades eller avvek. De 300 621 posterna utan bolagstillhörighet ingick inte. Klienten använde samma syntetiska bolag i samtliga prov.

| Tre fullständiga hämtningar per alternativ | Befintlig databas | Med provindex |
|---|---:|---:|
| Median i ms | 20 859 | 20 271 |
| P95 i ms, här maxvärdet | 23 417 | 21 438 |
| Median SQL-tid i ms | 9 548 | 9 205 |
| SQL-anrop per hämtning | 224 | 224 |
| Delade block, träffar och läsningar | 321 945 | 359 191 |
| Högsta uppmätta RSS för webbservern i KiB | 346 120 | 374 788 |

Provindexet på audit_log med company_id, created_at fallande och id fallande krävde cirka 12 procent fler blockåtkomster. Tidsskillnaden är liten jämfört med spridningen. Indexet togs bort ur testkopian och ingår inte i någon migrering. RSS avlästes var 50:e ms i samma serverprocess. Värdena inkluderar tidigare allokeringar och kan missa korta toppar. Klientens minne ingår inte. Databasvärdena är differenser för PostgREST-frågor till audit_log i den isolerade kopian.

För att upprepa i den lokala volymmiljön, kör node med history-download.mjs och webbserverns process-id under samma inställningar som agency-bursts.mjs. Testet kräver testbolaget, minst 100 001 historikrader, lokal inloggning och läsåtkomst till processens minnesstatistik. Ingen kundhistorik sparades i resultatfilerna. Efteråt återställdes bolagsval och testtjänsterna stoppades.

F09, F17 och F70 kräver fortfarande lastprov med separat värd, blandade läsningar och skrivningar samt överenskomna svarstider. [Tidigare 250-kontoprov](slutprov-omgang-103.md) och [600 bolagsbyten](slutprov-omgang-100.md) visar varför en godkänd export inte räcker för dessa tre fynd.

## Samlad verifiering

1105 riktade prov i Europe/Stockholm och 238 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Sex fullständiga nedladdningar av behandlingshistorik. Inga skarpa betalningar, inlämningar eller produktionsändringar.
