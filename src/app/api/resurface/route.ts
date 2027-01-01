import { NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import SignalModel from '@/lib/models/Signal'
import { auth } from '@/auth'

export const dynamic = 'force-dynamic'
export async function GET() {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Sign in again' }, { status: 401 })
  await connectDB()
  const items = await SignalModel.find({
    userId, reviewHidden: { $ne: true },
    $or: [
      { addedToResurface: true },
      { sm2NextReviewAt: { $lte: new Date() } },
      { sm2NextReviewAt: null, createdAt: { $lt: new Date(Date.now() - 14 * 86400000) } },
    ],
  }).sort({ addedToResurface: -1, resurfaceAt: 1, sm2NextReviewAt: 1 }).limit(3)
    .select('title cue type content summary source resurfaceNote addedToResurface sm2Repetitions createdAt').lean()
  return NextResponse.json({ items })
}
