# Databas, ekonomisk avstämning och återläsning

[Andra återläsningen, SIE och nya ekonomiprov](fortsatt.md) · Nedan följer grundprovet.

## Vad vi har jämfört

Tre lokala vägar med PostgreSQL 17.12 ger en referens för fortsatt jämförelse. Testmiljön använder testroller, pg_cron med avstängd jobbkörning och pgvector. Webbprovet har GoTrue 2.177.0, PostgREST 12.2.12 och en lokal gateway. Filförvaring, realtidsleverans och hanterad infrastruktur ingår inte. [Den senare produktionskontrollen](produktion.md) redovisar utfallet i drift.

| Väg | Resultat | Bevis |
|---|---|---|
| Tom installation | 494 SQL-filer kördes i ordning. Manuell psql lägger inga versionsrader i migreringsliggaren | [Referens](underlag/schema.txt) |
| Uppgradering | Först 490 filer, sedan de sista fyra med migreringsverktyget. 494 loggade och ingen väntande. Samtliga tio grupper matchade referensen | [Uppgraderat schema](underlag/schema-upgrade.txt) |
| Webbmiljö | Tom installation med riktig lokal Auth och återställda Auth-funktioner efter teststubbarna | [Webbschema](underlag/schema-web.txt) |
| Återläsning | pg_dump i anpassat format och pg_restore till en ny lokal instans med förskapade roller. Alla nio rader i kontrollutdraget matchade | [Före](underlag/quality.txt) · [Efter](underlag/restored.txt) |

Databasens `public` innehöll 4 390 kolumner, 1 881 integritetsvillkor, 323 funktioner/procedurer, 529 funktionsbehörigheter, 1 233 index, 746 policyer, 281 tabeller i RLS-inventeringen, 3 522 tabellbehörigheter, 337 egna triggers och 27 vyer. Antal och definitionsjämförelse säger inget om huruvida varje affärsregel är korrekt.

**Återläsningen kräver en extra kontroll.** Först matchade 5/10 grupper. Det återlästa klustrets standardsökväg saknade `extensions`. Med samma `search_path` i jämförelsesessionen matchade 9/10. Den sista skillnaden var hur parenteser grupperades mellan samma AND-villkor i `assets_use_percentages_check`, som var validerat i båda. Dokumentera databasinställningar och roller i återställningsrutinen. Kontrollera sökvägen från en ny anslutning och kör applikationsproven igen före godkänd återställning. [Direkt efter återläsning](underlag/schema-restored.txt) · [Med samma sökväg](underlag/schema-restored-path.txt).

Två villkor är deklarerade men ännu inte validerade mot historiska rader, `company_invitations_role_check` och `fiscal_period_end_last_of_month`. Kontrollera berörda rader innan eventuell separat validering. Detta i sig visar inget datafel.

## Oberoende facit före rättelse och inköp

Underlaget består av ett syntetiskt aktiebolag med faktureringsmetoden och ett separat testföretag med kontantmetoden. Beloppsprovet gäller aktiebolaget. Historiken lades in i satser. En manuell verifikation för 125 kr bokfördes via API med HTTP 200 och status `posted`, spår-ID `req_75ace04e-1945-4c9d-ae23-e5684c61b47c`. En sparad rad för referensen verifierades separat i SQL.

| Period | Verifikationer | 1930 debet | 3001 kredit | 2611 kredit | Tillgångar vid periodslut |
|---|---:|---:|---:|---:|---:|
| 2025 | 100 000 | 12 500 000 | 10 000 000 | 2 500 000 | 12 500 000 |
| 2026 | 121 | 15 125 | 12 100 | 3 025 | 12 515 125 |

Belopp i SEK. Varje grundverifikation är 125 kr på bank mot 100 kr intäkt och 25 kr utgående moms. Totalt 100 121 verifikationer, 300 363 rader och 12 515 125 kr på vardera sidan. [Kontrollfrågorna](../../../tests/audit/database.sql) hittade noll obalanser eller verifikationer med för få rader, noll dubbla nummer inom företag, period och serie samt noll rader utan huvudpost. Resultatrapport och balansrapport stämde för båda perioderna. 2026 ärver 12 500 000 kr i ingående balans. Det första försöket gjordes under pågående dataladdning och exkluderades. Omtesterna kördes efter avslutad laddning.

## K9 · Rättelse med storno

Ett nytt original på 125 kr bokfördes. Rättelsen till 250 kr skapade ett bokfört storno och en ny bokförd verifikation. Originalet fick status `reversed`. Kedjeanropet hittade båda relaterade posterna. Tre verifikationer gav netto 250 kr på 1930, 200 kr intäkt och 50 kr utgående moms. Resultatet 2026 steg från 12 100 till **12 300 kr** och tillgångarna till **12 515 375 kr**. Samtliga sex kontroller passerade.

## K2 · Leverantörsfaktura och två delbetalningar

Efter K9 registrerades kontorsmaterial för 100 kr plus 25 kr ingående moms. Fakturan attesterades. Efter betalning av 50 kr var status `partially_paid` och återstående belopp 75 kr. Efter 75 kr var status `paid` och rest 0. De tre verifikationerna gav netto −125 kr på 1930, 0 kr på 2440, +25 kr på 2641 och +100 kr på 6110. Årets resultat blev **12 200 kr**. Sex kontroller passerade. Detta var lokal bokföring av betalning. Ingen banköverföring utfördes.

[Alla steg och spår-ID:n](underlag/floden.tsv). Rättelse och inköp gjordes efter den återlästa ögonblicksbilden. Den fullständiga ekonomiska avstämningen återstår för bland annat kontantmetod, valuta, delkredit, skattekonto, löner, momsdeklaration och bokslutsdispositioner.

## Tionde omgången med indirekta fält och radkontroll

[Avstämningen av fält](underlag/tryck-schema.tsv) kopplar 69 tidigare kodreferenser och sex ytterligare referenser från formulär och skrivunderlag till 36 olika kombinationer av tabell och fält. Ingen av de 36 fanns vid läsning av den lokala katalogen i pgflow10. De tre tillkommande kombinationerna är `company_settings.bank_name`, `company_settings.preliminary_tax_monthly` och `invoices.ore_rounding`. De övriga tre nya referenserna pekar på redan kända fält. Varje rad anger fil, radnummer, möjliga fält att jämföra och ett förslag till omprov.

Kontrollera först aktiv kodväg och avsedd lagringsplats. Exempelvis kan en tidpunkt för validering ha en annan funktion än ett ja- eller nejvärde. Fältförslagen är inga beslut om migrering. Följ de verkliga felen vid [fakturainställningar och utkast](tryck.md) från förfrågan till lagring och omladdning. Bevara tidigare historik och kontrollera både tom installation och uppgradering om nya migrationer behövs. Ett saknat fält i labbet betyder inte automatiskt att motsvarande funktion fallerar i drift.

[Avstämning per verifikation, direkt summering av raderna och riktade kontroller](underlag/tryck-kontroll.txt) omfattar även äldre förprov i kopian. [Kontrollfrågorna](../../../tests/audit/continuation/presstrace.sql) jämför bland annat löneunderlag, uppgifter efter rensning, avgifter, utkast, bilagor och inställningar. Kontrollera även belopp och mottagare i själva betalfilen. Debet och kredit kan stämma trots fel i andra led.

## Ursprunglig plan för produktion

[Resultat för steg 1–3 och kvarstående prov](produktion.md). Steg 4 återstår.

1. Bekräfta rätt Supabase-projekt för den publicerade versionen. Läs versionsliggare och aggregerat schema med samma sökväg som referensen. Förklara varje skillnad innan någon migrationsplan fastställs.
2. Jämför först kund-, faktura-, bolags- och periodfälten i [fyndlistan](fynd.md). Kontrollera PostgREST-gränsen och vilken version som faktiskt betjänar anrop.
3. Kör avgränsade, skrivskyddade summeringar med tidsgräns och rätt företags- och periodurval. Kontrollera verifikationsbalans, årskedjor, reskontra och underlag utan att exportera personuppgifter. Läs befintlig statistik om väntetider, långsamma frågor och fel i jobb.
4. Jämför säkerhetskopieringens omfattning, senaste lyckade återläsningsprov, återställningstid och accepterad dataförlust. Öva faktisk återställning i separat miljö. Produktionsdata ska aldrig följa med rapporten.
