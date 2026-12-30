# F07 – skattekontohändelser på två sidor

## Återskapade fel och rättningar

- På `/transactions` visades ”Alla transaktioner bokförda!” samtidigt som hämtningen från Skatteverket hade misslyckats. Nu visas felet och möjlighet att försöka igen. Antalet att bokföra inkluderar omatchade skattekontohändelser. Knappen för massval visas bara när bankrader kan väljas.
- Historiken kallade alla länkade skattekontohändelser bokförda. Den visar nu verifikatets faktiska status. I mobilprovet fick beskrivningen av en omatchad rad noll bredd. Knappar och belopp får nu plats på en egen rad. Ett källfilter som döljs när användaren byter flik påverkar inte den aktiva listan.
- På `/skattekonto` kunde ett försenat svar för rad A ersätta kandidaterna för rad B. Båda sidorna använder nu `components/skattekonto/SkattekontoMatchDialog.tsx` med separat livscykel per rad. Ett sökfel kan provas igen i dialogen. Under pågående matchning spärras övriga kandidater. Vid stängning återgår fokus till knappen som öppnade dialogen om den finns kvar.
- Skattekontots valda flik finns kvar vid omläsning. Senast hämtade uppgifter är skrivskyddade vid tillfälligt läsfel.

## Lokalt omprov

Kör `node tests/audit/skattekonto-vyer.mjs` i projektroten. Chromium kör de två sidkomponenterna i svensk språkdräkt vid 390 och 1 280 px bredd med sex genomförda, en förfallen och en kommande händelse samt syntetisk bankhistorik. De 24 axe-kontrollerna gav inga regelträffar i de prövade lägena. Testet kontrollerade även tangentbord, aktiv flik, tillhörande panel och innehåll. Vid avbrott och återförsök låg den valda fliken kvar. Det försenade svaret för rad A ignorerades. Endast rad B och dess valda kandidat skickades i ett simulerat matchningsanrop. En ny kandidatsökning efter läsfel gav ingen upprepad matchning.

I privat skärmläsarsession kördes samma skript med `--orca`. Nio väntade talutrop hördes i Orcas logg. Det omfattar Försök igen på båda sidorna, Att bokföra (2), Genomförda, Förfallna, Kommande, Alla, Företag och Privat.

Både databas- och tjänstesvar var simulerade. Provet omfattar sidornas huvudinnehåll och matchningsdialogen. Gemensam navigering, separat bankhantering, verklig e-legitimation, externa skattetjänster, verkliga bokningar och fullständig hjälpmedelsgranskning ingår inte.
