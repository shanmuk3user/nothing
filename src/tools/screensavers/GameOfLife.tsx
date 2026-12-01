import { Dna, Pause, Play, Shuffle, StepForward, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Row, Section, Slider } from '../../components/controls'
import { useHiDpiCanvas } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'

type Stamp = 'glider' | 'gliderGun' | 'pulsar' | 'blinker' | 'acorn' | 'rpent'

const STAMPS: Record<Stamp, { label: string; cells: Array<[number, number]> }> = {
  glider: {
    label: 'Glider',
    cells: [
      [1, 0],
      [2, 1],
      [0, 2],
      [1, 2],
      [2, 2],
    ],
  },
  gliderGun: {
    label: 'Gosper Gun',
    cells: [
      [24, 0], [22, 1], [24, 1], [12, 2], [13, 2], [20, 2], [21, 2], [34, 2], [35, 2],
      [11, 3], [15, 3], [20, 3], [21, 3], [34, 3], [35, 3],
      [0, 4], [1, 4], [10, 4], [16, 4], [20, 4], [21, 4],
      [0, 5], [1, 5], [10, 5], [14, 5], [16, 5], [17, 5], [22, 5], [24, 5],
      [10, 6], [16, 6], [24, 6],
      [11, 7], [15, 7],
      [12, 8], [13, 8],
    ],
  },
  pulsar: {
    label: 'Pulsar',
    cells: (() => {
      const cells: Array<[number, number]> = []
      const arms = [2, 3, 4, 8, 9, 10]
      const others = [0, 5, 7, 12]
      for (const a of arms) {
        for (const o of others) {
          cells.push([a, o])
          cells.push([o, a])
        }
      }
      return cells
    })(),
  },
  blinker: { label: 'Blinker', cells: [[0, 0], [1, 0], [2, 0]] },
  acorn: {
    label: 'Acorn',
    cells: [
      [1, 0], [3, 1], [0, 2], [1, 2], [4, 2], [5, 2], [6, 2],
    ],
  },
  rpent: {
    label: 'R-Pentomino',
    cells: [
      [1, 0], [2, 0], [0, 1], [1, 1], [1, 2],
    ],
  },
}

export function GameOfLife({ preview = false }: { preview?: boolean }) {
  const inWall = useInWallpaper()
  const { ref } = useHiDpiCanvas(true)
  const [cellSize, setCellSize] = useState(preview ? 10 : 8)
  const [speed, setSpeed] = useState(10)
  const [running, setRunning] = useState(true)
  const [stamp, setStamp] = useState<Stamp>('gliderGun')
  const [wrap, setWrap] = useState(true)
  const [stats, setStats] = useState({ gen: 0, alive: 0 })

  const gridRef = useRef<{ cols: number; rows: number; cells: Uint8Array }>({ cols: 0, rows: 0, cells: new Uint8Array(0) })
  const speedRef = useRef(speed)
  const wrapRef = useRef(wrap)
  const runningRef = useRef(running)
  const genRef = useRef(0)
  const aliveRef = useRef(0)
  speedRef.current = speed
  wrapRef.current = wrap
  runningRef.current = running

  const resize = useCallback(() => {
    const canvas = ref.current
    if (!canvas) return
    const cols = Math.max(8, Math.floor(canvas.clientWidth / cellSize))
    const rows = Math.max(8, Math.floor(canvas.clientHeight / cellSize))
    const cells = new Uint8Array(cols * rows)
    for (let i = 0; i < cells.length; i++) cells[i] = Math.random() > 0.82 ? 1 : 0
    gridRef.current = { cols, rows, cells }
    genRef.current = 0
  }, [ref, cellSize])

  useEffect(() => {
    resize()
  }, [resize])

  const step = useCallback(() => {
    const { cols, rows, cells } = gridRef.current
    if (!cols) return
    const next = new Uint8Array(cells.length)
    let alive = 0
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let n = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue
            let nx = x + dx
            let ny = y + dy
            if (wrapRef.current) {
              nx = (nx + cols) % cols
              ny = (ny + rows) % rows
            } else if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
            n += cells[ny * cols + nx]
          }
        }
        const idx = y * cols + x
        const cur = cells[idx]
        const live = cur ? n === 2 || n === 3 : n === 3
        next[idx] = live ? 1 : 0
        if (live) alive++
      }
    }
    gridRef.current.cells = next
    genRef.current += 1
    aliveRef.current = alive
    // only publish to React a few times a second so 40 gen/s stays smooth
    if (genRef.current % 6 === 0) setStats({ gen: genRef.current, alive })
  }, [])

  const randomize = useCallback(
    (density = 0.24) => {
      const { cells } = gridRef.current
      for (let i = 0; i < cells.length; i++) cells[i] = Math.random() < density ? 1 : 0
      genRef.current = 0
      setStats({ gen: 0, alive: cells.reduce((a, b) => a + b, 0) })
    },
    [],
  )

  const clear = useCallback(() => {
    gridRef.current.cells.fill(0)
    genRef.current = 0
    setStats({ gen: 0, alive: 0 })
  }, [])

  const stampAt = useCallback((cx: number, cy: number, kind: Stamp = stamp) => {
    const { cols, rows, cells } = gridRef.current
    const def = STAMPS[kind]
    const maxX = Math.max(...def.cells.map((c) => c[0]))
    const maxY = Math.max(...def.cells.map((c) => c[1]))
    const ox = Math.max(0, Math.min(cols - maxX - 1, cx - Math.floor(maxX / 2)))
    const oy = Math.max(0, Math.min(rows - maxY - 1, cy - Math.floor(maxY / 2)))
    def.cells.forEach(([dx, dy]) => {
      const x = ox + dx
      const y = oy + dy
      if (x < cols && y < rows) cells[y * cols + x] = 1
    })
  }, [stamp])

  // random seed on mount for a lively wallpaper
  useEffect(() => {
    if (inWall) {
      const { cols, rows, cells } = gridRef.current
      for (let y = Math.floor(rows * 0.1); y < rows * 0.6; y++) {
        for (let x = Math.floor(cols * 0.15); x < cols * 0.5; x++) {
          if (Math.random() > 0.72) cells[y * cols + x] = 1
        }
      }
      stampAt(Math.floor(cols * 0.7), Math.floor(rows * 0.4), 'gliderGun')
      stampAt(Math.floor(cols * 0.8), Math.floor(rows * 0.8), 'pulsar')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inWall])

  // simulation + render loop
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let acc = 0
    let last = performance.now()

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw)
      const dt = time - last
      last = time
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const { cols, rows, cells } = gridRef.current
      if (runningRef.current && speedRef.current > 0) {
        acc += dt
        const interval = 1000 / speedRef.current
        let guard = 0
        while (acc >= interval && guard < 4) {
          acc -= interval
          step()
          guard++
        }
      } else {
        acc = 0
      }

      ctx.fillStyle = '#05070a'
      ctx.fillRect(0, 0, cw, ch)

      const w = cw / cols
      const h = ch / rows

      // faint grid
      ctx.strokeStyle = 'rgba(57,211,83,0.045)'
      ctx.lineWidth = 1
      for (let x = 0; x <= cols; x += 4) {
        ctx.beginPath()
        ctx.moveTo(x * w, 0)
        ctx.lineTo(x * w, ch)
        ctx.stroke()
      }
      for (let y = 0; y <= rows; y += 4) {
        ctx.beginPath()
        ctx.moveTo(0, y * h)
        ctx.lineTo(cw, y * h)
        ctx.stroke()
      }

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (!cells[y * cols + x]) continue
          const age = (x * 7 + y * 13) % 20
          ctx.fillStyle = age < 3 ? '#d7ffd9' : age < 9 ? '#39d353' : '#2b9b47'
          ctx.fillRect(x * w + 0.5, y * h + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
        }
      }
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ref, step])

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const { cols, rows, cells } = gridRef.current
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * cols)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * rows)
    if (e.shiftKey || cellSize <= 0) {
      stampAt(x, y)
    } else {
      const idx = y * cols + x
      cells[idx] = cells[idx] ? 0 : 1
      stampAt(x, y)
    }
  }

  if (inWall || preview) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#05070a]">
        <canvas ref={ref} className="block h-full w-full" />
        <div className="pointer-events-none absolute bottom-3 left-3 text-[10px] text-[#39d353]/45">
          gen {stats.gen} · {stats.alive} alive
        </div>
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_280px]">
      <div className="relative min-h-[420px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-full w-full cursor-crosshair" style={{ minHeight: 420 }} onClick={onCanvasClick} />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1.5">
          <button className="btn btn-xs btn-primary" onClick={() => setRunning((r) => !r)}>
            {running ? <Pause size={11} /> : <Play size={11} />} {running ? 'pause' : 'play'}
          </button>
          <button className="btn btn-xs" onClick={step} title="Single generation">
            <StepForward size={11} /> step
          </button>
          <button className="btn btn-xs" onClick={() => randomize()}>
            <Shuffle size={11} /> seed
          </button>
          <button className="btn btn-xs" onClick={clear}>
            <Trash2 size={11} /> clear
          </button>
        </div>
        <div className="absolute bottom-2 left-2 flex gap-2 text-[10px] text-[#39d353]/60">
          <span>gen <b className="tabular-nums">{stats.gen}</b></span>
          <span>·</span>
          <span>alive <b className="tabular-nums">{stats.alive}</b></span>
          <span className="text-[var(--dim)]">· click to place stamps</span>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Stamps">
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(STAMPS) as Stamp[]).map((key) => (
              <button
                key={key}
                onClick={() => setStamp(key)}
                className={
                  'rounded border px-2 py-1 text-[11px] transition-colors ' +
                  (stamp === key
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]')
                }
              >
                {STAMPS[key].label}
              </button>
            ))}
          </div>
          <p className="mt-2 flex items-center gap-1 text-[10px] text-[var(--dim)]">
            <Dna size={10} /> click the grid to stamp · shift-click for a clean stamp
          </p>
        </Section>

        <Section title="Simulation">
          <Slider label="Speed" value={speed} min={1} max={40} onChange={setSpeed} format={(v) => `${v} gen/s`} />
          <Slider label="Cell size" value={cellSize} min={4} max={20} onChange={setCellSize} format={(v) => `${v}px`} />
          <Row label="Wrap edges">
            <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} />
          </Row>
          <Row label="Density">
            <input type="range" min={5} max={60} defaultValue={24} onChange={(e) => randomize(Number(e.target.value) / 100)} className="w-24" />
          </Row>
        </Section>

        <Section title="Rules">
          <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
            <span className="text-[var(--fg)]">B3/S23</span> — a cell is born with exactly 3 neighbours and survives with 2 or 3.
            Resizing the window reseeds the grid.
          </p>
        </Section>
      </div>
    </div>
  )
}
