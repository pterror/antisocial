/**
 * Several pictures and videos of one item, one at a time: swiped or scrolled sideways, stepped by the
 * arrows beside them or the arrow keys, with dots under them and a count over them where the options
 * say. All take the first one's shape, held between the options' narrowest and widest, as a photo
 * site crops an album to its first picture. It arranges what `attachments` draws; it draws nothing
 * of its own in an item.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { opt, options, type Obj } from "../options.ts";

export const carouselOptions = options({
  dots: opt.bool(true),
  /** "2/5" over the slides. */
  counter: opt.bool(false),
  /** The narrowest and widest shapes the first slide gives the set, as `w/h`. */
  narrowest: opt.text("4/5"),
  widest: opt.text("1.91/1"),
  /** The shape of a set whose first slide declares none. */
  shape: opt.text("1/1"),
});

export type CarouselOptions = ReturnType<typeof carouselOptions.decode>;
export const decodeCarousel = (o: Obj): CarouselOptions => carouselOptions.decode(o);

/** One picture or video: the shape `attachments` hands an arrangement. */
export interface CarouselSlide {
  key: string;
  width: number | null;
  height: number | null;
  video: boolean;
  view: () => JSX.Element;
}

export interface CarouselNeeds {
  /** Whether motion should be left out now: steps jump rather than slide. */
  still: () => boolean;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** `w/h` as a number, or null where it isn't one. */
export function ratioOf(text: string): number | null {
  const [w, h] = text.split("/").map(Number);
  const r = h === undefined ? w : w !== undefined ? w / h : undefined;
  return r !== undefined && Number.isFinite(r) && r > 0 ? r : null;
}

/** The set's shape (width over height): its first slide's, held within the options' bounds. */
export function shapeOf(o: CarouselOptions, first: { width: number | null; height: number | null } | undefined): number {
  const own = first?.width != null && first.height != null ? first.width / first.height : ratioOf(o.shape) ?? 1;
  return Math.min(ratioOf(o.widest) ?? Infinity, Math.max(ratioOf(o.narrowest) ?? 0, own));
}

export function carousel(o: CarouselOptions, n: CarouselNeeds) {
  return { arrange: (slides: readonly CarouselSlide[]): JSX.Element => <Carousel o={o} n={n} slides={slides} /> };
}

function Carousel(props: { o: CarouselOptions; n: CarouselNeeds; slides: readonly CarouselSlide[] }) {
  const { o, n } = props;
  const [at, setAt] = createSignal(0);
  let track!: HTMLDivElement;
  const last = () => props.slides.length - 1;
  const go = (i: number) => {
    const to = Math.min(Math.max(0, i), last());
    setAt(to);
    track.scrollTo({ left: to * track.clientWidth, behavior: n.still() ? "instant" : "smooth" });
  };
  const many = () => props.slides.length > 1;
  return (
    <div
      class="carousel"
      role="region"
      aria-roledescription="carousel"
      aria-label={`${String(props.slides.length)} ${props.slides.length === 1 ? "item" : "items"}`}
      data-count={props.slides.length}
      style={{ "--carousel-shape": String(shapeOf(o, props.slides[0])) }}
      onKeyDown={(e) => {
        if (!many() || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        e.preventDefault();
        e.stopPropagation();
        go(at() + (e.key === "ArrowRight" ? 1 : -1));
      }}
    >
      <div
        ref={track}
        class="carousel-track"
        tabIndex={0}
        onScroll={() => {
          if (track.clientWidth > 0) setAt(Math.round(track.scrollLeft / track.clientWidth));
        }}
      >
        <For each={props.slides}>
          {(s, i) => (
            <div class="carousel-slide" role="group" aria-roledescription="slide" aria-label={`${String(i() + 1)} of ${String(props.slides.length)}`} data-current={i() === at() ? "" : undefined} data-video={s.video ? "" : undefined}>
              {s.view()}
            </div>
          )}
        </For>
      </div>
      <Show when={many()}>
        <Show when={at() > 0}>
          <button type="button" class="carousel-step" data-step="previous" onClick={() => { go(at() - 1); }}>
            {n.icon("chevron-left", "Go back")}
          </button>
        </Show>
        <Show when={at() < last()}>
          <button type="button" class="carousel-step" data-step="next" onClick={() => { go(at() + 1); }}>
            {n.icon("chevron-right", "Next")}
          </button>
        </Show>
        <Show when={o.counter}>
          <span class="carousel-counter" aria-hidden="true">
            {at() + 1}/{props.slides.length}
          </span>
        </Show>
        <Show when={o.dots}>
          <span class="carousel-dots" aria-hidden="true">
            <For each={props.slides}>{(_, i) => <span class="carousel-dot" data-current={i() === at() ? "" : undefined} />}</For>
          </span>
        </Show>
      </Show>
    </div>
  );
}
