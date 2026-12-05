import path from 'node:path'

export class ConfigError extends Error {}

export const profileDir = (env, dir) => path.resolve(dir, env.PROFILE_DIR || 'profile')

export function loadConfig(env, dir) {
  const problems = []
  const number = (name, def, unit) => {
    const v = Number(env[name] || def)
    if (!(v >= 0)) problems.push(`${name} should be a number`)
    return v * unit
  }
  const min = (name, def) => number(name, def, 60e3)
  const sec = (name, def) => number(name, def, 1e3)

  const chat = env.CHAT ?? ''
  const taskUrl = env.TASK_URL ?? ''
  const webhookUrl = env.WEBHOOK_URL ?? ''
  if (!isLink(chat, h => h === 'wa.me' || h.endsWith('whatsapp.com'))) problems.push('CHAT should be the chat link: https://chat.whatsapp.com/... for a group, https://web.whatsapp.com/send?phone=... for a contact')
  // web: click "Run now" on claude.ai. api: POST to WEBHOOK_URL. With only one of them set, that's the one.
  const ringBy = env.RING_BY || (taskUrl && !webhookUrl ? 'web' : webhookUrl && !taskUrl ? 'api' : '')
  if (!taskUrl && !webhookUrl) problems.push('Set TASK_URL (to click Run now on claude.ai) or WEBHOOK_URL (to call an API trigger)')
  else if (!ringBy) problems.push('TASK_URL and WEBHOOK_URL are both set: pick one with RING_BY=web or RING_BY=api')
  else if (ringBy !== 'web' && ringBy !== 'api') problems.push('RING_BY should be web or api')
  else if (ringBy === 'web' && !taskUrl) problems.push('RING_BY=web needs TASK_URL')
  else if (ringBy === 'api' && !webhookUrl) problems.push('RING_BY=api needs WEBHOOK_URL')
  if (taskUrl && !isLink(taskUrl, h => h === 'claude.ai')) problems.push('TASK_URL should be the scheduled task page, https://claude.ai/...')
  if (webhookUrl && !/^https?:\/\/\S+$/.test(webhookUrl)) problems.push('WEBHOOK_URL should be an http(s) URL')
  if (env.QUIET_HOURS && !/^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(env.QUIET_HOURS)) problems.push('QUIET_HOURS should look like 23-8')

  const config = {
    chat,
    ringBy,
    taskUrl,
    webhookUrl,
    webhookToken: env.WEBHOOK_TOKEN ?? '',
    quietMs: min('QUIET_MIN', 5),
    cooldownMs: min('COOLDOWN_MIN', 30),
    busyMs: min('BUSY_MIN', 10),
    quietHours: env.QUIET_HOURS ?? '',
    pollMs: sec('POLL_SEC', 10),
    retryMs: sec('RETRY_SEC', 30),
    timeoutMs: sec('TIMEOUT_SEC', 120),
    settleMs: sec('SETTLE_SEC', 3),
    profileDir: profileDir(env, dir),
    stateFile: path.resolve(dir, env.STATE_FILE || 'state.json'),
  }
  if (problems.length) throw new ConfigError(problems.join('\n'))
  // Anything that shouldn't end up in a log file.
  config.secrets = [chat, id(chat), taskUrl, webhookUrl, config.webhookToken, ...`${taskUrl} ${webhookUrl}`.match(/trig_\w+/g) ?? []]
    .filter(s => s.length >= 6)
  return Object.freeze(config)
}

function isLink(s, host) {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && host(u.hostname)
  } catch {
    return false
  }
}

// The invite code, phone number or task id: whatever identifies it.
function id(s) {
  if (!s) return ''
  const u = new URL(s)
  return u.searchParams.get('phone') ?? u.pathname.split('/').filter(Boolean).at(-1) ?? ''
}
