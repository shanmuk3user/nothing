import { AlertTriangle, Apple, Monitor, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Row, Section, Segmented, Slider } from '../../components/controls'
import { useLocalStorage } from '../../lib/hooks'
import { useInWallpaper } from '../../lib/wall-context'
import { toggleFullscreen } from '../../lib/fullscreen'

type Mode = 'bsod' | 'win-update' | 'mac-update'

const STOP_CODES = [
  'CRITICAL_PROCESS_DIED',
  'IRQL_NOT_LESS_OR_EQUAL',
  'PAGE_FAULT_IN_NONPAGED_AREA',
  'SYSTEM_SERVICE_EXCEPTION',
  'KERNEL_SECURITY_CHECK_FAILURE',
  'MEMORY_MANAGEMENT',
  'BAD_SYSTEM_CONFIG_INFO',
  'UNEXPECTED_KERNEL_MODE_TRAP',
]

const WHAT_FAILED = ['ntoskrnl.exe', 'win32kfull.sys', 'ndis.sys', 'dxgmms2.sys', 'storport.sys', 'afd.sys']

export function FakeOS({ preview = false }: { preview?: boolean }) {
  const inWall = useInWallpaper()
  const [mode, setMode] = useLocalStorage<Mode>('fakeos:mode', 'bsod')
  const [stopCode, setStopCode] = useLocalStorage('fakeos:stop', STOP_CODES[0])
  const [percent, setPercent] = useLocalStorage('fakeos:percent', 0)
  const [whatFailed, setWhatFailed] = useLocalStorage('fakeos:file', WHAT_FAILED[0])
  const [qr, setQr] = useLocalStorage('fakeos:qr', true)
  const [progress, setProgress] = useState(percent)
  const [updatePct, setUpdatePct] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const [stuck, setStuck] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => setProgress(percent), [percent])

  // BSOD percentage creep — feels alarmingly real
  useEffect(() => {
    if (mode !== 'bsod' || progress >= 100) return
    const id = setInterval(() => {
      setProgress((p) => {
        if (p >= 100) return 100
        const inc = p < 30 ? 4 + Math.random() * 9 : p < 80 ? 1 + Math.random() * 4 : 0.4 + Math.random()
        return Math.min(100, Math.round(p + inc))
      })
    }, 900)
    return () => clearInterval(id)
  }, [mode, progress >= 100])

  // Update screen progress
  useEffect(() => {
    if (mode === 'bsod') return
    const id = setInterval(() => {
      setElapsed((e) => e + 1)
      setUpdatePct((p) => (stuck ? p : Math.min(99, p + Math.random() * 0.9)))
    }, 1000)
    return () => clearInterval(id)
  }, [mode, stuck])

  useEffect(() => {
    const sub = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sub)
    return () => document.removeEventListener('fullscreenchange', sub)
  }, [])

  const pctText = useMemo(() => `${progress}% complete`, [progress])
  const eta = useMemo(() => {
    const mins = Math.max(0, Math.round((100 - updatePct) * 1.8))
    return mins < 1 ? 'less than a minute' : mins === 1 ? 'about 1 minute' : `about ${mins} minutes`
  }, [updatePct])

  const reroll = () => {
    setStopCode(STOP_CODES[Math.floor(Math.random() * STOP_CODES.length)])
    setWhatFailed(WHAT_FAILED[Math.floor(Math.random() * WHAT_FAILED.length)])
    setProgress(0)
    setUpdatePct(3)
    setElapsed(0)
  }

  const screen = (
    <>
      {mode === 'bsod' && (
        <div className="flex h-full w-full flex-col justify-center bg-[#0078d7] px-[8vw] py-[8vh] text-white" style={{ fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
          <div className="mb-[6vh] text-[9vh] leading-none">:(</div>
          <p className="mb-3 max-w-3xl text-[2.4vh] leading-snug">
            Your PC ran into a problem and needs to restart. We&apos;re just collecting some error info, and then
            we&apos;ll restart for you.
          </p>
          <p className="mb-[6vh] text-[2.8vh] font-light">{pctText}</p>
          <div className="flex flex-wrap items-start gap-6 text-[1.5vh]">
            {qr && (
              <div className="grid h-[11vh] w-[11vh] shrink-0 place-items-center border-0 bg-white p-1">
                <QrGlyph />
              </div>
            )}
            <div className="space-y-1">
              <p>For more information about this issue and possible fixes, visit https://www.windows.com/stopcode</p>
              <p className="pt-3">If you call a support person, give them this info:</p>
              <p>Stop code: {stopCode || 'CRITICAL_PROCESS_DIED'}</p>
              <p className="text-white/80">What failed: {whatFailed}</p>
            </div>
          </div>
        </div>
      )}

      {mode === 'win-update' && (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#0b0f14] text-white" style={{ fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
          <WindowsLogo />
          <div className="mt-[6vh] w-[min(60vw,640px)]">
            <p className="mb-3 text-[2.6vh] font-light">Working on updates {updatePct.toFixed(0)}% complete</p>
            <div className="h-[6px] w-full overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-white transition-[width] duration-700" style={{ width: `${updatePct}%` }} />
            </div>
            <p className="mt-6 text-[1.9vh] text-white/70">Don&apos;t turn off your PC. This will take a while.</p>
            <p className="mt-1 text-[1.6vh] text-white/40">
              {stuck ? 'Seems stuck? It is. That is the joke.' : `Your PC will restart several times · ${eta} remaining`}
            </p>
            <p className="mt-8 text-[1.4vh] text-white/25 tabular-nums">
              elapsed {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
            </p>
          </div>
        </div>
      )}

      {mode === 'mac-update' && (
        <div className="flex h-full w-full flex-col items-center justify-center bg-black text-white" style={{ fontFamily: "'SF Pro Text', -apple-system, system-ui, sans-serif" }}>
          <Apple size={Math.min(90, 60)} fill="white" className="mb-[6vh] opacity-95" />
          <div className="w-[min(46vw,420px)] text-center">
            <p className="mb-4 text-[2.2vh] font-medium">macOS Sonoma</p>
            <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/20">
              <div className="h-full rounded-full bg-white transition-[width] duration-700" style={{ width: `${updatePct}%` }} />
            </div>
            <p className="mt-5 text-[1.6vh] text-white/60 tabular-nums">
              About {Math.max(1, Math.round((100 - updatePct) / 2))} minutes remaining
            </p>
            <p className="mt-1 text-[1.4vh] text-white/35">Installing update {updatePct.toFixed(0)}%</p>
          </div>
        </div>
      )}
    </>
  )

  if (inWall || preview) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        {screen}
        <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[9px] uppercase tracking-[0.25em] text-white/20">
          prank screen · nothing was harmed · ESC returns to reality
        </div>
      </div>
    )
  }

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_285px]">
      <div className="relative min-h-[440px] overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
        <div className="absolute inset-0">{screen}</div>
        <div className="absolute right-2 top-2 flex gap-1.5">
          <button className="btn btn-xs" onClick={() => toggleFullscreen().then(setFullscreen)}>
            <Monitor size={11} /> {fullscreen ? 'exit' : 'fullscreen'}
          </button>
          <button className="btn btn-xs" onClick={reroll}>
            <RotateCcw size={11} /> reroll
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Prank screen">
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m)
              setElapsed(0)
            }}
            options={[
              { value: 'bsod', label: 'Win 11 BSOD' },
              { value: 'win-update', label: 'Win Update' },
              { value: 'mac-update', label: 'macOS Update' },
            ]}
          />
          <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed text-[var(--dim)]">
            <AlertTriangle size={11} className="mt-0.5 shrink-0 text-[var(--warn)]" />
            Harmless visual prank rendered in your own browser tab. Nothing is installed, written or uploaded.
          </p>
        </Section>

        {mode === 'bsod' && (
          <Section title="Crash details">
            <div className="field mb-2">
              <label>Stop code</label>
              <input list="stopcodes" value={stopCode} onChange={(e) => setStopCode(e.target.value)} className="w-full text-[12px]" />
              <datalist id="stopcodes">
                {STOP_CODES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="field mb-2">
              <label>What failed</label>
              <input list="failedfiles" value={whatFailed} onChange={(e) => setWhatFailed(e.target.value)} className="w-full text-[12px]" />
              <datalist id="failedfiles">
                {WHAT_FAILED.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <Slider label="Starting percentage" value={percent} min={0} max={99} onChange={setPercent} format={(v) => `${v}%`} />
            <p className="mt-1 text-[10px] text-[var(--dim)]">The counter creeps up on its own, just like the real thing.</p>
            <Row label="Fake QR code">
              <input type="checkbox" checked={qr} onChange={(e) => setQr(e.target.checked)} />
            </Row>
          </Section>
        )}

        {mode !== 'bsod' && (
          <Section title="Update progress">
            <Slider
              label="Progress"
              value={Math.round(updatePct)}
              min={0}
              max={99}
              onChange={(v) => {
                setStuck(Boolean(v))
                setUpdatePct(v)
              }}
              format={(v) => `${v}%`}
            />
            <Row label="Freeze at this %">
              <input type="checkbox" checked={stuck} onChange={(e) => setStuck(e.target.checked)} />
            </Row>
            <button className="btn btn-xs mt-2" onClick={reroll}>
              <RotateCcw size={10} /> restart the update
            </button>
          </Section>
        )}

        <Section title="Deploy">
          <p className="mb-2 text-[10.5px] leading-relaxed text-[var(--muted)]">
            Boot it as a fullscreen wallpaper on a colleague&apos;s unlocked machine (with their blessing) via:
          </p>
          <code className="block break-all rounded border p-1.5 text-[10px] text-[var(--accent)]" style={{ borderColor: 'var(--border)', background: 'var(--bg-deep)' }}>
            {window.location.origin}
            {window.location.pathname}#/wall/bsod
          </code>
        </Section>
      </div>
    </div>
  )
}

function QrGlyph() {
  // deterministic pseudo-QR — decorative only
  const cells = useMemo(() => {
    const n = 21
    const out: boolean[] = []
    for (let i = 0; i < n * n; i++) {
      const x = i % n
      const y = Math.floor(i / n)
      const finder =
        (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8)
      if (finder) {
        const lx = x > n - 8 ? x - (n - 7) : x
        const ly = y > n - 8 ? y - (n - 7) : y
        out.push(lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx > 1 && lx < 5 && ly > 1 && ly < 5))
      } else {
        out.push((x * 7 + y * 13 + ((x * y) % 5)) % 3 === 0)
      }
    }
    return out
  }, [])
  const n = 21
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className="h-full w-full" shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      {cells.map((on, i) =>
        on ? <rect key={i} x={i % n} y={Math.floor(i / n)} width={1} height={1} fill="#0078d7" /> : null,
      )}
    </svg>
  )
}

function WindowsLogo() {
  return (
    <div className="grid grid-cols-2 gap-[3px] opacity-90">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="block h-[9vh] w-[9vh]" style={{ background: '#ffffff', maxHeight: 64, maxWidth: 64 }} />
      ))}
    </div>
  )
}
