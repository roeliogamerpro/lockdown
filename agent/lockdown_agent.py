"""
Lockdown agent for Windows.

Listens to the Lockdown server and locks this PC while a session runs:

- Desk mode: a lock window on every monitor. On the main monitor the timer, with claude.ai next to it, so you can
             ask Claude with your own account (no API key needed).
- PC mode:   the browser only opens the sites you picked (Chrome, Edge, Brave and Firefox policies).
- Bedtime:   a small warning in the corner before it, then the sleep sequence: the full-screen lock 15 minutes
             before the bedtime, Windows shuts down 5 minutes before it, and at the bedtime the home service on
             spectre switches the socket and the lamp off.

The apps in `blocked_apps` are closed for as long as a session or the bedtime lock runs. With Pomodoro the locks
lift during each message break: the lock screen goes away, the browser is free and `messaging_apps` may run.

Run it with administrator rights (install.ps1 sets that up), otherwise PC mode can't write the browser policies.
On anything other than Windows it runs as a dry run that only logs what it would do, for testing.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlparse

import requests

IS_WINDOWS = sys.platform == "win32"
HERE = Path(__file__).resolve().parent
CONFIG_PATH = HERE / "config.json"
STATE_PATH = HERE / "applied.json"  # what was changed, so a crash or reboot can always be undone
LOG_PATH = HERE / "agent.log"

DEFAULT_BLOCKED_APPS = [
    "Discord.exe",
    "Steam.exe",
    "steamwebhelper.exe",
    "EpicGamesLauncher.exe",
    "Battle.net.exe",
    "RiotClientServices.exe",
    "WhatsApp.exe",
]

# Allowed during a Pomodoro message break, even when they are in blocked_apps.
DEFAULT_MESSAGING_APPS = ["WhatsApp.exe", "Discord.exe", "Telegram.exe", "Signal.exe"]

log = logging.getLogger("lockdown")


def setup_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[logging.FileHandler(LOG_PATH, encoding="utf-8"), logging.StreamHandler()],
    )


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        raise SystemExit(f"Missing {CONFIG_PATH}. Copy config.example.json and fill in server and token.")
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    config["server"] = config["server"].rstrip("/")
    config.setdefault("blocked_apps", DEFAULT_BLOCKED_APPS)
    config.setdefault("restart_browsers", True)
    config.setdefault("messaging_apps", DEFAULT_MESSAGING_APPS)
    # true: claude.ai in a window next to the lock screen. false: the built-in chat (needs ANTHROPIC_API_KEY on the server).
    config.setdefault("claude_window", True)
    # Minutes after bedtime that Windows shuts down. null: only lock, never shut down.
    config.setdefault("shutdown_after_minutes", 2)
    return config


def parse_time(text: str) -> float:
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()


def phase_at(session: dict, now: float) -> str:
    """ "work" or "break" at `now` (seconds). Same rules as src/lib/pomodoro.ts: no break after the last round,
    and a break bought with gems is a pause after which the plan carries on. Paused (on hold): time stands still
    and the lock stays on; a past hold only moves the plan on."""
    if session.get("paused_at"):
        now = min(now, session["paused_at"])
    shift = 0.0
    for start, length, hold in sorted(session.get("pauses", [])):
        if now < start:
            break
        if now < start + length:
            if hold:
                now = start
                break
            return "break"
        shift += length
    plan = session.get("pomodoro")
    if not plan or plan["rounds"] <= 1 or plan["breakMinutes"] <= 0:
        return "work"
    work, brk = plan["workMinutes"] * 60, plan["breakMinutes"] * 60
    elapsed = max(0.0, now - shift - session["started_at"])
    index = min(plan["rounds"] - 1, int(elapsed // (work + brk)))
    in_break = index < plan["rounds"] - 1 and elapsed - index * (work + brk) >= work
    return "break" if in_break else "work"


# ─── Browser policies (PC mode) ──────────────────────────────────────────────────────────────────────────────────


CHROMIUM_KEYS = {
    "Chrome": r"SOFTWARE\Policies\Google\Chrome",
    "Edge": r"SOFTWARE\Policies\Microsoft\Edge",
    "Brave": r"SOFTWARE\Policies\BraveSoftware\Brave",
}
FIREFOX_KEY = r"SOFTWARE\Policies\Mozilla\Firefox\WebsiteFilter"
BROWSER_PROCESSES = ["chrome.exe", "msedge.exe", "brave.exe", "firefox.exe", "opera.exe"]
# Always reachable in PC mode next to your own sites: Lockdown itself and Claude.
ALWAYS_ALLOWED = ["claude.ai", "anthropic.com", "claudeusercontent.com"]
PAC_PORT = 8765
INTERNET_SETTINGS = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings"


def policy_lists(sites: list[str], server_host: str) -> dict[str, list[str]]:
    """
    The registry lists to write: registry key -> values. Each list becomes a key with values "1", "2", ...
    Chromium: block everything, allow the sites (a hostname also covers its subdomains).
    Firefox: block all URLs, with exceptions for the sites and their subdomains.
    The Lockdown site itself is always allowed, so the timer and the study helper keep working.
    """
    allowed = list(dict.fromkeys([*sites, server_host]))
    lists: dict[str, list[str]] = {}
    for key in CHROMIUM_KEYS.values():
        lists[key + r"\URLBlocklist"] = ["*"]
        lists[key + r"\URLAllowlist"] = allowed
    lists[FIREFOX_KEY + r"\Block"] = ["<all_urls>"]
    lists[FIREFOX_KEY + r"\Exceptions"] = [p for site in allowed for p in (f"*://{site}/*", f"*://*.{site}/*")]
    return lists


class Registry:
    """HKEY_LOCAL_MACHINE list keys. Dry run: only logs."""

    def read_list(self, key: str) -> list[str] | None:
        if not IS_WINDOWS:
            return None
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key) as handle:
                values, i = [], 0
                while True:
                    try:
                        _, value, _ = winreg.EnumValue(handle, i)
                    except OSError:
                        break
                    values.append(str(value))
                    i += 1
                return values
        except FileNotFoundError:
            return None

    def write_list(self, key: str, values: list[str]) -> None:
        if not IS_WINDOWS:
            log.info("[dry run] HKLM\\%s = %s", key, values)
            return
        import winreg

        self.delete_key(key)
        with winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, key, 0, winreg.KEY_WRITE) as handle:
            for i, value in enumerate(values, start=1):
                winreg.SetValueEx(handle, str(i), 0, winreg.REG_SZ, value)

    def delete_key(self, key: str) -> None:
        if not IS_WINDOWS:
            log.info("[dry run] delete HKLM\\%s", key)
            return
        import winreg

        try:
            winreg.DeleteKey(winreg.HKEY_LOCAL_MACHINE, key)
        except FileNotFoundError:
            pass


class BrowserLock:
    """Writes and removes the browser policies, and keeps a backup of anything that was there before."""

    def __init__(self, registry: Registry, restart_browsers: bool):
        self.registry = registry
        self.restart_browsers = restart_browsers

    def apply(self, sites: list[str], server_host: str, restart: bool = True) -> None:
        state = read_state()
        backups = state.get("policy_backups", {})
        for key, values in policy_lists(sites, server_host).items():
            if key not in backups:  # keep the oldest backup: that is what was there before Lockdown
                backups[key] = self.registry.read_list(key)
            self.registry.write_list(key, values)
        write_state({**state, "policy_backups": backups})
        refresh_policies()
        if restart and self.restart_browsers:
            close_processes(BROWSER_PROCESSES, reason="so the browser picks up the site list")

    def remove(self) -> None:
        state = read_state()
        backups: dict[str, list[str] | None] = state.get("policy_backups", {})
        if not backups:
            return
        for key, previous in backups.items():
            if previous is None:
                self.registry.delete_key(key)
            else:
                self.registry.write_list(key, previous)
        state.pop("policy_backups", None)
        write_state(state)
        refresh_policies()
        log.info("Browser policies removed")


class SiteFilter:
    """
    Limits every browser in PC mode, Opera and Opera GX included (they ignore the policies above): Windows gets an
    automatic proxy script (PAC) from this agent that sends the allowed sites straight through and everything else
    to this agent, which answers with a "blocked" page. If the agent is gone, the script can't be loaded and browsers
    simply connect directly, so this can never cut the internet off.
    """

    def __init__(self):
        self.allowed: list[str] = []
        self.server = None

    def pac(self) -> str:
        sites = json.dumps(self.allowed)
        return (
            "var allowed = " + sites + ";\n"
            "function FindProxyForURL(url, host) {\n"
            "  host = host.toLowerCase();\n"
            '  if (isPlainHostName(host) || host == "localhost" || host == "127.0.0.1") return "DIRECT";\n'
            "  for (var i = 0; i < allowed.length; i++) {\n"
            '    if (host == allowed[i] || dnsDomainIs(host, "." + allowed[i])) return "DIRECT";\n'
            "  }\n"
            f'  return "PROXY 127.0.0.1:{PAC_PORT}";\n'
            "}\n"
        )

    def serve(self) -> None:
        if self.server:
            return
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        flt = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # quiet
                pass

            def do_GET(self):
                if self.path.startswith("/lockdown.pac"):
                    body = flt.pac().encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/x-ns-proxy-autoconfig")
                    self.send_header("Cache-Control", "no-store")
                else:
                    host = urlparse(self.path).hostname or self.path
                    body = (
                        "<!doctype html><meta charset=utf-8><title>Blocked by Lockdown</title>"
                        "<body style='background:#050b17;color:#c3d5ea;font:18px system-ui;display:grid;place-items:center;height:100vh;margin:0'>"
                        f"<div><h1 style='color:#8ef3ff'>Blocked by Lockdown</h1><p>{host} is not on your list for this session.</p></div>"
                    ).encode()
                    self.send_response(403)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            do_POST = do_HEAD = do_GET

            def do_CONNECT(self):  # https to a site that isn't allowed
                self.send_error(403, "Blocked by Lockdown")

        try:
            self.server = ThreadingHTTPServer(("127.0.0.1", PAC_PORT), Handler)
        except OSError as error:
            log.error("Site filter could not start on port %d: %s", PAC_PORT, error)
            return
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def apply(self, sites: list[str], server_host: str, key: str) -> None:
        self.allowed = list(dict.fromkeys([s.lower() for s in [*sites, server_host, *ALWAYS_ALLOWED] if s]))
        self.serve()
        state = read_state()
        if "proxy_backup" not in state:
            state["proxy_backup"] = self._read()
            write_state(state)
        # A new address per session, so browsers don't keep an old script.
        self._write(f"http://127.0.0.1:{PAC_PORT}/lockdown.pac?s={quote(key)}")
        log.info("Site filter on for %s", ", ".join(self.allowed))

    def remove(self) -> None:
        state = read_state()
        if "proxy_backup" not in state:
            return
        self._write(state.pop("proxy_backup"))
        write_state(state)
        log.info("Site filter off")

    @staticmethod
    def _read() -> str | None:
        if not IS_WINDOWS:
            return None
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INTERNET_SETTINGS) as handle:
                return str(winreg.QueryValueEx(handle, "AutoConfigURL")[0])
        except FileNotFoundError:
            return None

    @staticmethod
    def _write(url: str | None) -> None:
        if not IS_WINDOWS:
            log.info("[dry run] AutoConfigURL = %s", url)
            return
        import ctypes
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INTERNET_SETTINGS, 0, winreg.KEY_SET_VALUE) as handle:
            if url:
                winreg.SetValueEx(handle, "AutoConfigURL", 0, winreg.REG_SZ, url)
            else:
                try:
                    winreg.DeleteValue(handle, "AutoConfigURL")
                except FileNotFoundError:
                    pass
        # Tell running programs the proxy settings changed (39 = settings changed, 37 = refresh).
        wininet = ctypes.windll.wininet
        wininet.InternetSetOptionW(None, 39, None, 0)
        wininet.InternetSetOptionW(None, 37, None, 0)


def refresh_policies() -> None:
    """Chrome and Edge reload their policies after a group policy refresh; without it they can take 15 minutes."""
    if not IS_WINDOWS:
        return
    subprocess.Popen(
        ["gpupdate", "/target:computer", "/force"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


def _destroy(window) -> None:
    try:
        window.destroy()
    except Exception as error:  # a window that is already gone
        log.warning("Could not close a lock window: %s", error)


def emergency_exit(reason: str) -> None:
    """Last resort so a lock can never get stuck: start a fresh agent (which waits until this one is gone) and quit,
    which closes every window of this one."""
    log.error("Emergency exit: %s, restarting the agent", reason)
    for handler in logging.getLogger().handlers:
        handler.flush()
    if IS_WINDOWS:
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--wait", "5"], creationflags=flags, cwd=HERE)
    os._exit(3)


def single_instance() -> bool:
    """Only one agent at a time (Windows named mutex). False when another one already runs."""
    if not IS_WINDOWS:
        return True
    import ctypes

    global _MUTEX
    _MUTEX = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\LockdownAgent")
    return ctypes.windll.kernel32.GetLastError() != 183  # ERROR_ALREADY_EXISTS


_MUTEX = None


def run_quiet(command: list[str]) -> None:
    if not IS_WINDOWS:
        log.info("[dry run] %s", " ".join(command))
        return
    subprocess.run(command, capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)


def close_processes(names: list[str], reason: str = "") -> None:
    """Closes running programs: first politely (so a browser saves its tabs), after 4 seconds by force."""
    if not IS_WINDOWS:
        log.info("[dry run] close %s %s", names, reason)
        return
    import psutil

    wanted = {n.lower() for n in names}
    procs = [p for p in psutil.process_iter(["name"]) if (p.info["name"] or "").lower() in wanted]
    if not procs:
        return
    log.info("Closing %s %s", sorted({p.info["name"] for p in procs}), reason)
    for name in {p.info["name"] for p in procs}:
        subprocess.run(["taskkill", "/IM", name], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
    _, alive = psutil.wait_procs(procs, timeout=4)
    for p in alive:
        try:
            p.kill()
        except psutil.Error:
            pass


def read_state() -> dict:
    try:
        return json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def write_state(state: dict) -> None:
    STATE_PATH.write_text(json.dumps(state, indent=2), encoding="utf-8")


# ─── Lock windows (desk mode) ────────────────────────────────────────────────────────────────────────────────────


class LockWindows:
    """Full-screen, always-on-top windows on every monitor, made with pywebview (Edge WebView2)."""

    def __init__(self, server: str, token: str, claude_window: bool):
        self.server = server
        self.token = token
        self.claude_window = claude_window
        self.with_claude = False  # whether the windows that are open now include claude.ai
        self.windows: list = []
        self.warning = None
        self.allow_close = False

    def show(self, claude: bool = False, shutdown_at: float | None = None) -> None:
        """claude: put claude.ai next to the timer on the main monitor (during a session, not at bedtime).
        shutdown_at: shown as a countdown on the bedtime lock screen."""
        claude = claude and self.claude_window
        if self.windows and claude != self.with_claude:
            self.hide()  # from a desk session straight into the bedtime lock: rebuild without Claude
        if self.windows:
            return
        self.with_claude = claude
        if not IS_WINDOWS:
            log.info("[dry run] show lock windows%s", " with claude.ai" if claude else "")
            self.windows = ["dry-run"]
            return
        import webview

        self.allow_close = False
        base = f"{self.server}/lock?token={quote(self.token)}"
        if shutdown_at:
            base += f"&shutdown={int(shutdown_at * 1000)}"
        screens = webview.screens or [None]

        def protect(window):
            # Alt+F4 or closing it any other way does nothing while the lock is on.
            window.events.closing += lambda: self.allow_close
            self.windows.append(window)

        common = dict(frameless=True, on_top=True, easy_drag=False, background_color="#000000")
        if claude and len(screens) >= 2 and screens[1] is not None:
            # Two or more monitors: the timer fills the main one, claude.ai fills the second.
            protect(webview.create_window("Lockdown", base + "&claude=screen", screen=screens[0], fullscreen=True, focus=False, **common))
            # Real full screen (not a window sized to the monitor), so there are no edges left at the sides.
            protect(webview.create_window("Claude", "https://claude.ai/new", screen=screens[1], fullscreen=True, focus=True, **common))
            for screen in screens[2:]:
                protect(webview.create_window("Lockdown", base + "&screen=extra", screen=screen, fullscreen=True, focus=False, **common))
        else:
            for i, screen in enumerate(screens):
                url = base + ("&claude=window" if i == 0 and claude else "" if i == 0 else "&screen=extra")
                if i == 0 and claude and screen:
                    # One monitor: the lock window covers the left part (plus a little overlap so there is no gap),
                    # claude.ai the rest. They don't overlap, so clicking the lock can't push it over Claude.
                    left = int(screen.width * 0.55)
                    overlap = 24
                    protect(webview.create_window("Lockdown", url, x=screen.x, y=screen.y, width=left + overlap,
                                                  height=screen.height, focus=False, **common))
                    protect(webview.create_window("Claude", "https://claude.ai/new", x=screen.x + left, y=screen.y,
                                                  width=screen.width - left, height=screen.height, focus=True, **common))
                else:
                    protect(webview.create_window("Lockdown", url, screen=screen, fullscreen=True, focus=(i == 0), **common))
        log.info("Lock windows shown on %d screen(s)%s", len(screens), " with claude.ai" if claude else "")

    def hide(self) -> None:
        if not self.windows:
            return
        self.allow_close = True
        windows, self.windows = self.windows, []
        if windows == ["dry-run"]:
            log.info("[dry run] hide lock windows")
            return
        # Closing happens on the window thread; never let it hang the agent. If it doesn't finish in 8 seconds,
        # the agent exits (Task Scheduler starts it again within a minute), and its windows close with it.
        threads = [threading.Thread(target=_destroy, args=(w,), daemon=True) for w in windows]
        for t in threads:
            t.start()
        deadline = time.time() + 8
        for t in threads:
            t.join(max(0.0, deadline - time.time()))
        if any(t.is_alive() for t in threads):
            emergency_exit("lock windows did not close")
        log.info("Lock windows closed")

    def show_warning(self) -> None:
        """Small window in the bottom right corner of the main monitor, without taking the focus."""
        if self.warning:
            return
        if not IS_WINDOWS:
            log.info("[dry run] show bedtime warning")
            self.warning = "dry-run"
            return
        import webview

        width, height = 360, 130
        screen = (webview.screens or [None])[0]
        x = screen.x + screen.width - width - 24 if screen else None
        y = screen.y + screen.height - height - 72 if screen else None
        self.warning = webview.create_window(
            "Bedtime",
            f"{self.server}/lock?token={quote(self.token)}&screen=warning",
            width=width,
            height=height,
            x=x,
            y=y,
            frameless=True,
            on_top=True,
            focus=False,
            resizable=False,
            background_color="#09090b",
        )
        log.info("Bedtime warning shown")

    def hide_warning(self) -> None:
        if not self.warning:
            return
        if self.warning == "dry-run":
            log.info("[dry run] hide bedtime warning")
        else:
            try:
                self.warning.destroy()
            except Exception as error:
                log.warning("Could not close the warning: %s", error)
        self.warning = None


# ─── The agent ───────────────────────────────────────────────────────────────────────────────────────────────────


class Agent:
    def __init__(self, config: dict):
        self.config = config
        self.server = config["server"]
        self.server_host = urlparse(self.server).hostname or ""
        self.token = config["token"]
        self.browser_lock = BrowserLock(Registry(), config["restart_browsers"])
        self.site_filter = SiteFilter()
        self.lock_windows = LockWindows(self.server, self.token, config["claude_window"])
        self.lock = threading.Lock()
        self.session: dict | None = None  # what the server says now
        self.bedtime: dict | None = None  # {"phase": "warning" | "locked", "unlock_at", "target_at"} or None
        self.shutting_down = False
        self.last_key: tuple | None = None  # (session id, "work" | "break") last logged
        self.policy_for: str | None = None  # session whose browser policy is written now
        self.restarted_for: str | None = None  # session for which the browser was already restarted
        self.clock_offset = 0.0  # server time minus local time
        self.stop = threading.Event()

    # The server says what the state is; this makes the PC match it.
    def apply(self, state: dict) -> None:
        session = state.get("session")
        bedtime = state.get("bedtime") or {}
        self.clock_offset = parse_time(state["serverTime"]) - time.time()
        with self.lock:
            self.session = (
                {
                    "id": session["id"],
                    "mode": session["mode"],
                    "sites": session.get("allowedSites", []),
                    "started_at": parse_time(session["startedAt"]),
                    "ends_at": parse_time(session["endsAt"]),
                    "pomodoro": session.get("pomodoro"),
                    "pauses": [(parse_time(p["at"]), p["minutes"] * 60, bool(p.get("hold"))) for p in session.get("pauses") or []],
                    "paused_at": parse_time(session["pausedAt"]) if session.get("pausedAt") else None,
                }
                if session
                else None
            )
            phase = bedtime.get("phase", "off")
            self.bedtime = (
                {
                    "phase": phase,
                    "unlock_at": parse_time(bedtime["unlockAt"]),
                    "target_at": parse_time(bedtime["targetAt"]),
                    "shutdown_at": parse_time(bedtime["shutdownAt"]) if bedtime.get("shutdownAt") else None,
                }
                if phase != "off" and bedtime.get("unlockAt") and bedtime.get("targetAt")
                else None
            )
            self._reconcile()

    def now(self) -> float:
        return time.time() + self.clock_offset

    def shutdown_at(self) -> float | None:
        """When Windows shuts down tonight (server time), or None: 5 minutes before the bedtime, so it is off before
        the smart socket cuts the power exactly at the bedtime. `shutdown_after_minutes: null` turns it off."""
        if self.config["shutdown_after_minutes"] is None or not self.bedtime or self.bedtime["phase"] != "locked":
            return None
        return self.bedtime.get("shutdown_at") or self.bedtime["target_at"] - 5 * 60

    def check_shutdown(self, now: float) -> None:
        """Shuts Windows down once it's time, and cancels a pending shutdown when the lock was lifted in time."""
        due = self.shutdown_at()
        if due is not None and now >= due and not self.shutting_down:
            log.info("Bedtime: shutting Windows down")
            self.shutting_down = True
            run_quiet(["shutdown", "/s", "/t", "30", "/c", "Lockdown: bedtime. Good night."])
        elif due is None and self.shutting_down:
            log.info("Bedtime lock lifted: shutdown cancelled")
            self.shutting_down = False
            run_quiet(["shutdown", "/a"])

    def in_break(self) -> bool:
        return bool(self.session) and phase_at(self.session, self.now()) == "break"

    def _reconcile(self) -> None:
        """Turns the lock windows, the warning and the browser policies on or off to match session, break and bedtime."""
        session, bedtime = self.session, self.bedtime
        in_break = self.in_break()
        bedtime_locked = bool(bedtime and bedtime["phase"] == "locked")
        windows = bedtime_locked or bool(session and session["mode"] == "desk" and not in_break)
        warning = bool(bedtime and bedtime["phase"] == "warning") and not windows
        pc_session = session if session and session["mode"] == "pc" and not in_break else None

        key = ((session or {}).get("id"), "break" if in_break else "work")
        if key != self.last_key:
            if session and key[0] != (self.last_key or (None,))[0]:
                log.info("Session %s: %s mode until %s", session["id"], session["mode"], datetime.fromtimestamp(session["ends_at"]))
            elif session:
                log.info("Message break" if in_break else "Break over, back to focus")
            elif self.last_key and self.last_key[0]:
                log.info("Session over")
            self.last_key = key
        if bedtime_locked and not self.lock_windows.windows:
            log.info("Bedtime: locked until %s", datetime.fromtimestamp(bedtime["unlock_at"]))

        shutdown_at = self.shutdown_at()
        if windows:
            self.lock_windows.show(claude=not bedtime_locked, shutdown_at=shutdown_at if bedtime_locked else None)
        else:
            self.lock_windows.hide()
        if warning:
            self.lock_windows.show_warning()
        else:
            self.lock_windows.hide_warning()

        try:
            if pc_session and self.policy_for != pc_session["id"]:
                # The browser is restarted once per session; after a break the list comes back without a restart.
                first_time = self.restarted_for != pc_session["id"]
                self.site_filter.apply(pc_session["sites"], self.server_host, pc_session["id"])
                self.browser_lock.apply(pc_session["sites"], self.server_host, restart=first_time)
                self.policy_for = self.restarted_for = pc_session["id"]
            elif not pc_session and self.policy_for:
                self.site_filter.remove()
                self.browser_lock.remove()
                self.policy_for = None
        except PermissionError:
            log.error("No administrator rights: the browser can't be limited. Run the agent via install.ps1.")

        state = read_state()
        if session:
            state["session"] = {k: v for k, v in session.items() if k != "pomodoro"}
        else:
            state.pop("session", None)
        write_state(state)

    def cleanup_leftovers(self) -> None:
        """After a crash or reboot: undo whatever is still applied. The stream locks again if a session still runs."""
        if read_state().get("policy_backups"):
            log.info("Removing browser policies left over from an earlier run")
            self.browser_lock.remove()
        if "proxy_backup" in read_state():
            log.info("Removing the site filter left over from an earlier run")
            self.site_filter.remove()

    # Runs every 2 seconds.
    def enforce_loop(self) -> None:
        while not self.stop.wait(2):
            with self.lock:
                now = self.now()
                # Without the server (offline, server down) the PC still unlocks on time, never later.
                # (Not while paused: then the end moves on when the session resumes.)
                if self.session and not self.session.get("paused_at") and now >= self.session["ends_at"] + 5:
                    log.info("Session time is up (local clock)")
                    self.session = None
                if self.bedtime and self.bedtime["phase"] == "locked" and now >= self.bedtime["unlock_at"] + 5:
                    log.info("Bedtime lock is over (local clock)")
                    self.bedtime = None
                # Breaks start and end by the clock, so this also works between two messages from the server.
                self._reconcile()
                self.check_shutdown(now)
                bedtime_locked = bool(self.bedtime and self.bedtime["phase"] == "locked")
                in_break = self.in_break()
                busy = bedtime_locked or bool(self.session)
            if busy:
                blocked = list(self.config["blocked_apps"])
                if in_break and not bedtime_locked:
                    allowed = {name.lower() for name in self.config["messaging_apps"]}
                    blocked = [name for name in blocked if name.lower() not in allowed]
                close_processes(blocked, reason="(blocked right now)")

    def stream_loop(self) -> None:
        """Server-Sent Events from /api/stream. Reconnects by itself, waiting a bit longer after every failure."""
        url = f"{self.server}/api/stream"
        headers = {"Authorization": f"Bearer {self.token}", "Accept": "text/event-stream"}
        backoff = 1.0
        while not self.stop.is_set():
            try:
                # Read timeout 45 s: the server sends a heartbeat every 15 s, so silence means the connection is dead.
                with requests.get(url, headers=headers, stream=True, timeout=(10, 45)) as response:
                    if response.status_code == 401:
                        log.error("The server doesn't know this token. Check config.json.")
                        self.stop.wait(60)
                        continue
                    response.raise_for_status()
                    log.info("Connected to %s", self.server)
                    backoff = 1.0
                    event, data = "message", []
                    for raw in response.iter_lines(decode_unicode=True):
                        if self.stop.is_set():
                            return
                        line = raw or ""
                        if line == "":
                            if event == "state" and data:
                                self.apply(json.loads("\n".join(data)))
                            event, data = "message", []
                        elif line.startswith(":"):
                            continue
                        elif line.startswith("event:"):
                            event = line[6:].strip()
                        elif line.startswith("data:"):
                            data.append(line[5:].lstrip())
            except (requests.RequestException, ValueError) as error:
                log.warning("Connection lost (%s), retrying in %.0f s", type(error).__name__, backoff)
            self.stop.wait(backoff)
            backoff = min(backoff * 2, 30)

    def watchdog_loop(self) -> None:
        """Independent of the other threads (which could be stuck): if lock windows are open while nothing should be
        locked, for more than 15 seconds, the agent exits so the windows go away."""
        stale_since = None
        while not self.stop.wait(3):
            now = self.now()
            session, bedtime = self.session, self.bedtime
            should_lock = bool(bedtime and bedtime["phase"] == "locked" and now < bedtime["unlock_at"] + 5) or bool(
                session and session["mode"] == "desk" and now < session["ends_at"] + 5 and phase_at(session, now) == "work"
            )
            if self.lock_windows.windows and not should_lock:
                stale_since = stale_since or time.time()
                if time.time() - stale_since > 15:
                    emergency_exit("lock windows still open while nothing should be locked")
            else:
                stale_since = None

    def start_threads(self) -> None:
        self.cleanup_leftovers()
        threading.Thread(target=self.watchdog_loop, name="watchdog", daemon=True).start()
        threading.Thread(target=self.stream_loop, name="stream", daemon=True).start()
        threading.Thread(target=self.enforce_loop, name="enforce", daemon=True).start()


def main() -> None:
    if "--wait" in sys.argv:
        # Started by emergency_exit: give the old agent time to quit first.
        time.sleep(float(sys.argv[sys.argv.index("--wait") + 1]))
    setup_logging()
    if not single_instance():
        log.info("Another Lockdown agent is already running; this one stops.")
        return
    config = load_config()
    agent = Agent(config)
    log.info("Lockdown agent starting (%s)", "Windows" if IS_WINDOWS else "dry run")
    if IS_WINDOWS:
        import ctypes

        if not ctypes.windll.shell32.IsUserAnAdmin():
            log.warning("Not running as administrator: desk mode works, PC mode can't limit the browser.")
        import webview

        # pywebview has to own the main thread; an invisible window keeps it running between sessions.
        webview.create_window("Lockdown agent", html="<html></html>", hidden=True)
        webview.start(agent.start_threads, private_mode=False)
    else:
        agent.start_threads()
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            agent.stop.set()


if __name__ == "__main__":
    main()
