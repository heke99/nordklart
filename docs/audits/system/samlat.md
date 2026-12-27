# Samlad granskning av Nordklart

**Avvakta med godkännande av berörda flöden.** Den 27 december 2026 omfattar registret 279 poster på produktversion 1b1bee5. Av dessa bedöms 65 stoppa användning av det berörda flödet. Den här fördjupningen tillför 27 observationer, varav tio stoppande. Flera observationer kan ha samma grundorsak.

## Fyra områden att kontrollera före nästa leverans

| Område | Nya poster | Varav P0 | Det viktigaste att rätta och prova |
|---|---:|---:|---|
| [Engångsköp och abonnemang](djup-kop.md) | 8 | 3 | Låt inte äldre besked ändra vunnen tvist eller redan betald faktura. Behåll tidigare plan tills ersättningen är bekräftad |
| [INK2 och deklarationsfil](djup-bok.md) | 10 | 5 | Läs tillbaka SRU från ZIP. Ett simulerat läsfel tog bort en godkänd justering på 25 000 kr trots exportklar status. Avbryt vid ofullständig läsning |
| [Årsredovisning och iXBRL](djup-digital.md) | 4 | 2 | Kräv att not och balans kan stämmas av och att även föregående år balanserar. I ett prov passerade 9 900 kr differens |
| [Kassaflöde](djup-kassa.md) | 5 | 0 | Prova beloppen per rad. Vid försäljning för 60 000 kr redovisades 40 000 kr som avyttring. Totalsumman stämde ändå |

**Prioritera även tidigare stopp.** Skydda mottagare och belopp i lönefiler, säkra att en betalning används exakt en gång och kontrollera redan sparade belopp innan rättning. Följ [de ursprungliga tio arbetena](atgarder.md) tillsammans med [årsgranskningen](arskontroll.md). Aktivera inte köp i självbetjäningen enbart genom att fylla i prisreferenser. Verifiera först att rätt plan, år och dokument levereras även när betalningsbesked försenas.

## Så räknas registret

| Underlag | Poster | P0 | P1 | P2 | Utred |
|---|---:|---:|---:|---:|---:|
| F01–219 med F26 uppdaterad | 219 | 47 | 129 | 43 | 0 |
| R1–6, [drift och kod](produktion.md) | 6 | 0 | 3 | 2 | 1 |
| Å1–6, KÖP-1–8, B1–9, D1–4 | 27 | 8 | 18 | 0 | 1 |
| BET-1–8, T1–10, X1–4, C1–5 | 27 | 10 | 16 | 1 | 0 |
| **Sammanlagt** | **279** | **65** | **166** | **46** | **2** |

Tidigare texter som använder Stoppa eller Kritisk har fått P0, Rätta eller Hög har fått P1. Övriga prioriteringar i årsöversikten och driftkontrollen är egna bedömningar. Å1 avser hindret för självbetjäningsköp vid mättillfället, vilket kan vara avsiktligt. Å2 och R5 kräver utredning. Å7 följer upp F26 och ingår där som P2 efter kontroll mot BAS och genererad fil. De 36 saknade fälten och 29 direkta skrivställena är separat bevisning. De räknas inte som ytterligare fynd. Äldre rapporter avser tidigare mättillfällen och kan innehålla åtgärdssteg som senare har utförts.

## Använd underlaget

Öppna Nordklart-fynd.html lokalt och välj 10 nya P0. För hela listan, rensa filtren och välj P0. I Excel finns status, ansvarig och omprov i Register, kontrollkrav i Stoppkrav samt bakgrund i Bevis. Filnamn och rader utgår från docs/audits/system. För varje rättning, dokumentera version, berörd period, utgångsvärden, förväntat facit samt utfall efter ny inläsning. Prova fel, omförsök och försenat svar. Stäng först efter oberoende omprov av berörda dokument och saldon.

De nya lokala proven använder syntetiska underlag. För vissa prov matades avsiktligt motstridiga uppgifter in. Testerna visar vad som går igenom kontrollerna. Ingen uppgift om drabbade kunder eller faktiska felinlämningar kan härledas ur dem. Inga nya produktionsfrågor ingår i denna omgång. Underlaget för drift är de tidigare skrivskyddade mätningarna. Verifiera gällande blankettår, redovisningsregler, signering, betalningar och myndighetskvittens i rätt testmiljö innan leverans.
