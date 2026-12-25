/** Coming in by an invitation's link: one press, and into the space it's to. */
import { Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

export const acceptInviteOptions = options({
  title: opt.text("You've been invited"),
  accept: opt.text("Accept invite"),
});

export type AcceptInviteOptions = ReturnType<typeof acceptInviteOptions.decode>;

export interface AcceptInviteNeeds {
  /** What the address says after the invitation page's own; null where it isn't one's. */
  code: () => string | null;
  /** Uses it, and says what it let them into. */
  accept: (code: string) => Promise<Answered & { thing?: Key | null }>;
  goTo: (space: Key) => void;
}

export function acceptInvite(o: AcceptInviteOptions, n: AcceptInviteNeeds) {
  return { draw: () => <Show when={n.code()} keyed>{(code) => <Accept o={o} n={n} code={code} />}</Show> };
}

function Accept(props: { o: AcceptInviteOptions; n: AcceptInviteNeeds; code: string }) {
  const accepting = useFailure();
  const accept = async () => {
    const out = await props.n.accept(props.code);
    await accepting.attempt(Promise.resolve(out));
    if (out.ok && out.thing != null) props.n.goTo(out.thing);
  };
  return (
    <section class="accept-invite" aria-label={props.o.title}>
      <h1>{props.o.title}</h1>
      <button type="button" class="primary" onClick={() => void accept()}>
        {props.o.accept}
      </button>
      <Failed reason={accepting.failed()} />
    </section>
  );
}
