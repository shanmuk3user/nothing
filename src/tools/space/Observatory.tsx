import { Globe2, MapPin, Plus, RefreshCw, Satellite, Trash2, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Section, Stat } from '../../components/controls'
import { readStore, useLocalStorage, useInterval as useIntervalHook } from '../../lib/hooks'
import { formatNumber } from '../../lib/utils'

interface IssTelemetry {
  latitude: number
  longitude: number
  altitude: number
  velocity: number
  visibility: string
  timestamp: number
  daynum?: number
  solar_lat?: number
  solar_lon?: number
  units?: string
}

const ISS_CACHE_KEY = 'observatory:iss'
const ISS_ENDPOINT = 'https://api.wheretheiss.at/v1/satellites/25544'

const DEFAULT_CITIES = [
  { id: 'blr', name: 'Bengaluru', tz: 'Asia/Kolkata' },
  { id: 'lon', name: 'London', tz: 'Europe/London' },
  { id: 'nyc', name: 'New York', tz: 'America/New_York' },
  { id: 'sfo', name: 'San Francisco', tz: 'America/Los_Angeles' },
  { id: 'tyo', name: 'Tokyo', tz: 'Asia/Tokyo' },
  { id: 'syd', name: 'Sydney', tz: 'Australia/Sydney' },
]

const ALL_ZONES = [
  'UTC',
  'Asia/Kolkata',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Moscow',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Africa/Lagos',
  'Africa/Cairo',
  'Australia/Sydney',
  'Pacific/Auckland',
  'Pacific/Honolulu',
]

export function Observatory() {
  const [telemetry, setTelemetry] = useState<IssTelemetry | null>(() => readStore<{ data: IssTelemetry } | null>(ISS_CACHE_KEY, null)?.data ?? null)
  const [status, setStatus] = useState<'idle' | 'live' | 'cached' | 'error'>('idle')
  const [lastFetch, setLastFetch] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [cities, setCities] = useLocalStorage('observatory:cities', DEFAULT_CITIES)
  const [now, setNow] = useState(() => Date.now())
  const [newCity, setNewCity] = useState({ name: '', tz: 'Asia/Kolkata' })
  const orbitRef = useRef<HTMLCanvasElement | null>(null)
  const trailRef = useRef<Array<{ lat: number; lon: number }>>([])

  const fetchIss = useCallback(async () => {
    try {
      const res = await fetch(ISS_ENDPOINT, { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as IssTelemetry
      setTelemetry(data)
      setStatus('live')
      setLastFetch(Date.now())
      setError(null)
      localStorage.setItem(`nullbox:${ISS_CACHE_KEY}`, JSON.stringify({ data, savedAt: Date.now() }))
    } catch (err) {
      const cached = readStore<{ data: IssTelemetry; savedAt: number } | null>(ISS_CACHE_KEY, null)
      if (cached?.data) {
        setTelemetry(cached.data)
        setLastFetch(cached.savedAt)
        setStatus('cached')
        setError('Live feed unreachable — showing the last cached position. ISS telemetry simulation continues below.')
      } else {
        setStatus('error')
        setError('Live feed unreachable and no cached data yet — showing a simulated orbit.')
        setTelemetry(simulateIss(Date.now()))
      }
    }
  }, [])

  useEffect(() => {
    void fetchIss()
  }, [fetchIss])

  useIntervalHook(() => {
    if (autoRefresh) void fetchIss()
  }, autoRefresh ? 5000 : null)

  useIntervalHook(() => setNow(Date.now()), 1000)

  // simulated drift between fetches (feels live even offline)
  useIntervalHook(() => {
    setTelemetry((prev) => {
      if (!prev) return prev
      return simulateIss(Date.now(), prev)
    })
  }, 1000)

  // record trail for the orbit track
  useEffect(() => {
    if (!telemetry) return
    const trail = trailRef.current
    const last = trail[trail.length - 1]
    if (!last || Math.abs(last.lat - telemetry.latitude) > 0.05 || Math.abs(last.lon - telemetry.longitude) > 0.05) {
      trail.push({ lat: telemetry.latitude, lon: telemetry.longitude })
      if (trail.length > 180) trail.shift()
    }
  }, [telemetry])

  /* ----------------------------- orbit canvas ---------------------------- */
  useEffect(() => {
    const canvas = orbitRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let rotation = 0

    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cw = canvas.clientWidth || 1
      const ch = canvas.clientHeight || 1
      const dpr = canvas.width / cw
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cw, ch)

      const R = Math.min(cw, ch) * 0.36
      const cx = cw / 2
      const cy = ch / 2
      rotation += 0.0022

      // starfield
      ctx.fillStyle = '#03060d'
      ctx.fillRect(0, 0, cw, ch)
      for (let i = 0; i < 90; i++) {
        const x = ((i * 97) % cw)
        const y = ((i * 53) % ch)
        const a = 0.25 + ((i * 7) % 10) / 26
        ctx.fillStyle = `rgba(200,220,255,${a * (0.6 + 0.4 * Math.sin(rotation * 3 + i))})`
        ctx.fillRect(x, y, 1.2, 1.2)
      }

      // globe
      const grad = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R)
      grad.addColorStop(0, '#1b6fb5')
      grad.addColorStop(0.6, '#0d3f68')
      grad.addColorStop(1, '#04121f')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(cx, cy, R, 0, Math.PI * 2)
      ctx.fill()

      // latitude/longitude wireframe with rotation
      ctx.strokeStyle = 'rgba(96,200,255,0.22)'
      ctx.lineWidth = 1
      for (let lat = -60; lat <= 60; lat += 30) {
        const y = cy + Math.sin((lat * Math.PI) / 180) * R
        const rx = Math.cos((lat * Math.PI) / 180) * R
        ctx.beginPath()
        ctx.ellipse(cx, y, rx, rx * 0.16, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      for (let lon = 0; lon < 180; lon += 30) {
        const angle = (lon * Math.PI) / 180 + rotation
        const rx = Math.abs(Math.cos(angle)) * R
        ctx.beginPath()
        ctx.ellipse(cx, cy, rx, R, 0, 0, Math.PI * 2)
        ctx.stroke()
      }

      // terminator (night side)
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, R, 0, Math.PI * 2)
      ctx.clip()
      const night = ctx.createLinearGradient(cx + R * 0.2, cy, cx + R, cy)
      night.addColorStop(0, 'rgba(0,0,0,0)')
      night.addColorStop(1, 'rgba(0,0,10,0.72)')
      ctx.fillStyle = night
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2)
      ctx.restore()

      // atmosphere glow
      ctx.beginPath()
      ctx.arc(cx, cy, R + 2, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(96,200,255,0.35)'
      ctx.lineWidth = 2
      ctx.stroke()

      // orbit path
      ctx.beginPath()
      ctx.ellipse(cx, cy, R * 1.42, R * 0.52, -0.42, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(57,211,83,0.28)'
      ctx.setLineDash([4, 4])
      ctx.stroke()
      ctx.setLineDash([])

      // trail projected
      const project = (lat: number, lon: number, rot: number) => {
        const phi = (lat * Math.PI) / 180
        const theta = (lon * Math.PI) / 180 + rot
        const x3 = Math.cos(phi) * Math.sin(theta)
        const y3 = Math.sin(phi)
        const z3 = Math.cos(phi) * Math.cos(theta)
        return { x: cx + x3 * R, y: cy - y3 * R, z: z3 }
      }

      const trail = trailRef.current
      if (trail.length > 1) {
        ctx.beginPath()
        trail.forEach((p, i) => {
          const { x, y, z } = project(p.lat, p.lon, rotation)
          if (z < 0) return
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.strokeStyle = 'rgba(57,211,83,0.8)'
        ctx.lineWidth = 1.6
        ctx.stroke()
      }

      // city markers
      const CITY_COORDS: Record<string, [number, number]> = {
        Bengaluru: [12.97, 77.59],
        London: [51.5, -0.12],
        'New York': [40.71, -74],
        'San Francisco': [37.77, -122.42],
        Tokyo: [35.68, 139.69],
        Sydney: [-33.87, 151.2],
      }
      cities.forEach((c) => {
        const coord = CITY_COORDS[c.name]
        if (!coord) return
        const { x, y, z } = project(coord[0], coord[1], rotation)
        if (z < 0.05) return
        ctx.fillStyle = 'rgba(255,214,102,0.9)'
        ctx.beginPath()
        ctx.arc(x, y, 2.4, 0, Math.PI * 2)
        ctx.fill()
      })

      // ISS marker
      if (telemetry) {
        const { x, y, z } = project(telemetry.latitude, telemetry.longitude, rotation)
        if (z >= 0) {
          ctx.fillStyle = '#39d353'
          ctx.shadowColor = '#39d353'
          ctx.shadowBlur = 16
          ctx.beginPath()
          ctx.arc(x, y, 4.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.shadowBlur = 0
          ctx.strokeStyle = 'rgba(57,211,83,0.55)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(x, y, 9 + Math.sin(rotation * 6) * 2, 0, Math.PI * 2)
          ctx.stroke()
          // callout
          ctx.fillStyle = '#39d353'
          ctx.font = '9px ui-monospace, monospace'
          ctx.fillText('ISS 25544', x + 12, y - 6)
        }
      }

      // graticule labels
      ctx.fillStyle = 'rgba(150,190,230,0.4)'
      ctx.font = '9px ui-monospace, monospace'
      ctx.fillText('GEOSTATIONARY VIEW · LEO 25544', 12, ch - 12)
    }

    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [telemetry, cities])

  /* ------------------------------ counters ------------------------------- */
  const counters = useMemo(() => {
    const earthAgeYears = (now - Date.UTC(1950, 0, 1)) / (365.2425 * 24 * 3600 * 1000)
    const earthAgeYearsExtended = 4.54e9 + earthAgeYears
    const universeAgeYears = 13.787e9 + earthAgeYears
    const secondsSinceEpoch = Math.floor(now / 1000)
    const daysSinceEpoch = (now / 86_400_000).toFixed(6)
    const revolutions = (now / (92.68 * 60 * 1000)).toFixed(0)
    return {
      earthAgeYears: earthAgeYears.toFixed(6),
      earthAgeExtended: formatNumber(Math.round(earthAgeYearsExtended)),
      universeAgeYears: formatNumber(Math.round(universeAgeYears)),
      secondsSinceEpoch: formatNumber(secondsSinceEpoch),
      daysSinceEpoch,
      issRevolutions: formatNumber(Number(revolutions)),
    }
  }, [now])

  const addCity = () => {
    const name = newCity.name.trim() || newCity.tz.split('/').pop()?.replace(/_/g, ' ') || 'Custom'
    if (cities.some((c) => c.tz === newCity.tz && c.name === name)) return
    setCities((prev) => [...prev, { id: `${Date.now()}`, name, tz: newCity.tz }])
    setNewCity({ name: '', tz: newCity.tz })
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="grid gap-3 xl:grid-cols-[1.3fr_1fr]">
        <Section
          title="Orbital track · ISS (ZARYA)"
          right={
            <span className="flex items-center gap-1.5 text-[10px]">
              {status === 'live' ? (
                <>
                  <span className="live-dot" /> live · {lastFetch ? new Date(lastFetch).toLocaleTimeString() : ''}
                </>
              ) : status === 'cached' ? (
                <>
                  <WifiOff size={10} className="text-[var(--warn)]" /> cached
                </>
              ) : (
                <>
                  <span className="live-dot" style={{ background: 'var(--warn)' }} /> simulated
                </>
              )}
            </span>
          }
        >
          <div className="relative overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
            <canvas ref={orbitRef} className="block h-[320px] w-full" />
            <div className="absolute right-2 top-2 flex gap-1">
              <button className="btn btn-xs" onClick={() => void fetchIss()}>
                <RefreshCw size={10} /> refresh
              </button>
              <button
                className={`btn btn-xs ${autoRefresh ? 'btn-primary' : ''}`}
                onClick={() => setAutoRefresh((v) => !v)}
                title="Poll api.wheretheiss.at every 5s"
              >
                auto
              </button>
            </div>
          </div>
          {error && <p className="mt-1.5 text-[10.5px] text-[var(--warn)]">{error}</p>}
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            <Stat label="latitude" value={telemetry ? `${telemetry.latitude.toFixed(4)}°` : '—'} />
            <Stat label="longitude" value={telemetry ? `${telemetry.longitude.toFixed(4)}°` : '—'} />
            <Stat label="altitude" value={telemetry ? `${telemetry.altitude.toFixed(1)} km` : '—'} accent />
            <Stat label="velocity" value={telemetry ? `${formatNumber(Math.round(telemetry.velocity))} km/h` : '—'} accent />
            <Stat label="visibility" value={telemetry?.visibility ?? '—'} />
            <Stat label="source" value={status === 'live' ? 'wheretheiss.at' : status === 'cached' ? 'localStorage' : 'local sim'} />
          </div>
          <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[var(--dim)]">
            <Satellite size={10} /> Telemetry from the public <code>api.wheretheiss.at</code> endpoint, cached in
            localStorage so the tool keeps working offline. Between polls the position is interpolated locally.
          </p>
        </Section>

        <div className="flex flex-col gap-3">
          <Section title="Earth & epoch counters">
            <div className="flex flex-col gap-1">
              <CounterRow label="Unix epoch (s)" value={counters.secondsSinceEpoch} />
              <CounterRow label="Days since epoch" value={counters.daysSinceEpoch} />
              <CounterRow label="Years since 1950" value={counters.earthAgeYears} />
              <CounterRow label="Age of Earth (yr)" value={counters.earthAgeExtended} />
              <CounterRow label="Age of universe (yr)" value={counters.universeAgeYears} />
              <CounterRow label="ISS orbits since epoch" value={counters.issRevolutions} />
            </div>
          </Section>

          <Section title="Mission facts">
            <ul className="flex flex-col gap-1 text-[10.5px] leading-relaxed text-[var(--muted)]">
              <li>· ISS orbits Earth ~15.5 times a day at 7.66 km/s.</li>
              <li>· One orbit takes roughly 92.68 minutes.</li>
              <li>· It travels the distance to the Moon and back in about a day.</li>
              <li>· Solar panels span 73 m — longer than a Boeing 747 wingspan.</li>
            </ul>
          </Section>
        </div>
      </div>

      <Section
        title="World clock wall"
        right={
          <div className="flex items-center gap-1">
            <input
              value={newCity.name}
              onChange={(e) => setNewCity((p) => ({ ...p, name: e.target.value }))}
              placeholder="city label"
              className="w-24 py-0 text-[10.5px]"
            />
            <select value={newCity.tz} onChange={(e) => setNewCity((p) => ({ ...p, tz: e.target.value }))} className="py-0 text-[10.5px]">
              {ALL_ZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
            <button className="btn btn-xs" onClick={addCity}>
              <Plus size={10} /> add
            </button>
          </div>
        }
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {cities.map((city) => {
            const local = new Date(now)
            let time = ''
            let date = ''
            let dayOffset = 0
            try {
              time = local.toLocaleTimeString('en-GB', { timeZone: city.tz, hour12: false })
              date = local.toLocaleDateString(undefined, { timeZone: city.tz, weekday: 'short', day: '2-digit', month: 'short' })
              const here = new Date(local.toLocaleString('en-US', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })).getDate()
              const there = new Date(local.toLocaleString('en-US', { timeZone: city.tz })).getDate()
              dayOffset = there - here
            } catch {
              time = 'invalid tz'
            }
            const hour = Number(time.slice(0, 2))
            const isNight = hour < 6 || hour >= 20
            return (
              <div
                key={city.id}
                className="group relative overflow-hidden rounded border p-2"
                style={{ borderColor: 'var(--border-soft)', background: isNight ? 'color-mix(in srgb, #0b1220 70%, var(--panel))' : 'color-mix(in srgb, #1a2634 70%, var(--panel))' }}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[11px] text-[var(--fg)]">
                    {isNight ? '☾' : '☀'} {city.name}
                  </span>
                  <button
                    className="opacity-0 transition-opacity group-hover:opacity-70 hover:opacity-100"
                    onClick={() => setCities((prev) => prev.filter((c) => c.id !== city.id))}
                    title="Remove city"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
                <div className="mt-1 text-[24px] leading-none tabular-nums text-[var(--fg-strong)]">{time}</div>
                <div className="mt-0.5 flex items-center justify-between text-[10px] text-[var(--dim)]">
                  <span>{date}</span>
                  <span>
                    {dayOffset > 0 ? `+${dayOffset}d` : dayOffset < 0 ? `${dayOffset}d` : 'same day'}
                  </span>
                </div>
                <div className="mt-1 text-[9.5px] text-[var(--dim)]">
                  <MapPin size={8} className="mr-0.5 inline" />
                  {city.tz}
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-2 flex items-center gap-1 text-[10px] text-[var(--dim)]">
          <Globe2 size={10} /> Times come from the browser&apos;s IANA timezone database via <code>Intl.DateTimeFormat</code>.
        </p>
      </Section>
    </div>
  )
}

function CounterRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b py-0.5 text-[11px] last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
      <span className="text-[var(--muted)]">{label}</span>
      <span className="tabular-nums text-[var(--fg-strong)]">{value}</span>
    </div>
  )
}

/** Simple Keplerian-ish drift so the marker keeps moving between polls. */
function simulateIss(t: number, prev?: IssTelemetry): IssTelemetry {
  const period = 92.68 * 60 * 1000
  const base = (t % period) / period
  const latitude = Math.sin(base * Math.PI * 2) * 51.6
  const longitude = ((base * 360 + 180) % 360) - 180
  if (prev) {
    return {
      ...prev,
      latitude: prev.latitude + (latitude - prev.latitude) * 0.08 + (Math.random() - 0.5) * 0.02,
      longitude: prev.longitude + (longitude - prev.longitude) * 0.08 + (Math.random() - 0.5) * 0.02,
      altitude: prev.altitude || 418 + Math.sin(t / 60000) * 4,
      velocity: prev.velocity || 27580,
      timestamp: Math.floor(t / 1000),
    }
  }
  return {
    latitude,
    longitude,
    altitude: 418,
    velocity: 27580,
    visibility: 'daylight',
    timestamp: Math.floor(t / 1000),
  }
}
