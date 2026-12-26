# Flödesmatris för Nordklart

Granskad version `1b1bee5`. Varje rad anger det starkaste underlag vi har och nästa acceptansprov. **Delvis** betyder att viktiga steg återstår. **Fel** avser ett reproducerat lokalt fel. **Blockerat** betyder att förutsättningar saknades eller att ett tidigare steg stoppade flödet. **Risk** kräver riktat omtest. Ingen modul är slutgodkänd.

[Lön, flöden och API](integration.md) · [Knappar och flöden](granssnitt.md) · [Fördjupning](fortsatt.md) · [Sidstatus per mall](underlag/sidprov.tsv) · [Körda tester per fil](underlag/tester.tsv) · [Webbläsarprov](underlag/webb.tsv) · [Fynd och omtest](fynd.md)

## Nio kedjor över modulgränser

| ID | Kedja | Utfall och kvarvarande kontroll |
|---|---|---|
| K1 | Registrering → bolag → kund → faktura → betalning → rapport | **Fel F01–02, F10–11, F42.** E-post verifierad, stopp före lösenordsval. Förinlagda utkast gav PDF. Belopp utan konteringsrader slutbetalade för mycket. Kör om utan förinlagda utkast. |
| K2 | Leverantör → faktura → attest → bank → bokföring | **Fel F34–35.** Bankmatchning visar fel belopp i SEK och bilagor kan länkas fel. Leverantör, registrering, attest och två delbetalningar stämde. Bankfil med −50 och −75 kr dubblettkontrollerad separat. Koppling mellan fil, faktura och bankkvittens återstår. |
| K3 | Mobilbild → kvitto → utlägg → moms | **Fel F19.** Ladda upp leder till import. Privat förval försvinner. Filförvaring och dokumenttolkning saknades i labbet. Prova kamera, dubbla bilder, privat betalning, momsfördelning, underlag och export. |
| K4 | SIE → mappning → import → avstämning → bokslut | **Delvis F15.** SIE-fil med balanserat slutår gav korrekt ingående balans, avvisad dubblett och export. Öppet resultat stoppades. Verifiera arkiv, omstart, bokslut och ersättning i samma kedja. |
| K5 | Anställd → lön → bokning → AGI → kvittens | **Fel F13, F27–33.** Dubbelt sjukavdrag och gammal lön till granskning. Dubbla anställningar möjliga. Lön 20 000 kr gav 14 000 kr netto, bokföring, lönebesked och AGI-XML med full kontaktinformation. Kvittens och verklig betalningsintegration återstår. |
| K6 | Årsskifte → ingående balans → bokslut → årsredovisning | **Fel F14–16.** Länkat kontrollår och PDF stämde. Omsparning av justeringar samt iXBRL utan bokslut gav 500. Slutför K2 och K3 med korrekt underlag och verifierad export. |
| K7 | Byrå → medgivande → kundbyte → åtgärd → avslutat uppdrag | **Delvis F17.** 250 av 250 konton fick rätt lista. Konsultbyte 99 → 98 → 99 stämde i två flikar och SQL. Kör även medgivande, arbete och avslut av uppdrag med blandad last. |
| K8 | Engångsköp → rätt år → SIE → rapporter | **Delvis.** 20/20 i one-off-purchase-chain och 3/3 för räkenskapsår i UTC. Verifiera köp, eventuell återbetalning, periodåtkomst och leverans i betalsandbox. Testbolagets fria åtkomst ersätter inte detta. |
| K9 | Verifikation → rättelse → storno → spår → nya rapporter | Se [bokföringsprovet](databas.md). PG-sviten för atomiskt storno passerade 10/10. Kopia och ändring provade till förhandsgranskning. Kontrollera export och rättelse över låst period. |

## Alla 37 områden

| Nr | Område | Status och bevis | Nästa prov |
|---:|---|---|---|
| 1 | Publik webb | Fel F07, F25. Fel demomål på startsidan. 26 sidor i nio kombinationer, bland annat pris och villkor | Långa ord, tangentbord, zoom, formulär och länkar till dokumentation |
| 2 | Registrering | Fel F11. Tre verifierade e-postadresser, stopp före lösenordsval | Skapa konto via formulär, bekräfta i testbrevlåda, återuppta efter avbrott |
| 3 | Inloggning | Delvis. Fyra roller loggade in och ut, omdirigering efter utloggning | Glömt lösenord, MFA, BankID i testläge, utgången länk |
| 4 | Onboarding | Delvis. Ny användare nådde onboarding, fem vidarevägar omdirigerades | Slutför AB och EF stegvis, uppdatera sidan och återuppta |
| 5 | Företag | Fel F41. Bolagslistan i v1 ger 500. Två testföretag, vyer för nytt företag och inställningar | Byt företag med pågående formulär och verifiera val, rapportperiod och beständighet |
| 6 | Team och roller | Delvis. Läsare på fem sidor och PG-prov för inbjudan | Ägare bjuder in, ändrar och tar bort medlem. Följ läsbehörighet och logg i två företag |
| 7 | Byrå | Delvis F17. 100 kundbolag och fem lastnivåer. Kundbyte provat. 100 öppningsknappar utanför första skärmen på mobil, F24 | Medgivande, uppdragsbyte, återkallelse och blandad webblast |
| 8 | Översikt | Delvis. /app och /kpi öppnades | Stäm av samtliga kort före och efter bokning, byte av period och tomt företag |
| 9 | Kunder | Fel F01, F03, F42–43. Skapa och ändra ger 500. Sökning och fakturaväljare missar kunder | Skapa, läsa, uppdatera, importera, välja vid fakturering och arkivera |
| 10 | Leverantörer | Fel F03, F20, F43. Tomt standardkonto ger 400. Skapa med konto, ändra, läsa och ta bort gick bra. Sökningen missar sista posten | Likadana namn, ändring, arkivering och val vid inköp |
| 11 | Artiklar | Fel F03, F24, F43. Råa nycklar på kortet. Skapa, ändra och inaktivera gick bra. Sökningen missar sista posten | Priser, moms, artikelnummer och fakturarad efter ändring |
| 12 | Kundfakturor | Fel F02, F05, F10, F42. Utkast ger 500. Delbetalningsfel med enbart belopp. Förinlagt utkast gav PDF | Utkast, skicka i testläge, betalning, valuta, delkredit, påminnelse och PDF |
| 13 | Återkommande fakturor | Delvis. Skapa, ändra och läsa schema. Dag 32 avvisades. Automatisk sändning avstängd | Schemalägg, pausa, återuppta och kör om samma tillfälle utan dubbel faktura |
| 14 | Leverantörsfakturor | Fel F34. EUR visas fel i bankmatchning. Lista, detalj, attest och två delbetalningar provade | Bankmatchning, dubblett, attestgräns, kredit och betalningsmatchning |
| 15 | Kvitton och utlägg | Fel F19 och F35. K3, privat förval försvinner. Dokumentinkorg öppnas | Privat och företagsbetalt utlägg, flera momssatser och ångrat köp |
| 16 | Dokument | Fel F35. Inkorgslänk kvar efter bortkoppling. Filförvaring blockerad | Testlagring, uppladdning, hämtning, avbrutet försök, ersättning och koppling till verifikation |
| 17 | Bank | Fel F21, F34–36. Lång historik blockerade datumval. Två statusprov med datum stämde mot SQL. CSV med två rader och dubblettprov gick igenom | Anslut testsaldon, importera samma fil två gånger, matcha flera betalningar och stäm av |
| 18 | Betalningar | Fel F22. Bankgiro gav företagsformulär. Omladdning visade rätt inställning | Testavtal, betalningsfil, avvisat uppdrag, återrapportering och avstämning |
| 19 | Bokföring | Fel F04, F12, F36 och F44. Utred SRU enligt F26. Verifikation sparad. Seriefilter och stora kontosummor fel | K9 och hela sidföljden vid sortering, datumfilter och relaterade poster |
| 20 | Perioder | Delvis F15. Kontroll av länkade saldon gick igenom. Olänkat år gav noll jämförda konton | Lås, stäng, öppna nytt år, pröva datumgränser i UTC och svensk tid |
| 21 | Tillgångar | Fel F14 och F37. Registrering, förslag och avyttring avstämda. Omsparning gav 500 | Köp, planenlig avskrivning, privat andel, avyttring och bokslutsnot |
| 22 | Periodiseringar | Fel F14. Förslag avrundat till hel krona. Andra sparningen gav 500 | Fördela över årsskifte med öresrest och kontrollera omkörning |
| 23 | Import | Risk F15 och F44. K4 och dubblettprov för bankfil, dubbelt id godtas i v1-prognos | SIE, CSV och register med felaktig rad, avbruten batch, ånger och spår |
| 24 | Lön | Fel F13 och F27–33. Kalender till skärm och SQL bekräftar dubbelt sjukavdrag. Inaktuell lön granskas | Testtabell, anställning, frånvaro, förmån, utbetalning och AGI |
| 25 | Skatt och moms | Fel F38–39. Skattehändelser tappar fält. Fyra momsrutor, NE för enskild firma och AGI-XML i testbolag | Momsrapport per period och metod, rättelse, skattekonto och kvittens |
| 26 | Rapporter | Fel F12, F18, F23, F45 och risk F15. Export ignorerar konto. 17 val saknas i tabbordning | Huvudbok, resultat, balans och moms i skärm, PDF, CSV och SIE mot samma facit |
| 27 | Bokslut | Fel F14–15. Provade omförsök, avskrivning och periodisering | Hela guiden för AB och EF, saknade underlag, differenser och återupptagning |
| 28 | Årsredovisning | Fel F16. iXBRL saknade bokslutsunderlag och gav 500. Kvarstående risk F05 | Stäm av årsredovisning, noter och export för K2 och K3 med känt exempel |
| 29 | Stripe och köp | Blockerat. Enhetstester av webhook och lokala åtkomstprov | Testcheckout, förnyelse, misslyckad betalning, återbetalning och dubbla aviseringar |
| 30 | AI och assistent | Blockerat. Sparad historik läsbar i API men vyn ledde till /app | Syntetiskt underlag, förslag, förhandsvisning, avbryt och bekräfta en gång |
| 31 | Automatisering | Fel F36 och F38–40. 16 scheman i Vercel och ett databasjobb inventerade | Prova tidsstyrning, tom kö, delvis fel, nytt försök och dubbla körningar i isolering |
| 32 | Aviseringar | Risk F05. Fält för valfria pushinställningar saknas i katalogen | Testbrevlåda, val av kanal, avregistrering och utebliven leverans |
| 33 | Inställningar | Fel F07, F22 och F40. React 418 på /settings/api. 13 av 13 sektioner öppnade på båda bredderna | Spara, läs om, växla företag, verifiera tillgängliga namn och samma första rendering |
| 34 | Plattform | Delvis. 13 sidor som plattformsadministratör inklusive företagsdetalj | Kontrollerad ändring, återställning och spårbarhet med enbart testföretag |
| 35 | v1, MCP och OAuth | Fel F41–45. 77 av 124 v1-metoder med svar inklusive specifikationen. Sparande och svarsscheman avviker | Parametrar, svarskontrakt, samtycke, sidindelning, återkallelse och omförsök |
| 36 | Externa tjänster | Blockerat F06. Nio tillägg i bygget | Testleverantör per integration, avbrott, återhämtning och kvittens. Ingen verklig betalning eller inlämning |
| 37 | Backup, export och radering | Delvis. Två lokala återläsningar, fem godkända appkontroller efter andra. Tre CSV-exporter räknade | Komplett återläsning med filer och roller, verifiera retention och radering i separat testbolag |

## Så avslutas en rad

Knyt varje prov till roll, bolag, ingång, testdata, väntat belopp eller tillstånd och berörda poster. Prova normal väg, tomt läge, felaktig inmatning, avbrott, omförsök och samtidig ändring där de är relevanta. Kontrollera efter omladdning, följ bakgrundsjobb till slutstatus och jämför med oberoende facit. Spara version, test-ID och redigerat bevis. En omdirigering behöver verifieras mot avsedd destination. Markera ej tillämpliga steg med en motivering.
