// Local audit only. Start from the root of a standalone Next build.
// Keep all workers on the same cores as the single-process baseline.
const cluster = require('node:cluster')
const path = require('node:path')
const workers = Number(process.env.AUDIT_WORKERS)
if (process.env.HOSTNAME !== '127.0.0.1' || process.env.PORT !== '3420' ||
    ![1, 2, 3].includes(workers)) throw Error('Expected loopback audit server with 1–3 workers')
const exec = path.resolve('.next/standalone/server.js')
const timing = path.join(__dirname, 'local-http-timing.cjs')
if (workers === 1) {
  require(timing)
  require(exec)
} else {
  cluster.schedulingPolicy = cluster.SCHED_RR
  cluster.setupPrimary({ exec, execArgv: ['-r', timing] })
  let stopping = false
  function stop() {
    stopping = true
    for (const worker of Object.values(cluster.workers)) worker.process.kill('SIGTERM')
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  cluster.on('exit', () => {
    if (!stopping) {
      process.exitCode = 1
      stop()
    }
  })
  for (let i = 0; i < workers; i++) cluster.fork()
}
