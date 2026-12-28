"use client";

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * A table row that opens with a click anywhere on it (P:1231). It presses the
 * row's own link with data-open-row, which is what the keyboard and a screen
 * reader use. Links, buttons and fields in the row keep their own click, and
 * marking text opens nothing.
 */
export function OpenRow({ className, ...rest }: ComponentProps<"tr">) {
  return (
    <tr
      {...rest}
      className={cn("cursor-pointer", className)}
      onClick={(event) => {
        const row = event.currentTarget;
        const at = event.target;
        if (!(at instanceof Element) || !row.contains(at)) return;
        if (at.closest("a, button, input, select, textarea, label, summary"))
          return;
        if (window.getSelection()?.toString()) return;
        row.querySelector<HTMLAnchorElement>("a[data-open-row]")?.click();
      }}
    />
  );
}
