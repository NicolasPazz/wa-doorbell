import { LoggedOutError } from '../errors.mjs'

// Every WhatsApp Web selector lives in this file. When WhatsApp changes its
// HTML and the doorbell goes quiet, this is the place to fix.
// Works with WhatsApp in English or Spanish.
const SEL = {
  app: '#pane-side',
  qr: 'canvas[aria-label*="QR" i], [data-ref] canvas',
  chat: '#main',
  title: '#main header [data-testid="conversation-info-header-chat-title"]',
  rows: '#main [role="row"] > [data-id]',
  bubble: '[data-testid="msg-container"]',
  mine: '[data-icon="tail-out"], span[aria-label="You:"], span[aria-label="Tú:"]',
  ticks: '[data-testid="msg-meta"] svg title', // sent / delivered / read only show on your own messages
  body: '[data-pre-plain-text]',
  text: '[data-testid="selectable-text"]',
  author: '[data-testid="author"]', // groups: who sent it, on the first of a run
  voice: '[data-testid="ptt_audio_body"]',
  voiceLength: '[aria-valuetext]', // "0:00/0:11"
  popup: '[data-testid="confirm-popup"]',
}
const USE_HERE = /^(use here|usar aquí)$/i

export class WhatsAppPage {
  constructor(page) {
    this.page = page
    this.useHereButton = page.locator(SEL.popup).getByRole('button', { name: USE_HERE })
  }

  async waitReady(timeout) {
    await this.page.waitForSelector(`${SEL.app}, ${SEL.qr}`, { timeout })
    if (await this.page.locator(SEL.qr).count()) throw new LoggedOutError('WhatsApp logged this device out')
  }

  waitLinked() {
    return this.page.waitForSelector(SEL.app, { timeout: 0 })
  }

  waitChat(timeout) {
    return this.page.waitForSelector(SEL.chat, { timeout })
  }

  async isChatOpen() {
    return (await this.page.locator(SEL.chat).count()) > 0
  }

  async chatTitle() {
    const title = await this.page.locator(SEL.title).first().textContent({ timeout: 5e3 }).catch(() => null)
    return title?.trim() || 'the chat'
  }

  isBusy() {
    return this.useHereButton.isVisible()
  }

  useHere() {
    return this.useHereButton.click({ timeout: 5e3 }).catch(() => {})
  }

  async messages() {
    // Rows far from the bottom are empty placeholders until they scroll into view.
    await this.page.locator(SEL.rows).last().scrollIntoViewIfNeeded({ timeout: 5e3 }).catch(() => {})
    return this.page.$$eval(SEL.rows, readRows, SEL)
  }
}

// Runs inside the page, so it can only use what it gets as arguments.
function readRows(rows, SEL) {
  return rows.map(row => {
    const id = row.dataset.id
    if (!row.querySelector(SEL.bubble)) return { id, mine: null }
    const ticks = [...row.querySelectorAll(SEL.ticks)].some(t => /read|sent|deliver|check|pending|time/i.test(t.textContent))
    const mine = ticks || !!row.querySelector(SEL.mine)
    const body = row.querySelector(SEL.body)
    if (!body) {
      // Voice notes, photos, stickers: no text to copy, so say what it is and who sent it.
      const author = row.querySelector(SEL.author)?.textContent.trim()
      const length = row.querySelector(SEL.voiceLength)?.getAttribute('aria-valuetext')?.split('/')[1]
      const voice = row.querySelector(SEL.voice) ? `voice message${length ? ` (${length})` : ''}` : ''
      return { id, mine, meta: author ? `${author}: ` : '', text: voice }
    }
    const text = body.querySelector(SEL.text)?.cloneNode(true)
    text?.querySelectorAll('img[alt]').forEach(img => img.replaceWith(img.alt)) // emojis are images
    return { id, mine, meta: body.dataset.prePlainText ?? '', text: text?.textContent.trim() ?? '' }
  })
}
