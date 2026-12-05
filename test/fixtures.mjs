import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test as base, expect } from '@playwright/test'
import { loadConfig } from '../src/config.mjs'
import { createLog } from '../src/log.mjs'
import { createStore } from '../src/store.mjs'
import { Doorbell } from '../src/doorbell.mjs'

export const INVITE = 'https://chat.whatsapp.com/TestInvite0123456789'
export const TASK = 'https://claude.ai/scheduled-task/trig_TestTask0123456789'
export const TOKEN = 'test-token-0123456789'

// The fixture pages are in Spanish, like the real ones they were copied from.
// With lang: 'en' they're served translated, so every test can run in both.
const ENGLISH = [
  ['Ejecutar ahora', 'Run now'], ['Usar aquí', 'Use here'], ['Cerrar', 'Close'], ['Tú:', 'You:'],
  ['Leído', 'Read'], ['Entregado', 'Delivered'], ['Historial', 'History'], ['Activo', 'Active'],
]
const serve = (name, lang) => route => {
  let body = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', `${name}.html`), 'utf8')
  if (lang === 'en') for (const [es, en] of ENGLISH) body = body.replaceAll(es, en)
  return route.fulfill({ body, contentType: 'text/html; charset=utf-8' })
}

export const test = base.extend({
  lang: ['es', { option: true }],
  quietHours: ['', { option: true }],
  ringBy: ['webhook', { option: true }],

  // A fake WhatsApp: invite links land on invite.html and WhatsApp Web serves web.html.
  whatsapp: async ({ page, context, lang }, use) => {
    let web = 'web'
    const visited = []
    await context.route('https://chat.whatsapp.com/**', serve('invite', lang))
    await context.route('https://web.whatsapp.com/**', route => {
      visited.push(route.request().url())
      return serve(web, lang)(route)
    })
    await use({
      visited,
      logOut: () => (web = 'qr'),
      add: msg => page.evaluate(m => window.addMessage(m), msg),
      showUseHere: () => page.evaluate(() => window.showUseHere()),
      usedHere: () => page.evaluate(() => !!window.usedHere),
    })
  },

  // A fake claude.ai with one scheduled task. Counts the runs it starts.
  claude: async ({ context, lang }, use) => {
    let view = 'task'
    let runs = 0
    await context.route('https://claude.ai/**', route => {
      if (!route.request().url().endsWith('/api/run')) return serve(view, lang)(route)
      runs++
      return route.fulfill({ json: { id: `cse_test000${runs}` } })
    })
    await use({ runs: () => runs, logOut: () => (view = 'claude-login') })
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

  config: async ({ webhook, quietHours, ringBy }, use, testInfo) =>
    use(loadConfig({
      CHAT: INVITE,
      ...(ringBy === 'task' ? { TASK_URL: TASK } : { WEBHOOK_URL: webhook.url, WEBHOOK_TOKEN: TOKEN }),
      QUIET_HOURS: quietHours,
      QUIET_MIN: '5',
      COOLDOWN_MIN: '30',
      BUSY_MIN: '10',
      TIMEOUT_SEC: '5',
      SETTLE_SEC: '0',
      STATE_FILE: testInfo.outputPath('state.json'),
    }, testInfo.outputDir)),

  bell: async ({ page, whatsapp, claude, config, clock, logs }, use) =>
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
