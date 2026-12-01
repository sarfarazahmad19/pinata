import assert from "node:assert/strict";
import test from "node:test";

const commands = new Map<string, any>();
const handlers = new Map<string, Array<(event: unknown, ctx: any) => unknown>>();
const fakePi = {
	getSettings: () => ({ pinataFooter: { sessionTitlePosition: "left" } }),
	registerCommand(name: string, command: any) { commands.set(name, command); },
	on(event: string, handler: any) { handlers.set(event, [...(handlers.get(event) ?? []), handler]); },
};
const extensionPath = process.env.COMPACT_FOOTER_EXTENSION;
assert.ok(extensionPath, "COMPACT_FOOTER_EXTENSION must point to the extension");
const extension = await import(extensionPath);
extension.default(fakePi as any);

assert.equal(extension.normalizeSessionTitlePosition("left"), "left");
assert.equal(extension.normalizeSessionTitlePosition("right"), "right");
assert.equal(extension.normalizeSessionTitlePosition("hidden"), "hidden");
assert.equal(extension.normalizeSessionTitlePosition("center"), "left");

let footerFactory: any;
let renderCount = 0;
const notices: Array<{ message: string; type?: string }> = [];
const ctx = {
	mode: "tui",
	hasUI: true,
	cwd: "/work/project",
	model: { id: "test-model", contextWindow: 100_000 },
	sessionManager: {
		getSessionId: () => "session-1",
		getLeafId: () => "leaf-1",
		getEntryCount: () => 0,
		getEntries: () => [],
		getSessionName: () => "Fix login redirect",
	},
	getContextUsage: () => ({ percent: 12 }),
	ui: {
		setFooter(factory: any) { footerFactory = factory; },
		notify(message: string, type?: string) { notices.push({ message, type }); },
		async select() { return "right"; },
	},
};

async function sessionStart() {
	for (const handler of handlers.get("session_start") ?? []) await handler({}, ctx);
}

function renderFooter(width = 180): string {
	const footer = footerFactory(
		{ requestRender() { renderCount += 1; } },
		{ fg: (_color: string, text: string) => text, style: (text: string) => text },
		{
			onBranchChange: () => () => {},
			getGitBranch: () => "main",
			getExtensionStatuses: () => new Map([["permissions", "Default"], ["mnemopi", "memory ready"]]),
		},
	);
	return footer.render(width)[0];
}

test.before(sessionStart);

test("session title appears on the left by default", () => {
	const line = renderFooter();
	assert.ok(line.indexOf("Fix login redirect") < line.indexOf("test-model"));
});

test("memory status appears on the right while other statuses stay on the left", () => {
	const line = renderFooter();
	assert.ok(line.indexOf("Default") < line.indexOf("test-model"));
	assert.ok(line.indexOf("memory ready") > line.indexOf("test-model"));
	assert.ok(line.endsWith("memory ready"));
});

test("session name changes trigger a footer re-render", async () => {
	renderFooter();
	const before = renderCount;
	for (const handler of handlers.get("session_info_changed") ?? []) await handler({ name: "New title" }, ctx);
	assert.ok(renderCount > before);
});

test("/compact-footer title right moves the session title to the right", async () => {
	await commands.get("compact-footer").handler("title right", ctx);
	const line = renderFooter();
	assert.ok(line.endsWith("Fix login redirect"));
});

test("/compact-footer title hidden removes the session title", async () => {
	await commands.get("compact-footer").handler("title hidden", ctx);
	assert.equal(renderFooter().includes("Fix login redirect"), false);
});

test("/compact-footer title opens the position selector", async () => {
	await commands.get("compact-footer").handler("title", ctx);
	assert.ok(renderFooter().endsWith("Fix login redirect"));
});

test("/compact-footer rejects invalid title positions", async () => {
	await commands.get("compact-footer").handler("title center", ctx);
	assert.ok(notices.some((notice) => notice.type === "error" && notice.message.includes("Usage:")));
	assert.ok(renderFooter().endsWith("Fix login redirect"));
});

test("token totals show uploads including cache and downloads", async () => {
	const tokenCtx = {
		...ctx,
		sessionManager: {
			...ctx.sessionManager,
			getSessionId: () => "session-tokens",
			getLeafId: () => "leaf-tokens",
			getEntryCount: () => 2,
			getEntries: () => [
				{
					type: "message",
					message: {
						role: "assistant",
						usage: {
							input: 0,
							output: 1200,
							cacheRead: 3500,
							cacheWrite: 500,
							cost: { total: 0.01 },
						},
					},
				},
				{
					type: "usage",
					usage: {
						input: 100,
						output: 300,
						cacheRead: 0,
						cacheWrite: 0,
						cost: { total: 0.001 },
					},
				},
			],
		},
	};
	for (const handler of handlers.get("session_start") ?? []) await handler({}, tokenCtx);
	const line = renderFooter();
	assert.ok(line.includes("↑4.1k"), `expected upload tokens including cache, got: ${line}`);
	assert.ok(line.includes("↓1.5k"), `expected download tokens, got: ${line}`);
});
