"""
Lockdown home service: controls the WiZ lamp and smart socket at bedtime. Runs on an always-on machine on the home
network (spectre), because WiZ devices are only reachable there and the socket has to switch off after the PC is off.

- From `dim_minutes` before bedtime: the lamps dim step by step from their brightness then to 10 %, warm white.
  A lamp that is off stays off.
- At bedtime the lamps stay at 10 %, so there is light while the PC shuts down.
- `plug_off_after_minutes` after bedtime (the PC has shut itself down by then): the sockets go off, and the lamps
  last.
- At the unlock time in the morning: the sockets go back on.

Nothing happens on a night that is skipped. Unlocking early (on the lock screen, website or phone) cancels it, and if
the sockets were already off, they come back on.

Standard library only, so it runs on Debian's Python without installing anything.
"""

from __future__ import annotations

import json
import logging
import os
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG_PATH = HERE / "config.json"
# What was done per night, so a restart in the night carries on correctly (on Cloudbase: a path on a lasting disk).
STATE_PATH = Path(os.environ.get("LOCKDOWN_STATE", HERE / "state.json"))

WIZ_PORT = 38899
log = logging.getLogger("lockdown-home")


def load_config() -> dict:
    """config.json next to this file, or else environment variables (for running as a Cloudbase worker)."""
    if CONFIG_PATH.exists():
        config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    elif os.environ.get("LOCKDOWN_TOKEN"):
        split = lambda name: [x.strip() for x in os.environ.get(name, "").split(",") if x.strip()]
        config = {
            "server": os.environ.get("LOCKDOWN_SERVER", "https://lockdown.eeuwen.com"),
            "token": os.environ["LOCKDOWN_TOKEN"],
            "lamps": split("WIZ_LAMPS"),
            "plugs": split("WIZ_PLUGS"),
        }
        for key, name in (("dim_minutes", "DIM_MINUTES"), ("plug_off_after_minutes", "PLUG_OFF_AFTER_MINUTES")):
            if os.environ.get(name):
                config[key] = int(os.environ[name])
    else:
        # On Cloudbase: wait instead of crashing, until the variable is set and the worker restarted.
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", stream=sys.stdout)
        log.error("No config.json and no LOCKDOWN_TOKEN environment variable: waiting.")
        while True:
            time.sleep(3600)
    config["server"] = config["server"].rstrip("/")
    config.setdefault("lamps", [])
    config.setdefault("plugs", [])
    # The sleep sequence: the lamp dims over the last 15 minutes, and exactly at the bedtime the sockets and then
    # the lamp go off (the PC has shut itself down 5 minutes before).
    config.setdefault("dim_minutes", 15)
    config.setdefault("plug_off_after_minutes", 0)
    config.setdefault("plug_on_at_unlock", True)
    return config


def parse_time(text: str | None) -> float | None:
    if not text:
        return None
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()


# ─── WiZ ──────────────────────────────────────────────────────────────────────────────────────────────────────────


def wiz(ip: str, method: str, params: dict | None = None, retries: int = 3) -> dict | None:
    """One UDP request to a WiZ device. Returns its answer, or None when it doesn't answer (off at the wall, offline)."""
    message = json.dumps({"method": method, "params": params or {}}).encode()
    for _ in range(retries):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.settimeout(1.5)
            try:
                sock.sendto(message, (ip, WIZ_PORT))
                data, _ = sock.recvfrom(4096)
                return json.loads(data)
            except (socket.timeout, OSError, json.JSONDecodeError):
                continue
    log.warning("WiZ %s did not answer %s", ip, method)
    return None


def lamp_state(ip: str) -> dict | None:
    answer = wiz(ip, "getPilot")
    return (answer or {}).get("result")


def set_power(ip: str, on: bool, plug: bool = False) -> None:
    # Sockets get "setState", as in the control deck (where that is what works for this socket); lamps "setPilot".
    wiz(ip, "setState" if plug else "setPilot", {"state": on})


def set_dim(ip: str, dimming: int) -> None:
    # 2200 K is the warmest white WiZ lamps do; 10 % is their lowest brightness.
    wiz(ip, "setPilot", {"state": True, "dimming": max(10, min(100, dimming)), "temp": 2200})


# ─── State per night ──────────────────────────────────────────────────────────────────────────────────────────────


def read_state() -> dict:
    try:
        return json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def write_state(state: dict) -> None:
    STATE_PATH.write_text(json.dumps(state, indent=2), encoding="utf-8")


class Home:
    def __init__(self, config: dict):
        self.config = config
        self.lock = threading.Lock()
        self.bedtime: dict = {}  # the latest "bedtime" object from the server
        self.clock_offset = 0.0
        self.connected = threading.Event()
        # night -> {"unlock_at", "dim_start", "dim_from", "lamps_off", "plugs_off"}
        self.nights: dict = read_state().get("nights", {})

    def now(self) -> float:
        return time.time() + self.clock_offset

    def apply(self, state: dict) -> None:
        with self.lock:
            self.bedtime = state.get("bedtime") or {}
            self.clock_offset = parse_time(state["serverTime"]) - time.time()

    def save(self) -> None:
        write_state({"nights": self.nights})

    def tick(self) -> None:
        """Every 20 seconds: dim, switch off or back on, depending on the clock and tonight's status."""
        with self.lock:
            bedtime = dict(self.bedtime)
        now = self.now()
        cfg = self.config
        night = bedtime.get("night")
        target = parse_time(bedtime.get("targetAt"))
        unlock = parse_time(bedtime.get("unlockAt"))
        status = bedtime.get("status")

        if night and target and unlock and self.connected.is_set():
            record = self.nights.setdefault(night, {"unlock_at": unlock})
            if status == "scheduled":
                dim_start = target - cfg["dim_minutes"] * 60
                if dim_start <= now < target:
                    self.dim(record, dim_start, target, now)
                elif target <= now and "dim_from" in record and not record.get("lamps_off"):
                    self.dim(record, dim_start, target, target)  # hold at the lowest level until the lights go off
                plug_off_at = target + cfg["plug_off_after_minutes"] * 60
                if plug_off_at <= now < unlock and not record.get("plugs_off"):
                    log.info("Bedtime: sockets off")
                    for ip in cfg["plugs"]:
                        set_power(ip, False, plug=True)
                    record["plugs_off"] = True
                if plug_off_at <= now < unlock and not record.get("lamps_off"):
                    # The light goes last, a moment after the sockets.
                    time.sleep(1)
                    log.info("Bedtime: lamps off")
                    for ip in cfg["lamps"]:
                        set_power(ip, False)
                    record["lamps_off"] = True
            elif status in ("unlocked", "skipped") and record.get("plugs_off"):
                # Unlocked early after the sockets went off (from the phone or website): power back on.
                log.info("Night %s %s: sockets back on", night, status)
                self.plugs_on()
                record["plugs_off"] = False
            self.save()

        # Morning: sockets back on at the unlock time of every night that switched them off.
        for key, record in list(self.nights.items()):
            if record.get("plugs_off") and now >= record["unlock_at"]:
                if cfg["plug_on_at_unlock"]:
                    log.info("Morning: sockets back on")
                    self.plugs_on()
                record["plugs_off"] = False
            # Forget nights older than two days.
            if now > record["unlock_at"] + 2 * 86400:
                del self.nights[key]
        self.save()

    def dim(self, record: dict, dim_start: float, target: float, now: float) -> None:
        """Brightness from where it was when dimming began, down to 10 % at bedtime, in steps."""
        cfg = self.config
        if "dim_from" not in record:
            record["dim_from"] = {}
            for ip in cfg["lamps"]:
                pilot = lamp_state(ip)
                # A lamp that is off (or unreachable) is left alone.
                record["dim_from"][ip] = pilot.get("dimming", 100) if pilot and pilot.get("state") else None
            log.info("Bedtime in %d min: dimming %s", round((target - now) / 60), record["dim_from"])
        fraction = (target - now) / (target - dim_start)
        for ip, start in record["dim_from"].items():
            if start is None:
                continue
            level = round(10 + (start - 10) * fraction)
            if record.get(f"level:{ip}") != level:
                pilot = lamp_state(ip)
                if pilot and not pilot.get("state"):
                    # Switched off by hand during dimming: stay off.
                    record["dim_from"][ip] = None
                    continue
                set_dim(ip, level)
                record[f"level:{ip}"] = level

    def plugs_on(self) -> None:
        for ip in self.config["plugs"]:
            set_power(ip, True, plug=True)

    def tick_loop(self) -> None:
        while True:
            try:
                self.tick()
            except Exception:
                log.exception("tick failed")
            # Every 2 seconds, so the power goes off right at the bedtime. WiZ is only contacted when something changes.
            time.sleep(2)

    def stream_loop(self) -> None:
        """Server-Sent Events from /api/stream; reconnects by itself."""
        url = f"{self.config['server']}/api/stream"
        # Cloudflare refuses Python's default user agent (HTTP 403), so send our own.
        headers = {
            "Authorization": f"Bearer {self.config['token']}",
            "Accept": "text/event-stream",
            "User-Agent": "LockdownHome/1.0",
        }
        backoff = 1.0
        while True:
            try:
                request = urllib.request.Request(url, headers=headers)
                # The server sends a heartbeat every 15 s; 45 s of silence means the connection is dead.
                with urllib.request.urlopen(request, timeout=45) as response:
                    log.info("Connected to %s", self.config["server"])
                    backoff = 1.0
                    event, data = "message", []
                    for raw in response:
                        line = raw.decode("utf-8").rstrip("\r\n")
                        if line == "":
                            if event == "state" and data:
                                self.apply(json.loads("\n".join(data)))
                                self.connected.set()
                            event, data = "message", []
                        elif line.startswith("event:"):
                            event = line[6:].strip()
                        elif line.startswith("data:"):
                            data.append(line[5:].lstrip())
            except urllib.error.HTTPError as error:
                if error.code == 401:
                    log.error("The server doesn't know this token. Check config.json.")
                    time.sleep(60)
                    continue
                log.warning("HTTP %s, retrying in %.0f s", error.code, backoff)
            except (OSError, ValueError) as error:
                log.warning("Connection lost (%s), retrying in %.0f s", type(error).__name__, backoff)
            # Without a server, nothing new is switched off; switching back on in the morning keeps working.
            self.connected.clear()
            time.sleep(backoff)
            backoff = min(backoff * 2, 30)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", stream=sys.stdout)
    config = load_config()
    if len(sys.argv) > 1 and sys.argv[1] == "test":
        # python3 lockdown_home.py test → each lamp blinks dim/bright once and every device reports its state.
        for ip in config["lamps"] + config["plugs"]:
            print(ip, lamp_state(ip))
        for ip in config["lamps"]:
            before = lamp_state(ip) or {}
            set_dim(ip, 10)
            time.sleep(1.5)
            if before.get("state"):
                wiz(ip, "setPilot", {k: v for k, v in before.items() if k in ("state", "dimming", "temp", "r", "g", "b", "sceneId")})
            else:
                set_power(ip, False)
        return
    # At every start: can the lamps and sockets be reached? (Only reads their state, changes nothing.)
    for ip in config["lamps"] + config["plugs"]:
        state = lamp_state(ip)
        log.info("WiZ %s %s", ip, f"answers: {state}" if state else "does NOT answer (offline, or not reachable from here)")
    home = Home(config)
    threading.Thread(target=home.stream_loop, daemon=True).start()
    home.tick_loop()


if __name__ == "__main__":
    main()
