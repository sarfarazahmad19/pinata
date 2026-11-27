{
  lib,
  buildNpmPackage,
  patch,
  extensions-npm-src,
}:

buildNpmPackage {
  pname = "pinata-extensions";
  version = "1.0.0";

  src = extensions-npm-src;
  npmDepsHash = "sha256-P+36ON3i/Gc9LM6bJK13Ny6mUaT2X36IIdF1pBKSlWU=";
  npmFlags = [ "--legacy-peer-deps" ];
  npmInstallFlags = [ "--omit=dev" ];
  dontNpmBuild = true;
  dontNpmPrune = true;

  nativeBuildInputs = [ patch ];

  postInstall = ''
    # pi-session-title 0.3.5 calls pi-ai's compat `complete()` without the Pi
    # session id, so session-aware providers reject the request. OpenCode
    # answers 400 MissingSessionID, which the extension reports only as
    # "Automatic session title generation failed."
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/@oipsanthony/pi-session-title" \
      < ${./../../patches/pi-session-title-session-id.patch}

    # pi-free registers custom API ids such as `opencode-dynamic`; compat
    # `complete()` only dispatches pi-ai built-ins. Use Pi's provider-aware
    # `ModelRegistry.streamSimple()` when the extension has one.
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/@oipsanthony/pi-session-title" \
      < ${./../../patches/pi-session-title-provider-stream.patch}
  '';

  meta = {
    description = "Pinned npm dependencies for Pi extensions";
    license = lib.licenses.mit;
  };
}
