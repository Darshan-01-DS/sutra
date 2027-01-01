'use client'

import { useEffect, useState } from 'react'
import type { Signal } from '@/types'

interface Props { onOpenDrawer: (id: string) => void; onRefresh: () => void }

export function ResurfaceView({ onOpenDrawer, onRefresh }: Props) {
  const [items, setItems] = useState<Signal[]>([])
  const [round, setRound] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [reveal, setReveal] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const ac = new AbortController()
    setLoading(true)
    setError('')
    setMessage('')
    fetch('/api/resurface', { signal: ac.signal }).then(async r => {
      if (!r.ok) throw Error()
      const data = await r.json()
      if (!ac.signal.aborted) setItems(data.items)
    }).catch(() => { if (!ac.signal.aborted) setError('Could not load this review. Check your connection or sign in again.') })
      .finally(() => { if (!ac.signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [round])

  const current = items[0]
  async function rate(review: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/signals/' + current._id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ review }),
      })
      if (!res.ok) throw Error()
      const data = await res.json()
      setMessage(review === 'dismiss' ? 'Hidden from reviews. Add it back from your library anytime.' :
        'Next review on ' + new Date(data.sm2NextReviewAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + '.')
      setReveal(false)
      setItems(list => list.slice(1))
      onRefresh()
    } catch { setError('Your choice was not saved. Try again.') }
    finally { setBusy(false) }
  }

  return <section className="study" aria-labelledby="review-title">
    <div className="study-label">RESURFACE · {loading ? 'Loading' : items.length + ' left in this set'}</div>
    <h1 id="review-title">A moment to remember</h1>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !current && <div className="study-paper">
      {!error && <h2>{message ? 'Set complete' : 'Nothing due right now'}</h2>}
      <p>{message ? 'You can stop here or check for another set.' : 'Choose ↺ on a saved item to add it to your next review.'}</p>
      <button className="btn-ghost" onClick={() => setRound(n => n + 1)}>{error ? 'Try again' : 'Check for more'}</button>
    </div>}
    {!loading && current && <article className="study-paper" key={current._id}>
      <div className="study-label">{current.addedToResurface ? 'Chosen by you' : 'Due for review'} · {current.source || current.type}</div>
      <h2>{current.title}</h2>
      {(current.resurfaceNote || current.cue) && <blockquote>{current.resurfaceNote || current.cue}</blockquote>}
      <p>What idea did you want to keep? Where could you use it?</p>
      {reveal ? <>
        <div className="study-extract">{current.content?.slice(0,1200) || current.summary || 'Open the source to check what you remember.'}</div>
        <div className="study-row">
          <button className="btn-primary" disabled={busy} onClick={() => rate('remembered')}>I remembered</button>
          <button className="btn-ghost" disabled={busy} onClick={() => rate('again')}>Practice tomorrow</button>
        </div>
      </> : <button className="btn-primary" onClick={() => setReveal(true)}>Reveal passage</button>}
      <div className="study-row">
        <button className="btn-ghost" onClick={() => onOpenDrawer(current._id)}>Open source ↗</button>
        <button className="btn-ghost" disabled={busy} onClick={() => rate('snooze')}>In 3 days</button>
        <button className="btn-ghost" disabled={busy} onClick={() => rate('dismiss')}>Hide from reviews</button>
      </div>
    </article>}
  </section>
}
