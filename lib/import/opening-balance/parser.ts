import { roundOre } from '@/lib/money'
import { detectColumns } from './column-detector'
import { getBASReference } from '@/lib/bookkeeping/bas-reference'
import { readBestSheet } from '../shared/workbook-reader'
import type {
  DetectedColumns,
  ParsedOpeningBalanceRow,
  OpeningBalanceParseResult,
} from './types'

/**
 * Parse a numeric value from a cell, handling Swedish decimal commas,
 * thousand separators, and various string formats.
 */
export function parseAmount(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  if (typeof value === 'number') return Math.round(value * 100) / 100

  const str = String(value).trim().replace(/^−/, '-')
  if (str === '' || str === '-') return 0

  // Remove thousand separators (spaces and dots before comma)
  // Then replace comma with dot for parsing
  const cleaned = str
    .replace(/\s/g, '')       // Remove spaces (thousand separator)
    .replace(/\.(?=\d{3})/g, '') // Remove dots used as thousand separators
    .replace(',', '.')        // Swedish decimal comma → dot

  const num = Number(cleaned)
  if (!Number.isFinite(num)) throw new Error('Ogiltigt belopp i ingående balans: ' + str)
  return Math.round(num * 100) / 100
}

// A text amount such as 1.234 could mean either 1.234 or 1234. Never
// silently move the decimal point in opening balances. Article prices have
// their own precision requirements and continue to use parseAmount.
function openingAmount(value: unknown, row: number): number {
  const text = String(value ?? '').trim().replace(/^−/, '-').replace(/[\u00a0\u202f]/g, ' ')
  if (text === '' || text === '-') return 0
  const plain = /^[+-]?\d+(?:[.,]\d{1,2})?$/.test(text)
  const grouped = /^[+-]?\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(text)
  const dotted = /^[+-]?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(text)
  const normalized = (dotted ? text.replaceAll('.', '') : text).replaceAll(' ', '').replace(',', '.')
  const amount = Number(normalized)
  if (!(plain || grouped || dotted) || !Number.isSafeInteger(Number(normalized.replace('.', '').replace(/^[+-]/, ''))) ||
      Math.abs(amount) > Number.MAX_SAFE_INTEGER / 100) {
    throw new Error('Rad ' + row + ' har ett ogiltigt eller tvetydigt belopp. Ange kronor med högst två decimaler.')
  }
  return roundOre(amount)
}

/**
 * Parse an opening balance file (Excel or CSV) and return structured rows
 * with validation and BAS account matching.
 *
 * @param buffer - Raw file buffer
 * @param filename - Original filename (used for format detection)
 * @param columnOverrides - Optional manual column mapping (from column mapping step)
 */
export async function parseOpeningBalanceFile(
  buffer: ArrayBuffer,
  filename: string,
  columnOverrides?: DetectedColumns,
): Promise<OpeningBalanceParseResult> {
  const { sheetName: bestSheet, rawData } = await readBestSheet(buffer, filename)

  if (rawData.length < 2) {
    return {
      filename,
      sheet_name: bestSheet,
      total_rows: 0,
      detected_columns: columnOverrides || {
        account_number_col: 0,
        account_name_col: null,
        layout: 'net',
        balance_col: null,
        debit_col: null,
        credit_col: null,
        confidence: 0,
      },
      headers: rawData[0]?.map((h) => String(h)) || [],
      preview_rows: [],
      rows: [],
      total_debit: 0,
      total_credit: 0,
      is_balanced: true,
      warnings: ['Filen innehåller för få rader.'],
    }
  }

  const headers = rawData[0].map((h) => String(h))
  const dataRows = rawData.slice(1)

  // Detect or use overridden columns
  const columns = columnOverrides || detectColumns(headers, dataRows)

  const rows: ParsedOpeningBalanceRow[] = []
  const warnings: string[] = []
  const seenAccounts = new Map<string, number>() // account_number → first row_index

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]
    const rawAccountNumber = String(row[columns.account_number_col] || '')
      .replace(/[ ​‌‍﻿]/g, '') // strip NBSP and zero-width chars
      .trim()

    // Skip empty rows
    if (!rawAccountNumber) continue

    if (bestSheet === 'CSV' && row.length > headers.length && row.slice(headers.length).some(cell => cell.trim())) {
      throw new Error('Rad ' + (i + 2) + ' har fler kolumner än rubriken. Kontrollera avgränsare och decimaltecken.')
    }

    // Clean account number — strip every non-digit (whitespace, dots, dashes, letters)
    const accountNumber = rawAccountNumber.replace(/\D/g, '')

    // Skip non-4-digit account numbers (likely header/total rows)
    if (!/^\d{4}$/.test(accountNumber)) {
      // Could be a summary/total row — skip silently unless it looked intentional
      if (rawAccountNumber.length > 0 && !/^(summa|total|sum|samman)/i.test(rawAccountNumber)) {
        warnings.push(`Rad ${i + 2}: "${rawAccountNumber}" är inte ett giltigt kontonummer (4 siffror) — hoppades över`)
      }
      continue
    }

    // Get account name from file or BAS reference
    const accountNameFromFile = columns.account_name_col !== null
      ? String(row[columns.account_name_col] || '').trim()
      : ''

    const basRef = getBASReference(accountNumber)
    const basMatch = basRef?.account_name ?? null
    const accountName = accountNameFromFile || basMatch || `Konto ${accountNumber}`

    // Parse amounts
    let debitAmount = 0
    let creditAmount = 0

    if (columns.layout === 'debit_credit') {
      debitAmount = openingAmount(columns.debit_col !== null ? row[columns.debit_col] : 0, i + 2)
      creditAmount = openingAmount(columns.credit_col !== null ? row[columns.credit_col] : 0, i + 2)
    } else {
      // Net balance: positive → debit, negative → credit
      const netAmount = openingAmount(columns.balance_col !== null ? row[columns.balance_col] : 0, i + 2)
      if (netAmount > 0) {
        debitAmount = netAmount
      } else if (netAmount < 0) {
        creditAmount = Math.abs(netAmount)
      }
    }

    // Validate
    const validationErrors: string[] = []
    const is_valid_account = /^\d{4}$/.test(accountNumber)

    if (!is_valid_account) {
      validationErrors.push('Ogiltigt kontonummer')
    }

    if (debitAmount < 0 || creditAmount < 0) validationErrors.push('Ange positiva belopp i separata debet- och kreditkolumner.')
    if (debitAmount === 0 && creditAmount === 0) {
      // Zero-amount rows will be filtered silently
      continue
    }

    if (debitAmount > 0 && creditAmount > 0) {
      validationErrors.push('Kontot har både debet- och kreditbelopp')
    }

    // Warn on P&L accounts (class 3-8)
    const accountClass = parseInt(accountNumber.charAt(0), 10)
    if (accountClass >= 3 && accountClass <= 8) {
      validationErrors.push(`Konto ${accountNumber} är ett resultatkonto (klass ${accountClass}) — ingående balanser ska normalt bara innehålla balanskonton (klass 1-2)`)
    }

    // Track duplicates
    if (seenAccounts.has(accountNumber)) {
      warnings.push(`Konto ${accountNumber} förekommer på flera rader — beloppen kommer summeras`)
    }
    seenAccounts.set(accountNumber, i + 2) // +2 for header row + 1-based

    rows.push({
      row_index: i + 2,
      account_number: accountNumber,
      account_name: accountName,
      debit_amount: debitAmount,
      credit_amount: creditAmount,
      is_valid: validationErrors.length === 0,
      validation_errors: validationErrors,
      bas_match: basMatch,
    })
  }

  // Merge duplicate accounts — keyed on the already-normalized account_number.
  // Union validation_errors across rows so a warning that fires on row 5 (e.g.
  // BAS-class mismatch) isn't silently dropped because row 2 of the same
  // account had no error. Suppressed validation issues on IB-feeding data
  // would risk a misclassification propagating into the ledger.
  const mergedMap = new Map<string, ParsedOpeningBalanceRow>()
  for (const row of rows) {
    const existing = mergedMap.get(row.account_number)
    if (existing) {
      existing.debit_amount = roundOre(existing.debit_amount + row.debit_amount)
      existing.credit_amount = roundOre(existing.credit_amount + row.credit_amount)
      if (!existing.account_name && row.account_name) {
        existing.account_name = row.account_name
      }
      if (row.validation_errors?.length) {
        const seen = new Set(existing.validation_errors)
        for (const err of row.validation_errors) {
          if (!seen.has(err)) existing.validation_errors.push(err)
        }
        existing.is_valid = existing.is_valid && row.is_valid
      }
    } else {
      mergedMap.set(row.account_number, { ...row, validation_errors: [...row.validation_errors] })
    }
  }
  const mergedRows = Array.from(mergedMap.values())

  // Compute totals
  let totalDebit = 0
  let totalCredit = 0
  for (const row of mergedRows) {
    totalDebit = roundOre(totalDebit + row.debit_amount)
    totalCredit = roundOre(totalCredit + row.credit_amount)
  }

  const diff = roundOre(totalDebit - totalCredit)
  const isBalanced = Math.abs(diff) < 0.01

  if (!isBalanced) {
    warnings.push(`Debet (${totalDebit.toFixed(2)}) och kredit (${totalCredit.toFixed(2)}) balanserar inte — differens: ${diff.toFixed(2)} SEK`)
  }

  return {
    filename,
    sheet_name: bestSheet,
    total_rows: mergedRows.length,
    detected_columns: columns,
    headers,
    preview_rows: dataRows.slice(0, 5),
    rows: mergedRows,
    total_debit: totalDebit,
    total_credit: totalCredit,
    is_balanced: isBalanced,
    warnings,
  }
}
