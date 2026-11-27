#!/usr/bin/env bash
set -euo pipefail

nix flake check
nix build .#pinata --no-link --print-out-paths
