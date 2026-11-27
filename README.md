# Piñata 🥧📦

**All your Pi goodies in one immutable crate.**

Piñata is a portable, reproducible Nix flake for Pi. It packages Pi, extensions, local customizations, the Claude-style theme, and runtime configuration without hardcoded user or machine paths.

It works standalone and as an input to a larger flake.

<p align="center">
  <img src="docs/images/pinata-demo.png" alt="Piñata running Pi with startup help, tool cards, and compact footer" width="1000">
</p>

## Quick start

```bash
nix develop
nix run . -- --version
nix run .
```

The default app is the fully configured `pinata` package. The explicit form also works:

```bash
nix run .#pinata
```

## Included

- Pi `1.6.1`
- `@aliou/pi-guardrails` `0.24.0`
- `@narumitw/pi-plan-mode` `0.59.6`
- `pi-free` `2.9.0`
- `pi-mcp-adapter` `5.4.0`
- `pi-memoria` `0.6.0`
- Claude Code UI `1.0.114` plus local privacy-control patches
- Pi permissions `1.1.0` plus the local Shift+Tab shortcut
- Compact footer, ping, and theme-preview extensions
- `claude-code-dark` theme and custom keybindings
- Ripgrep for `pi-memoria` session search

Memory is provided by `pi-memoria`, which uses Node's built-in SQLite support and does not require a daemon or native SQLite addon.

## Compact footer

![Piñata compact footer with permission mode, location, model, context, and token usage](docs/images/pinata-footer.png)

## Runtime state

The wrapper keeps mutable state separate from the immutable Nix package:

```text
${XDG_STATE_HOME:-$HOME/.local/state}/pinata/agent/
```

Override it when needed:

```bash
PINATA_STATE_DIR=/path/to/state nix run . --
```

The legacy `PI_WDIR_STATE_DIR` variable is still accepted for compatibility.

On first launch, existing credentials, sessions, and trust data are linked from the legacy agent directory when present:

```text
${PINATA_LEGACY_AGENT_DIR:-$HOME/.pi/agent}
```

`PI_WDIR_LEGACY_AGENT_DIR` is also accepted for compatibility.

No credentials are copied into the repository or Nix store. Settings, keybindings, model configuration, and MCP configuration are regenerated from `pi/` on each launch, so make persistent configuration changes in this repository rather than in the generated runtime directory.

`pi-memoria` stores its database beneath the runtime agent directory, so memory persists across launches and flake updates.

## Use from another flake

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    pinata = {
      url = "github:YOUR_ORG/pinata";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { nixpkgs, pinata, ... }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs {
        inherit system;
        overlays = [ pinata.overlays.default ];
      };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.pinata ];
      };
    };
}
```

The overlay exposes:

- `pkgs.pinata`
- `pkgs.pinata-core`
- `pkgs.pinata-extension-deps`
- `pkgs.pinata-ui`
- `pkgs.pinata-permissions`

The older `pkgs.pi-wdir*` overlay names remain as compatibility aliases.

Direct package access is also available:

```nix
pinata.packages.${system}.pinata
pinata.apps.${system}.default
```

## Checks and development

```bash
nix flake check
nix build .#pinata --no-link --print-out-paths
nix develop
```

The smoke check launches Pi with an isolated temporary home, verifies version and package resolution, checks generated configuration, and confirms extension flags load.

To update nixpkgs:

```bash
bash scripts/update-nixpkgs.sh
nix flake check
```

Extension versions are intentionally exact pins. Update them in `nix/npm/extensions/package.json`, regenerate `package-lock.json`, and then resolve the new npm dependency hash through a Nix build.

## Repository layout

```text
flake.nix
flake.lock
nix/
  packages/
  npm/
  pi-wrapper.sh
pi/
  settings.json.template
  keybindings.json
  models.json
  mcp.json.template
  mcp-adapter.json
  extensions/
  themes/
patches/
scripts/
source/
  pi-claude-code-ui/
  pi-permissions/
themes/
  claude-code-dark.json
```

The directories under `source/` are pinned Git submodules. Local-only upstream changes are exported under `patches/`, allowing the flake to build from public GitHub revisions on a fresh clone.

## Secrets

Never commit `auth.json`, API keys, session transcripts, trust data, memory databases, or generated caches. Provider credentials belong in the environment or the user's private Pi authentication storage.
