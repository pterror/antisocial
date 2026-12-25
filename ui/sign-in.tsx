/**
 * Before anybody is signed in. The ways to are the server's to say; this knows only the one for
 * development, which lets anyone be anyone. Real ones come with their own pages.
 */
import { createResource, createSignal, For, Show } from "solid-js";
import { newKey } from "../client/index.ts";
import { devSignIn, makePerson, ways, type Ask } from "../client/session.ts";
import { Failed, useFailure, type Answered } from "../public/failure.tsx";

/** The accounts of the demo world, where whoever made it said which they are. */
interface Demo {
  accounts: { name: string; account: string }[];
}

const done = (p: Promise<unknown>): Promise<Answered> => p.then(() => ({ ok: true }), (e: unknown) => ({ ok: false, reason: e instanceof Error ? e.message : String(e) }));

export function SignIn(props: { ask: Ask; signedIn: () => void }) {
  const [there] = createResource(() => ways(props.ask));
  const [demo] = createResource(() => props.ask("/demo.json").then((r) => (r.ok ? (r.json() as Promise<Demo>) : null)).catch(() => null));
  const signing = useFailure();
  const be = (account?: string) => void signing.attempt(done(devSignIn(props.ask, account === undefined ? {} : { account }))).then((o) => { if (o.ok) props.signedIn(); });
  return (
    <main class="signin" aria-label="Sign in">
      <h1>Sign in</h1>
      <Show when={there()?.includes("dev") === true} fallback={<p>{there.error === undefined ? "There's no way to sign in here yet." : "The server isn't answering."}</p>}>
        <p>This server is for development: choose who to be.</p>
        <ul>
          <For each={demo()?.accounts ?? []}>{(a) => <li><button type="button" data-account={a.name} onClick={() => { be(a.account); }}>{a.name}</button></li>}</For>
        </ul>
        <button type="button" data-account="new" onClick={() => { be(); }}>Somebody new</button>
        <Failed reason={signing.failed()} />
      </Show>
    </main>
  );
}

/** An account that's nobody yet. */
export function FirstPerson(props: { ask: Ask; made: () => void }) {
  const [name, setName] = createSignal("");
  const key = newKey();
  const making = useFailure();
  return (
    <main class="signin" aria-label="Who you are">
      <h1>Who are you?</h1>
      <form onSubmit={(e) => { e.preventDefault(); void making.attempt(done(makePerson(props.ask, { name: name().trim(), key }))).then((o) => { if (o.ok) props.made(); }); }}>
        <label>Name <input name="name" value={name()} onInput={(e) => { setName(e.currentTarget.value); }} /></label>
        <button type="submit" disabled={name().trim() === ""}>Go in</button>
        <Failed reason={making.failed()} />
      </form>
    </main>
  );
}
