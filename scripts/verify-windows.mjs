#!/usr/bin/env node
/**
 * scripts/verify-windows.mjs
 *
 * Static validation of the built EXEs. There is no Wine in CI (and none is
 * needed), so everything that can be proven without executing the program is
 * checked here:
 *
 *   · DOS + PE headers, PE32+, x86_64
 *   · GUI subsystem (no console window flashing up)
 *   · a populated resource directory with the expected entries:
 *       ICON · GROUP_ICON · VERSION · MANIFEST · RCDATA 10/11/14
 *       (+ RCDATA 13, the embedded app, in the setup program only)
 *   · payload sizes match the files they were built from
 *   · the portable HTML is genuinely self-contained
 *   · imports resolve only to system DLLs (no VC++ redistributable)
 *
 *   node scripts/verify-windows.mjs
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const releases = join(root, 'releases')

let failures = 0
let checks = 0

function check(label, pass, detail = '') {
  checks++
  if (!pass) failures++
  console.log(`    ${pass ? '✓' : '✗'} ${label}${detail ? `  ${detail}` : ''}`)
}

/* ------------------------------- PE parsing ------------------------------ */
function parsePe(buffer) {
  if (buffer.readUInt16LE(0) !== 0x5a4d) throw new Error('missing MZ signature')
  const pe = buffer.readUInt32LE(0x3c)
  if (buffer.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('missing PE signature')
  const machine = buffer.readUInt16LE(pe + 4)
  const sectionCount = buffer.readUInt16LE(pe + 6)
  const sizeOfOptionalHeader = buffer.readUInt16LE(pe + 20)
  const optional = pe + 24
  const magic = buffer.readUInt16LE(optional)
  const is64 = magic === 0x20b
  const directories = optional + (is64 ? 112 : 96)
  const [resourceRva, resourceSize] = [buffer.readUInt32LE(directories + 16), buffer.readUInt32LE(directories + 20)]
  const [importRva] = [buffer.readUInt32LE(directories + 8)]
  const sections = []
  const table = optional + sizeOfOptionalHeader
  for (let i = 0; i < sectionCount; i++) {
    const offset = table + i * 40
    sections.push({
      name: buffer.toString('latin1', offset, offset + 8).replace(/\0+$/, ''),
      virtualAddress: buffer.readUInt32LE(offset + 12),
      virtualSize: buffer.readUInt32LE(offset + 8),
      rawPointer: buffer.readUInt32LE(offset + 20),
      rawSize: buffer.readUInt32LE(offset + 16),
    })
  }
  const toOffset = (rva) => {
    if (!rva) return 0
    for (const section of sections) {
      if (rva >= section.virtualAddress && rva < section.virtualAddress + Math.max(section.virtualSize, section.rawSize)) {
        return section.rawPointer + (rva - section.virtualAddress)
      }
    }
    return -1
  }
  return { buffer, magic, is64, machine, subsystem: buffer.readUInt16LE(optional + 0x44), resourceRva, resourceSize, importRva, sections, toOffset }
}

function resources(pe) {
  const out = []
  if (!pe.resourceRva) return out
  const base = pe.toOffset(pe.resourceRva)
  const walk = (dirOffset, path) => {
    const named = pe.buffer.readUInt16LE(dirOffset + 12)
    const ids = pe.buffer.readUInt16LE(dirOffset + 14)
    for (let i = 0; i < named + ids; i++) {
      const entry = dirOffset + 16 + i * 8
      const name = pe.buffer.readUInt32LE(entry)
      const target = pe.buffer.readUInt32LE(entry + 4)
      const label = name & 0x80000000 ? '(named)' : name
      if (target & 0x80000000) {
        walk(base + (target & 0x7fffffff), [...path, label])
      } else {
        const dataEntry = base + target
        const rva = pe.buffer.readUInt32LE(dataEntry)
        const size = pe.buffer.readUInt32LE(dataEntry + 4)
        out.push({ path: [...path, label], rva, size, offset: pe.toOffset(rva) })
      }
    }
  }
  walk(base, [])
  return out
}

function imports(pe) {
  const dlls = []
  if (!pe.importRva) return dlls
  let offset = pe.toOffset(pe.importRva)
  if (offset < 0) return dlls
  for (;;) {
    const nameRva = pe.buffer.readUInt32LE(offset + 12)
    if (!nameRva) break
    const nameOffset = pe.toOffset(nameRva)
    let end = nameOffset
    while (pe.buffer[end] !== 0) end++
    dlls.push(pe.buffer.toString('latin1', nameOffset, end))
    offset += 20
  }
  return dlls
}

/* --------------------------------- checks -------------------------------- */
const expectedIndex = existsSync(join(root, 'dist-single/index.html'))
  ? statSync(join(root, 'dist-single/index.html')).size
  : null

const targets = [
  {
    name: 'nullbox.exe',
    icon: 7,
    rcdata: { 10: null, 11: expectedIndex, 14: null },
    embeddedApp: false,
  },
  {
    name: 'nullbox-setup.exe',
    icon: 7,
    rcdata: { 10: null, 11: expectedIndex, 14: null },
    embeddedApp: true,
  },
]

const SYSTEM_DLLS = new Set([
  'kernel32.dll', 'user32.dll', 'gdi32.dll', 'advapi32.dll', 'shell32.dll', 'shlwapi.dll', 'ole32.dll',
  'oleaut32.dll', 'uuid.dll', 'comdlg32.dll', 'msvcrt.dll', 'ntdll.dll', 'comctl32.dll', 'bcrypt.dll',
  'userenv.dll', 'ws2_32.dll', 'ucrtbase.dll', 'mpr.dll', 'version.dll', 'winmm.dll',
])

for (const target of targets) {
  const path = join(releases, target.name)
  console.log(`\n  ${target.name}`)
  if (!existsSync(path)) {
    check('file exists', false)
    continue
  }
  const pe = parsePe(readFileSync(path))
  check('PE32+ image', pe.magic === 0x20b)
  check('machine x86_64', pe.machine === 0x8664, `0x${pe.machine.toString(16)}`)
  check('GUI subsystem (no console)', pe.subsystem === 2, `subsystem ${pe.subsystem}`)
  check('.rsrc section present', pe.sections.some((section) => section.name === '.rsrc'))

  const entries = resources(pe)
  const icons = entries.filter((entry) => entry.path[0] === 3)
  const groups = entries.filter((entry) => entry.path[0] === 14)
  const versions = entries.filter((entry) => entry.path[0] === 16)
  const manifests = entries.filter((entry) => entry.path[0] === 24)
  const rcdata = entries.filter((entry) => entry.path[0] === 10)
  const byId = (id) => rcdata.find((entry) => entry.path[1] === id)

  check(`icon bitmaps (${icons.length})`, icons.length === target.icon)
  check('GROUP_ICON directory', groups.length === 1)
  check('VERSIONINFO', versions.length === 1, `${versions[0]?.size ?? 0} B`)
  check('application manifest', manifests.length === 1, `${manifests[0]?.size ?? 0} B`)

  for (const [id, expectedSize] of Object.entries(target.rcdata)) {
    const entry = byId(Number(id))
    if (!entry) {
      check(`RCDATA ${id} present`, false)
      continue
    }
    const okSize = expectedSize === null ? entry.size > 0 : entry.size === expectedSize
    check(`RCDATA ${id}`, okSize, `${entry.size.toLocaleString()} B${expectedSize ? ` (expected ${expectedSize.toLocaleString()})` : ''}`)
  }

  const htmlEntry = byId(11)
  if (htmlEntry) {
    const head = pe.buffer.toString('latin1', htmlEntry.offset, htmlEntry.offset + 64).toLowerCase()
    check('RCDATA 11 is an HTML document', head.includes('<!doctype html') || head.includes('<html'))
  }

  const appEntry = byId(13)
  if (target.embeddedApp) {
    check('RCDATA 13 present (embedded app)', Boolean(appEntry), appEntry ? `${appEntry.size.toLocaleString()} B` : '')
    if (appEntry) {
      const embedded = pe.buffer.subarray(appEntry.offset, appEntry.offset + appEntry.size)
      let innerOk = false
      let innerSubsystem = null
      try {
        const inner = parsePe(embedded)
        innerSubsystem = inner.subsystem
        innerOk = inner.magic === 0x20b && inner.machine === 0x8664 && inner.subsystem === 2
      } catch {
        innerOk = false
      }
      check('RCDATA 13 is a valid GUI PE image', innerOk, innerSubsystem === null ? '' : `subsystem ${innerSubsystem}`)
      const diskSize = existsSync(join(releases, 'nullbox.exe')) ? statSync(join(releases, 'nullbox.exe')).size : -1
      check('RCDATA 13 matches releases/nullbox.exe', appEntry.size === diskSize, `${appEntry.size.toLocaleString()} B`)
    }
  } else {
    check('no embedded installer payload', !appEntry)
  }

  const dlls = imports(pe)
  // api-ms-win-crt-* are the Universal CRT API sets, present on every Windows 10/11
  const isSystem = (dll) => {
    const name = dll.toLowerCase()
    return SYSTEM_DLLS.has(name) || /^api-ms-win-(crt|core)-[a-z0-9-]+-l1-1-0\.dll$/.test(name)
  }
  const unusual = dlls.filter((dll) => !isSystem(dll))
  check('imports only system DLLs', unusual.length === 0, unusual.join(', '))
  check('no VC++ redistributable needed', !dlls.some((dll) => /vcruntime|msvcp/i.test(dll)))
  console.log(`      imports: ${[...new Set(dlls)].join(' ')}`)
}

/* The portable HTML: the thing the EXE carries and the download people open. */
const htmlPath = join(releases, 'nullbox-portable.html')
console.log('\n  nullbox-portable.html')
if (!existsSync(htmlPath)) {
  check('file exists', false)
} else {
  const html = readFileSync(htmlPath, 'utf8')
  check('no external scripts', !/<script[^>]+\ssrc=/i.test(html))
  check('no external stylesheets', !/<link[^>]+rel=["']?stylesheet/i.test(html))
  check('no external font fetch', !/@import\s+url\(/i.test(html))
  check('app root element', html.includes('id="root"'))
  check('web manifest inlined as data: URI', html.includes('data:application/manifest+json'))
  check('icons inlined as data: URIs', !/<link[^>]+href=["']\.?\/?icons?\//.test(html))
  check('size under 1 MB', Buffer.byteLength(html) < 1024 * 1024, `${(Buffer.byteLength(html) / 1024).toFixed(0)} kB`)
}

console.log(`\n  ${checks - failures}/${checks} checks passed${failures ? ` — ${failures} FAILED` : ''}\n`)
if (failures) process.exitCode = 1
