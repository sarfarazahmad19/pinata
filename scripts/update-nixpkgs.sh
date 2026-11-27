#!/usr/bin/env bash
set -euo pipefail

# Update only nixpkgs. Extension versions are intentional pins in
# nix/npm/extensions/package.json and the flake input revisions.
nix flake update nixpkgs
