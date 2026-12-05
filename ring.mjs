import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from './src/config.mjs'
import { createLog } from './src/log.mjs'
import { postWebhook } from './src/webhook.mjs'
import { runTrigger } from './src/cli.mjs'
import { notify } from './src/notify.mjs'

// Rings once, right now, without looking at WhatsApp: to check that RING_BY
// and its settings work. It starts a real run of the task.
// With --notify (npm run notify) it only sends a test notification.
const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}
let log = createLog()

try {
  const config = loadConfig(process.env, dir)
  log = createLog({ secrets: config.secrets })
  if (process.argv.includes('--notify')) {
    await notify(config, log, 'Test notification. If you see this, wa-doorbell can reach you.')
    process.exit()
  }
  log.info(`test ring by ${config.ringBy}`)
  const ring = { cli: runTrigger, api: callApi, web: clickRunNow }[config.ringBy]
  log.ok(`rang ${(await ring(config)) ?? ''}`)
} catch (e) {
  log.error(e.message.split('\n')[0])
  process.exit(1)
}

async function callApi({ webhookUrl, webhookToken }) {
  const text = 'Test ring from wa-doorbell, to check the setup. No new WhatsApp messages came with it.'
  return (await postWebhook({ url: webhookUrl, token: webhookToken, text })).claude_code_session_url
}

// The browser only loads for RING_BY=web.
async function clickRunNow(config) {
  const { launch, uaFile } = await import('./src/browser.mjs')
  const { Doorbell } = await import('./src/doorbell.mjs')
  if (!fs.existsSync(uaFile(config.profileDir))) throw new Error('Not logged in yet. Run: npm run login')
  const ctx = await launch({ profileDir: config.profileDir, headless: true, browser: config.browser, saveMemory: config.saveMemory })
  try {
    return await new Doorbell({ page: ctx.pages()[0] ?? (await ctx.newPage()), config, log }).runTask()
  } finally {
    await ctx.close()
  }
}
