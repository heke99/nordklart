import assert from 'node:assert/strict'

// The synthetic accounts already have a workspace. A detour through recovery
// invalidates the run even if a subsequent direct navigation would succeed.
export async function agencyLogin(page, origin, email, target) {
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  assert(['/agency/clients', '/import'].includes(target))
  await page.goto(origin + '/login?next=' + target)
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(process.env.NKPW)
  const [claim] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/auth/signup-draft/claim' &&
      response.request().method() === 'POST'),
    page.locator('form button[type=submit]').last().click(),
  ])
  assert.equal(claim.status(), 204, 'Unexpected workspace setup response during fixture login')
  await page.waitForURL(url => url.pathname !== '/login', { waitUntil: 'domcontentloaded' })
  assert.equal(new URL(page.url()).pathname, target, 'Unexpected destination after fixture login')
}
