// Isolated production build + disposable CI database. Never point these checks at a hosted app.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const base = 'http://127.0.0.1:3100'
function browser() {
  const cookies = new Map()
  return async (path, method = 'GET', data, status = 200) => {
    const form = data instanceof URLSearchParams
    const response = await fetch(base + '/api/' + path, {
      method, redirect: 'manual',
      headers: {
        cookie: Array.from(cookies, ([k,v]) => k+'='+v).join('; '),
        ...(data && { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' }),
        ...(form && { 'X-Auth-Return-Redirect': '1' }),
      },
      body: form ? data : JSON.stringify(data),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]
      cookies.set(pair.slice(0,pair.indexOf('=')),pair.slice(pair.indexOf('=')+1))
    }
    assert.equal(response.status, status, method + ' ' + path + ' got ' + response.status + ' expected ' + status)
    return response.json()
  }
}
async function account() {
  const request = browser()
  const email = randomUUID() + '@example.invalid'
  const password = randomUUID()
  await request('auth/register','POST',{ name: 'CI tester',email,password })
  const { csrfToken } = await request('auth/csrf')
  await request('auth/callback/credentials','POST',new URLSearchParams({ email,password,csrfToken,callbackUrl:base+'/dashboard' }))
  assert.ok((await request('auth/session')).user?.id, 'session established')
  return request
}
const guest = browser()
for (const path of ['signals','graph','clusters','stats','search?q=one','tags','resurface','collections']) {
  await guest(path,'GET',undefined,401)
}
await guest('collections/reorder','PATCH',{ orderedIds: [] },401)
const a = await account()
const b = await account()
const collection = await a('collections','POST',{name:'Synthetic'},201)
const body = { content:'A synthetic note on river geography.', cue:'Project atlas', requestId: randomUUID(), collectionIds:[collection._id] }
const first = await a('signals','POST',body,201)
const again = await a('signals','POST',body)
assert.equal(first._id,again._id)
assert.equal((await a('signals')).total,1)
assert.equal((await a('search?q=atlas')).data[0]._id,first._id)
assert.equal((await b('stats')).recentActivity.length,0)
assert.equal((await b('signals')).total,0)
const path = 'signals/' + first._id
await guest(path,'GET',undefined,401)
await b(path,'GET',undefined,404)
await b(path,'PATCH',{title:'Invalid'},404)
await b(path,'DELETE',undefined,404)
await b('collections/reorder','PATCH',{orderedIds:[collection._id]},404)
await a(path,'PATCH',{addedToResurface:true})
assert.equal((await a('resurface')).items.length,1)
assert.equal((await b('resurface')).items.length,0)
const viewed = await a(path)
assert.equal(viewed.sm2Repetitions,0)
await a(path,'PATCH',{review:'remembered'})
assert.equal((await a(path)).sm2Repetitions,1)
assert.equal((await a('resurface')).items.length,0)
const second = await a('signals','POST',{ content:'River transport by boat', collectionIds:[collection._id] },201)
const q = { question:'River transport', ids:[first._id,second._id], collectionId:collection._id }
assert.equal((await a('ask','POST',q)).sources[1]._id,second._id)
await b('ask','POST',q,404)
await a(path,'DELETE')
assert.equal((await a('collections'))[0].signalCount,1)
await a('user/signals','DELETE')
assert.equal((await a('stats')).total,0)
console.log('Two-account library, sign-in, review, evidence and deletion checks passed')
