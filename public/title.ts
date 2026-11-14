/** How a page names itself to the tab it's in, as `document.title` would in a real browser. */
import { createContext, createEffect, useContext } from "solid-js";

export const TitleContext = createContext<(title: string) => void>(() => undefined);

export function useTitle(title: () => string): void {
  const set = useContext(TitleContext);
  createEffect(() => {
    const t = title();
    if (t !== "") set(t);
  });
}
