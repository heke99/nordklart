# Fastställelseintyg, lönefiler, VIES och Skatteverket

Den 30 december 2026 från `80f0f82` till `035ed1b`. Inga betalningar, inlämningar eller ändringar i drift genomfördes. Tre externa VIES-frågor använde enbart syntetiska nummer. Bank- och Skatteverksproven använde inga verkliga kunder eller externa tjänster.

## F140 — fastställelseintyg i K2 och K3

Vid direkt PDF-rendering kunde en framtida stämma intygas. En underskrift efter stämman kunde också godtas. [20 fall](../../../lib/bokslut/arsredovisning/__tests__/pdf-certificate.test.ts) misslyckades före rättning. Båda mallarna använder nu [gemensam kontroll](../../../lib/bokslut/arsredovisning/annual-deadlines.ts) av datum, undertecknare och stämmobeslut. Ofullständiga intyg får en varning i utkast. Slutversion stoppas vid fel. K3 är fortsatt begränsat till utkast i produkten.

PDF-texten kontrollerades med pdftotext. Inget av utkasten intygade fastställelse 2099. Den 20 maj 2026 kl. 21.59.59 UTC blev rätt svensk dag, medan 22.00 UTC motsvarade följande dag och stoppades i samma fall. Alla 206 årsredovisningsprov gick igenom efter rättningen. Elektronisk underskrift, behörig företrädare och arkiverad kopia kräver oberoende kontroll.

## F101 och F100 — betalningsdagen

Både LB och pain.001 gav 200 för långfredagen. Nu avvisas en passerad, ogiltig eller bankfri utbetalningsdag med 409 innan fil skapas. [Datumkontrollen](../../../lib/salary/payment/payment-day.ts) flyttar aldrig lönekörningens sparade dag. En ny körning föreslår den 25:e eller föregående bankdag. Ett [årsskiftesprov](../../../lib/salary/payment/__tests__/payment-day.test.ts) vid svensk midnatt gav 23 januari 2026.

75 prov i sex filer gick igenom. [Filpanelen](../../../tests/audit/salary-payment-cutoff.mjs) och löneinställningarna provades i Chromium vid 390 och 1 280 px. Bankens avtalsvillkor, bryttid och verklig betalningsdag måste fortfarande verifieras. Datumen i filer bevisar ingen genomförd utbetalning. Historisk avstämning av löneunderlag och AGI kvarstår.

## F05 — kontroll av kundens momsnummer

- EU-kommissionens [VIES-testtjänst](https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-test-service) svarade den 30 december kl. 01.12 UTC med HTTP 200 och `valid=true` för SE med testnummer 100 samt `valid=false` för testnummer 200. En separat läsning av [samma GET-gränssnitt som applikationen använder](https://ec.europa.eu/taxation_customs/vies/rest-api/ms/SE/vat/000000000000) för enbart nollor gav HTTP 200, `isValid=false`, `userError=INVALID` och streck som namn och adress. Testtjänstens POST-format skiljer sig från GET-formatet. Ingen verklig kund verifierades.
- [Klienten](../../../lib/vat/vies-client.ts) skiljer ett säkert negativt svar från fel, uteblivet besked och svar för fel nummer. Tidsgränsen täcker även läsning av svaret. Tomma namn och streck visas inte som företagsnamn.
- [Kundformuläret](../../../components/customers/CustomerForm.tsx) visade en grön bock för ett nytt nummer när svaret för föregående nummer kom sent. [Chromium](../../../tests/audit/vies-response.mjs) bekräftade felet före rättning. Vid 390 och 1 280 px försvann markeringen när numret ändrades och ett försenat svar gav varken bock eller bekräftelse. Tjänstefel skiljs från negativt besked.
- Vid uttrycklig kontroll med kund-id i [API:t](../../../app/api/vat/validate/route.ts) kunde en äldre verifiering ligga kvar efter negativt besked för samma nummer. Nu kontrolleras även den tidigare verifieringstidpunkten vid skrivning. Åtta nya enhetsprov misslyckades före ändring och 89 av 89 prov passerade efteråt.
- [PostgreSQL och PostgREST](../../../tests/audit/openapi-recovery.spec.ts) gav 69 godkända prov med lokala svar. Den nya kontrollen bevarade kundens tidigare verifiering vid avbrott och vid prov av annat nummer. Ett sent svar efter ny verifiering gav 409. Ett färskt negativt svar rensade verifieringen men behöll numret. En ny positiv kontroll återställde verifieringen. Faktisk positiv kontroll av relevant registrering, registeruppgifter och leverans av aviseringar kvarstår.

## F06 — återförsök

Efter 503 kunde ett svar med både connected och disabled aktivera Validera. [Momsprovet](../../../tests/audit/controls604.mjs) visade felet vid båda bredderna. Nu håller avstängningsflaggan tjänsten spärrad. Två omförsök gav två nya statusanrop och aktiv anslutning återställde fokus. Inget skickades in.

En tom rad i listan med bokförda skattekontohändelser fick sidan att krascha. [Lästjänsten](../../../lib/skatteverket/read-service.ts) avvisar nu ofullständigt saldo och felaktiga rader före visning. Fyra av 14 enhetsprov föll före rättning. Efteråt gick alla 14 samt fyra [webbläsarfall](../../../tests/audit/skattekonto-vyer.mjs) igenom. Verklig anslutning och oberoende kontroll av skattekontohändelser återstår.
