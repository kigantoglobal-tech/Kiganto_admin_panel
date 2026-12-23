/**
 * Half-written messages are kept per person and conversation in local
 * storage until they are sent (docs/03 §2 Drafts, N17), so closing the chat,
 * a reload or moving to another page loses nothing. Only the text is kept:
 * never names, links or files.
 *
 * Keys carry the person id, and the shell drops every other person's drafts
 * when it mounts and whenever the session ends (P1-T10 review L-1), so the
 * next person on a shared browser never sees someone else's text.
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

function keyOf(personId: string, id: string): string {
  return `${PREFIX}${personId}:${id}`;
}

export function readDraft(personId: string, id: string): string {
  return storage()?.getItem(keyOf(personId, id))?.slice(0, MAX) ?? "";
}

export function writeDraft(personId: string, id: string, text: string): void {
  const store = storage();
  if (!store) return;
  try {
    if (text.trim() === "") store.removeItem(keyOf(personId, id));
    else store.setItem(keyOf(personId, id), text.slice(0, MAX));
  } catch {
    // Storage full or blocked: the draft lives only while the chat is open.
  }
}

export function clearDraft(personId: string, id: string): void {
  storage()?.removeItem(keyOf(personId, id));
}

function removeDrafts(keep: (key: string) => boolean): void {
  const store = storage();
  if (!store) return;
  for (let i = store.length - 1; i >= 0; i -= 1) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX) && !keep(k)) store.removeItem(k);
  }
}

/** Removes every draft on this device: on sign-out and when the session ends. */
export function clearAllDrafts(): void {
  removeDrafts(() => false);
}

/** Keeps only this person's drafts; older unkeyed drafts go too. */
export function keepOnlyDraftsOf(personId: string): void {
  const own = `${PREFIX}${personId}:`;
  removeDrafts((k) => k.startsWith(own));
}
