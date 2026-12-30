import { describe, expect, it, vi } from 'vitest'
import { deliverInvitation } from '../deliver'

describe.each(['agency', 'company'] as const)('delivery to %s', kind => {
  const target = { kind, id: 'group', tokenHash: 'synthetic', inviterId: 'inviter' }
  it.each(['rejection', 'interruption'])('revokes only this pending attempt on %s and allows retry', async cause => {
    const db = {
      from: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'attempt' } }),
    }
    const send = vi.fn().mockResolvedValue({ success: true })
    if (cause === 'rejection') send.mockResolvedValueOnce({ success: false })
    else send.mockRejectedValueOnce(new Error('interrupted'))
    const error = await deliverInvitation(db as never, target, send)
    expect(error?.status).toBe(502)
    expect(await error?.json()).toMatchObject({ delivery: 'failed' })
    expect(db.from).toHaveBeenCalledWith(kind + '_invitations')
    expect(db.eq.mock.calls).toEqual([[kind + '_id', target.id], ['token_hash', target.tokenHash], ['status', 'pending']])
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'revoked' }))
    expect(await deliverInvitation(db as never, target, send)).toBeNull()
    expect(send).toHaveBeenCalledTimes(2)
    expect(db.update).toHaveBeenCalledTimes(1)
  })
})
