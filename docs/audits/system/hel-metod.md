# Provmetod och täckning den 29 december

Underlaget hör till [systemgranskningen](helhet.md). Koden var `1b1bee5`. Testmiljön körde den byggda appen i Chromium mot en separat lokal PostgreSQL 17.12 med testföretag. Om en mätning avbröts av den lokala miljön räknades den inte som ett produktfel. Det gäller bland annat ett utgånget testvärde som påverkade hämtningen av räkenskapsår i en första testmiljö. Vyerna kördes på nytt i en omstartad miljö. Uppgifter från den första miljön ingår inte i tabellerna.

## Resultat och kvarstående signaler

| Kontroll | Utfall | Tolkning |
|---|---|---|
| Vy och roll | 291 öppnade, 43 omdirigeringar, 18 externa mål | 352 mätningar. Omdirigeringar kan vara avsedda. |
| Reglage | 161 öppnades och stängdes, 20 flikar valdes direkt | Två ytterligare flikval behövde omprov. |
| Länkade poster | 9 477 träffar i 19 grupper | Inget saknat mål i dessa uppslag. Samma post kan förekomma flera gånger. |
| Felsvar | 16 med 503, två med 500 och två med 404 | Skatteverket var frånkopplat, kommunlistan gav serverfel och inbjudan använde en ogiltig testlänk. |
| Skriptfel | Två mätningar på inställningar för API | Följ upp F07 på en ny direktladdning av `/settings/api`. |
| Bredd | Tio mätningar med överskott vid 360 px | Mest på artikelkortet, 444 px, därefter byråns klientlista, 289 px, och skattekontot, 201 px. Prova vad som faktiskt går att nå genom att svepa. |

**[Assistentens flikar](underlag/hel-flikar.tsv).** Kompetens vid 360 px och Minne vid 1 280 px gav inget entydigt kvitto i den breda mätningen. Vid ett separat prov per bredd var Kompetens, FAQ och Minne valda i förgrunden efter respektive tryck. En inställningsdialog öppnades i alla sex fallen. Efter Escape på Minne återvände båda till föregående sida Lön. Detta bekräftar beteendet vid F25. Det belägger inte två nya trasiga knappar.

**Målsidor.** 13 026 interna länkar, sex externa och fyra e-postlänkar fördelades på 305 grupper. 209 grupper kunde jämföras med ett vybesök i samma roll. 67 ytterligare grupper fick ett separat lokalt GET. 65 svarade med HTTP 200, Bankgiro med 307 och extern dokumentation med 308. Återstående 29 grupper består av 21 med parametrar, fyra API-mål och fyra externa eller e-postgrupper. För dessa gäller enbart de riktade proven där sådana redovisas. Ett lyckat svar kan visa en annan vy än den avsedda. V1, V3 och V6 är exempel.

## Vad varje kontroll betyder

- **[Vyer](underlag/hel-vyer.tsv).** Utgångspunkt var alla 176 kombinationer av vy och roll från [föregående inventering](underlag/fort-vyer.tsv), inklusive 167 olika sökvägar eller mallar. Roller i underlaget är oinloggad, ny användare, ägare, läsare och plattformsadministratör. Varje kombination prövades vid 360 och 1 280 px bredd, 900 px höjd. Omfånget är samma urval som tidigare. Alla roller provades inte mot varje sida.
- **[Tryck](underlag/hel-tryck.tsv).** Upp till sex aktiva menyknappar, kombinationsrutor eller expanderbara reglage och en inaktiv flik per visning valdes för interaktion. Pekhändelse vid 360 och musklick vid 1 280. Kontroll av öppnat element, visade val eller vald flik när det gick att läsa. Escape prövades efter menyer. Ett kvitto betyder öppnad eller vald. En utebliven bekräftelse är en signal för fortsatt provning.
- **[Felsvar](underlag/hel-felsvar.tsv).** Svar från lokala anrop på samma ursprung under besöket. Här kan även bakgrundsanrop ingå. I det parade provet delar de båda bredderna sidans svarshistorik. Värdena är därför inte ett antal unika fel. I enskilda omprov kunde en bredd köras på egen hand.
- **[Länkar](underlag/hel-lankar.tsv).** Samma roll, mål, parameternamn och ankare bildar en grupp. Olika värden kan rymmas i samma grupp. Uppslag mot ett tidigare besök på samma adress eller ett separat lokalt GET visas i tabellen. Vid flera postnummer i en grupp prövades ett exempel för HTTP. Andra mål, parametrar, e-post och externa länkar redovisas separat. För en extern dokumentationsadress stannade provet vid lokal omdirigering.
- **[Postlänkar](underlag/hel-referenser.tsv).** Ett separat databasprov jämför länkarnas postnummer med den lokala tabellen i stället för att gissa från sökvägen. Ägarens och läsarens poster jämförs mot testbolaget, plattformens företagslänkar mot företagstabellen. För löner jämförs även kombinationen anställd och körning. Det säger inget om slutlig rendering eller om en senare åtgärd lyckas.
- **[Länkar i koden](underlag/hel-kod.tsv).** TypeScript-analys av interna adresser som kan läsas ur strängar och mallar för bland annat href, router och redirect. 717 av 720 anrop matchade en sidmall eller resurs direkt. De tre som kräver tolkning slutar med `companySuffix`. Den delen lägger till ett frågetecken med företagsval eller är tom. PDF, iXBRL och bokföringssidan finns som mål. Ingen länk dömdes ut enbart på grund av suffixet. Adresser som byggs helt dynamiskt kan falla utanför analysen.
- **[Direktprov](underlag/hel-direktprov.tsv).** Jämförelse med mätbara krav på flik, aktivt filter, sidnummer och belopp. Styrda svar för ett fåtal läsanrop över den lokala appen. Dessa prov ligger bakom [V1–V8](hel-webb.md).

I den breda mätningen kunde samma webbläsarflik anpassas mellan två bredder. Flikval återställdes när det gick. En vy med omdirigering redovisas särskilt. Ett godkänt HTTP-svar på sidan visar varken att varje delanrop lyckades eller att användaren kan slutföra uppgiften. Mätningen av synliga kontroller kan även ta med upprepade kontroller, element utanför skärmens kant och tillfälliga laddningslägen. Tidigare [prov av 1 300 knappar och 306 andra reglage](tryck.md) är en separat kontroll med andra bredder.

## Upprepning i isolerad miljö

Använd projektets befintliga testmiljö med beroenden för både appen och `tests/audit`. Webbläsarproven använder en kopia av den lokala, syntetiska volymdatabasen med samma provposter som i tidigare omgångar. De kräver lokala testroller, lokala tjänster och en färsk konfiguration enligt testmiljön i `tests/audit/lab.sh`. Datamappen ska heta `pghel14`. De råa resultaten och testdatabasen ingår inte i ZIP-filen.

1. Kör `node tests/audit/hel/routes.mjs` i arbetskopian. Förbered en separat resultatmapp per ny omgång. `views.mjs` återupptar ett avbrutet prov från sparade resultat för samma omgång.
2. Kör `node tests/audit/hel/views.mjs` och därefter `node tests/audit/hel/views.mjs --retry`. Den sista körningen gör om visningar med hinder eller oklara tryck ett i taget med längre väntetider.
3. Kör `node tests/audit/hel/deep-links.mjs` med argument 360 och 1280 var för sig. Slutför med `node tests/audit/hel/links.mjs --visit` och `node tests/audit/hel/references.mjs`. Kontrollera assistentens flikar separat med `node tests/audit/hel/tabs.mjs`. Granska eventuella hinder innan sammanställning.
4. Kör [databasprovet](../../../tests/audit/hel/ledger.sql) lokalt och [datumprovet](../../../tests/audit/hel/dates.mjs) med både TZ=Europe/Stockholm och TZ=UTC. [De fyra produktionsfrågorna](../../../tests/audit/hel/recheck.sql) är separata från testkörningen och ger endast sammanräknade svar.
5. Kör `tests/audit/verify-db.sh` på en separat testkopia med lokala PostgreSQL-binärer. Kör sedan `python3 tests/audit/hel/pg.py SÖKVÄG_TILL_RESULTAT` mot den körningens resultatmapp. Filjämförelsen kräver samma version av testkoden.
6. [Köp](hel-kop.md), [faktura](hel-belopp.md) och [lön](hel-lon.md) har separata instruktioner. Reproduktionsproven är skrivna för att bekräfta observerade avvikelser i den granskade versionen. För ett godkännande efter rättning ska de förväntade värdena ändras till de angivna acceptanskraven.
7. Granska underlaget med `npm test --prefix tests/audit`. Skapa registret med `python3 tests/audit/samlat.py UTKATALOG`, verifiera HTML-filen med `node tests/audit/samlat-check.mjs UTKATALOG/Nordklart-fynd.html` och skapa PDF med `node tests/audit/ars-print.mjs UTKATALOG/Nordklart-system.pdf --system`.
