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

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}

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

async function logIn() {
  await login({ config, log }).catch(e => fail(/closed/.test(e.message) ? 'the login window closed before you finished' : e.message))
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

for (;;) {
  try {
    await bell.tick()
  } catch (e) {
    if (e instanceof LoggedOutError) {
      await notify(config, log, `${e.message}. A window is open so you can log in again.`)
      closing = true
      await ctx.close()
      await logIn()
      closing = false
      ctx = await start()
      bell.use(ctx.pages()[0] ?? (await ctx.newPage()))
      continue
    }
    log.error(e.message.split('\n')[0])
    bell.use(bell.page.isClosed() ? await ctx.newPage() : bell.page)
  }
  await new Promise(r => setTimeout(r, bell.open ? config.pollMs : config.retryMs))
}
