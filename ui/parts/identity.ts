/** Saving how the viewer is known: each field of their profile by the act that says it. */
import type { Answered } from "../../public/failure.tsx";
import type { App } from "../compose.tsx";
import type { Field } from "../identity.tsx";
import { BANNER_COLOR, PRONOUNS } from "./profiles.ts";

export const saveIdentity = (app: App): ((field: Field, value: string) => Promise<Answered>) => {
  const detail = (label: string, value: string) => app.act("set_detail", { thing: app.me, label, value: value === "" ? null : value });
  const SAVE: Record<Field, (value: string) => Promise<Answered>> = {
    name: (name) => app.act("rename", { thing: app.me, name }),
    handle: (name) => app.act("take_handle", { name, thing: app.me }),
    pronouns: (value) => detail(PRONOUNS, value),
    about: (text) => app.act("change", { thing: app.me, text }),
    banner: (value) => detail(BANNER_COLOR, value),
  };
  return (field, value) => SAVE[field](value);
};
