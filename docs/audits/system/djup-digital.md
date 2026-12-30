# K2 · Jämförelsetal, tillgångar och iXBRL

Fyra lokala prov i version 1b1bee5. X1, X3 och X4 matade avsiktligt in motstridiga underlag för att pröva om systemet stoppar dem. Båda förkontrollerna godkände fallen och jämförelsen av åtta belopp passerade. PDF och XHTML genererades med projektets kod. Proverna visar vad kontrollerna missar. De säger inget om förekomsten av fel i inlämnade handlingar. Samma kontroller används efter åtkomstprövningen i båda köpsätten.

### X1 · P1 · Samma fjolår får olika omsättning och resultat i PDF och iXBRL

**Bevis.** En simulerad manuellt verifierad jämförelse för 2024 innehöll 9 876 kr i nettoomsättning och 4 321 kr i resultat efter finansiella poster i översikten. Resultaträkningen angav 100 kr för vardera. PDF för 2025 återgav båda versionerna. iXBRL-underlaget ändrade översikten till 100 respektive 100 kr. 9 876 kr saknades i XHTML.

**Kod.** I `app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/comparatives/route.ts` 124–137 tas den formella modellen och översikten emot var för sig. `lib/bokslut/arsredovisning/comparatives.ts` 40–61 läser översikten. PDF visar dess värden på `arsredovisning-pdf.tsx` 304–310. `lib/bokslut/ixbrl/build-input.ts` 176–189 ersätter dem med resultaträkningens belopp.

**Rättning och omprov.** Stäm av föregående års översikt mot fastställd handling vid import. Kräv förklaring vid skillnad. Prova rättad och felaktig översikt samt brutet år. Jämför varje publicerat år i båda filerna.

### X2 · P1 · Efterföljande års köp och försäljning styr tidigare års avskrivningsnot

**Bevis.** För 2025 fanns en dator anskaffad 1 januari 2025 och såld 1 februari 2026. Ett fordon köptes först 1 mars 2026. Projektets K2-byggare angav ”Fordon: 5 år” i avskrivningsnoten och utelämnade datorer. Noten om anläggningstillgångar visade enbart datorer för samma år.

**Kod.** `lib/bokslut/assets/asset-service.ts` 139–156 hämtar hela registret. `lib/bokslut/arsredovisning/build-data.ts` 859–866 hoppar över varje såld tillgång oavsett försäljningsdatum och tar med framtida anskaffningar. På 897–910 får den andra noten periodens gränser.

**Rättning och omprov.** Använd samma periodurval i båda noterna och inkludera relevanta avskrivningar under året. Generera om 2025 före och efter 2026 års köp och avyttring. Uppgifterna för 2025 ska vara oförändrade.

### X3 · P0 · Anläggningsnoten visar 48 041 kr trots noll i balansräkningen

**Bevis.** Provets huvudbok innehöll enbart bank på tillgångssidan. I tillgångsregistret fanns en dator för 60 000 kr från 1 januari 2025 med fem års nyttjandeperiod och noll restvärde. Notbyggaren beräknade 48 041 kr i utgående värde. Beloppet syntes i PDF och noten följde med i XHTML, trots att summa anläggningstillgångar var noll. Det finns inget underlag för att avgöra vilken källa som ska rättas utan avstämning.

**Kod.** `lib/bokslut/arsredovisning/anlaggningstillgangar-note.ts` 69–82 och 151–181 räknar från anskaffningsdag och livslängd. `build-data.ts` 307–318 bygger balans från saldobalans. `core-amounts.ts` 5–44 jämför bara åtta tal och saknar notavstämning.

**Rättning och omprov.** Stoppa färdigställande vid oförklarad skillnad. Stäm av anskaffningar, avyttringar, ackumulerade avskrivningar och utgående värde per balanspost. Prova även motsatt fall med bokfört värde utan registerrad, exempelvis efter SIE-import.

### X4 · P0 · Obalanserad jämförelse passerar trots 9 900 kr i differens

**Bevis.** Ett syntetiskt fel i föregående års totalsumma och motsvarande totalrad gav 35 000 kr i tillgångar mot 25 100 kr i eget kapital och skulder. Det aktuella året balanserade. 35 000 kr syntes i PDF och båda summorna fördes vidare till iXBRL-underlaget. Den här varianten hade en korrekt flerårsöversikt. Ingen verklig import eller myndighetsvalidering utfördes.

**Kod.** `lib/bokslut/formal-report/k2-model.ts` 454–485 jämför totalnoden med dess lagrade värde. Rad 497–538 för över fjolårets uppgifter. `lib/bokslut/ixbrl/validate/rules.ts` 160–183 jämför årets balans men kontrollerar endast att vissa jämförelsebelopp finns. `lib/bokslut/arsredovisning/preflight.ts` 124–162 kontrollerar årets totalsummor.

**Rättning och omprov.** Summera jämförelseårets rader och kontrollera båda balanssidorna före lagring och vid färdigställande. Prova fel i ensam rad, gemensamt fel i rad och lagrad summa, saknade belopp och korrekt balanserande år. Kräv att bara komplett avstämt underlag går vidare.

## Upprepning

Kör `python3 tests/audit/djup-digital.py` i en isolerad projektkopia med Vitest och pdftotext. Skriptet återanvänder provdata från `tests/audit/ars-digital.test.ts.txt` och projektets K3-testfil. Det använder simulerade datakällor och två tillfälliga testfiler. Fyra av fyra prov återgav beteendena. Ändra förväntningarna till spärr eller korrigerad handling efter rättning.
