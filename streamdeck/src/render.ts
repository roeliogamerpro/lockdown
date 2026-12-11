import type { LiveState } from "./lockdown";

const SIZE = 144;
const RED = "#f43f5e";
const AMBER = "#fbbf24";
const GREY = "#3f3f46";

/** "4:59" or "1:04:59" for a number of ms left. */
export function clock(ms: number) {
	const total = Math.max(0, Math.ceil(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
}

function timeOfDay(iso: string) {
	return new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
}

/** Same rules as src/lib/pomodoro.ts on the server, so breaks switch on the second without waiting for it. */
export function phaseAt(session: NonNullable<LiveState["session"]>, now: number) {
	const start = new Date(session.startedAt).getTime();
	const end = new Date(session.endsAt).getTime();
	const plan = session.pomodoro;
	if (!plan || plan.rounds <= 1 || plan.breakMinutes <= 0) return { kind: "work" as const, round: 1, rounds: 1, startsAt: start, endsAt: end };
	const work = plan.workMinutes * 60_000;
	const cycle = work + plan.breakMinutes * 60_000;
	const index = Math.min(plan.rounds - 1, Math.floor(Math.max(0, now - start) / cycle));
	const cycleStart = start + index * cycle;
	const inBreak = index < plan.rounds - 1 && now >= cycleStart + work;
	return inBreak
		? { kind: "break" as const, round: index + 1, rounds: plan.rounds, startsAt: cycleStart + work, endsAt: cycleStart + cycle }
		: { kind: "work" as const, round: index + 1, rounds: plan.rounds, startsAt: cycleStart, endsAt: Math.min(end, cycleStart + work) };
}

function svg(body: string) {
	const content = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#09090b"/>${body}</svg>`;
	return `data:image/svg+xml,${encodeURIComponent(content)}`;
}

function text(x: number, y: number, value: string, size: number, color = "#fafafa", weight = 600) {
	return `<text x="${x}" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="middle">${value}</text>`;
}

/** Ring that empties as the time runs, like the dashboard. */
function ring(progress: number, color: string) {
	const r = 62;
	const c = 2 * Math.PI * r;
	return `<circle cx="72" cy="72" r="${r}" fill="none" stroke="${GREY}" stroke-width="8"/>
		<circle cx="72" cy="72" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"
			stroke-dasharray="${c}" stroke-dashoffset="${c * Math.min(1, Math.max(0, progress))}" transform="rotate(-90 72 72)"/>`;
}

function lockIcon(color: string) {
	return `<rect x="50" y="50" width="44" height="34" rx="6" fill="${color}"/>
		<path d="M59 50v-9a13 13 0 0 1 26 0v9" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/>`;
}

export type Status = "setup" | "connecting" | "online" | "offline" | "bad-token";

/** The key image for the current state. */
export function renderKey(state: LiveState | null, status: Status, now: number): string {
	if (status === "setup") return svg(lockIcon(GREY) + text(72, 116, "SET UP", 20, "#a1a1aa"));
	if (status === "bad-token") return svg(lockIcon(GREY) + text(72, 116, "TOKEN?", 20, RED));
	if (!state) return svg(lockIcon(GREY) + text(72, 116, status === "connecting" ? "…" : "OFFLINE", 20, "#a1a1aa"));

	const { session, bedtime } = state;

	if (bedtime.phase === "locked" && bedtime.unlockAt) {
		return svg(
			`<circle cx="72" cy="56" r="24" fill="${AMBER}"/><circle cx="84" cy="48" r="22" fill="#09090b"/>` +
				text(72, 106, "BEDTIME", 20) +
				text(72, 128, `until ${timeOfDay(bedtime.unlockAt)}`, 16, "#a1a1aa", 400),
		);
	}

	const warningLine =
		bedtime.phase === "warning" && bedtime.targetAt ? text(72, 132, `bed ${clock(new Date(bedtime.targetAt).getTime() - now)}`, 15, AMBER) : "";

	if (session) {
		const phase = phaseAt(session, now);
		const isBreak = phase.kind === "break";
		const progress = (now - phase.startsAt) / (phase.endsAt - phase.startsAt);
		const label = isBreak ? "BREAK" : session.pomodoro ? `${phase.round}/${phase.rounds}` : session.mode === "pc" ? "PC" : "DESK";
		return svg(
			ring(progress, isBreak ? AMBER : RED) +
				text(72, 80, clock(phase.endsAt - now), 32) +
				text(72, warningLine ? 104 : 108, label, 15, isBreak ? AMBER : "#a1a1aa") +
				warningLine,
		);
	}

	if (bedtime.phase === "warning" && bedtime.targetAt) {
		const target = new Date(bedtime.targetAt).getTime();
		return svg(ring(1 - (target - now) / (15 * 60_000), AMBER) + text(72, 80, clock(target - now), 32) + text(72, 106, "BEDTIME", 15, AMBER));
	}

	const nextBed = bedtime.status === "scheduled" && bedtime.targetAt ? text(72, 132, `bed ${timeOfDay(bedtime.targetAt)}`, 15, "#a1a1aa", 400) : "";
	return svg(lockIcon(RED) + text(72, nextBed ? 112 : 118, "START", 18) + nextBed);
}
