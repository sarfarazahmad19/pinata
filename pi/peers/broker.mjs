#!/usr/bin/env node
/**
 * Piñata peer broker.
 *
 * Singleton localhost HTTP service backed by SQLite. Each Pi session registers
 * through the peer-messaging extension and polls for acknowledged messages.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { basename, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const port = Number.parseInt(process.env.PINATA_PEERS_PORT ?? "7898", 10);
const dbPath = process.env.PINATA_PEERS_DB ?? `${process.env.HOME}/.local/state/pinata/agent/peers.sqlite`;
const tokenPath = `${dbPath}.token`;
const staleAfterMs = 45_000;
const maxBodyBytes = 256 * 1024;

mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
if (!existsSync(tokenPath)) {
  writeFileSync(tokenPath, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
}
const token = readFileSync(tokenPath, "utf8").trim();

const db = new DatabaseSync(dbPath);
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA busy_timeout = 3000");
db.exec(`
  CREATE TABLE IF NOT EXISTS peers (
    id TEXT PRIMARY KEY,
    pid INTEGER NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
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
    attempts INTEGER NOT NULL DEFAULT 0
  )
`);
db.exec("CREATE INDEX IF NOT EXISTS idx_messages_pending ON messages(to_id, delivered, id)");

const peerColumns = db.prepare("PRAGMA table_info(peers)").all();
if (!peerColumns.some((column) => column.name === "name")) {
  db.exec("ALTER TABLE peers ADD COLUMN name TEXT NOT NULL DEFAULT ''");
}

const statements = {
  insertPeer: db.prepare(`INSERT INTO peers (id, pid, name, cwd, git_root, repo_key, tty, summary, registered_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  updatePeer: db.prepare(`UPDATE peers SET name = ?, cwd = ?, git_root = ?, repo_key = ?, tty = ?, summary = ?, registered_at = ?, last_seen = ? WHERE id = ?`),
  peerByPid: db.prepare("SELECT * FROM peers WHERE pid = ?"),
  peerById: db.prepare("SELECT * FROM peers WHERE id = ?"),
  peerByName: db.prepare("SELECT * FROM peers WHERE name = ?"),
  allPeers: db.prepare("SELECT * FROM peers"),
  heartbeat: db.prepare("UPDATE peers SET last_seen = ? WHERE id = ?"),
  setSummary: db.prepare("UPDATE peers SET summary = ? WHERE id = ?"),
  setName: db.prepare("UPDATE peers SET name = ? WHERE id = ?"),
  deletePeer: db.prepare("DELETE FROM peers WHERE id = ?"),
  insertMessage: db.prepare("INSERT INTO messages (from_id, to_id, text, sent_at) VALUES (?, ?, ?, ?)"),
  pending: db.prepare("SELECT * FROM messages WHERE to_id = ? AND delivered = 0 ORDER BY id ASC"),
  attempt: db.prepare("UPDATE messages SET attempts = attempts + 1 WHERE id = ?"),
  ack: db.prepare("UPDATE messages SET delivered = 1 WHERE id = ? AND to_id = ?"),
};

function nowIso() {
  return new Date().toISOString();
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
    if (size > maxBodyBytes) throw new Error("request too large");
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

function backfillNames() {
  for (const peer of statements.allPeers.all()) {
    if (!peer.name) statements.setName.run(defaultPeerName(peer, peer.id), peer.id);
  }
}

function register(body) {
  const pid = Number(body.pid);
  if (!Number.isInteger(pid) || pid <= 0) throw new Error("invalid pid");
  const existing = statements.peerByPid.get(pid);
  const now = nowIso();
  const values = [
    String(body.cwd ?? process.cwd()),
    body.git_root ? String(body.git_root) : null,
    body.repo_key ? String(body.repo_key) : null,
    body.tty ? String(body.tty) : null,
    String(body.summary ?? ""),
  ];
  if (existing) {
    const name = body.name
      ? uniqueName(body.name, existing.id)
      : existing.name || defaultPeerName(body, existing.id);
    statements.updatePeer.run(name, ...values, now, now, existing.id);
    return { id: existing.id, name };
  }
  const id = randomBytes(4).toString("hex");
  const name = body.name ? uniqueName(body.name, id) : defaultPeerName(body, id);
  statements.insertPeer.run(id, pid, name, ...values, now, now);
  return { id, name };
}

function requirePeer(id) {
  const value = String(id);
  const peer = statements.peerById.get(value) ?? statements.peerByName.get(value);
  if (!peer) throw new Error("unknown peer");
  return peer;
}

function setPeerName(id, value) {
  const peer = requirePeer(id);
  if (!String(value ?? "").trim()) throw new Error("empty peer name");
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
  return peers.filter((peer) => peer.id !== body.exclude_id && peerIsAlive(peer));
}

function sendMessage(body) {
  const from = requirePeer(body.from_id);
  const to = requirePeer(body.to_id);
  if (!peerIsAlive(from) || !peerIsAlive(to)) throw new Error("peer is not alive");
  const text = String(body.text ?? "");
  if (!text.trim()) throw new Error("empty message");
  if (text.length > 32_000) throw new Error("message too long");
  statements.insertMessage.run(from.id, to.id, text, nowIso());
  return { ok: true };
}

function pollMessages(body) {
  const peer = requirePeer(body.id);
  if (!peerIsAlive(peer)) throw new Error("peer is not alive");
  const messages = statements.pending.all(peer.id);
  return {
    messages: messages.map((message) => {
      statements.attempt.run(message.id);
      return { ...message, attempts: message.attempts + 1 };
    }),
  };
}

function ackMessages(body) {
  const peer = requirePeer(body.id);
  const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isInteger) : [];
  let acknowledged = 0;
  for (const id of ids) acknowledged += statements.ack.run(id, peer.id).changes;
  return { acknowledged };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (req.method === "GET" && url.pathname === "/health") {
    return json(res, 200, { service: "pinata-peers", status: "ok", peers: statements.allPeers.all().length });
  }
  if (req.method !== "POST") return json(res, 404, { error: "not found" });
  if (!authorized(req)) return json(res, 401, { error: "unauthorized" });

  try {
    const body = await readJson(req);
    switch (url.pathname) {
      case "/register": return json(res, 200, register(body));
      case "/heartbeat":
        requirePeer(body.id);
        statements.heartbeat.run(nowIso(), String(body.id));
        return json(res, 200, { ok: true });
      case "/set-summary":
        requirePeer(body.id);
        statements.setSummary.run(String(body.summary ?? ""), String(body.id));
        return json(res, 200, { ok: true });
      case "/set-name": return json(res, 200, setPeerName(body.id, body.name));
      case "/list-peers": return json(res, 200, listPeers(body));
      case "/send-message": return json(res, 200, sendMessage(body));
      case "/poll-messages": return json(res, 200, pollMessages(body));
      case "/ack-messages": return json(res, 200, ackMessages(body));
      case "/unregister":
        statements.deletePeer.run(String(body.id));
        return json(res, 200, { ok: true });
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
    return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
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
