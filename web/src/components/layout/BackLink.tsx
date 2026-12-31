"use client";

import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";
import { useCallback, useSyncExternalStore } from "react";
import {
  leftAddress,
  plainUrl,
  previousUrl,
  subscribeToLists,
} from "@/lib/places";
import { wantPlaceOf } from "./WayBack";

type LinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

/** A press that opens a tab or a window of its own is the browser's. */
const isPlain = (event: MouseEvent): boolean =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

/**
 * The way back to a list ("Back to tasks", the path above a record): the list
 * as it was left, with its filters, its order and the row somebody came from.
 * If it is the page before this one, it is the browser's Back, so it does not
 * stand in the history twice. `sameTab`: only as it was left on the tab the
 * link names ("Back to keywords").
 */
export function BackLink({
  href,
  sameTab = true,
  onClick,
  ...rest
}: LinkProps & { sameTab?: boolean }) {
  const left = useSyncExternalStore(
    subscribeToLists,
    useCallback(() => leftAddress(href, sameTab), [href, sameTab]),
    () => href,
  );
  return (
    <Link
      {...rest}
      href={left}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !isPlain(event)) return;
        const to = plainUrl(left);
        if (previousUrl() === to) {
          event.preventDefault();
          window.history.back();
        } else wantPlaceOf(to);
      }}
    />
  );
}

/**
 * Leaves a form without saving: back to where it was opened from, whatever
 * page that was. `href` is for a form opened from a link outside the panel.
 */
export function CancelLink({ onClick, ...rest }: LinkProps) {
  return (
    <Link
      {...rest}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !isPlain(event)) return;
        if (previousUrl() === null) return;
        event.preventDefault();
        window.history.back();
      }}
    />
  );
}
