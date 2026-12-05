import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

export const uaFile = profileDir => path.join(profileDir, 'ua.txt')

// Photos, videos, voice notes and profile pictures. The doorbell only reads text.
const MEDIA_HOSTS = /^(mmg|pps)\.whatsapp\.net$|^media[\w-]*\.cdn\.whatsapp\.net$/
const MEDIA_TYPES = new Set(['image', 'media', 'font'])
export const isMedia = (url, type) => MEDIA_TYPES.has(type) || MEDIA_HOSTS.test(new URL(url).hostname)

// browser: Playwright's own chromium, or your installed Google Chrome or Edge.
// saveMemory: no media, no service worker, and Chrome's low-memory mode.
export async function launch({ profileDir, headless, browser = 'chromium', saveMemory = false }) {
  const ctx = await chromium.launchPersistentContext(profileDir, {
    channel: browser === 'chromium' ? undefined : browser,
    headless,
    // Headless Chromium calls itself "HeadlessChrome" and WhatsApp won't load,
    // so it reuses the user agent saved at login.
    userAgent: headless ? fs.readFileSync(uaFile(profileDir), 'utf8').trim() : undefined,
    viewport: { width: 1000, height: 800 },
    serviceWorkers: saveMemory ? 'block' : 'allow',
    args: [
      '--disable-gpu',
      '--disable-extensions',
      '--mute-audio',
      '--renderer-process-limit=1',
      '--disable-blink-features=AutomationControlled', // or claude.ai's login may refuse the browser
      ...(headless ? ['--blink-settings=imagesEnabled=false'] : []),
      ...(saveMemory ? ['--enable-low-end-device-mode'] : []),
    ],
  })
  if (saveMemory) {
    await ctx.route('**/*', route => {
      const req = route.request()
      return isMedia(req.url(), req.resourceType()) ? route.abort() : route.fallback()
    })
  }
  return ctx
}
