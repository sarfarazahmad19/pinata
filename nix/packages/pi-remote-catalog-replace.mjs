/**
 * Make Pi's remote model catalog authoritative instead of additive.
 *
 * Upstream Pi merges the pi.dev catalog into the models compiled into the
 * release (`mergeModels(builtin, dynamic)`, keyed by model type + id). A model
 * that exists in the bundled snapshot but was dropped upstream can therefore
 * never disappear: every refresh only adds or overrides entries, so users keep
 * seeing (and can select) dead models such as `opencode-go/hungerg-free`.
 *
 * This rewrites `withRemoteCatalog()` so a catalog Pi actually accepted
 * replaces the built-in list, while every case that yields no accepted catalog
 * still falls back to the bundled models:
 *   - no catalog yet, or the provider answers 404/501 -> nothing to restore
 *   - a catalog older than the bundled snapshot -> filtered out by `isNewer()`
 *   - a transient failure -> the cached catalog is kept, else the bundled list
 *
 * Pi ships this module only as a minified single-line bundle chunk (a unified
 * diff would embed the 1.4 MB line), so the rewrite matches the expression
 * literally and fails the build when upstream changes it.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OLD =
	'getModels:()=>mergeModels(provider.getModels(),dynamicModels.filter(model=>isModelType(model,"chat"))),getAllModels:()=>mergeModels(provider.getAllModels?.()??provider.getModels(),dynamicModels),';

const NEW =
	'getModels:()=>dynamicModels.length>0?dynamicModels.filter(model=>isModelType(model,"chat")):provider.getModels(),getAllModels:()=>dynamicModels.length>0?dynamicModels:provider.getAllModels?.()??provider.getModels(),';

const packageRoot = process.argv[2];
if (!packageRoot) {
	console.error("usage: pi-remote-catalog-replace.mjs <pi-package-root>");
	process.exit(1);
}

const chunksDir = join(packageRoot, "dist", "bundle", "chunks");
const chunks = readdirSync(chunksDir)
	.filter((entry) => entry.endsWith(".js"))
	.map((entry) => ({ path: join(chunksDir, entry), source: readFileSync(join(chunksDir, entry), "utf8") }));

const matches = chunks.filter((chunk) => chunk.source.includes(OLD));
if (matches.length !== 1) {
	console.error(
		`pi-remote-catalog-replace: expected exactly one bundle chunk defining the remote catalog merge, found ${matches.length}. ` +
			"Upstream pi changed; re-derive the replacement expression from dist/core/remote-catalog-provider.js.",
	);
	process.exit(1);
}

const [target] = matches;
target.source = target.source.replace(OLD, NEW);

if (!target.source.includes(NEW)) {
	console.error(`pi-remote-catalog-replace: rewrite did not apply in ${target.path}`);
	process.exit(1);
}

// A leftover additive merge would mean another call site kept the old behaviour
// and the fix would only be partial.
const additive = chunks.filter((chunk) => chunk.source.includes("mergeModels(provider.getModels()"));
if (additive.length > 0) {
	console.error(`pi-remote-catalog-replace: additive merge still present in ${additive.map((c) => c.path).join(", ")}`);
	process.exit(1);
}

writeFileSync(target.path, target.source);
console.error(`pi-remote-catalog-replace: exposed the accepted remote catalog in ${target.path}`);
