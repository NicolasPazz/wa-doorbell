import { InvitePage } from './pages/InvitePage.mjs'
import { WhatsAppPage } from './pages/WhatsAppPage.mjs'
import { ScheduledTaskPage } from './pages/ScheduledTaskPage.mjs'
import { LoggedOutError } from './errors.mjs'
import { fresh, inHours, summary } from './messages.mjs'
import { postWebhook } from './webhook.mjs'

const wait = ms => new Promise(r => setTimeout(r, ms))

export class Doorbell {
  open = false
  seen = 0
  changedAt = 0
  title = 'the chat'

  constructor({ page, config, store, log, now = Date.now, sleep = wait }) {
    Object.assign(this, { config, store, log, now, sleep })
    this.use(page)
  }

  use(page) {
    this.page = page
    this.invite = new InvitePage(page)
    this.whatsapp = new WhatsAppPage(page)
    this.open = false
  }

  async openChat() {
    const { chat, timeoutMs, settleMs } = this.config
    this.log.info('opening the chat')
    await this.page.goto(chat)
    if (await this.invite.isShown()) await this.invite.continueToWeb()
    await this.whatsapp.waitReady(timeoutMs)
    await this.whatsapp.waitChat(timeoutMs)
    await this.sleep(settleMs)
    this.title = await this.whatsapp.chatTitle()
    this.open = true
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
    if (!this.open || !(await this.whatsapp.isChatOpen())) await this.openChat()

    const rows = await this.whatsapp.messages()
    const state = this.store.get()
    if (!state.lastId && rows.length) this.store.save({ lastId: rows.at(-1).id })

    const news = fresh(rows, state.lastId)
    if (news.length !== this.seen) {
      this.seen = news.length
      this.changedAt = this.now()
      if (this.seen) this.log.warn(`${this.seen} new message${this.seen > 1 ? 's' : ''}, waiting for ${quietMs / 60e3} min of quiet`)
    }
    if (this.seen && this.due()) await this.ring(news, rows.at(-1).id)
  }

  due() {
    const { quietMs, cooldownMs, quietHours } = this.config
    const now = this.now()
    const { lastFire = 0 } = this.store.get()
    return now - this.changedAt >= quietMs && now - lastFire >= cooldownMs && !inHours(new Date(now).getHours(), quietHours)
  }

  async ring(news, lastId) {
    this.store.save({ lastFire: this.now() })
    try {
      const run = this.config.ringBy === 'web' ? await this.runTask() : await this.callWebhook(news)
      this.store.save({ lastId })
      this.seen = 0
      this.log.ok(`rang${run ? ` ${run}` : ''}`)
    } catch (e) {
      if (e instanceof LoggedOutError) throw e
      this.log.error(`${e.message.split('\n')[0]}, trying again in ${this.config.cooldownMs / 60e3} min`)
    }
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
