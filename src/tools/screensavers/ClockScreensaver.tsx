import { useEffect, useRef, useState } from 'react'
import { Row, Section, Segmented } from '../../components/controls'
import { useHiDpiCanvas, useLocalStorage } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'

type ClockStyle = 'flip' | 'rings' | 'binary'
type Palette = 'mono' | 'green' | 'amber' | 'violet'

const PALETTE: Record<Palette, { fg: string; dim: string; accent: string }> = {
  mono: { fg: '#e6edf3', dim: '#2a3340', accent: '#58a6ff' },
  green: { fg: '#c8ffd9', dim: '#123a1f', accent: '#39d353' },
  amber: { fg: '#ffe9bf', dim: '#3a2a10', accent: '#ffb62e' },
  violet: { fg: '#e9d5ff', dim: '#2c1f45', accent: '#a78bfa' },
}

export function ClockScreensaver({ preview = false }: { preview?: boolean }) {
  const inWall = useInWallpaper()
  const { ref } = useHiDpiCanvas(true)
  const [style, setStyle] = useLocalStorage<ClockStyle>('clock:style', 'flip')
  const [palette, setPalette] = useLocalStorage<Palette>('clock:palette', 'mono')
  const [showSeconds, setShowSeconds] = useLocalStorage('clock:seconds', true)
  const [showRings, setShowRings] = useLocalStorage('clock:rings', true)
  const [h24, setH24] = useLocalStorage('clock:h24', true)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 250)
    return () => clearInterval(id)
  }, [])

  const nowRef = useRef(now)
  nowRef.current = now

  const anim = useRef({ angle: 0, planets: Array.from({ length: 4 }, (_, i) => ({ radius: 0.15 + i * 0.07, speed: 0.12 + i * 0.06, phase: Math.random() * Math.PI * 2 })) })

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    const c = PALETTE[palette]

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw)
      const now = nowRef.current
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const t = time / 1000
      const bg = ctx.createRadialGradient(cw / 2, ch / 2, 0, cw / 2, ch / 2, Math.max(cw, ch) * 0.75)
      bg.addColorStop(0, '#0b1118')
      bg.addColorStop(1, '#02040a')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, cw, ch)

      const cx = cw / 2
      const cy = ch / 2

      // clock text
      const hh = h24 ? now.getHours() : now.getHours() % 12 || 12
      const parts = [String(hh).padStart(2, '0'), String(now.getMinutes()).padStart(2, '0')]
      if (showSeconds) parts.push(String(now.getSeconds()).padStart(2, '0'))

      const isFlip = style === 'flip'
      const baseSize = Math.min(cw / (parts.length * 1.35 + 0.4), ch * 0.42)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'

      if (isFlip) {
        const gap = baseSize * 0.18
        const cardW = baseSize * 0.78
        const cardH = baseSize * 1.08
        const totalW = parts.length * cardW + (parts.length - 1) * gap + (parts.length - 1) * gap * 0.35
        let x = cx - totalW / 2 + cardW / 2
        parts.forEach((part, i) => {
          // colon between cards
          if (i > 0) {
            ctx.fillStyle = c.accent
            ctx.globalAlpha = 0.85
            const dot = cardH * 0.05
            ctx.beginPath()
            ctx.arc(x - cardW / 2 - gap * 0.68, cy - cardH * 0.16, dot, 0, Math.PI * 2)
            ctx.arc(x - cardW / 2 - gap * 0.68, cy + cardH * 0.16, dot, 0, Math.PI * 2)
            ctx.fill()
            ctx.globalAlpha = 1
          }
          // card
          const top = cy - cardH / 2
          ctx.fillStyle = c.dim
          roundRect(ctx, x - cardW / 2, top, cardW, cardH, cardW * 0.08)
          ctx.fill()
          const shine = ctx.createLinearGradient(0, top, 0, top + cardH)
          shine.addColorStop(0, 'rgba(255,255,255,0.07)')
          shine.addColorStop(0.5, 'rgba(255,255,255,0.01)')
          shine.addColorStop(0.5, 'rgba(0,0,0,0.18)')
          shine.addColorStop(1, 'rgba(0,0,0,0.3)')
          ctx.fillStyle = shine
          roundRect(ctx, x - cardW / 2, top, cardW, cardH, cardW * 0.08)
          ctx.fill()
          // seam
          ctx.fillStyle = 'rgba(0,0,0,0.55)'
          ctx.fillRect(x - cardW / 2, cy - 1, cardW, 2)

          ctx.fillStyle = c.fg
          ctx.shadowColor = c.accent
          ctx.shadowBlur = 18
          ctx.font = `700 ${baseSize * 0.92}px ui-monospace, monospace`
          ctx.fillText(part, x, cy + cardH * 0.02)
          ctx.shadowBlur = 0
          x += cardW + gap * 1.35
        })
      } else if (style === 'rings') {
        // rotating ring clock
        const R = Math.min(cw, ch) * 0.33
        const rings = [
          { frac: (now.getHours() % 12) / 12, r: R, w: R * 0.07, color: c.accent },
          { frac: now.getMinutes() / 60, r: R * 0.82, w: R * 0.06, color: c.fg },
          { frac: now.getSeconds() / 60, r: R * 0.64, w: R * 0.045, color: c.fg },
        ]
        rings.forEach((ring, i) => {
          ctx.beginPath()
          ctx.arc(cx, cy, ring.r, 0, Math.PI * 2)
          ctx.strokeStyle = c.dim
          ctx.lineWidth = ring.w
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(cx, cy, ring.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ring.frac)
          ctx.strokeStyle = i === 2 ? c.accent : ring.color
          ctx.lineWidth = ring.w
          ctx.lineCap = 'round'
          ctx.shadowColor = c.accent
          ctx.shadowBlur = 16
          ctx.stroke()
          ctx.shadowBlur = 0
        })
        ctx.fillStyle = c.fg
        ctx.font = `600 ${R * 0.28}px ui-monospace, monospace`
        ctx.fillText(`${parts[0]}:${parts[1]}`, cx, cy - R * 0.04)
        if (showSeconds) {
          ctx.fillStyle = c.accent
          ctx.font = `500 ${R * 0.13}px ui-monospace, monospace`
          ctx.fillText(parts[2] ?? '', cx, cy + R * 0.2)
        }
      } else {
        // binary clock
        const cols = showSeconds ? 3 : 2
        const vals = [hh, now.getMinutes(), now.getSeconds()]
        const cell = Math.min(cw / (cols * 5), ch * 0.11)
        const startX = cx - (cols * cell * 1.6) / 2 + cell * 0.4
        for (let ci = 0; ci < cols; ci++) {
          for (let bit = 0; bit < 6; bit++) {
            const on = (vals[ci] >> bit) & 1
            const x = startX + ci * cell * 1.6
            const y = cy - cell * 2.2 + (5 - bit) * cell * 0.86
            ctx.fillStyle = on ? c.accent : c.dim
            if (on) {
              ctx.shadowColor = c.accent
              ctx.shadowBlur = 14
            }
            roundRect(ctx, x, y, cell * 0.95, cell * 0.62, cell * 0.1)
            ctx.fill()
            ctx.shadowBlur = 0
          }
        }
        ctx.fillStyle = c.fg
        ctx.font = `500 ${cell * 0.62}px ui-monospace, monospace`
        ctx.fillText(parts.join(':'), cx, cy + cell * 3.4)
      }

      // date
      ctx.fillStyle = c.accent
      ctx.globalAlpha = 0.7
      ctx.font = `500 ${Math.min(cw, ch) * 0.022}px ui-monospace, monospace`
      ctx.fillText(
        now.toLocaleDateString(undefined, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).toUpperCase(),
        cx,
        ch * 0.78,
      )
      ctx.globalAlpha = 1

      // orbiting rings + planets
      if (showRings) {
        anim.current.angle += 0.0016
        const a = anim.current
        a.planets.forEach((p, i) => {
          const rx = cw * (0.52 + i * 0.03)
          const ry = ch * (0.34 + i * 0.03)
          ctx.beginPath()
          ctx.ellipse(cx, cy, Math.min(rx, cw * 0.7), Math.min(ry, ch * 0.55), -0.35, 0, Math.PI * 2)
          ctx.strokeStyle = c.dim
          ctx.globalAlpha = 0.55
          ctx.lineWidth = 1
          ctx.stroke()
          ctx.globalAlpha = 1

          const ang = t * p.speed + p.phase
          const px = cx + Math.cos(ang) * Math.min(rx, cw * 0.7) * Math.cos(-0.35) - Math.sin(ang) * Math.min(ry, ch * 0.55) * Math.sin(-0.35)
          const py = cy + Math.cos(ang) * Math.min(rx, cw * 0.7) * Math.sin(-0.35) + Math.sin(ang) * Math.min(ry, ch * 0.55) * Math.cos(-0.35)
          ctx.beginPath()
          ctx.arc(px, py, 2.4 + i * 0.8, 0, Math.PI * 2)
          ctx.fillStyle = c.accent
          ctx.shadowColor = c.accent
          ctx.shadowBlur = 12
          ctx.globalAlpha = 0.85
          ctx.fill()
          ctx.shadowBlur = 0
          ctx.globalAlpha = 1
        })
      }
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ref, style, palette, showSeconds, showRings, h24])

  if (inWall || preview) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-black">
        <canvas ref={ref} className="block h-full w-full" />
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_260px]">
      <div className="relative min-h-[420px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-full w-full" style={{ minHeight: 420 }} />
      </div>
      <div className="flex flex-col gap-3">
        <Section title="Face">
          <Segmented
            value={style}
            onChange={setStyle}
            options={[
              { value: 'flip', label: 'Flip cards' },
              { value: 'rings', label: 'Rings' },
              { value: 'binary', label: 'Binary' },
            ]}
          />
        </Section>
        <Section title="Palette">
          <Segmented
            value={palette}
            onChange={setPalette}
            options={[
              { value: 'mono', label: 'mono', color: '#e6edf3' },
              { value: 'green', label: 'green', color: '#39d353' },
              { value: 'amber', label: 'amber', color: '#ffb62e' },
              { value: 'violet', label: 'violet', color: '#a78bfa' },
            ]}
          />
        </Section>
        <Section title="Display">
          <Row label="Seconds">
            <input type="checkbox" checked={showSeconds} onChange={(e) => setShowSeconds(e.target.checked)} />
          </Row>
          <Row label="Orbiting rings">
            <input type="checkbox" checked={showRings} onChange={(e) => setShowRings(e.target.checked)} />
          </Row>
          <Row label="24-hour">
            <input type="checkbox" checked={h24} onChange={(e) => setH24(e.target.checked)} />
          </Row>
        </Section>
      </div>
    </div>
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
