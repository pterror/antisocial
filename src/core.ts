/**
 * The antisocial core (`~/git/exoplace/antisocial`), through its typed wrapper only. The path is
 * mapped in tsconfig.json; nothing here reaches past `bindings/index.ts`.
 */
export { World, type Identity, type Proof, type Signal, type State } from "antisocial/index.ts";
