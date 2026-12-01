import { Download, ImageDown, QrCode, RefreshCw, Trash2, Upload } from 'lucide-react'
import QRCode from 'qrcode'
import { useCallback, useEffect, useState } from 'react'
import { CopyButton, Row, Section, Segmented, Slider, Stat } from '../../components/controls'
import { downloadBlob, downloadDataUrl, downloadText, formatBytes, loadImage, readFileAsDataUrl, cx } from '../../lib/utils'

type Format = 'image/webp' | 'image/jpeg' | 'image/png'

const FORMAT_LABEL: Record<Format, string> = {
  'image/webp': 'WebP',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
}

interface ImageState {
  file: File
  src: string
  width: number
  height: number
}

export function ImageLab() {
  const [tab, setTab] = useState<'compress' | 'qr'>('compress')
  return (
    <div className="flex flex-col gap-3 p-3">
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'compress', label: 'Image compressor' },
          { value: 'qr', label: 'QR studio' },
        ]}
      />
      {tab === 'compress' ? <Compressor /> : <QrStudio />}
    </div>
  )
}

/* ------------------------------- compressor ------------------------------ */

function Compressor() {
  const [image, setImage] = useState<ImageState | null>(null)
  const [format, setFormat] = useState<Format>('image/webp')
  const [quality, setQuality] = useState(0.82)
  const [scale, setScale] = useState(100)
  const [result, setResult] = useState<{ url: string; size: number; width: number; height: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('That file is not an image.')
      return
    }
    setError(null)
    const src = await readFileAsDataUrl(file)
    const img = await loadImage(src)
    setImage({ file, src, width: img.naturalWidth, height: img.naturalHeight })
  }, [])

  const compress = useCallback(async () => {
    if (!image) return
    const img = await loadImage(image.src)
    const targetW = Math.max(1, Math.round((image.width * scale) / 100))
    const targetH = Math.max(1, Math.round((image.height * scale) / 100))
    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (format === 'image/jpeg') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, targetW, targetH)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, targetW, targetH)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format, format === 'image/png' ? undefined : quality))
    if (!blob) {
      setError('This browser could not encode the selected format.')
      return
    }
    if (result?.url) URL.revokeObjectURL(result.url)
    setResult({ url: URL.createObjectURL(blob), size: blob.size, width: targetW, height: targetH })
  }, [image, format, quality, scale, result?.url])

  useEffect(() => {
    const id = setTimeout(() => void compress(), 220)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, format, quality, scale])

  useEffect(() => () => { if (result?.url) URL.revokeObjectURL(result.url) }, [result?.url])

  const saving = image && result ? (1 - result.size / image.file.size) * 100 : 0

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_300px]">
      <div className="flex flex-col gap-3">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const f = e.dataTransfer.files?.[0]
            if (f) void load(f)
          }}
          className={cx('relative grid min-h-[260px] place-items-center rounded border-2 border-dashed p-4 transition-colors')}
          style={{
            borderColor: dragging ? 'var(--accent)' : 'var(--border)',
            background: dragging ? 'color-mix(in srgb, var(--accent) 7%, transparent)' : 'var(--panel)',
          }}
        >
          {image ? (
            <div className="grid w-full gap-2 sm:grid-cols-2">
              <figure className="m-0 flex flex-col items-center gap-1">
                <img src={image.src} alt="original" className="max-h-[260px] w-full rounded object-contain" style={{ background: 'var(--bg-deep)' }} />
                <figcaption className="text-[10.5px] text-[var(--muted)]">
                  original · {image.width}×{image.height} · {formatBytes(image.file.size)}
                </figcaption>
              </figure>
              <figure className="m-0 flex flex-col items-center gap-1">
                {result && <img src={result.url} alt="compressed" className="max-h-[260px] w-full rounded object-contain" style={{ background: 'var(--bg-deep)' }} />}
                <figcaption className="text-[10.5px]" style={{ color: saving >= 0 ? 'var(--accent)' : 'var(--warn)' }}>
                  {result ? `${FORMAT_LABEL[format]} · ${result.width}×${result.height} · ${formatBytes(result.size)}` : 'encoding…'}
                </figcaption>
              </figure>
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center gap-2 text-center">
              <Upload size={26} className="text-[var(--muted)]" />
              <span className="text-[12.5px] text-[var(--fg)]">Drag &amp; drop an image, or click to browse</span>
              <span className="text-[10.5px] text-[var(--dim)]">PNG · JPEG · WebP · GIF · AVIF — decoded locally, never uploaded</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} />
            </label>
          )}
        </div>

        {error && <p className="text-[11px] text-[var(--err)]">{error}</p>}

        {image && (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Stat label="original" value={formatBytes(image.file.size)} />
            <Stat label="compressed" value={result ? formatBytes(result.size) : '—'} accent />
            <Stat label="saved" value={result ? `${saving.toFixed(1)}%` : '—'} accent={saving > 0} />
            <Stat label="ratio" value={result ? `1 : ${(image.file.size / Math.max(1, result.size)).toFixed(2)}` : '—'} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Output">
          <Segmented
            value={format}
            onChange={setFormat}
            options={[
              { value: 'image/webp' as Format, label: 'WebP' },
              { value: 'image/jpeg' as Format, label: 'JPEG' },
              { value: 'image/png' as Format, label: 'PNG' },
            ]}
          />
          <Slider
            label="Quality"
            value={Math.round(quality * 100)}
            min={10}
            max={100}
            onChange={(v) => setQuality(v / 100)}
            format={(v) => `${v}%`}
          />
          <Slider label="Scale" value={scale} min={10} max={100} onChange={setScale} format={(v) => `${v}%`} />
          {format === 'image/png' && <p className="text-[10px] text-[var(--dim)]">PNG is lossless — quality has no effect, use scale to shrink.</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              className="btn btn-xs btn-primary"
              disabled={!result}
              onClick={async () => {
                if (!result) return
                const res = await fetch(result.url)
                const blob = await res.blob()
                const ext = format.split('/')[1].replace('jpeg', 'jpg')
                downloadBlob(blob, `${(image?.file.name ?? 'image').replace(/\.[^.]+$/, '')}-compressed.${ext}`)
              }}
            >
              <Download size={10} /> download
            </button>
            <button className="btn btn-xs" onClick={() => void compress()}>
              <RefreshCw size={10} /> re-encode
            </button>
            <button className="btn btn-xs btn-danger" onClick={() => { setImage(null); setResult(null) }}>
              <Trash2 size={10} /> clear
            </button>
          </div>
        </Section>

        <Section title="Presets">
          <div className="grid gap-1">
            {[
              { label: 'Web thumbnail (400px, WebP 70%)', s: 40, q: 0.7, f: 'image/webp' as Format },
              { label: 'Blog hero (1200px, WebP 85%)', s: 100, q: 0.85, f: 'image/webp' as Format },
              { label: 'Email safe (600px, JPEG 75%)', s: 60, q: 0.75, f: 'image/jpeg' as Format },
              { label: 'Avatars (128px, WebP 90%)', s: 20, q: 0.9, f: 'image/webp' as Format },
              { label: 'Lossless archive (PNG)', s: 100, q: 1, f: 'image/png' as Format },
            ].map((p) => (
              <button
                key={p.label}
                className="rounded border px-2 py-1.5 text-left text-[11px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--fg)]"
                style={{ borderColor: 'var(--border)' }}
                onClick={() => {
                  setScale(p.s)
                  setQuality(p.q)
                  setFormat(p.f)
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="How it works">
          <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
            Your file is decoded into an <code>&lt;img&gt;</code> from an object URL, redrawn into a canvas at the target
            scale and re-encoded with <code>canvas.toBlob()</code>. The original file never moves — everything happens in
            this tab&apos;s memory.
          </p>
          <p className="mt-1 flex items-center gap-1 text-[10px] text-[var(--dim)]">
            <ImageDown size={10} /> EXIF metadata is stripped by the canvas re-encode.
          </p>
        </Section>
      </div>
    </div>
  )
}

/* --------------------------------- QR ----------------------------------- */

const QR_PRESETS = [
  { label: 'Wi-Fi', value: 'WIFI:T:WPA;S:MyNetwork;P:password;;' },
  { label: 'URL', value: 'https://example.com' },
  { label: 'Email', value: 'mailto:hello@example.com?subject=Hi' },
  { label: 'SMS', value: 'SMSTO:+15551234567:Hello from a QR code' },
  { label: 'vCard', value: 'BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nTEL:+15551234567\nEMAIL:ada@example.com\nEND:VCARD' },
  { label: 'Geo', value: 'geo:51.5007,-0.1246' },
]

function QrStudio() {
  const [text, setText] = useState('https://github.com')
  const [size, setSize] = useState(320)
  const [margin, setMargin] = useState(2)
  const [dark, setDark] = useState('#0d1117')
  const [light, setLight] = useState('#ffffff')
  const [errorLevel, setErrorLevel] = useState<'L' | 'M' | 'Q' | 'H'>('M')
  const [svgUrl, setSvgUrl] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Preview is a real SVG (crisp at any size, works without canvas).
  useEffect(() => {
    let cancelled = false
    void QRCode.toString(text || ' ', {
      type: 'svg',
      margin,
      errorCorrectionLevel: errorLevel,
      color: { dark, light },
    })
      .then((svg) => {
        if (cancelled) return
        setSvgUrl(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [text, margin, dark, light, errorLevel])

  const downloadPng = async () => {
    try {
      const canvas = document.createElement('canvas')
      await QRCode.toCanvas(canvas, text || ' ', {
        width: size,
        margin,
        errorCorrectionLevel: errorLevel,
        color: { dark, light },
      })
      downloadDataUrl(canvas.toDataURL('image/png'), 'qr-code.png')
    } catch {
      setError('PNG export is not supported by this browser — try SVG.')
    }
  }

  const downloadSvg = async () => {
    try {
      const svg = await QRCode.toString(text || ' ', { type: 'svg', margin, errorCorrectionLevel: errorLevel, color: { dark, light } })
      downloadText(svg, 'qr-code.svg', 'image/svg+xml;charset=utf-8')
    } catch {
      setError('SVG export failed for this payload.')
    }
  }

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-3">
        <Section title="Payload" right={<span className="text-[10px] text-[var(--dim)]">{text.length} chars</span>}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} className="code-surface h-32 rounded p-2" spellCheck={false} placeholder="URL, text, vCard, Wi-Fi string…" />
          <div className="mt-2 flex flex-wrap gap-1">
            {QR_PRESETS.map((p) => (
              <button key={p.label} className="btn btn-xs" onClick={() => setText(p.value)}>
                {p.label}
              </button>
            ))}
          </div>
        </Section>

        <div className="grid place-items-center rounded border p-4" style={{ borderColor: 'var(--border)', background: 'var(--bg-deep)' }}>
          {error ? (
            <p className="text-[11.5px] text-[var(--err)]">{error}</p>
          ) : svgUrl ? (
            <img
              src={svgUrl}
              alt="QR code"
              width={Math.min(size, 320)}
              height={Math.min(size, 320)}
              style={{ imageRendering: 'auto', background: light }}
            />
          ) : (
            <p className="text-[11.5px] text-[var(--dim)]">rendering QR…</p>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button className="btn btn-xs btn-primary" disabled={!svgUrl} onClick={() => void downloadPng()}>
            <Download size={10} /> PNG
          </button>
          <button className="btn btn-xs" disabled={!svgUrl} onClick={() => void downloadSvg()}>
            <QrCode size={10} /> SVG
          </button>
          <CopyButton text={text} label="copy payload" />
          <button className="btn btn-xs" onClick={() => { setDark('#ffffff'); setLight('#000000') }}>
            invert
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Style">
          <Slider label="Size" value={size} min={128} max={1024} step={16} onChange={setSize} format={(v) => `${v}px`} />
          <Slider label="Quiet zone" value={margin} min={0} max={8} onChange={setMargin} format={(v) => `${v} modules`} />
          <Row label="Foreground">
            <input type="color" value={dark} onChange={(e) => setDark(e.target.value)} />
          </Row>
          <Row label="Background">
            <input type="color" value={light} onChange={(e) => setLight(e.target.value)} />
          </Row>
          <Row label="Error correction">
            <select value={errorLevel} onChange={(e) => setErrorLevel(e.target.value as 'L' | 'M' | 'Q' | 'H')} className="text-[11px]">
              <option value="L">L · 7%</option>
              <option value="M">M · 15%</option>
              <option value="Q">Q · 25%</option>
              <option value="H">H · 30%</option>
            </select>
          </Row>
        </Section>

        <Section title="Notes">
          <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
            QR matrices are computed entirely in-page with the <code>qrcode</code> library — no QR API, no tracking
            pixel. Higher error correction survives more damage or a logo overlay.
          </p>
          <p className="mt-1 text-[10px] text-[var(--warn)]">
            Always test-scan a QR code before printing it. Keep contrast high: dark on light scans most reliably.
          </p>
        </Section>
      </div>
    </div>
  )
}
