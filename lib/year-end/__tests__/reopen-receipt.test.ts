import { describe, expect, it } from 'vitest'
import { confirmedReopenRequest, reopenDecision } from '../reopen-receipt'

describe('Återöppning från årsredovisningen', () => {
  it('behåller formuläret vid konflikt utan kvittens eller ett ofullständigt svar', () => {
    expect(confirmedReopenRequest(409)).toBe(false)
    expect(confirmedReopenRequest(409, { id: 'a', status: 'requested' })).toBe(false)
    expect(confirmedReopenRequest(409, { status: 'blocked' })).toBe(false)
    expect(confirmedReopenRequest(201, null)).toBe(false)
    expect(confirmedReopenRequest(201, { id: 'a', status: 'failed' })).toBe(false)
  })

  it('godtar en sparad begäran och en dokumenterad spärr', () => {
    expect(confirmedReopenRequest(201, { id: 'a', status: 'requested' })).toBe(true)
    expect(confirmedReopenRequest(409, { id: 'a', status: 'blocked' })).toBe(true)
  })

  it('bekräftar bara återöppning av rätt begäran', () => {
    const data = { request_id: 'a', status: 'reopened' }
    expect(reopenDecision(200, 'a', data)).toBe('reopened')
    expect(reopenDecision(200, 'b', data)).toBeNull()
    expect(reopenDecision(409, 'a', data)).toBeNull()
    expect(reopenDecision(200, 'a')).toBeNull()
  })

  it.each(['blocked', 'failed'])('visar beslutet %s på berörd rad vid 409', status => {
    const data = { request_id: 'a', status }
    expect(reopenDecision(409, 'a', data)).toBe(status)
    expect(reopenDecision(409, 'b', data)).toBeNull()
    expect(reopenDecision(200, 'a', data)).toBeNull()
  })
})
