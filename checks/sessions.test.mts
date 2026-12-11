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
const switches: string[] = [];
let cancelNextSwitch = false;
const notify = (message: string, type?: string) => {
	notices.push({ message, type });
};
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
		notify,
	},
	async switchSession(path: string, options?: { withSession?: (ctx: any) => Promise<void> }) {
		switches.push(path);
		if (cancelNextSwitch) return { cancelled: true };
		await options?.withSession?.({ ui: { notify } });
		return { cancelled: false };
	},
};

test("registers only the /sessions command", () => {
	assert.deepEqual([...commands.keys()], ["sessions"]);
});

test("/sessions last switches to the newest completed session in place", async () => {
	notices.length = 0;
	switches.length = 0;
	cancelNextSwitch = false;
	await commands.get("sessions").handler("last", ctx);
	assert.equal(switches.length, 1);
	assert.match(switches[0], /done1\.jsonl/);
	assert.doesNotMatch(switches[0], /cur1/);
	assert.ok(notices.some((n) => n.type === "info" && /Switched to:/.test(n.message)), JSON.stringify(notices));
});

test("/sessions last warns when another extension cancels the switch", async () => {
	notices.length = 0;
	switches.length = 0;
	cancelNextSwitch = true;
	await commands.get("sessions").handler("last", ctx);
	cancelNextSwitch = false;
	assert.equal(switches.length, 1);
	assert.deepEqual(notices.map((n) => n.message), ["Switch cancelled."]);
});

test("/sessions project lists the current session and switches on pick", async () => {
	notices.length = 0;
	switches.length = 0;
	selection = "Completed work";
	await commands.get("sessions").handler("project", ctx);
	assert.equal(switches.length, 1);
	assert.match(switches[0], /done1\.jsonl/);
});

test("/sessions <query> with no match warns instead of selecting", async () => {
	notices.length = 0;
	selection = "Completed work";
	await commands.get("sessions").handler("no-such-text-anywhere", ctx);
	assert.deepEqual(notices.map((n) => n.message), ["No sessions found."]);
});
