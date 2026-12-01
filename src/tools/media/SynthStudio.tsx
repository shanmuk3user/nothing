import { Circle, Drum, Pause, Play, Square, Volume2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Row, Section, Segmented, Slider } from '../../components/controls'
import { getAudioContext, midiToFreq, noteLabel, playClap, playHat, playKick, playSnare, playSynthNote } from '../../lib/audio'
import { cx } from '../../lib/utils'

type Wave = OscillatorType
type Drum = 'kick' | 'snare' | 'hat' | 'clap'

const DRUMS: Array<{ id: Drum; label: string; color: string }> = [
  { id: 'kick', label: 'Kick', color: '#ff6b6b' },
  { id: 'snare', label: 'Snare', color: '#ffd93d' },
  { id: 'hat', label: 'Hi-Hat', color: '#4ecdc4' },
  { id: 'clap', label: 'Clap', color: '#c38bff' },
]

const DEFAULT_PATTERN: Record<Drum, boolean[]> = {
  kick: [1, 0, 0, 0, 1, 0, 0, 0].map(Boolean),
  snare: [0, 0, 0, 0, 1, 0, 0, 0].map(Boolean),
  hat: [1, 0, 1, 0, 1, 0, 1, 0].map(Boolean),
  clap: [0, 0, 1, 0, 0, 0, 1, 0].map(Boolean),
}

const WAVES: Array<{ value: Wave; label: string }> = [
  { value: 'sine', label: 'Sine' },
  { value: 'square', label: 'Square' },
  { value: 'sawtooth', label: 'Saw' },
  { value: 'triangle', label: 'Triangle' },
]

const BLACK_KEYS = new Set([1, 3, 6, 8, 10])

export function SynthStudio() {
  const [pattern, setPattern] = useState<Record<Drum, boolean[]>>(DEFAULT_PATTERN)
  const [bpm, setBpm] = useState(96)
  const [playing, setPlaying] = useState(false)
  const [step, setStep] = useState(-1)
  const [wave, setWave] = useState<Wave>('sawtooth')
  const [volume, setVolume] = useState(0.7)
  const [octave, setOctave] = useState(4)
  const [sustain, setSustain] = useState(0.35)
  const [swing, setSwing] = useState(0)
  const [activeNotes, setActiveNotes] = useState<Set<number>>(new Set())

  const stepRef = useRef(0)
  const bpmRef = useRef(bpm)
  const patternRef = useRef(pattern)
  const volumeRef = useRef(volume)
  const swingRef = useRef(swing)
  bpmRef.current = bpm
  patternRef.current = pattern
  volumeRef.current = volume
  swingRef.current = swing

  const masterRef = useRef<GainNode | null>(null)

  const ensureMaster = useCallback(() => {
    const ctx = getAudioContext()
    if (!masterRef.current) {
      const g = ctx.createGain()
      g.gain.value = volumeRef.current
      g.connect(ctx.destination)
      masterRef.current = g
    }
    masterRef.current.gain.value = volumeRef.current
    return { ctx, master: masterRef.current }
  }, [])

  useEffect(() => {
    if (masterRef.current) masterRef.current.gain.value = volume
  }, [volume])

  // sequencer
  useEffect(() => {
    if (!playing) {
      setStep(-1)
      return
    }
    const { ctx, master } = ensureMaster()
    let nextTime = ctx.currentTime + 0.06
    stepRef.current = 0
    let timer: number

    const scheduler = () => {
      const secondsPerStep = 60 / bpmRef.current / 2
      while (nextTime < ctx.currentTime + 0.2) {
        const s = stepRef.current % 8
        const swingOffset = s % 2 === 1 ? secondsPerStep * (swingRef.current / 100) * 0.5 : 0
        const t = nextTime + swingOffset
        const pat = patternRef.current
        for (const d of DRUMS) {
          if (!pat[d.id][s]) continue
          if (d.id === 'kick') playKick(ctx, master, t)
          else if (d.id === 'snare') playSnare(ctx, master, t)
          else if (d.id === 'hat') playHat(ctx, master, t, s === 7)
          else playClap(ctx, master, t)
        }
        const schedStep = s
        const delay = Math.max(0, (t - ctx.currentTime) * 1000)
        window.setTimeout(() => setStep(schedStep), delay)
        stepRef.current += 1
        nextTime += secondsPerStep
      }
    }

    scheduler()
    timer = window.setInterval(scheduler, 40)
    return () => clearInterval(timer)
  }, [playing, ensureMaster])

  // keyboard synth
  const noteOn = useCallback(
    (midi: number) => {
      const { ctx, master } = ensureMaster()
      playSynthNote(ctx, master, ctx.currentTime, midiToFreq(midi), sustain, wave, 0.28)
      setActiveNotes((prev) => new Set(prev).add(midi))
      window.setTimeout(() => {
        setActiveNotes((prev) => {
          const next = new Set(prev)
          next.delete(midi)
          return next
        })
      }, sustain * 1000)
    },
    [ensureMaster, sustain, wave],
  )

  const toggleCell = (drum: Drum, i: number) => {
    setPattern((prev) => ({ ...prev, [drum]: prev[drum].map((v, k) => (k === i ? !v : v)) }))
  }

  const triggerDrum = (drum: Drum) => {
    const { ctx, master } = ensureMaster()
    const t = ctx.currentTime
    if (drum === 'kick') playKick(ctx, master, t)
    else if (drum === 'snare') playSnare(ctx, master, t)
    else if (drum === 'hat') playHat(ctx, master, t)
    else playClap(ctx, master, t)
  }

  // computer keyboard mapping: a w s e d f t g y h u j k
  useEffect(() => {
    const map: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 }
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return
      const offset = map[e.key.toLowerCase()]
      if (offset == null) return
      e.preventDefault()
      noteOn((octave + 1) * 12 + offset)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [noteOn, octave])

  const clearPattern = () => setPattern({ kick: Array(8).fill(false), snare: Array(8).fill(false), hat: Array(8).fill(false), clap: Array(8).fill(false) })

  const keys = Array.from({ length: 25 }, (_, i) => (octave + 1) * 12 + i - 1) // two octaves + top C

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* transport */}
      <div className="flex flex-wrap items-center gap-2 rounded border px-2 py-1.5" style={{ borderColor: 'var(--border)', background: 'var(--panel-2)' }}>
        <button className="btn btn-primary" onClick={() => setPlaying((p) => !p)}>
          {playing ? <Pause size={12} /> : <Play size={12} />} {playing ? 'stop' : 'play'}
        </button>
        <div className="flex items-center gap-1">
          {DRUMS.map((d) => (
            <button
              key={d.id}
              className="btn btn-xs"
              onClick={() => triggerDrum(d.id)}
              style={{ borderColor: d.color, color: d.color }}
              title={`Trigger ${d.label}`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10.5px] text-[var(--muted)]">bpm</span>
          <input type="number" min={40} max={240} value={bpm} onChange={(e) => setBpm(Math.max(40, Math.min(240, Number(e.target.value) || 96)))} className="w-16 text-center text-[12px]" />
        </div>
        <div className="flex items-center gap-1">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <span
              key={i}
              className="h-2.5 w-2.5 rounded-full transition-colors"
              style={{ background: step === i ? 'var(--accent)' : 'var(--border)' }}
            />
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5 text-[10.5px] text-[var(--muted)]">
          <Volume2 size={12} />
          <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-20" />
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_270px]">
        {/* step sequencer */}
        <div className="flex flex-col gap-3">
          <Section title="8-step drum machine" right={<span className="text-[10px] text-[var(--dim)]">click cells to program</span>}>
            <div className="flex flex-col gap-1">
              {DRUMS.map((d) => (
                <div key={d.id} className="flex items-center gap-1.5">
                  <button
                    className="w-14 shrink-0 rounded border px-1 py-1 text-left text-[11px] transition-colors hover:bg-[var(--panel-3)]"
                    style={{ borderColor: 'var(--border)', color: d.color }}
                    onClick={() => triggerDrum(d.id)}
                  >
                    {d.label}
                  </button>
                  {pattern[d.id].map((on, i) => (
                    <button
                      key={i}
                      onClick={() => toggleCell(d.id, i)}
                      className={cx('h-8 flex-1 rounded border transition-all', step === i && 'ring-1')}
                      style={{
                        background: on ? d.color : 'var(--panel-3)',
                        borderColor: on ? d.color : 'var(--border)',
                        boxShadow: on ? `0 0 10px ${d.color}66` : undefined,
                        opacity: on ? 1 : 0.75,
                        outlineColor: 'var(--fg)',
                      }}
                      aria-label={`${d.label} step ${i + 1}`}
                    />
                  ))}
                </div>
              ))}
              <div className="mt-1 flex gap-1.5 pl-[62px]">
                {Array.from({ length: 8 }, (_, i) => (
                  <span key={i} className="flex-1 text-center text-[9px] text-[var(--dim)]">
                    {i + 1}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button className="btn btn-xs" onClick={() => setPattern(DEFAULT_PATTERN)}>
                reset groove
              </button>
              <button className="btn btn-xs" onClick={clearPattern}>
                <Square size={10} /> clear
              </button>
              <button
                className="btn btn-xs"
                onClick={() =>
                  setPattern({
                    kick: Array.from({ length: 8 }, () => Math.random() > 0.6),
                    snare: Array.from({ length: 8 }, () => Math.random() > 0.75),
                    hat: Array.from({ length: 8 }, () => Math.random() > 0.4),
                    clap: Array.from({ length: 8 }, () => Math.random() > 0.8),
                  })
                }
              >
                randomise
              </button>
            </div>
          </Section>

          {/* synth keyboard */}
          <Section title="2-octave synth" right={<span className="text-[10px] text-[var(--dim)]">play with A W S E D F T G Y H U J K</span>}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Segmented value={wave} onChange={setWave} size="sm" options={WAVES} />
              <div className="ml-auto flex items-center gap-1.5">
                <button className="btn btn-xs" onClick={() => setOctave((o) => Math.max(1, o - 1))}>
                  oct−
                </button>
                <span className="w-14 text-center text-[11px] text-[var(--accent)]">C{octave}–B{octave + 1}</span>
                <button className="btn btn-xs" onClick={() => setOctave((o) => Math.min(6, o + 1))}>
                  oct+
                </button>
              </div>
            </div>

            <div className="relative flex h-32 select-none">
              {keys.map((midi) => {
                const isBlack = BLACK_KEYS.has(midi % 12)
                if (isBlack) return null
                const whiteIndex = keys.filter((m) => m <= midi && !BLACK_KEYS.has(m % 12)).length - 1
                void whiteIndex
                return null
              })}
              {/* white keys */}
              <div className="flex h-full flex-1">
                {keys
                  .filter((midi) => !BLACK_KEYS.has(midi % 12))
                  .map((midi) => (
                    <button
                      key={midi}
                      onMouseDown={() => noteOn(midi)}
                      className="relative flex-1 rounded-b border transition-colors"
                      style={{
                        background: activeNotes.has(midi) ? 'var(--accent)' : 'linear-gradient(180deg,#f6f8fa,#cfd6de)',
                        borderColor: 'var(--border)',
                        color: activeNotes.has(midi) ? '#04170a' : '#2b3441',
                      }}
                    >
                      <span className="absolute bottom-1 left-0 right-0 text-center text-[9px]">{noteLabel(midi)}</span>
                    </button>
                  ))}
              </div>
              {/* black keys */}
              <div className="pointer-events-none absolute inset-0">
                {keys
                  .filter((midi) => BLACK_KEYS.has(midi % 12))
                  .map((midi) => {
                    const whites = keys.filter((m) => !BLACK_KEYS.has(m % 12))
                    const idx = whites.findIndex((m) => m > midi)
                    const left = (idx / whites.length) * 100
                    return (
                      <button
                        key={midi}
                        onMouseDown={() => noteOn(midi)}
                        className="pointer-events-auto absolute top-0 h-[62%] w-[4.4%] -translate-x-1/2 rounded-b border border-black/60"
                        style={{
                          left: `${left}%`,
                          background: activeNotes.has(midi) ? 'var(--accent)' : 'linear-gradient(180deg,#2b3441,#11161d)',
                        }}
                        aria-label={noteLabel(midi)}
                      />
                    )
                  })}
              </div>
            </div>
          </Section>
        </div>

        {/* settings */}
        <div className="flex flex-col gap-3">
          <Section title="Synth">
            <Row label="Waveform">
              <span className="text-[11px] text-[var(--accent)]">{wave}</span>
            </Row>
            <Slider label="Note length" value={sustain} min={0.08} max={1.5} step={0.01} onChange={setSustain} format={(v) => `${v.toFixed(2)}s`} />
            <Slider label="Master volume" value={volume} min={0} max={1} step={0.01} onChange={setVolume} format={(v) => `${Math.round(v * 100)}%`} />
            <p className="mt-1 text-[10px] leading-relaxed text-[var(--dim)]">
              Sine · Square · Sawtooth · Triangle oscillators with an exponential ADSR curve, routed through a single
              master gain node.
            </p>
          </Section>

          <Section title="Sequencer">
            <Slider label="BPM" value={bpm} min={40} max={240} onChange={setBpm} />
            <Slider label="Swing" value={swing} min={0} max={60} onChange={setSwing} format={(v) => `${v}%`} />
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {DRUMS.map((d) => (
                <div key={d.id} className="rounded border p-1.5 text-center" style={{ borderColor: 'var(--border)' }}>
                  <div className="text-[9.5px] uppercase tracking-wider text-[var(--dim)]">{d.label}</div>
                  <div className="flex items-center justify-center gap-1 text-[12px]" style={{ color: d.color }}>
                    <Circle size={7} fill={d.color} /> {pattern[d.id].filter(Boolean).length}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="How it works">
            <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
              A look-ahead scheduler queues 200 ms of audio at a time against <code>AudioContext.currentTime</code>, so
              timing stays sample-accurate even if the UI thread stutters. Drums are synthesised from oscillators and
              filtered white noise — zero samples to load.
            </p>
            <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[var(--dim)]">
              <Drum size={10} /> Audio only starts after your first click or key press.
            </p>
          </Section>
        </div>
      </div>
    </div>
  )
}
