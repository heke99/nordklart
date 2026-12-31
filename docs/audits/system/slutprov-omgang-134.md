# Bankgiro efter köp, svenska decimaltal och jämförelseåret

31 december 2026 · PR 31 · Å1, Å3 och Å4

## Å1 – tillgång efter köp och uppsägning

[PostgreSQL-provet](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) kör den signerade webhooken med lokala nycklar. Nio kombinationer täcker alla sex grundabonnemang och alla åtta tillägg. Första raden bygger på [testkassan i omgång 133](slutprov-omgang-133.md). Övriga åtta är syntetiska varianter. De använder [testpriserna](underlag/stripe-test-133.tsv) i den sparade offerten. Lokala grundversioner har delvis äldre priser och används här för att pröva funktioner och gränser.

| Basplan | Tillägg | Före köp | Med tillägg | Efter uppsägning av tillägget |
|---|---|---:|---:|---:|
| Företag Start | Bolagsanvändare | 1 | 2 | 1 |
| Företag Plus | Rådgivare | 2 | 3 | 2 |
| Företag Pro | Löneanställda | 25 | 30 | 25 |
| Byrå Start | Medarbetare | 2 | 3 | 2 |
| Byrå Plus | Kundbolag | 25 | 35 | 25 |
| Byrå Pro | Kundbolag | 100 | 110 | 100 |
| Företag Start | AI-assistent | Nej | Ja | Nej |
| Företag Plus | API-webhookar | Nej | Ja | Nej |
| Företag Start | Bankgiroansökan | Nej | Ja | Nej |

Upprepade köpbesked gav ingen extra rättighet. Efter avslutat grundabonnemang försvann bokföringsåtkomsten. I Bankgirofallet föll först antagandet att köp skulle öppna betalningar direkt. Databasens beslut var korrekt. Ansökan är tillgänglig medan betalningar inväntar leverantörens aktivering.

Faktureringssidan kunde ändå föreslå ett nytt köp och kassan saknade motsvarande kontroll. Båda använder nu företagets beslut för bankgiro.operations. Vid väntande aktivering länkar sidan till Bankgiro. Fem nya [kassaprov](../../../app/api/billing/checkout/__tests__/route.test.ts) föll före rättning och passerade efteråt. De prövar aktiv, väntande och avstängd tjänst, saknad behörighet samt databasfel. Befintliga prov för ny och återupptagen kassa omfattar nu också utgången och saknad rättighet.

Kontrollen gäller nya anrop till Nordklart. En redan utfärdad extern länk kan behöva stängas separat. Testet omfattar ingen aktivering hos bank eller betalningsleverantör. Direktleverans från Stripe, moms och fullständiga köp i isolerad installation återstår.

## Å3 – tangenttryckningar och beloppsgränser

Chromium kunde kasta kommatecknet vid inmatning. 2,99 medelanställda blev 299 och 3 000 000,01 kr blev 300 000 001 kr. Det kunde ändra besked om revision. Fälten bevarar nu inmatningen och accepterar komma, punkt och grupperade tusental med mellanslag. Ofullständiga eller tvetydiga tal och värden som förlorar precision ger felmeddelande. De kan inte ligga till grund för godkänt K2-besked eller nedladdad bedömning.

[Formulärprov](../../../tests/audit/formsars3/ui.py) vid 390 och 1 280 pixlar, Chromium med sv-SE och en-US samt [åtta köpfall](../../../lib/bokslut/arsredovisning/__tests__/framework-purchase-years.mjs) passerade. Tre nya schemaprov föll före rättningen. Jämför tidigare svar med originaluppgifterna. Historiska värden går inte att rätta automatiskt utifrån ett sparat heltal.

## Å4 – ingående avskrivningar och avyttring

En tillgång med anskaffningsvärde 1 000,50 kr och ackumulerad avskrivning 100,40 kr hade bokfört värde 900,10 kr. De utskrivna delarna gav 1 001 − 100 = 901 kr medan balansräkningen visade 900 kr. PDF och iXBRL förklarar nu differensen −1 kr på föregående balansdag. Provet skiljer 30 juni från 31 december även när tillgången har sålts och utgående värde är noll.

Fyra av fem nya [prov](../../../lib/bokslut/ixbrl/__tests__/amount-lines.test.ts) föll före rättning. Alla fem passerade efteråt. En verklig skillnad på ett öre stoppar slutversionen. Saknas exakt underlag eller föregående balansdag görs ingen uppskattning. Bevara signerade original och kontrollera en omgenererad version på nytt.

## Samlad verifiering

1018 riktade enhetstester och 172 PostgreSQL-tester i tio sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Nio kombinationer av basabonnemang och tillägg prövades med lokalt signerade besked. Inga skarpa betalningar, inlämningar eller produktionsändringar.
