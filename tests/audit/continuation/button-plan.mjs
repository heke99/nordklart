// Findings and evidence at different resolutions must never be treated as a passed click.
// Repeated captions in mutable lists are linked to a checked group, never to a presumed row identity.
const dates = ['Hela året', 'Hittills i år', 'Denna månad', 'Förra månaden', 'Detta kvartal', 'Anpassat']
const reports = ['income-statement', 'balance-sheet', 'balansrapport', 'resultatrapport']
function next(view, label, ready) {
  if (!label) return 'Ge knappen ett namn. Kontrollera uppläsning, fokus, handling och resultat.'
  if (ready === 'DISABLED')
    return 'Verifiera varför knappen är inaktiv. Uppfyll villkoret och följ samma val till resultatet.'
  if (/BankID|betalfil|Kontakta support|Skicka|Anslut|Synkronisera/.test(label))
    return 'Prova i separat testmiljö. Stäm av kvittens, avbrott och omförsök utan dubbla händelser.'
  if (/Radera|Ta bort|Återkalla|Avyttra|Avsluta/.test(label))
    return 'Avbryt först. Bekräfta på tillfälliga testdata och kontrollera historiken efter omladdning.'
  if (/Spara|Bekräfta|Skapa|Lägg till|Ändra/.test(label))
    return 'Prova ogiltigt och giltigt underlag. Läs tillbaka alla fält efter nytt försök och omladdning.'
  if (/Exportera|PDF|Ladda ner/.test(label))
    return 'Öppna filen och jämför urval, rader, totalsumma och period med SQL.'
  if (view.startsWith('/reports/'))
    return 'Jämför valt intervall, rad och total med SQL före och efter omladdning.'
  if (view.startsWith('/salary'))
    return 'Kontrollera anställd, period, underlag och belopp mot lön, AGI och betalfil.'
  if (view.startsWith('/transactions'))
    return 'Stäm av bankrad och dokument. Avbryt och kontrollera saldon efter ett enda bekräftat försök.'
  if (view.startsWith('/settings'))
    return 'Kontrollera ändring, avbryt och spara i eget testkonto. Öppna på nytt efter inloggning.'
  if (view.startsWith('/invoices') || view.startsWith('/supplier-invoices'))
    return 'Kontrollera rätt dokument, status, moms, restbelopp och journalspår efter åtgärd.'
  return 'Prova med tryck och tangentbord. Kontrollera mål, återgång och att bara avsedd ändring består.'
}
export function buttonPlan(matrix, proofs) {
  const byName = new Map(proofs.map((r) => [r[0], r]))
  const bySuite = (name) => proofs.filter((r) => r[0].startsWith(name + '-'))
  const select = (name, test) =>
    bySuite(name)
      .filter((r) => test(r[2]))
      .map((r) => r[0])
  return matrix.map((row) => {
    const [view, role, width, index, area, label, ready, rechecked, menu] = row
    const base = [view, role, width, index, area, label, rechecked || ready]
    function add(level, refs, follow) {
      if (!refs.length || refs.some((ref) => !byName.has(ref)))
        throw Error('Missing button evidence for ' + view + ' ' + label)
      const names = refs.length > 4 ? [refs[0], refs.at(-1)] : refs
      return [...base, level, names.join(refs.length > 4 ? ' … ' : ', '), follow]
    }
    if (menu !== 'Utanför menyprovet')
      return add(
        'Menyprov',
        row.slice(13, 15).filter(Boolean),
        'Följ ett annat val och återgång med osparad ändring. Kontrollera aktivt bolag och sparade uppgifter.',
      )
    const matches = (suite, test) =>
      select(suite, (n) => n.startsWith(role + ' ' + width + ' px ') && test(n))
    if (view === '/bookkeeping' && label === 'Testpost')
      return add(
        'Radgrupp',
        matches('VOUCHERBUTTONS', (n) => /Testpost \d+ verifikat/.test(n)),
        '20 rader per roll och bredd. Kontrollera nästa sida samt återgång efter ändrad sortering.',
      )
    if (label === 'Visa verifikat' && ['/reports/supplier-ledger', '/reports/trial-balance'].includes(view)) {
      const title = view.endsWith('/trial-balance') ? 'Förenklad' : 'Reskontra rad'
      return add(
        'Radgrupp',
        matches('VOUCHERBUTTONS', (n) => n.includes(title) && n.includes('Visa verifikat, totalsumma')),
        'Lägg till saknade verifikat i ett nytt underlag. Jämför varje länk och rad mot SQL även i detaljerad vy.',
      )
    }
    if (view === '/agency/clients' && label === 'Öppna')
      return add(
        'Annat urval',
        select(width === '390' ? 'ROWMOBILE' : 'ROWDESKTOP', () => true),
        'Andra konsultkonton. Kontrollera just denna roll utan centrering, valt bolag och återgång. Se F116.',
      )
    if (
      view === '/transactions' &&
      [
        'Bokför',
        'Fler åtgärder',
        'Matcha mot leverantörsfaktura',
        'Matcha mot kundfaktura',
        'Öppna bifogat underlag',
      ].includes(label)
    ) {
      const attachment = label === 'Öppna bifogat underlag'
      const records = select('ROWACTIONS', (n) =>
        attachment
          ? /bilagans knapp|hämta tidigare bilaga/.test(n)
          : n.includes(label.replace(' mot ', ' ') + ' synlig knapp'),
      )
      return add(
        role === 'viewer' && width === '390' ? 'Radgrupp' : 'Annat urval',
        records,
        attachment
          ? 'Läsroll på mobil. Bilagorna saknades. Prova med filer och jämför innehåll.'
          : 'Läsroll på mobil. Dialog provad utan beslut. Kontrollera avbrott och bekräftelse med rätt roll samt spår i SQL.',
      )
    }
    if (view === '/help' && role === 'owner' && label !== 'Kontakta support' && area !== 'navigation') {
      const prefix = width + ' · '
      const ids = select(
        'HELP',
        (n) =>
          n.startsWith(prefix) &&
          (n === prefix + 'Filter ' + label ||
            (label === 'Alla' && n.startsWith(prefix + 'Alla efter ')) ||
            ['Öppna ', 'Stäng '].some(
              (word) =>
                n.startsWith(prefix + word) && label.startsWith(n.slice((prefix + word).length) + ' '),
            )),
      )
      if (ids.length)
        return add(
          'Riktat prov',
          ids,
          'Kontrollera kombination av filter och sökning samt fokus när förklaringen stängs.',
        )
    }
    if (reports.some((slug) => view === '/reports/' + slug) && dates.includes(label)) {
      return add(
        'Riktat prov',
        select('DATEBUTTONS', (n) => n.startsWith(width + ' ' + view.slice(9) + ' · ' + label)),
        'Intervall har provats. Stäm av belopp i vy och fil vid snabba byten och efter omladdning. Se F188–191.',
      )
    }
    if (view === '/settings/tax' && label === 'Spara ändringar')
      return add(
        'Riktat prov',
        select('TAXVIEW', (n) => n === width + ' · Spara moms, kontakt och preliminärskatt'),
        'Sparandet föll. Kontrollera kombinerade och separata ändringar efter schemaavstämning. Se F169.',
      )
    if (
      area === 'navigation' &&
      (label === 'Logga ut' || /^(Bolagsarbetsyta|Byråarbetsyta|Platform admin) /.test(label))
    ) {
      const logout = label === 'Logga ut'
      const mode = label.startsWith('Bolag') ? 'company' : label.startsWith('Byrå') ? 'agency' : 'platform'
      const refs = select(
        'MODEBUTTONS',
        (n) => n === role + ' ' + width + ' ' + (logout ? 'Logga ut via sidomeny' : 'Rätt adress ' + mode),
      )
      if (refs.length)
        return add(
          'Annat urval',
          refs,
          logout
            ? 'Samma meny i valt typfall. Prova efter osparad ändring på denna sida och kontrollera landningssida.'
            : 'Samma kontroll i valt typfall. Prova byte och återgång från denna sida med korrekt markerat läge. Se F192.',
        )
    }
    return [...base, 'Utan koppling', '', next(view, label, rechecked || ready)]
  })
}
