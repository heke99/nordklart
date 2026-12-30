# Omgång 110 · Regelval före köp och byte av regelverk

30 december 2026 · Programkod `f2484bfd` · [Återstående slutprov](slutprov.md) · [Regelunderlag](arskontroll.md)

## Å3 · Vad köparen kan kontrollera

- Vid planval kan ett aktiebolag göra en frivillig förhandsbedömning. Abonnemanget kan användas för andra uppgifter och flera år. Abonnemangskassan får därför bara planvalet.
- Båda köpflödena kan ge en textfil med företagsnamn, datum, köpform, preliminär K2-version, skäl, öppna frågor och revisionsbesked. Texten hämtas i webbläsaren. Den innehåller inga inmatade beloppsserier. Ett obesvarat revisionsval redovisas som oavgjort. Filen är varken ett köpbevis eller en färdig årsredovisning.
- Vid engångsköp av bokslut kontrollerar servern uppgifterna före betalning. På reservationen sparas periodens ID, datum och valet av färdigställande. Vid K2 sparas även version och revisionsbesked. Vid externt färdigställande är de två senare okända. De ekonomiska svaren behövs för beräkningen och ingår inte i det sparade beslutet eller i Stripe-anropet.
- Ett motsägelsefullt val ger 422. Ett ändrat beslut vid försök att återanvända en reservation ger 409 och ingen ny betalningslänk. En redan utlämnad länk stängs inte automatiskt. Äldre reservationer utan beslut kan återupptas efter avstämning. Kontrollen jämför slutsatsen och datumen, inte alla enskilda svar.
- I årsredovisningen fick äldre svar med version men utan sparat årsval tidigare stödja en slutversion efter byte av bolagets standard. Ett separat byte av årets regelverk kunde också ärva den gamla versionen. Nu krävs ny bekräftelse. Redigerbara utkast bevaras. En fristående textändring skriver inte tillbaka de tidigare regeluppgifterna.

## Omprov och avgränsningar

| Prov | Iakttagelse |
|---|---|
| Webbläsare · tests/audit/subscription-framework.mjs | Före rättningen saknades hämtningslänken. Vid omprov kontrollerades filinnehållet vid okänd revision, revision och hinder för K2. Ändrade datum och byte av beräkningsgrund prövades. |
| Kassans API · app/api/billing/checkout | 15 av de första 16 nya proven föll före rättning. Efter rättning godkändes 170 av 170 riktade prov inklusive återhämtning av betalningslänkar. Externa svar simulerades. |
| Årsredovisning · lib/bokslut/arsredovisning | Båda felen kunde först visas i fallerande test. Efter rättning godkändes 137 av 137 riktade prov, bland annat sparat årsval för 2025 och 2026. Databassvar och bokföring simulerades. |
| KÖP-6 · tests/pg/year-end-checkout-review.pg.test.ts | 5 av 5 prov i lokal PostgreSQL. Reservation skapad direkt i SQL. Båda K2-versionerna och externt färdigställande behöll sina beslut efter tappat svar, betalning, omleverans och återbetalningar. Utgången tid och misslyckad betalning gav inget köp. Händelserna simulerades. |

Proven täcker olika led var för sig. En obruten kedja med riktig testkassa och levererade händelser återstår. Å3 och KÖP-6 förblir delvis verifierade. För Å3 krävs även kontroll mot företagets underlag samt verifiering av revisorshandlingar och filkrav. K3 är ett utkast. Inga skarpa betalningar, inlämningar eller produktionsändringar genomfördes.

## Fördjupat omprov

Webbläsarprovet i `ebc73d46` passerade 8 av 8 kombinationer. Vid 390 och 1 280 pixlar prövades K2 och K3 som standard samt båda kombinationerna med motsatt regelverk sparat för 2025. För ett sparat K3-år krävdes externt färdigställande. För ett sparat K2-år bar det fångade engångsanropet rätt datum och svar om frivillig revisor. Vid abonnemang skickades endast planvalet. Alla anrop fångades lokalt.

Den första breda körningen med lokal Supabase-konfiguration gav 8 611 godkända och nio fallerande test. Klienten för Skatteverkets logg valde den konfigurerade tjänsteklienten framför provets klient. Detta gav extra anrop i den simulerade transporten och saknade rader i testloggen. Testerna i `c5184cc4` och `6f7ac4d0` ersätter nu tjänsteklienten uttryckligen. Båda filerna godkändes tillsammans med och utan lokal konfiguration, 9 av 9 i vardera körningen. Den andra breda körningen utan lokal tjänstekonfiguration startade efter första teständringen och pågick medan den andra gjordes. Ingen ändring av Skatteverkets produktionsklient.

## Samlad verifiering

Bygget av f2484bfd skapade 364 av 364 sidor och rutter. Typkontroll, ESLint och projektkontroller passerade. Vid omprov godkändes 8 620 av 8 620 enhetstester i 674 filer. Nio miljöberoende prov rättades och passerade med och utan lokal Supabase-konfiguration. Chromium klarade 8 av 8 fall. Fem riktade PostgreSQL-prov passerade. Ingen migrering ändrades. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Bygget varnade för saknad lokal konfiguration av bank- och AI-tjänster. Externa tjänster verifierades inte i denna körning.
