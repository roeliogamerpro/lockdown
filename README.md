# Lockdown

Focus sessions that lock every device at once. Start a session from the website, your phone or the Stream Deck, and:

- **Desk mode:** your PC is locked behind a lock screen with the timer, and claude.ai next to it.
- **PC mode:** the browser only opens the sites you pick (and claude.ai); everything else is blocked.
- **Pomodoro** (on by default): rounds of 30 minutes focus with a 5-minute message break in between. During a break
  the locks lift and messaging apps may run; when it ends they come back.
- **Bedtime:** a bedtime per night of the week. 15 minutes before, a warning; at bedtime the PC locks until the unlock
  time. The next morning the band's sleep data says whether you made it (asleep within 30 minutes of the bedtime).

Distracting apps (Discord, Steam, …) are closed while a session or the bedtime lock runs. Stopping early is possible,
but a session then counts as "given up" and the night as "unlocked". The dashboard puts focus time, bedtimes, sleep,
steps and calories side by side.

Next.js 16 · TypeScript · PostgreSQL · Drizzle · Tailwind. The Windows agent is Python.

## Parts

| Part | Where | Status |
|---|---|---|
| Web app + API | `src/` | Works |
| Windows agent | `agent/` | Works in a dry run; still to be tried on Windows |
| Android app (Health Connect: sleep, steps, calories; Forest-style: leaving the app during focus = given up) | – | Next step. The API for it is ready |
| Stream Deck plugin | `streamdeck/` | Built; to be tried on the Stream Deck |
| Home service (WiZ lamp + smart socket at bedtime) | `home/` | Tested against fake WiZ devices; runs on spectre |
| iPad notifications | `public/banner.js`, `/display.html` | Works |

## Deploy on Cloudbase

1. Create a project with a **Postgres database** in it. Lockdown finds the database's `<NAME>_URL` variable by itself.
2. Add a **web app** from this repository. The repository has its own `Dockerfile`, so there's nothing to set for build
   or start. Port: **3000**. Keep it at **one instance**: the live connections to your devices live in memory.
3. Environment variables:
   - `LOCKDOWN_PASSWORD`: the password for the website
   - optional: `LOCKDOWN_TIMEZONE` (default `Europe/Amsterdam`)
   - optional: `ANTHROPIC_API_KEY` (+ `AI_MODEL`) for a built-in chat instead of claude.ai. Not needed: without it
     the dashboard links to claude.ai, where your own Claude subscription works.
4. Turn on HTTPS (app subdomain or your own domain), so your phone can reach it from anywhere.

Migrations run on every start (`drizzle-kit migrate`), so a new version updates the database by itself.

## Windows agent

1. On the website: **Devices → Add**, type "PC". Copy the token (it's shown once).
2. Install Python from python.org (tick "Add python.exe to PATH").
3. In `agent/`: copy `config.example.json` to `config.json` and fill in `server` (your Lockdown address) and `token`.
   Change `blocked_apps` if you like.
4. Run `powershell -ExecutionPolicy Bypass -File install.ps1`. It asks for administrator rights, installs the
   packages, copies the agent to `%LOCALAPPDATA%\Lockdown` and starts it at every login.

Log: `%LOCALAPPDATA%\Lockdown\agent.log`. To remove everything, including any leftover browser block:
`uninstall.ps1`.

How it locks:

- **Desk mode:** always-on-top windows on every monitor (pywebview/WebView2). Alt+F4 does nothing. The main monitor
  shows the timer on the left and claude.ai on the right (log in once; it stays logged in). If Google sign-in is
  refused in that window, use "Continue with email". `"claude_window": false` uses the built-in chat instead.
- **Message break:** the lock windows close, the browser limits are lifted and the apps in `messaging_apps` may
  run. Chrome and Edge pick up the change after a policy refresh, which the agent triggers with `gpupdate`.
- **Bedtime:** a small warning in the corner of the main monitor 15 minutes before, then the lock screen (without
  Claude) until the unlock time. Holding the button for 5 seconds unlocks, and the night counts as "unlocked".
- **PC mode:** Chrome, Edge, Brave and Firefox policies under `HKLM\SOFTWARE\Policies`: block everything, allow
  your sites (and their subdomains) plus the Lockdown site itself. The browser is closed once at the start so it
  picks up the list; Chrome and Edge restore your tabs if "Continue where you left off" is on. Opera (GX) ignores
  these policies, so it is closed during PC mode: study in Edge or Chrome. A site that logs in
  through another domain (for example Google) needs that domain in the list too.
- If the server can't be reached, the PC still unlocks on time. After a crash or reboot the agent undoes leftover
  blocks before anything else.

This is a tool for self-discipline, not a prison: someone with admin rights can end the agent in Task Manager.

## Bedtime with lights and power

The whole setup (PC, monitors, speaker, lamps) hangs on one WiZ smart socket, so bedtime goes in this order:

| When | What | Who |
|---|---|---|
| 30 min before | The WiZ lamp dims step by step to 10 %, warm white (a lamp that is off stays off) | home service |
| 15 min before | Warning on the PC, Stream Deck and iPad | agent, plugin, banner |
| Bedtime | Lock screen with "PC shuts down in 2:00" (hold 5 s to cancel; the night counts as missed) | agent |
| +2 min | Windows shuts down (`shutdown /s`, 30 s notice) | agent |
| +7 min | The socket goes off, then the lamp last | home service |
| Unlock time | The socket comes back on | home service |

Unlocking early, from the lock screen, website or phone, cancels the shutdown, and if the socket was already off it
comes back on.

### Home service on spectre

It has to run on something that stays on and is on the home network: WiZ only works there, and it switches the
socket after the PC is off. Python's standard library only.

**As a Cloudbase worker (how it runs now):** a Background Worker app `lockdown-home` from this same repository,
on the **Spectre** node, with outgoing connections allowed to the local network and these variables:
`LOCKDOWN_ROLE=home`, `LOCKDOWN_TOKEN=<device token>`, `WIZ_LAMPS=192.168.178.51`, `WIZ_PLUGS=192.168.178.94`.
The image is the same as the site's; `LOCKDOWN_ROLE=home` makes it run the home service instead.

**Or by hand on spectre:** copy the `home/` folder, `cp config.example.json config.json`, fill in the token, try
`python3 lockdown_home.py test` (every device reports its state, the lamp blinks once), then `sudo sh install.sh`
(systemd service; logs with `journalctl -u lockdown-home -f`).

## Stream Deck

One key shows the timer (red ring), message breaks (amber), the bedtime warning and the bedtime lock. Pressing it
starts a session with that key's settings (mode, rounds, focus and break minutes, sites for PC mode); while
something runs, pressing it opens the dashboard. Giving up is not possible from the key on purpose.

1. Website → **Devices → Add**, type "Stream Deck". Copy the token.
2. In `streamdeck/`: `npm install`, then `npm run pack`. Double-click the `nl.roel.lockdown.streamDeckPlugin` it
   makes, and Stream Deck installs it. (Needs Stream Deck 7.1 or newer.)
3. Drag **Lockdown → Lockdown timer** onto a key and fill in Server and Token. They're shared by every Lockdown key.

It is a separate plugin, so your other buttons and profiles stay as they are.

## iPad

- **On top of a page you already have open (the control deck):** add one line to its HTML:
  `<script src="https://lockdown.eeuwen.com/banner.js" data-token="DEVICE TOKEN"></script>`.
  Notifications appear at the top (session started, message break, back to focus, done, lights dimming, bedtime
  in 15 minutes, bedtime) and a small timer sits in the corner while something runs.
- **As a full-screen board:** open `https://lockdown.eeuwen.com/display.html?token=DEVICE TOKEN` and add it to the
  home screen.

Tap the screen once after opening it, so iOS lets the notifications make a sound.

## API for the phone and the Stream Deck

Every device gets its own token under **Devices** and sends it as `Authorization: Bearer <token>`.

| Request | Does |
|---|---|
| `GET /api/stream` | Server-Sent Events: `event: state` now and on every change, `: ping` every 15 s |
| `GET /api/state` | The current state once |
| `POST /api/session` `{ "mode": "desk" \| "pc", "minutes": 45, "task": "…", "allowedSites": "a.nl, b.nl", "pomodoro": { "workMinutes": 30, "breakMinutes": 5, "rounds": 2 } }` | Start (`pomodoro` optional; with it, `minutes` is ignored) |
| `DELETE /api/session` | Give up. `?reason=left_app` when the phone app was left during focus |
| `GET /api/bedtime` | Schedule and the results of the last 14 nights |
| `POST /api/bedtime` `{ "action": "unlock" }` or `{ "action": "skip" \| "unskip", "night": "2026-12-12" }` | Unlock early (counts as missed), or a night off (only before the warning) |
| `POST /api/health` `{ "days": [{ "day": "2026-12-11", "steps": 8432, "calories": 2310, "sleepMinutes": 452, "sleepStart": "…", "sleepEnd": "…" }] }` | Health data; fields you leave out stay as they are |
| `GET /api/history` | Per day: focus time, sessions, steps, calories, sleep |
| `POST /api/chat` `{ "message": "…" }` | Built-in chat (only with `ANTHROPIC_API_KEY`), streams the answer as text |

The state from `/api/stream` contains `session.phase` (`work` or `break`, round, end) and `bedtime.phase`
(`off`, `warning` or `locked`, with `targetAt` and `unlockAt`), so every device knows what to lock.

## Develop

```bash
npm install
cp .env.example .env    # fill in DATABASE_URL and LOCKDOWN_PASSWORD
npm run db:migrate
npm run dev
```

After a change to `src/db/schema.ts`: `npm run db:generate`.

## City

Your own little world at `/city`. Coins come from focus (1 per finished minute) and daily goals (25 for
10,000 steps, 25 for 600 active kcal). Gems are rare: 2 for every bedtime made and 1 per daily goal reached. They pay
for new eras (5/15/35/70) and 5-minute breaks during focus (3). Build roads, homes, shops, offices and parks on a 12×12 island, upgrade them, and grow
from a village into a town, a city, a metropolis and finally Neon Tokyo. The city also runs behind the lock screen
(view only), drifting slowly over the streets.

- Day and night follow the real sun over the Netherlands; the weather is random (dry, rain, storms, winter snow)
  and changes every hour and a half. In the city page you can fix the weather to preview it.
- `?at=2026-12-12T22:00%2B01:00` in the address moves the city's clock, to try out night or dusk.
- Rules and prices: `src/lib/cityCatalog.ts`; the 3D scene: `src/components/city/`.
