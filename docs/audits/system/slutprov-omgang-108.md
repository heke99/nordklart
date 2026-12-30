# Omgång 108 · Tilläggsköp, återöppning, K2 och flerårsöversikt

30 december 2026. Kod i `e38d5894`. Lokala prov med syntetiska bolag. Inga skarpa betalningar, inlämningar eller ändringar i produktion.

## Å1 och KÖP-6 · Tillägg nära periodslut

När det återstod mindre än 30 minuter kunde en ny betalningslänk få längre giltighet än basabonnemanget. Dessutom kunde leverantörens standardtid vid drygt ett dygn kvar ge en för lång länk om svaret dröjde.

- När slutdatumet är känt sätter kassan ett uttryckligt tak vid det tidigaste av periodslut och 24 timmar. En ny länk måste rymma minst 30 minuter i hela sekunder. Annars visas hur kunden kan försöka igen efter förnyelse.
- En redan utfärdad länk som ryms inom perioden kan fortfarande återanvändas sista minuten. Vid ett nytt försök kontrolleras även den giltighetstid Stripe faktiskt uppger. En länk som sträcker sig för långt kan stängas efter att kassan kontrollerat rätt köpare, reservation, basabonnemang och betalstatus.
- 16 testfall föll före den första rättningen och ytterligare fyra vid prov av bland annat 24 timmar plus en sekund och två sekunders fördröjning. Efter rättning passerade 316 riktade prov. Se `lib/billing/__tests__/stripe.test.ts`, `lib/billing/__tests__/checkout-recovery.test.ts` och `app/api/billing/checkout/__tests__/route.test.ts`.

[Stripe anger 30 minuter till 24 timmar för expires_at](https://docs.stripe.com/api/checkout/sessions/create#create_checkout_session-expires_at). Transporttiden kan fortfarande göra att Stripe nekar en begäran exakt vid minimigränsen. Tidigare utfärdade länkar utan nytt försök stängs inte automatiskt av ändringen. Proven använde simulerade svar. De ersätter inte prov av moms, betalning, återbetalning och sena händelser på ett separat testkonto. Se [senaste läsning från Stripe](slutprov-omgang-106.md).

## Å2 · Stängning och återöppning

Ett tappat svar kan inträffa efter att bokslutet har sparats. Tjänsten kontrollerar då resultatet för samma körningsnyckel. Ett fel vid läsning av perioden ska inte visas som ett saknat år. En tom kvittens från felloggen ger besked om att det inte gick att bekräfta att felet sparats. Vid en föråldrad förhandsgranskning kan användaren gå tillbaka och skapa en ny.

För ny begäran kontrolleras ID, HTTP-status och beslut. En konflikt utan kvittens ska behålla det ifyllda formuläret. Endast ett godkännandesvar för samma begäran med status reopened och HTTP 200 får visas som lyckad återöppning. Ett bekräftat misslyckande visas på rätt rad, där godkännandeknappen tas bort.

- Tio prov föll före rättning. 110 riktade prov i elva filer passerade därefter. Vid uppföljning av årsredovisningens gränssnitt passerade 24 prov i tre filer. Sviterna överlappar.
- I den isolerade PostgreSQL-miljön passerade 19 prov i `tests/pg/account-period-sums.pg.test.ts` och `lib/core/bookkeeping/__tests__/year-end-readiness-reconciliation.pg.test.ts`. Det nya provet läser kvittens, begäran, räkenskapsår och återföring i samma testtransaktion. Testmiljön återställer transaktionen efter kontroll.
- När bokslutsposten skapades via bokslutets bokföringsfunktion blev återföringen bokförd, begäran återöppnad och båda låsflaggorna falska. Vid en avsiktligt felställd räknare kolliderade verifikationsnumret. Databasen sparade misslyckandet med SQLSTATE 23505, behöll stängning och lås samt lämnade den ursprungliga bokslutsverifikationen kopplad till perioden.

Det konstgjorda räknarfelet förklarar inte de två historiska stoppen. De behöver fortfarande stämmas av mot dåvarande bokföring, versionslogg och förhandsgranskning.

Chromium-provet i `6dc9c41f` körde den verkliga årsredovisningssidan med simulerade svar. Vid HTTP 409 utan kvittens låg orsak, ändringar och ansvarig kvar. Ett nytt försök gav 201 och ett ID. Efter ett misslyckat godkännande med samma ID visades beslutet och knappen för godkännande försvann. Även 13 tidigare underskriftsfall passerade. Ingen underskrift skapades.

## Å3 · Koncernens gränsvärden före köp

Vi kontrollerade [årsredovisningslagen 1 kap. 3 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/) och [aktiebolagslagen 9 kap. 1 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/aktiebolagslag-2005551_sfs-2005-551/) i riksdagens lagtext. Tabellen visar de numeriska villkoren för det provade moderbolaget. Bedömningen omfattar även andra villkor, se [regler för årsredovisningen](plan-arsredovisning.md).

| Bedömning | Medelantal anställda | Balansomslutning | Nettoomsättning |
|---|---:|---:|---:|
| Koncernstorlek efter eliminering | över 50 | över 40 mkr | över 80 mkr |
| Koncernstorlek utan eliminering | över 50 | över 48 mkr | över 96 mkr |
| Revisionsprövning för privat aktiebolag | över 3 | över 1,5 mkr | över 3 mkr |

Fler än ett villkor ska vara uppfyllt. För varje sådant villkor ska gränsen ha överskridits under vart och ett av de två senaste räkenskapsåren. Revisionsprövningen av moderbolaget använder koncernens siffror med de elimineringar som aktiebolagslagen anger. Den har ingen motsvarande möjlighet att välja de högre gränserna för koncernstorlek. En registrerad revisor vid årets slut ger ett separat krav på revisionsberättelse.

**Före rättning** gav 10 anställda, 45 mkr i balansomslutning och 90 mkr i nettoomsättning efter eliminering båda åren ett K2-hinder. När användaren bytte till beräkning utan eliminering jämfördes de tidigare beloppen direkt med 48 respektive 96 mkr. Formuläret visade att K2 kunde användas utan nya bruttobelopp.

**Efter rättning** töms balansomslutning och nettoomsättning för båda åren vid metodbyte. Personalantal och separata belopp för revisionsprövningen ligger kvar. Användaren får förklaringen i formuläret. Bolag som själva är moderföretag i en underkoncern får en tydligare väg till rätt frågor.

`tests/audit/subscription-framework.mjs` provade det gemensamma formuläret före abonnemangsval och engångsköp i Chromium vid 390 och 1 280 pixlar. I engångsflödet var köpknappen spärrad tills uppgifterna kompletterats. K3-fallen och den separata, frivilliga K2-kontrollen före val av abonnemang passerade. Anrop fångades lokalt. Ett verkligt företag behöver fortfarande bekräfta vilka belopp som avser vilken beräkningsmetod. Äldre sparade bedömningar skrevs inte om.

## Å4 · Flerårsöversikt vid brutet år

Tio nya testfall föll före rättning. Nu passerar 187 riktade prov i 13 filer. I `lib/bokslut/arsredovisning/__tests__/overview-export.test.ts` lästes genererad PDF-text, digitala fakta och respektive års datum för fyra räkenskapsår från juli till juni.

- Tidigare försvann ett saknat äldre år i iXBRL. Ett overifierat år med känt datumintervall får nu stå kvar på rätt plats med texten Saknas i utkastet. Inga digitala nollvärden skapas för detta år. Den slutliga versionen stoppas. Ett verifierat nollbelopp i en annan kolumn behålls.
- Saknade, dubblerade, överlappande, omkastade eller ogiltiga periodintervall för år tre och fyra stoppar slutlig digital export.
- Vid noll tillgångar saknas meningsfull soliditet. Rapporten visar ett streck. Med negativt eget kapital på 100 kr, tillgångar på 1 600 kr och inga obeskattade reserver blir kvoten −6,25 procent. Med projektets avrundningsregel visas −6,3 procent. Avrundningsregeln är ett produktval.

Databas och signering var simulerade för dokumentproven. Arkiverade rapporter ändrades inte. Äldre beräkningar vid negativa avrundningsgränser kan behöva stämmas av. K3 är ett utkast och extern taxonomivalidering samt kontroll av varje företags uppgifter kvarstår.

## Samlad verifiering

Bygget av e38d5894 skapade 364 av 364 sidor och rutter. 8 592 av 8 592 enhetstester i 673 filer, typkontroll, ESLint och projektkontroller passerade. 19 av 19 riktade PostgreSQL-prov passerade. Ingen SQL-migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Chromium kontrollerade köpformulären och årsredovisningssidan, inklusive kvittensprovet i 6dc9c41f. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. Dessa integrationer prövades inte externt.
