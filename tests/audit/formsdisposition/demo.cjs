const esbuild = require(process.cwd() + '/node_modules/esbuild')
esbuild.build({
  bundle: true, jsx: 'automatic', platform: 'browser', outfile: process.env.FORM_OUTPUT + '/ui.js',
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { contents: `
    import {createRoot} from 'react-dom/client'
    import {useState} from 'react'
    import {DispositionReview} from './components/bookkeeping/year-end/DispositionReview'
    import {formatProfitDispositionText} from './lib/bokslut/arsredovisning/disposition'
    const proposal = formatProfitDispositionText({
      currentYearResult: 10000.40, availableFunds: 25000.40, dividend: 5000,
      carriedForward: 20000.40, amountPerShare: null, boardStatement: null,
    })
    function App() {
      const [text, setText] = useState('Sparad text')
      const [locked, setLocked] = useState(false)
      return <form onSubmit={e => {e.preventDefault(); window.submitted = true}}>
        <button type="button" onClick={() => setLocked(!locked)}>Växla lås</button>
        <fieldset disabled={locked}>
          <DispositionReview value={text} onChange={setText} proposal={proposal} saving={false} />
        </fieldset>
      </form>
    }
    createRoot(document.getElementById('root')).render(<App/>)
  `, resolveDir: process.cwd(), loader: 'jsx' },
}).catch(() => { process.exitCode = 1 })
