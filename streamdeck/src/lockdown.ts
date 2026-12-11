import streamDeck from "@elgato/streamdeck";

/** What the Lockdown server sends on /api/stream (only the parts the key needs). */
export type LiveState = {
	session: null | {
		id: string;
		mode: "pc" | "desk";
		startedAt: string;
		endsAt: string;
		pomodoro: { workMinutes: number; breakMinutes: number; rounds: number } | null;
		phase: { kind: "work" | "break"; round: number; rounds: number; endsAt: string };
	};
	bedtime: {
		phase: "off" | "warning" | "locked";
		targetAt: string | null;
		unlockAt: string | null;
		status: "scheduled" | "skipped" | "unlocked" | null;
	};
	serverTime: string;
};

export type GlobalSettings = { server?: string; token?: string };

type Listener = () => void;

/**
 * One connection to the Lockdown server for the whole plugin: Server-Sent Events from /api/stream,
 * reconnecting by itself. Keys read `state` and `offset`; they are told when something changes.
 */
class LockdownConnection {
	state: LiveState | null = null;
	/** Server clock minus this computer's clock, in ms. */
	offset = 0;
	status: "setup" | "connecting" | "online" | "offline" | "bad-token" = "setup";
	private settings: GlobalSettings = {};
	private abort: AbortController | null = null;
	private listeners = new Set<Listener>();

	onChange(listener: Listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit() {
		for (const listener of this.listeners) listener();
	}

	/** Empty means the usual address, so only the token has to be filled in. */
	get server() {
		return ((this.settings.server ?? "").trim() || "https://lockdown.eeuwen.com").replace(/\/+$/, "");
	}

	configure(settings: GlobalSettings) {
		const changed = settings.server !== this.settings.server || settings.token !== this.settings.token;
		this.settings = settings;
		if (changed) this.restart();
	}

	private restart() {
		this.abort?.abort();
		this.state = null;
		if (!this.server || !this.settings.token) {
			this.status = "setup";
			this.emit();
			return;
		}
		const abort = new AbortController();
		this.abort = abort;
		void this.loop(abort.signal);
	}

	private async loop(signal: AbortSignal) {
		let backoff = 1000;
		while (!signal.aborted) {
			this.status = "connecting";
			this.emit();
			try {
				await this.listen(signal);
				backoff = 1000;
			} catch (error) {
				if (signal.aborted) return;
				streamDeck.logger.warn(`Lockdown connection lost: ${error}`);
			}
			if (signal.aborted) return;
			// listen() may have set "bad-token"; read it through a method so TypeScript doesn't assume it can't change.
			const badToken = this.isBadToken();
			if (!badToken) this.status = "offline";
			this.emit();
			await sleep(badToken ? 60_000 : backoff, signal);
			backoff = Math.min(backoff * 2, 30_000);
		}
	}

	/** Reads the event stream until it ends. A read with nothing for 45 s means the connection is dead (heartbeat is 15 s). */
	private async listen(signal: AbortSignal) {
		const response = await fetch(`${this.server}/api/stream`, {
			headers: { Authorization: `Bearer ${this.settings.token}`, Accept: "text/event-stream" },
			signal,
		});
		if (response.status === 401) {
			this.status = "bad-token";
			return;
		}
		if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
		const reader = response.body.getReader();
		const decoder = new TextDecoder();
		let buffer = "";
		while (true) {
			const result = await withTimeout(reader.read(), 45_000);
			if (result.done) return;
			buffer += decoder.decode(result.value, { stream: true });
			let split: number;
			while ((split = buffer.indexOf("\n\n")) !== -1) {
				const block = buffer.slice(0, split);
				buffer = buffer.slice(split + 2);
				const lines = block.split("\n");
				const event = lines.find((l) => l.startsWith("event:"))?.slice(6).trim();
				const data = lines
					.filter((l) => l.startsWith("data:"))
					.map((l) => l.slice(5).trimStart())
					.join("\n");
				if (event === "state" && data) {
					this.state = JSON.parse(data) as LiveState;
					this.offset = new Date(this.state.serverTime).getTime() - Date.now();
					this.status = "online";
					this.emit();
				}
			}
		}
	}

	/** POST /api/session with the device token. */
	async startSession(body: object): Promise<string | null> {
		const response = await fetch(`${this.server}/api/session`, {
			method: "POST",
			headers: { Authorization: `Bearer ${this.settings.token}`, "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		if (response.ok) return null;
		const data = (await response.json().catch(() => null)) as { error?: string } | null;
		return data?.error ?? `HTTP ${response.status}`;
	}

	private isBadToken() {
		return this.status === "bad-token";
	}

	now() {
		return Date.now() + this.offset;
	}
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("no heartbeat")), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}

function sleep(ms: number, signal?: AbortSignal) {
	return new Promise<void>((resolve) => {
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener("abort", () => {
			clearTimeout(timer);
			resolve();
		});
	});
}

export const lockdown = new LockdownConnection();
