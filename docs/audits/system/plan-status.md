# Genomförande av åtgärdsplanen

Arbetslogg från 29 december 2026 med start i `93ccfa7`. [Planens kriterier](plan.md) och [samtliga 317 observationer](plan-fynd.md) gäller fortfarande. Alla ID som saknas här är öppna. Ett lokalt omprov ger underlag för granskning. För avslut behövs också den oberoende kontroll och de slutbevis som anges i respektive arbete.

## Lokala rättningar och nästa kontroll

| ID | Ändring och bevis | Återstår |
|---|---|---|
| F01–02, F05 delvis, F41–43, F57, F114, F199–200 | Kundfält, momsvalidering, fakturainställningar, noll dagars betalningstid och förhandsgranskning. Se `customer-invoice-fields.pg.test.ts`, `customer-contract.test.ts` och v1-tester. | Jämför övriga schemaavvikelser och prova samma kund i webb, API, import och utskick. |
| F13, F84, F169, F193–198 | Personalkort, löneförval, bankkontroller, dubbletter och historik. Chromium vid 390 och 1280 px med simulerat API för F193, F195 och F196. Se `salary-form.mjs`, `employee-contract.test.ts`, `employee-bank.test.ts`. | Granska äldre anställningar utan identitetsreferens. Stäm av hel lönekörning, AGI och bankens filkontroll med testdata. |
| F10, F46–47 | Koppling mellan bankrad och bokning vid enskild och gemensam hantering. Riktade prov i PostgreSQL, inklusive `bulk-book-transactions.pg.test.ts`. | Vändning och nytt försök i hela användarflödet. |
| M1–4, M7–11, M13–14 | Kund- och leverantörskrediter, moms, rabatt, avrundning och minustecken i PDF. Se `credit-note.test.ts` och `supplier-invoice-entries.test.ts`. | Stäm av alla ingångar inklusive externa integrationer. |
| B4, F67 | Pröva lägsta värdet mot tillåtet 97-procentsalternativ. 100 000 i anskaffningsvärde och 60 000 i nettoförsäljningsvärde ger 60 000. Versionskontroll av inventering. 23 enhetsprov och 6 databasprov lokalt. | Kontrollera webbläsaren samt avgränsning av hela det tillåtna lagret. |
| B1–3 | `dispositions-approval.test.ts` jämför förslag och godkännande. Skatt 17 510 kr i båda stegen, fondtak 18 935 efter SLP 24 260. `k3-framework-dispositions.test.ts` kontrollerar bruttoredovisning i juridisk person. | Stäm av sparade äldre förslag före stängning och jämför huvudbok med årsredovisning. |
| B5, T4–6, T8 delvis | Gemensamt ingående fondsaldo, periodlängd och avräkning av bokförd löneskatt på 7533. Se `periodiseringsfond-service.test.ts` och `dispositions-approval.test.ts`. | Del av månad kräver bedömning. Kontrollera överskjutande bokad skatt och pensionsunderlag i deklarationen. |
| T1–3, T7, T9–10 | Förlustöverföring, ej granskade justeringar, läsfel, identitet och filnamn. Se `ink2/__tests__/release.test.ts` och `sru-generator.test.ts`. | Verifiera slutfil mot rätt års kontrollprogram och verkligt giltiga identiteter i testmiljö. |
| R6 | PDF-provet för K3 kontrollerar varje sida med sidbrytningar bevarade. | Läs igenom faktiska dokument för bägge regelverken. |
| F48–49, F99 | Rättelse med bevarade reskontralänkar och makulering av registrerad leverantörsfaktura. Fyra PostgreSQL-prov i `payment-corrections.pg.test.ts`. | Kontrollera historiska differenser separat, särskilt andra valutor och låsta perioder. |
| M5–6 | ROT och RUT utgår från arbetskostnad och faktisk moms. 1 000 + 250 kr ger 375 respektive 625 kr. Separata kontroller av delbetalning. | Formuläret stöder en köpare. Kontrollera ägande, faktiskt utrymme och ansökan separat. |
| L2–4, L6–7, F31 delvis | Gemensamt löneunderlag för bokning och förhandsvisning, historik och semester. 120 riktade prov och 19 efter avdragsändring. | Kontrollera avtal, kvittning, semesterlöneskuld och pensionsflöde. |
| F81–82 | En transaktion för projekt, justeringar och svar. Samma formulär, fält och källa ersätts tillsammans. Två sparningar av 125 kr ger 125 kr. Fel i svar återställer hela ändringen i `tax-declaration-save.pg.test.ts`. | Kontrollera befintliga dubbletter och tydliggör ersättningsregeln i klienter. |
| B6–7 | Samma beräkning i guide, API och MCP. R34 30 000, R42 70 000, R43 17 500 och R47 52 500. 54 riktade prov och Chromium i två skärmstorlekar. | Utkast för hela kalenderår 2025–26. Kontrollera R38–39, R44–46, villkor och fondhistorik före slutexport. B8 är öppet. |
| KÖP-1, KÖP-4–8, F85 | Åtkomst kontrolleras före köp. En reservation för parallella försök per företag och år. En utgången rätt kan ersättas. Avbruten retur ger ingen falsk betalstatus. Kontroll av arbetsyta vid planval. Se `period-checkout.pg.test.ts`, `checkout/__tests__/route.test.ts` och `registration-plan.test.ts`. | Verifiera avstämning av okända betalningsutfall i Stripe-testmiljö. Granska ändrade prisvillkor och leverans per företagsform. Priskopplingarna Å1 och start utan period KÖP-3 kvarstår. |
| E1–2, KÖP-2 | Aktivt val av avslutat räkenskapsår i köpflödet, behållet periodval och periodbundna rapportlänkar. 44 riktade prov inklusive XLSX. Chromium med simulerade API-svar för båda köpsätten. | Verifiera verklig inloggning och historiska slutversioner i arkiv. |
| X1–4 | Kontroll av jämförelser och anläggningsnot i båda formaten. Se `k2-integrity.test.ts`. | Kontrollera utfall med samtliga stämmovarianter och tillämplig taxonomiversion. |
| D1–4, F140 delvis | Beslutstext från stämman i iXBRL. Separat årsredovisningsdatum. Kontroll av fastställelse, intygsdatum och signering. Se `annual-decision.test.ts` och `tests/audit/annual-status-regression.sh`. Ett avslut utan registrering ger ingen registreringstid. | Stäm av historiskt felaktiga statusar och underskrifter. Kontrollera egen version vid rättning och externa myndighetsprov före skarp förmedling. |

## Driftgräns

Elva nya migreringar har lästs in lokalt i PostgreSQL 17 efter de 494 tidigare. Kontrollera historiska data och graderad utrullning före eventuell driftändring. Inga skarpa betalningar, inlämningar eller databasändringar ingår i denna körning. Se [bokslutsunderlaget](plan-bokslut.md) och [årsredovisningsunderlaget](plan-arsredovisning.md) för rättskällor och beloppsprov.
