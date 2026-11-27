{
  lib,
  buildNpmPackage,
  pi-ui-src,
  pi-ui-patches,
}:

buildNpmPackage {
  pname = "pi-claude-code-ui";
  version = "1.0.114";

  src = pi-ui-src;
  patches = pi-ui-patches;
  npmDepsHash = "sha256-MMFwSogdieVIbIpzScV886dreevWSuNwxpxhvmVm+OE=";
  npmInstallFlags = [ "--omit=dev" ];
  dontNpmBuild = true;

  meta = {
    description = "Claude Code style UI for Pi";
    homepage = "https://github.com/FammasMaz/pi-cc-tools";
    license = lib.licenses.mit;
  };
}
