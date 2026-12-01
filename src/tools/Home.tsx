import { ArrowRight, Cpu, HardDrive, MemoryStick, Monitor, Moon, Pin, PinOff, Search, Sparkles, Terminal, Zap } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CATEGORY_META, CATEGORY_ORDER, SCREENSAVERS, TOOLS, TOOL_MAP, type ToolDef } from '../registry'
import { useSettings } from '../settings'
import { useLocalStorage } from '../lib/hooks'
import { navigate } from '../lib/router'
import { THEMES } from '../settings'
import { cx } from '../lib/utils'

interface Props {
  onOpen?: (tool: ToolDef) => void
  onScreensaver?: () => void
}

const ASCII_LOGO = `███╗   ██╗██╗   ██╗██╗     ██╗     ██████╗  ██████╗ ██╗  ██╗
████╗  ██║██║   ██║██║     ██║     ██╔══██╗██╔═══██╗╚██╗██╔╝
██╔██╗ ██║██║   ██║██║     ██║     ██████╔╝██║   ██║ ╚███╔╝
██║╚██╗██║██║   ██║██║     ██║     ██╔══██╗██║   ██║ ██╔██╗
██║ ╚████║╚██████╔╝███████╗███████╗██████╔╝╚██████╔╝██╔╝ ██╗
╚═╝  ╚═══╝ ╚═════╝ ╚══════╝╚══════╝╚═════╝  ╚═════╝ ╚═╝  ╚═╝`

export function HomeDashboard({ onOpen, onScreensaver }: Props) {
  const { settings, update } = useSettings()
  const [pinned, setPinned] = useLocalStorage<string[]>('pinned', ['matrix', 'notepad', 'arcade'])
  const [uptime, setUptime] = useState(0)

  useEffect(() => {
    const started = performance.now()
    const id = setInterval(() => setUptime(Math.floor((performance.now() - started) / 1000)), 1000)
    return () => clearInterval(id)
  }, [])

  const specs = useMemo(() => {
    const nav = navigator as Navigator & { deviceMemory?: number; hardwareConcurrency?: number }
    const ua = navigator.userAgent
    const browser = /Firefox\//.test(ua)
      ? `Firefox ${ua.match(/Firefox\/([\d.]+)/)?.[1] ?? ''}`
      : /Edg\//.test(ua)
        ? `Edge ${ua.match(/Edg\/([\d.]+)/)?.[1] ?? ''}`
        : /Chrome\/([\d.]+)/.test(ua)
          ? `Chromium ${ua.match(/Chrome\/([\d.]+)/)?.[1] ?? ''}`
          : /Safari\//.test(ua)
            ? `Safari ${ua.match(/Version\/([\d.]+)/)?.[1] ?? ''}`
            : 'Unknown browser'
    const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : /iPhone|iPad/.test(ua) ? 'iOS' : 'Unknown OS'
    return [
      ['OS', os],
      ['Browser', browser],
      ['Cores', `${nav.hardwareConcurrency ?? '?'} vCPU`],
      ['Memory', nav.deviceMemory ? `${nav.deviceMemory} GB` : 'hardware-hidden'],
      ['Viewport', `${window.innerWidth}×${window.innerHeight}`],
      ['DPR', `${window.devicePixelRatio.toFixed(2)}×`],
      ['Timezone', Intl.DateTimeFormat().resolvedOptions().timeZone],
      ['Locale', navigator.language],
      ['Language', navigator.languages?.slice(0, 2).join(', ') ?? navigator.language],
      ['Uptime', `${Math.floor(uptime / 60)}m ${uptime % 60}s`],
      ['Network', navigator.onLine ? 'online' : 'offline'],
      ['Storage', 'localStorage only'],
    ] as Array<[string, string]>
  }, [uptime])

  const pinTools = pinned.map((id) => TOOL_MAP[id]).filter(Boolean)
  const open = (tool: ToolDef) => {
    if (onOpen) onOpen(tool)
    else navigate({ kind: 'tool', id: tool.id })
  }

  return (
    <div className="flex flex-col">
      {/* hero */}
      <div className="relative overflow-hidden border-b bg-grid px-4 py-4" style={{ borderColor: 'var(--border-soft)' }}>
        <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
          <div className="min-w-0">
            <pre className="m-0 overflow-x-auto text-[7px] leading-[1.15] text-[var(--accent)] sm:text-[8.5px] md:text-[10px]" style={{ textShadow: '0 0 14px color-mix(in srgb, var(--accent) 45%, transparent)' }}>
              {ASCII_LOGO}
            </pre>
            <pre className="m-0 mt-1 overflow-x-auto text-[10px] leading-[1.35] text-[var(--muted)]">
{`┌─( guest@nullbox )───────[ ${new Date().toLocaleTimeString('en-GB')} ]──┐
│ OS      Nullbox 1.0 · IDE edition        │
│ Shell   nullbox-sh 0.9                   │
│ Theme   ${settings.theme.padEnd(30)}│
│ Mode    100% client-side · zero backend  │
└───────────────  Ctrl+K  ·  Ctrl+\`  ─────┘`}
            </pre>
          </div>

          <div className="flex flex-col gap-2">
            <div>
              <h1 className="m-0 text-[16px] font-semibold tracking-tight text-[var(--fg-strong)]">
                A developer-shaped OS in a browser tab<span className="text-[var(--accent)]">.</span>
              </h1>
              <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-[var(--muted)]">
                {TOOLS.filter((t) => t.category !== 'root').length} working modules: fullscreen screensavers, security
                &amp; dev utilities, Web Audio synths, ASCII/image labs, live ISS telemetry and two arcade games. Nothing
                to sign up for, nothing uploaded, no ads — every byte runs on your machine.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button className="btn btn-primary" onClick={() => (onScreensaver ? onScreensaver() : navigate({ kind: 'wall', id: settings.defaultScreensaver }))}>
                <Moon size={12} /> Sleep now
              </button>
              <button className="btn" onClick={() => navigate({ kind: 'tool', id: 'notepad' })}>
                <Terminal size={12} /> open notepad
              </button>
              <button className="btn" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}>
                <Search size={12} /> command palette <kbd>Ctrl K</kbd>
              </button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="chip chip-accent"><Zap size={9} /> theme</span>
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => update('theme', t.id)}
                  className={cx('chip transition-colors', settings.theme === t.id && 'chip-accent')}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: t.swatch }} />
                  {t.label}
                </button>
              ))}
              <span className="chip">idle {settings.idleMinutes === 0 ? 'off' : `${settings.idleMinutes}m`}</span>
              <span className="chip">default: {TOOL_MAP[settings.defaultScreensaver]?.name ?? 'matrix'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* pinned + specs */}
      <div className="grid gap-3 p-3 xl:grid-cols-[1fr_1fr]">
        <section className="panel">
          <header className="panel-head">
            <span className="flex items-center gap-1.5"><Pin size={11} /> pinned favourites</span>
            <span className="text-[10px] text-[var(--dim)]">{pinTools.length} pinned</span>
          </header>
          <div className="grid gap-1.5 p-2 sm:grid-cols-2">
            {pinTools.length === 0 && <p className="p-2 text-[11px] text-[var(--dim)]">Pin tools from any tab header to see them here.</p>}
            {pinTools.map((tool) => (
              <div key={tool.id} className="group flex items-center gap-2 rounded border px-2 py-1.5 transition-colors hover:border-[var(--accent)]" style={{ borderColor: 'var(--border-soft)', background: 'var(--panel-2)' }}>
                <tool.icon size={13} className="shrink-0 text-[var(--accent)]" />
                <button className="min-w-0 flex-1 text-left" onClick={() => open(tool)}>
                  <span className="block truncate text-[11.5px] text-[var(--fg)]">{tool.name}</span>
                  <span className="block truncate text-[9.5px] text-[var(--dim)]">{tool.file}</span>
                </button>
                <button
                  className="shrink-0 opacity-0 transition-opacity group-hover:opacity-60 hover:opacity-100"
                  title="Unpin"
                  onClick={() => setPinned((prev) => prev.filter((p) => p !== tool.id))}
                >
                  <PinOff size={11} />
                </button>
              </div>
            ))}
          </div>
          <div className="border-t px-2 py-1.5" style={{ borderColor: 'var(--border-soft)' }}>
            <p className="text-[10px] text-[var(--dim)]">Quick pin:</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {TOOLS.filter((t) => t.category !== 'root' && !pinned.includes(t.id))
                .slice(0, 10)
                .map((t) => (
                  <button key={t.id} className="chip transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]" onClick={() => setPinned((prev) => [...prev, t.id])}>
                    + {t.id}
                  </button>
                ))}
            </div>
          </div>
        </section>

        <section className="panel">
          <header className="panel-head">
            <span className="flex items-center gap-1.5"><Cpu size={11} /> system / neofetch</span>
            <span className="text-[10px] text-[var(--dim)]">hardware probes</span>
          </header>
          <div className="grid grid-cols-1 gap-x-3 p-2 sm:grid-cols-2">
            {specs.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-2 border-b py-[3px] text-[11px] last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
                <span className="text-[var(--dim)]">{k}</span>
                <span className="truncate text-right text-[var(--fg)]">{v}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1.5 border-t p-2" style={{ borderColor: 'var(--border-soft)' }}>
            <Probe icon={<Cpu size={11} />} label="render" value="canvas 2d" />
            <Probe icon={<MemoryStick size={11} />} label="persist" value="localStorage" />
            <Probe icon={<HardDrive size={11} />} label="backend" value="none" />
          </div>
        </section>
      </div>

      {/* screensaver strip */}
      <section className="px-3 pb-3">
        <div className="panel">
          <header className="panel-head">
            <span className="flex items-center gap-1.5"><Monitor size={11} /> screensaver suite</span>
            <button className="text-[10px] text-[var(--dim)] hover:text-[var(--accent)]" onClick={() => document.getElementById('all-modules')?.scrollIntoView({ behavior: 'smooth' })}>
              see all modules →
            </button>
          </header>
          <div className="grid gap-1.5 p-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {SCREENSAVERS.map((tool) => (
              <div key={tool.id} className="group flex flex-col gap-1 rounded border p-2 transition-colors hover:border-[var(--accent)]" style={{ borderColor: 'var(--border-soft)', background: 'var(--panel-2)' }}>
                <div className="flex items-center gap-1.5">
                  <tool.icon size={12} className="text-[var(--accent)]" />
                  <span className="truncate text-[11px] text-[var(--fg)]">{tool.name}</span>
                </div>
                <div className="flex gap-1">
                  <button className="btn btn-xs flex-1" onClick={() => open(tool)}>configure</button>
                  <button className="btn btn-xs btn-primary" title="Launch fullscreen" onClick={() => navigate({ kind: 'wall', id: tool.id })}>
                    ⛶
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* all modules */}
      <section id="all-modules" className="px-3 pb-4">
        <div className="panel">
          <header className="panel-head">
            <span className="flex items-center gap-1.5"><Sparkles size={11} /> all modules</span>
            <span className="text-[10px] text-[var(--dim)]">every tool below is fully implemented</span>
          </header>
          <div className="flex flex-col divide-y" style={{ borderColor: 'var(--border-soft)' }}>
            {CATEGORY_ORDER.map((cat) => {
              const meta = CATEGORY_META[cat]
              const tools = TOOLS.filter((t) => t.category === cat)
              return (
                <div key={cat} className="p-2">
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <meta.icon size={11} className="text-[var(--accent-2)]" />
                    <span className="text-[11px] text-[var(--fg-strong)]">{meta.dir}/</span>
                    <span className="text-[10px] text-[var(--dim)]">{meta.blurb}</span>
                    <span className="ml-auto text-[10px] text-[var(--dim)]">{tools.length}</span>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {tools.map((tool) => (
                      <button
                        key={tool.id}
                        onClick={() => open(tool)}
                        className="group flex items-start gap-2 rounded border p-2 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--panel-2)]"
                        style={{ borderColor: 'var(--border-soft)' }}
                      >
                        <tool.icon size={13} className="mt-0.5 shrink-0 text-[var(--accent)]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11.5px] text-[var(--fg)]">{tool.name}</span>
                          <span className="block text-[10px] leading-snug text-[var(--dim)]">{tool.summary}</span>
                        </span>
                        <ArrowRight size={11} className="mt-0.5 shrink-0 text-[var(--border)] transition-colors group-hover:text-[var(--accent)]" />
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      <footer className="border-t px-4 py-3 text-[10px] leading-relaxed text-[var(--dim)]" style={{ borderColor: 'var(--border-soft)' }}>
        Built with React + TypeScript + Tailwind + Lucide. Inspired by the single-purpose-tool school of
        JasperBernaers.com — reimagined as a persistent IDE workspace. Bookmark any module at{' '}
        <code className="text-[var(--accent)]">#/tool/&lt;id&gt;</code>, or launch a borderless wallpaper at{' '}
        <code className="text-[var(--accent)]">#/wall/&lt;id&gt;</code>.
      </footer>
    </div>
  )
}

function Probe({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded border px-1.5 py-1" style={{ borderColor: 'var(--border-soft)' }}>
      <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-[var(--dim)]">
        {icon} {label}
      </div>
      <div className="truncate text-[10.5px] text-[var(--accent)]">{value}</div>
    </div>
  )
}
