import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from './src/config.mjs'
import { launch, uaFile } from './src/browser.mjs'
import { createLog } from './src/log.mjs'
import { createStore } from './src/store.mjs'
import { Doorbell } from './src/doorbell.mjs'
import { LoggedOutError } from './src/pages/WhatsAppPage.mjs'

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}

let log = createLog()
const fail = msg => {
  log.error(msg)
  process.exit(1)
}

let config
try {
  config = loadConfig(process.env, dir)
} catch (e) {
  fail(e.message)
}
log = createLog({ secrets: config.secrets })
if (!fs.existsSync(uaFile(config.profileDir))) fail('Not linked yet. Run: npm run login')

let quitting = false
process.once('SIGINT', () => (quitting = true))
const ctx = await launch({ profileDir: config.profileDir, headless: true }).catch(e => fail(e.message.split('\n')[0]))
ctx.on('close', () => quitting || fail('The browser closed.'))

const bell = new Doorbell({
  page: ctx.pages()[0] ?? (await ctx.newPage()),
  config,
  log,
  store: createStore(config.stateFile, config.chat),
})

for (;;) {
  try {
    await bell.tick()
  } catch (e) {
    if (e instanceof LoggedOutError) fail(e.message)
    log.error(e.message.split('\n')[0])
    bell.use(bell.page.isClosed() ? await ctx.newPage() : bell.page)
  }
  await new Promise(r => setTimeout(r, bell.open ? config.pollMs : config.retryMs))
}
