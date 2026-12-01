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

    # Give the packaged Pi a Pinata-facing app identity. Pi derives APP_NAME,
    # env var prefixes, debug log name, and resume command from piConfig.name.
    package_json="$out/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules/@earendil-works/pi-coding-agent/package.json"
    ${nodejs}/bin/node -e '
      const fs = require("fs");
      const p = process.argv[1];
      const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
      pkg.piConfig = { ...(pkg.piConfig || {}), name: "pinata" };
      fs.writeFileSync(p, JSON.stringify(pkg, null, "\t") + "\n");
    ' "$package_json"
  '';

  meta = {
    description = "Pinned Pi coding agent runtime";
    homepage = "https://github.com/earendil-works/pi";
    license = lib.licenses.mit;
    mainProgram = "pi";
  };
}
