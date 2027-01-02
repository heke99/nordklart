# Stripe Billing – production setup

Nordklart keeps the commercial source of truth in Supabase. Stripe handles payment collection, Checkout, invoices and the customer portal. Nordklart reconciles the signed webhook with a saved checkout before activating a subscription, add-on or one-time purchase.

## Required environment variables

Set these in the environment that runs the Next.js application. Use separate test and live API keys, webhook signing secrets and price references.

```bash
STRIPE_SECRET_KEY=<api-secret-for-this-environment>
STRIPE_WEBHOOK_SECRET=<signing-secret-for-this-endpoint>
STRIPE_TAX_ENABLED=true
STRIPE_TAX_MODE=automatic
NEXT_PUBLIC_APP_URL=https://app.example.se
```

Checkout checks for a Stripe secret or restricted key, an endpoint signing secret and automatic tax before it reserves a purchase. The billing screen and the API use the same check. With incomplete settings the API returns HTTP 503. The integration status identifies the mode from the key format. It cannot verify delivery, the account, tax registration or a published price. Verify those separately with the isolated payment test below.

The following settings are optional.

```bash
# Pin Stripe API behaviour deliberately after verifying a new API version.
STRIPE_API_VERSION=

# Use a configured Stripe Billing Portal profile. Omit to use the account default.
STRIPE_BILLING_PORTAL_CONFIGURATION_ID=bpc_...
```

`NEXT_PUBLIC_APP_URL` may be replaced by `APP_URL` on server-only deployments. It must be a controlled public application URL. Checkout and portal return URLs never trust a browser-supplied `Origin` header.

## Stripe dashboard configuration

1. Register the webhook endpoint for the application.

   ```text
   https://<your-app-domain>/api/stripe/webhook
   ```

2. Store the signing secret from that endpoint as `STRIPE_WEBHOOK_SECRET`.

3. Select the following snapshot events in the same Stripe account and mode as Checkout. The handler reads the signed `data.object` payload.

   ```text
   checkout.session.completed
   checkout.session.async_payment_succeeded
   checkout.session.async_payment_failed
   checkout.session.expired
   customer.subscription.created
   customer.subscription.updated
   customer.subscription.paused
   customer.subscription.resumed
   customer.subscription.deleted
   invoice.finalized
   invoice.paid
   invoice.payment_failed
   invoice.marked_uncollectible
   invoice.voided
   refund.created
   refund.updated
   refund.failed
   charge.refund.updated
   charge.refunded
   charge.dispute.created
   charge.dispute.closed
   ```

   `checkout.session.completed` can arrive while payment is pending. Delayed methods require the later success or failure notification. `invoice.upcoming` is a preview and is ignored. The handler can also process invoice snapshots from `invoice.created` and `invoice.updated`.

4. Configure the Stripe Billing Portal for payment-method updates and invoice history. Keep plan changes and subscription cancellation disabled in the portal. Nordklart coordinates changes to the base plan with dependent add-ons such as Bankgiro.

5. In the Nordklart superadmin view, open **Planer, priser och åtkomst**, create or open a draft version, select **Synka Stripe**, then publish or schedule it. A published plan version remains immutable; create a new version for every price or feature change.

## Operational rules

- Do not set `stripe_price_id` manually in the database.
- Do not activate customer access manually after a payment. Investigate the webhook log if the activation is missing.
- `Complimentary Full Access` does not include Bankgiro. Use the separate `Complimentary Bankgiro` grant only after an explicit decision.
- Bankgiro operations require both commercial access and a fully provisioned provider account.
- A `past_due` subscription is allowed only through its stored grace window. Once the grace window ends, feature access is denied by the database resolver.
- The Vercel cron route `/api/commerce/activate-scheduled-prices/cron` promotes due scheduled plan versions every five minutes. It is protected by `CRON_SECRET` through the common cron guard.
- Review failed events in `stripe_webhook_events`. Correct the cause and resend the original event from Stripe.

## Invoice and refund reconciliation

An individual `refund.*` or `charge.refund.updated` carries a refund ID, status and amount. Only successful refunds contribute to the balance. `charge.refunded` carries the cumulative `amount_refunded` on the charge. Adding those notifications together would count the same money twice. A partial refund retains one-time access. A full refund revokes it. Disputes are tracked separately.

Use the Checkout session, PaymentIntent and charge to identify the purchase. A single Stripe customer can own a subscription and a one-time purchase for the same fiscal period. If no matching purchase is available, the handler can identify a subscription through the charge's invoice or a single confirmed paid invoice allocation for that PaymentIntent. Missing or ambiguous allocations require reconciliation and retry.

In `stripe_invoice_records`, verify `stripe_invoice_id`, `company_id`, `stripe_customer_id` and `stripe_subscription_id`. A later matching invoice event can supply a missing subscription reference. A known one-time invoice or a conflicting association requires investigation. After confirming the linkage, resend the failed event from Stripe. For a confirmed subscription invoice, refund and dispute notifications are marked `ignored`. The app does not maintain a subscription refund balance. Verify that credit in Stripe. Invoice totals may differ from the amount charged after customer credits.

## First verification in test mode

1. Use an isolated test app and database with test prices, Stripe Tax registrations and a test webhook. Publish the test plan from the superadmin view.
2. Start Checkout as a company owner/admin.
3. Complete payment in Stripe test mode. Compare the actual tax and total with the receipt or invoice. A configured tax rate alone does not establish the amount charged.
4. Confirm `checkout.session.completed` becomes `processed` in the superadmin Stripe tab.
5. Confirm `company_subscriptions` or `one_time_purchases` is created with the exact plan-version price snapshot. Verify a one-time receipt in Stripe. Checkout does not request invoice creation for one-time purchases.
6. Confirm the company feature inspector shows the subscription item as the effective source.
7. For Bankgiro, confirm that application access is available after purchase but operational access remains blocked until provider provisioning is active.
8. With both purchase types on one test customer, verify that a subscription refund leaves the one-time balance unchanged. Verify a partial and then a full one-time refund against the payment and its access independently of any subscription access.

## Tax, subscription changes and role controls

Set these values in every environment where Checkout can run.

```bash
STRIPE_TAX_ENABLED=true
STRIPE_TAX_MODE=automatic
CRON_SECRET=<long-random-secret>
```

Before publishing a sellable plan, set a Stripe Tax code and tax behaviour for its product in **Planer, priser och åtkomst**. Nordklart sends Checkout the customer address and tax-ID collection requirements, asks Stripe Tax to calculate tax, and stores the tax/subtotal/total evidence from the signed webhook with the resulting Stripe invoice.

Customers can update payment methods and retrieve invoices in Stripe Billing Portal. Plan changes and cancellations are requested from Nordklart and processed by a superadmin. A processed request is scheduled for the next billing period. For a cancellation, Nordklart schedules dependent add-ons first and then the base subscription.

Manage global roles in **Plattformsteam**. `Complimentary Full Access` remains a company-level commercial grant and must never be used as a platform role.
