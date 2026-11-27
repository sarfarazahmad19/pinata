import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const brokerPath = process.env.PINATA_PEERS_BROKER;
assert.ok(brokerPath, "PINATA_PEERS_BROKER must point to broker.mjs");

async function freePort(): Promise<number> {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const port = await freePort();
const dir = mkdtempSync(join(tmpdir(), "pinata-peers-"));
const dbPath = join(dir, "peers.sqlite");
const fingerprint = createHash("sha256").update(dbPath).digest("hex").slice(0, 16);
const child = spawn(process.execPath, [brokerPath], {
  env: {
    ...process.env,
    PINATA_PEERS_PORT: String(port),
    PINATA_PEERS_DB: dbPath,
    PINATA_PEERS_BACKOFF_CAP: "1",
    PINATA_PEERS_MAX_ATTEMPTS: "3",
  },
  stdio: ["ignore", "ignore", "pipe"],
});
let token = "";
let a: any;
let b: any;

async function api(path: string, body: unknown, authenticated = true): Promise<{ status: number; data: any }> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authenticated ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test.before(async () => {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      const health = await response.json();
      if (health.service === "pinata-peers") break;
    } catch { /* not ready */ }
    await sleep(100);
  }
  token = readFileSync(`${dbPath}.token`, "utf8").trim();
});

test.after(async () => {
  if (token) await api("/shutdown", {});
  if (child.exitCode === null) {
    const timer = setTimeout(() => child.kill("SIGKILL"), 2000);
    await once(child, "exit");
    clearTimeout(timer);
  }
  rmSync(dir, { recursive: true, force: true });
});

test("health exposes a state fingerprint and requires no auth", async () => {
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.service, "pinata-peers");
  assert.equal(health.fingerprint, fingerprint);
  assert.equal("peers" in health, false);
});

test("broker requires the shared token", async () => {
  const response = await api("/list-peers", { scope: "machine", cwd: "/tmp" }, false);
  assert.equal(response.status, 401);
});

test("registers peers with per-session secrets and worktree repo keys", async () => {
  const first = await api("/register", {
    pid: process.pid,
    cwd: "/tmp/project-a",
    git_root: "/tmp/project-a",
    repo_key: "/tmp/main/.git",
    tty: null,
    summary: "session A",
  });
  const second = await api("/register", {
    pid: process.ppid,
    cwd: "/tmp/project-b",
    git_root: "/tmp/project-b",
    repo_key: "/tmp/main/.git",
    tty: null,
    summary: "session B",
  });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  a = first.data;
  b = second.data;
  assert.notEqual(a.id, b.id);
  assert.match(a.secret, /^[0-9a-f]{32}$/);
  assert.notEqual(a.secret, b.secret);

  const listed = await api("/list-peers", { scope: "machine", cwd: "/tmp" });
  assert.equal(listed.data.some((peer: any) => "secret" in peer), false, "secrets must never be listed");

  const machine = await api("/list-peers", { scope: "machine", cwd: "/tmp/project-a", exclude_id: a.id });
  assert.deepEqual(machine.data.map((peer: any) => peer.id), [b.id]);
  const directory = await api("/list-peers", { scope: "directory", cwd: "/tmp/project-a", exclude_id: a.id });
  assert.deepEqual(directory.data, []);
  const repo = await api("/list-peers", { scope: "repo", cwd: "/tmp/project-b", repo_key: "/tmp/main/.git", exclude_id: a.id });
  assert.deepEqual(repo.data.map((peer: any) => peer.id), [b.id]);
});

test("session operations reject a missing or wrong secret", async () => {
  const heartbeat = await api("/heartbeat", { id: a.id });
  assert.equal(heartbeat.status, 401);
  const heartbeatBad = await api("/heartbeat", { id: a.id, secret: "nope" });
  assert.equal(heartbeatBad.status, 401);
  const poll = await api("/poll-messages", { id: a.id, secret: b.secret });
  assert.equal(poll.status, 401);
  const send = await api("/send-message", { from_id: a.id, to_id: b.id, text: "hi" });
  assert.equal(send.status, 401);
  const rename = await api("/set-name", { id: a.id, name: "x" });
  assert.equal(rename.status, 401);
});

test("delivery is acknowledged explicitly and backs off between retries", async () => {
  const sent = await api("/send-message", { from_id: a.id, secret: a.secret, to_id: b.name, text: "hello peer" });
  assert.equal(sent.data.ok, true);

  const first = await api("/poll-messages", { id: b.id, secret: b.secret });
  assert.equal(first.data.messages.length, 1);
  assert.equal(first.data.messages[0].attempts, 1);

  const tooSoon = await api("/poll-messages", { id: b.id, secret: b.secret });
  assert.deepEqual(tooSoon.data.messages, [], "retries back off before redelivery");

  await sleep(1100);
  const retry = await api("/poll-messages", { id: b.id, secret: b.secret });
  assert.equal(retry.data.messages.length, 1);
  assert.equal(retry.data.messages[0].attempts, 2);

  const ack = await api("/ack-messages", { id: b.id, secret: b.secret, ids: [retry.data.messages[0].id] });
  assert.equal(ack.data.acknowledged, 1);
  await sleep(1100);
  const empty = await api("/poll-messages", { id: b.id, secret: b.secret });
  assert.deepEqual(empty.data.messages, []);
});

test("messages are dead-lettered after the attempt limit", async () => {
  await api("/send-message", { from_id: a.id, secret: a.secret, to_id: b.id, text: "never acked" });
  for (let attempt = 1; attempt < 3; attempt++) {
    const polled = await api("/poll-messages", { id: b.id, secret: b.secret });
    assert.equal(polled.data.messages.length, 1, `attempt ${attempt}`);
    await sleep(1100);
  }
  const final = await api("/poll-messages", { id: b.id, secret: b.secret });
  assert.deepEqual(final.data.messages, [], "message is dead-lettered, not returned");
});

test("peers can be renamed and names stay unique", async () => {
  const renamed = await api("/set-name", { id: a.id, secret: a.secret, name: "Poker Engine" });
  assert.equal(renamed.data.name, "poker-engine");
  const collision = await api("/set-name", { id: b.id, secret: b.secret, name: "Poker Engine" });
  assert.notEqual(collision.data.name, "poker-engine");
  assert.match(collision.data.name, /^poker-engine-[0-9a-f]{4}$/);
});

test("dead peers are removed and recycled PIDs get a new identity", async () => {
  const ghostPid = 999_999_999;
  const ghost = await api("/register", {
    pid: ghostPid,
    cwd: "/tmp/ghost",
    git_root: null,
    repo_key: null,
    tty: null,
    summary: "ghost",
  });
  assert.equal(ghost.status, 200);
  const listed = await api("/list-peers", { scope: "machine", cwd: "/tmp" });
  assert.equal(listed.data.some((peer: any) => peer.id === ghost.data.id), false);

  const recycled = await api("/register", {
    pid: ghostPid,
    cwd: "/tmp/ghost",
    git_root: null,
    repo_key: null,
    tty: null,
    summary: "ghost again",
  });
  assert.equal(recycled.status, 200);
  assert.notEqual(recycled.data.id, ghost.data.id);
  assert.notEqual(recycled.data.secret, ghost.data.secret);
});
