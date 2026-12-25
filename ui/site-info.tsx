/** What the lock in the address bar opens: which site this is, whether its owners' styles are on for the viewer, and arranging the page. */
import { Show } from "solid-js";
import type { CommandDef, Commands } from "../public/commands.ts";
import { Failed, useFailure } from "../public/failure.tsx";
import { Logo } from "../public/logos.tsx";
import { createMenu } from "../public/menu.ts";
import { useCommand } from "../public/use-command.ts";
import type { Settings } from "./settings.ts";
import type { Site } from "./site.ts";

export const siteInfoCommands: readonly CommandDef[] = [
  { id: "site.info", label: "Site information", category: "Browser", keys: ["$mod+i"] },
  { id: "site.ownerStyle", label: "Turn this site's owner styles on or off", category: "Browser", keys: [] },
];

export function SiteInfo(props: { site: Site; settings: Settings; commands: Commands; arrange: () => void }) {
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const ownerStyle = () => !props.settings.plain().includes(props.site.host);
  const styling = useFailure();
  const flip = () => {
    const rest = props.settings.plain().filter((h) => h !== props.site.host);
    return styling.attempt(props.settings.of("plain").set(ownerStyle() ? [...rest, props.site.host] : rest));
  };
  const { provide } = props.commands;
  useCommand(provide, "site.info", menu.toggle);
  // The key has no control on screen, so a failure opens the panel that says it.
  useCommand(provide, "site.ownerStyle", () => void flip().then((o) => { if (!o.ok) menu.set(true); }), () => props.settings.ready());
  return (
    <>
      <button ref={menu.button} type="button" class="omni-lock" title="Site information" aria-haspopup="dialog" aria-expanded={menu.open()} data-site-info onClick={menu.toggle}>
        🔒
      </button>
      <div ref={menu.panel} class="site-info" popover="manual" role="dialog" aria-label={`About ${props.site.name}`} tabIndex={-1}>
        <div class="site-info-head">
          <span class="favicon"><Logo mark={props.site.mark} size={16} /></span>
          <span class="site-info-name">{props.site.name}</span>
          <span class="site-info-host">{props.site.host}</span>
        </div>
        <label class="site-info-row" data-row="owner-style" aria-busy={!props.settings.ready()}>
          <input type="checkbox" checked={ownerStyle()} disabled={!props.settings.ready()} onChange={() => void flip()} />
          Owners' styles on {props.site.name}
          <Failed reason={styling.failed()} />
        </label>
        <section class="site-info-slot" data-slot="site-style">
          <button type="button" class="site-info-action" data-info="arrange" onClick={() => { menu.set(false); props.arrange(); }}>
            Arrange this page for yourself…
          </button>
        </section>
        <Show when={props.site.settings}>
          {(settings) => <a class="site-info-row" data-row="settings" href={settings()}>Site settings</a>}
        </Show>
      </div>
    </>
  );
}
