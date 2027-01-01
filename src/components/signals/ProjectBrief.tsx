'use client'

import { useRef, useState } from 'react'
import type { Signal } from '@/types'

type Source = Pick<Signal, '_id' | 'title'> & { excerpt?: string; page?: number }

export function ProjectBrief({ items, collectionId, onOpen, onSaved }: {
  items: Signal[]; collectionId: string; onOpen: (id: string) => void; onSaved: (item: Signal) => void
}) {
  const [ids, select] = useState<string[]>([])
  const [question, ask] = useState('')
  const [sources, show] = useState<Source[]>([])
  const [draft, write] = useState('')
  const [notice, tell] = useState('')
  const [busy, wait] = useState(false)
  const [saved, mark] = useState('')
  const request = useRef({ body: '', id: '' })

  function citations(rows: Source[]) {
    return rows.map((s,i) => '[' + (i+1) + '] ' + s.title + (s.page ? ' · p. ' + s.page : '') +
      (s.excerpt ? '\n> ' + s.excerpt.replace(/\n/g, '\n> ') : '')).join('\n\n')
  }
  async function start(withAI: boolean) {
    tell('')
    wait(true)
    try {
      let evidence: Source[] = ids.map(id => {
        const source = items.find(item => item._id === id)!
        return { _id: id, title: source.title, excerpt: source.content?.slice(0,450) }
      })
      let text = '## Decision\n\n\n## Evidence and disagreements\n\n\n## Open questions\n'
      if (withAI) {
        const headers: Record<string,string> = { 'Content-Type': 'application/json' }
        const key = localStorage.getItem('sutra_openai_api_key')
        if (key) {
          headers['x-openai-api-key'] = key
          headers['x-ai-provider'] = localStorage.getItem('sutra_ai_provider') || 'openai'
          headers['x-ai-base-url'] = localStorage.getItem('sutra_ai_base_url') || ''
          headers['x-ai-model'] = localStorage.getItem('sutra_ai_model') || ''
        }
        const res = await fetch('/api/ask', { method: 'POST', headers, body: JSON.stringify({ question, ids, collectionId }) })
        const data = await res.json()
        if (!res.ok) throw Error(data.error || 'Try the manual draft.')
        evidence = data.sources
        if (data.fallback) tell(data.answer + ' You can still write the brief.')
        else { text = data.answer; tell('AI draft · Check each claim against its passage before saving.') }
      }
      show(evidence)
      write(text)
    } catch (e) { tell(e instanceof Error ? e.message : 'Could not draft. Try the manual option.') }
    finally { wait(false) }
  }
  const markdown = '# ' + question.trim() + '\n\n' + draft.trim() + '\n\n## Sources\n\n' + citations(sources)
  async function save() {
    wait(true)
    try {
      const body = JSON.stringify({ title: question.trim(), content: markdown, type: 'note', tags: ['project-brief'], originIds: ids, collectionIds: [collectionId] })
      if (request.current.body !== body) request.current = { body, id: crypto.randomUUID() }
      const res = await fetch('/api/signals', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...JSON.parse(body), requestId: request.current.id }) })
      const result = await res.json()
      if (!res.ok) throw Error(result.error)
      onSaved(result)
      mark(result._id)
      tell('Saved to this collection. You can edit the note in your library.')
    } catch { tell('Could not confirm the save. Your draft is still here.') }
    finally { wait(false) }
  }
  return <details className="brief">
    <summary>Create a project brief <span>2–5 sources</span></summary>
    <p>Bring related passages together around one question.</p>
    <fieldset disabled={busy || !!sources.length}>
      <input className="study-cue" aria-label="Project question" maxLength={250} placeholder="What decision are you working on?" value={question} onChange={e => ask(e.target.value)} />
      <div className="brief-items">
        {items.map(s => <label key={s._id}>
          <input type="checkbox" checked={ids.includes(s._id)} disabled={ids.length >= 5 && !ids.includes(s._id)}
            onChange={e => select(e.target.checked ? [...ids,s._id] : ids.filter(id => id !== s._id))} />
          {s.title}
        </label>)}
      </div>
      {!sources.length && <div className="study-row">
        <button className="btn-primary" disabled={ids.length < 2 || !question.trim()} onClick={() => start(true)}>Draft with AI</button>
        <button className="btn-ghost" disabled={ids.length < 2 || !question.trim()} onClick={() => start(false)}>Write myself</button>
      </div>}
    </fieldset>
    <p role="status">{busy ? 'Working…' : notice}</p>
    {!!sources.length && <>
      <textarea aria-label="Edit your brief" value={draft} rows={9} disabled={busy || !!saved} onChange={e => write(e.target.value)} />
      {sources.map((s,i) => <div key={s._id}>
        <button className="study-link" onClick={() => onOpen(s._id)}>[{i+1}] {s.title}{s.page ? ' · p. ' + s.page : ''} ↗</button>
        <blockquote>{s.excerpt || 'Open this source to check it.'}</blockquote>
      </div>)}
      <div className="study-row">
        {saved ? <button className="btn-primary" onClick={() => onOpen(saved)}>Open saved brief</button> :
          <button className="btn-primary" disabled={busy || !draft.trim()} onClick={save}>Save as note</button>}
        <button className="btn-ghost" onClick={async () => {
          try { await navigator.clipboard.writeText(markdown); tell('Markdown copied.') } catch { tell('Copy unavailable. Select the draft to copy it.') }
        }}>Copy Markdown</button>
        <button className="btn-ghost" disabled={busy} onClick={() => {
          if (!saved && !confirm('Discard this draft?')) return
          show([]); write(''); mark(''); select([]); ask(''); tell(''); request.current.body = ''
        }}>{saved ? 'New brief' : 'Discard draft'}</button>
      </div>
    </>}
  </details>
}
