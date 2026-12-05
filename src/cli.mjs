import fs from 'node:fs'
import { exec, execFile } from 'node:child_process'

// Starts a scheduled task through the Claude Code CLI, like pressing "Run now":
// its RemoteTrigger tool can do it, and it's the only tool the CLI gets here.
// Needs `claude` installed and logged in with your claude.ai account.
export async function runTrigger({ claudeBin, claudeModel, claudeCwd, triggerId, taskName, timeoutMs }) {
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
  ]
  fs.mkdirSync(claudeCwd, { recursive: true })
  const opts = { cwd: claudeCwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 10e6 }
  const out = await run(claudeBin, args, opts)
    .catch(e => (e.code === 'ENOENT' && claudeBin === 'claude' && process.platform === 'win32' ? run('claude.cmd', args, opts) : Promise.reject(e)))
    .catch(e => Promise.reject(new Error(explain(e, claudeBin))))

  let res
  try {
    res = JSON.parse(out)
  } catch {
    throw new Error('claude answered something that is not JSON')
  }
  if (res.is_error || res.permission_denials?.length) throw new Error(`claude couldn't run it (${res.subtype ?? 'error'})`)
  const line = String(res.result ?? '').trim()
  if (!/^STARTED\b/i.test(line)) throw new Error(`claude says: ${line.split('\n')[0].slice(0, 200) || 'nothing'}`)
  return line.match(/\b(cse|session)_\w+/)?.[0] ?? null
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
    if (viaCmd) exec([bin, ...args].map(a => `"${a}"`).join(' '), opts, done)
    else execFile(bin, args, opts, done)
  })
}

function explain(e, bin) {
  if (e.code === 'ENOENT') return `couldn't find ${bin}: install Claude Code or set CLAUDE_BIN to its full path`
  if (e.killed) return 'claude took too long to answer'
  return `claude failed: ${String(e.stderr || e.message).trim().split('\n')[0]}`
}
