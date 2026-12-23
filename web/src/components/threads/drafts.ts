/**
 * Half-written messages are kept per conversation in local storage until
 * they are sent (docs/03 §2 Drafts, N17), so closing the chat, a reload or
 * moving to another page loses nothing. Only the text is kept: never names,
 * links or files.
 */

const PREFIX = "kiganto.remarks.draft.";
const MAX = 4000;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDraft(id: string): string {
  return (
    storage()
      ?.getItem(PREFIX + id)
      ?.slice(0, MAX) ?? ""
  );
}

export function writeDraft(id: string, text: string): void {
  const store = storage();
  if (!store) return;
  try {
    if (text.trim() === "") store.removeItem(PREFIX + id);
    else store.setItem(PREFIX + id, text.slice(0, MAX));
  } catch {
    // Storage full or blocked: the draft lives only while the chat is open.
  }
}

export function clearDraft(id: string): void {
  storage()?.removeItem(PREFIX + id);
}

/** Drafts are removed on sign-out, so the next person on this device does not see them. */
export function clearAllDrafts(): void {
  const store = storage();
  if (!store) return;
  for (let i = store.length - 1; i >= 0; i -= 1) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) store.removeItem(k);
  }
}
