// Stands in for the claude CLI in tests: writes down how it was called and
// answers like `claude -p --output-format json`. FAKE_CLAUDE picks the answer.
import fs from 'node:fs'

fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\n')
const res = { type: 'result', subtype: 'success', is_error: false, permission_denials: [], result: 'STARTED cse_fake0001', total_cost_usd: 0.0042 }
switch (process.env.FAKE_CLAUDE) {
  case 'failed':
    res.result = 'FAILED the server answered 404'
    break
  case 'denied':
    res.permission_denials = [{ tool_name: 'RemoteTrigger' }]
    break
  case 'logged-out':
    console.error('Invalid API key · Please run /login')
    process.exit(1)
}
console.log(JSON.stringify(res))
