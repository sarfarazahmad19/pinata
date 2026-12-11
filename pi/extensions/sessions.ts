/**
 * /sessions — browse Piñata sessions from inside the TUI.
 *
 *   /sessions                 List recent sessions (all projects), pick one to switch to it
 *   /sessions project         Only sessions from this directory
 *   /sessions named           Only named/titled sessions
 *   /sessions last            Switch to the newest completed session
 *   /sessions <text>          Filter by name, id, or message text
 *
 * Picking a row switches in place via `ctx.switchSession()` — the same
 * lifecycle as Pi's `/resume` (session_before_switch cancellation,
 * extension reload/rebind for the new session, trust re-resolution when
 * the target cwd differs). `/resume` remains the place for rename/delete;
 * `/sessions` adds cross-project listing and live-vs-completed state.
 * The listing core is shared with the packaged `pinata sessions` CLI
 * (`pi/extensions/sessions/`).
 */

import { dirname, join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext, ReplacedSessionContext } from "@earendil-works/pi-coding-agent";
import {
	annotateSessions,
	filterSessions,
	formatRow,
	lastCompleted,
	parseListArgs,
	readLiveSessionIds,
	sessionProjectDirs,
	type AnnotatedSession,
} from "./sessions/core.ts";

async function loadSessions(ctx: ExtensionContext): Promise<AnnotatedSession[]> {
	// getSessionDir() is this project's directory; its parent is the sessions root.
	// Pi's list/listAll(dir) both treat dir as a single project directory, so
	// enumerate the root's project subdirectories and filter by cwd afterwards.
	const sessionsRoot = dirname(ctx.sessionManager.getSessionDir());
	const projectDirs = await sessionProjectDirs(sessionsRoot);
	const lists = await Promise.all(projectDirs.map((dir) => SessionManager.listAll(dir)));
	const infos = lists.flat();
	const peersDb = process.env.PINATA_PEERS_DB ?? join(sessionsRoot, "peers.sqlite");
	const liveIds = await readLiveSessionIds(peersDb);
	return annotateSessions(infos, liveIds, ctx.sessionManager.getSessionId());
}

async function switchTo(ctx: ExtensionCommandContext, row: AnnotatedSession): Promise<void> {
	if (row.state === "current") {
		ctx.ui.notify("Already in this session.", "info");
		return;
	}
	const result = await ctx.switchSession(row.path, {
		withSession: async (nextCtx: ReplacedSessionContext) => {
			nextCtx.ui.notify(`Switched to: ${formatRow(row, { now: new Date(), home: process.env.HOME ?? "" })}`, "info");
		},
	});
	if (result.cancelled) ctx.ui.notify("Switch cancelled.", "warning");
}

function registerSessionsCommand(pi: ExtensionAPI): void {
	pi.registerCommand("sessions", {
		description: "List Piñata sessions across projects (usage: /sessions [project|named|last|<text>])",
		async handler(args: string, ctx: ExtensionCommandContext) {
			if (!ctx.hasUI) {
				ctx.ui.notify("/sessions requires an interactive UI", "error");
				return;
			}

			let options;
			try {
				// Shorthand scopes: `/sessions project`, `/sessions named`, `/sessions last`.
				const tokens = (args.trim() ? args.trim().split(/\s+/) : []).map((token) => {
					if (token === "project") return "--project";
					if (token === "named") return "--named";
					return token;
				});
				options = parseListArgs(tokens, ctx.cwd);
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
				return;
			}

			const rows = await loadSessions(ctx);

			if (options.query === "last") {
				const row = lastCompleted(rows);
				if (row) await switchTo(ctx, row);
				else ctx.ui.notify("No completed sessions found.", "warning");
				return;
			}

			const visible = filterSessions(rows, {
				cwd: options.scope === "project" ? options.cwd : undefined,
				namedOnly: options.namedOnly,
				query: options.query,
			}).slice(0, options.limit);

			if (visible.length === 0) {
				ctx.ui.notify("No sessions found.", "warning");
				return;
			}

			const now = new Date();
			const home = process.env.HOME ?? "";
			const choices = visible.map((row) => formatRow(row, { now, home }));
			const choice = await ctx.ui.select("Select a session to switch to", choices);
			if (!choice) return;
			const row = visible[choices.indexOf(choice)];
			if (row) await switchTo(ctx, row);
		},
	});
}

export default function (pi: ExtensionAPI) {
	registerSessionsCommand(pi);
}
