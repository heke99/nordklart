# Omgång 162 – rollkontroll i byråns kundlista

F17 och F70 är fortsatt delvis åtgärdade. Alla 4 000 läsningar klarade innehållskontrollerna. Vid 250 samtidiga kundlistor tog databasfrågorna tillsammans 32 procent kortare tid men användarnas väntetid förbättrades inte. Ingen av de 16 kundlistmätningarna nådde målet p95 högst två sekunder.

## Ändring och omprov

[Migrering 602](../../../supabase/migrations/20261231142500_agency_directory_role_initplan.sql) låter PostgreSQL avgöra administratörsrollen en gång per frågedel. Medlemskap och urval av kundbolag kontrolleras fortsatt för varje rad. [Databastestet](../../../tests/pg/agency-list-change.pg.test.ts) saknade förväntad InitPlan före ändringen. Efteråt kontrollerades även tilldelning och återkallelse inom samma transaktion och borttaget byråmedlemskap.

På PostgreSQL 17 jämfördes 12 par före och efter med samma 100 kundbolag. Resultaten stämde överens. Medianen för historik sjönk från 9,131 till 1,369 ms, för antal från 10,634 till 0,870 ms och för aktiv kundlista från 136,182 till 116,819 ms. Kolumnen rollkontroller räknar separata InitPlan-körningar. Noll före ändringen betyder att kontrollen låg i radvillkoret. För antal avser rader det räknade antalet.

## Belastning

Två tillfälliga Vercel-maskiner i Frankfurt hade vardera fyra virtuella processorer och 8 GB minne. Appmaskinen körde 7f20aafa med Node 24, Next 16.3.2, PostgreSQL 18, Auth 2.177.0 och PostgREST 12.2.12. Testdatabasen hade 100 kundkopplingar och 100 121 verifikationer. 250 inloggade konsulter användes genom hela provet. Efteråt hade alla 250 samt ägaren fortfarande Testbolag A aktivt.

Efter 601 migreringar växlade samma databas mellan A (tidigare uttryck) och B (602) i ordningen ABBAABBA. A använde samma definitioner som B med de två rollanropen direkt i villkoren. Varje fas började med 250 kundlistor och fortsatte med 50 vardera av kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer. Inga samtidiga bokföringar. En separat maskin startade uppdrag via en kö. Inloggning, HTTP-anrop och kontroll av innehållet skedde på appmaskinen. Styrningen inkluderar kö och svar till lastgeneratorn. Överföring av hela sidor till extern webbläsare återstår.

Medianer av fyra fasvärden per variant, inklusive första fasen. Tider i ms. SQL är summerad exekveringstid från pg_stat_statements för de två kundfrågorna per steg. De fem raderna i ett blandat steg delar samma databasvärden.

| Kundbolag | Variant | SQL-anrop | SQL totalt | Blockträffar | HTTP p50 | HTTP p95 | Styrning p95 |
|---|---|---:|---:|---:|---:|---:|---:|
| 250 | A | 500 | 5 806 | 707 000 | 3 765 | 6 774 | 6 937,5 |
| 250 | B | 500 | 3 968 | 608 000 | 3 981 | 6 947,5 | 7 263 |
| 50 av 250 | A | 100 | 1 059,5 | 141 400 | 1 407,5 | 2 175 | 2 357,5 |
| 50 av 250 | B | 100 | 744,5 | 121 600 | 1 330 | 2 299,5 | 2 504,5 |

Första fasen A hade p95 7 945 ms för 250 kundlistor. Utan den var medianen för A 6 622 ms. De uppmätta intervallen överlappar och fyra faser per variant räcker inte för att tillskriva ändringen en säker försämring. Mät härnäst tid för meny, övriga anrop och rendering separat. Upprepa med samtidiga skrivningar och extern webbläsare innan fynden stängs.

Kör `python3 tests/audit/agency-role.py` för att kontrollera [SQL-par](underlag/byra-roll-sql-162.tsv), [app](underlag/byra-roll-app-162.tsv) och [styrning](underlag/byra-roll-styrning-162.tsv). Båda testmaskinerna stoppades. Inga produktionsändringar, skarpa betalningar eller inlämningar.

## Samlad verifiering

30 PostgreSQL-test i sju filer och 13 test av belastningsverktygen godkända. Typkontroll, migreringskontroller, ESLint och verifiering av mätserier godkända.
