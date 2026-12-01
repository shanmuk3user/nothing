import { ArrowLeft, CornerDownRight, Moon, Pin, PinOff, Terminal } from 'lucide-react'
import type { ReactNode } from 'react'
import { TOOL_MAP, type ToolDef } from '../registry'
import { absoluteUrl } from '../lib/router'
import { copyText } from '../lib/utils'
import { useState } from 'react'

interface Props {
  tool: ToolDef
  children: ReactNode
  onHome: () => void
  onScreensaver: () => void
  onToggleTerminal: () => void
  pinned: string[]
  onTogglePin: (id: string) => void
}

export function ToolFrame({ tool, children, onHome, onScreensaver, onToggleTerminal, pinned, onTogglePin }: Props) {
  const [copied, setCopied] = useState(false)
  const isPinned = pinned.includes(tool.id)

  const copyWallLink = async () => {
    const ok = await copyText(absoluteUrl({ kind: 'wall', id: tool.id }))
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* tab strip */}
      <div className="flex h-8 shrink-0 items-stretch overflow-x-auto border-b" style={{ borderColor: 'var(--border)', background: 'var(--panel-2)' }}>
        <button
          onClick={onHome}
          className="flex shrink-0 items-center gap-1.5 border-r px-3 text-[11.5px] text-[var(--muted)] transition-colors hover:text-[var(--fg-strong)]"
          style={{ borderColor: 'var(--border)' }}
          title="Back to profile.sh"
        >
          <ArrowLeft size={11} /> profile.sh
        </button>
        <div
          className="flex min-w-0 shrink items-center gap-2 border-r px-3 text-[11.5px]"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg)',
            color: 'var(--fg-strong)',
            boxShadow: 'inset 0 2px 0 var(--accent)',
          }}
        >
          <tool.icon size={12} className="text-[var(--accent)]" />
          <span className="truncate">{tool.file}</span>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1 px-2">
          {tool.wallpaper && (
            <button className="btn btn-xs" onClick={copyWallLink} title="Copy bookmarkable wallpaper URL">
              <CornerDownRight size={11} /> {copied ? 'copied!' : 'wall url'}
            </button>
          )}
          <button
            className="btn btn-xs"
            onClick={() => onTogglePin(tool.id)}
            title={isPinned ? 'Unpin from profile' : 'Pin to profile'}
          >
            {isPinned ? <PinOff size={11} /> : <Pin size={11} />}
          </button>
          <button className="btn btn-xs" onClick={onToggleTerminal} title="Toggle terminal (Ctrl+`)">
            <Terminal size={11} />
          </button>
          {tool.screensaver && (
            <button className="btn btn-xs btn-primary" onClick={onScreensaver} title="Run fullscreen (ESC to exit)">
              <Moon size={11} /> sleep
            </button>
          )}
        </div>
      </div>

      {/* breadcrumb */}
      <div className="flex shrink-0 items-center gap-1.5 border-b px-3 py-1 text-[10.5px] text-[var(--dim)]" style={{ borderColor: 'var(--border-soft)' }}>
        <span>~/nullbox</span>
        <span>›</span>
        <span>{tool.category === 'root' ? '' : `${tool.category}/`}</span>
        <span className="text-[var(--muted)]">{tool.file}</span>
        <span className="ml-auto hidden truncate md:inline">{tool.summary}</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  )
}

export function toolPath(tool: ToolDef | null): string {
  if (!tool) return '~/nullbox/profile.sh'
  return tool.category === 'root' ? `~/nullbox/${tool.file}` : `~/nullbox/${tool.category}/${tool.file}`
}

export function siblingTools(id: string): ToolDef[] {
  const tool = TOOL_MAP[id]
  if (!tool) return []
  return Object.values(TOOL_MAP).filter((t) => t.category === tool.category && t.id !== id)
}
