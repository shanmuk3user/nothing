import struct, sys

NAMES = {1: 'ICON', 3: 'ICON', 10: 'RCDATA', 12: 'GROUP_CURSOR', 14: 'GROUP_ICON', 16: 'VERSION', 24: 'MANIFEST'}

def parse(path):
    d = open(path, 'rb').read()
    pe = struct.unpack('<I', d[0x3c:0x40])[0]
    coff = pe + 4
    nsec = struct.unpack('<H', d[coff + 2:coff + 4])[0]
    optsz = struct.unpack('<H', d[coff + 16:coff + 18])[0]
    opt = coff + 20
    magic = struct.unpack('<H', d[opt:opt + 2])[0]
    dd = opt + (112 if magic == 0x20b else 96)
    rva, rsize = struct.unpack('<II', d[dd + 16:dd + 24])
    secs = []
    sec = opt + optsz
    for i in range(nsec):
        o = sec + i * 40
        vs, va, rs, rp = struct.unpack('<IIII', d[o + 8:o + 24])
        secs.append((va, vs, rp, rs))

    def off(r):
        if r == 0:
            return 0
        for va, vs, rp, rs in secs:
            if va <= r < va + max(vs, rs):
                return rp + r - va
        raise ValueError(hex(r))

    base = off(rva)
    out = []

    def walk(dir_off, path_bits):
        named, ids = struct.unpack('<HH', d[dir_off + 12:dir_off + 16])
        for i in range(named + ids):
            o = dir_off + 16 + i * 8
            name, target = struct.unpack('<II', d[o:o + 8])
            label = name if name & 0x80000000 == 0 else '(named)'
            if target & 0x80000000:
                walk(base + (target & 0x7fffffff), path_bits + [label])
            else:
                data = base + target
                r, size, cp, res = struct.unpack('<IIII', d[data:data + 16])
                out.append((path_bits + [label], r, size, off(r)))

    walk(base, [])
    return d, out

for path in sys.argv[1:]:
    d, items = parse(path)
    print(f'{path}  ({len(d)/1024:.0f} kB, {len(items)} resources)')
    for bits, rva, size, fileoff in items:
        kind = NAMES.get(bits[0], str(bits[0]))
        detail = ''
        payload = d[fileoff:fileoff + min(size, 8)]
        if kind == 'RCDATA':
            if payload[:8] == b'\x89PNG\r\n\x1a\n':
                detail = 'png'
            elif payload[:2] == b'MZ':
                sub_pe = struct.unpack('<I', d[fileoff + 0x3c:fileoff + 0x40])[0]
                if d[fileoff + sub_pe:fileoff + sub_pe + 4] == b'PE\0\0':
                    detail = 'embedded PE image'
            elif payload[:5] in (b'<!doc', b'<!DOC'):
                detail = 'html document'
            else:
                detail = repr(payload[:12])
        elif kind in ('ICON', 'GROUP_ICON'):
            detail = 'png-packed' if payload[:4] == b'\x89PNG' else payload[:8].hex()
        print(f'   {kind:<11} id {str(bits[-1]):<4} rva 0x{rva:06x}  {size:>9,} B  {detail}')
