import { Download, Image as ImageIcon, Type, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CopyButton, Row, Section, Segmented, Slider } from '../../components/controls'
import { loadImage, readFileAsDataUrl, downloadText, downloadDataUrl, cx } from '../../lib/utils'

/* ------------------------------ tiny figlet ----------------------------- */

const FONT5: Record<string, string[]> = {
  A: [' ███ ', '█   █', '█████', '█   █', '█   █'],
  B: ['████ ', '█   █', '████ ', '█   █', '████ '],
  C: [' ████', '█    ', '█    ', '█    ', ' ████'],
  D: ['████ ', '█   █', '█   █', '█   █', '████ '],
  E: ['█████', '█    ', '████ ', '█    ', '█████'],
  F: ['█████', '█    ', '████ ', '█    ', '█    '],
  G: [' ████', '█    ', '█  ██', '█   █', ' ████'],
  H: ['█   █', '█   █', '█████', '█   █', '█   █'],
  I: ['███', ' █ ', ' █ ', ' █ ', '███'],
  J: ['█████', '   █ ', '   █ ', '█  █ ', ' ██  '],
  K: ['█   █', '█  █ ', '███  ', '█  █ ', '█   █'],
  L: ['█    ', '█    ', '█    ', '█    ', '█████'],
  M: ['█   █', '██ ██', '█ █ █', '█   █', '█   █'],
  N: ['█   █', '██  █', '█ █ █', '█  ██', '█   █'],
  O: [' ███ ', '█   █', '█   █', '█   █', ' ███ '],
  P: ['████ ', '█   █', '████ ', '█    ', '█    '],
  Q: [' ███ ', '█   █', '█ █ █', ' ███ ', '   ██'],
  R: ['████ ', '█   █', '████ ', '█  █ ', '█   █'],
  S: [' ████', '█    ', ' ███ ', '    █', '████ '],
  T: ['█████', '  █  ', '  █  ', '  █  ', '  █  '],
  U: ['█   █', '█   █', '█   █', '█   █', ' ███ '],
  V: ['█   █', '█   █', '█   █', ' █ █ ', '  █  '],
  W: ['█   █', '█   █', '█ █ █', '██ ██', '█   █'],
  X: ['█   █', ' █ █ ', '  █  ', ' █ █ ', '█   █'],
  Y: ['█   █', ' █ █ ', '  █  ', '  █  ', '  █  '],
  Z: ['█████', '   █ ', '  █  ', ' █   ', '█████'],
  '0': [' ███ ', '█  ██', '█ █ █', '██  █', ' ███ '],
  '1': [' █ ', '██ ', ' █ ', ' █ ', '███'],
  '2': ['████ ', '    █', ' ███ ', '█    ', '█████'],
  '3': ['█████', '    █', ' ███ ', '    █', '█████'],
  '4': ['█  █ ', '█  █ ', '█████', '   █ ', '   █ '],
  '5': ['█████', '█    ', '████ ', '    █', '████ '],
  '6': [' ███ ', '█    ', '████ ', '█   █', ' ███ '],
  '7': ['█████', '   █ ', '  █  ', ' █   ', '█    '],
  '8': [' ███ ', '█   █', ' ███ ', '█   █', ' ███ '],
  '9': [' ███ ', '█   █', ' ████', '    █', ' ███ '],
  ' ': ['   ', '   ', '   ', '   ', '   '],
  '!': ['█', '█', '█', ' ', '█'],
  '?': [' ███ ', '█   █', '  ██ ', '     ', '  █  '],
  '.': [' ', ' ', ' ', ' ', '█'],
  ',': [' ', ' ', ' ', '█', '█'],
  '-': ['    ', '    ', '████', '    ', '    '],
  '_': ['     ', '     ', '     ', '     ', '█████'],
  '#': [' █ █ ', '█████', ' █ █ ', '█████', ' █ █ '],
  '@': [' ███ ', '█ █ █', '█ ██ ', '█    ', ' ███ '],
  ':': [' ', '█', ' ', '█', ' '],
  '/': ['   █', '  █ ', ' █  ', '█   ', '█   '],
}

const FONT_3: Record<string, string[]> = {
  A: ['█▀█', '█▀█', '▀ ▀'],
  B: ['█▀▄', '█▀▄', '▀▀ '],
  C: ['█▀▀', '█  ', '▀▀▀'],
  D: ['█▀▄', '█ █', '▀▀ '],
  E: ['█▀▀', '█▀▀', '▀▀▀'],
  F: ['█▀▀', '█▀▀', '▀  '],
  G: ['█▀▀', '█ █', '▀▀▀'],
  H: ['█ █', '█▀█', '▀ ▀'],
  I: ['█', '█', '▀'],
  J: ['  █', '  █', '▀▀ '],
  K: ['█ █', '█▀▄', '▀ ▀'],
  L: ['█  ', '█  ', '▀▀▀'],
  M: ['█▄█', '█ █', '▀ ▀'],
  N: ['█▄ █', '█ ▀█', '▀  ▀'],
  O: ['█▀█', '█ █', '▀▀▀'],
  P: ['█▀█', '█▀▀', '▀  '],
  Q: ['█▀█', '█ █', '▀▀█'],
  R: ['█▀█', '█▀▄', '▀ ▀'],
  S: ['█▀▀', '▀▀█', '▀▀▀'],
  T: ['▀█▀', ' █ ', ' ▀ '],
  U: ['█ █', '█ █', '▀▀▀'],
  V: ['█ █', '█ █', ' ▀ '],
  W: ['█ █', '█▄█', '▀ ▀'],
  X: ['█ █', ' ▄ ', '▀ ▀'],
  Y: ['█ █', ' █ ', ' ▀ '],
  Z: ['▀▀█', ' ▄▀', '▀▀▀'],
  ' ': ['  ', '  ', '  '],
}

const SMALL = {
  3: FONT_3,
  5: FONT5,
}

type FontKey = '3' | '5'
type Mode = 'text' | 'image'
type Charset = 'classic' | 'blocks' | 'braille' | 'minimal'

const CHARSETS: Record<Charset, string> = {
  classic: '@%#*+=-:. ',
  blocks: '█▓▒░ ',
  minimal: '#+:. ',
  braille: '⣿⠿⠷⠆⠂ ',
}

export function AsciiStudio() {
  const [mode, setMode] = useState<Mode>('text')
  const [text, setText] = useState('NULLBOX')
  const [font, setFont] = useState<FontKey>('5')
  const [fillChar, setFillChar] = useState('█')
  const [invert, setInvert] = useState(false)

  const [imageSrc, setImageSrc] = useState<string | null>(null)
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 })
  const [width, setWidth] = useState(96)
  const [charset, setCharset] = useState<Charset>('classic')
  const [color, setColor] = useState(false)
  const [braille, setBraille] = useState(false)
  const [ascii, setAscii] = useState('')
  const [colorRows, setColorRows] = useState<string[][] | null>(null)
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  /* -------------------------------- banner -------------------------------- */
  const banner = useCallback(() => {
    const glyphs = SMALL[font]
    const lines = ['', '', '', '', ''].slice(0, font === '3' ? 3 : 5)
    const upper = text.toUpperCase()
    for (const ch of upper) {
      const glyph = glyphs[ch] ?? glyphs['?'] ?? ['?', '?', '?']
      for (let row = 0; row < lines.length; row++) {
        let line = glyph[row] ?? ''
        if (fillChar !== '█') line = line.replace(/[█▀▄]/g, fillChar).replace(/▀/g, fillChar).replace(/▄/g, fillChar)
        lines[row] += line + ' '
      }
    }
    if (invert) {
      return lines
        .map((l) =>
          l
            .split('')
            .map((c) => (c === ' ' ? fillChar : ' '))
            .join(''),
        )
        .join('\n')
    }
    return lines.join('\n')
  }, [text, font, fillChar, invert])

  /* -------------------------------- image -> ascii ------------------------ */
  const convertImage = useCallback(async () => {
    if (!imageSrc) return
    setBusy(true)
    try {
      const img = await loadImage(imageSrc)
      const canvas = canvasRef.current ?? document.createElement('canvas')
      canvasRef.current = canvas
      const ratio = img.height / img.width
      const charAspect = braille ? 2 : 2.1
      const cols = Math.max(8, Math.min(400, width))
      const rows = Math.max(1, Math.round((cols * ratio) / charAspect))
      canvas.width = braille ? cols * 2 : cols
      canvas.height = braille ? rows * 4 : rows
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const lum = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }

      if (braille) {
        // 2×4 dots per character
        const out: string[] = []
        for (let ry = 0; ry < rows; ry++) {
          let line = ''
          for (let rx = 0; rx < cols; rx++) {
            let dotIndex = 0
            let bits = 0
            for (let dy = 0; dy < 4; dy++) {
              for (let dx = 0; dx < 2; dx++) {
                const px = rx * 2 + dx
                const py = ry * 4 + dy
                const l = lum(px, py)
                const on = invert ? l > 100 : l < 150
                if (on) {
                  bits |= 1 << dotIndex
                }
                dotIndex++
              }
            }
            // braille offsets: (0,0)=1 (0,1)=2 (0,2)=4 (1,0)=8 (1,1)=16 (1,2)=32 (0,3)=64 (1,3)=128
            const remap = [0, 1, 2, 6, 3, 4, 5, 7]
            let code = 0
            for (let d = 0; d < 8; d++) {
              if (bits & (1 << d)) code |= 1 << remap[d]
            }
            line += String.fromCharCode(0x2800 + code)
          }
          out.push(line.replace(/\u2800/g, ' '))
        }
        setAscii(out.join('\n'))
        setColorRows(null)
      } else {
        const ramp = CHARSETS[charset]
        const out: string[] = []
        const rowsColor: string[][] = []
        for (let y = 0; y < rows; y++) {
          let line = ''
          const colorLine: string[] = []
          for (let x = 0; x < cols; x++) {
            const l = lum(x, y)
            let idx = Math.floor(((invert ? 255 - l : l) / 255) * (ramp.length - 1))
            idx = Math.max(0, Math.min(ramp.length - 1, idx))
            line += ramp[idx]
            const i = (y * canvas.width + x) * 4
            colorLine.push(`rgb(${data[i]},${data[i + 1]},${data[i + 2]})`)
          }
          out.push(line)
          rowsColor.push(colorLine)
        }
        setAscii(out.join('\n'))
        setColorRows(color ? rowsColor : null)
      }
    } finally {
      setBusy(false)
    }
  }, [imageSrc, width, charset, invert, braille, color])

  useEffect(() => {
    if (mode === 'image' && imageSrc) void convertImage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, imageSrc, width, charset, invert, braille, color])

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const dataUrl = await readFileAsDataUrl(file)
    setImageSrc(dataUrl)
    const img = await loadImage(dataUrl)
    setImgSize({ w: img.width, h: img.height })
    setMode('image')
  }

  const exportPng = async () => {
    try {
      await renderPng()
    } catch {
      /* canvas unavailable — .txt export still works */
    }
  }

  const renderPng = async () => {
    const font = 12
    const lines = ascii.split('\n')
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.font = `${font}px ui-monospace, monospace`
    const charW = ctx.measureText('M').width
    canvas.width = Math.ceil(Math.max(...lines.map((l) => l.length)) * charW) + 24
    canvas.height = lines.length * font * 1.05 + 24
    const c2 = canvas.getContext('2d')!
    c2.fillStyle = '#0b0f14'
    c2.fillRect(0, 0, canvas.width, canvas.height)
    c2.font = `${font}px ui-monospace, monospace`
    c2.textBaseline = 'top'
    lines.forEach((line, y) => {
      if (colorRows && colorRows[y]) {
        let x = 12
        for (let i = 0; i < line.length; i++) {
          c2.fillStyle = colorRows[y][i] ?? '#39d353'
          c2.fillText(line[i], x, 12 + y * font * 1.05)
          x += charW
        }
      } else {
        c2.fillStyle = '#39d353'
        c2.fillText(line, 12, 12 + y * font * 1.05)
      }
    })
    downloadDataUrl(canvas.toDataURL('image/png'), 'ascii-art.png')
  }

  const output = mode === 'text' ? banner() : ascii

  return (
    <div className="grid gap-3 p-3 xl:grid-cols-[300px_1fr]">
      <div className="flex flex-col gap-3">
        <Section title="Mode">
          <Segmented value={mode} onChange={setMode} options={[{ value: 'text', label: 'Text banner' }, { value: 'image', label: 'Image' }]} />
        </Section>

        {mode === 'text' ? (
          <Section title="Banner">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={32} className="w-full text-[14px] tracking-wider" placeholder="type something" />
            <div className="mt-2">
              <Segmented value={font} onChange={setFont} size="sm" options={[{ value: '3', label: 'Compact (3 rows)' }, { value: '5', label: 'Bold (5 rows)' }]} />
            </div>
            <Row label="Fill glyph">
              <input value={fillChar} maxLength={1} onChange={(e) => setFillChar(e.target.value || '█')} className="w-12 text-center" />
            </Row>
            <Row label="Invert">
              <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
            </Row>
            <p className="mt-1 text-[10px] leading-relaxed text-[var(--dim)]">
              Pure-JS figlet built in — A–Z, 0–9 and common punctuation at two weights. No font files, no network.
            </p>
          </Section>
        ) : (
          <Section title="Image">
            <label className="btn w-full cursor-pointer justify-center">
              <Upload size={11} /> upload image
              <input type="file" accept="image/*" className="hidden" onChange={onUpload} />
            </label>
            {imgSize.w > 0 && (
              <p className="mt-1 text-[10px] text-[var(--dim)]">
                source {imgSize.w}×{imgSize.h}px
              </p>
            )}
            <Slider label="Output columns" value={width} min={24} max={260} onChange={setWidth} />
            <Row label="Character set">
              <select value={charset} onChange={(e) => setCharset(e.target.value as Charset)} className="text-[11px]" disabled={braille}>
                <option value="classic">@%#*+=-:. </option>
                <option value="blocks">█▓▒░</option>
                <option value="minimal">#+:. </option>
                <option value="braille">braille ramp</option>
              </select>
            </Row>
            <Row label="Braille art (2×4 dots)">
              <input type="checkbox" checked={braille} onChange={(e) => setBraille(e.target.checked)} />
            </Row>
            <Row label="Colour output">
              <input type="checkbox" checked={color} onChange={(e) => setColor(e.target.checked)} disabled={braille} />
            </Row>
            <Row label="Invert luminance">
              <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
            </Row>
            <p className="mt-1 text-[10px] leading-relaxed text-[var(--dim)]">
              Downsampled on a hidden canvas, then sampled per cell. Images are decoded locally with <code>FileReader</code>.
            </p>
          </Section>
        )}

        <Section title="Export">
          <div className="flex flex-wrap gap-1.5">
            <button className="btn btn-xs" onClick={() => downloadText(output, mode === 'text' ? 'banner.txt' : 'ascii-art.txt')}>
              <Download size={10} /> .txt
            </button>
            <button className="btn btn-xs" onClick={exportPng} disabled={!output}>
              <ImageIcon size={10} /> .png
            </button>
            <CopyButton text={output} label="copy" />
          </div>
        </Section>
      </div>

      <div className="flex min-h-0 flex-col gap-2">
        <div className="panel-head rounded-t">
          <span>output {busy ? '· rendering…' : `· ${output.split('\n').length} lines`}</span>
          <span className="text-[10px] text-[var(--dim)]">{output.length} chars</span>
        </div>
        <div
          className="min-h-[420px] flex-1 overflow-auto rounded-b border p-3"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-deep)' }}
        >
          {output ? (
            colorRows && mode === 'image' ? (
              <pre className="m-0 text-[8.5px] leading-[1]" style={{ fontFamily: 'ui-monospace, monospace' }}>
                {colorRows.map((row, y) => (
                  <div key={y}>
                    {row.map((c, x) => (
                      <span key={x} style={{ color: c }}>
                        {ascii.split('\n')[y]?.[x] ?? ' '}
                      </span>
                    ))}
                  </div>
                ))}
              </pre>
            ) : (
              <pre
                className={cx('m-0 whitespace-pre text-[var(--accent)]', braille ? 'text-[9px] leading-[1.05]' : 'text-[10px] leading-[1.1]')}
                style={{ fontFamily: 'ui-monospace, monospace' }}
              >
                {output}
              </pre>
            )
          ) : (
            <div className="grid h-full place-items-center text-[11.5px] text-[var(--dim)]">
              <span className="flex items-center gap-1.5">
                <Type size={12} /> type a banner or upload an image to begin
              </span>
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>
      </div>
    </div>
  )
}
