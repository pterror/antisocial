/**
 * A space drawn from its composition. Which modules there are, in what order and with what options,
 * comes from the space's own `composition` prop (or the preset its site names), with the viewer's
 * patch laid over it. Each module's parts go into named regions; nothing here knows any module.
 */
import { createContext } from "preact";
import { useContext, useState } from "preact/hooks";
import { patched, PRESETS, type Composition, type ItemRegion, type ModuleEntry, type ModuleId, type Order, type PresetName, type Region } from "../../src/composition.ts";
import type { Patch } from "../../src/composition.ts";
import { useThing, type Session, type Thing } from "../api.ts";
import { Closed, Show } from "../common.tsx";
import type { Ctx, ItemPart, Links, Me, ModuleDef, SpacePart } from "./ctx.ts";
import { itemModules, Body } from "./items.tsx";
import { noteModules } from "./notes.tsx";
import { placeModules, threadPanel } from "./places.tsx";

const MODULES: { [K in ModuleId]: ModuleDef<Extract<ModuleEntry, { module: K }>> } = {
  ...itemModules,
  ...placeModules,
  ...noteModules,
  thread: { ...itemModules.thread, space: [threadPanel] },
};

/**
 * The definition for an entry. Each definition takes only its own module's entry, which is what
 * `MODULES[e.module]` is keyed by; TypeScript can't carry that correlation through the index.
 */
function defOf(e: ModuleEntry): ModuleDef<ModuleEntry> {
  return MODULES[e.module] as ModuleDef<ModuleEntry>;
}

const REGIONS: Region[] = ["nav", "header", "lead", "items", "trail", "aside"];
const ITEM_REGIONS: ItemRegion[] = ["head", "side", "body", "foot"];

const regionOf = (e: ModuleEntry, part: SpacePart<ModuleEntry>): Region => (e.module === "composer" ? e.region : part.region);
const itemRegionOf = (e: ModuleEntry, part: ItemPart<ModuleEntry>): ItemRegion => (e.module === "reactions" ? e.region : part.region);

/** The composition a viewer sees for a space: its own, or its site's preset, with the viewer's patch over it. */
export function compositionOf(space: Thing, preset: PresetName, patch: Patch | null): Composition {
  const look = space.typed?.kind === "place" || space.typed?.kind === "being" ? space.typed.look : null;
  const base: Composition = look?.composition?.value ?? PRESETS[preset];
  return patch === null ? base : patched(base, patch);
}

export interface SpaceProps {
  s: Session;
  me: Me;
  space: Thing;
  composition: Composition;
  sub: string | null;
  focus: string | null;
  links: Links;
}

export function Space(props: SpaceProps) {
  const { composition } = props;
  const firstSort = composition.modules.find((m) => m.module === "sort");
  const [order, setOrder] = useState<Order>(firstSort?.module === "sort" ? (firstSort.choices[0] ?? "newest") : "newest");
  const [panel, setPanel] = useState<string | null>(null);
  const entry = <K extends ModuleId>(id: K) => composition.modules.find((m): m is Extract<ModuleEntry, { module: K }> => m.module === id);
  const base: Omit<Ctx, "target" | "Item"> = { s: props.s, me: props.me, space: props.space, sub: props.sub, focus: props.focus, composition, links: props.links, order, setOrder, panel, setPanel, entry };
  let targetId: string | null = props.space.id;
  for (const e of composition.modules) {
    const pick = defOf(e).target;
    if (pick) {
      targetId = pick(base, e);
      break;
    }
  }
  const target = useThing(props.s, targetId === props.space.id ? null : targetId, 3);
  const resolved = targetId === null ? null : targetId === props.space.id ? props.space : target.state === "ready" ? target.value : null;
  const ctx: Ctx = { ...base, target: resolved, Item: ItemInSpace };
  if (targetId !== null && targetId !== props.space.id && target.state !== "ready") return <Show load={target}>{() => null}</Show>;
  if (resolved !== null && !resolved.held) return <Closed what="space" />;

  const parts = new Map<Region, { key: string; node: preact.JSX.Element }[]>();
  composition.modules.forEach((e, i) => {
    for (const [j, part] of (defOf(e).space ?? []).entries()) {
      const r = regionOf(e, part);
      const list = parts.get(r) ?? [];
      list.push({ key: `${String(i)}.${String(j)}`, node: <part.Part ctx={ctx} o={e} /> });
      parts.set(r, list);
    }
  });
  const region = (r: Region) => {
    const list = parts.get(r);
    if (!list) return null;

    return (
      <div key={r} class={`space-${r}`} data-region={r}>
        {list.map((p) => (
          <Slot key={p.key}>{p.node}</Slot>
        ))}
      </div>
    );
  };
  return (
    <SpaceCtx.Provider value={ctx}>
    <div class="space" data-composition={composition.preset} data-kind={props.space.kind} data-modules={composition.modules.map((m) => m.module).join(" ")}>
      {region("nav")}
      <main class="space-main">
        {REGIONS.filter((r) => r !== "nav" && r !== "aside").map((r) => region(r))}
      </main>
      {region("aside")}
    </div>
    </SpaceCtx.Provider>
  );
}

function Slot(props: { children: preact.JSX.Element }) {
  return props.children;
}


const SpaceCtx = createContext<Ctx | null>(null);

/** `Ctx.Item`: one component for every space, so items keep their state across renders; the space comes from context. */
function ItemInSpace(props: { item: Thing; depth: number }) {
  const ctx = useContext(SpaceCtx);
  return ctx === null ? <></> : <ItemView ctx={ctx} item={props.item} depth={props.depth} />;
}

function ItemView(props: { ctx: Ctx; item: Thing; depth: number }) {
  const { ctx, item, depth } = props;
  const byRegion = new Map<ItemRegion, preact.JSX.Element[]>();
  ctx.composition.modules.forEach((e, i) => {
    for (const [j, part] of (defOf(e).item ?? []).entries()) {
      const r = itemRegionOf(e, part);
      const list = byRegion.get(r) ?? [];
      list.push(<part.Part key={`${String(i)}.${String(j)}`} ctx={ctx} o={e} item={item} depth={depth} />);
      byRegion.set(r, list);
    }
  });
  const body = byRegion.get("body") ?? [];
  return (
    <article class="item" data-kind={item.kind} data-id={item.id} data-depth={depth} data-state={ctx.focus === item.id ? "focused" : undefined}>
      {ITEM_REGIONS.map((r) =>
        r === "body" ? (
          <div key={r} class="item-body">
            <Body ctx={ctx} item={item} />
            {body}
          </div>
        ) : byRegion.has(r) ? (
          <div key={r} class={`item-${r}`}>
            {byRegion.get(r)}
          </div>
        ) : null,
      )}
    </article>
  );
}
