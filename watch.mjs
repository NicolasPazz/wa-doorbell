import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from './src/config.mjs'
import { launch, uaFile } from './src/browser.mjs'
import { createLog } from './src/log.mjs'
import { createStore } from './src/store.mjs'
import { login } from './src/login.mjs'
import { Doorbell } from './src/doorbell.mjs'
import { LoggedOutError } from './src/errors.mjs'
import { notify } from './src/notify.mjs'
import { within, StuckError } from './src/within.mjs'
import { rotate } from './src/rotate.mjs'

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}

// The startup script runs this before each start, while nothing has doorbell.log
// open (Windows won't rename an open file).
if (process.argv[2] === '--rotate-log') {
  try {
    rotate(path.join(dir, 'doorbell.log'), loadConfig(process.env, dir).logMaxBytes)
  } catch {}
  process.exit(0)
}

let log = createLog()
let config
// It runs in the background, so stopping has to reach you, not just the log.
const fail = async msg => {
  await notify(config, log, `wa-doorbell stopped: ${msg}`)
  process.exit(1)
}

try {
  config = loadConfig(process.env, dir)
} catch (e) {
  await fail(e.message)
}
log = createLog({ secrets: config.secrets })
const { profileDir } = config

// The longest a look at the chat can take on a good day: waiting for "Use here",
// or opening the chat and running the task. Past that, the page is frozen
// (it happened: the loop sat there for a day without a word).
const stuckMs = Math.max(config.busyMs, 3 * config.timeoutMs) + 120e3

// For the startup script, which can't see inside: "still here, and I may go
// quiet this many minutes". Past that it kills this process and starts it again.
const heartbeat = path.join(dir, 'doorbell.heartbeat')
const beat = () => { try { fs.writeFileSync(heartbeat, String(Math.ceil(stuckMs / 60e3) + 10)) } catch {} }
beat()

// Waiting for you to scan the QR is not frozen. If it takes a while, it reminds you.
async function logIn() {
  const beating = setInterval(beat, 60e3)
  const reminding = setInterval(() => notify(config, log, 'WhatsApp is still waiting: scan the QR in the window it opened'), 60 * 60e3)
  await login({ config, log }).finally(() => (clearInterval(beating), clearInterval(reminding))).catch(e => fail(/closed/.test(e.message) ? 'the login window closed before you finished' : e.message))
}

// Closing the browser on purpose (to log in) isn't a crash.
let closing = false
process.once('SIGINT', () => (closing = true))
async function start() {
  const ctx = await launch({ profileDir, headless: config.headless, browser: config.browser, saveMemory: config.saveMemory }).catch(e => fail(e.message.split('\n')[0]))
  ctx.on('close', () => closing || fail('the browser closed'))
  return ctx
}

if (!fs.existsSync(uaFile(profileDir))) await logIn()
let ctx = await start()
fs.writeFileSync(path.join(dir, 'doorbell.pid'), String(process.pid)) // for npm run autostart:off
const bell = new Doorbell({
  page: ctx.pages()[0] ?? (await ctx.newPage()),
  config,
  log,
  store: createStore(config.stateFile, config.chat),
  alert: msg => notify(config, log, msg),
})

// Closes the browser, lets you log in if needed, and opens it again.
async function restart(needsLogin) {
  closing = true
  await within(ctx.close(), 60e3, 'the browser').catch(() => fail("the browser froze and won't close"))
  if (needsLogin) await logIn()
  closing = false
  ctx = await start()
  bell.use(ctx.pages()[0] ?? (await ctx.newPage()))
}

// Past this the doorbell itself is leaking: starting over is cheaper than finding out.
const maxRss = 1.5 * 2 ** 30

for (;;) {
  beat()
  if (process.memoryUsage().rss > maxRss) {
    log.error(`using ${(process.memoryUsage().rss / 2 ** 30).toFixed(1)} GB of memory, starting over`)
    closing = true
    await within(ctx.close(), 60e3, 'the browser').catch(() => {})
    process.exit(1)
  }
  try {
    await within(bell.tick(), stuckMs, 'WhatsApp')
  } catch (e) {
    if (e instanceof LoggedOutError) {
      await notify(config, log, `${e.message}. A window is open so you can log in again.`)
      await restart(true)
      continue
    }
    if (e instanceof StuckError) {
      log.error(`${e.message}, restarting the browser`)
      await restart(false)
      continue
    }
    log.error(e.message.split('\n')[0])
    bell.use(bell.page.isClosed() ? await ctx.newPage() : bell.page)
  }
  await new Promise(r => setTimeout(r, bell.open ? config.pollMs : config.retryMs))
}
