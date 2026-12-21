import fs from 'node:fs'
import path from 'node:path'

export class ConfigError extends Error {}

// The three ways to run the task, and what each one needs.
const RINGS = { cli: 'TRIGGER_ID', api: 'WEBHOOK_URL', web: 'TASK_URL' }

export function loadConfig(env, dir) {
  const problems = []
  const number = (name, def, unit = 1) => {
    const v = Number(env[name] || def)
    if (!(v >= 0)) problems.push(`${name} should be a number`)
    return v * unit
  }
  const bool = (name, def) => {
    const v = (env[name] || String(def)).toLowerCase()
    if (!/^(true|false|yes|no|1|0)$/.test(v)) problems.push(`${name} should be true or false`)
    return /^(true|yes|1)$/.test(v)
  }
  const min = (name, def) => number(name, def, 60e3)
  const sec = (name, def) => number(name, def, 1e3)

  const chat = env.CHAT ?? ''
  const browser = (env.BROWSER || 'chromium').toLowerCase()
  if (!['chromium', 'chrome', 'msedge'].includes(browser)) problems.push('BROWSER should be chromium, chrome or msedge')
  const root = path.resolve(dir, env.PROFILE_DIR || 'profile')
  const chatOk = isLink(chat, h => h === 'wa.me' || h.endsWith('whatsapp.com'))
  if (!chatOk) problems.push('CHAT should be the chat link: https://chat.whatsapp.com/... for a group, https://web.whatsapp.com/send?phone=... for a contact')

  // With only one way set up, that's the one. With more, RING_BY picks.
  const ready = Object.keys(RINGS).filter(k => env[RINGS[k]])
  const ringBy = env.RING_BY || (ready.length === 1 ? ready[0] : '')
  if (!ready.length) problems.push('Set how to run the task: TRIGGER_ID (cli), WEBHOOK_URL (api) or TASK_URL (web)')
  else if (!ringBy) problems.push(`Pick how to run the task with RING_BY=${ready.join(' or RING_BY=')}`)
  else if (!RINGS[ringBy]) problems.push('RING_BY should be cli, api or web')
  else if (!env[RINGS[ringBy]]) problems.push(`RING_BY=${ringBy} needs ${RINGS[ringBy]}`)

  const taskUrl = env.TASK_URL ?? ''
  const webhookUrl = env.WEBHOOK_URL ?? ''
  const triggerId = env.TRIGGER_ID ?? ''
  if (taskUrl && !isLink(taskUrl, h => h === 'claude.ai')) problems.push('TASK_URL should be the scheduled task page, https://claude.ai/...')
  if (webhookUrl && !/^https?:\/\/\S+$/.test(webhookUrl)) problems.push('WEBHOOK_URL should be an http(s) URL')
  if (triggerId && !/^trig_\w+$/.test(triggerId)) problems.push('TRIGGER_ID should look like trig_01AbC...')
  if (env.CLAUDE_CWD && !fs.existsSync(path.resolve(dir, env.CLAUDE_CWD))) problems.push(`CLAUDE_CWD doesn't exist: ${env.CLAUDE_CWD}`)
  if (env.NOTIFY_URL && !/^https?:\/\/\S+$/.test(env.NOTIFY_URL)) problems.push('NOTIFY_URL should be an http(s) URL')
  if (env.QUIET_HOURS && !/^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(env.QUIET_HOURS)) problems.push('QUIET_HOURS should look like 23-8')

  const config = {
    chat,
    chatUrl: chatOk ? webLink(chat) : '',
    ringBy,
    taskUrl,
    webhookUrl,
    webhookToken: env.WEBHOOK_TOKEN ?? '',
    triggerId,
    // It goes inside a command line, so nothing that cmd.exe would read as syntax.
    taskName: (env.TASK_NAME || 'the scheduled task').replace(/["'%^&|<>!`$]/g, ''),
    claudeBin: env.CLAUDE_BIN || 'claude',
    claudeModel: env.CLAUDE_MODEL || 'haiku',
    claudeLean: bool('CLAUDE_LEAN', true),
    headless: bool('HEADLESS', true),
    saveMemory: bool('SAVE_MEMORY', true),
    reloadMs: number('RELOAD_HOURS', 6, 3600e3),
    notifyUrl: env.NOTIFY_URL ?? '',
    desktopNotify: bool('DESKTOP_NOTIFY', true),
    // An empty folder, so the CLI doesn't pick up any project's CLAUDE.md or settings.
    claudeCwd: path.resolve(dir, env.CLAUDE_CWD || path.join(root, 'claude-cwd')),
    quietMs: min('QUIET_MIN', 5),
    cooldownMs: min('COOLDOWN_MIN', 30),
    backoffMaxMs: min('BACKOFF_MAX_MIN', 240),
    maxPerDay: number('MAX_PER_DAY', 12),
    busyMs: min('BUSY_MIN', 10),
    quietHours: env.QUIET_HOURS ?? '',
    onlyFrom: (env.ONLY_FROM ?? '').split(',').map(s => s.trim()).filter(Boolean),
    pollMs: sec('POLL_SEC', 10),
    retryMs: sec('RETRY_SEC', 30),
    timeoutMs: sec('TIMEOUT_SEC', 120),
    settleMs: sec('SETTLE_SEC', 3),
    browser,
    profileDir: path.join(root, browser), // one per browser: they can't open each other's profiles
    stateFile: path.resolve(dir, env.STATE_FILE || 'state.json'),
    logMaxBytes: number('LOG_MAX_MB', 5, 2 ** 20),
  }
  if (problems.length) throw new ConfigError(problems.join('\n'))
  // Anything that shouldn't end up in a log file.
  config.secrets = [chat, id(chat), taskUrl, webhookUrl, config.webhookToken, triggerId, config.notifyUrl, ...`${taskUrl} ${webhookUrl}`.match(/trig_\w+/g) ?? []]
    .filter(s => s.length >= 6)
  return Object.freeze(config)
}

// Invite and wa.me links land on a page that tries to open the WhatsApp app, and
// the browser stops to ask about it. Going straight to WhatsApp Web skips all that.
function webLink(s) {
  const u = new URL(s)
  const last = u.pathname.split('/').filter(Boolean).at(-1) ?? ''
  if (u.hostname === 'chat.whatsapp.com') return `https://web.whatsapp.com/accept?code=${last}`
  if (u.hostname === 'wa.me') return `https://web.whatsapp.com/send?phone=${last.replace(/\D/g, '')}`
  return s
}

function isLink(s, host) {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && host(u.hostname)
  } catch {
    return false
  }
}

// The invite code or phone number: whatever identifies the chat.
function id(s) {
  const u = new URL(s)
  return u.searchParams.get('phone') ?? u.pathname.split('/').filter(Boolean).at(-1) ?? ''
}
