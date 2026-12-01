/** Subsequence fuzzy matcher with a simple relevance score. */
export interface FuzzyResult {
  score: number
  /** indices of matched characters in the haystack */
  matches: number[]
}

export function fuzzyMatch(query: string, haystack: string): FuzzyResult | null {
  if (!query) return { score: 0, matches: [] }
  const q = query.toLowerCase().replace(/\s+/g, '')
  const h = haystack.toLowerCase()
  const matches: number[] = []
  let qi = 0
  let score = 0
  let lastIdx = -1

  for (let hi = 0; hi < h.length && qi < q.length; hi++) {
    if (h[hi] === q[qi]) {
      matches.push(hi)
      // bonus for consecutive matches and word-boundary starts
      if (lastIdx === hi - 1) score += 6
      if (hi === 0 || /[\s\-_./:[(]/.test(h[hi - 1])) score += 10
      score += 2
      lastIdx = hi
      qi++
    }
  }
  if (qi < q.length) return null
  // prefer shorter haystacks and earlier matches
  score += Math.max(0, 24 - Math.floor(h.length / 4))
  score += Math.max(0, 10 - matches[0])
  return { score, matches }
}

/** Returns sorted [item, matches] pairs. */
export function fuzzyRank<T>(
  query: string,
  items: T[],
  toText: (item: T) => string[],
): Array<{ item: T; score: number; matches: number[]; field: number }> {
  if (!query.trim()) return items.map((item) => ({ item, score: 0, matches: [], field: 0 }))
  const out: Array<{ item: T; score: number; matches: number[]; field: number }> = []
  for (const item of items) {
    const fields = toText(item)
    let best: { score: number; matches: number[]; field: number } | null = null
    fields.forEach((text, field) => {
      const res = fuzzyMatch(query, text)
      if (res && (!best || res.score > best.score)) best = { score: res.score, matches: res.matches, field }
    })
    if (best) out.push({ item, ...(best as { score: number; matches: number[]; field: number }) })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Highlights matched character indices as <mark>-like spans. */
export function highlight(text: string, indices: number[]): Array<{ char: string; hit: boolean }> {
  const set = new Set(indices)
  return Array.from(text).map((char, i) => ({ char, hit: set.has(i) }))
}
