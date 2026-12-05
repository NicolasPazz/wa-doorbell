import path from 'node:path'

export const startupFile = appData => path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'wa-doorbell.vbs')

// A .vbs in the Startup folder is the simplest way to start a console program
// with Windows without a console window. 0 = hidden.
export function startupScript(dir, node) {
  const cmd = `cmd /c cd /d "${dir}" && "${node}" watch.mjs >> doorbell.log 2>&1`
  return `CreateObject("WScript.Shell").Run "${cmd.replaceAll('"', '""')}", 0\r\n`
}
