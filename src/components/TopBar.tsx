import { Download, FolderCode, Moon, Search, Settings2, Menu } from 'lucide-react'
import { useEffect, useState } from 'react'
import { THEMES, useSettings, type ThemeName } from '../settings'
import { InstallButton } from './InstallPanel'
import { cx } from '../lib/utils'

interface Props {
  onOpenPalette: () => void
  onScreensaver: () => void
  onToggleSidebar: () => void
  onOpenInstall: () => void
  routeLabel: string
}

export function TopBar({ onOpenPalette, onScreensaver, onToggleSidebar, onOpenInstall, routeLabel }: Props) {
  const { settings, update } = useSettings()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clock, setClock] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    const close = () => setSettingsOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [settingsOpen])

  return (
    <header
      className="relative z-30 flex h-10 shrink-0 items-center gap-2 border-b px-2"
      style={{ background: 'var(--panel)', borderColor: 'var(--border)' }}
    >
      <button className="btn btn-xs shrink-0" onClick={onToggleSidebar} title="Toggle file tree">
        <Menu size={13} />
      </button>

      <div className="flex shrink-0 items-center gap-1.5 pr-2">
        <FolderCode size={14} className="text-[var(--accent)]" />
        <span className="text-[12px] font-semibold tracking-tight text-[var(--fg-strong)]">
          nullbox<span className="text-[var(--dim)]">://</span>os
        </span>
        <span className="chip chip-accent hidden sm:inline-flex">v1.0</span>
      </div>

      <div className="hidden min-w-0 items-center gap-1 text-[11px] text-[var(--dim)] md:flex">
        <span className="truncate">~/nullbox</span>
        <span className="text-[var(--border)]">›</span>
        <span className="truncate text-[var(--muted)]">{routeLabel}</span>
      </div>

      <button
        onClick={onOpenPalette}
        className="group mx-auto flex h-7 w-full max-w-md items-center gap-2 rounded border px-2.5 text-[11.5px] text-[var(--dim)] transition-colors hover:text-[var(--muted)]"
        style={{ background: 'var(--bg-deep)', borderColor: 'var(--border)' }}
      >
        <Search size={12} className="shrink-0" />
        <span className="truncate">Search tools, screensavers…</span>
        <span className="ml-auto hidden shrink-0 gap-1 sm:flex">
          <kbd>Ctrl</kbd>
          <kbd>K</kbd>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          className="btn btn-primary h-7"
          onClick={onScreensaver}
          title="Launch your default screensaver in fullscreen"
        >
          <Moon size={12} />
          <span className="hidden sm:inline">Sleep / Screensaver Now</span>
          <span className="sm:hidden">Sleep</span>
        </button>

        <InstallButton onOpenPanel={onOpenInstall} />

        <div className="relative">
          <button
            className={cx('btn h-7', settingsOpen && 'bg-[var(--panel-3)]')}
            onClick={(e) => {
              e.stopPropagation()
              setSettingsOpen((v) => !v)
            }}
            title="Settings"
          >
            <Settings2 size={13} />
          </button>
          {settingsOpen && (
            <div
              className="absolute right-0 top-9 z-50 w-72 rounded border p-3 shadow-2xl"
              style={{ background: 'var(--panel)', borderColor: 'var(--border)', animation: 'pop-in 0.12s ease-out' }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="mb-2 text-[10px] uppercase tracking-wider text-[var(--dim)]">Appearance</p>
              <div className="mb-3 grid grid-cols-3 gap-1">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => update('theme', t.id as ThemeName)}
                    className={cx(
                      'flex flex-col items-center gap-1 rounded border px-1 py-1.5 text-[10px] transition-colors',
                      settings.theme === t.id ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--muted)]',
                    )}
                  >
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: t.swatch }} />
                    {t.label}
                  </button>
                ))}
              </div>

              <p className="mb-2 text-[10px] uppercase tracking-wider text-[var(--dim)]">Auto-idle screensaver</p>
              <div className="mb-3 grid grid-cols-4 gap-1">
                {([0, 1, 5, 15] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => update('idleMinutes', m)}
                    className={cx(
                      'rounded border py-1 text-[10.5px] transition-colors',
                      settings.idleMinutes === m
                        ? 'border-[var(--accent)] text-[var(--accent)]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]',
                    )}
                  >
                    {m === 0 ? 'Off' : `${m}m`}
                  </button>
                ))}
              </div>

              <p className="mb-2 text-[10px] uppercase tracking-wider text-[var(--dim)]">Default screensaver</p>
              <select
                value={settings.defaultScreensaver}
                onChange={(e) => update('defaultScreensaver', e.target.value)}
                className="mb-3 w-full text-[11.5px]"
              >
                <option value="matrix">Matrix Digital Rain</option>
                <option value="dvd">Bouncing DVD Logo</option>
                <option value="life">Conway's Game of Life</option>
                <option value="lava">Lava Lamp</option>
                <option value="bsod">Fake BSOD</option>
                <option value="clock">Flip Clock &amp; Orbit</option>
                <option value="visualizer">Audio Visualizer</option>
              </select>

              <label className="flex cursor-pointer items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Show clock in screensavers</span>
                <input
                  type="checkbox"
                  checked={settings.showClockInScreensaver}
                  onChange={(e) => update('showClockInScreensaver', e.target.checked)}
                />
              </label>
              <label className="mt-1.5 flex cursor-pointer items-center justify-between text-[11px] text-[var(--muted)]">
                <span>CRT scanline overlay</span>
                <input type="checkbox" checked={settings.scanlines} onChange={(e) => update('scanlines', e.target.checked)} />
              </label>

              <button
                className="btn btn-xs mt-2 w-full justify-center"
                onClick={() => {
                  setSettingsOpen(false)
                  onOpenInstall()
                }}
              >
                <Download size={10} /> install on this device
              </button>
            </div>
          )}
        </div>

        <span className="hidden shrink-0 items-center gap-1.5 rounded border px-2 py-1 text-[10.5px] text-[var(--muted)] lg:flex" style={{ borderColor: 'var(--border)' }}>
          <span className="live-dot" />
          {clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>
      </div>
    </header>
  )
}
