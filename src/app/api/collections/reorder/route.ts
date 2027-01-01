// src/app/api/collections/reorder/route.ts
import { auth } from '@/auth'
import { NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import { CollectionModel } from '@/lib/models/Collection'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function PATCH(req: Request) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await connectDB()
  const body = await req.json().catch(() => ({}))
  const orderedIds: string[] = Array.isArray(body?.orderedIds) ? body.orderedIds : []

  if (!orderedIds.length || orderedIds.length > 500 || !orderedIds.every(id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id))) {
    return NextResponse.json({ error: 'orderedIds required' }, { status: 400 })
  }

  if (await CollectionModel.countDocuments({ userId, _id: { $in: orderedIds } }) !== orderedIds.length) {
    return NextResponse.json({ error: 'Collection not found' }, { status: 404 })
  }

  await Promise.all(
    orderedIds.map((id, idx) =>
      CollectionModel.updateOne({ _id: id, userId }, { $set: { sortIndex: idx } })
    )
  )

  return NextResponse.json({ success: true })
}

