# Omgång 106 · Tjänsteavbrott, tilläggsköp och noter

30 december 2026. Kod i `0c5ed3ab`, `ceeb77b7` och `65b88689`. Lokala prov med syntetiska bolag samt en separat läsning från Stripe i testläge. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Å1 · Prislistan i Stripe

Trafexa Nordic AB:s anslutning angav `livemode=false`. Vid läsning av priser och produkter matchade alla sju prisnycklar [tidigare testunderlag](underlag/stripe-test-75.tsv) i belopp, valuta, intervall, momsbehandling och produktkod. Samtliga priser och produkter var aktiva. Se [avidentifierade testvärden](underlag/stripe-test-106.tsv).

| Plan | Företag, kr per månad | Byrå, kr per månad |
|---|---:|---:|
| Start | 799 | 799 |
| Plus | 999 | 1 999 |
| Pro | 1 399 | 3 999 |

Engångsköpet för räkenskapsåret låg på 2 495 kr. Alla priser var exklusive moms. De sju tidigare kassorna rapporterades som öppna och obetalda. Automatisk skatt var aktiverad. Abonnemangens delsumma var noll och engångsköpets delsumma 2 495 kr. En delsumma på noll styrker inte provperiodens längd.

Stripe Tax angav aktiv konfiguration och Sverige som huvudkontorets land. Listan med registreringar för alla statusar var tom och hade ingen nästa sida. Produkterna angav `txcd_10103001` medan kontots standard var `txcd_10102000`. Tidigare beräkning gav `not_collecting`. Ingen ny skatteberäkning eller registrering gjordes. Testkontots inställningar säger inget säkert om bolagets verkliga momsregistrering. Avtal, rätt produktklassning, uppbörd och faktisk leverans efter betalning återstår att kontrollera.

## Å1 och KÖP-6 · Tillägg efter basperiodens slut

Tolv prov föll före rättning. 297 riktade prov i sex sviter passerade efter ändring. Anrop till betaltjänsten i dessa prov var simulerade.

- Sluttiden för ett nytt tilläggsköp begränsas av den tidigaste relevanta gränsen för basabonnemanget. [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create#create_checkout_session-expires_at) tillåter 30 minuter till 24 timmar och har 24 timmar som standard. Koden använder en minuts transportmarginal vid den nedre gränsen. Om mindre än 31 minuter återstår kan länken alltså vara giltig längre än basperioden.
- Vid nytt försök från samma köpare kontrolleras företag, pris, reservation, kund och basabonnemang innan en verifierat öppen och obetald länk kan stängas. En passerad lokal tid räcker inte för att markera betalningen som misslyckad. Det finns ingen automatisk stängning av alla äldre länkar vid periodslut.
- Vid nytt försök fem minuter efter ett förlorat svar respektive en redan sparad länk skapades bara en kassa per scenario. Sena betalningsbesked skickades vidare till ordinarie behandling i webhookprovet. En leverantörsbekräftad betalning efter periodslut kräver fortsatt avstämning.

Se `app/api/billing/checkout/__tests__/route.test.ts`, `lib/billing/__tests__/checkout-recovery.test.ts` och `app/api/stripe/webhook/__tests__/route.test.ts`.

## Å4 · Noter och periodnamn

Tio prov visade fel före rättning. Efteråt passerade 186 riktade tester i tolv filer. PDF-text och XHTML lästes ur lokalt genererade dokument. Båda köpsätten provades med simulerad databas och behörighet.

- När en not hör till en synlig delsumma på noll ska motsvarande rad och nothänvisning finnas i båda formaten. Summa bokslutsdispositioner och Summa avsättningar provades. En hänvisning till en faktiskt saknad rad stoppar fortfarande slutversionen.
- En äldre personalnot utan egen strukturerad medelanställdssiffra förlorade sin fritext. iXBRL behåller nu texten tillsammans med den digitalt märkta siffran.
- Tomma periodnamn och namn som blir identiska efter normalisering av exempelvis blanksteg och streck stoppar slutversionen. Ändrade historiska namn och tvetydiga rader prövades separat.

Se `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts` och `lib/bokslut/ixbrl/__tests__/amount-lines.test.ts`. Extern taxonomivalidering och kontroll av varje företags uppgifter kvarstår. K3 är ett utkast.

## F17 och F70 · Tillfälliga avbrott

I det tidigare bygget `11b8a488` gav ett enda avbrott i tre olika läsningar HTTP 503. Kundlistans användaruppslag, fakturavyns användaruppslag och fakturavyns tjänsteuppslag provades var för sig. De kontrollerade felen visar en möjlig förklaring till tidigare avbrott. De räcker inte för att fastställa orsaken till en viss historisk begäran.

Användaruppslaget får ett extra försök vid bruten anslutning. Begränsningen gäller GET för inloggad användare. Ett svar från tjänsten skickas vidare utan upprepning av användaruppslaget. Tjänstebesluten och katalogen läses med GET för att låta databasklienten återhämta avbrutna läsningar. Skrivningar och betalningar upprepas inte av den här ändringen.

Sex prov för SIE och räkenskapsperioder visade att tomma eller motsägelsefulla svar kunde tolkas som saknad köprätt. Beslutet ska innehålla exakt en rad med ett booleskt svar. I övriga fall rapporteras databasfel. I de berörda sviterna passerade 403 riktade tester efter ändringen.

Samtliga [15 avbrottsprov](underlag/avbrott-106.tsv) gav förväntat svar i slutbygget. Varje vy och uppslag provades med normal anslutning, ett enda avbrott, bestående avbrott, ett uttryckligt 503-svar och återställd anslutning. Alla tre enstaka avbrott gick från 503 till 200. Bestående fel gav fortfarande 503. Loggen visade som mest två försök för ett avbrutet användaruppslag och fyra för ett avbrutet tjänsteuppslag. Ett uttryckligt 503-svar gav ett försök för användare och fyra för tjänsteuppslag.

## F17 och F70 · Kundbyten och svarstider

Den lokala miljön hade 100 bolag, 250 konsulter, 100 121 verifikationer, 20 kundfakturor och 20 leverantörsfakturor. Databas, applikation, Chromium och lastgenerator delade maskin. Vi följde [kundbyten](underlag/kundbyten-106.tsv) vid 390 och 1 440 pixlar. Provet kontrollerade valt bolag på sidan, i databasen och i svarets kaka samt antalet navigeringar. Varje blandad serie kombinerade två webbläsare med [248 samtidiga läsningar](underlag/byralast-106.tsv).

Utan de 248 läsarna tog fyra byten 1,80–2,74 sekunder. Loggen visade fyra läsningar av kundöversikten och fyra sparanden av valt bolag. I ett separat menyprov lyckades samtliga fyra byten på mobil och dator. Två tog drygt tre sekunder. Inga förhandsläsningar av teamlänken registrerades.

I serie a gav datorns enda försök att öppna Testkund 1 HTTP 503. Provet visade noll navigeringar, oförändrat aktivt bolag och en åter aktiverad knapp. Därför påbörjades inget återbyte på datorn. Testets väntetid på 90 sekunder gäller navigeringen och säger inget om hur lång tid servern behövde för felsvaret. Underlaget skiljer inte mellan fel vid kontroll av användare, bolagsuppslag och sparande. Ett automatiskt nytt skrivförsök skulle kunna skriva över ett senare bolagsval.

| Serie | Rätt innehåll | p95 kundlista | Första bytet på mobil | Första bytet på dator |
|---|---:|---:|---:|---:|
| a | 248 av 248 | 28,31 s | 28,81 s | 503 |
| b | 248 av 248 | 48,62 s | 49,97 s | 49,00 s |
| c | 243 av 248 | 55,73 s | okänt svar | 55,96 s |

I serie c fick två kontoplansanrop, en leverantörsfakturalista och en verifikationslista HTTP 500. En kundlista saknade komplett tabell. Applikationen loggade ett misslyckat nätanrop för leverantörsfakturorna, fyra försök med alternativt bolagsuppslag och ett misslyckat uppslag av byråtillhörighet. Det går inte att koppla varje enskilt fel till ett visst uppslag. Mobilen skickade ett anrop utan bekräftat svar. Knappen aktiverades igen, ingen navigering skedde och valet var inte sparat vid kontroll. Efter serierna hade alla 250 användare Testbolag A aktivt.

Totalt 739 av 744 godkända läsningar mot 742 i föregående slutprov. Fyra av sex första byten lyckades. Medianen för dessa fyra var 49,48 sekunder. Alla fyra återbyten som kunde påbörjas lyckades inom tre sekunder. Det ger åtta lyckade av tio försök. Två planerade återbyten kunde aldrig starta. De ingår inte i nämnaren. Databasens räknare för temporärt skrivna byte ökade inte i mätfönstren.

F17 och F70 är öppna. Inget första byte klarade tre sekunder och ingen vy klarade två sekunder vid p95. Enstaka kontrollerade avbrott räcker inte för att förklara eller avhjälpa problemen vid hög last. Nästa omprov behöver separera lastgeneratorn från servern och mäta användaruppslag, bolagsuppslag, sparande och sidvisning var för sig. Kontrollera särskilt byråtillhörigheten när listan blir ofullständig.

## Samlad verifiering

Slutbygget 65b88689 skapade 364 av 364 sidor och rutter. Alla 8 498 enhetstester i 668 filer passerade. Typkontroll, ESLint och projektkontroller passerade. Ingen SQL ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken och fyra simulerade fel vid databasläsning omprovades. Alla 15 avbrottsprov gav förväntat svar. Under blandad last godkändes 739 av 744 läsningar och åtta av tio påbörjade byten. Fyra HTTP 500, en ofullständig kundlista och två misslyckade byten kvarstår. Ingen av de sex första växlingarna klarade tre sekunder.
