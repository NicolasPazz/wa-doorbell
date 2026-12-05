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
  if (!isChatLink(chat)) problems.push('CHAT should be the chat link: https://chat.whatsapp.com/... for a group, https://web.whatsapp.com/send?phone=... for a contact')
  if (!/^https?:\/\/\S+$/.test(env.WEBHOOK_URL ?? '')) problems.push('WEBHOOK_URL should be an http(s) URL')
  if (env.QUIET_HOURS && !/^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(env.QUIET_HOURS)) problems.push('QUIET_HOURS should look like 23-8')

  const config = {
    chat,
    webhookUrl: env.WEBHOOK_URL,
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
  config.secrets = [chat, chatCode(chat), config.webhookToken].filter(s => s.length >= 6)
  return Object.freeze(config)
}

function isChatLink(s) {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && (u.hostname === 'wa.me' || u.hostname.endsWith('whatsapp.com'))
  } catch {
    return false
  }
}

// The invite code or the phone number: whatever identifies the chat.
function chatCode(s) {
  const u = new URL(s)
  return u.searchParams.get('phone') ?? u.pathname.split('/').filter(Boolean).at(-1) ?? ''
}
