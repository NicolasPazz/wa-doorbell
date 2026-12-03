import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { styleText } from 'node:util'
import { readRows, fresh, inHours, summary } from './lib.mjs'

// WhatsApp changes its HTML every now and then. When it does, this is the place.
const SEL = {
  chats: '#pane-side',
  qr: 'canvas[aria-label*="QR" i], [data-ref] canvas',
  chat: '#main',
  rows: '#main [data-id]',
  search: /search/i,
  useHere: /^(use here|usar aquí)$/i,
}

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}
const env = process.env
const login = process.argv.includes('--login')
const profile = path.join(dir, 'profile')
const uaFile = path.join(profile, 'ua.txt')
const stateFile = path.join(dir, 'state.json')

const log = (msg, color) => console.log(styleText('gray', new Date().toLocaleTimeString('en-GB')), color ? styleText(color, msg) : msg)
const sleep = ms => new Promise(r => setTimeout(r, ms))
function die(msg) {
  console.error(styleText('red', msg))
  process.exit(1)
}
function minutes(name, def) {
  const v = Number(env[name] || def)
  if (!(v >= 0)) die(`${name} should be a number of minutes`)
  return v * 60e3
}

const CHAT = env.CHAT ?? ''
const QUIET = minutes('QUIET_MIN', 5)
const COOLDOWN = minutes('COOLDOWN_MIN', 30)
const BUSY = minutes('BUSY_MIN', 10)
const isUrl = /^https?:\/\//.test(CHAT)
const label = isUrl ? new URL(CHAT).searchParams.get('phone') ?? CHAT : CHAT

if (!login) {
  if (!CHAT) die('Set CHAT in .env (see .env.example)')
  if (!/^https?:\/\//.test(env.WEBHOOK_URL ?? '')) die('Set WEBHOOK_URL in .env (see .env.example)')
  if (env.QUIET_HOURS && !/^\d{1,2}-\d{1,2}$/.test(env.QUIET_HOURS)) die('QUIET_HOURS should look like 23-8')
  if (!fs.existsSync(uaFile)) die('Not linked yet. Run: npm run login')
}

const ctx = await chromium.launchPersistentContext(profile, {
  headless: !login,
  locale: 'en-US',
  viewport: { width: 1000, height: 800 },
  // Headless Chromium says "HeadlessChrome" and WhatsApp won't load, so reuse the one from login.
  userAgent: login ? undefined : fs.readFileSync(uaFile, 'utf8').trim(),
  args: ['--disable-gpu', '--disable-extensions', '--mute-audio', '--renderer-process-limit=1',
    ...(login ? [] : ['--blink-settings=imagesEnabled=false'])],
}).catch(e => die(e.message.split('\n')[0]))
let page = ctx.pages()[0] ?? await ctx.newPage()

if (login) {
  await page.goto('https://web.whatsapp.com/')
  log('Scan the QR with your phone: WhatsApp > Linked devices > Link a device')
  await page.waitForSelector(SEL.chats, { timeout: 0 }).catch(() => die('The window closed before linking.'))
  fs.writeFileSync(uaFile, await page.evaluate(() => navigator.userAgent))
  await sleep(10e3) // let WhatsApp finish saving the session
  log('Linked. Now run: npm start', 'green')
  await ctx.close()
  process.exit()
}

ctx.on('close', () => die('The browser closed.'))
// Look like a tab in the background, so WhatsApp doesn't send blue ticks for us.
await ctx.addInitScript(() => {
  Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' })
  Object.defineProperty(document, 'hidden', { get: () => true })
  document.hasFocus = () => false
  window.addEventListener('focus', e => e.stopImmediatePropagation(), true)
})

let state = {}
try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch {}
if (state.chat !== CHAT) state = { chat: CHAT }
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state))

async function openChat() {
  await page.goto(isUrl ? CHAT : 'https://web.whatsapp.com/')
  await page.waitForSelector(`${SEL.chats}, ${SEL.qr}`, { timeout: 120e3 })
  if (await page.$(SEL.qr)) die('WhatsApp logged this device out. Run: npm run login')
  if (!isUrl) {
    await page.getByRole('textbox', { name: SEL.search }).first().fill(CHAT)
    await page.locator(SEL.chats).getByTitle(CHAT, { exact: true }).first().click()
  }
  await page.waitForSelector(SEL.chat, { timeout: 60e3 })
  await sleep(3e3) // let the messages render
}

async function ring(msgs) {
  const res = await fetch(env.WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01', // Claude Code routines want it, everyone else ignores it
      ...(env.WEBHOOK_TOKEN && { authorization: `Bearer ${env.WEBHOOK_TOKEN}` }),
    },
    body: JSON.stringify({ text: summary(label, msgs) }),
    signal: AbortSignal.timeout(30e3),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
  return res.json().catch(() => ({}))
}

let open = false, seen = 0, changedAt = 0
for (;;) {
  try {
    const useHere = page.getByRole('button', { name: SEL.useHere })
    if (await useHere.isVisible()) {
      log(`WhatsApp is open in another window, trying again in ${BUSY / 60e3} min`, 'yellow')
      await sleep(BUSY)
      await useHere.click({ timeout: 5e3 }).catch(() => {})
      await sleep(5e3)
      open = false
    }
    if (!open || !(await page.$(SEL.chat))) {
      log(`opening ${label}`)
      await openChat()
      open = true
    }

    const rows = await page.$$eval(SEL.rows, readRows)
    if (!state.lastId && rows.length) {
      state.lastId = rows.at(-1).id
      save()
      log(`watching ${label}, will ring on the next message`)
    }
    const news = fresh(rows, state.lastId)
    if (news.length !== seen) {
      seen = news.length
      changedAt = Date.now()
      if (seen) log(`${seen} new message${seen > 1 ? 's' : ''}, waiting for ${QUIET / 60e3} min of quiet`, 'yellow')
    }

    const now = Date.now()
    if (seen && now - changedAt >= QUIET && now - (state.lastFire ?? 0) >= COOLDOWN && !inHours(new Date().getHours(), env.QUIET_HOURS)) {
      state.lastFire = now
      const res = await ring(news).catch(e => log(`webhook failed (${e.message}), trying again in ${COOLDOWN / 60e3} min`, 'red'))
      if (res) {
        state.lastId = rows.at(-1).id
        seen = 0
        log(`rang ${res.claude_code_session_url ?? env.WEBHOOK_URL}`, 'green')
      }
      save()
    }
  } catch (e) {
    log(e.message.split('\n')[0], 'red')
    open = false
    if (page.isClosed()) page = await ctx.newPage()
  }
  await sleep(open ? 10e3 : 30e3)
}
