import { LoggedOutError } from '../errors.mjs'

const RUN_NOW = /^(run now|ejecutar ahora)$/i

// claude.ai: a scheduled task's page, with its "Run now" button and its run history.
export class ScheduledTaskPage {
  constructor(page) {
    this.page = page
    this.runButton = page.getByRole('button', { name: RUN_NOW })
    this.loginForm = page.locator('input[type="email"]')
    this.history = page.locator('div:has(> h2:text-matches("^(history|historial)$", "i")) > ul a[href]')
  }

  async open(url, timeout) {
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout })
    await this.runButton.or(this.loginForm).first().waitFor({ timeout })
    if (await this.loginForm.count()) throw new LoggedOutError('claude.ai logged you out')
  }

  // For the login window: waits as long as it takes, and goes back to the
  // task when claude.ai drops you somewhere else after logging in.
  async waitLoggedIn(url) {
    for (;;) {
      if (await this.runButton.isVisible()) return
      const at = new URL(this.page.url())
      const loggingIn = at.hostname !== 'claude.ai' || /^\/(login|magic-link|oauth|sso)/.test(at.pathname)
      if (!loggingIn && !at.href.startsWith(url)) await this.page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {})
      await this.page.waitForTimeout(3e3)
    }
  }

  // Clicks "Run now" and returns the new run's link once it shows up in the
  // history, or null if it doesn't show up in time. Never clicks twice.
  async runNow(timeout = 15e3) {
    const before = await this.latestRun()
    await this.runButton.click({ timeout: 10e3 })
    for (const end = Date.now() + timeout; Date.now() < end; await this.page.waitForTimeout(500)) {
      const run = await this.latestRun()
      if (run && run !== before) return new URL(run, this.page.url()).href
    }
    return null
  }

  latestRun() {
    return this.history.first().getAttribute('href', { timeout: 1e3 }).catch(() => null)
  }
}
