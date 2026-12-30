# Årsvis regelprövning, kvittens och NE

30 december 2026, kodversioner `a48b9cc` och `6eda49a`. Lokala prov med syntetiska företag. Inga ändringar i drift, myndighetsinlämningar eller betalningar. 297 av 317 fynd är lokalt verifierade. Å3, D2 och B7 kvarstår bland de 20 öppna fynden.

## Å3 · Engångsköp och abonnemang

Vid ändrat start- eller slutdatum får bolaget göra en ny regelprövning. En äldre prövning med svaret första året kan inte sparas som sådan om ett tidigare år är kopplat. Gränssnittet förklarar vad som behöver ändras. Servern stoppar svar utan valt regelverk och avbryter när den inte kan kontrollera handlingens lås.

I `lib/bokslut/arsredovisning/__tests__/framework-delivery.test.ts` simuleras båda åtkomstbeskeden. För ett privat AB med utländsk filial prövades kalenderåret 2025, ett första förlängt år från 1 juli 2025 till 31 december 2026 och kalenderåret 2026. Det första fallet följde äldre regler. De två andra följde nya regler och gav hinder för K2 även när klienten begärde äldre regelversion. Utkast får sparas med hinder. Se [regelunderlaget](plan-arsredovisning.md). Verifiera verkligt företagsunderlag, revisionsplikt och informationsflödet före köp separat. K3 behöver färdigställas externt.

## D2 · Kontrollsvar och uppladdning

Kontrollsvaret måste gälla rätt organisation. Saknat utfall och okända typer stoppas. Ett uttryckligt null-värde behandlas enligt det lokala kontraktet som inga anmärkningar. En bekräftad varning får passera, ett fel stoppar. Uppladdningskvittot jämförs mot företag, avsändare, undertecknare, handlingstyp, ID, antal byte och kontrollsumma för samma fil. Om svaret avviker behålls reservationen för avstämning före nytt försök. Prov i `extensions/general/bolagsverket/__tests__/submission-service.test.ts`.

Ett överensstämmande uppladdningskvitto styrker inte registrering. Kontrollera format och slutstatus mot oberoende v2-svar från Bolagsverket, inklusive avslut utan registrering. Ingen faktisk underskrift har prövats.

## B7 · Upphovsmannakonto och fondhistorik

[Inkomstskattelagen 32 kap. 1–6 §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/inkomstskattelag-19991229_sfs-1999-1229/) ligger till grund för upphovsmannakontot. Se [bokslutsunderlaget](plan-bokslut.md) för NE och avgränsningar. Belopp i hela kronor.

- Med 35 000 insatt, 30 000 i avdragsgrundande intäkt och 60 000 i justerat överskott är högsta belopp 30 000. Två tredjedelar ger 40 000 men 30 000 måste återstå. En krona lägre överskott ger efter avrundning högst 29 000. En intäkt på 29 999 räcker inte för ett avdrag på 30 000.
- Vid 30 000 i intäkt räcker ett jämförelseår på 20 000 för en ökning med 50 procent. Två tidigare år på 20 001 vardera räcker inte. Okänt år behandlas separat från noll. Otillräckligt underlag ger en varning i arbetskopian. Kontrollera att intäkterna är jämförbara och att övriga avdragsvillkor är uppfyllda.
- Vid fondåterföring 2026 med 10 001 kvar från 2020 och 3 från 2022 gav återföring på 10 002 först 10 001 från 2020 och sedan 1 från 2022. Även R46 och R48 provades i `lib/bokslut/__tests__/ef-declaration-preview.test.ts`.

Oberoende avstämning av individuella underlag, avdragsrätt och överföring till INK1 och SRU återstår. Arbetskopian är spärrad för inlämning.

## Provresultat

Riktad körning under arbetet gav 1 026 godkända prov. Chromium godkände NE vid 390 och 1 280 px. På a48b9cc byggdes 363 av 363 sidor. Den simulerade miljön kunde inte hämta publika priser. Hela enhetssviten gav 8 119 av 8 120. MCP-beskrivningarna uppskattades till 36 053 token mot gränsen 36 000. Efter förkortning i 6eda49a passerade 335 av 335 prov i 34 filer för MCP och NE, inklusive storlekskontrollen. Gränsen ändrades inte. Hela sviten och bygget upprepades inte efter textändringen. Typkontroll och projektets skyddskontroller godkända. ESLint gav 17 varningar om oanvända namn och inga fel. Ingen ny databasändring.
