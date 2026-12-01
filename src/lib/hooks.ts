import { useCallback, useEffect, useRef, useState } from 'react'

const PREFIX = 'nullbox:'

export function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (raw == null) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

const STORE_EVENT = 'nullbox:store'

export function writeStore<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    window.dispatchEvent(new CustomEvent(STORE_EVENT, { detail: { key } }))
  } catch {
    /* quota / private mode — silently ignore */
  }
}

/** Subscribe to changes of one store key from anywhere in the tree. */
export function subscribeStore(key: string, fn: () => void): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<{ key: string }>).detail
    if (!detail || detail.key === key) fn()
  }
  window.addEventListener(STORE_EVENT, handler)
  return () => window.removeEventListener(STORE_EVENT, handler)
}

/** useState persisted to localStorage. Supports functional updates. */
export function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => readStore<T>(key, initial))
  const keyRef = useRef(key)

  useEffect(() => {
    keyRef.current = key
    setValue(readStore<T>(key, initial))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => subscribeStore(key, () => setValue(readStore<T>(key, initial))), [key])


  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      writeStore(keyRef.current, resolved)
      return resolved
    })
  }, [])

  return [value, set] as const
}

/**
 * Returns a counter that increments whenever any persisted value changes.
 * Used as a dependency by imperative canvas loops so live setting updates apply
 * without re-creating the animation loop.
 */
const tickListeners = new Set<() => void>()
let storeVersion = 0
if (typeof window !== 'undefined') {
  window.addEventListener(STORE_EVENT, () => {
    storeVersion += 1
    tickListeners.forEach((fn) => fn())
  })
}

export function useStoreTick(): number {
  const [version, setVersion] = useState(storeVersion)
  useEffect(() => {
    const fn = () => setVersion(storeVersion)
    tickListeners.add(fn)
    return () => {
      tickListeners.delete(fn)
    }
  }, [])
  return version
}

/** requestAnimationFrame loop helper that auto-cleans up. */
export function useAnimationFrame(callback: (dt: number, time: number) => void, active = true) {
  const cbRef = useRef(callback)
  cbRef.current = callback

  useEffect(() => {
    if (!active) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(64, now - last)
      last = now
      cbRef.current(dt, now)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [active])
}

/** Tracks the pixel size of an element with a ResizeObserver. */
export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box) setSize({ width: Math.round(box.width), height: Math.round(box.height) })
    })
    ro.observe(el)
    setSize({ width: el.clientWidth, height: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  return [ref, size] as const
}

/** Interval that respects a changing delay; always uses the latest callback. */
export function useInterval(callback: () => void, delay: number | null) {
  const cbRef = useRef(callback)
  cbRef.current = callback
  useEffect(() => {
    if (delay == null) return
    const id = setInterval(() => cbRef.current(), delay)
    return () => clearInterval(id)
  }, [delay])
}

/** Canvas that is kept at devicePixelRatio resolution. */
export function useHiDpiCanvas(active = true) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const dpr = useRef(1)

  const fit = useCallback(() => {
    const canvas = ref.current
    if (!canvas) return { width: 0, height: 0 }
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    dpr.current = ratio
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || window.innerWidth
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || window.innerHeight
    canvas.width = Math.max(1, Math.round(w * ratio))
    canvas.height = Math.max(1, Math.round(h * ratio))
    return { width: canvas.width, height: canvas.height }
  }, [])

  useEffect(() => {
    if (!active) return
    fit()
    const ro = new ResizeObserver(() => fit())
    if (ref.current) ro.observe(ref.current)
    window.addEventListener('resize', fit)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [fit, active])

  return { ref, fit, getDpr: () => dpr.current }
}
