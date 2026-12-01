import { Maximize2, Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Slider, Row, Section, Segmented, CopyButton } from '../../components/controls'
import { useHiDpiCanvas, useLocalStorage } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'
import { toggleFullscreen } from '../../lib/fullscreen'
import { useSettings } from '../../settings'
import { cx } from '../../lib/utils'

type Palette = 'green' | 'cyan' | 'amber' | 'red' | 'rainbow'

const PALETTES: Record<Palette, { label: string; head: string; trail: string[] }> = {
  green: {
    label: 'Classic Green',
    head: '#d7ffd9',
    trail: ['#00ff66', '#00d455', '#00a844', '#007a33', '#005424'],
  },
  cyan: {
    label: 'Cyberpunk Cyan',
    head: '#e8ffff',
    trail: ['#00fff0', '#00d0d8', '#0099b8', '#006a94', '#004468'],
  },
  amber: {
    label: 'Amber CRT',
    head: '#fff6dd',
    trail: ['#ffc23d', '#ff9f1a', '#e07b00', '#a85400', '#6b3400'],
  },
  red: {
    label: 'Blood Red',
    head: '#ffe3e3',
    trail: ['#ff3b3b', '#e01515', '#b70000', '#820000', '#4d0000'],
  },
  rainbow: {
    label: 'Rainbow',
    head: '#ffffff',
    trail: ['#ff4d6d', '#ff9f1c', '#ffe066', '#4ade80', '#38bdf8', '#a78bfa'],
  },
}

const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン0123456789ABCDEF<>[]{}/\\|=+*#$%&@'

interface Props {
  /** compact = rendered in a bounded preview box */
  preview?: boolean
}

export function MatrixRain({ preview = false }: Props) {
  const inWall = useInWallpaper()
  const { settings } = useSettings()
  const { ref, fit } = useHiDpiCanvas(inWall || !preview ? true : true)

  const [palette, setPalette] = useLocalStorage<Palette>('matrix:palette', 'green')
  const [speed, setSpeed] = useLocalStorage('matrix:speed', 1)
  const [fontSize, setFontSize] = useLocalStorage('matrix:font', 16)
  const [hideMessage, setHideMessage] = useLocalStorage('matrix:hideMessage', true)
  const [message, setMessage] = useLocalStorage('matrix:message', 'WAKE UP, NEO')
  const [showClock, setShowClock] = useLocalStorage('matrix:clock', true)
  const [glow, setGlow] = useLocalStorage('matrix:glow', true)
  const [running, setRunning] = useState(true)
  const [now, setNow] = useState(() => new Date())
  const [fullscreen, setFullscreen] = useState(false)
  const [fps, setFps] = useState(0)

  const stateRef = useRef({
    drops: [] as number[],
    speeds: [] as number[],
    cols: 0,
    rows: 0,
    lastGlyphs: new Map<number, string>(),
    msgIndex: 0,
    frame: 0,
    fpsAcc: 0,
    fpsFrames: 0,
    lastTime: 0,
  })

  const pal = PALETTES[palette]

  // clock
  useEffect(() => {
    if (!showClock) return
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [showClock])

  // (re)initialise the drop arrays whenever the geometry changes
  const resetRef = useRef<() => void>(() => {})
  const palRef = useRef(pal)
  palRef.current = pal
  const cfgRef = useRef({ fontSize, speed, glow, showClock, hideMessage, message })
  cfgRef.current = { fontSize, speed, glow, showClock, hideMessage, message }
  const runningRef = useRef(running)
  runningRef.current = running
  const nowRef = useRef(now)
  nowRef.current = now

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const st = stateRef.current

    resetRef.current = () => {
      const { width, height } = fit()
      const dpr = width / (canvas.clientWidth || width)
      const cw = width / dpr
      const ch = height / dpr
      const colWidth = Math.max(9, cfgRef.current.fontSize * 0.78)
      st.cols = Math.max(1, Math.floor(cw / colWidth))
      st.rows = Math.max(1, Math.ceil(ch / cfgRef.current.fontSize))
      st.drops = Array.from({ length: st.cols }, () => Math.random() * -st.rows)
      st.speeds = Array.from({ length: st.cols }, () => 0.55 + Math.random() * 1.1)
      st.lastGlyphs.clear()
      st.lastTime = 0
      st.msgIndex = 0
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, cw, ch)
    }

    resetRef.current()
    const ro = new ResizeObserver(() => resetRef.current())
    ro.observe(canvas)

    let raf = 0
    const draw = (time: number) => {
      raf = requestAnimationFrame(draw)
      const cfg = cfgRef.current
      const palNow = palRef.current
      const dt = st.lastTime ? Math.min(60, time - st.lastTime) : 16
      st.lastTime = time
      if (!runningRef.current) return

      const dpr = canvas.width / (canvas.clientWidth || canvas.width || 1)
      const cw = canvas.width / dpr
      const ch = canvas.height / dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      ctx.fillStyle = 'rgba(0,0,0,0.075)'
      ctx.fillRect(0, 0, cw, ch)

      const fontSize = cfg.fontSize
      ctx.font = `${fontSize}px ui-monospace, monospace`
      ctx.textBaseline = 'top'
      ctx.shadowBlur = cfg.glow ? 8 : 0
      ctx.shadowColor = palNow.trail[0]
      ctx.textAlign = 'left'

      const colWidth = cw / Math.max(1, st.cols)
      const stepMul = (dt / 16.67) * cfg.speed

      for (let i = 0; i < st.cols; i++) {
        const headRow = st.drops[i]
        const x = i * colWidth + (colWidth - fontSize * 0.7) / 2
        for (let k = 0; k < 14; k++) {
          const row = Math.floor(headRow) - k
          if (row < 0) continue
          const y = row * fontSize
          if (y > ch) continue
          const key = i * 10000 + row
          let glyph = st.lastGlyphs.get(key)
          if (!glyph) {
            glyph = GLYPHS[(Math.random() * GLYPHS.length) | 0]
            st.lastGlyphs.set(key, glyph)
          }
          if (k === 0) {
            ctx.fillStyle = palNow.head
            ctx.globalAlpha = 1
          } else {
            ctx.fillStyle = palNow.trail[Math.min(palNow.trail.length - 1, Math.floor(k / 2.6))]
            ctx.globalAlpha = Math.max(0.08, 1 - k / 14)
          }
          ctx.fillText(glyph, x, y)
        }
        ctx.globalAlpha = 1
        st.drops[i] += st.speeds[i] * stepMul * 0.28
        if (st.drops[i] - 18 > st.rows && Math.random() > 0.975) {
          st.drops[i] = Math.random() * -6
          st.speeds[i] = 0.55 + Math.random() * 1.1
        }
        if (Math.random() > 0.996) st.speeds[i] = 0.55 + Math.random() * 1.4
      }
      if (st.lastGlyphs.size > 60000) st.lastGlyphs.clear()
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1

      if (!cfg.hideMessage && cfg.message.trim()) {
        const chars = cfg.message.toUpperCase()
        st.msgIndex = (st.msgIndex + Math.max(0.06, 0.18 * cfg.speed)) % (chars.length + 24)
        const shown = chars.slice(0, Math.floor(st.msgIndex))
        ctx.font = `600 ${Math.max(20, fontSize * 2.2)}px ui-monospace, monospace`
        ctx.textAlign = 'center'
        ctx.shadowColor = palNow.trail[0]
        ctx.shadowBlur = 22
        ctx.fillStyle = palNow.head
        const cy = ch * 0.5
        ctx.fillText(shown, cw / 2, cy)
        if (Math.floor(st.msgIndex) > chars.length + 12) {
          ctx.fillStyle = palNow.trail[1]
          ctx.globalAlpha = 0.55
          ctx.font = `500 ${Math.max(11, fontSize)}px ui-monospace, monospace`
          ctx.fillText('— press any key to continue —', cw / 2, cy + fontSize * 2.4)
          ctx.globalAlpha = 1
        }
        ctx.shadowBlur = 0
        ctx.textAlign = 'left'
      }

      if (cfg.showClock) {
        const d = nowRef.current
        const hh = String(d.getHours()).padStart(2, '0')
        const mm = String(d.getMinutes()).padStart(2, '0')
        const ss = String(d.getSeconds()).padStart(2, '0')
        const big = Math.min(cw, ch) * 0.12
        ctx.font = `700 ${big}px ui-monospace, monospace`
        ctx.textAlign = 'right'
        ctx.shadowColor = palNow.trail[0]
        ctx.shadowBlur = 24
        ctx.fillStyle = palNow.head
        ctx.globalAlpha = 0.85
        ctx.fillText(`${hh}:${mm}`, cw - 24, ch * 0.42)
        ctx.font = `500 ${big * 0.28}px ui-monospace, monospace`
        ctx.fillStyle = palNow.trail[1]
        ctx.globalAlpha = 0.7
        ctx.fillText(
          `${ss} · ${d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short' }).toUpperCase()}`,
          cw - 24,
          ch * 0.42 + big * 0.42,
        )
        ctx.globalAlpha = 1
        ctx.shadowBlur = 0
        ctx.textAlign = 'left'
      }

      st.fpsAcc += dt
      st.fpsFrames += 1
      if (st.fpsAcc > 500) {
        setFps(Math.round((st.fpsFrames * 1000) / st.fpsAcc))
        st.fpsAcc = 0
        st.fpsFrames = 0
      }
    }

    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [ref, fit])

  // re-seed the grid when the glyph size changes
  useEffect(() => {
    resetRef.current()
  }, [fontSize])

  useEffect(() => {
    const sub = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sub)
    return () => document.removeEventListener('fullscreenchange', sub)
  }, [])

  const stopPropagation = (e: React.MouseEvent) => e.stopPropagation()

  if (inWall || preview) {
    return (
      <div className={cx('relative h-full w-full overflow-hidden bg-black')}>
        <canvas ref={ref} className="block h-full w-full" />
        {!preview && (
          <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2 text-[10px] text-white/35">
            <span>{PALETTES[palette].label}</span>
            <span>·</span>
            <span>{fps} fps</span>
            <span>·</span>
            <button className="underline decoration-dotted hover:text-white/70" onClick={() => setRunning((r) => !r)}>
              {running ? 'pause' : 'play'}
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_290px]">
      <div className="relative min-h-[420px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-full w-full" style={{ minHeight: 420 }} />
        <div className="pointer-events-none absolute inset-0 scanlines" />
        <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded border border-white/10 bg-black/50 px-2 py-1 text-[10px] text-white/60 backdrop-blur">
          <span className="live-dot" style={{ background: pal.trail[0] }} />
          {fps} fps · {pal.label}
        </div>
        <div className="absolute bottom-3 left-3 flex flex-wrap gap-1.5">
          <button className="btn btn-xs" onClick={() => setRunning((r) => !r)}>
            {running ? <Pause size={11} /> : <Play size={11} />} {running ? 'pause' : 'play'}
          </button>
          <button className="btn btn-xs" onClick={() => toggleFullscreen().then(setFullscreen)}>
            <Maximize2 size={11} /> {fullscreen ? 'exit fullscreen' : 'fullscreen'}
          </button>
          <CopyButton text={`${window.location.origin}${window.location.pathname}#/wall/matrix`} label="wall URL" />
        </div>
      </div>

      <div className="flex flex-col gap-3" onClick={stopPropagation}>
        <Section title="Palette">
          <div className="grid gap-1">
            {(Object.keys(PALETTES) as Palette[]).map((key) => (
              <button
                key={key}
                onClick={() => setPalette(key)}
                className={cx(
                  'flex items-center justify-between rounded border px-2 py-1.5 text-[11.5px] transition-colors',
                  palette === key ? 'border-[var(--accent)] text-[var(--fg-strong)]' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]',
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="flex">
                    {PALETTES[key].trail.slice(0, 4).map((c, i) => (
                      <span key={i} className="h-2.5 w-1.5" style={{ background: c }} />
                    ))}
                  </span>
                  {PALETTES[key].label}
                </span>
                {palette === key && <span className="text-[var(--accent)]">✓</span>}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Tuning">
          <Slider label="Fall speed" value={speed} min={0.2} max={3} step={0.1} onChange={setSpeed} format={(v) => `${v.toFixed(1)}×`} />
          <Slider label="Glyph size" value={fontSize} min={8} max={30} onChange={setFontSize} format={(v) => `${v}px`} />
          <Row label="Glow">
            <input type="checkbox" checked={glow} onChange={(e) => setGlow(e.target.checked)} />
          </Row>
          <Row label="Clock overlay">
            <input type="checkbox" checked={showClock} onChange={(e) => setShowClock(e.target.checked)} />
          </Row>
        </Section>

        <Section title="Hidden message">
          <Row label="Show message">
            <input type="checkbox" checked={!hideMessage} onChange={(e) => setHideMessage(!e.target.checked)} />
          </Row>
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="WAKE UP, NEO"
            className="mt-1 w-full text-[12px]"
            maxLength={90}
          />
          <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--dim)]">
            Types itself out in the centre of the screen on a loop. Great for leaving on a spare monitor.
          </p>
          <div className="mt-2 flex gap-1.5">
            <button className="btn btn-xs" onClick={() => setMessage('')}>
              <RotateCcw size={10} /> clear
            </button>
            <Segmented
              size="sm"
              value={palette}
              onChange={setPalette}
              options={[
                { value: 'green', label: 'green', color: '#00d455' },
                { value: 'cyan', label: 'cyan', color: '#00d0d8' },
                { value: 'rainbow', label: 'multi', color: '#a78bfa' },
              ]}
            />
          </div>
        </Section>

        <p className="px-1 text-[10px] leading-relaxed text-[var(--dim)]">
          {settings.defaultScreensaver === 'matrix'
            ? '★ This is your default screensaver — the Sleep button and auto-idle timer launch it.'
            : 'Tip: set this as your default screensaver in the ⚙ settings menu.'}
        </p>
      </div>
    </div>
  )
}
