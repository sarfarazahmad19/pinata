/**
 * Minimal test extension to verify extension loading works.
 * Usage: /ping
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("ping", {
    description: "Test if extensions are loading",
    handler: async (_args: string, ctx: ExtensionContext) => {
      ctx.ui.notify("pong! 🏓", "info");
    },
  });
}
