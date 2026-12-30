"""Run from a disposable repo copy with PG17 bin on PATH and Node deps installed."""
from pathlib import Path
import tempfile,subprocess
def part(prefix,a,b):
    sql=next(Path('supabase/migrations').glob(prefix+'*.sql')).read_text().splitlines()
    return '\n'.join(sql[a-1:b])+'\n'
def run(*a, **k):
    return subprocess.run(a,check=True, text=True, **k)
setup="""
CREATE FUNCTION public.require_service_role() returns void language sql AS 'SELECT NULL::void';
CREATE TABLE companies(id uuid primary key default gen_random_uuid());
INSERT INTO companies DEFAULT VALUES;
CREATE TABLE one_time_purchases(id uuid primary key default gen_random_uuid(), company_id uuid, fiscal_period_id uuid, purchase_type text default 'year_end', status text default 'paid', stripe_checkout_session_id text, stripe_payment_intent_id text, stripe_charge_id text, last_stripe_event_created_at timestamptz, last_stripe_event_id text, created_at timestamptz default now(), payment_status text, gross_paid_minor bigint default 10000, refunded_minor bigint default 0, latest_refund_id text, access_revoked_at timestamptz, revocation_reason text, currency text default 'SEK', access_starts_at timestamptz default now(), metadata jsonb default '{}', updated_at timestamptz);
CREATE TABLE billing_checkout_sessions(LIKE one_time_purchases INCLUDING DEFAULTS);
CREATE TABLE billing_events(company_id uuid,event_type text,source_table text, source_id uuid,currency text,metadata jsonb,amount_excl_vat numeric);
CREATE TABLE company_billing_profiles(company_id uuid,stripe_customer_id text);
CREATE TABLE company_subscriptions(company_id uuid,external_provider text,external_subscription_id text);
CREATE TABLE stripe_invoice_records(company_id uuid, stripe_invoice_id text unique, stripe_customer_id text, stripe_subscription_id text, status text, currency text, amount_excl_vat numeric, tax_amount numeric, amount_incl_vat numeric, hosted_invoice_url text, invoice_pdf_url text, invoice_date timestamptz, metadata jsonb, updated_at timestamptz);
INSERT INTO company_subscriptions SELECT id,'stripe','sub' FROM companies;
INSERT INTO one_time_purchases(company_id,stripe_payment_intent_id) SELECT id,unnest(ARRAY['a','b','c']) FROM companies;
"""
sql=setup+part('2026080114',759,785)+part('2026080114',794,990)+part('202606281900',590,642)+part('202609271100',126,140)+part('202609271100',145,147)
sql+="""
DO $$
BEGIN
PERFORM stripe_apply_one_time_purchase_event('new','charge.dispute.closed','2026-03-03',p_payment_intent_id=>'a',p_dispute_status=>'won');
PERFORM stripe_apply_one_time_purchase_event('old','charge.dispute.created','2026-03-02',p_payment_intent_id=>'a',p_dispute_status=>'needs_response');
PERFORM stripe_apply_one_time_purchase_event('r1','refund.created','2026-03-03',p_payment_intent_id=>'b',p_refund_id=>'ref',p_payment_status=>'succeeded',p_refunded_minor=>10000);
PERFORM stripe_apply_one_time_purchase_event('r2','refund.failed','2026-03-04',p_payment_intent_id=>'b',p_refund_id=>'ref',p_payment_status=>'failed',p_refunded_minor=>10000);
PERFORM stripe_apply_one_time_purchase_event('s1','refund.created','2026-03-03',p_payment_intent_id=>'c',p_refund_id=>'x',p_payment_status=>'succeeded',p_refunded_minor=>4000);
PERFORM stripe_apply_one_time_purchase_event('s2','refund.created','2026-03-04',p_payment_intent_id=>'c',p_refund_id=>'y',p_payment_status=>'succeeded',p_refunded_minor=>6000);
PERFORM stripe_apply_one_time_purchase_event('s2','refund.created','2026-03-04',p_payment_intent_id=>'c',p_refund_id=>'y',p_payment_status=>'succeeded',p_refunded_minor=>6000);
PERFORM stripe_record_invoice_event_v2('paid','invoice','cus','sub','paid',10000,2500,12500,'sek','url','pdf');
PERFORM stripe_record_invoice_event_v2('draft','invoice','cus','sub','draft',8000,2000,10000,'sek');
END$$;
SELECT 'dispute',result->>'stale_event',result->>'status' FROM stripe_one_time_event_applications WHERE stripe_event_id='old';
SELECT stripe_payment_intent_id, status,refunded_minor,(access_revoked_at IS NOT NULL),coalesce((select sum(amount_minor) from stripe_one_time_refunds where purchase_id=p.id and status='succeeded'),0) FROM one_time_purchases p order by 1;
SELECT 'invoice',status,amount_excl_vat::int,tax_amount::int,amount_incl_vat::int,invoice_pdf_url is null FROM stripe_invoice_records;
"""
with tempfile.TemporaryDirectory() as d:
    pg=d+'/cluster'
    run('initdb','-D',pg,'--no-locale','-E','UTF8',stdout=subprocess.DEVNULL)
    run('pg_ctl','-D',pg,'-l',d+'/log','-o',"-c listen_addresses='' -k "+d,'-w','start',stdout=subprocess.DEVNULL)
    try:
        out=run('psql','-h',d,'-d','postgres','-XAtq','-v','ON_ERROR_STOP=1',input=sql,stdout=subprocess.PIPE).stdout
        print(out)
        assert out.splitlines()==['dispute|true|cancelled','a|cancelled|0|t|0','b|refunded|10000|t|0','c|refunded|10000|t|10000','invoice|paid|80|20|100|t']
    finally:
        run('pg_ctl','-D',pg,'-w','stop',stdout=subprocess.DEVNULL)
