/** Acts that come to one thing for whoever does them, as a post and its pictures are: sent together, and given back together should it not be taken. */
import { createSignal, onCleanup } from "solid-js";
import { newKey, type ActOptions, type Client, type Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { answered, shared, type App } from "../compose.tsx";

/** What the acts carry, for giving back what they'd have come to. */
export interface SentNote {
  /** Which acts belong together. */
  sent: string;
  /** What it is, to start a sentence with: "Your post in “general”". */
  what: string;
}

type Done = Answered & { thing?: Key | null };

/** Takes something back that hasn't been sent, while that can be; null when it can't. */
export const takingBack = shared((app): ((thing: Key) => (() => void) | null) => {
  const [waits, setWaits] = createSignal(0);
  const again = () => { setWaits((x) => x + 1); };
  onCleanup(app.client.onWaiting(again));
  onCleanup(app.client.onStatus(again));
  return (thing) => {
    waits();
    return app.client.isUnsent(thing) ? () => { app.client.discard(thing); } : null;
  };
});

export interface Together {
  act: (act: string, args: Parameters<App["act"]>[1], o?: Pick<ActOptions, "whole">) => Promise<Done>;
  /**
   * What came of it, by the last of its acts, which is about all the others. Without a connection
   * it's done as far as can be told: it's shown, and kept until it's sent. If it's refused while
   * somebody waits for this, it's theirs to say and to give back; otherwise it's kept for that.
   */
  outcome: (last: Promise<Answered>) => Promise<Answered>;
}

/** Settled once there's no connection to be answered by. */
const away = (client: Client): { is: Promise<{ ok: true }>; stop: () => void } => {
  let stop: () => void = () => undefined;
  const is = new Promise<{ ok: true }>((yes) => {
    // Later than what's known to be wrong without asking.
    const look = () => { if (client.status !== "live") setTimeout(() => { yes({ ok: true }); }, 0); };
    stop = client.onStatus(look);
    look();
  });
  return { is, stop };
};

export async function orAway(client: Client, last: Promise<Answered>): Promise<Answered> {
  const gone = away(client);
  try {
    return await Promise.race([last, gone.is]);
  } finally {
    gone.stop();
  }
}

export function together(app: App, what: string): Together {
  const note: SentNote = { sent: newKey(), what };
  const requests: string[] = [];
  return {
    act: (act, args, o = {}) => {
      const a = app.client.act(act, args, { ...o, note: { ...note } });
      requests.push(a.request);
      return answered(a);
    },
    outcome: async (last) => {
      const out = await orAway(app.client, last);
      if (!out.ok) app.client.letGo(requests);
      return out;
    },
  };
}
