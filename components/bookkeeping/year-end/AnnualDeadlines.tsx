'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { stockholmToday } from '@/lib/dates/stockholm'
import { agmDeadline, annualDeadlines } from '@/lib/bokslut/arsredovisning/annual-deadlines'
import {
  assessFramework,
  type FrameworkAssessmentInput,
} from '@/lib/bokslut/arsredovisning/framework-assessment'

function lead({ date, planBy }: { date: string; planBy: string }) {
  return planBy === date ? date : date + ' (planera senast ' + planBy + ' på grund av helg)'
}

export function AnnualDeadlines({
  periodEnd,
  meeting,
  adopted,
  assessment,
}: {
  periodEnd: string
  meeting: string
  adopted: boolean
  assessment?: FrameworkAssessmentInput
}) {
  const latest = agmDeadline(periodEnd)
  const [planned, setPlanned] = useState(latest)
  const [notice, setNotice] = useState('')
  const when = meeting || planned
  const days = annualDeadlines(periodEnd, when)
  const audit = assessment && assessFramework(assessment).auditRequired
  const privateCompany = assessment?.entity === 'private_ab'
  const today = stockholmToday()
  return (
    <section className="space-y-2 rounded-md border p-4 text-sm" aria-label="Frister för årsstämman">
      <h3 className="font-medium">Årsstämma senast {latest}</h3>
      {!meeting && (
        <label className="block">
          Planerad årsstämma (sparas inte)
          <Input
            className="max-w-[220px]"
            type="date"
            value={planned}
            onChange={(e) => setPlanned(e.target.value)}
          />
        </label>
      )}
      <div aria-live="polite" className="space-y-2">
        {!meeting && today > latest && (
          <p>Fristen har passerat. Ange det faktiska stämmodatumet när stämman har hållits.</p>
        )}
        {when > latest && <p>Stämman ligger efter sexmånadersfristen. Behåll det verkliga datumet.</p>}
        {days ? (
          <>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Kalla till ordinarie stämma tidigast {days.sixWeeks.date} och normalt senast{' '}
                {lead(days.fourWeeks)}.
              </li>
              {privateCompany && (
                <li>
                  Om bolagsordningen medger senare kallelse gäller dess frist, dock senast{' '}
                  {lead(days.twoWeeks)}.
                </li>
              )}
              <li>
                {audit
                  ? 'Revision krävs.'
                  : audit === false
                    ? 'Följ dessa datum vid frivillig revision.'
                    : 'Datumen gäller om bolaget har eller ska ha revisor.'}{' '}
                Lämna årsredovisningen till revisorn senast {lead(days.sixWeeks)}. Revisionsberättelsen ska nå
                styrelsen senast {lead(days.threeWeeks)}.
              </li>
              <li>
                Håll handlingarna tillgängliga för aktieägarna från senast {lead(days.twoWeeks)}.
                {!privateCompany && (
                  <>
                    {' '}
                    För publika bolag med aktier på reglerad eller motsvarande marknad gäller i stället{' '}
                    {lead(days.threeWeeks)}.
                  </>
                )}
              </li>
              <li>
                {meeting && adopted ? 'Efter fastställelsen' : 'Om räkningarna fastställs ' + when} ska
                bestyrkta handlingar och eventuell revisionsberättelse ha kommit in till Bolagsverket senast{' '}
                <strong>{days.filing}</strong>.
              </li>
              <li>
                Ordinarie sjumånadersgräns för förseningsavgift är <strong>{days.feeThreshold}</strong>.
              </li>
            </ul>
            <label className="block">
              Kontrollera kallelsedag (sparas inte)
              <Input
                type="date"
                className="max-w-[220px]"
                value={notice}
                onChange={(e) => setNotice(e.target.value)}
              />
            </label>
            {notice && (
              <p>
                {notice < days.sixWeeks.date
                  ? 'För tidig kallelse.'
                  : notice <= days.fourWeeks.date
                    ? 'Inom ordinarie tidsintervall. Kontrollera bolagsordningen.'
                    : privateCompany && notice <= days.twoWeeks.date
                      ? 'Kräver uttryckligt stöd för denna kortare tid i bolagsordningen.'
                      : 'Utanför det ordinarie tidsintervallet. Kontrollera kallelsen innan ni går vidare.'}
              </p>
            )}
          </>
        ) : (
          <p>Ange en giltig stämmodag efter balansdagen.</p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Kontrollera även kallelsesätt, innehåll och bolagsordning. Fortsatt stämma och undantag från
        avgiftsfristen behöver prövas särskilt. Månadsfrister flyttas till nästa vardag vid helg. Veckorna
        räknas bakåt från stämman. ABL 7 kap. 10, 18–25 och 56 b §§, 9 kap. 28 §. ÅRL 8 kap. 2–3 och 5–6 §§.
        Lag (1930:173).
      </p>
    </section>
  )
}
