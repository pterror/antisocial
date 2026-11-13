/** An item's attached image. */
import { paths, textOf, type Session, type Thing } from "../../api.ts";

export interface MediaNeeds {
  s: Session;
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
  return <img class="media-image" src={paths.blob(props.n.s, props.item.id, "image")} alt={textOf(props.item)} onDblClick={activate === null ? undefined : () => { activate(props.item); }} />;
}
