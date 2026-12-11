import assert from "node:assert/strict";
import test from "node:test";

const corePath = process.env.SESSIONS_CORE;
assert.ok(corePath, "SESSIONS_CORE must point to the sessions core module");
const core = await import(corePath);

const home = "/home/user";
function row(overrides: Record<string, unknown> = {}) {
	return {
		path: "/state/agent/sessions/--x--/2026-01-01T00-00-00-000Z_aaa.jsonl",
		id: "aaa111",
		cwd: "/home/user/git/pinata-main",
		name: undefined,
		created: new Date("2026-01-01T00:00:00Z"),
		modified: new Date("2026-01-02T00:00:00Z"),
		messageCount: 4,
		firstMessage: "Fix the   auth\nbug please",
		allMessagesText: "Fix the auth bug please",
		...overrides,
	};
}

test("displayTitle prefers the session name, then a one-line first message", () => {
	assert.equal(core.displayTitle(row({ name: "Refactor auth" })), "Refactor auth");
	assert.equal(core.displayTitle(row()), "Fix the auth bug please");
	assert.equal(core.displayTitle(row({ firstMessage: "  " })), "(untitled)");
});

test("displayTitle truncates long titles to one line", () => {
	const title = core.displayTitle(row({ firstMessage: "x".repeat(200) }));
	assert.ok(title.length <= 61, title);
	assert.ok(title.endsWith("…"));
});

test("relativeAge renders compact ages", () => {
	const now = new Date("2026-01-02T12:00:00Z");
	assert.equal(core.relativeAge(new Date("2026-01-02T11:59:30Z"), now), "just now");
	assert.equal(core.relativeAge(new Date("2026-01-02T11:45:00Z"), now), "15m ago");
	assert.equal(core.relativeAge(new Date("2026-01-02T09:00:00Z"), now), "3h ago");
	assert.equal(core.relativeAge(new Date("2025-12-30T12:00:00Z"), now), "3d ago");
	assert.equal(core.relativeAge(new Date("2026-01-03T12:00:00Z"), now), "just now");
});

test("shortCwd replaces the home prefix with ~", () => {
	assert.equal(core.shortCwd("/home/user/git/x", home), "~/git/x");
	assert.equal(core.shortCwd("/home/user", home), "~");
	assert.equal(core.shortCwd("/tmp/x", home), "/tmp/x");
	assert.equal(core.shortCwd("", home), "");
});

test("annotateSessions marks live and current sessions; completed excludes both", () => {
	const live = row({ id: "live1" });
	const current = row({ id: "cur1", modified: new Date("2026-01-03T00:00:00Z") });
	const done = row({ id: "done1", modified: new Date("2026-01-01T00:00:00Z") });
	const annotated: any[] = core.annotateSessions([done, live, current], new Set(["live1", "cur1"]), "cur1");
	const byId = new Map<string, any>(annotated.map((r: any) => [r.id, r]));
	assert.equal(byId.get("live1").state, "live");
	assert.equal(byId.get("cur1").state, "current");
	assert.equal(byId.get("done1").state, "completed");
	// Sorted newest first regardless of input order.
	assert.deepEqual(annotated.map((r: any) => r.id), ["cur1", "live1", "done1"]);
	assert.equal(core.lastCompleted(annotated)?.id, "done1");
});

test("filterSessions applies cwd, named-only, and query filters", () => {
	const a = row({ id: "a", name: "Auth refactor", cwd: "/home/user/git/x" });
	const b = row({ id: "b", name: undefined, cwd: "/home/user/git/x", firstMessage: "unrelated work", allMessagesText: "unrelated work" });
	const c = row({ id: "c", name: "Other", cwd: "/home/user/git/y", firstMessage: "other stuff", allMessagesText: "other stuff" });
	const rows = core.annotateSessions([a, b, c], new Set(), undefined);
	assert.deepEqual(core.filterSessions(rows, { cwd: "/home/user/git/x" }).map((r: any) => r.id).sort(), ["a", "b"]);
	assert.deepEqual(core.filterSessions(rows, { namedOnly: true }).map((r: any) => r.id).sort(), ["a", "c"]);
	assert.deepEqual(core.filterSessions(rows, { query: "auth" }).map((r: any) => r.id), ["a"]);
	assert.deepEqual(core.filterSessions(rows, { query: "UNRELATED" }).map((r: any) => r.id), ["b"]);
});

test("searchSessions ranks exact id, id prefix, title, then body text", () => {
	const byTitle = row({ id: "zz9", name: "Fix catalog" });
	const byBody = row({ id: "zz8", name: "Other", allMessagesText: "the catalog broke" });
	const byId = row({ id: "cat123", name: "Nope" });
	const rows = core.annotateSessions([byBody, byTitle, byId], new Set(), undefined);
	assert.equal(core.searchSessions(rows, "cat123")[0].id, "cat123");
	assert.equal(core.searchSessions(rows, "cat")[0].id, "cat123");
	assert.equal(core.searchSessions(rows, "fix catalog")[0].id, "zz9");
	assert.equal(core.searchSessions(rows, "catalog broke")[0].id, "zz8");
	assert.deepEqual(core.searchSessions(rows, "nope-no-match"), []);
});

test("parseListArgs parses flags and rejects unknowns", () => {
	assert.deepEqual(core.parseListArgs([], "/work"), {
		scope: "all",
		cwd: undefined,
		namedOnly: false,
		limit: 20,
		json: false,
		query: "",
	});
	const parsed = core.parseListArgs(["--project", "/work", "--named", "-n", "5", "--json", "auth bug"], "/elsewhere");
	assert.equal(parsed.scope, "project");
	assert.equal(parsed.cwd, "/work");
	assert.equal(parsed.namedOnly, true);
	assert.equal(parsed.limit, 5);
	assert.equal(parsed.json, true);
	assert.equal(parsed.query, "auth bug");
	assert.equal(core.parseListArgs(["--project"], "/work").cwd, "/work");
	assert.throws(() => core.parseListArgs(["--bogus"], "/work"), /Unknown option/);
	assert.throws(() => core.parseListArgs(["-n", "zero"], "/work"), /positive integer/);
});

test("resumeCommand shell-quotes the session path", () => {
	assert.equal(core.resumeCommand(row({ path: "/state/a b/s.jsonl" })), "pinata --session '/state/a b/s.jsonl'");
	assert.equal(core.resumeCommand(row()), `pinata --session '${row().path}'`);
});

test("formatRow shows live marker, age, title, cwd, messages, short id", () => {
	const annotated = core.annotateSessions([row({ name: "Refactor auth" })], new Set(["aaa111"]), undefined);
	const line = core.formatRow(annotated[0], { now: new Date("2026-01-02T01:00:00Z"), home });
	assert.ok(line.includes("●"), line);
	assert.ok(line.includes("1h ago"), line);
	assert.ok(line.includes("Refactor auth"), line);
	assert.ok(line.includes("~/git/pinata-main"), line);
	assert.ok(line.includes("4 msgs"), line);
	assert.ok(line.includes("aaa111"), line);
});

test("sessionProjectDirs lists subdirectories of the sessions root only", async () => {
	const { mkdirSync, mkdtempSync, writeFileSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const root = mkdtempSync(join(tmpdir(), "pinata-sessions-root-"));
	mkdirSync(join(root, "--b--"));
	mkdirSync(join(root, "--a--"));
	writeFileSync(join(root, "stray.jsonl"), "");
	assert.deepEqual(await core.sessionProjectDirs(root), [join(root, "--a--"), join(root, "--b--")]);
	assert.deepEqual(await core.sessionProjectDirs(join(root, "missing")), []);
});

test("readLiveSessionIds reads session_id rows with a live pid and fresh heartbeat", async () => {
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const { DatabaseSync } = await import("node:sqlite");
	const dir = mkdtempSync(join(tmpdir(), "pinata-sessions-"));
	const dbPath = join(dir, "peers.sqlite");
	const db = new DatabaseSync(dbPath);
	db.exec(`CREATE TABLE peers (id TEXT PRIMARY KEY, pid INTEGER, session_id TEXT, last_seen TEXT)`);
	const now = Date.now();
	const fresh = new Date(now).toISOString();
	const stale = new Date(now - 3_600_000).toISOString();
	const ins = db.prepare("INSERT INTO peers (id, pid, session_id, last_seen) VALUES (?, ?, ?, ?)");
	ins.run("p1", process.pid, "live-session", fresh);
	ins.run("p2", process.pid, "stale-session", stale);
	ins.run("p3", 99999999, "deadpid-session", fresh);
	ins.run("p4", process.pid, null, fresh);
	db.close();
	const ids = await core.readLiveSessionIds(dbPath, { now: new Date(now) });
	assert.deepEqual([...ids], ["live-session"]);
	assert.deepEqual([...(await core.readLiveSessionIds(join(dir, "missing.sqlite")))], []);
});
