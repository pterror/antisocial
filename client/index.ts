/** The client of a world: no screen, no framework. `README.md` says how to use it. */
export { Client, newKey, type Act, type ClientOptions, type Draft, type Opened, type Outcome, type Said, type Unstored, type Watcher } from "./client.ts";
export type { Socket, Status } from "./connection.ts";
export type { Expect } from "./expected.ts";
export * from "./protocol.ts";
export { browserStore, memoryStore, type Queued, type Store } from "./store.ts";
export { placeLine, Timeline, type Line } from "./timeline.ts";
export { marked, type Expected, type Fields } from "./view.ts";
