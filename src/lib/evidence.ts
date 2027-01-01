export function escapeText(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function terms(q: string) {
  const stop = new Set('a an of to the why where who what that for was how when do my are is in and or on can does about did with from this'.split(' '))
  return Array.from(new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []))
    .filter(w => w.length > 1 && !stop.has(w)).slice(0,12)
}

export function passage(text: string, query: string, length = 650) {
  const lower = text.toLowerCase()
  const exact = lower.indexOf(query.toLowerCase())
  const words = terms(query)
  const positions = words.map(w => lower.indexOf(w)).filter(i => i >= 0)
  const best = positions.sort((a,b) => {
    const density = (i: number) => positions.filter(p => p >= i && p < i + length - 90).length
    return density(b) - density(a)
  })[0] ?? 0
  const start = Math.max(0, (exact >= 0 ? exact : best) - 75)
  return { excerpt: text.slice(start, start + length).trim(), weight: exact >= 0 ? 1 : positions.length / Math.max(words.length,1) }
}

// References must address the displayed evidence. This checks format and bounds, not truth.
export function validCitations(answer: string, count: number) {
  const statements = answer.split('\n').map(s => s.trim()).filter(Boolean)
  return statements.length > 0 && statements.every(s => {
    const ids = Array.from(s.matchAll(/\[(\d+)\]/g), m => Number(m[1]))
    return ids.length > 0 && ids.every(n => n > 0 && n <= count)
  })
}
