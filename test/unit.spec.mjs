import path from 'node:path'
import { test, expect } from '@playwright/test'
import { fresh, inHours, summary, sender } from '../src/messages.mjs'
import { loadConfig, ConfigError } from '../src/config.mjs'
import { createLog } from '../src/log.mjs'
import { startupScript } from '../src/autostart.mjs'
import { within, StuckError } from '../src/within.mjs'
import { notify } from '../src/notify.mjs'
import { rotate } from '../src/rotate.mjs'
import { retryAfter } from '../src/webhook.mjs'
import { couldntRun, resetsAt } from '../src/cli.mjs'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'

const rows = [
  { id: 'sys', mine: null },
  { id: 'a', mine: false, meta: '[10:00, 12/3/2026] Ana: ', text: 'hi' },
  { id: 'b', mine: true, meta: '[10:01, 12/3/2026] Sam: ', text: 'hey' },
  { id: 'c', mine: false, meta: '[10:05, 12/3/2026] Ana: ', text: 'is Thursday still on?' },
  { id: 'd', mine: false, meta: '', text: '' },
]
const env = { CHAT: 'https://chat.whatsapp.com/TestInvite0123456789?s=cl', WEBHOOK_URL: 'https://example.com/hook', WEBHOOK_TOKEN: 'secret-token' }

test('fresh: only new messages that are not mine', () => {
  expect(fresh(rows, 'a').map(r => r.id)).toEqual(['c', 'd'])
  expect(fresh(rows, 'd')).toEqual([])
  expect(fresh(rows, 'not-loaded').map(r => r.id)).toEqual(['a', 'c', 'd'])
})

test('sender: the name between the date and the colon', () => {
  expect(sender('[10:05, 12/3/2026] Ana: ')).toBe('Ana')
  expect(sender('[9:30 p. m., 4/12/2026] Ana María: ')).toBe('Ana María')
  expect(sender('Bob: ')).toBe('Bob')
  expect(sender('')).toBe('')
  expect(sender()).toBe('')
})

test('fresh: ONLY_FROM keeps just those people, voice notes in a run included', () => {
  const group = [
    { id: 'a', mine: false, meta: '[10:00, 12/3/2026] Bob: ', text: 'hi' },
    { id: 'b', mine: false, meta: '[10:01, 12/3/2026] Ana: ', text: 'hey' },
    { id: 'c', mine: false, meta: '', text: 'voice message (0:05)' },
    { id: 'd', mine: true, meta: '[10:02, 12/3/2026] Sam: ', text: 'ok' },
    { id: 'e', mine: false, meta: '', text: '' },
    { id: 'f', mine: false, meta: 'Bob: ', text: 'voice message (0:09)' },
  ]
  expect(fresh(group, null, ['ana']).map(r => r.id)).toEqual(['b', 'c'])
  expect(fresh(group, 'b', ['Ana', 'Bob']).map(r => r.id)).toEqual(['c', 'f'])
  expect(fresh(group, null, ['Sam'])).toEqual([])
  expect(fresh(group, null, []).map(r => r.id)).toEqual(['a', 'b', 'c', 'e', 'f'])
})

test('inHours wraps around midnight', () => {
  expect([23, 3, 8].map(h => inHours(h, '23-8'))).toEqual([true, true, false])
  expect([13, 14, 15].map(h => inHours(h, '13-15'))).toEqual([true, true, false])
  expect(inHours(3, '')).toBe(false)
})

test('summary', () => {
  expect(summary('Book club', rows.slice(3))).toBe('New WhatsApp messages in Book club:\n[10:05, 12/3/2026] Ana: is Thursday still on?\n(media)')
  expect(summary('Book club', [rows[1]])).toBe('New WhatsApp message in Book club:\n[10:00, 12/3/2026] Ana: hi')
})

test('config: defaults and minutes', () => {
  const c = loadConfig(env, '/app')
  expect(c.quietMs).toBe(5 * 60e3)
  expect(c.cooldownMs).toBe(30 * 60e3)
  expect(c.busyMs).toBe(10 * 60e3)
  expect(c.pollMs).toBe(10e3)
  expect(c.secrets).toEqual(expect.arrayContaining([env.CHAT, 'TestInvite0123456789', 'secret-token']))
})

test('config: says everything that is wrong at once', () => {
  expect(() => loadConfig({ CHAT: 'Book club', QUIET_MIN: 'soon', QUIET_HOURS: '25-8' }, '/app'))
    .toThrow(ConfigError)
  try {
    loadConfig({ CHAT: 'Book club', QUIET_MIN: 'soon', QUIET_HOURS: '25-8' }, '/app')
  } catch (e) {
    expect(e.message.split('\n')).toHaveLength(4)
  }
})

test('config: invite and wa.me links go straight to WhatsApp Web', () => {
  const url = CHAT => loadConfig({ ...env, CHAT }, '/app').chatUrl
  expect(url('https://chat.whatsapp.com/AbC123def456?s=cl&p=i')).toBe('https://web.whatsapp.com/accept?code=AbC123def456')
  expect(url('https://wa.me/5491100000000')).toBe('https://web.whatsapp.com/send?phone=5491100000000')
  expect(url('https://web.whatsapp.com/send?phone=5491100000000')).toBe('https://web.whatsapp.com/send?phone=5491100000000')
})

test('config: a contact link works too', () => {
  const c = loadConfig({ ...env, CHAT: 'https://web.whatsapp.com/send?phone=5491100000000' }, '/app')
  expect(c.secrets).toContain('5491100000000')
})

test('config: RING_BY picks cli, api or web', () => {
  const task = 'https://claude.ai/scheduled-task/trig_TestTask0123456789'
  const base = { CHAT: env.CHAT }
  expect(loadConfig({ ...base, TASK_URL: task }, '/app').ringBy).toBe('web')
  expect(loadConfig(env, '/app').ringBy).toBe('api')
  expect(loadConfig({ ...base, TRIGGER_ID: 'trig_01Abc' }, '/app').ringBy).toBe('cli')
  expect(loadConfig({ ...env, TASK_URL: task, RING_BY: 'web' }, '/app').ringBy).toBe('web')
  expect(() => loadConfig(base, '/app')).toThrow('TRIGGER_ID (cli), WEBHOOK_URL (api) or TASK_URL (web)')
  expect(() => loadConfig({ ...env, TASK_URL: task }, '/app')).toThrow('RING_BY=api or RING_BY=web')
  expect(() => loadConfig({ ...env, RING_BY: 'web' }, '/app')).toThrow('RING_BY=web needs TASK_URL')
  expect(() => loadConfig({ ...env, RING_BY: 'carrier pigeon' }, '/app')).toThrow('cli, api or web')
  expect(() => loadConfig({ ...base, TASK_URL: 'https://example.com/task' }, '/app')).toThrow('claude.ai')
  expect(() => loadConfig({ ...base, TRIGGER_ID: 'Weekly' }, '/app')).toThrow('trig_')
  expect(() => loadConfig({ ...base, TRIGGER_ID: 'trig_01Abc', CLAUDE_CWD: '/no/such/folder' }, '/app')).toThrow("CLAUDE_CWD doesn't exist")
})

test('config: cli defaults', () => {
  const c = loadConfig({ CHAT: env.CHAT, TRIGGER_ID: 'trig_01Abc', TASK_NAME: 'Bills & "stuff" 100%' }, '/app')
  expect(c).toMatchObject({ claudeBin: 'claude', claudeModel: 'haiku', taskName: 'Bills  stuff 100', maxPerDay: 12, backoffMaxMs: 240 * 60e3 })
  expect(c.claudeCwd).toBe(path.resolve('/app/profile/claude-cwd'))
  expect(c.secrets).toContain('trig_01Abc')
})

test('config: task ids and webhook URLs count as secrets', () => {
  const c = loadConfig({ ...env, WEBHOOK_URL: 'https://api.example.com/routines/trig_Hook0123456789/fire' }, '/app')
  expect(c.secrets).toEqual(expect.arrayContaining(['trig_Hook0123456789', 'https://api.example.com/routines/trig_Hook0123456789/fire']))
})

test('config: BROWSER, with a profile folder for each', () => {
  expect(loadConfig(env, '/app')).toMatchObject({ browser: 'chromium', profileDir: path.resolve('/app/profile/chromium') })
  expect(loadConfig({ ...env, BROWSER: 'Chrome' }, '/app')).toMatchObject({ browser: 'chrome', profileDir: path.resolve('/app/profile/chrome') })
  expect(() => loadConfig({ ...env, BROWSER: 'firefox' }, '/app')).toThrow('chromium, chrome or msedge')
})

test('config: HEADLESS, SAVE_MEMORY and CLAUDE_LEAN are true unless you say no', () => {
  expect(loadConfig(env, '/app')).toMatchObject({ headless: true, saveMemory: true, claudeLean: true, reloadMs: 6 * 3600e3 })
  expect(loadConfig({ ...env, RELOAD_HOURS: '0', SAVE_MEMORY: 'false' }, '/app')).toMatchObject({ reloadMs: 0, saveMemory: false })
  expect(loadConfig({ ...env, HEADLESS: 'false', CLAUDE_LEAN: 'NO' }, '/app')).toMatchObject({ headless: false, claudeLean: false })
  expect(() => loadConfig({ ...env, HEADLESS: 'maybe' }, '/app')).toThrow('HEADLESS should be true or false')
})

test('autostart: a hidden window that starts the doorbell from its folder, and again if it stops', () => {
  const vbs = startupScript('F:\\Dev\\wa-doorbell', 'C:\\Program Files\\nodejs\\node.exe')
  expect(vbs).toContain('shell.Run "cmd /c cd /d ""F:\\Dev\\wa-doorbell"" && ""C:\\Program Files\\nodejs\\node.exe"" watch.mjs --rotate-log && ""C:\\Program Files\\nodejs\\node.exe"" watch.mjs --autostart >> doorbell.log 2>&1", 0, False')
  expect(vbs).toContain('doorbell.heartbeat')
  expect(vbs).toContain('taskkill /PID')
  expect(vbs).toContain('Do While files.FileExists(WScript.ScriptFullName)')
  expect(vbs).not.toMatch(/[^\r]\n/) // Windows line endings
})

test('rotate: past the limit the log becomes .1.log, replacing the old one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doorbell-'))
  const log = path.join(dir, 'doorbell.log')
  const old = path.join(dir, 'doorbell.1.log')
  expect(rotate(log, 10)).toBe(false)
  fs.writeFileSync(log, '0123456789')
  expect(rotate(log, 10)).toBe(false)
  fs.writeFileSync(old, 'older')
  fs.appendFileSync(log, 'more')
  expect(rotate(log, 0)).toBe(false)
  expect(rotate(log, 10)).toBe(true)
  expect(fs.existsSync(log)).toBe(false)
  expect(fs.readFileSync(old, 'utf8')).toBe('0123456789more')
  fs.rmSync(dir, { recursive: true })
})

test('config: ONLY_FROM', () => {
  expect(loadConfig(env, '/app').onlyFrom).toEqual([])
  expect(loadConfig({ ...env, ONLY_FROM: ' Ana , Bob,,' }, '/app').onlyFrom).toEqual(['Ana', 'Bob'])
})

test('config: LOG_MAX_MB', () => {
  expect(loadConfig(env, '/app').logMaxBytes).toBe(5 * 2 ** 20)
  expect(loadConfig({ ...env, LOG_MAX_MB: '0' }, '/app').logMaxBytes).toBe(0)
  expect(() => loadConfig({ ...env, LOG_MAX_MB: 'big' }, '/app')).toThrow('LOG_MAX_MB should be a number')
})

test('within: gives up on a promise that never answers', async () => {
  expect(await within(Promise.resolve('ok'), 1000)).toBe('ok')
  await expect(within(new Promise(() => {}), 50, 'WhatsApp')).rejects.toThrow(StuckError)
  await expect(within(Promise.reject(new Error('boom')), 1000)).rejects.toThrow('boom')
})

test('config: NOTIFY_URL', () => {
  const c = loadConfig({ ...env, NOTIFY_URL: 'https://ntfy.sh/some-long-topic-123' }, '/app')
  expect(c).toMatchObject({ notifyUrl: 'https://ntfy.sh/some-long-topic-123', desktopNotify: true })
  expect(c.secrets).toContain('https://ntfy.sh/some-long-topic-123')
  expect(() => loadConfig({ ...env, NOTIFY_URL: 'my-topic' }, '/app')).toThrow('NOTIFY_URL')
})

test('notify posts the message to NOTIFY_URL and never throws', async () => {
  const got = []
  let status = 200
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      got.push({ title: req.headers.title, body })
      res.writeHead(status).end()
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const lines = []
  const log = createLog({ out: { log: (...a) => lines.push(a.join(' ')) } })
  const notifyUrl = `http://127.0.0.1:${server.address().port}/topic`
  try {
    await notify({ notifyUrl, desktopNotify: false }, log, 'WhatsApp logged this device out')
    expect(got).toEqual([{ title: 'wa-doorbell', body: 'WhatsApp logged this device out' }])
    status = 500
    await notify({ notifyUrl, desktopNotify: false }, log, 'again')
    expect(lines.join('\n')).toContain("couldn't send the notification")
    await notify(undefined, log, 'no config yet')
    expect(lines.join('\n')).toContain('no config yet')
  } finally {
    server.close()
  }
})

test('logs never show the chat link or the token', () => {
  const lines = []
  const log = createLog({ secrets: loadConfig(env, '/app').secrets, out: { log: (...a) => lines.push(a.join(' ')) } })
  log.error(`page.goto: net::ERR_FAILED at ${env.CHAT}`)
  log.info('token secret-token, code TestInvite0123456789')
  expect(lines.join('\n')).not.toMatch(/TestInvite|secret-token/)
})

test('retryAfter reads seconds and HTTP dates', () => {
  expect(retryAfter('120')).toBe(120e3)
  expect(retryAfter(new Date(1e12 + 90e3).toUTCString(), 1e12)).toBe(90e3)
  expect(retryAfter('soon')).toBe(0)
  expect(retryAfter(null)).toBe(0)
})

test.describe('out of Claude usage', () => {
  const now = new Date(2026, 11, 18, 14, 46)
  test('reads when the limit resets', () => {
    expect(resetsAt("You've hit your limit · resets 6am (America/Buenos_Aires)", now)).toEqual(new Date(2026, 11, 19, 6, 0))
    expect(resetsAt('5-hour limit reached ∙ resets 3:30pm', now)).toEqual(new Date(2026, 11, 18, 15, 30))
    expect(resetsAt('Claude AI usage limit reached|1797757200', now)).toEqual(new Date(1797757200e3))
    expect(resetsAt('something else', now)).toBeNull()
  })
  test('says why and waits until the reset', () => {
    const e = couldntRun({ subtype: 'success', is_error: true, result: "You've hit your limit · resets 6am" }, now)
    expect(e.message).toBe("claude couldn't run it (You've hit your limit · resets 6am)")
    expect(e.usageLimit).toBe(true)
    expect(e.retryAfterMs).toBe((15 * 60 + 14) * 60e3 + 60e3)
    const spend = couldntRun({ is_error: true, result: "You've hit your monthly spend limit · raise it at clau.de/usage-credits · your 5-hour limit resets 7:50pm (America/Argentina/Buenos_Aires)" }, new Date(2026, 11, 22, 17, 54))
    expect(spend.usageLimit).toBe(true)
    expect(spend.retryAfterMs).toBe((1 * 60 + 56) * 60e3 + 60e3)
    const after = couldntRun({ is_error: true, result: "You've hit your monthly spend limit · your 5-hour limit resets 7:50pm" }, new Date(2026, 11, 22, 19, 52))
    expect(after.usageLimit).toBe(true)
    expect(after.retryAfterMs).toBeUndefined()
    expect(couldntRun({ subtype: 'error_max_turns', is_error: true }, now).message).toBe("claude couldn't run it (error_max_turns)")
  })
})
