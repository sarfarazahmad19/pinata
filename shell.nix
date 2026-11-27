let
  flake = builtins.getFlake (toString ./.);
  system = builtins.currentSystem;
  pkgs = flake.inputs.nixpkgs.legacyPackages.${system};
  shell = flake.devShells.${system}.default;
in
shell.overrideAttrs (_old: {
  bashInteractive = pkgs.bashInteractive;
})
