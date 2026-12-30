import { expect, it, vi } from 'vitest'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { performSync, SIZE_LIMIT_BYTES } from '../lib/sync'
import { estimateArchiveSize, generateFullArchive } from '@/lib/reports/full-archive-export'
import { uploadFile } from '../lib/google-drive'
import { refreshAccessToken } from '../lib/google-oauth'

vi.mock('@/lib/reports/full-archive-export', () => ({
  estimateArchiveSize: vi.fn(),
  generateFullArchive: vi.fn(),
}))
vi.mock('../lib/google-drive', () => ({ uploadFile: vi.fn(), ensureFolder: vi.fn() }))
vi.mock('../lib/google-oauth', () => ({
  getOAuthEnv: () => ({}),
  refreshAccessToken: vi.fn(async () => ({ access_token: 'test' })),
}))
vi.mock('../lib/crypto', () => ({ decryptToken: () => 'test' }))

it.each([true, false])('blocks oversized cloud backups before upload (overestimate known %s)', async (known) => {
  vi.clearAllMocks()
  const { supabase, enqueue } = createQueuedMockSupabase()
  enqueue({ data: { value: { root_folder_id: 'root', company_folder_id: 'org' } } })
  vi.mocked(estimateArchiveSize).mockResolvedValue({
    total_bytes: known ? SIZE_LIMIT_BYTES + 1 : 100, document_count: 0, document_bytes: 0,
  })
  vi.mocked(generateFullArchive).mockResolvedValue({ byteLength: SIZE_LIMIT_BYTES + 1 } as ArrayBuffer)
  const result = await performSync({
    supabase: supabase as never, companyId: 'company', userId: 'owner', origin: 'http://localhost', includeDocuments: false,
  })
  expect(result).toMatchObject({ ok: false, reason: 'archive_too_large', size_bytes: SIZE_LIMIT_BYTES + 1 })
  expect(estimateArchiveSize).toHaveBeenCalledWith(supabase, 'company', 'all', undefined, false)
  expect(refreshAccessToken).toHaveBeenCalledTimes(known ? 0 : 1)
  expect(uploadFile).not.toHaveBeenCalled()
})
