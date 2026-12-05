# 🛎️ wa-doorbell

A doorbell for one WhatsApp chat. When someone else writes there, it rings a webhook, for example a Claude Code routine that reads the messages and gets to work.

It runs WhatsApp Web in a headless browser, goes straight to that chat through its link and never opens any other.

![wa-doorbell running in a terminal](screenshot.png)

## How it works

- It's a linked device, like WhatsApp Web on another computer. You scan the QR once.
- It opens the chat by its link and checks it every 10 seconds. It opens the chat like you would, so new messages show up as read.
- When a message that isn't yours shows up, it waits until the chat has been quiet for a few minutes (people send things in bursts) and then POSTs the new messages to your webhook.
- Your own messages never ring it, so a routine that replies in the chat won't wake itself up.
- If WhatsApp says it's open in another window, it waits 10 minutes without touching anything, clicks **Use here** and carries on. If it gets kicked out again, same thing.
- Images and video don't load, to keep the browser as light as possible.

## Setup

You need Node 20.12 or newer.

```bash
git clone https://github.com/NicolasPazz/wa-doorbell.git
cd wa-doorbell
npm install
npx playwright install chromium
cp .env.example .env    # fill it in
npm run login           # opens a window: scan the QR
npm start
```

`npm run login` is the only time you'll see a window.

## Which link

Names aren't unique (you probably have three chats called "Mom"), so the doorbell only takes links:

- **Group:** Group info > Invite via link > Copy link. Something like `https://chat.whatsapp.com/AbCdEf...`. The doorbell clicks through the "Continue to WhatsApp Web" page on its own.
- **Contact:** `https://web.whatsapp.com/send?phone=5491112345678`, the number with country code and no `+`.

## Config

Everything goes in `.env`:

| Variable | Default | What it does |
| --- | --- | --- |
| `CHAT` | | The chat's link |
| `WEBHOOK_URL` | | Where to POST |
| `WEBHOOK_TOKEN` | | Sent as `Authorization: Bearer <token>` |
| `QUIET_MIN` | `5` | Minutes without new messages before ringing |
| `COOLDOWN_MIN` | `30` | Minimum minutes between rings |
| `QUIET_HOURS` | | e.g. `23-8`: no rings at night. Whatever arrives waits until morning |
| `BUSY_MIN` | `10` | How long to wait when WhatsApp is open in another window |
| `POLL_SEC` | `10` | How often it looks at the chat |
| `RETRY_SEC` | `30` | How long to wait after something goes wrong |
| `TIMEOUT_SEC` | `120` | How long WhatsApp gets to load |
| `SETTLE_SEC` | `3` | Pause after opening the chat so the messages render |
| `PROFILE_DIR` | `profile` | Where the WhatsApp session lives |
| `STATE_FILE` | `state.json` | Where it remembers the last message it rang for |

The webhook gets this:

```json
{ "text": "New WhatsApp messages in Family:\n[9:30 p. m., 4/12/2026] Ana: can someone pay the electricity bill?\n(media)" }
```

If the webhook fails, the messages stay pending and it tries again after the cooldown.

## With a Claude Code routine

1. Open your routine at claude.ai/code/routines, add an **API** trigger and copy the URL and the token (the token is shown only once).
2. Paste them into `WEBHOOK_URL` and `WEBHOOK_TOKEN`.
3. The new messages reach the run as extra context, so the routine's prompt only has to say what to do with them.

Every ring starts a new run on your plan. That's what the cooldown is for. Routines also cap API runs at 30 per hour.

## Keep it running on Windows

Press Win+R, type `shell:startup` and save this there as `wa-doorbell.vbs`, with your path:

```vbs
CreateObject("WScript.Shell").Run "cmd /c cd /d C:\code\wa-doorbell && npm start >> doorbell.log 2>&1", 0
```

It starts hidden every time you log in and writes to `doorbell.log`. To stop it, end the `node.exe` process.

## Your stuff stays yours

`.env`, `profile/` (your WhatsApp session, so treat it like an unlocked phone) and `state.json` are git-ignored and never leave your machine. The logs print `***` instead of the chat link or the token, and `state.json` only keeps a hash of the link.

## Hacking on it

```
src/pages/     page objects: every WhatsApp selector lives here
src/doorbell.mjs   when to look, when to ring
test/fixtures/ a fake WhatsApp (trimmed copies of the real pages, fake names)
```

`npm test` runs everything against the fake WhatsApp, no account or phone needed. When WhatsApp changes its HTML and the doorbell goes quiet: copy the new markup into `test/fixtures/web.html` (swap in fake names), fix the selectors in `src/pages/WhatsAppPage.mjs` until the tests pass, and send a PR.

## Heads-up

WhatsApp doesn't officially allow automating WhatsApp Web. The doorbell only reads one chat and never sends anything, but it's still your number.

## License

MIT. Ring responsibly.
