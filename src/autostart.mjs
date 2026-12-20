import path from 'node:path'

export const startupFile = appData => path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'wa-doorbell.vbs')

// A .vbs in the Startup folder is the simplest way to start a console program
// with Windows without a console window (the 0 in Run). It also starts it again
// if it stops: after 1 min, doubling up to 30 if it keeps stopping right away,
// until npm run autostart:off deletes this file. Before each start, doorbell.log
// gets rotated if it's past LOG_MAX_MB.
//
// It also watches doorbell.heartbeat, which the doorbell touches all the time and
// which says how many minutes it may go quiet. When the PC ran out of memory the
// doorbell froze for a day, timers and all, so nothing inside it could notice:
// past that time this kills it (and its browser) and starts it again.
export function startupScript(dir, node) {
  const cmd = `cmd /c cd /d "${dir}" && "${node}" watch.mjs --rotate-log && "${node}" watch.mjs --autostart >> doorbell.log 2>&1`
  const q = s => s.replaceAll('"', '""')
  return [
    'Set shell = CreateObject("WScript.Shell")',
    'Set files = CreateObject("Scripting.FileSystemObject")',
    `dir = "${q(dir)}"`,
    'beat = dir & "\\doorbell.heartbeat"',
    'wait = 1',
    'Do While files.FileExists(WScript.ScriptFullName)',
    '  started = Now',
    '  If files.FileExists(beat) Then files.DeleteFile beat',
    `  shell.Run "${q(cmd)}", 0, False`,
    '  WScript.Sleep 10000',
    '  Do While Running() And files.FileExists(WScript.ScriptFullName)',
    '    If Frozen() Then',
    '      For Each p In Doorbells()',
    '        shell.Run "taskkill /PID " & p.ProcessId & " /T /F", 0, True',
    '      Next',
    '      WScript.Sleep 5000',
    '      Note "it stopped answering (the PC may be out of memory), restarting it"',
    '    Else',
    '      WScript.Sleep 60000',
    '    End If',
    '  Loop',
    '  If DateDiff("n", started, Now) > 10 Then wait = 1 Else wait = wait * 2',
    '  If wait > 30 Then wait = 30',
    '  If files.FileExists(WScript.ScriptFullName) Then WScript.Sleep wait * 60000',
    'Loop',
    '',
    'Function Doorbells()',
    '  Set Doorbells = GetObject("winmgmts:\\\\.\\root\\cimv2").ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = \'node.exe\' AND CommandLine LIKE \'%watch.mjs --autostart%\'")',
    'End Function',
    '',
    'Function Running()',
    '  Running = Doorbells().Count > 0',
    'End Function',
    '',
    '\' No heartbeat 5 min after starting, or one older than the minutes it allows.',
    'Function Frozen()',
    '  Frozen = False',
    '  If Not files.FileExists(beat) Then',
    '    Frozen = DateDiff("n", started, Now) > 5',
    '    Exit Function',
    '  End If',
    '  On Error Resume Next',
    '  allowed = 30',
    '  Set f = files.OpenTextFile(beat, 1)',
    '  allowed = CInt(f.ReadAll)',
    '  f.Close',
    '  If allowed < 5 Then allowed = 30',
    '  Frozen = DateDiff("n", files.GetFile(beat).DateLastModified, Now) > allowed',
    '  On Error GoTo 0',
    'End Function',
    '',
    'Sub Note(text)',
    '  On Error Resume Next',
    '  Set f = files.OpenTextFile(dir & "\\doorbell.log", 8, True)',
    '  f.WriteLine Year(Now) & "-" & Right("0" & Month(Now), 2) & "-" & Right("0" & Day(Now), 2) & " " & FormatDateTime(Now, 4) & ":" & Right("0" & Second(Now), 2) & " " & text',
    '  f.Close',
    '  On Error GoTo 0',
    'End Sub',
    '',
  ].join('\r\n')
}
