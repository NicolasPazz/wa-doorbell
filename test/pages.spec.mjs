import { test, expect, INVITE, TASK } from './fixtures.mjs'
import { InvitePage } from '../src/pages/InvitePage.mjs'
import { WhatsAppPage } from '../src/pages/WhatsAppPage.mjs'
import { ScheduledTaskPage } from '../src/pages/ScheduledTaskPage.mjs'
import { LoggedOutError } from '../src/errors.mjs'

test('InvitePage follows "Continue to WhatsApp Web" in the same tab', async ({ page, whatsapp }) => {
  const invite = new InvitePage(page)
  await page.goto(INVITE)
  expect(await invite.isShown()).toBe(true)
  await invite.continueToWeb()
  expect(page.url()).toContain('web.whatsapp.com/accept?code=TestInvite0123456789')
  expect(await invite.isShown()).toBe(false)
})

test('WhatsAppPage notices when the device was logged out', async ({ page, whatsapp }) => {
  whatsapp.logOut()
  await page.goto('https://web.whatsapp.com/')
  await expect(new WhatsAppPage(page).waitReady(5e3)).rejects.toThrow(LoggedOutError)
})

test('ScheduledTaskPage notices when claude.ai logged you out', async ({ page, claude }) => {
  claude.logOut()
  await expect(new ScheduledTaskPage(page).open(TASK, 5e3)).rejects.toThrow(LoggedOutError)
})

for (const lang of ['es', 'en']) {
  test.describe(`in ${lang}`, () => {
    test.use({ lang })

    test('WhatsAppPage reads who wrote what', async ({ page, whatsapp }) => {
      const wa = new WhatsAppPage(page)
      await page.goto('https://web.whatsapp.com/')
      await wa.waitReady(5e3)
      expect(await wa.chatTitle()).toBe('Book club')
      expect(await wa.messages()).toEqual([
        { id: '120363000000create1796000000', mine: null },
        { id: '3A0000000000000000A1', mine: null },
        { id: '3A0000000000000000A2', mine: false, meta: '[9:15 p. m., 3/12/2026] Ana: ', text: "Who's bringing the cake? 🎂" },
        { id: '3EB0000000000000000B1', mine: true, meta: '[9:16 p. m., 3/12/2026] Sam: ', text: 'me!' },
        { id: '3EB0000000000000000B2', mine: true, meta: '[9:16 p. m., 3/12/2026] Sam: ', text: 'chocolate ok?' },
        { id: '3EB0000000000000000B3', mine: true, meta: '', text: 'voice message (0:49)' },
        { id: '3A0000000000000000A3', mine: false, meta: 'Bob: ', text: 'voice message (0:11)' },
      ])
    })

    test('WhatsAppPage finds and clicks "Use here"', async ({ page, whatsapp }) => {
      const wa = new WhatsAppPage(page)
      await page.goto('https://web.whatsapp.com/')
      expect(await wa.isBusy()).toBe(false)
      await whatsapp.showUseHere()
      expect(await wa.isBusy()).toBe(true)
      await wa.useHere()
      expect(await whatsapp.usedHere()).toBe(true)
      expect(await wa.isBusy()).toBe(false)
    })

    test('ScheduledTaskPage clicks "Run now" once and returns the new run', async ({ page, claude }) => {
      const task = new ScheduledTaskPage(page)
      await task.open(TASK, 5e3)
      expect(await task.runNow()).toBe('https://claude.ai/cowork/cse_test0001')
      expect(claude.runs()).toBe(1)
    })
  })
}
