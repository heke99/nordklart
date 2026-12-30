# Från engångsköp eller abonnemang till rätt bokslut

Granskad version `1b1bee5`. [Provet i Chromium](../../../tests/audit/hel-kop.mjs) kör köpkortet, bokslutsöversikten, periodvalet, kontrollen och resultatsidan med syntetiska år. Next-navigering, åtkomst, HTTP-svar och databas är simulerade. Steg mellan kontroll och resultat ersattes i testet. Betalning stoppades efter att webbläsaren skickat periodvalet till en lokal testfunktion. Testet gäller när priset är publicerat, se [tidigare kontroll av pris och aktivering](ars-kop.md). Inget belopp drogs och ingen period stängdes i en databas.

### E1 · P1 · Kassa och bokslut väljer olika räkenskapsår

Med 2099 och 2024 i fallande ordning skickade **Köp bokslut** 2099 utan att användaren behövde göra ett aktivt val. När bara detta år returnerades för ett periodbundet köp visade guiden ”Du saknar rätt att skapa år eller så är engångsköpet inte aktivt.” Om även 2024 var tillgängligt ändrade guiden en uttrycklig direktlänk för 2099 till 2024 och visade kontrollerna för 2024. Detta belägger ett byte av arbetsår i gränssnittet. Ingen felaktig bokföring har observerats.

`app/(dashboard)/settings/billing/page.tsx` 126, 295 hämtar senaste året först. `components/billing/BillingActions.tsx` 54, 63–66, 128–136 förväljer det. `app/api/billing/checkout/route.ts` 134–152 hämtar enbart periodens id. `lib/year-end/period-access.ts` 215–225 ger normalt ingen rätt att skapa nya år vid ett redan periodbundet köp. `app/(dashboard)/bookkeeping/year-end/page.tsx` 110–158, 478–490 filtrerar bort pågående och framtida år.

**Omprov med svensk klocka.** Den 31 december 2026 kl. 00.30 doldes perioden som slutade samma dag. Med endast köpt period syntes meddelandet om saknad rätt. Med äldre valbart år vid abonnemang ersattes direktlänken med 2024. Kl. 01.05 syntes 2026 i engångsprovet. För ett brutet år som slutade den 30 juni fick vi samma skillnad kl. 01.30 respektive 02.05. Guiden jämför periodslut med UTC-datum på rad 113–115. Bestäm om året ska bli valbart på slutdagen eller efter dess utgång. Visa regeln i svensk tid och håll kvar uttryckligt vald period.

Kräv uttryckligt val före betalning. Visa när bokslutet kan genomföras och behåll det köpta året med rätt status. Byt aldrig en uttrycklig period utan att kunden väljer en ny. Prova aktivt köp, abonnemang, brutet år och sista dagen i svensk tid.

### E2 · P1 · Ett färdigt bokslut döljer valet av nästa år

Med ett stängt 2023 och öppet 2024 visade start utan period resultatet för 2023. Det fanns ingen periodväljare. Direktlänken med `?period=2024` visade däremot kontrollen och en väljare. Båda proven gav samma utfall med två tillåtna år för engångsköp och med abonnemang. Guiden ser endast periodlistan och flaggan för att skapa år.

`app/(dashboard)/year-end/page.tsx` 33, 59–60, 83–94 hämtar projekt utan period och länkar till guiden utan år. `app/(dashboard)/bookkeeping/year-end/page.tsx` 114–125, 199–207, 492–520 väljer äldsta året, går till resultat och döljer väljaren.

Behåll periodbyte efter avslut. Länka varje projekt till dess period och föreslå äldsta öppna år vid allmän start. Omprova från översikten och efter omladdning med flera avslutade och ett öppet år.

### E3 · P1 · Misslyckad kontroll visas som noll avvikelser

Med bekräftad tillgång via köp respektive abonnemang simulerades läsfel för projekt, kontroller och leveranser. I båda fallen visade översikten ”Inga bokslutsprojekt ännu”, **0 avvikelser** och **0 exportpaket**. Kortet för avvikelser får dessutom färgen för lyckad kontroll.

`app/(dashboard)/year-end/page.tsx` 31–53, 69–71, 94 skiljer åtkomstfel från avsaknad av köp men saknar motsvarande hantering för de tre andra svaren. Visa okänd status och möjlighet till nytt försök per kort. Prova ett läsfel i taget, alla tre tillsammans och lyckade svar med noll respektive faktiska avvikelser.

### E4 · P2 · Knappen Försök igen lämnar kvar ett inaktuellt fel

Periodlistan svarade först med HTTP 500. Klick på **Försök igen** gav HTTP 200 och kontrollen för 2024 visades samtidigt med den gamla felpanelen och knappen.

`app/(dashboard)/bookkeeping/year-end/page.tsx` 99–141, 469–475 sparar fel men nollställer dem inte efter lyckad hämtning. Rensa felet när aktuell förfrågan lyckas. Omprova 500 följt av 200 med både en och noll perioder.

### E5 · P2 · Slutfört bokslut fortsätter att hämta samma resultat

I ett öppet webbläsarfönster räknades två ytterligare anrop till `/year-end/runs` under 4,3 sekunder efter att sammanställningen för en slutförd körning visats. Ingen klickade. Svaren kom från simuleringen. Intervallet motsvarar cirka 30 anrop per minut för en aktiv flik. Verklig serverbelastning har inte uppmätts.

`app/(dashboard)/bookkeeping/year-end/page.tsx` 164–221 startar ett intervall även efter slutstatus. `app/api/bookkeeping/fiscal-periods/[id]/year-end/runs/route.ts` 35–95 läser då bland annat verifikationerna, nästa år, bekräftelsen och anropar avstämningen igen. Hämta status vid start och vid återkomst. Upprepa bara under pågående arbete. Omprova slutförd, pågående och felande körning med aktiv och dold flik. Kontrollera samtidigt att återupptaget arbete får rätt resultat.

### E6 · P1 · Ett stängt år utan läsbart resultat fastnar på första steget

Med en enda stängd period och två lyckade svar utan körningsresultat stod ”Steg 1/6: Kontroll” kvar. Guiden visade varken en fortsatt åtgärd, ett resultat eller en förklaring. Föregående prov med läsbart resultat för samma år visade slutsteget. Agentknappen utanför guiden ingick inte.

`app/api/bookkeeping/fiscal-periods/[id]/year-end/runs/route.ts` 47–55, 94–124 kan svara med `committedResult: null` om en körning saknas eller om till exempel läsningen av en verifikation misslyckas. `app/(dashboard)/bookkeeping/year-end/page.tsx` 254–261 avstår från förkontroll för stängt år och `components/bookkeeping/year-end/PreflightStep.tsx` 48–50 visar då inget.

Visa uttryckligen stängd period, skilj saknad körning från läsfel och erbjud återläsning eller byte av period. Omprova historiskt stängd period, ofullständigt underlag, läsfel och återhämtning utan ny bokföring.

### E7 · P1 · En PDF och en arkiverad SIE-fil blir två färdiga exportpaket

Simuleringen gav ett enda projekt med paketstatus `failed`, en genererad PDF och en arkiverad SIE-fil för samma projekt. Översikten visade både ”Exportpaket: Fel” vid projektet och **2 exportpaket** med texten ”Redo att lämnas vidare”. Testet tillämpade komponentens eget statusfilter på de två provraderna. Det visar en felräkning när sådana poster finns. Ingen faktisk leverans eller arkivering gjordes.

`app/(dashboard)/year-end/page.tsx` 43, 71, 90 räknar enskilda dokument. `supabase/migrations/20260624121000_nordklart_products_entitlements_year_end_bankgiro_api.sql` 191–201 skiljer dokumenttyperna åt. Paketets status ligger på projektet enligt `supabase/migrations/20260626120000_nordklart_batch_8_11_yearend_tax_bankgiro_api.sql` 18–19.

Räkna färdiga paket på projektnivå och redovisa dokumentantal separat. Omprova ett felande, ett pågående och ett färdigt projekt med flera dokumentversioner. Endast ett paket ska visas som färdigt.

## Upprepning och avgränsning

Kör `node tests/audit/hel-kop.mjs` från projektroten med projektets utvecklingsberoenden samt beroendena i `tests/audit` installerade. Verktyget använder `/usr/bin/chromium` eller sökvägen i `CHROMIUM`. Godkända kontroller i detta verktyg betyder att fynden kunde upprepas. Ändra förväntningarna till önskat beteende vid rättning.

Dessutom passerade **231 av 231 befintliga enhetstester i 12 filer**. De omfattar bland annat SIE-tolkning och import, kontokoppling, köpt period, abonnemang, periodlista och kassa. De överlappar projektets samlade tester. Det här urvalet kördes med följande kommando i Bash.

```bash
./node_modules/.bin/vitest run --maxWorkers=1 \
  lib/import/__tests__/{access,sie-parser,sie-ksumma,sie-import,sie-import-derived-ib,sie-import-coverage,sie-import.account-names,sie-status}.test.ts \
  app/api/import/sie/mappings/__tests__/route.test.ts app/api/billing/checkout/__tests__/route.test.ts \
  app/api/bookkeeping/fiscal-periods/__tests__/route.test.ts lib/year-end/__tests__/period-access.test.ts
```

SIE-koden jämför filens exakta start och slut med räkenskapsåret i `lib/import/access.ts` 281–307. Vid ersättning kräver `app/api/import/sie/execute/route.ts` 184–207 dessutom samma intervall som tidigare import. Prova före release med en faktisk testbetalning, brutet år, korrigerad fil, omstart, färdigt bokslut, förnyelse, återbetalning och återköp. De tidigare [betalningsproven](djup-kop.md) gäller fortfarande som separat underlag.
