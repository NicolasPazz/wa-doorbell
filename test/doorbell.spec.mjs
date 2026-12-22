import { test, expect, TOKEN, TRIGGER } from './fixtures.mjs'
import { LoggedOutError } from '../src/errors.mjs'

const incoming = text => ({ mine: false, who: 'Ana', text })
const mine = text => ({ mine: true, who: 'Sam', text })

// Opens the chat, gets a message and lets the chat go quiet.
async function oneMessage(bell, whatsapp, clock, text = 'hi') {
  await bell.tick()
  const id = await whatsapp.add(incoming(text))
  await bell.tick()
  clock.advance(5)
  await bell.tick()
  return id
}

// Another message after the last ring, and enough quiet for it.
async function another(bell, whatsapp, clock, min) {
  await whatsapp.add(incoming('one more thing'))
  await bell.tick()
  clock.advance(min)
  await bell.tick()
}

test('goes straight to WhatsApp Web with the invite code and stays quiet', async ({ bell, whatsapp, webhook, logs }) => {
  await bell.tick()
  expect(whatsapp.visited[0]).toBe('https://web.whatsapp.com/accept?code=TestInvite0123456789')
  expect(whatsapp.invites).toHaveLength(0) // the invite page tries to open the app, so it's skipped
  expect(logs.join('\n')).toContain('watching Book club')
  expect(bell.store.get().lastId).toBe('3A0000000000000000A3')
  expect(webhook.calls).toHaveLength(0)
})

test('rings once the chat goes quiet, never for my own messages', async ({ bell, whatsapp, webhook, clock }) => {
  await bell.tick()
  await whatsapp.add(incoming('who brings the snacks on Thursday?'))
  await whatsapp.add(mine('on it'))
  await bell.tick()
  clock.advance(4)
  await bell.tick()
  expect(webhook.calls).toHaveLength(0)

  clock.advance(1)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
  const [call] = webhook.calls
  expect(call.body.text).toBe('New WhatsApp message in Book club:\n[9:30 p. m., 4/12/2026] Ana: who brings the snacks on Thursday?')
  expect(call.headers.authorization).toBe(`Bearer ${TOKEN}`)
  expect(call.headers['anthropic-version']).toBeTruthy()

  await whatsapp.add(mine('paid'))
  clock.advance(60)
  await bell.tick()
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
})

test('a voice note rings too, saying who sent it', async ({ bell, whatsapp, webhook, clock }) => {
  await bell.tick()
  await whatsapp.add({ mine: false, who: 'Ana', voice: '0:07' })
  await bell.tick()
  clock.advance(5)
  await bell.tick()
  expect(webhook.calls[0].body.text).toBe('New WhatsApp message in Book club:\nAna: voice message (0:07)')
})

test.describe('with ONLY_FROM', () => {
  test.use({ env: { ONLY_FROM: 'Ana' } })

  test('rings only for those people', async ({ bell, whatsapp, webhook, clock }) => {
    await bell.tick()
    await whatsapp.add({ mine: false, who: 'Bob', text: 'anyone home?' })
    await bell.tick()
    clock.advance(60)
    await bell.tick()
    expect(webhook.calls).toHaveLength(0)

    await whatsapp.add(incoming('I am'))
    await bell.tick()
    clock.advance(5)
    await bell.tick()
    expect(webhook.calls).toHaveLength(1)
    expect(webhook.calls[0].body.text).toBe('New WhatsApp message in Book club:\n[9:30 p. m., 4/12/2026] Ana: I am')
  })
})

test('every new message starts the 5 minutes over', async ({ bell, whatsapp, webhook, clock, logs }) => {
  await bell.tick()
  for (const text of ['so', 'about the bills', 'call me']) {
    await whatsapp.add(incoming(text))
    await bell.tick()
    clock.advance(4)
    await bell.tick()
  }
  expect(webhook.calls).toHaveLength(0)
  expect(logs.filter(l => l.includes('waiting for 5 min of quiet'))).toHaveLength(3)

  clock.advance(1)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
  expect(webhook.calls[0].body.text).toContain('call me')
})

test('waits COOLDOWN_MIN between rings and says so once', async ({ bell, whatsapp, webhook, clock, logs }) => {
  await oneMessage(bell, whatsapp, clock)
  await another(bell, whatsapp, clock, 10)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
  expect(logs.filter(l => l.includes('holding the ring'))).toHaveLength(1)

  clock.advance(19)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
  clock.advance(1)
  await bell.tick()
  expect(webhook.calls).toHaveLength(2)
})

test('keeps the messages when ringing fails and waits longer after each failure', async ({ bell, whatsapp, webhook, clock, logs }) => {
  webhook.answer(500)
  const id = await oneMessage(bell, whatsapp, clock, 'the gas bill came')
  expect(logs.join('\n')).toContain('the webhook answered 500, trying again in 30 min')

  clock.advance(30)
  await bell.tick()
  expect(webhook.calls).toHaveLength(2)
  expect(logs.join('\n')).toContain('trying again in 60 min')

  webhook.answer(200)
  clock.advance(30)
  await bell.tick()
  expect(webhook.calls).toHaveLength(2)
  clock.advance(30)
  await bell.tick()
  expect(webhook.calls).toHaveLength(3)
  expect(webhook.calls[2].body.text).toContain('the gas bill came')
  expect(bell.store.get()).toMatchObject({ lastId: id, fails: 0 })
})

test('waits for Retry-After when the webhook answers 429', async ({ bell, whatsapp, webhook, clock, logs }) => {
  webhook.answer(429, { 'retry-after': '3600' })
  await oneMessage(bell, whatsapp, clock)
  expect(webhook.calls).toHaveLength(1)
  expect(logs.join('\n')).toContain('the webhook answered 429, trying again in 60 min')

  webhook.answer(200)
  clock.advance(59)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
  clock.advance(1)
  await bell.tick()
  expect(webhook.calls).toHaveLength(2)
})

test.describe('with MAX_PER_DAY=2', () => {
  test.use({ env: { MAX_PER_DAY: '2', COOLDOWN_MIN: '0' } })

  test('stops at the daily limit and picks up after 24 h', async ({ bell, whatsapp, webhook, clock, logs }) => {
    await oneMessage(bell, whatsapp, clock)
    await another(bell, whatsapp, clock, 5)
    await another(bell, whatsapp, clock, 5)
    expect(webhook.calls).toHaveLength(2)
    expect(logs.join('\n')).toContain('already rang 2 times in 24 h')

    clock.advance(24 * 60)
    await bell.tick()
    expect(webhook.calls).toHaveLength(3)
  })
})

test.describe('with QUIET_HOURS=23-8', () => {
  test.use({ env: { QUIET_HOURS: '23-8' } })

  test('no rings at night, the messages wait until morning', async ({ bell, whatsapp, webhook, clock }) => {
    clock.t = new Date(2026, 11, 4, 23, 30).getTime()
    await bell.tick()
    await whatsapp.add(incoming('are you up?'))
    await bell.tick()
    clock.advance(60)
    await bell.tick()
    expect(webhook.calls).toHaveLength(0)

    clock.t = new Date(2026, 11, 5, 8, 0).getTime()
    await bell.tick()
    expect(webhook.calls).toHaveLength(1)
  })
})

test('opens the chat even if WhatsApp never finishes loading', async ({ bell, whatsapp, logs }) => {
  whatsapp.neverLoads()
  await bell.tick()
  expect(logs.join('\n')).toContain('watching Book club')
})

test.describe('with RELOAD_HOURS=6', () => {
  test.use({ env: { RELOAD_HOURS: '6' } })

  test('reloads WhatsApp every 6 hours', async ({ bell, clock, logs }) => {
    await bell.tick()
    clock.advance(5 * 60 + 59)
    await bell.tick()
    expect(logs.filter(l => l.includes('opening the chat'))).toHaveLength(1)
    clock.advance(1)
    await bell.tick()
    expect(logs.join('\n')).toContain('reloading WhatsApp')
    expect(logs.filter(l => l.includes('opening the chat'))).toHaveLength(2)
  })
})

test('gives up when WhatsApp logged the device out', async ({ bell, whatsapp }) => {
  whatsapp.logOut()
  await expect(bell.tick()).rejects.toThrow(LoggedOutError)
})

test('the invite link and the token never reach the logs', async ({ bell, whatsapp, webhook, clock, logs }) => {
  await oneMessage(bell, whatsapp, clock)
  expect(webhook.calls).toHaveLength(1)
  expect(logs.join('\n')).not.toMatch(/TestInvite0123456789|test-token/)
})

test.describe('with RING_BY=cli', () => {
  test.use({ ringBy: 'cli' })

  test('asks the claude CLI to run the trigger, with nothing but RemoteTrigger', async ({ bell, whatsapp, fakeClaude, clock, logs }) => {
    await oneMessage(bell, whatsapp, clock)
    const calls = fakeClaude.calls()
    expect(calls).toHaveLength(1)
    const [{ args, cwd }] = calls
    expect(args[args.indexOf('-p') + 1]).toContain(`trigger_id ${TRIGGER}`)
    expect(args[args.indexOf('-p') + 1]).toContain("'Book club check'")
    expect(args).toEqual(expect.arrayContaining(['--tools', 'RemoteTrigger', '--model', 'haiku', '--output-format', 'json']))
    expect(cwd).toBe(fakeClaude.cwd)
    expect(args).toEqual(expect.arrayContaining(['--strict-mcp-config', '--system-prompt']))
    expect(logs.join('\n')).toContain('rang cse_fake0001, US$0.004 of usage')
    expect(logs.join('\n')).not.toContain('TestTrigger0123456789')
  })

  test.describe('with CLAUDE_LEAN=false', () => {
    test.use({ env: { CLAUDE_LEAN: 'false' } })

    test('runs the plain command, with whatever the CLI loads by itself', async ({ bell, whatsapp, fakeClaude, clock }) => {
      await oneMessage(bell, whatsapp, clock)
      const [{ args }] = fakeClaude.calls()
      expect(args).not.toContain('--strict-mcp-config')
      expect(args).not.toContain('--system-prompt')
    })
  })

  test('lets you know once when the claude CLI needs a login, and again after it works', async ({ bell, whatsapp, fakeClaude, clock, alerts }) => {
    fakeClaude.answer('logged-out')
    await oneMessage(bell, whatsapp, clock)
    clock.advance(30)
    await bell.tick()
    expect(fakeClaude.calls()).toHaveLength(2)
    expect(alerts).toEqual(['the claude CLI is logged out: open a terminal, run claude and type /login. The messages wait until then.'])

    fakeClaude.answer('ok')
    clock.advance(60)
    await bell.tick()
    expect(bell.store.get().fails).toBe(0)
    fakeClaude.answer('logged-out')
    await another(bell, whatsapp, clock, 30)
    expect(alerts).toHaveLength(2)
  })

  test('out of usage, it says why, lets you know once and waits until it resets', async ({ bell, whatsapp, fakeClaude, clock, alerts, logs }) => {
    fakeClaude.answer('limit')
    await oneMessage(bell, whatsapp, clock)
    expect(logs.join('\n')).toContain("claude couldn't run it (You've hit your limit · resets 6am")
    expect(alerts).toHaveLength(1)
    expect(bell.store.get().retryAt - clock.t).toBeLessThanOrEqual(24 * 3600e3 + 60e3)
    expect(bell.store.get().fails).toBe(1) // no backoff on top of the reset
  })

  for (const [answer, said] of [['failed', 'claude says: FAILED'], ['denied', "claude couldn't run it (permission denied)"], ['limit', "claude couldn't run it (You've hit your limit"], ['logged-out', 'the claude CLI is logged out'], ['crash', 'claude failed: Error: the real reason']]) {
    test(`counts "${answer}" as a failure and keeps the messages`, async ({ bell, whatsapp, fakeClaude, clock, logs }) => {
      fakeClaude.answer(answer)
      await oneMessage(bell, whatsapp, clock)
      expect(logs.join('\n')).toContain(said)
      expect(bell.store.get().fails).toBe(1)
      expect(bell.store.get().lastId).toBe('3A0000000000000000A3')
    })
  }
})

for (const lang of ['es', 'en']) {
  test.describe(`in ${lang}`, () => {
    test.use({ lang })

    test('when WhatsApp is open elsewhere it waits 10 min, clicks "Use here" and reopens', async ({ bell, whatsapp, clock, logs }) => {
      await bell.tick()
      await whatsapp.showUseHere()
      const before = clock.t
      await bell.tick()
      expect(clock.t - before).toBe(10 * 60e3)
      expect(await whatsapp.usedHere()).toBe(true)
      expect(bell.open).toBe(false)

      await bell.tick()
      expect(bell.open).toBe(true)
      expect(logs.filter(l => l.includes('opening the chat'))).toHaveLength(2)
    })

    test.describe('with RING_BY=web', () => {
      test.use({ ringBy: 'web' })

      test('clicks "Run now" on the task in a tab of its own', async ({ bell, whatsapp, claude, clock, logs, context }) => {
        await oneMessage(bell, whatsapp, clock)
        expect(claude.runs()).toBe(1)
        expect(logs.join('\n')).toContain('rang https://claude.ai/cowork/cse_test0001')
        expect(context.pages()).toHaveLength(1)
        expect(logs.join('\n')).not.toMatch(/TestTask0123456789/)
      })
    })
  })
}

test.describe('with RING_BY=web', () => {
  test.use({ ringBy: 'web' })

  test('stops when claude.ai logged you out and keeps the messages for later', async ({ bell, whatsapp, claude, clock }) => {
    claude.logOut()
    await bell.tick()
    await whatsapp.add(incoming('hi'))
    await bell.tick()
    clock.advance(5)
    await expect(bell.tick()).rejects.toThrow('claude.ai logged you out')
    expect(claude.runs()).toBe(0)
    expect(bell.store.get().lastId).toBe('3A0000000000000000A3')
  })
})
