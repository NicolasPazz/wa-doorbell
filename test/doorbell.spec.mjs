import { test, expect, TOKEN } from './fixtures.mjs'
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

test('opens the chat through the invite link and stays quiet', async ({ bell, whatsapp, webhook, logs }) => {
  await bell.tick()
  expect(whatsapp.visited[0]).toContain('web.whatsapp.com/accept?code=TestInvite0123456789')
  expect(logs.join('\n')).toContain('watching Family')
  expect(bell.store.get().lastId).toBe('3A0000000000000000A3')
  expect(webhook.calls).toHaveLength(0)
})

test('rings once the chat goes quiet, never for my own messages', async ({ bell, whatsapp, webhook, clock }) => {
  await bell.tick()
  await whatsapp.add(incoming('can someone pay the electricity bill?'))
  await whatsapp.add(mine('on it'))
  await bell.tick()
  clock.advance(4)
  await bell.tick()
  expect(webhook.calls).toHaveLength(0)

  clock.advance(1)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
  const [call] = webhook.calls
  expect(call.body.text).toBe('New WhatsApp message in Family:\n[9:30 p. m., 4/12/2026] Ana: can someone pay the electricity bill?')
  expect(call.headers.authorization).toBe(`Bearer ${TOKEN}`)
  expect(call.headers['anthropic-version']).toBeTruthy()

  await whatsapp.add(mine('paid'))
  clock.advance(60)
  await bell.tick()
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)
})

test('waits for the cooldown and keeps messages when the webhook fails', async ({ bell, whatsapp, webhook, clock, logs }) => {
  webhook.answer(500)
  const id = await oneMessage(bell, whatsapp, clock, 'the gas bill came')
  expect(webhook.calls).toHaveLength(1)
  expect(logs.join('\n')).toContain('the webhook answered 500, trying again in 30 min')

  webhook.answer(200)
  clock.advance(20)
  await bell.tick()
  expect(webhook.calls).toHaveLength(1)

  clock.advance(10)
  await bell.tick()
  expect(webhook.calls).toHaveLength(2)
  expect(webhook.calls[1].body.text).toContain('the gas bill came')
  expect(bell.store.get().lastId).toBe(id)
})

test.describe('with QUIET_HOURS=23-8', () => {
  test.use({ quietHours: '23-8' })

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

test('gives up when WhatsApp logged the device out', async ({ bell, whatsapp }) => {
  whatsapp.logOut()
  await expect(bell.tick()).rejects.toThrow(LoggedOutError)
})

test('the invite link and the token never reach the logs', async ({ bell, whatsapp, webhook, clock, logs }) => {
  await oneMessage(bell, whatsapp, clock)
  expect(webhook.calls).toHaveLength(1)
  expect(logs.join('\n')).not.toMatch(/TestInvite0123456789|test-token/)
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
