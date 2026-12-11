import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const extensionPath = process.env.MODEL_DEFAULT_EXTENSION;
assert.ok(extensionPath, "MODEL_DEFAULT_EXTENSION must point to the extension");

const agentDir = mkdtempSync(join(tmpdir(), "pinata-model-default-"));
const extensionsDir = join(agentDir, "extensions");
mkdirSync(extensionsDir, { recursive: true });
// getAgentDir() reads this at call time, so it must be set before the extension runs.
// The packaged Pi carries piConfig.name=pinata, so its agent-dir env var is
// PINATA_CODING_AGENT_DIR; set both spellings so the test tracks either identity.
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PINATA_CODING_AGENT_DIR = agentDir;
const configFile = join(extensionsDir, "model-default.json");

type Model = { provider: string; id: string };
type Handler = (event: any, ctx: any) => unknown;

const sessionStartHandlers: Handler[] = [];
const modelSelectHandlers: Handler[] = [];
const commands = new Map<string, { handler: (args: string, ctx: any) => Promise<void> }>();
const available = new Map<string, Model>();
const setModelCalls: Model[] = [];
let setModelResult = true;

/** Mimic Pi: a successful setModel emits model_select with source "set". */
const fakePi = {
	on(event: string, handler: Handler) {
		if (event === "session_start") sessionStartHandlers.push(handler);
		if (event === "model_select") modelSelectHandlers.push(handler);
	},
	registerCommand(name: string, command: { handler: (args: string, ctx: any) => Promise<void> }) {
		commands.set(name, command);
	},
	async setModel(model: Model) {
		setModelCalls.push(model);
		if (!setModelResult) return false;
		for (const handler of modelSelectHandlers) {
			handler({ type: "model_select", model, previousModel: undefined, source: "set" }, contexts.at(-1));
		}
		return true;
	},
};

const { default: persistModelDefault } = await import(pathToFileURL(extensionPath).href);
persistModelDefault(fakePi as never);
assert.equal(sessionStartHandlers.length, 1);
assert.equal(modelSelectHandlers.length, 1);
assert.ok(commands.has("persist-model"));

const contexts: any[] = [];

function context(model: Model) {
	const notifications: Array<{ message: string; type?: string }> = [];
	const ctx = {
		hasUI: true,
		model,
		modelRegistry: {
			find(provider: string, id: string) {
				return available.get(`${provider}/${id}`);
			},
		},
		ui: {
			notify(message: string, type?: string) {
				notifications.push({ message, type });
			},
		},
	};
	contexts.push(ctx);
	return { ctx, notifications };
}

function writeConfig(config: Record<string, unknown> | string): void {
	writeFileSync(configFile, typeof config === "string" ? config : `${JSON.stringify(config, null, 2)}\n`);
}

function readConfig(): Record<string, unknown> {
	return JSON.parse(readFileSync(configFile, "utf8"));
}

function select(source: string, model: Model, ctx: unknown): void {
	for (const handler of modelSelectHandlers) {
		handler({ type: "model_select", model, previousModel: undefined, source }, ctx);
	}
}

async function start(reason: string, ctx: unknown): Promise<void> {
	for (const handler of sessionStartHandlers) {
		await handler({ type: "session_start", reason }, ctx);
	}
}

/** Run `body` with extra CLI args, so `--model` detection sees them. */
async function withArgv(args: string[], body: () => Promise<void>): Promise<void> {
	const original = process.argv;
	process.argv = [...original, ...args];
	try {
		await body();
	} finally {
		process.argv = original;
	}
}

test("a picked model is recorded", () => {
	writeConfig({ enabled: true, provider: null, model: null });
	const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });

	select("set", { provider: "anthropic", id: "claude-sonnet-4-5" }, ctx);

	assert.deepEqual(readConfig(), { enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	assert.match(notifications.at(-1)?.message ?? "", /Default model set to anthropic\/claude-sonnet-4-5/);
});

test("cycling with Ctrl+P is recorded too", () => {
	writeConfig({ enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	const { ctx } = context({ provider: "anthropic", id: "claude-sonnet-4-5" });

	select("cycle", { provider: "opencode-go", id: "deepseek-v4.1-flash" }, ctx);

	assert.equal(readConfig().model, "deepseek-v4.1-flash");
	assert.equal(readConfig().provider, "opencode-go");
});

test("session replay does not rewrite the saved pick", () => {
	writeConfig({ enabled: true, provider: "opencode-go", model: "deepseek-v4.1-flash" });
	const { ctx, notifications } = context({ provider: "opencode-go", id: "deepseek-v4.1-flash" });

	select("restore", { provider: "anthropic", id: "claude-sonnet-4-5" }, ctx);

	assert.equal(readConfig().model, "deepseek-v4.1-flash");
	assert.equal(notifications.length, 0);
});

test("re-selecting the saved model stays quiet", () => {
	writeConfig({ enabled: true, provider: "opencode-go", model: "hungerg-free" });
	const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });

	select("set", { provider: "opencode-go", id: "hungerg-free" }, ctx);

	assert.equal(notifications.length, 0);
});

test("startup adopts the saved model", async () => {
	writeConfig({ enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	available.set("anthropic/claude-sonnet-4-5", { provider: "anthropic", id: "claude-sonnet-4-5" });
	const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });
	setModelCalls.length = 0;

	await start("startup", ctx);

	assert.deepEqual(setModelCalls, [{ provider: "anthropic", id: "claude-sonnet-4-5" }]);
	// The resulting model_select is our own restore, so it must not rewrite or notify.
	assert.deepEqual(readConfig(), { enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	assert.equal(notifications.length, 0);
});

test("startup leaves resumed and forked sessions alone", async () => {
	writeConfig({ enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	available.set("anthropic/claude-sonnet-4-5", { provider: "anthropic", id: "claude-sonnet-4-5" });
	const { ctx } = context({ provider: "opencode-go", id: "hungerg-free" });
	setModelCalls.length = 0;

	for (const reason of ["resume", "fork", "reload", "new"]) {
		await start(reason, ctx);
	}

	assert.equal(setModelCalls.length, 0);
});

test("an explicit --model wins over the saved default", async () => {
	writeConfig({ enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	available.set("anthropic/claude-sonnet-4-5", { provider: "anthropic", id: "claude-sonnet-4-5" });
	const { ctx } = context({ provider: "opencode-go", id: "hungerg-free" });
	setModelCalls.length = 0;

	await withArgv(["--model", "opencode-go/hungerg-free"], () => start("startup", ctx));

	assert.equal(setModelCalls.length, 0);
});

test("startup does nothing when already on the saved model", async () => {
	writeConfig({ enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	available.set("anthropic/claude-sonnet-4-5", { provider: "anthropic", id: "claude-sonnet-4-5" });
	const { ctx } = context({ provider: "anthropic", id: "claude-sonnet-4-5" });
	setModelCalls.length = 0;

	await start("startup", ctx);

	assert.equal(setModelCalls.length, 0);
});

test("startup warns instead of applying an unavailable model", async () => {
	writeConfig({ enabled: true, provider: "gone", model: "missing" });
	const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });
	setModelCalls.length = 0;

	await start("startup", ctx);

	assert.equal(setModelCalls.length, 0);
	assert.equal(notifications.at(-1)?.type, "warning");
	assert.match(notifications.at(-1)?.message ?? "", /Saved default model gone\/missing is not available/);
	assert.deepEqual(readConfig(), { enabled: true, provider: "gone", model: "missing" });
});

test("startup warns when the saved provider has no credentials", async () => {
	writeConfig({ enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
	available.set("anthropic/claude-sonnet-4-5", { provider: "anthropic", id: "claude-sonnet-4-5" });
	const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });
	setModelCalls.length = 0;
	setModelResult = false;

	await start("startup", ctx);

	setModelResult = true;
	assert.match(notifications.at(-1)?.message ?? "", /No credentials for saved default model/);
});

test("a disabled config stops recording and re-applying", async () => {
	writeConfig({ enabled: false, provider: "opencode-go", model: "hungerg-free" });
	available.set("opencode-go/hungerg-free", { provider: "opencode-go", id: "hungerg-free" });
	const { ctx } = context({ provider: "anthropic", id: "claude-sonnet-4-5" });
	setModelCalls.length = 0;

	select("set", { provider: "google", id: "gemini-3-pro" }, ctx);
	await start("startup", ctx);

	assert.deepEqual(readConfig(), { enabled: false, provider: "opencode-go", model: "hungerg-free" });
	assert.equal(setModelCalls.length, 0);
});

test("an unreadable config falls back to defaults and is rewritten", () => {
	writeConfig("{ not json");
	const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });

	select("set", { provider: "anthropic", id: "claude-sonnet-4-5" }, ctx);

	assert.equal(notifications[0]?.type, "warning");
	assert.match(notifications[0]?.message ?? "", /Ignoring unreadable/);
	assert.deepEqual(readConfig(), { enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });
});

test("`enabled` accepts hand-edited false-ish strings", () => {
	for (const value of ["off", "false", "NO", "0"]) {
		writeConfig({ enabled: value, provider: "opencode-go", model: "hungerg-free" });
		const { ctx } = context({ provider: "opencode-go", id: "hungerg-free" });

		select("set", { provider: "google", id: "gemini-3-pro" }, ctx);

		assert.equal(readConfig().provider, "opencode-go", `enabled: ${value} must not record`);
	}

	for (const value of [true, "on", "yes"]) {
		writeConfig({ enabled: value, provider: "opencode-go", model: "hungerg-free" });
		const { ctx } = context({ provider: "opencode-go", id: "hungerg-free" });

		select("set", { provider: "google", id: "gemini-3-pro" }, ctx);

		assert.equal(readConfig().provider, "google", `enabled: ${value} must record`);
	}
});

test("a failed write is reported instead of throwing", async () => {
	// Point the state dir at a file, so the extension's own path cannot be created.
	const blocked = join(agentDir, "blocked");
	writeFileSync(blocked, "not a directory");
	const previous = process.env.PI_CODING_AGENT_DIR;
	const previousPinata = process.env.PINATA_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = blocked;
	process.env.PINATA_CODING_AGENT_DIR = blocked;
	try {
		const { ctx, notifications } = context({ provider: "opencode-go", id: "hungerg-free" });

		assert.doesNotThrow(() => select("set", { provider: "google", id: "gemini-3-pro" }, ctx));
		assert.equal(notifications.at(-1)?.type, "error");
		assert.match(notifications.at(-1)?.message ?? "", /Could not save default model/);

		await commands.get("persist-model")?.handler("off", ctx);
		assert.match(notifications.at(-1)?.message ?? "", /Write failed/);
	} finally {
		process.env.PI_CODING_AGENT_DIR = previous;
		if (previousPinata === undefined) delete process.env.PINATA_CODING_AGENT_DIR;
		else process.env.PINATA_CODING_AGENT_DIR = previousPinata;
	}
});

test("/persist-model reports and edits the saved default", async () => {
	writeConfig({ enabled: true, provider: "opencode-go", model: "hungerg-free" });
	const { ctx, notifications } = context({ provider: "anthropic", id: "claude-sonnet-4-5" });
	const command = commands.get("persist-model");
	assert.ok(command);

	await command.handler("status", ctx);
	assert.match(notifications.at(-1)?.message ?? "", /Model persistence: on/);
	assert.match(notifications.at(-1)?.message ?? "", /Saved default: opencode-go\/hungerg-free/);

	await command.handler("off", ctx);
	assert.equal(readConfig().enabled, false);

	await command.handler("on", ctx);
	assert.deepEqual(readConfig(), { enabled: true, provider: "anthropic", model: "claude-sonnet-4-5" });

	await command.handler("reset", ctx);
	assert.deepEqual(readConfig(), { enabled: true, provider: null, model: null });

	await command.handler("nonsense", ctx);
	assert.equal(notifications.at(-1)?.type, "warning");
	assert.match(notifications.at(-1)?.message ?? "", /Usage: \/persist-model/);
});
