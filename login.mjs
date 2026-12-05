import path from 'node:path'
import { loadConfig } from './src/config.mjs'
import { createLog } from './src/log.mjs'
import { login } from './src/login.mjs'

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}
let log = createLog()

try {
  const config = loadConfig(process.env, dir)
  log = createLog({ secrets: config.secrets })
  await login({ config, log })
  log.ok('All set. Now run: npm start')
} catch (e) {
  log.error(/Target .*closed|has been closed/.test(e.message) ? 'The window closed before you finished.' : e.message)
  process.exit(1)
}
