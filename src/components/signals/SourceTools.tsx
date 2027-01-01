'use client'

import { useEffect, useState } from 'react'
import type { Signal } from '@/types'

export function SourceTools({ item, onOpen, onChange }: {
  item: Signal; onOpen: (id: string) => void; onChange: (item: Signal) => void
}) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [links, setLinks] = useState<Array<Signal | null>>([])
  const path = '/api/signals/' + item._id
  useEffect(() => {
    const ac = new AbortController()
    Promise.all((item.originIds || []).map(async id => {
      const res = await fetch('/api/signals/' + id + '?preview=1', { signal: ac.signal })
      return res.ok ? res.json() : null
    })).then(setLinks).catch(() => {})
    return () => ac.abort()
  }, [item._id])
  useEffect(() => {
    if (!waiting && !['pending','working'].includes(item.processing || '')) return
    let count = 0
    const abort = new AbortController()
    const timer = setInterval(async () => {
      if (++count > 10) { clearInterval(timer); setWaiting(false); setMessage('Still saved. Check again later.'); return }
      const res = await fetch(path + '?preview=1', { signal: abort.signal }).catch(() => null)
      if (!res?.ok) return
      const next = await res.json()
      if (!abort.signal.aborted && (next.processing === 'ready' || next.processing === 'retry')) {
        clearInterval(timer)
        setWaiting(false)
        setMessage('')
        onChange(next)
      }
    }, 3000)
    return () => { clearInterval(timer); abort.abort() }
  }, [path, item.processing, waiting])

  async function process(kind: 'retry' | 'pdf') {
    setBusy(true)
    setMessage('Working…')
    try {
      const apiKey = localStorage.getItem('sutra_openai_api_key') || ''
      const provider = localStorage.getItem('sutra_ai_provider') || 'openai'
      const pdf = kind === 'pdf'
      const res = await fetch(pdf ? '/api/documents/process' : path, {
        method: pdf ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-openai-api-key': apiKey, 'x-ai-provider': provider, 'x-ai-base-url': localStorage.getItem('sutra_ai_base_url') || '', 'x-ai-model': localStorage.getItem('sutra_ai_model') || '' },
        body: JSON.stringify(pdf ? { signalId: item._id, apiKey, provider } : { retry: true }),
      })
      const result = await res.json()
      if (!res.ok) { setMessage(result.error || 'Try again later.'); return }
      if (!pdf) setWaiting(true)
      setMessage(pdf ? result.chunks + ' PDF passages indexed.' : 'Retrying. Your original is saved.')
    } catch { setMessage('Could not finish. Try again later.') }
    finally { setBusy(false) }
  }

  return <>
    {item.cue && <div className="study-extract"><div className="study-label">Why I saved this</div>{item.cue}</div>}
    {item.summary && item.summary !== item.content && <details className="brief"><summary>Summary</summary><p>{item.summary}</p></details>}
    {links.map((s,i) => s ? <button key={i} className="study-link" onClick={() => onOpen(s._id)}>[{i+1}] {s.title} ↗</button>
      : <p key={i}>[{i+1}] Source no longer available</p>)}
    {item.type === 'pdf' && <button className="study-link" disabled={busy} onClick={() => process('pdf')}>Index PDF passages for Ask AI</button>}
    {item.processing && item.processing !== 'ready' && <p className="study-note">
      {item.processing === 'retry' ? 'Source saved. No readable text was found.' : 'Your original is saved. Preparing details…'}
      {(item.processing === 'retry' || Date.now() - Date.parse(item.createdAt) > 60000) &&
        <button disabled={busy || waiting} className="study-link" onClick={() => process('retry')}>Retry</button>}
    </p>}
    {message && <p className="study-note" role="status">{message}</p>}
  </>
}
