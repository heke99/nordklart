# Betalning, jämförelseår, byrå och filhantering

Den 31 december 2026 följdes Å1, Å4, BET-8, KÖP-6, F17 och F70 upp på granskningsgrenen. Ändringar i kod och lokala prov till och med `ee545363`. Inga produktionsändringar, betalningar eller inlämningar. Ingen ny migrering.

## Å1, BET-8 och KÖP-6

- En kassa med ett flervalutapris kunde välja en annan valuta än den som visats vid köp. Nu skickas planversionens valuta och `adaptive_pricing.enabled=false`. Ett svar med annan valuta eller aktiv omräkning ger ingen länk till användaren. Reservationen behålls för avstämning. Kontrollen gäller också återupptagning. Redan utfärdade länkar har inte ändrats.
- [Stripe Basil](https://docs.stripe.com/changelog/basil/2025-03-31/add-support-for-multiple-partial-payments-on-invoices) tog bort kopplingen från Charge till invoice. När fältet saknas kontrolleras debiteringens id och betalningsreferens. Endast en entydig betald InvoicePayment med samma PaymentIntent kan användas, följd av kontroll mot en lokal abonnemangsfaktura. Oklara fall ska kunna behandlas igen.
- Före rättning föll 24 valutaprov och sex prov av fakturauppslag. Efteråt passerade 465 tester i sex filer. Se `lib/billing/__tests__/stripe.test.ts`, `checkout-recovery.test.ts` och ruttesterna i `app/api/billing/checkout` och `app/api/stripe/webhook`.
- Stripes test-API accepterade ett skrivskyddat uppslag med en syntetisk PaymentIntent, status paid och gränsen två. Svaret var en tom lista utan nästa sida. Det bekräftar frågeformatet. Matchningen av en betald faktura har endast provats med simulerade svar. Se [Invoice Payments](https://docs.stripe.com/api/invoice-payment/list) och [Checkout](https://docs.stripe.com/api/checkout/sessions/create).
- Samma testanslutning visade sju aktiva priser och sju obetalda kassor utan appens köp-id. Inga PaymentIntents, återbetalningar, momsregistreringar eller webhookmottagare fanns. Verifiering från Nordklarts kassa till leverans, dubbla betalningar och återbetalning i omvänd ordning kvarstår.

## Å4 · Jämförelseår

En ändrad period kunde behålla sitt id och namn samtidigt som jämförelsesiffrorna avsåg äldre datum. Nya rapportunderlag sparar jämförelseårets start och slut. iXBRL jämför med sparade datum och stoppar slutlig export om de avviker. Jämförelseperioden ska avslutas dagen före det aktuella räkenskapsåret. PDF visar balansdagarna och intervall för brutna år. Personalnoten i iXBRL skiljer två perioder som slutar samma kalenderår.

Tio prov reproducerade avvikelser. 178 tester i sex sviter passerade efter rättning, inklusive PDF och iXBRL från båda köpvägarna. Se testerna av årsbeslut, översikt och PDF i `lib/bokslut/arsredovisning/__tests__`. Kravet på föregående års jämförelsetal följer av [3 kap. 5 § årsredovisningslagen](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/). Datumkontrollen är programmets sätt att kontrollera kopplingen. Äldre underlag utan båda datumen förblir läsbara. Deras ursprungliga datum kan inte beläggas med dessa fält. Bolagsspecifik bedömning, K3 och myndighetsvalidering kvarstår.

## F70 · Byråöversikt

Vid 2 001 aktiva länkar och endast 2 000 synliga kunder kunde översikten visa att allt var i fas. Den jämför nu antal inom varje frågegrupp innan den visar arbetskön. Avvikelse ger nytt försök och en länk till kundlistan. Sidan återanvänder layoutens medlemskapsläsning.

Tre fel reproducerades, inklusive att motsatta avvikelser i olika grupper tog ut varandra över 101 byråer. I normalfallet lästes 2 001 kunder med nio väntande länkar över sex korta sidor. 113 tester i åtta filer passerade med simulerade svar. Ett lika stort byte av kunder inom samma grupp kan undgå antalskontrollen. Kundlistan jämför även identiteter. Blandad byrålast i en separat miljö kvarstår.

## F17 · SIE genom den inloggade webbläsaren

Den tidigare knappen öppnade en ny flik utan vänteläge. När många verifikationer hämtas kunde användaren klicka igen eller mötas av ett obehandlat felsvar. `components/import/SieDownloadButton.tsx` tillåter ett anrop åt gången, visar pågående export, avbryter hämtningen när valet lämnas och visar ett felbesked på sidan.

I `tests/audit/extended/sie-download.mjs` loggade Chromium in i den lokala appen. Provet bytte det syntetiska testkontots aktiva bolag i den isolerade databasen och återställde det efteråt. Enbart en cookie räckte inte för att byta från det tidigare sparade bolaget med två korta räkenskapsår. Testet väljer uttryckligen 1 januari till 31 december 2025 i Testbolag A.

- Simulerat ändringsbesked med HTTP 409, HTML med HTTP 200 och en tom binärfil gav tre felbesked och noll hämtningar.
- Vid nästa försök gick ett riktigt anrop genom den lokala Next-servern, PostgREST och PostgreSQL. Knappen visade väntan och gick inte att trycka på. Filnamn och PC8-deklaration kontrollerades.
- I bygget `5a52de0c` tog hämtningen 60 969 ms. Filen var 14 589 071 byte. Alla 14 588 971 byte från och med första #RAR matchade [referensen med 100 000 verifikationer och 300 000 rader](slutprov-omgang-130.md). Filhuvudet före #RAR varierar med bland annat programnamn och bolag. Detta är ett prov med en webbläsare på en delad testdator. Det mäter ingen kapacitetsgräns.

## Övriga fynd · Bankimport

- På bekräftelsesteget sparades ett fel i tillståndet men det visades bara i uppladdningssteget. Chromium fick inget synligt fel vid ett simulerat strukturerat avslag i `14741703`. I `5a52de0c` visades feltexten där användaren kunde gå tillbaka. Vid oklar nätverksstatus uppmanas användaren att kontrollera transaktionerna före nytt försök.
- Den manuella CSV-mappningen kunde följa med nästa fil i samma guide. Servern använde redan bara mappning för generisk CSV. Klienten rensar nu valet vid ny fil och skickar det endast vid rätt format. `tests/audit/extended/bank-mapping.mjs` provade en manuell CSV och därefter ett känt format. Bara första anropet innehöll mappningen. Begäran om tolkning och verkställande fångades lokalt utan att importera data.
- En utebliven användare kunde lämna banklistan i laddningsläge. Ett fel från databasen kunde se ut precis som en tom lista. Provet med simulerat avbrott i `5a52de0c` hittade ingen varning. Rättningen skiljer ett tomt resultat från fel och ger möjlighet till ett nytt försök. Importvyn använder bolagets redan inlästa sandlådestatus.
- Vid prov av 600 rader överskred första testet fem sekunder även isolerat. Det kunde fortsätta använda nästa tests simulerade svar. Modul och filhash förbereds nu i beforeAll. Tidsgränsen för själva testet är oförändrad. Alla fyra prov i testfilen passerade separat och i den bredare körningen.

## Samlad verifiering

1 247 riktade tester i 46 filer passerade. Delsviterna ingår i totalsiffran. Typkontroll, ESLint på ändrade filer, projektkontroller och bygge av 365 sidor passerade. Chromium på ee545363 visade fel och återhämtning för banklistan, avgränsade kolumnval till rätt fil och hämtade SIE-filen på 66 809 ms med samma 14 588 971 jämförda byte. Bankimportens svar simulerades. SIE-exporten gick mot lokal PostgreSQL.
