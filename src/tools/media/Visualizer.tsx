import { FileAudio, Mic, MicOff, Play, Radio, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Row, Section, Segmented, Slider } from '../../components/controls'
import { useHiDpiCanvas } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'
import { createDemoLoop, getAudioContext } from '../../lib/audio'
import { copyText } from '../../lib/utils'

type Source = 'demo' | 'file' | 'mic'
type Style = 'bars' | 'radial' | 'wave'
type Palette = 'cyan' | 'green' | 'sunset' | 'mono'

const PALETTES: Record<Palette, string[]> = {
  cyan: ['#00e5ff', '#00b0ff', '#7c4dff', '#00e5ff'],
  green: ['#39d353', '#2ea043', '#7ee787', '#39d353'],
  sunset: ['#ff6b6b', '#ffd93d', '#c38bff', '#ff9f43'],
  mono: ['#ffffff', '#cfd6de', '#8b949e', '#ffffff'],
}

export function Visualizer({ preview = false }: { preview?: boolean }) {
  const inWall = useInWallpaper()
  const { ref } = useHiDpiCanvas(true)
  const [source, setSource] = useState<Source>(inWall ? 'demo' : 'demo')
  const [autoStart, setAutoStart] = useState(inWall)
  const [style, setStyle] = useState<Style>('bars')
  const [palette, setPalette] = useState<Palette>('cyan')
  const [bars, setBars] = useState(64)
  const [gain, setGain] = useState(1)
  const [smoothing, setSmoothing] = useState(0.78)
  const [mirror, setMirror] = useState(true)
  const [status, setStatus] = useState<string>('idle')
  const [fileName, setFileName] = useState<string | null>(null)

  const analyserRef = useRef<AnalyserNode | null>(null)
  const cleanupRef = useRef<Array<() => void>>([])
  const audioElRef = useRef<HTMLAudioElement | null>(null)
  const dataRef = useRef<{ freq: Uint8Array<ArrayBuffer>; wave: Uint8Array<ArrayBuffer> } | null>(null)
  const gainRef = useRef(gain)
  const barsRef = useRef(bars)
  const styleRef = useRef(style)
  const paletteRef = useRef(palette)
  const mirrorRef = useRef(mirror)
  const smoothingRef = useRef(smoothing)
  gainRef.current = gain
  barsRef.current = bars
  styleRef.current = style
  paletteRef.current = palette
  mirrorRef.current = mirror
  smoothingRef.current = smoothing

  const teardown = useCallback(() => {
    cleanupRef.current.forEach((fn) => {
      try {
        fn()
      } catch {
        /* noop */
      }
    })
    cleanupRef.current = []
    analyserRef.current = null
    dataRef.current = null
    if (audioElRef.current) {
      audioElRef.current.pause()
      audioElRef.current.src = ''
      audioElRef.current = null
    }
  }, [])

  const start = useCallback(
    async (src: Source, file?: File) => {
      teardown()
      try {
        const ctx = getAudioContext()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 2048
        analyser.smoothingTimeConstant = smoothingRef.current
        analyserRef.current = analyser
        dataRef.current = { freq: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)), wave: new Uint8Array(new ArrayBuffer(analyser.fftSize)) }

        if (src === 'demo') {
          const loop = createDemoLoop(ctx, ctx.destination, 98)
          analyserRef.current = loop.analyser
          dataRef.current = { freq: new Uint8Array(new ArrayBuffer(loop.analyser.frequencyBinCount)), wave: new Uint8Array(new ArrayBuffer(loop.analyser.fftSize)) }
          cleanupRef.current.push(loop.stop)
          setStatus('playing built-in demo loop')
        } else if (src === 'file' && file) {
          const audio = new Audio(URL.createObjectURL(file))
          audio.loop = true
          audioElRef.current = audio
          const node = ctx.createMediaElementSource(audio)
          node.connect(analyser)
          analyser.connect(ctx.destination)
          await audio.play()
          cleanupRef.current.push(() => {
            URL.revokeObjectURL(audio.src)
          })
          setFileName(file.name)
          setStatus(`playing ${file.name}`)
        } else if (src === 'mic') {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })
          const node = ctx.createMediaStreamSource(stream)
          node.connect(analyser)
          cleanupRef.current.push(() => stream.getTracks().forEach((t) => t.stop()))
          setStatus('listening to microphone')
        } else {
          setStatus('choose an audio file to begin')
          return
        }
        setSource(src)
      } catch (err) {
        setStatus(`audio unavailable: ${err instanceof Error ? err.message : String(err)}`)
      }
    },
    [teardown],
  )

  const stopAll = useCallback(() => {
    teardown()
    setStatus('stopped')
  }, [teardown])

  useEffect(() => () => teardown(), [teardown])

  // auto-start the demo loop when running as a wallpaper
  useEffect(() => {
    if (!autoStart) return
    const kick = () => {
      void start('demo')
      window.removeEventListener('pointerdown', kick)
      window.removeEventListener('keydown', kick)
    }
    void start('demo')
    window.addEventListener('pointerdown', kick, { once: true })
    window.addEventListener('keydown', kick, { once: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // render loop
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx2d = canvas.getContext('2d')
    if (!ctx2d) return
    let raf = 0
    const smooth = new Float32Array(256)

    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx2d.fillStyle = '#04060a'
      ctx2d.fillRect(0, 0, cw, ch)

      const analyser = analyserRef.current
      const data = dataRef.current
      const colors = PALETTES[paletteRef.current]
      const st = styleRef.current
      const nBars = barsRef.current

      if (!analyser || !data) {
        // idle: gentle breathing sine so the wallpaper never looks broken
        const t = performance.now() / 1000
        ctx2d.strokeStyle = colors[0]
        ctx2d.globalAlpha = 0.35
        ctx2d.lineWidth = 1.5
        ctx2d.beginPath()
        for (let x = 0; x <= cw; x += 4) {
          const y = ch / 2 + Math.sin(x * 0.012 + t * 1.4) * ch * 0.06 * Math.sin(t * 0.6 + 1)
          if (x === 0) ctx2d.moveTo(x, y)
          else ctx2d.lineTo(x, y)
        }
        ctx2d.stroke()
        ctx2d.globalAlpha = 1
        ctx2d.fillStyle = 'rgba(255,255,255,0.25)'
        ctx2d.font = '11px ui-monospace, monospace'
        ctx2d.fillText('audio idle — press ▶ or choose a source', 14, ch - 14)
        return
      }

      analyser.getByteFrequencyData(data.freq)
      analyser.getByteTimeDomainData(data.wave)

      const g = gainRef.current
      const usable = Math.floor(data.freq.length * 0.72)

      if (st === 'bars') {
        const barW = cw / nBars
        for (let i = 0; i < nBars; i++) {
          const idx = Math.floor((i / nBars) ** 1.6 * usable)
          let v = data.freq[idx] / 255
          v = Math.min(1, v * g)
          smooth[i] = Math.max(v, (smooth[i] ?? 0) * 0.86)
          const h = Math.max(2, smooth[i] * ch * 0.82)
          const x = i * barW
          const grad = ctx2d.createLinearGradient(0, ch, 0, ch - h)
          grad.addColorStop(0, colors[0])
          grad.addColorStop(0.6, colors[1])
          grad.addColorStop(1, colors[2])
          ctx2d.fillStyle = grad
          ctx2d.fillRect(x + barW * 0.12, ch - h, barW * 0.76, h)
          if (mirrorRef.current) {
            ctx2d.globalAlpha = 0.22
            ctx2d.fillRect(x + barW * 0.12, ch, barW * 0.76, h * 0.45)
            ctx2d.globalAlpha = 1
          }
          // peak cap
          ctx2d.fillStyle = colors[3]
          ctx2d.fillRect(x + barW * 0.12, ch - h - 3, barW * 0.76, 2)
        }
      } else if (st === 'radial') {
        const cx = cw / 2
        const cy = ch / 2
        const base = Math.min(cw, ch) * 0.18
        const spokes = Math.max(48, nBars)
        ctx2d.save()
        ctx2d.translate(cx, cy)
        for (let i = 0; i < spokes; i++) {
          const idx = Math.floor((i / spokes) * usable)
          const v = Math.min(1, (data.freq[idx] / 255) * g)
          smooth[i] = Math.max(v, (smooth[i] ?? 0) * 0.85)
          const len = base + smooth[i] * Math.min(cw, ch) * 0.32
          const ang = (i / spokes) * Math.PI * 2 - Math.PI / 2
          ctx2d.strokeStyle = colors[i % 3]
          ctx2d.globalAlpha = 0.35 + smooth[i] * 0.65
          ctx2d.lineWidth = 2
          ctx2d.beginPath()
          ctx2d.moveTo(Math.cos(ang) * base, Math.sin(ang) * base)
          ctx2d.lineTo(Math.cos(ang) * len, Math.sin(ang) * len)
          ctx2d.stroke()
        }
        ctx2d.globalAlpha = 1
        // circular waveform
        ctx2d.beginPath()
        const step = Math.max(1, Math.floor(data.wave.length / 360))
        for (let i = 0; i < 360; i++) {
          const sample = (data.wave[(i * step) % data.wave.length] - 128) / 128
          const rad = base * 0.86 + sample * base * 0.5 * g
          const ang = (i / 360) * Math.PI * 2 - Math.PI / 2
          const x = Math.cos(ang) * rad
          const y = Math.sin(ang) * rad
          if (i === 0) ctx2d.moveTo(x, y)
          else ctx2d.lineTo(x, y)
        }
        ctx2d.closePath()
        ctx2d.strokeStyle = colors[0]
        ctx2d.lineWidth = 1.6
        ctx2d.shadowColor = colors[0]
        ctx2d.shadowBlur = 16
        ctx2d.stroke()
        ctx2d.shadowBlur = 0
        // pulsing core
        const energy = data.freq.slice(0, 24).reduce((a, b) => a + b, 0) / (24 * 255)
        const coreR = base * (0.5 + energy * 0.5 * g)
        const rg = ctx2d.createRadialGradient(0, 0, 0, 0, 0, coreR)
        rg.addColorStop(0, colors[2])
        rg.addColorStop(1, 'rgba(0,0,0,0)')
        ctx2d.globalAlpha = 0.35 + energy * 0.4
        ctx2d.fillStyle = rg
        ctx2d.beginPath()
        ctx2d.arc(0, 0, coreR, 0, Math.PI * 2)
        ctx2d.fill()
        ctx2d.globalAlpha = 1
        ctx2d.restore()
      } else {
        // oscilloscope
        ctx2d.lineWidth = 2
        ctx2d.strokeStyle = colors[0]
        ctx2d.shadowColor = colors[0]
        ctx2d.shadowBlur = 12
        ctx2d.beginPath()
        const len = data.wave.length
        for (let i = 0; i < len; i++) {
          const x = (i / (len - 1)) * cw
          const v = ((data.wave[i] - 128) / 128) * g
          const y = ch / 2 + v * ch * 0.42
          if (i === 0) ctx2d.moveTo(x, y)
          else ctx2d.lineTo(x, y)
        }
        ctx2d.stroke()
        ctx2d.shadowBlur = 0
        // secondary ghost trace
        ctx2d.globalAlpha = 0.25
        ctx2d.strokeStyle = colors[2]
        ctx2d.beginPath()
        for (let i = 0; i < len; i += 2) {
          const x = (i / (len - 1)) * cw
          const v = ((data.wave[i] - 128) / 128) * g
          const y = ch / 2 + v * ch * 0.3
          if (i === 0) ctx2d.moveTo(x, y)
          else ctx2d.lineTo(x, y)
        }
        ctx2d.stroke()
        ctx2d.globalAlpha = 1
      }
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ref])

  useEffect(() => {
    if (analyserRef.current) analyserRef.current.smoothingTimeConstant = smoothing
  }, [smoothing])

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void start('file', file)
  }

  const controls = (
    <div className="flex flex-col gap-3">
      <Section title="Source">
        <Segmented
          value={source}
          onChange={(s) => {
            if (s === 'file') return
            void start(s)
          }}
          options={[
            { value: 'demo', label: 'Demo loop' },
            { value: 'file', label: 'Audio file' },
            { value: 'mic', label: 'Microphone' },
          ]}
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className="btn btn-xs btn-primary" onClick={() => void start(source === 'file' ? 'demo' : source)}>
            <Play size={10} /> start
          </button>
          <button className="btn btn-xs" onClick={stopAll}>
            <Square size={10} /> stop
          </button>
          <label className="btn btn-xs cursor-pointer">
            <FileAudio size={10} /> load MP3/WAV
            <input type="file" accept="audio/*" className="hidden" onChange={onFile} />
          </label>
        </div>
        <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[var(--dim)]">
          {source === 'mic' ? <Mic size={10} /> : <Radio size={10} />} {status}
          {fileName && source === 'file' ? ` · ${fileName}` : ''}
        </p>
        <p className="mt-1 text-[10px] leading-relaxed text-[var(--dim)]">
          Files are read with <code>URL.createObjectURL</code> — they never leave your machine. Microphone audio is
          analysed in-graph and never recorded.
        </p>
      </Section>

      <Section title="Visual">
        <Segmented value={style} onChange={setStyle} options={[{ value: 'bars', label: 'Bars' }, { value: 'radial', label: 'Radial' }, { value: 'wave', label: 'Waveform' }]} />
        <div className="mt-2">
          <Segmented value={palette} onChange={setPalette} size="sm" options={(Object.keys(PALETTES) as Palette[]).map((p) => ({ value: p, label: p, color: PALETTES[p][0] }))} />
        </div>
        <Slider label="Bars / spokes" value={bars} min={16} max={160} onChange={setBars} />
        <Slider label="Input gain" value={gain} min={0.3} max={3} step={0.05} onChange={setGain} format={(v) => `${v.toFixed(2)}×`} />
        <Slider label="Smoothing" value={smoothing} min={0.3} max={0.97} step={0.01} onChange={setSmoothing} format={(v) => v.toFixed(2)} />
        <Row label="Mirror reflection">
          <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />
        </Row>
        <Row label="Autostart demo">
          <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} />
        </Row>
      </Section>

      <Section title="Use as wallpaper">
        <button
          className="btn btn-xs"
          onClick={() => copyText(`${window.location.origin}${window.location.pathname}#/wall/visualizer`)}
        >
          copy #/wall/visualizer URL
        </button>
        <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--dim)]">
          Desktop wallpaper engines such as Lively can point at the <code>#/wall/visualizer</code> route: the chrome
          disappears and the demo loop starts automatically.
        </p>
      </Section>
    </div>
  )

  if (inWall || preview) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#04060a]">
        <canvas ref={ref} className="block h-full w-full" />
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_280px]">
      <div className="relative min-h-[420px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <canvas ref={ref} className="block h-full w-full" style={{ minHeight: 420 }} />
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded border border-white/10 bg-black/40 px-2 py-1 text-[10px] text-white/60 backdrop-blur">
          {source === 'mic' ? <Mic size={10} /> : source === 'file' ? <FileAudio size={10} /> : <Radio size={10} />}
          {source === 'mic' && analyserRef.current == null ? <MicOff size={10} /> : null}
          {source}
        </div>
      </div>
      {controls}
    </div>
  )
}
