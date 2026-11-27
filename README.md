# Piñata 🥧📦

**A Claude Code-inspired Pi distribution.**

Piñata is an opinionated Pi distribution with Claude Code’s look and feel—and extra batteries included. It pairs familiar visual language and interaction patterns with planning, permissions, tool use, memory, and session continuity—while keeping Pi itself open and extensible.

A ready-to-run Pi setup for coding, planning, and remembering context.

<p align="center">
  <img src="docs/images/pinata-thinking.png" alt="Piñata showing live thinking, tool progress, and compact footer" width="1000">
</p>

## What’s inside

- Claude-style dark theme with grouped tool cards, syntax-highlighted output, and diff rendering
- Tomorrow Night theme ported from the pre-0.13 default palette
- Compact footer with permission mode, location, model, context, and token usage
- Live thinking display plus spinner and privacy controls
- Piñata startup notification and mascot header
- Shell guardrails, permission modes, and Shift+Tab mode switching
- Plan mode for read-only exploration before implementation
- Mnemopi-powered project memory with automatic turn capture/recall, SQLite FTS5, and no cloud service
- Flexible provider routing, OpenAI-compatible/local providers, and MCP support
- Custom keybindings, `/theme` selection, and lightweight diagnostics

## Quick start

```bash
nix develop
nix run .
```

Check the bundled Pi version:

```bash
nix run . -- --version
```

Launch a specific package explicitly:

```bash
nix run .#pinata
```

Or install the dedicated command without shadowing your existing `pi`:

```bash
nix profile install .#pinata
pinata --version
```

Piñata installs a `pinata` executable, not a replacement `pi` executable.

## Themes

The default theme is `tomorrow-night`. The Claude Code-inspired palette remains available as `claude-code-dark`.

Switch to the Claude Code-inspired theme:

```text
/theme claude-code-dark
```

Or launch with a theme for one session:

```bash
nix run .#pinata -- --use-theme claude-code-dark
```

## Your data

Piñata keeps mutable state separate from the immutable package:

```text
${XDG_STATE_HOME:-$HOME/.local/state}/pinata/agent/
```

Choose another location when needed:

```bash
PINATA_STATE_DIR=/path/to/state nix run . --
```

On first launch, Piñata can link existing credentials, sessions, and trust data from `~/.pi/agent`. Credentials are never copied into the repository or Nix store, and memory persists across launches and updates.

Mnemopi runs as a pinned Bun sidecar under `~/.local/state/pinata/agent/mnemopi/`. Piñata recalls relevant project memory on the first turn and retains captured turns every four user turns. Use `/mnemopi` for stats/consolidation or the `mnemopi_recall`, `mnemopi_remember`, `mnemopi_forget`, and `mnemopi_stats` tools. Set `pinataMnemopi.enabled` to `false` in a project-local `.pi/settings.json` to disable it.

## Use Piñata in your own flake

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

The overlay provides `pkgs.pinata` plus individual package outputs. Direct access is also available:

```nix
pinata.packages.${system}.pinata
pinata.apps.${system}.default
```

## Requirements

- Nix with the `nix-command` and `flakes` experimental features enabled
- One of:
  - `x86_64-linux`
  - `aarch64-linux`
  - `aarch64-darwin`

Node, Pi, extensions, ripgrep, and runtime dependencies are supplied by the flake.

## Development

```bash
nix flake check
nix develop
```

The smoke test launches `pinata` with an isolated home and verifies package resolution, generated configuration, extension loading, and resource-symlink refreshes across updates.
