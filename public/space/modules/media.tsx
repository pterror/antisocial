/** An item's attached image. */
import { textOf, type Thing } from "../../things.ts";

export interface MediaNeeds {
  /** Where the bytes of a thing's blob prop are served. */
  blob: (item: string, prop: string) => string;
  /** What double-clicking the image does to its item, if anything. */
  activate: ((item: Thing) => void) | null;
}

export function media(_o: unknown, n: MediaNeeds) {
  return { item: [{ region: "body" as const, draw: (item: Thing) => <Media n={n} item={item} /> }] };
}

function Media(props: { n: MediaNeeds; item: Thing }) {
  const image = props.item.typed?.kind === "message" ? props.item.typed.image : null;
  if (image === null) return null;
  const { activate } = props.n;
  return <img class="media-image" src={props.n.blob(props.item.id, "image")} alt={textOf(props.item)} onDblClick={activate === null ? undefined : () => { activate(props.item); }} />;
}
