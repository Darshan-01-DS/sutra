import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import SignalModel from '@/lib/models/Signal'
import { ActivityModel, CollectionModel } from '@/lib/models/Collection'
import { DocumentChunkModel } from '@/lib/models/DocumentChunk'
import { deleteFromImageKit } from '@/lib/imagekit'
import { connectDB } from '@/lib/mongodb'
import { options, schedule } from '@/lib/enrich'
import { sm2Review } from '@/lib/sm2'
import { z } from 'zod'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }
const missing = () => NextResponse.json({ error: 'Source unavailable' }, { status: 404 })

async function scope(ctx: Params) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Sign in again' }, { status: 401 })
  const { id } = await ctx.params
  if (!/^[a-f\d]{24}$/i.test(id)) return missing()
  await connectDB()
  return { userId, _id: id }
}

export async function GET(req: NextRequest, ctx: Params) {
  const filter = await scope(ctx)
  if (filter instanceof Response) return filter
  const signal = req.nextUrl.searchParams.get('preview') === '1'
    ? await SignalModel.findOne(filter).select('-embedding').lean()
    : await SignalModel.findOneAndUpdate(filter, { $inc: { viewCount: 1 }, $set: { lastViewedAt: new Date() } },
        { new: true }).select('-embedding').lean()
  if (!signal) return missing()
  return NextResponse.json(signal)
}

const patch = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  content: z.string().max(160000).optional(),
  cue: z.string().max(300).optional(),
  tags: z.array(z.string().max(100)).max(100).optional(),
  topics: z.array(z.string().max(100)).max(100).optional(),
  isFavorite: z.boolean().optional(),
  highlights: z.array(z.object({ text: z.string(), note: z.string().optional(), color: z.string().optional(), position: z.number().optional() })).optional(),
  addedToResurface: z.boolean().optional(),
  resurfaceNote: z.string().max(300).optional(),
  review: z.enum(['again', 'remembered', 'snooze', 'dismiss']).optional(),
  retry: z.boolean().optional(),
})
export async function PATCH(req: NextRequest, ctx: Params) {
  const filter = await scope(ctx)
  if (filter instanceof Response) return filter
  const parsed = patch.safeParse(await req.json().catch(() => null))
  if (!parsed.success || !Object.keys(parsed.data).length) return NextResponse.json({ error: 'Invalid edit' }, { status: 400 })
  const { review, retry, ...changes } = parsed.data
  const update: Record<string, unknown> = { ...changes }
  if (retry) {
    const job = await SignalModel.findOne(filter).select('processing processingSince').lean()
    if (!job) return missing()
    if (!job.processing || job.processing === 'ready' || (job.processing === 'working' && Date.now() - Number(job.processingSince) < 60000)) {
      return NextResponse.json({ error: 'Refresh the source before retrying.' }, { status: 409 })
    }
    schedule(filter.userId, filter._id, options(req), true)
    return NextResponse.json({ queued: true }, { status: 202 })
  }
  if (changes.content !== undefined || changes.title !== undefined) {
    Object.assign(update, { processing: 'ready', embedding: [], summary: '', relatedIds: [] })
    await DocumentChunkModel.deleteMany({ userId: filter.userId, signalId: filter._id })
  }
  if (changes.addedToResurface) Object.assign(update, { resurfaceAt: new Date(), reviewHidden: false })
  if (review) {
    const item = await SignalModel.findOne(filter).lean()
    if (!item) return missing()
    update.reviewHidden = review === 'dismiss'
    update.addedToResurface = false
    if (review === 'snooze') {
      update.sm2NextReviewAt = new Date(Date.now() + 3 * 86400000)
    } else if (review !== 'dismiss') {
      const next = sm2Review({
        easeFactor: item.sm2EaseFactor ?? 2.5, interval: item.sm2Interval ?? 1,
        repetitions: item.sm2Repetitions ?? 0, nextReviewAt: item.sm2NextReviewAt || new Date(),
      }, review === 'again' ? 1 : 4)
      Object.assign(update, { sm2NextReviewAt: next.nextReviewAt, sm2EaseFactor: next.easeFactor,
        sm2Interval: next.interval, sm2Repetitions: next.repetitions, resurfacedAt: new Date() })
    }
  }
  const signal = await SignalModel.findOneAndUpdate(filter, { $set: update }, { new: true, runValidators: true }).select('-embedding').lean()
  if (!signal) return missing()
  return NextResponse.json(signal)
}

export async function DELETE(_req: NextRequest, ctx: Params) {
  const filter = await scope(ctx)
  if (filter instanceof Response) return filter
  const { userId, _id: signalId } = filter
  const signal = await SignalModel.findOne(filter).lean()
  if (!signal) return missing()
  await Promise.all([
    DocumentChunkModel.deleteMany({ userId, signalId }),
    ActivityModel.deleteMany({ signalId, $or: [{ userId }, { userId: { $exists: false } }] }),
    CollectionModel.updateMany({ userId, signalIds: signalId }, { $pull: { signalIds: signalId } }),
    SignalModel.updateMany({ userId, relatedIds: signalId }, { $pull: { relatedIds: signalId } }),
  ])
  await SignalModel.deleteOne(filter)
  if (signal.fileId && !signal.fileId.startsWith('local_')) await deleteFromImageKit(signal.fileId)
  return NextResponse.json({ success: true })
}
