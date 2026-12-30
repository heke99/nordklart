# Digital årsredovisning, underskrifter och kvittens

**Stoppa användning av automatiskt framställt intyg vid avvikande stämmobeslut.** Två motsatta besked kunde produceras om samma beslut. Dessutom kan ett ärende som avslutats utan registrering få status registrerat. Båda har provats lokalt i version 1b1bee5. Inga handlingar skickades till Bolagsverket.

Koden för årsredovisning efter periodens åtkomstkontroll är gemensam för engångsköp och abonnemang. Den som kommer fram till samma generator får samma risk. Proverna nedan avser själva dokumenten och databaslogiken. Inget faktiskt köp, ingen e-legitimation eller myndighetskvittens ingick.

## D1 · Kritisk · Avslagen utdelning intygas som godkänd

Ett testbolag med 100 kr i vinst föreslog 50 kr i utdelning. Stämman avslog förslaget och balanserade hela vinsten. Både årsredovisningens kontroll och iXBRL-kontrollen passerade. Alla åtta jämförda belopp stämde. Det uppstod ändå en motsägelse.

| Handling | Genererad text |
|---|---|
| PDF, extraherad med pdftotext | Stämman avslog förslaget och balanserade hela vinsten. |
| iXBRL, intyget i XHTML | Årsstämman beslöt att godkänna styrelsens förslag till resultatdisposition. |

ÅRL 8 kap. 3 § kräver uppgift om stämmans beslut beträffande vinsten eller förlusten. I `lib/bokslut/arsredovisning/arsredovisning-pdf.tsx` 449–451 återges beslutet. I `lib/bokslut/ixbrl/document/k2-document.ts` 201–205 anges ett fast godkännande med motsvarande taxonomibegrepp. `arsredovisning/core-amounts.ts` 5–44 jämför åtta tal i underlagen. `arsredovisning/version-service.ts` 210–232 använder den jämförelsen vid färdigställandet.

**Rättning och omprov.** Håll förslag och beslut åtskilda hela vägen. Använd samma beslut i båda intygen och rätt taxonomibegrepp för respektive fall. Stoppa export om beslutet inte kan representeras. Läs tillbaka handlingarna och kontrollera beslut, belopp, datum och undertecknare mot protokollet vid bifall, avslag, ändrad utdelning och förlust. Stäm även av efterföljande bokning.

## D2 · Kritisk vid inlämning · Ej registrerad blir registrerad

`extensions/general/bolagsverket/lib/submission-service.ts` 476–477 och 495–528 översätter `arsred_avslutad_ej_registrerad` till `avslutad`. Databasen behandlar den på samma sätt som positiv registrering. I ett lokalt PostgreSQL 17.12-prov kördes triggern ur `supabase/migrations/20260731171000_annual_report_finalization_and_controlled_reopen.sql` 1020–1100 mot minimala provtabeller och en matchande signerad version. Utfallet blev följande.

| Status för inlämning | Version | Projekt | Loggad händelse |
|---|---|---|---|
| uploaded | filed | filed | annual_report_filed |
| avslutad | registered | registered | annual_report_registered |

Den första uppdateringen sker redan vid uppladdning till eget utrymme. Elektroniskt intygande och myndighetsmottagande återstår då. Den andra uppdateringen sätter dessutom registreringstid trots att händelsen uttryckligen säger att registrering uteblev. Testet isolerade den faktiska triggern. Andra produktionsregler och externa händelser ingick inte.

**Rättning och omprov.** Skilj uppladdat, mottaget, komplettering, registrerat och avslutat utan registrering. Endast positivt registreringsbesked ska ge registreringstid och motsvarande loggrad. Skicka i simulator samma och försenade händelser i flera ordningar. Kontrollera alla tre statusar och möjlighet till rättelse. Stäm av tidigare avslut mot faktisk kvittens om tillägget använts.

## D3 · Hög · Digitalt intyg kan skapas utan fastställelse

När testet satte fastställelsen till falsk och tog bort beslutet blockerade `arsredovisning/preflight.ts` 277–296 korrekt. Den separata iXBRL-kontrollen godkände ändå underlaget med stämmodatum. XHTML intygade att räkningarna fastställts. Årsredovisningens ordinarie färdigställande har en extra spärr i `version-service.ts` 171–181. Den separata förmedlingstjänsten i `submission-service.ts` 206–220 bygger eget underlag och använder iXBRL-kontrollen.

Tjänsten kan lägga till kontrollsummedata och ladda upp en ny arkivhandling, se 222–244 och 294–310. Efter externt anrop kräver triggern på 1045–1053 att både dokument-ID och kontrollsumma matchar låst version när sådan finns. Fel vid lokal sparning loggas på 345–370, varefter uppladdningshändelsen ändå sänds. Detta är en risk enligt kodläsning. Något externt anrop gjordes inte.

**Rättning och omprov.** Utgå från den låsta och kontrollerade versionen. Dokumentera tillåtna ändringar i transportfilen. Kräv beslut och fastställelse före intygande. Simulera lyckad extern uppladdning följd av lokalt lagringsfel. Hämta originalkvittensen innan omförsök och kontrollera att ingen dubblett skapas.

## D4 · Hög · Datum för handling och intyg kan bli missvisande

Med styrelsens underskrifter den 30 april och 2 maj 2026 blev årsredovisningens datering 2 maj. Den lokala kontrollen gav varning 1232 och godkände underlaget. `ixbrl/build-input.ts` 285–310 och 400 använder senaste underskrift. K2-PDF gör samma beräkning på 242–246 och 422. I ett separat prov godkände årsredovisningens förkontroll ett intyg daterat 1 april för stämman den 20 maj. I `arsredovisning/preflight.ts` 299–310 krävs ett angivet intygsdatum. Ordningsföljden prövas inte där.

PDF använder registrerat intygsdatum på rad 463. iXBRL använder genereringsdagen i ett fält avsett för senare elektroniskt undertecknande, se `ixbrl/document/k2-document.ts` 251–253. Den slutliga tidpunkten efter extern signering har inte verifierats.

**Rättning och omprov.** Ange årsredovisningens faktiska datering separat enligt ÅRL 2 kap. 7 § och visa varje persons underskriftsdag. Prova olika dagar, svenska midnattsskiften och intyg före stämman. Kontrollera samtliga styrelseledamöter och eventuell VD mot aktuell sammansättning. Förkontrollen på 227–255 granskar registrerade förfrågningar och ger en varning vid negativ registerträff. Ett godkänt resultat bevisar därför inte att alla obligatoriska personer finns med. Verifiera det undertecknade originalet och kopplingen till exakt handling separat.

## Vad kunden faktiskt kan hämta

I `app/(dashboard)/bookkeeping/year-end/arsredovisning/page.tsx` 1598–1617 finns villkorad nedladdning av iXBRL och en extern länk till Bolagsverket. Komponenten `components/bokslut/DigitalInlamning.tsx` har en separat förmedlingsväg. Någon montering av denna komponent hittades inte i appkoden. Varken aktivering i drift eller lyckad inlämning är visad.

K2 använder årsredovisnings- och intygstaxonomi i `ixbrl/taxonomy/entry-points.ts` 39–51. Prova separat fall med revisionsberättelse och kontrollera mottagen komplett uppsättning när revisor finns. K3 avvisades i provet av `ixbrl/build-input.ts` 91–96. Även färdigställandet blockerar K3 i `arsredovisning/version-service.ts` 144–157. K3-utkast är därför inte belägg för en komplett slutleverans. Visa användaren begränsningen före betalning.

## Återskapa

Fem av fem lokala prov återgav de beskrivna beteendena. Ett godkänt bevisprov betyder att beteendet har reproducerats. Databasläsning och signaturkällor simulerades. PDF, textutdrag, rapportmodell, iXBRL och förkontroller kördes med projektets kod. Följande körs i en isolerad kopia med Vitest, pdftotext och PostgreSQL 17 på sökvägen. Databasprovet startar ett eget lokalt kluster med enbart Unix-socket.

```sh
cp tests/audit/ars-digital.test.ts.txt lib/bokslut/arsredovisning/__tests__/ars-digital.test.ts
node_modules/.bin/vitest run --project unit ars-digital.test.ts
bash tests/audit/ars-digital-status.sh
```
