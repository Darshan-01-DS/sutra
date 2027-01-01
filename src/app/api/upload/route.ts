import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import SignalModel from '@/lib/models/Signal'
import { ActivityModel, CollectionModel } from '@/lib/models/Collection'
import { uploadToImageKit } from '@/lib/imagekit'
import { sanitizeExtractedText } from '@/lib/scraper'
import { options, schedule } from '@/lib/enrich'
import { SignalType } from '@/types'
import { initialSM2State } from '@/lib/sm2'
import { auth } from '@/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function detectSignalType(mimeType: string, fileName: string): SignalType {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType === 'application/pdf' || fileName.endsWith('.pdf')) return 'pdf'
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('text/')) return 'note'
  return 'link'
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function toBase64DataUri(buffer: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${buffer.toString('base64')}`
}

async function extractFileContent(file: File, buffer: Buffer, notes?: string | null): Promise<string | undefined> {
  try {
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const pdfParse = require('pdf-parse')
      const parseFn = pdfParse.default || pdfParse
      const pdfData = await parseFn(buffer, { max: 0 })
      const text = sanitizeExtractedText(String(pdfData.text ?? ''), 12000)
      if (text) return text
    }

    if (file.type.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(file.name)) {
      const text = sanitizeExtractedText(buffer.toString('utf8'), 12000)
      if (text) return text
    }
  } catch (error: any) {
    console.warn('File content extraction failed:', error.message)
  }

  if (notes?.trim()) return notes.trim()
  return `Uploaded ${file.name} (${formatSize(file.size)})`
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    const userId = session?.user?.id
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await connectDB()
    const formData = await req.formData()
    const file = formData.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'File too large (max 10MB)' }, { status: 400 })

    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    let fileUrl = ''
    let fileId = ''
    let thumbnailUrl = ''

    try {
      const uploaded = await uploadToImageKit(buffer, file.name)
      fileUrl = uploaded.url
      fileId = uploaded.fileId
      thumbnailUrl = uploaded.thumbnailUrl
    } catch (uploadErr: any) {
      console.warn('ImageKit upload failed, using Base64 fallback:', uploadErr.message)
      if (file.size > 5 * 1024 * 1024) {
        return NextResponse.json({ error: 'File too large for fallback storage (max 5MB without ImageKit)' }, { status: 400 })
      }
      fileUrl = toBase64DataUri(buffer, file.type)
      fileId = `local_${Date.now()}`
      thumbnailUrl = file.type.startsWith('image/') ? fileUrl : ''
    }

    const signalType = detectSignalType(file.type, file.name)
    const notes = formData.get('notes') as string | null
    const collectionIds = formData.getAll('collectionIds').map(String)
    const tags = formData.getAll('tags').map(String).slice(0,60)
    if (collectionIds.length && (!collectionIds.every(id => /^[a-f\d]{24}$/i.test(id)) ||
        await CollectionModel.countDocuments({ userId, _id: { $in: collectionIds } }) !== collectionIds.length)) {
      return NextResponse.json({ error: 'Collection unavailable' }, { status: 404 })
    }

    const extractedContent = await extractFileContent(file, buffer, notes)
    const rawContent = sanitizeExtractedText([
      extractedContent?.trim(),
      notes?.trim() && extractedContent?.trim() !== notes.trim() ? `User notes: ${notes.trim()}` : undefined,
    ].filter(Boolean).join('\n\n'), 12000) ?? `Uploaded ${file.name}`

    const signal = await SignalModel.create({
      userId, type: signalType, title: file.name, content: rawContent, source: 'upload',
      thumbnail: signalType === 'image' ? thumbnailUrl : undefined, fileUrl, fileId, fileSize: file.size,
      tags, collectionIds, processing: 'pending', sm2NextReviewAt: initialSM2State().nextReviewAt,
    })
    if (collectionIds.length) await CollectionModel.updateMany(
      { _id: { $in: collectionIds }, userId }, { $addToSet: { signalIds: signal._id } }
    )
    await ActivityModel.create({
      userId, type: 'saved', message: 'Uploaded ' + file.name.slice(0,50),
      signalId: signal._id, signalTitle: signal.title, color: '#6BCB77',
    }).catch(() => undefined)
    schedule(userId, String(signal._id), options(req))
    return NextResponse.json({ ...signal.toJSON(), _id: String(signal._id) }, { status: 201 })
  } catch (e: any) {
    console.error('Upload error:', e)
    return NextResponse.json(
      { error: 'Failed to upload file' },
      { status: 500 }
    )
  }
}