import { Mnemopi } from "@oh-my-pi/pi-mnemopi";
import { createHash } from "node:crypto";

interface BridgeRequest {
	command: "remember" | "recall" | "stats" | "forget" | "sleep";
	cwd?: string;
	content?: string;
	query?: string;
	limit?: number;
	id?: string;
	source?: string;
	metadata?: Record<string, unknown>;
	extract?: boolean;
	bank?: string;
}

function projectBank(cwd: string): string {
	return `pinata-${createHash("sha256").update(cwd).digest("hex").slice(0, 16)}`;
}

function output(value: unknown): void {
	process.stdout.write(`${JSON.stringify(value)}\n`);
}

async function main(): Promise<void> {
	const input = JSON.parse((await Bun.stdin.text()).trim()) as BridgeRequest;
	const dataDir = process.env.PINATA_MNEMOPI_DIR;
	if (!dataDir) throw new Error("PINATA_MNEMOPI_DIR is required");
	process.env.MNEMOPI_DATA_DIR = dataDir;

	const bank = input.bank || projectBank(input.cwd || process.cwd());
	const baseUrl = process.env.PINATA_MNEMOPI_LLM_BASE_URL;
	const apiKey = process.env.PINATA_MNEMOPI_LLM_API_KEY;
	const model = process.env.PINATA_MNEMOPI_LLM_MODEL;
	const memory = new Mnemopi({
		bank,
		noEmbeddings: true,
		...(baseUrl && model
			? {
					llm: {
						enabled: true,
						baseUrl,
						...(apiKey ? { apiKey } : {}),
						model,
						maxTokens: 1200,
					},
				}
			: { llm: false }),
	});

	try {
		switch (input.command) {
			case "remember": {
				if (!input.content?.trim()) throw new Error("content is required");
				const id = memory.remember(input.content, {
					source: input.source || "pinata-session",
					importance: 0.7,
					veracity: "unknown",
					extract: input.extract !== false,
					extractEntities: true,
					metadata: { ...input.metadata, cwd: input.cwd || process.cwd() },
				});
				await memory.flushExtractions();
				output({ ok: true, id, bank });
				break;
			}
			case "recall": {
				if (!input.query?.trim()) throw new Error("query is required");
				let results: Array<{ id?: string; content?: string; score?: number }> = await memory.recall(input.query, input.limit || 8);
				if (results.length === 0) {
					results = (memory.getContext(input.limit || 8) as Array<{ id?: string; content?: string }>).map((row) => ({
						id: row.id,
						content: row.content,
						score: 0,
					}));
				}
				output({ ok: true, bank, results });
				break;
			}
			case "stats": {
				output({ ok: true, bank, stats: memory.getStats() });
				break;
			}
			case "forget": {
				if (!input.id) throw new Error("id is required");
				output({ ok: true, bank, deleted: memory.forget(input.id) });
				break;
			}
			case "sleep": {
				output({ ok: true, bank, result: memory.sleepAllSessions(false) });
				break;
			}
			default:
				throw new Error(`unknown command: ${(input as { command: string }).command}`);
		}
	} finally {
		memory.close();
	}
}

main().catch((error) => {
	output({ ok: false, error: error instanceof Error ? error.message : String(error) });
	process.exitCode = 1;
});
