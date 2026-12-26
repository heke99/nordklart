# Flödesmatris för Nordklart

Granskad version `1b1bee5`. Varje rad anger det starkaste underlag vi har och nästa acceptansprov. **Delvis** betyder att viktiga steg återstår. **Fel** avser ett reproducerat lokalt fel. **Blockerat** betyder att förutsättningar saknades eller att ett tidigare steg stoppade flödet. **Risk** kräver riktat omtest. Ingen modul är slutgodkänd.

[Sidstatus per mall](underlag/sidor.tsv) · [Körda tester per fil](underlag/tester.tsv) · [Webbläsarprov](underlag/webb.tsv) · [Fynd och omtest](fynd.md)

## Nio kedjor över modulgränser

| ID | Kedja | Utfall och kvarvarande kontroll |
|---|---|---|
| K1 | Registrering → bolag → kund → faktura → betalning → rapport | **Fel F01–02.** Inloggning och delar av onboarding fungerar med testkonton. Försäljningen stannar vid kund eller utkast. Betalning, reskontra, moms och kundens PDF måste därefter stämmas av på samma faktura. |
| K2 | Leverantör → faktura → attest → bank → bokföring | **Delvis.** Leverantör, registrering, attest och två delbetalningar stämde mot 2440, 1930, 2641, 6110 och resultatrapporten. Återstår matchning mot importerad bankhändelse. |
| K3 | Mobilbild → kvitto → utlägg → moms | **Blockerat.** Listvyer öppnade. Filförvaring och dokumenttolkning saknades i labbet. Prova kamera, dubbla bilder, privat betalning, momsfördelning, underlag och export. |
| K4 | SIE → mappning → import → avstämning → bokslut | **Delvis.** Importmotor 10/10, ersättning 4/4 och återanvändning efter ånger 3/3 i PostgreSQL. Två Bokio-fall hoppades över. Återstår en anonymiserad referensfil från start till låst år och återexport. |
| K5 | Anställd → lön → bokning → AGI → kvittens | **Blockerat F06.** Kommunuppslag gav 500 i labbet. Lönesidor och separata AGI-tester finns. Verifiera bruttolön, skatt, nettolön, avgifter och rättelse med testkvittens. |
| K6 | Årsskifte → ingående balans → bokslut → årsredovisning | **Delvis F05, F08.** Två perioder avstämda, 12 500 000 kr följde med. Återstår att generera K2/K3 från samma bolag med noter och verifiera låsning, signering och validering i testmiljö. |
| K7 | Byrå → medgivande → kundbyte → åtgärd → avslutat uppdrag | **Delvis.** 100 bolag i gränssnittet och 250 konsulter i SQL-provet. Separata PG-prov för medgivande och roller. Återstår full interaktiv kedja med flera användare, återkallelse och loggkontroll. |
| K8 | Engångsköp → rätt år → SIE → rapporter | **Delvis.** 20/20 i one-off-purchase-chain och 3/3 för räkenskapsår i UTC. Verifiera köp, eventuell återbetalning, periodåtkomst och leverans i betalsandbox. Testbolagets fria åtkomst ersätter inte detta. |
| K9 | Verifikation → rättelse → storno → spår → nya rapporter | Se [bokföringsprovet](databas.md). PG-sviten för atomiskt storno passerade 10/10. Öppna dessutom kedjan via gränssnittet och kontrollera export och rättelse över låst period. |

## Alla 37 områden

| Nr | Område | Status och bevis | Nästa prov |
|---:|---|---|---|
| 1 | Publik webb | Fel F07. 26 sidor i nio kombinationer, bland annat pris och villkor | Långa ord, tangentbord, zoom, formulär och länkar till dokumentation |
| 2 | Registrering | Delvis. Registrerings- och bekräftelsesidor visades | Skapa konto via formulär, bekräfta i testbrevlåda, återuppta efter avbrott |
| 3 | Inloggning | Delvis. Fyra roller loggade in och ut, omdirigering efter utloggning | Glömt lösenord, MFA, BankID i testläge, utgången länk |
| 4 | Onboarding | Delvis. Ny användare nådde onboarding, fem vidarevägar omdirigerades | Slutför AB och EF stegvis, uppdatera sidan och återuppta |
| 5 | Företag | Delvis. Två testföretag, vyer för nytt företag och inställningar | Byt företag med pågående formulär och verifiera val, rapportperiod och beständighet |
| 6 | Team och roller | Delvis. Läsare på fem sidor och PG-prov för inbjudan | Ägare bjuder in, ändrar och tar bort medlem. Följ läsbehörighet och logg i två företag |
| 7 | Byrå | Delvis. K7, 100 rader och fem lastnivåer. Mobilvyn klipper kolumner, F07 | Medgivande, uppdragsbyte, återkallelse och blandad webblast |
| 8 | Översikt | Delvis. /app och /kpi öppnades | Stäm av samtliga kort före och efter bokning, byte av period och tomt företag |
| 9 | Kunder | Fel F01, F03. POST 500 och sökträff saknas | Skapa, läsa, uppdatera, importera, välja vid fakturering och arkivera |
| 10 | Leverantörer | Fel F03. POST och beständighet godkända, sökningen missar sista posten | Likadana namn, ändring, arkivering och val vid inköp |
| 11 | Artiklar | Fel F03. Ny artikel sparad, sista posten saknas i sökningen | Priser, moms, artikelnummer och fakturarad efter ändring |
| 12 | Kundfakturor | Fel F02, F05. HTTP 500 även med befintlig kund | Utkast, skicka i testläge, betalning, valuta, delkredit, påminnelse och PDF |
| 13 | Återkommande fakturor | Delvis. PG 8/8 och 6/6, lista och ny mall | Schemalägg, pausa, återuppta och kör om samma tillfälle utan dubbel faktura |
| 14 | Leverantörsfakturor | Delvis. Lista, detalj, attest, delbetalningar och saldo kontrollerade | Bankmatchning, dubblett, attestgräns, kredit och betalningsmatchning |
| 15 | Kvitton och utlägg | Blockerat. K3, ny utgift bytte vy vid provet | Privat och företagsbetalt utlägg, flera momssatser och ångrat köp |
| 16 | Dokument | Blockerat. Dokumentkontroll finns i schemat för jobb | Testlagring, uppladdning, hämtning, avbrutet försök, ersättning och koppling till verifikation |
| 17 | Bank | Delvis. PG-prov för allokering 7/7. Kassakonto saknades i avstämningsprovet | Anslut testsaldon, importera samma fil två gånger, matcha flera betalningar och stäm av |
| 18 | Betalningar | Blockerat. Bankgiro gick till faktureringsinställningar | Testavtal, betalningsfil, avvisat uppdrag, återrapportering och avstämning |
| 19 | Bokföring | Fel F04. Manuell verifikation sparad, serie B försvann vid filtrering | K9 och hela sidföljden vid sortering, datumfilter och relaterade poster |
| 20 | Perioder | Delvis. Resultat och balans för 2025 och 2026, F08 | Lås, stäng, öppna nytt år, pröva datumgränser i UTC och svensk tid |
| 21 | Tillgångar | Delvis. Lista och databasregler | Köp, planenlig avskrivning, privat andel, avyttring och bokslutsnot |
| 22 | Periodiseringar | Delvis. Vy, enhetstester för upplösning och förfallojobb | Fördela över årsskifte med öresrest och kontrollera omkörning |
| 23 | Import | Delvis. K4 och omtest av bankfil F08 | SIE, CSV och register med felaktig rad, avbruten batch, ånger och spår |
| 24 | Lön | Blockerat F06. K5 | Testtabell, anställning, frånvaro, förmån, utbetalning och AGI |
| 25 | Skatt och moms | Blockerat F06. Kontot 2611 avstämt mot facit | Momsrapport per period och metod, rättelse, skattekonto och kvittens |
| 26 | Rapporter | Delvis. 17 rapportadresser samt separat kassaflödesvy provade. Två beloppstyper avstämda | Huvudbok, resultat, balans och moms i skärm, PDF, CSV och SIE mot samma facit |
| 27 | Bokslut | Delvis. Årsflödesvyer, PG-prov för stängning och engångsköp | Hela guiden för AB och EF, saknade underlag, differenser och återupptagning |
| 28 | Årsredovisning | Risk F05, F08. Tester av PDF samt schemaavvikelser i notdata | Stäm av årsredovisning, noter och export för K2 och K3 med känt exempel |
| 29 | Stripe och köp | Blockerat. Enhetstester av webhook och lokala åtkomstprov | Testcheckout, förnyelse, misslyckad betalning, återbetalning och dubbla aviseringar |
| 30 | AI och assistent | Blockerat. Chattadresser ledde till /app i labbet | Syntetiskt underlag, förslag, förhandsvisning, avbryt och bekräfta en gång |
| 31 | Automatisering | Delvis. 16 scheman i Vercel och ett databasjobb inventerade | Prova tidsstyrning, tom kö, delvis fel, nytt försök och dubbla körningar i isolering |
| 32 | Aviseringar | Risk F05. Fält för valfria pushinställningar saknas i katalogen | Testbrevlåda, val av kanal, avregistrering och utebliven leverans |
| 33 | Inställningar | Fel F07. React 418 på /settings/api | Spara, läs om, växla företag, verifiera tillgängliga namn och samma första rendering |
| 34 | Plattform | Delvis. 13 sidor som plattformsadministratör inklusive företagsdetalj | Kontrollerad ändring, återställning och spårbarhet med enbart testföretag |
| 35 | v1, MCP och OAuth | Delvis. OpenAPI 123/123 metoder och vägar, separata tester | Parametrar, svarskontrakt, samtycke, sidindelning, återkallelse och omförsök |
| 36 | Externa tjänster | Blockerat F06. Nio tillägg i bygget | Testleverantör per integration, avbrott, återhämtning och kvittens. Ingen verklig betalning eller inlämning |
| 37 | Backup, export och radering | Delvis. Lokal dump återläst och tre CSV-exporter räknade | Komplett återläsning med filer och roller, verifiera retention och radering i separat testbolag |

## Så avslutas en rad

Knyt varje prov till roll, bolag, ingång, testdata, väntat belopp eller tillstånd och berörda poster. Prova normal väg, tomt läge, felaktig inmatning, avbrott, omförsök och samtidig ändring där de är relevanta. Kontrollera efter omladdning, följ bakgrundsjobb till slutstatus och jämför med oberoende facit. Spara version, test-ID och redigerat bevis. En omdirigering behöver verifieras mot avsedd destination. Markera ej tillämpliga steg med en motivering.
