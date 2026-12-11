/**
 * Shared session-listing logic for Piñata.
 *
 * Pure helpers over Pi's `SessionInfo` shape (structural copy, so this module
 * has no Pi runtime dependency): title/age/cwd formatting, live/completed
 * annotation, filtering, search ranking, argument parsing, and live-session
 * lookup from the peers broker database. Used by both the packaged
 * `pinata sessions` CLI (`cli.ts`) and the in-TUI `/sessions` command
 * (`../sessions.ts`).
 */

export interface SessionRow {
	path: string;
	id: string;
	cwd: string;
	name?: string;
	created: Date;
	modified: Date;
	messageCount: number;
	firstMessage: string;
	allMessagesText: string;
}

export type SessionState = "live" | "current" | "completed";

export interface AnnotatedSession extends SessionRow {
	state: SessionState;
}

export interface ListOptions {
	scope: "all" | "project";
	cwd?: string;
	namedOnly: boolean;
	limit: number;
	json: boolean;
	query: string;
}

export interface FilterOptions {
	cwd?: string;
	namedOnly?: boolean;
	query?: string;
}

const TITLE_MAX = 60;

/** Title precedence: explicit session name, then a one-line first message. */
export function displayTitle(row: Pick<SessionRow, "name" | "firstMessage">): string {
	const named = (row.name ?? "").replace(/\s+/g, " ").trim();
	if (named) return truncate(named);
	const first = (row.firstMessage ?? "").replace(/\s+/g, " ").trim();
	if (first) return truncate(first);
	return "(untitled)";
}

function truncate(text: string): string {
	if (text.length <= TITLE_MAX) return text;
	return `${text.slice(0, TITLE_MAX - 1)}…`;
}

export function relativeAge(date: Date, now: Date): string {
	const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
	if (seconds < 60) return "just now";
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	return `${Math.floor(hours / 24)}d ago`;
}

export function shortCwd(cwd: string, home: string): string {
	if (!cwd) return "";
	if (cwd === home) return "~";
	if (cwd.startsWith(`${home}/`)) return `~${cwd.slice(home.length)}`;
	return cwd;
}

/**
 * Annotate rows with live/current/completed state and sort newest first.
 * `liveIds` comes from the peers broker (registered, heartbeating sessions);
 * `currentId` is the calling session, when any.
 */
export function annotateSessions(
	rows: readonly SessionRow[],
	liveIds: ReadonlySet<string>,
	currentId?: string,
): AnnotatedSession[] {
	return rows
		.map((row) => {
			let state: SessionState = "completed";
			if (currentId && row.id === currentId) state = "current";
			else if (liveIds.has(row.id)) state = "live";
			return { ...row, state };
		})
		.sort((a, b) => b.modified.getTime() - a.modified.getTime());
}

/** The most recently modified session that is neither live nor current. */
export function lastCompleted(rows: readonly AnnotatedSession[]): AnnotatedSession | undefined {
	return rows.find((row) => row.state === "completed");
}

export function filterSessions(rows: readonly AnnotatedSession[], options: FilterOptions): AnnotatedSession[] {
	const query = (options.query ?? "").trim().toLowerCase();
	return rows.filter((row) => {
		if (options.cwd && row.cwd !== options.cwd) return false;
		if (options.namedOnly && !(row.name ?? "").trim()) return false;
		if (query && !searchableText(row).includes(query)) return false;
		return true;
	});
}

function searchableText(row: SessionRow): string {
	return [row.name ?? "", row.firstMessage ?? "", row.allMessagesText ?? "", row.id, row.cwd]
		.join("\n")
		.toLowerCase();
}

/**
 * Ranked search for `pinata sessions open <query>`: exact id, then id prefix,
 * then title match, then full-text match. Returns matches best-first.
 */
export function searchSessions(rows: readonly AnnotatedSession[], query: string): AnnotatedSession[] {
	const q = query.trim().toLowerCase();
	if (!q) return [...rows];
	const scored = rows
		.map((row) => ({ row, score: scoreRow(row, q) }))
		.filter((entry) => entry.score > 0)
		.sort((a, b) => b.score - a.score || b.row.modified.getTime() - a.row.modified.getTime());
	return scored.map((entry) => entry.row);
}

function scoreRow(row: SessionRow, q: string): number {
	const id = row.id.toLowerCase();
	if (id === q) return 100;
	if (id.startsWith(q)) return 80;
	const title = displayTitle(row).toLowerCase();
	if (title === q) return 70;
	if (title.includes(q)) return 60;
	if ((row.firstMessage ?? "").toLowerCase().includes(q)) return 40;
	if ((row.allMessagesText ?? "").toLowerCase().includes(q)) return 30;
	if (id.includes(q)) return 20;
	return 0;
}

export function parseListArgs(args: readonly string[], cwd: string): ListOptions {
	const options: ListOptions = {
		scope: "all",
		cwd: undefined,
		namedOnly: false,
		limit: 20,
		json: false,
		query: "",
	};
	const queryParts: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		switch (arg) {
			case "--all":
				options.scope = "all";
				options.cwd = undefined;
				break;
			case "--project": {
				options.scope = "project";
				const next = args[i + 1];
				if (next && !next.startsWith("-")) {
					options.cwd = next;
					i++;
				} else {
					options.cwd = cwd;
				}
				break;
			}
			case "--named":
				options.namedOnly = true;
				break;
			case "--json":
				options.json = true;
				break;
			case "-n":
			case "--limit": {
				const value = args[++i];
				const limit = Number.parseInt(value ?? "", 10);
				if (!Number.isInteger(limit) || limit <= 0) {
					throw new Error(`--limit expects a positive integer, got "${value ?? ""}"`);
				}
				options.limit = limit;
				break;
			}
			default:
				if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
				queryParts.push(arg);
		}
	}
	options.query = queryParts.join(" ");
	return options;
}

function shellQuote(text: string): string {
	return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** The exact command that resumes this session from any directory. */
export function resumeCommand(row: Pick<SessionRow, "path">): string {
	return `pinata --session ${shellQuote(row.path)}`;
}

export function formatRow(
	row: AnnotatedSession,
	options: { now: Date; home: string },
): string {
	const marker = row.state === "completed" ? " " : "●";
	const state = row.state === "current" ? " (current)" : "";
	const age = relativeAge(row.modified, options.now).padStart(9);
	const cwd = shortCwd(row.cwd, options.home);
	const msgs = `${row.messageCount} msgs`;
	return `${marker} ${age}  ${displayTitle(row)}${state}  ${cwd}  ${msgs}  ${row.id.slice(0, 8)}`;
}

export function formatTable(
	rows: readonly AnnotatedSession[],
	options: { now: Date; home: string },
): string {
	if (rows.length === 0) return "No sessions found.";
	return rows.map((row) => formatRow(row, options)).join("\n");
}

/**
 * Project subdirectories under a sessions root (`<agent-dir>/sessions/`).
 *
 * Pi's `SessionManager.listAll(dir)` treats `dir` as one project directory,
 * and its no-argument form only knows the default root — so listing across
 * projects under a custom root means enumerating these subdirectories and
 * listing each one. Missing roots yield no directories.
 */
export async function sessionProjectDirs(sessionsRoot: string): Promise<string[]> {
	try {
		const { readdir } = await import("node:fs/promises");
		const { join } = await import("node:path");
		const entries = await readdir(sessionsRoot, { withFileTypes: true });
		return entries
			.filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
			.map((entry) => join(sessionsRoot, entry.name))
			.sort((a, b) => a.localeCompare(b));
	} catch {
		return [];
	}
}

export interface LiveLookupOptions {
	now?: Date;
	/** Heartbeats arrive every 10s; anything older than this is not live. */
	maxAgeMs?: number;
}

export const DEFAULT_LIVE_MAX_AGE_MS = 180_000;

/**
 * Read the set of live session ids from the peers broker database.
 *
 * A peer counts as live when the broker recorded a `session_id`, its pid is
 * still running, and its last heartbeat is fresh. Old Piñata versions did not
 * record `session_id`; such peers are ignored. Missing/unreadable databases
 * (and a missing `node:sqlite`) yield an empty set rather than an error, so
 * listing still works in degraded environments.
 */
export async function readLiveSessionIds(
	dbPath: string,
	options: LiveLookupOptions = {},
): Promise<Set<string>> {
	const live = new Set<string>();
	try {
		const { DatabaseSync } = (await import("node:sqlite")) as any;
		const db = openDbReadOnly(DatabaseSync, dbPath);
		try {
			const columns = db.prepare("PRAGMA table_info(peers)").all() as Array<{ name: string }>;
			if (!columns.some((column) => column.name === "session_id")) return live;
			const now = (options.now ?? new Date()).getTime();
			const maxAge = options.maxAgeMs ?? DEFAULT_LIVE_MAX_AGE_MS;
			const peers = db
				.prepare("SELECT pid, session_id, last_seen FROM peers WHERE session_id IS NOT NULL AND session_id != ''")
				.all() as Array<{ pid: number; session_id: string; last_seen: string }>;
			for (const peer of peers) {
				const seen = Date.parse(peer.last_seen);
				if (Number.isNaN(seen) || now - seen > maxAge) continue;
				if (!pidAlive(peer.pid)) continue;
				live.add(peer.session_id);
			}
		} finally {
			db.close();
		}
	} catch {
		// No peers database (or no node:sqlite): nothing is live.
	}
	return live;
}

function openDbReadOnly(DatabaseSync: any, dbPath: string): any {
	return new DatabaseSync(dbPath, { readOnly: true });
}

function pidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}
