/** How a page names itself to the tab it's in, as `document.title` would in a real browser. */
import { createContext } from "preact";
import { useContext, useEffect } from "preact/hooks";

export const TitleContext = createContext<(title: string) => void>(() => undefined);

export function useTitle(title: string): void {
  const set = useContext(TitleContext);
  useEffect(() => {
    if (title !== "") set(title);
  }, [title, set]);
}
