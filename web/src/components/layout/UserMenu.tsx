"use client";

import { Menu } from "@base-ui/react/menu";
import { LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";
import type { ShellPerson } from "./shell-types";

const itemClass =
  "flex h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground";

/** The avatar menu in the top bar: who is signed in, Settings and Sign out. */
export function UserMenu({ person }: { person: ShellPerson }) {
  // Sign out is a plain POST form (route handler with an origin check). It
  // sits outside the menu popup, which unmounts when the menu closes.
  const signOutForm = useRef<HTMLFormElement>(null);

  return (
    <>
      <form ref={signOutForm} action={SIGNOUT_PATH} method="post" hidden />
      <Menu.Root>
        {/* The name starts with the initials shown on the button (WCAG 2.5.3). */}
        <Menu.Trigger
          aria-label={`${person.initials}, account menu for ${person.name}`}
          className="bg-surface-4 border-input text-soft hover:border-line data-popup-open:ring-ring flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ring-2 ring-transparent transition-shadow pointer-coarse:size-10"
        >
          <span aria-hidden="true">{person.initials}</span>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            sideOffset={8}
            align="end"
            className="z-50 outline-none"
          >
            <Menu.Popup className="bg-popover text-popover-foreground w-64 origin-(--transform-origin) rounded-lg border p-1 shadow-lg outline-none data-ending-style:opacity-0 data-starting-style:opacity-0">
              <Menu.Group>
                <Menu.GroupLabel className="px-2.5 pt-2 pb-2.5">
                  <span className="block truncate text-sm font-semibold">
                    {person.name}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {person.roleLabel}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {person.email}
                  </span>
                </Menu.GroupLabel>
                <Menu.LinkItem
                  className={itemClass}
                  render={<Link href="/settings" />}
                >
                  <Settings aria-hidden="true" />
                  Settings
                </Menu.LinkItem>
              </Menu.Group>
              <Menu.Separator className="bg-border mx-1 my-1 h-px" />
              <Menu.Item
                className={itemClass}
                onClick={() => signOutForm.current?.requestSubmit()}
              >
                <LogOut aria-hidden="true" />
                Sign out
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </>
  );
}
