# Betalningsrättelser och makulering av leverantörsfakturor

Båda rutterna använder `withRouteContext` med `requireWrite`. De hämtar användare och företag från den inloggade kontexten. De privilegierade anropen är begränsade till varsin databasfunktion i `20261229124000_payment_corrections.sql`.

- `app/api/bookkeeping/fix-cash-mismatch/route.ts` läser verifikationer, fakturor och betalningar med användarens klient och företagsfilter. En begärd betalning måste ingå i urvalet. Funktionen låser betalningen och kontrollerar företag, faktura, verifikation och eventuell bankrad före rättelsen.
- `app/api/supplier-invoices/[id]/cancel/route.ts` läser registreringen med användarens klient och matchar företag, faktura, status och verifikations-id. Funktionen låser fakturan och kontrollerar registreringen igen. Betalda, krediterade och ändrade fakturor avvisas.

Båda funktionerna kräver tjänsterollen. Före första bokning kontrollerar `reverse_journal_entry_v2` aktörens skrivrätt via `resolve_company_access_for_user`. Verifikationsraderna väljs via den låsta företagsbundna verifikationen. Fel återställer hela rättelsen. Lokala regressionstester finns i `tests/pg/payment-corrections.pg.test.ts` och respektive rutts tester.

## Avyttring av tillgång

`lib/bokslut/assets/commit-asset-disposal.ts` används efter att avyttringsrutten kontrollerat skrivrätt och tjänsten läst tillgången och bokförda avskrivningar via användarens företagsavgränsade klient. Journalrader och belopp byggs på servern. Enbart RPC-anropet använder tjänstebehörighet. `commit_asset_disposal` kontrollerar aktörens aktuella skrivrätt med `resolve_company_access_for_user`, låser perioden och företagets tillgång, jämför version och avskrivningar samt bokför och markerar avyttringen i en transaktion.
