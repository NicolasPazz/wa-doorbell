import fs from 'node:fs'
import { test, expect } from '@playwright/test'
import { launch, uaFile, isMedia } from '../src/browser.mjs'

test('isMedia: photos, voice notes, profile pictures and fonts, not the app', () => {
  expect(isMedia('https://mmg.whatsapp.net/v/t62/photo.enc', 'fetch')).toBe(true)
  expect(isMedia('https://pps.whatsapp.net/v/t61/avatar.jpg', 'fetch')).toBe(true)
  expect(isMedia('https://media-eze1-1.cdn.whatsapp.net/v/t62/voice.enc', 'xhr')).toBe(true)
  expect(isMedia('https://web.whatsapp.com/emoji.png', 'image')).toBe(true)
  expect(isMedia('https://web.whatsapp.com/app.js', 'script')).toBe(false)
  expect(isMedia('https://static.whatsapp.net/rsrc.php/app.js', 'script')).toBe(false)
})

// Launches the real browser, like npm start does.
test('SAVE_MEMORY blocks media in the browser it launches', async ({}, testInfo) => {
  const profileDir = testInfo.outputPath('profile')
  fs.mkdirSync(profileDir, { recursive: true })
  fs.writeFileSync(uaFile(profileDir), 'Mozilla/5.0 (test)')
  const ctx = await launch({ profileDir, headless: true, saveMemory: true })
  try {
    // A stand-in for WhatsApp Web. Media hosts get no stand-in: if they load, nothing blocked them.
    await ctx.route('https://web.whatsapp.com/**', route => route.fulfill({ body: 'ok', contentType: 'text/html' }))
    const page = ctx.pages()[0] ?? (await ctx.newPage())
    await page.goto('https://web.whatsapp.com/')
    const get = url => page.evaluate(u => fetch(u).then(() => 'loaded', e => String(e)), url)
    expect(await get('https://web.whatsapp.com/app.js')).toBe('loaded')
    expect(await get('https://mmg.whatsapp.net/v/t62/photo.enc')).toContain('Failed to fetch')
  } finally {
    await ctx.close()
  }
})
