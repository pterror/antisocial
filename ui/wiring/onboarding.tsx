import { createMemo } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { createView } from "../live.ts";
import { onboarding, onboardingOptions, type Welcome } from "../modules/onboarding.tsx";
import { myCommunities } from "../parts/places.ts";

/** As `welcome` has it. */
interface WelcomeRow {
  words: string | null;
  /** Null where the space has no welcome; false while it isn't given to newcomers. */
  given: boolean | null;
  agreed: boolean;
  guidelines: readonly string[];
  asks: readonly { poll: Key; question: string | null; required: boolean; first: boolean; answers: number | null; options: readonly { answer: Key; name: string | null; about: string | null; emoji: string | null; mine: boolean }[] }[];
}

const shown = (r: WelcomeRow): Welcome => ({
  words: r.words ?? "",
  rules: r.guidelines,
  agreed: r.agreed,
  asks: r.asks.map((a) => ({ id: a.poll, title: a.question ?? "", single: a.answers === 1, required: a.required, first: a.first, options: a.options.map((x) => ({ id: x.answer, title: x.name ?? "", about: x.about ?? "", emoji: x.emoji ?? "", mine: x.mine })) })),
});

export default module({
  decode: onboardingOptions.decode,
  about: { label: "Onboarding", description: "What the space tells and asks its newcomers, and answering again later.", places: "layout", fields: onboardingOptions.fields },
  make: (o, app, of) => {
    const may = createView<{ act: string; yes: boolean }>(app.client, () => ({ view: "may", args: { thing: app.space.thing, acts: ["edit"] } }));
    const mine = myCommunities(app, of);
    const live = createView<WelcomeRow>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "welcome", args: { place: app.space.thing } }));
    return onboarding(o, {
      welcome: createMemo(() => { const r = live.rows()[0]; return r?.given === true ? shown(r) : null; }),
      member: () => mine().some((p) => p.place === app.space.thing),
      // Until that's known, so nobody is asked what they wrote.
      keeper: () => !may.ready() || may.rows().some((r) => r.yes),
      space: () => called(app.space.item),
      choose: (poll, answers) => app.act("choose", { poll, answers: [...answers] }),
      agree: () => app.act("agree", { place: app.space.thing }),
      icon: app.icon,
    });
  },
});
