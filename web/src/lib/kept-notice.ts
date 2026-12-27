import { useCallback, useEffect, useState } from "react";

/**
 * The line a list says when a row left it and took its form along ("Saved as
 * done"). It must outlive the part of the page it stands in: after a save
 * Next.js may build that part anew, or load the whole page again when two
 * refreshes in a row did not fit, and the only confirmation went with it. So
 * the text is kept for a few seconds under the name of its place, and
 * whichever region of that place is on the page shows it.
 */
const KEEP_MS = 8000;

export interface Notice {
  text: string;
}

const places = new Map<string, Set<(notice: Notice) => void>>();
const keyOf = (place: string) =>
  `kiganto:said:${place}:${window.location.pathname}${window.location.search}`;

function keep(place: string, text: string) {
  try {
    sessionStorage.setItem(
      keyOf(place),
      JSON.stringify({ text, until: Date.now() + KEEP_MS }),
    );
  } catch {
    // No storage: the regions on the page still show it.
  }
}

function kept(place: string): string | null {
  try {
    const text = sessionStorage.getItem(keyOf(place));
    if (!text) return null;
    sessionStorage.removeItem(keyOf(place));
    const said = JSON.parse(text) as { text: string; until: number };
    return said.until > Date.now() ? said.text : null;
  } catch {
    return null;
  }
}

export function useKeptNotice(
  place: string,
): [notice: Notice, say: (text: string) => void] {
  const [notice, setNotice] = useState<Notice>({ text: "" });
  useEffect(() => {
    const regions = places.get(place) ?? new Set();
    places.set(place, regions.add(setNotice));
    const said = kept(place);
    // After the empty region is there, or it is not read out.
    if (said)
      queueMicrotask(() =>
        places.get(place)?.forEach((show) => show({ text: said })),
      );
    return () => {
      regions.delete(setNotice);
    };
  }, [place]);
  const say = useCallback(
    (text: string) => {
      keep(place, text);
      // Not this region only: the form may hold on to one that is gone.
      places.get(place)?.forEach((show) => show({ text }));
    },
    [place],
  );
  return [notice, say];
}
