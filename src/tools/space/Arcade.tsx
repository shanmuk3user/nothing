import { Gamepad2, Pause, Play, RotateCcw, Trophy } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Section, Segmented } from '../../components/controls'
import { useHiDpiCanvas, useLocalStorage } from '../../lib/hooks'
import { cx } from '../../lib/utils'

type Game = 'snake' | 'blocks'

export function Arcade() {
  const [game, setGame] = useState<Game>('snake')
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={game}
          onChange={setGame}
          options={[
            { value: 'snake', label: '🐍 Snake' },
            { value: 'blocks', label: '🧱 Block Drop' },
          ]}
        />
        <span className="ml-auto flex items-center gap-1 text-[10px] text-[var(--dim)]">
          <Gamepad2 size={11} /> arrow keys / WASD · P pauses · scores saved locally
        </span>
      </div>
      {game === 'snake' ? <Snake /> : <BlockDrop />}
    </div>
  )
}

/* --------------------------------- Snake -------------------------------- */

const COLS = 24
const ROWS = 24

type Dir = 'up' | 'down' | 'left' | 'right'
const DIRS: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }

export function Snake() {
  const { ref } = useHiDpiCanvas(true)
  const [best, setBest] = useLocalStorage('arcade:snakeBest', 0)
  const [score, setScore] = useState(0)
  const [state, setState] = useState<'idle' | 'playing' | 'paused' | 'dead'>('idle')
  const [speed, setSpeed] = useState(9)

  const game = useRef({
    snake: [{ x: 12, y: 12 }],
    dir: 'right' as Dir,
    nextDir: 'right' as Dir,
    food: { x: 18, y: 12 },
    acc: 0,
    stepTime: 1000 / 9,
  })

  const placeFood = useCallback(() => {
    const g = game.current
    let x = 0
    let y = 0
    let guard = 0
    do {
      x = Math.floor(Math.random() * COLS)
      y = Math.floor(Math.random() * ROWS)
      guard++
    } while (g.snake.some((s) => s.x === x && s.y === y) && guard < 500)
    g.food = { x, y }
  }, [])

  const reset = useCallback(() => {
    game.current = {
      snake: [
        { x: 12, y: 12 },
        { x: 11, y: 12 },
        { x: 10, y: 12 },
      ],
      dir: 'right',
      nextDir: 'right',
      food: { x: 18, y: 12 },
      acc: 0,
      stepTime: 1000 / speed,
    }
    placeFood()
    setScore(0)
    setState('idle')
  }, [speed, placeFood])

  useEffect(() => {
    reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const step = useCallback(() => {
    const g = game.current
    g.dir = g.nextDir
    const [dx, dy] = DIRS[g.dir]
    const head = { x: g.snake[0].x + dx, y: g.snake[0].y + dy }

    if (head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS || g.snake.some((s) => s.x === head.x && s.y === head.y)) {
      setState('dead')
      setBest((b) => Math.max(b, scoreRef.current))
      return
    }
    g.snake.unshift(head)
    if (head.x === g.food.x && head.y === g.food.y) {
      setScore((s) => s + 10)
      placeFood()
      g.stepTime = Math.max(55, g.stepTime * 0.985)
    } else {
      g.snake.pop()
    }
  }, [setBest, placeFood])

  const stepRef = useRef(step)
  stepRef.current = step
  const stateRef = useRef(state)
  stateRef.current = state

  const stateSnake = useRef(state)
  stateSnake.current = state
  const scoreRef = useRef(score)
  scoreRef.current = score

  const begin = useCallback(() => {
    if (stateSnake.current === 'dead') reset()
    setState('playing')
  }, [reset])

  // input
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      const map: Record<string, Dir> = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right' }
      if (map[k]) {
        e.preventDefault()
        const g = game.current
        const target = map[k]
        const opposite: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' }
        if (stateSnake.current === 'playing' && target !== opposite[g.dir]) g.nextDir = target
        if (stateSnake.current !== 'playing') begin()
      } else if (k === 'p') {
        setState((s) => (s === 'playing' ? 'paused' : s === 'paused' ? 'playing' : s))
      } else if (k === ' ' || k === 'enter') {
        e.preventDefault()
        if (stateSnake.current === 'playing') setState('paused')
        else begin()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [begin])

  // loop
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let last = performance.now()

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw)
      const dt = Math.min(80, time - last)
      last = time
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const size = Math.min(cw, ch)
      const cell = size / COLS
      const ox = (cw - size) / 2
      const oy = (ch - size) / 2

      ctx.fillStyle = '#05070a'
      ctx.fillRect(0, 0, cw, ch)

      // board
      ctx.fillStyle = '#080d12'
      ctx.fillRect(ox, oy, size, size)
      ctx.strokeStyle = 'rgba(57,211,83,0.05)'
      for (let i = 0; i <= COLS; i++) {
        ctx.beginPath()
        ctx.moveTo(ox + i * cell, oy)
        ctx.lineTo(ox + i * cell, oy + size)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(ox, oy + i * cell)
        ctx.lineTo(ox + size, oy + i * cell)
        ctx.stroke()
      }

      if (stateRef.current === 'playing') {
        game.current.acc += dt
        let guard = 0
        while (game.current.acc >= game.current.stepTime && guard++ < 3) {
          game.current.acc -= game.current.stepTime
          stepRef.current()
        }
      }

      const g = game.current

      // food
      ctx.fillStyle = '#ff5d5d'
      ctx.shadowColor = '#ff5d5d'
      ctx.shadowBlur = 14
      const pulse = 1 + Math.sin(time / 200) * 0.12
      ctx.beginPath()
      ctx.arc(ox + (g.food.x + 0.5) * cell, oy + (g.food.y + 0.5) * cell, cell * 0.34 * pulse, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0

      // snake
      g.snake.forEach((seg, i) => {
        const t = i / Math.max(1, g.snake.length)
        ctx.fillStyle = i === 0 ? '#d7ffd9' : `rgb(${Math.round(57 + 40 * t)},${Math.round(211 - 90 * t)},${Math.round(83 + 30 * t)})`
        if (i === 0) {
          ctx.shadowColor = '#39d353'
          ctx.shadowBlur = 12
        }
        const pad = cell * 0.08
        ctx.fillRect(ox + seg.x * cell + pad, oy + seg.y * cell + pad, cell - pad * 2, cell - pad * 2)
        ctx.shadowBlur = 0
      })
      // eyes
      if (g.snake[0]) {
        const h = g.snake[0]
        ctx.fillStyle = '#04170a'
        const cx0 = ox + (h.x + 0.5) * cell
        const cy0 = oy + (h.y + 0.5) * cell
        const d = DIRS[g.dir]
        ctx.beginPath()
        ctx.arc(cx0 + d[0] * cell * 0.15 - (d[1] ? cell * 0.16 : 0), cy0 + d[1] * cell * 0.15 - (d[0] ? cell * 0.16 : 0), cell * 0.09, 0, Math.PI * 2)
        ctx.arc(cx0 + d[0] * cell * 0.15 + (d[1] ? cell * 0.16 : 0), cy0 + d[1] * cell * 0.15 + (d[0] ? cell * 0.16 : 0), cell * 0.09, 0, Math.PI * 2)
        ctx.fill()
      }

      // overlays
      if (state !== 'playing') {
        ctx.fillStyle = 'rgba(3,5,8,0.72)'
        ctx.fillRect(ox, oy, size, size)
        ctx.textAlign = 'center'
        ctx.fillStyle = state === 'dead' ? '#ff5d5d' : '#39d353'
        ctx.font = `700 ${Math.max(16, size * 0.055)}px ui-monospace, monospace`
        ctx.fillText(state === 'dead' ? 'GAME OVER' : state === 'paused' ? 'PAUSED' : 'SNAKE', ox + size / 2, oy + size / 2 - size * 0.05)
        ctx.fillStyle = '#c9d1d9'
        ctx.font = `${Math.max(10, size * 0.024)}px ui-monospace, monospace`
        ctx.fillText(
          state === 'dead' ? `score ${score} · best ${Math.max(best, score)} · press SPACE to retry` : 'press SPACE or an arrow key to start',
          ox + size / 2,
          oy + size / 2 + size * 0.02,
        )
        ctx.textAlign = 'left'
      }
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ref, state, score, best])

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_260px]">
      <div className="relative overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-[480px] w-full" />
        <div className="absolute left-2 top-2 flex gap-1.5">
          <span className="chip chip-accent">score {score}</span>
          <span className="chip">best {best}</span>
        </div>
        <div className="absolute bottom-2 left-2 flex gap-1.5">
          <button className="btn btn-xs" onClick={() => setState((s) => (s === 'playing' ? 'paused' : 'playing'))}>
            {state === 'playing' ? <Pause size={10} /> : <Play size={10} />} {state === 'playing' ? 'pause' : 'play'}
          </button>
          <button className="btn btn-xs" onClick={reset}>
            <RotateCcw size={10} /> restart
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <Section title="Snake">
          <p className="text-[11px] leading-relaxed text-[var(--muted)]">
            Classic 24×24 grid. Eat the red pellets to grow — every pickup also speeds the snake up. Walls are solid.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <div className="rounded border p-1.5 text-center" style={{ borderColor: 'var(--border)' }}>
              <div className="text-[16px] tabular-nums text-[var(--accent)]">{score}</div>
              <div className="text-[9px] uppercase tracking-wider text-[var(--dim)]">score</div>
            </div>
            <div className="rounded border p-1.5 text-center" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-center gap-1 text-[16px] tabular-nums text-[var(--warn)]">
                <Trophy size={12} /> {best}
              </div>
              <div className="text-[9px] uppercase tracking-wider text-[var(--dim)]">best</div>
            </div>
          </div>
        </Section>
        <Section title="Controls">
          <ul className="flex flex-col gap-1 text-[10.5px] text-[var(--muted)]">
            <li className="flex justify-between"><span>turn</span><span className="text-[var(--fg)]">↑ ↓ ← → or WASD</span></li>
            <li className="flex justify-between"><span>pause</span><kbd>P</kbd></li>
            <li className="flex justify-between"><span>start / retry</span><kbd>Space</kbd></li>
          </ul>
          <div className="mt-2">
            <button className="btn btn-xs" onClick={() => setSpeed((s) => (s >= 14 ? 6 : s + 2))}>
              base speed: {speed}
            </button>
          </div>
        </Section>
      </div>
    </div>
  )
}

/* ------------------------------- Block Drop ----------------------------- */

const BCOLS = 10
const BROWS = 20

type Cell = string | 0
const PIECES: Record<string, { shape: number[][]; color: string }> = {
  I: { shape: [[1, 1, 1, 1]], color: '#4ecdc4' },
  O: { shape: [[1, 1], [1, 1]], color: '#ffd93d' },
  T: { shape: [[0, 1, 0], [1, 1, 1]], color: '#c38bff' },
  S: { shape: [[0, 1, 1], [1, 1, 0]], color: '#39d353' },
  Z: { shape: [[1, 1, 0], [0, 1, 1]], color: '#ff6b6b' },
  J: { shape: [[1, 0, 0], [1, 1, 1]], color: '#5ad2ff' },
  L: { shape: [[0, 0, 1], [1, 1, 1]], color: '#ff9f43' },
}

interface Piece {
  key: string
  shape: number[][]
  color: string
  x: number
  y: number
}

function rotate(shape: number[][]): number[][] {
  return shape[0].map((_, i) => shape.map((row) => row[i]).reverse())
}

export function BlockDrop() {
  const { ref } = useHiDpiCanvas(true)
  const [best, setBest] = useLocalStorage('arcade:blocksBest', 0)
  const [score, setScore] = useState(0)
  const [lines, setLines] = useState(0)
  const [level, setLevel] = useState(1)
  const [state, setState] = useState<'idle' | 'playing' | 'paused' | 'dead'>('idle')
  const [boardTick, setBoardTick] = useState(0)

  const scoreRef = useRef(score)
  scoreRef.current = score
  const boardRef = useRef<Cell[][]>(Array.from({ length: BROWS }, () => Array<Cell>(BCOLS).fill(0)))
  const pieceRef = useRef<Piece | null>(null)
  const nextRef = useRef<Piece>(randomPiece())
  const accRef = useRef(0)
  const stateRef = useRef(state)
  stateRef.current = state
  const levelRef = useRef(1)
  levelRef.current = level

  function randomPiece(): Piece {
    const keys = Object.keys(PIECES)
    const key = keys[Math.floor(Math.random() * keys.length)]
    const p = PIECES[key]
    return { key, shape: p.shape.map((r) => [...r]), color: p.color, x: Math.floor((BCOLS - p.shape[0].length) / 2), y: 0 }
  }

  const spawn = useCallback(() => {
    const next = nextRef.current
    pieceRef.current = { ...next, shape: next.shape.map((r) => [...r]), x: Math.floor((BCOLS - next.shape[0].length) / 2), y: 0 }
    nextRef.current = randomPiece()
    if (collides(pieceRef.current, 0, 0)) {
      setState('dead')
      setBest((b) => Math.max(b, scoreRef.current))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setBest])

  function collides(piece: Piece, dx: number, dy: number, shape = piece.shape): boolean {
    for (let y = 0; y < shape.length; y++) {
      for (let x = 0; x < shape[y].length; x++) {
        if (!shape[y][x]) continue
        const nx = piece.x + x + dx
        const ny = piece.y + y + dy
        if (nx < 0 || nx >= BCOLS || ny >= BROWS) return true
        if (ny >= 0 && boardRef.current[ny][nx]) return true
      }
    }
    return false
  }

  const lockPiece = useCallback(() => {
    const piece = pieceRef.current
    if (!piece) return
    piece.shape.forEach((row, y) =>
      row.forEach((v, x) => {
        if (v && piece.y + y >= 0) boardRef.current[piece.y + y][piece.x + x] = piece.color
      }),
    )
    // clear lines
    let cleared = 0
    for (let y = BROWS - 1; y >= 0; y--) {
      if (boardRef.current[y].every((c) => c !== 0)) {
        boardRef.current.splice(y, 1)
        boardRef.current.unshift(Array<Cell>(BCOLS).fill(0))
        cleared++
        y++
      }
    }
    setBoardTick((t) => t + 1)
    if (cleared > 0) {
      const points = [0, 100, 300, 500, 800][cleared] ?? 800
      setScore((s) => s + points * levelRef.current)
      setLines((l) => {
        const nl = l + cleared
        setLevel(Math.floor(nl / 10) + 1)
        return nl
      })
    }
    spawn()
  }, [spawn])

  const move = useCallback(
    (dx: number, dy: number) => {
      const p = pieceRef.current
      if (!p || stateRef.current !== 'playing') return
      if (!collides(p, dx, dy)) {
        p.x += dx
        p.y += dy
      } else if (dy === 1) {
        lockPiece()
      }
    },
    [lockPiece],
  )

  const drop = useCallback(() => {
    while (pieceRef.current && !collides(pieceRef.current, 0, 1)) pieceRef.current.y += 1
    lockPiece()
  }, [lockPiece])

  const rotateCurrent = useCallback(() => {
    const p = pieceRef.current
    if (!p || stateRef.current !== 'playing') return
    const rotated = rotate(p.shape)
    if (!collides(p, 0, 0, rotated)) p.shape = rotated
    else if (!collides(p, 1, 0, rotated)) {
      p.x += 1
      p.shape = rotated
    } else if (!collides(p, -1, 0, rotated)) {
      p.x -= 1
      p.shape = rotated
    }
  }, [])

  const start = useCallback(() => {
    boardRef.current = Array.from({ length: BROWS }, () => Array<Cell>(BCOLS).fill(0))
    setBoardTick((t) => t + 1)
    nextRef.current = randomPiece()
    setScore(0)
    setLines(0)
    setLevel(1)
    accRef.current = 0
    pieceRef.current = null
    spawn()
    setState('playing')
  }, [spawn])

  useEffect(() => {
    if (state === 'playing' && !pieceRef.current) spawn()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (k === 'p') {
        setState((s) => (s === 'playing' ? 'paused' : s === 'paused' ? 'playing' : s))
        return
      }
      if (k === ' ' && stateRef.current !== 'playing') {
        e.preventDefault()
        start()
        return
      }
      if (stateRef.current !== 'playing') return
      if (k === 'arrowleft' || k === 'a') {
        e.preventDefault()
        move(-1, 0)
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault()
        move(1, 0)
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault()
        move(0, 1)
      } else if (k === 'arrowup' || k === 'w') {
        e.preventDefault()
        rotateCurrent()
      } else if (k === ' ') {
        e.preventDefault()
        drop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [move, rotateCurrent, drop, start])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let last = performance.now()

    const drawCell = (x: number, y: number, cell: number, color: string, ox: number, oy: number, ghost = false) => {
      const px = ox + x * cell
      const py = oy + y * cell
      if (ghost) {
        ctx.strokeStyle = color
        ctx.globalAlpha = 0.35
        ctx.lineWidth = 1
        ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3)
        ctx.globalAlpha = 1
        return
      }
      ctx.fillStyle = color
      ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2)
      ctx.fillStyle = 'rgba(255,255,255,0.22)'
      ctx.fillRect(px + 1, py + 1, cell - 2, Math.max(1.5, cell * 0.12))
      ctx.fillStyle = 'rgba(0,0,0,0.22)'
      ctx.fillRect(px + 1, py + cell - 1 - Math.max(1.5, cell * 0.12), cell - 2, Math.max(1.5, cell * 0.12))
    }

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw)
      const dt = Math.min(100, time - last)
      last = time
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      ctx.fillStyle = '#05070a'
      ctx.fillRect(0, 0, cw, ch)

      const boardW = Math.min(cw * 0.62, (ch * BCOLS) / BROWS)
      const cell = boardW / BCOLS
      const ox = (cw - boardW) / 2
      const oy = (ch - cell * BROWS) / 2

      ctx.fillStyle = '#080d12'
      ctx.fillRect(ox, oy, boardW, cell * BROWS)
      ctx.strokeStyle = 'rgba(57,211,83,0.06)'
      for (let x = 0; x <= BCOLS; x++) {
        ctx.beginPath()
        ctx.moveTo(ox + x * cell, oy)
        ctx.lineTo(ox + x * cell, oy + cell * BROWS)
        ctx.stroke()
      }
      for (let y = 0; y <= BROWS; y++) {
        ctx.beginPath()
        ctx.moveTo(ox, oy + y * cell)
        ctx.lineTo(ox + boardW, oy + y * cell)
        ctx.stroke()
      }

      if (state === 'playing') {
        accRef.current += dt
        const speedMs = Math.max(80, 620 - (levelRef.current - 1) * 55)
        if (accRef.current > speedMs) {
          accRef.current = 0
          move(0, 1)
        }
      }

      // locked cells
      boardRef.current.forEach((row, y) => row.forEach((c, x) => c && drawCell(x, y, cell, c, ox, oy)))

      // ghost + active piece
      const p = pieceRef.current
      if (p && state !== 'dead') {
        let ghostY = p.y
        while (!collides({ ...p, y: ghostY }, 0, 1)) ghostY++
        p.shape.forEach((row, y) =>
          row.forEach((v, x) => {
            if (v) drawCell(p.x + x, ghostY + y, cell, p.color, ox, oy, true)
          }),
        )
        p.shape.forEach((row, y) =>
          row.forEach((v, x) => {
            if (v && p.y + y >= 0) drawCell(p.x + x, p.y + y, cell, p.color, ox, oy)
          }),
        )
      }

      // side panel: next piece
      const nx = ox + boardW + 16
      ctx.fillStyle = 'rgba(150,170,190,0.65)'
      ctx.font = '10px ui-monospace, monospace'
      ctx.fillText('NEXT', nx, oy + 12)
      const np = nextRef.current
      const ncell = cell * 0.7
      np.shape.forEach((row, y) =>
        row.forEach((v, x) => {
          if (v) drawCell(x, y, ncell, np.color, nx, oy + 22)
        }),
      )

      if (state !== 'playing') {
        ctx.fillStyle = 'rgba(3,5,8,0.75)'
        ctx.fillRect(ox, oy, boardW, cell * BROWS)
        ctx.textAlign = 'center'
        ctx.fillStyle = state === 'dead' ? '#ff5d5d' : '#39d353'
        ctx.font = `700 ${Math.max(14, cell * 1.1)}px ui-monospace, monospace`
        ctx.fillText(state === 'dead' ? 'STACK OVERFLOW' : state === 'paused' ? 'PAUSED' : 'BLOCK DROP', ox + boardW / 2, oy + cell * BROWS * 0.45)
        ctx.fillStyle = '#c9d1d9'
        ctx.font = `500 ${Math.max(9, cell * 0.5)}px ui-monospace, monospace`
        ctx.fillText(state === 'paused' ? 'press P to resume' : 'press SPACE to play', ox + boardW / 2, oy + cell * BROWS * 0.52)
        ctx.textAlign = 'left'
      }
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ref, state, move])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const boardRows = useMemo(() => boardRef.current.map((r) => [...r]), [boardTick])

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_260px]">
      <div className="relative overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-[520px] w-full" />
        <div className="absolute left-2 top-2 flex gap-1.5">
          <span className="chip chip-accent">score {score}</span>
          <span className="chip">{lines} lines</span>
          <span className="chip">lv {level}</span>
        </div>
        <div className="absolute bottom-2 left-2 flex gap-1.5">
          <button className="btn btn-xs" onClick={() => setState((s) => (s === 'playing' ? 'paused' : 'playing'))}>
            {state === 'playing' ? <Pause size={10} /> : <Play size={10} />} {state === 'playing' ? 'pause' : 'play'}
          </button>
          <button className="btn btn-xs" onClick={start}>
            <RotateCcw size={10} /> new game
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <Section title="Block Drop">
          <div className="grid grid-cols-2 gap-1.5">
            <div className="rounded border p-1.5 text-center" style={{ borderColor: 'var(--border)' }}>
              <div className="text-[16px] tabular-nums text-[var(--accent)]">{score}</div>
              <div className="text-[9px] uppercase tracking-wider text-[var(--dim)]">score</div>
            </div>
            <div className="rounded border p-1.5 text-center" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-center gap-1 text-[16px] tabular-nums text-[var(--warn)]">
                <Trophy size={12} /> {best}
              </div>
              <div className="text-[9px] uppercase tracking-wider text-[var(--dim)]">best</div>
            </div>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--muted)]">
            10×20 well with SRS-ish wall kicks. Clear 4 rows for 800 × level points. Gravity increases every 10 lines.
          </p>
        </Section>
        <Section title="Controls">
          <ul className="flex flex-col gap-1 text-[10.5px] text-[var(--muted)]">
            <li className="flex justify-between"><span>move</span><span className="text-[var(--fg)]">← →</span></li>
            <li className="flex justify-between"><span>soft drop</span><span className="text-[var(--fg)]">↓</span></li>
            <li className="flex justify-between"><span>rotate</span><span className="text-[var(--fg)]">↑</span></li>
            <li className="flex justify-between"><span>hard drop</span><kbd>Space</kbd></li>
            <li className="flex justify-between"><span>pause</span><kbd>P</kbd></li>
          </ul>
        </Section>
        <Section title="Board">
          <div className={cx('grid gap-px')} style={{ gridTemplateColumns: `repeat(${BCOLS}, minmax(0,1fr))` }}>
            {boardRows.flatMap((row, y) =>
              row.map((c, x) => (
                <span key={`${x}-${y}`} className="aspect-square" style={{ background: c || 'var(--panel-3)' }} />
              )),
            )}
          </div>
          <p className="mt-1 text-[9.5px] text-[var(--dim)]">Mini-map (static snapshot of the locked stack).</p>
        </Section>
      </div>
    </div>
  )
}
