import { ChevronDown, ChevronRight, FileCode2, FolderOpen, Terminal, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CATEGORY_META, CATEGORY_ORDER, TOOLS, type ToolDef } from '../registry'
import { cx } from '../lib/utils'

interface SidebarProps {
  activeId: string | null
  onOpen: (tool: ToolDef) => void
  onToggleTerminal: () => void
  collapsed: boolean
  onCollapse: () => void
  pinned: string[]
}

export function Sidebar({ activeId, onOpen, onToggleTerminal, collapsed, onCollapse, pinned }: SidebarProps) {
  const [open, setOpen] = useState<Record<string, boolean>>({
    screensavers: true,
    'security-dev': true,
    'media-audio': false,
    'space-retro': false,
  })

  // auto-expand the folder holding the active tool
  useEffect(() => {
    if (!activeId) return
    const tool = TOOLS.find((t) => t.id === activeId)
    if (tool && tool.category !== 'root' && !open[tool.category]) {
      setOpen((prev) => ({ ...prev, [tool.category]: true }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])

  if (collapsed) {
    return (
      <aside className="flex w-11 shrink-0 flex-col items-center gap-1 border-r py-2" style={{ background: 'var(--panel)', borderColor: 'var(--border-soft)' }}>
        <button className="btn btn-xs" title="Expand file tree" onClick={onCollapse}>
          <ChevronRight size={13} />
        </button>
        {TOOLS.filter((t) => t.category === 'root').map((tool) => (
          <button
            key={tool.id}
            title={tool.name}
            onClick={() => (tool.id === 'terminal' ? onToggleTerminal() : onOpen(tool))}
            className={cx('rounded p-1.5 transition-colors', activeId === tool.id ? 'text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--fg-strong)]')}
          >
            <tool.icon size={15} />
          </button>
        ))}
        <div className="my-1 h-px w-6" style={{ background: 'var(--border)' }} />
        {CATEGORY_ORDER.map((cat) => {
          const Icon = CATEGORY_META[cat].icon
          return (
            <button
              key={cat}
              title={CATEGORY_META[cat].label}
              onClick={() => {
                setOpen((prev) => ({ ...prev, [cat]: true }))
                onCollapse()
              }}
              className="rounded p-1.5 text-[var(--muted)] transition-colors hover:text-[var(--accent)]"
            >
              <Icon size={15} />
            </button>
          )
        })}
      </aside>
    )
  }

  const pinTools = pinned.map((id) => TOOLS.find((t) => t.id === id)).filter(Boolean) as ToolDef[]

  return (
    <aside
      className="flex w-60 shrink-0 flex-col overflow-hidden border-r"
      style={{ background: 'var(--panel)', borderColor: 'var(--border-soft)' }}
    >
      <div className="panel-head shrink-0">
        <span className="flex items-center gap-1.5">
          <FolderOpen size={11} /> explorer
        </span>
        <button className="opacity-60 transition-opacity hover:opacity-100" title="Collapse file tree" onClick={onCollapse}>
          <ChevronDown size={13} className="rotate-90" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1 text-[12.5px]">
        <TreeFile
          label="profile.sh"
          icon={<User size={12} className="shrink-0 text-[var(--accent-2)]" />}
          active={activeId === 'profile'}
          depth={0}
          onClick={() => onOpen(TOOLS.find((t) => t.id === 'profile')!)}
        />
        <TreeFile
          label="terminal.sh"
          icon={<Terminal size={12} className="shrink-0 text-[var(--accent-3)]" />}
          active={activeId === 'terminal'}
          depth={0}
          onClick={onToggleTerminal}
          hint="`"
        />

        {CATEGORY_ORDER.map((cat) => {
          const meta = CATEGORY_META[cat]
          const tools = TOOLS.filter((t) => t.category === cat)
          const isOpen = open[cat]
          return (
            <div key={cat}>
              <button
                onClick={() => setOpen((prev) => ({ ...prev, [cat]: !prev[cat] }))}
                className="group flex w-full items-center gap-1 px-2 py-[3px] text-left text-[var(--fg)] transition-colors hover:bg-[var(--panel-2)]"
              >
                {isOpen ? (
                  <ChevronDown size={12} className="shrink-0 text-[var(--dim)]" />
                ) : (
                  <ChevronRight size={12} className="shrink-0 text-[var(--dim)]" />
                )}
                <FolderOpen size={12} className="shrink-0" style={{ color: isOpen ? 'var(--warn)' : 'var(--muted)' }} />
                <span className={cx('truncate', isOpen && 'text-[var(--fg-strong)]')}>{meta.dir}/</span>
                <span className="ml-auto text-[10px] text-[var(--dim)]">{tools.length}</span>
              </button>
              {isOpen && (
                <div>
                  {tools.map((tool) => (
                    <TreeFile
                      key={tool.id}
                      label={tool.file}
                      icon={<FileCode2 size={12} className="shrink-0 text-[var(--muted)]" />}
                      active={activeId === tool.id}
                      depth={1}
                      onClick={() => onOpen(tool)}
                      title={tool.summary}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}

        <div className="mt-2 border-t px-2 pb-1 pt-2" style={{ borderColor: 'var(--border-soft)' }}>
          <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--dim)]">
            <span>◆ pinned</span>
          </div>
          {pinTools.length === 0 && <p className="px-1 text-[11px] text-[var(--dim)]">Pin tools from profile.sh</p>}
          {pinTools.map((tool) => (
            <TreeFile
              key={`pin-${tool.id}`}
              label={tool.file}
              icon={<tool.icon size={12} className="shrink-0 text-[var(--accent)]" />}
              active={activeId === tool.id}
              depth={0}
              onClick={() => onOpen(tool)}
            />
          ))}
        </div>
      </div>

      <div className="shrink-0 border-t px-3 py-2 text-[10px] leading-relaxed text-[var(--dim)]" style={{ borderColor: 'var(--border-soft)' }}>
        <div className="flex items-center justify-between">
          <span>branch</span>
          <span className="text-[var(--muted)]">arena/ff212b79</span>
        </div>
        <div className="flex items-center justify-between">
          <span>runtime</span>
          <span className="text-[var(--accent)]">browser</span>
        </div>
      </div>
    </aside>
  )
}

function TreeFile({
  label,
  icon,
  active,
  depth,
  onClick,
  title,
  hint,
}: {
  label: string
  icon: React.ReactNode
  active: boolean
  depth: number
  onClick: () => void
  title?: string
  hint?: string
}) {
  return (
    <button
      onClick={onClick}
      title={title ?? label}
      className={cx(
        'flex w-full items-center gap-1.5 py-[3px] pr-2 text-left transition-colors',
        active
          ? 'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-[var(--accent)]'
          : 'text-[var(--fg)] hover:bg-[var(--panel-2)]',
      )}
      style={{ paddingLeft: 10 + depth * 12 }}
    >
      {icon}
      <span className="truncate">{label}</span>
      {hint && <kbd className="ml-auto">{hint}</kbd>}
    </button>
  )
}
