// Anonymous GETs only, using the local lab with six published monthly plans.
import assert from 'node:assert/strict'
import { origin, sql } from './local.mjs'

const plans = JSON.parse(sql(`select json_agg(row_to_json(p)) from
  (select plan_code, plan_version_id, public_name, billing_interval, currency,
   monthly_price_ex_vat, audience_type from public.public_price_plans_v) p`))
assert.equal(plans.length, 6)
const page = await fetch(origin + '/priser', { redirect: 'manual' })
assert.equal(page.status, 200)
const cards = (await page.text()).match(/<article\b[^]*?<\/article>/g) ?? []
assert.equal(cards.length, plans.length)
const normalize = s => s.replace(/\s/g, ' ')
for (const plan of plans) {
  const card = cards.find(c => c.includes(plan.plan_version_id))
  assert(card?.includes(plan.public_name))
  const href = card.match(/href="([^"]*plan_version_id=[^"]+)"/)?.[1]
  assert(href)
  const target = new URL(href.replaceAll('&amp;', '&'), origin)
  assert.equal(target.origin, origin)
  assert.equal(target.pathname, '/register')
  assert.equal(target.searchParams.get('workspace'), plan.audience_type)
  assert.equal(target.searchParams.get('plan'), plan.plan_code)
  assert.equal(target.searchParams.get('plan_version_id'), plan.plan_version_id)
  const response = await fetch(origin + '/api/public/price-plan?plan_version_id=' + plan.plan_version_id,
    { redirect: 'manual' })
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.equal(data.planVersionId, plan.plan_version_id)
  assert.equal(data.planCode, plan.plan_code)
  assert.equal(data.priceExVat, plan.monthly_price_ex_vat)
  assert.equal(data.currency, plan.currency)
  assert.equal(data.billingInterval, plan.billing_interval)
  assert.equal(plan.billing_interval, 'month')
  assert.equal(plan.currency, 'SEK')
  const amount = new Intl.NumberFormat('sv-SE').format(plan.monthly_price_ex_vat)
  assert(normalize(card).includes(normalize(amount + ' kr')))
  assert.equal(normalize(data.priceLabel), normalize('Från ' + amount + ' kr/mån'))
  console.log(plan.plan_code, 'OK')
}
