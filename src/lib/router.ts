import { useEffect, useState } from 'react'

/**
 * Minimal hash router.
 *   #/                 → home dashboard
 *   #/tool/matrix      → launcher page for the matrix screensaver
 *   #/wall/matrix      → borderless full-bleed screensaver (bookmarkable,
 *                        ideal as a Lively Wallpaper / Wallpaper Engine URL)
 */
export type Route =
  | { kind: 'home' }
  | { kind: 'tool'; id: string }
  | { kind: 'wall'; id: string }

export function parseHash(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '').replace(/\/+$/, '')
  if (!clean) return { kind: 'home' }
  const [head, ...rest] = clean.split('/')
  const id = decodeURIComponent(rest.join('/'))
  if (head === 'tool' && id) return { kind: 'tool', id }
  if ((head === 'wall' || head === 'screensaver') && id) return { kind: 'wall', id }
  if (head === 'tool' || head === 'wall') return { kind: 'home' }
  // bare id → tool
  return { kind: 'tool', id: decodeURIComponent(clean) }
}

export function routeToHash(route: Route): string {
  if (route.kind === 'home') return '#/'
  return `#/${route.kind}/${encodeURIComponent(route.id)}`
}

export function navigate(route: Route, replace = false): void {
  const hash = routeToHash(route)
  if (window.location.hash === hash) return
  if (replace) window.history.replaceState(null, '', hash)
  else window.location.hash = hash
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', onChange)
    onChange()
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

/** Builds a shareable absolute URL for a route. */
export function absoluteUrl(route: Route): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}${routeToHash(route)}`
}
