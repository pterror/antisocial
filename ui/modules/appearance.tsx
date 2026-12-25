/** The page of a space's settings that leads to changing how it looks to everyone. */
import { opt, options } from "../../public/space/options.ts";

export const appearanceOptions = options({
  title: opt.text("Appearance"),
  note: opt.text("How this looks to everyone: a stylesheet, edited on the live page."),
  open: opt.text("Edit the look"),
});

export type AppearanceOptions = ReturnType<typeof appearanceOptions.decode>;

export function AppearancePage(props: { o: AppearanceOptions; edit: () => void }) {
  return (
    <>
      <h1>{props.o.title}</h1>
      <p class="settings-note">{props.o.note}</p>
      <button type="button" class="primary" data-open="look" onClick={() => { props.edit(); }}>
        {props.o.open}
      </button>
    </>
  );
}
