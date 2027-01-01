// src/app/api/collections/collect/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import SignalModel from '@/lib/models/Signal'
import { CollectionModel } from '@/lib/models/Collection'
import { auth } from '@/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await connectDB()
  const body = await req.json().catch(() => ({}))

  const collectionId: string | undefined = body?.collectionId
  const signalIds: string[] = Array.isArray(body?.signalIds) ? body.signalIds : []
  const mode: 'add' | 'remove' = body?.mode === 'remove' ? 'remove' : 'add'

  const validId = (id: unknown) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)
  if (!validId(collectionId) || !signalIds.length || signalIds.length > 500 || !signalIds.every(validId)) {
    return NextResponse.json({ error: 'collectionId and signalIds required' }, { status: 400 })
  }

  // Verify collection ownership
  const collection = await CollectionModel.findOne({ _id: collectionId, userId: session.user.id }).lean()
  if (!collection || (collection as any).userId !== session.user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (mode === 'add') {
    if (await SignalModel.countDocuments({ _id: { $in: signalIds }, userId: session.user.id }) !== new Set(signalIds).size) {
      return NextResponse.json({ error: 'Source not found' }, { status: 404 })
    }
    await Promise.all([
      SignalModel.updateMany(
        { _id: { $in: signalIds }, userId: session.user.id },
        { $addToSet: { collectionIds: collectionId } }
      ),
      CollectionModel.updateOne(
        { _id: collectionId, userId: session.user.id },
        { $addToSet: { signalIds: { $each: signalIds } } },
      ),
    ])
  } else {
    await Promise.all([
      SignalModel.updateMany(
        { _id: { $in: signalIds }, userId: session.user.id },
        { $pull: { collectionIds: collectionId } }
      ),
      CollectionModel.updateOne(
        { _id: collectionId, userId: session.user.id },
        { $pull: { signalIds: { $in: signalIds } } },
      ),
    ])
  }

  return NextResponse.json({ success: true })
}
