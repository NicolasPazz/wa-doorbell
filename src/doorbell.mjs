import os from 'node:os'
import { InvitePage } from './pages/InvitePage.mjs'
import { WhatsAppPage } from './pages/WhatsAppPage.mjs'
import { ScheduledTaskPage } from './pages/ScheduledTaskPage.mjs'
import { LoggedOutError } from './errors.mjs'
import { fresh, inHours, summary } from './messages.mjs'
import { postWebhook } from './webhook.mjs'
import { runTrigger } from './cli.mjs'

const wait = ms => new Promise(r => setTimeout(r, ms))
const DAY = 24 * 60 * 60e3

export class Doorbell {
  open = false
  newest = null // the latest message waiting for a ring
  changedAt = 0
  held = null
  title = 'the chat'

  // alert: for what needs you (a login). The log, a notification, whatever the caller wires in.
  constructor({ page, config, store, log, now = Date.now, sleep = wait, alert = msg => log.warn(msg) }) {
    Object.assign(this, { config, store, log, now, sleep, alert })
    this.use(page)
  }

  use(page) {
    this.page = page
    this.invite = new InvitePage(page)
    this.whatsapp = new WhatsAppPage(page)
    this.open = false
  }

  async openChat() {
    const { chatUrl, timeoutMs, settleMs } = this.config
    this.log.info('opening the chat')
    // Not waiting for "load": WhatsApp Web can take minutes to fire it. waitReady waits for what matters.
    await this.page.goto(chatUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    if (await this.invite.isShown()) await this.invite.continueToWeb(timeoutMs)
    await this.whatsapp.waitReady(timeoutMs)
    await this.whatsapp.waitChat(timeoutMs)
    await this.sleep(settleMs)
    this.title = await this.whatsapp.chatTitle()
    this.open = true
    this.openedAt = this.now()
    this.log.info(`watching ${this.title}`)
  }

  // One look at the chat. The caller decides how often.
  async tick() {
    const { busyMs, quietMs } = this.config
    if (await this.whatsapp.isBusy()) {
      this.log.warn(`WhatsApp is open in another window, trying again in ${busyMs / 60e3} min`)
      await this.sleep(busyMs)
      await this.whatsapp.useHere()
      this.open = false
      return
    }
    // WhatsApp Web keeps growing over the days. A reload every few hours sets it back.
    if (this.open && this.config.reloadMs && this.now() - this.openedAt >= this.config.reloadMs) {
      // The memory too: when the PC runs out of it, everything here stops without a word.
      const gb = n => (n / 2 ** 30).toFixed(1)
      this.log.info(`reloading WhatsApp so it doesn't keep growing (this uses ${gb(process.memoryUsage().rss)} GB, the PC has ${gb(os.freemem())} of ${gb(os.totalmem())} GB free)`)
      this.open = false
    }
    if (!this.open || !(await this.whatsapp.isChatOpen())) await this.openChat()

    const rows = await this.whatsapp.messages()
    const state = this.store.get()
    if (!state.lastId && rows.length) this.store.save({ lastId: rows.at(-1).id })

    // Every new message starts the quiet countdown over.
    const news = fresh(rows, state.lastId, this.config.onlyFrom)
    const newest = news.at(-1)?.id ?? null
    if (newest !== this.newest) {
      this.newest = newest
      this.changedAt = this.now()
      if (newest) this.log.warn(`${news.length} new message${news.length > 1 ? 's' : ''}, waiting for ${quietMs / 60e3} min of quiet`)
    }
    if (newest && this.now() - this.changedAt >= quietMs && this.allowed()) await this.ring(news, rows.at(-1).id)
  }

  // The brakes, so a busy chat doesn't burn through runs. Says why once, not every tick.
  allowed() {
    const why = this.holdReason()
    if (why?.[0] !== this.held?.[0] && why) this.log.info(why[1])
    this.held = why
    return !why
  }

  holdReason() {
    const { maxPerDay, quietHours } = this.config
    const { lastFire = 0, fails = 0, attempts = [], retryAt = 0 } = this.store.get()
    const now = this.now()
    const left = Math.max(lastFire + this.pause(fails), retryAt) - now
    if (left > 0) return ['pause', `holding the ring ${Math.ceil(left / 60e3)} min, so runs don't pile up`]
    if (attempts.filter(t => now - t < DAY).length >= maxPerDay) return ['day', `already rang ${maxPerDay} times in 24 h, holding the ring`]
    if (inHours(new Date(now).getHours(), quietHours)) return ['night', `quiet hours (${quietHours}), ringing when they're over`]
    return null
  }

  // COOLDOWN_MIN between rings, doubling after each failure in a row, up to BACKOFF_MAX_MIN.
  pause(fails) {
    const { cooldownMs, backoffMaxMs } = this.config
    return Math.min(cooldownMs * 2 ** Math.max(0, fails - 1), Math.max(cooldownMs, backoffMaxMs))
  }

  async ring(news, lastId) {
    const { attempts = [], fails = 0 } = this.store.get()
    const now = this.now()
    this.store.save({ lastFire: now, attempts: [...attempts.filter(t => now - t < DAY), now] })
    try {
      const run = await this.ringers[this.config.ringBy](news)
      this.store.save({ lastId, fails: 0 })
      this.newest = null
      this.held = null
      this.alerted = false
      this.log.ok(`rang${run ? ` ${run}` : ''}`)
    } catch (e) {
      if (e instanceof LoggedOutError) throw e
      // Out of usage with a known reset, that's the time to try, not the backoff.
      const atReset = e.usageLimit && e.retryAfterMs != null
      const wait = atReset ? Math.max(e.retryAfterMs, this.config.cooldownMs) : Math.max(this.pause(fails + 1), e.retryAfterMs ?? 0)
      this.store.save({ fails: atReset ? 1 : fails + 1, retryAt: now + wait })
      this.log.error(`${e.message.split('\n')[0]}, trying again in ${wait / 60e3} min`)
      if (e.needsLogin && !this.alerted) {
        this.alerted = true
        await this.alert(`${e.message}. The messages wait until then.`)
      }
      if (e.usageLimit && !this.alerted) {
        this.alerted = true
        await this.alert(`${e.message.split('\n')[0]}. The messages wait until it resets.`)
      }
    }
  }

  ringers = {
    cli: () => runTrigger(this.config),
    api: news => this.callWebhook(news),
    web: () => this.runTask(),
  }

  // Opens the task in its own tab, clicks "Run now" and closes the tab.
  async runTask() {
    const tab = await this.page.context().newPage()
    try {
      const task = new ScheduledTaskPage(tab)
      await task.open(this.config.taskUrl, this.config.timeoutMs)
      return await task.runNow()
    } finally {
      await tab.close()
    }
  }

  async callWebhook(news) {
    const { webhookUrl, webhookToken } = this.config
    const res = await postWebhook({ url: webhookUrl, token: webhookToken, text: summary(this.title, news) })
    return res.claude_code_session_url
  }
}
