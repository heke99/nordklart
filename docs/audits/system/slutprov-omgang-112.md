# Omgång 112 · Kundbyte efter avbrott och väntetider

30 december 2026 · Programkod `c4645934` · Webbläsarprov `61fae2bb` · Mätunderlag `a27d1794` · [Slutprov](slutprov.md)

## F70 · Ett avbrutet svar kan dölja ett sparat val

Kundlistan visade tidigare ett tillfälligt fel och öppnade för ett nytt försök utan att kontrollera om valet redan sparats. Åtta riktade klientprov visade brister. I det tidigare bygget `e523c421` uteblev även den väntade kontrolläsningen i Chromium.

Efter ett osäkert utfall gör klienten nu högst en GET till `/api/company/selection` med separat tidsgräns på fem sekunder. Den svarar endast med användarens sparade preferens när åtkomsten är bekräftad. Den väljer aldrig ett annat bolag ur katalogen. Endast en bekräftad träff på det begärda bolaget ger navigering till arbetsytan. Ingen automatisk upprepning av POST. Vid fortsatt osäkerhet visas ett bestående meddelande i aktuell kundrad. Ett explicit avslag som HTTP 403 behandlas som avslag. En mycket sen skrivning efter kontrolläsningen kan fortfarande kräva manuell avstämning.

[Chromiumprovet](../../../tests/audit/extended/agency-switch-recovery.mjs) kördes vid 390 och 1 440 pixlar. Första testmetoden med återspelat anrop gav 403 och ersattes av avbrott i Chromium vid begäran eller svar. [Fyra godkända fall och två återställningar](underlag/avbrott-112.jsonl) med ordinarie klient, lokal server och lokal PostgreSQL.

- Före sparande låg föregående kund kvar. Exakt en skrivbegäran avbröts, en kontrolläsning gjordes och ingen navigering skedde. Efter sex sekunder fanns meddelandet kvar och ett nytt manuellt försök var möjligt.
- Efter sparande registrerades det nya bolaget i databasen innan Chromium släppte svaret. Klienten fick nätverksfel, läste tillbaka valet en gång och öppnade rätt kund en gång. Synligt namn och databasval kontrollerades. Båda användarna bytte sedan tillbaka.

## F17 och F70 · Samma läsbelastning i båda riktningarna

Syntetisk lokal miljö med 100 kundbolag och 250 konsulter. Två Chromium-fönster och 248 samtidiga läsare. I varje serie inväntades båda knapparna och en ny lässerie startades vid återbytet efter avslutad första lässerie. Tidigare [omgång 109](slutprov-omgang-109.md) startade bara en serie vid första klicket. Returtiderna är därför inte direkt jämförbara.

| Prov | Sparat och rätt bolag | Inom tre sekunder | Median för lyckade byten |
|---|---:|---:|---:|
| Första val utan lässerie | 2 av 2 | 2 av 2 | 1,94 s |
| Återbyte utan lässerie | 2 av 2 | 1 av 2 | 3,33 s |
| Första val med samtidiga läsare | 6 av 6 | 0 av 6 | 25,88 s |
| Återbyte med samtidiga läsare | 5 av 6 | 0 av 6 | 24,48 s |

[Samtliga 1 488 läsningar](underlag/byralast-112.tsv) klarade innehållskontrollerna. Kundlistans p95 låg mellan 20,48 och 29,27 sekunder i de sex lässerierna. [Elva lyckade byten](underlag/val-112.tsv) tog mellan 20,57 och 29,96 sekunder. [Jämförelse utan extra läsare](underlag/val-utan-last-112.tsv).

**Ett återbyte misslyckades.** I serie c på mobil gav den enda skrivningen HTTP 503 i sparsteget. Hanteraren registrerade 8 522 ms totalt, varav 5 747 ms i målbolagets åtkomstkontroll och 287 ms i sparsteget. [Misslyckat byte](underlag/val-112.failures.tsv) gav ingen navigering och knappen var tillgänglig igen. Provet avslutades med tidsgränsfel efter 90 sekunders väntan på navigering. 249 av 250 hade då ursprungsbolaget aktivt. En separat kontrolläsning efter lasten visade föregående kund. Ett nytt explicit byte via den lokala rutten och ny kontrolläsning gav HTTP 200. Därefter verifierades ursprungsbolaget för 250 av 250. Det senare försöket räknas inte som ett lyckat lastprov. Grundorsaken till 503 är inte fastställd.

### Var tiden gick

[Lokala mätpunkter](../../../tests/audit/local-http-timing.cjs) och [sammanställning](../../../tests/audit/agency-gateway.py) knyter sex sekventiella HTTP-anrop till respektive lyckat bolagsval. Först läses session, preferens och tidigare åtkomst, sedan session, målåtkomst och sparande. Inga adresser, personuppgifter eller identifierare sparas i mätserien.

För de elva lyckade POST-anropen gick sammanlagt 152 371 ms från mottagning i Node till påbörjat svar. Av detta låg 28 178 ms (18,5 procent) mellan att de sex interna anropen skapades och sändes, 120 541 ms (79,1 procent) från sändning till mottaget svar och 3 652 ms (2,4 procent) utanför dessa intervall. Det senare inkluderar bland annat tid mellan anrop. De två sessionsanropen stod tillsammans för 42,8 procent av POST-tiden, inklusive väntan före sändning. Tidsmåtten summerar individuella förlopp, även samtidiga.

Tiden efter sändning omfattar gateway, autentisering, databastjänster och schemaläggning. Ren SQL-tid kan inte utläsas. Lastgenerator och tjänster delade maskin. Nästa prov behöver en separat lastgenerator, synkroniserad mätning på mottagarsidan och en separat felkod för misslyckat sparande. Ingen åtkomstkontroll har tagits bort. F09, F17 och F70 är fortsatt öppna.

## Samlad verifiering

Bygget av c4645934 skapade 365 av 365 sidor och rutter. 8 656 av 8 656 enhetstester i 676 filer, typkontroll, ESLint och projektkontroller passerade. Fyra avbrottsfall i Chromium godkändes. Alla 1 488 samtidiga läsningar över sex serier godkändes för innehåll. 11 av 12 kundbyten under last lyckades och inget klarade tre sekunder. Ett återbyte gav 503. Alla 250 syntetiska användare återställdes efter ett separat nytt försök. Ingen migrering ändrades. Bank- och AI-tjänster saknade lokal konfiguration och verifierades inte. Inga produktionsändringar, skarpa betalningar eller inlämningar.
