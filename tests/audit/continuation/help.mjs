import { suite, origin } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { read } from '../inventory.mjs'
const source = read('app/(dashboard)/help/page.tsx')
const terms = [...source.matchAll(/\n    term: '([^']+)',[\s\S]*?\n    category: '([^']+)',/g)].map(
  ([, name, group]) => ({ name, group }),
)
if (!terms.length) throw Error('Missing glossary terms')
const all = terms.map((t) => t.name)
await suite('help', async ({ compare, blocked }) => {
  const browser = await launch()
  try {
    for (const width of [1440, 390]) {
      const check = (title, actual, expected) => compare(width + ' · ' + title, actual, expected)
      const ctx = await context(browser, 'owner', width)
      const page = await ctx.newPage()
      try {
        await page.goto(origin + '/help')
        const main = page.getByRole('main').last()
        const labels = main.locator('button h3')
        await labels.first().waitFor()
        const activate = (button) => (width === 390 ? button.tap() : button.click())
        check('Samtliga ord i ordning', await labels.allTextContents(), all)
        for (const group of new Set(terms.map((t) => t.group))) {
          const title = group[0].toUpperCase() + group.slice(1)
          await activate(main.getByRole('button', { name: title, exact: true }))
          const expected = terms.filter((t) => t.group === group).map((t) => t.name)
          check('Filter ' + title, await labels.allTextContents(), expected)
          await activate(main.getByRole('button', { name: 'Alla', exact: true }))
          check('Alla efter ' + title, await labels.count(), all.length)
        }
        for (const name of all) {
          const heading = main.getByRole('heading', { name, exact: true }).first()
          const button = heading.locator('xpath=ancestor::button[1]')
          const desc = await button.locator('p').textContent()
          await activate(button)
          const opened = button.locator('xpath=following-sibling::div[1]/p')
          await opened.waitFor()
          check('Öppna ' + name, (await opened.textContent()) === desc && desc.length > 0, true)
          await activate(button)
          await button.locator('p').waitFor()
          check('Stäng ' + name, await opened.count(), 0)
        }
        const search = main.locator('input').first()
        await search.fill('f-SKATT')
        check('Skiftlägesokänslig sökning', (await labels.allTextContents()).includes('F-skatt'), true)
        await search.fill('labbutanförordlista')
        check('Sökning utan träff', await labels.count(), 0)
        await search.clear()
        check('Återställ hela listan', await labels.allTextContents(), all)
      } catch (e) {
        blocked('Ordlista ' + width, e.name)
        console.log(
          e.stack
            .split('\n')
            .filter((l) => l.includes('help.mjs:'))
            .map((l) => l.split('help.mjs:').pop()),
        )
      } finally {
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
  }
})
