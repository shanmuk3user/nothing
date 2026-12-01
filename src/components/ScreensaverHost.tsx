import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { TOOL_MAP } from '../registry'
import { exitFullscreen, isFullscreenActive, requestFullscreen, subscribeFullscreen } from '../lib/fullscreen'
import { useSettings } from '../settings'
import { WallContext } from '../lib/wall-context'
import { cx } from '../lib/utils'

interface Props {
  toolId: string
  /** Bookmarks (#/wall/xxx) hide the chrome entirely. */
  chrome: boolean
  onExit: () => void
}

/**
 * Full-bleed host for any wallpaper-capable tool. Used both by the "Sleep" button
 * (chrome = true, ESC exits back to the IDE) and by #/wall/<id> bookmarks
 * (chrome = false, perfect for Lively Wallpaper).
 */
export function ScreensaverHost({ toolId, chrome, onExit }: Props) {
  const tool = TOOL_MAP[toolId]
  const { settings } = useSettings()
  const [hiddenCursor, setHiddenCursor] = useState(false)
  const [fsActive, setFsActive] = useState(isFullscreenActive)
  const [fsAttempted, setFsAttempted] = useState(false)
  const [hintVisible, setHintVisible] = useState(true)
  const timer = useRef<number | null>(null)

  // hide the cursor after 2 s of stillness, like a real screensaver
  useEffect(() => {
    const wake = () => {
      setHiddenCursor(false)
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setHiddenCursor(true), 2000)
    }
    wake()
    window.addEventListener('mousemove', wake)
    window.addEventListener('mousedown', wake)
    window.addEventListener('keydown', wake)
    document.body.classList.add('is-screensaver')
    return () => {
      window.removeEventListener('mousemove', wake)
      window.removeEventListener('mousedown', wake)
      window.removeEventListener('keydown', wake)
      if (timer.current) window.clearTimeout(timer.current)
      document.body.classList.remove('is-screensaver')
    }
  }, [])

  // ESC exits (browser already leaves native fullscreen on ESC, we handle the rest)
  useEffect(() => {
    if (!chrome) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (isFullscreenActive()) void exitFullscreen()
        onExit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chrome, onExit])

  useEffect(() => subscribeFullscreen(setFsActive), [])

  // Ask for native fullscreen once mounted. In Lively Wallpaper-style embeds or
  // iframes without allow="fullscreen" this is rejected — we just stay borderless.
  useEffect(() => {
    let cancelled = false
    void requestFullscreen().then(() => {
      if (!cancelled) setFsAttempted(true)
    })
    return () => {
      cancelled = true
    }
  }, [toolId])

  useEffect(() => {
    const t = window.setTimeout(() => setHintVisible(false), 4200)
    return () => window.clearTimeout(t)
  }, [])

  if (!tool) {
    return (
      <div className="fixed inset-0 z-[999] grid place-items-center bg-black text-[var(--err)]">
        <div className="text-center">
          <p className="mb-3">unknown screensaver: {toolId}</p>
          <button className="btn" onClick={onExit}>
            back
          </button>
        </div>
      </div>
    )
  }

  const Tool = tool.component

  return (
    <div
      className={cx('fixed inset-0 z-[999] overflow-hidden bg-black', hiddenCursor && 'cursor-hidden')}
      data-screensaver={toolId}
    >
      <div className="absolute inset-0">
        <WallContext.Provider value>
          <Tool />
        </WallContext.Provider>
      </div>

      {chrome && (
        <>
          <button
            onClick={() => {
              if (isFullscreenActive()) void exitFullscreen()
              onExit()
            }}
            className={cx(
              'absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded border border-white/15 bg-black/45 px-2.5 py-1.5 text-[11px] text-white/70 backdrop-blur transition-opacity hover:text-white',
              hintVisible ? 'opacity-100' : 'opacity-0 hover:opacity-100',
            )}
          >
            <X size={12} /> Exit (ESC)
          </button>
          <div
            className={cx(
              'pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded border border-white/10 bg-black/40 px-3 py-1 text-[10px] tracking-wide text-white/45 backdrop-blur transition-opacity duration-700',
              hintVisible ? 'opacity-100' : 'opacity-0',
            )}
          >
            {tool.name} · ESC to wake ·{' '}
            {fsActive ? 'native fullscreen' : fsAttempted ? 'borderless (fullscreen blocked by embed)' : 'going fullscreen…'}
          </div>
        </>
      )}

      {settings.scanlines && <div className="pointer-events-none absolute inset-0 z-10 scanlines opacity-60" />}
    </div>
  )
}

/**
 * Requests native fullscreen and resolves once the request settles.
 * Exposed for the Sleep button so the browser gesture is consumed synchronously.
 */
export async function enterScreensaverFullscreen(): Promise<boolean> {
  return requestFullscreen()
}
