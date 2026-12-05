import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

export const uaFile = profileDir => path.join(profileDir, 'ua.txt')

// browser: Playwright's own chromium, or your installed Google Chrome or Edge.
export async function launch({ profileDir, headless, browser = 'chromium' }) {
  return chromium.launchPersistentContext(profileDir, {
    channel: browser === 'chromium' ? undefined : browser,
    headless,
    // Headless Chromium calls itself "HeadlessChrome" and WhatsApp won't load,
    // so it reuses the user agent saved at login.
    userAgent: headless ? fs.readFileSync(uaFile(profileDir), 'utf8').trim() : undefined,
    viewport: { width: 1000, height: 800 },
    args: [
      '--disable-gpu',
      '--disable-extensions',
      '--mute-audio',
      '--renderer-process-limit=1',
      '--disable-blink-features=AutomationControlled', // or claude.ai's login may refuse the browser
      ...(headless ? ['--blink-settings=imagesEnabled=false'] : []),
    ],
  })
}
