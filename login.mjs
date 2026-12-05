import fs from 'node:fs'
import path from 'node:path'
import { profileDir } from './src/config.mjs'
import { launch, uaFile } from './src/browser.mjs'
import { createLog } from './src/log.mjs'
import { WhatsAppPage } from './src/pages/WhatsAppPage.mjs'

const dir = import.meta.dirname
try { process.loadEnvFile(path.join(dir, '.env')) } catch {}
const log = createLog()
const profile = profileDir(process.env, dir)

const ctx = await launch({ profileDir: profile, headless: false })
const page = ctx.pages()[0] ?? (await ctx.newPage())
await page.goto('https://web.whatsapp.com/')
log.info('Scan the QR with your phone: WhatsApp > Linked devices > Link a device')
try {
  await new WhatsAppPage(page).waitLinked()
} catch {
  log.error('The window closed before linking.')
  process.exit(1)
}
fs.writeFileSync(uaFile(profile), await page.evaluate(() => navigator.userAgent))
await page.waitForTimeout(10e3) // let WhatsApp finish saving the session
log.ok('Linked. Now run: npm start')
await ctx.close()
