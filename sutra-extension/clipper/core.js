export const ORIGIN = 'https://sutra-three.vercel.app'

export function publicUrl(raw) {
  try {
    const u = new URL(raw)
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return ''
    if (u.origin === ORIGIN && /^\/api\/auth(\/|$)/.test(u.pathname)) return ''
    if (Array.from(u.searchParams.keys()).some(k => /^(access_token|refresh_token|token|code|id_token|api_key|password|signature|x-amz-signature)$/i.test(k))) return ''
    u.hash = ''
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid|msclkid)$/i.test(k)) u.searchParams.delete(k)
    }
    return u.href
  } catch { return '' }
}

export function makeBody({mode, url, title, content, includeSource, tags, collection, cue}) {
  const link = publicUrl(url)
  const name = title.trim()
  const body = {
    tags: Array.from(new Set(tags.split(',').map(t => t.trim().replace(/^#+/, '').trim().toLowerCase()).filter(Boolean))),
    ...(cue?.trim() ? {cue: cue.trim()} : {}),
    collectionIds: collection ? [collection] : []
  }
  if (mode === 'page') {
    if (!link) throw new Error('Open an HTTP or HTTPS page or save a note instead.')
    return { ...body, title: name || new URL(link).hostname, url: link }
  }
  if (mode !== 'note' || !content.trim()) throw new Error('Write a note or select some text first.')
  // Keep the source in the quote so it stays portable on export.
  const source = includeSource && link ? '\n\nSource: ' + link : ''
  return { ...body, type: 'note', title: name || content.trim().split('\n')[0].slice(0,80),
    content: content.trim() + source }
}

export async function api(path, body) {
  const response = await fetch(ORIGIN + path, {
    credentials: 'include', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(body ? 20000 : 10000),
    ...(body ? {method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)} : {})
  })
  if (response.status === 401 || response.status === 403) throw new Error('Sign in to Sutra and reopen the clipper.')
  if (!response.ok) throw new Error(body ? 'Save unconfirmed. Check your dashboard before retrying.' : 'Sutra is unavailable. Please try again.')
  return response.json()
}

export async function session() {
  const result = await api('/api/auth/session')
  return result?.user?.id && result.user.email ? result.user : null
}
