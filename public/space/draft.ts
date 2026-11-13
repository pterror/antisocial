/**
 * Sending what's written. The text is taken out of the field it was written in when it's sent, as
 * an edit of that field, so it is ordered with the keystrokes around it: what's typed while the
 * send is under way is neither added to the sent text nor wiped by its answer. If the send fails,
 * the sent text is put back, before anything typed since.
 */
export interface Draft {
  /** Empties the field and returns what it held. */
  take(): string;
  putBack(text: string): void;
}

export async function sendDraft(draft: Draft, send: (text: string) => Promise<{ ok: boolean }>): Promise<boolean> {
  const sent = draft.take();
  const out = await send(sent);
  if (!out.ok) draft.putBack(sent);
  return out.ok;
}

/** A draft held in a plain input, whose own value is cleared at once so later input events start from it. */
export function inputDraft(input: HTMLInputElement | null, set: (v: string) => void): Draft {
  return {
    take() {
      const text = input?.value ?? "";
      if (input) input.value = "";
      set("");
      return text;
    },
    putBack(text) {
      const now = input?.value ?? "";
      const back = now === "" ? text : `${text} ${now}`;
      if (input) input.value = back;
      set(back);
    },
  };
}
