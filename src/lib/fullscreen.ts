/**
 * Fullscreen API helper. Must be called from a user gesture for the browser to
 * grant the request; callers fall back to a fixed-position overlay when the API
 * is unavailable (e.g. inside an iframe without allow="fullscreen").
 */

export type FullscreenListener = (isFullscreen: boolean) => void

const listeners = new Set<FullscreenListener>()

export function isFullscreenActive(): boolean {
  return Boolean(document.fullscreenElement)
}

export function subscribeFullscreen(fn: FullscreenListener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit() {
  const active = isFullscreenActive()
  listeners.forEach((fn) => fn(active))
}

if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', emit)
  document.addEventListener('webkitfullscreenchange', emit)
}

/** Requests fullscreen on the document root. Resolves true if we entered it. */
export async function requestFullscreen(): Promise<boolean> {
  if (isFullscreenActive()) return true
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void
  }
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen()
    return isFullscreenActive()
  } catch {
    return false
  }
}

export async function exitFullscreen(): Promise<void> {
  if (!isFullscreenActive()) return
  try {
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void }
    if (doc.exitFullscreen) await doc.exitFullscreen()
    else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen()
  } catch {
    /* ignore */
  }
}

export function toggleFullscreen(): Promise<boolean> {
  return isFullscreenActive() ? exitFullscreen().then(() => false) : requestFullscreen()
}
