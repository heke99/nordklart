# Systemgranskning av Nordklart

**29 december 2026 · Produktversion 1b1bee5**

**Avvakta med godkännande av de berörda flödena.** I ett prov blev en kreditfaktura på 1 237 kr ett bokföringsförslag på 1 487 kr. I ett annat prov balanserade löneverifikationen, men bankkontot avvek med 800 kr från underlaget för utbetalning. Sådana fel kan passera en vanlig jämförelse av debet och kredit.

## Vad som har tillkommit

| Område | Nya poster | Varav P0 | Exempel på vad kunden kan möta |
|---|---:|---:|---|
| [Fakturor och moms](hel-belopp.md) | 14 | 8 | Rabatten vänds fel vid kredit. Fakturans PDF visar 275 kr i stället för 225 kr i moms vid skattesatsen 25 procent. |
| [Lön och AGI](hel-lon.md) | 9 | 5 | Lön tillgänglig i januari hamnar i december. Ett läsfel kan ge en arbetsgivardeklaration utan VAB-dagen. |
| [Köp och bokslut](hel-kop.md) | 7 | 0 | Året kunden valt kan försvinna. Ett felande paket räknas som två färdiga exporter. |
| [Knappar och länkar](hel-webb.md) | 8 | 0 | Obetalda visar även betalda. 100 EUR visas som 100 kr att få in trots kurs 11. |
| **Totalt** | **38** | **13** | **22 P1 och 3 P2** |

Samlat med [tidigare omgångar](samlat.md) finns **317 poster**. 78 är P0, 188 P1 och 49 P2. Två behöver utredas vidare. En post är en observation eller risk. Flera kan ha samma grundorsak. Bekräftelser av äldre fynd ingår i deras tidigare nummer. Underlaget visar inga konstaterade kundförluster.

## Ordning för rättning och omprov

1. **Säkra redan skapade underlag.** Stäm av kredit mot original per konto, motpart och momssats. Jämför nettolön per person med 1930 och utbetalningsurvalet. Jämför AGI med faktisk utbetalningsmånad. Rätta låsta poster genom spårbar vändning eller rättelse.
2. **Stoppa ofullständiga resultat.** Ett läsfel ska synas. Kräv ett komplett underlag före bokning, fil eller status Klar. Kör om efter ett avbrott och kontrollera att bara ett resultat skapats.
3. **Prova varje köpt år.** Kontrollera pris och aktivering för både engångsköp och abonnemang. Följ samma företag och period genom SIE, bokslut, årsredovisning, PDF, iXBRL och kvittens. Kontrollera även nästa öppna år och en misslyckad leverans.

## Vad driftkontrollen visade

Fyra skrivskyddade läsningar i Nordklarts Supabase-projekt den 29 december. [Frågor](../../../tests/audit/hel/recheck.sql) och [sammanräknade svar](underlag/hel-drift.json) finns i underlaget. Databasen bekräftade skrivskydd i varje transaktion.

- **Köp.** Alla sju aktiva katalogversioner i urvalet saknade prisreferens. Det gäller en engångsprodukt och sex abonnemangsversioner. Ingen extern betalning provades. Se Å1 och [köpgranskningen](ars-kop.md).
- **Kod och databas.** Alla tolv berörda tabeller fanns. Samtliga 36 tidigare identifierade fält saknades fortsatt under de namn koden frågar efter. Se F05, [driftkontrollen](produktion.md) och fliken Fält i Excel. Kartlägg rätt befintligt fält innan ett nytt skapas.
- **Bokföring.** 53 verifikationer med status posted eller reversed och 147 rader. Inga avvikelser i balans, minsta radantal, samtidiga positiva debet- och kreditbelopp på en rad, periodtillhörighet, nummer inom samma serie eller bakåtlänk för angiven vändning.
- **Bokslut.** Tre körningar, två med felkod och en med registrerat slutförande. Inga flaggade återställningsbehov. Ett stängt och ett låst år i respektive räknare. Inga rader för engångsåtkomst och inga projekt eller versioner för årsredovisning. Detta bekräftar tidigare begränsningar i Å2.
- **Förekomst.** Inga lönekörningar, matchade kreditlänkar eller öppna utländska fakturor enligt frågans urval. Därför kan vi inte fastställa kundpåverkan för L1, V2, M3 och M4 med dessa uppgifter.

## Teknik och provresultat

I den separata [testdatabasen](underlag/hel-bok.tsv) stämde 100 172 verifikationer och 300 503 rader i samma sex strukturkontroller. De styrda beloppsproven använder andra syntetiska exempel. De mäter vad koden föreslår och vad användaren får se. De visar inte att varje felaktigt förslag kan sparas i PostgreSQL.

**Kod och datum.** TypeScript och projektets kodkontroller passerade. Testkopian gav 6 575 godkända enhetstester, två överhoppade och ett fel. Nio godkända kommer från en extra kontrollkopia av PDF-testet. Originalet underkänner tecknet för sidbrytning från pdftotext. Med enbart flaggan `-nopgbrk` i kopian passerade samtliga nio. Se R6.

**PostgreSQL.** Vid nyinstallation fick vi 901 av 903 godkända i svensk tidszon. Efter uppgradering från 490 till 494 migreringar gick 903 av 903 igenom i UTC. Alla tio jämförda schemagrupper stämde. F08 återkom för bankdatum och engångsköp. Ett separat datumprov visar att 1 augusti och 1 januari förskjuts en dag bakåt när lokal midnatt görs om till UTC i testet. [Prov per fil](underlag/hel-postgres.tsv).

**Webb.** 352 mätningar över 176 kombinationer av vy och roll. 291 öppnade vyer, 43 omdirigeringar och 18 externa dokumentationsmål. Bland 15 331 kontroller fanns 13 036 länkar och 1 582 knappar. 9 477 postlänkar matchade rätt testdata. Av 183 tryck på reglage gav 181 direkt bekräftelse. Två flikval följdes upp separat. [Täckning och begränsningar](hel-metod.md).

Bedömningen täcker testade fall. Produktens kod, skarp data och betalinställningar är oförändrade. Inga riktiga bankfiler, köp, meddelanden eller inlämningar skickades. [Tidigare kontroll av årsredovisningens innehåll](arskontroll.md) och [fördjupningen](samlat.md) gäller samma kodversion. Förbindelsen med bank, Skatteverket och Bolagsverket samt fullständig regelefterlevnad återstår att bekräfta före godkännande.
