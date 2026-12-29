import type { MonthReview } from '@/lib/salary/agi/month-review'
import { formatCurrency } from '@/lib/utils'

export function MonthReviewNotice({ review, period }: { review: MonthReview; period: string }) {
  if (!review) return null
  return (
    <section role="alert" className="space-y-2 rounded-lg border p-4 text-sm">
      <h3 className="font-semibold">Kontrollera utbetalningsmånad {period}</h3>
      {review.state === 'incomplete' && <p>Hela månaden kunde inte läsas in. Kontrollera löneunderlaget och ladda om sidan.</p>}
      {review.state === 'identity' && <p>Personuppgifter, anställningsnummer eller avgiftskategorier går inte att förena. Stäm av lönerna per person.</p>}
      {review.state === 'specification' && <p>Specifikationsnummer (ruta 570) saknas eller går inte att stämma av. Kontrollera mottagarna och eventuella borttag mot tidigare AGI för månaden.</p>}
      {review.state === 'multiple' && (
        <>
          <p>Preliminärt underlag för {review.runs} aktiva lönekörningar och {review.people} personer. Även körningar under granskning räknas med.</p>
          <p>Skatten beräknas i hela kronor per mottagare efter att utbetalningarna har summerats. Varje mottagare har ett eget specifikationsnummer (ruta 570).</p>
          {review.excluded > 0 && <p>Uteslutna lönerader vid rättelse (ingår inte i beloppen) {review.excluded}</p>}
          <dl className="grid gap-2 sm:grid-cols-2">
            {Object.entries({
              Bruttolön: review.gross, Nettolön: review.net,
              'Avdragen skatt': review.totalTax, Arbetsgivaravgifter: review.totalAvgifterAmount,
            }).map(([label, amount]) => (
              <div key={label}><dt>{label}</dt><dd className="font-medium tabular-nums">{formatCurrency(amount)}</dd></div>
            ))}
          </dl>
          {review.differences > 0 && <p className="text-destructive">Ungdomsavgiften avviker från beräkningen med ett månadstak per person. Kontrollera underlag och manuella ändringar för {review.differences} berörda.</p>}
          <p>Kontrollera även frånvaro och tidigare inlämningar separat. Nordklart kan ännu inte skapa en gemensam AGI för flera körningar.</p>
        </>
      )}
      <p>AGI-export, inlämning och skattebetalning för den enskilda körningen är spärrade här.</p>
    </section>
  )
}
