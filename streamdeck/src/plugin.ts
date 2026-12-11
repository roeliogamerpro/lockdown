import streamDeck from "@elgato/streamdeck";
import { LockdownTimer } from "./actions/timer";
import { lockdown, type GlobalSettings } from "./lockdown";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new LockdownTimer());

// Server address and device token are plugin-wide (global settings), set in the key's property inspector.
streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((ev) => lockdown.configure(ev.settings));

await streamDeck.connect();
lockdown.configure(await streamDeck.settings.getGlobalSettings<GlobalSettings>());
