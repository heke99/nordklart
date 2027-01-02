import { expect, it, vi } from 'vitest'
import { verifyReconciliationReceipt } from '../../scripts/checks/migration-integrity.mjs'
import { files } from '../../supabase/migrations/manifest.sha256.json'

const receipt = {
  version: '20261230210334',
  name: 'nordklart_reconcile_registry_and_apply_495_to_580',
  statement_count: 1,
  statement_sha256: 'b166cace0df7dc13d8eae629ca929d6a9659d03a0326f96c80213332555d8932',
}

function fixture(rows: unknown[], matched = files.length, compared = files.length) {
  const query = vi.fn()
    .mockResolvedValueOnce({ rows })
    .mockResolvedValueOnce({ rows: [{ matched, compared }] })
  return { query }
}

it('R3 verifies the exact single receipt against all named migrations, including version collisions', async () => {
  const db = fixture([receipt])
  await verifyReconciliationReceipt(db, files)
  expect(db.query).toHaveBeenCalledTimes(2)
  expect(db.query.mock.calls[0][0]).toContain("sha256(convert_to(statements[1], 'UTF8'))")
  expect(db.query.mock.calls[1][0]).toContain('db.checksum = expected.sha256')
  expect(db.query.mock.calls[1][0]).toContain('db.version = expected.file')
  expect(JSON.parse(db.query.mock.calls[1][1][0])).toEqual(files)
  for (const [sql] of db.query.mock.calls) expect(sql).toMatch(/^\s*select\b/i)
})

it.each([
  ['empty', []],
  ['different version', [{ ...receipt, version: '20261230210335' }]],
  ['different name', [{ ...receipt, name: receipt.name + '_copy' }]],
  ['different SQL', [{ ...receipt, statement_sha256: '0'.repeat(64) }]],
  ['missing SQL', [{ ...receipt, statement_sha256: null }]],
  ['two statements', [{ ...receipt, statement_count: 2 }]],
  ['unknown row', [receipt, { version: '20261230210335' }]],
  ['duplicate receipt', [receipt, receipt]],
] as const)('R3 rejects %s in the Supabase receipt', async (_label, rows) => {
  const db = fixture([...rows])
  await expect(verifyReconciliationReceipt(db, files)).rejects.toThrow('Unrecognized Supabase')
  expect(db.query).toHaveBeenCalledOnce()
})

it.each([
  ['empty', 0, files.length],
  ['missing or altered checksum', files.length - 1, files.length],
  ['extra filename', files.length, files.length + 1],
  ['duplicate', files.length + 1, files.length + 1],
] as const)('R3 rejects a runner registry with %s', async (_label, matched, compared) => {
  const db = fixture([receipt], matched, compared)
  await expect(verifyReconciliationReceipt(db, files)).rejects.toThrow('Runner registry mismatch')
})

it('R3 rejects a changed historical file even if the registry was rewritten to agree', async () => {
  const db = fixture([receipt])
  const edited = files.map((row, i) => i === 579 ? { ...row, sha256: '0'.repeat(64) } : row)
  await expect(verifyReconciliationReceipt(db, edited)).rejects.toThrow('through #580')
  expect(db.query).toHaveBeenCalledOnce()
})

it('R3 requires all subsequent migrations in the runner registry', async () => {
  const appended = [...files, { file: '20990101000000_later.sql', version: '20990101000000', sha256: 'a'.repeat(64) }]
  await expect(verifyReconciliationReceipt(fixture([receipt], files.length, appended.length), appended))
    .rejects.toThrow('Runner registry mismatch')
  await verifyReconciliationReceipt(fixture([receipt], appended.length, appended.length), appended)
})

it('matches the ordered receipts through the four review migrations and all 617 registry entries', async () => {
  const batch = {
    version: '20261231201433', name: 'nordklart_pr31_581_to_612', statement_count: 1,
    statement_sha256: '937479678bfd58a93bfff6d4de5c5dd74988d6035f1dfb00ea9926254311128b',
  }
  const neK3 = {
    version: '20270101215438', name: 'nordklart_ne_k3_613', statement_count: 1,
    statement_sha256: '9301f79f45aaadf5ea74665f631acc11c53f72c2597678b09fe244c8955ac7eb',
  }
  const review = {
    version: '20270102144132', name: 'nordklart_pr35_review_614_to_617', statement_count: 1,
    statement_sha256: 'bb4ab150fdfbf6daba8716ffac889b4d82e6c34f4072cfa37010625ceb4acc51',
  }
  const history = [receipt, batch, neK3, review]
  await verifyReconciliationReceipt(fixture(history.slice(0, 3)), files)
  await verifyReconciliationReceipt(fixture(history), files)
  for (const rows of [[receipt, neK3], [...history, batch], [receipt, batch, { ...neK3, statement_sha256: '0'.repeat(64) }]]) {
    await expect(verifyReconciliationReceipt(fixture(rows), files)).rejects.toThrow('Unrecognized Supabase')
  }
  const wrongReview = [...history.slice(0, 3), { ...review, statement_sha256: '0'.repeat(64) }]
  await expect(verifyReconciliationReceipt(fixture(wrongReview), files)).rejects.toThrow('Unrecognized Supabase')
  const alteredReview = files.map((item, index) => index === 616 ? { ...item, sha256: '0'.repeat(64) } : item)
  await expect(verifyReconciliationReceipt(fixture(history), alteredReview)).rejects.toThrow('through #617')
  const edited = files.map((item, index) => index === 612 ? { ...item, sha256: '0'.repeat(64) } : item)
  await expect(verifyReconciliationReceipt(fixture(history), edited)).rejects.toThrow('through #613')
})
