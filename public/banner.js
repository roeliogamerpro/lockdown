/*
 * Lockdown on another screen (the iPad): notifications plus the timer, on top of any page.
 *
 * In your own page (for example the iPad control deck), one line:
 *   <script src="https://lockdown.eeuwen.com/banner.js" data-token="DEVICE TOKEN"></script>
 *
 * Or open https://lockdown.eeuwen.com/display.html?token=DEVICE TOKEN for a full-screen board.
 *
 * Attributes: data-token (required), data-mode="overlay" (default) or "full", data-dim="30" (minutes the lights dim
 * before bedtime, as in the home service), data-sound="on" to chime (needs one tap on iOS before it may play sound).
 */
(function () {
  "use strict";
  var script = document.currentScript;
  var params = new URLSearchParams(location.search);
  var token = (script && script.dataset.token) || params.get("token");
  var mode = (script && script.dataset.mode) || params.get("mode") || "overlay";
  var dimMinutes = Number((script && script.dataset.dim) || params.get("dim") || 30);
  var soundOn = ((script && script.dataset.sound) || params.get("sound") || "on") === "on";
  var server = script && script.src ? new URL(script.src).origin : location.origin;
  if (!token) {
    console.warn("[lockdown] data-token is missing");
    return;
  }

  // ─── Styles, in a shadow root so the host page's CSS can't touch them ─────────────────────────────────────────
  var host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    "<style>" +
    ":host{all:initial}*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}" +
    ".toasts{position:absolute;z-index:2;top:24px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:12px;width:min(640px,92vw)}" +
    ".toast{pointer-events:auto;background:#18181b;color:#fafafa;border:2px solid #f43f5e;border-radius:20px;padding:18px 24px;font-size:24px;font-weight:600;box-shadow:0 12px 40px rgba(0,0,0,.5);animation:in .3s ease-out}" +
    ".toast small{display:block;font-size:17px;font-weight:400;color:#a1a1aa;margin-top:4px}" +
    ".toast.amber{border-color:#fbbf24}.toast.green{border-color:#34d399}" +
    "@keyframes in{from{opacity:0;transform:translateY(-16px)}}" +
    ".pill{position:absolute;right:20px;bottom:20px;background:#18181b;color:#fafafa;border:2px solid #f43f5e;border-radius:999px;padding:10px 20px;font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;display:none;pointer-events:auto}" +
    ".pill.amber{border-color:#fbbf24}" +
    ".full{position:absolute;inset:0;background:#09090b;color:#fafafa;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;pointer-events:auto}" +
    ".full .big{font-size:22vw;font-weight:600;font-variant-numeric:tabular-nums;line-height:1}" +
    ".full .label{font-size:4vw;letter-spacing:.3em;text-transform:uppercase;color:#a1a1aa}.full .label.amber{color:#fbbf24}.full .label.red{color:#f43f5e}" +
    ".full .sub{font-size:3vw;color:#71717a}" +
    ".offline{position:absolute;left:20px;bottom:20px;color:#71717a;font-size:14px}" +
    "</style>" +
    '<div class="toasts"></div><div class="pill"></div><div class="offline"></div>';
  var toasts = root.querySelector(".toasts");
  var pill = root.querySelector(".pill");
  var offlineNote = root.querySelector(".offline");
  var full = null;
  if (mode === "full") {
    full = document.createElement("div");
    full.className = "full";
    full.innerHTML = '<div class="label"></div><div class="big"></div><div class="sub"></div>';
    root.appendChild(full);
    document.body.style.background = "#09090b";
  }

  // ─── Sound: a short chime; iOS only allows it after the first tap ────────────────────────────────────────────
  var audio = null;
  function unlockAudio() {
    if (audio || !soundOn) return;
    try {
      audio = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {}
  }
  document.addEventListener("pointerdown", unlockAudio, { once: true, capture: true });
  function chime(high) {
    if (!audio) return;
    var now = audio.currentTime;
    [0, 0.18].forEach(function (delay, i) {
      var osc = audio.createOscillator();
      var gain = audio.createGain();
      osc.frequency.value = (high ? 880 : 660) * (i ? 1.5 : 1);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.25, now + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.6);
      osc.connect(gain).connect(audio.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 0.7);
    });
  }

  function toast(title, sub, color, seconds) {
    var el = document.createElement("div");
    el.className = "toast " + (color || "");
    el.textContent = title;
    if (sub) {
      var small = document.createElement("small");
      small.textContent = sub;
      el.appendChild(small);
    }
    el.addEventListener("click", function () {
      el.remove();
    });
    toasts.appendChild(el);
    chime(color === "amber");
    setTimeout(function () {
      el.remove();
    }, (seconds || 12) * 1000);
  }

  // ─── Time helpers (same rules as the server) ──────────────────────────────────────────────────────────────────
  function clock(ms) {
    var total = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
  }
  function hhmm(iso) {
    return new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  }
  function phaseAt(session, now) {
    var start = Date.parse(session.startedAt);
    var end = Date.parse(session.endsAt);
    var plan = session.pomodoro;
    // Breaks bought with gems: a pause, after which the plan carries on (same rules as src/lib/pomodoro.ts).
    // Paused: time stands still (the lock stays on). A past hold only moves the plan on.
    if (session.pausedAt) now = Math.min(now, Date.parse(session.pausedAt));
    var pauses = (session.pauses || []).map(function (p) { return [Date.parse(p.at), p.minutes * 60000, !!p.hold]; }).sort(function (a, b) { return a[0] - b[0]; });
    var shift = 0;
    for (var i = 0; i < pauses.length; i++) {
      if (now < pauses[i][0]) break;
      if (now < pauses[i][0] + pauses[i][1]) {
        if (pauses[i][2]) { now = pauses[i][0]; break; }
        return { kind: "break", round: 1, rounds: plan ? plan.rounds : 1, endsAt: pauses[i][0] + pauses[i][1], bought: true };
      }
      shift += pauses[i][1];
    }
    now -= shift;
    end -= shift;
    if (!plan || plan.rounds <= 1 || plan.breakMinutes <= 0) return { kind: "work", round: 1, rounds: 1, endsAt: end + shift };
    var work = plan.workMinutes * 60000;
    var cycle = work + plan.breakMinutes * 60000;
    var index = Math.min(plan.rounds - 1, Math.floor(Math.max(0, now - start) / cycle));
    var cycleStart = start + index * cycle;
    var inBreak = index < plan.rounds - 1 && now >= cycleStart + work;
    return inBreak
      ? { kind: "break", round: index + 1, rounds: plan.rounds, endsAt: cycleStart + cycle + shift }
      : { kind: "work", round: index + 1, rounds: plan.rounds, endsAt: Math.min(end, cycleStart + work) + shift };
  }

  // ─── What is going on right now, as one comparable snapshot ──────────────────────────────────────────────────
  var state = null;
  var offset = 0;
  var last = null;

  function snapshot(now) {
    var s = state.session;
    var b = state.bedtime;
    var target = b.targetAt && b.status === "scheduled" ? Date.parse(b.targetAt) : null;
    var phase = s ? phaseAt(s, now) : null;
    return {
      sessionId: s ? s.id : null,
      session: s,
      phase: phase,
      phaseKey: phase ? phase.kind + phase.round : null,
      bed: b.phase === "locked" ? "locked" : b.phase === "warning" ? "warning" : "off",
      target: target,
      unlockAt: b.unlockAt,
    };
  }

  function announce(prev, cur, now) {
    if (cur.sessionId && cur.sessionId !== prev.sessionId) {
      var p = cur.phase;
      toast("Lockdown started", (cur.session.mode === "pc" ? "PC mode" : "Desk mode") + (cur.session.pomodoro ? " · round 1/" + p.rounds : "") + " · " + clock(p.endsAt - now) + " focus");
    } else if (cur.sessionId && cur.phaseKey !== prev.phaseKey) {
      if (cur.phase.kind === "break") toast("Message break", clock(cur.phase.endsAt - now) + ". Messages are allowed now.", "amber");
      else toast("Back to focus", "Round " + cur.phase.round + "/" + cur.phase.rounds + " · " + clock(cur.phase.endsAt - now), "");
    } else if (!cur.sessionId && prev.sessionId) {
      var ended = prev.session && Date.parse(prev.session.endsAt) <= now + 5000;
      toast(ended ? "Session done" : "Session given up", ended ? "Nice work." : "", ended ? "green" : "");
    }
    if (cur.bed !== prev.bed) {
      if (cur.bed === "warning") toast("Sleep mode in " + clock(cur.target - 15 * 60000 - now), "Save your work and wrap it up.", "amber", 20);
      if (cur.bed === "locked" && cur.target && now < cur.target) toast("Sleep mode", "Lights out at " + hhmm(new Date(cur.target).toISOString()) + ". Good night.", "amber", 20);
      if (cur.bed === "locked") toast("Bedtime", "Your PC shuts down. Good night.", "amber", 60);
    }
  }

  function render() {
    if (!state) return;
    var now = Date.now() + offset;
    var cur = snapshot(now);
    if (last) announce(last, cur, now);
    last = cur;

    var label = "";
    var big = "";
    var sub = "";
    var color = "";
    if (cur.bed === "locked" && cur.target && now < cur.target) {
      // The sleep sequence: lamp dimming, PC shutting down, lights out at the bedtime.
      label = "Sleep mode";
      big = clock(cur.target - now);
      sub = "lights out " + hhmm(new Date(cur.target).toISOString());
      color = "amber";
    } else if (cur.bed === "locked") {
      label = "Bedtime";
      big = "Zzz";
      sub = cur.unlockAt ? "until " + hhmm(cur.unlockAt) : "";
      color = "amber";
    } else if (cur.session) {
      var p = cur.phase;
      var held = cur.session.pausedAt ? Math.min(now, Date.parse(cur.session.pausedAt)) : now;
      label = cur.session.pausedAt ? "Paused" : p.kind === "break" ? "Message break" : cur.session.pomodoro ? "Focus " + p.round + "/" + p.rounds : "Focus";
      big = clock(p.endsAt - held);
      color = p.kind === "break" ? "amber" : "red";
      if (cur.bed === "warning" || cur.bed === "dimming") sub = "bedtime in " + clock(cur.target - now);
    } else if (cur.bed === "warning" || cur.bed === "dimming") {
      label = "Bedtime in";
      big = clock(cur.target - now);
      color = "amber";
    } else {
      label = "Lockdown";
      big = new Date(now).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
      sub = cur.target ? "bedtime " + hhmm(new Date(cur.target).toISOString()) : "";
    }

    if (full) {
      full.querySelector(".label").textContent = label;
      full.querySelector(".label").className = "label " + color;
      full.querySelector(".big").textContent = big;
      full.querySelector(".sub").textContent = sub;
    } else {
      var show = cur.session || cur.bed === "warning" || cur.bed === "locked";
      pill.style.display = show ? "block" : "none";
      pill.className = "pill " + (color === "amber" ? "amber" : "");
      pill.textContent = label + " · " + big;
    }
  }

  // ─── Live connection ──────────────────────────────────────────────────────────────────────────────────────────
  var source = new EventSource(server + "/api/stream?token=" + encodeURIComponent(token));
  source.addEventListener("state", function (e) {
    state = JSON.parse(e.data);
    offset = Date.parse(state.serverTime) - Date.now();
    offlineNote.textContent = "";
    render();
  });
  source.onerror = function () {
    offlineNote.textContent = "Lockdown: reconnecting…";
  };
  setInterval(render, 1000);
})();
