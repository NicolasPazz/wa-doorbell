import { test, expect, INVITE } from './fixtures.mjs'
import { InvitePage } from '../src/pages/InvitePage.mjs'
import { WhatsAppPage, LoggedOutError } from '../src/pages/WhatsAppPage.mjs'

test('InvitePage follows "Continue to WhatsApp Web" in the same tab', async ({ page, whatsapp }) => {
  const invite = new InvitePage(page)
  await page.goto(INVITE)
  expect(await invite.isShown()).toBe(true)
  await invite.continueToWeb()
  expect(page.url()).toContain('web.whatsapp.com/accept?code=TestInvite0123456789')
  expect(await invite.isShown()).toBe(false)
})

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
    { id: '3A0000000000000000A3', mine: false, meta: '', text: '' },
  ])
})

test('WhatsAppPage finds and clicks "Usar aquí"', async ({ page, whatsapp }) => {
  const wa = new WhatsAppPage(page)
  await page.goto('https://web.whatsapp.com/')
  expect(await wa.isBusy()).toBe(false)
  await whatsapp.showUseHere()
  expect(await wa.isBusy()).toBe(true)
  await wa.useHere()
  expect(await whatsapp.usedHere()).toBe(true)
  expect(await wa.isBusy()).toBe(false)
})

test('WhatsAppPage notices when the device was logged out', async ({ page, whatsapp }) => {
  whatsapp.logOut()
  await page.goto('https://web.whatsapp.com/')
  await expect(new WhatsAppPage(page).waitReady(5e3)).rejects.toThrow(LoggedOutError)
})
