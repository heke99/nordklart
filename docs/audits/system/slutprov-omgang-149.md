# Fakturasidor och blandad last

31 december 2026 · PR 31 · 9c08b98b, e03536f3 och 172d97cc

## Å1 · fakturahistorik

Tidigare visades bara 20 fakturor. När fakturadatum saknades placerades dessa rader först, så även nya betalda fakturor kunde hamna utanför listan. Nu hämtar kundvyn upp till 21 rader för valt företag, visar 20 och erbjuder en länk till äldre fakturor om en extra rad finns. Sorteringen använder fakturadatum med odaterade sist, därefter registreringstid och id i fallande ordning. Kunden ser olika besked vid saknad behörighet, läsfel, tom historik och tom sida. Nya fakturor mellan sidbyten kan förskjuta innehållet.

Fyra av sex nya prov föll före ändringen. Därefter passerade alla 161 prov i subscription-change och economy-navigation. Kör även `psql -X -v ON_ERROR_STOP=1 -f tests/audit/invoice-pages.sql` mot den lokala testdatabasen. En tillfällig kopia av tabellstrukturen fick två företags 82 syntetiska fakturor. Tidigare ordning visade 20 odaterade på första sidan. Ny ordning gav exakt rätt 41 fakturor på tre sidor med 20, 20 och 1 rad. Transaktionen rullades tillbaka. SQL-provet verifierar sortering och sidgränser. Å1 kräver fortsatt separat Stripe-prov enligt [prisjämförelsen](slutprov-omgang-148.md).

## F09, F17 och F70 · blandad last

Utgå från [testbygget i omgång 148](slutprov-omgang-148.md) av b8c14780 med 594 lokala migreringar och markören `window`. Starta PostgreSQL, PostgREST och Next med `taskset -c 0,1`. Kör tre serier med `taskset -c 2,3 node tests/audit/extended/agency-bursts.mjs --switch --sie --writes` i den lokala byråfixturen. Klient och server delar maskin, nätverk och CPU-kvot. Inga fakturasidor ingår i lastprovet.

Varje riktning omfattar 42 samtidiga läsningar, två byten i Chromium, fem sparade företagsval och en SIE-export. Kontrollera svar mot SQL, sparade val och destinationerna på mobil och dator. Skrivningarna gäller företagsval. Samtidig bokföring återstår. De 250 testkonsulternas och ägarens tidigare val kontrolleras efter återställning.

| Delprov | Utfall | Median | p95 |
|---|---|---:|---:|
| [Byte i Chromium](underlag/byten-149.tsv) | 12 rätt destinationer, 0 inom 3 s | 5 153 ms | 9 050 ms |
| [Sparat företagsval](underlag/byraval-149.tsv) | 30 av 30 verifierade | 2 581 ms | 3 686 ms |
| [SIE](underlag/byrasie-149.tsv) | 6 av 6 med 122 verifikationer och 365 rader | 6 456 ms | 10 359 ms |
| [Hälsa före last](underlag/byrahalsa-149.tsv) | 30 av 30 godkända svar | 19 ms | 589 ms |
| Hälsa med last | 60 av 60 godkända svar | 121 ms | 423 ms |

[Alla 252 läsningar](underlag/byralistor-149.tsv) gav rätt innehåll. För kundlistan låg p95 per serie mellan 2 827 och 7 048 ms. Den tidigare företagsinställningen återställdes för samtliga 251 testkonton. Tabellen använder närmaste rang för p95. Vid få observationer motsvarar det största värdet p95.

### F09 · försenade anrop

Hälsoprovet skickas från en egen arbetstråd. Tidigare saknades tiden från planerad start till faktisk start. Nu använder trådarna en gemensam monoton klocka och rapporterar förseningen separat. Ett regressionstest med avsiktligt försenad start och ett misslyckat anrop passerade. Riktning 0 är referens och 1–2 är byte och återgång. I referensserien ingår uppstart av arbetstråden. Från planerad start var p95 705 ms före last och 424 ms under last. Räknat från faktisk start var p95 589 respektive 423 ms. Högsta svarstid under last var 923 ms. Målet under 500 ms är inte stabilt uppnått.

Samtliga 90 anrop matchade ett unikt starttillfälle i serverloggen. I serie c, riktning 1, prov 8 registrerade Node händelsen `finish` 51 ms efter klientens avslut. Där föll kontrollen av tidsordning. Händelsen mäter när serverns callback kördes och kan fördröjas. Behåll det observerade värdet i sista kolumnen och använd enbart klientens mätning för svarstidskravet.

### F70 · knappens bidrag

En isolerad Chromium-jämförelse med 100 syntetiska kunder och simulerade nätverkssvar gav 1,4 respektive 1,3 ms i median för klickets React-uppdatering med individuell respektive gemensam spärr. 120 klick per variant. Skillnaden förklarar inte flera sekunders väntan. Vi behåller nuvarande knapp. Vid riktiga lokala byten var medianen till navigering 1 886 ms och väntan på destinationssidans svarshuvuden 2 136 ms.

### Återstående prov

Upprepa F09, F17 och F70 med separat lastgenerator, representativ databas och samtidiga bokföringsskrivningar. Mät kalla och varma serier var för sig. Maskinens kapacitet och fördelningen av processorkärnor skiljer sig från omgång 147. Dessa tider räcker därför inte för en slutsats om förändringen mellan byggena.

## Samlad verifiering

936 riktade prov i Europe/Stockholm och 822 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Blandad last med skilda CPU-kärnor för klient och server. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
