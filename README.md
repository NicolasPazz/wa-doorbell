# 🛎️ wa-doorbell

A doorbell for one WhatsApp chat. When someone else writes there, it presses **Run now** on a Claude scheduled task (or rings any webhook), so the task reads the messages and gets to work.

It runs WhatsApp Web in a headless browser, goes straight to that chat through its link and never opens any other. Works with WhatsApp and Claude in English or Spanish.

![wa-doorbell running in a terminal](screenshot.png)

## How it works

- It's a linked device, like WhatsApp Web on another computer, with its own browser profile. Your Chrome and its sessions stay out of it.
- It opens the chat by its link and checks it every 10 seconds. It opens the chat like you would, so new messages show up as read.
- When a message that isn't yours shows up, it waits until the chat has been quiet for a few minutes (people send things in bursts) and then opens your task on claude.ai in a new tab, clicks **Run now** and closes the tab.
- Your own messages never ring it, so a task that replies in the chat won't wake itself up.
- If WhatsApp says it's open in another window, it waits 10 minutes without touching anything, clicks **Use here** and carries on. If it gets kicked out again, same thing.
- If WhatsApp or Claude log it out, it opens a window and asks you to log in again.
- Images and video don't load, to keep the browser as light as possible.

## Setup

You need Node 20.12 or newer.

```bash
git clone https://github.com/NicolasPazz/wa-doorbell.git
cd wa-doorbell
npm install
npx playwright install chromium
cp .env.example .env    # fill it in
npm start
```

The first time, a window opens: scan the WhatsApp QR from your phone (Linked devices > Link a device) and log in to Claude in the other tab. If Google won't let you in there, use your email. After that it runs headless. `npm run login` opens that window again whenever you want.

## Which links

Names aren't unique (you probably have three chats called "Mom"), so it only takes links.

`CHAT`, the chat to watch:

- **Group:** Group info > Invite via link > Copy link. Something like `https://chat.whatsapp.com/AbCdEf...`. It clicks through the "Continue to WhatsApp Web" page on its own.
- **Contact:** `https://web.whatsapp.com/send?phone=5491112345678`, the number with country code and no `+`.

`TASK_URL`, what to run: open the scheduled task on claude.ai and copy the address, like `https://claude.ai/scheduled-task/trig_...`.

## Config

Everything goes in `.env`:

| Variable | Default | What it does |
| --- | --- | --- |
| `CHAT` | | The chat's link |
| `TASK_URL` | | The Claude scheduled task to run |
| `WEBHOOK_URL` | | Or, instead of a task, where to POST |
| `WEBHOOK_TOKEN` | | Sent as `Authorization: Bearer <token>` |
| `QUIET_MIN` | `5` | Minutes without new messages before ringing |
| `COOLDOWN_MIN` | `30` | Minimum minutes between rings |
| `QUIET_HOURS` | | e.g. `23-8`: no rings at night. Whatever arrives waits until morning |
| `BUSY_MIN` | `10` | How long to wait when WhatsApp is open in another window |
| `POLL_SEC` | `10` | How often it looks at the chat |
| `RETRY_SEC` | `30` | How long to wait after something goes wrong |
| `TIMEOUT_SEC` | `120` | How long WhatsApp and Claude get to load |
| `SETTLE_SEC` | `3` | Pause after opening the chat so the messages render |
| `PROFILE_DIR` | `profile` | Where the sessions live |
| `STATE_FILE` | `state.json` | Where it remembers the last message it rang for |

Every ring starts a new run on your plan. That's what the cooldown is for. If something fails, the messages stay pending and it tries again after the cooldown. It never clicks **Run now** twice for the same messages.

## With a webhook

Set `WEBHOOK_URL` instead of `TASK_URL` and it POSTs the new messages:

```json
{ "text": "New WhatsApp messages in Family:\n[9:30 p. m., 4/12/2026] Ana: can someone pay the electricity bill?\n(media)" }
```

That works with a Claude Code routine's API trigger (paste its URL and token, and the messages reach the run as extra context) or with anything else that takes a POST.

## Keep it running on Windows

Press Win+R, type `shell:startup` and save this there as `wa-doorbell.vbs`, with your path:

```vbs
CreateObject("WScript.Shell").Run "cmd /c cd /d C:\code\wa-doorbell && npm start >> doorbell.log 2>&1", 0
```

It starts hidden every time you log in and writes to `doorbell.log`. The login window still shows up when it needs you. To stop it, end the `node.exe` process.

## Your stuff stays yours

`.env`, `profile/` (your WhatsApp and Claude sessions, so treat it like an unlocked phone) and `state.json` are git-ignored and never leave your machine. The logs print `***` instead of the chat link, the task or the token, and `state.json` only keeps a hash of the chat link.

## Hacking on it

```
src/pages/         page objects: every WhatsApp and claude.ai selector lives here
src/doorbell.mjs   when to look, when to ring
test/fixtures/     a fake WhatsApp and claude.ai (trimmed copies of the real pages, fake names)
```

`npm test` runs everything against the fake pages, in English and in Spanish, no accounts needed. When WhatsApp or Claude change their HTML and the doorbell goes quiet: copy the new markup into `test/fixtures/` (swap in fake names), fix the selectors in `src/pages/` until the tests pass, and send a PR.

## Heads-up

WhatsApp doesn't officially allow automating WhatsApp Web. The doorbell only reads one chat and never sends anything, but it's still your number.

## License

MIT. Ring responsibly.
