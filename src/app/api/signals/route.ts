import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { connectDB } from '@/lib/mongodb'
import { ActivityModel, CollectionModel } from '@/lib/models/Collection'
import SignalModel from '@/lib/models/Signal'
import { SignalType } from '@/types'
import { options, schedule } from '@/lib/enrich'
import { webAddress } from '@/lib/publicResource'
import { createHash } from 'node:crypto'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const input = z.object({
  url: z.string().trim().max(4000).optional(),
  title: z.string().trim().max(500).optional(),
  content: z.string().trim().max(160000).optional(),
  cue: z.string().trim().max(300).optional(),
  type: z.enum(['note','link','article','tweet','pdf','image','video']).optional(),
  tags: z.array(z.string().max(100)).max(60).default([]),
  collectionIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(100).default([]),
  originIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(5).default([]),
  requestId: z.string().uuid().optional(),
  expectedOwner: z.string().optional(),
})
function normalizeUserTags(tags: string[] | undefined): string[] {
  if (!Array.isArray(tags)) {
    return []
  }

  return tags
    .map((tag) => tag.replace(/^#+/, '').trim().toLowerCase())
    .filter(Boolean)
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await connectDB()
    const { searchParams } = req.nextUrl
    const page = Math.max(1, parseInt(searchParams.get('page') || '') || 1)
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') || '') || 24))
    const type = searchParams.get('type') as SignalType | null
    const tag = searchParams.get('tag')
    const topic = searchParams.get('topic')
    const collectionId = searchParams.get('collectionId')
    const favorite = searchParams.get('favorite')
    const sort = searchParams.get('sort') ?? 'newest'
    const url = searchParams.get('url')?.trim()

    const filter: Record<string, unknown> = { userId: session.user.id }
    if (type) filter.type = type
    if (url) filter.url = url
    if (topic) filter.topics = { $in: [topic] }
    if (collectionId) filter.collectionIds = collectionId
    if (favorite === 'true') filter.isFavorite = true

    if (tag) {
      const cleanTag = tag.replace(/^#+/, '').toLowerCase().trim()
      filter.$or = [{ tags: cleanTag }, { topics: cleanTag }]
    }

    const sortMap: Record<string, Record<string, 1 | -1>> = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      viewed: { viewCount: -1 },
      favorites: { isFavorite: -1, createdAt: -1 },
    }

    const [data, total] = await Promise.all([
      SignalModel.find(filter)
        .select('-embedding')
        .sort({ ...(sortMap[sort] ?? sortMap.newest), _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SignalModel.countDocuments(filter),
    ])

    return NextResponse.json({
      data: data.map((signal) => ({ ...signal, _id: String(signal._id) })),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    })

  } catch {
    return NextResponse.json({ error: 'Library temporarily unavailable.' }, { status: 503 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    const userId = session?.user?.id
    if (!userId) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    const parsed = input.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Check your link, note length and tags.' }, { status: 400 })
    const body = parsed.data
    const { url, content, title, cue, requestId, expectedOwner } = body
    if (expectedOwner && expectedOwner !== userId) return NextResponse.json({ error: 'Account changed. Reopen Sutra.' }, { status: 409 })
    if (!url && !content) return NextResponse.json({ error: 'Enter a link or note.' }, { status: 400 })
    let source = 'note'
    if (url) {
      try { source = webAddress(url).hostname }
      catch { return NextResponse.json({ error: 'Enter a public http or https link.' }, { status: 400 }) }
    }
    await connectDB()
    const collectionIds = Array.from(new Set(body.collectionIds))
    const originIds = Array.from(new Set(body.originIds))
    if ((collectionIds.length && await CollectionModel.countDocuments({ userId, _id: { $in: collectionIds } }) !== collectionIds.length) ||
        (originIds.length && await SignalModel.countDocuments({ userId, _id: { $in: originIds } }) !== originIds.length)) {
      return NextResponse.json({ error: 'A source or collection is unavailable.' }, { status: 404 })
    }

    const captureHash = createHash('sha256').update(JSON.stringify(body)).digest('hex')
    const fields = {
      userId, url, content, source, cue, collectionIds, originIds,
      title: title || (url ? source : content!.slice(0,80)), originalTitle: title || undefined,
      tags: Array.from(new Set(normalizeUserTags(body.tags))), type: body.type || (url ? 'link' : 'note'),
      processing: 'pending', sm2NextReviewAt: new Date(Date.now() + 86400000),
      ...(requestId && { captureKey: requestId, captureHash }),
    }
    let created = true
    const create = async () => {
      try { return await SignalModel.create(fields) }
      catch (e: any) {
        if (e.code !== 11000 || !requestId) throw e
        created = false
        return SignalModel.findOne({ userId, captureKey: requestId, captureHash })
      }
    }
    const signal = await create()
    if (!signal) return NextResponse.json({ error: 'This request already saved a different note.' }, { status: 409 })
    if (collectionIds.length) await CollectionModel.updateMany(
      { userId, _id: { $in: collectionIds } }, { $addToSet: { signalIds: signal._id } }
    )
    if (created) await ActivityModel.create({
      userId, type: 'saved', message: 'Saved “' + signal.title.slice(0,60) + '”',
      signalId: signal._id, signalTitle: signal.title, color: '#C9A96E',
    }).catch(() => undefined)
    if (signal.processing === 'pending') schedule(userId, String(signal._id), options(req))
    const result = signal.toObject()
    delete result.captureHash
    delete result.captureKey
    return NextResponse.json({ ...result, embedding: undefined, replayed: !created }, { status: created ? 201 : 200 })
  } catch {
    return NextResponse.json({ error: 'Save unconfirmed. Keep your draft and try again.' }, { status: 503 })
  }
}
