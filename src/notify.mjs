import { execFile } from 'node:child_process'

// For when the doorbell needs you (a session expired, it stopped): it says so in
// the log, in a Windows notification, and on NOTIFY_URL if there's one, for
// example an ntfy.sh topic to get it on your phone. Never throws.
export async function notify({ notifyUrl, desktopNotify } = {}, log, message) {
  log.warn(message)
  const sends = []
  if (notifyUrl) sends.push(push(notifyUrl, message))
  if (desktopNotify && process.platform === 'win32') sends.push(toast(message))
  for (const r of await Promise.allSettled(sends)) {
    if (r.status === 'rejected') log.error(`couldn't send the notification: ${r.reason.message.split('\n')[0]}`)
  }
}

async function push(url, message) {
  const res = await fetch(url, { method: 'POST', body: message, headers: { title: 'wa-doorbell' }, signal: AbortSignal.timeout(15e3) })
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`)
}

// Windows PowerShell can show a notification under its own name, nothing to install.
// The message goes in through an environment variable, so no quoting can break it.
const TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
$text.Item(0).AppendChild($xml.CreateTextNode('wa-doorbell')) | Out-Null
$text.Item(1).AppendChild($xml.CreateTextNode($env:DOORBELL_MESSAGE)) | Out-Null
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`

function toast(message) {
  return new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', TOAST],
      { env: { ...process.env, DOORBELL_MESSAGE: message }, windowsHide: true, timeout: 30e3 },
      err => (err ? reject(err) : resolve())))
}
