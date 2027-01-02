import { checkSieCarryForward } from '@/lib/import/sie-continuity'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  parseSIEFile,
  validateSIEFile,
  detectEncoding,
  decodeBuffer,
  calculateFileHash,
} from '@/lib/import/sie-parser'
import { suggestMappings, getMappingStats, isSystemAccount } from '@/lib/import/account-mapper'
import { generateImportPreview, checkDuplicateImport, checkDuplicatePeriodImport } from '@/lib/import/sie-import'
import { BAS_REFERENCE } from '@/lib/bookkeeping/bas-data'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import type { SIEAccountMappingRecord } from '@/lib/import/types'
import { isSieFiscalPeriodAllowed, resolveSieFiscalYearAccess } from '@/lib/import/access'
import {
  MAX_SIE_FILE_SIZE_BYTES,
  hasAllowedSIEFileExtension,
} from '@/lib/import/sie-limits'
import { verifySIECompanyIdentity } from '@/lib/import/company-identity-server'
import { archiveSIEParseSession } from '@/lib/import/sie-parse-session'
import { createServiceClient } from '@/lib/supabase/server'

/**
 * POST /api/import/sie/parse
 * Parse an uploaded SIE file and return preview data.
 */
export const POST = withRouteContext(
  'sie_import.parse',
  async (request, ctx) => {
    const { user, supabase, companyId, log, requestId } = ctx

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const replaceImportRaw = formData.get('replaceImportId')
    const replaceImportId = typeof replaceImportRaw === 'string' && replaceImportRaw
      ? z.string().uuid().safeParse(replaceImportRaw)
      : null

    if (replaceImportId && !replaceImportId.success) {
      return errorResponseFromCode('VALIDATION_ERROR', log, { requestId, details: { reason: 'Ogiltigt ersättnings-ID.' } })
    }

    if (!file) {
      return errorResponseFromCode('SIE_PARSE_NO_FILE', log, { requestId })
    }

    if (!hasAllowedSIEFileExtension(file.name)) {
      return errorResponseFromCode('SIE_PARSE_INVALID_TYPE', log, {
        requestId,
        details: { filename: file.name },
      })
    }

    if (file.size > MAX_SIE_FILE_SIZE_BYTES) {
      return errorResponseFromCode('SIE_PARSE_FILE_TOO_LARGE', log, {
        requestId,
        details: { sizeMb: +(file.size / 1024 / 1024).toFixed(1) },
      })
    }

    if (file.size === 0) {
      return errorResponseFromCode('SIE_PARSE_EMPTY', log, { requestId })
    }

    const opLog = log.child({ filename: file.name, sizeBytes: file.size })

    try {
      const arrayBuffer = await file.arrayBuffer()
      const rawBytes = new Uint8Array(arrayBuffer)
      const encoding = detectEncoding(arrayBuffer)
      const content = decodeBuffer(arrayBuffer, encoding)

      let replacementRecord: { id: string; fiscal_year_start: string | null; fiscal_year_end: string | null } | null = null
      if (replaceImportId?.success) {
        const { data, error } = await supabase
          .from('sie_imports')
          .select('id,fiscal_period_id,status,fiscal_year_start,fiscal_year_end')
          .eq('id', replaceImportId.data)
          .eq('company_id', companyId)
          .maybeSingle()
        if (error) throw new Error(error.message)
        if (!data || !isSieFiscalPeriodAllowed(ctx.sieImportAccess, data.fiscal_period_id) || !['completed', 'partial'].includes(data.status)) {
          return errorResponseFromCode('SIE_IMPORT_NOT_FOUND', opLog, { requestId })
        }
        replacementRecord = data
      }

      const duplicate = await checkDuplicateImport(supabase, companyId, content)
      if (duplicate && duplicate.id !== replacementRecord?.id) {
        return errorResponseFromCode('SIE_DUPLICATE_FILE', opLog, {
          requestId,
          details: { importId: duplicate.id, importedAt: duplicate.imported_at },
        })
      }

      const parsed = parseSIEFile(content)
      if (replacementRecord && (replacementRecord.fiscal_year_start !== parsed.stats.fiscalYearStart
          || replacementRecord.fiscal_year_end !== parsed.stats.fiscalYearEnd)) {
        return errorResponseFromCode('SIE_PARSE_VALIDATION_FAILED', opLog, {
          requestId,
          details: { errors: ['Den korrigerade filen måste avse exakt samma räkenskapsår som den tidigare importen.'] },
        })
      }

      if (parsed.stats.fiscalYearStart && parsed.stats.fiscalYearEnd) {
        const periodDuplicate = await checkDuplicatePeriodImport(
          supabase,
          companyId!,
          parsed.stats.fiscalYearStart,
          parsed.stats.fiscalYearEnd,
        )
        if (periodDuplicate && periodDuplicate.id !== replacementRecord?.id) {
          return errorResponseFromCode('SIE_DUPLICATE_PERIOD', opLog, {
            requestId,
            details: {
              importId: periodDuplicate.id,
              fiscalYearStart: periodDuplicate.fiscal_year_start,
              fiscalYearEnd: periodDuplicate.fiscal_year_end,
              importedAt: periodDuplicate.imported_at,
            },
          })
        }
      }

      const fiscalAccess = await resolveSieFiscalYearAccess(
        supabase,
        ctx.sieImportAccess,
        companyId,
        parsed.stats.fiscalYearStart,
        parsed.stats.fiscalYearEnd,
      )
      if (!fiscalAccess.allowed) {
        return errorResponseFromCode('PERMISSION_DENIED', opLog, {
          requestId,
          details: { reason: 'SIE-filen avser ett annat räkenskapsår än det köpta engångsbokslutet.' },
        })
      }

      const validation = validateSIEFile(parsed)

      if (!validation.valid) {
        return errorResponseFromCode('SIE_PARSE_VALIDATION_FAILED', opLog, {
          requestId,
          details: { errors: validation.errors, warnings: validation.warnings },
        })
      }

      const continuityError = await checkSieCarryForward(supabase, companyId, parsed)
      if (continuityError) {
        return errorResponseFromCode('SIE_CONTINUITY', opLog, { requestId, details: { reason: continuityError } })
      }

      const { company, identity } = await verifySIECompanyIdentity(
        supabase,
        companyId,
        {
          organisationNumber: parsed.header.orgNumber,
          companyName: parsed.header.companyName,
        },
      )
      const fileHash = await calculateFileHash(content)
      const parseSession = await archiveSIEParseSession({
        supabase: createServiceClient(),
        companyId,
        userId: user.id,
        fileName: file.name,
        rawBytes,
        fileHash,
        parsed,
        identity,
        replaceImportId: replacementRecord?.id ?? null,
      })

      if (identity.status !== 'match') {
        return errorResponseFromCode(
          identity.status === 'mismatch'
            ? 'SIE_COMPANY_IDENTITY_MISMATCH'
            : 'SIE_COMPANY_IDENTITY_MISSING',
          opLog,
          {
            requestId,
            details: {
              identity,
              parseSessionId: parseSession.id,
              errors: [identity.message],
            },
          },
        )
      }

      // A posted import with an archive failure must not be booked again.
      // Let the owner explicitly retry with the byte-identical original.
      const { data: partial, error: partialError } = await supabase.from('sie_imports')
        .select('id,fiscal_period_id')
        .eq('company_id', companyId).eq('file_hash', fileHash).eq('status', 'partial')
        .not('archive_error', 'is', null).maybeSingle()
      if (partialError) throw partialError
      if (partial && partial.fiscal_period_id === fiscalAccess.fiscalPeriodId && !replacementRecord) {
        return NextResponse.json({ success: true, retryArchiveId: partial.id, parseSessionId: parseSession.id })
      }

      const excludedSystemAccounts = parsed.accounts
        .filter((a) => isSystemAccount(a.number))
        .map((a) => ({ number: a.number, name: a.name }))
      const bookkeepingAccounts = parsed.accounts.filter((a) => !isSystemAccount(a.number))

      const { data: storedMappings } = await supabase
        .from('sie_account_mappings')
        .select('*')
        .eq('company_id', companyId)

      const mappings = suggestMappings(
        bookkeepingAccounts,
        BAS_REFERENCE,
        (storedMappings as SIEAccountMappingRecord[]) || undefined,
      )

      const preview = generateImportPreview(parsed, mappings)
      preview.warnings = validation.warnings
      preview.excludedSystemAccounts = excludedSystemAccounts
      preview.accountCount = bookkeepingAccounts.length
      preview.selectedCompanyName = company.companyName
      preview.selectedCompanyOrgNumber = company.organisationNumber
      preview.companyIdentity = identity
      preview.parseSessionId = parseSession.id
      preview.sourceSystem = parsed.header.program
      preview.sourceVersion = parsed.header.programVersion

      // Preflight bank-overlap check: bank transactions already imported in
      // the file's fiscal-year range mean double-booking risk. The execute
      // step warns post-import; surfacing the count here lets the user see
      // it BEFORE committing anything.
      if (parsed.stats.fiscalYearStart && parsed.stats.fiscalYearEnd) {
        try {
          const { count } = await supabase
            .from('transactions')
            .select('id', { count: 'exact', head: true })
            .eq('company_id', companyId)
            .gte('date', parsed.stats.fiscalYearStart)
            .lte('date', parsed.stats.fiscalYearEnd)
          preview.bankTransactionOverlapCount = count ?? 0
        } catch {
          // Non-critical — the execute-time warning and the bank-side
          // automation guard still apply.
        }
      }

      return NextResponse.json({
        success: true,
        encoding,
        fileHash,
        parseSessionId: parseSession.id,
        companyIdentity: identity,
        parsed: {
          header: parsed.header,
          accounts: parsed.accounts,
          dimensions: parsed.dimensions,
          objects: parsed.objects,
          stats: parsed.stats,
          issues: parsed.issues,
        },
        mappings,
        mappingStats: getMappingStats(mappings),
        preview,
        validation: {
          valid: validation.valid,
          errors: validation.errors,
          warnings: validation.warnings,
        },
      })
    } catch (err) {
      opLog.error('sie parse failed', err as Error)
      return errorResponseFromCode('SIE_PARSE_FAILED', opLog, {
        requestId,
        details: { reason: err instanceof Error ? err.message : 'unknown' },
      })
    }
  },
  { accessPolicy: 'sie_import' },
)
