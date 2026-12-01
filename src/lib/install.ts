/**
 * Installation + offline plumbing.
 *
 * - Captures `beforeinstallprompt` so the top bar can offer a native "Install".
 * - Registers the generated service worker (production only) so the installed
 *   app works with the network completely gone.
 * - Sets `data-single-file` when the bundle is a self-contained `file://` build,
 *   where "install" simply means "save this HTML file / add a shortcut".
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
const listeners = new Set<(available: boolean) => void>()

// Registered at module load so any consumer of this module (top bar, palette,
// install panel) reacts immediately — not only after initInstall() runs.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    listeners.forEach((fn) => fn(true))
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    document.documentElement.dataset.installed = 'true'
    listeners.forEach((fn) => fn(false))
  })
}

export function isStandalone(): boolean {
  const nav = window.navigator as Navigator & { standalone?: boolean }
  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null
  return Boolean(media?.matches) || Boolean(nav.standalone)
}

export function isSingleFileBuild(): boolean {
  return document.documentElement.dataset.singleFile === 'true'
}

export function isIos(): boolean {
  const ua = navigator.userAgent
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document)
}

export function isFirefox(): boolean {
  return /Firefox\//.test(navigator.userAgent)
}

export function subscribeInstall(fn: (available: boolean) => void): () => void {
  listeners.add(fn)
  fn(Boolean(deferredPrompt))
  return () => listeners.delete(fn)
}

export function installAvailable(): boolean {
  return Boolean(deferredPrompt)
}

function notify() {
  listeners.forEach((fn) => fn(Boolean(deferredPrompt)))
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable'
  const event = deferredPrompt
  deferredPrompt = null
  notify()
  try {
    await event.prompt()
    const choice = await event.userChoice
    return choice.outcome
  } catch {
    return 'unavailable'
  }
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') return
  if (import.meta.env.DEV) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline caching is a bonus, never a hard failure */
    })
  })
}

/** Boot-time wiring; call once from main.tsx. */
export function initInstall(): void {
  const root = document.documentElement
  // vite-plugin-singlefile inlines the module loader — detect it at runtime
  if (root.innerHTML.includes('/* inlined */') || (window as unknown as { __NULLBOX_SINGLE__?: boolean }).__NULLBOX_SINGLE__) {
    root.dataset.singleFile = 'true'
  }
  if (window.location.protocol === 'file:') root.dataset.singleFile = 'true'

  registerServiceWorker()
}
