import assert from "node:assert/strict";
import test from "node:test";

const extensionPath = process.env.COMPOSER_BORDER_EXTENSION;
assert.ok(extensionPath, "COMPOSER_BORDER_EXTENSION must point to the extension");
const extension = await import(extensionPath);

const { dimBorderColor, dimColor, FaintComposerEditor } = extension;

test("dark appearance pulls the border toward white for a brighter look", () => {
	const out = dimColor({ kind: "rgb", r: 102, g: 102, b: 102 }, "dark", 0.5)!;
	assert.ok(out.r > 102 && out.g > 102 && out.b > 102, `expected brighter, got ${JSON.stringify(out)}`);
});

test("light appearance also pulls the border toward white", () => {
	const out = dimColor({ kind: "rgb", r: 60, g: 60, b: 60 }, "light", 0.5)!;
	assert.ok(out.r > 60 && out.g > 60 && out.b > 60, `expected brighter, got ${JSON.stringify(out)}`);
});

test("dimming keeps the theme's hue ordering", () => {
	const out = dimColor({ kind: "rgb", r: 200, g: 120, b: 80 }, "dark", 0.4)!;
	assert.ok(out.r > out.g && out.g > out.b, `hue collapsed: ${JSON.stringify(out)}`);
});

test("oklch colors convert to sRGB before dimming", () => {
	const out = dimColor({ kind: "oklch", l: 0.3, c: 0, h: 0 }, "dark", 0.5)!;
	for (const channel of [out.r, out.g, out.b]) {
		assert.ok(Number.isInteger(channel) && channel >= 0 && channel <= 255, `bad channel ${channel}`);
	}
	assert.ok(out.r > 0 && out.r < 200, `expected a grey, got ${JSON.stringify(out)}`);
});

test("unknown color shapes leave the border untouched", () => {
	assert.equal(dimColor({ kind: "nonsense" }, "dark", 0.5), undefined);
	assert.equal(dimBorderColor({ colors: {}, appearance: "dark" })("x"), "x");
});

test("border color emits a 24-bit escape for the dimmed color", () => {
	const paint = dimBorderColor({ colors: { borderMuted: { kind: "rgb", r: 102, g: 102, b: 102 } }, appearance: "dark" });
	const painted = paint("----");
	assert.match(painted, /^\x1b\[38;2;\d+;\d+;\d+m----\x1b\[39m$/);
	const channels = painted.slice(7, painted.indexOf("m")).split(";").map(Number);
	assert.ok(channels.slice(1).every((channel) => channel > 102), `not brightened: ${painted}`);
});

const stubTui = { requestRender: () => {}, terminal: { rows: 40 } };
const stubKeybindings = {};
const darkTheme = { colors: { borderMuted: { kind: "rgb", r: 102, g: 102, b: 102 } }, appearance: "dark" };
const lightTheme = { colors: { borderMuted: { kind: "rgb", r: 60, g: 60, b: 60 } }, appearance: "light" };

function makeEditor(theme: any) {
	return new FaintComposerEditor(stubTui, { borderColor: (text: string) => text }, stubKeybindings, () => theme);
}

test("the editor paints both rules faint and keeps the working line off the border", () => {
	const editor = makeEditor(darkTheme);
	assert.equal(editor.embedWorkingStatus, false, "working line should render as its own row");

	for (const rule of [editor.renderTopBorder(8, 0), editor.renderBottomBorder(8, 0)]) {
		assert.match(rule, /\x1b\[38;2;\d+;\d+;\d+m/, `rule not painted: ${JSON.stringify(rule)}`);
		assert.ok(rule.replace(/\x1b\[[0-9;]*m/g, "").startsWith("────────"), `rule text lost: ${JSON.stringify(rule)}`);
	}
});

test("the rule follows the theme live, without re-registering", () => {
	let theme: any = darkTheme;
	const editor = new FaintComposerEditor(stubTui, { borderColor: (text: string) => text }, stubKeybindings, () => theme);
	const asDark = editor.renderTopBorder(8, 0);

	theme = lightTheme;
	const asLight = editor.renderTopBorder(8, 0);

	const channels = (rule: string) => rule.slice(7, rule.indexOf("m")).split(";").map(Number).slice(1);
	const darkChannels = channels(asDark);
	const lightChannels = channels(asLight);
	assert.notDeepEqual(lightChannels, darkChannels, "border should follow theme changes");
	assert.ok(
		darkChannels[0] > lightChannels[0],
		`darker base brightened less than lighter? dark=${darkChannels} light=${lightChannels}`,
	);
});

test("session_start installs the faint composer editor", async () => {
	const handlers = new Map<string, Array<(event: unknown, ctx: any) => unknown>>();
	extension.default({
		on(event: string, handler: any) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
	} as any);

	let installed: any;
	const ctx = {
		hasUI: true,
		ui: {
			theme: darkTheme,
			setEditorComponent: (factory: any) => {
				installed = factory;
			},
		},
	};
	for (const handler of handlers.get("session_start") ?? []) await handler({}, ctx);

	assert.equal(typeof installed, "function", "session_start must install an editor factory");
	const editor = installed(stubTui, { borderColor: (text: string) => text }, stubKeybindings);
	assert.ok(editor instanceof FaintComposerEditor);
	assert.match(editor.renderTopBorder(8, 0), /\x1b\[38;2;\d+;\d+;\d+m/);
});

test("session_start does nothing without a TUI", async () => {
	const handlers = new Map<string, Array<(event: unknown, ctx: any) => unknown>>();
	extension.default({
		on(event: string, handler: any) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
	} as any);

	let called = false;
	const ctx = { hasUI: false, ui: { setEditorComponent: () => { called = true; } } };
	for (const handler of handlers.get("session_start") ?? []) await handler({}, ctx);
	assert.equal(called, false);
});
