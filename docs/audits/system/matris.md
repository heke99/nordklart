# Flödesmatris för Nordklart

Granskad version `1b1bee5`. Varje rad anger det starkaste underlag vi har och nästa acceptansprov. **Delvis** betyder att viktiga steg återstår. **Fel** avser ett reproducerat lokalt fel. **Blockerat** betyder att förutsättningar saknades eller att ett tidigare steg stoppade flödet. **Risk** kräver riktat omtest. Ingen modul är slutgodkänd.

[Registrering och bokslut](bokslut.md) · [Bokföring och betalningar](bokningar.md) · [Lön, flöden och API](integration.md) · [Knappar och flöden](granssnitt.md) · [Fördjupning](fortsatt.md) · [Sidstatus per mall](underlag/sidprov.tsv) · [Körda tester per fil](underlag/tester.tsv) · [Webbläsarprov](underlag/webb.tsv) · [Fynd och omtest](fynd.md)

## Nio kedjor över modulgränser

| ID | Kedja | Utfall och kvarvarande kontroll |
|---|---|---|
| K1 | Registrering → bolag → kund → faktura → betalning → rapport | **Fel F01–02, F10–11, F42, F63–64, F85–86.** Byte av målgrupp behåller tidigare prisplan. Stopp före lösenordsval och fel vid sparande av kund och utkast. Enbart belopp slutbetalade för mycket. Omvandling av proforma tappade moms på raden. Kör hela kedjan med nytt konto och sändning i testmiljö. |
| K2 | Leverantör → faktura → attest → bank → bokföring | **Fel F34–35, F46–53.** Attest, kreditering, ångring och delbetalning stämde. Borttagning lämnade en skuld. Separat betalfil stämde, men okänd rad kunde ge slutstatus. Stäm av mot bankens testmiljö, reskontra, huvudbok och arkiv. |
| K3 | Mobilbild → kvitto → utlägg → moms | **Fel F19.** Ladda upp leder till import. Privat förval försvinner. PDF-versioner kontrollerades i tillfälligt minne. Riktig filförvaring och dokumenttolkning återstår. Prova kamera, dubbla bilder, privat betalning, momsfördelning, underlag och export. |
| K4 | SIE → mappning → import → avstämning → bokslut | **Fel F54–57, F68–69, F72, F93–95.** SIE-ersättning och storno stämde över två år. Export räknade IB dubbelt i separat bokslutsprov. SIE med balanserat slutår gav korrekt ingående balans, avvisad dubblett och export. SIE-mappning uteblev efter 200. CSV förlorade ören. Verifiera import, periodbyte, omstart, bokslut och återläsning i samma kedja. |
| K5 | Anställd → lön → bokning → AGI → kvittens | **Fel F13, F27–33, F84.** Anställning från v1 blockerar AGI. Dubbelt sjukavdrag och gammal lön till granskning. Dubbla anställningar möjliga. Lön 20 000 kr gav 14 000 kr netto, bokföring, lönebesked och AGI-XML med full kontaktinformation. Kvittens och verklig betalningsintegration återstår. |
| K6 | Årsskifte → ingående balans → bokslut → årsredovisning | **Fel F14–16, F65–67, F71–83.** Bokning utanför året och dubbel skattejustering. Länkat kontrollår och PDF stämde. Omsparning av justeringar samt iXBRL utan bokslut gav 500. Slutför K2 och K3 med korrekt underlag och verifierad export. |
| K7 | Byrå → medgivande → kundbyte → åtgärd → avslutat uppdrag | **Delvis F17.** 250 av 250 konton fick rätt lista. Konsultbyte 99 → 98 → 99 stämde i två flikar och SQL. Kör även medgivande, arbete och avslut av uppdrag med blandad last. |
| K8 | Engångsköp → rätt år → SIE → rapporter | **Delvis.** 20/20 i one-off-purchase-chain och 3/3 för räkenskapsår i UTC. Verifiera köp, eventuell återbetalning, periodåtkomst och leverans i betalsandbox. Testbolagets fria åtkomst ersätter inte detta. |
| K9 | Verifikation → rättelse → storno → spår → nya rapporter | **Fel F58–61.** Datumflytt 2024 till 2026 bevarade uppgifter. Rätta rader tappade dimensioner. Två samtidiga storno gav en bokning. Huvudbok och SIE stämde mot SQL men kontosummorna avvek. Prova även låst period. |

## Alla 37 områden

| Nr | Område | Status och bevis | Nästa prov |
|---:|---|---|---|
| 1 | Publik webb | Fel F07, F25. Fel demomål på startsidan. 26 sidor i nio kombinationer, bland annat pris och villkor | Långa ord, tangentbord, zoom, formulär och länkar till dokumentation |
| 2 | Registrering | Fel F11, F85. Planbyte behåller fel kod och version. Tre verifierade e-postadresser, stopp före lösenordsval | Skapa konto via formulär, bekräfta i testbrevlåda, återuppta efter avbrott |
| 3 | Inloggning | Delvis. Fyra roller loggade in och ut, omdirigering efter utloggning | Glömt lösenord, MFA, BankID i testläge, utgången länk |
| 4 | Onboarding | Fel F86, F89. Slutförd guide sparade fel momsnummer. Tre genvägar går till översikten | Slutför AB och EF stegvis, uppdatera sidan och återuppta |
| 5 | Företag | Fel F41. Bolagslistan i v1 ger 500. Två testföretag, vyer för nytt företag och inställningar | Byt företag med pågående formulär och verifiera val, rapportperiod och beständighet |
| 6 | Team och roller | Delvis. Läsare på fem sidor och PG-prov för inbjudan | Ägare bjuder in, ändrar och tar bort medlem. Följ läsbehörighet och logg i två företag |
| 7 | Byrå | Delvis F17, F70. 100 kundbolag. Blandad last på upp till 250 konton, p95 för byrålistan 15,78 s vid 50 samtidiga listanrop bland övriga uppgifter. Mobilproblem F24 | Medgivande, uppdragsbyte, samtidiga ändringar och avslut |
| 8 | Översikt | Fel F87. /app och /kpi öppnades, sparning av nyckeltal gav 500 | Stäm av samtliga kort före och efter bokning, byte av period och tomt företag |
| 9 | Kunder | Fel F01, F03, F42–43, F57. Skapa, ändra och importera ger 500. Sökning och fakturaväljare missar kunder | Skapa, uppdatera, återimportera och välj kunden vid fakturering |
| 10 | Leverantörer | Fel F03, F20, F43, F55. Import flyttade adressdel till ort. Dubblett och uppdatering med enkel adress stämde. Sökningen missar sista posten | Verifiera rättad import, standardkonto, arkivering och val vid inköp |
| 11 | Artiklar | Fel F03, F24, F43, F54. CSV kan ändra pris, enhet och moms. Råa nycklar på kortet. Sökningen missar sista posten | Avstäm pris och moms efter import på artikel och fakturarad |
| 12 | Kundfakturor | Fel F02, F05, F10, F42, F63–64. Utkast ger 500. Fel vid delbetalning, självfaktura och omvandling från proforma | Nytt utkast, omvandling, sändning i testläge, valuta, delkredit, påminnelse och PDF |
| 13 | Återkommande fakturor | Delvis. Skapa, pausa, redigera, återuppta och radera provades med omladdning. Dag 32 avvisades | Kör om ett schematillfälle utan dubbel faktura eller dubbla utskick |
| 14 | Leverantörsfakturor | Fel F34, F49–53. EUR visas fel. Radering lämnar skuld. Två krediteringar och ångringar stämde mot SQL | Rättelse, periodbyte, attestgräns, dubblett och betalningsmatchning |
| 15 | Kvitton och utlägg | Fel F19 och F35. K3, privat förval försvinner. Dokumentinkorg öppnas | Privat och företagsbetalt utlägg, flera momssatser och ångrat köp |
| 16 | Dokument | Fel F35, F96–97. Inkorgslänk kvar efter bortkoppling. Konflikt ger 500. Versioner stämde i minneslagring | Testlagring, uppladdning, hämtning, avbrutet försök, ersättning och koppling till verifikation |
| 17 | Bank | Fel F21, F34–36, F46–48. V1-bankfil, dubblettkontroll och matchning stämde. Dubbelbokning, fel bankbelopp och redan betalda i Att bokföra. Lång historik blockerade datumval | Stäm av alla fördelningar, samtidiga försök, storno och automatisk matchning |
| 18 | Betalningar | Fel F22, F52–53, F89. Del- och slutbetalning med befintliga verifikationer stämde. Bankgiro gav fel vy. Korrekt nedladdad fil, fel vid delbetald skuld och kvittenser | Bankens testavtal, leverans, okända rader och kvittenser ur ordning |
| 19 | Bokföring | Fel F04, F12, F36, F44, F58–62, F71, F98. Fel i seriefilter och kontosummor. Kopia och radrättelse tappar fält. SRU-fråga F26 | Prova rättelser med låst period, valuta, kontobyte och granskning av rapporter |
| 20 | Perioder | Fel F15, F71–76. Datumgränser bröts, låsning med utkast, omöppning 500 och saknat resultat | Lås, stäng, öppna nytt år, pröva datumgränser i UTC och svensk tid |
| 21 | Tillgångar | Fel F14, F37, F65–66. För tidig avyttring bokfördes. Avskrivning före inköpsåret och fel decimal i formulär | Metoder, brutet år, fastigheter, restvärden, upprepade försök och moms |
| 22 | Periodiseringar | Fel F14. Förslag avrundat till hel krona. Andra sparningen gav 500 | Fördela över årsskifte med öresrest och kontrollera omkörning |
| 23 | Import | Fel F54–57, F76, F93–95 och risk F15, F44. Obalanserad CSV får grön balans. Adressdel blir ort. SIE-mappning saknas efter sparande | CSV, XLSX, SIE och rättad återimport mot original med flera decimalformat |
| 24 | Lön | Fel F13, F27–33, F84. XML uteblev för v1-anställd. Kalender till skärm och SQL bekräftar dubbelt sjukavdrag. Inaktuell lön granskas | Testtabell, anställning, frånvaro, förmån, utbetalning och AGI |
| 25 | Skatt och moms | Fel F38–39, F81–82, F86. SRU dubblerade samma justering. Skattehändelser tappar fält. Fyra momsrutor, NE för enskild firma och AGI-XML i testbolag | Momsrapport per period och metod, rättelse, skattekonto och kvittens |
| 26 | Rapporter | Fel F12, F18, F23, F45, F59, F68–69, F71–73 och risk F15. Kontosummor efter storno avviker. Export ignorerar konto. 17 val saknas i tabbordning | Jämför samtliga filter, rapporter, exporter och rader med SQL |
| 27 | Bokslut | Fel F14–15, F65, F67, F71–76, F81–83. Bokslut och kvittens fungerade, omöppning gav 500. Inventering via API med aktiva konton stämde vid enkla försök, ett äldre försök skrev över nytt värde | Hela guiden för AB och EF inklusive förkontroll, inventering, omstart och låsning |
| 28 | Årsredovisning | Fel F16, F77–80. Omklassificering blockerade PDF och återkallelse. iXBRL saknade bokslutsunderlag och gav 500. Kvarstående risk F05 | Stäm av årsredovisning, noter och export för K2 och K3 med känt exempel |
| 29 | Stripe och köp | Blockerat köp. F85 vid byte av målgrupp. Enhetstester av webhook och lokala åtkomstprov | Testcheckout, förnyelse, misslyckad betalning, återbetalning och dubbla aviseringar |
| 30 | AI och assistent | Fel F90–92. Förberedda förslag kan inte ändras. Kundgodkännande misslyckas. Fyra förslag saknades. Extern AI blockerad | Syntetiskt underlag, förslag, förhandsvisning, avbryt och bekräfta en gång |
| 31 | Automatisering | Fel F36, F38–40, F88. 89 procent blev 100. 16 scheman i Vercel och ett databasjobb inventerade | Prova tidsstyrning, tom kö, delvis fel, nytt försök och dubbla körningar i isolering |
| 32 | Aviseringar | Risk F05. Fält för valfria pushinställningar saknas i katalogen | Testbrevlåda, val av kanal, avregistrering och utebliven leverans |
| 33 | Inställningar | Fel F07, F22, F40, F86–89. Skatteformuläret kan inte spara. React 418 på /settings/api. 13 av 13 sektioner öppnade på båda bredderna | Spara, läs om, växla företag, verifiera tillgängliga namn och samma första rendering |
| 34 | Plattform | Delvis. 13 sidor som plattformsadministratör inklusive företagsdetalj | Kontrollerad ändring, återställning och spårbarhet med enbart testföretag |
| 35 | v1, MCP och OAuth | Fel F41–45, F84, F98. 100 av 124 v1-metoder med svar inklusive specifikationen. Sparande och svarsscheman avviker | Parametrar, svarskontrakt, samtycke, sidindelning, återkallelse och omförsök |
| 36 | Externa tjänster | Blockerat F06. Nio tillägg i bygget | Testleverantör per integration, avbrott, återhämtning och kvittens. Ingen verklig betalning eller inlämning |
| 37 | Backup, export och radering | Fel F68–69. Två lokala återläsningar, fem godkända appkontroller efter andra. ZIP med fyra felaktiga registerfiler | Verifiera komplett arkiv, filer och återläsning av alla relationer före radering i testmiljö |

## Så avslutas en rad

Knyt varje prov till roll, bolag, ingång, testdata, väntat belopp eller tillstånd och berörda poster. Prova normal väg, tomt läge, felaktig inmatning, avbrott, omförsök och samtidig ändring där de är relevanta. Kontrollera efter omladdning, följ bakgrundsjobb till slutstatus och jämför med oberoende facit. Spara version, test-ID och redigerat bevis. En omdirigering behöver verifieras mot avsedd destination. Markera ej tillämpliga steg med en motivering.
