type Receipt = {
  uuidKvittens?: string
  signeradTid?: string
  arbetsgivare: string
  period: string
}

type Declaration = {
  is_correction: boolean
  updated_at: string
  kvittensnummer?: string | null
}

// The authority does not promise receipt order. A correction can have
// receipts for prior versions. On a repeated read, match the exact receipt
// already stored rather than comparing against the later database write.
export function agiReceipts<T extends Receipt>(
  receipts: T[],
  employer: string,
  period: string,
  declaration: Declaration,
): T[] {
  return receipts.filter(receipt => {
    if (!receipt.uuidKvittens?.trim() || receipt.arbetsgivare !== employer || receipt.period !== period) return false
    if (receipt.signeradTid && !Number.isFinite(Date.parse(receipt.signeradTid))) return false
    if (declaration.kvittensnummer) return declaration.kvittensnummer === receipt.uuidKvittens
    return !declaration.is_correction ||
      Boolean(receipt.signeradTid && Date.parse(receipt.signeradTid) >= Date.parse(declaration.updated_at))
  })
}
