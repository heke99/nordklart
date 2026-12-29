// SKV 306 utg. 18, NE sida 2. Amounts are magnitudes except for R20.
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
