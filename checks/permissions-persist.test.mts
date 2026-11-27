import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

const extensionPath = process.env.PERMISSIONS_EXTENSION;
assert.ok(extensionPath, "PERMISSIONS_EXTENSION must point to the patched extension");

const root = mkdtempSync(join(tmpdir(), "pinata-permissions-persist-"));
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousCwd = process.cwd();

type Harness = {
	/** Global config: `<agent-dir>/extensions/permissions.json`. */
	configPath: string;
	/** Project-local override: `<cwd>/.pi/extensions/permissions.json`. */
	localPath: string;
	start(): Promise<void>;
	runCommand(name: string, args?: string): Promise<void>;
	runShortcut(name: string): Promise<void>;
	readConfig(): Record<string, unknown>;
};

type HarnessOptions = {
	global?: Record<string, unknown>;
	local?: Record<string, unknown>;
	flags?: Record<string, unknown>;
	/** Label fragment the interactive picker "selects"; undefined cancels it. */
	pick?: string;
};

let cases = 0;

/**
 * Each case gets its own copy of the extension so `loadConfig()` runs against a
 * fresh agent directory; the module caches the config it loaded at startup.
 */
async function harness(options: HarnessOptions = {}): Promise<Harness> {
	const dir = join(root, `case-${cases++}`);
	const agentDir = join(dir, "agent");
	const projectDir = join(dir, "project");
	mkdirSync(join(agentDir, "extensions"), { recursive: true });
	mkdirSync(join(projectDir, ".pi", "extensions"), { recursive: true });

	const configPath = join(agentDir, "extensions", "permissions.json");
	const localPath = join(projectDir, ".pi", "extensions", "permissions.json");
	if (options.global) writeFileSync(configPath, JSON.stringify(options.global, null, 2));
	if (options.local) writeFileSync(localPath, JSON.stringify(options.local, null, 2));

	const extensionCopy = join(dir, "permissions.ts");
	copyFileSync(extensionPath, extensionCopy);

	const commands = new Map<string, (args: string, ctx: unknown) => unknown>();
	const shortcuts = new Map<string, (ctx: unknown) => unknown>();
	const handlers = new Map<string, Array<(event: unknown, ctx: unknown) => unknown>>();
	const flags = new Map<string, unknown>(Object.entries(options.flags ?? {}));

	const fakePi = {
		registerFlag(name: string, definition: { default?: unknown }) {
			if (!flags.has(name)) flags.set(name, definition.default);
		},
		getFlag(name: string) {
			return flags.get(name);
		},
		on(event: string, handler: (event: unknown, ctx: unknown) => unknown) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		registerCommand(name: string, definition: { handler: (args: string, ctx: unknown) => unknown }) {
			commands.set(name, definition.handler);
		},
		registerShortcut(name: string, definition: { handler: (ctx: unknown) => unknown }) {
			shortcuts.set(name, definition.handler);
		},
	};

	const ctx = {
		hasUI: true,
		ui: {
			notify() {},
			setStatus() {},
			async select(_title: string, choices: string[]) {
				return options.pick === undefined ? undefined : choices.find((c) => c.includes(options.pick!));
			},
		},
	};

	process.env.PI_CODING_AGENT_DIR = agentDir;
	process.chdir(projectDir);
	const extension = (await import(pathToFileURL(extensionCopy).href)).default;
	await extension(fakePi);

	return {
		configPath,
		localPath,
		async start() {
			for (const handler of handlers.get("session_start") ?? []) {
				await handler({ reason: "startup" }, ctx);
			}
		},
		async runCommand(name, args = "") {
			const handler = commands.get(name);
			assert.ok(handler, `command /${name} is registered`);
			await handler(args, ctx);
		},
		async runShortcut(name) {
			const handler = shortcuts.get(name);
			assert.ok(handler, `shortcut ${name} is registered`);
			await handler(ctx);
		},
		readConfig() {
			return JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
		},
	};
}

test.after(() => {
	process.chdir(previousCwd);
	if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
	rmSync(root, { recursive: true, force: true });
});

test("/permissions <mode> saves the mode and preserves the rest of the file", async () => {
	const h = await harness({
		global: { mode: "fullAuto", protectedPaths: ["~/.ssh"], dangerousPatterns: [] },
	});
	await h.start();
	await h.runCommand("permissions", "acceptEdits");

	assert.deepEqual(h.readConfig(), {
		mode: "acceptEdits",
		protectedPaths: ["~/.ssh"],
		dangerousPatterns: [],
	});
});

test("Shift+Tab cycling saves the newly selected mode", async () => {
	const h = await harness({ global: { mode: "fullAuto" } });
	await h.start();
	await h.runShortcut("shift+tab");

	assert.equal(h.readConfig().mode, "bypassPermissions");
});

test("the interactive picker saves the chosen mode", async () => {
	const h = await harness({ global: { mode: "default" }, pick: "Accept Edits" });
	await h.start();
	await h.runCommand("permissions");

	assert.equal(h.readConfig().mode, "acceptEdits");
});

test("cancelling the picker changes nothing", async () => {
	const h = await harness({ global: { mode: "default" } });
	await h.start();
	await h.runCommand("permissions");

	assert.equal(h.readConfig().mode, "default");
});

test("a missing config file is created with the new mode", async () => {
	const h = await harness();
	await h.start();
	await h.runCommand("permissions", "fullAuto");

	assert.deepEqual(h.readConfig(), { mode: "fullAuto" });
});

test("--permission-mode keeps the configured default untouched", async () => {
	const h = await harness({
		global: { mode: "fullAuto" },
		flags: { "permission-mode": "bypassPermissions" },
	});
	await h.start();
	await h.runCommand("permissions", "default");

	assert.equal(h.readConfig().mode, "fullAuto");
});

test("--dangerously-skip-permissions keeps the configured default untouched", async () => {
	const h = await harness({
		global: { mode: "acceptEdits" },
		flags: { "dangerously-skip-permissions": true },
	});
	await h.start();
	await h.runShortcut("shift+tab");

	assert.equal(h.readConfig().mode, "acceptEdits");
});

test("\"persistMode\": false keeps every change session-only", async () => {
	const h = await harness({ global: { mode: "fullAuto", persistMode: false } });
	await h.start();
	await h.runCommand("permissions", "default");
	await h.runShortcut("shift+tab");

	assert.deepEqual(h.readConfig(), { mode: "fullAuto", persistMode: false });
});

test("a project-local mode owns the write", async () => {
	const h = await harness({
		global: { mode: "acceptEdits", protectedPaths: ["~/.aws"] },
		local: { mode: "default", protectedPaths: ["~/.ssh"] },
	});
	await h.start();
	await h.runCommand("permissions", "fullAuto");

	assert.deepEqual(JSON.parse(readFileSync(h.localPath, "utf8")), {
		mode: "fullAuto",
		protectedPaths: ["~/.ssh"],
	});
	assert.equal(h.readConfig().mode, "acceptEdits", "the global default is left alone");
});

test("an unknown mode is rejected without writing", async () => {
	const h = await harness({ global: { mode: "fullAuto" } });
	await h.start();
	await h.runCommand("permissions", "yolo");

	assert.equal(h.readConfig().mode, "fullAuto");
});

test("re-selecting the current mode leaves the file untouched", async () => {
	const h = await harness({ global: { mode: "fullAuto" } });
	await h.start();
	await h.runCommand("permissions", "fullAuto");

	assert.deepEqual(h.readConfig(), { mode: "fullAuto" });
});
