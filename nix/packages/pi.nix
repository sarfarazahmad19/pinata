{
  lib,
  buildNpmPackage,
  nodejs,
  makeWrapper,
  pi-install-src,
}:

buildNpmPackage {
  pname = "pi-coding-agent";
  version = "1.6.1";

  src = pi-install-src;
  npmDepsHash = "sha256-K2GBTypJNxuGVximKRWliFdtGO8S1zNJU80X7NjSDSc=";
  npmDepsFetcherVersion = 2;
  npmFlags = [ "--legacy-peer-deps" ];
  dontNpmBuild = true;

  postInstall = ''
    mkdir -p "$out/bin"
    makeWrapper ${nodejs}/bin/node "$out/bin/pi" \
      --add-flags "$out/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js"
  '';

  meta = {
    description = "Pinned Pi coding agent runtime";
    homepage = "https://github.com/earendil-works/pi";
    license = lib.licenses.mit;
    mainProgram = "pi";
  };
}
