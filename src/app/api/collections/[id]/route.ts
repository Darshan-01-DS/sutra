// src/app/api/collections/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import { CollectionModel } from '@/lib/models/Collection'
import SignalModel from '@/lib/models/Signal'
import { auth } from '@/auth'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params: pending }: Params) {
  const params = await pending
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await connectDB()
  if (!/^[a-f\d]{24}$/i.test(params.id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const collection = await CollectionModel.findOne({ _id: params.id, userId: session.user.id }).lean()
  if (!collection) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const { name, description, color, icon } = body

  const updated = await CollectionModel.findOneAndUpdate(
    { _id: params.id, userId: session.user.id },
    { $set: { name, description, color, icon } },
    { new: true, lean: true }
  )

  return NextResponse.json({ ...updated, _id: String((updated as any)._id) })
}

export async function DELETE(_req: NextRequest, { params: pending }: Params) {
  const params = await pending
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await connectDB()
  if (!/^[a-f\d]{24}$/i.test(params.id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const collection = await CollectionModel.findOne({ _id: params.id, userId: session.user.id }).lean()
  if (!collection) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Remove this collection from all signals' collectionIds
  await SignalModel.updateMany(
    { userId: session.user.id, collectionIds: params.id },
    { $pull: { collectionIds: params.id } }
  )

  await CollectionModel.deleteOne({ _id: params.id, userId: session.user.id })
  return NextResponse.json({ success: true })
}
