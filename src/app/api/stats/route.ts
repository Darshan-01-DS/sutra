// src/app/api/stats/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import SignalModel from '@/lib/models/Signal'
import { ActivityModel } from '@/lib/models/Collection'
import { auth } from '@/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  await connectDB()
  const userFilter: Record<string, any> = { userId }

  const now = new Date()
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)

  const [total, thisWeek, byTypeAgg, tagsAgg, topicsAgg, recentActivity, candidatesForResuface] =
    await Promise.all([
      SignalModel.countDocuments(userFilter),
      SignalModel.countDocuments({ createdAt: { $gte: weekAgo }, ...userFilter }),
      SignalModel.aggregate([
        { $match: { userId } },
        { $group: { _id: '$type', count: { $sum: 1 } } }
      ]),
      SignalModel.aggregate([
        { $match: { userId } },
        { $unwind: '$tags' },
        { $group: { _id: '$tags', count: { $sum: 1 }, signals: { $push: '$_id' } } },
        { $sort: { count: -1 } },
        { $limit: 30 },
      ]),
      SignalModel.aggregate([
        { $match: { userId } },
        {
          $project: {
            topics: {
              $cond: {
                if: { $gt: [{ $size: { $ifNull: ['$topics', []] } }, 0] },
                then: '$topics',
                else: [{
                  $switch: {
                    branches: [
                      { case: { $eq: ['$type', 'article'] }, then: 'Reading' },
                      { case: { $eq: ['$type', 'tweet'] }, then: 'Social' },
                      { case: { $eq: ['$type', 'video'] }, then: 'Video' },
                      { case: { $eq: ['$type', 'pdf'] }, then: 'Documents' },
                      { case: { $eq: ['$type', 'image'] }, then: 'Visual' },
                      { case: { $eq: ['$type', 'note'] }, then: 'Notes' }
                    ],
                    default: 'General'
                  }
                }]
              }
            }
          }
        },
        { $unwind: '$topics' },
        { $group: { _id: '$topics', count: { $sum: 1 }, signals: { $push: '$_id' } } },
        { $sort: { count: -1 } },
        { $limit: 30 },
      ]),
      ActivityModel.find({ userId }).sort({ createdAt: -1 }).limit(20).lean(),
      SignalModel.find({
        userId, reviewHidden: { $ne: true }, $or: [
          { addedToResurface: true }, { sm2NextReviewAt: { $lte: now } },
          { sm2NextReviewAt: null, createdAt: { $lt: new Date(Date.now() - 14 * 86400000) } },
        ],
      }).select('title type createdAt cue resurfaceNote addedToResurface').sort({ addedToResurface: -1, sm2NextReviewAt: 1 }).limit(3).lean(),
    ])

  const byType: Record<string, number> = {}
  for (const row of byTypeAgg) {
    byType[row._id as string] = row.count
  }

  // Build topics array (merge manual tags and AI topics)
  const merged: Record<string, any> = Object.create(null)
  for (const t of tagsAgg) {
    merged[t._id] = { name: t._id, count: t.count, signals: t.signals.map(String) }
  }
  for (const t of topicsAgg) {
    if (!merged[t._id]) {
      merged[t._id] = { name: t._id, count: t.count, signals: t.signals.map(String) }
    } else {
      merged[t._id].count += t.count
      merged[t._id].signals = Array.from(new Set([...merged[t._id].signals, ...t.signals.map(String)]))
    }
  }

  const topics = Object.values(merged)
    .sort((a,b) => b.count - a.count)
    .slice(0, 30)
    .map(t => ({
      ...t,
      trend: t.count > 20 ? 'growing' : t.count > 5 ? 'stable' : 'shrinking',
    }))

  const resurfaceCandidates = candidatesForResuface.map(s => ({
    signal: s, reason: s.addedToResurface ? 'You chose to revisit this' : 'Ready for recall',
    daysAgo: Math.floor((now.getTime() - new Date(s.createdAt).getTime()) / 86400000),
  }))

  return NextResponse.json({
    total,
    thisWeek,
    byType,
    topics,
    recentActivity: recentActivity.map(a => ({ ...a, _id: String(a._id) })),
    resurface: resurfaceCandidates,
  })
}
