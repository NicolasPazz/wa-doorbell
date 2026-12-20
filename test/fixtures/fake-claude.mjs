// Stands in for the claude CLI in tests: writes down how it was called and
// answers like `claude -p --output-format json`. FAKE_CLAUDE picks the answer.
import fs from 'node:fs'

fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\n')

// Like the real one: with stdin open and nothing on it, it waits, warns, and here gives up.
const stdinClosed = await new Promise(resolve => {
  process.stdin.on('end', () => resolve(true)).resume()
  setTimeout(() => resolve(false), 2000).unref()
})
if (!stdinClosed) {
  console.error('Warning: no stdin data received in 3s, proceeding without it.')
  console.error('Error: stdin was never closed')
  process.exit(1)
}
const res = { type: 'result', subtype: 'success', is_error: false, permission_denials: [], result: 'STARTED cse_fake0001', total_cost_usd: 0.0042 }
switch (process.env.FAKE_CLAUDE) {
  case 'failed':
    res.result = 'FAILED the server answered 404'
    break
  case 'denied':
    res.permission_denials = [{ tool_name: 'RemoteTrigger' }]
    break
  case 'limit':
    res.is_error = true
    res.result = "You've hit your limit · resets 6am (America/Buenos_Aires)"
    break
  case 'crash':
    console.error('Warning: something minor')
    console.error('Error: the real reason')
    process.exit(1)
  case 'logged-out':
    console.error('Invalid API key · Please run /login')
    process.exit(1)
}
console.log(JSON.stringify(res))
