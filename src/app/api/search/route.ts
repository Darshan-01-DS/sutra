import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { connectDB } from '@/lib/mongodb'
import SignalModel from '@/lib/models/Signal'
import { escapeText, passage } from '@/lib/evidence'
import { getEmbedding, cosineSimilarity } from '@/lib/scraper'

export const dynamic = 'force-dynamic'
export async function GET(req: NextRequest) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  const q = req.nextUrl.searchParams.get('q')?.trim().slice(0,180)
  if (!q) return NextResponse.json({ data: [], total: 0 })
  await connectDB()
  const pattern = new RegExp(escapeText(q), 'i')
  const fields = 'title type tags createdAt url source content cue'
  const exact = await SignalModel.find({ userId, $or: ['title','cue','tags','url','content'].map(k => ({ [k]: pattern })) })
    .select(fields).sort({ createdAt: -1 }).limit(30).lean()
  const keywords = await SignalModel.find({ userId, $text: { $search: q } })
    .select(fields).sort({ score: { $meta: 'textScore' } }).limit(20).lean().catch(() => [])
  const vector = exact.length || q.length < 3 ? [] : await getEmbedding(q)
  const related = vector.length ? await SignalModel.find({ userId, 'embedding.0': { $exists: true } })
    .select(fields + ' embedding').sort({ createdAt: -1 }).limit(500).lean() : []
  const ranked = related.map(s => ({ s, score: cosineSimilarity(vector,s.embedding) }))
    .filter(x => x.score > 0.55).sort((a,b) => b.score-a.score).slice(0,10).map(x => x.s)
  const seen = new Set<string>()
  exact.sort((a,b) => Number(pattern.test(b.title)) - Number(pattern.test(a.title)))
  const data = [...exact, ...keywords, ...ranked].flatMap((s,i) => {
    const id = String(s._id)
    if (seen.has(id)) return []
    seen.add(id)
    const text = s.cue && pattern.test(s.cue) ? s.cue : s.content || s.url || ''
    return [{ _id: id, title: s.title, source: s.source, type: s.type, tags: s.tags,
      excerpt: passage(text,q,165).excerpt, matchType: i < exact.length + keywords.length ? 'keyword' : 'semantic' }]
  }).slice(0,30)
  return NextResponse.json({ data, total: data.length })
}
