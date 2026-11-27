import assert from "node:assert/strict";
import { spawn } from "node:child_process";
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

const port = await freePort();
const dir = mkdtempSync(join(tmpdir(), "pinata-peers-"));
const dbPath = join(dir, "peers.sqlite");
const child = spawn(process.execPath, [brokerPath], {
  env: { ...process.env, PINATA_PEERS_PORT: String(port), PINATA_PEERS_DB: dbPath },
  stdio: ["ignore", "ignore", "pipe"],
});
let token = "";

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
    await new Promise((done) => setTimeout(done, 100));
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

test("broker requires authentication", async () => {
  const response = await api("/list-peers", { scope: "machine", cwd: "/tmp" }, false);
  assert.equal(response.status, 401);
});

test("registers peers and scopes discovery by directory and worktree repo key", async () => {
  const a = await api("/register", {
    pid: process.pid,
    cwd: "/tmp/project-a",
    git_root: "/tmp/project-a",
    repo_key: "/tmp/main/.git",
    tty: null,
    summary: "session A",
  });
  const b = await api("/register", {
    pid: process.ppid,
    cwd: "/tmp/project-b",
    git_root: "/tmp/project-b",
    repo_key: "/tmp/main/.git",
    tty: null,
    summary: "session B",
  });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.notEqual(a.data.id, b.data.id);
  assert.match(a.data.name, /^pinata-/);
  assert.match(b.data.name, /^pinata-/);
  assert.notEqual(a.data.name, b.data.name);

  const machine = await api("/list-peers", { scope: "machine", cwd: "/tmp/project-a", exclude_id: a.data.id });
  assert.deepEqual(machine.data.map((peer: any) => peer.id), [b.data.id]);

  const directory = await api("/list-peers", { scope: "directory", cwd: "/tmp/project-a", exclude_id: a.data.id });
  assert.deepEqual(directory.data, []);

  const repo = await api("/list-peers", { scope: "repo", cwd: "/tmp/project-b", repo_key: "/tmp/main/.git", exclude_id: a.data.id });
  assert.deepEqual(repo.data.map((peer: any) => peer.id), [b.data.id]);
});

test("messages remain pending until acknowledged", async () => {
  const peers = await api("/list-peers", { scope: "machine", cwd: "/tmp" });
  const a = peers.data.find((peer: any) => peer.cwd === "/tmp/project-a");
  const b = peers.data.find((peer: any) => peer.cwd === "/tmp/project-b");
  assert.ok(a && b);

  const sent = await api("/send-message", { from_id: a.id, to_id: b.name, text: "hello peer" });
  assert.equal(sent.data.ok, true);

  const first = await api("/poll-messages", { id: b.id });
  assert.equal(first.data.messages.length, 1);
  assert.equal(first.data.messages[0].delivered, 0);
  assert.equal(first.data.messages[0].attempts, 1);

  const retry = await api("/poll-messages", { id: b.id });
  assert.equal(retry.data.messages.length, 1, "unacknowledged messages are redelivered");
  assert.equal(retry.data.messages[0].attempts, 2);

  const ack = await api("/ack-messages", { id: b.id, ids: [retry.data.messages[0].id] });
  assert.equal(ack.data.acknowledged, 1);
  const empty = await api("/poll-messages", { id: b.id });
  assert.deepEqual(empty.data.messages, []);
});

test("peers can be renamed and addressed by name", async () => {
  const peers = await api("/list-peers", { scope: "machine", cwd: "/tmp" });
  const a = peers.data.find((peer: any) => peer.cwd === "/tmp/project-a");
  const renamed = await api("/set-name", { id: a.id, name: "Poker Engine" });
  assert.equal(renamed.data.name, "poker-engine");
  const listed = await api("/list-peers", { scope: "machine", cwd: "/tmp" });
  assert.ok(listed.data.some((peer: any) => peer.name === "poker-engine"));
});

test("dead peers are removed from discovery", async () => {
  const ghost = await api("/register", {
    pid: 999_999_999,
    cwd: "/tmp/ghost",
    git_root: null,
    repo_key: null,
    tty: null,
    summary: "ghost",
  });
  assert.equal(ghost.status, 200);
  const listed = await api("/list-peers", { scope: "machine", cwd: "/tmp" });
  assert.ok(!listed.data.some((peer: any) => peer.id === ghost.data.id));
});
