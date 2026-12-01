import { ChevronDown, ChevronUp, Terminal as TerminalIcon, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SCREENSAVERS, TOOLS } from '../registry'
import { cx } from '../lib/utils'
import type { ThemeName } from '../settings'

export interface TerminalLine {
  id: number
  kind: 'input' | 'output' | 'error' | 'ok' | 'dim'
  text: string
  /** Optional preformatted block (neofetch). */
  block?: string
}

interface Props {
  open: boolean
  onClose: () => void
  onOpenTool: (id: string) => void
  onScreensaver: (id?: string) => void
  onTheme: (theme: ThemeName) => void
  wallMode?: boolean
}

function buildNeofetch(): string {
  const nav = navigator as Navigator & { deviceMemory?: number }
  const browser = /Firefox\//.test(navigator.userAgent)
    ? 'Firefox'
    : /Edg\//.test(navigator.userAgent)
      ? 'Edge'
      : /Chrome\//.test(navigator.userAgent)
        ? 'Chromium'
        : /Safari\//.test(navigator.userAgent)
          ? 'Safari'
          : 'Browser'
  const uptime = Math.round(performance.now() / 1000)
  return `        ╔══════════════╗        user@nullbox
        ║  ▄▄▄▄▄▄▄▄▄▄  ║        ──────────────────────────
        ║  █  ▀▀▀▀  █  ║        OS       Nullbox OS 1.0 (wasm-free)
        ║  █  ▄▄▄▄  █  ║        Host     Your Browser
        ║  █  █  █  █  ║        Kernel   ECMAScript 2020
        ║  █  █  █  █  ║        Shell    nullbox-sh 0.9
        ║  █  █▄▄█  █  ║        DE       React 19 + Vite
        ║  ▀▀▀▀▀▀▀▀▀▀  ║        Theme    IDE Dark
        ╚══════════════╝        Icons    Lucide
                                Backend  none (100% client-side)
                                Storage  localStorage + IndexedDB-free
                                Uptime   ${Math.floor(uptime / 60)}m ${uptime % 60}s on this tab
                                Cores    ${nav.hardwareConcurrency ?? '?'} vCPU · ${nav.deviceMemory ?? '?'} GB RAM
                                Screen   ${window.innerWidth}×${window.innerHeight} @ ${window.devicePixelRatio.toFixed(1)}x
                                Browser  ${browser}`
}

let lineId = 1
function makeLine(kind: TerminalLine['kind'], text: string, block?: string): TerminalLine {
  return { id: lineId++, kind, text, block }
}

export function Terminal({ open, onClose, onOpenTool, onScreensaver, onTheme, wallMode }: Props) {
  const [lines, setLines] = useState<TerminalLine[]>([
    makeLine('dim', 'nullbox-sh 0.9 — type `help` for commands, `apps-list` for everything.'),
    makeLine('dim', 'Ctrl+` toggles this drawer · Ctrl+K opens the palette.'),
  ])
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [histIdx, setHistIdx] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, open])

  const push = (...newLines: TerminalLine[]) => setLines((prev) => [...prev, ...newLines].slice(-500))

  const appsListText = useMemo(
    () =>
      [
        'ID            CATEGORY       WALLPAPER  NAME',
        ...TOOLS.filter((t) => t.category !== 'root').map(
          (t) =>
            `${t.id.padEnd(13)} ${t.category.padEnd(14)} ${(t.wallpaper ? '⛶ yes' : '  no ').padEnd(10)} ${t.name}`,
        ),
      ].join('\n'),
    [],
  )

  const resolveTool = (raw: string) => {
    const q = raw.trim().toLowerCase()
    if (!q) return undefined
    return (
      TOOLS.find((t) => t.id === q) ??
      TOOLS.find((t) => t.file.toLowerCase() === q || t.file.toLowerCase() === `${q}.sh`) ??
      TOOLS.find((t) => t.name.toLowerCase() === q) ??
      TOOLS.find((t) => t.id.startsWith(q)) ??
      TOOLS.find((t) => t.name.toLowerCase().includes(q) || t.keywords.some((k) => k.includes(q)))
    )
  }

  const run = (raw: string) => {
    const trimmed = raw.trim()
    push(makeLine('input', trimmed))
    if (!trimmed) return
    setHistory((h) => [...h, trimmed].slice(-100))
    setHistIdx(null)

    const [cmd, ...rest] = trimmed.split(/\s+/)
    const arg = rest.join(' ')
    const c = cmd.toLowerCase()

    switch (c) {
      case 'help':
        push(
          makeLine('ok', 'available commands'),
          makeLine('output', '  help                  this message'),
          makeLine('output', '  apps-list             list every tool & id'),
          makeLine('output', '  open <tool>           open a tool by id, file or name'),
          makeLine('output', '  screensaver <name>    launch a screensaver fullscreen (default: your pick)'),
          makeLine('output', '  neofetch              system banner'),
          makeLine('output', '  theme <dark|matrix|amber>   switch palette'),
          makeLine('output', '  clear                 clear the terminal'),
          makeLine('dim', 'aliases: ls, list, saver, wall, home, whoami'),
        )
        break
      case 'apps-list':
      case 'apps':
      case 'ls':
      case 'list':
        push(makeLine('output', appsListText))
        break
      case 'open': {
        if (!arg) {
          push(makeLine('error', 'usage: open <tool>   e.g. open matrix'))
          break
        }
        const tool = resolveTool(arg)
        if (!tool) {
          push(makeLine('error', `no such tool: ${arg}`))
          break
        }
        push(makeLine('ok', `launching ${tool.name} → ${tool.file}`))
        onOpenTool(tool.id)
        break
      }
      case 'screensaver':
      case 'saver':
      case 'wall': {
        const tool = arg ? resolveTool(arg) : SCREENSAVERS[0]
        if (!tool || !tool.wallpaper) {
          push(makeLine('error', `not a screensaver: ${arg || '(none)'} — try: ${SCREENSAVERS.map((s) => s.id).join(', ')}`))
          break
        }
        push(makeLine('ok', `entering fullscreen: ${tool.name}`))
        onScreensaver(tool.id)
        break
      }
      case 'neofetch':
        push(makeLine('output', '', buildNeofetch()))
        break
      case 'theme': {
        const t = arg.toLowerCase()
        if (t === 'dark' || t === 'matrix' || t === 'amber') {
          onTheme(t)
          push(makeLine('ok', `theme → ${t}`))
        } else {
          push(makeLine('error', 'usage: theme <dark|matrix|amber>'))
        }
        break
      }
      case 'clear':
        setLines([])
        break
      case 'home':
      case 'profile':
        onOpenTool('profile')
        push(makeLine('ok', 'opened profile.sh'))
        break
      case 'whoami':
        push(makeLine('output', 'guest@localhost — a curious developer with zero backend trust issues.'))
        break
      case 'date':
        push(makeLine('output', new Date().toString()))
        break
      case 'echo':
        push(makeLine('output', arg))
        break
      case 'exit':
      case 'quit':
        onClose()
        break
      default:
        push(makeLine('error', `nullbox-sh: command not found: ${cmd} — try 'help'`))
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      run(input)
      setInput('')
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!history.length) return
      const next = histIdx == null ? history.length - 1 : Math.max(0, histIdx - 1)
      setHistIdx(next)
      setInput(history[next])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (histIdx == null) return
      const next = histIdx + 1
      if (next >= history.length) {
        setHistIdx(null)
        setInput('')
      } else {
        setHistIdx(next)
        setInput(history[next])
      }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault()
      setLines([])
    }
  }

  if (!open) return null

  return (
    <div
      className={cx(
        'flex shrink-0 flex-col border-t',
        wallMode ? 'fixed inset-x-0 bottom-0 z-50' : '',
      )}
      style={{ background: 'var(--bg-deep)', borderColor: 'var(--border)', height: wallMode ? 260 : 240 }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b px-2 py-1" style={{ borderColor: 'var(--border-soft)', background: 'var(--panel-2)' }}>
        <TerminalIcon size={12} className="text-[var(--accent)]" />
        <span className="text-[11px] uppercase tracking-wider text-[var(--muted)]">terminal</span>
        <span className="text-[10px] text-[var(--dim)]">nullbox-sh</span>
        <div className="ml-auto flex items-center gap-1">
          <button className="btn btn-xs" title="Clear (Ctrl+L)" onClick={() => setLines([])}>
            <Trash2 size={11} />
          </button>
          <button className="btn btn-xs" title="Collapse (Ctrl+`)" onClick={onClose}>
            <ChevronDown size={11} />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-[12px] leading-[1.5]">
        {lines.map((line) => (
          <div key={line.id} className="whitespace-pre-wrap break-words">
            {line.kind === 'input' ? (
              <span>
                <span className="text-[var(--accent)]">➜</span> <span className="text-[var(--accent-2)]">~</span>{' '}
                <span className="text-[var(--fg-strong)]">{line.text}</span>
              </span>
            ) : line.block ? (
              <pre className="m-0 overflow-x-auto text-[10.5px] leading-[1.35] text-[var(--muted)]">{line.block}</pre>
            ) : (
              <span
                className={
                  line.kind === 'error'
                    ? 'text-[var(--err)]'
                    : line.kind === 'ok'
                      ? 'text-[var(--accent)]'
                      : line.kind === 'dim'
                        ? 'text-[var(--dim)]'
                        : 'text-[var(--fg)]'
                }
              >
                {line.text}
              </span>
            )}
          </div>
        ))}
        <div className="flex items-center gap-1.5 pt-0.5">
          <span className="text-[var(--accent)]">➜</span>
          <span className="text-[var(--accent-2)]">~</span>
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[12px] focus:shadow-none"
            placeholder="type a command…"
            spellCheck={false}
            autoComplete="off"
            aria-label="Terminal input"
          />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t px-3 py-1 text-[10px] text-[var(--dim)]" style={{ borderColor: 'var(--border-soft)' }}>
        <span className="flex items-center gap-1">
          <ChevronUp size={10} /> history
        </span>
        <span className="flex items-center gap-1">
          <X size={10} /> exit
        </span>
        <span className="ml-auto">{lines.length} lines</span>
      </div>
    </div>
  )
}
