# Lockdown

Focus sessions that lock every device at once. Start a session from the website, your phone or the Stream Deck, and:

- **Desk mode:** your PC is fully locked behind a lock screen with a timer and a study helper (Claude).
- **PC mode:** the browser only opens the sites you pick; everything else is blocked.

In both modes distracting apps (Discord, Steam, …) are closed until the time is up. Stopping early is possible, but it
counts as "given up". The dashboard puts your focus time next to your steps, calories and sleep from your band.

Next.js 16 · TypeScript · PostgreSQL · Drizzle · Tailwind. The Windows agent is Python.

## Parts

| Part | Where | Status |
|---|---|---|
| Web app + API | `src/` | Works |
| Windows agent | `agent/` | Works in a dry run; still to be tried on Windows |
| Android app (Health Connect: sleep, steps, calories; phone locking) | – | Next step. The API for it is ready |
| Stream Deck plugin | – | Later. The API for it is ready |

## Deploy on Cloudbase

1. Create a project with a **Postgres database** in it. Lockdown finds the database's `<NAME>_URL` variable by itself.
2. Add a **web app** from this repository. The repository has its own `Dockerfile`, so there's nothing to set for build
   or start. Port: **3000**. Keep it at **one instance**: the live connections to your devices live in memory.
3. Environment variables:
   - `LOCKDOWN_PASSWORD`: the password for the website
   - `ANTHROPIC_API_KEY`: for the study helper (from console.anthropic.com; the API is paid per use)
   - optional: `AI_MODEL` (default `claude-sonnet-5-5`), `LOCKDOWN_TIMEZONE` (default `Europe/Amsterdam`)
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

- **Desk mode:** full-screen, always-on-top windows on every monitor (pywebview/WebView2). Alt+F4 does nothing.
  The main monitor shows `/lock` with the timer and the study helper.
- **PC mode:** Chrome, Edge, Brave and Firefox policies under `HKLM\SOFTWARE\Policies`: block everything, allow
  your sites (and their subdomains) plus the Lockdown site itself. The browser is closed once at the start so it
  picks up the list; Chrome and Edge restore your tabs if "Continue where you left off" is on. A site that logs in
  through another domain (for example Google) needs that domain in the list too.
- If the server can't be reached, the PC still unlocks on time. After a crash or reboot the agent undoes leftover
  blocks before anything else.

This is a tool for self-discipline, not a prison: someone with admin rights can end the agent in Task Manager.

## API for the phone and the Stream Deck

Every device gets its own token under **Devices** and sends it as `Authorization: Bearer <token>`.

| Request | Does |
|---|---|
| `GET /api/stream` | Server-Sent Events: `event: state` now and on every change, `: ping` every 15 s |
| `GET /api/state` | The current state once |
| `POST /api/session` `{ "mode": "desk" \| "pc", "minutes": 45, "task": "…", "allowedSites": "a.nl, b.nl" }` | Start |
| `DELETE /api/session` | Give up |
| `POST /api/health` `{ "days": [{ "day": "2026-12-11", "steps": 8432, "calories": 2310, "sleepMinutes": 452, "sleepStart": "…", "sleepEnd": "…" }] }` | Health data; fields you leave out stay as they are |
| `GET /api/history` | Per day: focus time, sessions, steps, calories, sleep |
| `POST /api/chat` `{ "message": "…" }` | Study helper, streams the answer as text |

## Develop

```bash
npm install
cp .env.example .env    # fill in DATABASE_URL and LOCKDOWN_PASSWORD
npm run db:migrate
npm run dev
```

After a change to `src/db/schema.ts`: `npm run db:generate`.
