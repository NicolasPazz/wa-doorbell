import http from 'node:http'
import path from 'node:path'
import { test as base, expect } from '@playwright/test'
import { loadConfig } from '../src/config.mjs'
import { createLog } from '../src/log.mjs'
import { createStore } from '../src/store.mjs'
import { Doorbell } from '../src/doorbell.mjs'

export const INVITE = 'https://chat.whatsapp.com/TestInvite0123456789'
export const TOKEN = 'test-token-0123456789'
const html = name => path.join(import.meta.dirname, 'fixtures', `${name}.html`)

export const test = base.extend({
  // A fake WhatsApp: invite links land on invite.html and WhatsApp Web serves web.html.
  whatsapp: async ({ page }, use) => {
    let web = 'web'
    const visited = []
    await page.route('https://chat.whatsapp.com/**', route => route.fulfill({ path: html('invite') }))
    await page.route('https://web.whatsapp.com/**', route => {
      visited.push(route.request().url())
      return route.fulfill({ path: html(web) })
    })
    await use({
      visited,
      logOut: () => (web = 'qr'),
      add: msg => page.evaluate(m => window.addMessage(m), msg),
      showUseHere: () => page.evaluate(() => window.showUseHere()),
      usedHere: () => page.evaluate(() => !!window.usedHere),
    })
  },

  // A webhook that records what it gets.
  webhook: async ({}, use) => {
    const calls = []
    let status = 200
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', c => (body += c))
      req.on('end', () => {
        calls.push({ headers: req.headers, body: JSON.parse(body), status })
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'routine_fire', claude_code_session_url: 'https://example.com/session/1' }))
      })
    })
    await new Promise(r => server.listen(0, '127.0.0.1', r))
    await use({ url: `http://127.0.0.1:${server.address().port}/fire`, calls, answer: s => (status = s) })
    await new Promise(r => server.close(r))
  },

  // A clock the test moves by hand, so nobody waits 30 real minutes.
  clock: async ({}, use) => {
    const clock = { t: new Date(2026, 11, 4, 15, 0).getTime() }
    clock.now = () => clock.t
    clock.sleep = async ms => (clock.t += ms)
    clock.advance = min => (clock.t += min * 60e3)
    await use(clock)
  },

  logs: async ({}, use) => use([]),

  quietHours: ['', { option: true }],

  config: async ({ webhook, quietHours }, use, testInfo) =>
    use(loadConfig({
      CHAT: INVITE,
      WEBHOOK_URL: webhook.url,
      WEBHOOK_TOKEN: TOKEN,
      QUIET_HOURS: quietHours,
      QUIET_MIN: '5',
      COOLDOWN_MIN: '30',
      BUSY_MIN: '10',
      TIMEOUT_SEC: '5',
      SETTLE_SEC: '0',
      STATE_FILE: testInfo.outputPath('state.json'),
    }, testInfo.outputDir)),

  bell: async ({ page, whatsapp, config, clock, logs }, use) =>
    use(new Doorbell({
      page,
      config,
      now: clock.now,
      sleep: clock.sleep,
      store: createStore(config.stateFile, config.chat),
      log: createLog({ secrets: config.secrets, out: { log: (...a) => logs.push(a.join(' ')) } }),
    })),
})

export { expect }
