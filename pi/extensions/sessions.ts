/**
 * /sessions — browse Piñata sessions from inside the TUI.
 *
 *   /sessions                 List recent sessions (all projects), pick one
 *   /sessions project         Only sessions from this directory
 *   /sessions named           Only named/titled sessions
 *   /sessions last            Show the resume command for the newest completed session
 *   /sessions <text>          Filter by name, id, or message text
 *
 * Switching itself stays with Pi's built-in `/resume` picker (search,
 * rename, delete); `/sessions` adds what the picker lacks: cross-project
 * listing, live-vs-completed state from the peers broker, and the exact
 * copy-pasteable `pinata --session <path>` command for the chosen session.
 * The listing core is shared with the packaged `pinata sessions` CLI
 * (`pi/extensions/sessions/`).
 */

import { dirname, join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	annotateSessions,
	filterSessions,
	formatRow,
	lastCompleted,
	parseListArgs,
	readLiveSessionIds,
	resumeCommand,
	sessionProjectDirs,
	type AnnotatedSession,
} from "./sessions/core.ts";

async function loadSessions(ctx: ExtensionContext): Promise<AnnotatedSession[]> {
	// getSessionDir() is this project's directory; its parent is the sessions root.
	// Pi's list/listAll(dir) both treat dir as a single project directory, so
	// enumerate the root's project subdirectories and filter by cwd afterwards.
	const sessionsRoot = dirname(ctx.sessionManager.getSessionDir());
	const infos = (await Promise.all((await sessionProjectDirs(sessionsRoot)).map((dir) => SessionManager.listAll(dir)))).flat();
	const peersDb = process.env.PINATA_PEERS_DB ?? join(sessionsRoot, "peers.sqlite");
	const liveIds = await readLiveSessionIds(peersDb);
	return annotateSessions(infos, liveIds, ctx.sessionManager.getSessionId());
}

function registerSessionsCommand(pi: ExtensionAPI): void {
	pi.registerCommand("sessions", {
		description: "List Piñata sessions across projects (usage: /sessions [project|named|last|<text>])",
		async handler(args: string, ctx: ExtensionContext) {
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
				ctx.ui.notify(row ? `Resume with:\n${resumeCommand(row)}` : "No completed sessions found.", row ? "info" : "warning");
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
			const choice = await ctx.ui.select("Select a session to get its resume command", choices);
			if (!choice) return;
			const row = visible[choices.indexOf(choice)];
			if (row) ctx.ui.notify(`Resume with:\n${resumeCommand(row)}`, "info");
		},
	});
}

export default function (pi: ExtensionAPI) {
	registerSessionsCommand(pi);
}
