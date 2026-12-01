/** Shared Web Audio helpers — lazily created so we never autoplay on load. */

let ctx: AudioContext | null = null

export function getAudioContext(): AudioContext {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) throw new Error('Web Audio API is not available in this browser')
    ctx = new Ctor()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export function noteLabel(midi: number): string {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`
}

/** Synthesised drum hits — no samples required, so nothing to download. */
export function playKick(ctx: AudioContext, dest: AudioNode, time: number, gain = 1): void {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(150, time)
  osc.frequency.exponentialRampToValueAtTime(42, time + 0.16)
  g.gain.setValueAtTime(0.0001, time)
  g.gain.exponentialRampToValueAtTime(0.9 * gain, time + 0.005)
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.42)
  osc.connect(g).connect(dest)
  osc.start(time)
  osc.stop(time + 0.45)
}

export function playSnare(ctx: AudioContext, dest: AudioNode, time: number, gain = 1): void {
  const noise = ctx.createBufferSource()
  noise.buffer = noiseBuffer(ctx, 0.25)
  const bp = ctx.createBiquadFilter()
  bp.type = 'highpass'
  bp.frequency.value = 1100
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.7 * gain, time)
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.2)
  noise.connect(bp).connect(g).connect(dest)
  noise.start(time)

  const osc = ctx.createOscillator()
  const og = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(220, time)
  osc.frequency.exponentialRampToValueAtTime(140, time + 0.1)
  og.gain.setValueAtTime(0.35 * gain, time)
  og.gain.exponentialRampToValueAtTime(0.0001, time + 0.13)
  osc.connect(og).connect(dest)
  osc.start(time)
  osc.stop(time + 0.15)
}

export function playHat(ctx: AudioContext, dest: AudioNode, time: number, open = false, gain = 1): void {
  const noise = ctx.createBufferSource()
  noise.buffer = noiseBuffer(ctx, open ? 0.4 : 0.08)
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 7800
  const g = ctx.createGain()
  const dur = open ? 0.3 : 0.055
  g.gain.setValueAtTime(0.45 * gain, time)
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur)
  noise.connect(hp).connect(g).connect(dest)
  noise.start(time)
}

export function playClap(ctx: AudioContext, dest: AudioNode, time: number, gain = 1): void {
  const noise = ctx.createBufferSource()
  noise.buffer = noiseBuffer(ctx, 0.3)
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 1500
  bp.Q.value = 1.2
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, time)
  for (let i = 0; i < 3; i++) {
    g.gain.setValueAtTime(0.55 * gain, time + i * 0.011)
    g.gain.exponentialRampToValueAtTime(0.08 * gain, time + i * 0.011 + 0.009)
  }
  g.gain.setValueAtTime(0.5 * gain, time + 0.033)
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.24)
  noise.connect(bp).connect(g).connect(dest)
  noise.start(time)
}

export function playSynthNote(
  ctx: AudioContext,
  dest: AudioNode,
  time: number,
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  gain = 0.25,
): void {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  g.gain.setValueAtTime(0.0001, time)
  g.gain.exponentialRampToValueAtTime(gain, time + 0.012)
  g.gain.exponentialRampToValueAtTime(gain * 0.55, time + Math.min(0.18, duration * 0.4))
  g.gain.exponentialRampToValueAtTime(0.0001, time + duration)
  osc.connect(g).connect(dest)
  osc.start(time)
  osc.stop(time + duration + 0.05)
}

const noiseCache = new WeakMap<AudioContext, AudioBuffer>()

export function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const cached = noiseCache.get(ctx)
  if (cached && cached.duration >= seconds) return cached
  const length = Math.ceil(ctx.sampleRate * Math.max(0.5, seconds))
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
  noiseCache.set(ctx, buffer)
  return buffer
}

/** Built-in demo loop used by the visualizer when no file/mic is selected. */
export function createDemoLoop(ctx: AudioContext, out: AudioNode, bpm = 96): { stop: () => void; analyser: AnalyserNode } {
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 2048
  analyser.smoothingTimeConstant = 0.78
  const master = ctx.createGain()
  master.gain.value = 0.7
  master.connect(analyser)
  analyser.connect(out)

  const beat = 60 / bpm / 2
  const pads = [48, 55, 60, 64, 67]
  let step = 0
  let timer: number | undefined
  let nextTime = ctx.currentTime + 0.1

  const schedule = () => {
    const now = ctx.currentTime
    while (nextTime < now + 0.25) {
      const t = nextTime
      const s = step % 16
      if (s % 4 === 0) playKick(ctx, master, t, 0.8)
      if (s === 4 || s === 12) playClap(ctx, master, t, 0.55)
      if (s % 2 === 0) playHat(ctx, master, t, s === 14, 0.5)
      if (s % 8 === 6) playHat(ctx, master, t, true, 0.25)
      if (s % 8 === 0) {
        const root = pads[(step / 16) % pads.length | 0]
        playSynthNote(ctx, master, t, midiToFreq(root), beat * 3.6, 'sawtooth', 0.12)
        playSynthNote(ctx, master, t + beat * 0.5, midiToFreq(root + 12), beat * 3, 'triangle', 0.06)
      }
      step++
      nextTime += beat
    }
  }

  schedule()
  timer = window.setInterval(schedule, 60)

  return {
    analyser,
    stop: () => {
      if (timer) window.clearInterval(timer)
      try {
        master.disconnect()
        analyser.disconnect()
      } catch {
        /* noop */
      }
    },
  }
}
