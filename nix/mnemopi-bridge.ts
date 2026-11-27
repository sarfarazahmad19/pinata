import { Mnemopi } from "@oh-my-pi/pi-mnemopi";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";

type Scope = "project" | "global" | "tagged";
type ClearTarget = "project" | "global" | "all";

const GLOBAL_BANK = "pinata-global";

interface BridgeRequest {
	command: "remember" | "recall" | "context" | "get" | "snapshot" | "stats" | "diagnose" | "forget" | "update" | "invalidate" | "sleep" | "clear";
	cwd?: string;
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
	clearTarget?: ClearTarget;
	bank?: string;
}

type ResultRow = { id?: string; content?: string; score?: number; [key: string]: unknown };

function projectBank(cwd: string): string {
	return `pinata-${createHash("sha256").update(cwd).digest("hex").slice(0, 16)}`;
}

function output(value: unknown): void {
	process.stdout.write(`${JSON.stringify(value)}\n`);
}

function makeMemory(bank: string): Mnemopi {
	const embeddingBaseUrl = process.env.PINATA_MNEMOPI_EMBEDDING_BASE_URL;
	const embeddingModel = process.env.PINATA_MNEMOPI_EMBEDDING_MODEL;
	const embeddingApiKey = process.env.PINATA_MNEMOPI_EMBEDDING_API_KEY;
	const useEmbeddings = Boolean(embeddingBaseUrl && embeddingModel);

	return new Mnemopi({
		bank,
		noEmbeddings: !useEmbeddings,
		...(useEmbeddings
			? {
					embeddings: {
						model: embeddingModel,
						apiUrl: embeddingBaseUrl,
						...(embeddingApiKey ? { apiKey: embeddingApiKey } : {}),
						allowRemote: () => true,
						allowLocal: () => false,
					},
				}
			: {}),
		polyphonicRecall: process.env.PINATA_MNEMOPI_POLYPHONIC === "1",
		enhancedRecall: process.env.PINATA_MNEMOPI_ENHANCED_RECALL === "1",
		proactiveLinking: process.env.PINATA_MNEMOPI_PROACTIVE_LINKING === "1",
	});
}

async function main(): Promise<void> {
	const input = JSON.parse((await Bun.stdin.text()).trim()) as BridgeRequest;
	const dataDir = process.env.PINATA_MNEMOPI_DIR;
	if (!dataDir) throw new Error("PINATA_MNEMOPI_DIR is required");
	process.env.MNEMOPI_DATA_DIR = dataDir;

	const cwd = input.cwd || process.cwd();
	const scope: Scope = input.scope || "project";
	const globalBank = GLOBAL_BANK;
	const bank = scope === "global" ? globalBank : input.bank || projectBank(cwd);
	const memory = makeMemory(bank);
	const globalMemory = scope === "tagged" && bank !== globalBank ? makeMemory(globalBank) : undefined;
	let closed = false;
	const closeAll = () => {
		if (closed) return;
		closed = true;
		memory.close();
		globalMemory?.close();
	};

	try {
		switch (input.command) {
			case "remember": {
				if (!input.content?.trim()) throw new Error("content is required");
				const id = memory.remember(input.content, {
					source: input.source || "pinata-session",
					importance: input.importance ?? 0.7,
					veracity: "unknown",
					extract: input.extract === true,
					extractEntities: true,
					metadata: { ...input.metadata, cwd },
				});
				await memory.flushExtractions();
				output({ ok: true, id, bank, scope });
				break;
			}
			case "recall": {
				if (!input.query?.trim()) throw new Error("query is required");
				let results: ResultRow[] = await memory.recall(input.query, input.limit || 8);
				if (globalMemory) {
					const globalResults = await globalMemory.recall(input.query, input.limit || 8);
					const seen = new Set(results.map((row) => row.id).filter(Boolean));
					results.push(...globalResults.filter((row) => !row.id || !seen.has(row.id)));
				}
				if (results.length === 0) {
					results = (memory.getContext(input.limit || 8) as ResultRow[]).map((row) => ({ ...row, score: 0 }));
				}
				output({ ok: true, bank, scope, results: results.slice(0, input.limit || 8) });
				break;
			}
			case "context": {
				const rows = memory.getContext(input.limit || 8) as ResultRow[];
				output({ ok: true, bank, scope, results: rows });
				break;
			}
			case "get": {
				if (!input.id) throw new Error("id is required");
				output({ ok: true, bank, scope, memory: memory.get(input.id) });
				break;
			}
			case "snapshot": {
				const ids = input.ids || [];
				const rows = ids.map((id) => ({ id, memory: memory.get(id) }));
				output({ ok: true, bank, scope, rows });
				break;
			}
			case "stats": {
				output({ ok: true, bank, scope, stats: memory.getStats() });
				break;
			}
			case "diagnose": {
				output({ ok: true, bank, scope, stats: memory.getStats(), dataDir });
				break;
			}
			case "forget": {
				if (!input.id) throw new Error("id is required");
				output({ ok: true, bank, scope, deleted: memory.forget(input.id) });
				break;
			}
			case "update": {
				if (!input.id || input.content === undefined) throw new Error("id and content are required");
				output({ ok: true, bank, scope, updated: memory.update(input.id, input.content, input.importance ?? null) });
				break;
			}
			case "invalidate": {
				if (!input.id) throw new Error("id is required");
				output({ ok: true, bank, scope, invalidated: memory.beam.invalidate(input.id, input.replacementId || null) });
				break;
			}
			case "sleep": {
				output({ ok: true, bank, scope, result: memory.sleepAllSessions(false) });
				break;
			}
			case "clear": {
				const target: ClearTarget = input.clearTarget || "project";
				const banks = target === "all"
					? [projectBank(cwd), globalBank]
					: [target === "global" ? globalBank : projectBank(cwd)];
				const databases = new Set<string>();
				closeAll();
				for (const targetBank of banks) {
					const bankMemory = makeMemory(targetBank);
					databases.add(bankMemory.getStats().database);
					bankMemory.close();
				}
				for (const database of databases) {
					if (!database || database === ":memory:") continue;
					for (const suffix of ["", "-wal", "-shm", "-journal"]) {
						rmSync(`${database}${suffix}`, { force: true });
					}
				}
				output({ ok: true, bank, scope, cleared: true, target, banks });
				break;
			}
			default:
				throw new Error(`unknown command: ${(input as { command: string }).command}`);
		}
	} finally {
		closeAll();
	}
}

main().catch((error) => {
	output({ ok: false, error: error instanceof Error ? error.message : String(error) });
	process.exitCode = 1;
});
