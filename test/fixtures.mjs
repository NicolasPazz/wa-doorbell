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
export const TRIGGER = 'trig_TestTrigger0123456789'

// The fixture pages are in Spanish, like the real ones they were copied from.
// With lang: 'en' they're served translated, so every test can run in both.
const ENGLISH = [
  ['Ejecutar ahora', 'Run now'], ['Usar aquí', 'Use here'], ['Cerrar', 'Close'], ['Tú:', 'You:'],
  ['Leído', 'Read'], ['Entregado', 'Delivered'], ['Historial', 'History'], ['Activo', 'Active'],
]
const serve = (name, lang, slow) => route => {
  let body = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', `${name}.html`), 'utf8')
  if (lang === 'en') for (const [es, en] of ENGLISH) body = body.replaceAll(es, en)
  // A script that never arrives: the page works, but "load" never fires.
  if (slow) body = body.replace('</body>', '<script async src="/never-loads.js"></script></body>')
  return route.fulfill({ body, contentType: 'text/html; charset=utf-8' })
}

export const test = base.extend({
  lang: ['es', { option: true }],
  ringBy: ['api', { option: true }],
  // Extra .env settings for a test: test.use({ env: { MAX_PER_DAY: '2' } })
  env: [{}, { option: true }],

  // A fake WhatsApp: invite links land on invite.html and WhatsApp Web serves web.html.
  whatsapp: async ({ page, context, lang }, use) => {
    let web = 'web'
    let slow = false
    const visited = []
    const invites = []
    await context.route('https://chat.whatsapp.com/**', route => {
      invites.push(route.request().url())
      return serve('invite', lang)(route)
    })
    await context.route('https://web.whatsapp.com/**', route => {
      if (route.request().url().endsWith('/never-loads.js')) return new Promise(() => {})
      visited.push(route.request().url())
      return serve(web, lang, slow)(route)
    })
    await use({
      visited,
      invites,
      logOut: () => (web = 'qr'),
      neverLoads: () => (slow = true),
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

  // A fake claude CLI (test/fixtures/fake-claude.mjs) behind a claude / claude.cmd launcher,
  // like the real one on each OS. answer('failed' | 'denied' | 'logged-out') changes what it says.
  fakeClaude: async ({}, use, testInfo) => {
    const dir = testInfo.outputPath('claude-cwd')
    fs.mkdirSync(dir, { recursive: true })
    const script = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs')
    const win = process.platform === 'win32'
    const bin = path.join(testInfo.outputDir, win ? 'claude.cmd' : 'claude')
    fs.writeFileSync(bin, win ? `@"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 })
    const log = testInfo.outputPath('claude-calls.jsonl')
    process.env.FAKE_CLAUDE_LOG = log
    process.env.FAKE_CLAUDE = 'ok'
    await use({
      bin,
      cwd: dir,
      answer: a => (process.env.FAKE_CLAUDE = a),
      calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []),
    })
  },

  // A webhook that records what it gets.
  webhook: async ({}, use) => {
    const calls = []
    let status = 200
    let headers = {}
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', c => (body += c))
      req.on('end', () => {
        calls.push({ headers: req.headers, body: JSON.parse(body), status })
        res.writeHead(status, { 'content-type': 'application/json', ...headers })
        res.end(JSON.stringify({ type: 'routine_fire', claude_code_session_url: 'https://example.com/session/1' }))
      })
    })
    await new Promise(r => server.listen(0, '127.0.0.1', r))
    await use({ url: `http://127.0.0.1:${server.address().port}/fire`, calls, answer: (s, h = {}) => ((status = s), (headers = h)) })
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
  alerts: async ({}, use) => use([]),

  config: async ({ webhook, fakeClaude, ringBy, env }, use, testInfo) =>
    use(loadConfig({
      CHAT: INVITE,
      RING_BY: ringBy,
      TASK_URL: TASK,
      WEBHOOK_URL: webhook.url,
      WEBHOOK_TOKEN: TOKEN,
      TRIGGER_ID: TRIGGER,
      TASK_NAME: 'Book club check',
      CLAUDE_BIN: fakeClaude.bin,
      CLAUDE_CWD: fakeClaude.cwd,
      QUIET_MIN: '5',
      COOLDOWN_MIN: '30',
      BUSY_MIN: '10',
      TIMEOUT_SEC: '10',
      SETTLE_SEC: '0',
      RELOAD_HOURS: '0', // the fake WhatsApp forgets added messages on reload
      STATE_FILE: testInfo.outputPath('state.json'),
      ...env,
    }, testInfo.outputDir)),

  bell: async ({ page, whatsapp, claude, config, clock, logs, alerts }, use) =>
    use(new Doorbell({
      page,
      config,
      now: clock.now,
      sleep: clock.sleep,
      store: createStore(config.stateFile, config.chat),
      log: createLog({ secrets: config.secrets, out: { log: (...a) => logs.push(a.join(' ')) } }),
      alert: msg => alerts.push(msg),
    })),
})

export { expect }
