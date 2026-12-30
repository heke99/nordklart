import { it, expect, vi } from 'vitest'
import { errorResponse, errorResponseFromCode } from '../get-structured-error'

it.each([['ANNUAL_REPORT_LIQUIDATION_CHECK_REQUIRED',409],['IXBRL_NOT_READY',409],['NE_WRONG_ENTITY',422],['VALIDATION_FAILED',422]] as const)(
  'F16/F80 maps %s to a client action', async (code, status) => {
    const log = {error:vi.fn()}
    const response = code === 'VALIDATION_FAILED'
      ? errorResponseFromCode(code,log,{details:{code:'COMPARATIVE_PERIOD_MISMATCH'}})
      : errorResponse(Object.assign(new Error('internal'),{code}),log)
    expect(response.status).toBe(status)
    const { error } = await response.json()
    expect(error.code).toBe(code)
    expect(error.message).not.toContain('internal')
    if (code === 'VALIDATION_FAILED') expect(error.details.code).toBe('COMPARATIVE_PERIOD_MISMATCH')
  },
)
