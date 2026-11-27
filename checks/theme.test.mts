import assert from "node:assert/strict";
import test from "node:test";

const commands = new Map<string, any>();
const handlers = new Map<string, Array<(event: unknown, ctx: any) => unknown>>();
const fakePi = {
  registerCommand(name: string, command: any) { commands.set(name, command); },
  on(event: string, handler: any) { handlers.set(event, [...(handlers.get(event) ?? []), handler]); },
};
const extensionPath = process.env.THEME_EXTENSION;
assert.ok(extensionPath, "THEME_EXTENSION must point to the extension");
(await import(extensionPath)).default(fakePi as any);

let current = "dark";
let selection: string | undefined;
let confirmCalls = 0;
const applied: string[] = [];
const notices: Array<{ message: string; type?: string }> = [];
const ctx = {
  hasUI: true,
  ui: {
    theme: { get name() { return current; } },
    getAllThemes: () => [
      { name: "system" },
      { name: "dark" },
      { name: "light" },
      { name: "claude-code-dark" },
      { name: "tomorrow-night" },
    ],
    setTheme(name: string) {
      applied.push(name);
      current = name;
      return { success: true };
    },
    async select(_title: string, choices: string[]) {
      return selection ? choices.find((choice) => choice === selection || choice.startsWith(`${selection} `)) : undefined;
    },
    async confirm() { confirmCalls += 1; return true; },
    notify(message: string, type?: string) { notices.push({ message, type }); },
  },
};

async function sessionStart() {
  for (const handler of handlers.get("session_start") ?? []) await handler({}, ctx);
}

test.before(sessionStart);

test("registers only the direct /theme command", () => {
  assert.deepEqual([...commands.keys()], ["theme"]);
});

test("/theme applies a named theme immediately", async () => {
  current = "dark";
  applied.length = 0;
  confirmCalls = 0;
  await commands.get("theme").handler("light", ctx);
  assert.deepEqual(applied, ["light"]);
  assert.equal(current, "light");
  assert.equal(confirmCalls, 0);
  assert.ok(notices.some((notice) => notice.message === "Theme: light" && notice.type === "success"));
});

test("/theme with no argument opens the selector", async () => {
  current = "dark";
  applied.length = 0;
  confirmCalls = 0;
  selection = "claude-code-dark";
  await commands.get("theme").handler("", ctx);
  selection = undefined;
  assert.deepEqual(applied, ["claude-code-dark"]);
  assert.equal(confirmCalls, 0);
});

test("/theme rejects unknown names", async () => {
  current = "dark";
  applied.length = 0;
  await commands.get("theme").handler("missing", ctx);
  assert.deepEqual(applied, []);
  assert.ok(notices.some((notice) => notice.type === "error" && notice.message.includes('Theme "missing" not found')));
});

test("/theme completes installed theme names", () => {
  assert.deepEqual(
    commands.get("theme").getArgumentCompletions("cl").map((item: any) => item.value),
    ["claude-code-dark"],
  );
  assert.deepEqual(
    commands.get("theme").getArgumentCompletions("to").map((item: any) => item.value),
    ["tomorrow-night"],
  );
  assert.deepEqual(
    commands.get("theme").getArgumentCompletions("l").map((item: any) => item.value),
    ["light"],
  );
});
