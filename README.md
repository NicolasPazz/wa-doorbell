# 🛎️ wa-doorbell

A doorbell for one WhatsApp chat. When someone else writes there, it runs a Claude scheduled task, so the task reads the messages and gets to work. Any other webhook works too.

It runs WhatsApp Web in a headless browser, goes straight to that chat through its link and never opens any other. Works with WhatsApp and Claude in English or Spanish.

![wa-doorbell running in a terminal](screenshot.png)

## How it works

- It's a linked device, like WhatsApp Web on another computer, with its own browser profile. Your Chrome and its sessions stay out of it.
- It opens the chat by its link and checks it every 10 seconds. It opens the chat like you would, so new messages show up as read.
- When a message that isn't yours shows up, it waits 5 minutes. If another one comes in, the 5 minutes start over. Once the chat is quiet, it runs your task.
- Your own messages never ring it, so a task that replies in the chat won't wake itself up.
- If WhatsApp says it's open in another window, it waits 10 minutes without touching anything, clicks **Use here** and carries on. If it gets kicked out again, same thing.
- If WhatsApp (or Claude, with `RING_BY=web`) logs it out, it lets you know and opens a window to log in again. Same if the claude CLI needs a new `/login`, or if the doorbell stops. See [Getting told](#getting-told).
- It only reads text, so photos, videos, voice notes and profile pictures never load, and it reloads WhatsApp every few hours so it doesn't keep growing.

## Setup

You need Node 20.12 or newer.

```bash
git clone https://github.com/NicolasPazz/wa-doorbell.git
cd wa-doorbell
npm install
npx playwright install chromium
cp .env.example .env    # fill it in
npm run ring            # runs the task once, to check the setup (a real run)
npm start
```

The first time, a window opens: scan the WhatsApp QR from your phone (Linked devices > Link a device). After that it runs headless. `npm run login` opens that window again whenever you want.

## The chat

Names aren't unique (you probably have three chats called "Mom"), so `CHAT` only takes links:

- **Group:** Group info > Invite via link > Copy link. Something like `https://chat.whatsapp.com/AbCdEf...`. It goes straight to WhatsApp Web with the invite code, skipping the page that tries to open the WhatsApp app.
- **Contact:** `https://web.whatsapp.com/send?phone=5491112345678`, the number with country code and no `+`.

## The task

Three ways to run it. `RING_BY` picks, and you can keep all three in `.env` and switch.

- **`RING_BY=cli`**, for any scheduled task, if you have [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and logged in with your claude.ai account. It runs `claude -p` with Haiku and a single tool, RemoteTrigger, which does the same as **Run now**. Set `TRIGGER_ID` (the `trig_...` at the end of the task's address), `TASK_NAME` and, if you want, `CLAUDE_CWD`: an empty folder for it to run in, so it doesn't pick up any project's settings. It runs without MCP servers or connectors and with a one-line system prompt, since most of what a call costs is the context the CLI loads on its own (`CLAUDE_LEAN=false` runs the plain command). The log shows what each ring cost in usage.
- **`RING_BY=api`**, for tasks made in Claude Code (claude.ai/code/routines), the only ones with an **API** trigger. Copy its URL into `WEBHOOK_URL` and its token into `WEBHOOK_TOKEN` (the token shows up only once). The new messages reach the run as extra context. Any other webhook works the same way, it gets this:

  ```json
  { "text": "New WhatsApp messages in Book club:\n[9:30 p. m., 4/12/2026] Ana: who brings the snacks on Thursday?\n(media)" }
  ```

- **`RING_BY=web`**: put the task's address in `TASK_URL`, like `https://claude.ai/scheduled-task/trig_...`. It opens it in a new tab, clicks **Run now** and closes the tab. It needs its own Claude login, which the login window asks for.

`npm run ring` checks the setup with one real run, and shows what it cost:

![npm run ring with RING_BY=cli](screenshot-ring.png)

## Not wasting runs

Every ring starts a new run on your plan, so the doorbell is stingy:

- It waits for `QUIET_MIN` without new messages, and every new message starts that wait over.
- Never two rings for the same messages, and never one for your own.
- At least `COOLDOWN_MIN` between rings. Whatever arrives in between goes in the next one.
- If a ring fails, the messages stay pending and the wait doubles after each failure in a row, up to `BACKOFF_MAX_MIN`.
- If the webhook answers 429 with a `Retry-After`, it doesn't ring again before that.
- No more than `MAX_PER_DAY` rings in 24 hours, failed ones included.
- Nothing during `QUIET_HOURS`. Whatever arrives waits until they're over.

## Getting told

It runs in the background, so when it needs you it doesn't just write to the log:

- **A Windows notification**, unless `DESKTOP_NOTIFY=false`.
- **A push to `NOTIFY_URL`**, if you set it: a POST with the message as plain text. The easy way to get it on your phone is [ntfy](https://ntfy.sh): install the app, subscribe to a topic with a long random name, and set `NOTIFY_URL=https://ntfy.sh/that-name`. Anyone who knows the name can read it, but the messages are only things like "WhatsApp logged this device out".

`npm run notify` sends a test one.

## Config

Everything goes in `.env`:

| Variable | Default | What it does |
| --- | --- | --- |
| `CHAT` | | The chat's link |
| `RING_BY` | the one that's set | `cli`, `api` or `web` |
| `TRIGGER_ID` | | For `cli`: the task's `trig_...` id |
| `TASK_NAME` | | For `cli`: the task's name, to tell the CLI what it's starting |
| `CLAUDE_CWD` | `profile/claude-cwd` | For `cli`: the folder it runs in |
| `CLAUDE_BIN` | `claude` | For `cli`: the CLI, if it's not on your PATH |
| `CLAUDE_MODEL` | `haiku` | For `cli`: the model that presses the button |
| `CLAUDE_LEAN` | `true` | For `cli`: leave out what the CLI loads on its own |
| `WEBHOOK_URL` | | For `api`: where to POST |
| `WEBHOOK_TOKEN` | | For `api`: sent as `Authorization: Bearer <token>` |
| `TASK_URL` | | For `web`: the task's page on claude.ai |
| `QUIET_MIN` | `5` | Minutes without new messages before ringing |
| `COOLDOWN_MIN` | `30` | Minimum minutes between rings |
| `BACKOFF_MAX_MIN` | `240` | The longest wait after failures in a row |
| `MAX_PER_DAY` | `12` | Most rings in 24 hours |
| `ONLY_FROM` | | In a group, ring only for these people, e.g. `Ana,Bob`, with the names as WhatsApp shows them |
| `QUIET_HOURS` | | e.g. `23-8`: no rings at night |
| `BUSY_MIN` | `10` | How long to wait when WhatsApp is open in another window |
| `HEADLESS` | `true` | `false` shows the browser, to watch what it does |
| `SAVE_MEMORY` | `true` | No media, no service worker and Chrome's low-memory mode |
| `RELOAD_HOURS` | `6` | Reload WhatsApp every this many hours, `0` never |
| `NOTIFY_URL` | | Where to POST when it needs you, like an ntfy.sh topic |
| `DESKTOP_NOTIFY` | `true` | A Windows notification when it needs you |
| `BROWSER` | `chromium` | `chromium` (Playwright's, the lightest), `chrome` or `msedge` (the ones you have installed, each with its own profile). If WhatsApp doesn't load in one, try another |
| `POLL_SEC` | `10` | How often it looks at the chat |
| `RETRY_SEC` | `30` | How long to wait after something goes wrong |
| `TIMEOUT_SEC` | `120` | How long WhatsApp, Claude and the CLI get to answer |
| `SETTLE_SEC` | `3` | Pause after opening the chat so the messages render |
| `PROFILE_DIR` | `profile` | Where the sessions live, one folder per browser |
| `STATE_FILE` | `state.json` | Where it remembers what it already rang for |
| `LOG_MAX_MB` | `5` | With autostart: past this size, `doorbell.log` becomes `doorbell.1.log` and a new one starts. `0` never |

## Keep it running on Windows

```bash
npm run autostart       # starts it in the background now, and every time you log in
npm run autostart:off   # stops it and takes it out of startup
```

It runs without a console window and writes to `doorbell.log`, with dates. If it stops, it starts again on its own, and if WhatsApp freezes it restarts the browser. To watch it live, `./logs.sh` in Git Bash or `Get-Content doorbell.log -Tail 20 -Wait` in PowerShell. The login window still shows up when it needs you, and so does the browser with `HEADLESS=false`. On Linux or macOS, any process manager does the same (systemd, launchd, pm2).

## Your stuff stays yours

`.env`, `profile/` (your WhatsApp session, so treat it like an unlocked phone) and `state.json` are git-ignored and never leave your machine. The logs print `***` instead of the chat link, the task, the webhook or the token, and `state.json` only keeps a hash of the chat link.

## Hacking on it

```
src/pages/         page objects: every WhatsApp and claude.ai selector lives here
src/doorbell.mjs   when to look, when to ring
src/cli.mjs        the claude CLI call
test/fixtures/     a fake WhatsApp, claude.ai and claude CLI (trimmed copies of the real pages, fake names)
```

`npm test` runs everything against the fakes, in English and in Spanish, no accounts needed. When WhatsApp or Claude change their HTML and the doorbell goes quiet: copy the new markup into `test/fixtures/` (swap in fake names), fix the selectors in `src/pages/` until the tests pass, and send a PR.

## Heads-up

WhatsApp doesn't officially allow automating WhatsApp Web. The doorbell only reads one chat and never sends anything, but it's still your number.

## License

MIT. Ring responsibly.
