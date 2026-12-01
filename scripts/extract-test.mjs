#!/usr/bin/env node
/**
 * scripts/extract-test.mjs
 *
 * Byte-level proof that the built binaries carry exactly the right payloads:
 *
 *   · RCDATA 11 inside both EXEs  === dist-single/index.html
 *   · RCDATA 13 inside the setup   === releases/nullbox.exe
 *   · the app EXE carries no installer payload
 *   · the text resources are readable
 *
 *   node scripts/extract-test.mjs
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function resources(buffer) {
  const pe = buffer.readUInt32LE(0x3c)
  const sectionCount = buffer.readUInt16LE(pe + 6)
  const sizeOfOptionalHeader = buffer.readUInt16LE(pe + 20)
  const optional = pe + 24
  const is64 = buffer.readUInt16LE(optional) === 0x20b
  const resourceRva = buffer.readUInt32LE(optional + (is64 ? 112 : 96) + 16)
  const table = optional + sizeOfOptionalHeader
  const sections = []
  for (let i = 0; i < sectionCount; i++) {
    const o = table + i * 40
    sections.push({
      virtualAddress: buffer.readUInt32LE(o + 12),
      virtualSize: buffer.readUInt32LE(o + 8),
      rawPointer: buffer.readUInt32LE(o + 20),
      rawSize: buffer.readUInt32LE(o + 16),
    })
  }
  const toOffset = (rva) => {
    for (const s of sections) {
      if (rva >= s.virtualAddress && rva < s.virtualAddress + Math.max(s.virtualSize, s.rawSize)) {
        return s.rawPointer + (rva - s.virtualAddress)
      }
    }
    throw new Error(`rva 0x${rva.toString(16)} is outside every section`)
  }
  const base = toOffset(resourceRva)
  const out = new Map()
  const walk = (dirOffset, path) => {
    const named = buffer.readUInt16LE(dirOffset + 12)
    const ids = buffer.readUInt16LE(dirOffset + 14)
    for (let i = 0; i < named + ids; i++) {
      const entry = dirOffset + 16 + i * 8
      const name = buffer.readUInt32LE(entry)
      const target = buffer.readUInt32LE(entry + 4)
      if (target & 0x80000000) {
        walk(base + (target & 0x7fffffff), [...path, name])
      } else {
        const d = base + target
        const rva = buffer.readUInt32LE(d)
        const size = buffer.readUInt32LE(d + 4)
        const offset = toOffset(rva)
        // path is [type, id, language]; key on type/id
        out.set(`${path[0]}/${path[1]}`, buffer.subarray(offset, offset + size))
      }
    }
  }
  walk(base, [])
  return out
}

const setup = resources(readFileSync(join(root, 'releases/nullbox-setup.exe')))
const app = resources(readFileSync(join(root, 'releases/nullbox.exe')))
const html = readFileSync(join(root, 'dist-single/index.html'))
const appExe = readFileSync(join(root, 'releases/nullbox.exe'))

const checks = [
  ['setup RCDATA 11 is byte-identical to dist-single/index.html', setup.get('10/11')?.equals(html)],
  ['app RCDATA 11 is byte-identical to dist-single/index.html', app.get('10/11')?.equals(html)],
  ['setup RCDATA 13 is byte-identical to releases/nullbox.exe', setup.get('10/13')?.equals(appExe)],
  ['app carries no installer payload (RCDATA 13)', !app.has('10/13')],
  ['read-me (RCDATA 14) is readable text', app.get('10/14')?.toString('utf8').includes('nullbox://os')],
  ['logo (RCDATA 10) is readable text', app.get('10/10')?.toString('utf8').includes('_   _')],
  ['version info names the product', setup.get('16/1')?.toString('utf16le').includes('nullbox')],
  ['both EXEs expose the same icon bitmaps', app.get('3/1')?.equals(setup.get('3/1'))],
]

let failed = 0
for (const [label, pass] of checks) {
  if (!pass) failed++
  console.log(`  ${pass ? '✓' : '✗'} ${label}`)
}
console.log(`\n  ${checks.length - failed}/${checks.length} payload checks passed\n`)
process.exitCode = failed ? 1 : 0
