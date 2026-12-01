import { Check, Download, HardDrive, Laptop, Smartphone, Terminal, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  isFirefox,
  isIos,
  isSingleFileBuild,
  isStandalone,
  installAvailable,
  promptInstall,
  subscribeInstall,
} from '../lib/install'
import { WINDOWS_APP_URL, WINDOWS_SETUP_URL } from '../lib/downloads'
import { copyText, cx } from '../lib/utils'

interface Props {
  open: boolean
  onClose: () => void
}

export function useInstallState() {
  const [available, setAvailable] = useState(installAvailable())
  const [installed] = useState(() => isStandalone() || document.documentElement.dataset.installed === 'true')
  useEffect(() => subscribeInstall(setAvailable), [])
  return { available, installed, standalone: isStandalone() }
}

/** Compact button used in the top bar. */
export function InstallButton({ onOpenPanel }: { onOpenPanel: () => void }) {
  const { available, standalone } = useInstallState()
  const [busy, setBusy] = useState(false)
  if (standalone) return null

  const onClick = async () => {
    if (available) {
      setBusy(true)
      const outcome = await promptInstall()
      setBusy(false)
      if (outcome !== 'accepted') onOpenPanel()
      return
    }
    onOpenPanel()
  }

  return (
    <button className="btn h-7" onClick={onClick} disabled={busy} title="Install as a desktop app">
      <Download size={12} />
      <span className="hidden md:inline">{available ? 'Install' : 'Install app'}</span>
    </button>
  )
}

export function InstallPanel({ open, onClose }: Props) {
  const { installed, standalone } = useInstallState()
  const [tab, setTab] = useState<'browser' | 'desktop' | 'single'>(() => (isSingleFileBuild() ? 'single' : 'browser'))

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const chromeSteps = [
    'Open nullbox in Chrome, Edge, Brave or Arcade — any Chromium browser.',
    'Click the ⊕ install icon in the address bar, or the Install button in the top bar.',
    'Choose "Install". nullbox gets its own window, dock/taskbar icon and Start-menu entry.',
  ]

  const firefoxSteps = [
    'Firefox has no PWA installer — use the Firefox-based Zen/Floorp, or any Chromium browser for install.',
    'In plain Firefox, bookmark the page and set it as a pinned tab or your homepage instead.',
  ]

  const iosSteps = [
    'Open nullbox in Safari on iOS/iPadOS.',
    'Tap the Share sheet, then "Add to Home Screen".',
    'It launches full-screen without Safari chrome.',
  ]

  const desktopSteps = [
    'Run npm run build:windows (needs Zig) → produces releases/nullbox-setup.exe.',
    'Double-click nullbox-setup.exe: tick your shortcuts, press Install, done — no admin prompt.',
    'The installed launcher opens this same app in your browser and runs the screensavers natively.',
  ]
  const desktopCmd = 'nullbox.exe /portable     settings live next to the exe instead of %APPDATA%'

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/65 px-4 py-10 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-md border shadow-2xl"
        style={{ background: 'var(--panel)', borderColor: 'var(--border)', animation: 'pop-in 0.14s ease-out' }}
      >
        <header className="flex items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: 'var(--border-soft)' }}>
          <Download size={15} className="text-[var(--accent)]" />
          <h2 className="m-0 text-[13px] font-semibold text-[var(--fg-strong)]">Install nullbox on your PC</h2>
          {(installed || standalone) && <span className="chip chip-accent">installed ✓</span>}
          <button className="btn btn-xs ml-auto" onClick={onClose} title="Close (Esc)">
            <X size={12} />
          </button>
        </header>

        <div className="flex gap-1 border-b px-2 pt-2" style={{ borderColor: 'var(--border-soft)' }}>
          {[
            { id: 'browser' as const, label: 'Browser install (PWA)', icon: <Laptop size={12} /> },
            { id: 'desktop' as const, label: 'Windows installer', icon: <HardDrive size={12} /> },
            { id: 'single' as const, label: 'Wallpaper / screensaver', icon: <Terminal size={12} /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cx(
                'flex items-center gap-1.5 rounded-t border border-b-0 px-2.5 py-1.5 text-[11px] transition-colors',
                tab === t.id
                  ? 'border-[var(--border)] bg-[var(--bg)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--fg)]',
              )}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-3">
          {tab === 'browser' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  className="btn btn-primary"
                  onClick={async () => {
                    const outcome = await promptInstall()
                    if (outcome === 'accepted') onClose()
                  }}
                  disabled={!installAvailable()}
                  title={installAvailable() ? 'Show the native install prompt' : 'Not offered yet — use the address-bar install icon'}
                >
                  <Download size={12} /> {installAvailable() ? 'Install now' : 'Native prompt unavailable'}
                </button>
                <span className="chip">Chromium · Edge · Brave</span>
                <span className="chip">works offline after first load</span>
              </div>
              <Steps title="Chrome / Edge / Brave" steps={chromeSteps} />
              {isFirefox() && <Steps title="Firefox (detected)" steps={firefoxSteps} tone="warn" />}
              {isIos() && <Steps title="iPhone / iPad (Safari)" steps={iosSteps} tone="info" icon={<Smartphone size={11} />} />}
              <div className="rounded border p-2 text-[10.5px] leading-relaxed text-[var(--dim)]" style={{ borderColor: 'var(--border-soft)', background: 'var(--panel-2)' }}>
                After installing, the app is served from its own offline cache — no network needed, and your notes,
                pins, high scores and screensaver settings live in that install&apos;s <code>localStorage</code>.
              </div>
            </div>
          )}

          {tab === 'desktop' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                <a className="btn btn-primary" href={WINDOWS_SETUP_URL} download="nullbox-setup.exe">
                  <Download size={12} /> nullbox-setup.exe
                </a>
                <a className="btn" href={WINDOWS_APP_URL} download="nullbox.exe">
                  <Download size={12} /> nullbox.exe (no installer)
                </a>
                <span className="chip">Windows 10 / 11 · x64 · ~1.8 MB</span>
              </div>
              <Steps title="Install it with the setup program" steps={desktopSteps} />
              <CodeBlock value={desktopCmd} label="Prefer no installer? The bare exe runs on its own" />
              <CodeBlock
                value={`open -na "Google Chrome" --args --app="file:///Users/you/nullbox/index.html"`}
                label="macOS: app-mode launcher"
              />
              <CodeBlock
                value={`google-chrome --app="file:///home/you/nullbox/index.html"`}
                label="Linux: app-mode launcher"
              />
              <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
                Everything is inlined into one ~550 kB file, so it also runs from a USB stick or an email attachment
                (some browsers block scripts in <code>file://</code> mail attachments — copy it to disk first).
              </p>
            </div>
          )}

          {tab === 'single' && (
            <div className="flex flex-col gap-3">
              <Steps
                title="Fullscreen wallpapers & screensavers"
                steps={[
                  'Bookmark any borderless route: #/wall/matrix, #/wall/lava, #/wall/clock, #/wall/bsod …',
                  'Lively Wallpaper (Windows): Add Wallpaper → choose a URL, paste the route URL.',
                  'Wallpaper Engine (Windows): use a Web wallpaper and point it at the same URL.',
                  'macOS screensaver: wrap the URL with WebViewScreenSaver or Plash.',
                  'Press F11 (or ⛶ inside a tool) for true fullscreen; ESC always returns to the IDE.',
                ]}
              />
              <CodeBlock value={`${window.location.origin}${window.location.pathname}#/wall/matrix`} label="current base + wallpaper route" />
              <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
                Wallpaper hosts usually cannot grant the fullscreen API — that is fine: those routes are already
                borderless, hide the cursor after two seconds and loop forever.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Steps({ title, steps, tone, icon }: { title: string; steps: string[]; tone?: 'warn' | 'info'; icon?: React.ReactNode }) {
  return (
    <div>
      <p
        className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider"
        style={{ color: tone === 'warn' ? 'var(--warn)' : tone === 'info' ? 'var(--accent-2)' : 'var(--muted)' }}
      >
        {icon ?? <Check size={11} />} {title}
      </p>
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-[var(--fg)]">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-[9.5px] tabular-nums" style={{ background: 'var(--panel-3)', color: 'var(--accent)' }}>
              {i + 1}
            </span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function CodeBlock({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[9.5px] uppercase tracking-wider text-[var(--dim)]">{label}</span>
        <button
          className="text-[10px] text-[var(--accent-2)] hover:underline"
          onClick={async () => {
            if (await copyText(value)) {
              setCopied(true)
              setTimeout(() => setCopied(false), 1400)
            }
          }}
        >
          {copied ? 'copied ✓' : 'copy'}
        </button>
      </div>
      <code className="block select-all break-all rounded border p-2 text-[10.5px] text-[var(--accent)]" style={{ borderColor: 'var(--border)', background: 'var(--bg-deep)' }}>
        {value}
      </code>
    </div>
  )
}
