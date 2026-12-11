"""
Lockdown agent for Windows.

Listens to the Lockdown server and locks this PC while a session runs:

- Desk mode: a full-screen lock window on every monitor. The main monitor shows the timer and the study helper.
- PC mode:   the browser only opens the sites you picked (Chrome, Edge, Brave and Firefox policies).

In both modes the apps in `blocked_apps` are closed for as long as the session runs.

Run it with administrator rights (install.ps1 sets that up), otherwise PC mode can't write the browser policies.
On anything other than Windows it runs as a dry run that only logs what it would do, for testing.
"""

from __future__ import annotations

import json
import logging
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
    return config


def parse_time(text: str) -> float:
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()


# ─── Browser policies (PC mode) ──────────────────────────────────────────────────────────────────────────────────


CHROMIUM_KEYS = {
    "Chrome": r"SOFTWARE\Policies\Google\Chrome",
    "Edge": r"SOFTWARE\Policies\Microsoft\Edge",
    "Brave": r"SOFTWARE\Policies\BraveSoftware\Brave",
}
FIREFOX_KEY = r"SOFTWARE\Policies\Mozilla\Firefox\WebsiteFilter"
BROWSER_PROCESSES = ["chrome.exe", "msedge.exe", "brave.exe", "firefox.exe"]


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

    def apply(self, sites: list[str], server_host: str) -> None:
        state = read_state()
        backups = state.get("policy_backups", {})
        for key, values in policy_lists(sites, server_host).items():
            if key not in backups:  # keep the oldest backup: that is what was there before Lockdown
                backups[key] = self.registry.read_list(key)
            self.registry.write_list(key, values)
        write_state({**state, "policy_backups": backups})
        refresh_policies()
        if self.restart_browsers:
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

    def __init__(self, server: str, token: str):
        self.server = server
        self.token = token
        self.windows: list = []
        self.allow_close = False

    def show(self) -> None:
        if self.windows:
            return
        if not IS_WINDOWS:
            log.info("[dry run] show lock windows")
            self.windows = ["dry-run"]
            return
        import webview

        self.allow_close = False
        base = f"{self.server}/lock?token={quote(self.token)}"
        screens = webview.screens or [None]
        for i, screen in enumerate(screens):
            url = base if i == 0 else base + "&screen=extra"
            window = webview.create_window(
                "Lockdown",
                url,
                screen=screen,
                fullscreen=True,
                frameless=True,
                on_top=True,
                easy_drag=False,
                focus=i == 0,
                background_color="#000000",
            )
            # Alt+F4 or closing it any other way does nothing while the session runs.
            window.events.closing += lambda: self.allow_close
            self.windows.append(window)
        log.info("Lock windows shown on %d screen(s)", len(self.windows))

    def hide(self) -> None:
        if not self.windows:
            return
        self.allow_close = True
        for window in self.windows:
            if window == "dry-run":
                log.info("[dry run] hide lock windows")
                continue
            try:
                window.destroy()
            except Exception as error:  # a window that is already gone
                log.warning("Could not close a lock window: %s", error)
        self.windows = []
        log.info("Lock windows closed")

    def keep_on_top(self) -> None:
        for window in self.windows:
            if window != "dry-run":
                try:
                    window.on_top = True
                except Exception:
                    pass


# ─── The agent ───────────────────────────────────────────────────────────────────────────────────────────────────


class Agent:
    def __init__(self, config: dict):
        self.config = config
        self.server = config["server"]
        self.server_host = urlparse(self.server).hostname or ""
        self.token = config["token"]
        self.browser_lock = BrowserLock(Registry(), config["restart_browsers"])
        self.lock_windows = LockWindows(self.server, self.token)
        self.lock = threading.Lock()
        self.applied: dict | None = None  # {"id", "mode", "sites", "ends_at"} of the session that is locked now
        self.clock_offset = 0.0  # server time minus local time
        self.stop = threading.Event()

    # The server says what the state is; this makes the PC match it.
    def apply(self, state: dict) -> None:
        session = state.get("session")
        self.clock_offset = parse_time(state["serverTime"]) - time.time()
        with self.lock:
            wanted = (
                {
                    "id": session["id"],
                    "mode": session["mode"],
                    "sites": session.get("allowedSites", []),
                    "ends_at": parse_time(session["endsAt"]),
                }
                if session
                else None
            )
            if wanted == self.applied:
                return
            if self.applied:
                self._unlock()
            if wanted:
                self._lock(wanted)

    def _lock(self, session: dict) -> None:
        log.info("Session %s: %s mode until %s", session["id"], session["mode"], datetime.fromtimestamp(session["ends_at"]))
        if session["mode"] == "desk":
            self.lock_windows.show()
        else:
            try:
                self.browser_lock.apply(session["sites"], self.server_host)
            except PermissionError:
                log.error("No administrator rights: the browser can't be limited. Run the agent via install.ps1.")
        write_state({**read_state(), "session": session})
        self.applied = session

    def _unlock(self) -> None:
        log.info("Unlocking")
        self.lock_windows.hide()
        try:
            self.browser_lock.remove()
        except PermissionError:
            log.error("No administrator rights to remove the browser policies")
        state = read_state()
        state.pop("session", None)
        write_state(state)
        self.applied = None

    def cleanup_leftovers(self) -> None:
        """After a crash or reboot: undo whatever is still applied. The stream locks again if a session still runs."""
        if read_state().get("policy_backups"):
            log.info("Removing browser policies left over from an earlier run")
            self.browser_lock.remove()

    # Runs every 2 seconds while a session is locked.
    def enforce_loop(self) -> None:
        while not self.stop.wait(2):
            with self.lock:
                session = self.applied
                if not session:
                    continue
                # Without the server (offline, server down) the PC still unlocks on time, never later.
                if time.time() + self.clock_offset >= session["ends_at"] + 5:
                    log.info("Session time is up (local clock)")
                    self._unlock()
                    continue
            close_processes(self.config["blocked_apps"], reason="(blocked during a session)")
            self.lock_windows.keep_on_top()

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

    def start_threads(self) -> None:
        self.cleanup_leftovers()
        threading.Thread(target=self.stream_loop, name="stream", daemon=True).start()
        threading.Thread(target=self.enforce_loop, name="enforce", daemon=True).start()


def main() -> None:
    setup_logging()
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
