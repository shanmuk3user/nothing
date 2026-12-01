import { ArrowRight, CornerDownLeft, Moon, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORY_META, SCREENSAVERS, TOOLS, type ToolDef } from '../registry'
import { fuzzyRank, highlight } from '../lib/fuzzy'
import { cx } from '../lib/utils'

interface Props {
  open: boolean
  onClose: () => void
  onOpenTool: (tool: ToolDef) => void
  onScreensaver: () => void
  onTheme: (theme: 'dark' | 'matrix' | 'amber') => void
  onInstall: () => void
}

type Entry =
  | { kind: 'tool'; tool: ToolDef }
  | { kind: 'action'; id: string; label: string; hint: string; run: () => void }

const THEME_ACTIONS = [
  { id: 'theme-dark', label: 'Theme: GitHub Dark', theme: 'dark' as const },
  { id: 'theme-matrix', label: 'Theme: Matrix Green', theme: 'matrix' as const },
  { id: 'theme-amber', label: 'Theme: Amber CRT', theme: 'amber' as const },
]

export function CommandPalette({ open, onClose, onOpenTool, onScreensaver, onTheme, onInstall }: Props) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const entries = useMemo<Entry[]>(() => {
    const actions: Entry[] = [
      {
        kind: 'action',
        id: 'install',
        label: 'Install nullbox on this device (PWA / offline)',
        hint: 'install',
        run: onInstall,
      },
      {
        kind: 'action',
        id: 'sleep',
        label: 'Sleep / Launch screensaver now',
        hint: '⛶',
        run: onScreensaver,
      },
      ...THEME_ACTIONS.map<Entry>((t) => ({
        kind: 'action',
        id: t.id,
        label: t.label,
        hint: 'palette',
        run: () => onTheme(t.theme),
      })),
      ...SCREENSAVERS.map<Entry>((tool) => ({
        kind: 'action',
        id: `wall-${tool.id}`,
        label: `Open ${tool.name} as wallpaper (#/wall/${tool.id})`,
        hint: 'wall',
        run: () => {
          window.location.hash = `#/wall/${tool.id}`
        },
      })),
    ]
    return [...TOOLS.map<Entry>((tool) => ({ kind: 'tool', tool })), ...actions]
  }, [onScreensaver, onTheme, onInstall])

  const results = useMemo(() => {
    const ranked = fuzzyRank(query, entries, (entry) => {
      if (entry.kind === 'tool') {
        const t = entry.tool
        return [t.name, t.file, t.id, ...t.keywords, CATEGORY_META[t.category as keyof typeof CATEGORY_META]?.label ?? 'root']
      }
      return [entry.label, entry.id]
    })
    return ranked.slice(0, 40)
  }, [entries, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setCursor(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  useEffect(() => setCursor(0), [query])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setCursor((c) => Math.min(results.length - 1, c + 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setCursor((c) => Math.max(0, c - 1))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const entry = results[cursor]?.item
        if (!entry) return
        if (entry.kind === 'tool') onOpenTool(entry.tool)
        else entry.run()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, results, cursor, onClose, onOpenTool])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${cursor}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/65 px-4 pt-[10vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-md border shadow-2xl"
        style={{ background: 'var(--panel)', borderColor: 'var(--border)', animation: 'pop-in 0.14s ease-out' }}
      >
        <div className="flex items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: 'var(--border-soft)' }}>
          <Search size={15} className="shrink-0 text-[var(--accent)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools, screensavers, actions…"
            className="w-full border-0 bg-transparent p-0 text-[14px] focus:shadow-none"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd>esc</kbd>
        </div>

        <div ref={listRef} className="max-h-[52vh] overflow-y-auto py-1">
          {results.length === 0 && (
            <p className="px-4 py-8 text-center text-[12px] text-[var(--muted)]">
              no matches for <span className="text-[var(--err)]">“{query}”</span>
            </p>
          )}
          {results.map(({ item, matches, field }, idx) => {
            const text = item.kind === 'tool' ? item.tool.name : item.label
            const sub =
              item.kind === 'tool'
                ? `${CATEGORY_META[item.tool.category as keyof typeof CATEGORY_META]?.dir ?? 'root'}/${item.tool.file}`
                : `action · ${item.hint}`
            const Icon = item.kind === 'tool' ? item.tool.icon : item.id === 'sleep' ? Moon : ArrowRight
            const showHighlight = field === 0
            return (
              <button
                key={item.kind === 'tool' ? `t-${item.tool.id}` : `a-${item.id}`}
                data-idx={idx}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => {
                  if (item.kind === 'tool') onOpenTool(item.tool)
                  else item.run()
                  onClose()
                }}
                className={cx(
                  'flex w-full items-center gap-2.5 px-3 py-[7px] text-left transition-colors',
                  idx === cursor ? 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]' : 'hover:bg-[var(--panel-2)]',
                )}
              >
                <Icon size={14} className="shrink-0" style={{ color: idx === cursor ? 'var(--accent)' : 'var(--muted)' }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px]" style={{ color: idx === cursor ? 'var(--fg-strong)' : 'var(--fg)' }}>
                    {showHighlight
                      ? highlight(text, matches).map((part, i) => (
                          <span key={i} className={part.hit ? 'font-semibold text-[var(--accent)]' : undefined}>
                            {part.char}
                          </span>
                        ))
                      : text}
                  </span>
                  <span className="block truncate text-[10.5px] text-[var(--dim)]">{sub}</span>
                </span>
                {idx === cursor && <CornerDownLeft size={12} className="shrink-0 text-[var(--dim)]" />}
              </button>
            )
          })}
        </div>

        <div
          className="flex items-center justify-between border-t px-3 py-1.5 text-[10px] text-[var(--dim)]"
          style={{ borderColor: 'var(--border-soft)' }}
        >
          <span className="flex items-center gap-3">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> navigate
            </span>
            <span>
              <kbd>↵</kbd> open
            </span>
          </span>
          <span>{results.length} results</span>
        </div>
      </div>
    </div>
  )
}
