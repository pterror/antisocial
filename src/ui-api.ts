/**
 * The version of the HTTP API between the UI and its server, kept the way the relay protocol's is
 * (src/protocol.ts): the UI names the version it speaks on every request (`api` in the query, since
 * an EventSource or an <img> can't set headers; none means 1), and a server that doesn't speak it
 * answers 426 with the range it does, so the UI can take the build the server now serves.
 */
/** 2 added `/api/signal`, `/api/signals`, the `unreads` projection and `signal` events, none of which a page speaking 1 asks for. */
export const UI_API = { speaks: 2, oldest: 1 } as const;

export const UPDATE_REQUIRED = 426;
