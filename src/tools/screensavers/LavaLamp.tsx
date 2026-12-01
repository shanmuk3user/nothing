import { useEffect, useRef, useState } from 'react'
import { Row, Section, Slider } from '../../components/controls'
import { useHiDpiCanvas, useLocalStorage } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'

interface Blob {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  baseR: number
  hue: number
}

const PRESETS: Array<{ id: string; label: string; from: string; to: string; bg: string }> = [
  { id: 'classic', label: 'Classic Lava', from: '#ff6b00', to: '#ff1f6d', bg: '#12010a' },
  { id: 'toxic', label: 'Toxic Slime', from: '#a8ff00', to: '#00ffa2', bg: '#02120a' },
  { id: 'ocean', label: 'Deep Ocean', from: '#00e0ff', to: '#4b3bff', bg: '#01030f' },
  { id: 'vapor', label: 'Vaporwave', from: '#ff71ce', to: '#01cdfe', bg: '#150022' },
  { id: 'solar', label: 'Solar Flare', from: '#fff200', to: '#ff3300', bg: '#140500' },
]

export function LavaLamp({ preview = false }: { preview?: boolean }) {
  const inWall = useInWallpaper()
  const { ref } = useHiDpiCanvas(true)
  const [preset, setPreset] = useLocalStorage('lava:preset', 'classic')
  const [heat, setHeat] = useLocalStorage('lava:heat', 1)
  const [blobCount, setBlobCount] = useLocalStorage('lava:count', 9)
  const [wobble, setWobble] = useLocalStorage('lava:wobble', 1)
  const [grain, setGrain] = useLocalStorage('lava:grain', true)

  const blobsRef = useRef<Blob[]>([])
  const heatRef = useRef(heat)
  const wobbleRef = useRef(wobble)
  const countRef = useRef(blobCount)
  heatRef.current = heat
  wobbleRef.current = wobble
  countRef.current = blobCount

  const active = PRESETS.find((p) => p.id === preset) ?? PRESETS[0]

  useEffect(() => {
    blobsRef.current = Array.from({ length: blobCount }, (_, i) => {
      const r = 50 + Math.random() * 70
      return {
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.0004,
        vy: -0.00015 - Math.random() * 0.0003,
        r,
        baseR: r,
        hue: i / blobCount,
      }
    })
  }, [blobCount])

  const [showUi, setShowUi] = useState(false)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let t = 0

    const draw = () => {
      raf = requestAnimationFrame(draw)
      t += 0.016
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      ctx.fillStyle = active.bg
      ctx.fillRect(0, 0, cw, ch)

      const blobs = blobsRef.current
      const h = heatRef.current
      const wob = wobbleRef.current

      // physics
      for (const b of blobs) {
        b.vy -= 0.000028 * h
        b.vx += (Math.random() - 0.5) * 0.00009 * wob
        // buoyancy: hot (small) blobs rise, cold (big) sink
        if (b.y < 0.25) b.vy -= 0.000035 * h
        if (b.y > 0.75) b.vy += 0.00003 * h
        b.vx *= 0.995
        b.vy *= 0.997
        b.x += b.vx * h * 55
        b.y += b.vy * h * 55

        // wall collisions with squash
        if (b.x < 0.05) {
          b.x = 0.05
          b.vx = Math.abs(b.vx)
        }
        if (b.x > 0.95) {
          b.x = 0.95
          b.vx = -Math.abs(b.vx)
        }
        if (b.y < 0.06) {
          b.y = 0.06
          b.vy = Math.abs(b.vy) * 0.5
        }
        if (b.y > 0.94) {
          b.y = 0.94
          b.vy = -Math.abs(b.vy) * 0.6
        }

        // breathing radius
        const pulse = 1 + Math.sin(t * 1.3 * h + b.hue * 9) * 0.11 * wob
        b.r = b.baseR * pulse * Math.min(cw, ch) / 700
      }

      // metaball field: draw blobs into an offscreen mask with a soft radial
      // gradient, then use 'lighten' compositing plus a blur to fuse them.
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.filter = `blur(${Math.max(8, Math.min(cw, ch) * 0.035)}px)`

      for (const b of blobs) {
        const cx = b.x * cw
        const cy = b.y * ch
        const rad = Math.max(12, b.r)
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
        const hueMix = b.hue
        grad.addColorStop(0, hexAlpha(lerpColor(active.from, active.to, hueMix), 0.95))
        grad.addColorStop(0.45, hexAlpha(lerpColor(active.from, active.to, hueMix), 0.42))
        grad.addColorStop(1, hexAlpha(lerpColor(active.from, active.to, hueMix), 0))
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, rad, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      // glossy highlight pass
      ctx.save()
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = 0.22
      for (const b of blobs) {
        const cx = b.x * cw
        const cy = b.y * ch
        const rad = Math.max(12, b.r) * 0.6
        const grad = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.35, 0, cx, cy, rad)
        grad.addColorStop(0, 'rgba(255,255,255,0.85)')
        grad.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(cx, cy, rad, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      if (grain) {
        ctx.globalAlpha = 0.05
        ctx.fillStyle = 'rgba(255,255,255,0.9)'
        for (let i = 0; i < 40; i++) {
          ctx.fillRect(Math.random() * cw, Math.random() * ch, 1, 1)
        }
        ctx.globalAlpha = 1
      }

      // glass reflection
      const vg = ctx.createLinearGradient(0, 0, 0, ch)
      vg.addColorStop(0, 'rgba(255,255,255,0.055)')
      vg.addColorStop(0.5, 'rgba(255,255,255,0)')
      vg.addColorStop(1, 'rgba(0,0,0,0.35)')
      ctx.fillStyle = vg
      ctx.fillRect(0, 0, cw, ch)
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ref, active, grain])

  useEffect(() => {
    if (!inWall) return
    const wake = () => setShowUi(true)
    const sleep = () => setShowUi(false)
    let timer: number | undefined
    const onMove = () => {
      wake()
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(sleep, 2500)
    }
    window.addEventListener('mousemove', onMove)
    return () => {
      window.removeEventListener('mousemove', onMove)
      if (timer) window.clearTimeout(timer)
    }
  }, [inWall])

  if (inWall || preview) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <canvas ref={ref} className="block h-full w-full" />
        {inWall && (
          <div
            className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-1.5 transition-opacity duration-500"
            style={{ opacity: showUi ? 1 : 0 }}
          >
            {PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPreset(p.id)}
                title={p.label}
                className="h-6 w-6 rounded-full border border-white/25"
                style={{ background: `linear-gradient(135deg, ${p.from}, ${p.to})` }}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_270px]">
      <div className="relative min-h-[430px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-full w-full" style={{ minHeight: 430 }} />
      </div>
      <div className="flex flex-col gap-3">
        <Section title="Gradient">
          <div className="grid gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPreset(p.id)}
                className={
                  'flex items-center justify-between rounded border px-2 py-1.5 text-[11.5px] transition-colors ' +
                  (preset === p.id
                    ? 'border-[var(--accent)] text-[var(--fg-strong)]'
                    : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]')
                }
              >
                <span className="flex items-center gap-2">
                  <span className="h-3 w-8 rounded-sm" style={{ background: `linear-gradient(90deg, ${p.from}, ${p.to})` }} />
                  {p.label}
                </span>
                {preset === p.id && <span className="text-[var(--accent)]">✓</span>}
              </button>
            ))}
          </div>
        </Section>
        <Section title="Heat & Fluid">
          <Slider label="Heat speed" value={heat} min={0.15} max={3} step={0.05} onChange={setHeat} format={(v) => `${v.toFixed(2)}×`} />
          <Slider label="Blob count" value={blobCount} min={3} max={22} onChange={setBlobCount} />
          <Slider label="Wobble" value={wobble} min={0} max={2.5} step={0.1} onChange={setWobble} format={(v) => `${v.toFixed(1)}×`} />
          <Row label="Film grain">
            <input type="checkbox" checked={grain} onChange={(e) => setGrain(e.target.checked)} />
          </Row>
        </Section>
        <p className="px-1 text-[10px] leading-relaxed text-[var(--dim)]">
          Metaball simulation: radial gradients composited with <code>lighter</code> plus a live blur filter, so blobs melt
          into each other like a real lava lamp. Runs entirely on canvas.
        </p>
      </div>
    </div>
  )
}

function hexToRgb(hex: string) {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(full, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

function lerpColor(a: string, b: string, t: number) {
  const A = hexToRgb(a)
  const B = hexToRgb(b)
  const r = Math.round(A.r + (B.r - A.r) * t)
  const g = Math.round(A.g + (B.g - A.g) * t)
  const bl = Math.round(A.b + (B.b - A.b) * t)
  return `rgb(${r},${g},${bl})`
}

function hexAlpha(rgb: string, alpha: number) {
  return rgb.replace('rgb(', 'rgba(').replace(')', `,${alpha})`)
}
