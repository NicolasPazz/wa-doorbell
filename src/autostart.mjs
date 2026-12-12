import path from 'node:path'

export const startupFile = appData => path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'wa-doorbell.vbs')

// A .vbs in the Startup folder is the simplest way to start a console program
// with Windows without a console window (the 0 in Run). It also starts it again
// if it stops: after 1 min, doubling up to 30 if it keeps stopping right away,
// until npm run autostart:off deletes this file. Before each start, doorbell.log
// gets rotated if it's past LOG_MAX_MB.
export function startupScript(dir, node) {
  const cmd = `cmd /c cd /d "${dir}" && "${node}" watch.mjs --rotate-log && "${node}" watch.mjs >> doorbell.log 2>&1`
  return [
    'Set shell = CreateObject("WScript.Shell")',
    'Set files = CreateObject("Scripting.FileSystemObject")',
    'wait = 1',
    'Do While files.FileExists(WScript.ScriptFullName)',
    '  started = Now',
    `  shell.Run "${cmd.replaceAll('"', '""')}", 0, True`,
    '  If DateDiff("n", started, Now) > 10 Then wait = 1 Else wait = wait * 2',
    '  If wait > 30 Then wait = 30',
    '  WScript.Sleep wait * 60000',
    'Loop',
    '',
  ].join('\r\n')
}
