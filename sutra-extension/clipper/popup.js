import {ORIGIN, api, session, publicUrl, makeBody} from './core.js'

const $ = id => document.getElementById(id)
const store = chrome.storage.session
const open = path => chrome.tabs.create({url: ORIGIN + path})
$('login').onclick = () => open('/login')
$('view').onclick = $('dashboard').onclick = () => open('/dashboard')
$('refresh').onclick = $('another').onclick = () => location.reload()
if (/Mac/.test(navigator.platform)) $('keys').textContent = '⌘ ↵'

let tabId, owner, url, mode, locked = false
let requestId = crypto.randomUUID()
let previous = ''
let duplicate = false
const draftKey = () => 'draft:' + tabId
function values() {
  return {mode, url, title:$('title').value, content:$('note').value, cue:$('cue').value,
    includeSource:$('include').checked, tags:$('tags').value, collection:$('collection').value}
}
async function remember() {
  if (!owner || !$('keep').checked || mode !== 'note') return
  await store.set({[draftKey()]: {owner, draft:values(), requestId, previous, expires:Date.now()+1800000}})
}
$('capture').addEventListener('input', () => {
  if ($('keep').checked) { $('discard').hidden = false; void remember() }
})
$('keep').onchange = () => {
  if (!$('keep').checked) { void store.remove(draftKey()); $('discard').hidden = true }
}
$('discard').onclick = async () => {
  await store.remove(draftKey())
  $('keep').checked = false
  $('discard').hidden = true
  feedback('Local draft removed. The editor stays open.', true)
}
const titles = {page:'', note:''}
function show(id) {
  for (const panel of ['gate','capture','success']) $(panel).hidden = id !== panel
}
function setMode(next) {
  if (mode) titles[mode] = $('title').value
  mode = next
  const note = mode === 'note'
  $('pageMode').setAttribute('aria-pressed', String(!note))
  $('noteMode').setAttribute('aria-pressed', String(note))
  $('noteGroup').hidden = !note
  $('draftOption').hidden = !note
  $('duplicate').hidden = note || !duplicate
  $('note').required = note
  $('sourceCheck').hidden = !url
  $('source').hidden = !url || (note && !$('include').checked)
  $('title').value = titles[mode]
  $('title').placeholder = note ? 'Use the first line of your note' : 'Page title'
  $('submitText').textContent = note ? 'Save note' : 'Save page'
}
$('pageMode').onclick = () => setMode('page')
$('noteMode').onclick = () => setMode('note')
$('include').onchange = () => { $('source').hidden = !$('include').checked }

function feedback(message, pending = false) {
  $('feedback').textContent = message
  $('feedback').className = pending ? 'pending' : ''
  $('feedback').hidden = !message
}
function lock(value) {
  locked = value
  for (const field of $('capture').elements) field.disabled = value
  $('pageMode').disabled = value || !url
  $('keys').hidden = value
}
async function renderJob(job) {
  const key = 'job:' + tabId
  if (!job || job.owner !== owner) return
  if (job.state === 'pending' && Date.now() - job.at < 55000) {
    lock(true)
    feedback('Saving… You can close this popup.', true)
    return
  }
  lock(false)
  if (job.state === 'done') {
    if (job.savedId) $('view').onclick = () => open('/dashboard?open=' + encodeURIComponent(job.savedId))
    show('success')
  } else {
    feedback(job.state === 'pending' ? 'Save unconfirmed. Check your dashboard before retrying.' : job.message)
  }
  await store.remove(key)
  await chrome.action.setBadgeText({tabId, text:''})
}

async function start() {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true})
  tabId = tab.id
  const clipKey = 'clip:' + tabId
  const jobKey = 'job:' + tabId
  const user = await session()
  if (!user) {
    $('headline').textContent = 'Connect your Sutra account'
    $('description').textContent = 'Sign in with Google or email in this browser. Then reopen the clipper on the page you want to save.'
    $('login').hidden = $('refresh').hidden = false
    return
  }
  owner = user.id
  $('who').textContent = user.email
  $('account').hidden = false
  const saved = await store.get([clipKey,jobKey])
  const clip = saved[clipKey]
  const fresh = clip && clip.page === publicUrl(tab.url) && Date.now() - clip.at < 300000
  url = fresh ? clip.url : publicUrl(tab.url)
  if (clip) await store.remove(clipKey)
  if (url) {
    const parsed = new URL(url)
    $('domain').textContent = parsed.hostname
    $('url').textContent = url
    $('url').title = url
    titles.page = (fresh ? clip.title : tab.title) || parsed.hostname
  }
  if (fresh && clip.selection) {
    $('note').value = clip.content
    $('include').checked = Boolean(url)
    titles.note = clip.title
  }
  setMode((fresh && clip.selection) || !url ? 'note' : 'page')
  const local = (await store.get(draftKey()))[draftKey()]
  if (local && (local.expires < Date.now() || local.owner !== owner)) await store.remove(draftKey())
  else if (local && !fresh && local.draft.url === url) {
    setMode('note')
    for (const key of ['title','cue','tags']) $(key).value = local.draft[key]
    $('note').value = local.draft.content
    $('include').checked = local.draft.includeSource
    $('source').hidden = !$('include').checked || !url
    $('keep').checked = true
    $('discard').hidden = false
    requestId = local.requestId
    previous = local.previous
    feedback('Local draft restored. Check it before saving.', true)
  }
  lock(false)
  show('capture')
  if (url && mode === 'page') {
    api('/api/signals?limit=1&url=' + encodeURIComponent(url)).then(data => {
      duplicate = !!data?.data?.length
      $('duplicate').hidden = mode !== 'page' || !duplicate
    }).catch(() => {})
  }
  if (!url) feedback('This page can’t be clipped. You can still write a note.')
  const job = (await store.get(jobKey))[jobKey]
  if (job?.owner === owner && (job.state === 'pending' || (!fresh && Date.now() - job.at < 60000))) {
    lock(true)
    await renderJob(job)
  } else {
    await chrome.action.setBadgeText({tabId,text:''})
    if (job) await store.remove(jobKey)
  }
  try {
    const items = await api('/api/collections')
    for (const item of items) {
      if (item._id && item.name) $('collection').add(new Option(item.name, item._id))
    }
    if ($('keep').checked && local?.draft.collection) $('collection').value = local.draft.collection
  } catch { $('collectionWarning').hidden = false }
}
chrome.storage.onChanged.addListener((changes, area) => {
  const job = changes['job:' + tabId]?.newValue
  if (area === 'session' && job && locked && job.state !== 'pending') void renderJob(job)
})

$('capture').onsubmit = async e => {
  e.preventDefault()
  if (locked || !owner) return
  if (mode === 'page' && duplicate && !$('anotherCopy').checked) {
    feedback('This link is in your library. Check the box to save a separate copy.')
    return
  }
  const draft = values()
  const fingerprint = JSON.stringify(draft)
  if (previous && previous !== fingerprint) requestId = crypto.randomUUID()
  previous = fingerprint
  try { makeBody(draft) } catch (err) { feedback(err.message); return }
  lock(true)
  feedback('Saving… You can close this popup.', true)
  try {
    await remember()
    const result = await chrome.runtime.sendMessage({type:'save', tabId, owner, draft, requestId})
    if (locked) await renderJob({...result,owner})
  } catch {
    lock(false)
    feedback('Save unconfirmed. Check the dashboard before retrying.')
  }
}
document.addEventListener('keydown', e => {
  if (!e.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter' && !$('capture').hidden && !locked) {
    e.preventDefault()
    $('capture').requestSubmit()
  }
})
start().catch(() => {
  show('gate')
  $('headline').textContent = 'Can’t reach Sutra'
  $('description').textContent = 'Check your connection and allow the extension to access sutra-three.vercel.app.'
  $('refresh').hidden = false
})
