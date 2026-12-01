import assert from "node:assert/strict";
import test from "node:test";

const extensionPath = process.env.MEMORY_PROTOCOL_EXTENSION;
assert.ok(extensionPath, "MEMORY_PROTOCOL_EXTENSION must point to the extension");
const extension = await import(extensionPath);

type Handler = (event: any, ctx?: any) => unknown | Promise<unknown>;

function setup() {
	const handlers = new Map<string, Handler[]>();
	const pi = {
		on(event: string, handler: Handler) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
	};
	extension.default(pi as any);

	const emit = async (event: string, payload: any, ctx: any = {}) => {
		let result: any;
		for (const handler of handlers.get(event) ?? []) {
			const next = await handler(payload, ctx);
			if (next !== undefined) result = next;
		}
		return result;
	};

	return { emit };
}

function assistantMessage(text = "done") {
	return { role: "assistant", content: [{ type: "text", text }] };
}

test("injects memory protocol into before_agent_start system prompt", async () => {
	const { emit } = setup();
	await emit("session_start", {});
	const result = await emit("before_agent_start", {
		systemPrompt: "base system prompt",
		messageType: "user",
		prompt: "hello",
	});
	assert.ok(result?.systemPrompt.includes("[Mnemopi Memory Protocol]"));
	assert.ok(result.systemPrompt.startsWith("base system prompt"));
	assert.ok(result.systemPrompt.includes("mnemopi_recall"));
	assert.ok(result.systemPrompt.includes("mnemopi_remember"));
	assert.ok(result.systemPrompt.includes("mnemopi_learn"));
});

test("does not inject protocol twice", async () => {
	const { emit } = setup();
	await emit("session_start", {});
	const first = await emit("before_agent_start", {
		systemPrompt: "base",
		messageType: "user",
		prompt: "hello",
	});
	const second = await emit("before_agent_start", {
		systemPrompt: first.systemPrompt,
		messageType: "user",
		prompt: "hello again",
	});
	assert.equal(second, undefined);
});

test("nudges after 6 assistant turns without durable save", async () => {
	const { emit } = setup();
	await emit("session_start", {});
	for (let i = 0; i < 6; i++) {
		await emit("agent_end", { messages: [assistantMessage(`reply ${i}`)] });
	}
	const result = await emit("before_agent_start", {
		systemPrompt: "base",
		messageType: "user",
		prompt: "next",
	});
	assert.ok(result?.systemPrompt.includes("[Mnemopi Memory Nudge]"));
});

test("durable save tool resets nudge counter", async () => {
	const { emit } = setup();
	await emit("session_start", {});
	for (let i = 0; i < 5; i++) {
		await emit("agent_end", { messages: [assistantMessage(`reply ${i}`)] });
	}
	await emit("tool_result", { toolName: "mnemopi_remember", isError: false });
	for (let i = 0; i < 5; i++) {
		await emit("agent_end", { messages: [assistantMessage(`reply after save ${i}`)] });
	}
	const result = await emit("before_agent_start", {
		systemPrompt: "base",
		messageType: "user",
		prompt: "next",
	});
	assert.ok(result?.systemPrompt.includes("[Mnemopi Memory Protocol]"));
	assert.ok(!result.systemPrompt.includes("[Mnemopi Memory Nudge]"));
});

test("failed durable save does not reset nudge counter", async () => {
	const { emit } = setup();
	await emit("session_start", {});
	for (let i = 0; i < 5; i++) {
		await emit("agent_end", { messages: [assistantMessage(`reply ${i}`)] });
	}
	await emit("tool_result", { toolName: "mnemopi_learn", isError: true });
	await emit("agent_end", { messages: [assistantMessage("reply 5")] });
	const result = await emit("before_agent_start", {
		systemPrompt: "base",
		messageType: "user",
		prompt: "next",
	});
	assert.ok(result?.systemPrompt.includes("[Mnemopi Memory Nudge]"));
});

test("empty assistant turns do not count toward nudge", async () => {
	const { emit } = setup();
	await emit("session_start", {});
	for (let i = 0; i < 10; i++) {
		await emit("agent_end", { messages: [{ role: "assistant", content: [{ type: "text", text: "   " }] }] });
	}
	const result = await emit("before_agent_start", {
		systemPrompt: "base",
		messageType: "user",
		prompt: "next",
	});
	assert.ok(!result?.systemPrompt.includes("[Mnemopi Memory Nudge]"));
});
