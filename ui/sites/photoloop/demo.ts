/** Photoloop's part of the demo world: photos, an album, stories and a highlight. */
import { newKey, type Key } from "../../../client/index.ts";
import { DAY, HOUR, picture, svgFile, type Demoing, type Person } from "../../demoing.ts";

type Shape = Parameters<typeof picture>[1];

export default async function photoloop({ people: { tomek, dae }, act, make, say, media }: Demoing): Promise<Record<string, Key>> {
  const drawing = (p: Person, hue: number, shape: Shape, name: string, alt?: string) => media(p, svgFile(picture(hue, shape), name), { width: 400, height: 400, ...(alt === undefined ? {} : { alt }) });
  const post = async (p: Person, minutesAgo: number, hue: number, shape: Shape, caption: string) => say(p, p.key, minutesAgo, caption, { with: [await drawing(p, hue, shape, "photo.svg")] });

  // Oldest first, since a feed is in the order things came.
  const heronStudy = await post(dae, 2 * DAY, 200, "leaf", "heron study (it's a leaf. it was meant to be a heron) #day317");
  const pondPhoto = await post(tomek, 2 * DAY - 60, 140, "drop", "pond, 6am. the frogs were asleep");
  const sunset = await post(dae, DAY, 30, "circle", "sunset over the reservoir, from the bus");
  const pages: [number, Shape, string][] = [[95, "leaf", "page one: a leaf"], [190, "drop", "page two: a pond, from above"], [330, "circle", "page three: the sun, or a frog's eye"]];
  const drawn = await Promise.all(pages.map(([hue, shape, alt], i) => drawing(dae, hue, shape, `page-${String(i + 1)}.svg`, alt)));
  const album = await say(dae, dae.key, 6 * HOUR, "sketchbook dump, three pages from the bus 🖍️", { with: drawn });

  /** Kept in a list of theirs, and up on their page until a day after it was made. */
  const story = async (p: Person, kept: Key, minutesAgo: number, text: string, hue: number, shape: Shape) => {
    const thing = await say(p, kept, minutesAgo, text, { with: [await drawing(p, hue, shape, "story.svg")] });
    await act(p, "put", { thing, place: p.key, quiet: true, until: new Date(Date.now() + (DAY - minutesAgo) * 60_000).toISOString() });
    return thing;
  };
  const storiesOf = (p: Person) => make(p, "create_list", { name: "Stories", style: "stories", open: false });
  const [daes, tomeks] = [await storiesOf(dae), await storiesOf(tomek)];
  await story(dae, daes, 2 * HOUR, "drawing outside today ☀️ my hands are cold", 45, "leaf");
  const loud = await story(tomek, tomeks, 9 * HOUR, "the pond is SO loud at night", 220, "drop");
  await story(tomek, tomeks, 3 * HOUR, "frog count: 7 and rising", 150, "circle");
  const ponds = newKey();
  await act(tomek, "create_list", { key: ponds, name: "ponds 🐸", style: "highlight", open: false, place: tomek.key });
  await act(tomek, "put", { thing: loud, place: ponds });
  return { heronStudy, pondPhoto, sunset, album, pondsHighlight: ponds };
}
