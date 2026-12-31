import type { FrameworkAssessmentInput } from './framework-assessment'
import type { ArsredovisningData, NoteEntry } from './types'

type Version = ArsredovisningData['framework_version']

// BFNAR 2016:10, 20.1 and 20.10. A newly formed company has not changed
// framework. The old edition describes first application, the new one a
// change. Neither a recalculation nor an attachment can be inferred here.
export function k2TransitionText(answers?: FrameworkAssessmentInput | null, version?: Version) {
  if (!version || answers?.priorK2 !== false ||
      (answers.history !== 'second' && answers.history !== 'established')) return null
  let change = 'Bolaget har övergått till att tillämpa K2.'
  if (version === 'previous') {
    if (answers.history === 'established' && answers.firstK2Application == null) return null
    change = answers.history === 'second' || answers.firstK2Application
      ? 'Bolaget tillämpar K2 för första gången.'
      : 'Bolaget har återgått till att tillämpa K2.'
  }
  return change + ' Detta kan innebära en bristande jämförbarhet mellan räkenskapsåret och det närmast föregående räkenskapsåret.'
}

export function transitionNoteProblem(notes: NoteEntry[], expected: string) {
  const note = notes.find(n => n.number === 1 && !n.annotation && /redovisnings.*principer/i.test(n.title))
  if (!note?.body.includes(expected)) return {
    code: 'K2_TRANSITION',
    message: 'Noten om redovisningsprinciper saknar rätt upplysning om övergången till K2 och möjlig bristande jämförbarhet. Skapa om årsredovisningen.',
  }
}

export function k2TransitionProblem(data: ArsredovisningData) {
  const answers = data.framework_assessment
  if (answers?.history !== 'second' && answers?.history !== 'established') return
  // The stored final version used for comparisons is K2. It may differ
  // from what the company ultimately adopted, so do not override the answer.
  if (answers.priorK2 === false && data.prior_period?.source_type === 'final_report_snapshot') {
    return {
      code: 'K2_TRANSITION',
      message: 'Du har svarat nej om K2 föregående år, men jämförelsetalen kommer från en K2-slutversion. Kontrollera regelvalet och använd jämförelsetal från den fastställda årsredovisningen.',
    }
  }
  // A verified K2 mapping of an external report does not establish which
  // framework the company actually applied in that report.
  if (answers.priorK2 == null && (data.prior_period?.source_type === 'manually_verified' ||
      data.prior_period?.source_type === 'established_annual_report')) {
    return { code: 'K2_TRANSITION', message: 'Ange om bolaget tillämpade K2 föregående räkenskapsår i regelprövningen.' }
  }
  if (answers.priorK2 !== false || !data.framework_version) return
  const expected = k2TransitionText(answers, data.framework_version)
  if (!expected) return { code: 'K2_TRANSITION', message: 'Ange om bolaget tillämpar K2 för första gången eller återgår till K2.' }
  return transitionNoteProblem(data.noter, expected)
}
