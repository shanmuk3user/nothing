import { CircleDot, Cpu, Globe2, Lock, Maximize2, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'

interface Props {
  path: string
  onToggleTerminal: () => void
  onOpenPalette: () => void
  onScreensaver: () => void
  canWallpaper: boolean
}

export function StatusBar({ path, onToggleTerminal, onOpenPalette, onScreensaver, canWallpaper }: Props) {
  const [online, setOnline] = useState(navigator.onLine)
  const [clock, setClock] = useState(() => new Date())

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    const id = setInterval(() => setClock(new Date()), 1000)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
      clearInterval(id)
    }
  }, [])

  return (
    <footer
      className="flex h-6 shrink-0 items-center gap-3 overflow-hidden border-t px-2 text-[10.5px]"
      style={{ background: 'var(--panel-2)', borderColor: 'var(--border)' }}
    >
      <span className="flex shrink-0 items-center gap-1 text-[var(--accent)]" title="No servers, no uploads, no tracking">
        <Lock size={10} /> 100% Client-Side
        <span className="text-[var(--dim)]">•</span> Zero Uploads
        <span className="text-[var(--dim)]">•</span> Offline Ready
      </span>

      <span className="hidden min-w-0 items-center gap-1 truncate text-[var(--dim)] sm:flex" title={path}>
        <CircleDot size={9} className="shrink-0 text-[var(--accent-2)]" />
        <span className="truncate text-[var(--muted)]">{path}</span>
      </span>

      <div className="ml-auto flex shrink-0 items-center gap-2.5 text-[var(--dim)]">
        <button
          className="flex items-center gap-1 transition-colors hover:text-[var(--fg)] disabled:opacity-40"
          onClick={onScreensaver}
          disabled={!canWallpaper}
          title="Open this tool as a borderless wallpaper URL"
        >
          <Maximize2 size={10} /> wallpaper
        </button>
        <button className="flex items-center gap-1 transition-colors hover:text-[var(--fg)]" onClick={onOpenPalette}>
          <Cpu size={10} /> <kbd>Ctrl K</kbd>
        </button>
        <button className="flex items-center gap-1 transition-colors hover:text-[var(--fg)]" onClick={onToggleTerminal}>
          <kbd>Ctrl `</kbd>
        </button>
        <span className="hidden items-center gap-1 md:flex" title={online ? 'Network available (ISS feed)' : 'Offline — using cached fallback'}>
          {online ? <Globe2 size={10} /> : <WifiOff size={10} className="text-[var(--warn)]" />}
          {online ? 'online' : 'offline'}
        </span>
        <span className="hidden tabular-nums lg:inline">
          {clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>
      </div>
    </footer>
  )
}
