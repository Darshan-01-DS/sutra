// src/app/api/user/account/route.ts — Delete entire account
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { connectDB } from '@/lib/mongodb'
import UserModel from '@/lib/models/User'
import SignalModel from '@/lib/models/Signal'
import { DocumentChunkModel } from '@/lib/models/DocumentChunk'
import { UserUsageModel } from '@/lib/models/UserUsage'
import { ActivityModel, CollectionModel } from '@/lib/models/Collection'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function DELETE() {
  try {
    const session = await auth()
    if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    await connectDB()
    const userId = session.user.id

    const owned = await SignalModel.distinct('_id', { userId })
    await DocumentChunkModel.deleteMany({ userId })
    await ActivityModel.deleteMany({ $or: [{ userId }, { userId: { $exists: false }, signalId: { $in: owned } }] })
    await UserUsageModel.deleteMany({ userId })
    await Promise.all([
      SignalModel.deleteMany({ userId }),
      CollectionModel.deleteMany({ userId }),
      UserModel.findByIdAndDelete(userId),
    ])

    return NextResponse.json({ success: true })
  } catch (e: any) {
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 })
  }
}
