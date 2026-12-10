#!/usr/bin/env node
/**
 * Piñata peer broker.
 *
 * Singleton localhost HTTP service backed by SQLite. Each Pi session registers
 * through the peer-messaging extension and polls for acknowledged messages.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { basename, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dbPath = process.env.PINATA_PEERS_DB ?? `${process.env.HOME}/.local/state/pinata/agent/peers.sqlite`;
const tokenPath = `${dbPath}.token`;
const fingerprint = createHash("sha256").update(dbPath).digest("hex").slice(0, 16);
const configuredPort = process.env.PINATA_PEERS_PORT;
const port = configuredPort
  ? Number.parseInt(configuredPort, 10)
  : 7898 + (Number.parseInt(fingerprint.slice(0, 8), 16) % 512);
const staleAfterMs = 45_000;
const maxBodyBytes = 256 * 1024;
const maxAttempts = Math.max(1, Number.parseInt(process.env.PINATA_PEERS_MAX_ATTEMPTS ?? "10", 10));
const backoffCapSeconds = Math.max(0, Number.parseInt(process.env.PINATA_PEERS_BACKOFF_CAP ?? "60", 10));

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });

function loadToken() {
	if (existsSync(tokenPath)) return readFileSync(tokenPath, "utf8").trim();
	try {
		writeFileSync(tokenPath, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
	} catch (error) {
		// Another broker won the creation race; its token is the shared one.
		if (error?.code !== "EEXIST") throw error;
	}
	return readFileSync(tokenPath, "utf8").trim();
}

const token = loadToken();

const db = new DatabaseSync(dbPath);
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA busy_timeout = 3000");
db.exec(`
  CREATE TABLE IF NOT EXISTS peers (
    id TEXT PRIMARY KEY,
    pid INTEGER NOT NULL UNIQUE,
    secret TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    session_id TEXT,
    cwd TEXT NOT NULL,
    git_root TEXT,
    repo_key TEXT,
    tty TEXT,
    summary TEXT NOT NULL DEFAULT '',
    registered_at TEXT NOT NULL,
    last_seen TEXT NOT NULL
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_id TEXT NOT NULL,
    to_id TEXT NOT NULL,
    text TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    delivered INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt TEXT,
    dead INTEGER NOT NULL DEFAULT 0
  )
`);
db.exec("CREATE INDEX IF NOT EXISTS idx_messages_pending ON messages(to_id, delivered, id)");

const peerColumns = db.prepare("PRAGMA table_info(peers)").all();
if (!peerColumns.some((column) => column.name === "name")) {
  db.exec("ALTER TABLE peers ADD COLUMN name TEXT NOT NULL DEFAULT ''");
}
if (!peerColumns.some((column) => column.name === "secret")) {
  db.exec("ALTER TABLE peers ADD COLUMN secret TEXT NOT NULL DEFAULT ''");
}
if (!peerColumns.some((column) => column.name === "session_id")) {
  db.exec("ALTER TABLE peers ADD COLUMN session_id TEXT");
}
const messageColumns = db.prepare("PRAGMA table_info(messages)").all();
if (!messageColumns.some((column) => column.name === "last_attempt")) {
  db.exec("ALTER TABLE messages ADD COLUMN last_attempt TEXT");
}
if (!messageColumns.some((column) => column.name === "dead")) {
  db.exec("ALTER TABLE messages ADD COLUMN dead INTEGER NOT NULL DEFAULT 0");
}

const statements = {
  insertPeer: db.prepare(`INSERT INTO peers (id, pid, secret, name, session_id, cwd, git_root, repo_key, tty, summary, registered_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  updatePeer: db.prepare(`UPDATE peers SET secret = ?, name = ?, session_id = ?, cwd = ?, git_root = ?, repo_key = ?, tty = ?, summary = ?, registered_at = ?, last_seen = ? WHERE id = ?`),
  peerByPid: db.prepare("SELECT * FROM peers WHERE pid = ?"),
  peerById: db.prepare("SELECT * FROM peers WHERE id = ?"),
  peerByName: db.prepare("SELECT * FROM peers WHERE name = ?"),
  allPeers: db.prepare("SELECT * FROM peers"),
  heartbeat: db.prepare("UPDATE peers SET last_seen = ? WHERE id = ?"),
  setSummary: db.prepare("UPDATE peers SET summary = ? WHERE id = ?"),
  setName: db.prepare("UPDATE peers SET name = ? WHERE id = ?"),
  deletePeer: db.prepare("DELETE FROM peers WHERE id = ?"),
  deletePeerMessages: db.prepare("DELETE FROM messages WHERE from_id = ? OR to_id = ?"),
  insertMessage: db.prepare("INSERT INTO messages (from_id, to_id, text, sent_at) VALUES (?, ?, ?, ?)"),
  pending: db.prepare("SELECT * FROM messages WHERE to_id = ? AND delivered = 0 AND dead = 0 ORDER BY id ASC"),
  attempt: db.prepare("UPDATE messages SET attempts = ?, last_attempt = ?, dead = ? WHERE id = ?"),
  ack: db.prepare("UPDATE messages SET delivered = 1 WHERE id = ? AND to_id = ?"),
};

function nowIso() {
  return new Date().toISOString();
}

function publicPeer(peer) {
  const { secret, ...rest } = peer;
  return rest;
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function peerIsAlive(peer) {
  return pidAlive(peer.pid) && Date.now() - Date.parse(peer.last_seen) < staleAfterMs;
}

function removeStalePeers() {
  const cutoff = Date.now() - staleAfterMs;
  for (const peer of statements.allPeers.all()) {
    if (!pidAlive(peer.pid) || Date.parse(peer.last_seen) < cutoff) {
      statements.deletePeer.run(peer.id);
    }
  }
  db.prepare("DELETE FROM messages WHERE delivered = 1 AND sent_at < ?").run(new Date(cutoff - 24 * 60 * 60 * 1000).toISOString());
  db.prepare("DELETE FROM messages WHERE delivered = 0 AND sent_at < ?").run(new Date(cutoff - 7 * 24 * 60 * 60 * 1000).toISOString());
  db.prepare("DELETE FROM messages WHERE dead = 1 AND sent_at < ?").run(new Date(cutoff - 24 * 60 * 60 * 1000).toISOString());
}

function backfillNames() {
  for (const peer of statements.allPeers.all()) {
    if (!peer.name) statements.setName.run(defaultPeerName(peer, peer.id), peer.id);
  }
}

removeStalePeers();
backfillNames();
const cleanupTimer = setInterval(removeStalePeers, 15_000);
cleanupTimer.unref();

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function authorized(req) {
  const header = req.headers.authorization ?? "";
  const expected = `Bearer ${token}`;
  if (header.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) throw new HttpError(413, "request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function sanitizeName(value, fallback = "peer") {
  const name = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return name || fallback;
}

function uniqueName(base, exceptId) {
  const clean = sanitizeName(base);
  let name = clean;
  while (statements.peerByName.get(name) && statements.peerByName.get(name).id !== exceptId) {
    name = `${clean}-${randomBytes(2).toString("hex")}`;
  }
  return name;
}

function defaultPeerName(body, id) {
  const tty = String(body.tty ?? "").replace(/^\/dev\//, "");
  const project = basename(String(body.cwd ?? process.cwd()));
  return sanitizeName(`pinata-${tty || project || id.slice(0, 4)}`, `pinata-${id.slice(0, 4)}`);
}

function requirePeer(id) {
  const value = String(id);
  const peer = statements.peerById.get(value) ?? statements.peerByName.get(value);
  if (!peer) throw new HttpError(404, "unknown peer");
  return peer;
}

function requireSession(id, secret) {
  const peer = statements.peerById.get(String(id));
  if (!peer) throw new HttpError(401, "unknown session");
  const provided = Buffer.from(String(secret ?? ""));
  const expected = Buffer.from(peer.secret ?? "");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw new HttpError(401, "invalid session secret");
  }
  return peer;
}

function register(body) {
  const pid = Number(body.pid);
  if (!Number.isInteger(pid) || pid <= 0) throw new HttpError(400, "invalid pid");
  const existing = statements.peerByPid.get(pid);
  const now = nowIso();
  const values = [
    body.session_id ? String(body.session_id) : null,
    String(body.cwd ?? process.cwd()),
    body.git_root ? String(body.git_root) : null,
    body.repo_key ? String(body.repo_key) : null,
    body.tty ? String(body.tty) : null,
    String(body.summary ?? ""),
  ];
  const secret = randomBytes(16).toString("hex");

  if (existing && peerIsAlive(existing)) {
    const name = body.name
      ? uniqueName(body.name, existing.id)
      : existing.name || defaultPeerName(body, existing.id);
    statements.updatePeer.run(secret, name, ...values, now, now, existing.id);
    return { id: existing.id, name, secret };
  }

  // A recycled PID is a new session: drop the old identity and its mailbox.
  if (existing) {
    statements.deletePeerMessages.run(existing.id, existing.id);
    statements.deletePeer.run(existing.id);
  }
  const id = randomBytes(4).toString("hex");
  const name = body.name ? uniqueName(body.name, id) : defaultPeerName(body, id);
  statements.insertPeer.run(id, pid, secret, name, ...values, now, now);
  return { id, name, secret };
}

function setPeerName(id, secret, value) {
  const peer = requireSession(id, secret);
  if (!String(value ?? "").trim()) throw new HttpError(400, "empty peer name");
  const name = uniqueName(value, peer.id);
  statements.setName.run(name, peer.id);
  return { id: peer.id, name };
}

function listPeers(body) {
  removeStalePeers();
  let peers = statements.allPeers.all();
  if (body.scope === "directory") peers = peers.filter((peer) => peer.cwd === body.cwd);
  if (body.scope === "repo") {
    peers = body.repo_key
      ? peers.filter((peer) => peer.repo_key === body.repo_key)
      : peers.filter((peer) => peer.cwd === body.cwd);
  }
  return peers
    .filter((peer) => peer.id !== body.exclude_id && peerIsAlive(peer))
    .map(publicPeer);
}

function sendMessage(body) {
  const from = requireSession(body.from_id, body.secret);
  const to = requirePeer(body.to_id);
  if (!peerIsAlive(from) || !peerIsAlive(to)) throw new HttpError(409, "peer is not alive");
  const text = String(body.text ?? "");
  if (!text.trim()) throw new HttpError(400, "empty message");
  if (text.length > 32_000) throw new HttpError(400, "message too long");
  statements.insertMessage.run(from.id, to.id, text, nowIso());
  return { ok: true };
}

function dueAt(message) {
  if (!message.last_attempt) return 0;
  const delaySeconds = Math.min(backoffCapSeconds, 2 ** Math.max(1, message.attempts));
  return Date.parse(message.last_attempt) + delaySeconds * 1000;
}

function pollMessages(body) {
  const peer = requireSession(body.id, body.secret);
  if (!peerIsAlive(peer)) throw new HttpError(409, "peer is not alive");
  const now = Date.now();
  const delivered = [];
  for (const message of statements.pending.all(peer.id)) {
    if (dueAt(message) > now) continue;
    const attempts = message.attempts + 1;
    if (attempts >= maxAttempts) {
      statements.attempt.run(attempts, nowIso(), 1, message.id);
      continue;
    }
    statements.attempt.run(attempts, nowIso(), 0, message.id);
    delivered.push({ ...message, attempts, last_attempt: nowIso(), dead: 0 });
  }
  return { messages: delivered };
}

function ackMessages(body) {
  const peer = requireSession(body.id, body.secret);
  const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isInteger) : [];
  let acknowledged = 0;
  for (const id of ids) acknowledged += statements.ack.run(id, peer.id).changes;
  return { acknowledged };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (req.method === "GET" && url.pathname === "/health") {
    return json(res, 200, { service: "pinata-peers", status: "ok", fingerprint });
  }
  if (req.method !== "POST") return json(res, 404, { error: "not found" });
  if (!authorized(req)) return json(res, 401, { error: "unauthorized" });

  try {
    const body = await readJson(req);
    switch (url.pathname) {
      case "/register": return json(res, 200, register(body));
      case "/heartbeat": {
        const peer = requireSession(body.id, body.secret);
        statements.heartbeat.run(nowIso(), peer.id);
        return json(res, 200, { ok: true });
      }
      case "/set-summary": {
        const peer = requireSession(body.id, body.secret);
        statements.setSummary.run(String(body.summary ?? ""), peer.id);
        return json(res, 200, { ok: true });
      }
      case "/set-name": return json(res, 200, setPeerName(body.id, body.secret, body.name));
      case "/list-peers": return json(res, 200, listPeers(body));
      case "/send-message": return json(res, 200, sendMessage(body));
      case "/poll-messages": return json(res, 200, pollMessages(body));
      case "/ack-messages": return json(res, 200, ackMessages(body));
      case "/unregister": {
        const peer = requireSession(body.id, body.secret);
        statements.deletePeer.run(peer.id);
        return json(res, 200, { ok: true });
      }
      case "/shutdown":
        json(res, 200, { ok: true });
        setTimeout(() => {
          clearInterval(cleanupTimer);
          server.close(() => process.exit(0));
        }, 10);
        return;
      default: return json(res, 404, { error: "not found" });
    }
  } catch (error) {
    return json(res, error?.status ?? 400, { error: error instanceof Error ? error.message : String(error) });
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") process.exit(0);
  console.error(error);
  process.exit(1);
});
server.listen(port, "127.0.0.1", () => {
  console.error(`[pinata-peers] listening on 127.0.0.1:${port} (db: ${dbPath})`);
});
