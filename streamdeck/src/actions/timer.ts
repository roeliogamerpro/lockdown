import streamDeck, { action, type KeyDownEvent, SingletonAction, type WillAppearEvent } from "@elgato/streamdeck";
import { lockdown } from "../lockdown";
import { renderKey } from "../render";

/** Settings of one key, set in its property inspector. What a press starts. */
export type TimerSettings = {
	mode?: "desk" | "pc";
	rounds?: number;
	workMinutes?: number;
	breakMinutes?: number;
	sites?: string;
};

/**
 * Shows the Lockdown timer, message breaks and the bedtime warning, and starts a session when pressed.
 * Giving up is deliberately not possible from here: that takes holding the button on the lock screen or website.
 */
@action({ UUID: "nl.roel.lockdown.timer" })
export class LockdownTimer extends SingletonAction<TimerSettings> {
	private lastImage = new Map<string, string>();

	constructor() {
		super();
		lockdown.onChange(() => this.renderAll());
		setInterval(() => this.renderAll(), 1000);
	}

	override async onWillAppear(ev: WillAppearEvent<TimerSettings>) {
		this.lastImage.delete(ev.action.id);
		this.renderAll();
	}

	private renderAll() {
		const image = renderKey(lockdown.state, lockdown.status, lockdown.now());
		this.actions.forEach((a) => {
			if (!a.isKey() || this.lastImage.get(a.id) === image) return;
			this.lastImage.set(a.id, image);
			void a.setImage(image);
		});
	}

	override async onKeyDown(ev: KeyDownEvent<TimerSettings>) {
		const state = lockdown.state;
		// Not set up, offline, or something already running: open the dashboard instead.
		if (lockdown.status !== "online" || !state || state.session || state.bedtime.phase === "locked") {
			if (lockdown.server) await streamDeck.system.openUrl(lockdown.server);
			return;
		}
		const s = ev.payload.settings;
		const rounds = Number(s.rounds) || 2;
		const error = await lockdown.startSession({
			mode: s.mode === "pc" ? "pc" : "desk",
			minutes: 30,
			allowedSites: s.mode === "pc" ? s.sites ?? "" : [],
			pomodoro: { workMinutes: Number(s.workMinutes) || 30, breakMinutes: Number(s.breakMinutes) || 5, rounds },
		});
		if (error) {
			streamDeck.logger.warn(`Could not start: ${error}`);
			await ev.action.showAlert();
		} else {
			await ev.action.showOk();
		}
	}
}
