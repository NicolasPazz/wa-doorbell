import path from 'node:path'
import { profileDir } from './src/config.mjs'
import { createLog } from './src/log.mjs'
import { login } from './src/login.mjs'

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}
const log = createLog()

try {
  await login({ profileDir: profileDir(process.env, dir), taskUrl: process.env.TASK_URL, log })
  log.ok('All set. Now run: npm start')
} catch {
  log.error('The window closed before you finished.')
  process.exit(1)
}
