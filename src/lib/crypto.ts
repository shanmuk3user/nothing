/** Cryptographically secure helpers — all local, nothing leaves the browser. */

export function secureRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 0) return 0
  const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive
  const buf = new Uint32Array(1)
  let value = 0
  do {
    crypto.getRandomValues(buf)
    value = buf[0]
  } while (value >= limit)
  return value % maxExclusive
}

export function pick<T>(arr: readonly T[]): T {
  return arr[secureRandomInt(arr.length)]
}

export function shuffle<T>(arr: T[]): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export const CHAR_SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~|',
  ambiguous: 'Il1O0o`\'"',
} as const

export const WORDLIST = `able acid aged also area army away baby back ball band bank base bath bean bear beat
been beer bell belt bend best bike bill bird blow blue boat body bone book boot born boss both bowl bulk
burn bush busy cake call calm came camp card care case cash cast cell chat chip city clay club coal coat
code cold come cook cool cope copy core cost crew crop dark data date dawn days dead deal dear debt deep
deer desk dial diet disc disk does done door dose down draw drew drop drug dual duck dust duty each earn
ease east easy edge exit face fact fail fair fall farm fast fate fear feed feel fees feet fell felt file
fill film find fine fire firm fish five flat flow food foot ford form fort four free from fuel full fund
gain game gate gave gear gene gift girl give glad goal goes gold golf gone good gray grew grey grow gulf
hair half hall hand hang hard harm hate have head hear heat held hell help here hero high hill hire hold
hole home hope host hour huge hull hunt hurt idea inch into iron item jack jane jean john join jump jury
just keen keep kent kept kick kind king knee knew know lack lady laid lake land lane last late lawn lead
leaf left less life lift like line link list live load loan lock logo long look loss lost love luck made
mail main make mall many mark mass math meal mean meat meet menu mere milk mill mind mine miss mode mood
moon more most move much must name navy near neck need news next nice nick nine none nose note noun okay
once only onto open oral over pace pack page paid pain pair palm park part pass past path peak pick pink
pipe plan play plot plug plus poem poet pole poll pool poor port post pull pure push race rail rain rank
rare rate read real rear rely rent rest rice rich ride ring rise risk road rock role roll roof room root
rose rule rush safe said sail salt same sand save seat seed seek seem seen self sell send sent sept ship
shoe shop shot show shut sick side sign site size skin slip slow snow soft soil sold sole solo some song
soon sort soul spot star stay step stop such suit sure take tale talk tall tank tape task team tech tell
tend term test text than that them then they thin this thus till time tiny told toll tone took tool tour
town tree trip true tune turn twin type unit upon used user vary vast very vice view vote wage wait wake
walk wall want ward warm wash wave ways weak wear week well went were west what when whom wide wife wild
will wind wine wing wire wise wish with wood word wore work yard yeah year your zero zone zoom`.split(/\s+/)

export const EFF_WORDS = WORDLIST

/** Shannon entropy in bits for a password drawn from a known alphabet. */
export function passwordEntropyBits(length: number, alphabetSize: number): number {
  if (alphabetSize <= 1 || length <= 0) return 0
  return length * Math.log2(alphabetSize)
}

/** Shannon entropy of an observed string (per-character entropy × length). */
export function observedEntropy(text: string): { bits: number; shannon: number } {
  if (!text) return { bits: 0, shannon: 0 }
  const counts = new Map<string, number>()
  for (const ch of text) counts.set(ch, (counts.get(ch) ?? 0) + 1)
  let shannon = 0
  for (const count of counts.values()) {
    const p = count / text.length
    shannon -= p * Math.log2(p)
  }
  return { bits: shannon * text.length, shannon }
}

export interface CrackEstimate {
  guessesPerSecond: number
  seconds: number
  label: string
}

const ATTACKS: Array<{ label: string; gps: number }> = [
  { label: 'online throttled (10/s)', gps: 10 },
  { label: 'online unthrottled (10k/s)', gps: 1e4 },
  { label: 'GPU rig (1e9/s)', gps: 1e9 },
  { label: 'nation-state cluster (1e12/s)', gps: 1e12 },
]

export function crackTimes(bits: number): CrackEstimate[] {
  // average case ≈ half the keyspace
  const guesses = 2 ** Math.min(bits, 1023) / 2
  return ATTACKS.map((a) => {
    const seconds = guesses / a.gps
    return { guessesPerSecond: a.gps, seconds, label: a.label }
  })
}

export function humanDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return 'forever'
  if (seconds < 1) return 'instantly'
  const units: Array<[number, string]> = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [365, 'day'],
    [1000, 'year'],
    [1000, 'thousand years'],
    [1000, 'million years'],
    [1000, 'billion years'],
  ]
  let value = seconds
  let idx = 0
  while (idx < units.length - 1 && value >= units[idx][0]) {
    value /= units[idx][0]
    idx++
  }
  const unit = units[idx][1]
  if (idx === 0) return `${value.toFixed(1)} seconds`
  if (value > 1e6 && idx >= units.length - 1) return 'longer than the universe'
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${unit}${Math.round(value) === 1 ? '' : 's'}`
}
