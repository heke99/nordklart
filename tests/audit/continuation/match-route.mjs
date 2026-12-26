// Match sanitized inventory paths for reports. Only the extension dispatcher has a catch-all.
export function matchRoute(routes, method, url) {
  const parts = url.pathname.split('/')
  const matching = routes.filter((r) => {
    if (!r.methods.includes(method)) return false
    if (r.path === '/api/extensions/ext/[...path]') {
      return url.pathname.startsWith('/api/extensions/ext/') && parts.slice(4).every(Boolean)
    }
    const p = r.path.split('/')
    return (
      p.length === parts.length &&
      p.every(
        (segment, i) =>
          segment === parts[i] ||
          (/^\[.+\]$/.test(segment) && parts[i]) ||
          (segment === '[slug].md' && /^[a-z0-9-]+\.md$/.test(parts[i])),
      )
    )
  })
  const route = matching.find((r) => r.path === url.pathname) ?? (matching.length === 1 ? matching[0] : null)
  if (!route) throw Error('Expected one inventoried method')
  return route.path
}
