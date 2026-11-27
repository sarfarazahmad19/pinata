import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const extensionPath = process.env.STARTUP_MESSAGE_EXTENSION;
assert.ok(extensionPath, "STARTUP_MESSAGE_EXTENSION must point to the extension");
const { default: startupMessage } = await import(pathToFileURL(extensionPath).href);

type SessionHandler = (event: { reason: string }, ctx: Record<string, unknown>) => void;

function loadExtension() {
	let sessionStart: SessionHandler | undefined;
	const pi = {
		on(event: string, handler: SessionHandler) {
			if (event === "session_start") sessionStart = handler;
		},
	};

	startupMessage(pi);
	assert.ok(sessionStart);
	return { sessionStart };
}

function context(mode = "tui", hasUI = true) {
	const notifications: Array<[string, string]> = [];
	return {
		notifications,
		ctx: {
			mode,
			hasUI,
			model: { provider: "test", id: "model" },
			cwd: "/work/project",
			ui: {
				notify(message: string, kind: string) {
					notifications.push([message, kind]);
				},
			},
		},
	};
}

test("shows the welcome message on interactive startup", () => {
	const { sessionStart } = loadExtension();
	const { ctx, notifications } = context();
	sessionStart({ reason: "startup" }, ctx);
	assert.equal(notifications.length, 1);
	assert.match(notifications[0][0], /Piñata/);
	assert.match(notifications[0][0], /test\/model/);
	assert.match(notifications[0][0], /\/work\/project/);
	assert.equal(notifications[0][1], "info");
});

test("does not repeat the message on reload or session switches", () => {
	const { sessionStart } = loadExtension();
	const { ctx, notifications } = context();
	for (const reason of ["reload", "new", "resume", "fork"]) {
		sessionStart({ reason }, ctx);
	}
	assert.equal(notifications.length, 0);
});

test("does not notify in print or JSON modes", () => {
	const { sessionStart } = loadExtension();
	for (const mode of ["print", "json"]) {
		const { ctx, notifications } = context(mode, false);
		sessionStart({ reason: "startup" }, ctx);
		assert.equal(notifications.length, 0);
	}
});
