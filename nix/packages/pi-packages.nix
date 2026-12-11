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
  npmDepsHash = "sha256-vqNpWmNB7DkzfHKSTfUQYMyC9oft7Nyqj4+iE4vl32U=";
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

    # Surface the underlying completion error in the generic failure warning so
    # provider/auth/model issues are diagnosable without reproducing by hand.
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/@oipsanthony/pi-session-title" \
      < ${./../../patches/pi-session-title-error-surface.patch}

    # Retry once when a model returns an empty/invalid title (often reasoning
    # consumed the token budget) with higher maxTokens and thinking off.
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/@oipsanthony/pi-session-title" \
      < ${./../../patches/pi-session-title-empty-retry.patch}

    # pi-lens renders an always-visible below-editor widget header even when
    # there are no diagnostics/files to show. In Pinata's compact UI this
    # leaves a stray "pi-lens" line above the footer/prompt. Hide the widget
    # when clean by default; users can still opt in with widget.hideWhenClean=false.
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/pi-lens" \
      < ${./../../patches/pi-lens-hide-widget-when-clean.patch}

    # Claude Code shows no diagnostics widget in its chrome; findings reach
    # the agent through tool results and turn-end context, invisibly. Match
    # that: do not mount the pi-lens widget at session start by default.
    # Users can opt back in with widget.visible=true in
    # ~/.pi-lens/config.json, or per session with /lens-widget-toggle.
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/pi-lens" \
      < ${./../../patches/pi-lens-hide-widget-by-default.patch}

    # pi-lens publishes a persistent LSP Active/Inactive/Failed footer status.
    # In a harness this is ambient noise; keep diagnostics available via
    # lens_diagnostics instead. Users can opt back in with
    # ui.hideLspStatus=false in ~/.pi-lens/config.json.
    patch -p1 -d "$out/lib/node_modules/pinata-extensions/node_modules/pi-lens" \
      < ${./../../patches/pi-lens-hide-lsp-status-default.patch}
  '';

  meta = {
    description = "Pinned npm dependencies for Pi extensions";
    license = lib.licenses.mit;
  };
}
