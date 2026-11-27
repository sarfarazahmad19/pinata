import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { spawn } from "node:child_process";
import {
	clearBanks,
	GLOBAL_BANK,
	messageText,
	normalizeSettings,
	parseClearTarget,
	projectBank,
	recallBlock,
	redact,
	selectMemoryModels,
	type ClearTarget,
	type MemorySettings,
	type RecallRow,
	type Scope,
} from "./mnemopi/core.ts";


type BridgeRequest = {
	command: "remember" | "recall" | "context" | "get" | "snapshot" | "stats" | "diagnose" | "forget" | "update" | "invalidate" | "sleep" | "clear";
	cwd: string;
	content?: string;
	query?: string;
	limit?: number;
	id?: string;
	ids?: string[];
	replacementId?: string;
	importance?: number;
	source?: string;
	metadata?: Record<string, unknown>;
	extract?: boolean;
	scope?: Scope;
	timeoutMs?: number;
	clearTarget?: ClearTarget;
};

type BridgeResponse = {
	ok: boolean;
	error?: string;
	id?: string;
	bank?: string;
	deleted?: boolean;
	updated?: boolean;
	invalidated?: boolean;
	cleared?: boolean;
	target?: ClearTarget;
	banks?: string[];
	results?: RecallRow[];
	memory?: unknown;
	rows?: Array<{ id: string; memory: unknown }>;
	stats?: unknown;
	result?: unknown;
	dataDir?: string;
	scope?: Scope;
};

let config = normalizeSettings(undefined);

function effectiveCwd(ctx: ExtensionContext): string {
	return process.env.PINATA_MNEMOPI_PARENT_CWD || ctx.cwd;
}

async function bridge(request: BridgeRequest, ctx: ExtensionContext): Promise<BridgeResponse> {
	const env: Record<string, string> = {
		...process.env,
		PINATA_MNEMOPI_DIR: process.env.PINATA_MNEMOPI_DIR || "",
		MNEMOPI_NO_EMBEDDINGS: process.env.PINATA_MNEMOPI_EMBEDDING_BASE_URL ? "0" : "1",
		PINATA_MNEMOPI_POLYPHONIC: config.polyphonicRecall ? "1" : "0",
		PINATA_MNEMOPI_ENHANCED_RECALL: config.enhancedRecall ? "1" : "0",
		PINATA_MNEMOPI_PROACTIVE_LINKING: config.proactiveLinking ? "1" : "0",
	};

	return new Promise((resolve) => {
		const child = spawn("pinata-mnemopi", [], {
			env,
			stdio: ["pipe", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		let settled = false;
		let killTimer: ReturnType<typeof setTimeout> | undefined;
		const finish = (result: BridgeResponse) => {
			if (settled) return;
			settled = true;
			clearTimeout(timeout);
			if (killTimer) clearTimeout(killTimer);
			resolve(result);
		};
		const budget = request.timeoutMs
			?? (request.command === "remember" || request.command === "sleep" ? 25_000 : 15_000);
		const timeout = setTimeout(() => {
			child.kill("SIGTERM");
			killTimer = setTimeout(() => {
				child.kill("SIGKILL");
				finish({ ok: false, error: "Mnemopi timed out" });
			}, 2_000);
		}, budget);

		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => (stdout += chunk));
		child.stderr.on("data", (chunk: string) => (stderr += chunk));
		// A missing binary or early exit surfaces as EPIPE on stdin; never throw.
		child.stdin.on("error", () => {});
		child.on("error", (error) => finish({ ok: false, error: error.message }));
		child.on("close", (code) => {
			try {
				const parsed = JSON.parse(stdout.trim()) as BridgeResponse;
				if (code !== 0 && parsed.ok) parsed.ok = false;
				if (!parsed.ok && !parsed.error) parsed.error = stderr.trim() || `Mnemopi exited ${code}`;
				finish(parsed);
			} catch {
				finish({ ok: false, error: stderr.trim() || `Mnemopi exited ${code}` });
			}
		});
		child.stdin.end(JSON.stringify(request));
	});
}

function resolveModels(ctx: ExtensionContext) {
	return selectMemoryModels(ctx.modelRegistry, ctx.model, config.models);
}

async function runMemoryModel(ctx: ExtensionContext, systemPrompt: string, prompt: string): Promise<string | undefined> {
	for (const model of resolveModels(ctx)) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 6000);
		try {
			const result = await ctx.modelRegistry.complete(
				model,
				{
					systemPrompt,
					messages: [{ role: "user", content: prompt, timestamp: Date.now() }],
				},
				{ signal: controller.signal, timeoutMs: 8000, maxRetries: 0, maxTokens: 1200 },
			);
			const text = messageText(result.content).trim();
			if (text) return text;
		} catch {
			// Try the next configured memory model.
		} finally {
			clearTimeout(timeout);
		}
	}
	return undefined;
}

async function extractMemory(ctx: ExtensionContext, transcript: string): Promise<string | undefined> {
	if (!config.extract) return undefined;
	return runMemoryModel(
		ctx,
		"Extract durable project memory from a coding session. Keep only stable facts, decisions, constraints, preferences, failures, and reusable lessons. Return concise bullet points. Never include secrets or private tags.",
		transcript,
	);
}

async function filterRelevant(ctx: ExtensionContext, query: string, results: NonNullable<BridgeResponse["results"]>) {
	if (config.relevance === "off" || results.length < 2) return results;
	const answer = await runMemoryModel(
		ctx,
		"Select which memories are relevant to the current task. Return only a JSON array of memory IDs.",
		`Task: ${query}\n\nMemories:\n${results.map((row) => `${row.id}: ${row.content}`).join("\n")}`,
	);
	if (!answer) return results;
	const match = answer.match(/\[[\s\S]*\]/);
	if (!match) return results;
	try {
		const ids = new Set(JSON.parse(match[0]) as string[]);
		return results.filter((row) => row.id && ids.has(row.id));
	} catch {
		return results;
	}
}

export default function (pi: ExtensionAPI) {
	let recalled = false;
	let activeMemoryBlock = "";
	let activeMemoryTimestamp = Date.now();
	let persistedRecall: string | undefined;
	let turnCount = 0;
	let pendingPrompt = "";
	let pendingAssistant = "";
	let lastPrompt = "";
	let retaining = false;

	async function retain(
		ctx: ExtensionContext,
		content: string,
		source: string,
		extract = true,
		scope: Scope = config.scope,
		timeoutMs?: number,
	): Promise<BridgeResponse> {
		let safe = redact(content).slice(0, config.maxCharacters);
		if (!safe) return { ok: false, error: "nothing to retain" };
		if (extract) {
			const summary = await extractMemory(ctx, safe);
			if (summary) safe = redact(summary).slice(0, config.maxCharacters);
		}
		return bridge(
			{
				command: "remember",
				cwd: effectiveCwd(ctx),
				content: safe,
				source,
				extract: false,
				scope,
				...(timeoutMs ? { timeoutMs } : {}),
				metadata: {
					sessionId: ctx.sessionManager.getSessionId(),
					project: projectBank(effectiveCwd(ctx)),
				},
			},
			ctx,
		);
	}

	async function recall(
		ctx: ExtensionContext,
		query: string,
		overrides: { limit?: number; scope?: Scope; filter?: boolean } = {},
	): Promise<BridgeResponse> {
		const result = await bridge(
			{
				command: "recall",
				cwd: effectiveCwd(ctx),
				query: redact(query).slice(0, 4000),
				limit: overrides.limit ?? config.recallLimit,
				scope: overrides.scope ?? config.scope,
			},
			ctx,
		);
		if (result.ok && result.results && overrides.filter !== false) {
			result.results = await filterRelevant(ctx, query, result.results);
		}
		return result;
	}

	pi.on("session_start", async (_event, ctx) => {
		config = normalizeSettings((pi.getSettings() as unknown as { pinataMnemopi?: MemorySettings }).pinataMnemopi);
		recalled = false;
		activeMemoryBlock = "";
		activeMemoryTimestamp = Date.now();
		turnCount = 0;
		pendingPrompt = "";
		pendingAssistant = "";
		lastPrompt = "";
		retaining = false;
		persistedRecall = undefined;
		let persistedItems: Array<{ id: string; content: string }> = [];

		const entries = ctx.sessionManager.getBranch();
		for (const entry of entries) {
			if (entry.type !== "custom" || entry.customType !== "mnemopi-recall") continue;
			const data = entry.data as { text?: unknown; timestamp?: unknown; items?: unknown } | undefined;
			if (typeof data?.text === "string" && data.text) persistedRecall = data.text;
			if (Array.isArray(data?.items)) {
				persistedItems = data.items.filter(
					(item): item is { id: string; content: string } =>
						Boolean(item) && typeof item.id === "string" && typeof item.content === "string",
				);
			}
			if (typeof data?.timestamp === "string") activeMemoryTimestamp = Date.parse(data.timestamp) || Date.now();
		}
		if (persistedRecall) {
			activeMemoryBlock = persistedRecall;
			if (config.enabled && persistedItems.length > 0) {
				const snapshot = await bridge(
					{
						command: "snapshot",
						cwd: effectiveCwd(ctx),
						ids: persistedItems.map((item) => item.id),
						scope: config.scope,
					},
					ctx,
				);
				if (snapshot.ok && snapshot.rows) {
					const current = new Map(snapshot.rows.map((row) => [row.id, row.memory]));
					const changes = persistedItems.flatMap((item) => {
						const memory = current.get(item.id) as { content?: unknown } | null;
						if (!memory) return [`removed: ${item.id}`];
						if (memory.content !== item.content) return [`changed: ${item.id}`];
						return [];
					});
					if (changes.length > 0) {
						activeMemoryBlock += `\n\n<memory-changes>\nSome recalled memories changed since this session's snapshot: ${changes.join(", ")}. Use mnemopi_recall or mnemopi_read for current content.\n</memory-changes>`;
					}
				}
			}
			recalled = true;
		}
		if (config.enabled && ctx.hasUI) ctx.ui.setStatus("mnemopi", "memory ready");
	});

	pi.on("before_agent_start", async (event, ctx) => {
		if (!config.enabled || event.messageType !== "user") return;
		pendingPrompt = event.prompt;
		lastPrompt = event.prompt;
		if (recalled) return;
		recalled = true;

		const result = await recall(ctx, event.prompt);
		if (!result.ok) return;
		const block = recallBlock(result.results);
		if (!block) return;
		activeMemoryBlock = block;
		activeMemoryTimestamp = Date.now();
		pi.appendEntry("mnemopi-recall", {
			text: block,
			query: event.prompt.slice(0, 4000),
			bank: result.bank,
			items: (result.results || []).map((row) => ({ id: row.id, content: row.content })),
			timestamp: new Date().toISOString(),
		});
	});

	pi.on("context_with_system", (event) => {
		if (!config.enabled || !activeMemoryBlock) return;
		const head = event.messages[0];
		// Keep a single leading system message: mid-transcript system messages are
		// provider-dependent and would also change the cached prefix every call.
		if (!head || head.role !== "system") return;
		const content = typeof head.content === "string"
			? `${head.content}${activeMemoryBlock}`
			: Array.isArray(head.content)
				? [...head.content, { type: "text" as const, text: activeMemoryBlock }]
				: head.content;
		return { messages: [{ ...head, content, timestamp: activeMemoryTimestamp }, ...event.messages.slice(1)] };
	});

	pi.on("agent_end", (event) => {
		const text = event.messages
			.filter((message) => message.role === "assistant")
			.map((message) => messageText(message.content))
			.filter(Boolean)
			.join("\n\n");
		if (text) pendingAssistant = `${pendingAssistant}\n\n${text}`.trim();
	});

	pi.on("agent_settled", async (event, ctx) => {
		if (!config.enabled || event.aborted || retaining) return;
		const prompt = pendingPrompt;
		const assistant = pendingAssistant;
		pendingPrompt = "";
		pendingAssistant = "";
		if (!prompt && !assistant) return;

		turnCount += 1;
		if (turnCount < config.retainEveryTurns) return;

		retaining = true;
		if (ctx.hasUI) ctx.ui.setStatus("mnemopi", "memory retaining…");
		try {
			await retain(ctx, `User:\n${prompt}\n\nAssistant:\n${assistant}`, "pinata-session");
		} finally {
			retaining = false;
			turnCount = 0;
			if (ctx.hasUI) ctx.ui.setStatus("mnemopi", "memory ready");
		}
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		if (!config.enabled || retaining) return;
		const prompt = pendingPrompt;
		const assistant = pendingAssistant;
		pendingPrompt = "";
		pendingAssistant = "";
		if (!prompt && !assistant) return;
		// Keep the shutdown path bounded: persist the raw tail without an LLM call.
		await retain(ctx, `User:\n${prompt}\n\nAssistant:\n${assistant}`, "pinata-shutdown", false, config.scope, 3_000);
	});

	pi.registerTool({
		name: "mnemopi_recall",
		label: "Mnemopi Recall",
		description: "Search project memory from earlier Piñata sessions.",
		parameters: Type.Object({
			query: Type.String({ description: "What to remember" }),
			limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
			scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global"), Type.Literal("tagged")])),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			const result = await recall(ctx, params.query, { limit: params.limit, scope: params.scope });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_remember",
		label: "Mnemopi Remember",
		description: "Save a durable project fact or lesson to Piñata memory.",
		parameters: Type.Object({
			content: Type.String({ description: "Fact or lesson to remember" }),
			scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global"), Type.Literal("tagged")])),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			const result = await retain(ctx, params.content, "pinata-manual", false, params.scope || config.scope);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_learn",
		label: "Mnemopi Learn",
		description: "Capture a reusable lesson from the current work.",
		parameters: Type.Object({ content: Type.String({ description: "Lesson to retain" }) }),
		async execute(_id, params, _signal, _update, ctx) {
			const result = await retain(ctx, params.content, "pinata-lesson", false);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_forget",
		label: "Mnemopi Forget",
		description: "Delete one Piñata memory by ID.",
		parameters: Type.Object({
			id: Type.String({ description: "Memory ID" }),
			scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global"), Type.Literal("tagged")])),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			const result = await bridge({ command: "forget", cwd: effectiveCwd(ctx), id: params.id, scope: params.scope || config.scope }, ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_read",
		label: "Mnemopi Read",
		description: "Read the full content and metadata of one memory.",
		parameters: Type.Object({
			id: Type.String({ description: "Memory ID" }),
			scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global"), Type.Literal("tagged")])),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			const result = await bridge({ command: "get", cwd: effectiveCwd(ctx), id: params.id, scope: params.scope || config.scope }, ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_edit",
		label: "Mnemopi Edit",
		description: "Update or delete a stored memory.",
		parameters: Type.Object({
			id: Type.String({ description: "Memory ID" }),
			operation: Type.Union([Type.Literal("update"), Type.Literal("forget"), Type.Literal("invalidate")]),
			content: Type.Optional(Type.String({ description: "Replacement content for update" })),
			replacementId: Type.Optional(Type.String({ description: "Replacement memory ID for invalidate" })),
			scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global"), Type.Literal("tagged")])),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			const scope = params.scope || config.scope;
			const result = params.operation === "forget"
				? await bridge({ command: "forget", cwd: effectiveCwd(ctx), id: params.id, scope }, ctx)
				: params.operation === "invalidate"
					? await bridge({ command: "invalidate", cwd: effectiveCwd(ctx), id: params.id, replacementId: params.replacementId, scope }, ctx)
					: await bridge({ command: "update", cwd: effectiveCwd(ctx), id: params.id, content: params.content, scope }, ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_reflect",
		label: "Mnemopi Reflect",
		description: "Synthesize an answer across relevant project memories.",
		parameters: Type.Object({ query: Type.String({ description: "Question to reflect on" }) }),
		async execute(_id, params, _signal, _update, ctx) {
			const recalled = await recall(ctx, params.query);
			if (!recalled.ok || !recalled.results?.length) {
				return { content: [{ type: "text" as const, text: JSON.stringify(recalled, null, 2) }], details: recalled };
			}
			const answer = await runMemoryModel(
				ctx,
				"Answer the question using only the supplied memories. Be concise and cite memory IDs.",
				`Question: ${params.query}\n\nMemories:\n${recalled.results.map((row) => `[${row.id}] ${row.content}`).join("\n")}`,
			);
			const result = { ok: Boolean(answer), answer, memories: recalled.results };
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	pi.registerTool({
		name: "mnemopi_stats",
		label: "Mnemopi Stats",
		description: "Show memory counts for the current project.",
		parameters: Type.Object({}),
		async execute(_id, _params, _signal, _update, ctx) {
			const result = await bridge({ command: "stats", cwd: effectiveCwd(ctx), scope: config.scope }, ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		},
	});

	async function memoryCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
		if (!config.enabled) {
			ctx.ui.notify("Mnemopi is disabled", "info");
			return;
		}
		const subcommand = args.trim().split(/\s+/)[0] || "view";
		if (subcommand === "queue") {
			ctx.ui.notify("0 pending (the sidecar writes synchronously)", "info");
			return;
		}
		if (subcommand === "clear" || subcommand === "reset") {
			const target = parseClearTarget(args);
			if (!target) {
				ctx.ui.notify("Usage: /memory clear [project|global|all]", "error");
				return;
			}
			if (!ctx.hasUI) return;
			const detail = target === "all"
				? "This deletes memory for every project and the shared global bank."
				: target === "global"
					? "This deletes the shared global bank used by every project."
					: "This deletes only the current project's memory bank.";
			if (!(await ctx.ui.confirm(`Clear ${target} memory?`, detail))) return;
			if (target === "all" && !(await ctx.ui.confirm("Clear all memory?", "Confirm again: project and global banks will be deleted."))) return;
			const result = await bridge({ command: "clear", cwd: effectiveCwd(ctx), clearTarget: target }, ctx);
			ctx.ui.notify(result.ok ? `Mnemopi ${target} memory cleared` : result.error || "Mnemopi failed", result.ok ? "info" : "error");
			return;
		}
		const command = subcommand === "sync" || subcommand === "enqueue" || subcommand === "rebuild"
			? "sleep"
			: subcommand === "diagnose"
				? "diagnose"
				: subcommand === "stats"
					? "stats"
					: "context";
		const result = await bridge({ command, cwd: effectiveCwd(ctx), limit: config.recallLimit, scope: config.scope }, ctx);
		const payload = result.stats || result.result || result.results || result;
		ctx.ui.notify(result.ok ? JSON.stringify(payload, null, 2).slice(0, 4000) : result.error || "Mnemopi failed", result.ok ? "info" : "error");
	}

	pi.registerCommand("memory", {
		description: "Piñata memory: view, stats, diagnose, queue, sync, clear",
		handler: memoryCommand,
	});

	pi.registerCommand("mnemopi", {
		description: "Alias for /memory",
		handler: memoryCommand,
	});
}
