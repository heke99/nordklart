// SKV 306 utg. 18, NE sida 2. Amounts are magnitudes except for R20.
export const shareSources = {
  ownNEA: 'Jag överför från en egen NEA utan gemensam verksamhet',
  lead: 'Jag är redovisningsansvarig och redovisar hela verksamheten',
  jointOnly: 'En annan redovisar hela verksamheten. Jag har bara min andel',
  ownPlusJoint: 'Bokföringen gäller min separata firma. En annan redovisar den gemensamma verksamheten',
} as const

export const adjustmentLabels = {
  r13: 'R13 (+) Bokförda kostnader som inte får dras av',
  r14: 'R14 (−) Bokförda intäkter som inte ska tas upp',
  r15: 'R15 (+) Skattepliktiga intäkter som inte bokförts',
  r16: 'R16 (−) Avdragsgilla kostnader som inte bokförts',
  r18: 'R18 (−) Annans överskott eller min andel av underskott',
  r19: 'R19 (+) Annans underskott eller min andel av överskott',
  r20: 'R20 Min andel som medhjälpande make (+) eller andel till medhjälpande make (−)',
  r22: 'R22 (−) Min andel av övriga kostnadsjusteringar',
  r23: 'R23 (+) Min andel av övriga intäktsjusteringar',
  r24: 'R24 (−) Outnyttjat underskott från föregående år (kontrollera R48)',
  r25: 'R25 (−) Skogsavdrag eller substansminskningsavdrag enligt N8',
  r26: 'R26 (+) Återföring av värdeminskningsavdrag m.m. vid avyttring eller avskattning',
  r27: 'R27 (+) Uttag från skogs-, skogsskade- eller upphovsmannakonto',
  r28: 'R28 (−) Insättning på skogs-, skogsskade- eller upphovsmannakonto',
}

export const adjustmentKeys = Object.keys(adjustmentLabels) as Array<keyof typeof adjustmentLabels>

export function calculateAdjustments(R12: number, input: Partial<Record<keyof typeof adjustmentLabels,number>>) {
  const {r13:R13=0,r14:R14=0,r15:R15=0,r16:R16=0,r18:R18=0,r19:R19=0,r20:R20=0,
    r22:R22=0,r23:R23=0,r24:R24=0,r25:R25=0,r26:R26=0,r27:R27=0,r28:R28=0} = input
  const R17 = R12 + R13 - R14 + R15 - R16
  const R21 = R17 - R18 + R19 + R20
  const R29 = R21 - R22 + R23 - R24 - R25 + R26 + R27 - R28
  return {R13,R14,R15,R16,R17,R18,R19,R20,R21,R22,R23,R24,R25,R26,R27,R28,R29}
}

// Independent amounts in supporting records. Never infer these from net
// income, the current NE rows or a single BAS account.
export const basisLabels = {
  r13Basis: 'R13 · Bokförda ej avdragsgilla kostnader enligt specifikation',
  r14Basis: 'R14 · Bokförda skattefria intäkter enligt specifikation',
  r15Basis: 'R15 · Obokförda skattepliktiga intäkter enligt specifikation',
  r16Basis: 'R16 · Obokförda avdragsgilla kostnader enligt specifikation',
  r18Basis: 'R18 · Tillgänglig andel enligt fördelningsunderlag eller NEA',
  r19Basis: 'R19 · Tillgänglig andel enligt fördelningsunderlag eller NEA',
  r20Basis: 'R20 · Högsta andel enligt makarnas beräkning, utan tecken',
  r22Basis: 'R22 · Min andel enligt kostnadsunderlag',
  r23Basis: 'R23 · Min andel enligt intäktsunderlag',
  r24Basis: 'R24 · Kvarstående underskott enligt föregående R48 efter eventuella beslut',
  r25Basis: 'R25 · Tillgängligt avdrag enligt N8',
  r26Basis: 'R26 · Totalt att återföra enligt samtliga underlag, inklusive eventuell N8',
  r27Basis: 'R27 · Skattepliktiga uttag enligt kontobesked',
  r28Basis: 'R28 · Faktiska insättningar enligt kontobesked',
} satisfies Record<`${keyof typeof adjustmentLabels}Basis`,string>

export const fundEvents = {
  ordinary: 'Ingen tidigare återföring krävs enligt min bedömning',
  ceased: 'Verksamheten har upphört. Alla fonder ska återföras utan övertagande.',
  review: 'Övertagande, konkurs, ändrad skattskyldighet eller annat specialfall',
}

export const depositTypes = {
  forest: 'Enbart skogskonto',
  damage: 'Enbart skogsskadekonto',
  author: 'Enbart upphovsmannakonto',
  review: 'Flera kontotyper eller annat konto',
}
