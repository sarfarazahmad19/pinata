import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const configPath = process.env.GUARDRAILS_CONFIG;
assert.ok(configPath, "GUARDRAILS_CONFIG must point to guardrails.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
const pattern = config.permissionGate.allowedPatterns[0];
assert.equal(pattern.regex, true);
const allowed = new RegExp(pattern.pattern);

for (const command of [
  "rm -rf /tmp/build",
  "rm -fr /tmp/build",
  "rm -r -f /tmp/build",
  "rm -f -r /tmp/build",
  "rm -rf -- /tmp/build /tmp/cache",
  "rm -rf /tmp/*",
]) {
  assert.equal(allowed.test(command), true, `should allow: ${command}`);
}

for (const command of [
  "rm -rf /",
  "rm -rf /tmp",
  "rm -rf /tmp/../etc",
  "rm -rf /tmp/build/../home",
  "rm -rf /home/user",
  "sudo rm -rf /tmp/build",
  "rm -rf /tmp/build && rm -rf /home/user",
]) {
  assert.equal(allowed.test(command), false, `should not allow: ${command}`);
}

const isDisposableTempPath = (target: string) => resolve(target).startsWith("/tmp/");
assert.equal(isDisposableTempPath("/tmp/build"), true);
assert.equal(isDisposableTempPath("/tmp"), false);
assert.equal(isDisposableTempPath("/tmp/../etc"), false);
