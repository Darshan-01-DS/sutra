import {api, session, publicUrl, makeBody} from './core.js'

const store = chrome.storage.session
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const [id, title] of [['page','Save page to Sutra'],['link','Save link to Sutra'],['selection','Clip selection to Sutra']]) {
      chrome.contextMenus.create({id, title, contexts:[id], documentUrlPatterns:['http://*/*','https://*/*']})
    }
  })
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab?.id == null) return
  const link = info.menuItemId === 'link'
  const selection = info.menuItemId === 'selection'
  const capture = {
    url: publicUrl(link ? info.linkUrl : info.pageUrl),
    title: link ? '' : tab.title || '',
    content: selection ? info.selectionText || '' : '',
    selection, page: publicUrl(tab.url), at: Date.now()
  }
  await store.set({['clip:' + tab.id]: capture})
  try { await chrome.action.openPopup({windowId:tab.windowId}) }
  catch { await chrome.action.setBadgeText({tabId:tab.id, text:'+'}) }
})

chrome.tabs.onRemoved.addListener(id => store.remove(['clip:'+id, 'job:'+id, 'draft:'+id]))
const busy = new Set()
async function save({tabId, owner, draft, requestId}) {
  const key = 'job:' + tabId
  if (busy.has(tabId)) return {state:'pending'}
  busy.add(tabId)
  const status = async (state, message, savedId) => {
    const job = {state, message, savedId, owner, at: Date.now()}
    try {
      await chrome.action.setBadgeBackgroundColor({tabId, color:state === 'error' ? '#A44135' : '#866228'})
      await chrome.action.setBadgeText({tabId, text:state === 'pending' ? '…' : state === 'done' ? '✓' : '!'})
    } catch { /* Tab closed while saving. */ }
    await store.set({[key]:job})
    return job
  }
  try {
    await status('pending', 'Saving to Sutra…')
    const current = await session()
    if (!current || current.id !== owner) throw new Error('Account changed. Reopen the extension before saving.')
    const result = await api('/api/signals', {...makeBody(draft), requestId, expectedOwner:owner})
    if (!result?._id) throw new Error('Save unconfirmed. Check your dashboard before retrying.')
    const key = 'draft:' + tabId
    if ((await store.get(key))[key]?.requestId === requestId) await store.remove(key)
    return await status('done', 'Saved to Sutra', result._id)
  } catch (err) {
    const message = err instanceof TypeError || err?.name === 'TimeoutError'
      ? 'Connection interrupted. Check your dashboard before retrying.' : err.message
    return await status('error', message)
  } finally { busy.delete(tabId) }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg?.type !== 'save' || !Number.isInteger(msg.tabId)) return
  save(msg).then(reply, () => reply({state:'error', message:'Check your dashboard before trying again.'}))
  return true
})
