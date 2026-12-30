# F145 · Leverans av inbjudan till bolag och byrå

**Lokalt verifierat den 29 december 2026.** De två inbjudningsvägarna kräver nu ett meddelande-id från e-posttjänsten för att rapportera bekräftad förmedling. För bolagsinbjudan bevaras även ett samtidigt godkännande eller en förnyelse när administratören återkallar en tidigare läst inbjudan.

## Kör om

Kör från projektroten med projektets Node-version och installerade beroenden. Testet startar och stänger en egen HTTP-server på en ledig port på `127.0.0.1`. Det behöver inga externa konton, tjänster eller nycklar.

```sh
node tests/audit/invitation-delivery.mjs
npm test -- extensions/general/email/__tests__/resend-header-injection.test.ts lib/email/__tests__/service-audit.test.ts lib/invitations/__tests__/deliver.test.ts --maxWorkers=1
```

Båda flödena passerade HTTP-provet. De tre enhetstestfilerna gav 17 av 17 godkända prov.

## Provkedja

1. Anropa ordinarie POST i `app/api/company/members/invite/route.ts` och `app/api/agency/staff/invite/route.ts` med syntetiska mottagare på `example.test`. Testet använder rollerna läsare och redovisningskonsult.
2. Låt respektive väg skapa länken, rendera text och HTML och använda `lib/invitations/deliver.ts`, leveransjournalen i `lib/email/service.ts`, `extensions/general/email/lib/resend-service.ts` och installerad Resend-klient. Testet tillåter endast POST till den lokala e-poststubben och blockerar omdirigeringar.
3. Läs det mottagna meddelandet i stubbens minne. Kontrollera avsändare, mottagare, ämnesrad, organisationsnamn, byråroll och att samma länk finns i båda formaten. Kontrollera att meddelande-id och rätt mall finns i journalen.
4. Använd länken från meddelandet för att anropa GET i `app/api/team/accept/route.ts`, som inbjudningssidan använder. Kontrollera mottagare, organisation, inbjudningstyp och giltighet före och efter återkallelsen.

## Utfall per flöde

| Situation | Bolag | Byrå |
| --- | --- | --- |
| E-poststubben nekar med HTTP 422 | 502, journal `failed`, inga väntande | 502, journal `failed`, inga väntande |
| Omedelbart nytt försök med kvittens | 200, `submitted`, en väntande | 201, `submitted`, en väntande |
| Kontroll av länk i mottaget brev | 200, rätt bolag och adress | 200, rätt byrå och adress |
| Ytterligare försök medan samma inbjudan väntar | 409 utan nytt meddelande | 409 utan nytt meddelande |
| Återkallelse via DELETE | 200, länken ger 410 | 200, länken ger 410 |
| Brevet tas emot men kvittensen saknar id | 502, journal `failed`, länken ger 410 | 502, journal `failed`, länken ger 410 |
| Ny inbjudan efter utebliven kvittens | Ny länk 200, äldre länkar 404 | Ny länk 200, äldre länkar 410 |
| Accept inträffar under återkallelse | 409, accepterad status kvar | 404, accepterad status kvar |
| Samma bolagsrad förnyas under återkallelse | 409, ny inbjudan väntar | Byrån skapar en ny rad |

Varje flöde gav fyra anrop till e-poststubben, tre mottagna meddelanden och journalföljden `failed → sent → failed → sent`. Ett av de tre mottagna breven saknade kvittens. Den länken spärrades utan automatiskt omskick.

## Fel som omprovet hittade

- HTTP 200 med tomt JSON-objekt gav tidigare 200 för bolag och 201 för byrå. Båda behöll en väntande inbjudan och loggade `sent`. E-posttjänsten kräver nu en sträng med ett meddelande-id. Även tom sträng, enbart blanksteg, tal och uteblivet svarsinnehåll provades.
- I `app/api/company/members/invite/[id]/route.ts` kunde återkallelse skriva över ett samtidigt godkännande med `revoked`. Uppdateringen kräver nu både väntande status och samma inbjudningskod som lästes vid begärans början. En konflikt returnerar 409.

## Avgränsning

Autentisering, behörigheter, abonnemangskontroller, anropsgränser och databastabeller ersattes av lokala testdata. Samtidiga ändringar simulerades mellan läsning och skrivning. Provet täcker länkens uppslag, utan webbläsarinloggning eller skapande av medlemskap. Kvittens visar att e-posttjänsten har tagit emot meddelandet för förmedling. Leverans till extern inkorg, skräppostfilter och senare studsar återstår att kontrollera separat.
