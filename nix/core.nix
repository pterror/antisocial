# The core's source with its backends built: bindings/native (N-API, for `pkgs`' host platform,
# cross-compiled when that differs from the build platform) and bindings/pkg (WebAssembly,
# speed-optimised, the same on every platform), as the core's scripts/build-*.sh lay them out.
{ pkgs, buildPkgs ? pkgs, src }:
let
  build = p: name: attrs: p.stdenv.mkDerivation ({
    pname = "antisocial-core-${name}";
    version = "0";
    inherit src;
    cargoDeps = p.rustPlatform.importCargoLock { lockFile = src + "/Cargo.lock"; };
    nativeBuildInputs = [ p.rustPlatform.cargoSetupHook p.cargo p.rustc ] ++ (attrs.extraInputs or [ ]);
    dontConfigure = true;
  } // builtins.removeAttrs attrs [ "extraInputs" ]);

  target = pkgs.stdenv.hostPlatform.rust.rustcTarget;
  # buildRustPackage gives build scripts the build platform's compiler and the crate the target's.
  native = pkgs.rustPlatform.buildRustPackage {
    pname = "antisocial-core-native";
    version = "0";
    inherit src;
    cargoLock.lockFile = src + "/Cargo.lock";
    cargoBuildFlags = [ "-p" "antisocial-node" ];
    doCheck = false;
    installPhase = ''
      mkdir -p $out
      cp target/${target}/release/libantisocial_node${pkgs.stdenv.hostPlatform.extensions.sharedLibrary} $out/antisocial.node
    '';
  };

  # wasm-bindgen-cli must be the exact version the core pins (=0.2.129 in crates/antisocial-wasm).
  wasm = build buildPkgs "wasm" {
    extraInputs = [ buildPkgs.lld buildPkgs.wasm-bindgen-cli_0_2_129 ];
    CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_LINKER = "wasm-ld";
    buildPhase = "cargo build --offline --release -p antisocial-wasm --target wasm32-unknown-unknown";
    installPhase = ''
      wasm-bindgen --target nodejs --out-dir $out target/wasm32-unknown-unknown/release/antisocial_wasm.wasm
    '';
  };
in
buildPkgs.runCommand "antisocial-core-${target}" { passthru = { inherit native wasm; }; } ''
  cp -r ${src} $out
  chmod -R u+w $out
  rm -rf $out/bindings/native $out/bindings/pkg $out/bindings/pkg-small
  mkdir -p $out/bindings/native
  cp ${native}/antisocial.node $out/bindings/native/
  cp -r ${wasm} $out/bindings/pkg
''
