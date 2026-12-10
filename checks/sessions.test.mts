import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const extensionPath = process.env.SESSIONS_EXTENSION;
assert.ok(extensionPath, "SESSIONS_EXTENSION must point to the extension");

// --- fixture session store: <sessions>/--work--/*.jsonl -------------------
const sessionsDir = mkdtempSync(join(tmpdir(), "pinata-sessions-ext-"));
const projectDir = join(sessionsDir, "--work--");
mkdirSync(projectDir);

function writeSession(name: string, id: string, options: { title?: string; first?: string; at: string }) {
	const lines = [
		JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-01-01T00:00:00.000Z", cwd: "/work" }),
		JSON.stringify({
			type: "message",
			id: "m1",
			parentId: null,
			timestamp: "2026-01-01T00:01:00.000Z",
			message: { role: "user", content: options.first ?? "hello" },
		}),
	];
	if (options.title) {
		lines.push(
			JSON.stringify({ type: "session_info", id: "n1", parentId: "m1", timestamp: options.at, name: options.title }),
		);
	}
	writeFileSync(join(projectDir, name), `${lines.join("\n")}\n`);
	// mtime drives the modified ordering SessionManager reports.
	const when = new Date(options.at);
	utimesSync(join(projectDir, name), when, when);
}

writeSession("2026-01-01T00-00-00-000Z_done1.jsonl", "done1", { title: "Completed work", at: "2026-01-02T00:00:00Z" });
writeSession("2026-01-01T00-00-00-000Z_cur1.jsonl", "cur1", { title: "Current work", first: "current", at: "2026-01-03T00:00:00Z" });

// --- fake Pi host ------------------------------------------------------------
const commands = new Map<string, any>();
const fakePi = {
	registerCommand(name: string, command: any) {
		commands.set(name, command);
	},
	on() {},
};
(await import(extensionPath)).default(fakePi as any);

const notices: Array<{ message: string; type?: string }> = [];
let selection: string | undefined;
const ctx: any = {
	hasUI: true,
	cwd: "/work",
	sessionManager: {
		getSessionDir: () => projectDir,
		getSessionId: () => "cur1",
	},
	ui: {
		async select(_title: string, choices: string[]) {
			return selection ? choices.find((choice) => choice.includes(selection!)) : undefined;
		},
		notify(message: string, type?: string) {
			notices.push({ message, type });
		},
	},
};

test("registers only the /sessions command", () => {
	assert.deepEqual([...commands.keys()], ["sessions"]);
});

test("/sessions last reports the newest completed session's resume command", async () => {
	notices.length = 0;
	await commands.get("sessions").handler("last", ctx);
	assert.equal(notices.length, 1);
	assert.match(notices[0].message, /pinata --session /);
	assert.match(notices[0].message, /done1\.jsonl/);
	assert.doesNotMatch(notices[0].message, /cur1/);
});

test("/sessions project lists the current session and returns a resume command on pick", async () => {
	notices.length = 0;
	selection = "Completed work";
	await commands.get("sessions").handler("project", ctx);
	const info = notices.find((n) => n.type === "info");
	assert.ok(info, JSON.stringify(notices));
	assert.match(info!.message, /pinata --session /);
	assert.match(info!.message, /done1\.jsonl/);
});

test("/sessions <query> with no match warns instead of selecting", async () => {
	notices.length = 0;
	selection = "Completed work";
	await commands.get("sessions").handler("no-such-text-anywhere", ctx);
	assert.deepEqual(notices.map((n) => n.message), ["No sessions found."]);
});
