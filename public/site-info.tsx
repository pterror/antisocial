/**
 * What the lock in the address bar opens: which site this is, how it is reached, who the viewer is
 * on this node, and whether the site's owners' styles are on for them. Only what exists is shown:
 * a row with nothing behind it is left out, not drawn empty.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useMenu } from "./menu.ts";
import type { Devices, Session } from "./api.ts";
import type { CommandDef, Commands } from "./commands.ts";
import { setOwnerStyle, usePrefs } from "./sites.tsx";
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
export type SiteStyleSlot = (props: { site: Site; s: Session }) => ComponentChildren;

/** What `/account/api/me` answers, as far as this reads it. */
interface Me {
  signedIn: boolean;
  names?: string[];
}

function useNodeFacts(open: boolean): { version: string | null; me: Me | null; unreachable: boolean } {
  const [version, setVersion] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void fetch("/version")
      .then((r) => r.json() as Promise<{ version?: string }>)
      .then((v) => { if (live) { setVersion(v.version ?? null); setUnreachable(false); } }, () => { if (live) setUnreachable(true); });
    void fetch("/account/api/me")
      .then((r) => r.json() as Promise<Me>)
      .then((m) => { if (live) setMe(m); }, () => { if (live) setUnreachable(true); });
    return () => {
      live = false;
    };
  }, [open]);
  return { version, me, unreachable };
}

export function SiteInfo(props: { site: Site; s: Session; devices: Devices; commands: Commands; open: (url: string) => void; style?: SiteStyleSlot }) {
  const { site, s } = props;
  const menu = useMenu<HTMLButtonElement, HTMLDivElement>();
  const shown = menu.open;
  const prefs = usePrefs(s);
  const ownerStyle = !prefs.plain.includes(site.host);
  const { version, me, unreachable } = useNodeFacts(shown);
  const styling = useFailure();
  const flipOwnerStyle = () => styling.attempt(setOwnerStyle(s, prefs, site.host, !ownerStyle));

  const { provide } = props.commands;
  useCommand(provide, "site.info", menu.toggle);
  // The key has no control on screen, so a failure opens the panel that says it.
  useCommand(provide, "site.ownerStyle", () => void flipOwnerStyle().then((o) => { if (!o.ok) menu.set(true); }), () => prefs.ready);

  const names = me?.names ?? [];
  const account = nodeSite().home;
  return (
    <>
      <button
        ref={menu.button}
        type="button"
        class="omni-lock"
        title="Site information"
        aria-haspopup="dialog"
        aria-expanded={shown}
        data-site-info
        onClick={menu.toggle}
      >
        🔒
      </button>
      <div ref={menu.panel} class="site-info" popover="manual" role="dialog" aria-label={`About ${site.name}`} tabIndex={-1}>
        <div class="site-info-head">
          <span class="favicon"><Logo mark={site.mark} size={16} /></span>
          <span class="site-info-name">{site.name}</span>
          <span class="site-info-host">{site.host}</span>
        </div>
        <div class="site-info-row" data-row="connection">
          {unreachable ? <span role="alert">This node isn't answering, so what's below may be out of date.</span> : `Connection: this node${version === null ? "" : ` · version ${version}`}`}
        </div>
        {me?.signedIn === true && (
          <div class="site-info-row" data-row="account">
            <span>Your account here{names.length > 0 ? `: ${names.join(", ")}` : ""}</span>
            <a href={account} onClick={(e) => { e.preventDefault(); menu.set(false); props.open(account); }}>Manage</a>
          </div>
        )}
        {me?.signedIn === false && (
          <div class="site-info-row" data-row="sign-in">
            <span>Not signed in on this node</span>
            <a href={account} onClick={(e) => { e.preventDefault(); menu.set(false); props.open(account); }}>Sign in</a>
          </div>
        )}
        {prefs.ready && (
          <label class="site-info-row" data-row="owner-style">
            <input type="checkbox" checked={ownerStyle} onChange={() => void flipOwnerStyle()} />
            Owners' styles on {site.name}
            <Failed reason={styling.failed} />
          </label>
        )}
        {props.style !== undefined && <section class="site-info-slot" data-slot="site-style">{props.style({ site, s })}</section>}
        {site.settings !== undefined && (
          <a
            class="site-info-row"
            data-row="settings"
            href={site.settings}
            onClick={(e) => {
              e.preventDefault();
              menu.set(false);
              if (site.settings !== undefined) props.open(site.settings);
            }}
          >
            Site settings
          </a>
        )}
      </div>
    </>
  );
}
