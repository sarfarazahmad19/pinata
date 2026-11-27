/**
 * Claude Code-style model defaults.
 *
 * Pi keeps model selections session-local: `/model` and Ctrl+P record the change
 * in the session history but leave the configured default alone, so the next
 * launch starts from `defaultProvider`/`defaultModel` again. The only built-in
 * way to persist a pick is Ctrl+S inside the `/model` picker.
 *
 * This extension makes a plain selection sticky. It records the pick in its own
 * writable config (`${PI_CODING_AGENT_DIR}/extensions/model-default.json`, seeded
 * from the package and preserved by the launcher's extension overlay) and applies
 * it when the next session starts. Pinata renders `settings.json` from a template
 * on every launch, so the choice has to live outside `settings.json` — nothing
 * here depends on the launcher.
 *
 * Commands:
 *   /persist-model            show status
 *   /persist-model off        stop recording and re-applying picks
 *   /persist-model on         resume, recording the current model
 *   /persist-model reset      forget the saved model (template default wins)
 */

import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type ModelDefaultConfig = {
	/** Record picks and restore the saved model at startup. */
	enabled: boolean;
	/** Saved pick; null until the first selection. */
	provider: string | null;
	model: string | null;
};

type ModelSelectSource = "set" | "cycle" | "restore";

/** `restore` replays a session's own history, it is not a new pick. */
const PERSISTED_SOURCES = new Set<ModelSelectSource>(["set", "cycle"]);

const DEFAULT_CONFIG: ModelDefaultConfig = { enabled: true, provider: null, model: null };

function configPath(): string {
	return join(getAgentDir(), "extensions", "model-default.json");
}

function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Read the config, falling back to defaults for a missing or malformed file. */
export function readConfig(path: string): { config: ModelDefaultConfig; error?: string } {
	let raw: string;
	try {
		raw = readFileSync(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { config: { ...DEFAULT_CONFIG } };
		return { config: { ...DEFAULT_CONFIG }, error: error instanceof Error ? error.message : String(error) };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(stripBom(raw));
	} catch (error) {
		return { config: { ...DEFAULT_CONFIG }, error: error instanceof Error ? error.message : String(error) };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { config: { ...DEFAULT_CONFIG }, error: `${path} does not contain a JSON object` };
	}

	const source = parsed as Record<string, unknown>;
	return {
		config: {
			enabled: parseEnabled(source.enabled),
			provider: typeof source.provider === "string" ? source.provider : null,
			model: typeof source.model === "string" ? source.model : null,
		},
	};
}

/** A hand-edited `"enabled": "off"` should behave like `false`. */
export function parseEnabled(value: unknown): boolean {
	if (typeof value === "boolean") return value;
	if (typeof value === "string") return !["false", "0", "off", "no"].includes(value.trim().toLowerCase());
	return true;
}

/**
 * Write through a temp file + rename so a concurrent reader never sees a partial
 * file. The config is a regular file inside the writable extension overlay, so
 * edits survive launcher upgrades.
 */
export function writeConfig(path: string, config: ModelDefaultConfig): void {
	const tmp = `${path}.${randomUUID()}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
	renameSync(tmp, path);
}

/** An explicit `--model`/`-m` on the command line owns the session's model. */
export function hasCliModelOverride(argv: readonly string[]): boolean {
	for (const arg of argv) {
		if (arg === "--model" || arg === "-m") return true;
		if (arg.startsWith("--model=")) return true;
		if (arg.startsWith("-m") && arg.length > 2) return true;
	}
	return false;
}

function sameModel(model: ExtensionContext["model"], provider: string, id: string): boolean {
	return model?.provider === provider && model.id === id;
}

export default function (pi: ExtensionAPI) {
	// Set while we restore the saved default, so the resulting model_select is
	// not mistaken for a fresh pick (it would notify and rewrite the file).
	let restoring = false;
	/** Last path we saw a malformed config for, to warn once instead of every turn. */
	let warnedAbout: string | undefined;

	const load = (ctx?: ExtensionContext): ModelDefaultConfig => {
		const path = configPath();
		const { config, error } = readConfig(path);
		if (error && warnedAbout !== `${path}:${error}` && ctx?.hasUI) {
			warnedAbout = `${path}:${error}`;
			ctx.ui.notify(`Ignoring unreadable ${path}: ${error}`, "warning");
		}
		return config;
	};

	/** Returns the write error, if any, so callers can decide how loud to be. */
	const save = (config: ModelDefaultConfig): string | undefined => {
		try {
			writeConfig(configPath(), config);
			return undefined;
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
	};

	pi.on("session_start", async (event, ctx) => {
		// Only a fresh launch (not resume/fork/reload) adopts the saved default;
		// those keep the model recorded in the session they restore.
		if (event.reason !== "startup") return;
		if (hasCliModelOverride(process.argv)) return;

		const config = load(ctx);
		if (!config.enabled || !config.provider || !config.model) return;
		if (sameModel(ctx.model, config.provider, config.model)) return;

		const saved = `${config.provider}/${config.model}`;
		const model = ctx.modelRegistry.find(config.provider, config.model);
		if (!model) {
			if (ctx.hasUI) ctx.ui.notify(`Saved default model ${saved} is not available`, "warning");
			return;
		}

		restoring = true;
		try {
			const applied = await pi.setModel(model);
			if (!applied && ctx.hasUI) {
				ctx.ui.notify(`No credentials for saved default model ${saved}`, "warning");
			}
		} finally {
			restoring = false;
		}
	});

	pi.on("model_select", (event, ctx) => {
		if (restoring) return;
		if (!PERSISTED_SOURCES.has(event.source)) return;

		const config = load(ctx);
		if (!config.enabled) return;
		if (config.provider === event.model.provider && config.model === event.model.id) return;

		const error = save({ enabled: config.enabled, provider: event.model.provider, model: event.model.id });
		if (!ctx.hasUI) return;

		if (error) {
			ctx.ui.notify(`Could not save default model to ${configPath()}: ${error}`, "error");
		} else {
			ctx.ui.notify(`Default model set to ${event.model.provider}/${event.model.id}`, "info");
		}
	});

	pi.registerCommand("persist-model", {
		description: "Show, tune, or clear the model that new sessions start with",
		handler: async (args, ctx) => {
			const action = args.trim().toLowerCase();
			const config = load(ctx);
			const current = ctx.model ? { provider: ctx.model.provider, model: ctx.model.id } : undefined;
			let writeError: string | undefined;

			if (action === "off") {
				writeError = save({ ...config, enabled: false });
			} else if (action === "on") {
				writeError = save({ enabled: true, provider: current?.provider ?? config.provider, model: current?.model ?? config.model });
			} else if (action === "reset") {
				writeError = save({ enabled: true, provider: null, model: null });
			} else if (action.length > 0 && action !== "status") {
				ctx.ui.notify("Usage: /persist-model [status|on|off|reset]", "warning");
				return;
			}

			const updated = load(ctx);
			const saved = updated.provider && updated.model ? `${updated.provider}/${updated.model}` : "none";
			ctx.ui.notify(
				[
					`Model persistence: ${updated.enabled ? "on" : "off"}`,
					`Session model: ${current ? `${current.provider}/${current.model}` : "none"}`,
					`Saved default: ${saved}`,
					`Config: ${configPath()}`,
					...(writeError ? [`Write failed: ${writeError}`] : []),
				].join("\n"),
				writeError ? "error" : "info",
			);
		},
	});
}
