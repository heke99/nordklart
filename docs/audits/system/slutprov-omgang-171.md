# Omgång 171 – byråns bolagsval och svarstid

31 december 2026 · F17, F70 och Å1 · appversion 8cf7a980

## F17 · två av fyra faser klarade två sekunder

F17 i PR 31. Migrering 609 minskade antalet REST-anrop per kundlista från tio till sju. Vid 250 samtidiga kundlistor sjönk medianen av p95 från 2 322,5 till 1 998 ms. Två av fyra faser överskred två sekunder. Å1 kräver fortfarande direktprov i testmiljö. P95 med den nya koden var i mätordning 1 973, 2 046, 2 014 och 1 982 ms. Alla fyra värden med extern styrning låg över målet. F17 är delvis verifierat. Vid blandad last klarades samtliga 40 mätningar på båda maskinerna. Alla 4 000 läsningar gav rätt innehåll.

Median av fyra fasvärden per variant och last i ms. Vid blandad last visas kundlistans 50 läsare, med 200 andra samtidiga läsningar.

| Variant | Kundlistor av 250 | HTTP p50 | HTTP p95 | Extern styrning p95 | SQL | CPU för appen | Till sista REST-svar p95 | Därefter p95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 250 | 2100 | 2322,5 | 2650,5 | 5441 | 8978 | 1403,5 | 915,5 |
| A | 50 | 940 | 1044,5 | 1236 | 2304,5 | 3915 | 803,5 | 212,5 |
| B | 250 | 1792 | 1998 | 2245,5 | 5833,5 | 7480 | 1047,5 | 865,5 |
| B | 50 | 929 | 1074 | 1251,5 | 2406,5 | 3112 | 859,5 | 218,5 |

Appens CPU-tid sjönk men summerad SQL-tid steg vid 250 samtidiga kundlistor. I B var läsningen av agency_active_directory_v sist eller delat sist på 941 av 1 000 sidor. I A var det menyuppslaget på 993 av 1 000. Nästa prov bör skilja väntan på själva kundlistan från tiden för att rendera och skicka sidan.

Vid kontrollen saknades en markering för sista svar i steg 8. Mätaren läste klockan två gånger. Sammanställningen utgår nu från den största registrerade sluttiden per sida och räknar alla samtidiga svar. Befintliga HTTP-tider är oförändrade. Nya mätningar återanvänder samma klockvärde.

## Vad som ändrats

På /agency/clients hämtar `agency_client_context` uppgifter om användare, bolagsval, bolag och meny i ett lästillfälle. Uppslaget använder befintliga funktioner för val av arbetsyta, användaruppgifter och meny. Det sker med den inloggades behörighet. Medlemskap och bolagslista läses parallellt. Om funktionen ännu saknas eller saknar en rad används tidigare separata uppslag. Om uppgifterna motsäger varandra visas ett fel med möjlighet att försöka igen.

Databastesterna jämför uppgifterna med separata uppslag och provar bland annat byte av bolag, pausat medlemskap och avslutad byrååtkomst. Webbläsarprovet använder en lokal testapp med simulerade svar. Det visar att ett avvikande bolag stoppar menyn och att användaren kan ladda om när uppgifterna stämmer igen.

## Mätning

Samma [arbetslast som i omgång 170](slutprov-omgang-170.md). I samma testbygge växlade en tillfällig fil mellan A med separata uppslag och B med samlad läsning. 250 inloggade konsulter, 100 kundbolag, 100 120 verifikationer, sex Next-processer och PostgreSQL 18. Appmaskinen hade åtta virtuella processorer och 16 GB minne, styrmaskinen fyra och 8 GB. Båda i Frankfurt. Varje fas i ABBAABBA började med 24 uppvärmningsläsningar utanför mätningen. Därefter 250 samtidiga kundlistor och sedan 50 användare per lista för kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer.

[App](underlag/byravy-app-171.tsv) · [Styrning](underlag/byravy-styrning-171.tsv) · [Arbetare](underlag/byravy-steg-171.tsv) · [Anrop](underlag/byravy-anrop-171.tsv). Kontrollera med `python3 tests/audit/agency-process.py`. SQL och CPU gäller stegets alla 250 läsningar. Den blandade lastens databasvärden upprepas på fem rader och räknas bara en gång. De två sista kolumnerna mäter tiden från Node-serverns mottagning till sista REST-svar och därifrån tills servern har skickat klart. Percentilerna kan avse olika anrop och ska inte adderas. Styrmaskinen fick mätresultaten medan hela svaret lästes på appmaskinen. Inga samtidiga skrivningar eller exporter. Mätning av hela sidan i extern webbläsare återstår.

## Å1 · prov av köpet återstår

I testkontot Trafexa Nordic AB stämmer 15 av 15 priser. Stripe Tax är aktivt men kontot saknar skatteregistrering och mottagare för händelser. Produkterna har koden txcd_10103001 medan kontots standard är txcd_10102000. Inget av fyra avslutade testköp visade moms eller retur till den aktuella appen. Dessa köp styrker därför inte flödet från Nordklarts kassa till leverans.

Säljaren behöver bekräfta klassificering, registreringsland och startdatum. Den isolerade appen behöver en ansluten testmiljö med testnyckel och en mottagare med signeringshemlighet. Kontrollera sedan moms, händelse, leverans och retur enligt [direktprovet](slutprov-omgang-163.md). Se [om moms och produktkoder](slutprov-omgang-159.md). Inga ändringar i produktion, skarpa betalningar eller inlämningar.

## Samlad verifiering

133 layoutprov, 57 PostgreSQL-prov, åtta webbläsarprov och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.
