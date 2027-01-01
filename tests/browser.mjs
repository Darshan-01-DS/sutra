// Run from an isolated Playwright installation against the CI-only server.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
const base = 'http://127.0.0.1:3100'
const dir = resolve('clipper')
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true,
  args: ['--disable-extensions-except='+dir, '--load-extension='+dir],
})
try {
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base+'/register',{waitUntil:'domcontentloaded'})
  await page.locator('input[type=text]').fill('Sutra tester')
  await page.locator('input[type=email]').fill(randomUUID()+'@example.invalid')
  await page.locator('input[type=password]').fill(randomUUID())
  await page.locator('button[type=submit]').click()
  await page.waitForURL('**/dashboard', { waitUntil: 'domcontentloaded' })
  await page.locator('.capture-textarea').fill('Field notes on rainfall')
  await page.getByLabel('Why save this?').fill('Compare with last season')
  await page.locator('.capture-send').click()
  await page.locator('.capture-zone .study-link').waitFor()
  console.log('Registration, dashboard and first capture passed')
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker')
  const id = new URL(worker.url()).host
  const popup = await ctx.newPage()
  popup.setDefaultTimeout(12000)
  await popup.goto('chrome-extension://'+id+'/popup.html')
  await popup.locator('#note').fill('Reading on river levels')
  await popup.locator('#cue').fill('Project water')
  await popup.locator('#keep').check()
  await popup.waitForFunction(async () => Object.keys(await chrome.storage.session.get(null)).some(k=>k.startsWith('draft:')))
  await popup.reload()
  await popup.locator('#note').waitFor()
  assert.equal(await popup.locator('#note').inputValue(),'Reading on river levels')
  await popup.locator('#submit').click()
  await popup.locator('#success').waitFor()
  const result = await ctx.request.get(base+'/api/signals')
  const all = (await result.json()).data
  assert.ok(all.some(s => s.cue === 'Project water'))
  console.log('Unpacked Clipper draft restore, service worker save and database check passed')
  await popup.close()
  const collection = await (await ctx.request.post(base+'/api/collections',{data:{name:'River study'}})).json()
  const ids = all.map(s => s._id)
  const collected = await ctx.request.post(base+'/api/collections/collect',{data:{collectionId:collection._id,signalIds:ids}})
  assert.ok(collected.ok())
  await ctx.request.patch(base+'/api/signals/'+ids[0],{data:{addedToResurface:true}})
  await page.reload()
  await page.locator('.capture-send').waitFor()
  for (const width of [360,390,768,1366]) {
    await page.setViewportSize({width,height:820})
    const bounds = await page.locator('.capture-send').boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.x+bounds.width <= width+1,'Save button fits '+width)
    assert.ok(await page.locator('.main').evaluate(el=>el.scrollWidth <= el.clientWidth+1),'Main fits '+width)
  }
  await page.setViewportSize({width:390,height:840})
  await page.locator('.compact-nav').getByText('Review').click()
  await page.getByText('Reveal passage').click()
  await page.getByText('I remembered').click()
  await page.getByText('Set complete').waitFor()
  await page.locator('.compact-nav').getByText('Collections').click()
  await page.getByText('Create a project brief').click()
  await page.getByLabel('Project question').fill('How does rainfall affect rivers?')
  for (const box of await page.locator('.brief-items input').all()) await box.check()
  await page.getByText('Write myself').click()
  await page.getByLabel('Edit your brief').fill('Compare these two observations [1] [2].')
  await page.getByText('Save as note').click()
  await page.getByText('Open saved brief').click()
  await page.locator('.signal-drawer .study-link').first().waitFor()
  assert.deepEqual(errors,[])
  console.log('Four viewport widths, active review and editable source-linked brief passed')
} finally { await ctx.close() }
