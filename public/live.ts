/**
 * Saying something to assistive technology without moving focus: what arrived (a message, a
 * toast) or what an action came to. A live region is only heard when what it holds changes after
 * it is in the page, so a region drawn together with its words is often never read; these two are
 * made once, in the document (outside every shadow root, which a live region needn't be inside),
 * and what's said is put into them.
 */

const regions = new Map<"polite" | "assertive", HTMLElement>();

function region(urgency: "polite" | "assertive"): HTMLElement {
  const held = regions.get(urgency);
  if (held?.isConnected === true) return held;
  const el = document.createElement("div");
  el.className = "visually-hidden";
  el.dataset.live = urgency;
  el.setAttribute("aria-live", urgency);
  el.setAttribute("aria-atomic", "true");
  el.setAttribute("role", urgency === "assertive" ? "alert" : "status");
  document.body.append(el);
  regions.set(urgency, el);
  return el;
}

/**
 * Says `text`, politely (after what's being read) or, for what can't wait, at once. The same words
 * twice in a row are said twice: the region is emptied first, and filled on the next frame.
 */
export function speak(text: string, urgency: "polite" | "assertive" = "polite"): void {
  if (typeof document === "undefined" || text.trim() === "") return;
  const el = region(urgency);
  el.textContent = "";
  requestAnimationFrame(() => {
    el.textContent = text;
  });
}
