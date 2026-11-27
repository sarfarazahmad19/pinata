import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const extensionPath = process.env.PERMISSIONS_EXTENSION;
assert.ok(extensionPath, "PERMISSIONS_EXTENSION must point to the patched extension");

const agentDir = mkdtempSync(join(tmpdir(), "pinata-permissions-tmp-"));
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "extensions"), { recursive: true });
writeFileSync(join(agentDir, "extensions", "permissions.json"), JSON.stringify({ mode: "fullAuto" }));

const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
const flags = new Map<string, any>();
const fakePi = {
  registerFlag(name: string, options: any) { flags.set(name, options.default); },
  getFlag(name: string) { return flags.get(name); },
  on(event: string, handler: any) { handlers.set(event, [...(handlers.get(event) ?? []), handler]); },
  registerCommand() {},
  registerShortcut() {},
};

let prompts = 0;
const ctx = {
  hasUI: true,
  ui: {
    notify() {},
    setStatus() {},
    async select() { prompts++; return "Deny"; },
  },
};

const extension = (await import(extensionPath)).default;
await extension(fakePi);
for (const handler of handlers.get("session_start") ?? []) await handler({ reason: "startup" }, ctx);

async function run(command: string) {
  for (const handler of handlers.get("tool_call") ?? []) {
    const result = await handler({ toolName: "bash", input: { command } }, ctx);
    if (result) return result;
  }
  return undefined;
}

test.after(() => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  rmSync(agentDir, { recursive: true, force: true });
});

test("fullAuto allows recursive deletion beneath /tmp without prompting", async () => {
  prompts = 0;
  assert.equal(await run("rm -rf /tmp/pinata-test-build"), undefined);
  assert.equal(prompts, 0);
});

test("deletion escaping /tmp still prompts", async () => {
  prompts = 0;
  const result = await run("rm -rf /tmp/../etc");
  assert.equal(result?.block, true);
  assert.equal(prompts, 1);
});

test("deleting root remains catastrophically blocked", async () => {
  prompts = 0;
  const result = await run("rm -rf /");
  assert.equal(result?.block, true);
  assert.match(result.reason, /catastrophic/i);
  assert.equal(prompts, 0);
});
