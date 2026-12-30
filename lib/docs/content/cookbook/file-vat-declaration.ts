export const COOKBOOK_VAT_DECLARATION_MD = `# Compute and review a Swedish VAT declaration

Use \`GET /api/v1/companies/{companyId}/reports/vat-declaration\` to review VAT amounts from the company's posted ledger movements, including reversals. The report excludes current opening balances. This is a read-only calculation. Filing with Skatteverket and keeping the filing receipt are separate steps.

The examples use a key with \`reports:read\` in \`NORDKLART_API_KEY\` and the company's UUID in \`COMPANY_ID\`. Choose the reporting frequency registered for the company.

## Select the period

Every request needs \`period_type\`, \`year\` (2000–2100) and \`period\`. The start and end dates are inclusive.

| period_type | period | Date range |
| --- | --- | --- |
| monthly | 1–12 | Calendar month in the given year |
| quarterly | 1–4 | Calendar quarter in the given year |
| yearly | 1 | Selected fiscal year, or January–December if no ID is supplied |

For April 2026, use month 4.

\`\`\`bash
BASE="https://app.nordklart.se/api/v1/companies/$COMPANY_ID"
curl --fail-with-body "$BASE/reports/vat-declaration?period_type=monthly&year=2026&period=4" \\
  -H "Authorization: Bearer $NORDKLART_API_KEY"
\`\`\`

### Annual VAT and fiscal years

For annual VAT, first check the company's fiscal periods.

\`\`\`bash
curl --fail-with-body "$BASE/fiscal-periods" \\
  -H "Authorization: Bearer $NORDKLART_API_KEY"
\`\`\`

Find the entry in \`data.fiscal_periods\` by its \`period_start\` and \`period_end\`. Set \`FISCAL_PERIOD_ID\` to its \`id\`. Use the year in which that fiscal year **ends**. For 1 July 2025 through 30 June 2026, use 2026.

\`\`\`bash
curl --fail-with-body "$BASE/reports/vat-declaration?period_type=yearly&year=2026&period=1&fiscal_period_id=$FISCAL_PERIOD_ID" \\
  -H "Authorization: Bearer $NORDKLART_API_KEY"
\`\`\`

**Omitting \`fiscal_period_id\` always selects the calendar year.** In this example that would exclude July–December 2025 and include July–December 2026. Supply the ID for a non-calendar, shortened or extended fiscal year. Compare \`data.period.start\` and \`data.period.end\` with the registered reporting dates before using any figures.

A malformed ID, a mismatched end year or an ID on a monthly or quarterly request returns HTTP 400. An ID that the company cannot resolve returns HTTP 404. Check the selection before retrying. Dropping the ID changes the dates.

## Read the result

This abbreviated response shows an April sale of SEK 1,000 plus SEK 250 VAT and no deductible input VAT. The [Reports reference](/docs/api/reference/reports) shows the full response including \`breakdown\` and the entry counts.

\`\`\`json
{
  "data": {
    "period": { "type": "monthly", "year": 2026, "period": 4, "start": "2026-04-01", "end": "2026-04-30" },
    "rutor": { "ruta05": 1000, "ruta10": 250, "ruta48": 0, "ruta49": 250 },
    "reconciliation": {
      "gl_balances": { "2611": 250 },
      "unmapped_accounts": [],
      "eu_accounts_to_review": [],
      "rutor_match_gl": true
    }
  },
  "meta": { "request_id": "req_example", "api_version": "2026-05-12" }
}
\`\`\`

The numeric amounts are in SEK and can include öre. Box 49 is the sum of boxes 10–12, 30–32 and 60–62 less deductible VAT in box 48. A positive result is payable. A negative result indicates a refund.

## Review before filing

1. **Check completeness.** Drafts are excluded. Compare the ledger with the supporting documents and account for any corrections. The optional \`accounting_method\` parameter accepts \`accrual\` or \`cash\` for compatibility. It has no effect on the calculation because ledger posting dates already reflect the accounting method.
2. **Check the VAT accounts.** Compare \`reconciliation.gl_balances\` with the 26xx accounts. Investigate \`unmapped_accounts\` and \`eu_accounts_to_review\` if \`rutor_match_gl\` is false. A true value only means these checks raised no flags. Verify the tax rates, deductible share, supply dates and account assignments separately.
3. **Check EU trade.** The mapping puts goods on 3108 in box 35 and services on 3308 in box 39. Exported goods on 3105 go to box 36 and services on 3305 to box 40. Entries on 3107 or 3109 require separate review against the chart of accounts, invoices and the company's role in any triangular trade. The report leaves these amounts out of box 38. A zero there does not rule out a reporting obligation.
4. **Separate taxable bases from VAT.** Boxes 20–24 hold reverse-charge purchase bases. For example, an EU service purchase posted to 4535 contributes to box 21, the output VAT on 2614 to box 30, and deductible input VAT on 2645 to box 48. Boxes 30–32 split output VAT by rate. Import bases go in box 50 and import VAT in boxes 60–62.
5. **Check changes in rates.** For the 1 April 2026 transition from 12% to 6% for qualifying food, verify the applicable rate on each supply. The report reads the posted amounts on 2621 (box 11) and 2631 (box 12). It does not reclassify a sale from a delivery date or flag the wrong rate.

Resolve discrepancies and recompute the report before filing. Follow Skatteverket's current instructions for reporting amounts and retain the confirmation with your supporting records.
`
