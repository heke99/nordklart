# Skärmläsarprov i Chromium

Proven använder Orca 48.1 via AT-SPI på ett isolerat Linux-skrivbord. Playwright styr Chromium i fönsterläge med svenskt språk och tillgänglighetsstöd. Komponenterna kommer från projektet och körs med syntetiska data. Inga kunduppgifter får finnas i skrivbordssessionen eftersom skärmläsarens felsökningslogg kan innehålla fältvärden.

Vid varje steg registrerar provet slutet på loggen innan det flyttar fokus eller trycker en tangent. Testet godkänner ett steg först när Orca har producerat den förväntade texten som `SPEECH OUTPUT` efter åtgärden. Ett DOM-namn eller en händelse utan talutdata räcker inte. Orden för roller kan vara på engelska. Kontrollen avser texten som skickas till talsyntes. Ljudkvalitet, mänsklig lyssning och andra kombinationer av webbläsare och hjälpmedel behöver bedömas separat.

## Kör om

Starta ett eget grafiskt skrivbord med sessionsbuss, AT-SPI och fönsterhanterare. Ange sökvägen till en privat loggfil i `ORCA_LOG` och kör `orca --debug-file="$ORCA_LOG"` i samma session. Använd radbuffrad loggning så att sista raden kan läsas medan Orca kör. Låt bara ett prov använda skrivbordet åt gången. Byt ut `CHROMIUM` om Chromium ligger på annan plats än /usr/bin/chromium.

```sh
node tests/audit/agency-controls.mjs --orca
node tests/audit/controls604.mjs --orca
node tests/audit/attachment-preview.mjs --orca
node tests/audit/orca-guides.mjs --orca F187
node tests/audit/orca-guides.mjs --orca F215
node tests/audit/invoice-states.mjs --orca F209
node tests/audit/invoice-states.mjs --orca F212
```

## Observerade utdrag

- F147. ”Koppla kundbolag · Byrå A”, ”Kundbolag combo box Välj bolag”, sedan ”Prov AB”.
- F211. ”Redigera anteckning”, ”Anteckning entry Original”, ”Avbryt”, ”Spara anteckning”. Skift+Tab två gånger och Escape tog fokus tillbaka till redigeringsknappen.
- F191. De fyra vyerna för resultat och balans gav alla ”Räkenskapsår”, ”År Från” och ”År Till”. Chromium delar upp datumfältet i flera delar.
- F216. Båda skatterapporterna gav ”Periodicitet combo box Kvartalsvis”, ”År combo box 2026” och ”Period combo box Kvartal 4”.
- F97. Först hann Escape fälla ihop bilden innan nästa knapp hade lästs upp. Efter väntan på ”Ersätt med ny version” gav Escape ”Förhandsgranska Prov.png infälld”. Även ”Lägg till underlag” och ”Välj filer att ladda upp” hörde till samma prov.
- F187. Profilfältet saknade namn och fick ”Profilbeskrivning”. Första försöket med direkt Tab efter avatarval gav bara besked om valt läge. När provet väntade på det beskedet innan nästa steg bekräftades alla åtta avatarer, profilfältet, de sex registerfälten och anteckningsfältet. ”Tillbaka” följdes av ”Vad ska den heta?”. Valet var kvar.
- F212. I registreringen och saldobalansen läste Orca upp ”inte nedtryckt” och sedan ”nedtryckt” vid byte. Testmall 1, 25 och 26 gav ”infälld”, ”utfälld”, ”infälld”. De representerar system, team och företag. Orca identifierade även borttagningsknapparna med respektive mallnamn. De separata tangentbordsproven i Chromium omfattade samtliga 26 mallar.
- F209. Det ursprungliga sparfelet nådde tillgänglighetsträdet men saknades i Orcas talutdata. Efter bytet till en kvarstående feltext gav ett simulerat fel ”Kunde inte spara ändringarna. Kunde inte spara fakturans rader.” följt av ”Stäng meddelande” vid fokus. En nedflyttning gav ”Rad 1 flyttad till position 2”. Proven vid 390 och 1 280 px kontrollerade att artikel och antal höll ihop i sparförsöket.

## Separat PDF-prov för F97

Kör `node tests/audit/attachment-preview.mjs --pdf`. Provet skapar en lokal tvåsidig PDF med olika sidfärger, startar en HTTP-server på loopback och öppnar bilagan från verifikationen. Enbart Tab hoppade över det inbäddade PDF-objektet. Användaren har nu en länk till en ny flik och en stängningsknapp i förhandsvisningen. Länken använder samma adress för visning av underlaget som den inbäddade läsaren.

Första provet med simulerad nätverkstrafik gav en tom vy och en tidigare variant nådde en felsida i den nya fliken. Därför verifierar provet både destinationsadressen och den faktiskt visade sidans färg. End direkt efter öppning gav ingen sidväxling. Tab till läsaren och End gav andra sidan. Home gav första sidan igen. Efter att fliken stängts var länken i fokus. Tab till Stäng förhandsgranskning och Enter återställde fokus på rätt bilaga. Detta är ett tangentbordsprov i Chromium. Orca-provet för F97 avser bilagekontrollerna i Nordklart.
- F215. Vid Skift+Tab läser Orca först ”Visa datumväljaren”. Ett ytterligare steg gav ”Dag Räkenskapsårets slut” eller ”Minuter Åtkomst till”. Provet kontrollerade både framåt och bakåt med administratör, support och granskare. Administratören hade 16 inmatningar i fem formulär. Övriga såg de tre länkarna och inga formulär.

## Publika sidor och F07

Kör `node tests/audit/public-mobile.cjs --public` mot isolerat bygge på 127.0.0.1 port 3420. Ange `CHROMIUM` för Chromium eller `FIREFOX` för Playwrights Firefox. Samtliga nätanrop utanför den lokala adressen blockeras i sidan. Lokala prisuppgifter och externa anslutningar saknades i bygget. Firefox kunde inte öppna en flik i den första miljön. Systemet rapporterade ett skrivskyddat /proc/self/uid_map. Det separata lokala omprovet med Firefox 153 fungerade.

På 114212e fann båda webbläsarna ett rullområde utan tangentbordsfokus på /privacy. På 11dbdd3 fick tabellen en namngiven region. Provet följer länken för personuppgiftsbiträdesavtal med Tab till Underbiträden, trycker högerpil och kontrollerar att rullningen faktiskt ändras. Skift+Tab lämnar regionen.

- 22 sidor per webbläsare svarade med HTTP 200. Axe gav inga överträdelser med regelurvalet wcag2a, wcag2aa, wcag21a och wcag21aa vid 390 × 844. Inga React 418 registrerades i dessa vyer.
- /dpa och /personuppgiftsbitradesavtal kontrollerades också vid 320 och 360 px. Dokument och rubrik rymdes vid både enkel och dubbel CSS-zoom i alla tre bredder. CSS-zoom ger ett avgränsat layoutprov.
- De 44 kontrollerna täcker ett publikt urval. Den ursprungliga undersökningen omfattar även inloggade sidor. F07 förblir delvis verifierad.
