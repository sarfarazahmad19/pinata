import assert from "node:assert/strict";
import test from "node:test";

const corePath = process.env.MNEMOPI_CORE;
assert.ok(corePath, "MNEMOPI_CORE must point to mnemopi-core.ts");
const core = await import(corePath);

test("project banks are stable per cwd and isolated across projects", () => {
  assert.equal(core.projectBank("/work/a"), core.projectBank("/work/a"));
  assert.notEqual(core.projectBank("/work/a"), core.projectBank("/work/b"));
  assert.match(core.projectBank("/work/a"), /^pinata-[0-9a-f]{16}$/);
});

test("redact removes private blocks and common token formats", () => {
  const input = [
    "<private>secret plan</private>",
    "key sk-abcdefghijklmnopqrstuvwx",
    "ghp_abcdefghijklmnopqrstuv",
    "AKIAIOSFODNN7EXAMPLE",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstu",
    "Authorization: Bearer abcdefghijklmnopqrstuvwxyz",
    "api_key: abcdef1234567890",
  ].join("\n");
  const output = core.redact(input);
  for (const leaked of ["secret plan", "sk-abc", "ghp_", "AKIA", "eyJ", "Bearer abc", "abcdef1234567890"]) {
    assert.equal(output.includes(leaked), false, `leaked ${leaked}`);
  }
  assert.equal(output.includes("[REDACTED]"), true);
});

test("redact keeps ordinary prose", () => {
  const text = "Use the token budget wisely; the secret sauce is caching.";
  assert.equal(core.redact(text), text);
});

test("normalizeSettings applies defaults and clamps values", () => {
  const defaults = core.normalizeSettings(undefined);
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.retainEveryTurns, 4);
  assert.equal(defaults.maxCharacters, 12_000);
  assert.equal(defaults.scope, "project");
  assert.deepEqual(defaults.models, []);

  const custom = core.normalizeSettings({
    enabled: false,
    retainEveryTurns: 0,
    recallLimit: 0,
    maxCharacters: 10,
    scope: "bogus",
    relevance: "bogus",
    models: ["a/b", "c/d", "e/f", "g/h", 7],
  });
  assert.equal(custom.enabled, false);
  assert.equal(custom.retainEveryTurns, 1);
  assert.equal(custom.recallLimit, 1);
  assert.equal(custom.maxCharacters, 1000);
  assert.equal(custom.scope, "project");
  assert.equal(custom.relevance, "off");
  assert.deepEqual(custom.models, ["a/b", "c/d", "e/f"]);
});

test("parseClearTarget defaults to project and rejects unknown targets", () => {
  assert.equal(core.parseClearTarget(""), "project");
  assert.equal(core.parseClearTarget("clear"), "project");
  assert.equal(core.parseClearTarget("clear global"), "global");
  assert.equal(core.parseClearTarget("clear all"), "all");
  assert.equal(core.parseClearTarget("clear everything"), undefined);
});

test("clearBanks never includes global unless requested", () => {
  assert.deepEqual(core.clearBanks("/work/a", "project"), [core.projectBank("/work/a")]);
  assert.deepEqual(core.clearBanks("/work/a", "global"), [core.GLOBAL_BANK]);
  assert.deepEqual(core.clearBanks("/work/a", "all"), [core.projectBank("/work/a"), core.GLOBAL_BANK]);
  assert.equal(core.clearBanks("/work/a", "project").includes(core.GLOBAL_BANK), false);
});

test("recallBlock redacts, flattens, and truncates memories", () => {
  const block = core.recallBlock([
    { id: "m1", content: "line one\nline two" },
    { content: "x".repeat(2000) },
    { id: "m3", content: "token: abcdef1234567890" },
  ]);
  assert.match(block, /<memories>/);
  assert.match(block, /- \[m1\] line one line two/);
  assert.equal(block.includes("abcdef1234567890"), false);
  assert.ok(block.length < 1200 * 3);
  assert.equal(core.recallBlock([]), "");
});

test("selectMemoryModels uses configured order, dedupes, then falls back to current", () => {
  const a = { provider: "p", id: "a" };
  const b = { provider: "q", id: "b" };
  const current = { provider: "r", id: "current" };
  const registry = {
    find: (provider: string, id: string) => ([a, b].find((m) => m.provider === provider && m.id === id)),
    getAll: () => [a, b],
  };
  assert.deepEqual(core.selectMemoryModels(registry, current, ["p/a", "b", "missing/model"]), [a, b, current]);
  assert.deepEqual(core.selectMemoryModels(registry, a, ["p/a"]), [a]);
  assert.deepEqual(core.selectMemoryModels(registry, current, []), [current]);
});
