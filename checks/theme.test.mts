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
let failNextApply = false;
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
      if (failNextApply) {
        failNextApply = false;
        return { success: false, error: "theme rejected" };
      }
      applied.push(name);
      current = name;
      return { success: true };
    },
    async select(_title: string, choices: string[]) {
      return selection ? choices.find((choice) => choice === selection || choice.startsWith(`${selection} `)) : undefined;
    },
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
  await commands.get("theme").handler("light", ctx);
  assert.deepEqual(applied, ["light"]);
  assert.equal(current, "light");
  assert.ok(notices.some((notice) => notice.message === "Theme: light" && notice.type === "success"));
});

test("/theme with no argument opens the selector", async () => {
  current = "dark";
  applied.length = 0;
  selection = "claude-code-dark";
  await commands.get("theme").handler("", ctx);
  selection = undefined;
  assert.deepEqual(applied, ["claude-code-dark"]);
});

test("/theme rejects unknown names", async () => {
  current = "dark";
  applied.length = 0;
  await commands.get("theme").handler("missing", ctx);
  assert.deepEqual(applied, []);
  assert.ok(notices.some((notice) => notice.type === "error" && notice.message.includes('Theme "missing" not found')));
});

test("/theme requires an interactive UI", async () => {
  applied.length = 0;
  await commands.get("theme").handler("light", { ...ctx, hasUI: false });
  assert.deepEqual(applied, []);
  assert.ok(notices.some((notice) => notice.type === "error" && notice.message.includes("interactive UI")));
});

test("/theme reports a failed theme apply", async () => {
  current = "dark";
  applied.length = 0;
  failNextApply = true;
  await commands.get("theme").handler("light", ctx);
  assert.deepEqual(applied, []);
  assert.equal(current, "dark");
  assert.ok(notices.some((notice) => notice.type === "error" && notice.message.includes("theme rejected")));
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
  assert.equal(commands.get("theme").getArgumentCompletions("missing"), null);
});
