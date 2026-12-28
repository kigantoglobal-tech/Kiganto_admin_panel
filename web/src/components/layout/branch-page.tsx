"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { placePath } from "@/lib/nav";
import type { Branch } from "@/lib/units";

/** The branch the page on the screen belongs to, where its address does not say it. */
let shown: { branch: Branch } | null = null;
const listeners = new Set<() => void>();
function show(next: typeof shown): void {
  shown = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Rendered by the pages Kiganto AI and Kiganto Tech share (a project, a
 * defect, ...): the menu, the breadcrumbs and the phone's list of pages then
 * mark the entry of that branch.
 */
export function BranchPage({ branch }: { branch: Branch }) {
  useLayoutEffect(() => {
    const mine = { branch };
    show(mine);
    return () => {
      if (shown === mine) show(null);
    };
  }, [branch]);
  return null;
}

/** The address of this page as the menu sees it (placePath). */
export function usePlacePath(): string {
  const pathname = usePathname();
  const branch = useSyncExternalStore(
    subscribe,
    () => shown?.branch ?? null,
    () => null,
  );
  return placePath(pathname, branch);
}
