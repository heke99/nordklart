# Säljarens momsnummer och kontrollbelopp

31 december 2026 · Å1 · Trafexa Nordic AB

**EU-kommissionens VIES bekräftade SE556855488401 för Trafexa Nordic AB den 31 december 2026 kl. 13.13 UTC.** Både namn och nummer stämde med [Nordklarts säljaruppgifter](../../../lib/branding/legal-identity.ts). [Svarsutdraget](underlag/vies-159.json) innehåller kontrolltid och de jämförda fälten. Adressen har utelämnats. [Ny kontroll hos VIES](https://ec.europa.eu/taxation_customs/vies/rest-api/ms/SE/vat/556855488401) ger nuläget vid frågetillfället. Svaret gäller registrering för EU-handel. Det fastställer varken historisk registreringsperiod, skattesats för en viss leverans eller konfiguration i Stripe.

## Svensk företagskund

Vi prövar en svensk säljare och en beskattningsbar kund som köper för verksamheten vid sitt svenska säte. Vi utgår från en skattepliktig standardtjänst som omfattas av huvudregeln och säljs utan rabatt, kundsaldo eller delperiod. [Mervärdesskattelagen (2023:200)](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/) anger beskattningsland i 6 kap. 33 §, generell skatteplikt i 10 kap. 2 § och normalskattesatsen 25 procent i 9 kap. 2 §. Se även [Skatteverkets vägledning](https://www.skatteverket.se/foretag/moms/saljavarorochtjanster/momssatserochundantagfranmoms.4.58d555751259e4d66168000409.html). Andra köparländer, etableringsställen, kundtyper och undantag kräver egen bedömning.

[Prisvillkoren](../../../app/(public)/prisvillkor/page.tsx) anger pris exklusive moms om inget annat sägs. [Kontrolltabellen](underlag/moms-159.tsv) visar ören för alla 15 planer. För varje ordinarie pris i [testkatalogen](underlag/stripe-test-133.tsv) delas nettot med fyra och momsen adderas. Alla belopp går jämnt upp i ören. Sju huvudpriser stämmer även med [tidigare databasjämförelse](underlag/stripe-test-121.tsv).

| Exempel | Netto | Moms | Att betala |
|---|---:|---:|---:|
| Bokslut och årsredovisning som engångsköp | 2 495,00 kr | 623,75 kr | 3 118,75 kr |
| Företag Start efter provtid | 799,00 kr | 199,75 kr | 998,75 kr |
| Extra företagsanvändare | 79,00 kr | 19,75 kr | 98,75 kr |

Samtliga 14 månadspriser utan provtid gav tidigare en förhandsvisning med enbart nettot och `not_collecting`. De sex kostnadsfria provstarterna gav väntade noll kronor. Streck för engångsköpet betyder att det saknades en motsvarande fakturaförhandsvisning. [Provet av den första fakturan](slutprov-omgang-158.md) använde syntetisk moms.

## Vad som återstår för Å1

[Stripes kodlista](https://docs.stripe.com/tax/tax-codes) beskriver testprodukternas `txcd_10103001` som standardiserad molnprogramvara för företag (SaaS). Kontots tidigare [standardkod](slutprov-omgang-106.md) `txcd_10102000` avser en plattform för att utveckla och köra program (PaaS). Kontrollera särskilt om engångsköpet och tilläggen endast ger tillgång till programvara eller även innehåller andra avtalade tjänster. Bekräfta kod per produkt, registreringens giltighet vid leverans och skatteinställning i separat testkonto.

Betala därefter endast i isolerat testläge. Jämför varje köp med avtalet och kontrolltabellen när förutsättningarna ovan gäller. Kontrollera rätt skatt, kvitto eller faktura, direkt webhook, åtkomst och retur. Behåll Å1 öppen tills dessa prov är belagda. Ingen ändring har gjorts i Stripe, Supabase eller produktionsmiljöerna.

## Samlad verifiering

VIES, mervärdesskattelagen, Skatteverkets vägledning och Stripes kodlista kontrollerade. 15 kontrollbelopp omräknade med heltalsören och decimaler. Sju huvudpriser jämförda mot tidigare underlag. Inga betalningar eller inlämningar.
