export class SieExportConflict extends Error {
  constructor() {
    super('SIE-exporten avbröts. Bokföringen ändrades under exporten. Försök igen.')
  }
}
