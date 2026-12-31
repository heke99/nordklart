// Disposable standalone build only. Store no remote address or request data.
const { performance } = require('node:perf_hooks')

function observeLoop(server, sample) {
  const sockets = new WeakMap()
  const original = server.emit
  server.emit = function (kind, ...args) {
    if (kind === 'connection') sockets.set(args[0], { at: Date.now(), uses: 0 })
    if (kind === 'request') {
      const connection = sockets.get(args[0].socket)
      if (connection) connection.uses++
    }
    return original.call(this, kind, ...args)
  }
  const timer = setInterval(() => {
    const { active, idle } = performance.eventLoopUtilization()
    const { user, system } = process.cpuUsage()
    sample({ worker: process.pid, at: Date.now(), active, idle, cpu: (user + system) / 1000 })
  }, 100).unref()
  return {
    timing(request) {
      const connection = sockets.get(request.socket)
      if (!connection) return {}
      return { worker: process.pid, connection: connection.at, reused: connection.uses > 1 }
    },
    close() {
      clearInterval(timer)
      server.emit = original
    },
  }
}

module.exports = { observeLoop }
