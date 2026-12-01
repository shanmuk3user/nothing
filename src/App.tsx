import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { CommandPalette } from './components/CommandPalette'
import { Terminal } from './components/Terminal'
import { ScreensaverHost, enterScreensaverFullscreen } from './components/ScreensaverHost'
import { ToolFrame, toolPath } from './components/ToolFrame'
import { InstallPanel } from './components/InstallPanel'
import { TOOL_MAP, TOOLS, type ToolDef } from './registry'
import { HomeDashboard } from './tools/Home'
import { navigate, useRoute } from './lib/router'
import { useLocalStorage } from './lib/hooks'
import { exitFullscreen } from './lib/fullscreen'
import { useSettings } from './settings'

export default function App() {
  const route = useRoute()
  const { settings, update } = useSettings()

  const [paletteOpen, setPaletteOpen] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)
  const [terminalOpen, setTerminalOpen] = useState(false)
  // collapse the file tree by default on narrow screens
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => typeof window !== 'undefined' && window.innerWidth < 900)
  const [pinned, setPinned] = useLocalStorage<string[]>('pinned', ['matrix', 'notepad', 'arcade'])
  const [sleeping, setSleeping] = useState<string | null>(null)
  const idleTimer = useRef<number | null>(null)

  // keep the <html> theme attribute in sync with settings
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  const activeTool: ToolDef | null = useMemo(() => {
    if (route.kind === 'tool') return TOOL_MAP[route.id] ?? TOOL_MAP.profile
    if (route.kind === 'wall') return TOOL_MAP[route.id] ?? null
    return TOOL_MAP.profile
  }, [route])

  const openTool = useCallback((tool: ToolDef | string) => {
    const id = typeof tool === 'string' ? tool : tool.id
    if (id === 'terminal') {
      setTerminalOpen((v) => !v)
      return
    }
    navigate({ kind: 'tool', id })
  }, [])

  const launchScreensaver = useCallback(
    (id?: string) => {
      const target = id ?? settings.defaultScreensaver ?? 'matrix'
      const tool = TOOL_MAP[target]
      if (!tool?.wallpaper) return
      void enterScreensaverFullscreen()
      setSleeping(target)
    },
    [settings.defaultScreensaver],
  )

  const exitScreensaver = useCallback(() => {
    setSleeping(null)
    if (document.fullscreenElement) void exitFullscreen()
  }, [])

  const togglePin = useCallback(
    (id: string) => {
      setPinned((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))
    },
    [setPinned],
  )

  /* ------------------------------ shortcuts ------------------------------ */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      } else if (mod && (e.key === '`' || e.code === 'Backquote')) {
        e.preventDefault()
        setTerminalOpen((v) => !v)
      } else if (mod && e.key.toLowerCase() === 'j' && e.shiftKey) {
        e.preventDefault()
        launchScreensaver()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [launchScreensaver])

  /* ------------------------- auto idle screensaver ------------------------ */
  useEffect(() => {
    if (settings.idleMinutes === 0 || sleeping || route.kind === 'wall') {
      if (idleTimer.current) window.clearTimeout(idleTimer.current)
      return
    }
    const delay = settings.idleMinutes * 60_000
    const arm = () => {
      if (idleTimer.current) window.clearTimeout(idleTimer.current)
      idleTimer.current = window.setTimeout(() => {
        setSleeping(settings.defaultScreensaver || 'matrix')
        void enterScreensaverFullscreen()
      }, delay)
    }
    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll']
    events.forEach((ev) => window.addEventListener(ev, arm, { passive: true }))
    arm()
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, arm))
      if (idleTimer.current) window.clearTimeout(idleTimer.current)
    }
  }, [settings.idleMinutes, settings.defaultScreensaver, sleeping, route.kind])

  // title follows the route
  useEffect(() => {
    const name = activeTool ? `${activeTool.name} — nullbox://os` : 'nullbox://os'
    document.title = name
  }, [activeTool])

  if (sleeping) {
    return (
      <ScreensaverHost
        toolId={sleeping}
        chrome
        onExit={exitScreensaver}
      />
    )
  }

  if (route.kind === 'wall') {
    return (
      <ScreensaverHost
        toolId={route.id}
        chrome={false}
        onExit={() => navigate({ kind: 'home' })}
      />
    )
  }

  const path = toolPath(activeTool)
  const canWallpaper = Boolean(activeTool?.wallpaper)

  return (
    <div className="flex h-full flex-col overflow-hidden" style={{ background: 'var(--bg)' }}>
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        onScreensaver={() => launchScreensaver()}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        onOpenInstall={() => setInstallOpen(true)}
        routeLabel={path.replace('~/nullbox/', '')}
      />

      <div className="flex min-h-0 flex-1">
        <Sidebar
          activeId={activeTool?.id ?? null}
          onOpen={openTool}
          onToggleTerminal={() => setTerminalOpen((v) => !v)}
          collapsed={sidebarCollapsed}
          onCollapse={() => setSidebarCollapsed((v) => !v)}
          pinned={pinned}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          <ToolFrame
            tool={activeTool ?? TOOL_MAP.profile}
            onHome={() => navigate({ kind: 'home' })}
            onScreensaver={() => launchScreensaver(activeTool?.id)}
            onToggleTerminal={() => setTerminalOpen((v) => !v)}
            pinned={pinned}
            onTogglePin={togglePin}
          >
            {activeTool ? (
              <ToolRenderer tool={activeTool} onOpenTool={openTool} onScreensaver={() => launchScreensaver()} />
            ) : (
              <div className="p-6 text-[var(--err)]">tool not found in this build.</div>
            )}
          </ToolFrame>

          <Terminal
            open={terminalOpen}
            onClose={() => setTerminalOpen(false)}
            onOpenTool={(id) => openTool(id)}
            onScreensaver={(id) => launchScreensaver(id)}
            onTheme={(theme) => update('theme', theme)}
          />
        </main>
      </div>

      <StatusBar
        path={path}
        onToggleTerminal={() => setTerminalOpen((v) => !v)}
        onOpenPalette={() => setPaletteOpen(true)}
        onScreensaver={() => launchScreensaver()}
        canWallpaper={canWallpaper}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onInstall={() => setInstallOpen(true)}
        onOpenTool={(tool) => openTool(tool)}
        onScreensaver={() => launchScreensaver()}
        onTheme={(theme) => update('theme', theme)}
      />

      <InstallPanel open={installOpen} onClose={() => setInstallOpen(false)} />

      <PaletteHint onOpen={() => setPaletteOpen(true)} toolCount={TOOLS.length} />

      {/* decorative background grid (only behind the shell, never over content) */}
      <div className="pointer-events-none fixed inset-0 -z-10 bg-grid opacity-[0.12]" aria-hidden />
    </div>
  )
}

/**
 * Renders a tool. The registry types every component as `ComponentType`, so the
 * two screens that accept launcher callbacks are wired through here instead.
 */
function ToolRenderer({
  tool,
  onOpenTool,
  onScreensaver,
}: {
  tool: ToolDef
  onOpenTool: (tool: ToolDef) => void
  onScreensaver: () => void
}) {
  if (tool.id === 'profile') return <HomeDashboard onOpen={onOpenTool} onScreensaver={onScreensaver} />
  const Component = tool.component
  return <Component />
}

function PaletteHint({ onOpen, toolCount }: { onOpen: () => void; toolCount: number }) {
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('nullbox:hint') === '1')
  if (dismissed) return null
  return (
    <div className="pointer-events-none fixed bottom-9 left-1/2 z-40 -translate-x-1/2">
      <div className="pointer-events-auto flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px] text-[var(--muted)] shadow-xl" style={{ background: 'var(--panel)', borderColor: 'var(--border)' }}>
        <span className="live-dot" />
        <span>
          {toolCount} modules loaded · press <kbd>Ctrl</kbd> <kbd>K</kbd>
        </span>
        <button className="btn btn-xs" onClick={onOpen}>
          search
        </button>
        <button
          className="text-[var(--dim)] hover:text-[var(--fg)]"
          onClick={() => {
            sessionStorage.setItem('nullbox:hint', '1')
            setDismissed(true)
          }}
        >
          ✕
        </button>
      </div>
    </div>
  )
}
