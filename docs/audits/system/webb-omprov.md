# F07 och F09 – webbprov i Chromium den 29 december 2026

Urvalet är de 120 kombinationer av roll och sökväg där den ursprungliga [webbgranskningen](underlag/webb.tsv) hade ett numeriskt axe-resultat. Samma adress kan ha olika innehåll för ägare, läsare, administratör, nya användare och publika besökare. Varje kombination räknas en gång även vid flera regelträffar. [Provinstruktion](../../../tests/audit/f07.md).

## Jämförelse

- I den ursprungliga granskningen hade 92 av 120 fall minst en träff.
- På [e720a10](underlag/f07-e720a10.tsv) hade 90 av 120 fall träffar. 89 gällde kontrast. Bland de övriga regeltyperna fanns knappar och länkar utan namn, fält utan etikett och ogiltiga ARIA-värden. Alla 26 publika fall var utan träff.
- Ett bygge med gammal kompilerad färg uteslöts. Den ljusa statusfärgen hade 34 procent ljushet trots 30 i källan. I en separat byggkopia flyttades den gamla byggkatalogen undan och Turbopacks filsystemscache för bygge stängdes av. Verktyget kontrollerar nu båda temanas kompilerade värden före provet. Orsaken till avvikelsen är inte fastställd. Projektets ordinarie byggkonfiguration är oförändrad.
- På [185321a](underlag/f07-185321a.tsv) öppnades samtliga 120 på förväntad sökväg med HTTP 200, utan uppmätt överbredd eller skriptfel. 119 saknade axe-träffar. Administratörens `/platform/skatteverket` hade 11 noder med otillräcklig kontrast. Färgen ändrades i `app/(dashboard)/platform/skatteverket/page.tsx` efter detta prov.

## Avgränsning

116 fall kunde mätas utan registrerat HTTP-fel. Fyra fall hade HTTP 503 i anrop från sidan. `/transactions` och `/skattekonto` hämtar skattekontohändelser, `/reports/vat-declaration` hämtar anslutningsstatus och `/salary/employees/new` hämtar kommuner till skattetabeller. I dessa vyer täcker provet bara det visade läget utan uppkopplade tjänster. Prova även med fyllda uppgifter i ansluten testmiljö. Manuell tangentbords- och skärmläsarkontroll kvarstår. Ett automatiskt prov av ett visat läge ger inget besked om alla dialoger och efterföljande steg.

## Riktat omprov på 1e3d650

[Resultatet för tolv fall](underlag/f07-1e3d650.tsv) omfattar administrationssidan, de fyra vyerna med HTTP 503 i delanrop, fem ekonomirapporter och översikten för två roller. Samtliga öppnades på rätt adress utan axe-träffar, överbredd eller skriptfel. De fyra tjänstefelen kvarstod. Övriga 108 fall kördes senast på 185321a.

I det syntetiska bolaget låg 100 000 verifikationer i föregående år och 121 i det aktuella. För översiktens resultatkort undviker vi nu att beräkna historiska balanskonton. Den vanliga resultatrapporten behåller sin egen läsning. Tiden till `DOMContentLoaded` för `/app` i millisekunder var följande.

| Roll | 185321a | 1e3d650 |
|---|---:|---:|
| Ägare | 35 173 | 19 615 |
| Läsare | 27 921 | 13 654 |

En observation per roll och bygge på delad maskin. Skillnaden kan påverkas av annan last och cache. Händelsen säger inget om när all data har laddats. För F09 krävs fortfarande upprepad lastmätning.
