/**
 * What the lock in the address bar opens: which site this is, how it is reached, who the viewer is
 * on this node, and whether the site's owners' styles are on for them. Only what exists is shown:
 * a row with nothing behind it is left out, not drawn empty.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { cell, dismiss, focusWhen, popover } from "@pterror/interact-list";
import type { Devices, Session } from "./api.ts";
import type { CommandDef, Commands } from "./commands.ts";
import { setOwnerStyle, usePrefs } from "./sites.tsx";
import type { Site } from "./urls.ts";
import { useCommand } from "./use-command.ts";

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
  beings?: string[];
}

function useNodeFacts(open: boolean): { version: string | null; me: Me | null } {
  const [version, setVersion] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void fetch("/version")
      .then((r) => r.json() as Promise<{ version?: string }>)
      .then((v) => { if (live) setVersion(v.version ?? null); }, () => undefined);
    void fetch("/account/api/me")
      .then((r) => r.json() as Promise<Me>)
      .then((m) => { if (live) setMe(m); }, () => undefined);
    return () => {
      live = false;
    };
  }, [open]);
  return { version, me };
}

export function SiteInfo(props: { site: Site; s: Session; devices: Devices; commands: Commands; open: (url: string) => void; style?: SiteStyleSlot }) {
  const { site, s } = props;
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const open = useMemo(() => cell(false), []);
  const [shown, setShown] = useState(false);
  const prefs = usePrefs(s);
  const ownerStyle = !prefs.plain.includes(site.host);
  const { version, me } = useNodeFacts(shown);

  useEffect(() => {
    const element = panel.current;
    const anchor = button.current;
    if (!element || !anchor) return;
    const stops = [
      open.watch(() => { setShown(open.get()); }),
      popover({ element, anchor, open }),
      focusWhen({ element, when: open }),
      dismiss({ elements: [element, anchor], to: open.set }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [open]);

  const { provide } = props.commands;
  useCommand(provide, "site.info", () => { open.set(!open.get()); });
  useCommand(provide, "site.ownerStyle", () => void setOwnerStyle(s, prefs, site.host, !ownerStyle), () => prefs.ready);

  const names = (me?.beings ?? []).map((id) => props.devices.directory.find((d) => d.id === id)?.name ?? id);
  return (
    <>
      <button
        ref={button}
        type="button"
        class="omni-lock"
        title="Site information"
        aria-haspopup="dialog"
        aria-expanded={shown}
        data-site-info
        onClick={() => { open.set(!open.get()); }}
      >
        🔒
      </button>
      <div ref={panel} class="site-info" popover="manual" role="dialog" aria-label={`About ${site.name}`} tabIndex={-1}>
        <div class="site-info-head">
          <span class="favicon" style={{ "--site-hue": String(site.hue) }}>{site.glyph}</span>
          <span class="site-info-name">{site.name}</span>
          <span class="site-info-host">{site.host}</span>
        </div>
        <div class="site-info-row" data-row="connection">
          Connection: this node{version === null ? "" : ` · version ${version}`}
        </div>
        {me?.signedIn === true && (
          <div class="site-info-row" data-row="account">
            <span>Your account here{names.length > 0 ? `: ${names.join(", ")}` : ""}</span>
            <a href="/account">Manage</a>
          </div>
        )}
        {prefs.ready && (
          <label class="site-info-row" data-row="owner-style">
            <input type="checkbox" checked={ownerStyle} onChange={() => void setOwnerStyle(s, prefs, site.host, !ownerStyle)} />
            Owners' styles on {site.name}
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
              open.set(false);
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
