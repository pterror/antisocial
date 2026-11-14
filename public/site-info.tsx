/**
 * What the lock in the address bar opens: which site this is, how it is reached, who the viewer is
 * on this node, and whether the site's owners' styles are on for them. Only what exists is shown:
 * a row with nothing behind it is left out, not drawn empty. A row whose answer is still coming is
 * drawn busy in its place, so nothing moves under the pointer once the popover is open.
 */
import { createEffect, createSignal, onCleanup, Show, type Accessor, type JSX } from "solid-js";
import { createMenu } from "./menu.ts";
import type { Devices, Session } from "./api.ts";
import type { CommandDef, Commands } from "./commands.ts";
import { createPrefs, setOwnerStyle } from "./sites.tsx";
import { Logo } from "./logos.tsx";
import { nodeSite, type Site } from "./urls.ts";
import { useCommand } from "./use-command.ts";
import { Failed, useFailure } from "./failure.tsx";

export const siteInfoCommands: readonly CommandDef[] = [
  { id: "site.info", label: "Site information", category: "Browser", keys: ["$mod+i"] },
  { id: "site.ownerStyle", label: "Turn this site's owner styles on or off", category: "Browser", keys: [] },
];

/**
 * The place in the popover for the viewer's own style for a site. Declared here for the shell's
 * style tools to fill; drawn only when given.
 */
export type SiteStyleSlot = (props: { site: Site; s: Session }) => JSX.Element;

/** What `/account/api/me` answers, as far as this reads it. */
interface Me {
  signedIn: boolean;
  names?: string[];
}

function createNodeFacts(open: Accessor<boolean>): { version: Accessor<string | null>; me: Accessor<Me | null>; unreachable: Accessor<boolean> } {
  const [version, setVersion] = createSignal<string | null>(null);
  const [me, setMe] = createSignal<Me | null>(null);
  const [unreachable, setUnreachable] = createSignal(false);
  createEffect(() => {
    if (!open()) return;
    let live = true;
    void fetch("/version")
      .then((r) => r.json() as Promise<{ version?: string }>)
      .then((v) => { if (live) { setVersion(v.version ?? null); setUnreachable(false); } }, () => { if (live) setUnreachable(true); });
    void fetch("/account/api/me")
      .then((r) => r.json() as Promise<Me>)
      .then((m) => { if (live) setMe(m); }, () => { if (live) setUnreachable(true); });
    onCleanup(() => {
      live = false;
    });
  });
  return { version, me, unreachable };
}

export function SiteInfo(props: { site: Site; s: Session; devices: Devices; commands: Commands; open: (url: string) => void; style?: SiteStyleSlot }) {
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const prefs = createPrefs(() => props.s);
  const ownerStyle = () => !prefs().plain.includes(props.site.host);
  const { version, me, unreachable } = createNodeFacts(menu.open);
  const styling = useFailure();
  const flipOwnerStyle = () => styling.attempt(setOwnerStyle(props.s, prefs(), props.site.host, !ownerStyle()));

  const { provide } = props.commands;
  useCommand(provide, "site.info", menu.toggle);
  // The key has no control on screen, so a failure opens the panel that says it.
  useCommand(provide, "site.ownerStyle", () => void flipOwnerStyle().then((o) => { if (!o.ok) menu.set(true); }), () => prefs().ready);

  const names = () => me()?.names ?? [];
  const account = nodeSite().home;
  const openAccount = (e: MouseEvent) => {
    e.preventDefault();
    menu.set(false);
    props.open(account);
  };
  return (
    <>
      <button
        ref={menu.button}
        type="button"
        class="omni-lock"
        title="Site information"
        aria-haspopup="dialog"
        aria-expanded={menu.open()}
        data-site-info
        onClick={menu.toggle}
      >
        🔒
      </button>
      <div ref={menu.panel} class="site-info" popover="manual" role="dialog" aria-label={`About ${props.site.name}`} tabIndex={-1}>
        <div class="site-info-head">
          <span class="favicon"><Logo mark={props.site.mark} size={16} /></span>
          <span class="site-info-name">{props.site.name}</span>
          <span class="site-info-host">{props.site.host}</span>
        </div>
        <div class="site-info-row" data-row="connection">
          <Show when={!unreachable()} fallback={<span role="alert">This node isn't answering, so what's below may be out of date.</span>}>
            {`Connection: this node${version() === null ? "" : ` · version ${version() ?? ""}`}`}
          </Show>
        </div>
        <Show when={me()?.signedIn === true}>
          <div class="site-info-row" data-row="account">
            <span>Your account here{names().length > 0 ? `: ${names().join(", ")}` : ""}</span>
            <a href={account} onClick={openAccount}>Manage</a>
          </div>
        </Show>
        <Show when={me()?.signedIn === false}>
          <div class="site-info-row" data-row="sign-in">
            <span>Not signed in on this node</span>
            <a href={account} onClick={openAccount}>Sign in</a>
          </div>
        </Show>
        <Show when={me() === null && !unreachable()}>
          <div class="site-info-row" data-row="account-pending" aria-busy="true">
            <span>Your account here</span>
          </div>
        </Show>
        <label class="site-info-row" data-row="owner-style" aria-busy={!prefs().ready}>
          <input type="checkbox" checked={ownerStyle()} disabled={!prefs().ready} onChange={(e) => { e.currentTarget.checked = ownerStyle(); void flipOwnerStyle(); }} />
          Owners' styles on {props.site.name}
          <Failed reason={styling.failed()} />
        </label>
        <Show when={props.style}>
          {(style) => <section class="site-info-slot" data-slot="site-style">{style()({ site: props.site, s: props.s })}</section>}
        </Show>
        <Show when={props.site.settings}>
          {(settings) => (
            <a
              class="site-info-row"
              data-row="settings"
              href={settings()}
              onClick={(e) => {
                e.preventDefault();
                menu.set(false);
                props.open(settings());
              }}
            >
              Site settings
            </a>
          )}
        </Show>
      </div>
    </>
  );
}
