/**
 * `pinata sessions` command-line interface.
 *
 * Packaged as `pinata-sessions` and dispatched by `nix/pi-wrapper.sh` before
 * Pi starts, so it never boots the agent loop:
 *
 *   pinata sessions ls [--project [dir]|--all] [--named] [-n N] [--json] [query]
 *   pinata sessions last [--json]
 *   pinata sessions open <name|id|text>
 *
 * Listing reuses Pi's `SessionManager.list/listAll`; live-vs-completed state
 * comes from the peers broker database (see `core.ts`).
 */

import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { SessionManager, type SessionInfo } from "@earendil-works/pi-coding-agent";
import {
	annotateSessions,
	displayTitle,
	filterSessions,
	formatRow,
	lastCompleted,
	parseListArgs,
	readLiveSessionIds,
	resumeCommand,
	searchSessions,
	sessionProjectDirs,
	type AnnotatedSession,
} from "./core.ts";

const USAGE = `pinata sessions — list and resume Piñata sessions

Usage:
  pinata sessions ls [--project [dir] | --all] [--named] [-n N] [--json] [query]
  pinata sessions last [--json]
  pinata sessions open <name|id|text>
  pinata sessions --help

Commands:
  ls        List sessions, newest first (default scope: all projects)
  last      Show the resume command for the most recent completed session
  open      Resume the best-matching session for a name, id, or text query

Options:
  --project [dir]  Only sessions started in dir (default: current directory)
  --all            Sessions from every project (default)
  --named          Only sessions with a name or generated title
  -n, --limit N    Maximum rows to show (default: 20)
  --json           Machine-readable output

Rows marked ● are live in another Piñata process; unmarked rows are
completed. Every row's session can be resumed with:
  pinata --session <path>
`;

function agentDir(): string | undefined {
	return process.env.PINATA_CODING_AGENT_DIR || process.env.PI_CODING_AGENT_DIR || undefined;
}

function sessionsRoot(): string | undefined {
	if (process.env.PINATA_CODING_AGENT_SESSION_DIR) return process.env.PINATA_CODING_AGENT_SESSION_DIR;
	const dir = agentDir();
	return dir ? join(dir, "sessions") : undefined;
}

function peersDbPath(): string {
	if (process.env.PINATA_PEERS_DB) return process.env.PINATA_PEERS_DB;
	const dir = agentDir();
	return dir ? join(dir, "peers.sqlite") : join(homedir(), ".local/state/pinata/agent/peers.sqlite");
}

async function loadRows(): Promise<AnnotatedSession[]> {
	const root = sessionsRoot();
	// SessionManager.listAll(dir) treats dir as one project directory, so an
	// all-projects listing enumerates the sessions root's subdirectories;
	// project scope is applied later by filterSessions on the header cwd.
	const infos: SessionInfo[] = root
		? (await Promise.all((await sessionProjectDirs(root)).map((dir) => SessionManager.listAll(dir)))).flat()
		: await SessionManager.listAll();
	const liveIds = await readLiveSessionIds(peersDbPath());
	return annotateSessions(infos, liveIds);
}

function toJson(rows: readonly AnnotatedSession[]): string {
	return JSON.stringify(
		{
			count: rows.length,
			sessions: rows.map((row) => ({
				id: row.id,
				title: displayTitle(row),
				name: row.name ?? null,
				state: row.state,
				cwd: row.cwd,
				path: row.path,
				messageCount: row.messageCount,
				created: row.created.toISOString(),
				modified: row.modified.toISOString(),
				resume: resumeCommand(row),
			})),
		},
		null,
		2,
	);
}

async function main(argv: string[]): Promise<number> {
	const [command, ...rest] = argv;
	if (command === undefined || command === "ls" || command === "list") {
		const options = parseListArgs(command === undefined ? argv : rest, process.cwd());
		const rows = await loadRows();
		const visible = filterSessions(rows, {
			cwd: options.scope === "project" ? options.cwd : undefined,
			namedOnly: options.namedOnly,
			query: options.query,
		}).slice(0, options.limit);
		if (options.json) {
			console.log(toJson(visible));
		} else if (visible.length === 0) {
			console.log("No sessions found.");
		} else {
			const now = new Date();
			for (const row of visible) console.log(formatRow(row, { now, home: homedir() }));
			console.log(`\nResume one with: pinata --session <path>   •   or: pinata sessions open <name|id>`);
		}
		return 0;
	}

	if (command === "last") {
		const options = parseListArgs(rest, process.cwd());
		if (options.query) throw new Error("`last` does not take a query");
		const row = lastCompleted(await loadRows());
		if (!row) {
			console.error("No completed sessions found.");
			return 1;
		}
		console.log(options.json ? toJson([row]) : resumeCommand(row));
		return 0;
	}

	if (command === "open") {
		const query = rest.join(" ").trim();
		if (!query) throw new Error("`open` needs a name, id, or text query");
		const match = searchSessions(await loadRows(), query)[0];
		if (!match) {
			console.error(`No session matches "${query}".`);
			return 1;
		}
		const bin = process.env.PINATA_BIN || "pinata";
		const result = spawnSync(bin, ["--session", match.path], { stdio: "inherit" });
		return result.status ?? 1;
	}

	if (command === "--help" || command === "-h" || command === "help") {
		console.log(USAGE);
		return 0;
	}

	throw new Error(`Unknown sessions command: ${command}`);
}

main(process.argv.slice(2)).then(
	(code) => {
		process.exitCode = code;
	},
	(error) => {
		console.error(error instanceof Error ? error.message : String(error));
		console.error("\nRun `pinata sessions --help` for usage.");
		process.exitCode = 2;
	},
);
