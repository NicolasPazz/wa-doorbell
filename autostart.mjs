import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { createLog } from './src/log.mjs'
import { startupFile, startupScript } from './src/autostart.mjs'

// npm run autostart: start the doorbell in the background now and every time you log in.
// npm run autostart:off: stop it and take it out of Windows' startup.
const dir = import.meta.dirname
const log = createLog()
if (process.platform !== 'win32') {
  log.error('This is for Windows. Elsewhere, a process manager does it (systemd, launchd, pm2).')
  process.exit(1)
}

const file = startupFile(process.env.APPDATA)
const pidFile = path.join(dir, 'doorbell.pid')

if (process.argv[2] === 'off') {
  fs.rmSync(file, { force: true })
  if (stop()) log.ok('Stopped it.')
  log.ok("It won't start with Windows anymore.")
} else {
  if (running()) {
    log.error('It is already running. To restart it: npm run autostart:off, then npm run autostart')
    process.exit(1)
  }
  fs.writeFileSync(file, startupScript(dir, process.execPath))
  // Started from a Claude Code session, the doorbell would inherit its environment,
  // and the `claude -p` it runs then fails. So it gets the environment without it.
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([k]) => k !== 'CLAUDECODE' && k !== 'ANTHROPIC_BASE_URL' && !k.startsWith('CLAUDE_CODE_')))
  spawn('wscript.exe', [file], { detached: true, stdio: 'ignore', env }).unref()
  log.ok('Running in the background now, and every time you log in. It writes to doorbell.log.')
  log.info('To stop it: npm run autostart:off')
}

// The pid it left behind, only if that pid is still a node process (Windows reuses them).
function running() {
  try {
    const pid = Number(fs.readFileSync(pidFile, 'utf8'))
    return execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8' }).toLowerCase().includes('node.exe') && pid
  } catch {
    return false
  }
}

function stop() {
  // The startup script starts it again when it stops, so that loop goes first.
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_Process -Filter "name='wscript.exe'" | ? { $_.CommandLine -like '*wa-doorbell.vbs*' } | % { Stop-Process -Id $_.ProcessId -Force }`], { stdio: 'ignore', windowsHide: true })
  } catch {}
  const pid = running()
  if (pid) process.kill(pid)
  fs.rmSync(pidFile, { force: true })
  return !!pid
}
