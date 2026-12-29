# F23 · Omprov av namn, tabbordning och uppläsning

**Alla 184 tidigare namnlösa förekomster hade ett namn i Chromiums tillgänglighetsträd efter rättning.** Tab nådde 178 av dem. De sex övriga var inaktiva i de provade lägena. Alla 66 tidigare oklara listfält var dolda kopior för formulärhantering med var sin namngiven väljare på skärmen.

[Ursprungsfyndet](granssnitt.md#f23--p1--rapporter-och-mobilmeny-är-svåra-att-använda-med-tangentbord) · [Första mätningen](underlag/ui-reglage.tsv) · [Omprov med källrad och väljare](underlag/reglage-omprov.tsv)

## Fel som återstod i lönelistan

På `/salary` gick det att tabba till pilen för en lönekörning, men länken saknade namn. Det berörde ägare och läsare vid 390 och 1 440 px, motsvarande källraderna 1791, 3812, 4536 och 5551. Chromiumprovet stannade före rättningen på källrad 4536. Statusvärdet `corrected` saknade dessutom översättning i listan.

[Lönelistan](../../../app/(dashboard)/salary/page.tsx) anger nu period och status i länkens namn på [svenska](../../../messages/sv.json) och [engelska](../../../messages/en.json). En första version angav datarad 1 samtidigt som Orca räknade rubriken och läste rad 2. Den slutliga versionen anger en ordningsföljd bara vid samma period och status, exempelvis ”Korrigerad, 1 av 2”. Länken fick också större träffyta och en synlig fokusmarkering. Flera körningar kan avse samma period vid rättelse. Provet använde en godkänd och två korrigerade körningar för februari 2026. Det kontrollerade tre olika svenska namn och motsvarande länkmål för bägge rollerna och bredderna. Länken för ny körning fanns endast för ägaren. I det slutliga talprovet följdes tabellens ”rad 2” av ”Öppna lönekörning 2026-02, Godkänd” utan ett andra radnummer. Inga löner betalades ut.

## Hur de 250 förekomsterna fördelade sig

| Del | Tidigare utan namn | Tidigare oklart namn |
|---|---:|---:|
| Bolagskort för administratör | 22 | 0 |
| Bokföring och bokslut | 9 | 0 |
| Nytt bolag och tidsfrister | 6 | 0 |
| Kundfakturor och återkommande fakturor | 49 | 38 |
| Nyckeltal och rapporter | 48 | 0 |
| Löner och anställda | 6 | 18 |
| Inställningar | 36 | 6 |
| Leverantörsfakturor | 8 | 4 |
| **Totalt** | **184** | **66** |

Den första gruppen bestod av 95 kombinationsrutor, 38 inmatningsfält, 26 synliga listfält, 14 reglage av typen switch, sex länkar och fem knappar. De 66 oklara fälten var alla `select` på 1 × 1 px med negativt tabbordningsindex i den första mätningen. Vid omprov kontrollerades varje sådant element intill motsvarande synliga kombinationsruta. Alla hade `aria-hidden="true"` och `tabIndex=-1`, saknade egen exponerad nod i Chromium och fick inget fokus under tangentbordsprovet.

För 32 av de dolda fälten fanns även den synliga väljaren med i de 184. Sammanlagt motsvarar underlaget därför 218 skilda synliga förekomster i de provade kombinationerna av vy, roll och bredd. Av dem gick 212 att nå med Tab.

- Sex synliga reglage var inaktiva efter laddning, tre på varje bredd. Det gällde tillägg utan ett aktivt abonnemang, moms före kundval och borttagning av enda fakturaraden. Efter val av kund gick Tab från à-pris till moms. Det separata tangentbordsprovet kontrollerar borttagning med två rader.
- Vid den första mätningen var två årsväljare inaktiva, på bokföringssidan för ägare vid 390 px och i grundboken vid 1 440 px. Provet höll tillbaka svaret med räkenskapsåren och kontrollerade namnet medan reglaget var inaktivt. Efter svaret blev det aktivt och nåddes med Tab.
- Av de 66 motsvarande väljarna var 64 aktiva. De två inaktiva var samma momsväljare före kundval som redan ingår i de sex ovan.

## Så gjordes jämförelsen

[Omprovet](../../../tests/audit/f23-inventory.mjs) läser de 150 grupperna med saknat namn och de 66 med okänt namn ur den ursprungliga TSV-filen. Det använder vy, roll, bredd och gruppens första index för att identifiera fälten i dagens gränssnitt. Varje grupp måste motsvaras av lika många olika element som angivet i kolumnen Antal. Mätningen omfattar 38 vyer, 42 kombinationer av vy och roll samt 82 kombinationer när bredd tas med. Fakturalistans filter förekom i urvalet endast vid 390 px.

Källrad räknar rubriken som rad 1. Den ursprungliga mätningen slog ibland samman fält som inte stod bredvid varandra, till exempel fem inmatningsfält på bolagskortet. Del i grupp skiljer dem åt i omprovet. Det är en rekonstruktion från innehåll, läge och fältens funktion. Den gamla filen sparade bara första index i en sådan grupp. Kolumnen Tabbplats bland mätta avser ordning inom de valda synliga reglagen i ett prov. För en dold kopia avser namn, roll och tabbplats den synliga väljaren.

Chromium körde projektets React-komponenter med lokala testdata och simulerade svar på svenska. En tangentbordssekvens startade före varje vy och följde Tab till de mätta reglagen. Provet kopplade DOM-element till Chromiums tillgänglighetsträd med samma nodidentifierare som i [ursprungsmätningen](../../../tests/audit/ui/controls.mjs). Det finns en separat kontroll av namn, ordning, aktivering och fokusåtergång i [tangentbordsprovet](../../../tests/audit/f23.mjs).

## Skärmläsarprov

[Orcaprovet](../../../tests/audit/f23-orca.mjs) använde Orca 48.1 via AT-SPI på ett isolerat Linux-skrivbord. I varje steg behövde den efterfrågade texten förekomma i ny `SPEECH OUTPUT` efter åtgärden. Kravet gällde svenska namn, oavsett vilket språk Orca använde för rollnamnet. Testet avser talutdata i loggen. Ingen ljudkvalitet eller punktskriftsdisplay bedömdes.

| Ursprungligt prov | Omprov med Orca |
|---|---|
| [EKR-01–02](underlag/ui-ekonomi.tsv) | 1 440 px, aktiebolag med anställda. Tab nådde 17 av 17 rapportknappar i följd. Orca angav samtliga namn, bland annat ”Årsredovisning Förvaltningsberättelse, noter och underskrifter AB”. Enter på Resultatrapport och SIE-export öppnade en simulerad returknapp. Enter igen gav rätt fokus och namn i rapportbiblioteket. |
| [NAV-MOB-001–002 och 006](underlag/ui-navigation.tsv) | 390 px, en ägare och ett testbolag. Efter ”Öppna meny” gav Enter fokus och talutdata för ”Stäng meny”. Tab nådde företagsväljaren ”Prov AB” och Skift+Tab återvände till stängningsknappen. |
| NAV-MOB-003–005 | Escape, aktivering av krysset med Enter och ett musklick på skuggan vid sidan om dialogen stängde menyn var för sig. Fokus och ”Öppna meny” återkom varje gång. |
| NAV-MOB-007 | Skift+Tab från första länken gick till ”Logga ut”. Tab därifrån återvände till Nordklart-länken i menyn. Ingendera vägen flyttade fokus till lönesidan bakom menyn. |

Vid öppning av dialogen gav Orca också ut ett långt sammanhängande textstycke med menyinnehåll innan det aktuella reglaget. Kontrollnamnen gick att läsa och fokusordningen stämde. Hur lång och tydlig uppläsningen blir med faktisk talsyntes behöver bedömas separat.

## Avgränsning mot hela sidor

- Urvalet avser de rapporterade reglagen i [F23](granssnitt.md). De historiska 250 förekomsterna är kopplade till omprov. En del namn hade rättats före denna körning. Det här är ingen ny inventering av samtliga 16 696 förekomster i första granskningen.
- Provet monterade sidor eller enskilda komponenter lokalt. För rapporterna användes bland annat den gemensamma rapportvyn. Inställningspaneler, filformat och tidsfristsfilter provades separat. Inloggning, serveråtgärder, vissa underkomponenter, företagskontext och svar från tjänster simulerades. Flödet gick inte genom hela Next.js-skalet, verklig behörighetsprövning, nya sidladdningar eller skarp databas.
- Orca omfattade ovanstående fall samt den rättade lönekörningslänken. Kontoreglagen för 1930 (EKK-03), borttagning när fakturan har två rader (REG018), aktivt resultat i kommandomenyn och övriga namngivna reglage provades i Chromium utan separat talprov här. De [24 tidigare kodställena](underlag/ui-tangentbord.tsv) granskades med sina tangentbordsalternativ i det separata komponentprovet. En del klickytor hade endast uppgiften att hindra vidare klick.
- Rapportprovet med Orca omfattade rapportbiblioteket vid en bredd. Verklig rapportnavigering, historik, nedladdningar, samtliga inbäddade rapportlänkar och uppläsning av varje rapports innehåll återstår. Mobilprovet använde ett smalt Chromiumfönster, tangentbord och mus. Det omfattar inte pekgester, VoiceOver, TalkBack eller full tabbordning genom resten av appen.

## Reproduktion

Kör från projektroten med lokal Chromium. `CHROMIUM` kan ange webbläsarens sökväg.

```sh
node tests/audit/f23.mjs --inventory
node tests/audit/f23.mjs
```

Det första kommandot jämför alla utfall med sparad TSV. Vid en avsiktlig ändring kan filen återskapas med `node tests/audit/f23.mjs --inventory --write`. Granska ändringarna mot föregående version innan det nya underlaget godkänns. Det andra kommandot provar fler funktioner vid 390 och 1 280 px.

För skärmläsarprovet, följ [anvisningen för den privata Orca-sessionen](omprov-hjalpmedel.md) och kör `node tests/audit/f23.mjs --orca`. Lägg vid behov till `--menu-only` eller `--reports-only` för ett avgränsat omprov.
