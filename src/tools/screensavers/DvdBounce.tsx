import { Maximize2, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Row, Section, Slider } from '../../components/controls'
import { useHiDpiCanvas, useLocalStorage } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'
import { toggleFullscreen } from '../../lib/fullscreen'

const COLORS = ['#ff3b6b', '#ffd93d', '#6bff9e', '#5ad2ff', '#c38bff', '#ff9f43', '#ffffff']

export function DvdBounce({ preview = false }: { preview?: boolean }) {
  const inWall = useInWallpaper()
  const { ref } = useHiDpiCanvas(true)

  const [text, setText] = useLocalStorage('dvd:text', 'DVD')
  const [speed, setSpeed] = useLocalStorage('dvd:speed', 2.2)
  const [rainbow, setRainbow] = useLocalStorage('dvd:rainbow', true)
  const [bg, setBg] = useLocalStorage('dvd:bg', '#05070a')
  const [showTrail, setShowTrail] = useLocalStorage('dvd:trail', true)
  const [cornerMagnet, setCornerMagnet] = useLocalStorage('dvd:corner', true)
  const [stats, setStats] = useLocalStorage('dvd:stats', { walls: 0, corners: 0 })
  const [fullscreen, setFullscreen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const cfgRef = useRef({ speed, bg, rainbow, showTrail, cornerMagnet })
  cfgRef.current = { speed, bg, rainbow, showTrail, cornerMagnet }

  const sim = useRef({
    x: 60,
    y: 60,
    vx: 1,
    vy: 1,
    colorIdx: 0,
    trail: [] as Array<{ x: number; y: number }>,
    last: 0,
    cornerAt: 0,
    size: { width: 160, height: 70 },
  })

  const label = (text || 'DVD').slice(0, 22)

  const metrics = useMemo(() => {
    const chars = Math.max(3, label.length)
    const fontSize = 46
    return { fontSize, width: chars * fontSize * 0.74 + 46, height: fontSize + 26 }
  }, [label])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    const s = sim.current
    s.size = metrics
    s.x = Math.min(s.x, canvas.clientWidth - metrics.width)
    s.y = Math.min(s.y, canvas.clientHeight - metrics.height)

    const flash = (msg: string) => {
      setToast(msg)
      window.setTimeout(() => setToast(null), 1400)
    }

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw)
      const { speed, bg, rainbow, showTrail, cornerMagnet } = cfgRef.current
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, cw, ch)

      const dt = Math.min(48, time - (s.last || time)) / 16.6667
      s.last = time

      s.x += s.vx * speed * dt * 1.6
      s.y += s.vy * speed * dt * 1.6

      let hitWall = false
      let hitCorner = false

      if (s.x <= 0) {
        s.x = 0
        s.vx = Math.abs(s.vx)
        hitWall = true
        if (cornerMagnet) s.vy = Math.abs(s.vy)
      } else if (s.x + metrics.width >= cw) {
        s.x = Math.max(0, cw - metrics.width)
        s.vx = -Math.abs(s.vx)
        hitWall = true
        if (cornerMagnet) s.vy = Math.abs(s.vy)
      }

      if (s.y <= 0) {
        s.y = 0
        s.vy = Math.abs(s.vy)
        hitWall = true
        if (cornerMagnet) s.vx = Math.abs(s.vx)
      } else if (s.y + metrics.height >= ch) {
        s.y = Math.max(0, ch - metrics.height)
        s.vy = -Math.abs(s.vy)
        hitWall = true
        if (cornerMagnet) s.vx = -Math.abs(s.vx)
      }

      const EPS = 1.5
      const atLeft = s.x <= EPS
      const atRight = s.x + metrics.width >= cw - EPS
      const atTop = s.y <= EPS
      const atBottom = s.y + metrics.height >= ch - EPS
      if ((atLeft || atRight) && (atTop || atBottom) && time - s.cornerAt > 400) {
        hitCorner = true
        s.cornerAt = time
      }

      if (hitWall || hitCorner) {
        s.colorIdx = (s.colorIdx + 1 + ((Math.random() * 3) | 0)) % COLORS.length
        setStats((prev) => ({ walls: prev.walls + (hitWall ? 1 : 0), corners: prev.corners + (hitCorner ? 1 : 0) }))
        if (hitCorner) {
          flash('✦ CORNER HIT ✦')
          s.vx *= 1.0
        }
      }

      // trail
      if (showTrail) {
        s.trail.push({ x: s.x, y: s.y })
        if (s.trail.length > 14) s.trail.shift()
        s.trail.forEach((t, i) => {
          const a = (i / s.trail.length) * 0.14
          ctx.globalAlpha = a
          ctx.fillStyle = rainbow ? COLORS[(s.colorIdx + i) % COLORS.length] : COLORS[s.colorIdx]
          roundRect(ctx, t.x, t.y, metrics.width, metrics.height, 10)
          ctx.fill()
        })
        ctx.globalAlpha = 1
      }

      const color = rainbow ? COLORS[s.colorIdx] : '#ffffff'
      ctx.save()
      ctx.shadowColor = color
      ctx.shadowBlur = 26
      ctx.fillStyle = color
      roundRect(ctx, s.x, s.y, metrics.width, metrics.height, 10)
      ctx.fill()
      ctx.restore()

      ctx.fillStyle = 'rgba(0,0,0,0.28)'
      ctx.font = `700 ${metrics.fontSize}px ui-monospace, monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, s.x + metrics.width / 2, s.y + metrics.height / 2 + 1.5)

      ctx.fillStyle = bg === '#ffffff' ? '#111' : '#fff'
      ctx.fillText(label, s.x + metrics.width / 2, s.y + metrics.height / 2)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, metrics, label])

  useEffect(() => {
    const sub = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sub)
    return () => document.removeEventListener('fullscreenchange', sub)
  }, [])

  const resetStats = () => setStats({ walls: 0, corners: 0 })

  if (inWall || preview) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <canvas ref={ref} className="block h-full w-full" />
        {toast && (
          <div className="pointer-events-none absolute inset-x-0 top-6 text-center">
            <span className="inline-block rounded border border-white/25 bg-black/50 px-3 py-1 text-[12px] tracking-[0.2em] text-white shadow-lg backdrop-blur">
              {toast}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute bottom-3 left-3 text-[10px] text-white/30">
          wall hits {stats.walls} · corner hits {stats.corners}
        </div>
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_280px]">
      <div className="relative min-h-[420px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-full w-full" style={{ minHeight: 420 }} />
        {toast && (
          <div className="pointer-events-none absolute inset-x-0 top-6 text-center">
            <span className="inline-block rounded border border-white/25 bg-black/50 px-3 py-1 text-[12px] tracking-[0.2em] text-white shadow-lg backdrop-blur">
              {toast}
            </span>
          </div>
        )}
        <div className="absolute inset-x-2 bottom-2 flex flex-wrap items-center gap-2">
          <StatPill label="wall hits" value={stats.walls} />
          <StatPill label="corner hits" value={stats.corners} accent />
          <div className="ml-auto flex gap-1.5">
            <button className="btn btn-xs" onClick={resetStats} title="Reset counters">
              <RefreshCw size={11} /> reset
            </button>
            <button className="btn btn-xs" onClick={() => toggleFullscreen().then(setFullscreen)}>
              <Maximize2 size={11} /> {fullscreen ? 'exit' : 'fullscreen'}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Logo text">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={22} className="w-full text-[13px]" placeholder="DVD" />
          <p className="mt-1.5 text-[10px] text-[var(--dim)]">Any 3–22 characters. Colour shifts on every edge hit.</p>
        </Section>

        <Section title="Physics">
          <Slider label="Speed" value={speed} min={0.4} max={8} step={0.1} onChange={setSpeed} format={(v) => `${v.toFixed(1)}×`} />
          <Row label="Rainbow colours">
            <input type="checkbox" checked={rainbow} onChange={(e) => setRainbow(e.target.checked)} />
          </Row>
          <Row label="Motion trail">
            <input type="checkbox" checked={showTrail} onChange={(e) => setShowTrail(e.target.checked)} />
          </Row>
          <Row label="Corner magnet" hint="Slight nudge on wall hits so it eventually finds the corner">
            <input type="checkbox" checked={cornerMagnet} onChange={(e) => setCornerMagnet(e.target.checked)} />
          </Row>
          <Row label="Background">
            <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
          </Row>
        </Section>

        <Section title="Session">
          <div className="grid grid-cols-2 gap-1.5">
            <div className="rounded border p-2 text-center" style={{ borderColor: 'var(--border)' }}>
              <div className="text-[18px] tabular-nums text-[var(--fg-strong)]">{stats.walls}</div>
              <div className="text-[9.5px] uppercase tracking-wider text-[var(--dim)]">wall hits</div>
            </div>
            <div className="rounded border p-2 text-center" style={{ borderColor: 'var(--accent)' }}>
              <div className="text-[18px] tabular-nums text-[var(--accent)]">{stats.corners}</div>
              <div className="text-[9.5px] uppercase tracking-wider text-[var(--dim)]">corners</div>
            </div>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-[var(--dim)]">
            Counters persist across reloads in localStorage. True DVD energy.
          </p>
        </Section>
      </div>
    </div>
  )
}

function StatPill({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <span
      className="rounded border px-2 py-1 text-[10px] backdrop-blur"
      style={{
        borderColor: accent ? 'var(--accent)' : 'var(--border)',
        color: accent ? 'var(--accent)' : 'var(--muted)',
        background: 'color-mix(in srgb, var(--panel) 82%, transparent)',
      }}
    >
      {label} <b className="tabular-nums">{value}</b>
    </span>
  )
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}
