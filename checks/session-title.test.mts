import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const nodeModules = process.env.PI_CORE_NODE_MODULES;
const packageDir = process.env.SESSION_TITLE_PACKAGE;
assert.ok(nodeModules, "PI_CORE_NODE_MODULES must point at Pi's node_modules");
assert.ok(packageDir, "SESSION_TITLE_PACKAGE must point at @oipsanthony/pi-session-title");

// pi-session-title resolves its model-roles dependency from the sibling
// package in the pinned node_modules tree.
const modelRolesEntry = process.env.PI_MODEL_ROLES
	?? join(dirname(packageDir), "pi-model-roles", "library", "index.ts");

const require = createRequire(join(nodeModules, "anchor.cjs"));
const { createJiti } = require("jiti");
const jiti = createJiti(import.meta.url, {
	interopDefault: true,
	moduleCache: false,
	alias: {
		"@earendil-works/pi-ai/compat": join(nodeModules, "@earendil-works/pi-ai/dist/compat.js"),
		"@earendil-works/pi-ai": join(nodeModules, "@earendil-works/pi-ai"),
		"@earendil-works/pi-coding-agent": join(nodeModules, "@earendil-works/pi-coding-agent"),
		"@oipsanthony/pi-model-roles": modelRolesEntry,
	},
});

const core = await jiti.import(join(packageDir, "extensions/core.ts"));

const model = {
	provider: "opencode-go",
	id: "test-model",
	api: "openai-completions",
	baseUrl: "https://example.invalid/v1",
};

const modelRegistry = {
	find: () => undefined,
	getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test-key" }),
};

const entries = [
	{
		type: "message",
		message: {
			role: "user",
			content: [{ type: "text", text: "Automatic session title generation failed" }],
		},
	},
	{
		type: "message",
		message: {
			role: "assistant",
			content: [{ type: "text", text: "The request is missing x-opencode-session." }],
		},
	},
];

const namingContext = core.buildNamingContext("initial", entries);
assert.ok(namingContext, "the fixture must produce a naming context");

function completion(text: string) {
	return {
		content: [{ type: "text", text }],
		stopReason: "stop",
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 },
	};
}

test("title requests forward the Pi session id to the completion call", async () => {
	let captured: any;
	const result = await core.requestTitle(
		namingContext,
		{ model, modelRegistry, sessionId: "01a21dce-test-session" },
		core.loadConfig("/nonexistent/pi-session-title.json"),
		undefined,
		{
			modelRoles: {},
			complete: async (...args: any[]) => {
				captured = args[2];
				return completion("OpenCode session header fix");
			},
		},
	);

	assert.equal(captured.sessionId, "01a21dce-test-session");
	assert.equal(result.kind, "title");
	assert.equal(result.title, "OpenCode session header fix");
});

test("title requests omit the session id when the caller has none", async () => {
	let captured: any;
	await core.requestTitle(
		namingContext,
		{ model, modelRegistry },
		core.loadConfig("/nonexistent/pi-session-title.json"),
		undefined,
		{
			modelRoles: {},
			complete: async (...args: any[]) => {
				captured = args[2];
				return completion("Fallback title");
			},
		},
	);

	assert.equal("sessionId" in captured, false);
});

test("title requests use the registered provider stream for provider-specific APIs", async () => {
	const providerModel = {
		...model,
		provider: "opencode-free",
		id: "big-pickle",
		api: "opencode-dynamic",
	};
	let compatCalls = 0;
	let streamCalls = 0;
	let captured: any;
	const registryWithStream = {
		...modelRegistry,
		streamSimple: (capturedModel: any, context: any, options: any) => {
			streamCalls += 1;
			captured = { model: capturedModel, context, options };
			return {
				result: async () => completion("Provider stream title"),
			};
		},
	};

	const result = await core.requestTitle(
		namingContext,
		{
			model: providerModel,
			modelRegistry: registryWithStream,
			sessionId: "01a21e63-test-session",
		},
		core.loadConfig("/nonexistent/pi-session-title.json"),
		undefined,
		{
			modelRoles: {},
			complete: async () => {
				compatCalls += 1;
				return completion("Compat title");
			},
		},
	);

	assert.equal(streamCalls, 1);
	assert.equal(compatCalls, 0);
	assert.equal(captured.model.provider, "opencode-free");
	assert.equal(captured.options.sessionId, "01a21e63-test-session");
	assert.equal(result.kind, "title");
	assert.equal(result.title, "Provider stream title");
});

test("title failures surface the underlying completion error", async () => {
	const result = await core.requestTitle(
		namingContext,
		{ model, modelRegistry, sessionId: "01a21e63-test-session" },
		core.loadConfig("/nonexistent/pi-session-title.json"),
		undefined,
		{
			modelRoles: {},
			complete: async () => {
				throw new Error("400 MissingSessionID");
			},
		},
	);

	assert.equal(result.kind, "failed");
	assert.match(result.error ?? "", /400 MissingSessionID/);
});

test("empty title responses surface a diagnosable failure", async () => {
	const result = await core.requestTitle(
		namingContext,
		{ model, modelRegistry },
		core.loadConfig("/nonexistent/pi-session-title.json"),
		undefined,
		{
			modelRoles: {},
			complete: async () => completion("   "),
		},
	);

	assert.equal(result.kind, "failed");
	assert.match(result.error ?? "", /empty or invalid title/i);
});

test("empty title responses retry once with higher budget and thinking off", async () => {
	let calls = 0;
	const result = await core.requestTitle(
		namingContext,
		{ model, modelRegistry, sessionId: "01a21e63-test-session" },
		core.loadConfig("/nonexistent/pi-session-title.json"),
		undefined,
		{
			modelRoles: {},
			complete: async (_model: any, _request: any, options: any) => {
				calls += 1;
				if (calls === 1) {
					return {
						...completion(""),
						stopReason: "length",
					};
				}
				assert.equal(options.maxTokens, 2048);
				assert.equal(options.reasoning, "off");
				return completion("Recovered title");
			},
		},
	);

	assert.equal(calls, 2);
	assert.equal(result.kind, "title");
	assert.equal(result.title, "Recovered title");
	assert.equal(result.thinkingLevel, "off");
});
