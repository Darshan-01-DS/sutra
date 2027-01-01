import { after, type NextRequest } from 'next/server'
import Signal from './models/Signal'
import { autoTag, cosineSimilarity, generateSummary, getEmbeddingWithKey, scrapeUrl, type AIConfig } from './scraper'

export function options(req: NextRequest): AIConfig {
  const key = req.headers.get('x-openai-api-key')
  return key ? { key, baseUrl: req.headers.get('x-ai-base-url') || undefined, provider: req.headers.get('x-ai-provider') || 'openai', model: req.headers.get('x-ai-model') || undefined } : {}
}

export function schedule(userId: string, id: string, ai: AIConfig, manual = false) {
  after(async () => {
    const claim = new Date()
    const filter = { userId, _id: id }
    const job = await Signal.findOneAndUpdate({
      ...filter,
      ...(!manual && { processingAttempts: { $lt: 3 } }),
      $or: [
        { processing: { $in: ['pending', 'retry'] } },
        { processing: 'working', processingSince: { $lt: new Date(Date.now() - 60000) } },
      ],
    }, { $set: { processing: 'working', processingSince: claim }, $inc: { processingAttempts: 1 } },
    { new: true, timestamps: false }).lean()
    if (!job) return
    const lock = { ...filter, processing: 'working', processingSince: claim }
    try {
      const meta = job.url ? await scrapeUrl(job.url) : undefined
      const content = job.content || meta?.content || meta?.description
      const title = job.originalTitle || meta?.title || job.title
      const [summary, classification, embedding] = await Promise.all([
        generateSummary(title, content, ai), autoTag(title, content, ai),
        getEmbeddingWithKey([title, content].filter(Boolean).join('\n'), ai),
      ])
      const similar = embedding.length ? await Signal.find({
        userId, _id: { $ne: job._id }, 'embedding.0': { $exists: true },
      }).select('embedding').sort({ createdAt: -1 }).limit(500).lean() : []
      const relatedIds = similar.map(s => ({ id: s._id, score: cosineSimilarity(embedding, s.embedding) }))
        .filter(s => s.score > 0.75).sort((a,b) => b.score - a.score).slice(0,5).map(s => s.id)
      const changes = {
        title: title.slice(0, 500), content, summary, embedding, relatedIds, topics: classification.topics,
        ...(meta && { type: job.type === 'link' ? meta.type : job.type, thumbnail: meta.thumbnail, duration: meta.duration, readTime: meta.readTime }),
        processing: !content && job.url && !['image','video','pdf'].includes(job.type) ? 'retry' : 'ready',
      }
      // Editing a source invalidates the claim. Never overwrite a concurrent edit.
      await Signal.updateOne(lock, { $set: changes, $addToSet: { tags: { $each: classification.tags } } })
    } catch {
      await Signal.updateOne(lock, { $set: { processing: 'retry' } })
    }
  })
}
