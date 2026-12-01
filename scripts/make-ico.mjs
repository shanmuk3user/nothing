#!/usr/bin/env node
/**
 * scripts/make-ico.mjs
 *
 * Packs a real multi-resolution Windows icon from the PNGs that
 * scripts/generate-icons.mjs rasterises. Each directory entry declares the same
 * size as the bitmap it points at, so Explorer, the taskbar and the shortcut
 * icon all pick a crisp native size instead of rescaling a 512px image.
 *
 * Entries are stored as PNG (Vista+) because that keeps the file small and is
 * exactly what `zig rc` expects for an ICON resource.
 *
 *   node scripts/make-ico.mjs            → public/icon.ico
 *   node scripts/make-ico.mjs out.ico
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateIcons } from './generate-icons.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, process.argv[2] ?? 'public/icon.ico')

/** The sizes Windows asks for. 256 is the modern "extra large" view. */
const SIZES = [16, 24, 32, 48, 64, 128, 256]

const sources = generateIcons(SIZES)

const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0) // reserved
header.writeUInt16LE(1, 2) // type: 1 = icon
header.writeUInt16LE(sources.length, 4)

const directory = Buffer.alloc(16 * sources.length)
let offset = header.length + directory.length
const blobs = []

sources.forEach(({ size, data }, index) => {
  const base = index * 16
  directory.writeUInt8(size >= 256 ? 0 : size, base + 0) // width  (0 == 256)
  directory.writeUInt8(size >= 256 ? 0 : size, base + 1) // height (0 == 256)
  directory.writeUInt8(0, base + 2) // palette colours
  directory.writeUInt8(0, base + 3) // reserved
  directory.writeUInt16LE(1, base + 4) // colour planes
  directory.writeUInt16LE(32, base + 6) // bits per pixel
  directory.writeUInt32LE(data.length, base + 8) // bytes in resource
  directory.writeUInt32LE(offset, base + 12) // offset from start of file
  offset += data.length
  blobs.push(data)
})

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, Buffer.concat([header, directory, ...blobs]))

const total = statSync(out).size
console.log(`  icon → ${out.replace(root + '/', '')}`)
console.log(`  ${sources.length} entries · ${SIZES.join(', ')} px · ${(total / 1024).toFixed(1)} kB`)
for (const { size, data } of sources) {
  console.log(`    ${String(size).padStart(3)} px   ${String(data.length).padStart(6)} B`)
}
