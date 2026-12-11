import fs from 'node:fs'
import { exec, execFile } from 'node:child_process'

// Starts a scheduled task through the Claude Code CLI, like pressing "Run now":
// its RemoteTrigger tool can do it, and it's the only tool the CLI gets here.
// Needs `claude` installed and logged in with your claude.ai account.
export async function runTrigger({ claudeBin, claudeModel, claudeLean, claudeCwd, triggerId, taskName, timeoutMs }) {
  const prompt =
    `Use the RemoteTrigger tool with action run and trigger_id ${triggerId} to start the scheduled task '${taskName}' right now. ` +
    'Do nothing else. Answer with a single line: STARTED and the session id if it started, or FAILED and the reason if it did not.'
  const args = [
    '-p', prompt,
    '--tools', 'RemoteTrigger',
    '--permission-mode', 'bypassPermissions', // "run" always asks, and nobody is there to say yes
    '--model', claudeModel,
    '--max-turns', '5',
    '--output-format', 'json',
    // Most of what a call costs is the context the CLI loads by itself: its long
    // system prompt, MCP servers and connectors. None of that is needed to press a button.
    ...(claudeLean ? ['--strict-mcp-config', '--system-prompt', 'You start scheduled tasks with the RemoteTrigger tool and do nothing else.'] : []),
  ]
  fs.mkdirSync(claudeCwd, { recursive: true })
  const opts = { cwd: claudeCwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 10e6 }
  const out = await run(claudeBin, args, opts)
    .catch(e => (e.code === 'ENOENT' && claudeBin === 'claude' && process.platform === 'win32' ? run('claude.cmd', args, opts) : Promise.reject(e)))
    .catch(e => Promise.reject(Object.assign(new Error(explain(e, claudeBin)), { needsLogin: LOGGED_OUT.test(`${e.stderr} ${e.message}`) })))

  let res
  try {
    res = JSON.parse(out)
  } catch {
    throw new Error('claude answered something that is not JSON')
  }
  if (LOGGED_OUT.test(String(res.result))) throw Object.assign(new Error(explain({ message: res.result }, claudeBin)), { needsLogin: true })
  if (res.is_error || res.permission_denials?.length) throw new Error(`claude couldn't run it (${res.subtype ?? 'error'})`)
  const line = String(res.result ?? '').trim()
  if (!/^STARTED\b/i.test(line)) throw new Error(`claude says: ${line.split('\n')[0].slice(0, 200) || 'nothing'}`)
  const cost = typeof res.total_cost_usd === 'number' ? `US$${res.total_cost_usd.toFixed(3)} of usage` : ''
  return [line.match(/\b(cse|session)_\w+/)?.[0], cost].filter(Boolean).join(', ') || null
}

// A .cmd (claude installed with npm on Windows) only runs through cmd.exe, which
// needs every argument quoted by hand. None of ours has a double quote in it.
function run(bin, args, opts) {
  const viaCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)
  return new Promise((resolve, reject) => {
    const done = (err, stdout, stderr) => {
      if (stdout?.trim()) return resolve(stdout)
      reject(Object.assign(err ?? new Error('claude printed nothing'), { stderr }))
    }
    const child = viaCmd ? exec([bin, ...args].map(a => `"${a}"`).join(' '), opts, done) : execFile(bin, args, opts, done)
    // Running in the background there's no terminal: without an end to stdin,
    // claude waits for input and complains ("no stdin data received").
    child.stdin?.end()
  })
}

const LOGGED_OUT = /\/login|invalid api key|not logged in|oauth token (has )?expired/i

function explain(e, bin) {
  if (LOGGED_OUT.test(`${e.stderr ?? ''} ${e.message}`)) return 'the claude CLI is logged out: open a terminal, run claude and type /login'
  if (e.code === 'ENOENT') return `couldn't find ${bin}: install Claude Code or set CLAUDE_BIN to its full path`
  if (e.killed) return 'claude took too long to answer'
  // Its warnings come first. The line that says what went wrong is after them.
  const lines = String(e.stderr || e.message).split('\n').map(l => l.trim()).filter(Boolean)
  return `claude failed: ${lines.find(l => !/^warning\b/i.test(l)) ?? lines[0] ?? 'no reason given'}`
}
