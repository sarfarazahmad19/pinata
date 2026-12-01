/**
 * Memory protocol injection for Mnemopi.
 *
 * Injects a durable-memory protocol into the system prompt and nudges the agent
 * to save reusable lessons/facts when it has been working without an explicit
 * Mnemopi durable-save tool call.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PROTOCOL_MARKER = "[Mnemopi Memory Protocol]";
const PROTOCOL = `\n\n${PROTOCOL_MARKER}
## Durable Memory Protocol (Mnemopi)

Mnemopi auto-recalls relevant memories and auto-retains transcript chunks, but durable, curated memories are still your responsibility.

- **Before repeating work:** if you are revisiting a decision, bug, setup, or project fact, call \`mnemopi_recall\` with a focused query.
- **Save durable facts:** use \`mnemopi_remember\` for stable project facts, decisions, constraints, or preferences.
- **Save reusable lessons:** use \`mnemopi_learn\` for gotchas, debugging lessons, and "when X, do Y" patterns.
- **Keep memory clean:** if a memory is stale/wrong, use \`mnemopi_edit\` (update/invalidate) or \`mnemopi_forget\`.
- **Do not store secrets:** never save tokens, passwords, private keys, or raw sensitive data. Redact when needed.
- **Be selective:** save high-value, reusable knowledge; do not save transient chatter, raw logs, or obvious progress.

At natural checkpoints (bug fixed, decision made, tricky setup solved), save a short durable memory if it will help future sessions.
`;

const NUDGE_MARKER = "[Mnemopi Memory Nudge]";
const NUDGE = `\n\n${NUDGE_MARKER}
Memory nudge: if this work produced a durable project fact, decision, or reusable lesson, save it now with \`mnemopi_remember\` or \`mnemopi_learn\`. If there is nothing durable to save, ignore this nudge.`;

const DURABLE_SAVE_TOOLS = new Set(["mnemopi_remember", "mnemopi_learn", "mnemopi_edit"]);
const NUDGE_EVERY_TURNS = 6;

export default function memoryProtocolExtension(pi: ExtensionAPI): void {
	let turnsSinceDurableSave = 0;
	let nudgePending = false;

	const reset = () => {
		turnsSinceDurableSave = 0;
		nudgePending = false;
	};

	pi.on("session_start", async () => {
		reset();
	});

	pi.on("tool_result", async (event) => {
		if (event.isError) return;
		if (DURABLE_SAVE_TOOLS.has(event.toolName)) {
			turnsSinceDurableSave = 0;
			nudgePending = false;
		}
	});

	pi.on("agent_end", async (event) => {
		const hasAssistantText = event.messages.some(
			(message) =>
				message.role === "assistant" &&
				(Array.isArray(message.content)
					? message.content.some((block) => block.type === "text" && typeof block.text === "string" && block.text.trim().length > 0)
					: typeof message.content === "string" && message.content.trim().length > 0),
		);
		if (!hasAssistantText) return;
		turnsSinceDurableSave += 1;
		if (turnsSinceDurableSave >= NUDGE_EVERY_TURNS) {
			nudgePending = true;
			turnsSinceDurableSave = 0;
		}
	});

	pi.on("before_agent_start", async (event) => {
		let systemPrompt = event.systemPrompt;
		if (!systemPrompt.includes(PROTOCOL_MARKER)) {
			systemPrompt += PROTOCOL;
		}
		if (nudgePending && !systemPrompt.includes(NUDGE_MARKER)) {
			systemPrompt += NUDGE;
			nudgePending = false;
		}
		if (systemPrompt !== event.systemPrompt) {
			return { systemPrompt };
		}
	});
}
