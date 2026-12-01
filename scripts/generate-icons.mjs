#!/usr/bin/env node
/**
 * Rasterises public/icon.svg into the PNG sizes the install prompt and
 * apple-touch-icon need. Pure Node — a tiny PNG encoder (zlib + CRC32), no
 * native dependencies, so it also runs fine in CI.
 *
 *   node scripts/generate-icons.mjs
 */
import { deflateSync } from 'node:zlib'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const outDir = resolve(root, 'public/icons')
mkdirSync(outDir, { recursive: true })

/* ------------------------------- PNG writer ------------------------------- */
const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0 // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/* ------------------------------ drawing kit ------------------------------- */
const clamp01 = (v) => Math.max(0, Math.min(1, v))
const mix = (a, b, t) => a + (b - a) * t
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

function roundedRectSdf(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - (hw - r)
  const qy = Math.abs(y - cy) - (hh - r)
  const ax = Math.max(qx, 0)
  const ay = Math.max(qy, 0)
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r
}

/** distance from point to segment */
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax
  const vy = by - ay
  const wx = px - ax
  const wy = py - ay
  const t = clamp01((wx * vx + wy * vy) / (vx * vx + vy * vy))
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t))
}

/**
 * Renders the nullbox mark at an arbitrary scale with 2×2 supersampling.
 * Geometry mirrors public/icon.svg (viewBox 512).
 */
function renderIcon(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4)
  const scale = size / 512
  // maskable icons must keep their content inside the 80% safe circle
  const contentScale = maskable ? 0.78 : 1
  const SS = 2
  const samples = SS * SS

  const BG_A = hex('#131a23')
  const BG_B = hex('#080b0f')
  const GRN_A = hex('#5cff8a')
  const GRN_B = hex('#1fb247')
  const BLUE = hex('#58a6ff')
  const BORDER = hex('#2a3644')
  const DOT = hex('#39d353')

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          // coordinates in the 512 design space, centre of the app icon
          const x = ((px + (sx + 0.5) / SS) * 512) / size
          const y = ((py + (sy + 0.5) / SS) * 512) / size
          // map into content space for maskable
          const cx0 = (x - 256) / contentScale + 256
          const cy0 = (y - 256) / contentScale + 256

          let sr = 0
          let sg = 0
          let sb = 0
          let sa = 0

          // background rounded square
          const bgD = roundedRectSdf(x, y, 256, 256, 256, 256, maskable ? 0 : 112)
          if (bgD <= 0) {
            const t = clamp01((x + y) / 1024)
            sr = mix(BG_A[0], BG_B[0], t)
            sg = mix(BG_A[1], BG_B[1], t)
            sb = mix(BG_A[2], BG_B[2], t)
            sa = 255

            // inner border
            const innerD = roundedRectSdf(x, y, 256, 256, 250, 250, maskable ? 0 : 106)
            if (Math.abs(innerD) < 3.2) {
              sr = BORDER[0]
              sg = BORDER[1]
              sb = BORDER[2]
            }
          }

          // terminal chevron: two thick segments sharing a joint at (246,256)
          const stroke = 17 * contentScale
          const d1 = segDist(cx0, cy0, 150, 168, 246, 256)
          const d2 = segDist(cx0, cy0, 150, 344, 246, 256)
          const dChev = Math.min(d1, d2)
          const dBar = segDist(cx0, cy0, 286, 344, 362, 344)
          const dChevSoft = 1.2

          const paint = (dist) => {
            const edge = clamp01(stroke + dChevSoft - dist)
            if (edge <= 0) return 0
            return edge
          }

          const chevA = paint(dChev)
          if (chevA > 0) {
            const t = clamp01((cx0 + cy0) / 1024)
            sr = mix(sr, mix(GRN_A[0], GRN_B[0], t), chevA)
            sg = mix(sg, mix(GRN_A[1], GRN_B[1], t), chevA)
            sb = mix(sb, mix(GRN_A[2], GRN_B[2], t), chevA)
          }
          const barA = paint(dBar)
          if (barA > 0) {
            sr = mix(sr, BLUE[0], barA)
            sg = mix(sg, BLUE[1], barA)
            sb = mix(sb, BLUE[2], barA)
          }

          // two prompt dots
          for (const [dx, dy, alpha] of [
            [150, 128, 0.55],
            [206, 128, 0.32],
          ]) {
            const dd = Math.hypot(cx0 - dx, cy0 - dy) - 14 * contentScale
            const dotA = clamp01(1.2 - dd)
            if (dd < 1.2) {
              const blended = alpha * dotA
              sr = mix(sr, DOT[0], blended)
              sg = mix(sg, DOT[1], blended)
              sb = mix(sb, DOT[2], blended)
            }
          }

          r += sr
          g += sg
          b += sb
          a += sa
        }
      }
      const i = (py * size + px) * 4
      buf[i] = Math.round(r / samples)
      buf[i + 1] = Math.round(g / samples)
      buf[i + 2] = Math.round(b / samples)
      buf[i + 3] = Math.round(a / samples)
    }
  }
  void scale
  return encodePng(size, size, buf)
}

const targets = [
  ['favicon-16.png', 16, {}],
  ['icon-24.png', 24, {}],
  ['favicon-32.png', 32, {}],
  ['icon-48.png', 48, {}],
  ['icon-64.png', 64, {}],
  ['icon-128.png', 128, {}],
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { maskable: true }],
]

/* Exported so scripts/make-ico.mjs can rasterise exact icon sizes instead of
 * declaring a large PNG inside a small .ico directory slot. */
export { renderIcon, encodePng }

/** Rasterise an arbitrary list of sizes, no files written. */
export function generateIcons(sizes) {
  return sizes.map((size) => ({ size, data: renderIcon(size, {}) }))
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  for (const [name, size, opts] of targets) {
    writeFileSync(resolve(outDir, name), renderIcon(size, opts))
    console.log(`  ✓ public/icons/${name} (${size}×${size})`)
  }
  // keep a copy at the web root for /favicon.ico-ish requests and README previews
  writeFileSync(resolve(root, 'public/icon.png'), readFileSync(resolve(outDir, 'icon-512.png')))
  console.log('  ✓ public/icon.png')
}
