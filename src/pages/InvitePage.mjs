// chat.whatsapp.com: where a group invite link lands, with its
// "Continue to WhatsApp Web" button.
export class InvitePage {
  constructor(page) {
    this.page = page
    this.webButton = page.locator('#whatsapp-web-button')
  }

  async isShown() {
    return (await this.webButton.count()) > 0
  }

  // The button opens a new tab, so follow its link in this one instead.
  async continueToWeb(timeout) {
    const href = await this.webButton.getAttribute('href')
    await this.page.goto(new URL(href, this.page.url()).href, { waitUntil: 'domcontentloaded', timeout })
  }
}
