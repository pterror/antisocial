# The core's source with its backends built: bindings/native (N-API, for the host) and
# bindings/pkg (WebAssembly, speed-optimised), as the core's scripts/build-*.sh lay them out.
{ pkgs, src }:
let
  cargoDeps = pkgs.rustPlatform.importCargoLock { lockFile = src + "/Cargo.lock"; };
  build = name: attrs: pkgs.stdenv.mkDerivation ({
    pname = "antisocial-core-${name}";
    version = "0";
    inherit src cargoDeps;
    nativeBuildInputs = [ pkgs.rustPlatform.cargoSetupHook pkgs.cargo pkgs.rustc ] ++ (attrs.extraInputs or [ ]);
    dontConfigure = true;
  } // builtins.removeAttrs attrs [ "extraInputs" ]);

  native = build "native" {
    buildPhase = "cargo build --offline --release -p antisocial-node";
    installPhase = ''
      mkdir -p $out
      cp target/release/libantisocial_node${pkgs.stdenv.hostPlatform.extensions.sharedLibrary} $out/antisocial.node
    '';
  };

  # wasm-bindgen-cli must be the exact version the core pins (=0.2.129 in crates/antisocial-wasm).
  wasm = build "wasm" {
    extraInputs = [ pkgs.lld pkgs.wasm-bindgen-cli_0_2_129 ];
    CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_LINKER = "wasm-ld";
    buildPhase = "cargo build --offline --release -p antisocial-wasm --target wasm32-unknown-unknown";
    installPhase = ''
      wasm-bindgen --target nodejs --out-dir $out target/wasm32-unknown-unknown/release/antisocial_wasm.wasm
    '';
  };
in
pkgs.runCommand "antisocial-core" { passthru = { inherit native wasm; }; } ''
  cp -r ${src} $out
  chmod -R u+w $out
  rm -rf $out/bindings/native $out/bindings/pkg $out/bindings/pkg-small
  mkdir -p $out/bindings/native
  cp ${native}/antisocial.node $out/bindings/native/
  cp -r ${wasm} $out/bindings/pkg
''
