/** How somebody is known, as the page above their posts says it. */
import { createComputed } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Client, Key } from "../../client/index.ts";
import { hueOf } from "../../public/common.tsx";
import type { Loaded } from "../../public/space/read.ts";
import { createView, loadedOf } from "../live.ts";
import { pictureOf } from "../people.ts";

/** As `person` has it. */
interface PersonRow {
  key: Key;
  handle: string | null;
  name: string | null;
  about: string | null;
  pictures: readonly { use: string; picture: Key }[];
  details: readonly { label: string; value: string }[];
  both_in: readonly Key[];
  both_know: readonly Key[];
  /** Whether the viewer sees what's on their page. */
  open: boolean;
  /** Whether what's on their page is only for whom they let in. */
  private: boolean;
  i_follow: boolean;
  follows_me: boolean;
  followers: number;
  following: number;
}

/** How the viewer stands to somebody they can follow: they do, they asked to, that person follows them, or neither. */
export type FollowState = "follow" | "back" | "following" | "requested";

export interface Profile {
  id: Key;
  name: string;
  /** Without its sign; empty for somebody who has none. */
  handle: string;
  about: string;
  pronouns: string;
  /** Where their pictures are served. */
  avatar: string | null;
  banner: string | null;
  /** The CSS color of the banner where there's no picture: the one they chose, else one that's always theirs. */
  bannerColor: string;
  chosenColor: string | null;
  /** The communities the viewer is in too, and the friends they both have. */
  bothIn: readonly Key[];
  bothKnow: readonly Key[];
  follow: FollowState;
  isPrivate: boolean;
  followers: number;
  following: number;
}

/** The headings under which someone's details keep what profiles here draw in places of their own. */
export const PRONOUNS = "pronouns";
export const BANNER_COLOR = "banner color";

const COLOR = /^#[0-9a-f]{6}$/i;

export function profileOf(r: PersonRow): Profile {
  const detail = (label: string) => r.details.find((d) => d.label === label)?.value ?? "";
  const picture = (use: string) => pictureOf(r.pictures.find((p) => p.use === use)?.picture);
  const color = detail(BANNER_COLOR);
  const chosenColor = COLOR.test(color) ? color : null;
  return {
    id: r.key, name: r.name ?? "Someone", handle: r.handle ?? "", about: r.about ?? "", pronouns: detail(PRONOUNS),
    avatar: picture("avatar"), banner: picture("banner"), chosenColor, bannerColor: chosenColor ?? `hsl(${String(hueOf(r.key))} 45% 42%)`,
    bothIn: r.both_in, bothKnow: r.both_know,
    follow: r.i_follow ? (r.open ? "following" : "requested") : r.follows_me ? "back" : "follow", isPrivate: r.private, followers: r.followers, following: r.following,
  };
}

/** Somebody's profile, as they're known in a place where one is given; null for somebody the viewer may not see. */
export function createProfile(client: Client, id: () => Key | null, place: () => Key | null = () => null): () => Loaded<Profile | null> {
  const view = createView<PersonRow>(client, () => {
    const person = id();
    const at = place();
    return person === null ? null : { view: "person", args: { person, ...(at === null ? {} : { place: at }) } };
  });
  // One object for one person, so what's drawn of it stays as what it says changes.
  const [held, setHeld] = createStore<{ of: Profile | null }>({ of: null });
  createComputed(() => { const r = view.rows()[0]; setHeld("of", reconcile(r === undefined ? null : profileOf(r), { key: "id" })); });
  return () => loadedOf(view, () => held.of);
}
