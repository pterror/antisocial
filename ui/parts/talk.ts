/** The conversation between the viewer and one other person, which there is one of, whoever starts it. */
import type { Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import type { App } from "../compose.tsx";

/** Goes to it, starting it if they had none; with `text`, saying that there first. */
export const talkTo = (app: App) => async (person: Key, text?: string): Promise<Answered> => {
  const talk = await app.act("converse", { with: [person] });
  if (!talk.ok) return talk;
  if (talk.thing == null) return { ok: false, reason: "The server didn't say where that is." };
  if (text !== undefined) {
    const said = await app.act("say", { place: talk.thing, text });
    if (!said.ok) return said;
  }
  app.open.set(null);
  app.go(app.links.at(app.me, talk.thing));
  return { ok: true };
};
