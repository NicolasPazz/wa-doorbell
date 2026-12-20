import fs from 'node:fs'
import { launch, uaFile } from './browser.mjs'
import { WhatsAppPage } from './pages/WhatsAppPage.mjs'
import { ScheduledTaskPage } from './pages/ScheduledTaskPage.mjs'

// Opens a window with WhatsApp Web (and the task on claude.ai, with RING_BY=web)
// and waits until you're logged in to both. What's already logged in just passes.
// The sessions stay in their own profile folder, apart from your browser.
export async function login({ config, log }) {
  const { profileDir, ringBy, taskUrl, timeoutMs, browser } = config
  const go = (page, url) =>
    page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs }).catch(() => {
      throw new Error(`${new URL(url).hostname} didn't load. If it opens in your usual browser, try BROWSER=chrome or BROWSER=msedge in .env`)
    })
  const ctx = await launch({ profileDir, headless: false, browser })
  try {
    const whatsapp = ctx.pages()[0] ?? (await ctx.newPage())
    await go(whatsapp, 'https://web.whatsapp.com/')
    await whatsapp.bringToFront().catch(() => {}) // in front of whatever you're doing, so you see the QR
    log.info('Log in to WhatsApp: scan the QR from your phone (Linked devices > Link a device)')
    const done = [new WhatsAppPage(whatsapp).waitLinked().then(() => log.ok('WhatsApp is ready'))]

    if (ringBy === 'web') {
      const claude = await ctx.newPage()
      await go(claude, taskUrl)
      log.info('Log in to Claude in the other tab (if Google says no, use your email)')
      done.push(new ScheduledTaskPage(claude).waitLoggedIn(taskUrl).then(() => log.ok('Claude is ready')))
    }

    await Promise.all(done)
    fs.writeFileSync(uaFile(profileDir), await whatsapp.evaluate(() => navigator.userAgent))
    await whatsapp.waitForTimeout(10e3) // let WhatsApp finish saving the session
  } finally {
    await ctx.close().catch(() => {})
  }
}
