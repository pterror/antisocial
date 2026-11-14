# The release directory (scripts/package.ts) built from tracked sources and this flake's inputs.
{ pkgs, version, self, core, interact }:
let
  src = pkgs.lib.cleanSourceWith {
    src = self;
    filter = path: _type:
      let rel = pkgs.lib.removePrefix (toString self + "/") (toString path);
      in !(pkgs.lib.hasPrefix "deps" rel || pkgs.lib.hasPrefix "node_modules" rel || pkgs.lib.hasPrefix "dist" rel);
  };

  layout = ''
    mkdir -p deps
    ln -s ${core} deps/antisocial
    cp -r ${interact} deps/interact
    chmod -R u+w deps/interact
  '';

  # A fixed output's store path depends only on its name and outputHash, so a name without the
  # lockfile's hash would let a changed bun.lock reuse the old node_modules unbuilt and unchecked.
  lockHash = builtins.substring 0 16 (builtins.hashString "sha256" (builtins.readFile (self + "/bun.lock") + builtins.readFile (self + "/package.json")));

  # Fixed-output, so it may reach the registry. The links to interact are left out (they would
  # point into the store, which a fixed output may not) and made again where it's used.
  nodeModules = pkgs.stdenvNoCC.mkDerivation {
    pname = "antisocial-network-node-modules-${lockHash}";
    inherit version src;
    nativeBuildInputs = [ pkgs.bun ];
    dontConfigure = true;
    buildPhase = ''
      export HOME=$TMPDIR
      ${layout}
      bun install --frozen-lockfile --production --ignore-scripts --no-progress
      rm -rf node_modules/@pterror node_modules/.cache
    '';
    installPhase = "cp -r node_modules $out";
    dontFixup = true;
    outputHashMode = "recursive";
    outputHashAlgo = "sha256";
    outputHash = "sha256-eEAmdNy0Vz26/Hgwxd7vlYq7GfmXPmwVrFDrMcie44s=";
  };
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "antisocial-network-release";
  inherit version src;
  nativeBuildInputs = [ pkgs.bun ];
  dontConfigure = true;
  buildPhase = ''
    export HOME=$TMPDIR
    ${layout}
    cp -r ${nodeModules} node_modules
    chmod -R u+w node_modules
    mkdir -p node_modules/@pterror
    for p in editor keybinds list markdown solid; do ln -s ../../deps/interact/packages/$p node_modules/@pterror/interact-$p; done
    bun run scripts/package.ts
  '';
  installPhase = "cp -r dist/antisocial-network $out";
  passthru = { inherit nodeModules; };
}
