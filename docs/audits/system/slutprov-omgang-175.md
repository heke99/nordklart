# Omgång 175 – svensk moms i Stripe-testkontot

31 december 2026 · Å1 · b0974a12

## Två olika datum

Säljaren uppger att Trafexa Nordic AB är momsregistrerat i Sverige från den 10 oktober 2026. [Stripe Tax Registrations](https://docs.stripe.com/api/tax/registrations/create) accepterar aktivering från aktuell eller framtida tid. Svensk standardregistrering med standardregler för beskattningsland aktiverades i Trafexas Stripe-testkonto den 31 december 2026 kl. 19.16.46 UTC. Efterföljande läsning bekräftade aktiv status i testläge. Ingen tidigare betalning räknades om. Detta ändrar varken Skatteverkets register eller Stripes produktionskonto.

## Resultat för svensk faktureringsadress

[Stripe Tax](underlag/stripe-tax-175.tsv) beräknade 25 procent på alla 15 testpriser, jämfört med [utan uppbörd före aktivering](underlag/stripe-tax-173.tsv). Samma syntetiska postnummer i Stockholm, samma belopp exklusive moms och samma produktkod txcd_10103001. Varje rad fick standard_rated. Alternativa prisplaner jämfördes i en beräkning. Inget köp gjordes.

| Produkt | Netto i kr | Moms i kr | Inklusive moms i kr |
|---|---:|---:|---:|
| Engångsköp | 2 495,00 | 623,75 | 3 118,75 |
| Företag Start | 799,00 | 199,75 | 998,75 |
| Företag Plus | 999,00 | 249,75 | 1 248,75 |
| Företag Pro | 1 399,00 | 349,75 | 1 748,75 |
| Byrå Start | 799,00 | 199,75 | 998,75 |
| Byrå Plus | 1 999,00 | 499,75 | 2 498,75 |
| Byrå Pro | 3 999,00 | 999,75 | 4 998,75 |

[20 separata fakturaförhandsvisningar](underlag/stripe-preview-175.tsv) med automatisk moms bekräftade de sex månadsabonnemangen och alla åtta tillägg med ett exemplar vardera. Vid 14 dagars provperiod var beloppet vid start 0 kr för alla sex grundabonnemang. Förhandsvisningarna skapade inga abonnemang eller betalningskrav. Kör `python3 tests/audit/stripe-tax.py` för kontroll mot [katalogen](underlag/stripe-test-133.tsv) och [kontrollbeloppen](underlag/moms-159.tsv).

## Återstående prov

Testkontot saknar webhookmottagare. Ingen separat Nordklart-installation med egen testdatabas och ansluten testkassa kunde bekräftas. Anslut Stripe i testläge, koppla testpriser i den isolerade databasen och konfigurera den signerade mottagaren på /api/stripe/webhook. Håll hemligheter i testmiljöns konfiguration. Använd nya kassor med automatisk moms och aktuell returlänk. Befintliga objekt utan automatisk moms börjar inte ta ut moms av registreringen ensam.

Kontrollera sedan [direktleverans och retur](slutprov-omgang-163.md) med köp från appen, faktura eller kvitto, rätt bolag och rätt period. Kontrollera produktklassificering mot avtalen före lansering. Inga produktionsändringar, skarpa betalningar eller inlämningar har gjorts.

## Samlad verifiering

Stripe Tax för 15 produkter och 20 fakturaförhandsvisningar verifierade med tests/audit/stripe-tax.py. Inga pengar har dragits.
