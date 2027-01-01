// src/app/api/graph/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import SignalModel from '@/lib/models/Signal'
import { computeSimilarity } from '@/lib/similarity'
import { auth } from '@/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  await connectDB()

  const focusId = req.nextUrl.searchParams.get('focusId')

  const filter: Record<string, any> = {}
  filter.userId = userId

  // Fetch recent 100 signals with embeddings
  const signals = await SignalModel.find(
    filter,
    { _id: 1, title: 1, type: 1, tags: 1, topics: 1, source: 1, embedding: 1 }
  ).sort({ createdAt: -1 }).limit(100).lean()

  // Build nodes
  const nodes = signals.map(s => {
    const rawTitle = (s.title && !String(s.title).startsWith('http'))
      ? String(s.title)
      : (s.source || 'Untitled')
    const truncated = rawTitle.slice(0, 25) + (rawTitle.length > 25 ? '…' : '')
    return {
      id:     String(s._id),
      title:  truncated,
      type:   s.type,
      tags:   s.tags || [],
      topics: s.topics || [],
    }
  })

  // Build edges using the similarity engine
  const edges: {source:string; target:string; strength:string; score:number; reasons:string[]}[] = []
  const seen = new Set<string>()

  for (let i = 0; i < signals.length; i++) {
    for (let j = i + 1; j < signals.length; j++) {
      const sim = computeSimilarity(signals[i] as any, signals[j] as any)
      if (!sim) continue

      const key = [sim.signalA, sim.signalB].sort().join('|')
      if (seen.has(key)) continue
      seen.add(key)

      edges.push({
        source:   sim.signalA,
        target:   sim.signalB,
        strength: sim.strength,
        score:    parseFloat(sim.score.toFixed(3)),
        reasons:  sim.reasons,
      })
    }
  }

  return NextResponse.json({ nodes, edges, focusId })
}
